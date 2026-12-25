import { batches, type Decision, type ReviewResult } from '../../lib/vnext/hrReview';
import { auth } from '../firebase';
import type { HrConflictDoc, HrDirectoryDoc } from '../../lib/vnext/hrStaff';
import type { EmployeeCodeStatus } from '../../lib/vnext/employeeCode';

export type StaffView = HrDirectoryDoc & { phone: string;
  maskedCccd: string; retired: boolean; pendingConflictCount: number; cccdWarning?: string;
  account?: { uid: string; name: string; email: string; employeeCodeStatus: EmployeeCodeStatus };
};
export type SelfPreview = { phone: string; code: string; name?: string; maskedCccd?: string; codeTaken: boolean; verified: boolean; willFill: string[]; conflict?: Pick<HrConflictDoc, 'reason'> };
export type Lookup = Partial<import('../../lib/vnext/memberUnitLabel').MemberUnit> & {
  phone?: string; ok: boolean; error?: string; code: string; name: string; hasAccount: boolean; maskedCccd?: string;
};

export class HrApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function hrApi<T>(action: string, body: unknown = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Vui lòng đăng nhập lại');
  const response = await fetch('/api/hr/' + action, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new HrApiError(response.status, data.error || 'Không thể kết nối danh sách nhân sự');
  return data;
}
export const lookupHr = (code: string, includeOwnMaskedCccd = false, includeOwnPhone = false) => hrApi<Lookup>('lookup-code', { code, includeOwnMaskedCccd, includeOwnPhone });
export const matchSelf = (mode: 'preview' | 'apply', context: 'onboarding' | 'profile-gate' | 'kyc', code?: string, cccd?: string, phone?: string) =>
  hrApi<SelfPreview>('match-self', { mode, context, code, cccd, phone });

export const myContact = () => hrApi<{ phone: string }>('my-contact');
export const saveMyPhone = (phone: string, context: 'onboarding' | 'profile-gate' | 'account') =>
  hrApi<{ phone: string }>('save-my-phone', { phone, context });


export async function resolveBulk(ids: string[], decision: Decision) {
  const result: ReviewResult = { succeeded: [], skipped: [], failed: [] };
  for (const conflictIds of batches(ids)) {
    try {
      const part = await hrApi<ReviewResult>('resolve-conflicts-bulk', { conflictIds, decision });
      result.succeeded.push(...part.succeeded);
      result.skipped.push(...part.skipped);
      result.failed.push(...part.failed);
    } catch (e) {
      const reason = e instanceof HrApiError && e.status === 429 ? 'Quá nhiều yêu cầu, thử lại sau một phút' : 'Chưa xác nhận được kết quả, hãy tải lại';
      result.failed.push(...conflictIds.map(id => ({ id, reason })));
    }
  }
  return result;
}
