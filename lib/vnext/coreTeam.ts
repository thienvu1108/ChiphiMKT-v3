/**
 * v-next: Core team theo dự án — logic thuần (không Firebase), UI và test dùng chung.
 * - Nguồn: Google Sheet xuất .xlsx (tab «DS CORE TEAM» + «DS ĐÃ NGHỈ VIỆC»). Khớp cột THEO TÊN HEADER.
 * - Cột SỐ CCCD / Số điện thoại KHÔNG BAO GIỜ được đọc vào kết quả (không có trong kiểu dữ liệu).
 * - Dự án khớp CHỈ theo projectId (projectCode bị trùng). Tên dự án trong file chỉ dùng để gợi ý ánh xạ.
 */
import { normalizeEmployeeCode, validateEmployeeCode } from './employeeCode.js';

export const CORE_TEAM = 'coreTeam';
export const CORE_TEAM_IMPORTS = 'coreTeamImports';

export type MemberSource = 'import' | 'manual';
export type Member = {
  code: string; name: string; deptCode: string; khoiCode: string; banName: string;
  source: MemberSource; updatedAt?: string; updatedBy?: string;
};
export type CoreTeamDoc = {
  projectId: string; projectName: string; sheetProjectName?: string; banKdId?: string; banName?: string;
  members: Member[]; importedAt?: string; importedBy?: string; importedByName?: string; importId?: string;
  updatedAt?: string; updatedBy?: string; manualEditedAt?: string;
};
export type SheetRow = { code: string; name: string; deptCode: string; khoiCode: string; sheetProjectName: string; banName: string };

// ── chuẩn hoá chuỗi ───────────────────────────────────────────────
const collapse = (s: unknown) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
/** NFC + bỏ khoảng trắng thừa + không phân biệt hoa thường. */
export const normText = (s: unknown) => collapse(s).toLowerCase();
/** Như normText nhưng bỏ dấu tiếng Việt (đ → d). Dùng cho tên header / tên tab / gợi ý tên dự án. */
export const foldText = (s: unknown) => normText(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
/** So khớp «gọn»: foldText + bỏ mọi ký tự không phải chữ/số (khoảng trắng, gạch, chấm...). «- CT» vẫn còn chữ «ct» nên không bị nuốt. */
export const squashText = (s: unknown) => foldText(s).replace(/[^a-z0-9]/g, '');

// ── B1. Đọc workbook ──────────────────────────────────────────────
export type ParseWarnings = { missingCode: number; emptyRows: number; errors: string[] };
export type ParsedWorkbook = { rows: SheetRow[]; retiredCodes: Set<string>; /** MC-23: file có tab «DS ĐÃ NGHỈ VIỆC» đọc được (không có tab ⇒ KHÔNG ghi đè coreTeamMeta/retired) */ hasRetiredTab?: boolean; warnings: ParseWarnings };

const COLS = {
  code: 'ma so nhan vien', name: 'ten nhan vien', dept: 'ma phong kinh doanh',
  khoi: 'ma khoi kinh doanh', project: 'du an', ban: 'ban kinh doanh',
} as const;

function sheetByName(XLSX: any, wb: any, ...needles: string[]): string | null {
  const names: string[] = wb?.SheetNames || [];
  return names.find((n) => { const f = foldText(n); return needles.every((x) => f.includes(x)); }) ?? null;
}

/** Trả mảng object theo header đã chuẩn hoá; CHỈ giữ các cột trong `want` (cột khác — kể cả CCCD/SĐT — bị bỏ ngay). */
function readSheet(XLSX: any, wb: any, sheetName: string, want: readonly string[]): { rows: Record<string, string>[]; missing: string[] } {
  const ws = wb.Sheets[sheetName];
  const aoa: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false, blankrows: false });
  const head = (aoa[0] || []).map((h) => foldText(h));
  const idx: Record<string, number> = {};
  for (const w of want) idx[w] = head.indexOf(w);
  const missing = want.filter((w) => idx[w] < 0);
  const rows: Record<string, string>[] = [];
  for (const r of aoa.slice(1)) {
    const o: Record<string, string> = {};
    for (const w of want) o[w] = idx[w] >= 0 ? collapse(r[idx[w]]) : '';
    rows.push(o);
  }
  return { rows, missing };
}

