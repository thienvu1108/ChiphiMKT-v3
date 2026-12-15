import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { employeeCodeStatus, employeeCodeStatusLabel, employeeCodeListFilter, empCodeProfileLine, employeeCodeNotRequired } from '../lib/vnext/employeeCode';
import { canUseCoreFilter, canUseCoreFilterAt, buildCoreTeamIndex, coreStatusOf } from '../lib/vnext/coreTeamIndex';
import {
  normName, normCccd, nameSimilar, reconcileEmployeeCodes, buildReconcileWrites, precheck, parseCoreTeamCccdWorkbook, runIdOf,
  type ReconItem,
} from '../lib/vnext/empCodeReconcile';

describe('employeeCodeStatus / label / list filter', () => {
  it('reconcile-admin tính là verified; chỉ self mới là «tự khai»', () => {
    expect(employeeCodeStatus({ employeeCode: 'MH0001', employeeCodeSource: 'reconcile-admin' })).toBe('verified');
    expect(employeeCodeStatus({ employeeCode: 'MH0001', employeeCodeSource: 'admin' })).toBe('verified');
    expect(employeeCodeStatus({ employeeCode: 'MH0001', employeeCodeSource: 'self' })).toBe('self');
    expect(employeeCodeStatus({ employeeCode: 'MH0001', employeeCodeSource: 'self', employeeCodeConflict: 'MH0002' })).toBe('conflict');
    expect(employeeCodeStatus({})).toBe('none');
  });
  it('label', () => {
    expect(employeeCodeStatusLabel('none')).toBe('Chưa có mã');
    expect(employeeCodeStatusLabel('self')).toBe('tự khai');
    expect(employeeCodeStatusLabel('verified')).toBe('đã xác minh');
    expect(employeeCodeStatusLabel('conflict')).toBe('lệch CCCD');
  });
  it('bộ lọc 7 giá trị', () => {
    const idx = buildCoreTeamIndex([{ projectId: 'p1', members: [{ code: 'MH0001', name: 'A' }] }], []);
    const core = { employeeCode: 'MH0001', employeeCodeSource: 'admin' };
    const out = { employeeCode: 'MH0009', employeeCodeSource: 'self' };
    const none = {};
    const conf = { employeeCode: 'MH0003', employeeCodeSource: 'admin', employeeCodeConflict: 'MH0004' };
    const f = (u: any, v: string) => employeeCodeListFilter(u, idx, v as any);
    expect([f(core, ''), f(none, '')]).toEqual([true, true]);
    expect([f(core, 'has'), f(none, 'has')]).toEqual([true, false]);
    expect([f(core, 'none'), f(none, 'none')]).toEqual([false, true]);
    expect([f(core, 'core'), f(out, 'core'), f(none, 'core')]).toEqual([true, false, false]);
    expect([f(core, 'outside'), f(out, 'outside'), f(none, 'outside')]).toEqual([false, true, false]);
    expect([f(out, 'self'), f(core, 'self'), f(conf, 'self')]).toEqual([true, false, false]);
    expect([f(conf, 'conflict'), f(out, 'conflict')]).toEqual([true, false]);
    expect(employeeCodeListFilter(core, null, 'core')).toBe(false);
  });
  it('coreStatusOf: reconcile-admin không còn «tự khai»', () => {
    const idx = buildCoreTeamIndex([{ projectId: 'p1', members: [{ code: 'MH0001' }] }], [{ id: 'MH0001', uid: 'u1', source: 'reconcile-admin' }, { id: 'MH0002', uid: 'u2', source: 'self' }]);
    expect(coreStatusOf(idx, 'u1', 'p1')).toMatchObject({ status: 'core', selfDeclared: false });
    const idx2 = buildCoreTeamIndex([{ projectId: 'p1', members: [{ code: 'MH0002' }] }], [{ id: 'MH0002', uid: 'u2', source: 'self' }]);
    expect(coreStatusOf(idx2, 'u2', 'p1').selfDeclared).toBe(true);
  });
});

