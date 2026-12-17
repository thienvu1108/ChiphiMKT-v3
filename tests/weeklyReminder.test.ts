import { describe, it, expect, beforeEach } from 'vitest';
import {
  reminderTargets, missingProjects, shouldShowWeeklyReminder, weeklyNavTarget, navActionFor, reminderDismissKey,
  setWeeklyFormOpen, getWeeklyFormOpen,
} from '../lib/vnext/weeklyReminder';
import type { NsLine } from '../lib/vnext/budget';
import type { WeeklyReport } from '../lib/vnext/weekly';

const vn = (s: string) => new Date(s + '+07:00');
const tg = (s: string) => reminderTargets(vn(s)).map((t) => `${t.period}#${t.dot}`);

describe('reminderTargets', () => {
  it.each([
    ['2026-11-26T12:00:00', []],
    ['2026-11-27T00:00:00', ['2026-12#1']],
    ['2026-11-29T23:59:00', ['2026-12#1']],
    ['2026-11-30T00:00:00', []],
    ['2026-12-03T09:00:00', ['2026-12#2']],
    ['2026-12-05T09:00:00', ['2026-12#2']],
    ['2026-12-06T00:00:00', []],
    ['2026-12-11T00:00:00', ['2026-12#3']],
    ['2026-12-13T23:59:00', ['2026-12#3']],
    ['2026-12-14T00:00:00', []],
    ['2026-12-19T10:00:00', ['2026-12#4']],
    ['2026-12-20T10:00:00', ['2026-12#4']],
    ['2026-12-21T10:00:00', ['2026-12#4']], // getPeriodOf = 2027-01 nhưng Đợt 4 kỳ trước còn mở
    ['2026-12-22T00:00:00', []],
    ['2026-12-30T23:59:00', []],
    ['2026-12-31T00:00:00', ['2026-12#5']],
    ['2027-01-01T00:00:00', ['2026-12#5']],
    ['2027-01-02T23:59:00', ['2026-12#5']],
    ['2027-01-03T00:00:00', []],
    ['2027-01-07T00:00:00', ['2027-01#1']],
    ['2027-01-31T10:00:00', []],
    ['2027-02-28T10:00:00', ['2027-02#4']],
    ['2027-03-01T10:00:00', ['2027-02#4']],
    ['2027-03-02T23:59:00', ['2027-02#4']],
    ['2027-03-03T00:00:00', []],
    ['2028-03-01T10:00:00', ['2028-02#4']],
    ['2028-03-02T00:00:00', []],
  ])('%s → %j', (d, exp) => { expect(tg(d as string)).toEqual(exp); });
  it('takeWeeklyTarget: dot 5 chỉ hợp lệ với kỳ 2026-12', async () => {
    const { takeWeeklyTarget, WEEKLY_TARGET_KEY } = await import('../lib/vnext/weeklyReminder');
    const store: Record<string, string> = {};
    (globalThis as any).sessionStorage = { getItem: (k: string) => store[k] ?? null, removeItem: (k: string) => { delete store[k]; }, setItem: (k: string, v: string) => { store[k] = v; } };
    const take = (o: any) => { store[WEEKLY_TARGET_KEY] = JSON.stringify(o); return takeWeeklyTarget(); };
    expect(take({ period: '2026-12', dot: 5 })).toEqual({ period: '2026-12', dot: 5 });
    expect(take({ period: '2027-01', dot: 5 })).toBeNull();
    expect(take({ period: '2026-12', dot: 6 })).toBeNull();
    expect(take({ period: '2027-01', dot: 4 })).toEqual({ period: '2027-01', dot: 4 });
    delete (globalThis as any).sessionStorage;
  });
  it('window.openTo = ngày cuối cửa sổ', () => {
    const t = reminderTargets(vn('2026-12-21T10:00:00'))[0];
    expect(t.window.openTo).toEqual({ y: 2026, m: 12, d: 21 });
    expect(reminderTargets(vn('2027-03-01T10:00:00'))[0].window.openTo).toEqual({ y: 2027, m: 3, d: 2 });
    expect(reminderTargets(vn('2027-01-01T10:00:00'))[0].window.openTo).toEqual({ y: 2027, m: 1, d: 2 });
  });
});

const P = '2026-12';
const L = (p: Partial<NsLine>): NsLine => ({ id: 'l' + Math.random(), period: P, kind: 'user', projectId: 'P1', ownerUid: 'u1', amount: 100, ...p } as NsLine);
const rep = (p: Partial<WeeklyReport> & Record<string, any>): WeeklyReport => ({ period: P, dot: 2, uid: 'u1', items: [], ...p } as any);
const sub = (pids: string[], x: Record<string, any> = {}) => rep({ submittedAt: '2026-12-03T01:00:00Z', items: pids.map((projectId) => ({ projectId, cumCost: 1, leads: 0, interested: 0 })), ...x });
const run = (lines: NsLine[], reports: WeeklyReport[] = [], supports: any = {}) => missingProjects({ lines, supports, reports, uid: 'u1', period: P, dot: 2 }).map((m) => m.projectId);

