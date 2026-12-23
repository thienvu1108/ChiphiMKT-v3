import { normalizeVnPhone, validateVnPhone } from './phone.js';
import type * as Excel from 'xlsx';
import { normalizeRoleKey } from '../roleKey.js';
import { foldText } from './coreTeam.js';
import { EMPLOYEE_CODE_RE, normalizeEmployeeCode } from './employeeCode.js';

export const HR_STAFF = 'hrStaff', HR_BY_CCCD = 'hrByCccd', HR_DIRECTORY = 'hrDirectory';
export const HR_CONFLICTS = 'hrConflicts', HR_IMPORTS = 'hrImports';
export type HrImportRow = { code: string; name: string; cccd: string; phone?: string; blockCode?: string; teamCode?: string; cccdWarning?: string };
export type HrStaffDoc = HrImportRow & { linkedUid?: string };
export type HrDirectoryDoc = Omit<HrStaffDoc, 'phone' | 'cccd' | 'cccdWarning'>;
export type HrImportError = { row: number; reason: string };
export type HrImportPreview = { added: number; updated: number; unchanged: number; cccdWarnings: number; autoLinks: number; conflicts: number };
type Difference = { kind: 'phone' | 'code' | 'name' | 'cccd'; reason: string; userValue: string; hrValue: string };
export type HrConflictDoc = Difference & { id: string; uid: string; code: string; status: 'pending' | 'keep_user' | 'apply_hr' | 'matched' };
export type HrSelfMatchOutcome = {
  status: 'matched' | 'notFound' | 'conflict' | 'code_taken';
  fillFields: { phone?: string; employeeCode?: string; fullName?: string; cccd?: string };
  verified: boolean; conflict?: Difference;
};
export const canManageHrDirectory = (role: unknown) => ['admin', 'super_admin'].includes(normalizeRoleKey(role));
export const canViewHrDirectory = (role: unknown) => canManageHrDirectory(role) || ['mod', 'accountant'].includes(normalizeRoleKey(role));
export const maskCccd = (v: string) => /^\d{12}$/.test(v) ? v.slice(0, 6) + '***' + v.slice(-3) : '';
const trim = (v: unknown) => String(v ?? '').trim();

export function validateHrRows(input: Partial<HrImportRow>[], first = 1) {
  const rows: HrImportRow[] = [], errors: HrImportError[] = [];
  const codes = new Set<string>(), ids = new Set<string>();
  input.forEach((v, i) => {
    const code = normalizeEmployeeCode(v?.code), name = trim(v?.name), cccd = trim(v?.cccd);
    const phone = normalizeVnPhone(v?.phone);
    const phoneError = trim(v?.phone) && validateVnPhone(v.phone);
    const reason = !EMPLOYEE_CODE_RE.test(code) ? 'Mã NV không hợp lệ' : !name || name.length > 120 ? 'Họ tên không hợp lệ'
      : !/^\d{12}$/.test(cccd) ? 'CCCD phải gồm 12 chữ số' : phoneError ? 'Số điện thoại không hợp lệ' : codes.has(code) ? 'Trùng Mã NV' : ids.has(cccd) ? 'Trùng CCCD' : '';
    if (reason) { errors.push({ row: first + i, reason }); return; }
    codes.add(code); ids.add(cccd);
    rows.push({ phone, code, name, cccd, blockCode: trim(v.blockCode), teamCode: trim(v.teamCode),
      ...(!cccd.startsWith('0') ? { cccdWarning: 'CCCD không bắt đầu bằng 0' } : {}) });
  });
  return { rows, errors };
}

