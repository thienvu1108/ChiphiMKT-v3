/**
 * Quản lý Ban KD → «Core team»: danh sách Mã nhân viên theo dự án + trạng thái đã có tài khoản.
 * Mọi vai trò có quyền chỉ XEM; nhập từ Google Sheet / thêm / sửa / xoá: chỉ Admin / Super Admin.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, onSnapshot, runTransaction } from 'firebase/firestore';
import { type VCtx, isAdm } from './ctx';
import { Btn, Badge, Card, Empty, Field, Input, Kpi, Modal, Select, Th, Td, useToast, vnTime } from './ui';
import { loadXlsx } from '../lib/loadXlsx';
import { safeFilePart } from '../../lib/vnext/exportName';
import { normalizeEmployeeCode, validateEmployeeCode } from '../../lib/vnext/employeeCode';
import {
  CORE_TEAM, addMember, coreTeamRowsWithStatus, findCodeInOtherProjects, foldText, removeMember, updateMember,
  STATUS_HAS, STATUS_NONE, type CoreTeamDoc, type Member,
} from '../../lib/vnext/coreTeam';
import { CoreTeamImportModal } from './CoreTeamImport';
import { EmpCodeNameSyncButton } from './EmpCodeNameSync';
import { useCoreTeamIndex } from './useCoreTeamIndex';
import { coreProjectsOfCode, reconcileCoreLinks } from '../../lib/vnext/coreTeamIndex';

import { canSeeAllCoreTeamBans, coreTeamProjectsOfBan, resolveUserCoreTeamBans } from '../../lib/vnext/coreTeamScope';

type Form = { oldCode: string | null; oldName?: string; code: string; name: string; deptCode: string; khoiCode: string; banName: string };

export function CoreTeamPanel({ c }: { c: VCtx }) {
  const admin = isAdm(c);
  const seeAll = canSeeAllCoreTeamBans(c.role);
  const bans = useMemo(() => resolveUserCoreTeamBans(c), [c]);
  const [banId, setBanId] = useState('');
  const ban = bans.find((b: any) => b.id === banId) || bans[0] || null;
  const projects = useMemo(() => (ban ? coreTeamProjectsOfBan(c.projects, ban).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name), 'vi')) : []), [c.projects, ban]);
  const [pid, setPid] = useState('');
  const project = projects.find((p: any) => p.id === pid) || projects[0] || null;

  const [allDocs, setAllDocs] = useState<Record<string, CoreTeamDoc>>({});   // Admin: toàn bộ coreTeam (~36 doc)
  const [snapshot, setSnapshot] = useState<{ id: string; data: CoreTeamDoc } | null>(null);                  // người xem: 1 doc dự án đang chọn
  const [loaded, setLoaded] = useState(false);
  const [codeIndex, setCodeIndex] = useState<Record<string, { uid: string; source?: string; at?: unknown }>>({});
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [del, setDel] = useState<Member | null>(null);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const core = useCoreTeamIndex(c, seeAll);
  const { toast, node } = useToast();

  useEffect(() => {
    if (!admin) return;
    return onSnapshot(collection(c.db, CORE_TEAM), (s) => {
      const m: Record<string, CoreTeamDoc> = {}; s.forEach((d) => { m[d.id] = d.data() as CoreTeamDoc; }); setAllDocs(m); setLoaded(true);
    }, () => setLoaded(true));
  }, [c.db, admin]);
  useEffect(() => {
    if (admin || !project) return;
    setLoaded(false);
    return onSnapshot(doc(c.db, CORE_TEAM, project.id), (s) => { setSnapshot(s.exists() ? { id: s.id, data: s.data() as CoreTeamDoc } : null); setLoaded(true); }, () => { setSnapshot(null); setLoaded(true); });
  }, [c.db, admin, project?.id]);
  useEffect(() => { // 1 lần khi mở tab
    getDocs(collection(c.db, 'employeeCodes')).then((s) => {
      const m: Record<string, { uid: string; source?: string; at?: unknown }> = {}; s.forEach((d) => { const v: any = d.data(); m[d.id] = { uid: v.uid, source: v.source, at: v.at }; }); setCodeIndex(m);
    }).catch(() => {});
  }, [c.db]);

  const one = snapshot && snapshot.id === project?.id ? snapshot.data : null;
  const cur: CoreTeamDoc | null = project ? (admin ? allDocs[project.id] || null : one) : null;
  const rows = useMemo(() => coreTeamRowsWithStatus(cur?.members || [], codeIndex, c.users), [cur, codeIndex, c.users]);
  const shown = useMemo(() => {
    const k = foldText(q);
    return rows.filter((r) => (!k || foldText(r.name).includes(k) || foldText(r.code).includes(k))
      && (!filter || (filter === 'has' ? r.hasAccount : filter === 'self' ? r.selfDeclared : !r.hasAccount)));
  }, [rows, q, filter]);
  const hasN = rows.filter((r) => r.hasAccount).length;
  const selfN = rows.filter((r) => r.selfDeclared).length;
  const multiProjects = (code: string) => (core.index && code ? coreProjectsOfCode(core.index, code) : []);
  /** Mã trùng tên: cùng mã nhưng nhiều họ tên khác nhau (trong toàn bộ Core team) hoặc lệch mã CCCD. */
  const dupN = rows.filter((r) => r.conflict || (r.code && new Set((core.index?.namesOfCode.get(r.code) || []).map((n) => foldText(n))).size > 1)).length;
  const linkText = (r: any) => (!r.hasAccount ? null : r.verified ? 'đã xác minh (CCCD/Admin)' : 'tự khai · chưa xác minh');
  const linkTime = (r: any) => (r.hasAccount && r.linkedAt ? `${vnTime(r.linkedAt)} · tự động` : '—');
  const recon = useMemo(() => (admin && reconcileOpen ? reconcileCoreLinks(core.coreDocs, core.codes, c.users) : null), [admin, reconcileOpen, core.coreDocs, core.codes, c.users]);
  async function exportReconcile() {
    if (!recon) return;
    const XLSX = await loadXlsx(); const wb = XLSX.utils.book_new();
    // Không có CCCD / SĐT — chỉ mã, tên, email tài khoản.
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(recon.coreRows.map((r) => ({ 'Mã NV': r.code, 'Họ tên danh sách': r.name, 'Dự án': r.project, 'Ban': r.ban, 'Liên kết': r.link, 'Nguồn mã': r.source, 'Thời điểm liên kết': r.at ? vnTime(r.at) : '', 'Tên tài khoản': r.accountName, 'Email': r.email }))), 'Core team');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(recon.outsideRows.map((r) => ({ 'Mã NV': r.code, 'Tên tài khoản': r.accountName, 'Email': r.email, 'Nguồn mã': r.source }))), 'TK có mã ngoài Core');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(recon.multiNameRows.map((r) => ({ 'Mã NV': r.code, 'Các họ tên': r.names }))), 'Mã nhiều tên');
    XLSX.writeFile(wb, 'Ra soat lien ket Core team.xlsx');
  }

  // ── ghi (Admin) ─────────────────────────────────────────────
  async function mutate(fn: (m: Member[]) => Member[]) {
    if (!project) return;
    setBusy(true);
    try {
      await runTransaction(c.db, async (tx) => {
        const ref = doc(c.db, CORE_TEAM, project.id);
        const snap = await tx.get(ref);
        const data: any = snap.exists() ? snap.data() : null;
        const members = fn(data?.members || []);
        const now = new Date().toISOString();
        if (data) tx.update(ref, { members, updatedAt: now, updatedBy: c.uid, manualEditedAt: now });
        else tx.set(ref, { projectId: project.id, projectName: String(project.name || ''), banKdId: String(project.banKdId || ban?.id || ''), banName: String(ban?.name || ''), members, updatedAt: now, updatedBy: c.uid, manualEditedAt: now });
      });
      toast('Đã lưu'); setForm(null); setDel(null);
    } catch (e: any) { toast(e?.message && !e?.code ? e.message : 'Không lưu được: ' + (e?.code || e?.message), 'err'); }
    finally { setBusy(false); }
  }
  function openForm(m?: Member) {
    setForm({ oldCode: m ? m.code : null, oldName: m?.name, code: m?.code || '', name: m?.name || '', deptCode: m?.deptCode || '', khoiCode: m?.khoiCode || '', banName: m?.banName || String(cur?.banName || ban?.name || '') });
  }
  const formErr = form && form.code.trim() ? validateEmployeeCode(form.code) : '';
  const formCode = form ? normalizeEmployeeCode(form.code) : '';
  const sameProject = !!form && !!formCode && rows.some((r) => r.code === formCode && r.code !== form.oldCode);
  const otherProjects = form && formCode && !formErr && project ? findCodeInOtherProjects(formCode, allDocs, project.id) : [];
  const pname = (id: string) => c.projects.find((p: any) => p.id === id)?.name || id;

  function saveForm() {
    if (!form) return;
    const at = new Date().toISOString();
    const input = { code: form.code, name: form.name, deptCode: form.deptCode, khoiCode: form.khoiCode, banName: form.banName };
    mutate((ms) => (form.oldCode === null ? addMember(ms, input, c.uid, at) : updateMember(ms, form.oldCode, input, c.uid, at, form.oldName)));
  }

  async function exportXlsx() {
    const XLSX = await loadXlsx();
    const data = shown.map((r, i) => ({ 'STT': i + 1, 'Mã NV': r.code, 'Họ tên': r.name, 'Phòng KD': r.deptCode, 'Khối': r.khoiCode, 'Ban': seeAll ? r.banName : ban.name, 'Tài khoản hệ thống': r.accountName ? `${r.accountName}${r.accountEmail ? ' · ' + r.accountEmail : ''}` : '', 'Trạng thái': r.status }));
    const ws = XLSX.utils.json_to_sheet(data); const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Core team');
    XLSX.writeFile(wb, `Core team - ${safeFilePart(project?.name || 'Dự án')}.xlsx`);
  }

  if (!bans.length) return <Card className="p-4" data-testid="vn-coreteam-panel"><div data-testid="vn-coreteam-no-ban"><Empty>Tài khoản của bạn chưa được gán Ban KD nên chưa xem được Core team</Empty></div></Card>;
  const importer = cur?.importedByName || (cur?.importedBy ? (c.users.find((u: any) => (u.uid || u.id) === cur.importedBy)?.fullName || '') : '');
  return (
    <div className="space-y-3" data-testid="vn-coreteam-panel">
      <Card className="p-3 flex flex-wrap items-end gap-3">
        {!seeAll && bans.length === 1 && <div className="w-full sm:w-auto break-words text-sm font-medium" data-testid="vn-coreteam-scope">Phạm vi: {ban.name}</div>}
        {bans.length > 1 && <Field className="min-w-0 w-full sm:w-auto max-w-full" label="Ban KD"><Select value={ban?.id || ''} onChange={(v: string) => { setBanId(v); setPid(''); }} options={bans.map((b: any) => ({ value: b.id, label: b.name }))} /></Field>}
        <Field className="min-w-0 w-full sm:w-auto max-w-full" label="Dự án">
          <Select value={project?.id || ''} onChange={setPid} data-testid="vn-coreteam-project"
            options={projects.map((p: any) => { const n = admin ? allDocs[p.id]?.members?.length : (p.id === project?.id ? one?.members?.length : undefined); return { value: p.id, label: `${p.name}${n != null ? ` (${n})` : admin ? ' (—)' : ''}` }; })} />
        </Field>
        <div className="flex-1" />
        <Btn onClick={exportXlsx} disabled={!shown.length} data-testid="vn-coreteam-export">⬇ Xuất Excel</Btn>
        {admin && <Btn onClick={() => setReconcileOpen(true)} disabled={!core.loaded} title={core.error ? 'Không tải được dữ liệu' : undefined} data-testid="vn-coreteam-reconcile">Rà soát liên kết</Btn>}
        {admin && <EmpCodeNameSyncButton c={c} />}
        {admin && <Btn primary onClick={() => setImporting(true)} data-testid="vn-coreteam-import">Nhập từ Google Sheet</Btn>}
        {admin && project && <Btn onClick={() => openForm()} data-testid="vn-coreteam-add">+ Thêm thành viên</Btn>}
      </Card>

      {!project ? <Card className="p-4"><Empty>Ban này chưa có dự án</Empty></Card> : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <Kpi label="Thành viên" value={rows.length} />
            <Kpi label="Đã liên kết" value={hasN} tone="ok" />
            <Kpi label="Tự khai · chưa xác minh" value={selfN} />
            <Kpi label="Chưa có tài khoản" value={rows.length - hasN} tone={rows.length - hasN ? 'err' : undefined} />
            <Kpi label="Mã trùng tên / xung đột" value={dupN} tone={dupN ? 'err' : undefined} />
          </div>
          <Card className="p-3">
            <div className="flex flex-wrap gap-2 mb-3">
              <div className="w-full sm:w-64"><Input value={q} onChange={(e: any) => setQ(e.target.value)} placeholder="Tìm tên / mã…" data-testid="vn-coreteam-search" /></div>
              <Select value={filter} onChange={setFilter} data-testid="vn-coreteam-filter" options={[{ value: '', label: 'Mọi trạng thái' }, { value: 'has', label: STATUS_HAS }, { value: 'self', label: 'Tự khai' }, { value: 'none', label: STATUS_NONE }]} />
            </div>
            {!loaded ? <Empty>Đang tải…</Empty> : !rows.length ? <Empty>Dự án này chưa có danh sách Core team{admin ? ' — nhập từ Google Sheet hoặc thêm thủ công' : ''}</Empty> : (
              <div className="overflow-x-auto"><table data-mh-responsive className="w-full"><thead><tr>
                <Th>#</Th><Th>Mã NV</Th><Th>Họ tên</Th><Th>Phòng KD</Th><Th>Khối</Th><Th>Tài khoản hệ thống</Th><Th>Liên kết</Th><Th>Thời điểm liên kết</Th><Th>Trạng thái</Th>{admin && <Th></Th>}
              </tr></thead><tbody>
                {shown.map((r, i) => (
                  <tr key={(r.code || 'n') + i} className={r.hasAccount ? '' : 'bg-amber-50'} data-testid="vn-coreteam-row">
                    <Td label="#">{i + 1}</Td>
                    <Td label="Mã NV"><b>{r.code || '—'}</b>{multiProjects(r.code).length > 1 && <div><Badge c="info" title={multiProjects(r.code).map((id) => c.projects.find((p: any) => p.id === id)?.name || id).join(', ')}><span data-testid="vn-coreteam-multi">Core team ở {multiProjects(r.code).length} dự án</span></Badge></div>}</Td>
                    <Td label="Họ tên">{r.name}</Td>
                    <Td label="Phòng KD">{r.deptCode}</Td>
                    <Td label="Khối">{r.khoiCode}</Td>
                    <Td label="Tài khoản hệ thống">{r.hasAccount ? (r.accountName || r.accountEmail ? <>{r.accountName}<div className="text-[11px] text-[var(--mh-text-3)]">{r.accountEmail}</div></> : '—') : ''}</Td>
                    <Td label="Liên kết"><span data-testid="vn-coreteam-link" data-linked={r.hasAccount ? (r.verified ? 'verified' : 'self') : 'none'}>
                      {r.hasAccount ? <><Badge c="ok">Đã liên kết</Badge> <span className={`text-[11px] ${r.verified ? 'text-[var(--mh-ok)]' : 'text-[#B45309]'}`}>{linkText(r)}</span></> : <span className="inline-flex text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#FDECEC] text-[#B42318]">Chưa có tài khoản</span>}
                    </span></Td>
                    <Td label="Thời điểm liên kết" className="whitespace-nowrap text-[12px]">{linkTime(r)}</Td>
                    <Td label="Trạng thái"><span className="inline-flex flex-wrap gap-1" data-testid="vn-coreteam-status">
                      {r.hasAccount ? <Badge c="ok">{STATUS_HAS}</Badge> : <Badge c="warn">{STATUS_NONE}</Badge>}
                      {r.selfDeclared && <Badge c="mute">Tự khai – chưa xác minh</Badge>}
                      {r.conflict && <Badge c="err">Lệch mã CCCD</Badge>}
                    </span></Td>
                    {admin && <Td label=""><span className="inline-flex gap-1">
                      <Btn small onClick={() => openForm(r)} data-testid="vn-coreteam-edit">Sửa</Btn>
                      <Btn small danger onClick={() => setDel(r)} data-testid="vn-coreteam-delete">Xoá</Btn></span></Td>}
                  </tr>
                ))}
              </tbody></table></div>
            )}
            {cur?.importedAt && <div className="text-[12px] text-[var(--mh-text-3)] mt-3" data-testid="vn-coreteam-footer">Nhập lần cuối: {vnTime(cur.importedAt)}{importer ? ` · ${importer}` : ''}</div>}
          </Card>
        </>
      )}

      {admin && (
        <Modal open={reconcileOpen} onClose={() => setReconcileOpen(false)} title="Rà soát liên kết Mã NV ↔ Core team (chỉ xem)"
          footer={<><Btn onClick={() => setReconcileOpen(false)}>Đóng</Btn><Btn primary disabled={!recon} onClick={exportReconcile} data-testid="vn-coreteam-reconcile-xlsx">Tải báo cáo rà soát (.xlsx)</Btn></>}>
          <div data-testid="vn-coreteam-reconcile-modal">
            {!recon ? <Empty>Đang tải…</Empty> : (
              <div className="grid grid-cols-2 gap-2 text-[13px]">
                {([['Mã NV khác nhau trong Core team', recon.distinctCodes], ['Mã đã liên kết tài khoản', recon.linkedCodes], ['Mã chưa có tài khoản', recon.unlinkedCodes], ['Đã liên kết bằng mã tự khai', recon.selfDeclaredLinked],
                  ['Tài khoản có mã nhưng không thuộc Core team', recon.accountsWithCodeNotInCore], ['Mã có nhiều họ tên khác nhau', recon.codesMultiName], ['Thành viên thiếu mã', recon.membersMissingCode], ['Mã thuộc nhiều dự án', recon.codesInMultiProject]] as [string, number][]).map(([l, v]) => (
                  <div key={l} className="rounded-lg border border-[var(--mh-border)] px-3 py-2"><div className="text-[11px] text-[var(--mh-text-2)]">{l}</div><div className="text-[18px] font-bold tabular-nums">{v}</div></div>
                ))}
              </div>
            )}
            <div className="text-[11px] text-[var(--mh-text-3)] mt-3">Chỉ đọc — không ghi dữ liệu. Báo cáo không chứa CCCD / số điện thoại.</div>
          </div>
        </Modal>
      )}
      {admin && <CoreTeamImportModal c={c} open={importing} onClose={() => setImporting(false)} allDocs={allDocs} />}

      <Modal open={admin && !!form} onClose={() => !busy && setForm(null)} title={form?.oldCode === null ? 'Thêm thành viên Core team' : 'Sửa thành viên Core team'}
        footer={<><Btn onClick={() => setForm(null)} disabled={busy}>Huỷ</Btn><Btn primary disabled={busy || !form?.code.trim() || !!formErr || sameProject || !form?.name.trim()} onClick={saveForm} data-testid="vn-coreteam-form-save">{busy ? 'Đang lưu…' : 'Lưu'}</Btn></>}>
        {form && (
          <div className="space-y-3 text-[13px]">
            <div className="text-[var(--mh-text-2)]">Dự án: <b>{project?.name}</b></div>
            <Field label="Mã nhân viên">
              <Input value={form.code} onChange={(e: any) => setForm({ ...form, code: String(e.target.value).toUpperCase() })} placeholder="MH1234" data-testid="vn-coreteam-form-code" />
            </Field>
            {formCode && formCode !== form.code && !formErr && <div className="text-[12px] text-[var(--mh-text-2)]">Mã sẽ lưu: <b>{formCode}</b></div>}
            {formErr && <div className="text-[12px] text-[var(--mh-err)]">{formErr}</div>}
            {sameProject && <div className="text-[12px] text-[var(--mh-err)]">Mã này đã có trong dự án này</div>}
            {otherProjects.length > 0 && <div className="text-[12px] text-[var(--mh-warn)]" data-testid="vn-coreteam-form-otherwarn">Lưu ý: mã này cũng đang ở dự án khác ({otherProjects.slice(0, 4).map(pname).join(', ')}{otherProjects.length > 4 ? '…' : ''}). Vẫn có thể lưu.</div>}
            <Field label="Họ tên"><Input value={form.name} onChange={(e: any) => setForm({ ...form, name: e.target.value })} maxLength={120} data-testid="vn-coreteam-form-name" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mã phòng KD"><Input value={form.deptCode} onChange={(e: any) => setForm({ ...form, deptCode: e.target.value })} /></Field>
              <Field label="Mã khối KD"><Input value={form.khoiCode} onChange={(e: any) => setForm({ ...form, khoiCode: e.target.value })} /></Field>
            </div>
            <Field label="Ban"><Input value={form.banName} onChange={(e: any) => setForm({ ...form, banName: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
      <Modal open={admin && !!del} onClose={() => !busy && setDel(null)} title="Xoá thành viên"
        footer={<><Btn onClick={() => setDel(null)} disabled={busy}>Huỷ</Btn><Btn danger disabled={busy} onClick={() => del && mutate((ms) => removeMember(ms, del.code, del.name))} data-testid="vn-coreteam-delete-confirm">{busy ? 'Đang xoá…' : 'Xoá'}</Btn></>}>
        <div className="text-[13px]">Xoá <b>{del?.name}</b> khỏi Core team <b>{project?.name}</b>?</div>
      </Modal>
      {node}
    </div>
  );
}
