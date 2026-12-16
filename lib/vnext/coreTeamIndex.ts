/**
 * v-next (MC-21): chỉ mục «Core team» + liên kết Mã NV — logic thuần (không Firebase), UI / test dùng chung.
 * Core team của 1 bản ghi = người phụ trách → Mã NV (employeeCodes) → mã có trong coreTeam/{projectId}.members của ĐÚNG dự án.
 */
import { normalizeEmployeeCode } from './employeeCode.js';
import { foldText } from './coreTeam.js';
import { normalizeRoleKey } from '../roleKey.js';

export type CoreDocIn = { id?: string; projectId?: string; projectName?: string; banName?: string; members?: { code?: string; name?: string }[] };
export type CodeDocIn = { id: string; uid?: string; source?: string; at?: unknown; name?: string };
export type CodeInfo = { code: string; source?: string; at?: unknown };

export type CoreIndex = {
  /** uid → mã NV (đã chuẩn hoá) + nguồn + thời điểm */
  byUid: Map<string, CodeInfo>;
  /** mã → các dự án mà mã là Core team */
  projectsOfCode: Map<string, Set<string>>;
  /** mã → các họ tên (nguyên bản, không trùng) trong danh sách Core team */
  namesOfCode: Map<string, string[]>;
  /** dự án → các mã Core team */
  codesOfProject: Map<string, Set<string>>;
  /** MC-23: mã → doc employeeCodes (uid + tên đã đồng bộ nếu có) */
  codeInfo: Map<string, { uid: string; name?: string }>;
  /** MC-23: mã đã nghỉ việc (coreTeamMeta/retired) */
  retired: Set<string>;
};

export type CoreFilter = '' | 'core' | 'outside' | 'unknown';
export type CoreStatus = { status: 'core' | 'outside' | 'unknown'; selfDeclared: boolean; code?: string };

export function buildCoreTeamIndex(coreDocs: CoreDocIn[], codes: CodeDocIn[], retiredCodes: string[] = []): CoreIndex {
  const idx: CoreIndex = { byUid: new Map(), projectsOfCode: new Map(), namesOfCode: new Map(), codesOfProject: new Map(), codeInfo: new Map(), retired: new Set() };
  for (const r of retiredCodes || []) { const code = normalizeEmployeeCode(r); if (code) idx.retired.add(code); }
  for (const d of coreDocs || []) {
    const pid = String(d?.projectId ?? d?.id ?? '');
    if (!pid) continue;
    for (const m of d.members || []) {
      const code = normalizeEmployeeCode(m?.code);
      if (!code) continue;
      (idx.projectsOfCode.get(code) || idx.projectsOfCode.set(code, new Set()).get(code)!).add(pid);
      (idx.codesOfProject.get(pid) || idx.codesOfProject.set(pid, new Set()).get(pid)!).add(code);
      const name = String(m?.name ?? '').trim();
      const names = idx.namesOfCode.get(code) || idx.namesOfCode.set(code, []).get(code)!;
      if (name && !names.includes(name)) names.push(name);
    }
  }
  for (const c of codes || []) {
    const code = normalizeEmployeeCode(c?.id);
    const uid = String(c?.uid ?? '');
    if (!code || !uid) continue;
    idx.byUid.set(uid, { code, source: c.source, at: c.at });
    const nm = String(c?.name ?? '').trim();
    idx.codeInfo.set(code, { uid, ...(nm ? { name: nm } : {}) });
  }
  return idx;
}

export function coreStatusOf(index: CoreIndex | null | undefined, uid: unknown, projectId: unknown): CoreStatus {
  const info = index && uid ? index.byUid.get(String(uid)) : undefined;
  if (!index || !info) return { status: 'outside', selfDeclared: false };
  const inCore = !!projectId && !!index.projectsOfCode.get(info.code)?.has(String(projectId));
  return inCore
    ? { status: 'core', selfDeclared: info.source === 'self', code: info.code }
    : { status: 'outside', selfDeclared: false, code: info.code };
}

export function ntCoreStatusOf(index: CoreIndex | null | undefined, acc: any): CoreStatus {
  if (!acc || acc.implementerManual === true || !acc.implementerUid) return { status: 'unknown', selfDeclared: false };
  return coreStatusOf(index, acc.implementerUid, acc.projectId);
}

export function matchesCoreFilter(s: { status: CoreStatus['status']; selfDeclared?: boolean }, filter: CoreFilter): boolean {
  return !filter || s.status === filter;
}

export function coreProjectsOfCode(index: CoreIndex, code: unknown): string[] {
  return [...(index.projectsOfCode.get(normalizeEmployeeCode(code)) || [])];
}

export function coreLabel(s: CoreStatus): string {
  if (s.status === 'core') return s.selfDeclared ? 'Core team (tự khai)' : 'Core team';
  if (s.status === 'outside') return 'Ngoài Core team';
  return 'Không xác định';
}

export function summarizeCore<T>(rows: T[], amountOf: (r: T) => number): { n: number; amount: number } {
  let amount = 0;
  for (const r of rows) { const v = Number(amountOf(r)); if (Number.isFinite(v)) amount += v; }
  return { n: rows.length, amount };
}

/** Vai trò thấy bộ lọc Core team. Trưởng/Phó Ban được bật qua cờ riêng ở màn Ban. */
export function canUseCoreFilter(role: unknown): boolean {
  const k = normalizeRoleKey(role);
  return k === 'admin' || k === 'super_admin' || k === 'mod' || k === 'accountant' || k === 'gd_khoi' || k === 'tro_ly_khoi';
}

