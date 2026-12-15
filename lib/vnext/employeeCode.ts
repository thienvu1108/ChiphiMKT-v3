/**
 * v-next: Mã nhân viên (MHxxxx) — logic thuần (không Firebase), UI / test / rules dùng chung quy tắc.
 * Rules (firestore.rules) kiểm tra lại định dạng bằng regex ^MH[0-9]{3,5}[A-Z]?$ — phải khớp EMPLOYEE_CODE_RE.
 */
import { KYC_EXEMPT, isBoProfile } from './onboarding.js';
import { normalizeRoleKey } from '../roleKey.js';
import type { CoreIndex } from './coreTeamIndex.js';

export const EMPLOYEE_CODES = 'employeeCodes';
export const EMPLOYEE_CODE_RE = /^MH\d{3,5}[A-Z]?$/;
export const EMPLOYEE_CODE_MSG = 'Mã nhân viên dạng MH + 3–5 chữ số, có thể kèm 1 chữ cái cuối (vd MH1234)';

export type EmployeeCodeSource = 'self' | 'admin' | 'cccd-sync' | 'reconcile-admin';

/** NFC, bỏ mọi khoảng trắng và dấu chấm, viết hoa. "mh.1234 " → "MH1234". */
export function normalizeEmployeeCode(s: unknown): string {
  return String(s ?? '').normalize('NFC').replace(/[\s.]+/g, '').toUpperCase();
}

/** '' nếu hợp lệ, ngược lại thông báo tiếng Việt. */
export function validateEmployeeCode(s: unknown): string {
  return EMPLOYEE_CODE_RE.test(normalizeEmployeeCode(s)) ? '' : EMPLOYEE_CODE_MSG;
}

export const hasValidEmployeeCode = (profile: any): boolean => !!profile && validateEmployeeCode(profile.employeeCode) === '' && !!String(profile.employeeCode || '').trim();

/**
 * Có phải hiện popup chặn «Cập nhật Mã nhân viên» không.
 * Miễn trừ GIỐNG KycGate (kycRequired / missingRequiredKyc): isAppOwner, Trưởng/Phó Ban, KYC_EXEMPT roles
 * (mod/admin/super_admin/truong_ban_kd/pho_ban_kd), hồ sơ BO, tài khoản linkedToUid / mergedInto;
 * thêm: vnGate (đang đăng ký/chờ duyệt — onboarding) thì chưa hỏi mã.
 */
type EmpCodeExemptOpts = { isAppOwner?: boolean; isBanLeader?: boolean; isBanDeputy?: boolean };
/** Miễn Mã NV (dùng chung cho popup chặn và dòng Mã NV ở hồ sơ): chủ app, Trưởng/Phó Ban, KYC_EXEMPT, BO, linked/merged. */
export function isEmployeeCodeExempt(profile: any, opts: EmpCodeExemptOpts = {}): boolean {
  if (!profile) return true;
  if (opts.isAppOwner || opts.isBanLeader || opts.isBanDeputy) return true;
  if (isBoProfile(profile) || profile.linkedToUid || profile.mergedInto) return true;
  return KYC_EXEMPT.includes(normalizeRoleKey(profile.role));
}
/** MC-22c: vai trò/hồ sơ KHÔNG bắt buộc Mã NV (chỉ để hiển thị/lọc danh sách; không đổi popup bắt buộc). */
export function employeeCodeNotRequired(user: any): boolean {
  if (!user) return true;
  if (isEmployeeCodeExempt(user)) return true;
  const r = normalizeRoleKey(user.role);
  return r === 'gd_khoi' || r === 'tro_ly_khoi';
}
export function needsEmployeeCode(
  profile: any,
  opts: EmpCodeExemptOpts & { vnGate?: boolean } = {},
): boolean {
  if (!profile) return false;
  if (opts.vnGate || isEmployeeCodeExempt(profile, opts)) return false;
  return !hasValidEmployeeCode(profile);
}

/** Đối chiếu mã lấy từ CCCD (MC-18): chưa có mã → set; bằng → same; khác → conflict (KHÔNG ghi đè, chỉ đánh cờ). */
export function resolveSyncCode(user: any, syncCode: unknown): { action: 'set' | 'same' | 'conflict' } {
  const next = normalizeEmployeeCode(syncCode);
  const cur = hasValidEmployeeCode(user) ? normalizeEmployeeCode(user.employeeCode) : '';
  if (!cur) return { action: 'set' };
  return { action: cur === next ? 'same' : 'conflict' };
}

/** none = chưa có · self = tự khai (chưa xác minh) · verified = Admin / đối chiếu CCCD · conflict = lệch mã CCCD. */
export function employeeCodeStatus(user: any): 'none' | 'self' | 'verified' | 'conflict' {
  if (!hasValidEmployeeCode(user)) return 'none';
  if (user?.employeeCodeConflict) return 'conflict';
  const s = user?.employeeCodeSource;
  return s === 'admin' || s === 'cccd-sync' || s === 'reconcile-admin' ? 'verified' : 'self';
}

export type EmployeeCodeStatus = ReturnType<typeof employeeCodeStatus>;
export function employeeCodeStatusLabel(status: EmployeeCodeStatus): 'Chưa có mã' | 'tự khai' | 'đã xác minh' | 'lệch CCCD' {
  return status === 'none' ? 'Chưa có mã' : status === 'self' ? 'tự khai' : status === 'verified' ? 'đã xác minh' : 'lệch CCCD';
}

export type EmployeeCodeListFilter = '' | 'has' | 'none' | 'core' | 'outside' | 'self' | 'conflict';

/** Bộ lọc «Mã NV» của danh sách user. core/outside dựa trên index.projectsOfCode (Core ở BẤT KỲ dự án). */
export function employeeCodeListFilter(user: any, index: Pick<CoreIndex, 'projectsOfCode'> | null | undefined, filter: EmployeeCodeListFilter | string): boolean {
  if (!filter) return true;
  const has = hasValidEmployeeCode(user);
  const code = has ? normalizeEmployeeCode(user.employeeCode) : '';
  switch (filter) {
    case 'has': return has;
    case 'none': return !has && !employeeCodeNotRequired(user);
    case 'core': return has && !!index?.projectsOfCode.get(code)?.size;
    case 'outside': return has && !index?.projectsOfCode.get(code)?.size;
    case 'self': return employeeCodeStatus(user) === 'self';
    case 'conflict': return employeeCodeStatus(user) === 'conflict';
    default: return true;
  }
}

/** MC-22: dòng «Mã NV» ở hồ sơ cá nhân (chỉ đọc). hint chỉ khi tự khai (quyết định 6A). */
export function empCodeProfileLine(user: any): { text: string; hint: string } {
  const st = employeeCodeStatus(user);
  if (st === 'none') return { text: 'Mã NV: chưa cập nhật', hint: '' };
  const text = `Mã NV: ${normalizeEmployeeCode(user.employeeCode)} · ${employeeCodeStatusLabel(st)}`;
  return { text, hint: st === 'self' ? 'Mã NV chưa xác minh — cập nhật Thông tin thanh toán (CCCD) để Admin đối chiếu' : '' };
}
