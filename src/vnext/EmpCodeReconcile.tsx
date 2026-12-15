/**
 * MC-22: Màn «Đối chiếu Mã NV» (Admin / Super Admin). CCCD CHỈ nằm trong bộ nhớ của phiên này:
 * không ghi Firestore, không export, không log. Ghi từng user trong 1 transaction (users + employeeCodes + auditLogs).
 */
import React, { useMemo, useRef, useState } from 'react';
import { collection, doc, getDocs, runTransaction } from 'firebase/firestore';
import { Badge, Btn, Card, Empty, Kpi, Modal, Tabs } from './ui';
import type { VCtx } from './ctx';
import { loadXlsx } from '../lib/loadXlsx';
import { clearCoreTeamCache, loadCoreTeamData } from './useCoreTeamIndex';
import { buildCoreTeamIndex, type CoreIndex } from '../../lib/vnext/coreTeamIndex';
import { normalizeEmployeeCode } from '../../lib/vnext/employeeCode';
import {
  parseCoreTeamCccdWorkbook, reconcileEmployeeCodes, buildReconcileWrites, precheck, runIdOf, WRITABLE_KINDS,
  type ReconItem, type ReconKind, type ReconResult, type ReconUser,
} from '../../lib/vnext/empCodeReconcile';

const GROUPS: { kind: ReconKind; label: string; short: string; hint: string }[] = [
  { kind: 'verifySelf', label: 'Tự khai → xác minh', short: 'a', hint: 'Mã tự khai khớp CCCD + tên trong danh sách Core team. Nâng lên «đã xác minh».' },
  { kind: 'flagConflict', label: 'Gắn cờ lệch', short: 'b', hint: 'CCCD ứng với mã khác. Chỉ gắn cờ lệch CCCD, KHÔNG đổi mã hiện tại.' },
  { kind: 'assignExact', label: 'Gán mới khớp hoàn toàn', short: 'c', hint: 'CCCD + tên khớp, user chưa có mã. Tick để gán.' },
  { kind: 'assignReview', label: 'CCCD khớp / tên gần giống', short: 'd', hint: 'CCCD khớp nhưng tên khác chút. Duyệt từng dòng.' },
  { kind: 'suggestNameDiff', label: 'Gợi ý: tên khác', short: 'e', hint: 'Chỉ gợi ý — không ghi tự động.' },
  { kind: 'suggestNameOnly', label: 'Gợi ý: theo tên', short: 'f', hint: 'Chỉ gợi ý — không ghi tự động.' },
];
const SKIP_VI: Record<string, string> = {
  multi_uid_same_cccd: 'Nhiều tài khoản cùng CCCD', bad_code: 'Mã sai định dạng', retired: 'Mã đã nghỉ việc',
  conflict_multi: 'Mã/người trùng nhiều dòng', code_taken: 'Mã đã có người giữ', linked_or_merged: 'Tài khoản đã liên kết/gộp',
};
const REASON_VI: Record<string, string> = {
  CCCD_NAME_MATCH: 'CCCD + tên khớp', CCCD_NAME_SIMILAR: 'CCCD khớp · tên gần giống', CCCD_NAME_DIFFERENT: 'CCCD khớp · tên khác', NAME_ONLY: 'Chỉ khớp tên',
};
/** Chỉ map khi hiển thị; giá trị reason trong dữ liệu giữ nguyên. */
const matchLabel = (i: ReconItem): string => {
  if (i.kind === 'flagConflict') return 'CCCD ứng với mã khác';
  if (i.kind === 'verifySelf') return 'CCCD + mã khớp';
  if (i.kind === 'suggestNameDiff') return 'CCCD khớp · tên khác';
  if (i.kind === 'suggestNameOnly') return 'Chỉ khớp tên';
  return REASON_VI[i.reason || ''] || i.reason || '';
};
const key = (i: ReconItem) => `${i.kind}:${i.uid}`;
const uidOfUser = (u: any) => String(u?.uid || u?.id || '');

type Outcome = { ok: number; skipped: { item: ReconItem; why: string }[]; errors: { item: ReconItem; why: string }[]; runId: string };