export type CoreScreen = 'admin' | 'khoi' | 'ban' | 'phong';
/** MC-22: ô lọc Core team theo màn. GĐKD chỉ ở màn Phòng (dữ liệu đã giới hạn theo Phòng); Trưởng/Phó Ban chỉ ở màn Ban. */
export function canUseCoreFilterAt(role: unknown, screen: CoreScreen, opts: { isBanLeader?: boolean; isBanDeputy?: boolean } = {}): boolean {
  if (canUseCoreFilter(role)) return true;
  const k = normalizeRoleKey(role);
  if (screen === 'ban') return !!(opts.isBanLeader || opts.isBanDeputy || k === 'truong_ban_kd' || k === 'pho_ban_kd');
  if (screen === 'phong') return k === 'gdkd';
  return false;
}

export const CORE_FILTER_OPTIONS_NS = [
  { value: '', label: 'Tất cả' }, { value: 'core', label: 'Core team' }, { value: 'outside', label: 'Ngoài Core team' },
];
export const CORE_FILTER_OPTIONS_NT = [...CORE_FILTER_OPTIONS_NS, { value: 'unknown', label: 'Không xác định' }];
export const coreFilterName = (f: CoreFilter) => (f === 'core' ? 'Core team' : f === 'outside' ? 'Ngoài Core team' : f === 'unknown' ? 'Không xác định' : 'Tất cả');

// ── Rà soát liên kết (chỉ đọc, toàn hệ thống) ─────────────────────────────
export type UserIn = { uid?: string; id?: string; fullName?: string; displayName?: string; email?: string };
export type ReconcileResult = {
  distinctCodes: number; linkedCodes: number; unlinkedCodes: number; selfDeclaredLinked: number;
  accountsWithCodeNotInCore: number; codesMultiName: number; membersMissingCode: number; codesInMultiProject: number;
  coreRows: { code: string; name: string; project: string; ban: string; link: string; source: string; at: string; accountName: string; email: string }[];
  outsideRows: { code: string; accountName: string; email: string; source: string }[];
  multiNameRows: { code: string; names: string }[];
};

const atText = (at: unknown): string => {
  if (!at) return '';
  const a: any = at;
  const d = typeof a?.toDate === 'function' ? a.toDate() : typeof a?.seconds === 'number' ? new Date(a.seconds * 1000) : new Date(a as any);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
};
const srcLabel = (s?: string) => (s === 'admin' ? 'Admin' : s === 'cccd-sync' ? 'CCCD' : s === 'self' ? 'Tự khai' : s ? String(s) : '');

export function reconcileCoreLinks(coreDocs: CoreDocIn[], codes: CodeDocIn[], users: UserIn[] = []): ReconcileResult {
  const index = buildCoreTeamIndex(coreDocs, codes);
  const userByUid = new Map<string, UserIn>();
  for (const u of users || []) { const id = u?.uid || u?.id; if (id) userByUid.set(String(id), u); }
  const infoByCode = new Map<string, { uid: string; source?: string; at?: unknown }>();
  for (const [uid, i] of index.byUid) if (!infoByCode.has(i.code)) infoByCode.set(i.code, { uid, source: i.source, at: i.at });
  const nameOf = (uid?: string) => { const u = uid ? userByUid.get(uid) : undefined; return u ? String(u.fullName || u.displayName || '') : ''; };
  const emailOf = (uid?: string) => { const u = uid ? userByUid.get(uid) : undefined; return u ? String(u.email || '') : ''; };

  const res: ReconcileResult = {
    distinctCodes: index.projectsOfCode.size, linkedCodes: 0, unlinkedCodes: 0, selfDeclaredLinked: 0, accountsWithCodeNotInCore: 0,
    codesMultiName: 0, membersMissingCode: 0, codesInMultiProject: 0, coreRows: [], outsideRows: [], multiNameRows: [],
  };
  for (const [code, set] of index.projectsOfCode) {
    const info = infoByCode.get(code);
    if (info) { res.linkedCodes++; if (info.source === 'self') res.selfDeclaredLinked++; } else res.unlinkedCodes++;
    if (set.size > 1) res.codesInMultiProject++;
  }
  for (const [code, names] of index.namesOfCode) {
    const distinct = new Set(names.map((n) => foldText(n)));
    if (distinct.size > 1) { res.codesMultiName++; res.multiNameRows.push({ code, names: names.join(' | ') }); }
  }
  for (const d of coreDocs || []) {
    const pname = String(d?.projectName ?? d?.projectId ?? d?.id ?? '');
    for (const m of d.members || []) {
      const code = normalizeEmployeeCode(m?.code);
      if (!code) { res.membersMissingCode++; continue; }
      const info = infoByCode.get(code);
      res.coreRows.push({
        code, name: String(m?.name ?? ''), project: pname, ban: String(d?.banName ?? ''),
        link: info ? 'Đã liên kết' : 'Chưa có tài khoản', source: info ? srcLabel(info.source) : '', at: info ? atText(info.at) : '',
        accountName: nameOf(info?.uid), email: emailOf(info?.uid),
      });
    }
  }
  for (const [uid, i] of index.byUid) {
    if (index.projectsOfCode.has(i.code)) continue;
    res.accountsWithCodeNotInCore++;
    res.outsideRows.push({ code: i.code, accountName: nameOf(uid), email: emailOf(uid), source: srcLabel(i.source) });
  }
  return res;
}