export function parseCoreTeamWorkbook(XLSX: any, workbook: any): ParsedWorkbook {
  const warnings: ParseWarnings = { missingCode: 0, emptyRows: 0, errors: [] };
  const rows: SheetRow[] = [];
  const retiredCodes = new Set<string>();

  const coreName = sheetByName(XLSX, workbook, 'core team');
  if (!coreName) warnings.errors.push('Không tìm thấy tab «DS CORE TEAM»');
  else {
    const { rows: raw, missing } = readSheet(XLSX, workbook, coreName, Object.values(COLS));
    if (missing.length) warnings.errors.push('Tab Core team thiếu cột: ' + missing.join(', '));
    else {
      for (const r of raw) {
        const row: SheetRow = {
          code: normalizeEmployeeCode(r[COLS.code]), name: r[COLS.name], deptCode: r[COLS.dept],
          khoiCode: r[COLS.khoi], sheetProjectName: r[COLS.project], banName: r[COLS.ban],
        };
        if (!row.code && !row.name && !row.sheetProjectName) { warnings.emptyRows++; continue; }
        if (!row.code) warnings.missingCode++;
        rows.push(row);
      }
    }
  }

  const retName = sheetByName(XLSX, workbook, 'nghi viec');
  let hasRetiredTab = false;
  if (retName) {
    const { rows: raw, missing } = readSheet(XLSX, workbook, retName, [COLS.code]);
    if (missing.length) warnings.errors.push('Tab Đã nghỉ việc thiếu cột: ' + missing.join(', '));
    else { hasRetiredTab = true; for (const r of raw) { const c = normalizeEmployeeCode(r[COLS.code]); if (c) retiredCodes.add(c); } }
  }
  return { rows, retiredCodes, hasRetiredTab, warnings };
}

// ── B2. Ánh xạ tên dự án trong file → dự án hệ thống ───────────────
export type SheetMapping = { projectId: string | null; candidates: string[]; reason: 'exact' | 'normalized' | 'ambiguous' | 'none' };

/** Khớp tên đã chuẩn hoá với dự án chưa xoá. Nhiều dự án cùng tên (hoặc chỉ khớp khi bỏ dấu) → ambiguous, KHÔNG đoán.
 *  Khớp «gọn» (bỏ dấu + bỏ ký tự không phải chữ/số) đúng 1 dự án → 'normalized' (tự khớp). */
export function mapSheetProjects(sheetNames: string[], projects: any[]): Record<string, SheetMapping> {
  const live = (projects || []).filter((p) => p && !p.deleted && p.id);
  const out: Record<string, SheetMapping> = {};
  for (const sn of sheetNames) {
    const exact = live.filter((p) => normText(p.name) === normText(sn)).map((p) => String(p.id));
    if (exact.length === 1) { out[sn] = { projectId: exact[0], candidates: exact, reason: 'exact' }; continue; }
    if (exact.length > 1) { out[sn] = { projectId: null, candidates: exact, reason: 'ambiguous' }; continue; }
    const loose = live.filter((p) => foldText(p.name) === foldText(sn)).map((p) => String(p.id));
    if (loose.length) { out[sn] = { projectId: null, candidates: loose, reason: 'ambiguous' }; continue; }
    const sq = squashText(sn);
    const squashed = sq ? live.filter((p) => squashText(p.name) === sq).map((p) => String(p.id)) : [];
    if (squashed.length === 1) out[sn] = { projectId: squashed[0], candidates: squashed, reason: 'normalized' };
    else if (squashed.length > 1) out[sn] = { projectId: null, candidates: squashed, reason: 'ambiguous' };
    else out[sn] = { projectId: null, candidates: [], reason: 'none' };
  }
  return out;
}

/** Bí danh: 1 tên file dùng chung cho nhiều dự án. Mỗi nhóm = các cách viết tên 1 dự án hệ thống (so khớp gọn). */
export const SHEET_ALIASES: { sheetName: string; groups: string[][] }[] = [
  { sheetName: 'Maison Privee + The Windsor Collection', groups: [['Maison Privée'], ['The Winsor Collection', 'The Windsor Collection']] },
];
export type SheetAlias = { projectIds: string[] };
/** Chỉ áp dụng khi MỖI nhóm khớp đúng 1 dự án; thiếu/mơ hồ → không có alias (Admin chọn tay). */
export function mapSheetAliases(sheetNames: string[], projects: any[]): Record<string, SheetAlias> {
  const live = (projects || []).filter((p) => p && !p.deleted && p.id);
  const out: Record<string, SheetAlias> = {};
  for (const sn of sheetNames) {
    const al = SHEET_ALIASES.find((a) => squashText(a.sheetName) === squashText(sn));
    if (!al) continue;
    const ids: string[] = []; let ok = true;
    for (const g of al.groups) {
      const keys = g.map(squashText);
      const hit = Array.from(new Set(live.filter((p) => keys.includes(squashText(p.name))).map((p) => String(p.id))));
      if (hit.length !== 1) { ok = false; break; }
      ids.push(hit[0]);
    }
    if (ok && new Set(ids).size === ids.length) out[sn] = { projectIds: ids };
  }
  return out;
}