export function EmpCodeReconcile({ c, users, onClose }: { c: VCtx; users: any[]; onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState<ReconResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [tab, setTab] = useState<ReconKind>('verifySelf');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [index, setIndex] = useState<CoreIndex | null>(null);
  const [codeDocs, setCodeDocs] = useState<{ id: string; uid?: string; source?: string }[]>([]);

  const userBy = useMemo(() => new Map(users.map((u) => [uidOfUser(u), u])), [users]);
  const projName = (pid: string) => String((c.projects || []).find((p: any) => p.id === pid)?.name || pid);
  const projectsOf = (code: string) => [...(index?.projectsOfCode.get(normalizeEmployeeCode(code)) || [])].map(projName);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    setBusy(true); setErr(''); setRes(null); setOutcome(null); setFileName(f.name);
    try {
      const XLSX: any = await loadXlsx();
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const parsed = parseCoreTeamCccdWorkbook(XLSX, wb);
      if (parsed.errors.length) { setErr(parsed.errors.join('; ')); return; }
      clearCoreTeamCache(c.db);
      const [kycSnap, codeSnap, core] = await Promise.all([getDocs(collection(c.db, 'userKyc')), getDocs(collection(c.db, 'employeeCodes')), loadCoreTeamData(c.db)]);
      const kyc: { uid: string; cccd?: string; fullName?: string }[] = [];
      kycSnap.forEach((d) => { const v: any = d.data(); kyc.push({ uid: d.id, cccd: v?.cccd, fullName: v?.fullName }); });
      const cds: { id: string; uid?: string; source?: string }[] = [];
      codeSnap.forEach((d) => { const v: any = d.data(); cds.push({ id: d.id, uid: v?.uid, source: v?.source }); });
      const reconUsers: ReconUser[] = users.map((u) => ({
        uid: uidOfUser(u), fullName: u.fullName, displayName: u.displayName, employeeCode: u.employeeCode, employeeCodeSource: u.employeeCodeSource,
        employeeCodeConflict: u.employeeCodeConflict, linkedToUid: u.linkedToUid, mergedInto: u.mergedInto,
      }));
      const r = reconcileEmployeeCodes({ sheetRows: parsed.rows, retiredCodes: parsed.retiredCodes, users: reconUsers, kyc, codeDocs: cds });
      setIndex(buildCoreTeamIndex(core.coreDocs, cds)); setCodeDocs(cds); setRes(r);
      setSel(new Set([...r.verifySelf, ...r.flagConflict].map(key))); setTab('verifySelf');
    } catch (ex: any) { setErr('Không đọc được file: ' + String(ex?.code || ex?.message || ex)); }
    finally { setBusy(false); }
  }

  const writable = (res ? WRITABLE_KINDS.flatMap((k) => res[k]) : []).filter((i) => sel.has(key(i)));
  const countsOf = (k: ReconKind) => writable.filter((i) => i.kind === k).length;
  const toggle = (i: ReconItem) => setSel((p) => { const n = new Set(p); n.has(key(i)) ? n.delete(key(i)) : n.add(key(i)); return n; });
  const setGroup = (k: ReconKind, on: boolean) => setSel((p) => { const n = new Set(p); for (const i of res![k]) on ? n.add(key(i)) : n.delete(key(i)); return n; });

  async function apply() {
    if (!res || !writable.length) return;
    setBusy(true); setConfirm(false);
    const runId = runIdOf();
    const nowIso = new Date().toISOString();
    // 1) sao lưu JSON (chỉ uid / mã / kind / prev — KHÔNG CCCD, tên, email)
    try {
      const backup = writable.map((i) => {
        const u: any = userBy.get(i.uid) || {}; const cd = codeDocs.find((d) => d.id === normalizeEmployeeCode(i.code));
        return { uid: i.uid, code: i.code, kind: i.kind, prev: {
          employeeCode: u.employeeCode ?? null, employeeCodeSource: u.employeeCodeSource ?? null, employeeCodeAt: u.employeeCodeAt ?? null,
          employeeCodeConflict: u.employeeCodeConflict ?? null, codeDocExisted: !!cd, codeDocSource: cd?.source ?? null } };
      });
      const blob = new Blob([JSON.stringify({ runId, createdAt: nowIso, items: backup }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `empcode-reconcile-${runId}.json`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch { /* không chặn việc áp dụng nếu trình duyệt từ chối tải */ }
    // 2) từng user 1 transaction
    const out: Outcome = { ok: 0, skipped: [], errors: [], runId };
    for (const item of writable) {
      try {
        const done = await runTransaction(c.db, async (tx) => {
          const uref = doc(c.db, 'users', item.uid);
          const cref = doc(c.db, 'employeeCodes', normalizeEmployeeCode(item.code));
          const [us, cs] = await Promise.all([tx.get(uref), tx.get(cref)]);
          const current = { user: us.exists() ? us.data() : null, codeDoc: cs.exists() ? cs.data() : null };
          const why = precheck(item, current);
          if (why) return why;
          const w = buildReconcileWrites(item, { actorUid: c.uid, actorName: c.name, nowIso, runId }, current);
          tx.update(uref, w.user.data);
          if (w.codeDoc) w.codeDoc.op === 'create' ? tx.set(cref, w.codeDoc.data) : tx.update(cref, w.codeDoc.data);
          tx.set(doc(collection(c.db, 'auditLogs')), w.audit.data);
          return '';
        });
        if (done) out.skipped.push({ item, why: done }); else out.ok++;
      } catch (ex: any) { out.errors.push({ item, why: String(ex?.code || ex?.message || ex) }); }
    }
    clearCoreTeamCache(c.db);
    setOutcome(out); setRes(null); setSel(new Set()); setBusy(false);
  }

  const nameOf = (uid: string) => { const u: any = userBy.get(uid); return String(u?.fullName || u?.displayName || uid); };
  const emailOf = (uid: string) => String((userBy.get(uid) as any)?.email || '');
  const skippedList: [string, number][] = res ? (Object.entries(res.counts.skipped) as [string, number][]).filter(([, n]) => Number(n) > 0) : [];
  const cur = res ? res[tab] : [];
  const g = GROUPS.find((x) => x.kind === tab)!;
  const canTick = WRITABLE_KINDS.includes(tab);

  return (
    <Card className="p-4 mb-4" data-testid="vn-empcode-recon">
      <div className="flex items-center gap-2 mb-3">
        <div className="font-semibold flex-1">Đối chiếu Mã NV với danh sách Core team</div>
        <Btn small onClick={onClose}>Đóng</Btn>
      </div>
      <div className="text-[12px] text-[var(--mh-text-2)] mb-3">Chọn file .xlsx «DS CORE TEAM» (xuất từ Google Sheet). CCCD chỉ được dùng trong bộ nhớ trình duyệt, không lưu và không xuất ra file.</div>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={onFile} disabled={busy} data-testid="vn-empcode-recon-file" className="sr-only" tabIndex={-1} />
        <Btn disabled={busy} onClick={() => fileRef.current?.click()}>Chọn file .xlsx DS CORE TEAM</Btn>
        <span className="text-[12px] text-[var(--mh-text-2)] truncate max-w-full">{fileName || 'Chưa chọn file'}</span>
      </div>
      {busy && <div className="text-[13px] mt-2">Đang xử lý…</div>}
      {err && <div className="text-[13px] text-[var(--mh-err)] mt-2" role="alert">{err}</div>}

      {outcome && (
        <div className="mt-3 space-y-1 text-[13px]" data-testid="vn-empcode-recon-result">
          <div><b>Mã lần chạy: {outcome.runId}</b> — {outcome.ok} thành công · {outcome.skipped.length} bỏ qua · {outcome.errors.length} lỗi</div>
          {outcome.skipped.slice(0, 20).map((s) => <div key={key(s.item)} className="text-[12px] text-[var(--mh-text-2)]">Bỏ qua {nameOf(s.item.uid)} ({s.item.code}): {s.why}</div>)}
          {outcome.errors.slice(0, 20).map((s) => <div key={key(s.item)} className="text-[12px] text-[var(--mh-err)]">Lỗi {nameOf(s.item.uid)} ({s.item.code}): {s.why}</div>)}
        </div>
      )}

      {res && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-4">
            <Kpi label="User đã có mã" value={res.counts.usersWithCode} hint={`${res.counts.usersWithoutCode} chưa có mã`} />
            {GROUPS.map((x) => <div key={x.kind} data-testid={`vn-empcode-recon-kpi-${x.kind}`}><Kpi label={x.label} value={res.counts[x.kind]} tone={x.kind === 'flagConflict' && res.counts.flagConflict ? 'err' : undefined} /></div>)}
          </div>
          {skippedList.length > 0 && (
            <div className="text-[12px] text-[var(--mh-text-2)] mt-2">Bỏ qua: {skippedList.map(([k, n]) => `${SKIP_VI[k]} (${n})`).join(' · ')}</div>
          )}
          <div className="mt-4"><Tabs tabs={GROUPS.map((x) => ({ id: x.kind, label: x.label, badge: res.counts[x.kind] }))} value={tab} onChange={(v: string) => setTab(v as ReconKind)} /></div>
          <div className="text-[12px] text-[var(--mh-text-2)] my-2">{g.hint}{!canTick && ' (Chỉ gợi ý — không ghi tự động)'}</div>
          {canTick && cur.length > 0 && (
            <div className="flex gap-2 mb-2"><Btn small onClick={() => setGroup(tab, true)}>Chọn tất cả trong nhóm</Btn><Btn small onClick={() => setGroup(tab, false)}>Bỏ chọn nhóm</Btn></div>
          )}
          {cur.length === 0 ? <Empty>Không có mục nào trong nhóm này</Empty> : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead><tr className="text-left text-[11px] uppercase text-[var(--mh-text-2)]">
                    {canTick && <th className="w-8" />}<th>Tài khoản</th><th>Email</th><th>Tên trong Core team</th><th>Mã NV đề xuất</th><th>Dự án Core team</th><th>Độ khớp</th>
                  </tr></thead>
                  <tbody>{cur.slice(0, 300).map((i) => (
                    <tr key={key(i)} data-testid="vn-empcode-recon-row" className="border-t border-[var(--mh-border)]">
                      {canTick && <td><input type="checkbox" checked={sel.has(key(i))} onChange={() => toggle(i)} aria-label="Chọn" /></td>}
                      <td className="py-1.5">{nameOf(i.uid)}</td><td className="break-all">{emailOf(i.uid)}</td><td>{i.sheetName}</td>
                      <td><b>{i.code || '—'}</b></td><td>{projectsOf(i.code).join(', ') || '—'}</td><td><Badge c={i.kind === 'flagConflict' ? 'err' : 'mute'}>{matchLabel(i)}</Badge></td>
                    </tr>))}</tbody>
                </table>
              </div>
              <div className="md:hidden space-y-2">{cur.slice(0, 300).map((i) => (
                <div key={key(i)} data-testid="vn-empcode-recon-row" className="rounded-lg border border-[var(--mh-border)] p-3 text-[13px]">
                  <div className="font-medium">{nameOf(i.uid)}</div>
                  <div className="text-[12px] text-[var(--mh-text-2)] break-all">{emailOf(i.uid)}</div>
                  <div className="mt-1">Core team: {i.sheetName} · <b>{i.code || '—'}</b></div>
                  <div className="text-[12px] text-[var(--mh-text-2)]">{projectsOf(i.code).join(', ') || '—'} · {matchLabel(i)}</div>
                  {canTick && <Btn small className="mt-2" onClick={() => toggle(i)}>{sel.has(key(i)) ? 'Bỏ chọn' : 'Duyệt'}</Btn>}
                </div>))}</div>
              {cur.length > 300 && <div className="text-[12px] text-[var(--mh-text-2)] mt-2">Hiển thị 300 dòng đầu / {cur.length}.</div>}
            </>
          )}
          <div className="mt-4 flex items-center gap-3">
            <Btn primary disabled={!writable.length || busy} onClick={() => setConfirm(true)} data-testid="vn-empcode-recon-apply">Áp dụng đã chọn ({writable.length})</Btn>
          </div>
          <div className="text-[11px] text-[var(--mh-text-3)] mt-2">Mỗi lần áp dụng có mã lần chạy (runId) và file sao lưu; hoàn tác do quản trị kỹ thuật thực hiện.</div>
        </>
      )}

      <Modal open={confirm} onClose={() => setConfirm(false)} title="Xác nhận áp dụng đối chiếu Mã NV"
        footer={<><Btn onClick={() => setConfirm(false)}>Huỷ</Btn><Btn primary onClick={apply} data-testid="vn-empcode-recon-confirm">Xác nhận</Btn></>}>
        <div className="text-[13px] space-y-1">
          {WRITABLE_KINDS.filter((k) => countsOf(k) > 0).map((k) => <div key={k}>{GROUPS.find((x) => x.kind === k)!.label}: <b>{countsOf(k)}</b></div>)}
          <div className="pt-2 text-[12px] text-[var(--mh-text-2)]">Hệ thống sẽ tự tải file sao lưu JSON (không chứa CCCD/tên/email) rồi ghi từng tài khoản. Mỗi thay đổi có nhật ký EMPCODE_RECONCILE.</div>
        </div>
      </Modal>
    </Card>
  );
}