describe('employeeCodeNotRequired (MC-22c)', () => {
  it('vai trò miễn → true; user/gdkd → false', () => {
    for (const role of ['admin', 'super_admin', 'gd_khoi', 'tro_ly_khoi', 'mod']) expect(employeeCodeNotRequired({ role })).toBe(true);
    for (const role of ['user', 'gdkd']) expect(employeeCodeNotRequired({ role })).toBe(false);
    expect(employeeCodeNotRequired({ role: 'user', linkedToUid: 'x' })).toBe(true);
  });
  it("bộ lọc 'none' bỏ qua vai trò không bắt buộc", () => {
    const f = (u: any) => employeeCodeListFilter(u, null, 'none');
    expect([f({ role: 'user' }), f({ role: 'gdkd' }), f({ role: 'admin' }), f({ role: 'gd_khoi' }), f({ role: 'user', employeeCode: 'MH0001' })]).toEqual([true, true, false, false, false]);
  });
});
describe('empCodeProfileLine', () => {
  it('chưa có / tự khai (có gợi ý) / đã xác minh', () => {
    expect(empCodeProfileLine({})).toEqual({ text: 'Mã NV: chưa cập nhật', hint: '' });
    const s = empCodeProfileLine({ employeeCode: 'mh0001', employeeCodeSource: 'self' });
    expect(s.text).toBe('Mã NV: MH0001 · tự khai'); expect(s.hint).toMatch(/CCCD/);
    expect(empCodeProfileLine({ employeeCode: 'MH0001', employeeCodeSource: 'reconcile-admin' })).toEqual({ text: 'Mã NV: MH0001 · đã xác minh', hint: '' });
  });
});

describe('canUseCoreFilterAt', () => {
  it('vai trò quản trị ⇒ mọi màn (canUseCoreFilter giữ nguyên)', () => {
    for (const r of ['admin', 'super_admin', 'mod', 'accountant', 'gd_khoi', 'tro_ly_khoi']) {
      expect(canUseCoreFilter(r)).toBe(true);
      for (const s of ['admin', 'khoi', 'ban', 'phong'] as const) expect(canUseCoreFilterAt(r, s)).toBe(true);
    }
  });
  it('GĐKD chỉ màn Phòng', () => {
    expect(canUseCoreFilter('gdkd')).toBe(false);
    expect(canUseCoreFilterAt('gdkd', 'phong')).toBe(true);
    for (const s of ['admin', 'khoi', 'ban'] as const) expect(canUseCoreFilterAt('gdkd', s)).toBe(false);
  });
  it('Trưởng/Phó Ban chỉ màn Ban', () => {
    expect(canUseCoreFilterAt('user', 'ban', { isBanLeader: true })).toBe(true);
    expect(canUseCoreFilterAt('user', 'ban', { isBanDeputy: true })).toBe(true);
    expect(canUseCoreFilterAt('truong_ban_kd', 'ban')).toBe(true);
    expect(canUseCoreFilterAt('pho_ban_kd', 'ban')).toBe(true);
    expect(canUseCoreFilterAt('user', 'phong', { isBanLeader: true })).toBe(false);
    expect(canUseCoreFilterAt('truong_ban_kd', 'khoi')).toBe(false);
  });
  it('user thường không bao giờ', () => {
    for (const s of ['admin', 'khoi', 'ban', 'phong'] as const) expect(canUseCoreFilterAt('user', s)).toBe(false);
    expect(canUseCoreFilterAt(undefined, 'ban')).toBe(false);
  });
});

describe('normName / normCccd / nameSimilar', () => {
  it('normName', () => {
    expect(normName('  Nguyễn  Đức-Anh. ')).toBe('nguyen duc anh');
    expect(normName(null)).toBe('');
  });
  it('normCccd', () => {
    expect(normCccd('001 000 000 011')).toBe('001000000011');
    expect(normCccd('1000000011')).toBe('001000000011');
    expect(normCccd('10000000011')).toBe('010000000011');
    expect(normCccd('12345678')).toBe('012345678');
    expect(normCccd('')).toBe('');
  });
  it('nameSimilar', () => {
    expect(nameSimilar('van a nguyen', 'nguyen van a')).toBe(true);
    expect(nameSimilar('nguyen van a', 'nguyen thi b a')).toBe(true);
    expect(nameSimilar('nguyen a', 'nguyen van a')).toBe(true);
    expect(nameSimilar('nguyen van a', 'tran van b')).toBe(false);
  });
});

