/**
 * Kỳ Marketing (v-next) — NGUỒN DUY NHẤT về kỳ (giờ Việt Nam). 3 chế độ:
 *  1. key ≤ 2026-11: Tháng M/YYYY = 21/(M-1) → 20/M (áp dụng từ Tháng 11/2026 = 21/10/2026).
 *     Trước mốc đó giữ công thức cũ (ngày ≥ 15 → tháng sau).
 *  2. key = 2026-12 (PERIOD_EXT, kỳ kéo dài): 21/11/2026 → 31/12/2026; có 5 đợt Báo cáo tuần.
 *  3. key ≥ 2027-01 (PERIOD_CAL_FROM): kỳ = tháng lịch 01/M → ngày cuối tháng M; 4 đợt (7/14/21/28).
 */
export const VNEXT_PERIOD_CUTOVER = '2026-11';
/** Kỳ kéo dài tới hết 31/12/2026 (21/11/2026 → 31/12/2026, 5 đợt Báo cáo tuần). */
export const PERIOD_EXT = '2026-12';
/** Từ kỳ này trở đi, kỳ = tháng lịch (01 → cuối tháng). */
export const PERIOD_CAL_FROM = '2027-01';
export const KY_START_DAY = 21;

/** Đồng hồ (staging có thể giả lập qua globalThis.__VNEXT_NOW__ — chỉ bật khi dùng DB staging). */
export function now(): Date {
  const o = (globalThis as any).__VNEXT_NOW__;
  if (o) { const d = new Date(o); if (!isNaN(d.getTime())) return d; }
  return new Date();
}

export type VnParts = { y: number; m: number; d: number; hh: number; mm: number };

/** Ngày/giờ theo Asia/Saigon (UTC+7, không có DST). */
export function vnParts(date: Date = now()): VnParts {
  const t = new Date(date.getTime() + 7 * 3600_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hh: t.getUTCHours(), mm: t.getUTCMinutes() };
}

