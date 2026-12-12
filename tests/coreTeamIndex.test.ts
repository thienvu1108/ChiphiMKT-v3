import { describe, it, expect } from 'vitest';
import {
  buildCoreTeamIndex, coreStatusOf, ntCoreStatusOf, matchesCoreFilter, coreProjectsOfCode, coreLabel,
  summarizeCore, canUseCoreFilter, reconcileCoreLinks,
} from '../lib/vnext/coreTeamIndex';

const core = [
  { projectId: 'p1', projectName: 'Dự án Một', banName: 'Ban A', members: [{ code: 'MH0001', name: 'Nguyễn Văn A' }, { code: 'MH0002', name: 'Trần B' }, { code: '', name: 'Không mã' }] },
  { projectId: 'p2', projectName: 'Dự án Hai', banName: 'Ban B', members: [{ code: 'MH0001', name: 'Nguyen Van A' }, { code: 'MH0003', name: 'Lê C' }, { code: 'MH0003', name: 'Lê Cường' }] },
];
const codes = [
  { id: 'MH0001', uid: 'u1', source: 'admin', at: '2026-01-01T00:00:00Z' },
  { id: 'MH0002', uid: 'u2', source: 'self' },
  { id: 'MH0009', uid: 'u9', source: 'cccd-sync' },
];
const idx = buildCoreTeamIndex(core, codes);

describe('coreStatusOf', () => {
  it('core đúng dự án', () => expect(coreStatusOf(idx, 'u1', 'p1')).toEqual({ status: 'core', selfDeclared: false, code: 'MH0001' }));
  it('core dự án khác ⇒ outside', () => expect(coreStatusOf(idx, 'u2', 'p2').status).toBe('outside'));
  it('không có mã ⇒ outside', () => expect(coreStatusOf(idx, 'ux', 'p1')).toEqual({ status: 'outside', selfDeclared: false }));
  it('mã không có trong core ⇒ outside', () => expect(coreStatusOf(idx, 'u9', 'p1').status).toBe('outside'));
  it('tự khai ⇒ core + selfDeclared', () => expect(coreStatusOf(idx, 'u2', 'p1')).toMatchObject({ status: 'core', selfDeclared: true }));
  it('thiếu projectId / index', () => {
    expect(coreStatusOf(idx, 'u1', '').status).toBe('outside');
    expect(coreStatusOf(null, 'u1', 'p1').status).toBe('outside');
  });
});

describe('mã chữ thường / khoảng trắng', () => {
  it('chuẩn hoá cả hai phía', () => {
    const i = buildCoreTeamIndex([{ id: 'p1', members: [{ code: ' mh.0005 ', name: 'X' }] }], [{ id: 'mh 0005', uid: 'u5', source: 'admin' }]);
    expect(coreStatusOf(i, 'u5', 'p1')).toMatchObject({ status: 'core', code: 'MH0005' });
  });
});

describe('ntCoreStatusOf', () => {
  it('manual / không uid ⇒ unknown', () => {
    expect(ntCoreStatusOf(idx, { implementerUid: 'u1', implementerManual: true, projectId: 'p1' }).status).toBe('unknown');
    expect(ntCoreStatusOf(idx, { projectId: 'p1' }).status).toBe('unknown');
  });
  it('có uid ⇒ như ngân sách', () => {
    expect(ntCoreStatusOf(idx, { implementerUid: 'u1', projectId: 'p1' }).status).toBe('core');
    expect(ntCoreStatusOf(idx, { implementerUid: 'u1', projectId: 'p9' }).status).toBe('outside');
  });
});

