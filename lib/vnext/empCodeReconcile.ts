/**
 * v-next (MC-22): Đối chiếu Mã NV (Admin) — logic thuần, KHÔNG Firebase, mô phỏng thuật toán MC-18 (match.py).
 * - CCCD CHỈ tồn tại trong bộ nhớ của hàm đối chiếu; mọi item kết quả / bản ghi ghi / audit KHÔNG chứa CCCD.
 */
import { EMPLOYEE_CODE_RE, hasValidEmployeeCode, normalizeEmployeeCode, EMPLOYEE_CODES } from './employeeCode.js';
import { foldText } from './coreTeam.js';

// ── chuẩn hoá ─────────────────────────────────────────────────────
/** NFD bỏ dấu, đ→d, lowercase, ký tự ngoài [a-z0-9 ] → space, gộp space. */
export function normName(s: unknown): string {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
/** Chỉ giữ số; 10/11 số → pad 12; 8 số → pad 9 (Excel làm mất số 0 đầu). */
export function normCccd(v: unknown): string {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) return d.padStart(12, '0');
  if (d.length === 8) return d.padStart(9, '0');
  return d;
}

// ── đọc workbook ──────────────────────────────────────────────────
export type CccdSheetRow = { code: string; name: string; cccd: string };
export type ParsedCccdWorkbook = { rows: CccdSheetRow[]; retiredCodes: Set<string>; errors: string[] };

const collapse = (s: unknown) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
const sheetByName = (wb: any, ...needles: string[]): string | null => {
  const names: string[] = wb?.SheetNames || [];
  return names.find((n) => { const f = foldText(n); return needles.every((x) => f.includes(x)); }) ?? null;
};
const readAoa = (XLSX: any, wb: any, name: string): { head: string[]; body: any[][] } => {
  const aoa: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: false, blankrows: false });
  return { head: (aoa[0] || []).map((h) => foldText(h)), body: aoa.slice(1) };
};

export function parseCoreTeamCccdWorkbook(XLSX: any, wb: any): ParsedCccdWorkbook {
  const errors: string[] = [];
  const rows: CccdSheetRow[] = [];
  const retiredCodes = new Set<string>();
  const coreName = sheetByName(wb, 'core team');
  if (!coreName) errors.push('Không tìm thấy tab «DS CORE TEAM»');
  else {
    const { head, body } = readAoa(XLSX, wb, coreName);
    const iCode = head.indexOf('ma so nhan vien'); const iName = head.indexOf('ten nhan vien');
    const iCccd = head.findIndex((h) => h.includes('cccd'));
    const missing = [iCode < 0 && 'ma so nhan vien', iName < 0 && 'ten nhan vien', iCccd < 0 && 'cccd'].filter(Boolean);
    if (missing.length) errors.push('Tab Core team thiếu cột: ' + missing.join(', '));
    else for (const r of body) {
      const row = { code: normalizeEmployeeCode(r[iCode]), name: collapse(r[iName]), cccd: normCccd(r[iCccd]) };
      if (row.code || row.name || row.cccd) rows.push(row);
    }
  }
  const retName = sheetByName(wb, 'nghi viec');
  if (retName) {
    const { head, body } = readAoa(XLSX, wb, retName);
    const iCode = head.indexOf('ma so nhan vien');
    if (iCode < 0) errors.push('Tab Đã nghỉ việc thiếu cột: ma so nhan vien');
    else for (const r of body) { const c = normalizeEmployeeCode(r[iCode]); if (c) retiredCodes.add(c); }
  }
  return { rows, retiredCodes, errors };
}

// ── đối chiếu ─────────────────────────────────────────────────────
export type ReconUser = {
  uid: string; fullName?: string; displayName?: string; employeeCode?: string; employeeCodeSource?: string;
  employeeCodeConflict?: string; linkedToUid?: string; mergedInto?: string;
};
export type ReconKyc = { uid: string; cccd?: string; fullName?: string };
export type ReconCodeDoc = { id: string; uid?: string; source?: string };
export type ReconKind = 'verifySelf' | 'flagConflict' | 'assignExact' | 'assignReview' | 'suggestNameDiff' | 'suggestNameOnly';
export type ReconItem = { uid: string; code: string; sheetName: string; kind: ReconKind; reason?: string; projects?: string[] };
export type SkipReason = 'multi_uid_same_cccd' | 'bad_code' | 'retired' | 'conflict_multi' | 'code_taken' | 'linked_or_merged';
export type ReconResult = {
  verifySelf: ReconItem[]; flagConflict: ReconItem[]; assignExact: ReconItem[]; assignReview: ReconItem[];
  suggestNameDiff: ReconItem[]; suggestNameOnly: ReconItem[];
  counts: {
    verifySelf: number; flagConflict: number; assignExact: number; assignReview: number; suggestNameDiff: number; suggestNameOnly: number;
    usersWithCode: number; usersWithoutCode: number; skipped: Record<SkipReason, number>;
  };
};

