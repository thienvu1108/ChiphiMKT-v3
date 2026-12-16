/**
 * MC-23: «Đồng bộ tên Mã NV» — chọn các doc employeeCodes cần ghi `name` (logic thuần, Admin chạy ở UI).
 * Điều kiện: doc có uid, mã KHÔNG thuộc coreTeam (tên Core lấy từ coreTeam), chưa có name, hồ sơ user có họ tên.
 */
import { normalizeEmployeeCode } from './employeeCode.js';

export type NameSyncPlanItem = { code: string; name: string };

export function planNameSync(
  codeDocs: { id: string; uid?: string; name?: string }[],
  coreCodes: Iterable<string> | Set<string> | Map<string, unknown>,
  users: { uid?: string; id?: string; fullName?: string; displayName?: string }[],
): NameSyncPlanItem[] {
  const core = new Set<string>();
  for (const c of coreCodes instanceof Map ? coreCodes.keys() : coreCodes || []) core.add(normalizeEmployeeCode(c));
  const nameOf = new Map<string, string>();
  for (const u of users || []) {
    const id = String(u?.uid || u?.id || '');
    const n = String(u?.fullName || u?.displayName || '').trim();
    if (id && n) nameOf.set(id, n);
  }
  const out: NameSyncPlanItem[] = [];
  for (const d of codeDocs || []) {
    const code = normalizeEmployeeCode(d?.id);
    if (!code || !d?.uid || core.has(code) || String(d?.name ?? '').trim()) continue;
    const name = nameOf.get(String(d.uid));
    if (name) out.push({ code, name });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}
