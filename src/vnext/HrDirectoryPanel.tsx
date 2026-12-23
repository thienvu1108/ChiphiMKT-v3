import { loadXlsx } from '../lib/loadXlsx';
import React, { useEffect, useState } from 'react';
import { canManageHrDirectory, parseHrWorkbook, type HrConflictDoc, type HrImportPreview, type HrImportRow } from '../../lib/vnext/hrStaff';
import { employeeCodeStatusLabel, normalizeEmployeeCode } from '../../lib/vnext/employeeCode';
import { foldText } from '../../lib/vnext/coreTeam';
import type { VCtx } from './ctx';
import { Btn, Card, Field, Input, Kpi, Select } from './ui';
import { EmpCodeReconcile } from './EmpCodeReconcile';
import { hrApi, type StaffView } from './hrApi';

import { formatVnPhone, normalizeVnPhone } from '../../lib/vnext/phone';

const filters = ['Tất cả', 'Đã liên kết', 'Chưa có tài khoản', 'Cần Admin duyệt', 'Cảnh báo CCCD', 'Đã nghỉ việc'];
const flags = (r: StaffView) => [true, !!r.linkedUid, !r.linkedUid, r.pendingConflictCount > 0, !!r.cccdWarning, r.retired];
const labels = { code: 'Mã NV', name: 'Họ tên', cccd: 'CCCD', phone: 'SĐT', blockCode: 'Mã Khối', teamCode: 'Mã Phòng KD' };
const blank = { code: '', name: '', cccd: '', phone: '', blockCode: '', teamCode: '' };
type Draft = { rows: HrImportRow[]; fileName: string; preview: HrImportPreview };

