/**
 * Popup CHẶN «Cập nhật Mã nhân viên» (kiểu KycGate / NameUpdateGate): không đóng, không «Để sau», Esc / nền không đóng.
 * Lưu: 1 batch { set employeeCodes/{code} (create-only) ; update users/{uid} } — firestore.rules kiểm tra lại.
 * Ẩn tạm (không mất state) khi đang có KycGate / Onboarding / NameUpdateGate để lần lượt từng popup.
 */
import React, { useEffect, useState } from 'react';
import { doc, writeBatch } from 'firebase/firestore';
import { type VCtx } from './ctx';
import { Btn, Card, Field, Input, Overlay, useToast } from './ui';
import { EMPLOYEE_CODES, EMPLOYEE_CODE_MSG, normalizeEmployeeCode, validateEmployeeCode } from '../../lib/vnext/employeeCode';

const OTHER_GATES = '[data-testid="vn-kyc-gate"],[data-testid="vn-onboarding-modal"],[data-testid="vn-namereq-gate"]';

export function EmployeeCodeGate({ c, onDone }: { c: VCtx; onDone?: (code: string, at: string) => void }) {
  const [raw, setRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(true);
  const { toast, node } = useToast();
  useEffect(() => {
    const tick = () => setBlocked(!!document.querySelector(OTHER_GATES));
    const i = setInterval(tick, 800); const t0 = setTimeout(tick, 400);
    return () => { clearInterval(i); clearTimeout(t0); };
  }, []);
  if (blocked) return null;

  const code = normalizeEmployeeCode(raw);
  const err = raw.trim() ? validateEmployeeCode(raw) : '';
  const me = c.users.find((u: any) => (u.uid || u.id) === c.uid) || c.profile || {};
  const name = String(me.fullName || me.displayName || c.name || '');

  async function save() {
    const e = validateEmployeeCode(raw); if (e) return toast(e, 'err');
    setBusy(true);
    try {
      const at = new Date().toISOString();
      const b = writeBatch(c.db);
      b.set(doc(c.db, EMPLOYEE_CODES, code), { uid: c.uid, source: 'self', at, by: c.uid });
      b.update(doc(c.db, 'users', c.uid), { employeeCode: code, employeeCodeSource: 'self', employeeCodeAt: at, updatedAt: at });
      await b.commit();
      toast('Đã lưu Mã nhân viên ' + code);
      onDone?.(code, at);
    } catch (ex: any) {
      if (ex?.code === 'permission-denied') toast('Mã này đã được tài khoản khác sử dụng hoặc không hợp lệ. Liên hệ Admin.', 'err');
      else toast('Không lưu được: ' + (ex?.code || ex?.message), 'err');
    } finally { setBusy(false); }
  }

  return (
    <Overlay className="bg-[var(--mh-text)]/60 flex items-center justify-center p-3" testId="vn-empcode-gate" zClass="z-[1200]">
      <div role="dialog" aria-modal="true" aria-label="Cập nhật Mã nhân viên" className="w-full max-w-[460px] max-h-[min(90dvh,100%)] flex">
        <Card className="p-4 sm:p-5 w-full max-h-[min(90dvh,100%)] overflow-y-auto shadow-2xl border-l-4 border-l-[var(--mh-accent)] overscroll-contain pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <div className="text-[15px] font-bold text-[var(--mh-text)]">Cập nhật Mã nhân viên</div>
          <div className="text-[13px] text-[var(--mh-text-2)] mt-1 mb-3">
            Hệ thống cần Mã nhân viên của bạn để ghép tài khoản với danh sách Core team theo dự án. Mã có trên thẻ/hợp đồng, dạng MH1234.
          </div>
          <div className="text-[12px] text-[var(--mh-text-2)] mb-2" data-testid="vn-empcode-gate-account">Tài khoản: <b>{name || '—'}</b>{c.email ? ` · ${c.email}` : ''}</div>
          <Field label="Mã nhân viên">
            <Input value={raw} onChange={(e: any) => setRaw(String(e.target.value).toUpperCase())} maxLength={14} autoFocus placeholder="MH1234"
              onKeyDown={(e: any) => { if (e.key === 'Enter' && !busy) save(); }} data-testid="vn-empcode-gate-input" />
          </Field>
          {raw.trim() && code !== raw && <div className="text-[12px] mt-1 text-[var(--mh-text-2)]" data-testid="vn-empcode-gate-normalized">Mã sẽ lưu: <b>{code}</b></div>}
          {err
            ? <div className="text-[12px] mt-1 text-[var(--mh-err)]" data-testid="vn-empcode-gate-error">{EMPLOYEE_CODE_MSG}</div>
            : <div className="text-[12px] mt-1 text-[var(--mh-text-3)]">Gồm chữ MH + 3–5 chữ số (có thể kèm 1 chữ cái cuối). Mỗi mã chỉ dùng cho 1 tài khoản.</div>}
          <div className="flex justify-end mt-3">
            <Btn primary disabled={busy || !raw.trim() || !!err} onClick={save} data-testid="vn-empcode-gate-save">{busy ? 'Đang lưu…' : 'Lưu và tiếp tục'}</Btn>
          </div>
          {node}
        </Card>
      </div>
    </Overlay>
  );
}
