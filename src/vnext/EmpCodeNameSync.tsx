/**
 * MC-23: Admin «Đồng bộ tên Mã NV» — ghi `name` (họ tên hồ sơ user) vào employeeCodes/{code} cho mã CÓ tài khoản, KHÔNG thuộc Core team,
 * chưa có tên. Có xem trước số lượng + xác nhận; ghi theo lô nhỏ. Không ghi CCCD/email.
 */
import React, { useMemo, useState } from 'react';
import { doc, writeBatch } from 'firebase/firestore';
import { Btn, Modal, useToast } from './ui';
import type { VCtx } from './ctx';
import { clearCoreTeamCache, useCoreTeamIndex } from './useCoreTeamIndex';
import { planNameSync } from '../../lib/vnext/empCodeNameSync';

const BATCH = 200;

export function EmpCodeNameSyncButton({ c }: { c: VCtx }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const core = useCoreTeamIndex(c, open);
  const { toast, node } = useToast();
  const plan = useMemo(() => (open && core.index ? planNameSync(core.codes, core.index.projectsOfCode, c.users) : []), [open, core.index, core.codes, c.users]);

  async function run() {
    if (!plan.length) return;
    setBusy(true);
    let done = 0;
    try {
      const at = new Date().toISOString();
      for (let i = 0; i < plan.length; i += BATCH) {
        const b = writeBatch(c.db);
        for (const p of plan.slice(i, i + BATCH)) b.update(doc(c.db, 'employeeCodes', p.code), { name: p.name, nameAt: at, nameBy: c.uid });
        await b.commit();
        done += Math.min(BATCH, plan.length - i);
      }
      clearCoreTeamCache(c.db);
      toast(`Đã đồng bộ tên cho ${done} mã NV`);
      setOpen(false);
    } catch (e: any) { toast(`Đã ghi ${done}/${plan.length}. Lỗi: ${e?.code || e?.message}`, 'err'); }
    finally { setBusy(false); }
  }

  return (
    <>
      <Btn onClick={() => setOpen(true)} data-testid="vn-coreteam-namesync">Đồng bộ tên Mã NV</Btn>
      <Modal open={open} onClose={busy ? undefined : () => setOpen(false)} title="Đồng bộ tên Mã NV"
        footer={<><Btn onClick={() => setOpen(false)} disabled={busy}>Đóng</Btn><Btn primary onClick={run} disabled={busy || !plan.length} data-testid="vn-coreteam-namesync-confirm">{busy ? 'Đang ghi…' : `Ghi tên cho ${plan.length} mã`}</Btn></>}>
        <div className="text-[13px] space-y-2" data-testid="vn-coreteam-namesync-modal">
          <p>Ghi họ tên trên hồ sơ tài khoản vào mã NV <b>đã có tài khoản nhưng không thuộc Core team</b> và chưa có tên — để người đăng ký tra được tên khi thêm «Người phụ trách cùng».</p>
          {!core.loaded ? <div>Đang tải…</div> : core.error ? <div className="text-[var(--mh-err)]">Không tải được dữ liệu.</div> : (
            <div>Sẽ ghi tên cho <b data-testid="vn-coreteam-namesync-count">{plan.length}</b> mã NV{plan.length ? <>: <span className="text-[var(--mh-text-2)]">{plan.slice(0, 6).map((p) => p.code).join(', ')}{plan.length > 6 ? '…' : ''}</span></> : ' (không có mã nào cần ghi)'}.</div>
          )}
          <div className="text-[11px] text-[var(--mh-text-3)]">Chỉ ghi các trường name, nameAt, nameBy. Không ghi CCCD / email. Mã đã có tên được giữ nguyên.</div>
        </div>
      </Modal>
      {node}
    </>
  );
}
