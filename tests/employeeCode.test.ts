import { describe, it, expect } from 'vitest';
import { normalizeEmployeeCode, validateEmployeeCode, needsEmployeeCode, resolveSyncCode, employeeCodeStatus } from '../lib/vnext/employeeCode';

describe('Mã nhân viên — chuẩn hoá / kiểm tra', () => {
  it('normalize', () => {
    expect(normalizeEmployeeCode('mh.1234 ')).toBe('MH1234');
    expect(normalizeEmployeeCode('MH12.34')).toBe('MH1234');
    expect(normalizeEmployeeCode(' mh 0042 ')).toBe('MH0042');
    expect(normalizeEmployeeCode('MH1234a')).toBe('MH1234A');
    expect(normalizeEmployeeCode(null)).toBe('');
  });
  it('validate', () => {
    expect(validateEmployeeCode('MH123')).toBe('');
    expect(validateEmployeeCode('mh.1234a')).toBe('');
    expect(validateEmployeeCode('MH12')).toMatch(/Mã nhân viên dạng MH/);
    expect(validateEmployeeCode('MH123456')).not.toBe('');
    expect(validateEmployeeCode('AB1234')).not.toBe('');
    expect(validateEmployeeCode('MH1234AB')).not.toBe('');
    expect(validateEmployeeCode('')).not.toBe('');
  });
});

describe('needsEmployeeCode (cùng miễn trừ với KycGate)', () => {
  const u = (o: any = {}) => ({ role: 'user', ...o });
  it('đã có mã hợp lệ → false', () => expect(needsEmployeeCode(u({ employeeCode: 'MH0001' }))).toBe(false));
  it('user thường chưa có mã → true; mã sai định dạng → true', () => {
    expect(needsEmployeeCode(u())).toBe(true);
    expect(needsEmployeeCode(u({ employeeCode: 'XX12' }))).toBe(true);
  });
  it('miễn trừ', () => {
    expect(needsEmployeeCode(null)).toBe(false);
    expect(needsEmployeeCode(u({ vnOnboarding: { dept: 'bo' } }))).toBe(false);
    expect(needsEmployeeCode(u({ linkedToUid: 'x' }))).toBe(false);
    expect(needsEmployeeCode(u({ mergedInto: 'x' }))).toBe(false);
    expect(needsEmployeeCode(u(), { isAppOwner: true })).toBe(false);
    expect(needsEmployeeCode(u(), { isBanLeader: true })).toBe(false);
    expect(needsEmployeeCode(u(), { isBanDeputy: true })).toBe(false);
    expect(needsEmployeeCode(u(), { vnGate: true })).toBe(false);
    for (const role of ['mod', 'admin', 'super_admin', 'truong_ban_kd', 'pho_ban_kd']) expect(needsEmployeeCode(u({ role }))).toBe(false);
    expect(needsEmployeeCode(u({ role: 'gdkd' }))).toBe(true);
  });
});

describe('resolveSyncCode / employeeCodeStatus', () => {
  it('set / same / conflict', () => {
    expect(resolveSyncCode({}, 'MH0001')).toEqual({ action: 'set' });
    expect(resolveSyncCode({ employeeCode: 'XX' }, 'MH0001')).toEqual({ action: 'set' });
    expect(resolveSyncCode({ employeeCode: 'MH0001' }, 'mh.0001')).toEqual({ action: 'same' });
    expect(resolveSyncCode({ employeeCode: 'MH0001' }, 'MH0002')).toEqual({ action: 'conflict' });
  });
  it('status', () => {
    expect(employeeCodeStatus({})).toBe('none');
    expect(employeeCodeStatus({ employeeCode: 'MH0001', employeeCodeSource: 'self' })).toBe('self');
    expect(employeeCodeStatus({ employeeCode: 'MH0001' })).toBe('self');
    expect(employeeCodeStatus({ employeeCode: 'MH0001', employeeCodeSource: 'admin' })).toBe('verified');
    expect(employeeCodeStatus({ employeeCode: 'MH0001', employeeCodeSource: 'cccd-sync' })).toBe('verified');
    expect(employeeCodeStatus({ employeeCode: 'MH0001', employeeCodeSource: 'admin', employeeCodeConflict: { syncCode: 'MH0002', at: 'x' } })).toBe('conflict');
  });
});
