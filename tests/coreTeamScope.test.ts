import { describe, expect, it } from 'vitest';
import { canViewCoreTeamTab, resolveUserCoreTeamBans, coreTeamProjectsOfBan, canSeeAllCoreTeamBans } from '../lib/vnext/coreTeamScope';

const a = { id: 'a', name: 'North' };
const b = { id: 'b', name: 'South' };
const ctx = {
  role: 'user', uid: 'u', email: '', banKds: [a, b], myBanKdIds: [], myBlockIds: [],
  teamId: '', teams: [{ id: 't', blockId: 'k' }], blocks: [{ id: 'k', banKdId: 'b' }],
};

describe('Core team', () => {
  it.each(['admin', 'super_admin', 'mod', 'Điều phối', 'SUPER ADMIN'])('%s sees all', role => {
    expect(canViewCoreTeamTab({ ...ctx, role }, false)).toBe(true);
    expect(canSeeAllCoreTeamBans(role)).toBe(true);
    expect(resolveUserCoreTeamBans({ ...ctx, role })).toEqual([a, b]);
  });
  it.each(['accountant', 'gd_khoi', 'truong_ban_kd', 'pho_ban_kd', 'gdkd', 'user', 'unknown'])('%s needs membership', role => {
    expect(resolveUserCoreTeamBans({ ...ctx, role })).toEqual([]);
    expect(resolveUserCoreTeamBans({ ...ctx, role, profile: { assignedBanKds: ['a'] } })).toEqual([a]);
  });
  it.each(['user', 'gdkd', 'gd_khoi', 'pho_ban_kd'])('%s can view their own Ban as leader', role => {
    for (const link of [{ leaderUid: 'u' }, { leaderEmail: ' A@example.com ' }]) {
      const own = { ...a, ...link };
      const c = { ...ctx, role, email: 'a@example.com', banKds: [own, b] };
      expect(canViewCoreTeamTab(c, false)).toBe(true);
      expect(resolveUserCoreTeamBans(c)).toEqual([own]);
    }
  });
  it.each([
    { memberUids: ['u'] }, { memberUids: ['A@example.com'] }, { deputyUids: ['u'] },
    { assistantUids: ['u'] }, { assignedUserEmails: [' A@example.com '] },
  ])('allows only the explicitly linked Ban %j', link => {
    const own = { ...a, ...link };
    const c = { ...ctx, email: 'a@example.com', banKds: [own, b] };
    expect(canViewCoreTeamTab(c, false)).toBe(true);
    expect(resolveUserCoreTeamBans(c)).toEqual([own]);
  });
  it.each([{ assignedBanKd: 'a' }, { assignedBanKds: ['a'] }])('uses profile assignment %j', profile => {
    const c = { ...ctx, profile };
    expect(canViewCoreTeamTab(c, false)).toBe(true);
    expect(resolveUserCoreTeamBans(c)).toEqual([a]);
  });
  it('hides the tab without membership or permission', () => {
    expect(canViewCoreTeamTab(ctx, false)).toBe(false);
  });
  it.each(['accountant', 'gd_khoi', 'truong_ban_kd', 'pho_ban_kd'])('%s retains an empty tab with permission', role => {
    const c = { ...ctx, role };
    expect(canViewCoreTeamTab(c, true)).toBe(true);
    expect(resolveUserCoreTeamBans(c)).toEqual([]);
  });
  it('shows only Ban 5 and Ban 10 for a user leading one and joining the other', () => {
    const five = { id: '5', leaderUid: 'u' };
    const ten = { id: '10', memberUids: ['u'] };
    const c = { ...ctx, banKds: [five, b, ten] };
    expect(canViewCoreTeamTab(c, false)).toBe(true);
    expect(resolveUserCoreTeamBans(c)).toEqual([five, ten]);
  });
  it('includes leadership and deputy assignments', () => {
    const banKds = [{ ...a, leaderUid: 'u' }, { ...b, deputyUids: ['u'] }, { id: 'c' }];
    expect(resolveUserCoreTeamBans({ ...ctx, banKds })).toEqual(banKds.slice(0, 2));
  });
  it('resolves explicit block and team links', () => {
    expect(canViewCoreTeamTab({ ...ctx, teamId: 't' }, false)).toBe(true);
    expect(resolveUserCoreTeamBans({ ...ctx, teamId: 't' })).toEqual([b]);
    expect(resolveUserCoreTeamBans({ ...ctx, profile: { khoiId: 'k' } })).toEqual([b]);
    expect(resolveUserCoreTeamBans({ ...ctx, teamId: 't', blocks: [], myBanKdIds: ['a'] })).toEqual([a]);
  });
  it('prefers project ID assignment and falls back to a nonempty name', () => {
    const projects = [
      { id: '1', banKdId: 'a', banKdName: 'South' }, { id: '2', banKdName: ' NORTH ' },
      { id: '3', banKdId: 'b', banKdName: 'North' }, { id: '4', deleted: true, banKdId: 'a' }, { id: '5' },
    ];
    expect(coreTeamProjectsOfBan(projects, a)).toEqual(projects.slice(0, 2));
    expect(coreTeamProjectsOfBan(projects, { id: 'c' })).toEqual([]);
  });
});
