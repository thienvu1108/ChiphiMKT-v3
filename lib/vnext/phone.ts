export function normalizeVnPhone(raw: unknown): string {
  const phone = String(raw ?? '').replace(/[\s.()\-]/g, '');
  if (phone.startsWith('+84')) return '0' + phone.slice(3);
  if (/^84\d{9}$/.test(phone)) return '0' + phone.slice(2);
  return /^[1-9]\d{8}$/.test(phone) ? '0' + phone : phone;
}

export const isValidVnPhone = (raw: unknown) => /^0[35789]\d{8}$/.test(normalizeVnPhone(raw));

export function validateVnPhone(raw: unknown) {
  return isValidVnPhone(raw) ? null : 'Nhập số điện thoại di động Việt Nam hợp lệ gồm 10 chữ số';
}

export function formatVnPhone(raw: unknown) {
  const phone = normalizeVnPhone(raw);
  return isValidVnPhone(raw) ? phone.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3') : phone;
}