export function HrDirectoryPanel({ c, reconcile }: { c: VCtx; reconcile: boolean }) {
  const manage = canManageHrDirectory(c.role);
  const [tab, setTab] = useState(reconcile && manage ? 2 : 0);
  const [rows, setRows] = useState<StaffView[]>([]);
  const [conflicts, setConflicts] = useState<HrConflictDoc[]>([]);
  const [filter, setFilter] = useState('0'), [q, setQ] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [visible, setVisible] = useState<{ code: string; cccd: string }>();
  const [draft, setDraft] = useState<Draft>();
  const [form, setForm] = useState<typeof blank>(), [editing, setEditing] = useState(false);
  const [limit, setLimit] = useState(100);

  async function run(task: () => Promise<void>) {
    setBusy(true); setError('');
    try { await task(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Không thể xử lý yêu cầu'); }
    finally { setBusy(false); }
  }
  async function load() {
    const [list, pending] = await Promise.all([hrApi<{ rows: StaffView[] }>('list'), hrApi<{ conflicts: HrConflictDoc[] }>('conflicts')]);
    setRows(list.rows); setConflicts(pending.conflicts); setVisible(undefined);
  }
  useEffect(() => { void run(load); }, []);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setVisible(undefined), 30000);
    return () => clearTimeout(timer);
  }, [visible]);
  async function read(file: File) {
    setDraft(undefined);
    const XLSX = await loadXlsx();
    const { rows, errors } = parseHrWorkbook(XLSX, XLSX.read(await file.arrayBuffer(), { type: 'array' }));
    if (errors.length) throw new Error(errors.length + ' lỗi · ' + errors.slice(0, 8).map(e => 'Dòng ' + e.row + ': ' + e.reason).join(' · '));
    const preview = await hrApi<HrImportPreview>('import', { rows, dryRun: true });
    setDraft({ rows, fileName: file.name, preview });
  }
  const filtered = rows.filter(r => flags(r)[Number(filter)] && (foldText([r.code, r.name, r.teamCode, r.blockCode, r.account?.email].join(' ')).includes(foldText(q)) || (!!normalizeVnPhone(q) && r.phone.includes(normalizeVnPhone(q)))));
  async function exportFile() {
    const XLSX = await loadXlsx(), wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.json_to_sheet(filtered.map(r => ({ 'Mã NV': r.code, 'Họ tên': r.name, 'SĐT': r.phone, 'Mã Khối': r.blockCode,
      'Mã Phòng KD': r.teamCode, CCCD: r.maskedCccd, 'Tài khoản': r.account?.email || '', 'Trạng thái': filters.filter((_, i) => i && flags(r)[i]).join(', ') })));
    XLSX.utils.book_append_sheet(wb, sheet, 'Nhân sự');
    XLSX.writeFile(wb, 'Nhan-su.xlsx');
  }
  async function reveal(code: string) {
    return (await hrApi<{ cccd: string }>('reveal-cccd', { code })).cccd;
  }
  function resolve(conflictId: string, decision: 'keep_user' | 'apply_hr') {
    void run(async () => { await hrApi('resolve-conflict', { conflictId, decision }); await load(); });
  }

  return <div className="space-y-3 text-sm text-[var(--mh-text)]">
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
      {filters.map((label, i) => <Kpi key={label} label={i ? label : 'Tổng nhân sự'} value={i === 3 ? conflicts.length : rows.filter(r => flags(r)[i]).length}
        tone={i === 3 && conflicts.length ? 'err' : undefined} />)}
    </div>
    {!!conflicts.length && <button className="w-full text-left rounded-xl p-3 border border-[var(--mh-err)] text-[var(--mh-err)] font-semibold" onClick={() => setTab(1)}>
      Có {conflicts.length} sai lệch cần Admin xem và duyệt. Xem chi tiết →
    </button>}
    <div className="flex flex-wrap gap-2">
      {['Danh sách nhân sự', 'Cần Admin duyệt', ...(manage ? ['Đối chiếu Mã NV'] : [])].map((name, i) =>
        <Btn key={name} primary={tab === i} onClick={() => { setTab(i); setVisible(undefined); setForm(undefined); }}>{name}</Btn>)}
      <Btn disabled={busy} onClick={() => run(load)}>Tải lại</Btn>
    </div>
    {busy && <p role="status">Đang xử lý…</p>}
    {error && <p role="alert" className="text-[var(--mh-err)]">{error}</p>}
    {tab === 2 && manage && <EmpCodeReconcile c={c} users={c.users} onClose={() => setTab(0)} />}
    {tab === 1 && <div className="space-y-2">
      {!conflicts.length && !busy && <p>Không có sai lệch chờ duyệt.</p>}
      {conflicts.map(d => <Card key={d.id} className="p-4 space-y-2">
        <b>{d.code} · {d.reason}</b>
        <p>{rows.find(r => r.code === d.code)?.name} · {c.users.find(u => (u.uid || u.id) === d.uid)?.fullName || d.uid}</p>
        <p>Tài khoản: {d.kind === 'phone' ? formatVnPhone(d.userValue) : d.userValue || '—'} · File: {d.kind === 'phone' ? formatVnPhone(d.hrValue) : d.hrValue || '—'}</p>
        {manage && <div className="flex flex-wrap gap-2">
          <Btn disabled={busy} onClick={() => resolve(d.id, 'keep_user')}>Giữ dữ liệu tài khoản</Btn>
          <Btn primary disabled={busy} onClick={() => resolve(d.id, 'apply_hr')}>Cập nhật theo file</Btn>
        </div>}
      </Card>)}
    </div>}
    {tab === 0 && <>
      <div className="flex flex-wrap gap-2 items-center">
        <Input placeholder="Tìm mã, họ tên, SĐT, khối, phòng…" value={q} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQ(e.target.value)} />
        <Select value={filter} onChange={setFilter} options={filters.map((label, i) => ({ label, value: String(i) }))} />
        <Btn disabled={busy || !filtered.length} onClick={() => run(exportFile)}>Xuất Excel</Btn>
        {manage && <>
          <label className="rounded-lg border border-[var(--mh-border)] p-2 cursor-pointer">Nhập Excel/Sheet
            <input className="sr-only" type="file" accept=".xlsx,.xls,.csv" disabled={busy} onChange={e => {
              const file = e.target.files?.[0]; e.target.value = ''; if (file) void run(() => read(file));
            }} />
          </label>
          <Btn primary disabled={busy} onClick={() => { setEditing(false); setForm(blank); }}>+ Thêm nhân sự</Btn>
        </>}
      </div>
      {manage && draft && <Card className="p-4 space-y-2">
        <b>Xem trước · {draft.fileName}</b>
        <p>Thêm {draft.preview.added} · Cập nhật {draft.preview.updated} · Không đổi {draft.preview.unchanged} · Cảnh báo CCCD {draft.preview.cccdWarnings} · Tự liên kết {draft.preview.autoLinks} · Sai lệch {draft.preview.conflicts}</p>
        <Btn disabled={busy} onClick={() => setDraft(undefined)}>Hủy</Btn>
        <Btn primary disabled={busy} onClick={() => run(async () => {
          await hrApi('import', { rows: draft.rows, fileName: draft.fileName, dryRun: false }); setDraft(undefined); await load();
        })}>Xác nhận nhập</Btn>
      </Card>}
      {manage && form && <Card className="p-4 grid gap-2 sm:grid-cols-3">
        {(Object.keys(labels) as (keyof typeof blank)[]).map(key => <Field key={key} label={labels[key]}>
          <Input disabled={editing && key === 'code'} value={form[key]} autoComplete="off" onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value })} />
        </Field>)}
        <div className="flex items-end gap-2">
          <Btn onClick={() => setForm(undefined)}>Hủy</Btn>
          <Btn primary disabled={busy} onClick={() => run(async () => {
            if (!editing && rows.some(r => r.code === normalizeEmployeeCode(form.code))) throw new Error('Mã NV đã tồn tại');
            await hrApi('upsert', form); setForm(undefined); await load();
          })}>Lưu nhân sự</Btn>
        </div>
      </Card>}
      <div className="overflow-x-auto">
        <table className="block md:table w-full text-left">
          <thead className="hidden md:table-header-group text-[var(--mh-text-2)]"><tr>
            {['Nhân sự', 'Khối / Phòng KD', 'CCCD', 'SĐT', 'Tài khoản', 'Trạng thái', ''].map(h => <th key={h} className="p-2">{h}</th>)}
          </tr></thead>
          <tbody className="block md:table-row-group">{filtered.slice(0, limit).map(r => <tr key={r.code}
            className="block md:table-row mb-2 rounded-xl border md:border-0 md:border-b border-[var(--mh-border)] bg-[var(--mh-surface)] [&>td]:block md:[&>td]:table-cell [&>td]:p-2">
            <td><b>{r.name}</b> · {r.code}</td><td>{r.blockCode || '—'} / {r.teamCode || '—'}</td>
            <td>{visible?.code === r.code ? visible.cccd : r.maskedCccd} <Btn small disabled={busy} onClick={() => run(async () => {
              setVisible(visible?.code === r.code ? undefined : { code: r.code, cccd: await reveal(r.code) });
            })}>{visible?.code === r.code ? 'Ẩn' : 'Hiện'}</Btn></td>
            <td className="whitespace-nowrap">{formatVnPhone(r.phone) || '—'}</td>
            <td>{r.account ? [r.account.name, r.account.email, employeeCodeStatusLabel(r.account.employeeCodeStatus)].join(' · ') : 'Chưa có tài khoản'}</td>
            <td>{r.retired && <p>Đã nghỉ việc</p>}{!!r.pendingConflictCount && <b className="text-[var(--mh-err)]">Cần Admin duyệt</b>}<p>{r.cccdWarning}</p></td>
            <td>{manage && <Btn small disabled={busy} onClick={() => run(async () => {
              const cccd = await reveal(r.code);
              setEditing(true); setForm({ code: r.code, name: r.name, phone: formatVnPhone(r.phone), cccd, blockCode: r.blockCode || '', teamCode: r.teamCode || '' });
            })}>Sửa</Btn>}</td>
          </tr>)}</tbody>
        </table>
        {!busy && !filtered.length && <p className="p-3">Không có nhân sự phù hợp.</p>}
        {filtered.length > limit && <Btn onClick={() => setLimit(limit + 100)}>Xem thêm ({filtered.length - limit})</Btn>}
      </div>
    </>}
  </div>;
}
