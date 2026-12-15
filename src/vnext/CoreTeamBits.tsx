/** MC-21: mảnh UI dùng chung cho bộ lọc / nhãn Core team (chỉ hiển thị, không ghi dữ liệu). */
import React from 'react';
import { Badge, Btn, fmt } from './ui';
import { employeeCodeStatus, employeeCodeStatusLabel, employeeCodeNotRequired, hasValidEmployeeCode, normalizeEmployeeCode } from '../../lib/vnext/employeeCode';
import { coreFilterName, type CoreFilter, type CoreStatus } from '../../lib/vnext/coreTeamIndex';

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
