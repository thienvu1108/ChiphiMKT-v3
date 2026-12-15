/**
 * MC-22: lọc cây báo cáo tuần (Khối → Phòng → User → Dự án) theo Core team — logic thuần.
 * Giữ các dòng dự án thoả `keep(uid, projectId)`, bỏ user không còn dòng nào, tính lại tổng user / Phòng / Khối / Tổng.
 */
import type { BlockNode, TeamNode, UserRow } from './weekly.js';

type Tot = { cum: number; dotCost: number; leads: number; interested: number; closedUnits: number; ns: number; over: number; submitted: number; expected: number; dotsSubmitted: number };
const zeroTot = (): Tot => ({ cum: 0, dotCost: 0, leads: 0, interested: 0, closedUnits: 0, ns: 0, over: 0, submitted: 0, expected: 0, dotsSubmitted: 0 });
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function filterBlocksByKeep(blocks: BlockNode[], keep: (uid: string, projectId: string) => boolean): { blocks: BlockNode[]; total: Tot } {
  const total = zeroTot();
  const outBlocks: BlockNode[] = [];
  for (const b of blocks) {
    const bt = zeroTot(); const teams: TeamNode[] = [];
    for (const t of b.teams) {
      const tt = zeroTot(); const users: UserRow[] = [];
      for (const u of t.users) {
        const projects = u.projects.filter((p) => keep(u.uid, p.projectId));
        const missing = (u.missing || []).filter((p) => keep(u.uid, p.projectId));
        if (!projects.length && !missing.length) continue;
        const nu: UserRow = { ...u, projects, missing, cum: 0, dotCost: 0, leads: 0, interested: 0, closedUnits: 0, ns: 0, over: 0 };
        for (const p of projects) { nu.ns += n(p.ns); nu.cum += n(p.cum); nu.dotCost += n(p.dotCost); nu.leads += n(p.leads); nu.interested += n(p.interested); nu.closedUnits += n(p.closedUnits); if (p.over) nu.over++; }
        for (const p of missing) nu.ns += n(p.ns);
        users.push(nu);
        for (const k of ['cum', 'dotCost', 'leads', 'interested', 'closedUnits', 'ns', 'over'] as const) tt[k] += nu[k];
        tt.expected++; if (nu.submitted) tt.submitted++; tt.dotsSubmitted += n(nu.dotsSubmitted);
      }
      if (!users.length) continue;
      teams.push({ ...t, users, ...tt });
      for (const k of Object.keys(bt) as (keyof Tot)[]) bt[k] += tt[k];
    }
    if (!teams.length) continue;
    outBlocks.push({ ...b, teams, ...bt });
    for (const k of Object.keys(total) as (keyof Tot)[]) total[k] += bt[k];
  }
  return { blocks: outBlocks, total };
}