const C = (n: number) => '0010000000' + String(n).padStart(2, '0');
const users = [
  { uid: 'u1', fullName: 'Nguyễn Văn An', employeeCode: 'MH0001', employeeCodeSource: 'self' },          // a verifySelf
  { uid: 'u2', fullName: 'Trần Thị Bình', employeeCode: 'MH0002', employeeCodeSource: 'admin' },        // b flag (sheet nói MH0099)
  { uid: 'u3', fullName: 'Lê Văn Cường' },                                                              // c assignExact MH0003
  { uid: 'u4', fullName: 'Phạm Dũng' },                                                                 // d assignReview (tên gần giống) MH0004
  { uid: 'u5', fullName: 'Hoàng Em' },                                                                  // e name diff
  { uid: 'u6', fullName: 'Vũ Giang' },                                                                  // f name only
  { uid: 'u7', fullName: 'Đỗ Hải' }, { uid: 'u8', fullName: 'Đỗ Hải' },                                 // multi uid same cccd
  { uid: 'u9', fullName: 'Mai Khánh' },                                                                 // retired
  { uid: 'u10', fullName: 'Ngô Lan' },                                                                  // code_taken
  { uid: 'u11', fullName: 'Linked Man', linkedToUid: 'u1' },                                            // linked
  { uid: 'u12', fullName: 'Bùi Minh' },                                                                 // bad code
  { uid: 'u13', fullName: 'Cao Nam' },                                                                  // conflict_multi (2 mã)
];
const kyc = [
  { uid: 'u1', cccd: C(1), fullName: 'Nguyễn Văn An' }, { uid: 'u2', cccd: C(2) }, { uid: 'u3', cccd: C(3) }, { uid: 'u4', cccd: C(4) },
  { uid: 'u5', cccd: C(5) }, { uid: 'u7', cccd: C(7) }, { uid: 'u8', cccd: C(7) }, { uid: 'u9', cccd: C(9) }, { uid: 'u10', cccd: C(10) },
  { uid: 'u11', cccd: C(11) }, { uid: 'u12', cccd: C(12) }, { uid: 'u13', cccd: C(13) },
];
const sheet = [
  { code: 'MH0001', name: 'Nguyen Van An', cccd: C(1) },
  { code: 'MH0099', name: 'Trần Thị Bình', cccd: C(2) },
  { code: 'MH0003', name: 'Lê Văn Cường', cccd: C(3) },
  { code: 'MH0004', name: 'Dũng Phạm', cccd: C(4) },
  { code: 'MH0005', name: 'Tên Khác Hẳn', cccd: C(5) },
  { code: 'MH0006', name: 'Vũ Giang', cccd: '' },
  { code: 'MH0007', name: 'Đỗ Hải', cccd: C(7) },
  { code: 'MH0008', name: 'Mai Khánh', cccd: C(9) },
  { code: 'MH0010', name: 'Ngô Lan', cccd: C(10) },
  { code: 'MH0011', name: 'Linked Man', cccd: C(11) },
  { code: 'XX12', name: 'Bùi Minh', cccd: C(12) },
  { code: 'MH0013', name: 'Cao Nam', cccd: C(13) }, { code: 'MH0014', name: 'Cao Nam', cccd: C(13) },
  { code: 'MH0020', name: 'Không Ai', cccd: C(20) },
  { code: '', name: '', cccd: '' },
];
const run = () => reconcileEmployeeCodes({
  sheetRows: sheet, retiredCodes: new Set(['MH0008']), users, kyc,
  codeDocs: [{ id: 'MH0010', uid: 'someone', source: 'admin' }],
});