// ── B3. Dựng danh sách thành viên theo dự án ──────────────────────
export type BuildWarnings = {
  missingCode: number;
  invalidCode: string[];
  multiName: { code: string; names: string[] }[];
  multiProject: { code: string; projectIds: string[] }[];
  unmapped: string[];
};
export type BuildResult = { docs: Record<string, Member[]>; warnings: BuildWarnings; excludedRetired: number };

/** Tương thích dạng cũ (string | null | {projectId}) + dạng mới (string[] | {projectIds}). */
export type MappingIn = Record<string, string | null | string[] | { projectId?: string | null; projectIds?: string[] }>;
export const mappedIds = (m: MappingIn, sheetName: string): string[] => {
  const v: any = m[sheetName];
  const raw: any[] = Array.isArray(v) ? v : v && typeof v === 'object' ? (Array.isArray(v.projectIds) ? v.projectIds : [v.projectId]) : [v];
  return Array.from(new Set(raw.filter(Boolean).map(String)));
};

export function buildCoreTeamDocs(rows: SheetRow[], mapping: MappingIn, retiredCodes: Set<string> = new Set()): BuildResult {
  const docs: Record<string, Member[]> = {};
  const seen: Record<string, Set<string>> = {};
  const namesByCode = new Map<string, Map<string, string>>();
  const projByCode = new Map<string, Set<string>>();
  const unmapped = new Set<string>();
  const invalid = new Set<string>();
  let missingCode = 0; let excludedRetired = 0;

  for (const r of rows) {
    const code = normalizeEmployeeCode(r.code);
    if (code && retiredCodes.has(code)) { excludedRetired++; continue; }
    const pids = mappedIds(mapping, r.sheetProjectName);
    if (!pids.length) { unmapped.add(r.sheetProjectName); continue; }
    if (!code) missingCode++;
    else if (validateEmployeeCode(code)) invalid.add(code);
    if (code) {
      const nm = namesByCode.get(code) || new Map<string, string>();
      if (normText(r.name)) nm.set(normText(r.name), collapse(r.name));
      namesByCode.set(code, nm);
      const ps = projByCode.get(code) || new Set<string>(); for (const pid of pids) ps.add(pid); projByCode.set(code, ps);
    }
    const key = code || 'name:' + normText(r.name);
    for (const pid of pids) {
      const set = (seen[pid] ||= new Set());
      if (set.has(key)) continue;
      set.add(key);
      (docs[pid] ||= []).push({ code, name: collapse(r.name), deptCode: collapse(r.deptCode), khoiCode: collapse(r.khoiCode), banName: collapse(r.banName), source: 'import' });
    }
  }
  const multiName = [...namesByCode].filter(([, m]) => m.size > 1).map(([code, m]) => ({ code, names: [...m.values()] }));
  const multiProject = [...projByCode].filter(([, s]) => s.size > 1).map(([code, s]) => ({ code, projectIds: [...s] }));
  return { docs, excludedRetired, warnings: { missingCode, invalidCode: [...invalid], multiName, multiProject, unmapped: [...unmapped] } };
}

// ── B4. So sánh với dữ liệu hiện tại ──────────────────────────────
const keyOf = (m: Member) => m.code || 'name:' + normText(m.name);
const sameInfo = (a: Member, b: Member) => collapse(a.name) === collapse(b.name) && a.deptCode === b.deptCode && a.khoiCode === b.khoiCode && a.banName === b.banName;

export type ProjectDiff = { added: Member[]; removed: Member[]; changed: { before: Member; after: Member }[]; manualEdited: boolean };
export type CoreTeamDiff = { projects: Record<string, ProjectDiff>; keptNotInFile: string[] };

export function diffCoreTeam(current: Record<string, Pick<CoreTeamDoc, 'members' | 'manualEditedAt'> | undefined>, next: Record<string, Member[]>): CoreTeamDiff {
  const projects: Record<string, ProjectDiff> = {};
  for (const [pid, nm] of Object.entries(next)) {
    const cur = current[pid];
    const curMembers = cur?.members || [];
    const curMap = new Map(curMembers.map((m) => [keyOf(m), m]));
    const nextMap = new Map(nm.map((m) => [keyOf(m), m]));
    const added = nm.filter((m) => !curMap.has(keyOf(m)));
    const removed = curMembers.filter((m) => !nextMap.has(keyOf(m)));
    const changed = nm.filter((m) => curMap.has(keyOf(m)) && !sameInfo(curMap.get(keyOf(m))!, m)).map((m) => ({ before: curMap.get(keyOf(m))!, after: m }));
    projects[pid] = { added, removed, changed, manualEdited: !!cur && (!!cur.manualEditedAt || curMembers.some((m) => m.source === 'manual')) };
  }
  const keptNotInFile = Object.keys(current).filter((pid) => current[pid] && !(pid in next));
  return { projects, keptNotInFile };
}

