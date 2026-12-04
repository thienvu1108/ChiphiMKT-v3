/** Cột tiền Excel «Nghiệm thu MKT» — dùng chung cho Báo cáo nghiệm thu. */
import { HOA_DON_CHANNEL_FIELDS, INVOICE_CHANNEL_LABELS } from './ntInvoice.js';

const INVOICE_HEADERS = HOA_DON_CHANNEL_FIELDS.map((f) => `HĐ - ${INVOICE_CHANNEL_LABELS[f].toLocaleUpperCase('vi-VN')}`);

export const NT_MKT_EXCEL_MONEY_HEADERS: string[] = [
  'DIGITAL - FB (Chưa VAT)', 'DIGITAL - ZALO (Chưa VAT)', 'DIGITAL - TIKTOK (Chưa VAT)', 'DIGITAL - KHÁC (Chưa VAT)',
  'DIGITAL - TỔNG (Chưa VAT)', 'DIGITAL CHẠY (SAU VAT)',
  'VISA - FB (Chưa VAT)', 'VISA - ZALO (Chưa VAT)', 'VISA - TIKTOK (Chưa VAT)', 'VISA - ĐĂNG TIN (Chưa VAT)',
  'VISA - TỔNG (Chưa VAT)', 'THẺ VISA CÔNG TY (SAU VAT)',
  'ĐĂNG TIN CÔNG TY (Chưa VAT)', 'ĐĂNG TIN CÔNG TY (SAU VAT 8%)',
  'CÁ NHÂN - FB', 'CÁ NHÂN - ĐĂNG TIN', 'CÁ NHÂN - ZALO', 'CÁ NHÂN - GOOGLE', 'CÁ NHÂN - TIKTOK', 'CÁ NHÂN - NATIVE ADS', 'CÁ NHÂN - UCALL', 'CÁ NHÂN - KHÁC',
  'TIỀN TRÊN HÓA ĐƠN', ...INVOICE_HEADERS,
  'TIỀN HÓA ĐƠN NỢ', 'CÁ NHÂN - TỔNG', 'CÁ NHÂN NẠP TIỀN QUA CÔNG TY',
  'TỔNG CHƯA VAT', 'VAT', 'TỔNG CỘNG',
];

export function ntMktExcelMoneyCols(comp: any): Record<string, number> {
  const pre = comp.dTotalChuaVat + comp.vTotalChuaVat + comp.dtCtyChuaVat + comp.cnTotal + comp.cnNapTienCty;
  return {
    'DIGITAL - FB (Chưa VAT)': comp.dFb,
    'DIGITAL - ZALO (Chưa VAT)': comp.dZalo,
    'DIGITAL - TIKTOK (Chưa VAT)': comp.dTiktok,
    'DIGITAL - KHÁC (Chưa VAT)': comp.dKhac,
    'DIGITAL - TỔNG (Chưa VAT)': comp.dTotalChuaVat,
    'DIGITAL CHẠY (SAU VAT)': comp.dTotalSauVat,
    'VISA - FB (Chưa VAT)': comp.vFb,
    'VISA - ZALO (Chưa VAT)': comp.vZalo,
    'VISA - TIKTOK (Chưa VAT)': comp.vTiktok,
    'VISA - ĐĂNG TIN (Chưa VAT)': comp.vDangTin,
    'VISA - TỔNG (Chưa VAT)': comp.vTotalChuaVat,
    'THẺ VISA CÔNG TY (SAU VAT)': comp.vTotalSauVat,
    'ĐĂNG TIN CÔNG TY (Chưa VAT)': comp.dtCtyChuaVat,
    'ĐĂNG TIN CÔNG TY (SAU VAT 8%)': comp.dtCtySauVat,
    'CÁ NHÂN - FB': comp.cnFb,
    'CÁ NHÂN - ĐĂNG TIN': comp.cnDangTin,
    'CÁ NHÂN - ZALO': comp.cnZalo,
    'CÁ NHÂN - GOOGLE': comp.cnGoogle,
    'CÁ NHÂN - TIKTOK': comp.cnTiktok,
    'CÁ NHÂN - NATIVE ADS': comp.cnNativeAds,
    'CÁ NHÂN - UCALL': comp.cnUCall,
    'CÁ NHÂN - KHÁC': comp.cnKhac,
    'TIỀN TRÊN HÓA ĐƠN': comp.hoaDonTien,
    ...Object.fromEntries(HOA_DON_CHANNEL_FIELDS.map((f, i) => [INVOICE_HEADERS[i], comp[f]])),
    'TIỀN HÓA ĐƠN NỢ': comp.hoaDonNo,
    'CÁ NHÂN - TỔNG': comp.cnTotal,
    'CÁ NHÂN NẠP TIỀN QUA CÔNG TY': comp.cnNapTienCty,
    'TỔNG CHƯA VAT': pre,
    'VAT': comp.grandTotal - pre,
    'TỔNG CỘNG': comp.grandTotal,
  };
}