describe('reconcileEmployeeCodes', () => {
  const r = run();
  it('a) verifySelf', () => expect(r.verifySelf.map((i) => [i.uid, i.code])).toEqual([['u1', 'MH0001']]));
  it('a2) verifySelf khi tên khác hẳn nhưng CCCD + mã khớp', () => {
    const rr = reconcileEmployeeCodes({
      sheetRows: [{ code: 'MH0030', name: 'Tên Hoàn Toàn Khác', cccd: C(30) }],
      users: [{ uid: 'u30', fullName: 'Nguyễn Zed', employeeCode: 'MH0030', employeeCodeSource: 'self' }],
      kyc: [{ uid: 'u30', cccd: C(30) }], codeDocs: [],
    });
    expect(rr.verifySelf.map((i) => [i.uid, i.code, i.reason])).toEqual([['u30', 'MH0030', 'CCCD_NAME_DIFFERENT']]);
    expect(rr.suggestNameDiff).toHaveLength(0);
  });
  it('b) flagConflict KHÔNG đổi mã, code = mã theo CCCD', () => expect(r.flagConflict.map((i) => [i.uid, i.code])).toEqual([['u2', 'MH0099']]));
  it('c) assignExact', () => expect(r.assignExact.map((i) => [i.uid, i.code])).toEqual([['u3', 'MH0003']]));
  it('d) assignReview (tên gần giống)', () => expect(r.assignReview.map((i) => [i.uid, i.code])).toEqual([['u4', 'MH0004']]));
  it('e) suggestNameDiff chỉ gợi ý', () => expect(r.suggestNameDiff.map((i) => i.uid)).toEqual(['u5']));
  it('f) suggestNameOnly chỉ gợi ý', () => expect(r.suggestNameOnly.map((i) => i.uid)).toEqual(['u6']));
  it('g) skipped', () => {
    expect(r.counts.skipped.multi_uid_same_cccd).toBe(1);
    expect(r.counts.skipped.retired).toBe(1);
    expect(r.counts.skipped.code_taken).toBe(1);
    expect(r.counts.skipped.linked_or_merged).toBe(1);
    expect(r.counts.skipped.bad_code).toBe(1);
    expect(r.counts.skipped.conflict_multi).toBe(2) // đếm theo dòng sheet (2 dòng của u13);
  });
  it('counts', () => {
    expect(r.counts).toMatchObject({ verifySelf: 1, flagConflict: 1, assignExact: 1, assignReview: 1, suggestNameDiff: 1, suggestNameOnly: 1, usersWithCode: 2, usersWithoutCode: 10 });
  });
  it('không có CCCD trong bất kỳ item nào', () => {
    const all = JSON.stringify(r);
    expect(all).not.toMatch(/0010000000\d\d/);
  });
  it('mỗi uid tối đa 1 lần trong nhóm ghi được', () => {
    const uids = [...r.verifySelf, ...r.flagConflict, ...r.assignExact, ...r.assignReview].map((i) => i.uid);
    expect(new Set(uids).size).toBe(uids.length);
  });
  it('mã đã có user giữ ⇒ code_taken', () => {
    const rr = reconcileEmployeeCodes({
      sheetRows: [{ code: 'MH0003', name: 'Lê Văn Cường', cccd: C(3) }], users: [...users, { uid: 'ux', fullName: 'Khác', employeeCode: 'MH0003', employeeCodeSource: 'admin' }], kyc, codeDocs: [],
    });
    expect(rr.assignExact).toHaveLength(0);
    expect(rr.counts.skipped.code_taken).toBe(1);
  });
});

