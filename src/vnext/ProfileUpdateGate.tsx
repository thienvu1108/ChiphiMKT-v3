import { KycForm, useMyKyc } from './KycViews';
import { formatVnPhone, validateVnPhone } from '../../lib/vnext/phone';
import { myContact, saveMyPhone, HrApiError, matchSelf, type SelfPreview } from './hrApi';
/**
 * Popup CHẶN gộp «Cập nhật họ tên» + «Cập nhật Mã nhân viên»: không đóng, không «Để sau», Esc / nền không đóng.
 * Chỉ hiện ô cần thiết. Ghi tuần tự 2 batch (tên → mã) vì firestore.rules có hasOnly riêng cho từng nhánh.
 * Ẩn tạm khi đang có KycGate / Onboarding.
 */
import React, { useEffect, useState } from 'react';
import { doc, writeBatch, collection, getDocs } from 'firebase/firestore';
import { type VCtx, vnCan, gdkdTeams } from './ctx';
import { Btn, Card, Field, Input, Overlay, useToast } from './ui';
import { useNameReq, NAME_REQ } from './nameRequest';
import { buildRename, cleanName, validateName, RENAME_FEATURE, type RenameActor } from '../../lib/vnext/rename';
import { EMPLOYEE_CODE_MSG, validateEmployeeCode, normalizeEmployeeCode } from '../../lib/vnext/employeeCode';
import { profileGateNeeds, profileGateTitle, planProfileGateBatches, buildEmployeeCodeWrites } from '../../lib/vnext/profileGate';

/** MC-21: kết quả sau khi lưu mã — khớp Core team? (chỉ ĐỌC coreTeam). matches=null → đang tải / không đọc được. */
type CodeResult = { code: string; loading: boolean; matches: { project: string; ban: string }[] | null };

const OTHER_GATES = '[data-testid="vn-kyc-gate"],[data-testid="vn-onboarding-modal"]';

function renameActor(c: VCtx): RenameActor {
  return { uid: c.uid, email: (c.email || '').toLowerCase() || undefined, name: c.name, role: c.role, can: vnCan(c, RENAME_FEATURE), myBlockIds: c.myBlockIds || [], gdkdTeamIds: gdkdTeams(c) };
}

