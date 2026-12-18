import { describe, it, expect } from 'vitest';
import { canBanMonthOptions, defaultCanBanMonth } from '../lib/vnext/canBan';

const d = (iso: string) => new Date(iso);

describe('canBanMonthOptions', () => {
  it('18/12/2026 có 2026-12, 2027-01, 2027-02 và giữ tháng cũ', () => {
    const o = canBanMonthOptions(['2026-08', '2026-11', 'bad'], d('2026-12-18T05:00:00Z'));
    expect(o).toEqual(expect.arrayContaining(['2026-12', '2027-01', '2027-02', '2026-08', '2026-09']));
    expect(o[0]).toBe('2027-02');
    expect(new Set(o).size).toBe(o.length);
    expect(defaultCanBanMonth(o, d('2026-12-18T05:00:00Z'))).toBe('2026-12');
  });
  it('05/03/2027 có 2027-03..2027-05, mặc định kỳ hiện tại', () => {
    const t = d('2027-03-05T05:00:00Z');
    const o = canBanMonthOptions(['2026-11'], t);
    expect(o).toEqual(expect.arrayContaining(['2027-03', '2027-04', '2027-05']));
    expect(defaultCanBanMonth(o, t)).toBe('2027-03');
  });
  it('không có acceptance: kỳ hiện tại -3 .. +2', () => {
    const o = canBanMonthOptions([], d('2027-03-05T05:00:00Z'));
    expect(o).toEqual(['2027-05', '2027-04', '2027-03', '2027-02', '2027-01', '2026-12']);
  });
});
