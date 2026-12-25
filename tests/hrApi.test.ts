import { beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/hr/[action]';
import { hmacCccd } from '../api/_lib/hrCrypto';

vi.mock('../api/_lib/hrRateLimit.js', () => ({ allowHrRequest: () => true }));
const mock = vi.hoisted(() => {
  const data = new Map<string, Record<string, unknown>>();
  const writes: { path: string; value: unknown }[] = [];
  function snapshot(path: string) {
    return { ref: path, exists: data.has(path), data: () => data.get(path), get: (field: string) => data.get(path)?.[field] };
  }
  const write = (path: string, value: unknown) => writes.push({ path, value });
  function query(col: string, filters: [string, unknown][] = []) {
    return {
      where: (field: string, _op: string, value: unknown) => query(col, [...filters, [field, value]]),
      limit: (n: number) => {
        const docs = [...data].filter(([path, d]) => path.startsWith(col + '/') &&
          filters.every(([k, v]) => d[k] === v)).slice(0, n).map(([path]) => snapshot(path));
        return { size: docs.length, get: async () => ({ docs }) };
      },
    };
  }
  const tx = { get: snapshot, getAll: (...paths: string[]) => paths.map(snapshot), update: write, create: write, set: write };
  const db = {
    batch: () => {
      const pending: (() => void)[] = [];
      const stage = (ref: unknown, value: unknown) => pending.push(() => { write(String(ref), value); });
      return { create: stage, update: stage, set: stage, commit: async () => pending.forEach(fn => fn()) };
    },
    doc: (path: string) => ({ get: async () => snapshot(path), toString: () => path }),
    collection: (col: string) => ({
      ...query(col),
      select: () => ({ get: () => ({ docs: [...data.keys()].filter(path => path.startsWith(col + '/'))
        .map(path => ({ ...snapshot(path), id: path.split('/')[1] })) }) }),
      doc: (id: string) => {
      const path = col + '/' + id;
      return { get: async () => snapshot(path), toString: () => path };
    }, add: (value: unknown) => write(col, value) }),
    runTransaction: (callback: (t: typeof tx) => unknown) => callback({
      ...tx, get: ref => typeof ref === "object" && ref && "size" in ref ? ref : snapshot(String(ref)), getAll: (...refs) => refs.map(ref => snapshot(String(ref))),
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
  it.each([
    [{ teamId: 'one', teamName: 'Cũ' }, 'team', 'KD 01'],
    [{ teamCode: 'P1' }, 'team', 'KD 01'],
    [{ teamName: 'KD 02' }, 'team', 'KD 02'],
    [{ assignedBlock: 'K1' }, 'block', 'Khối Bắc'],
    [{}, 'team', 'KD 01'],
  ] as const)('resolves account unit for %j', async (profile, unitKind, unitLabel) => {
    mock.data.set('employeeCodes/' + code, { uid: 'other' });
    mock.data.set('users/other', { displayName: name, ...profile });
    mock.data.set('teams/one', { teamCode: 'P1', name: 'KD 01' });
    mock.data.set('blocks/north', { blockCode: 'K1', name: 'Khối Bắc' });
    mock.data.set('hrStaff/' + code, { teamCode: 'P1', cccd, phone: '0912345678' });
    expect((await post('lookup-code', { code })).result).toEqual({
      ok: true, source: 'account', hasAccount: true, code, name, unitKind, unitLabel,
    });
  });
  it.each([
    ['P1', 'K1', 'team', 'KD 01'], ['', 'K1', 'block', 'Khối Bắc'],
    ['P9', 'K1', 'team', 'Phòng P9'], ['', 'K9', 'block', 'Khối K9'], ['', '', '', ''],
  ])('resolves HR team %s and block %s', async (teamCode, blockCode, unitKind, unitLabel) => {
    mock.data.set('teams/one', { teamCode: 'P1', name: 'KD 01' });
    mock.data.set('blocks/north', { blockCode: 'K1', name: 'Khối Bắc' });
    mock.data.set('hrStaff/' + code, { name, teamCode, blockCode, cccd, phone: '0912345678' });
    expect((await post('lookup-code', { code })).result).toEqual({
      ok: true, source: 'hr', hasAccount: false, code, name, unitKind, unitLabel,
    });
  });
  const bulk = (conflictIds: unknown, decision = 'keep_user') => post('resolve-conflicts-bulk', { conflictIds, decision });
  it.each(['mod', 'accountant', 'user'])('denies bulk for %s', async role => {
    mock.data.set('users/self', { role });
    expect((await bulk(['a'])).status).toBe(403);
    expect(mock.writes).toHaveLength(0);
  });
  it('validates before deduplication', async () => {
    mock.data.set('users/self', { role: 'admin' });
    for (const ids of [null, 'a', [], [' '], [42], ['a/b'], Array(51).fill('a')])
      expect((await bulk(ids)).status).toBe(400);
    expect((await bulk(['a'], 'bad')).status).toBe(400);
  });
  it('checks peers outside the request, skips stale rows and audits only successful decisions', async () => {
    mock.data.set('users/self', { role: 'super_admin' });
    const add = (id: string, uid: string, code: string, reason = 'Lệch họ tên') =>
      mock.data.set('hrConflicts/' + id, { uid, code, reason, status: 'pending', at: 1 });
    add('a', 'self', code);
    add('b', 'u', 'MH124', 'Nhiều tài khoản hoặc mã trùng khớp');
    add('c', 'v', 'MH124');
    add('d', 'v', 'MH125');
    add('e', 'w', 'MH126');
    mock.data.set('hrConflicts/done', { status: 'keep_user' });
    mock.data.set('hrConflicts/error', { status: 'pending', get reason() { throw new Error(cccd); } });
    const result = await bulk(['error', 'a', 'a', 'b', 'c', 'd', 'done', 'e'], 'apply_hr');
    expect(result.result).toMatchObject({ ok: true, succeeded: ['a'], failed: [{ id: 'error', reason: 'Không thể xử lý dòng này' }],
      skipped: expect.arrayContaining(['b', 'c', 'd', 'done', 'e'].map(id => expect.objectContaining({ id, reason: expect.any(String) }))) });
    expect(mock.writes.filter(w => w.path.startsWith('auditLogs/'))).toHaveLength(1);
    expect(mock.writes.find(w => w.path === 'userKyc/self')?.value).toMatchObject({ cccd });
    expect((await bulk(['b', 'c'])).result).toEqual({ ok: true, succeeded: ['b', 'c'], failed: [], skipped: [] });
    expect(mock.writes.find(w => w.path === 'hrConflicts/b')?.value).toMatchObject({ status: 'keep_user' });
  });
  it('limits lookup phone disclosure to explicit authorized requests', async () => {
    const phone = '0912345678';
    mock.data.set('hrStaff/' + code, { code, name, cccd, phone });
    const lookup = async () => (await post('lookup-code', { code, includeOwnPhone: true })).result;
    expect((await post('lookup-code', { code })).result).not.toHaveProperty('phone');
    expect(await lookup()).toMatchObject({ phone });
    mock.data.set('users/self', { vnOnboarding: { status: 'approved' } });
    expect(await lookup()).not.toHaveProperty('phone');
    mock.data.set('users/self', { role: 'user' });
    mock.data.set('hrStaff/' + code, { code, name, cccd, phone, linkedUid: 'other' });
    expect(await lookup()).not.toHaveProperty('phone');
    expect((await post('match-self', { code, mode: 'preview' })).result).not.toMatchObject({ phone });
    mock.data.set('employeeCodes/' + code, { uid: 'self' });
    expect(await lookup()).toMatchObject({ phone });
  });
  it.each(['user', 'gd_khoi', 'tro_ly_khoi', 'gdkd', 'mod', 'accountant', 'admin', 'super_admin'])('enforces contact permissions for %s', async role => {
    mock.data.set('users/self', { role });
    mock.data.set('userContacts/self', { phone: '0912345678' });
    expect((await post('my-contact', {})).result).toEqual({ ok: true, phone: '0912345678' });
    const list = await post('contacts-list', {});
    if (['mod', 'accountant', 'admin', 'super_admin'].includes(role)) expect(list.result).toMatchObject({ phones: { self: '0912345678' } });
    else expect(list.status).toBe(403);
    const admin = ['admin', 'super_admin'].includes(role);
    expect((await post('admin-set-phone', { targetUid: 'other', phone: '' })).status).toBe(admin ? 404 : 403);
    mock.data.set('users/other', {});
    expect((await post('admin-set-phone', { targetUid: 'other', phone: '' })).status).toBe(admin ? 200 : 403);
    if (admin) expect(mock.writes.at(-1)?.value).toMatchObject({ action: 'ADMIN_UPDATE_USER_PHONE', targetUid: 'other', actorUid: 'self' });
  });
  it('validates, audits and queues self edits without changing HR', async () => {
    mock.data.set('users/self', { employeeCode: code });
    mock.data.set('hrStaff/' + code, { code, name, cccd, phone: '0987654321' });
    expect((await post('save-my-phone', { phone: '' })).status).toBe(400);
    expect((await post('save-my-phone', { phone: '+84 912345678', context: 'onboarding' })).status).toBe(200);
    expect(mock.writes.find(w => w.path === 'userContacts/self')?.value).toMatchObject({ phone: '0912345678', source: 'onboarding' });
    expect(mock.writes[0].value).toMatchObject({ kind: 'phone', status: 'pending' });
    expect(mock.writes.at(-1)?.value).toMatchObject({ action: 'USER_UPDATE_OWN_PHONE' });
    expect(mock.writes.some(w => w.path.startsWith('hrStaff/'))).toBe(false);
  });
  it('fills only private contacts and preserves an existing different phone until review', async () => {
    const phone = '0912345678';
    mock.data.set('hrStaff/' + code, { code, name, cccd, phone });
    expect((await post('match-self', { code, mode: 'apply' })).result).toMatchObject({ phone });
    expect(mock.writes.filter(w => JSON.stringify(w.value).includes(phone)).map(w => w.path)).toEqual(['userContacts/self']);
    mock.writes.length = 0;
    mock.data.set('userContacts/self', { phone: '0987654321' });
    await post('match-self', { code, mode: 'apply' });
    expect(mock.writes.some(w => w.path === 'userContacts/self')).toBe(false);
    expect(mock.writes.find(w => w.path === 'userKyc/self')?.value).toMatchObject({ cccd });
    const conflict = mock.writes.find(w => w.path.startsWith('hrConflicts/'))!;
    expect(conflict.value).toMatchObject({ kind: 'phone', hrValue: phone });
    mock.data.set(conflict.path, conflict.value as Record<string, unknown>);
    mock.data.set('users/self', { role: 'admin' });
    expect((await post('resolve-conflict', { conflictId: conflict.path.split('/')[1], decision: 'apply_hr' })).status).toBe(200);
    expect(mock.writes.find(w => w.path === 'userContacts/self')?.value).toMatchObject({ phone });
  });
  it.each(['', '0987654321'])('imports privately with existing phone "%s" and supports dry runs', async existing => {
    vi.stubEnv('HR_CCCD_HMAC_SECRET', 'test-only');
    try {
      mock.data.set('users/self', { role: 'admin', fullName: name, employeeCode: code });
      if (existing) mock.data.set('userContacts/self', { phone: existing });
      const rows = [{ code, name, cccd, phone: '+84 912 345 678' }];
      const preview = await post('import', { rows, dryRun: true });
      expect(preview.result).toMatchObject({ updated: 1, conflicts: existing ? 1 : 0 });
      expect(mock.writes).toHaveLength(0);
      expect((await post('import', { rows, dryRun: false })).status).toBe(200);
      expect(mock.writes.find(w => w.path === 'hrStaff/' + code)?.value).toMatchObject({ phone: '0912345678' });
      expect(mock.writes.find(w => w.path === 'hrDirectory/' + code)?.value).not.toHaveProperty('phone');
      const saved = mock.writes.find(w => w.path === 'userContacts/self');
      if (existing) {
        expect(saved).toBeUndefined();
        expect(mock.writes.find(w => w.path.startsWith('hrConflicts/'))?.value).toMatchObject({ kind: 'phone', userValue: existing });
      } else expect(saved?.value).toMatchObject({ phone: '0912345678' });
    } finally { vi.unstubAllEnvs(); }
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
