import { normalizeRoleKey } from '../roleKey';
import { assignedBanIds } from '../../src/lib/banAssignment';

export function canSeeAllCoreTeamBans(role: unknown) {
  return ['admin', 'super_admin', 'mod'].includes(normalizeRoleKey(role));
}

type OrgUnit = { id: string; blockId?: string; blockCode?: string; banKdId?: string };
type Scope = {
  role: unknown; uid: string; email: string; profile?: any;
  banKds: any[]; myBanKdIds: string[]; myBlockIds: string[];
  teams: OrgUnit[]; blocks: OrgUnit[]; teamId: string;
};

export function canViewCoreTeamTab(c: Scope, hasCoreTeamPerm: boolean) {
  return canSeeAllCoreTeamBans(c.role) || hasCoreTeamPerm || resolveUserCoreTeamBans(c).length > 0;
}

export function resolveUserCoreTeamBans(c: Scope) {
  const bans = c.banKds.filter(b => b?.id);
  if (canSeeAllCoreTeamBans(c.role)) return bans;
  // myBanKdIds includes assistants and email assignments, never bankd.view fallback.
  const user = { ...c.profile, uid: c.uid, email: c.email || c.profile?.email };
  const ids = new Set([...c.myBanKdIds, ...assignedBanIds(user, bans)]);
  const email = typeof user.email === 'string' ? norm(user.email) : '';
  for (const ban of bans) {
    const assistant = Array.isArray(ban.assistantUids) && ban.assistantUids.some(
      (id: unknown) => typeof id === 'string' && id && (id === c.uid || id === user.id),
    );
    const assigned = email && Array.isArray(ban.assignedUserEmails) && ban.assignedUserEmails.some(
      (value: unknown) => typeof value === 'string' && norm(value) === email,
    );
    if (assistant || assigned) ids.add(ban.id);
  }
  const team = c.teamId && c.teams.find(t => t.id === c.teamId);
  const blocks = new Set([...c.myBlockIds, user.blockId, user.khoiId].filter(Boolean));
  if (team) {
    if (team.banKdId) ids.add(team.banKdId);
    if (team.blockId) blocks.add(team.blockId);
    else if (team.blockCode) {
      const matches = c.blocks.filter(b => b.blockCode === team.blockCode);
      if (matches.length === 1) blocks.add(matches[0].id);
    }
  }
  // Only explicit organizational links, never project or budget participation.
  for (const b of c.blocks) {
    if (b.banKdId && blocks.has(b.id)) ids.add(b.banKdId);
  }
  return bans.filter(b => ids.has(b.id));
}

const norm = (s?: string) => (s || '').trim().toLowerCase();
export function coreTeamProjectsOfBan<T extends { id: string; deleted?: boolean; banKdId?: string; banKdName?: string }>(
  projects: T[], ban: { id: string; name?: string },
) {
  const name = norm(ban.name);
  return projects.filter(p => p.id && !p.deleted && (p.banKdId
    ? p.banKdId === ban.id
    : !!name && norm(p.banKdName) === name));
}
