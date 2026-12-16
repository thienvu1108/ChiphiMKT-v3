/** MC-22: lọc dòng Đăng ký MKT (kind 'user' / 'khoi' — có ownerUid) theo Core team của ĐÚNG dự án của dòng. Chỉ đọc.
 *  MC-23: dòng kỳ ≥ 2027-01 có coMembers ⇒ Core theo NHÓM (≥1 người trong nhóm là Core của dự án); còn lại theo người đăng ký. */
import { useMemo, useState } from 'react';
import { useCoreTeamIndex } from './useCoreTeamIndex';
import { canUseCoreFilterAt, coreStatusOf, type CoreFilter, type CoreScreen } from '../../lib/vnext/coreTeamIndex';
import { lineCoreStatus } from '../../lib/vnext/coMembers';

type LineLike = { kind?: string; ownerUid?: string; projectId?: string; period?: string; coMembers?: { code: string; name?: string }[] | null };

/** loadIndex: vẫn tải chỉ mục (để hiện nhóm + badge) dù không có ô lọc — dùng cho kỳ ≥ 2027-01. */
export function useCoreLines<T extends LineLike>(c: { db: any; role: unknown }, screen: CoreScreen, linesIn: T[], disabled = false, loadIndex = false) {
  const on = !disabled && canUseCoreFilterAt(c.role, screen);
  const [filter, setFilter] = useState<CoreFilter>('');
  const core = useCoreTeamIndex(c, on || loadIndex);
  const active = on && !!filter && !!core.index;
  const lines = useMemo(() => {
    if (!active) return linesIn;
    // gdkd / gdk (NS bổ sung cũ) không gắn với người cụ thể ⇒ không phân loại được ⇒ ẩn khi đang lọc
    return linesIn.filter((l) => (l.kind === 'user' || l.kind === 'khoi') && lineCoreStatus(core.index, l).status === filter);
  }, [linesIn, active, core.index, filter]);
  return {
    on, filter, setFilter, core, active, lines,
    statusOf: (uid: unknown, pid: unknown) => coreStatusOf(core.index, uid, pid),
    lineStatusOf: (l: LineLike) => lineCoreStatus(core.index, l),
  };
}
