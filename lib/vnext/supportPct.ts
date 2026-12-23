/**
 * Tỉ lệ hỗ trợ MKT theo dự án (Quản lý Ban KD › Tỉ lệ hỗ trợ MKT).
 *  - projects.supportPct: % hỗ trợ MKT của dự án (0–100, null = chưa đặt)
 *  - projects.supportNote: ghi chú / điều kiện (≤ 2000 ký tự, hiển thị nguyên văn)
 *  - projects.supportConditional: boolean — ghi chú là chính sách có điều kiện (badge cam «Có điều kiện»)
 * Từ kỳ SUPPORT_V2_FROM (2026-12) KHÔNG còn rơi về % chung của Ban; kỳ trước giữ logic cũ (legacy*).
 * Các trường cũ (supportBonus*, supportMaxPerSale, supportCdt, ban_kd.supportPct...) vẫn nằm trong dữ liệu
 * nhưng không còn đọc/hiển thị/ghi. Mỗi lần đổi ghi thêm 1 phần tử vào supportPctHistory (tối đa 100).
 */
import { periodEndIso } from './period';

export type PctHistory = { at: string; byUid: string; byName: string; from: number | null; to: number | null; scope: 'ban' | 'project'; note?: string; kind?: 'pct' | 'max'; noteFrom?: string; noteTo?: string };

/** Kỳ đầu tiên dùng mô hình mới (chỉ % riêng dự án + ghi chú). */
export const SUPPORT_V2_FROM = '2026-12';
export const SUPPORT_NOTE_MAX = 2000;
const isPeriod = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s);

/** Ghi chú hỗ trợ MKT của dự án (trim cuối, cắt 2000; không phải chuỗi → ''). */
export const supportNoteOf = (p: any): string => (typeof p?.supportNote === 'string' ? p.supportNote.trimEnd().slice(0, SUPPORT_NOTE_MAX) : '');
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
/** Có điều kiện = cờ projects.supportConditional === true (không suy luận theo nội dung ghi chú). */
export function hasSupportCondition(p: any): boolean { return p?.supportConditional === true; }
/** 'none' = không có ghi chú; 'conditional' = chính sách có điều kiện (cờ); còn lại 'note'. */
export type SupportNoteKind = 'none' | 'conditional' | 'note';
export function supportNoteKind(p: any): SupportNoteKind { if (!supportNoteOf(p).trim()) return 'none'; return hasSupportCondition(p) ? 'conditional' : 'note'; }

export const validPct = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;

const norm = (s?: string) => (s || '').toLowerCase().trim();

/** Ban của dự án: theo banKdId, rơi về banKdName (dữ liệu cũ). */
export function banOfProject<B extends { id: string; name?: string }>(p: { banKdId?: string; banKdName?: string } | null | undefined, bans: B[]): B | undefined {
  if (!p) return undefined;
  if (p.banKdId) { const b = bans.find((x) => x.id === p.banKdId); if (b) return b; }
  if (p.banKdName) return bans.find((x) => norm(x.name) === norm(p.banKdName));
  return undefined;
}

type PBan = { id: string; name?: string; supportPct?: unknown; supportPctHistory?: unknown };
type PProj = { supportPct?: unknown; supportPctHistory?: unknown; banKdId?: string; banKdName?: string } | null | undefined;

/** % hiệu lực (mô hình mới): CHỈ riêng dự án → null (chưa đặt). `bans` giữ cho tương thích chữ ký, bỏ qua. */
export function effectiveSupportPct(p: { supportPct?: unknown; [k: string]: unknown } | null | undefined, _bans?: unknown): { pct: number; source: 'project' } | null {
  if (!p) return null;
  return validPct(p.supportPct) ? { pct: p.supportPct, source: 'project' } : null;
}
/** Logic CŨ (riêng dự án → % chung của Ban) — chỉ dùng cho kỳ < SUPPORT_V2_FROM. */
export function legacyEffectiveSupportPct(p: { supportPct?: unknown; banKdId?: string; banKdName?: string } | null | undefined, bans: { id: string; name?: string; supportPct?: unknown }[]): { pct: number; source: 'project' | 'ban' } | null {
  if (!p) return null;
  if (validPct(p.supportPct)) return { pct: p.supportPct, source: 'project' };
  const b = banOfProject(p, bans);
  if (b && validPct(b.supportPct)) return { pct: b.supportPct as number, source: 'ban' };
  return null;
}

/**
 * Tái dựng % tại thời điểm cutoff từ supportPctHistory (bỏ kind:'max').
 * - Bản ghi cuối có at ≤ cutoff → `to` (null = bỏ tỉ lệ riêng / chưa đặt ở scope này)
 * - Không có bản ghi ≤ cutoff nhưng có bản sau → `from` của bản sớm nhất sau cutoff (giá trị trước khi đổi = kỳ trước)
 * - Không có lịch sử → current; đánh dấu usedCurrent
 */
