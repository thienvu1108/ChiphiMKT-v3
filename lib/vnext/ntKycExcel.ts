/**
 * MC-16: Excel «Nghiệm thu MKT» kèm Số CCCD / STK / Ngân hàng / Tên chủ TK (chỉ Admin / Super Admin / Kế toán).
 * Hàm thuần: dữ liệu đọc (userKyc, ns_lines) được inject để test; KHÔNG tự gọi Firestore.
 */
import { normalizeRoleKey } from '../roleKey.js';
import { nsLinesOfRow } from '../../src/components/acceptance/acceptanceUtils.js';
import { personAccountIds, ntUsesBudgetProjects } from './ntBudgetProjects.js';
import { normalizeMonth } from './ntReport.js';
import type { Kyc, KycAccount, PayAccountSnap } from './kyc.js';

export const NT_KYC_ANCHOR = 'NGƯỜI PHỤ TRÁCH';
export const NT_KYC_EXCEL_HEADERS = ['SỐ CCCD', 'STK NGÂN HÀNG', 'NGÂN HÀNG', 'TÊN CHỦ TK'] as const;
export const NT_KYC_FEATURE = 'vn.nt_export.kyc';

export const KYC_LABEL_NO_USER = '⚠ Không liên kết user';
export const KYC_LABEL_MISSING = '⚠ Thiếu CCCD / STK';
export const KYC_LABEL_ERROR = '⚠ Không đọc được';

export type KycCells = Record<(typeof NT_KYC_EXCEL_HEADERS)[number], string>;
export type KycResult = { status: 'ok'; kyc: Partial<Kyc> } | { status: 'none' } | { status: 'error' };
export type KycExportCtx = { kycByUid: Map<string, KycResult>; nsLines: any[]; users: any[] };

const PRIVILEGED = new Set(['admin', 'super_admin', 'accountant']);

/** Chỉ Admin / Super Admin / Kế toán (vai trò THẬT) VÀ có cả 2 quyền; GĐ Khối / Trợ lý / Mod / GĐKD… luôn false. */
export function canExportNtKyc(args: {
  role: unknown;
  can: (key: string) => boolean;
  isGDKhoi?: boolean; isTroLyKhoi?: boolean; isAssistant?: boolean; isMod?: boolean;
}): boolean {
  if (args.isGDKhoi || args.isTroLyKhoi || args.isAssistant || args.isMod) return false;
  if (!PRIVILEGED.has(normalizeRoleKey(args.role))) return false;
  return Boolean(args.can('vn.kyc.view') && args.can(NT_KYC_FEATURE));
}

const s = (x: unknown) => String(x ?? '').trim();
const fill = (v: string): KycCells => ({ 'SỐ CCCD': v, 'STK NGÂN HÀNG': v, 'NGÂN HÀNG': v, 'TÊN CHỦ TK': v });
export const EMPTY_KYC_CELLS: KycCells = fill('');

/**
 * Chọn tài khoản nhận tiền: (a) payAccount.id khớp accounts[].id; (b) defaultAccountId trong accounts[];
 * (c) trường gốc cũ bankAccount/bankName/accountHolder; (d) accounts[0]. KHÔNG khớp theo đuôi STK.
 */
export function pickPayAccount(kyc: Partial<Kyc> | null | undefined, snap?: Pick<PayAccountSnap, 'id'> | null): KycAccount | null {
  if (!kyc) return null;
  const accts = Array.isArray(kyc.accounts) ? kyc.accounts.filter(Boolean) : [];
  if (snap?.id) { const a = accts.find((x) => x.id === snap.id); if (a) return a; }
  if (kyc.defaultAccountId) { const a = accts.find((x) => x.id === kyc.defaultAccountId); if (a) return a; }
  if (s(kyc.bankAccount) || s(kyc.bankName) || s(kyc.accountHolder)) {
    return { id: 'root', bankAccount: s(kyc.bankAccount), bankName: s(kyc.bankName), accountHolder: s(kyc.accountHolder) };
  }
  return accts[0] || null;
}

/** payAccount trên dòng NS của bản ghi; nhiều dòng khớp → chỉ dùng khi mọi dòng cùng payAccount.id. */
export function payAccountOf(row: any, nsLines: any[], users: any[]): PayAccountSnap | null {
  const matches = nsLinesOfRow(row, nsLines, users);
  if (!matches || !matches.length) return null;
  const ids = new Set(matches.map((l) => s(l.payAccount?.id)));
  if (ids.size !== 1) return null;
  const id = [...ids][0];
  return id ? matches[0].payAccount : null;
}

export const kycEligible = (row: any) => Boolean(row && !row.implementerManual && row.ntNoBudget !== true && s(row.implementerUid));

export function kycCellsFor(row: any, ctx: KycExportCtx): KycCells {
  if (!kycEligible(row)) return fill(KYC_LABEL_NO_USER);
  const res = ctx.kycByUid.get(row.implementerUid);
  if (!res || res.status === 'error') return fill(KYC_LABEL_ERROR);
  if (res.status === 'none') return fill(KYC_LABEL_MISSING);
  const kyc = res.kyc;
  const acct = pickPayAccount(kyc, payAccountOf(row, ctx.nsLines, ctx.users));
  const v = (x: unknown) => s(x) || KYC_LABEL_MISSING;
  return {
    'SỐ CCCD': v(kyc.cccd),
    'STK NGÂN HÀNG': v(acct?.bankAccount),
    'NGÂN HÀNG': v(acct?.bankName),
    'TÊN CHỦ TK': v(acct?.accountHolder),
  };
}

