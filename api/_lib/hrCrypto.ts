import { createHmac } from 'node:crypto';

export const missingSecret = 'Máy chủ chưa cấu hình HR_CCCD_HMAC_SECRET';
export function hmacCccd(cccd: string) {
  const secret = process.env.HR_CCCD_HMAC_SECRET;
  if (!secret) throw new Error(missingSecret);
  return createHmac('sha256', secret).update(cccd).digest('hex');
}