export function pctAtCutoff(history: unknown, current: unknown, cutoffIso: string): { value: number | null; usedCurrent: boolean } {
  const rows = (Array.isArray(history) ? history : [])
    .filter((h: any) => h && typeof h.at === 'string' && h.kind !== 'max')
    .slice()
    .sort((a: any, b: any) => String(a.at).localeCompare(String(b.at)));
  let last: any = null;
  for (const h of rows) {
    if (String(h.at) <= cutoffIso) last = h;
    else break;
  }
  if (last) {
    if (validPct(last.to)) return { value: last.to, usedCurrent: false };
    if (last.to === null || last.to === undefined) return { value: null, usedCurrent: false };
    return { value: null, usedCurrent: false };
  }
  const next = rows.find((h: any) => String(h.at) > cutoffIso);
  if (next) {
    if (validPct(next.from)) return { value: next.from, usedCurrent: false };
    if (next.from === null || next.from === undefined) return { value: null, usedCurrent: false };
  }
  if (validPct(current)) return { value: current as number, usedCurrent: true };
  if (current === null || current === undefined) return { value: null, usedCurrent: !rows.length };
  return { value: null, usedCurrent: true };
}

/** Logic CŨ y nguyên (riêng dự án → % Ban, as-of cuối kỳ) — cho kỳ < SUPPORT_V2_FROM. */
export function legacyBaseSupportPctAtPeriod(p: PProj, bans: PBan[], period: string): { pct: number; source: 'project' | 'ban'; fallback?: 'current' } | null {
  if (!p || !period) return legacyEffectiveSupportPct(p, bans);
  const cutoff = periodEndIso(period);
  const proj = pctAtCutoff(p.supportPctHistory, p.supportPct, cutoff);
  if (validPct(proj.value)) return { pct: proj.value as number, source: 'project', ...(proj.usedCurrent ? { fallback: 'current' as const } : {}) };
  const b = banOfProject(p, bans);
  if (!b) return null;
  const ban = pctAtCutoff(b.supportPctHistory, b.supportPct, cutoff);
  if (validPct(ban.value)) return { pct: ban.value as number, source: 'ban', ...(ban.usedCurrent ? { fallback: 'current' as const } : {}) };
  return null;
}

/**
 * % hỗ trợ MKT của dự án theo kỳ (as-of cuối ngày cuối kỳ, giờ VN: 20/M với kỳ ≤ 2026-11, 31/12/2026 với 2026-12, cuối tháng M từ 2027-01).
 * Kỳ < SUPPORT_V2_FROM → logic cũ (kể cả rơi về % Ban). Kỳ ≥ 2026-12 hoặc không có kỳ → chỉ riêng dự án.
 * Không có lịch sử bao phủ kỳ → dùng tỉ lệ hiện tại (fallback: 'current').
 */
export function baseSupportPctAtPeriod(p: PProj, bans: PBan[], period: string): { pct: number; source: 'project' | 'ban'; fallback?: 'current' } | null {
  if (isPeriod(period) && period < SUPPORT_V2_FROM) return legacyBaseSupportPctAtPeriod(p, bans, period);
  if (!p) return null;
  if (!isPeriod(period)) return effectiveSupportPct(p);
  const proj = pctAtCutoff(p.supportPctHistory, p.supportPct, periodEndIso(period));
  return validPct(proj.value) ? { pct: proj.value as number, source: 'project', ...(proj.usedCurrent ? { fallback: 'current' as const } : {}) } : null;
}

export const fmtPct = (n: number) => `${Math.round(n * 100) / 100}%`.replace('.', ',');

/** Cột Excel «Tỉ lệ hỗ trợ MKT (%)» — số % theo kỳ (projectId + cuối kỳ). Ghi chú khi fallback tỉ lệ hiện tại (*). */
export const EXCEL_PCT_COL = 'Tỉ lệ hỗ trợ MKT (%)';
export const EXCEL_PCT_NOTE_COL = 'Ghi chú tỉ lệ';
export const EXCEL_SUPPORT_NOTE_COL = 'Ghi chú hỗ trợ MKT';
export const EXCEL_PCT_FALLBACK_NOTE = '* Không có lịch sử bao phủ kỳ — đang hiện tỉ lệ hiện tại';
export function excelSupportPctFields(
  p: PProj & { id?: string; supportNote?: unknown },
  bans: PBan[],
  period: string,
): { [EXCEL_PCT_COL]: number | ''; [EXCEL_PCT_NOTE_COL]: string; [EXCEL_SUPPORT_NOTE_COL]: string } {
  const e = baseSupportPctAtPeriod(p, bans, period);
  return {
    [EXCEL_PCT_COL]: e ? e.pct : '',
    [EXCEL_PCT_NOTE_COL]: e?.fallback === 'current' ? EXCEL_PCT_FALLBACK_NOTE : '',
    [EXCEL_SUPPORT_NOTE_COL]: isPeriod(period) && period >= SUPPORT_V2_FROM ? supportNoteOf(p) : '',
  };
}

/** Nhãn dự án trong ô chọn khi Đăng ký MKT. */
export function projectLabelWithPct(p: any, _bans?: unknown): string {
  const name = String(p?.name ?? '');
  const e = effectiveSupportPct(p);
  const kind = supportNoteKind(p);
  if (e) return `${name} · Hỗ trợ MKT ${fmtPct(e.pct)}${kind === 'conditional' ? ' (có điều kiện)' : kind === 'note' ? ' (có ghi chú)' : ''}`;
  const n = supportNoteOf(p).trim();
  return n && fold(n) === 'khong co' ? `${name} · Không hỗ trợ MKT` : name;
}

export function pushPctHistory(prev: unknown, h: PctHistory): PctHistory[] {
  return [...(Array.isArray(prev) ? prev : []), h].slice(-100);
}