/** Chèn 4 key ngay sau 'NGƯỜI PHỤ TRÁCH' (không có key đó → nối cuối). cells = null → trả nguyên baseRow. */
export function withKycCols<T extends Record<string, any>>(baseRow: T, cells: KycCells | null): T | Record<string, any> {
  if (!cells) return baseRow;
  const out: Record<string, any> = {};
  let placed = false;
  for (const [k, val] of Object.entries(baseRow)) {
    out[k] = val;
    if (k === NT_KYC_ANCHOR) { for (const h of NT_KYC_EXCEL_HEADERS) out[h] = cells[h]; placed = true; }
  }
  if (!placed) for (const h of NT_KYC_EXCEL_HEADERS) out[h] = cells[h];
  return out;
}

/** Thứ tự id ứng viên đọc userKyc của một implementerUid (bỏ trùng). */
export function resolveKycIds(users: any[], implementerUid: string): string[] {
  const user = (users || []).find((u) => personAccountIds(u).includes(implementerUid));
  const ids = [user?.uid, user?.id, implementerUid, user?.migratedFromUid, ...(user?.aliasUids || [])];
  return [...new Set(ids.filter((x): x is string => typeof x === 'string' && x.length > 0))];
}

/** Đọc userKyc cho các implementerUid khác nhau; lỗi đọc 1 uid chỉ đánh dấu uid đó. getKyc ném lỗi khi đọc thất bại. */
export async function fetchKycMap(
  uids: string[], users: any[], getKyc: (id: string) => Promise<Partial<Kyc> | null>,
): Promise<Map<string, KycResult>> {
  const candByUid = new Map<string, string[]>();
  for (const u of new Set(uids.filter(Boolean))) candByUid.set(u, resolveKycIds(users, u));
  const allIds = [...new Set([...candByUid.values()].flat())];
  const got = new Map<string, { ok: true; kyc: Partial<Kyc> | null } | { ok: false }>();
  for (let i = 0; i < allIds.length; i += 10) {
    await Promise.all(allIds.slice(i, i + 10).map(async (id) => {
      try { got.set(id, { ok: true, kyc: await getKyc(id) }); } catch { got.set(id, { ok: false }); }
    }));
  }
  const out = new Map<string, KycResult>();
  for (const [uid, cands] of candByUid) {
    let res: KycResult = { status: 'none' };
    for (const id of cands) {
      const g = got.get(id);
      if (!g || !g.ok) { res = { status: 'error' }; break; }
      if (g.kyc) { res = { status: 'ok', kyc: g.kyc }; break; }
    }
    out.set(uid, res);
  }
  return out;
}

/** Kỳ NS (period) cần tra payAccount của các dòng sắp xuất (chỉ kỳ dùng dự án theo NS). */
export function nsPeriodsNeeded(rows: any[]): string[] {
  const s2 = new Set<string>();
  for (const r of rows) {
    if (!kycEligible(r)) continue;
    const m = normalizeMonth(r.supplementFor || r.ntMonth || r.month);
    if (m && ntUsesBudgetProjects(m)) s2.add(m);
  }
  return [...s2].sort();
}

/**
 * Chuẩn bị dữ liệu xuất: userKyc + ns_lines còn thiếu kỳ. haveNsPeriods = kỳ state nsLines đã bao phủ.
 * getNsLines(periods ≤ 10) chạy từng lô. failed = có lỗi đọc nào (userKyc hoặc ns_lines).
 */
export async function prepareKycExport(args: {
  rows: any[]; users: any[]; nsLines: any[]; haveNsPeriods: string[];
  getKyc: (id: string) => Promise<Partial<Kyc> | null>;
  getNsLines: (periods: string[]) => Promise<any[]>;
}): Promise<{ ctx: KycExportCtx; failed: boolean }> {
  const eligible = args.rows.filter(kycEligible);
  const kycByUid = await fetchKycMap([...new Set(eligible.map((r) => String(r.implementerUid)))], args.users, args.getKyc);
  let failed = [...kycByUid.values()].some((r) => r.status === 'error');
  const have = new Set(args.haveNsPeriods);
  const missing = nsPeriodsNeeded(eligible).filter((p) => !have.has(p));
  let nsLines = args.nsLines;
  if (missing.length) {
    const extra: any[] = [];
    for (let i = 0; i < missing.length; i += 10) {
      try { extra.push(...(await args.getNsLines(missing.slice(i, i + 10)))); } catch { failed = true; }
    }
    const seen = new Set(nsLines.map((l) => l?.id).filter(Boolean));
    nsLines = [...nsLines, ...extra.filter((l) => !l?.id || !seen.has(l.id))];
  }
  return { ctx: { kycByUid, nsLines, users: args.users }, failed };
}

/** Ép các cột theo tên header (dòng 1) thành chuỗi + định dạng '@' (giữ số 0 đầu, không thành 1.23E+11). */
export function forceTextCols(XLSX: any, ws: any, headers: readonly string[]): void {
  if (!ws || !ws['!ref']) return;
  const range = XLSX.utils.decode_range(ws['!ref']);
  const cols: number[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const h = ws[XLSX.utils.encode_cell({ r: range.s.r, c })];
    if (h && headers.includes(String(h.v))) cols.push(c);
  }
  for (const c of cols) {
    for (let r = range.s.r + 1; r <= range.e.r; r++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell) { cell.t = 's'; cell.v = String(cell.v ?? ''); cell.z = '@'; delete cell.w; }
      else ws[addr] = { t: 's', v: '', z: '@' };
    }
  }
}

/** Worksheet «Nghiệm thu MKT» dùng chung cho component và script sample. */
export function buildNtMktWorksheet(XLSX: any, data: Record<string, any>[]) {
  const ws = XLSX.utils.json_to_sheet(data);
  forceTextCols(XLSX, ws, NT_KYC_EXCEL_HEADERS);
  return ws;
}
