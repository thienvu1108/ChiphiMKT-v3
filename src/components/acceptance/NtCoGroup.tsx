/** MC-23: hiển thị nhóm «Người cùng triển khai» (mã NV) ở Nghiệm thu MKT — badge Core/Ngoài Core từng người + chip nhóm. Chỉ đọc. */
import React from 'react';
import { Badge } from '@/components/ui/badge';
import type { CoMember, GroupCore } from '../../../lib/vnext/coMembers';

const B = 'text-[10px] px-1.5 py-0 font-bold';

/** Cột «Người cùng triển khai»: có nhóm ⇒ từng người «Tên (Mã)» + badge; không ⇒ chữ (dòng cũ / kỳ cũ) hoặc «—». */
export function NtCoMembersCell({ text, group, coMembers }: { text: string; group: GroupCore | null; coMembers: CoMember[] }) {
  if (!group || !coMembers.length) return text ? <span className="font-semibold truncate block" title={text}>{text}</span> : <span className="text-[var(--mh-text-3)] italic">—</span>;
  return (
    <div className="space-y-0.5" data-testid="nt-co-members">
      {coMembers.map((m, i) => (
        <div key={m.code} className="flex flex-wrap items-center gap-1" data-testid="nt-co-member" data-core={String(group.members[i + 1]?.core)}>
          <span className="font-semibold break-words">{m.name ? `${m.name} (${m.code})` : m.code}</span>
          {group.members[i + 1]?.core === true && <Badge variant="outline" className={`${B} bg-emerald-50 text-emerald-700 border-emerald-200`}>Core team</Badge>}
          {group.members[i + 1]?.core === false && <Badge variant="outline" className={`${B} bg-slate-100 text-slate-600 border-slate-200`}>Ngoài Core team</Badge>}
        </div>
      ))}
    </div>
  );
}

/** Chip trạng thái nhóm dưới cột Người phụ trách: hỗn hợp · Core nhờ người cùng. */
export function NtGroupChips({ group }: { group: GroupCore | null }) {
  if (!group || (!group.mixed && !group.coreViaCoOnly)) return null;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-1" data-testid="nt-group-chips">
      {group.mixed && <span className="text-[10px] font-semibold px-1.5 rounded-full bg-amber-50 text-amber-700" data-testid="nt-group-mixed" title="Nhóm có cả người trong và ngoài Core team của dự án">⚠ Nhóm hỗn hợp Core / ngoài Core</span>}
      {group.coreViaCoOnly && <span className="text-[10px] font-semibold px-1.5 rounded-full bg-blue-50 text-blue-700" data-testid="nt-group-via-co">Core nhờ người cùng</span>}
    </div>
  );
}

/** Badge Core của Người phụ trách (dùng chung thẻ mobile; bảng desktop dựng riêng trong AcceptanceRow). */
export function NtOwnerCoreBadge({ coreKey }: { coreKey: '' | 'core' | 'core-self' | 'outside' | 'unknown' }) {
  if (!coreKey) return null;
  return (
    <span className="inline-flex items-center gap-1" data-testid="nt-core-badge" data-core={coreKey === 'core-self' ? 'core' : coreKey}>
      {(coreKey === 'core' || coreKey === 'core-self') && <Badge variant="outline" className={`${B} bg-emerald-50 text-emerald-700 border-emerald-200`}>Core team</Badge>}
      {coreKey === 'core-self' && <span className="text-[10px] font-semibold px-1.5 rounded-full bg-amber-50 text-amber-700" title="Mã NV tự khai, chưa xác minh">tự khai</span>}
      {coreKey === 'outside' && <Badge variant="outline" className={`${B} bg-slate-100 text-slate-600 border-slate-200`}>Ngoài Core team</Badge>}
      {coreKey === 'unknown' && <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-slate-50 text-slate-400 border-slate-100 font-semibold">Không xác định</Badge>}
    </span>
  );
}

/** Thẻ mobile: badge Core + chip nhóm cạnh «Người phụ trách», và dòng «Người cùng triển khai» (từng người + badge, hoặc chữ cũ). */
export function NtCardCoInfo({ coreKey, group, coMembers, text }: { coreKey: '' | 'core' | 'core-self' | 'outside' | 'unknown'; group: GroupCore | null; coMembers: CoMember[]; text: string }) {
  const hasGroup = !!group && coMembers.length > 0;
  if (!coreKey && !hasGroup && !text) return null;
  return (
    <div className="mt-1 space-y-1 text-[12px] text-[var(--mh-text-2)]" data-testid="nt-card-co-info">
      {coreKey && <div className="flex flex-wrap items-center gap-1"><NtOwnerCoreBadge coreKey={coreKey} />{coreKey !== 'unknown' && <NtGroupChips group={group} />}</div>}
      {(hasGroup || text) && (
        <div className="flex flex-wrap items-start gap-x-1">
          <span className="shrink-0">Người cùng triển khai:</span>
          <div className="min-w-0 flex-1"><NtCoMembersCell text={text} group={group} coMembers={coMembers} /></div>
        </div>
      )}
    </div>
  );
}