describe('precheck + buildReconcileWrites', () => {
  const ctx = { actorUid: 'adm', actorName: 'Admin Giả', nowIso: '2026-12-14T00:00:00.000Z', runId: 'rc-20261214000000' };
  const item = (kind: ReconItem['kind'], uid: string, code: string): ReconItem => ({ uid, code, kind, sheetName: 'X' });
  it('assign: an toàn khi chưa có mã & codeDoc chưa tồn tại', () => {
    const it1 = item('assignExact', 'u3', 'MH0003');
    expect(precheck(it1, { user: { uid: 'u3' }, codeDoc: null })).toBe('');
    const w = buildReconcileWrites(it1, ctx, { user: { uid: 'u3' }, codeDoc: null });
    expect(w.user.data).toMatchObject({ employeeCode: 'MH0003', employeeCodeSource: 'reconcile-admin', employeeCodeReconRunId: ctx.runId });
    expect(w.codeDoc).toMatchObject({ path: 'employeeCodes/MH0003', op: 'create', data: { uid: 'u3', source: 'reconcile-admin', by: 'adm' } });
    expect(w.audit.data).toMatchObject({ action: 'EMPCODE_RECONCILE', userId: 'adm', targetUid: 'u3', kind: 'assignExact', code: 'MH0003', prev: { employeeCode: null, codeDocExisted: false } });
    expect(JSON.stringify(w)).not.toMatch(/cccd|email/i);
  });
  it('assign bị chặn khi user đã có mã / mã có chủ', () => {
    const it1 = item('assignReview', 'u3', 'MH0003');
    expect(precheck(it1, { user: { employeeCode: 'MH0050' }, codeDoc: null })).toMatch(/đã có mã/);
    expect(precheck(it1, { user: {}, codeDoc: { uid: 'z' } })).toMatch(/có người giữ/);
    expect(precheck(it1, { user: null, codeDoc: null })).toMatch(/Không tìm thấy/);
    expect(precheck(it1, { user: { linkedToUid: 'x' }, codeDoc: null })).toMatch(/liên kết/);
  });
  it('verifySelf', () => {
    const it1 = item('verifySelf', 'u1', 'MH0001');
    const cur = { user: { employeeCode: 'MH0001', employeeCodeSource: 'self' }, codeDoc: { uid: 'u1', source: 'self' } };
    expect(precheck(it1, cur)).toBe('');
    const w = buildReconcileWrites(it1, ctx, cur);
    expect(w.user.data).toMatchObject({ employeeCodeSource: 'reconcile-admin', employeeCodeVerifiedBy: 'adm' });
    expect(w.user.data.employeeCode).toBeUndefined();
    expect(w.codeDoc).toMatchObject({ op: 'update', data: { source: 'reconcile-admin', prevSource: 'self' } });
    expect(w.audit.data.prev).toMatchObject({ employeeCodeSource: 'self', codeDocExisted: true, codeDocSource: 'self' });
    expect(precheck(it1, { ...cur, user: { employeeCode: 'MH0001', employeeCodeSource: 'admin' } })).toMatch(/tự khai/);
    expect(precheck(it1, { ...cur, user: { employeeCode: 'MH0002', employeeCodeSource: 'self' } })).toMatch(/thay đổi/);
  });
  it('flagConflict không đổi employeeCode', () => {
    const it1 = item('flagConflict', 'u2', 'MH0099');
    const cur = { user: { employeeCode: 'MH0002', employeeCodeSource: 'admin' }, codeDoc: { uid: 'u2' } };
    expect(precheck(it1, cur)).toBe('');
    const w = buildReconcileWrites(it1, ctx, cur);
    expect(w.user.data).toMatchObject({ employeeCodeConflict: 'MH0099', employeeCodeConflictBy: 'adm' });
    expect(w.user.data.employeeCode).toBeUndefined();
    expect(w.codeDoc).toBeUndefined();
    expect(precheck(it1, { ...cur, user: { employeeCode: 'MH0002', employeeCodeConflict: 'MH0098' } })).toMatch(/cờ lệch/);
  });
  it('gợi ý không ghi được', () => expect(precheck(item('suggestNameOnly', 'u6', 'MH0006'), { user: {}, codeDoc: null })).toMatch(/gợi ý/));
  it('runIdOf', () => expect(runIdOf(new Date(2026, 11, 14, 9, 5, 3))).toBe('rc-20261214090503'));
});

