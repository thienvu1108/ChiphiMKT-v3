import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  parseCoreTeamWorkbook, mapSheetProjects, mapSheetAliases, squashText, buildCoreTeamDocs, diffCoreTeam, addMember, updateMember, removeMember,
  findCodeInOtherProjects, coreTeamRowsWithStatus, type Member,
} from '../lib/vnext/coreTeam';

// Toàn bộ dữ liệu GIẢ.
const FAKE_CCCD = '079012345678'; const FAKE_PHONE = '0900000001';
function wb(opts: { reorder?: boolean; extraCol?: boolean } = {}) {
  const head = ['STT', 'Mã số nhân viên', 'Tên nhân viên', 'SỐ CCCD', 'Số điện thoại', 'Mã phòng Kinh doanh', 'Mã Khối Kinh doanh', 'Dự án', 'Ban Kinh doanh'];
  const data: any[][] = [
    [1, 'MH0001', 'Nguyễn Văn Mẫu 01', FAKE_CCCD, FAKE_PHONE, 'P01', 'K1', 'Dự án Alpha', 'Ban 1'],
    [2, ' mh.0002 ', 'Trần Thị Mẫu 02', FAKE_CCCD, FAKE_PHONE, 'P01', 'K1', 'Dự án Alpha', 'Ban 1'],
    [3, 'MH0002', 'Trần Thị Mẫu 02', FAKE_CCCD, FAKE_PHONE, 'P01', 'K1', 'Dự án Alpha', 'Ban 1'], // trùng trong cùng dự án
    [4, 'MH0003', 'Lê Mẫu 03', FAKE_CCCD, FAKE_PHONE, 'P02', 'K1', 'Dự án Alpha', 'Ban 1'],
    [5, 'MH0003', 'Lê Mẫu 03', FAKE_CCCD, FAKE_PHONE, 'P02', 'K1', 'Dự án Beta', 'Ban 2'], // nhiều dự án
    [6, 'MH0004', 'Phạm Mẫu 04', FAKE_CCCD, FAKE_PHONE, 'P03', 'K2', 'Dự án Beta', 'Ban 2'],
    [7, 'MH0004', 'Phạm Mẫu 4B', FAKE_CCCD, FAKE_PHONE, 'P03', 'K2', 'Dự án Beta', 'Ban 2'], // nhiều tên
    [8, '', 'Không Mã 05', FAKE_CCCD, FAKE_PHONE, 'P03', 'K2', 'Dự án Beta', 'Ban 2'], // thiếu mã
    [9, 'XX12', 'Sai Mã 06', FAKE_CCCD, FAKE_PHONE, 'P03', 'K2', 'Dự án Beta', 'Ban 2'], // sai định dạng
    [10, 'MH0099', 'Đã Nghỉ 07', FAKE_CCCD, FAKE_PHONE, 'P03', 'K2', 'Dự án Beta', 'Ban 2'], // nghỉ việc
    [11, 'MH0005', 'Ở Dự Án Lạ', FAKE_CCCD, FAKE_PHONE, 'P04', 'K3', 'Dự án Lạ', 'Ban 3'],
    ['', '', '', '', '', '', '', '', ''], // dòng trống
  ];
  const withExtra = (r: any[]) => (opts.extraCol ? [...r, r === head ? '' : 'ghi chú giả'] : r);
  let h = head; let rows = data;
  if (opts.reorder) { // đảo thứ tự cột
    const order = [8, 7, 2, 1, 4, 3, 6, 5, 0];
    h = order.map((i) => head[i]); rows = data.map((r) => order.map((i) => r[i]));
  }
  const core = XLSX.utils.aoa_to_sheet([withExtra(h), ...rows.map(withExtra)]);
  const supp = XLSX.utils.aoa_to_sheet([['Dự án', 'Mức']]);
  const ret = XLSX.utils.aoa_to_sheet([['STT', 'Mã số nhân viên', 'Tên nhân viên', 'Số điện thoại', 'Dự án', 'Ghi chú'], [1, 'mh0099', 'Đã Nghỉ 07', FAKE_PHONE, 'Dự án Beta', '']]);
  const w = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(w, core, 'DS CORE TEAM');
  XLSX.utils.book_append_sheet(w, supp, 'MỨC HỖ TRỢ MKT');
  XLSX.utils.book_append_sheet(w, ret, 'DS ĐÃ NGHỈ VIỆC');
  return w;
}
const PROJECTS = [{ id: 'PA', name: 'Dự án Alpha' }, { id: 'PB', name: ' dự án  BETA ' }, { id: 'PX', name: 'Đã Xoá', deleted: true }];

