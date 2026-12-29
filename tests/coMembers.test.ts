import { describe, it, expect } from 'vitest';
import { buildCoreTeamIndex } from '../lib/vnext/coreTeamIndex';
import {
  usesCoMemberCodes, lookupCoMember, formatCoMembersDisplay, formatCoImplementer, groupCoreStatus, isLineCoreGroup, lineCoreStatus, lineGroup, sanitizeCoMembers,
  CO_MEMBER_CODES_FROM, MAX_CO_MEMBERS,
} from '../lib/vnext/coMembers';

describe('formatCoMembersDisplay', () => {
  it('ưu tiên danh sách tên và mã NV', () => {
    const coMembers = [{ name: 'Nguyễn Văn A', code: 'MH0001' }, { name: 'Lê B', code: 'MH0002' }];
    expect(formatCoMembersDisplay({ coMembers, coImplementer: 'Cũ' })).toBe('Nguyễn Văn A · MH0001, Lê B · MH0002');
  });
  it('dùng chữ khi thiếu danh sách hoặc danh sách rỗng', () => {
    const coImplementer = ' Nguyễn Văn A ';
    expect(formatCoMembersDisplay({ coImplementer })).toBe('Nguyễn Văn A');
    expect(formatCoMembersDisplay({ coMembers: [], coImplementer })).toBe('Nguyễn Văn A');
  });
  it('hiện gạch ngang khi không có thông tin', () => {
    expect(formatCoMembersDisplay({})).toBe('—');
    expect(formatCoMembersDisplay({ coMembers: [], coImplementer: '  ' })).toBe('—');
  });
});

const core = [
  { projectId: 'p1', members: [{ code: 'MH0001', name: 'Nguyễn Văn Mẫu 01' }, { code: 'MH0002', name: 'Trần Thị Mẫu 02' }] },
  { projectId: 'p2', members: [{ code: 'MH0003', name: 'Lê Văn Mẫu 03' }] },
];
const codes = [
  { id: 'MH0001', uid: 'u1', source: 'admin' }, { id: 'MH0004', uid: 'u4', source: 'self', name: 'Phạm Mẫu 04' },
  { id: 'MH0005', uid: 'u5', source: 'self' }, { id: 'MH0009', uid: 'u9', source: 'admin' },
];
const idx = buildCoreTeamIndex(core as any, codes as any, ['mh0099', 'MH0098']);
const base = { index: idx, employeeCodes: idx.codeInfo, retired: idx.retired, ownCode: 'MH0009', existingCodes: [] as string[], projectId: 'p1' };

describe('usesCoMemberCodes', () => {
  it('từ kỳ 2027-01', () => {
    expect(CO_MEMBER_CODES_FROM).toBe('2027-01'); expect(MAX_CO_MEMBERS).toBe(2);
    expect(usesCoMemberCodes('2026-12')).toBe(false); expect(usesCoMemberCodes('2027-01')).toBe(true); expect(usesCoMemberCodes('2027-03')).toBe(true);
    expect(usesCoMemberCodes(undefined)).toBe(false);
  });
});

describe('lookupCoMember', () => {
  it('chuẩn hoá mã, lấy tên Core + Core đúng dự án', () => {
    const r = lookupCoMember(' mh.0002 ', base);
    expect(r).toEqual({ ok: true, member: { code: 'MH0002', name: 'Trần Thị Mẫu 02', hasAccount: false }, core: true });
  });
  it('Core nhưng dự án khác ⇒ core=false; có tài khoản', () => {
    const r: any = lookupCoMember('MH0001', { ...base, projectId: 'p2' });
    expect(r.ok).toBe(true); expect(r.core).toBe(false); expect(r.member.hasAccount).toBe(true);
  });
  it('tên từ employeeCodes khi ngoài Core; không tên ⇒ ""', () => {
    expect((lookupCoMember('MH0004', base) as any).member).toEqual({ code: 'MH0004', name: 'Phạm Mẫu 04', hasAccount: true });
    expect((lookupCoMember('MH0005', base) as any).member).toEqual({ code: 'MH0005', name: '', hasAccount: true });
  });
  it('lỗi', () => {
    expect(lookupCoMember('abc', base)).toMatchObject({ ok: false, error: 'format' });
    expect(lookupCoMember('MH0777', base)).toMatchObject({ ok: false, error: 'notFound' });
    expect(lookupCoMember('MH0009', base)).toMatchObject({ ok: false, error: 'self' });
    expect(lookupCoMember('MH0001', { ...base, existingCodes: ['MH0001'] })).toMatchObject({ ok: false, error: 'duplicate' });
    expect(lookupCoMember('MH0003', { ...base, existingCodes: ['MH0001', 'MH0002'] })).toMatchObject({ ok: false, error: 'full' });
  });
  it('nghỉ việc kiểm tra TRƯỚC không tìm thấy (mã nghỉ việc không nằm trong coreTeam)', () => {
    expect(lookupCoMember('MH0099', base)).toMatchObject({ ok: false, error: 'retired', code: 'MH0099' });
    expect(lookupCoMember('MH0098', base)).toMatchObject({ ok: false, error: 'retired' });
  });
  it('không có index/ctx rỗng không crash', () => {
    expect(lookupCoMember('MH0001', {})).toMatchObject({ ok: false, error: 'notFound' });
  });
});

