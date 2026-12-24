import { foldText } from './coreTeam.js';
import type { HrConflictDoc } from './hrStaff.js';

export const ambiguousReason = 'Nhiều tài khoản hoặc mã trùng khớp';
export const separateReason = 'Cần xử lý riêng để xác minh tài khoản và Mã NV';
export const categories = {
  all: 'Tất cả', multiple_accounts: 'Nhiều tài khoản', code_match: 'Mã trùng khớp',
  code: 'Lệch Mã NV', cccd: 'Lệch CCCD', name: 'Lệch họ tên', phone: 'Lệch SĐT', other: 'Khác',
};
export type Category = keyof typeof categories;
export type Decision = 'apply_hr' | 'keep_user';
type Issue = { id: string; reason: string };
export type ReviewResult = { succeeded: string[]; skipped: Issue[]; failed: Issue[] };

export function reviewRows(docs: HrConflictDoc[], query: string, accountAndStaff: (d: HrConflictDoc) => string) {
  const pending = docs.filter(d => d.status === 'pending');
  const codes = new Map<string, number>(), users = new Map<string, Set<string>>();
  for (const { code, uid } of pending) {
    codes.set(code, (codes.get(code) || 0) + 1);
    if (!users.has(uid)) users.set(uid, new Set());
    users.get(uid)!.add(code);
  }
  const term = foldText(query.trim());
  return pending.filter(d => foldText([d.code, accountAndStaff(d), d.userValue, d.hrValue].join(' ')).includes(term))
    .map(d => {
      const shared = codes.get(d.code)! > 1 || users.get(d.uid)!.size > 1;
      const ambiguous = d.reason === ambiguousReason;
      const category: Category = !['code', 'phone', 'name', 'cccd'].includes(d.kind) ? 'other'
        : ambiguous ? (shared ? 'multiple_accounts' : 'code_match') : d.kind;
      return { ...d, category, separate: shared || ambiguous };
    });
}

export function planReview(rows: ReturnType<typeof reviewRows>, selected: Set<string>, decision: Decision) {
  const chosen = rows.filter(d => selected.has(d.id));
  const skip = (d: typeof chosen[number]) => decision === 'apply_hr' && d.separate;
  return {
    chosen, all: !!rows.length && chosen.length === rows.length,
    ids: chosen.filter(d => !skip(d)).map(d => d.id),
    skipped: chosen.filter(skip).map(d => ({ id: d.id, reason: separateReason })),
  };
}

export function batches(ids: string[]) {
  return Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ids.slice(i * 50, i * 50 + 50));
}