export function parseHrWorkbook(XLSX: typeof Excel, wb: Excel.WorkBook) {
  const names = [...wb.SheetNames].sort((a, b) => Number(foldText(b) === 'file') - Number(foldText(a) === 'file'));
  for (const name of names) {
    const sheet = wb.Sheets[name];
    if (!sheet?.['!ref']) continue;
    const { s, e } = XLSX.utils.decode_range(sheet['!ref']);
    const cell = (r: number, c: number) => c < 0 ? '' : trim(XLSX.utils.format_cell(sheet[XLSX.utils.encode_cell({ r, c })]));
    const headers: string[] = [];
    for (let c = s.c; c <= e.c; c++) headers[c] = foldText(cell(s.r, c));
    const find = (...keys: string[]) => headers.findIndex(h => keys.includes(h));
    const code = find('ma nv', 'ma so nhan vien'), person = find('ho ten', 'ten nhan vien'), id = find('cccd');
    if (Math.min(code, person, id) < 0) continue;
    const phone = find('sdt', 'so dien thoai', 'dien thoai', 'phone');
    const block = find('ma khoi'), team = find('ma phong kd');
    const data: HrImportRow[] = [], lines: number[] = [];
    for (let r = s.r + 1; r <= e.r; r++) {
      const v = { phone: cell(r, phone), code: cell(r, code), name: cell(r, person), cccd: cell(r, id), blockCode: cell(r, block), teamCode: cell(r, team) };
      if (Object.values(v).some(Boolean)) { data.push(v); lines.push(r + 1); }
    }
    const result = validateHrRows(data);
    result.errors.forEach(err => { err.row = lines[err.row - 1]; });
    return result;
  }
  return { rows: [], errors: [{ row: 1, reason: 'Thiếu cột Mã NV, Họ tên hoặc CCCD' }] };
}

export function planHrImportDiff(rows: HrImportRow[], existing: Map<string, HrStaffDoc>) {
  const counts = { added: 0, updated: 0, unchanged: 0, cccdWarnings: 0 };
  for (const row of rows) {
    const old = existing.get(row.code);
    if (!old) counts.added++;
    else if (trim(old.phone) !== trim(row.phone) || old.name !== row.name || old.cccd !== row.cccd || trim(old.teamCode) !== trim(row.teamCode) || trim(old.blockCode) !== trim(row.blockCode)) counts.updated++;
    else counts.unchanged++;
    if (!row.cccd.startsWith('0')) counts.cccdWarnings++;
  }
  return counts;
}

export function evaluateSelfMatch(p: {
  hrByCode?: HrStaffDoc; hrByCccd?: HrStaffDoc; user: { uid: string; employeeCode?: string; fullName?: string };
  phone?: string; userKyc?: { cccd?: string }; inputCode?: string; inputCccd?: string; codeOwnerUid?: string;
}): HrSelfMatchOutcome {
  const { user, userKyc, codeOwnerUid } = p;
  const hr = p.hrByCode || p.hrByCccd;
  const result: HrSelfMatchOutcome = { status: 'notFound', verified: false, fillFields: {} };
  if (codeOwnerUid && codeOwnerUid !== user.uid) return { ...result, status: 'code_taken' };
  const code = normalizeEmployeeCode(user.employeeCode || p.inputCode), id = trim(userKyc?.cccd || p.inputCccd);
  const name = trim(user.fullName);
  if (hr) {
    const checks: Difference[] = [
      { kind: 'code', reason: 'Lệch Mã NV', userValue: code, hrValue: hr.code },
      { kind: 'cccd', reason: 'Lệch CCCD', userValue: id, hrValue: hr.cccd },
      { kind: 'name', reason: 'Lệch họ tên', userValue: name, hrValue: hr.name },
    ];
    if (hr.phone) checks.push({ kind: 'phone', reason: 'Lệch số điện thoại', userValue: normalizeVnPhone(p.phone), hrValue: hr.phone });
    const diff = checks.find(x => x.userValue && foldText(x.userValue) !== foldText(x.hrValue));
    if (diff) {
      result.status = 'conflict';
      result.conflict = diff.kind === 'cccd' ? { ...diff, userValue: maskCccd(id), hrValue: maskCccd(diff.hrValue) } : diff;
    }
    // Lệch SĐT vẫn cho phép điền các trường định danh còn thiếu khi mã, tên và CCCD khớp.
    if (!diff || diff.kind === 'phone') {
      if (!diff) {
        result.status = 'matched';
        result.verified = true;
      }
      if (!p.phone && hr.phone) result.fillFields.phone = hr.phone;
      if (!name) result.fillFields.fullName = hr.name;
    }
  }
  const identityMatches = result.verified || result.conflict?.kind === 'phone';
  const nextCode = code || (identityMatches && hr?.code);
  const nextId = id || (identityMatches && hr?.cccd);
  if (!user.employeeCode && nextCode) result.fillFields.employeeCode = nextCode;
  if (!userKyc?.cccd && nextId) result.fillFields.cccd = nextId;
  return result;
}