describe('parseCoreTeamWorkbook', () => {
  it('đọc theo tên header, không chứa CCCD/SĐT', () => {
    const r = parseCoreTeamWorkbook(XLSX, wb());
    expect(r.rows).toHaveLength(11);
    expect(r.warnings.emptyRows).toBe(1);
    expect(r.warnings.missingCode).toBe(1);
    expect(r.warnings.errors).toEqual([]);
    expect(r.rows[1].code).toBe('MH0002');
    const json = JSON.stringify([...r.rows, [...r.retiredCodes]]);
    expect(json).not.toContain(FAKE_CCCD); expect(json).not.toContain(FAKE_PHONE);
    expect(json.toLowerCase()).not.toContain('cccd'); expect(json.toLowerCase()).not.toContain('phone');
    expect(Object.keys(r.rows[0]).sort()).toEqual(['banName', 'code', 'deptCode', 'khoiCode', 'name', 'sheetProjectName']);
    expect([...r.retiredCodes]).toEqual(['MH0099']);
  });
  it('header đảo thứ tự + cột thứ 10 thừa vẫn parse đúng', () => {
    const a = parseCoreTeamWorkbook(XLSX, wb());
    const b = parseCoreTeamWorkbook(XLSX, wb({ reorder: true, extraCol: true }));
    expect(b.rows).toEqual(a.rows);
  });
  it('thiếu tab / thiếu cột → errors', () => {
    const w = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([['A', 'B']]), 'Sheet1');
    expect(parseCoreTeamWorkbook(XLSX, w).warnings.errors[0]).toMatch(/CORE TEAM/);
    const w2 = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(w2, XLSX.utils.aoa_to_sheet([['Mã số nhân viên', 'Tên nhân viên']]), 'ds core team');
    expect(parseCoreTeamWorkbook(XLSX, w2).warnings.errors[0]).toMatch(/thiếu cột/);
  });
});

describe('mapSheetProjects', () => {
  it('exact / ambiguous / none (không đoán)', () => {
    const m = mapSheetProjects(['dự án alpha', 'Dự án Beta', 'Trùng', 'Du an Alpha', 'Đã Xoá', 'Không có'], [...PROJECTS, { id: 'T1', name: 'Trùng' }, { id: 'T2', name: 'trùng' }]);
    expect(m['dự án alpha']).toMatchObject({ projectId: 'PA', reason: 'exact' });
    expect(m['Dự án Beta']).toMatchObject({ projectId: 'PB', reason: 'exact' });
    expect(m['Trùng']).toEqual({ projectId: null, candidates: ['T1', 'T2'], reason: 'ambiguous' });
    expect(m['Du an Alpha']).toEqual({ projectId: null, candidates: ['PA'], reason: 'ambiguous' });
    expect(m['Đã Xoá'].reason).toBe('none');
    expect(m['Không có']).toEqual({ projectId: null, candidates: [], reason: 'none' });
  });
});

