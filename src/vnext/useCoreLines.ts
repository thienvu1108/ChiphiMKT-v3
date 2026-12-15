/** MC-22: lọc dòng Đăng ký MKT (kind 'user' / 'khoi' — có ownerUid) theo Core team của ĐÚNG dự án của dòng. Chỉ đọc. */
import { useMemo, useState } from 'react';
import { useCoreTeamIndex } from './useCoreTeamIndex';
import { canUseCoreFilterAt, coreStatusOf, type CoreFilter, type CoreScreen } from '../../lib/vnext/coreTeamIndex';

export function useCoreLines<T extends { kind?: string; ownerUid?: string; projectId?: string }>(c: { db: any; role: unknown }, screen: CoreScreen, linesIn: T[], disabled = false) {
  const on = !disabled && canUseCoreFilterAt(c.role, screen);
  const [filter, setFilter] = useState<CoreFilter>('');
  const core = useCoreTeamIndex(c, on);
  const active = on && !!filter && !!core.index;
  const lines = useMemo(() => {
    if (!active) return linesIn;
    // gdkd / gdk (NS bổ sung cũ) không gắn với người cụ thể ⇒ không phân loại được ⇒ ẩn khi đang lọc
    return linesIn.filter((l) => (l.kind === 'user' || l.kind === 'khoi') && coreStatusOf(core.index, l.ownerUid, l.projectId).status === filter);
  }, [linesIn, active, core.index, filter]);
  return { on, filter, setFilter, core, active, lines, statusOf: (uid: unknown, pid: unknown) => coreStatusOf(core.index, uid, pid) };
}
