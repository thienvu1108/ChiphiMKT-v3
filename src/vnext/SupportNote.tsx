/** Ghi chú hỗ trợ MKT theo dự án (từ kỳ 12/2026): nút «i» ở cột % và hộp ghi chú khi Đăng ký NS. */
import React, { useState } from 'react';
import { Badge, Btn, Modal } from './ui';
import { type VCtx } from './ctx';
import { SUPPORT_V2_FROM, effectiveSupportPct, fmtPct, hasSupportCondition, supportNoteOf } from '../../lib/vnext/supportPct';

const preLine: React.CSSProperties = { whiteSpace: 'pre-line' };

/** Nút tròn nhỏ «i» mở ghi chú nguyên văn; chỉ hiện khi kỳ ≥ 2026-12 và dự án có ghi chú. */
export function PctNoteBtn({ project, period }: { project: any; period: string }) {
  const [open, setOpen] = useState(false);
  const note = supportNoteOf(project);
  if (!project || !note.trim() || !/^\d{4}-\d{2}$/.test(period || '') || period < SUPPORT_V2_FROM) return null;
  const e = effectiveSupportPct(project);
  const tip = note.length > 200 ? note.slice(0, 200) + '…' : note;
  return (
    <>
      <button type="button" className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-[var(--mh-border)] text-[10px] font-bold leading-none text-[var(--mh-text-2)] hover:bg-[var(--mh-surface-2)]"
        aria-label="Xem ghi chú hỗ trợ MKT" title={tip} data-testid="vn-pct-note-btn" onClick={(ev) => { ev.stopPropagation(); setOpen(true); }}>i</button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Ghi chú hỗ trợ MKT · ${project.name || ''}`} footer={<Btn onClick={() => setOpen(false)}>Đóng</Btn>}>
        <div className="space-y-2">
          <div className="text-[13px]">Mức hỗ trợ: <b>{e ? fmtPct(e.pct) : '—'}</b> {hasSupportCondition(project) && <Badge c="warn">Có điều kiện</Badge>}</div>
          <div className="rounded-md bg-[#FEF9C3] px-3 py-2 text-[13px] text-[#713F12]" style={preLine} data-testid="vn-pct-note">{note}</div>
        </div>
      </Modal>
    </>
  );
}

/** Dưới ô chọn dự án khi Đăng ký NS: hộp ghi chú nguyên văn của dự án đã chọn (nếu có). */
export function SupportNoteInline({ c, projectId }: { c: VCtx; projectId: string }) {
  const p = projectId ? c.projects.find((x) => x.id === projectId) : null;
  const note = supportNoteOf(p);
  if (!p || !note.trim()) return null;
  const e = effectiveSupportPct(p);
  const cond = hasSupportCondition(p);
  return (
    <div className={`mt-2 rounded-lg px-3 py-2 text-[12px] ${cond ? 'bg-[#FEF9C3] text-[#713F12]' : 'bg-[var(--mh-surface-2)] text-[var(--mh-text-2)]'}`} data-testid="vn-pct-note-inline">
      <div className="font-semibold">{e ? `Mức hỗ trợ ${fmtPct(e.pct)}` : 'Chưa đặt % hỗ trợ'}{cond ? ' — có điều kiện' : ''}</div>
      <div style={preLine}>{note}</div>
    </div>
  );
}
