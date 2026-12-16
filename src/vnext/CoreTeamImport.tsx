/** Admin: nhập Core team từ Google Sheet (.xlsx) — chọn file → xem trước (ánh xạ dự án, cảnh báo, diff) → xác nhận. */
import React, { useMemo, useState } from 'react';
import { collection, doc, writeBatch } from 'firebase/firestore';
import { type VCtx } from './ctx';
import { Btn, Badge, Modal, Select, Th, Td, useToast } from './ui';
import { loadXlsx } from '../lib/loadXlsx';
import { clearCoreTeamCache } from './useCoreTeamIndex';
import {
  CORE_TEAM, CORE_TEAM_IMPORTS, buildCoreTeamDocs, diffCoreTeam, mapSheetAliases, mapSheetProjects, parseCoreTeamWorkbook,
  type CoreTeamDoc, type Member, type ParsedWorkbook, type ProjectDiff,
} from '../../lib/vnext/coreTeam';

export function CoreTeamImportModal({ c, open, onClose, allDocs }: { c: VCtx; open: boolean; onClose: () => void; allDocs: Record<string, CoreTeamDoc> }) {
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedWorkbook | null>(null);
  const [choice, setChoice] = useState<Record<string, string[]>>({}); // tên trong file → danh sách projectId (chọn tay)
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const { toast, node } = useToast();

  const liveProjects = useMemo(() => c.projects.filter((p: any) => !p.deleted), [c.projects]);
  const sheetNames = useMemo(() => (parsed ? Array.from(new Set<string>(parsed.rows.map((r) => r.sheetProjectName).filter(Boolean))).sort((a: string, b: string) => a.localeCompare(b, 'vi')) : []), [parsed]);
  const auto = useMemo(() => mapSheetProjects(sheetNames, liveProjects), [sheetNames, liveProjects]);
  const alias = useMemo(() => mapSheetAliases(sheetNames, liveProjects), [sheetNames, liveProjects]);
  const mapping = useMemo<Record<string, string[]>>(() => Object.fromEntries(sheetNames.map((n) => [n, n in choice ? choice[n] : alias[n]?.projectIds || (auto[n]?.projectId ? [auto[n].projectId as string] : [])])), [sheetNames, choice, auto, alias]);
  const built = useMemo(() => (parsed ? buildCoreTeamDocs(parsed.rows, mapping, parsed.retiredCodes) : null), [parsed, mapping]);
  const diff = useMemo(() => (built ? diffCoreTeam(allDocs, built.docs) : null), [built, allDocs]);
  const manualN = diff ? (Object.values(diff.projects) as ProjectDiff[]).filter((d) => d.manualEdited).length : 0;
  const pname = (id: string) => liveProjects.find((p: any) => p.id === id)?.name || id;
  const projectCount = built ? Object.keys(built.docs).length : 0;
  const memberCount = built ? (Object.values(built.docs) as Member[][]).reduce((s, a) => s + a.length, 0) : 0;
  const dup = useMemo(() => { const v = Object.values(mapping).flat(); return v.length !== new Set(v).size; }, [mapping]);

  function reset() { setParsed(null); setFileName(''); setChoice({}); setAck(false); }
  const close = () => { reset(); onClose(); };

  async function onFile(f?: File) {
    if (!f) return;
    try {
      const XLSX = await loadXlsx();
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const p = parseCoreTeamWorkbook(XLSX, wb);
      if (p.warnings.errors.length) return toast(p.warnings.errors.join('; '), 'err');
      setParsed(p); setFileName(f.name); setChoice({}); setAck(false);
    } catch (e: any) { toast('Không đọc được file: ' + (e?.message || e), 'err'); }
  }

  async function confirm() {
    if (!parsed || !built || !diff) return;
    if (manualN && !ack) return toast('Cần tick xác nhận ghi đè chỉnh sửa tay', 'err');
    if (dup) return toast('Có dự án được gán cho 2 tên khác nhau trong file — chọn lại', 'err');
    if (!projectCount) return toast('Không có dự án nào được nhập', 'err');
    setBusy(true);
    try {
      const now = new Date().toISOString();
      // Sao lưu doc coreTeam hiện tại (client download) trước khi ghi.
      const backup = Object.fromEntries(Object.keys(built.docs).filter((id) => allDocs[id]).map((id) => [id, allDocs[id]]));
      const blob = new Blob([JSON.stringify({ at: now, docs: backup }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `coreTeam-backup-${now.slice(0, 19).replace(/[:T]/g, '-')}.json`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);

      const importRef = doc(collection(c.db, CORE_TEAM_IMPORTS));
      const b = writeBatch(c.db);
      for (const [pid, members] of Object.entries(built.docs) as [string, Member[]][]) {
        const proj = liveProjects.find((p: any) => p.id === pid);
        const sheetName = Object.keys(mapping).find((n) => mapping[n].includes(pid)) || '';
        b.set(doc(c.db, CORE_TEAM, pid), {
          projectId: pid, projectName: String(proj?.name || ''), sheetProjectName: sheetName, banKdId: String(proj?.banKdId || ''),
          banName: members.find((m) => m.banName)?.banName || '', members,
          importedAt: now, importedBy: c.uid, importedByName: c.name || '', importId: importRef.id, updatedAt: now, updatedBy: c.uid,
        });
      }
      const w = built.warnings;
      b.set(importRef, {
        at: now, by: c.uid, fileName, rows: parsed.rows.length, projects: projectCount, members: memberCount, excludedRetired: built.excludedRetired,
        warnings: { missingCode: w.missingCode, invalidCode: w.invalidCode.length, multiName: w.multiName.length, multiProject: w.multiProject.length, unmappedProjects: w.unmapped.length },
        projectIds: Object.keys(built.docs),
      });
      // MC-23: danh sách MÃ đã nghỉ việc (chỉ mã) — chỉ ghi khi file có tab «DS ĐÃ NGHỈ VIỆC»; ghi đè bản trước.
      if (parsed.hasRetiredTab) {
        b.set(doc(c.db, 'coreTeamMeta', 'retired'), { codes: [...parsed.retiredCodes].sort(), updatedAt: now, updatedBy: c.uid, importId: importRef.id });
      }
      await b.commit();
      clearCoreTeamCache(c.db);
      toast(`Đã nhập ${memberCount} thành viên · ${projectCount} dự án${parsed.hasRetiredTab ? ` · ${parsed.retiredCodes.size} mã nghỉ việc` : ''}`);
      close();
    } catch (e: any) { toast('Không nhập được: ' + (e?.code || e?.message), 'err'); }
    finally { setBusy(false); }
  }

  const w = built?.warnings;
  return (
    <>
      <Modal open={open} onClose={busy ? undefined : close} wide title="Nhập Core team từ Google Sheet"
        footer={<><Btn onClick={close} disabled={busy}>Huỷ</Btn>{parsed && <Btn primary disabled={busy || !projectCount || (manualN > 0 && !ack) || dup} onClick={confirm} data-testid="vn-coreteam-import-confirm">{busy ? 'Đang nhập…' : 'Xác nhận nhập'}</Btn>}</>}>
        <div className="space-y-4 text-[13px]" data-testid="vn-coreteam-import-modal">
          <div>
            <div className="text-[var(--mh-text-2)] mb-1">Google Sheet → Tệp → Tải xuống → Microsoft Excel (.xlsx). File cần có tab «DS CORE TEAM» (và «DS ĐÃ NGHỈ VIỆC» nếu có). Cột CCCD / SĐT không được đọc.</div>
            <input type="file" accept=".xlsx,.xls" onChange={(e) => onFile(e.target.files?.[0])} data-testid="vn-coreteam-import-file" />
          </div>
          {parsed && built && diff && w && (
            <>
              <div className="flex flex-wrap gap-2" data-testid="vn-coreteam-import-summary">
                <Badge c="info">{parsed.rows.length} dòng</Badge><Badge c="info">{projectCount} dự án</Badge><Badge c="ok">{memberCount} thành viên</Badge>
                <Badge c="mute">{built.excludedRetired} dòng nghỉ việc bị loại</Badge>
                {parsed.hasRetiredTab ? <Badge c="info">{parsed.retiredCodes.size} mã nghỉ việc sẽ được lưu</Badge> : <Badge c="warn">Không có tab «DS ĐÃ NGHỈ VIỆC» — giữ nguyên danh sách mã nghỉ việc hiện có</Badge>}
              </div>
              <div>
                <div className="font-semibold mb-1">Ánh xạ dự án (tên trong file → dự án hệ thống)</div>
                <div className="overflow-x-auto"><table data-mh-responsive className="w-full"><thead><tr><Th>Tên trong file</Th><Th>Dự án hệ thống</Th></tr></thead><tbody>
                  {sheetNames.map((n) => {
                    const a = auto[n];
                    const sel = mapping[n] || [];
                    const manual = n in choice;
                    const opts = [{ value: '', label: '+ Thêm dự án…' }, ...liveProjects.filter((p: any) => !sel.includes(p.id)).map((p: any) => ({ value: p.id, label: p.name + (p.banKdName ? ` · ${p.banKdName}` : '') }))];
                    const setSel = (ids: string[]) => setChoice((s) => ({ ...s, [n]: ids }));
                    return (
                      <tr key={n} data-testid="vn-coreteam-import-map-row"><Td label="Tên trong file">{n}{' '}
                        {!manual && alias[n] && <Badge c="ok">Tự khớp theo bí danh · → {alias[n].projectIds.length} dự án (danh sách dùng chung)</Badge>}
                        {!manual && !alias[n] && a?.reason === 'normalized' && <Badge c="ok">Tự khớp (bỏ dấu/khoảng trắng)</Badge>}
                        {!manual && !alias[n] && a?.reason !== 'exact' && a?.reason !== 'normalized' && <Badge c="warn">{a?.reason === 'ambiguous' ? 'Mơ hồ — chọn tay' : 'Chưa khớp — chọn tay'}</Badge>}
                        {sel.length > 1 && <Badge c="info">→ {sel.length} dự án (danh sách dùng chung)</Badge>}</Td>
                        <Td label="Dự án hệ thống">
                          <div className="flex flex-wrap gap-1 mb-1">
                            {sel.length === 0 && <span className="text-[var(--mh-text-2)]">— Bỏ qua (không nhập) —</span>}
                            {sel.map((id) => (
                              <span key={id} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5" data-testid="vn-coreteam-import-chip">
                                {pname(id)}<button type="button" aria-label="Bỏ dự án" onClick={() => setSel(sel.filter((x) => x !== id))}>×</button>
                              </span>
                            ))}
                          </div>
                          <Select value="" onChange={(v: string) => { if (v) setSel([...sel, v]); }} options={opts} />
                        </Td></tr>
                    );
                  })}
                </tbody></table></div>
                {dup && <div className="text-[var(--mh-err)] mt-1">Có dự án được gán cho 2 tên khác nhau trong file — bỏ bớt 1.</div>}
              </div>
              <div data-testid="vn-coreteam-import-warnings">
                <div className="font-semibold mb-1">Cảnh báo</div>
                <ul className="list-disc pl-5 space-y-0.5 text-[var(--mh-text-2)]">
                  <li>Thiếu mã nhân viên: <b>{w.missingCode}</b> dòng (vẫn nhập, luôn «Chưa có tài khoản»)</li>
                  <li>Mã sai định dạng: <b>{w.invalidCode.length}</b>{w.invalidCode.length ? ` (${w.invalidCode.slice(0, 8).join(', ')}${w.invalidCode.length > 8 ? '…' : ''})` : ''}</li>
                  <li>Mã có nhiều tên: <b>{w.multiName.length}</b>{w.multiName.length ? ` (${w.multiName.slice(0, 5).map((m) => m.code).join(', ')}${w.multiName.length > 5 ? '…' : ''})` : ''}</li>
                  <li>Người ở nhiều dự án: <b>{w.multiProject.length}</b> (vẫn hiện ở mọi dự án)</li>
                  <li>Dự án chưa ánh xạ / bỏ qua: <b>{w.unmapped.length}</b>{w.unmapped.length ? ` (${w.unmapped.slice(0, 5).join(', ')}${w.unmapped.length > 5 ? '…' : ''})` : ''}</li>
                </ul>
              </div>
              <div data-testid="vn-coreteam-import-diff">
                <div className="font-semibold mb-1">Thay đổi theo dự án</div>
                <div className="overflow-x-auto"><table data-mh-responsive className="w-full"><thead><tr><Th>Dự án</Th><Th r>+ Thêm</Th><Th r>− Bớt</Th><Th r>~ Đổi</Th><Th>Ghi chú</Th></tr></thead><tbody>
                  {(Object.entries(diff.projects) as [string, ProjectDiff][]).map(([pid, d]) => (
                    <tr key={pid}><Td label="Dự án">{pname(pid)}</Td><Td r label="+ Thêm">{d.added.length}</Td><Td r label="− Bớt">{d.removed.length}</Td><Td r label="~ Đổi">{d.changed.length}</Td>
                      <Td label="Ghi chú">{d.manualEdited && <Badge c="err">Có chỉnh sửa tay</Badge>}</Td></tr>
                  ))}
                  {diff.keptNotInFile.map((pid) => (
                    <tr key={'k' + pid}><Td label="Dự án">{pname(pid)}</Td><Td r label="+ Thêm">—</Td><Td r label="− Bớt">—</Td><Td r label="~ Đổi">—</Td><Td label="Ghi chú"><Badge c="mute">không có trong file — giữ nguyên</Badge></Td></tr>
                  ))}
                </tbody></table></div>
              </div>
              {manualN > 0 && (
                <div className="rounded-lg border border-[var(--mh-err)] bg-[var(--mh-err-soft,#FCEBEA)] p-3" data-testid="vn-coreteam-import-manual-warn">
                  <div className="font-bold text-[var(--mh-err)]">Các chỉnh sửa tay ở {manualN} dự án sẽ bị GHI ĐÈ</div>
                  <label className="flex items-start gap-2 mt-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="vn-coreteam-import-ack" /><span>Tôi hiểu và đồng ý ghi đè (hệ thống tự tải file JSON sao lưu trước khi ghi).</span></label>
                </div>
              )}
            </>
          )}
        </div>
      </Modal>
      {node}
    </>
  );
}
