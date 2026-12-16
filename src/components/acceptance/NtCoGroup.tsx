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
