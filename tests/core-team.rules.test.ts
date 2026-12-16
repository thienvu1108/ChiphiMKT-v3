/** Core team + Mã nhân viên: rules coreTeam / coreTeamImports / employeeCodes và tự đặt employeeCode. Dữ liệu GIẢ. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
const RULES = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
const [H, P] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid, { email: uid + '@x.com', email_verified: true }).firestore();
const seed = (p: string, d: any) => env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), p), d); });
const CT = (pid = 'P1') => ({ projectId: pid, projectName: 'Dự án Mẫu', members: [{ code: 'MH0001', name: 'Nguyễn Văn Mẫu 01', source: 'import' }], updatedAt: 'x', updatedBy: 'adm' });
const EC = (uid: string) => ({ uid, source: 'self', at: 'x', by: uid });
async function selfSet(uid: string, code: string, ec: any = EC(uid), extraUser: any = {}) {
  const d = as(uid); const b = writeBatch(d);
  if (ec) b.set(doc(d, 'employeeCodes/' + code), ec);
  b.update(doc(d, 'users/' + uid), { employeeCode: code, employeeCodeSource: 'self', employeeCodeAt: 'x', updatedAt: 'y', ...extraUser });
  return b.commit();
}
beforeAll(async () => { env = await initializeTestEnvironment({ projectId: 'demo-core-team', firestore: { rules: RULES, host: H, port: Number(P) } }); });
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  for (const [u, r] of [['adm', 'admin'], ['mod1', 'mod'], ['acc1', 'accountant'], ['tb1', 'truong_ban_kd'], ['u1', 'user'], ['u2', 'user']]) {
    await seed('users/' + u, { uid: u, role: r, email: u + '@x.com', fullName: 'Mẫu ' + u, vnOnboarding: { status: 'approved' } });
  }
  await seed('coreTeam/P1', CT());
});

describe('coreTeam', () => {
  it('đọc: user có profile OK; chưa đăng nhập denied', async () => {
    await assertSucceeds(getDoc(doc(as('u1'), 'coreTeam/P1')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'coreTeam/P1')));
  });
  it('ghi: user / mod / kế toán / trưởng ban denied; admin OK', async () => {
    for (const u of ['u1', 'mod1', 'acc1', 'tb1']) await assertFails(setDoc(doc(as(u), 'coreTeam/P2'), CT('P2')));
    await assertFails(updateDoc(doc(as('tb1'), 'coreTeam/P1'), { updatedBy: 'tb1' }));
    await assertFails(deleteDoc(doc(as('mod1'), 'coreTeam/P1')));
    await assertSucceeds(setDoc(doc(as('adm'), 'coreTeam/P2'), CT('P2')));
    await assertSucceeds(updateDoc(doc(as('adm'), 'coreTeam/P1'), { updatedBy: 'adm2' }));
  });
  it('admin không ghi được doc sai projectId hoặc có cccd/phone', async () => {
    await assertFails(setDoc(doc(as('adm'), 'coreTeam/P3'), CT('P9')));
    await assertFails(setDoc(doc(as('adm'), 'coreTeam/P3'), { ...CT('P3'), cccd: '1' }));
    await assertFails(setDoc(doc(as('adm'), 'coreTeam/P3'), { ...CT('P3'), phone: '1' }));
  });
  it('coreTeamImports: admin đọc/tạo; không sửa/xoá; user denied', async () => {
    await assertSucceeds(setDoc(doc(as('adm'), 'coreTeamImports/i1'), { at: 'x', by: 'adm', rows: 1 }));
    await assertSucceeds(getDoc(doc(as('adm'), 'coreTeamImports/i1')));
    await assertFails(updateDoc(doc(as('adm'), 'coreTeamImports/i1'), { rows: 2 }));
    await assertFails(deleteDoc(doc(as('adm'), 'coreTeamImports/i1')));
    await assertFails(setDoc(doc(as('mod1'), 'coreTeamImports/i2'), { at: 'x' }));
    await assertFails(getDoc(doc(as('u1'), 'coreTeamImports/i1')));
  });
});

describe('employeeCode', () => {
  it('user tự đặt mã lần đầu OK', async () => {
    await assertSucceeds(selfSet('u1', 'MH1234'));
    await assertSucceeds(getDoc(doc(as('u2'), 'employeeCodes/MH1234')));
  });
  it('mã đã có người dùng → denied', async () => {
    await assertSucceeds(selfSet('u1', 'MH1234'));
    await assertFails(selfSet('u2', 'MH1234'));
  });
  it('đổi mã lần 2 → denied', async () => {
    await assertSucceeds(selfSet('u1', 'MH1234'));
    await assertFails(selfSet('u1', 'MH4321'));
    await assertFails(updateDoc(doc(as('u1'), 'users/u1'), { employeeCode: 'MH4321', employeeCodeSource: 'self', employeeCodeAt: 'x', updatedAt: 'y' }));
  });
  it('ghi employeeCode không kèm employeeCodes doc → denied', async () => {
    await assertFails(selfSet('u1', 'MH1234', null));
  });
  it('tạo employeeCodes riêng lẻ (không kèm update users) → denied (chống giữ chỗ); batch hợp lệ OK', async () => {
    await assertFails(setDoc(doc(as('u1'), 'employeeCodes/MH0099'), EC('u1')));
    await assertSucceeds(selfSet('u1', 'MH0099'));
  });
  it('doc employeeCodes của người khác / mã sai định dạng / thiếu by → denied', async () => {
    await assertFails(selfSet('u1', 'MH1234', EC('u2')));
    await assertFails(selfSet('u1', 'AB1234'));
    await assertFails(selfSet('u1', 'MH1234', { uid: 'u1', source: 'self', at: 'x' }));
    await assertFails(selfSet('u1', 'MH1234', { ...EC('u1'), extra: 1 }));
  });
  it('user ghi employeeCodeSource admin / thêm trường khác → denied', async () => {
    await assertFails(selfSet('u1', 'MH1234', { ...EC('u1'), source: 'admin' }));
    const d = as('u1'); const b = writeBatch(d);
    b.set(doc(d, 'employeeCodes/MH1234'), EC('u1'));
    b.update(doc(d, 'users/u1'), { employeeCode: 'MH1234', employeeCodeSource: 'admin', employeeCodeAt: 'x', updatedAt: 'y' });
    await assertFails(b.commit());
    await assertFails(selfSet('u1', 'MH1234', EC('u1'), { fullName: 'Tên Khác' }));
    await assertFails(selfSet('u1', 'MH1234', EC('u1'), { employeeCodeConflict: { syncCode: 'MH1', at: 'x' } }));
  });
  it('ghi employeeCode qua nhánh tự cập nhật chung → denied (privileged)', async () => {
    await assertFails(updateDoc(doc(as('u1'), 'users/u1'), { employeeCode: 'MH1234' }));
  });
  it('employeeCodes: user không update / delete; admin ghi được', async () => {
    await seed('employeeCodes/MH0001', EC('u1'));
    await assertFails(updateDoc(doc(as('u1'), 'employeeCodes/MH0001'), { uid: 'u2' }));
    await assertFails(deleteDoc(doc(as('u1'), 'employeeCodes/MH0001')));
    await assertFails(setDoc(doc(as('u1'), 'employeeCodes/MH0001'), EC('u1')));
    await assertSucceeds(setDoc(doc(as('adm'), 'employeeCodes/MH0002'), { uid: 'u2', source: 'admin', at: 'x', by: 'adm' }));
    await assertSucceeds(updateDoc(doc(as('adm'), 'employeeCodes/MH0002'), { uid: 'u1' }));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'employeeCodes/MH0001')));
  });
});

describe('coreTeamMeta (MC-23 — mã nghỉ việc)', () => {
  const META = (o: any = {}) => ({ codes: ['MH0098', 'MH0099'], updatedAt: 'x', updatedBy: 'adm', importId: 'imp1', ...o });
  it('đọc: user có profile OK; chưa đăng nhập denied', async () => {
    await seed('coreTeamMeta/retired', META());
    await assertSucceeds(getDoc(doc(as('u1'), 'coreTeamMeta/retired')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'coreTeamMeta/retired')));
  });
  it('user thường / mod / kế toán không ghi được', async () => {
    for (const u of ['u1', 'mod1', 'acc1', 'tb1']) await assertFails(setDoc(doc(as(u), 'coreTeamMeta/retired'), META()));
  });
  it('Admin ghi / ghi đè được', async () => {
    await assertSucceeds(setDoc(doc(as('adm'), 'coreTeamMeta/retired'), META()));
    await assertSucceeds(setDoc(doc(as('adm'), 'coreTeamMeta/retired'), META({ codes: ['MH0001'] })));
  });
  it('key lạ / codes không phải list / quá 5000 bị chặn', async () => {
    await assertFails(setDoc(doc(as('adm'), 'coreTeamMeta/retired'), META({ names: ['x'] })));
    await assertFails(setDoc(doc(as('adm'), 'coreTeamMeta/retired'), META({ codes: 'MH1' })));
    await assertFails(setDoc(doc(as('adm'), 'coreTeamMeta/retired'), META({ codes: Array.from({ length: 5001 }, (_, i) => 'MH' + String(i).padStart(4, '0')) })));
  });
  it('xoá bị chặn (kể cả Admin)', async () => {
    await seed('coreTeamMeta/retired', META());
    await assertFails(deleteDoc(doc(as('adm'), 'coreTeamMeta/retired')));
  });
  it('Admin update employeeCodes thêm name được; user tự tạo employeeCodes có name bị chặn', async () => {
    await seed('employeeCodes/MH0002', { uid: 'u2', source: 'self', at: 'x', by: 'u2' });
    await assertSucceeds(updateDoc(doc(as('adm'), 'employeeCodes/MH0002'), { name: 'Người Mẫu 02', nameAt: 'x', nameBy: 'adm' }));
    await assertFails(selfSet('u1', 'MH1234', { ...EC('u1'), name: 'Tên Tự Đặt' }));
    await assertFails(updateDoc(doc(as('u2'), 'employeeCodes/MH0002'), { name: 'Tên Khác' }));
  });
});