describe('buildCoreTeamDocs', () => {
  const parsed = parseCoreTeamWorkbook(XLSX, wb());
  const map = mapSheetProjects([...new Set(parsed.rows.map((r) => r.sheetProjectName))], PROJECTS);
  const res = buildCoreTeamDocs(parsed.rows, map, parsed.retiredCodes);
  it('gộp trùng, loại nghỉ việc, giữ mã ở cả 2 dự án', () => {
    expect(res.docs.PA.map((m) => m.code)).toEqual(['MH0001', 'MH0002', 'MH0003']);
    expect(res.docs.PB.map((m) => m.code)).toEqual(['MH0003', 'MH0004', '', 'XX12']);
    expect(res.excludedRetired).toBe(1);
    expect(res.docs.PA.every((m) => m.source === 'import')).toBe(true);
  });
  it('cảnh báo', () => {
    const w = res.warnings;
    expect(w.multiProject).toEqual([{ code: 'MH0003', projectIds: ['PA', 'PB'] }]);
    expect(w.multiName).toEqual([{ code: 'MH0004', names: ['Phạm Mẫu 04', 'Phạm Mẫu 4B'] }]);
    expect(w.missingCode).toBe(1);
    expect(w.invalidCode).toEqual(['XX12']);
    expect(w.unmapped).toEqual(['Dự án Lạ']);
  });
  it('mapping dạng giá trị đơn giản; Bỏ qua = null', () => {
    const r = buildCoreTeamDocs(parsed.rows, { 'Dự án Alpha': 'PA', 'Dự án Beta': null, 'Dự án Lạ': null }, parsed.retiredCodes);
    expect(Object.keys(r.docs)).toEqual(['PA']);
  });
});

describe('diffCoreTeam', () => {
  const M = (code: string, name: string, extra: Partial<Member> = {}): Member => ({ code, name, deptCode: 'P1', khoiCode: 'K1', banName: 'Ban 1', source: 'import', ...extra });
  it('added / removed / changed / manualEdited / giữ nguyên', () => {
    const cur = {
      PA: { members: [M('MH0001', 'A'), M('MH0002', 'B'), M('MH0003', 'C')] },
      PB: { members: [M('MH0009', 'Z', { source: 'manual' })] },
      PC: { members: [M('MH0010', 'Y')] },
    };
    const next = { PA: [M('MH0001', 'A'), M('MH0002', 'B mới'), M('MH0004', 'D')], PB: [M('MH0009', 'Z')], PN: [M('MH0020', 'N')] };
    const d = diffCoreTeam(cur, next);
    expect(d.projects.PA.added.map((m) => m.code)).toEqual(['MH0004']);
    expect(d.projects.PA.removed.map((m) => m.code)).toEqual(['MH0003']);
    expect(d.projects.PA.changed.map((c) => c.after.name)).toEqual(['B mới']);
    expect(d.projects.PA.manualEdited).toBe(false);
    expect(d.projects.PB.manualEdited).toBe(true);
    expect(d.projects.PN).toMatchObject({ manualEdited: false });
    expect(d.projects.PN.added).toHaveLength(1);
    expect(d.keptNotInFile).toEqual(['PC']);
    expect(diffCoreTeam({ PA: { members: [], manualEditedAt: 'x' } }, { PA: [] }).projects.PA.manualEdited).toBe(true);
  });
});

