import { describe, expect, it } from 'vitest';
import { resolveUserCoreTeamBans, coreTeamProjectsOfBan, canSeeAllCoreTeamBans } from '../lib/vnext/coreTeamScope';

const a = { id: 'a', name: 'North' };
const b = { id: 'b', name: 'South' };
const ctx = {
  role: 'user', uid: 'u', email: '', banKds: [a, b], myBanKdIds: [], myBlockIds: [],
  teamId: '', teams: [{ id: 't', blockId: 'k' }], blocks: [{ id: 'k', banKdId: 'b' }],
};

describe('Core team', () => {
  it.each(['admin', 'super_admin', 'mod', 'Điều phối', 'SUPER ADMIN'])('%s sees all', role => {
    expect(canSeeAllCoreTeamBans(role)).toBe(true);
    expect(resolveUserCoreTeamBans({ ...ctx, role })).toEqual([a, b]);
  });
  it.each(['accountant', 'gd_khoi', 'truong_ban_kd', 'pho_ban_kd', 'gdkd', 'user', 'unknown'])('%s needs membership', role => {
    expect(resolveUserCoreTeamBans({ ...ctx, role })).toEqual([]);
    expect(resolveUserCoreTeamBans({ ...ctx, role, profile: { assignedBanKds: ['a'] } })).toEqual([a]);
  });
  it('includes leadership and deputy assignments', () => {
    const banKds = [{ ...a, leaderUid: 'u' }, { ...b, deputyUids: ['u'] }, { id: 'c' }];
    expect(resolveUserCoreTeamBans({ ...ctx, banKds })).toEqual(banKds.slice(0, 2));
  });
  it('resolves explicit block and team links', () => {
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