describe('missingProjects', () => {
  const lines = [L({ projectId: 'P1' }), L({ projectId: 'P2' })];
  it('chưa nộp → tất cả dự án', () => { expect(run(lines)).toEqual(['P1', 'P2']); });
  it('nộp đủ → không thiếu', () => { expect(run(lines, [sub(['P1', 'P2'])])).toEqual([]); });
  it('nộp thiếu 1 dự án', () => { expect(run(lines, [sub(['P1'])])).toEqual(['P2']); });
  it('doc deleted hoặc chưa submittedAt không tính là đã nộp', () => {
    expect(run(lines, [sub(['P1', 'P2'], { deleted: true })])).toEqual(['P1', 'P2']);
    expect(run(lines, [rep({ items: [{ projectId: 'P1' } as any] })])).toEqual(['P1', 'P2']);
  });
  it('đợt khác / người khác không tính', () => {
    expect(run(lines, [sub(['P1', 'P2'], { dot: 1 })])).toEqual(['P1', 'P2']);
    expect(run(lines, [sub(['P1', 'P2'], { uid: 'u2' })])).toEqual(['P1', 'P2']);
  });
  it('bỏ dòng bị từ chối / amount 0 / đã xoá / của người khác / kỳ khác', () => {
    const l = [
      L({ id: 'r1', projectId: 'R' }), L({ projectId: 'Z', amount: 0 }), L({ projectId: 'D', deleted: true }),
      L({ projectId: 'O', ownerUid: 'u2' }), L({ projectId: 'K', period: '2026-11' }), L({ projectId: 'OK' }),
      L({ projectId: 'G', kind: 'gdkd' as any }),
    ];
    expect(run(l, [], { r1: { status: 'rejected', amount: 100 } })).toEqual(['OK']);
  });
  it('dòng khoi tính và đánh dấu hasKhoi / hasUser', () => {
    const r = missingProjects({ lines: [L({ projectId: 'K1', kind: 'khoi' }), L({ projectId: 'U1' })], supports: {}, reports: [], uid: 'u1', period: P, dot: 2 });
    expect(r.find((x) => x.projectId === 'K1')).toMatchObject({ hasKhoi: true, hasUser: false });
    expect(r.find((x) => x.projectId === 'U1')).toMatchObject({ hasKhoi: false, hasUser: true });
  });
});

describe('shouldShowWeeklyReminder', () => {
  const ok = { canSubmit: true, toggleOn: true, onWeeklyTab: false, dismissed: false, missingCount: 2, gated: false };
  it('hiện khi đủ điều kiện', () => { expect(shouldShowWeeklyReminder(ok)).toBe(true); });
  it.each([
    ['toggle tắt', { toggleOn: false }], ['không quyền', { canSubmit: false }], ['đang ở tab', { onWeeklyTab: true }],
    ['đã Để sau', { dismissed: true }], ['missing 0', { missingCount: 0 }], ['popup khác', { gated: true }],
  ])('ẩn: %s', (_n, o) => { expect(shouldShowWeeklyReminder({ ...ok, ...(o as any) })).toBe(false); });
});

describe('điều hướng / key / store', () => {
  it('weeklyNavTarget', () => {
    expect(weeklyNavTarget({ role: 'gd_khoi', hasUserLines: false, hasKhoiLines: true })).toBe('khoi');
    expect(weeklyNavTarget({ role: 'tro_ly_khoi', hasUserLines: false, hasKhoiLines: true })).toBe('khoi');
    expect(weeklyNavTarget({ role: 'gd_khoi', hasUserLines: true, hasKhoiLines: true })).toBe('team');
    expect(weeklyNavTarget({ role: 'user', hasUserLines: true, hasKhoiLines: false })).toBe('team');
    expect(weeklyNavTarget({ role: 'gdkd', hasUserLines: true, hasKhoiLines: false })).toBe('team');
  });
  it('navActionFor', () => {
    expect(navActionFor('team')).toEqual({ kind: 'shell', tab: 'team-weekly' });
    expect(navActionFor('khoi')).toEqual({ kind: 'block', tab: 'block-mgmt', sub: 'block-myweekly' });
  });
  it('reminderDismissKey', () => { expect(reminderDismissKey('u1', '2026-12', 3)).toBe('vn-weekly-popup:u1:2026-12:3'); });
  beforeEach(() => setWeeklyFormOpen(false));
  it('store form đang mở', () => {
    expect(getWeeklyFormOpen()).toBe(false);
    setWeeklyFormOpen(true);
    expect(getWeeklyFormOpen()).toBe(true);
  });
});