/** Tên «gần giống»: cùng tập token (khác thứ tự), hoặc token đầu & cuối bằng nhau, hoặc tập token bên này ⊆ bên kia. */
export function nameSimilar(a: string, b: string): boolean {
  const ta = a.split(' ').filter(Boolean); const tb = b.split(' ').filter(Boolean);
  if (!ta.length || !tb.length) return false;
  if ([...ta].sort().join(' ') === [...tb].sort().join(' ')) return true;
  if (ta[0] === tb[0] && ta[ta.length - 1] === tb[tb.length - 1]) return true;
  const sa = new Set(ta); const sb = new Set(tb);
  return ta.every((t) => sb.has(t)) || tb.every((t) => sa.has(t));
}

type RowKind = 'CCCD_NAME_MATCH' | 'CCCD_NAME_SIMILAR' | 'CCCD_NAME_DIFFERENT' | 'NAME_ONLY' | 'NO_USER';
type RowMatch = { code: string; name: string; kind: RowKind; uids: string[] };

export function reconcileEmployeeCodes(input: {
  sheetRows: CccdSheetRow[]; retiredCodes?: Set<string>; users: ReconUser[]; kyc: ReconKyc[]; codeDocs: ReconCodeDoc[];
}): ReconResult {
  const retired = input.retiredCodes ?? new Set<string>();
  const skipped: Record<SkipReason, number> = { multi_uid_same_cccd: 0, bad_code: 0, retired: 0, conflict_multi: 0, code_taken: 0, linked_or_merged: 0 };
  const live: ReconUser[] = [];
  for (const u of input.users || []) {
    if (!u?.uid) continue;
    if (u.linkedToUid || u.mergedInto) skipped.linked_or_merged++; else live.push(u);
  }
  const userByUid = new Map(live.map((u) => [u.uid, u]));
  const kycByUid = new Map<string, ReconKyc>();
  for (const k of input.kyc || []) if (k?.uid) kycByUid.set(k.uid, k);
  const namesOf = (u: ReconUser): Set<string> => {
    const s = new Set<string>();
    for (const n of [u.fullName, u.displayName, kycByUid.get(u.uid)?.fullName]) { const v = normName(n); if (v) s.add(v); }
    return s;
  };
  const namesByUid = new Map(live.map((u) => [u.uid, namesOf(u)]));
  const byCccd = new Map<string, string[]>();
  for (const k of input.kyc || []) {
    if (!k?.uid || !userByUid.has(k.uid)) continue;
    const c = normCccd(k.cccd);
    if (!c) continue;
    const arr = byCccd.get(c) || byCccd.set(c, []).get(c)!;
    if (!arr.includes(k.uid)) arr.push(k.uid);
  }
  const byName = new Map<string, string[]>();
  for (const [uid, ns] of namesByUid) for (const n of ns) (byName.get(n) || byName.set(n, []).get(n)!).push(uid);

  // phân loại từng dòng sheet
  const matches: RowMatch[] = [];
  const emp2uids = new Map<string, Set<string>>();
  const uid2emps = new Map<string, Set<string>>();
  const emp2keys = new Map<string, Set<string>>();
  const add = <K, V>(m: Map<K, Set<V>>, k: K, v: V) => { (m.get(k) || m.set(k, new Set()).get(k)!).add(v); };
  for (const r of input.sheetRows || []) {
    if (!r.code && !r.name && !r.cccd) continue;
    const nn = normName(r.name);
    const cand = r.cccd ? byCccd.get(r.cccd) || [] : [];
    let m: RowMatch;
    if (cand.length) {
      const same = cand.filter((uid) => nn && namesByUid.get(uid)!.has(nn));
      if (same.length) m = { code: r.code, name: r.name, kind: 'CCCD_NAME_MATCH', uids: same };
      else {
        const sim = cand.some((uid) => [...namesByUid.get(uid)!].some((n) => nameSimilar(n, nn)));
        m = { code: r.code, name: r.name, kind: sim ? 'CCCD_NAME_SIMILAR' : 'CCCD_NAME_DIFFERENT', uids: cand };
      }
    } else {
      const uids = nn ? byName.get(nn) || [] : [];
      m = { code: r.code, name: r.name, kind: uids.length ? 'NAME_ONLY' : 'NO_USER', uids };
    }
    matches.push(m);
    if (r.code) add(emp2keys, r.code, r.cccd || nn);
    if (m.kind.startsWith('CCCD_') && r.code) {
      for (const uid of m.uids) { add(emp2uids, r.code, uid); add(uid2emps, uid, r.code); }
    }
  }

  const res: ReconResult = {
    verifySelf: [], flagConflict: [], assignExact: [], assignReview: [], suggestNameDiff: [], suggestNameOnly: [],
    counts: { verifySelf: 0, flagConflict: 0, assignExact: 0, assignReview: 0, suggestNameDiff: 0, suggestNameOnly: 0, usersWithCode: 0, usersWithoutCode: 0, skipped },
  };
  const done = new Set<string>(); // uid đã vào nhóm ghi được (a–d)
  const takenCodes = new Set<string>((input.codeDocs || []).map((d) => normalizeEmployeeCode(d.id)));
  for (const u of live) if (hasValidEmployeeCode(u)) takenCodes.add(normalizeEmployeeCode(u.employeeCode));
  for (const u of live) hasValidEmployeeCode(u) ? res.counts.usersWithCode++ : res.counts.usersWithoutCode++;

  // a) verifySelf
  for (const u of live) {
    if (!hasValidEmployeeCode(u) || u.employeeCodeSource !== 'self' || u.employeeCodeConflict) continue;
    const x = normalizeEmployeeCode(u.employeeCode);
    // CCCD + mã cùng khớp là đủ (tên không bắt buộc: kể cả CCCD_NAME_DIFFERENT)
    const hit = matches.find((m) => m.kind.startsWith('CCCD_') && m.code === x && m.uids.includes(u.uid));
    if (hit) { res.verifySelf.push({ uid: u.uid, code: x, sheetName: hit.name, kind: 'verifySelf', reason: hit.kind }); done.add(u.uid); }
  }
  // b) flagConflict
  for (const u of live) {
    if (!hasValidEmployeeCode(u) || u.employeeCodeConflict) continue;
    const x = normalizeEmployeeCode(u.employeeCode);
    const mine = matches.filter((m) => m.kind.startsWith('CCCD_') && m.uids.includes(u.uid));
    if (!mine.length || mine.some((m) => m.code === x)) continue;
    const ys = mine.filter((m) => m.code && EMPLOYEE_CODE_RE.test(m.code) && m.code !== x);
    if (!ys.length) continue;
    if (new Set(ys.map((m) => m.code)).size > 1) { skipped.conflict_multi++; continue; }
    res.flagConflict.push({ uid: u.uid, code: ys[0].code, sheetName: ys[0].name, kind: 'flagConflict', reason: `Mã hiện tại ${x}` });
  }
  // c) / d) gán mã cho user chưa có mã
  const tryAssign = (m: RowMatch, kind: 'assignExact' | 'assignReview') => {
    if (m.uids.length !== 1) { skipped.multi_uid_same_cccd++; return; }
    const uid = m.uids[0];
    const u = userByUid.get(uid)!;
    if (hasValidEmployeeCode(u) || done.has(uid)) return;
    if (!EMPLOYEE_CODE_RE.test(m.code)) { skipped.bad_code++; return; }
    if (retired.has(m.code)) { skipped.retired++; return; }
    if ((emp2uids.get(m.code)?.size ?? 0) > 1 || (uid2emps.get(uid)?.size ?? 0) > 1 || (emp2keys.get(m.code)?.size ?? 0) > 1) { skipped.conflict_multi++; return; }
    if (takenCodes.has(m.code)) { skipped.code_taken++; return; }
    res[kind].push({ uid, code: m.code, sheetName: m.name, kind, reason: m.kind });
    done.add(uid);
  };
  for (const m of matches) if (m.kind === 'CCCD_NAME_MATCH') tryAssign(m, 'assignExact');
  for (const m of matches) if (m.kind === 'CCCD_NAME_SIMILAR') tryAssign(m, 'assignReview');
  // e) / f) chỉ gợi ý
  const seenE = new Set<string>(); const seenF = new Set<string>();
  for (const m of matches) {
    if (m.kind === 'CCCD_NAME_DIFFERENT') {
      for (const uid of m.uids) {
        if (hasValidEmployeeCode(userByUid.get(uid)) || done.has(uid) || seenE.has(uid)) continue;
        seenE.add(uid); res.suggestNameDiff.push({ uid, code: m.code, sheetName: m.name, kind: 'suggestNameDiff', reason: 'Trùng CCCD nhưng tên khác' });
      }
    } else if (m.kind === 'NAME_ONLY') {
      const free = m.uids.filter((uid) => !hasValidEmployeeCode(userByUid.get(uid)) && !done.has(uid) && !seenF.has(uid));
      for (const uid of free) {
        seenF.add(uid); res.suggestNameOnly.push({ uid, code: m.code, sheetName: m.name, kind: 'suggestNameOnly', reason: m.uids.length > 1 ? 'ambiguous' : 'Chỉ khớp theo tên' });
      }
    }
  }
  for (const k of ['verifySelf', 'flagConflict', 'assignExact', 'assignReview', 'suggestNameDiff', 'suggestNameOnly'] as const) res.counts[k] = res[k].length;
  return res;
}

