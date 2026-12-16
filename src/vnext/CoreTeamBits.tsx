/** MC-21: mảnh UI dùng chung cho bộ lọc / nhãn Core team (chỉ hiển thị, không ghi dữ liệu). */
import React from 'react';
import { Badge, Btn, fmt } from './ui';
import { employeeCodeStatus, employeeCodeStatusLabel, employeeCodeNotRequired, hasValidEmployeeCode, normalizeEmployeeCode } from '../../lib/vnext/employeeCode';
import { coreFilterName, type CoreFilter, type CoreIndex, type CoreStatus } from '../../lib/vnext/coreTeamIndex';
import { groupCoreStatus, lineGroup, lineUsesGroup } from '../../lib/vnext/coMembers';

export const CORE_ERR_TITLE = 'Không tải được Core team';

/** Nhãn dưới tên người: Core team (xanh) [+ tự khai (cam)] · Ngoài Core team (xám) · Không xác định (xám nhạt). */
export function CoreBadge({ s, testId }: { s: CoreStatus; testId: string }) {
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-1" data-testid={testId} data-core={s.status}>
      {s.status === 'core' && <Badge c="ok">Core team</Badge>}
      {s.status === 'core' && s.selfDeclared && <span className="inline-flex text-[10px] font-medium px-1.5 py-px rounded-full bg-[#FEF3E2] text-[#B45309]" title="Mã NV do người dùng tự khai, chưa được Admin/CCCD xác minh">tự khai</span>}
      {s.status === 'outside' && <Badge c="mute">Ngoài Core team</Badge>}
      {s.status === 'unknown' && <span className="inline-flex text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#F8FAFC] text-[#94A3B8] border border-[#E2E8F0]" title="Hồ sơ không có tài khoản người phụ trách">Không xác định</span>}
    </div>
  );
}

/** Dòng «Đang lọc: Core team · N khoản · X đ» + nút Bỏ lọc (hiện khi bộ lọc ≠ Tất cả). */
export function CoreSummary({ filter, n, amount, unit, onClear, testId, showAmount = true, amountLabel }: {
  filter: CoreFilter; n: number; amount: number; unit: string; onClear: () => void; testId: string; showAmount?: boolean; amountLabel?: string;
}) {
  if (!filter) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] rounded-lg border border-[var(--mh-border)] bg-[var(--mh-surface-2)] px-3 py-1.5" data-testid={testId}>
      <span>Đang lọc: <b>{coreFilterName(filter)}</b> · {n} {unit}{showAmount ? <> · <b className="tabular-nums">{amountLabel ? `${amountLabel} ` : ''}{fmt(amount)} đ</b></> : null}</span>
      <Btn small onClick={onClear} data-testid={`${testId}-clear`}>Bỏ lọc</Btn>
    </div>
  );
}

/** MC-22: ô «Mã NV» — mã in đậm + nhãn trạng thái (xanh đã xác minh / cam tự khai / đỏ lệch CCCD / xám chưa có) + «Core · n dự án». Chỉ hiển thị. */
export function EmpCodeCell({ user, index, testId = 'vn-users-empcode-cell' }: { user: any; index?: { projectsOfCode: Map<string, Set<string>> } | null; testId?: string }) {
  const st = employeeCodeStatus(user);
  const has = hasValidEmployeeCode(user);
  const code = has ? normalizeEmployeeCode(user.employeeCode) : '';
  if (!has && employeeCodeNotRequired(user)) {
    return <span className="text-[13px] text-[#CBD5E1]" title="Vai trò này không bắt buộc Mã NV" data-testid={testId} data-empcode-status="na">—</span>;
  }
  const n = code ? index?.projectsOfCode.get(code)?.size || 0 : 0;
  const tone = st === 'verified' ? 'bg-[#E7F5EF] text-[#0F7B54]' : st === 'self' ? 'bg-[#FEF3E2] text-[#B45309]' : st === 'conflict' ? 'bg-[#FCEBEA] text-[#B42318]' : 'bg-[#F1F5F9] text-[#64748B]';
  return (
    <div className="flex flex-wrap items-center gap-1" data-testid={testId} data-empcode-status={st}>
      {has && <b className="text-[13px] tabular-nums">{code}</b>}
      <span className={`inline-flex text-[10px] font-medium px-1.5 py-px rounded-full ${tone}`}
        title={st === 'conflict' && user?.employeeCodeConflict ? `Mã theo CCCD: ${user.employeeCodeConflict}` : undefined}>{employeeCodeStatusLabel(st)}</span>
      {n > 0 && <span className="inline-flex text-[10px] font-medium px-1.5 py-px rounded-full bg-[#EAF4FF] text-[#1D4ED8]">Core · {n} dự án</span>}
    </div>
  );
}

