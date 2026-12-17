/**
 * Popup «Nhắc nộp Báo cáo tuần» — phần THUẦN (không React, không Firestore).
 * Cửa sổ nộp lấy từ lib/vnext/period (trùng firestore.rules vnWeeklyDotOpen).
 */
import { useSyncExternalStore } from 'react';
import { addPeriods, dotCount, dotReportWindow, getPeriodOf, openReportDot, type DotReportWindow } from './period.js';
import { userNsByProject, type NsLine } from './budget.js';
import { formProjects, type WeeklyReport } from './weekly.js';
import { isNsReportableLine, reportableNsAmount, type Support } from './support.js';

export type ReminderTarget = { period: string; dot: number; window: DotReportWindow };

/** Kỳ+đợt đang trong cửa sổ nộp tại `date`. Ưu tiên kỳ hiện tại; đầu kỳ mới vẫn còn Đợt cuối kỳ trước (vd 01–02/01/2027 → 2026-12#5; 01–02/03 → Đợt 4 kỳ tháng 2). */
export function reminderTargets(date: Date): ReminderTarget[] {
  const cur = getPeriodOf(date);
  const out: ReminderTarget[] = [];
  for (const period of [cur, addPeriods(cur, -1)]) {
    const dot = openReportDot(period, date);
    if (dot != null) out.push({ period, dot, window: dotReportWindow(period, dot, date) });
  }
  return out;
}

export type MissingProject = { projectId: string; ns: number; hasUser: boolean; hasKhoi: boolean };

const isSubmitted = (r: WeeklyReport) => !!r.submittedAt && !(r as any).deleted;

/** Dự án user phải báo cáo (cùng logic WeeklyForm) mà chưa có trong báo cáo đã nộp của đợt. */
export function missingProjects(a: {
  lines: NsLine[]; supports: Record<string, Partial<Support> | undefined>; reports: WeeklyReport[];
  uid: string; period: string; dot: number;
}): MissingProject[] {
  const { lines, supports, reports, uid, period, dot } = a;
  if (!uid) return [];
  const ns = userNsByProject(lines, period, uid, {
    includeLine: (l) => isNsReportableLine(l, supports[l.id]),
    amountOf: (l) => reportableNsAmount(l, supports[l.id]),
  });
  const projs = formProjects(ns, reports);
  const sub = reports.find((r) => r.period === period && r.dot === dot && r.uid === uid && isSubmitted(r));
  const done = new Set((sub?.items || []).map((i) => i.projectId));
  const kindsOf = (pid: string) => {
    let hasUser = false, hasKhoi = false;
    for (const l of lines) {
      if (l.period !== period || l.ownerUid !== uid || l.projectId !== pid || l.deleted || !(Number(l.amount) > 0)) continue;
      if (!isNsReportableLine(l, supports[l.id])) continue;
      if (l.kind === 'user') hasUser = true; else if (l.kind === 'khoi') hasKhoi = true;
    }
    return { hasUser, hasKhoi };
  };
  return projs.filter((p) => !done.has(p.projectId)).map((p) => ({ projectId: p.projectId, ns: p.ns, ...kindsOf(p.projectId) }));
}

export function shouldShowWeeklyReminder(a: {
  canSubmit: boolean; toggleOn: boolean; onWeeklyTab: boolean; dismissed: boolean; missingCount: number; gated: boolean;
}): boolean {
  return a.canSubmit && a.toggleOn && !a.onWeeklyTab && !a.dismissed && a.missingCount > 0 && !a.gated;
}

export type WeeklyNav = 'team' | 'khoi';
/** GĐ Khối / Trợ lý chỉ có dòng khoi → 'khoi'; còn dòng user thiếu (NVKD/GĐKD/kiêm GĐKD) → 'team' ưu tiên. */
export function weeklyNavTarget(a: { role: string; hasUserLines: boolean; hasKhoiLines: boolean }): WeeklyNav {
  if (a.hasUserLines) return 'team';
  if (a.hasKhoiLines) return 'khoi';
  return a.role === 'gd_khoi' || a.role === 'tro_ly_khoi' ? 'khoi' : 'team';
}

export type NavAction =
  | { kind: 'shell'; tab: 'team-weekly' }
  | { kind: 'block'; tab: 'block-mgmt'; sub: 'block-myweekly' };
export function navActionFor(target: WeeklyNav): NavAction {
  return target === 'khoi' ? { kind: 'block', tab: 'block-mgmt', sub: 'block-myweekly' } : { kind: 'shell', tab: 'team-weekly' };
}

export const reminderDismissKey = (uid: string, period: string, dot: number) => `vn-weekly-popup:${uid}:${period}:${dot}`;
export const WEEKLY_TARGET_KEY = 'vn-weekly-target';

/** Đọc gợi ý kỳ/đợt do popup ghi và xoá sau 3 s (chịu được StrictMode / đọc 2 lần khi khởi tạo). */
export function takeWeeklyTarget(): { period: string; dot: number } | null {
  try {
    const raw = sessionStorage.getItem(WEEKLY_TARGET_KEY);
    if (!raw) return null;
    setTimeout(() => { try { sessionStorage.removeItem(WEEKLY_TARGET_KEY); } catch { /* ignore */ } }, 3000);
    const o = JSON.parse(raw);
    return o && /^\d{4}-\d{2}$/.test(String(o.period)) && Number(o.dot) >= 1 && Number(o.dot) <= dotCount(String(o.period)) ? { period: String(o.period), dot: Number(o.dot) } : null;
  } catch { return null; }
}

// ── Store nhỏ: form Báo cáo tuần đang mở (popup ẩn khi user đang ở tab này) ──
let formOpen = false;
const subs = new Set<() => void>();
export function setWeeklyFormOpen(v: boolean) {
  if (formOpen === v) return;
  formOpen = v;
  subs.forEach((f) => f());
}
export const getWeeklyFormOpen = () => formOpen;
export function useWeeklyFormOpen(): boolean {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => formOpen, () => false);
}