export function ProfileUpdateGate({ c, codeOpts, allowCode = true, onNameDone, onCodeDone }: {
  c: VCtx;
  codeOpts?: Parameters<typeof profileGateNeeds>[0]['opts'];
  /** false → tạm không đòi Mã NV (vd tab hướng dẫn). */
  allowCode?: boolean;
  onNameDone?: (name: string) => void;
  onCodeDone?: (code: string, at: string) => void;
}) {
  const r = useNameReq(c, c.uid);
  const [name, setName] = useState('');
  const [raw, setRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CodeResult | null>(null);
  const [blocked, setBlocked] = useState(true);
  const { toast, node } = useToast();
  const profile: any = c.users.find((u: any) => (u.uid || u.id) === c.uid) || c.profile || { id: c.uid, uid: c.uid, email: c.email, fullName: c.name };
  const oldName = String(profile?.fullName || c.name || '');
  useEffect(() => { if (r) setName(oldName); }, [r, oldName]);
  useEffect(() => {
    const tick = () => setBlocked(!!document.querySelector(OTHER_GATES));
    const i = setInterval(tick, 800); const t0 = setTimeout(tick, 400);
    return () => { clearInterval(i); clearTimeout(t0); };
  }, []);

  const kyc = useMyKyc(c);
  const [cccd, setCccd] = useState('');
  const [manualKyc, setManualKyc] = useState(false);
  const [preview, setPreview] = useState<SelfPreview>();
  const [savedPhone, setSavedPhone] = useState<string>();
  const [manualPhone, setManualPhone] = useState<string>();
  useEffect(() => {
    setManualPhone(undefined);
    setSavedPhone(undefined);
  }, [c.uid]);
  const phone = manualPhone ?? formatVnPhone(preview?.phone);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = () => myContact().then(r => { if (active) setSavedPhone(r.phone); })
      .catch(() => { if (active) timer = setTimeout(load, 15000); });
    if (!blocked) void load();
    return () => { active = false; clearTimeout(timer); };
  }, [c.uid, blocked]);
  const needs = profileGateNeeds({ phone: savedPhone, nameReq: r, profile, opts: codeOpts, kyc });
  const needPhone = needs.needPhone;
  const needCccd = allowCode && needs.needCccd;
  const needName = needs.needName;
  const needCode = needs.needCode && allowCode;
  const lookupCode = normalizeEmployeeCode(needCode ? raw : profile.employeeCode);
  useEffect(() => {
    setPreview(undefined);
    if (blocked || (!needCode && !needCccd && !needPhone) || (validateEmployeeCode(lookupCode) && !/^\d{12}$/.test(cccd || kyc?.cccd || ''))) return;
    let active = true;
    const timer = setTimeout(() => {
      void matchSelf('preview', 'profile-gate', lookupCode || undefined, cccd || undefined).then(m => {
        if (!active) return;
        setPreview(m);
        if (m.verified && needCode && !lookupCode) setRaw(m.code);
      }).catch(() => {});
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [c.uid, blocked, needCode, needCccd, needPhone, lookupCode, cccd, kyc?.cccd]);
  if (blocked || (!result && (!needName && !needCode && !needCccd && !needPhone))) return null;

  const code = buildEmployeeCodeWrites(c.uid, raw, '').code;
  const codeErr = raw.trim() ? validateEmployeeCode(raw) : '';

  async function save() {
    if (needName) {
      const err = validateName(name); if (err) return toast(err, 'err');
      if (cleanName(name) === cleanName(r!.oldName || '')) return toast('Vui lòng nhập họ tên khác tên hiện tại (đủ họ tên có dấu).', 'err');
    }
    if (needCode) { const e = validateEmployeeCode(raw); if (e) return toast(e, 'err'); }
    if (needCccd && !/^\d{12}$/.test(cccd) && (cccd || !preview?.willFill.includes('cccd'))) return toast('Nhập đủ 12 số CCCD', 'err');
    const phoneError = needPhone && validateVnPhone(phone);
    if (phoneError) return toast(phoneError, 'err');
    setBusy(true);
    let step: 'name' | 'code' = 'name';
    try {
      if (needPhone) setSavedPhone((await saveMyPhone(phone, 'profile-gate')).phone);
      for (step of planProfileGateBatches({ needName, needCode: needCode || !!needCccd })) {
        if (step === 'name') {
          const b = writeBatch(c.db);
          const aref = doc(collection(c.db, 'auditLogs'));
          const me = { ...profile, id: c.uid, uid: c.uid, email: profile?.email || c.email };
          const { userPatch, audit } = buildRename(renameActor(c), me, name, new Date().toISOString(), aref.id);
          b.set(aref, audit);
          b.update(doc(c.db, 'users', c.uid), userPatch);
          if (r!.by) {
            b.set(doc(collection(c.db, 'userNotifs')), {
              toUid: r!.by, type: 'member', title: 'Người dùng đã cập nhật họ tên',
              body: `${r!.oldName || '—'} → ${userPatch.fullName}`.slice(0, 1000),
              link: '', refId: c.uid, createdAt: new Date().toISOString(), createdBy: c.uid, read: false,
            });
          }
          b.delete(doc(c.db, NAME_REQ, c.uid));
          await b.commit();
          toast(`Đã cập nhật họ tên: ${userPatch.fullName}`);
          onNameDone?.(userPatch.fullName);
        } else {
          const at = new Date().toISOString();
          const w = buildEmployeeCodeWrites(c.uid, lookupCode, at);
          try {
            const saved = await matchSelf('apply', 'profile-gate', lookupCode || undefined, needCccd ? cccd || undefined : undefined);
            if (saved.conflict) toast('Thông tin lệch đã chuyển Admin duyệt');
          } catch (err) {
            if (!(err instanceof HrApiError) || err.status !== 503) throw err;
            if (needCccd) { setManualKyc(true); return; }
            const b = writeBatch(c.db);
            b.set(doc(c.db, w.codeRef.collection, w.codeRef.id), w.codeDoc);
            b.update(doc(c.db, 'users', c.uid), w.userPatch);
            await b.commit();
          }
          if (!needCode) continue;
          toast('Đã lưu Mã nhân viên ' + w.code);
          onCodeDone?.(w.code, at);
          setResult({ code: w.code, loading: true, matches: null });
          try { // Chỉ ĐỌC: lỗi ⇒ chỉ báo đã lưu, không chặn người dùng.
            const snap = await getDocs(collection(c.db, 'coreTeam'));
            const matches: { project: string; ban: string }[] = [];
            snap.forEach((d) => {
              const v: any = d.data();
              if ((v?.members || []).some((m: any) => normalizeEmployeeCode(m?.code) === w.code)) {
                const pid = String(v?.projectId || d.id);
                matches.push({ project: String(v?.projectName || (c.projects || []).find((p: any) => p.id === pid)?.name || pid), ban: String(v?.banName || '') });
              }
            });
            matches.sort((a, b) => a.project.localeCompare(b.project, 'vi'));
            setResult({ code: w.code, loading: false, matches });
          } catch { setResult({ code: w.code, loading: false, matches: null }); }
        }
      }
    } catch (ex: any) {
      if (step === 'code' && ex?.code === 'permission-denied') toast('Mã này đã được tài khoản khác sử dụng hoặc không hợp lệ. Liên hệ Admin.', 'err');
      else toast('Không lưu được: ' + (ex?.code || ex?.message), 'err');
    } finally { setBusy(false); }
  }

  if (manualKyc && needCccd) return (
    <Overlay className="bg-[var(--mh-text)]/60 flex items-center justify-center p-3" testId="vn-profile-gate" zClass="z-[1200]">
      <Card className="p-4 max-w-lg max-h-[90dvh] overflow-y-auto">
        <p className="mb-3">Chưa thể đối chiếu tự động. Vui lòng nhập thông tin thanh toán.</p>
        <KycForm c={c} uid={c.uid} initial={{ ...kyc, cccd }} fullName={oldName} />
      </Card>
    </Overlay>
  );

  if (result) {
    const ok = !!result.matches?.length;
    const none = result.matches !== null && !result.matches.length;
    const rtitle = none ? 'Đã lưu — mã chưa có trong Core team' : 'Đã lưu Mã nhân viên';
    return (
      <Overlay className="bg-[var(--mh-text)]/60 flex items-center justify-center p-3" testId="vn-profile-gate" zClass="z-[1200]">
        <div role="dialog" aria-modal="true" aria-label={rtitle} className="w-full max-w-[460px] max-h-[min(90dvh,100%)] flex">
          <Card className="p-4 sm:p-5 w-full max-h-[min(90dvh,100%)] overflow-y-auto shadow-2xl border-l-4 border-l-[var(--mh-accent)] overscroll-contain pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <div data-testid="vn-gate-code-result" data-result={result.loading ? 'loading' : ok ? 'match' : none ? 'none' : 'saved'}>
              <div className="text-[15px] font-bold text-[var(--mh-text)]">{rtitle}</div>
              <div className="text-[13px] text-[var(--mh-text-2)] mt-1">Mã nhân viên: <b>{result.code}</b></div>
              {result.loading && <div className="text-[12.5px] text-[var(--mh-text-3)] mt-3">Đang đối chiếu với danh sách Core team…</div>}
              {ok && (
                <div className="mt-3 rounded-lg border border-[#A7DDC2] bg-[#EAF8F1] p-3 text-[12.5px]" data-testid="vn-gate-code-match">
                  <div className="font-semibold text-[#0F7B4A]">Khớp danh sách Core team</div>
                  <ul className="list-disc pl-5 mt-1">{result.matches!.map((m, i) => <li key={i}>{m.project}{m.ban ? ` — ${m.ban}` : ''}</li>)}</ul>
                  <div className="mt-2 text-[var(--mh-text-2)]">Tài khoản của bạn đã được liên kết với Core team của các dự án trên. Mã tự khai sẽ được đánh dấu "chưa xác minh" đến khi Admin đối chiếu.</div>
                </div>
              )}
              {none && (
                <div className="mt-3 rounded-lg border border-[#F5C26B] bg-[#FFF8EB] p-3 text-[12.5px]" data-testid="vn-gate-code-nomatch">
                  Bạn vẫn dùng hệ thống bình thường; nếu bạn thuộc Core team, nhờ Admin cập nhật danh sách — hệ thống sẽ tự liên kết khi mã xuất hiện.
                </div>
              )}
            </div>
            <div className="flex justify-end mt-3">
              <Btn primary disabled={result.loading} onClick={() => setResult(null)} data-testid="vn-gate-code-result-close">Đóng</Btn>
            </div>
          </Card>
        </div>
      </Overlay>
    );
  }

  const title = needCccd || needPhone ? 'Cập nhật thông tin tài khoản' : profileGateTitle({ needName, needCode });
  return (
    <Overlay className="bg-[var(--mh-text)]/60 flex items-center justify-center p-3" testId="vn-profile-gate" zClass="z-[1200]">
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-[460px] max-h-[min(90dvh,100%)] flex">
        <Card className="p-4 sm:p-5 w-full max-h-[min(90dvh,100%)] overflow-y-auto shadow-2xl border-l-4 border-l-[var(--mh-accent)] overscroll-contain pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <div className="text-[15px] font-bold text-[var(--mh-text)]">{title}</div>
          {needName && r && (
            <div data-testid="vn-namereq-gate">
              <div className="text-[13px] text-[var(--mh-text-2)] mt-1 mb-3">
                <b>{r.byName || 'Quản trị'}</b> yêu cầu bạn cập nhật họ tên (dùng họ tên đầy đủ có dấu).
              </div>
              <div className="text-[12px] text-[var(--mh-text-2)] mb-2">Tên hiện tại: <b>{oldName || '—'}</b>{c.email ? ` · ${c.email}` : ''}</div>
              {r.note && <div className="text-[12.5px] bg-[#FFF8EB] border border-[#F5C26B] rounded p-2 mb-3">Ghi chú: {r.note}</div>}
              <Field label="Họ tên đầy đủ (có dấu)">
                <Input value={name} onChange={(e: any) => setName(e.target.value)} maxLength={120} autoFocus data-testid="vn-namereq-gate-input" />
              </Field>
            </div>
          )}
          {needCode && (
            <div data-testid="vn-empcode-gate" className={needName ? 'mt-4' : ''}>
              <div className="text-[13px] text-[var(--mh-text-2)] mt-1 mb-3">
                Hệ thống cần Mã nhân viên của bạn để ghép tài khoản với danh sách Core team theo dự án. Mã có trên thẻ/hợp đồng, dạng MH1234.
              </div>
              {!needName && <div className="text-[12px] text-[var(--mh-text-2)] mb-2" data-testid="vn-empcode-gate-account">Tài khoản: <b>{oldName || '—'}</b>{c.email ? ` · ${c.email}` : ''}</div>}
              <Field label="Mã nhân viên">
                <Input value={raw} onChange={(e: any) => setRaw(String(e.target.value).toUpperCase())} maxLength={14} autoFocus={!needName} placeholder="MH1234"
                  onKeyDown={(e: any) => { if (e.key === 'Enter' && !busy) save(); }} data-testid="vn-empcode-gate-input" />
              </Field>
              {raw.trim() && code !== raw && <div className="text-[12px] mt-1 text-[var(--mh-text-2)]" data-testid="vn-empcode-gate-normalized">Mã sẽ lưu: <b>{code}</b></div>}
              {codeErr
                ? <div className="text-[12px] mt-1 text-[var(--mh-err)]" data-testid="vn-empcode-gate-error">{EMPLOYEE_CODE_MSG}</div>
                : <div className="text-[12px] mt-1 text-[var(--mh-text-3)]">Gồm chữ MH + 3–5 chữ số (có thể kèm 1 chữ cái cuối). Mỗi mã chỉ dùng cho 1 tài khoản.</div>}
            </div>
          )}
          {needCccd && <Field label="Số CCCD">
            <Input inputMode="numeric" maxLength={12} value={cccd} placeholder={preview?.verified ? preview.maskedCccd : 'Nhập 12 chữ số'}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCccd(e.target.value.replace(/\D/g, ''))} />
          </Field>}
          {needPhone && <Field label="Số điện thoại *">
            <Input type="tel" placeholder="0912 345 678" value={phone} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setManualPhone(e.target.value)} />
          </Field>}
          {preview && <p className="text-sm mt-2" role="status">{preview.codeTaken ? 'Mã NV đã có chủ sở hữu' : preview.conflict ? preview.conflict.reason + ' · Cần Admin duyệt' : preview.verified ? 'Khớp ' + preview.name + ' · ' + preview.maskedCccd : ''}</p>}
          <div className="flex justify-end mt-3">
            <Btn primary disabled={busy || (needCode && (!raw.trim() || !!codeErr))} onClick={save} data-testid="vn-profile-gate-save">{busy ? 'Đang lưu…' : 'Lưu và tiếp tục'}</Btn>
          </div>
          {node}
        </Card>
      </div>
    </Overlay>
  );
}
