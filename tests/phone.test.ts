import { describe, expect, it } from 'vitest';
import { normalizeVnPhone, isValidVnPhone, validateVnPhone, formatVnPhone } from '../lib/vnext/phone';

describe('SĐT Việt Nam', () => {
  it.each(['0912 345 678', '(+84) 912-345.678', '84912345678', '912345678', 912345678])('chuẩn hóa %s', raw => {
    expect(normalizeVnPhone(raw)).toBe('0912345678');
    expect(formatVnPhone(raw)).toBe('0912 345 678');
    expect(validateVnPhone(raw)).toBeNull();
  });
  it.each(['', null, '0123456789', '091234567', '0912a345678', '09123456789', '+12025550123'])('loại %s', raw => {
    expect(isValidVnPhone(raw)).toBe(false);
    expect(validateVnPhone(raw)).toContain('điện thoại');
  });
  it.each([3, 5, 7, 8, 9])('chấp nhận đầu 0%i', n => {
    expect(isValidVnPhone('0' + n + '12345678')).toBe(true);
  });
});
