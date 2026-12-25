import { lookupHr, type Lookup } from './hrApi';
import { formatMemberLabel } from '../../lib/vnext/memberUnitLabel';
/**
 * MC-23: ô «Người phụ trách cùng» nhập bằng Mã NV (kỳ ≥ 2027-01). Tra mã → thẻ kết quả → «+ Thêm vào nhóm».
 * Nhóm tối đa 3 người gồm người đăng ký. Chỉ CẢNH BÁO khi nhóm hỗn hợp Core / ngoài Core (không chặn lưu).
 */
import React, { useMemo, useState } from 'react';
import { Badge, Btn, Input, Field } from './ui';

import type { CoreIndex } from '../../lib/vnext/coreTeamIndex';
import {
  CO_ERROR_MSG, MAX_CO_MEMBERS, MAX_GROUP_SIZE, groupCoreStatus, lookupCoMember, type CoLookupResult, type CoMember,
} from '../../lib/vnext/coMembers';

function MemberLabel({ member, detail }: { member: CoMember; detail?: Lookup }) {
  const name = detail?.name?.trim() || member.name?.trim();
  return <div className="min-w-0 basis-full sm:flex-1 sm:basis-40 break-words text-[13px]">
    <b>{formatMemberLabel({ name, code: member.code, unitLabel: detail?.unitLabel })}</b>
    {name && <span className="ml-2 text-[11px] text-[var(--mh-text-3)]">{member.code}</span>}
  </div>;
}

function CoreChip({ core }: { core: boolean | null }) {
  if (core === null) return <Badge c="mute">Chưa có Mã NV</Badge>;
  return core ? <Badge c="ok">Core team</Badge> : <Badge c="mute">Ngoài Core team</Badge>;
}
function AccountChip({ has }: { has: boolean }) {
  return has ? <Badge c="info">Có tài khoản</Badge> : <Badge c="warn">Chưa có tài khoản</Badge>;
}

export function MixedWarning({ projectName, testId }: { projectName: string; testId: string }) {
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-[var(--mh-warn)]" role="status" data-testid={testId}>
      ⚠ Nhóm có cả người trong và ngoài Core team của dự án <b>{projectName || 'đã chọn'}</b>. Vẫn lưu được — chỉ để cảnh báo.
    </div>
  );
}

