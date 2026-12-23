/**
 * v-next: popup chặn gộp «Cập nhật họ tên» + «Cập nhật Mã nhân viên» — logic thuần (không Firebase).
 * firestore.rules: selfRenameOk và selfEmployeeCodeOk có hasOnly riêng → KHÔNG ghi tên + mã trong cùng 1 update users/{uid};
 * khi cần cả hai UI ghi 2 batch tuần tự (tên trước, mã sau) — xem planProfileGateBatches.
 */
import { isEmployeeCodeExempt, needsEmployeeCode, normalizeEmployeeCode, EMPLOYEE_CODES } from './employeeCode.js';

export type ProfileGateNeeds = { needPhone?: boolean; needCccd?: boolean; needName: boolean; needCode: boolean; any: boolean };

/** nameReq: nameUpdateRequests/{uid} (null/undefined = không có / đang tải). */
export function profileGateNeeds(p: {
  phone?: string;
  nameReq: unknown;
  kyc?: { cccd?: string } | null;
  profile: any;
  opts?: Parameters<typeof needsEmployeeCode>[1];
}): ProfileGateNeeds {
  const needName = !!p.nameReq;
  const needCode = needsEmployeeCode(p.profile, p.opts || {});
  const needCccd = p.kyc !== undefined && !p.kyc?.cccd?.trim() && !p.opts?.vnGate && !isEmployeeCodeExempt(p.profile, p.opts);
  const needPhone = p.phone === '' && !p.opts?.vnGate;
  return { needName, needCode, ...(p.phone !== undefined ? { needPhone } : {}), ...(p.kyc !== undefined ? { needCccd } : {}), any: needPhone || needName || needCode || needCccd };
}

export function profileGateTitle(n: { needName: boolean; needCode: boolean }): string {
  if (n.needName && n.needCode) return 'Cập nhật thông tin tài khoản';
  if (n.needCode) return 'Cập nhật Mã nhân viên';
  return 'Cập nhật họ tên hiển thị';
}

/** Thứ tự các batch cần commit: tên trước, mã sau (mỗi batch khớp đúng 1 nhánh rules). */
export function planProfileGateBatches(n: { needName: boolean; needCode: boolean }): ('name' | 'code')[] {
  const out: ('name' | 'code')[] = [];
  if (n.needName) out.push('name');
  if (n.needCode) out.push('code');
  return out;
}

/** Batch «mã»: employeeCodes/{code} create-only + users/{uid} patch (cùng batch để rules getAfter khớp). */
export function buildEmployeeCodeWrites(uid: string, rawCode: string, at: string) {
  const code = normalizeEmployeeCode(rawCode);
  return {
    code,
    codeRef: { collection: EMPLOYEE_CODES, id: code },
    codeDoc: { uid, source: 'self' as const, at, by: uid },
    userPatch: { employeeCode: code, employeeCodeSource: 'self' as const, employeeCodeAt: at, updatedAt: at },
  };
}
