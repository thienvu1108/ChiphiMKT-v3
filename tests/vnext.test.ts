import { describe, it, expect } from 'vitest';
import { getPeriodOf, periodLabel, dotsOf, currentDot, dotReportWindow, isDotReportOpen, openReportDot, DOT_REPORT_OPEN_DAYS, dotCount, periodRange, periodEndIso } from '../lib/vnext/period';
import { normLocks, openNsPeriods } from '../lib/vnext/platform';
import { summarizeTeam, summarizeBlock, checkEdit, nsLineId, userNsByProject, visibleTeams, gdkdTeamIdsFor, canRegisterAsUser, canDeleteBlock, type NsLine } from '../lib/vnext/budget';
import { formProjects, itemMetrics, prevCum, validateItem, freezeOnSubmit, rollup, byProject, type WeeklyReport } from '../lib/vnext/weekly';
import { buildReport, buildReconcile, recordCostBeforeVat, imageSlides, shareLinkValid, clampShareDays, newToken, leadGroup } from '../lib/vnext/ntReport';

const vn = (s: string) => new Date(s + '+07:00');

describe('period (21→20 → T12/2026 kéo dài → tháng lịch từ 2027-01)', () => {
  it('kỳ mới từ Tháng 11/2026', () => {
    expect(getPeriodOf(vn('2026-10-21T00:00:00'))).toBe('2026-11');
    expect(getPeriodOf(vn('2026-11-20T23:59:00'))).toBe('2026-11');
    expect(getPeriodOf(vn('2026-11-21T00:00:00'))).toBe('2026-12');
    expect(getPeriodOf(vn('2027-01-05T10:00:00'))).toBe('2027-01');
    expect(getPeriodOf(vn('2026-12-25T10:00:00'))).toBe('2026-12');
  });
  it('trước mốc giữ công thức cũ nhưng không nhảy sang 2026-11 trước 21/10', () => {
    expect(getPeriodOf(vn('2026-09-16T10:00:00'))).toBe('2026-10');
    expect(getPeriodOf(vn('2026-10-10T10:00:00'))).toBe('2026-10');
    expect(getPeriodOf(vn('2026-10-17T10:00:00'))).toBe('2026-10');
  });
  it('UTC boundary: 20/10 17:00Z = 21/10 00:00 VN', () => {
    expect(getPeriodOf(new Date('2026-10-20T17:00:00Z'))).toBe('2026-11');
    expect(getPeriodOf(new Date('2026-10-20T16:59:00Z'))).toBe('2026-10');
  });
  it('label', () => {
    expect(periodLabel('2026-11')).toBe('Tháng 11/2026 (21/10–20/11)');
    expect(periodLabel('2026-12')).toBe('Tháng 12/2026 (21/11–31/12)');
    expect(periodLabel('2027-01')).toBe('Tháng 1/2027 (1/1–31/1)');
  });
  it('4 đợt (đợt 3 = 4–11, đợt 4 = 12–19)', () => {
    const d = dotsOf('2026-11');
    expect(d.map((x) => x.label)).toEqual(['21/10 – 27/10', '21/10 – 03/11', '21/10 – 11/11', '21/10 – 19/11']);
    expect(currentDot('2026-11', vn('2026-10-29T08:00:00'))).toBe(2);
    expect(currentDot('2026-11', vn('2026-11-11T12:00:00'))).toBe(3);
    expect(currentDot('2026-11', vn('2026-11-12T08:00:00'))).toBe(4);
    expect(currentDot('2026-11', vn('2026-11-19T23:00:00'))).toBe(4);
    expect(currentDot('2026-11', vn('2026-11-20T12:00:00'))).toBe(5); // ngày 20 ngoài biên nội dung đợt 4
    expect(currentDot('2026-11', vn('2026-11-21T01:00:00'))).toBe(5);
    expect(currentDot('2026-11', vn('2026-10-20T01:00:00'))).toBe(0);
  });
  it('cửa sổ nộp Báo cáo tuần theo đợt (mỗi đợt 3 ngày)', () => {
    expect(DOT_REPORT_OPEN_DAYS).toBe(3);
    const labels = [1, 2, 3, 4].map((n) => dotReportWindow('2026-11', n).openLabel);
    expect(labels).toEqual(['27/10 – 29/10', '03/11 – 05/11', '11/11 – 13/11', '19/11 – 21/11']);
    // [đợt, ngày đầu mở, ngày cuối mở, ngày trước (đóng), ngày sau cuối (đóng)]
    const cases: [number, string, string, string, string][] = [
      [1, '2026-10-27', '2026-10-29', '2026-10-26', '2026-10-30'],
      [2, '2026-11-03', '2026-11-05', '2026-11-02', '2026-11-06'],
      [3, '2026-11-11', '2026-11-13', '2026-11-10', '2026-11-14'],
      [4, '2026-11-19', '2026-11-21', '2026-11-18', '2026-11-22'],
    ];
    for (const [n, first, last, before, after] of cases) {
      expect(isDotReportOpen('2026-11', n, vn(`${first}T00:00:00`))).toBe(true);
      expect(isDotReportOpen('2026-11', n, vn(`${last}T23:59:00`))).toBe(true);
      expect(isDotReportOpen('2026-11', n, vn(`${after}T00:00:00`))).toBe(false);
      expect(isDotReportOpen('2026-11', n, vn(`${before}T23:59:00`))).toBe(false);
    }
    expect(openReportDot('2026-11', vn('2026-10-28T12:00:00'))).toBe(1);
    expect(openReportDot('2026-11', vn('2026-11-21T12:00:00'))).toBe(4);
    expect(dotReportWindow('2026-11', 4, vn('2026-11-21T12:00:00')).state).toBe('open');
    expect(dotReportWindow('2026-11', 4, vn('2026-11-22T00:00:00')).state).toBe('closed');
    expect(dotReportWindow('2027-02', 4).openLabel).toBe('28/02 – 02/03');
  });
  it('getPeriodOf: các mốc biên kỳ 2026-11 / 2026-12 / 2027-01 …', () => {
    const cases: [string, string][] = [
      ['2026-11-20T23:59:00', '2026-11'], ['2026-11-21T00:00:00', '2026-12'],
      ['2026-12-20T10:00:00', '2026-12'], ['2026-12-21T10:00:00', '2026-12'], ['2026-12-25T10:00:00', '2026-12'], ['2026-12-31T23:59:00', '2026-12'],
      ['2027-01-01T00:00:00', '2027-01'], ['2027-01-31T12:00:00', '2027-01'], ['2027-02-01T00:00:00', '2027-02'], ['2028-02-29T12:00:00', '2028-02'],
    ];
    for (const [d, k] of cases) expect(getPeriodOf(vn(d)), d).toBe(k);
    expect(getPeriodOf(new Date('2026-12-31T16:59:00Z'))).toBe('2026-12');
    expect(getPeriodOf(new Date('2026-12-31T17:00:00Z'))).toBe('2027-01');
  });
  it('periodRange / periodEndIso', () => {
    expect(periodRange('2026-11')).toEqual({ start: { y: 2026, m: 10, d: 21 }, end: { y: 2026, m: 11, d: 20 } });
    expect(periodRange('2026-12')).toEqual({ start: { y: 2026, m: 11, d: 21 }, end: { y: 2026, m: 12, d: 31 } });
    expect(periodRange('2027-01')).toEqual({ start: { y: 2027, m: 1, d: 1 }, end: { y: 2027, m: 1, d: 31 } });
    expect(periodRange('2027-02').end).toEqual({ y: 2027, m: 2, d: 28 });
    expect(periodRange('2028-02').end).toEqual({ y: 2028, m: 2, d: 29 });
    expect(periodRange('2027-04').end).toEqual({ y: 2027, m: 4, d: 30 });
    expect(periodEndIso('2026-11')).toBe('2026-11-20T16:59:59.999Z');
    expect(periodEndIso('2026-12')).toBe('2026-12-31T16:59:59.999Z');
    expect(periodEndIso('2027-02')).toBe('2027-02-28T16:59:59.999Z');
    expect(periodEndIso('2028-02')).toBe('2028-02-29T16:59:59.999Z');
    expect(periodEndIso('2027-04')).toBe('2027-04-30T16:59:59.999Z');
  });
  it('dotCount: 5 với 2026-12, còn lại 4', () => {
    expect(dotCount('2026-12')).toBe(5);
    for (const k of ['2026-11', '2027-01', '2027-02', '2028-02']) expect(dotCount(k)).toBe(4);
  });
  it('dotsOf 2026-12: 5 đợt (4 đợt cũ + Đợt 5 20/12–31/12)', () => {
    const d = dotsOf('2026-12');
    expect(d.map((x) => x.label)).toEqual(['21/11 – 27/11', '21/11 – 03/12', '21/11 – 11/12', '21/11 – 19/12', '21/11 – 31/12']);
    expect(d[4].from).toEqual({ y: 2026, m: 12, d: 20 });
    expect(d[4].to).toEqual({ y: 2026, m: 12, d: 31 });
    expect(d[0].from).toEqual({ y: 2026, m: 11, d: 21 });
    expect(['27/11 – 29/11', '03/12 – 05/12', '11/12 – 13/12', '19/12 – 21/12', '31/12 – 02/01'])
      .toEqual([1, 2, 3, 4, 5].map((n) => dotReportWindow('2026-12', n).openLabel));
  });
  it('dotsOf 2027-01 / 2027-02: 7/14/21/28, nhãn luỹ kế từ đầu kỳ', () => {
    expect(dotsOf('2027-01').map((x) => x.label)).toEqual(['01/01 – 07/01', '01/01 – 14/01', '01/01 – 21/01', '01/01 – 28/01']);
    expect(dotsOf('2027-02').map((x) => x.label)).toEqual(['01/02 – 07/02', '01/02 – 14/02', '01/02 – 21/02', '01/02 – 28/02']);
    expect(dotsOf('2027-01')[3].from).toEqual({ y: 2027, m: 1, d: 22 });
  });
  it('currentDot gồm dotCount+1 (sau đợt cuối)', () => {
    expect(currentDot('2026-12', vn('2026-12-19T12:00:00'))).toBe(4);
    expect(currentDot('2026-12', vn('2026-12-20T00:00:00'))).toBe(5);
    expect(currentDot('2026-12', vn('2026-12-31T23:00:00'))).toBe(5);
    expect(currentDot('2026-12', vn('2027-01-01T00:00:00'))).toBe(6);
    expect(currentDot('2027-01', vn('2026-12-31T23:00:00'))).toBe(0);
    expect(currentDot('2027-01', vn('2027-01-07T12:00:00'))).toBe(1);
    expect(currentDot('2027-01', vn('2027-01-28T12:00:00'))).toBe(4);
    expect(currentDot('2027-01', vn('2027-01-29T12:00:00'))).toBe(5);
    expect(currentDot('2027-01', vn('2027-01-31T12:00:00'))).toBe(5);
  });
  // [kỳ, đợt, ngày đầu mở, ngày cuối mở] — ngày liền trước (đóng) / liền sau (đóng) tự suy ra
  const OPEN: [string, number, string, string][] = [
    ['2027-01', 1, '2027-01-07', '2027-01-09'], ['2027-01', 2, '2027-01-14', '2027-01-16'],
    ['2027-01', 3, '2027-01-21', '2027-01-23'], ['2027-01', 4, '2027-01-28', '2027-01-30'],
    ['2027-02', 1, '2027-02-07', '2027-02-09'], ['2027-02', 4, '2027-02-28', '2027-03-02'],
    ['2028-02', 4, '2028-02-28', '2028-03-01'],
    ['2027-04', 4, '2027-04-28', '2027-04-30'],
    ['2026-12', 1, '2026-11-27', '2026-11-29'], ['2026-12', 2, '2026-12-03', '2026-12-05'],
    ['2026-12', 3, '2026-12-11', '2026-12-13'], ['2026-12', 4, '2026-12-19', '2026-12-21'],
    ['2026-12', 5, '2026-12-31', '2027-01-02'],
  ];
  const dayStep = (iso: string, k: number) => { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };
  it.each(OPEN)('cửa sổ mở/đóng đầu-cuối: %s Đợt %i (%s → %s)', (key, n, first, last) => {
    expect(isDotReportOpen(key, n, vn(`${dayStep(first, -1)}T23:59:00`))).toBe(false);
    expect(isDotReportOpen(key, n, vn(`${first}T00:00:00`))).toBe(true);
    expect(isDotReportOpen(key, n, vn(`${last}T23:59:00`))).toBe(true);
    expect(isDotReportOpen(key, n, vn(`${dayStep(last, 1)}T00:00:00`))).toBe(false);
  });
  it('2026-12 Đợt 5 / 2027-01: mốc chi tiết + 31/01 đã đóng + dot ngoài phạm vi', () => {
    expect(isDotReportOpen('2026-12', 5, vn('2026-12-30T23:59:00'))).toBe(false);
    expect(isDotReportOpen('2026-12', 5, vn('2026-12-31T00:00:00'))).toBe(true);
    expect(isDotReportOpen('2026-12', 5, vn('2027-01-02T23:59:00'))).toBe(true);
    expect(isDotReportOpen('2026-12', 5, vn('2027-01-03T00:00:00'))).toBe(false);
    expect(isDotReportOpen('2027-01', 4, vn('2027-01-31T00:00:00'))).toBe(false);
    expect(isDotReportOpen('2027-01', 5, vn('2027-01-31T12:00:00'))).toBe(false);
    expect(() => dotReportWindow('2027-01', 5)).toThrow();
    expect(dotReportWindow('2027-02', 4).openLabel).toBe('28/02 – 02/03');
    expect(dotReportWindow('2028-02', 4).openLabel).toBe('28/02 – 01/03');
    expect(dotReportWindow('2027-04', 4).openLabel).toBe('28/04 – 30/04');
    expect(openReportDot('2026-12', vn('2027-01-01T12:00:00'))).toBe(5);
    expect(openReportDot('2027-01', vn('2027-01-01T12:00:00'))).toBeNull();
    expect(openReportDot('2027-01', vn('2027-01-08T12:00:00'))).toBe(1);
  });
  it('kỳ mở đăng ký NS chỉ theo «Thời gian MỞ» (14 → 5, Tháng này) + khoá kỳ đã qua', () => {
    const rec = (apply: number | null) => ({ on: true, fromDay: 14, fromMin: 0, toDay: 5, toMin: 0, apply, exceptions: [] });
    const lk = (apply: number | null) => normLocks({ open: { nsCreate: { on: true, rec: rec(apply), ranges: [] }, nsEdit: { on: true, rec: rec(null), ranges: [] } }, pastLock: { ns: { on: true, day: 27, min: 0, offset: 1 } } });
    const t = vn('2026-10-24T23:00:00').getTime();
    expect(openNsPeriods(lk(0), 'nsCreate', t)).toEqual(['2026-10']);
    expect(openNsPeriods(lk(1), 'nsCreate', t)).toEqual(['2026-11']);
    expect(openNsPeriods(lk(0), 'nsCreate', vn('2026-11-06T08:00:00').getTime())).toEqual([]);
    // Sửa NS «Mọi tháng»: mọi kỳ chưa khoá kỳ đã qua (09/2026 khoá từ 27/10)
    expect(openNsPeriods(lk(0), 'nsEdit', t)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    expect(openNsPeriods(lk(0), 'nsEdit', vn('2026-10-27T08:00:00').getTime())).toEqual(['2026-10', '2026-11', '2026-12']);
    // Không cấu hình MỞ / khoá → không khoá (giống rules)
    expect(openNsPeriods(normLocks({}), 'nsCreate', t)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  });
});

const L = (p: Partial<NsLine>): NsLine => ({ id: 'x', period: '2026-11', kind: 'user', projectId: 'P1', amount: 0, ...p } as NsLine);

describe('budget', () => {
  const lines: NsLine[] = [
    L({ kind: 'user', teamId: 'T1', ownerUid: 'a', projectId: 'P1', amount: 10 }),
    L({ kind: 'user', teamId: 'T1', ownerUid: 'b', projectId: 'P1', amount: 5 }),
    L({ kind: 'user', teamId: 'T1', ownerUid: 'b', projectId: 'P2', amount: 7 }),
    L({ kind: 'gdkd', teamId: 'T1', projectId: 'P1', amount: 3 }),
    L({ kind: 'user', teamId: 'T2', ownerUid: 'c', projectId: 'P1', amount: 4 }),
    L({ kind: 'user', teamId: 'T2', ownerUid: 'd', projectId: 'P1', amount: 9, deleted: true }),
    L({ kind: 'gdk', blockId: 'B1', projectId: 'P1', amount: 100 }),
    L({ kind: 'user', teamId: 'T1', ownerUid: 'a', projectId: 'P1', amount: 99, period: '2026-12' }),
  ];
  it('NS Phòng = Σ user + bổ sung GĐKD', () => {
    const t = summarizeTeam(lines, '2026-11', 'T1');
    expect(t.total).toBe(25); expect(t.gdkd).toBe(3); expect(t.users).toBe(22);
    expect(t.rows.find((r) => r.projectId === 'P1')!.userCount).toBe(2);
  });
  it('NS Khối = Σ Phòng + bổ sung GĐK', () => {
    const b = summarizeBlock(lines, '2026-11', 'B1', ['T1', 'T2']);
    expect(b.phong).toBe(29); expect(b.gdk).toBe(100); expect(b.total).toBe(129);
    expect(b.rows.find((r) => r.projectId === 'P1')!.teams.size).toBe(2);
  });
  it('ids & user map', () => {
    expect(nsLineId('user', '2026-11', 'T1', 'P1', 'u')).toBe('u_2026-11_T1_P1_u');
    expect(nsLineId('gdkd', '2026-11', 'T1', 'P1')).toBe('p_2026-11_T1_P1');
    expect(nsLineId('gdk', '2026-11', 'B1', 'P1')).toBe('k_2026-11_B1_P1');
    expect(userNsByProject(lines, '2026-11', 'b').get('P2')).toBe(7);
  });
  it('quyền sửa', () => {
    const userLine = { kind: 'user' as const, teamId: 'T1', ownerUid: 'a' };
    expect(checkEdit({ uid: 'a', role: 'user', teamId: 'T1' }, userLine, { windowOpen: true, isNew: true }).ok).toBe(true);
    expect(checkEdit({ uid: 'a', role: 'user', teamId: 'T1' }, userLine, { windowOpen: false, isNew: false }).ok).toBe(false);
    expect(checkEdit({ uid: 'z', role: 'admin' }, userLine, { windowOpen: false, isNew: false }).ok).toBe(true);
    const g = checkEdit({ uid: 'g', role: 'gdkd', gdkdTeamIds: ['T1'] }, userLine, { windowOpen: true, isNew: false });
    expect(g).toMatchObject({ ok: true, needsReason: true, notifyOwner: true });
    expect(checkEdit({ uid: 'g', role: 'gdkd', gdkdTeamIds: ['T1'] }, userLine, { windowOpen: true, isNew: true }).ok).toBe(false);
    expect(checkEdit({ uid: 'g', role: 'gdkd', gdkdTeamIds: ['T2'] }, userLine, { windowOpen: true, isNew: false }).ok).toBe(false);
    expect(checkEdit({ uid: 'g2', role: 'gdkd', gdkdTeamIds: ['T1'] }, { kind: 'gdkd', teamId: 'T1' }, { windowOpen: true, isNew: true }).ok).toBe(false); // đã bỏ bổ sung GĐKD
    expect(checkEdit({ uid: 'k', role: 'gd_khoi', blockIds: ['B1'] }, { kind: 'gdkd', teamId: 'T1' }, { windowOpen: true, isNew: false }).ok).toBe(false);
    expect(checkEdit({ uid: 'k', role: 'gd_khoi', blockIds: ['B1'] }, { kind: 'gdk', blockId: 'B1' }, { windowOpen: true, isNew: true }).ok).toBe(false); // đã bỏ bổ sung GĐK
    expect(checkEdit({ uid: 'k', role: 'gd_khoi', blockIds: ['B1'] }, { kind: 'khoi', blockId: 'B1', ownerUid: 'k' }, { windowOpen: true, isNew: true }).ok).toBe(true);
    expect(checkEdit({ uid: 'k', role: 'gd_khoi', blockIds: ['B1'] }, { kind: 'khoi', blockId: 'B2', ownerUid: 'k' }, { windowOpen: true, isNew: true }).ok).toBe(false);
    expect(checkEdit({ uid: 'k', role: 'gd_khoi', blockIds: ['B1'] }, { kind: 'khoi', blockId: 'B1', ownerUid: 'k' }, { windowOpen: false, isNew: true }).ok).toBe(false);
    expect(checkEdit({ uid: 't', role: 'tro_ly_khoi', blockIds: ['B1'] }, { kind: 'khoi', blockId: 'B1', ownerUid: 't' }, { windowOpen: true, isNew: true }).ok).toBe(true); // Trợ lý Khối cũng Đăng ký MKT
    expect(checkEdit({ uid: 'z', role: 'admin' }, { kind: 'gdkd', teamId: 'T1' }, { windowOpen: true, isNew: true }).ok).toBe(false); // bỏ hẳn bổ sung, kể cả Admin
    expect(checkEdit({ uid: 'z', role: 'admin' }, { kind: 'gdk', blockId: 'B1' }, { windowOpen: true, isNew: false }).ok).toBe(false);
    expect(canRegisterAsUser('gd_khoi')).toBe(false); expect(canRegisterAsUser('mod')).toBe(false); expect(canRegisterAsUser('gdkd')).toBe(true);
  });
  it('team Ngừng hoạt động & nhiều GĐKD', () => {
    const ts = [{ id: 'T1', status: 'active' }, { id: 'T2', status: 'inactive' }, { id: 'T3' }];
    expect(visibleTeams(ts, 'user').map((t) => t.id)).toEqual(['T1', 'T3']);
    expect(visibleTeams(ts, 'admin').length).toBe(3);
    expect(visibleTeams(ts, 'mod').map((t) => t.id)).toEqual(['T1', 'T3']); // Mod cũng ẩn Phòng ngừng
    expect(gdkdTeamIdsFor('g2', 'gdkd', 'T9', [{ id: 'T1', gdkdUids: ['g1', 'g2'] }])).toEqual(['T9', 'T1']);
    expect(gdkdTeamIdsFor('g2', 'user', 'T9', [{ id: 'T1', gdkdUids: ['g2'] }])).toEqual([]);
  });
});

describe('weekly', () => {
  const ns = new Map([['P1', 100], ['P2', 50]]);
  const reps: WeeklyReport[] = [
    { period: '2026-11', dot: 1, uid: 'a', items: [{ projectId: 'P1', cumCost: 30, leads: 3, interested: 1, nsAtSubmit: 80 }, { projectId: 'P3', cumCost: 5, leads: 0, interested: 0 }], submittedAt: 'x' },
    { period: '2026-11', dot: 2, uid: 'a', items: [{ projectId: 'P1', cumCost: 120, leads: 10, interested: 2 }] },
  ];
  it('dự án có NS tự hiện; orphan (NS bị gỡ) mặc định bị bỏ — includeOrphans để audit', () => {
    const f = formProjects(ns, reps);
    expect(f.map((x) => x.projectId).sort()).toEqual(['P1', 'P2']);
    const orphans = formProjects(ns, reps, { includeOrphans: true });
    expect(orphans.map((x) => x.projectId).sort()).toEqual(['P1', 'P2', 'P3']);
    expect(orphans.find((x) => x.projectId === 'P3')!.noBudget).toBe(true);
    expect(formProjects(new Map(), []).length).toBe(0);
  });
  it('metrics luôn dùng NS hiện hành; freezeOnSubmit vẫn ghi nsAtSubmit để lịch sử', () => {
    const m = itemMetrics(reps[1].items[0], { liveNs: 100, prevCum: prevCum(reps, 2, 'P1'), submitted: false });
    expect(m).toMatchObject({ ns: 100, cum: 120, dotCost: 90, remaining: -20, pct: 120, over: true, cpl: 12 });
    const s = itemMetrics(reps[0].items[0], { liveNs: 100, prevCum: 0, submitted: true });
    expect(s.ns).toBe(100); // không còn giữ nsAtSubmit=80
    const s2 = itemMetrics(reps[0].items[0], { liveNs: 150, prevCum: 0, submitted: true });
    expect(s2).toMatchObject({ ns: 150, remaining: 120, pct: 20 });
    expect(validateItem({ projectId: 'P1', cumCost: 20, leads: 1, interested: 0 }, 30)).toMatch(/nhỏ hơn/);
    expect(validateItem({ projectId: 'P1', cumCost: 40, leads: 1, interested: 2 }, 30)).toMatch(/quan tâm/);
    expect(freezeOnSubmit([{ projectId: 'P2', cumCost: 1, leads: 0, interested: 0 }], ns)[0].nsAtSubmit).toBe(50);
  });
  it('rollup Khối → Phòng → User với Đã nộp/Chưa nộp', () => {
    const users = [{ uid: 'a', name: 'A', teamId: 'T1', blockId: 'B1' }, { uid: 'b', name: 'B', teamId: 'T1', blockId: 'B1' }, { uid: 'c', name: 'C', teamId: 'T2', blockId: 'B1' }];
    const nsByUser = new Map([['a', ns], ['b', new Map([['P1', 10]])]]);
    const r = rollup({ period: '2026-11', dot: 1, users, reports: reps, nsByUser });
    expect(r.total.expected).toBe(2); expect(r.total.submitted).toBe(1);
    expect(r.blocks[0].teams[0].users.find((u) => u.uid === 'b')!.submitted).toBe(false);
    // P3 orphan (không còn NS) bị bỏ → chỉ còn P1 cum=30
    expect(r.total.cum).toBe(30);
    expect(byProject(r.blocks).find((p) => p.projectId === 'P1')!.cum).toBe(30);
    expect(byProject(r.blocks).find((p) => p.projectId === 'P3')).toBeUndefined();
  });
});

describe('nghiệm thu report', () => {
  const recs = [
    { id: 'r1', month: '2026-11', teamId: 'T1', projectId: 'P1', projectName: 'Dự án 1', status: 'Đã nghiệm thu', caNhanFb: 100, caNhanZalo: 20, visaFb: 10, caNhanNopTien: 12 },
    { id: 'r2', month: '2026-11', teamId: 'T1', projectId: 'P1', projectName: 'Dự án 1', status: 'Đã nghiệm thu', dangTinCtyChuaVat: 50, caNhanNapTienQuaCty: 30, caNhanNopTien: 4 },
    { id: 'r3', month: '2026-11', teamId: 'T1', projectId: 'P2', status: 'Chưa nghiệm thu', digitalFb: 999 },
  ];
  it('chỉ Đã nghiệm thu; nhóm Công ty; lead cộng theo dự án', () => {
    const r = buildReport(recs, { month: '2026-11' });
    expect(r.records.length).toBe(2);
    expect(r.groups.map((g) => g.group)).toEqual(['caNhan', 'visa', 'congTy']);
    expect(r.groups.find((g) => g.group === 'congTy')!.cost).toBe(80);
    expect(r.projects[0]).toMatchObject({ projectId: 'P1', cost: 210, leads: 16 });
    expect(r.total.leads).toBe(16);
    expect(leadGroup(recs[0])).toBe('caNhan');
    expect(r.groups.find((g) => g.group === 'visa')!.projects[0].rows[0].leads).toBeNull();
  });
  it('slide ảnh: chưa có ảnh vẫn có 1 slide; 3 ảnh/slide', () => {
    const s = imageSlides([{ id: 'r1' }, { id: 'r2' }], [1, 2, 3, 4].map((i) => ({ acceptanceId: 'r1', order: i })));
    expect(s.length).toBe(3); expect(s[2]).toMatchObject({ recordId: 'r2', images: [] });
  });
  it('share link', () => {
    const now = new Date('2026-11-01T00:00:00Z');
    expect(shareLinkValid({ expiresAt: '2026-11-02T00:00:00Z' } as any, now).ok).toBe(true);
    expect(shareLinkValid({ expiresAt: '2026-10-02T00:00:00Z' } as any, now).ok).toBe(false);
    expect(shareLinkValid({ expiresAt: '2026-11-02T00:00:00Z', revokedAt: 'x' } as any, now).reason).toMatch(/thu hồi/);
    expect(clampShareDays(90)).toBe(30); expect(clampShareDays(0)).toBe(7); expect(clampShareDays(-3)).toBe(1);
    expect(newToken()).toHaveLength(32);
  });
});

import { resolveFirestoreDbId } from '../src/vnext/dbTarget';
describe('staging DB guard', () => {
  it('host lạ không bao giờ dùng DB thật', () => {
    expect(resolveFirestoreDbId('chiphi-mkt', 'chiphi.mayhomes.net')).toBe('chiphi-mkt');
    expect(resolveFirestoreDbId('chiphi-mkt', 'chiphimkt-v2-git-feat-v-next-x.vercel.app')).toBe('chiphi-mkt-staging');
    expect(resolveFirestoreDbId('chiphi-mkt', 'chiphimkt-v2-staging.vercel.app', 'chiphi-mkt')).toBe('chiphi-mkt-staging');
    expect(resolveFirestoreDbId('chiphi-mkt', 'chiphimkt-v2-staging.vercel.app', 'chiphi-mkt-staging')).toBe('chiphi-mkt-staging');
    expect(resolveFirestoreDbId('chiphi-mkt', 'localhost', 'chiphi-mkt-staging')).toBe('chiphi-mkt-staging');
  });
});

import { resolveTeamId } from '../src/vnext/ctx';
describe('resolveTeamId', () => {
  it('teamId hoặc teamName', () => {
    const ts = [{ id: 'T1', name: 'MAY05.19 - A', teamCode: 'MAY05.19' }];
    expect(resolveTeamId(ts, 'T1')).toBe('T1');
    expect(resolveTeamId(ts, '', 'MAY05.19  - A')).toBe('T1');
    expect(resolveTeamId(ts, '', 'may05.19')).toBe('T1');
    expect(resolveTeamId(ts, '', 'X')).toBe('');
  });
});

import { normalizeMonth } from '../lib/vnext/ntReport';
describe('normalizeMonth', () => {
  it('formats', () => {
    expect(normalizeMonth('2026-09')).toBe('2026-09');
    expect(normalizeMonth('09.2026')).toBe('2026-09');
    expect(normalizeMonth('Kì 1 - Tháng 8')).toBe('2026-08');
    expect(normalizeMonth('Kì 2 - Tháng 8')).toBe('2026-08');
  });
});


describe('buildReconcile NS ↔ NT', () => {
  const ns = [
    { kind: 'user', period: '2026-11', ownerUid: 'u1', ownerName: 'An', teamId: 'T1', blockId: 'B1', projectId: 'P1', amount: 100 },
    { kind: 'user', period: '2026-11', ownerUid: 'u1', ownerName: 'An', teamId: 'T1', blockId: 'B1', projectId: 'P2', amount: 50 },
    { kind: 'gdkd', period: '2026-11', teamId: 'T1', projectId: 'P1', amount: 999 }, // không tính
  ];
  const acc = [
    { id: 'A1', status: 'Đã nghiệm thu', month: '2026-11', implementerUid: 'u1', implementerName: 'An', teamId: 'T1', blockId: 'B1', projectId: 'P1', projectName: 'Park', digitalFb: 40, visaFb: 10 },
    { id: 'A2', status: 'Đã nghiệm thu', month: '2026-11', implementerUid: 'u1', implementerName: 'An', teamId: 'T1', projectId: 'P2', projectName: 'Rivus', caNhanFb: 80 },
    { id: 'A3', status: 'Chưa', month: '2026-11', implementerUid: 'u1', projectId: 'P1', digitalFb: 999 },
  ];
  it('gom theo user×dự án, % và chênh', () => {
    const rows = buildReconcile(ns, acc, { month: '2026-11' });
    expect(rows).toHaveLength(2);
    const p1 = rows.find((r) => r.projectId === 'P1')!;
    expect(p1.ns).toBe(100); expect(p1.cost).toBe(50); expect(p1.diff).toBe(50); expect(p1.pct).toBe(50);
    const p2 = rows.find((r) => r.projectId === 'P2')!;
    expect(p2.ns).toBe(50); expect(p2.cost).toBe(80); expect(p2.diff).toBe(-30); expect(p2.pct).toBe(160);
  });
  it('recordCostBeforeVat', () => expect(recordCostBeforeVat({ digitalFb: 10, visaFb: 5, caNhanFb: 3 })).toBe(18));

  it('gồm cả đăng ký khoi của GĐ Khối (gắn theo blockId, không teamId), bỏ gdkd', () => {
    const ns2 = [
      { kind: 'khoi', period: '2026-11', ownerUid: 'g1', ownerName: 'GĐ Khối', blockId: 'B1', projectId: 'PK', amount: 200 },
      { kind: 'gdkd', period: '2026-11', teamId: 'T1', blockId: 'B1', projectId: 'PK', amount: 999 }, // không tính
    ];
    const acc2 = [
      { id: 'K1', status: 'Đã nghiệm thu', month: '2026-11', implementerUid: 'g1', implementerName: 'GĐ Khối', blockId: 'B1', projectId: 'PK', digitalFb: 120 },
    ];
    // Lọc theo Khối B1 → NS khoi + NT của GĐK khớp theo uid×dự án
    const rows = buildReconcile(ns2, acc2, { month: '2026-11', blockId: 'B1' });
    const pk = rows.find((r) => r.projectId === 'PK')!;
    expect(pk.ns).toBe(200); expect(pk.cost).toBe(120); expect(pk.blockId).toBe('B1');
  });
});

describe('Xoá Khối + ẩn Phòng Ngừng hoạt động', () => {
  const teams = [
    { id: 'T1', blockId: 'B1', status: 'active', teamCode: 'A1' },
    { id: 'T2', blockId: 'B1', status: 'inactive', teamCode: 'A2' },
    { id: 'T3', blockId: 'B2', status: 'inactive', teamCode: 'B1' },
  ];
  it('chỉ Admin', () => expect(canDeleteBlock('mod', { id: 'B2' }, teams).ok).toBe(false));
  it('chặn khi còn Phòng hoạt động', () => { const r = canDeleteBlock('admin', { id: 'B1' }, teams); expect(r.ok).toBe(false); expect(r.reason).toContain('A1'); });
  it('cho xoá khi chỉ còn Phòng ngừng', () => expect(canDeleteBlock('admin', { id: 'B2' }, teams).ok).toBe(true));
  it('user không thấy Phòng ngừng, admin thấy', () => {
    expect(visibleTeams(teams, 'user').map((t) => t.id)).toEqual(['T1']);
    expect(visibleTeams(teams, 'admin')).toHaveLength(3);
  });
});

import { ntImplementerRequired, cutoffInputValue, cutoffFromInput } from '../lib/vnext/ntCutoff';
describe('NT cutoff Người phụ trách', () => {
  it('chưa cấu hình → không bắt buộc', () => expect(ntImplementerRequired(undefined)).toBe(false));
  it('trước/sau mốc (giờ VN)', () => {
    const c = cutoffFromInput('2026-11-01')!;
    expect(ntImplementerRequired(c, new Date('2026-10-31T16:59:59Z'))).toBe(false);
    expect(ntImplementerRequired(c, new Date('2026-10-31T17:00:00Z'))).toBe(true);
    expect(ntImplementerRequired({ seconds: c.getTime() / 1000 }, new Date('2026-11-02T00:00:00Z'))).toBe(true);
    expect(cutoffInputValue(c)).toBe('2026-11-01');
  });
});

import { gdkdTeamIdsFor as _gt, checkEdit as _ce } from '../lib/vnext/budget';
import { canApprove as _ca } from '../lib/vnext/onboarding';
describe('GĐ Khối kiêm GĐKD', () => {
  const teams = [{ id: 'T1', gdkdUids: ['k1'] }, { id: 'T2', gdkdUids: ['old'] }, { id: 'T3', gdkdUids: [] }];
  it('gdkdTeamIdsFor: GĐK theo gdkdUids (+UID cũ), không theo teamId hồ sơ', () => {
    expect(_gt('k1', 'gd_khoi', 'T3', teams)).toEqual(['T1']);
    expect(_gt('k1', 'gd_khoi', '', teams, ['old']).sort()).toEqual(['T1', 'T2']);
    expect(_gt('x', 'gd_khoi', 'T3', teams)).toEqual([]);
    expect(_gt('g', 'gdkd', 'T3', teams, ['old']).sort()).toEqual(['T2', 'T3']);
  });
  it('checkEdit: GĐK kiêm sửa dòng bổ sung GĐKD của Phòng kiêm', () => {
    const a = { uid: 'k1', role: 'gd_khoi', teamId: '', gdkdTeamIds: ['T1'], blockIds: ['B9'] } as any;
    expect(_ce(a, { kind: 'gdkd', teamId: 'T1' } as any, { windowOpen: true, isNew: true }).ok).toBe(false); // đã bỏ bổ sung GĐKD
    expect(_ce(a, { kind: 'gdkd', teamId: 'T3' } as any, { windowOpen: true, isNew: true }).ok).toBe(false);
  });
  it('canApprove: GĐK kiêm duyệt NVKD Phòng kiêm dù Phòng có GĐKD', () => {
    const r: any = { uid: 'n', position: 'nvkd', teamId: 'T1', blockId: 'B1', status: 'pending', kind: 'onboarding' };
    expect(_ca({ uid: 'k1', role: 'gd_khoi', blockIds: ['B9'], gdkdTeamIds: ['T1'] }, r, { team: teams[0] }).ok).toBe(true);
    expect(_ca({ uid: 'k2', role: 'gd_khoi', blockIds: ['B9'], gdkdTeamIds: [] }, r, { team: teams[0] }).ok).toBe(false);
  });
});