describe('filter / label / summarize', () => {
  it('matchesCoreFilter', () => {
    const s = { status: 'core' as const, selfDeclared: false };
    expect(matchesCoreFilter(s, '')).toBe(true);
    expect(matchesCoreFilter(s, 'core')).toBe(true);
    expect(matchesCoreFilter(s, 'outside')).toBe(false);
    expect(matchesCoreFilter({ status: 'unknown', selfDeclared: false }, 'unknown')).toBe(true);
    expect(matchesCoreFilter({ status: 'unknown', selfDeclared: false }, 'outside')).toBe(false);
  });
  it('coreLabel', () => {
    expect(coreLabel({ status: 'core', selfDeclared: false })).toBe('Core team');
    expect(coreLabel({ status: 'core', selfDeclared: true })).toBe('Core team (tự khai)');
    expect(coreLabel({ status: 'outside', selfDeclared: false })).toBe('Ngoài Core team');
    expect(coreLabel({ status: 'unknown', selfDeclared: false })).toBe('Không xác định');
  });
  it('summarizeCore', () => {
    expect(summarizeCore([{ a: 10 }, { a: 5 }, { a: NaN }], (r) => r.a)).toEqual({ n: 3, amount: 15 });
    expect(summarizeCore([], () => 1)).toEqual({ n: 0, amount: 0 });
  });
  it('coreProjectsOfCode', () => {
    expect(coreProjectsOfCode(idx, 'mh0001').sort()).toEqual(['p1', 'p2']);
    expect(coreProjectsOfCode(idx, 'MH7777')).toEqual([]);
  });
});

describe('canUseCoreFilter', () => {
  it('đúng vai trò', () => {
    for (const r of ['admin', 'super_admin', 'mod', 'accountant', 'gd_khoi', 'tro_ly_khoi']) expect(canUseCoreFilter(r)).toBe(true);
    for (const r of ['user', 'gdkd', 'assistant', 'gdda', 'truong_ban_kd', 'pho_ban_kd', undefined]) expect(canUseCoreFilter(r)).toBe(false);
  });
});

describe('reconcileCoreLinks', () => {
  const r = reconcileCoreLinks(core, codes, [{ uid: 'u1', fullName: 'Giả Một', email: 'a@example.test' }]);
  it('số liệu', () => {
    expect(r.distinctCodes).toBe(3);
    expect(r.linkedCodes).toBe(2);
    expect(r.unlinkedCodes).toBe(1);
    expect(r.selfDeclaredLinked).toBe(1);
    expect(r.accountsWithCodeNotInCore).toBe(1);
    expect(r.membersMissingCode).toBe(1);
    expect(r.codesInMultiProject).toBe(1);
    expect(r.codesMultiName).toBe(1); // MH0003: Lê C vs Lê Cường (MH0001 chỉ khác dấu ⇒ cùng tên)
  });
  it('rows', () => {
    expect(r.coreRows.find((x) => x.code === 'MH0001' && x.project === 'Dự án Một')).toMatchObject({ link: 'Đã liên kết', source: 'Admin', accountName: 'Giả Một' });
    expect(r.coreRows.find((x) => x.code === 'MH0003')?.link).toBe('Chưa có tài khoản');
    expect(r.outsideRows).toEqual([{ code: 'MH0009', accountName: '', email: '', source: 'CCCD' }]);
    expect(r.multiNameRows[0].code).toBe('MH0003');
  });
});

import { coreTeamRowsWithStatus } from '../lib/vnext/coreTeam';
describe('coreTeamRowsWithStatus — thời điểm liên kết (MC-21)', () => {
  it('trả linkedAt từ employeeCodes.at, tương thích cũ', () => {
    const rows = coreTeamRowsWithStatus(
      [{ code: 'MH0001', name: 'A', deptCode: '', khoiCode: '', banName: '', source: 'import' }, { code: 'MH0002', name: 'B', deptCode: '', khoiCode: '', banName: '', source: 'import' }],
      { MH0001: { uid: 'u1', source: 'self', at: '2026-12-01T01:00:00Z' } }, []);
    expect(rows[0]).toMatchObject({ hasAccount: true, selfDeclared: true, verified: false, linkedAt: '2026-12-01T01:00:00Z' });
    expect(rows[1]).toMatchObject({ hasAccount: false, linkedAt: undefined });
  });
});