export function periodKey(y: number, m: number): string {
  while (m > 12) { m -= 12; y += 1; }
  while (m < 1) { m += 12; y -= 1; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function parsePeriod(key: string): { y: number; m: number } {
  const [y, m] = String(key || '').split('-').map(Number);
  return { y, m };
}

export function addPeriods(key: string, n: number): string {
  const { y, m } = parsePeriod(key);
  return periodKey(y, m + n);
}

/** Kỳ chứa ngày `date` (giờ VN). */
export function getPeriodOf(date: Date = now()): string {
  const p = vnParts(date);
  const calKey = periodKey(p.y, p.m);
  if (calKey >= PERIOD_CAL_FROM) return calKey;
  const o = p.y * 10000 + p.m * 100 + p.d;
  if (o >= 20261121 && o <= 20261231) return PERIOD_EXT;
  const next = periodKey(p.y, p.m + 1);
  const cur = periodKey(p.y, p.m);
  const nk = p.d >= KY_START_DAY ? next : cur;
  if (nk >= VNEXT_PERIOD_CUTOVER) return nk;
  // Trước mốc áp dụng: công thức cũ (ngày ≥ 15 → tháng sau), không vượt quá kỳ trước mốc
  const legacy = p.d >= 15 ? next : cur;
  return legacy >= VNEXT_PERIOD_CUTOVER ? addPeriods(VNEXT_PERIOD_CUTOVER, -1) : legacy;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Biên cũ 21/(M-1) → 20/M (kỳ ≤ 2026-11; cũng là biên tính 4 đợt đầu của kỳ 2026-12). */
function legacyRange(key: string) {
  const { y, m } = parsePeriod(key);
  const s = parsePeriod(periodKey(y, m - 1));
  return { start: { y: s.y, m: s.m, d: KY_START_DAY }, end: { y, m, d: 20 } };
}

/** Ngày bắt đầu/kết thúc kỳ dưới dạng {y,m,d}. */
export function periodRange(key: string) {
  const { y, m } = parsePeriod(key);
  if (key === PERIOD_EXT) return { start: { y: 2026, m: 11, d: KY_START_DAY }, end: { y, m, d: 31 } };
  if (key >= PERIOD_CAL_FROM) return { start: { y, m, d: 1 }, end: { y, m, d: daysInMonth(y, m) } };
  return legacyRange(key);
}

/** ISO cuối ngày cuối kỳ (20/M, 31/12/2026 hoặc ngày cuối tháng; Asia/Saigon 23:59:59.999 = UTC 16:59:59.999 cùng ngày). Dùng làm mốc «tỉ lệ tại kỳ». */
export function periodEndIso(key: string): string {
  const { end } = periodRange(key);
  return new Date(Date.UTC(end.y, end.m - 1, end.d, 16, 59, 59, 999)).toISOString();
}

/** "Tháng 11/2026 (21/10–20/11)" */
export function periodLabel(key: string): string {
  if (!key) return '';
  const { y, m } = parsePeriod(key);
  const r = periodRange(key);
  return `Tháng ${m}/${y} (${r.start.d}/${r.start.m}–${r.end.d}/${r.end.m})`;
}

export function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Đợt Báo cáo tuần (nội dung):
 *  - key ≤ 2026-11: 4 đợt theo biên cũ 21/(M−1)–20/M: 1: 21–27/(M−1) · 2: 28/(M−1)–3/M · 3: 4–11/M · 4: 12–19/M
 *  - key = 2026-12: Đợt 1–4 như trên (biên cũ 21/11→20/12) + Đợt 5: 20/12 → 31/12/2026
 *  - key ≥ 2027-01: 1: 01–07 · 2: 08–14 · 3: 15–21 · 4: 22–28 (29–31 ngoài biên nội dung)
 * Cửa sổ NỘP của mỗi đợt: DOT_REPORT_OPEN_DAYS ngày lịch tính từ ngày `to` (mốc nộp 7/14/21/28 hoặc mốc cũ).
 */
export type Ymd = { y: number; m: number; d: number };
export type Dot = { n: number; from: Ymd; to: Ymd; label: string };

/** Số ngày lịch MỞ nộp/sửa báo cáo, tính từ ngày `to` của đợt (gồm cả `to`); mọi đợt đều 3 ngày (tự tràn tháng/năm qua addCalendarDays). */
export const DOT_REPORT_OPEN_DAYS = 3;
/** @deprecated giữ để tương thích; dùng DOT_REPORT_OPEN_DAYS. */
export const DOT_REPORT_OPEN_SPAN: readonly [number, number, number, number, number] = [3, 3, 3, 3, 3];

/** Số đợt Báo cáo tuần của kỳ: 5 với 2026-12, còn lại 4. */
export function dotCount(key: string): number {
  return key === PERIOD_EXT ? 5 : 4;
}

export function addCalendarDays(base: Ymd, k: number): Ymd {
  // UTC noon tránh lệch DST; lịch VN không DST nên ổn.
  const t = new Date(Date.UTC(base.y, base.m - 1, base.d + k, 12, 0, 0));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function dotsOf(key: string): Dot[] {
  const mk = (start: Ymd, ranges: [Ymd, Ymd][]): Dot[] => ranges.map(([f, t], i) => ({ n: i + 1, from: f, to: t,
    // Nhãn hiển thị: chi phí cộng dồn từ đầu kỳ → mọi đợt hiện từ ngày bắt đầu kỳ. Biên from/to giữ nguyên.
    label: `${pad(start.d)}/${pad(start.m)} – ${pad(t.d)}/${pad(t.m)}` }));
  if (key >= PERIOD_CAL_FROM) {
    const { start } = periodRange(key);
    const day = (d: number): Ymd => ({ y: start.y, m: start.m, d });
    return mk(start, [[day(1), day(7)], [day(8), day(14)], [day(15), day(21)], [day(22), day(28)]]);
  }
  // key ≤ 2026-12: 4 đợt đầu theo biên cũ 21/(M-1) → 20/M
  const { start, end } = legacyRange(key);
  const dim = daysInMonth(start.y, start.m);
  const add = (base: Ymd, k: number) => {
    let d = base.d + k, m = base.m, y = base.y;
    if (d > dim) { d -= dim; const p = parsePeriod(periodKey(y, m + 1)); y = p.y; m = p.m; }
    return { y, m, d };
  };
  const ranges: [Ymd, Ymd][] = [
    [add(start, 0), add(start, 6)],
    [add(start, 7), { y: end.y, m: end.m, d: 3 }],
    [{ y: end.y, m: end.m, d: 4 }, { y: end.y, m: end.m, d: 11 }],
    [{ y: end.y, m: end.m, d: 12 }, { y: end.y, m: end.m, d: 19 }],
  ];
  if (key === PERIOD_EXT) ranges.push([{ y: 2026, m: 12, d: 20 }, { y: 2026, m: 12, d: 31 }]);
  return mk(start, ranges);
}

const ord = (p: Ymd) => p.y * 10000 + p.m * 100 + p.d;

/** Đợt nội dung hiện tại (1..dotCount) của kỳ `key`; 0 nếu trước kỳ, dotCount(key)+1 nếu đã qua đợt cuối (kể cả các ngày ngoài biên nội dung như 20/M hay 29–31). */
export function currentDot(key: string, date: Date = now()): number {
  const p = vnParts(date);
  const o = ord(p);
  const ds = dotsOf(key);
  if (o < ord(ds[0].from)) return 0;
  for (const d of ds) if (o >= ord(d.from) && o <= ord(d.to)) return d.n;
  // Ngày ngoài biên nội dung (vd 20/M, 29–31) nhưng sau đợt cuối → coi là sau đợt cuối.
  return dotCount(key) + 1;
}

export type DotReportWindow = {
  n: number;
  contentFrom: Ymd; contentTo: Ymd;
  openFrom: Ymd; openTo: Ymd;
  openLabel: string;
  state: 'upcoming' | 'open' | 'closed';
  isOpen: boolean;
};

/** Cửa sổ nộp/sửa Báo cáo tuần của 1 đợt: mở từ ngày `to` trong DOT_REPORT_OPEN_DAYS ngày. */
export function dotReportWindow(key: string, n: number, date: Date = now()): DotReportWindow {
  const d = dotsOf(key)[n - 1];
  if (!d) throw new Error('dot out of range');
  const span = DOT_REPORT_OPEN_DAYS;
  const openFrom = d.to;
  const openTo = addCalendarDays(d.to, span - 1);
  const o = ord(vnParts(date));
  const state: DotReportWindow['state'] =
    o < ord(openFrom) ? 'upcoming' : o > ord(openTo) ? 'closed' : 'open';
  return {
    n, contentFrom: d.from, contentTo: d.to, openFrom, openTo,
    openLabel: `${pad(openFrom.d)}/${pad(openFrom.m)} – ${pad(openTo.d)}/${pad(openTo.m)}`,
    state, isOpen: state === 'open',
  };
}

export function isDotReportOpen(key: string, n: number, date: Date = now()): boolean {
  return n >= 1 && n <= dotCount(key) && dotReportWindow(key, n, date).isOpen;
}

/** Đợt đang trong cửa sổ nộp (ưu tiên đợt nhỏ hơn nếu hiếm khi chồng); null nếu không có. */
export function openReportDot(key: string, date: Date = now()): number | null {
  for (let n = 1, c = dotCount(key); n <= c; n++) if (isDotReportOpen(key, n, date)) return n;
  return null;
}

// Khung đăng ký NS cũ (settings/global.budgetStartDay/EndDay, nsUnlockedPeriods) đã BỎ — chỉ còn «Thời gian MỞ» (vnLocks/current), xem lib/vnext/platform.ts openNsPeriods.
