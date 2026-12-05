/** Popup «Nhắc nộp Báo cáo tuần»: trong cửa sổ nộp của đợt, người có đăng ký MKT chưa nộp đủ thấy nhắc + nút đi thẳng tới Báo cáo tuần.
 *  Ngoài cửa sổ: vỏ ngoài render null và KHÔNG mount phần trong → 0 đọc Firestore. */
import React, { useEffect, useMemo, useState } from 'react';
import { now } from '../../lib/vnext/period';
import {
  reminderTargets, missingProjects, shouldShowWeeklyReminder, weeklyNavTarget, reminderDismissKey,
  useWeeklyFormOpen, WEEKLY_TARGET_KEY, type ReminderTarget, type WeeklyNav,
} from '../../lib/vnext/weeklyReminder';
import { vnCan, useNsLines, useWeekly, projectName, type VCtx } from './ctx';
import { useSupport } from './SupportViews';
import { Modal, Btn, Badge } from './ui';

/** Popup / cổng khác phải đóng trước khi hiện nhắc (dò DOM như PayGateBanner). */
const OTHER_POPUPS = [
  'vn-todo-popup', 'vn-kyc-form', 'vn-kyc-gate', 'vn-namereq-gate', 'vn-onboarding-modal', 'vn-paygate-popup', 'vn-gdk-ban-return-gate',
].map((t) => `[data-testid="${t}"]`).join(',');

const pad = (n: number) => String(n).padStart(2, '0');
const targetKey = (t?: ReminderTarget) => (t ? `${t.period}|${t.dot}` : '');

function readDismissed(key: string) { try { return sessionStorage.getItem(key) === '1'; } catch { return false; } }

export function WeeklyReminderPopup({ c, onGo, onActiveChange }: { c: VCtx; onGo: (target: WeeklyNav) => void; onActiveChange?: (active: boolean) => void }) {
  const [targets, setTargets] = useState<ReminderTarget[]>(() => reminderTargets(now()));
  useEffect(() => {
    const tick = () => setTargets((prev) => {
      const next = reminderTargets(now());
      return prev.map((t) => targetKey(t)).join(',') === next.map((t) => targetKey(t)).join(',') ? prev : next;
    });
    tick();
    const i = setInterval(tick, 60_000);
    return () => clearInterval(i);
  }, []);
  const eligible = vnCan(c, 'vn.weekly.submit') && vnCan(c, 'vn.weekly.login_popup');
  const target = eligible ? targets[0] : undefined;
  useEffect(() => { if (!target) onActiveChange?.(false); }, [targetKey(target)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!target) return null;
  return <React.Fragment key={targetKey(target)}><WeeklyReminderInner c={c} target={target} onGo={onGo} onActiveChange={onActiveChange} /></React.Fragment>;
}

function WeeklyReminderInner({ c, target, onGo, onActiveChange }: { c: VCtx; target: ReminderTarget; onGo: (t: WeeklyNav) => void; onActiveChange?: (a: boolean) => void }) {
  const { period, dot, window: win } = target;
  const { lines, loaded: linesLoaded } = useNsLines(c, [period], 'mine');
  const sup = useSupport(c, [period], { mine: true });
  const { reports, loaded: repLoaded } = useWeekly(c, period, 'mine');
  const onWeeklyTab = useWeeklyFormOpen();
  const dkey = reminderDismissKey(c.uid, period, dot);
  const [dismissed, setDismissed] = useState(() => readDismissed(dkey));
  const [gated, setGated] = useState(true);
  const [settled, setSettled] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const loaded = linesLoaded && repLoaded;

  useEffect(() => {
    const t = () => setGated(!!document.querySelector(OTHER_POPUPS));
    t();
    const i = setInterval(t, 1000);
    return () => clearInterval(i);
  }, []);
  // Chờ dữ liệu ổn định (nsSupport không có cờ loaded) rồi mới quyết định.
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => setSettled(true), 700);
    return () => clearTimeout(t);
  }, [loaded]);
  useEffect(() => { const t = setTimeout(() => setTimedOut(true), 5000); return () => clearTimeout(t); }, []);

  const missing = useMemo(() => missingProjects({ lines, supports: sup, reports, uid: c.uid, period, dot }), [lines, sup, reports, c.uid, period, dot]);
  const ready = loaded && settled;
  const show = ready && shouldShowWeeklyReminder({
    canSubmit: vnCan(c, 'vn.weekly.submit'), toggleOn: vnCan(c, 'vn.weekly.login_popup'),
    onWeeklyTab, dismissed, missingCount: missing.length, gated,
  });
  // active: đang tải (tối đa 5 s) hoặc đang hiện; ngoài ra false → popup Chính sách được hiện.
  const active = !dismissed && (show || (!ready && !timedOut) || (ready && missing.length > 0 && gated && !onWeeklyTab));
  useEffect(() => { onActiveChange?.(active); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onActiveChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!show) return null;
  const later = () => { try { sessionStorage.setItem(dkey, '1'); } catch { /* ignore */ } setDismissed(true); };
  const go = () => {
    const nav = weeklyNavTarget({ role: c.role, hasUserLines: missing.some((m) => m.hasUser), hasKhoiLines: missing.some((m) => m.hasKhoi) });
    try { sessionStorage.setItem(WEEKLY_TARGET_KEY, JSON.stringify({ period, dot })); } catch { /* ignore */ }
    later();
    onGo(nav);
  };
  const [, mm] = period.split('-');
  const to = win.openTo;
  return (
    <Modal open onClose={later} title="Nhắc nộp Báo cáo tuần" footer={<div className="flex flex-wrap justify-end gap-2 w-full">
      <Btn onClick={later} data-testid="vn-weekly-reminder-later">Để sau</Btn>
      <Btn primary onClick={go} data-testid="vn-weekly-reminder-go">Làm báo cáo tuần ›</Btn></div>}>
      <div className="space-y-3 text-[13px]" data-testid="vn-weekly-reminder">
        <div className="rounded-lg border border-[#F5C26B] bg-[#FFF8EB] px-3 py-2 text-[#8A5300] font-semibold">
          Báo cáo tuần Đợt {dot} đang mở · Kỳ {mm}/{period.slice(0, 4)} · nộp đến hết ngày {pad(to.d)}/{pad(to.m)}/{to.y} (23:59)
        </div>
        <div>Bạn có <b>{missing.length}</b> dự án đã đăng ký ngân sách MKT nhưng chưa nộp báo cáo Đợt {dot}:</div>
        <ul className="space-y-1.5">
          {missing.map((m) => (
            <li key={m.projectId} className="flex items-center gap-2 border-b border-[var(--mh-surface-2)] pb-1" data-testid="vn-weekly-reminder-item">
              <span className="flex-1 font-medium">{projectName(c, m.projectId)}</span>
              <Badge c="warn">Chưa báo cáo</Badge>
            </li>
          ))}
        </ul>
        <div className="text-[11px] text-[var(--mh-text-3)]">Thông báo tự tắt khi bạn đã nộp đủ hoặc hết hạn.</div>
      </div>
    </Modal>
  );
}