// ── ghi (mô tả thuần, KHÔNG gọi Firebase) ─────────────────────────
export type ReconCtx = { actorUid: string; actorName: string; nowIso: string; runId: string };
export type ReconCurrent = { user: any | null; codeDoc: any | null };
export type ReconWrites = {
  user: { path: string; op: 'update'; data: Record<string, unknown> };
  codeDoc?: { path: string; op: 'create' | 'update'; data: Record<string, unknown> };
  audit: { collection: 'auditLogs'; data: Record<string, unknown> };
};
export const WRITABLE_KINDS: ReconKind[] = ['verifySelf', 'flagConflict', 'assignExact', 'assignReview'];
export const runIdOf = (d: Date = new Date()): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `rc-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/** '' nếu an toàn ghi; ngược lại lý do bỏ qua. Chạy trên dữ liệu MỚI đọc (trong transaction). */
export function precheck(item: ReconItem, current: ReconCurrent): string {
  if (!WRITABLE_KINDS.includes(item.kind)) return 'Chỉ gợi ý — không ghi tự động';
  const u = current.user;
  if (!u) return 'Không tìm thấy tài khoản';
  if (u.linkedToUid || u.mergedInto) return 'Tài khoản đã liên kết/gộp';
  const code = normalizeEmployeeCode(item.code);
  if (!EMPLOYEE_CODE_RE.test(code)) return 'Mã NV không hợp lệ';
  const cur = hasValidEmployeeCode(u) ? normalizeEmployeeCode(u.employeeCode) : '';
  if (item.kind === 'verifySelf') {
    if (cur !== code) return 'Mã NV của user đã thay đổi';
    if (u.employeeCodeSource !== 'self') return 'Nguồn mã không còn là tự khai';
    if (u.employeeCodeConflict) return 'User đã có cờ lệch CCCD';
    if (!current.codeDoc || current.codeDoc.uid !== item.uid) return 'Mã NV chưa gắn đúng tài khoản';
    return '';
  }
  if (item.kind === 'flagConflict') {
    if (!cur) return 'User chưa có mã NV';
    if (cur === code) return 'Mã đề xuất trùng mã hiện tại';
    if (u.employeeCodeConflict) return 'User đã có cờ lệch CCCD';
    return '';
  }
  if (cur) return 'User đã có mã NV khác';
  if (current.codeDoc) return 'Mã NV đã có người giữ';
  return '';
}

export function buildReconcileWrites(item: ReconItem, ctx: ReconCtx, current: ReconCurrent): ReconWrites {
  const code = normalizeEmployeeCode(item.code);
  const u = current.user || {};
  const userPath = `users/${item.uid}`;
  const codePath = `${EMPLOYEE_CODES}/${code}`;
  let user: Record<string, unknown>;
  let codeDoc: ReconWrites['codeDoc'];
  if (item.kind === 'verifySelf') {
    user = { employeeCodeSource: 'reconcile-admin', employeeCodeVerifiedAt: ctx.nowIso, employeeCodeVerifiedBy: ctx.actorUid, employeeCodeReconRunId: ctx.runId };
    codeDoc = { path: codePath, op: 'update', data: { source: 'reconcile-admin', verifiedAt: ctx.nowIso, verifiedBy: ctx.actorUid, prevSource: 'self' } };
  } else if (item.kind === 'flagConflict') {
    user = { employeeCodeConflict: code, employeeCodeReconRunId: ctx.runId, employeeCodeConflictAt: ctx.nowIso, employeeCodeConflictBy: ctx.actorUid };
  } else {
    user = {
      employeeCode: code, employeeCodeSource: 'reconcile-admin', employeeCodeAt: ctx.nowIso,
      employeeCodeVerifiedAt: ctx.nowIso, employeeCodeVerifiedBy: ctx.actorUid, employeeCodeReconRunId: ctx.runId,
    };
    codeDoc = { path: codePath, op: 'create', data: { uid: item.uid, source: 'reconcile-admin', at: ctx.nowIso, by: ctx.actorUid } };
  }
  const audit = {
    action: 'EMPCODE_RECONCILE', userId: ctx.actorUid, userName: ctx.actorName, targetUid: item.uid, kind: item.kind, code, runId: ctx.runId, at: ctx.nowIso,
    prev: {
      employeeCode: u.employeeCode ?? null, employeeCodeSource: u.employeeCodeSource ?? null, employeeCodeAt: u.employeeCodeAt ?? null,
      employeeCodeConflict: u.employeeCodeConflict ?? null, codeDocExisted: !!current.codeDoc, codeDocSource: current.codeDoc?.source ?? null,
    },
  };
  return { user: { path: userPath, op: 'update', data: user }, ...(codeDoc ? { codeDoc } : {}), audit: { collection: 'auditLogs', data: audit } };
}
