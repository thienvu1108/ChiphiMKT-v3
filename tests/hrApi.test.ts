import { beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/hr/[action]';
import { hmacCccd } from '../api/_lib/hrCrypto';

const mock = vi.hoisted(() => {
  const data = new Map<string, Record<string, unknown>>();
  const writes: { path: string; value: unknown }[] = [];
  function snapshot(path: string) {
    return { ref: path, exists: data.has(path), data: () => data.get(path), get: (field: string) => data.get(path)?.[field] };
  }
  const write = (path: string, value: unknown) => writes.push({ path, value });
  const tx = { get: snapshot, getAll: (...paths: string[]) => paths.map(snapshot), update: write, create: write, set: write };
  const db = {
    doc: (path: string) => ({ get: async () => snapshot(path), toString: () => path }),
    collection: (col: string) => ({ doc: (id: string) => {
      const path = col + '/' + id;
      return { get: async () => snapshot(path), toString: () => path };
    }, add: (value: unknown) => write(col, value) }),
    runTransaction: (callback: (t: typeof tx) => unknown) => callback({
      ...tx, get: ref => snapshot(String(ref)), getAll: (...refs) => refs.map(ref => snapshot(String(ref))),
      update: (ref, value) => write(String(ref), value), set: (ref, value) => write(String(ref), value),
      create: (ref, value) => write(String(ref), value),
    }),
  };
  return { db, data, writes };
});
vi.mock('../api/_lib/linkOnLoginExec.js', () => ({ linkAdminApp: () => ({}) }));
vi.mock('../api/_lib/dbId.js', () => ({ databaseIdOrNull: () => 'test' }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken: async () => ({ uid: 'self' }) }) }));
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => mock.db }));

async function post(action: string, body: Record<string, unknown>) {
  let status = 200, result: unknown;
  const response = { status(n: number) { status = n; return response; }, json(value: unknown) { result = value; }, setHeader() {} };
  await handler({ method: 'POST', query: { action }, headers: { authorization: 'Bearer test' }, body }, response);
  return { status, result };
}

const code = 'MH123', cccd = '001095000123', name = 'Nguyễn An';
describe('HR API', () => {
  beforeEach(() => {
    mock.data.clear(); mock.writes.length = 0;
    mock.data.set('users/self', { role: 'user', fullName: name });
    mock.data.set('hrStaff/' + code, { code, name, cccd });
  });
  it('masks both lookup and preview and makes no writes', async () => {
    const lookup = await post('lookup-code', { code, includeOwnMaskedCccd: true });
    expect(lookup.result).toMatchObject({ source: 'hr', maskedCccd: '001095***123' });
    const preview = await post('match-self', { code, mode: 'preview' });
    expect(preview.result).toMatchObject({ verified: true, willFill: ['employeeCode', 'cccd'] });
    expect(JSON.stringify([lookup, preview])).not.toContain(cccd);
    expect(mock.writes).toHaveLength(0);
  });
  it('links by code and keeps the raw ID out of the directory and response', async () => {
    const result = await post('match-self', { code, mode: 'apply' });
    expect(result.status).toBe(200);
    expect(mock.writes.find(w => w.path === 'userKyc/self')?.value).toMatchObject({ cccd });
    expect(JSON.stringify([result, mock.writes.filter(w => w.path !== 'userKyc/self')])).not.toContain(cccd);
    expect(mock.writes.find(w => w.path === 'hrDirectory/' + code)?.value).toMatchObject({ linkedUid: 'self' });
  });
  it('prioritizes retired codes over account and staff matches', async () => {
    mock.data.set('coreTeamMeta/retired', { codes: [code] });
    mock.data.set('employeeCodes/' + code, { uid: 'other' });
    expect((await post('lookup-code', { code })).result).toEqual({ ok: false, error: 'retired' });
  });
  it('queues a mismatch without changing the existing identity', async () => {
    mock.data.set('users/self', { role: 'user', employeeCode: code, fullName: 'Tên khác' });
    const response = await post('match-self', { code, mode: 'apply' });
    expect(response.result).toMatchObject({ verified: false, conflict: { kind: 'name' } });
    expect(mock.writes.find(w => w.path.startsWith('hrConflicts/'))?.value).toMatchObject({ status: 'pending' });
    expect(mock.writes.some(w => w.path === 'users/self' || w.path === 'userKyc/self')).toBe(false);
  });
  it('rejects another owner and unauthorized reveals', async () => {
    mock.data.set('employeeCodes/' + code, { uid: 'other' });
    expect((await post('match-self', { code, mode: 'apply' })).status).toBe(409);
    expect((await post('reveal-cccd', { code })).status).toBe(403);
    expect(mock.writes).toHaveLength(0);
  });
  it('audits authorized reveals without logging CCCD', async () => {
    mock.data.set('users/self', { role: 'mod', fullName: name });
    expect((await post('reveal-cccd', { code })).result).toEqual({ cccd });
    expect(mock.writes[0].value).toMatchObject({ action: 'HR_REVEAL_CCCD', code, actorUid: 'self' });
    expect(JSON.stringify(mock.writes)).not.toContain(cccd);
  });
  it('fails closed without a secret and finds the indexed code when configured', async () => {
    try {
      vi.stubEnv('HR_CCCD_HMAC_SECRET', '');
      expect((await post('match-self', { cccd, mode: 'preview' })).status).toBe(503);
      vi.stubEnv('HR_CCCD_HMAC_SECRET', 'test-only');
      mock.data.set('hrByCccd/' + hmacCccd(cccd), { code });
      expect((await post('match-self', { cccd, mode: 'preview' })).result).toMatchObject({ verified: true, code });
    } finally { vi.unstubAllEnvs(); }
  });
});
