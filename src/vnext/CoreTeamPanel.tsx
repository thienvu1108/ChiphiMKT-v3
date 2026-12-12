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

const norm = (s?: string) => (s || '').toLowerCase().trim();
const projectsOfBan = (c: VCtx, ban: any) => c.projects.filter((p: any) => !p.deleted && (p.banKdId === ban.id || (!p.banKdId && p.banKdName && norm(p.banKdName) === norm(ban.name))));

type Form = { oldCode: string | null; oldName?: string; code: string; name: string; deptCode: string; khoiCode: string; banName: string };

export function CoreTeamPanel({ c, allowedBans }: { c: VCtx; allowedBans: any[] }) {
  const admin = isAdm(c);
  const seeAll = admin || c.role === 'mod' || c.role === 'accountant';
  const bans = useMemo(() => (seeAll ? c.banKds : allowedBans).filter(Boolean), [seeAll, c.banKds, allowedBans]);
  const [banId, setBanId] = useState('');
  const ban = bans.find((b: any) => b.id === banId) || bans[0] || null;
  const projects = useMemo(() => (ban ? projectsOfBan(c, ban).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name), 'vi')) : []), [c.projects, ban]);
  const [pid, setPid] = useState('');
  const project = projects.find((p: any) => p.id === pid) || projects[0] || null;

  const [allDocs, setAllDocs] = useState<Record<string, CoreTeamDoc>>({});   // Admin: toàn bộ coreTeam (~36 doc)
  const [one, setOne] = useState<CoreTeamDoc | null>(null);                  // người xem: 1 doc dự án đang chọn
  const [loaded, setLoaded] = useState(false);
  const [codeIndex, setCodeIndex] = useState<Record<string, { uid: string; source?: string }>>({});
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [del, setDel] = useState<Member | null>(null);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const { toast, node } = useToast();

  useEffect(() => {
    if (!admin) return;
    return onSnapshot(collection(c.db, CORE_TEAM), (s) => {
      const m: Record<string, CoreTeamDoc> = {}; s.forEach((d) => { m[d.id] = d.data() as CoreTeamDoc; }); setAllDocs(m); setLoaded(true);
    }, () => setLoaded(true));
  }, [c.db, admin]);
  useEffect(() => {
    if (admin || !project) { if (!project) setOne(null); return; }
    setLoaded(false);
    return onSnapshot(doc(c.db, CORE_TEAM, project.id), (s) => { setOne(s.exists() ? (s.data() as CoreTeamDoc) : null); setLoaded(true); }, () => { setOne(null); setLoaded(true); });
  }, [c.db, admin, project?.id]);
  useEffect(() => { // 1 lần khi mở tab
    getDocs(collection(c.db, 'employeeCodes')).then((s) => {
      const m: Record<string, { uid: string; source?: string }> = {}; s.forEach((d) => { const v: any = d.data(); m[d.id] = { uid: v.uid, source: v.source }; }); setCodeIndex(m);
    }).catch(() => {});
  }, [c.db]);

  const cur: CoreTeamDoc | null = project ? (admin ? allDocs[project.id] || null : one) : null;
  const rows = useMemo(() => coreTeamRowsWithStatus(cur?.members || [], codeIndex, c.users), [cur, codeIndex, c.users]);
  const shown = useMemo(() => {
    const k = foldText(q);
    return rows.filter((r) => (!k || foldText(r.name).includes(k) || foldText(r.code).includes(k))
      && (!filter || (filter === 'has' ? r.hasAccount : !r.hasAccount)));
  }, [rows, q, filter]);
  const hasN = rows.filter((r) => r.hasAccount).length;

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
    const data = shown.map((r, i) => ({ 'STT': i + 1, 'Mã NV': r.code, 'Họ tên': r.name, 'Phòng KD': r.deptCode, 'Khối': r.khoiCode, 'Ban': r.banName, 'Tài khoản hệ thống': r.accountName ? `${r.accountName}${r.accountEmail ? ' · ' + r.accountEmail : ''}` : '', 'Trạng thái': r.status }));
    const ws = XLSX.utils.json_to_sheet(data); const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Core team');
    XLSX.writeFile(wb, `Core team - ${safeFilePart(project?.name || 'Dự án')}.xlsx`);
  }

  if (!bans.length) return <Card className="p-4" data-testid="vn-coreteam-panel"><Empty>Bạn chưa được gán Ban KD nào</Empty></Card>;
  const importer = cur?.importedByName || (cur?.importedBy ? (c.users.find((u: any) => (u.uid || u.id) === cur.importedBy)?.fullName || '') : '');
  return (
    <div className="space-y-3" data-testid="vn-coreteam-panel">
      <Card className="p-3 flex flex-wrap items-end gap-3">
        {bans.length > 1 && <Field label="Ban KD"><Select value={ban?.id || ''} onChange={(v: string) => { setBanId(v); setPid(''); }} options={bans.map((b: any) => ({ value: b.id, label: b.name }))} /></Field>}
        <Field label="Dự án">
          <Select value={project?.id || ''} onChange={setPid} data-testid="vn-coreteam-project"
            options={projects.map((p: any) => { const n = admin ? allDocs[p.id]?.members?.length : (p.id === project?.id ? one?.members?.length : undefined); return { value: p.id, label: `${p.name}${n != null ? ` (${n})` : admin ? ' (—)' : ''}` }; })} />
        </Field>
        <div className="flex-1" />
        <Btn onClick={exportXlsx} disabled={!shown.length} data-testid="vn-coreteam-export">⬇ Xuất Excel</Btn>
        {admin && <Btn primary onClick={() => setImporting(true)} data-testid="vn-coreteam-import">Nhập từ Google Sheet</Btn>}
        {admin && project && <Btn onClick={() => openForm()} data-testid="vn-coreteam-add">+ Thêm thành viên</Btn>}
      </Card>

      {!project ? <Card className="p-4"><Empty>Ban này chưa có dự án</Empty></Card> : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Kpi label="Thành viên" value={rows.length} />
            <Kpi label="Đã có tài khoản" value={hasN} tone="ok" />
            <Kpi label="Chưa có tài khoản" value={rows.length - hasN} tone={rows.length - hasN ? 'err' : undefined} />
          </div>
          <Card className="p-3">
            <div className="flex flex-wrap gap-2 mb-3">
              <div className="w-full sm:w-64"><Input value={q} onChange={(e: any) => setQ(e.target.value)} placeholder="Tìm tên / mã…" data-testid="vn-coreteam-search" /></div>
              <Select value={filter} onChange={setFilter} data-testid="vn-coreteam-filter" options={[{ value: '', label: 'Mọi trạng thái' }, { value: 'has', label: STATUS_HAS }, { value: 'none', label: STATUS_NONE }]} />
            </div>
            {!loaded ? <Empty>Đang tải…</Empty> : !rows.length ? <Empty>Dự án này chưa có danh sách Core team{admin ? ' — nhập từ Google Sheet hoặc thêm thủ công' : ''}</Empty> : (
              <div className="overflow-x-auto"><table data-mh-responsive className="w-full"><thead><tr>
                <Th>#</Th><Th>Mã NV</Th><Th>Họ tên</Th><Th>Phòng KD</Th><Th>Khối</Th><Th>Tài khoản hệ thống</Th><Th>Trạng thái</Th>{admin && <Th></Th>}
              </tr></thead><tbody>
                {shown.map((r, i) => (
                  <tr key={(r.code || 'n') + i} className={r.hasAccount ? '' : 'bg-amber-50'} data-testid="vn-coreteam-row">
                    <Td label="#">{i + 1}</Td>
                    <Td label="Mã NV"><b>{r.code || '—'}</b></Td>
                    <Td label="Họ tên">{r.name}</Td>
                    <Td label="Phòng KD">{r.deptCode}</Td>
                    <Td label="Khối">{r.khoiCode}</Td>
                    <Td label="Tài khoản hệ thống">{r.hasAccount ? (r.accountName || r.accountEmail ? <>{r.accountName}<div className="text-[11px] text-[var(--mh-text-3)]">{r.accountEmail}</div></> : '—') : ''}</Td>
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

      {admin && <CoreTeamImportModal c={c} open={importing} onClose={() => setImporting(false)} allDocs={allDocs} />}

      <Modal open={!!form} onClose={() => !busy && setForm(null)} title={form?.oldCode === null ? 'Thêm thành viên Core team' : 'Sửa thành viên Core team'}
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
      <Modal open={!!del} onClose={() => !busy && setDel(null)} title="Xoá thành viên"
        footer={<><Btn onClick={() => setDel(null)} disabled={busy}>Huỷ</Btn><Btn danger disabled={busy} onClick={() => del && mutate((ms) => removeMember(ms, del.code, del.name))} data-testid="vn-coreteam-delete-confirm">{busy ? 'Đang xoá…' : 'Xoá'}</Btn></>}>
        <div className="text-[13px]">Xoá <b>{del?.name}</b> khỏi Core team <b>{project?.name}</b>?</div>
      </Modal>
      {node}
    </div>
  );
}