describe('parseCoreTeamCccdWorkbook', () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Mã số nhân viên', 'Tên nhân viên', 'SỐ CCCD', 'Dự án'],
    ['mh.0003', 'Lê Văn Cường', '1000000003', 'DA1'],
    ['MH0004', 'Phạm Dũng', '001000000004', 'DA1'],
    ['', '', '', ''],
  ]), 'DS CORE TEAM');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Mã số nhân viên', 'Tên'], ['MH0008', 'X']]), 'DS ĐÃ NGHỈ VIỆC');
  it('đọc code/name/cccd + retired', () => {
    const p = parseCoreTeamCccdWorkbook(XLSX, wb);
    expect(p.errors).toEqual([]);
    expect(p.rows).toEqual([
      { code: 'MH0003', name: 'Lê Văn Cường', cccd: '001000000003' },
      { code: 'MH0004', name: 'Phạm Dũng', cccd: '001000000004' },
    ]);
    expect([...p.retiredCodes]).toEqual(['MH0008']);
  });
  it('CCCD không lọt vào item kết quả', () => {
    const p = parseCoreTeamCccdWorkbook(XLSX, wb);
    const r = reconcileEmployeeCodes({ sheetRows: p.rows, retiredCodes: p.retiredCodes, users: users.slice(2, 4), kyc: kyc.slice(2, 4), codeDocs: [] });
    expect(r.assignExact.length + r.assignReview.length).toBe(2);
    expect(JSON.stringify(r)).not.toMatch(/00100000000\d/);
  });
  it('thiếu tab / cột ⇒ errors', () => {
    const w2 = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w2, XLSX.utils.aoa_to_sheet([['A']]), 'Khác');
    expect(parseCoreTeamCccdWorkbook(XLSX, w2).errors.length).toBe(1);
    const w3 = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w3, XLSX.utils.aoa_to_sheet([['Mã số nhân viên', 'Tên nhân viên']]), 'DS CORE TEAM');
    expect(parseCoreTeamCccdWorkbook(XLSX, w3).errors[0]).toMatch(/cccd/);
  });
});

import { filterBlocksByKeep } from '../lib/vnext/weeklyCore';
describe('filterBlocksByKeep (lọc Core team ở báo cáo tuần)', () => {
  const proj = (projectId: string, ns: number, cum: number, over = false) => ({ projectId, ns, cum, dotCost: cum / 2, leads: 2, interested: 1, closedUnits: 0, over, pct: null, cpl: null }) as any;
  const blocks: any[] = [{ blockId: 'b1', cum: 0, dotCost: 0, leads: 0, interested: 0, closedUnits: 0, ns: 0, over: 0, submitted: 2, expected: 2, dotsSubmitted: 3, teams: [{
    teamId: 't1', cum: 0, dotCost: 0, leads: 0, interested: 0, closedUnits: 0, ns: 0, over: 0, submitted: 2, expected: 2, dotsSubmitted: 3,
    users: [
      { uid: 'u1', name: 'A', submitted: true, dotsSubmitted: 2, cum: 300, dotCost: 150, leads: 4, interested: 2, closedUnits: 0, ns: 1000, over: 1, projects: [proj('p1', 500, 100), proj('p2', 500, 200, true)], missing: [] },
      { uid: 'u2', name: 'B', submitted: true, dotsSubmitted: 1, cum: 50, dotCost: 25, leads: 2, interested: 1, closedUnits: 0, ns: 100, over: 0, projects: [proj('p2', 100, 50)], missing: [] },
    ] }] }];
  const keepCore = (uid: string, pid: string) => uid === 'u1' && pid === 'p1';
  it('giữ dòng con khớp, bỏ người không còn dòng, tính lại tổng', () => {
    const r = filterBlocksByKeep(blocks, keepCore);
    expect(r.blocks[0].teams[0].users.map((u) => u.uid)).toEqual(['u1']);
    expect(r.blocks[0].teams[0].users[0].projects.map((p) => p.projectId)).toEqual(['p1']);
    expect(r.total).toMatchObject({ cum: 100, ns: 500, expected: 1, submitted: 1, over: 0 });
    expect(blocks[0].teams[0].users).toHaveLength(2); // không đổi dữ liệu gốc
  });
  it('không dòng nào khớp ⇒ rỗng', () => {
    expect(filterBlocksByKeep(blocks, () => false).blocks).toEqual([]);
  });
});