// ── B5. Sửa tay (thuần, trên mảng members) ────────────────────────
export type MemberInput = { code: string; name: string; deptCode?: string; khoiCode?: string; banName?: string };
const clean = (i: MemberInput, by: string, at: string): Member => ({
  code: normalizeEmployeeCode(i.code), name: collapse(i.name), deptCode: collapse(i.deptCode), khoiCode: collapse(i.khoiCode), banName: collapse(i.banName),
  source: 'manual', updatedAt: at, updatedBy: by,
});
function checkInput(m: Member, others: Member[]) {
  const e = validateEmployeeCode(m.code); if (e) throw new Error(e);
  if (!m.name) throw new Error('Nhập họ tên');
  if (others.some((x) => x.code === m.code)) throw new Error('Mã nhân viên đã có trong dự án này');
}

export function addMember(members: Member[], input: MemberInput, by: string, at: string): Member[] {
  const m = clean(input, by, at); checkInput(m, members);
  return [...members, m];
}
/** Dòng nhập từ file không có mã (code '') được nhận diện bằng họ tên (oldName). */
const isTarget = (x: Member, code: string, name = '') => (code ? x.code === code : x.code === '' && normText(x.name) === normText(name));
export function updateMember(members: Member[], oldCode: string, input: MemberInput, by: string, at: string, oldName = ''): Member[] {
  const oc = normalizeEmployeeCode(oldCode);
  const i = members.findIndex((x) => isTarget(x, oc, oldName));
  if (i < 0) throw new Error('Không tìm thấy thành viên');
  const m = clean(input, by, at); checkInput(m, members.filter((_, k) => k !== i));
  return members.map((x, k) => (k === i ? m : x));
}
export function removeMember(members: Member[], code: string, name = ''): Member[] {
  const c = normalizeEmployeeCode(code);
  return members.filter((x) => !isTarget(x, c, name));
}
/** Các dự án KHÁC đang có mã này (để cảnh báo, không chặn). */
export function findCodeInOtherProjects(code: string, allDocs: Record<string, Pick<CoreTeamDoc, 'members'> | undefined>, exceptProjectId: string): string[] {
  const c = normalizeEmployeeCode(code); if (!c) return [];
  return Object.keys(allDocs).filter((pid) => pid !== exceptProjectId && (allDocs[pid]?.members || []).some((m) => m.code === c));
}

// ── B6. Trạng thái tài khoản của từng dòng ────────────────────────
export const STATUS_HAS = 'Đã có tài khoản';
export const STATUS_NONE = 'Chưa có tài khoản trên hệ thống';
export type CoreRow = Member & {
  hasAccount: boolean; status: typeof STATUS_HAS | typeof STATUS_NONE; verified: boolean; selfDeclared: boolean; conflict: boolean;
  uid?: string; accountName?: string; accountEmail?: string; linkedAt?: unknown;
};
export function coreTeamRowsWithStatus(members: Member[], codeIndex: Record<string, { uid: string; source?: string; at?: unknown } | undefined>, users: any[] = []): CoreRow[] {
  const byUid = new Map<string, any>();
  const byCode = new Map<string, any>();
  for (const u of users || []) {
    const id = u?.uid || u?.id; if (id) byUid.set(String(id), u);
    const c = normalizeEmployeeCode(u?.employeeCode); if (c && !byCode.has(c)) byCode.set(c, u);
  }
  return members.map((m) => {
    const hit = m.code ? codeIndex[m.code] : undefined;
    const u = hit ? byUid.get(hit.uid) : m.code ? byCode.get(m.code) : undefined;
    const uid = hit?.uid || (u ? String(u.uid || u.id) : undefined);
    const has = !!(hit || u);
    const source = hit?.source || u?.employeeCodeSource;
    const verified = has && (source === 'admin' || source === 'cccd-sync');
    return {
      ...m, hasAccount: has, status: has ? STATUS_HAS : STATUS_NONE, verified, selfDeclared: has && !verified, conflict: !!u?.employeeCodeConflict,
      uid, linkedAt: hit?.at, accountName: u ? String(u.fullName || u.displayName || '') : undefined, accountEmail: u ? String(u.email || '') : undefined,
    };
  });
}