export function CoMembersField({ index, loaded, error, projectId, projectName, ownerCode, ownerName, members, onChange, disabled, testId = 'vn-comembers', legacyText }: {
  index: CoreIndex | null; loaded: boolean; error?: boolean; projectId: string; projectName: string; ownerCode: string; ownerName: string;
  members: CoMember[]; onChange: (m: CoMember[]) => void; disabled?: boolean; testId?: string;
  /** Dòng cũ kỳ ≥ 2027-01 chỉ có chữ: hiện + gợi ý nhập lại bằng Mã NV. */
  legacyText?: string;
}) {
  const [raw, setRaw] = useState('');
  const [res, setRes] = useState<CoLookupResult | null>(null);
  const group = useMemo(() => groupCoreStatus({ ownerCode, ownerName, projectId, coMembers: members }, index), [ownerCode, ownerName, projectId, members, index]);
  const full = members.length >= MAX_CO_MEMBERS;
  const ready = loaded && !!index && !error;

  const sequence = React.useRef(0);
  const cache = React.useRef(new Map<string, Promise<Lookup | null>>());
  const [details, setDetails] = useState<Record<string, Lookup>>({});
  const enrich = React.useCallback((code: string) => {
    const cached = cache.current.get(code);
    if (cached) return cached;
    const pending = lookupHr(code).catch(() => null).then(hr => {
      if (hr?.ok) setDetails(prev => ({ ...prev, [code]: hr }));
      else cache.current.delete(code);
      return hr;
    });
    cache.current.set(code, pending);
    return pending;
  }, []);
  const selectedCodes = members.slice(0, MAX_CO_MEMBERS).map(m => m.code).join(',');
  React.useEffect(() => {
    if (selectedCodes) selectedCodes.split(',').forEach(code => void enrich(code));
  }, [selectedCodes, enrich]);
  const search = async () => {
    const request = ++sequence.current;
    if (!ready || !raw.trim()) return;
    const ctx = {
      index, employeeCodes: index!.codeInfo, retired: index!.retired, ownCode: ownerCode, existingCodes: members.map((m) => m.code), projectId,
    };
    const local = lookupCoMember(raw, ctx);
    if ('error' in local && local.error !== 'notFound') return setRes(local);
    const code = 'member' in local ? local.member.code : local.code;
    const hr = await enrich(code);
    if (request !== sequence.current) return;
    if (hr?.error === 'retired') return setRes({ ok: false, code, error: 'retired' });
    setRes(hr?.ok ? lookupCoMember(raw, { ...ctx, hr }) : local);
  };
  const add = () => {
    if (!res || !res.ok) return;
    // kiểm tra lại với danh sách hiện tại (tránh thêm trùng khi bấm nhanh)
    const again = lookupCoMember(res.member.code, { hr: res.member, index, employeeCodes: index!.codeInfo, retired: index!.retired, ownCode: ownerCode, existingCodes: members.map((m) => m.code), projectId });
    if (!again.ok) return setRes(again);
    onChange([...members, again.member]); setRes(null); setRaw('');
  };

  return (
    <div className="space-y-2" data-testid={testId}>
      <Field label="Người phụ trách cùng (không bắt buộc — nhóm tối đa 3 người gồm bạn)">
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <Input value={raw} onChange={(e: any) => { sequence.current++; setRaw(e.target.value); setRes(null); }}
            onKeyDown={(e: any) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }}
            placeholder="Nhập Mã NV, vd MH0000" disabled={disabled || full || !ready} className="sm:max-w-[260px] uppercase" data-testid={`${testId}-input`} autoComplete="off" />
          <Btn onClick={search} disabled={disabled || full || !ready || !raw.trim()} data-testid={`${testId}-search`}>Tìm</Btn>
        </div>
      </Field>
      {!loaded && !error && <div className="text-[11px] text-[var(--mh-text-3)]">Đang tải danh sách nhân viên…</div>}
      {error && <div className="text-[11px] text-[var(--mh-err)]">Không tải được danh sách nhân viên — chưa thể tra Mã NV. Tải lại trang để thử lại.</div>}
      {full && <div className="text-[11px] text-[var(--mh-text-2)]">{CO_ERROR_MSG.full}</div>}
      {res && "error" in res && <div className="text-[12px] text-[var(--mh-err)]" role="alert" data-testid={`${testId}-error`} data-error={res.error}>{CO_ERROR_MSG[res.error]}</div>}
      {res && res.ok && (
        <div className="rounded-lg border border-[var(--mh-border)] bg-[var(--mh-surface-2)] p-2.5 flex flex-wrap items-center gap-2" data-testid={`${testId}-result`}>
          <MemberLabel member={res.member} detail={details[res.member.code]} />
          <AccountChip has={res.member.hasAccount} />
          {projectId ? <CoreChip core={res.core} /> : <span className="text-[11px] text-[var(--mh-text-3)]">Chọn dự án để xem Core team</span>}
          <Btn small primary onClick={add} data-testid={`${testId}-add`}>+ Thêm vào nhóm</Btn>
        </div>
      )}
      {legacyText && !members.length && (
        <div className="text-[11px] text-[var(--mh-text-2)]" data-testid={`${testId}-legacy`}>Đang ghi chữ: <b>{legacyText}</b> <span className="inline-flex text-[10px] px-1.5 rounded-full bg-[#F1F5F9] text-[#64748B]">cũ</span> — nhập lại bằng Mã NV để thay thế, hoặc để trống để giữ nguyên.</div>
      )}
      <div className="rounded-lg border border-[var(--mh-border)] p-2.5 space-y-1.5" data-testid={`${testId}-group`}>
        <div className="text-[11px] font-semibold text-[var(--mh-text-2)]">Nhóm: {members.length + 1}/{MAX_GROUP_SIZE} người (gồm bạn)</div>
        <div className="flex flex-wrap items-center gap-2 text-[13px]" data-testid={`${testId}-owner`}>
          <span className="min-w-0 break-words"><b>{ownerName || 'Bạn'}</b>{ownerCode ? <> · {ownerCode}</> : null} <span className="text-[11px] text-[var(--mh-text-3)]">(người đăng ký)</span></span>
          {projectId ? <CoreChip core={group.members[0].core} /> : null}
        </div>
        {members.map((m, i) => (
          <div key={m.code} className="flex flex-wrap items-center gap-2 text-[13px]" data-testid={`${testId}-member`} data-code={m.code}>
            <MemberLabel member={m} detail={details[m.code]} />
            <AccountChip has={!!index?.codeInfo.get(m.code)?.uid || m.hasAccount} />
            {projectId ? <CoreChip core={group.members[i + 1].core} /> : null}
            {!disabled && <button type="button" className="ml-auto h-8 w-8 rounded-lg border border-[var(--mh-border)] text-[var(--mh-err)]" aria-label={`Bỏ ${m.code} khỏi nhóm`} onClick={() => onChange(members.filter((x) => x.code !== m.code))} data-testid={`${testId}-remove`}>✕</button>}
          </div>
        ))}
        {!ownerCode && <div className="text-[11px] text-[var(--mh-text-3)]">Bạn chưa có Mã NV nên chưa xác định được Core team của bạn.</div>}
      </div>
      {projectId && group.mixed && <MixedWarning projectName={projectName} testId={`${testId}-mixed`} />}
    </div>
  );
}