describe('add / update / remove / findCodeInOtherProjects', () => {
  const base: Member[] = [];
  const a = addMember(base, { code: ' mh.0001', name: ' Nguyễn Văn Mẫu 01 ', deptCode: 'P1' }, 'u1', 't1');
  it('thêm', () => {
    expect(a).toEqual([{ code: 'MH0001', name: 'Nguyễn Văn Mẫu 01', deptCode: 'P1', khoiCode: '', banName: '', source: 'manual', updatedAt: 't1', updatedBy: 'u1' }]);
    expect(base).toHaveLength(0);
    expect(() => addMember(a, { code: 'MH0001', name: 'X' }, 'u', 't')).toThrow(/đã có/);
    expect(() => addMember(a, { code: 'MH1', name: 'X' }, 'u', 't')).toThrow(/Mã nhân viên dạng/);
    expect(() => addMember(a, { code: 'MH0002', name: ' ' }, 'u', 't')).toThrow(/họ tên/);
  });
  it('sửa (đổi mã cũng validate) / xoá', () => {
    const b = addMember(a, { code: 'MH0002', name: 'B' }, 'u1', 't2');
    const c = updateMember(b, 'MH0001', { code: 'mh0003', name: 'Mẫu 03' }, 'u2', 't3');
    expect(c.map((m) => m.code)).toEqual(['MH0003', 'MH0002']);
    expect(c[0].updatedBy).toBe('u2');
    expect(() => updateMember(b, 'MH0001', { code: 'MH0002', name: 'x' }, 'u', 't')).toThrow(/đã có/);
    expect(() => updateMember(b, 'MH0001', { code: 'bad', name: 'x' }, 'u', 't')).toThrow();
    expect(() => updateMember(b, 'MH7777', { code: 'MH0009', name: 'x' }, 'u', 't')).toThrow(/Không tìm thấy/);
    expect(removeMember(b, 'mh0001').map((m) => m.code)).toEqual(['MH0002']);
  });
  it('findCodeInOtherProjects', () => {
    const all = { PA: { members: a }, PB: { members: a }, PC: { members: [] } };
    expect(findCodeInOtherProjects('MH0001', all, 'PA')).toEqual(['PB']);
    expect(findCodeInOtherProjects('MH0001', all, 'PZ')).toEqual(['PA', 'PB']);
    expect(findCodeInOtherProjects('', all, 'PA')).toEqual([]);
  });
});

describe('coreTeamRowsWithStatus', () => {
  const mem = (code: string): Member => ({ code, name: 'Mẫu ' + code, deptCode: '', khoiCode: '', banName: '', source: 'import' });
  it('Đã có / Chưa có / tự khai / admin / lệch mã', () => {
    const idx = { MH0001: { uid: 'u1', source: 'self' }, MH0002: { uid: 'u2', source: 'admin' }, MH0003: { uid: 'u3', source: 'self' } };
    const users = [{ uid: 'u1', fullName: 'Nguyễn Văn Mẫu 01', email: 'a@x.test' }, { id: 'u3', employeeCodeConflict: { syncCode: 'MH0009', at: 'x' } }];
    const rows = coreTeamRowsWithStatus([mem('MH0001'), mem('MH0002'), mem('MH0003'), mem('MH0004'), mem('')], idx, users);
    expect(rows.map((r) => r.status)).toEqual(['Đã có tài khoản', 'Đã có tài khoản', 'Đã có tài khoản', 'Chưa có tài khoản trên hệ thống', 'Chưa có tài khoản trên hệ thống']);
    expect(rows[0]).toMatchObject({ selfDeclared: true, verified: false, accountName: 'Nguyễn Văn Mẫu 01', accountEmail: 'a@x.test' });
    expect(rows[1]).toMatchObject({ verified: true, selfDeclared: false, uid: 'u2', accountName: undefined });
    expect(rows[2].conflict).toBe(true);
    expect(rows[3].hasAccount).toBe(false);
  });
  it('dự phòng theo users.employeeCode khi chưa có employeeCodes', () => {
    const rows = coreTeamRowsWithStatus([mem('MH0007')], {}, [{ uid: 'u7', employeeCode: 'MH0007', employeeCodeSource: 'cccd-sync' }]);
    expect(rows[0]).toMatchObject({ hasAccount: true, verified: true, uid: 'u7' });
  });
});

describe('thành viên không mã (từ file)', () => {
  const ms: Member[] = [
    { code: '', name: 'Không Mã A', deptCode: '', khoiCode: '', banName: '', source: 'import' },
    { code: '', name: 'Không Mã B', deptCode: '', khoiCode: '', banName: '', source: 'import' },
  ];
  it('xoá / sửa theo họ tên, không ảnh hưởng dòng khác', () => {
    expect(removeMember(ms, '', 'không mã a').map((m) => m.name)).toEqual(['Không Mã B']);
    const u = updateMember(ms, '', { code: 'MH0100', name: 'Không Mã A' }, 'u', 't', 'Không Mã A');
    expect(u.map((m) => m.code)).toEqual(['MH0100', '']);
  });
});

