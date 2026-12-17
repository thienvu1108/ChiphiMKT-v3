import { describe, it, expect } from 'vitest';
import { isDotReportOpen, vnParts, addPeriods, parsePeriod } from '../lib/vnext/period';

/**
 * Bản chép NGUYÊN logic firestore.rules (weeklyShapeOk + vnWeeklyDotOpen) sang TS — giờ VN y/m/d.
 * Khi sửa rules phải sửa đúng hàm này và ngược lại; test so với isDotReportOpen cho mọi ngày 01/11/2026 → 31/03/2028.
 */
const vnMIdx = (period: string) => { const { y, m } = parsePeriod(period); return y * 12 + m; };
function rulesWeeklyShapeDotOk(period: string, dot: number): boolean {
  return dot >= 1 && (dot <= 4 || (dot === 5 && period === '2026-12'));
}
function rulesVnWeeklyDotOpen(period: string, dot: number, date: Date): boolean {
  const t = vnParts(date); // request.time + 7h
  const M = vnMIdx(period);
  const cur = t.y * 12 + t.m;
  const d = t.d;
  const leap = t.y % 4 === 0 && (t.y % 100 !== 0 || t.y % 400 === 0);
  return M > 0 && (M > 2027 * 12
    ? ((cur === M && dot >= 1 && d >= dot * 7 && d <= dot * 7 + 2)
      || (dot === 4 && cur === M + 1 && t.m === 3 && d <= (leap ? 1 : 2)))
    : ((dot === 1 && ((cur === M - 1 && d >= 27 && d <= 29)
      || (cur === M && d === 1 && t.m === 3 && !leap)))
    || (dot === 2 && cur === M && d >= 3 && d <= 5)
    || (dot === 3 && cur === M && d >= 11 && d <= 13)
    || (dot === 4 && cur === M && d >= 19 && d <= 21)
    || (dot === 5 && M === 2026 * 12 + 12 && ((cur === M && d === 31) || (cur === M + 1 && d <= 2)))));
}

describe('mirror firestore.rules vnWeeklyDotOpen ≡ isDotReportOpen', () => {
  it('khớp 100% mọi ngày 01/11/2026 → 31/03/2028 × kỳ 2026-11..2028-03 × dot 1..5', () => {
    const periods: string[] = [];
    for (let p = '2026-11'; p <= '2028-03'; p = addPeriods(p, 1)) periods.push(p);
    expect(periods.length).toBe(17);
    let checked = 0, openCount = 0;
    const start = Date.UTC(2026, 10, 1), end = Date.UTC(2028, 2, 31);
    for (let ms = start; ms <= end; ms += 86400_000) {
      const day = new Date(ms);
      const iso = day.toISOString().slice(0, 10);
      // 00:00 và 23:59 giờ VN của ngày đó (biên ngày)
      for (const hhmm of ['T00:00:00+07:00', 'T23:59:59+07:00']) {
        const date = new Date(iso + hhmm);
        for (const period of periods) for (let dot = 1; dot <= 5; dot++) {
          const rules = rulesWeeklyShapeDotOk(period, dot) && rulesVnWeeklyDotOpen(period, dot, date);
          const lib = isDotReportOpen(period, dot, date);
          if (rules !== lib) throw new Error(`khác nhau: ${period} dot ${dot} ${iso}${hhmm} rules=${rules} lib=${lib}`);
          checked++; if (lib) openCount++;
        }
      }
    }
    expect(checked).toBeGreaterThan(80000);
    expect(openCount).toBeGreaterThan(0);
  });
});
