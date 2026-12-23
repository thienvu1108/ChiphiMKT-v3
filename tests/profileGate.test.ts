import { describe, it, expect } from 'vitest';
import { profileGateNeeds, profileGateTitle, planProfileGateBatches, buildEmployeeCodeWrites } from '../lib/vnext/profileGate';

const noCode = { uid: 'u1', role: 'user', fullName: 'A' };
const hasCode = { uid: 'u1', role: 'user', fullName: 'A', employeeCode: 'MH1234' };
const req = { uid: 'u1', by: 'admin' };

describe('profileGateNeeds', () => {
  it('chỉ yêu cầu SĐT sau khi tải xong, kể cả BO', () => {
    const base = { profile: { ...hasCode, vnOnboarding: { dept: 'bo' } }, nameReq: null };
    expect(profileGateNeeds(base).any).toBe(false);
    expect(profileGateNeeds({ ...base, phone: '' })).toMatchObject({ needPhone: true, any: true });
    expect(profileGateNeeds({ ...base, phone: '0912345678' }).any).toBe(false);
  });
  it('4 tổ hợp', () => {
    expect(profileGateNeeds({ nameReq: null, profile: hasCode })).toEqual({ needName: false, needCode: false, any: false });
    expect(profileGateNeeds({ nameReq: req, profile: hasCode })).toEqual({ needName: true, needCode: false, any: true });
    expect(profileGateNeeds({ nameReq: null, profile: noCode })).toEqual({ needName: false, needCode: true, any: true });
    expect(profileGateNeeds({ nameReq: req, profile: noCode })).toEqual({ needName: true, needCode: true, any: true });
  });
  it('đang tải (undefined) không tính là cần tên', () => {
    expect(profileGateNeeds({ nameReq: undefined, profile: hasCode }).needName).toBe(false);
  });
  it('miễn trừ mã nhưng vẫn đổi tên theo cờ', () => {
    for (const opts of [{ isAppOwner: true }, { isBanLeader: true }, { isBanDeputy: true }, { vnGate: true }]) {
      expect(profileGateNeeds({ nameReq: req, profile: noCode, opts })).toEqual({ needName: true, needCode: false, any: true });
    }
    expect(profileGateNeeds({ nameReq: null, profile: { ...noCode, role: 'admin' } }).needCode).toBe(false);
    expect(profileGateNeeds({ nameReq: null, profile: { ...noCode, linkedToUid: 'x' } }).needCode).toBe(false);
  });
  it('mã sai định dạng vẫn coi là thiếu', () => {
    expect(profileGateNeeds({ nameReq: null, profile: { ...noCode, employeeCode: 'abc' } }).needCode).toBe(true);
  });
});

describe('profileGateTitle / planProfileGateBatches', () => {
  it('tiêu đề', () => {
    expect(profileGateTitle({ needName: true, needCode: false })).toBe('Cập nhật họ tên hiển thị');
    expect(profileGateTitle({ needName: false, needCode: true })).toBe('Cập nhật Mã nhân viên');
    expect(profileGateTitle({ needName: true, needCode: true })).toBe('Cập nhật thông tin tài khoản');
  });
  it('thứ tự batch: tên trước, mã sau (rules hasOnly riêng)', () => {
    expect(planProfileGateBatches({ needName: true, needCode: true })).toEqual(['name', 'code']);
    expect(planProfileGateBatches({ needName: true, needCode: false })).toEqual(['name']);
    expect(planProfileGateBatches({ needName: false, needCode: true })).toEqual(['code']);
    expect(planProfileGateBatches({ needName: false, needCode: false })).toEqual([]);
  });
});

describe('buildEmployeeCodeWrites', () => {
  it('payload mã: create-only + patch users chỉ 4 khoá', () => {
    const w = buildEmployeeCodeWrites('u1', ' mh.1234 ', '2026-01-01T00:00:00.000Z');
    expect(w.code).toBe('MH1234');
    expect(w.codeRef).toEqual({ collection: 'employeeCodes', id: 'MH1234' });
    expect(w.codeDoc).toEqual({ uid: 'u1', source: 'self', at: '2026-01-01T00:00:00.000Z', by: 'u1' });
    expect(Object.keys(w.userPatch).sort()).toEqual(['employeeCode', 'employeeCodeAt', 'employeeCodeSource', 'updatedAt']);
  });
});
