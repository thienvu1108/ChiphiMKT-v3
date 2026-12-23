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
  it('ưu tiên File, chuẩn hóa SĐT, giữ cảnh báo', () => {
    const wb = workbook([legacy, ['MH111', 'B', hr.cccd]]);
    const sheet = XLSX.utils.aoa_to_sheet([['STT', 'Mã NV', 'Họ tên', 'Mã Khối', 'Mã Phòng KD', 'SĐT', 'CCCD'],
      ['1', ' mh.123 ', ' Nguyễn An ', ' K ', ' P ', ' +84 912-345-678 ', ' 123456789012 ']]);
    XLSX.utils.book_append_sheet(wb, sheet, 'fiLE');
    expect(parseHrWorkbook(XLSX, wb)).toEqual({ errors: [], rows: [{ ...hr, phone: '0912345678', blockCode: 'K', teamCode: 'P',
      cccd: '123456789012', cccdWarning: 'CCCD không bắt đầu bằng 0' }] });
  });
  it.each(['SĐT', 'Số điện thoại', 'Điện thoại', 'Phone'])('đọc %s, chấp nhận trống và báo đúng dòng lỗi', header => {
    const result = parseHrWorkbook(XLSX, workbook([[...legacy, header], [hr.code, hr.name, hr.cccd, '  '],
      ['MH124', 'B', '001095000124', '---']]));
    expect(result.rows[0].phone).toBe('');
    expect(result.errors).toEqual([{ row: 3, reason: 'Số điện thoại không hợp lệ' }]);
  });
  it('điền SĐT thiếu và giữ số đã có khi khác HR', () => {
    const hrByCode = { ...hr, phone: '0912345678' };
    expect(evaluateSelfMatch({ user, hrByCode }).fillFields.phone).toBe(hrByCode.phone);
    const mismatch = evaluateSelfMatch({ user, hrByCode, phone: '0987654321' });
    expect(mismatch.fillFields.phone).toBeUndefined();
    expect(mismatch.conflict).toEqual({ kind: 'phone', userValue: '0987654321', hrValue: hrByCode.phone, reason: 'Lệch số điện thoại' });
    expect(planHrImportDiff([hrByCode], new Map([[hr.code, hr]])).updated).toBe(1);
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
  it('bắt buộc mã KD và BO', () => {
    const kd = { kind: 'onboarding', phone: '0912345678', dept: 'kd', position: 'tro_ly_khoi', name: 'A', blockId: 'b' } as const;
    const bo = { kind: 'onboarding', phone: '0912345678', dept: 'bo', position: 'bo_nhan_vien', name: 'B', boUnit: 'digital' } as const;
    expect(validateRequest(kd)).toBeTruthy();
    expect(validateRequest({ ...kd, employeeCode: hr.code })).toBeNull();
    expect(validateRequest(bo)).toBeTruthy();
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
