/**
 * MC-23: «Người phụ trách cùng» nhập bằng Mã NV — logic thuần (không Firebase).
 * Nhóm phụ trách = người đăng ký + tối đa 2 người cùng (mỗi người có Mã NV). Core team của nhóm tính theo ĐÚNG dự án của dòng.
 * Chỉ áp dụng từ kỳ 2027-01; kỳ cũ giữ ô nhập tên (coImplementer) và lọc Core theo người đăng ký.
 */
import { normalizeEmployeeCode, EMPLOYEE_CODE_RE } from './employeeCode.js';
import { coreStatusOf, type CoreIndex, type CoreStatus } from './coreTeamIndex.js';

export const CO_MEMBER_CODES_FROM = '2027-01';
export const MAX_CO_MEMBERS = 2;
export const MAX_GROUP_SIZE = MAX_CO_MEMBERS + 1;

export const usesCoMemberCodes = (period: unknown): boolean => String(period ?? '') >= CO_MEMBER_CODES_FROM;

/** Phần tử lưu trên ns_lines.coMembers (không lưu Core / uid / CCCD). */
export type CoMember = { code: string; name: string; hasAccount: boolean };

export function formatCoMembersDisplay(line: {
  coMembers?: { name?: string; code: string }[] | null;
  coImplementer?: string | null;
}): string {
  const names = line.coMembers?.map(m => [m.name?.trim(), m.code.trim()].filter(Boolean).join(' · '));
  return names?.filter(Boolean).join(', ') || line.coImplementer?.trim() || '—';
}

export type CoLookupError = 'format' | 'notFound' | 'retired' | 'self' | 'duplicate' | 'full';
export type CoLookupCtx = {
  index?: Pick<CoreIndex, 'projectsOfCode' | 'codesOfProject' | 'namesOfCode'> | null;
  /** mã (đã chuẩn hoá) → doc employeeCodes */
  employeeCodes?: Map<string, { uid?: string; name?: string }> | null;
  hr?: CoMember;
  retired?: Set<string> | null;
  ownCode?: string;
  existingCodes?: string[];
  projectId?: string;
};
export type CoLookupResult =
  | { ok: true; member: CoMember; core: boolean }
  | { ok: false; error: CoLookupError; code: string };

export const CO_ERROR_MSG: Record<CoLookupError, string> = {
  format: 'Mã NV không đúng định dạng (MH + 3–5 chữ số, vd MH1234).',
  notFound: 'Không tìm thấy Mã NV này trong danh sách nhân viên. Kiểm tra lại mã.',
  retired: 'Mã NV này đã nghỉ việc — không thể thêm vào nhóm.',
  self: 'Đây là Mã NV của chính bạn — bạn đã là người đăng ký.',
  duplicate: 'Người này đã có trong nhóm.',
  full: 'Nhóm đã đủ 3 người (gồm bạn).',
};

const isCoreOf = (index: CoLookupCtx['index'], code: string, projectId?: string): boolean =>
  !!code && !!projectId && !!index?.codesOfProject.get(String(projectId))?.has(code);

export function lookupCoMember(rawCode: unknown, ctx: CoLookupCtx): CoLookupResult {
  const code = normalizeEmployeeCode(rawCode);
  if (!EMPLOYEE_CODE_RE.test(code)) return { ok: false, error: 'format', code };
  if (ctx.ownCode && normalizeEmployeeCode(ctx.ownCode) === code) return { ok: false, error: 'self', code };
  const existing = (ctx.existingCodes || []).map(normalizeEmployeeCode);
  if (existing.includes(code)) return { ok: false, error: 'duplicate', code };
  if (existing.length >= MAX_CO_MEMBERS) return { ok: false, error: 'full', code };
  if (ctx.retired?.has(code)) return { ok: false, error: 'retired', code };
  const inCore = !!ctx.index?.projectsOfCode.get(code)?.size;
  const acc = ctx.employeeCodes?.get(code);
  const hr = ctx.hr?.code === code ? ctx.hr : undefined;
  const hasAccount = !!acc?.uid || !!hr?.hasAccount;
  if (!inCore && !acc && !hr) return { ok: false, error: 'notFound', code };
  const coreName = ctx.index?.namesOfCode.get(code)?.[0] || '';
  const name = String(coreName || acc?.name || hr?.name || '').trim();
  return { ok: true, member: { code, name, hasAccount }, core: isCoreOf(ctx.index, code, ctx.projectId) };
}

/** «Tên (Mã), Tên (Mã)» — không tên ⇒ «Mã». */
export function formatCoImplementer(members: { code: string; name?: string }[] | null | undefined): string {
  return (members || []).map((m) => (String(m.name || '').trim() ? `${String(m.name).trim()} (${m.code})` : m.code)).join(', ');
}