describe('formatCoImplementer / sanitize', () => {
  it('Tên (Mã), không tên ⇒ Mã', () => {
    expect(formatCoImplementer([{ code: 'MH0001', name: 'Nguyễn Văn Mẫu 01' }, { code: 'MH0005', name: '' }])).toBe('Nguyễn Văn Mẫu 01 (MH0001), MH0005');
    expect(formatCoImplementer([])).toBe('');
  });
  it('sanitize: ≤2, bỏ trùng/sai, chỉ 3 trường', () => {
    const r = sanitizeCoMembers([{ code: 'mh0001', name: ' A ', hasAccount: 1, core: true, uid: 'x' }, { code: 'MH0001' }, { code: 'zz' }, { code: 'MH0002' }, { code: 'MH0003' }]);
    expect(r).toEqual([{ code: 'MH0001', name: 'A', hasAccount: true }, { code: 'MH0002', name: '', hasAccount: false }]);
  });
});

describe('groupCoreStatus', () => {
  it('chủ Core, người cùng ngoài ⇒ mixed', () => {
    const g = groupCoreStatus({ ownerCode: 'MH0001', projectId: 'p1', coMembers: [{ code: 'MH0004', name: 'X' }] }, idx);
    expect(g).toMatchObject({ anyCore: true, allCore: false, mixed: true, coreViaCoOnly: false });
    expect(g.members.map((m) => [m.code, m.isOwner, m.core])).toEqual([['MH0001', true, true], ['MH0004', false, false]]);
  });
  it('chủ ngoài, người cùng Core ⇒ coreViaCoOnly + mixed', () => {
    const g = groupCoreStatus({ ownerCode: 'MH0009', projectId: 'p1', coMembers: [{ code: 'MH0002' }] }, idx);
    expect(g).toMatchObject({ anyCore: true, mixed: true, coreViaCoOnly: true });
  });
  it('toàn Core / toàn ngoài', () => {
    expect(groupCoreStatus({ ownerCode: 'MH0001', projectId: 'p1', coMembers: [{ code: 'MH0002' }] }, idx)).toMatchObject({ allCore: true, mixed: false });
    expect(groupCoreStatus({ ownerCode: 'MH0009', projectId: 'p1', coMembers: [{ code: 'MH0004' }] }, idx)).toMatchObject({ anyCore: false, mixed: false, allCore: false });
  });
  it('chủ chưa có Mã NV ⇒ core=null, không tính vào mixed', () => {
    const g = groupCoreStatus({ ownerCode: '', projectId: 'p1', coMembers: [{ code: 'MH0002' }] }, idx);
    expect(g.members[0].core).toBeNull(); expect(g).toMatchObject({ anyCore: true, mixed: false, coreViaCoOnly: true });
  });
});

describe('isLineCoreGroup / lineCoreStatus', () => {
  const line = (o: any) => ({ period: '2027-01', ownerUid: 'u9', projectId: 'p1', ...o });
  it('kỳ mới có coMembers ⇒ theo nhóm', () => {
    expect(isLineCoreGroup(line({ coMembers: [{ code: 'MH0002' }] }), 'MH0009', idx)).toBe(true);
    expect(isLineCoreGroup(line({ coMembers: [{ code: 'MH0004' }] }), 'MH0009', idx)).toBe(false);
  });
  it('kỳ cũ giữ logic cũ (bỏ qua coMembers)', () => {
    expect(isLineCoreGroup(line({ period: '2026-12', coMembers: [{ code: 'MH0002' }] }), 'MH0009', idx)).toBe(false);
    expect(isLineCoreGroup(line({ period: '2026-12' }), 'MH0001', idx)).toBe(true);
  });
  it('kỳ mới không coMembers ⇒ theo người đăng ký', () => {
    expect(isLineCoreGroup(line({ coMembers: [] }), 'MH0001', idx)).toBe(true);
    expect(isLineCoreGroup(line({}), 'MH0009', idx)).toBe(false);
  });
  it('lineCoreStatus: giữ cờ như coreStatusOf cho dòng cũ, nhóm Core nhờ người cùng', () => {
    expect(lineCoreStatus(idx, line({ ownerUid: 'u1' }))).toMatchObject({ status: 'core', code: 'MH0001' });
    expect(lineCoreStatus(idx, line({ coMembers: [{ code: 'MH0002' }] }))).toMatchObject({ status: 'core', selfDeclared: false });
    expect(lineCoreStatus(idx, line({ coMembers: [{ code: 'MH0004' }] })).status).toBe('outside');
    expect(lineCoreStatus(idx, line({ ownerUid: 'u1', projectId: 'p2', coMembers: [{ code: 'MH0003' }] })).status).toBe('core');
    expect(lineCoreStatus(null, line({ coMembers: [{ code: 'MH0002' }] })).status).toBe('outside');
  });
  it('lineGroup null khi dòng không dùng nhóm', () => {
    expect(lineGroup(idx, line({ period: '2026-12', coMembers: [{ code: 'MH0002' }] }))).toBeNull();
    expect(lineGroup(idx, line({ ownerUid: 'u1', coMembers: [{ code: 'MH0004' }] }))?.mixed).toBe(true);
  });
});