/** Chip nhóm hỗn hợp (dùng chung). */
export const MixedChip = ({ testId = 'vn-co-mixed' }: { testId?: string }) => (
  <span className="inline-flex max-w-full whitespace-normal text-left text-[10px] leading-snug font-medium px-1.5 py-px rounded-xl bg-[#FEF3E2] text-[#B45309]" title="Nhóm có cả người trong và ngoài Core team của dự án" data-testid={testId}>⚠ Nhóm hỗn hợp Core / ngoài Core</span>
);

/**
 * MC-23: ô «Nhóm phụ trách» dùng chung cho danh sách đăng ký (chỉ đọc).
 * - Dòng nhóm (kỳ ≥ 2027-01, có coMembers): từng người «Tên · Mã» + badge Core/Ngoài Core theo DỰ ÁN dòng; chip hỗn hợp; «Core nhờ người cùng».
 * - Dòng chỉ có chữ coImplementer: hiện chữ (+ chip «cũ» với kỳ ≥ 2027-01). Trống ⇒ «—».
 * index null (chưa tải / không đọc được) ⇒ vẫn hiện tên + mã, không có badge.
 */
export function CoGroupCell({ line, index, ownerName, testId = 'vn-co-group', showOwner = true }: { line: any; index: CoreIndex | null | undefined; ownerName?: string; testId?: string; showOwner?: boolean }) {
  if (!line) return <span className="text-[var(--mh-text-3)]">—</span>;
  if (!lineUsesGroup(line)) {
    const text = String(line.coImplementer || '').trim();
    if (!text) return <span className="text-[var(--mh-text-3)]" data-testid={testId}>—</span>;
    return <span data-testid={testId} data-legacy="1"><b>{text}</b>{String(line.period || '') >= '2027-01' && <span className="ml-1 inline-flex text-[10px] px-1.5 rounded-full bg-[#F1F5F9] text-[#64748B]" title="Nhập bằng chữ ở kỳ cũ — nên nhập lại bằng Mã NV">cũ</span>}</span>;
  }
  const ownerCode = (line.ownerUid && index?.byUid.get(String(line.ownerUid))?.code) || '';
  const g = index ? (lineGroup(index, line) || groupCoreStatus({ ownerCode, projectId: line.projectId, coMembers: line.coMembers }, index)) : null;
  const rows = [
    ...(showOwner ? [{ code: ownerCode, name: ownerName || line.ownerName || '', owner: true, core: g ? g.members[0].core : null }] : []),
    ...(line.coMembers as any[]).map((m: any, i: number) => ({ code: m.code, name: m.name, owner: false, core: g ? g.members[i + 1].core : null })),
  ];
  return (
    <div className="space-y-0.5 whitespace-normal break-words min-w-0" data-testid={testId} data-mixed={g?.mixed ? '1' : '0'}>
      {rows.map((m, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1 text-[12px] whitespace-normal break-words min-w-0" data-testid={`${testId}-member`}>
          <span className="break-words min-w-0">{m.name ? <>{m.name}{m.code ? <> · <span className="whitespace-nowrap" data-testid={`${testId}-code`}>{m.code}</span></> : null}</> : m.code ? <>Mã <span className="whitespace-nowrap">{m.code}</span></> : '—'}{m.owner ? <span className="text-[10px] text-[var(--mh-text-3)]"> (đăng ký)</span> : null}</span>
          {g && m.core === true && <Badge c="ok">Core team</Badge>}
          {g && m.core === false && <Badge c="mute">Ngoài Core team</Badge>}
        </div>
      ))}
      {g?.mixed && <MixedChip testId={`${testId}-mixed`} />}
      {g?.coreViaCoOnly && <span className="inline-flex text-[10px] font-medium px-1.5 py-px rounded-full bg-[#EAF4FF] text-[#1D4ED8]" data-testid={`${testId}-via-co`}>Core nhờ người cùng</span>}
    </div>
  );
}

/** Có gì để hiện ở «Nhóm phụ trách» không (kỳ ≥ 2027-01 có coMembers, hoặc dòng cũ có chữ coImplementer ở kỳ ≥ 2027-01). */
export const hasGroupInfo = (line: any): boolean => !!line && String(line.period || '') >= '2027-01' && !!((Array.isArray(line.coMembers) && line.coMembers.length) || String(line.coImplementer || '').trim());

/** Khối «Nhóm phụ trách» gọn (nhãn + CoGroupCell); null khi không có thông tin. */
export function CoGroupBlock({ line, index, ownerName, testId }: { line: any; index: CoreIndex | null | undefined; ownerName?: string; testId?: string }) {
  if (!hasGroupInfo(line)) return null;
  return <div className="mt-1 whitespace-normal break-words min-w-0"><div className="text-[10px] text-[var(--mh-text-3)]">Nhóm phụ trách</div><CoGroupCell line={line} index={index} ownerName={ownerName} testId={testId} /></div>;
}