/** Chuẩn hoá trước khi lưu: tối đa 2, chỉ {code,name,hasAccount}, bỏ mã sai/trùng. */
export function sanitizeCoMembers(list: unknown): CoMember[] {
  const out: CoMember[] = [];
  for (const m of Array.isArray(list) ? list : []) {
    const code = normalizeEmployeeCode((m as any)?.code);
    if (!EMPLOYEE_CODE_RE.test(code) || out.some((x) => x.code === code)) continue;
    out.push({ code, name: String((m as any)?.name ?? '').trim(), hasAccount: !!(m as any)?.hasAccount });
    if (out.length >= MAX_CO_MEMBERS) break;
  }
  return out;
}

export type GroupMember = { code: string; name: string; isOwner: boolean; core: boolean | null };
export type GroupCore = { members: GroupMember[]; anyCore: boolean; allCore: boolean; mixed: boolean; coreViaCoOnly: boolean };

/**
 * Trạng thái Core của nhóm theo dự án. core=null: người đăng ký chưa có Mã NV (không xác định, không tính vào cảnh báo).
 * mixed = có ≥1 người Core và ≥1 người ngoài Core. coreViaCoOnly = người đăng ký không Core nhưng nhóm Core nhờ người cùng.
 */
export function groupCoreStatus(
  g: { ownerCode?: string; ownerName?: string; projectId?: string; coMembers?: { code: string; name?: string }[] | null },
  index: Pick<CoreIndex, 'codesOfProject'> | null | undefined,
): GroupCore {
  const ownerCode = normalizeEmployeeCode(g.ownerCode);
  const members: GroupMember[] = [
    { code: ownerCode, name: String(g.ownerName || ''), isOwner: true, core: ownerCode ? isCoreOf(index as any, ownerCode, g.projectId) : null },
    ...(g.coMembers || []).map((m) => {
      const code = normalizeEmployeeCode(m.code);
      return { code, name: String(m.name || ''), isOwner: false, core: isCoreOf(index as any, code, g.projectId) } as GroupMember;
    }),
  ];
  const anyCore = members.some((m) => m.core === true);
  const anyOut = members.some((m) => m.core === false);
  return {
    members, anyCore, allCore: members.length > 0 && members.every((m) => m.core === true),
    mixed: anyCore && anyOut,
    coreViaCoOnly: members[0].core !== true && anyCore,
  };
}

type LineIn = { period?: string; ownerUid?: string; projectId?: string; coMembers?: { code: string; name?: string }[] | null; ownerName?: string };

/** Dòng dùng quy tắc nhóm: kỳ ≥ 2027-01 và có ≥1 người cùng (coMembers). */
export const lineUsesGroup = (line: LineIn | null | undefined): boolean =>
  !!line && usesCoMemberCodes(line.period) && Array.isArray(line.coMembers) && line.coMembers.length > 0;

/** Dòng Core? Nhóm (kỳ ≥ 2027-01 có coMembers) ⇒ ≥1 người trong nhóm là Core của dự án; ngược lại theo người đăng ký (như MC-21/22). */
export function isLineCoreGroup(line: LineIn, ownerCode: string, index: Pick<CoreIndex, 'codesOfProject'> | null | undefined): boolean {
  if (lineUsesGroup(line)) return groupCoreStatus({ ownerCode, projectId: line.projectId, coMembers: line.coMembers }, index).anyCore;
  return isCoreOf(index as any, normalizeEmployeeCode(ownerCode), line.projectId);
}

/** Nhóm của 1 dòng (null khi dòng không dùng nhóm). */
export function lineGroup(index: CoreIndex | null | undefined, line: LineIn | null | undefined): GroupCore | null {
  if (!index || !line || !lineUsesGroup(line)) return null;
  const ownerCode = (line.ownerUid && index.byUid.get(String(line.ownerUid))?.code) || '';
  return groupCoreStatus({ ownerCode, ownerName: line.ownerName, projectId: line.projectId, coMembers: line.coMembers }, index);
}

/**
 * Trạng thái Core của DÒNG đăng ký (thay coreStatusOf(index, ownerUid, projectId) ở các bộ lọc).
 * Dòng nhóm: Core nếu nhóm có ≥1 người Core; giữ cờ «tự khai» của người đăng ký khi chính họ là Core.
 */
export function lineCoreStatus(index: CoreIndex | null | undefined, line: LineIn | null | undefined): CoreStatus {
  const base = coreStatusOf(index, line?.ownerUid, line?.projectId);
  const g = lineGroup(index, line);
  if (!g) return base;
  if (!g.anyCore) return base.status === 'core' ? base : { status: 'outside', selfDeclared: false, ...(base.code ? { code: base.code } : {}) };
  return base.status === 'core' ? base : { status: 'core', selfDeclared: false, ...(base.code ? { code: base.code } : {}) };
}

/** Nhãn nhóm hiển thị ở danh sách: 'core-group' = Core nhóm; 'via-co' = Core nhờ người cùng. */
export function groupLabelOf(g: GroupCore | null): '' | 'mixed' | 'via-co' {
  if (!g) return '';
  if (g.mixed) return 'mixed';
  return g.coreViaCoOnly ? 'via-co' : '';
}