describe('MC-19c khớp gọn + 1 tên file → nhiều dự án', () => {
  const P = [
    { id: 'V1', name: 'VINHOMES SAIGON PARK' }, { id: 'V2', name: 'VINHOMES SAIGON PARK - CT' },
    { id: 'M1', name: 'MASTERI SKY  QUARTER' },
    { id: 'MP', name: 'MAISON PRIVÉE' }, { id: 'WC', name: 'THE WINSOR COLLECTION' },
  ];
  it('SÀI GÒN PARK tự khớp SAIGON PARK, không khớp - CT', () => {
    const m = mapSheetProjects(['VINHOMES SÀI GÒN PARK', 'VINHOMES SÀI GÒN PARK - CT', 'MASTERI SKY QUARTER', 'Vinhomes Saigon-Park.'], P);
    expect(m['VINHOMES SÀI GÒN PARK']).toMatchObject({ projectId: 'V1', reason: 'normalized' });
    expect(m['VINHOMES SÀI GÒN PARK - CT']).toMatchObject({ projectId: 'V2', reason: 'normalized' });
    expect(m['MASTERI SKY QUARTER']).toMatchObject({ projectId: 'M1' });
    expect(m['Vinhomes Saigon-Park.']).toMatchObject({ projectId: 'V1', reason: 'normalized' });
    expect(squashText('SAIGON PARK')).not.toBe(squashText('SAIGON PARK - CT'));
  });
  it('khớp gọn nhiều dự án → ambiguous', () => {
    const m = mapSheetProjects(['A B'], [{ id: '1', name: 'A-B' }, { id: '2', name: 'A.B' }]);
    expect(m['A B']).toEqual({ projectId: null, candidates: ['1', '2'], reason: 'ambiguous' });
  });
  const SN = 'Maison Privee + The Windsor Collection';
  const rows = (n = 15) => Array.from({ length: n }, (_, i) => ({ code: 'MH' + String(1000 + i), name: 'Mẫu ' + i, deptCode: 'P', khoiCode: 'K', sheetProjectName: SN, banName: 'B' }));
  it('alias Maison → 2 dự án, thành viên có ở cả hai', () => {
    const al = mapSheetAliases([SN], P);
    expect(al[SN].projectIds).toEqual(['MP', 'WC']);
    const res = buildCoreTeamDocs(rows(), { [SN]: al[SN].projectIds });
    expect(res.docs.MP).toHaveLength(15); expect(res.docs.WC).toHaveLength(15);
    expect(res.docs.MP.map((x) => x.code)).toEqual(res.docs.WC.map((x) => x.code));
    expect(res.warnings.unmapped).toEqual([]);
  });
  it('alias nhận cả WINDSOR; thiếu 1 dự án → không áp dụng', () => {
    expect(mapSheetAliases([SN], [P[3], { id: 'WD', name: 'The Windsor Collection' }])[SN].projectIds).toEqual(['MP', 'WD']);
    expect(mapSheetAliases([SN], P.slice(0, 4))[SN]).toBeUndefined();
  });
  it('mapping nhiều dự án thủ công + tương thích dạng cũ', () => {
    const res = buildCoreTeamDocs(rows(2), { [SN]: ['X', 'Y', 'X'] });
    expect(Object.keys(res.docs).sort()).toEqual(['X', 'Y']); expect(res.docs.X).toHaveLength(2);
    expect(Object.keys(buildCoreTeamDocs(rows(2), { [SN]: 'Z' }).docs)).toEqual(['Z']);
    expect(Object.keys(buildCoreTeamDocs(rows(2), { [SN]: { projectId: 'Z' } }).docs)).toEqual(['Z']);
    expect(buildCoreTeamDocs(rows(2), { [SN]: [] }).warnings.unmapped).toEqual([SN]);
  });
});
