import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { canManageHrDirectory, canViewHrDirectory, evaluateSelfMatch, maskCccd, parseHrWorkbook, planHrImportDiff } from '../lib/vnext/hrStaff';
import { validateRequest } from '../lib/vnext/onboarding';
import { lookupCoMember } from '../lib/vnext/coMembers';
import { profileGateNeeds } from '../lib/vnext/profileGate';
import { allowHrRequest } from '../api/_lib/hrRateLimit';

const hr = { code: 'MH123', name: 'Nguyễn An', cccd: '001095000123' };
const user = { uid: 'u' };
const legacy = ['MÃ NV', 'HỌ TÊN', 'CCCD'];
function workbook(rows: string[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'DS');
  return wb;
}

describe('MC-27 · nhân sự', () => {
  it('ưu tiên File, không truy cập ô SĐT, giữ cảnh báo', () => {
    const wb = workbook([legacy, ['MH111', 'B', hr.cccd]]);
    const sheet = XLSX.utils.aoa_to_sheet([['STT', 'Mã NV', 'Họ tên', 'Mã Khối', 'Mã Phòng KD', 'SĐT', 'CCCD'],
      ['1', ' mh.123 ', ' Nguyễn An ', ' K ', ' P ', 'private', ' 123456789012 ']]);
    XLSX.utils.book_append_sheet(wb, sheet, 'fiLE');
    Object.defineProperty(sheet, 'F2', { get() { throw new Error('Đã đọc SĐT'); } });
    expect(parseHrWorkbook(XLSX, wb)).toEqual({ errors: [], rows: [{ ...hr, blockCode: 'K', teamCode: 'P',
      cccd: '123456789012', cccdWarning: 'CCCD không bắt đầu bằng 0' }] });
  });
  it('đọc 3 cột, bỏ dòng trống, phát hiện trùng và sai định dạng', () => {
    const result = parseHrWorkbook(XLSX, workbook([legacy, [hr.code, hr.name, ' ' + hr.cccd + ' '], [],
      ['MH123', 'A', '000000000001'], ['MH124', 'B', hr.cccd], ['MH125', 'C', '123'], ['NV1', 'A', hr.cccd]]));
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject(hr);
    expect(result.errors.map(e => e.row)).toEqual([4, 5, 6, 7]);
    expect(maskCccd(hr.cccd)).toBe('001095***123');
    expect(maskCccd('abc')).toBe('');
  });
  it('đếm thay đổi theo mã', () => {
    const second = { ...hr, code: 'MH124' };
    expect(planHrImportDiff([hr, second, { ...hr, code: 'MH125', cccd: '123456789012' }],
      new Map([[hr.code, hr], [second.code, { ...second, name: 'B' }]]))).toEqual({ added: 1, updated: 1, unchanged: 1, cccdWarnings: 1 });
  });
  it('điền thông tin trống từ mã hoặc CCCD', () => {
    expect(evaluateSelfMatch({ hrByCode: hr, user: { ...user, employeeCode: hr.code } }).fillFields).toEqual({ fullName: hr.name, cccd: hr.cccd });
    expect(evaluateSelfMatch({ hrByCccd: hr, user: { ...user, fullName: 'Nguyen An' }, userKyc: { cccd: hr.cccd } }))
      .toMatchObject({ verified: true, fillFields: { employeeCode: hr.code } });
  });
  it('không ghi đè hoặc trả CCCD thô khi lệch', () => {
    const result = evaluateSelfMatch({ user: { ...user, employeeCode: hr.code }, userKyc: { cccd: '000000000000' }, hrByCode: hr });
    expect(result).toMatchObject({ verified: false, conflict: { kind: 'cccd' }, fillFields: {} });
    expect(JSON.stringify(result)).not.toContain(hr.cccd);
    expect(evaluateSelfMatch({ user: { ...user, employeeCode: 'MH888' }, hrByCccd: hr }).conflict?.kind).toBe('code');
    expect(evaluateSelfMatch({ user: { ...user, fullName: 'B' }, hrByCode: hr }).conflict?.kind).toBe('name');
    expect(evaluateSelfMatch({ user, codeOwnerUid: 'other', hrByCode: hr })).toMatchObject({ status: 'code_taken', fillFields: {} });
  });
  it('bắt buộc mã KD, tùy chọn BO', () => {
    const kd = { dept: 'kd', position: 'tro_ly_khoi', name: 'A', blockId: 'b' } as const;
    const bo = { dept: 'bo', position: 'bo_nhan_vien', name: 'B', boUnit: 'digital' } as const;
    expect(validateRequest(kd)).toBeTruthy();
    expect(validateRequest({ ...kd, employeeCode: hr.code })).toBeNull();
    expect(validateRequest(bo)).toBeNull();
    expect(validateRequest({ ...bo, employeeCode: 'abc' })).toBeTruthy();
  });
  it('kiểm tra CCCD sau khi tải, miễn BO', () => {
    const profile = { role: 'user', employeeCode: hr.code };
    expect(profileGateNeeds({ profile, nameReq: null, kyc: null }).needCccd).toBe(true);
    expect(profileGateNeeds({ profile: { ...profile, vnOnboarding: { dept: 'bo' } }, nameReq: null, kyc: null }).any).toBe(false);
  });
  it('tra HR khi thiếu tài khoản, ưu tiên mã nghỉ việc', () => {
    const ctx = { hr: { code: hr.code, name: hr.name, hasAccount: false } };
    expect(lookupCoMember(hr.code, ctx)).toMatchObject({ ok: true, member: ctx.hr });
    expect(lookupCoMember(hr.code, { ...ctx, retired: new Set([hr.code]) })).toMatchObject({ error: 'retired' });
  });
  it('phân quyền và giới hạn theo uid', () => {
    expect(['admin', 'super_admin', 'mod', 'accountant', 'user'].map(canViewHrDirectory)).toEqual([true, true, true, true, false]);
    expect(['admin', 'super_admin', 'mod', 'accountant'].map(canManageHrDirectory)).toEqual([true, true, false, false]);
    for (let i = 0; i < 15; i++) expect(allowHrRequest('a', 'list')).toBe(true);
    expect(allowHrRequest('a', 'reveal-cccd')).toBe(false);
    expect(allowHrRequest('b', 'list')).toBe(true);
  });
});
