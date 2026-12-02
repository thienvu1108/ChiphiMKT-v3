import { parseCurrencyFormula } from './currencyFormula.js';

/** «Tiền trên hoá đơn» theo kênh (bố cục từ T11/2026). */
export const HOA_DON_CHANNEL_FIELDS = [
  'hoaDonFb', 'hoaDonZalo', 'hoaDonTiktok', 'hoaDonGoogle', 'hoaDonDangTin', 'hoaDonUCall', 'hoaDonNativeAds', 'hoaDonKhac',
] as const;

type InvoiceChannelField = (typeof HOA_DON_CHANNEL_FIELDS)[number];

export const INVOICE_CHANNEL_LABELS = {
  hoaDonFb: 'Facebook',
  hoaDonZalo: 'Zalo',
  hoaDonTiktok: 'TikTok',
  hoaDonGoogle: 'Google Ads',
  hoaDonDangTin: 'Đăng tin',
  hoaDonUCall: 'UCall',
  hoaDonNativeAds: 'Native Ads',
  hoaDonKhac: 'Khác',
} satisfies Record<InvoiceChannelField, string>;

type InvoiceRow = Partial<Record<InvoiceChannelField, unknown>> & {
  hoaDonTien?: unknown;
  hoaDonLines?: readonly { amount?: unknown }[] | null;
};

export function invoiceChannels(row: InvoiceRow): Record<InvoiceChannelField, number> {
  return Object.fromEntries(HOA_DON_CHANNEL_FIELDS.map(
    (field) => [field, parseCurrencyFormula(row[field]).total],
  )) as Record<InvoiceChannelField, number>;
}

export function hasInvoiceChannels(row: InvoiceRow): boolean {
  return HOA_DON_CHANNEL_FIELDS.some((field) => {
    const value = row[field];
    return value != null && value !== '' && value !== 0 && value !== '0';
  });
}

export function invoiceTotal(row: InvoiceRow): number {
  if (hasInvoiceChannels(row)) {
    return HOA_DON_CHANNEL_FIELDS.reduce((sum, field) => sum + parseCurrencyFormula(row[field]).total, 0);
  }
  const raw = row.hoaDonTien;
  const editingFormula = typeof raw === 'string' && /[+\n;(kKmM]/.test(raw);
  if (!editingFormula && Array.isArray(row.hoaDonLines) && row.hoaDonLines.length) {
    return row.hoaDonLines.reduce((sum, line) => sum + (Number(line?.amount) || 0), 0);
  }
  return parseCurrencyFormula(raw).total;
}

export function invoiceDebt(row: InvoiceRow, grandTotal: number): number {
  return invoiceTotal(row) - grandTotal;
}
