/** MC-16b: Mod đọc userKyc (xuất Excel NT kèm CCCD/STK) + ns_lines theo kỳ. Dữ liệu GIẢ. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, getDocs, collection, query, where } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
const RULES = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
const [H, P] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid, { email: uid + '@x.com', email_verified: true }).firestore();
const seed = (p: string, d: any) => env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), p), d); });
const OK = { vnOnboarding: { status: 'approved' } };
const K = (uid: string) => ({ uid, cccd: '001099012345', bankAccount: '0123456789', bankName: 'Ngân hàng Mẫu', accountHolder: 'NGUYEN VAN ' + uid.toUpperCase(), fullName: 'N ' + uid, updatedAt: 'x', updatedBy: uid });
beforeAll(async () => { env = await initializeTestEnvironment({ projectId: 'demo-mc16-mod', firestore: { rules: RULES, host: H, port: Number(P) } }); });
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await seed('blocks/B1', { name: 'Khối 1', blockCode: 'E01', directorUid: 'gdk', assistantUids: [] });
  await seed('blocks/B2', { name: 'Khối 2', blockCode: 'E02', directorUid: 'gdk2', assistantUids: [] });
  await seed('teams/T1', { name: 'MAY-01', teamCode: 'E01.1', blockId: 'B1', gdkdUids: ['g1'] });
  for (const [u, r] of [['adm', 'admin'], ['sa', 'super_admin'], ['mod', 'mod'], ['kt', 'accountant'], ['gdk', 'gd_khoi'], ['gdk2', 'gd_khoi']]) await seed('users/' + u, { uid: u, role: r, email: u + '@x.com' });
  await seed('users/g1', { ...OK, uid: 'g1', role: 'gdkd', email: 'g1@x.com', teamId: 'T1' });
  await seed('users/u1', { ...OK, uid: 'u1', role: 'user', email: 'u1@x.com', teamId: 'T1' });
  await seed('users/u2', { ...OK, uid: 'u2', role: 'user', email: 'u2@x.com', teamId: 'T1' });
  await seed('userKyc/u1', K('u1'));
  await seed('ns_lines/l1', { period: '2026-11', kind: 'user', teamId: 'T1', blockId: 'B1', projectId: 'P1', ownerUid: 'u1', ownerName: 'U1', amount: 1000000 });
});
describe('MC-16b userKyc / ns_lines cho Mod', () => {
  it('userKyc người khác: Mod / Admin / Super Admin / Kế toán ALLOW', async () => {
    for (const u of ['mod', 'adm', 'sa', 'kt']) await assertSucceeds(getDoc(doc(as(u), 'userKyc/u1')));
  });
  it('userKyc người khác: GĐKD / user khác / GĐ Khối Khối khác DENY', async () => {
    for (const u of ['g1', 'u2', 'gdk2']) await assertFails(getDoc(doc(as(u), 'userKyc/u1')));
  });
  it('Mod list collection userKyc được; GĐKD thì không', async () => {
    await assertSucceeds(getDocs(collection(as('mod'), 'userKyc')));
    await assertFails(getDocs(collection(as('g1'), 'userKyc')));
  });
  it('Mod không ghi userKyc của người khác', async () => {
    await assertFails(setDoc(doc(as('mod'), 'userKyc/u1'), K('u1')));
  });
  it('ns_lines query where period in [...]: Mod ALLOW', async () => {
    await assertSucceeds(getDocs(query(collection(as('mod'), 'ns_lines'), where('period', 'in', ['2026-11', '2026-12']))));
  });
});
