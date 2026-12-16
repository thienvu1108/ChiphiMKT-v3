import { describe, it, expect } from 'vitest';
import { coMembersOf, ntCoreOfRow, ntGroupOfRow } from '../src/components/acceptance/acceptanceUtils';
import { buildCoreTeamIndex } from '../lib/vnext/coreTeamIndex';

const idx = buildCoreTeamIndex(
  [{ projectId: 'p1', members: [{ code: 'MH0001', name: 'Người Mẫu 01' }, { code: 'MH0002', name: 'Người Mẫu 02' }] }] as any,
  [{ id: 'MH0001', uid: 'u1' }, { id: 'MH0009', uid: 'u9' }] as any,
);
const co = [{ code: 'MH0002', name: 'Người Mẫu 02', hasAccount: false }];
const lines = [{ id: 'a', ownerUid: 'u9', projectId: 'p1', period: '2027-01', kind: 'user', coMembers: co, coImplementer: 'Người Mẫu 02 (MH0002)' }];
const row = (o: any = {}) => ({ implementerUid: 'u9', projectId: 'p1', month: '01.2027', ...o });

describe('Nghiệm thu — nhóm người cùng (MC-23)', () => {
  it('coMembersOf lấy từ dòng NS khớp; không khớp thì snapshot', () => {
    expect(coMembersOf(row(), lines, [])).toEqual(co);
    expect(coMembersOf(row({ coMembers: co }), [], [])).toEqual(co);
    expect(coMembersOf(row({ implementerManual: true, coMembers: co }), lines, [])).toEqual([]);
    expect(coMembersOf(row({ ntNoBudget: true }), lines, [])).toEqual([]);
  });
  it('ntCoreOfRow: người đăng ký ngoài Core nhưng nhóm Core ⇒ core (kỳ mới)', () => {
    expect(ntCoreOfRow(idx, row(), lines, []).status).toBe('core');
    expect(ntGroupOfRow(idx, row(), lines, [])?.group).toMatchObject({ coreViaCoOnly: true, mixed: true });
  });
  it('kỳ cũ giữ logic cũ (theo người đăng ký)', () => {
    const old = [{ ...lines[0], period: '2026-12' }];
    expect(ntCoreOfRow(idx, row({ month: '12.2026' }), old, []).status).toBe('outside');
    expect(ntGroupOfRow(idx, row({ month: '12.2026' }), old, [])).toBeNull();
  });
  it('hồ sơ nhập tay / thiếu uid ⇒ Không xác định như cũ', () => {
    expect(ntCoreOfRow(idx, row({ implementerManual: true }), lines, []).status).toBe('unknown');
    expect(ntCoreOfRow(idx, { projectId: 'p1', month: '01.2027' }, lines, []).status).toBe('unknown');
  });
  it('không có nhóm ⇒ như MC-21', () => {
    expect(ntCoreOfRow(idx, row({ implementerUid: 'u1' }), [], []).status).toBe('core');
    expect(ntCoreOfRow(idx, row(), [], []).status).toBe('outside');
  });
});
