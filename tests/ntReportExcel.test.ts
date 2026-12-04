import { describe, it, expect } from 'vitest';
import { ntReportExcelRows } from '../lib/vnext/ntReportExcel';
import { buildReport, cpl } from '../lib/vnext/ntReport';
import { ntMktExcelMoneyCols, NT_MKT_EXCEL_MONEY_HEADERS } from '../lib/vnext/ntMktExcelCols';
import { getRowComputed, getSortValue } from '../src/components/acceptance/acceptanceUtils';
import { invoiceTotal } from '../lib/vnext/ntInvoice';

const f = { team: (r: any) => r.teamName || '', project: (r: any) => r.projectName || '', code: (r: any) => String(r.id).slice(-6) };
const base = { status: 'Đã nghiệm thu', month: '2026-11', teamId: 't1', projectId: 'p1', projectName: 'DA1', implementerName: 'A' };
const personal = { ...base, id: 'r1', caNhanFb: 1_000_000, caNhanNopTien: 38 };
const digital = { ...base, id: 'r2', digitalFb: 2_000_000, caNhanNopTien: 10 };
const supp = { ...base, id: 'r3', digitalFb: 500_000, caNhanNopTien: 4, supplementFor: '2026-10', supplementStatus: 'approved', supplementIn: '2026-11' };
const legacy = { ...base, id: 'r4', month: '2026-10', caNhanFb: 300_000, caNhanNopTien: '12' };
const zero = { ...base, id: 'r5', caNhanFb: 100_000, caNhanNopTien: 0 };

const inv = { ...base, id: 'r6', caNhanFb: 100_000, hoaDonFb: 700_000, hoaDonTien: 0, caNhanNopTien: 5 };

describe('ntReportExcelRows', () => {
  it('cột đúng thứ tự', () => {
    const cols = Object.keys(ntReportExcelRows([personal], f)[0]);
    const n = NT_MKT_EXCEL_MONEY_HEADERS.length;
    expect(cols.slice(0, 5)).toEqual(['THÁNG', 'MÃ', 'PHÒNG', 'NGƯỜI PHỤ TRÁCH', 'DỰ ÁN']);
    expect(cols.slice(5, 5 + n)).toEqual(NT_MKT_EXCEL_MONEY_HEADERS);
    expect(cols.slice(5 + n, 9 + n)).toEqual(['LEAD', 'GIÁ/LEAD', 'NGOÀI ĐK NS', 'LÝ DO NGOÀI ĐK NS']);
  });
  it('ntMktExcelMoneyCols cùng key/thứ tự header', () => {
    expect(Object.keys(ntMktExcelMoneyCols(getRowComputed(inv)))).toEqual(NT_MKT_EXCEL_MONEY_HEADERS);
  });
  it('bản chỉ cá nhân', () => {
    const r = ntReportExcelRows([personal], f)[0];
    expect(r['CÁ NHÂN - FB']).toBe(1_000_000); expect(r['DIGITAL - FB (Chưa VAT)']).toBe(0);
    expect(r['VAT']).toBe(0); expect(r['LEAD']).toBe(38);
    expect(r['TỔNG CHƯA VAT']).toBe(buildReport([personal], {}, []).total.cost);
    expect(r['TỔNG CỘNG']).toBe(r['TỔNG CHƯA VAT']);
    expect(r['GIÁ/LEAD']).toBe(Math.round((r['TỔNG CHƯA VAT'] as number) / 38));
  });
  it('digitalFb có VAT', () => {
    const r = ntReportExcelRows([digital], f)[0];
    expect(r['DIGITAL - FB (Chưa VAT)']).toBe(2_000_000);
    expect(r['VAT']).not.toBe(0);
    expect(r['TỔNG CỘNG']).toBe((r['TỔNG CHƯA VAT'] as number) + (r['VAT'] as number));
  });
  it('hoaDonFb: tiền trên HĐ, kênh, nợ', () => {
    const r = ntReportExcelRows([inv], f)[0];
    const g = getRowComputed(inv).grandTotal;
    expect(r['TIỀN TRÊN HÓA ĐƠN']).toBe(700_000); expect(r['HĐ - FACEBOOK']).toBe(700_000);
    expect(r['TIỀN HÓA ĐƠN NỢ']).toBe(invoiceTotal(inv) - g);
  });
  it('bổ sung đã duyệt + legacy lead chuỗi', () => {
    const rows = ntReportExcelRows([supp, legacy], f);
    expect(rows[0]['LEAD']).toBe(4); expect(rows[1]['LEAD']).toBe(12);
    expect(rows[2]['LEAD']).toBe(16);
    expect(rows[2]['CÁ NHÂN - FB']).toBe(300_000);
    expect(rows[2]['TIỀN TRÊN HÓA ĐƠN']).toBe(0);
  });
  it('lead 0 → GIÁ/LEAD rỗng', () => {
    expect(ntReportExcelRows([zero], f)[0]['GIÁ/LEAD']).toBe('');
  });
  it('dòng TỔNG khớp buildReport', () => {
    const recs = [personal, digital, supp, legacy, zero, inv];
    const rep = buildReport(recs, {}, []);
    const rows = ntReportExcelRows(rep.records, f);
    const t = rows[rows.length - 1];
    expect(t['THÁNG']).toBe(`TỔNG (${rep.records.length} bản ghi)`);
    expect(t['TỔNG CHƯA VAT']).toBe(rep.total.cost); expect(t['VAT']).toBe(rep.total.vat);
    expect(t['TỔNG CỘNG']).toBe(rep.total.withVat); expect(t['LEAD']).toBe(rep.total.leads);
    expect(t['GIÁ/LEAD']).toBe(cpl(rep.total.cost, rep.total.leads) ?? '');
    const sumFb = rows.slice(0, -1).reduce((s, r) => s + (r['CÁ NHÂN - FB'] as number), 0);
    expect(t['CÁ NHÂN - FB']).toBe(sumFb);
    expect(t['TIỀN TRÊN HÓA ĐƠN']).toBe(700_000);
  });
  it('MC-14: CÁ NHÂN - KHÁC ngay sau UCALL, 37 cột tiền', () => {
    expect(NT_MKT_EXCEL_MONEY_HEADERS.length).toBe(37);
    const i = NT_MKT_EXCEL_MONEY_HEADERS.indexOf('CÁ NHÂN - UCALL');
    expect(NT_MKT_EXCEL_MONEY_HEADERS[i + 1]).toBe('CÁ NHÂN - KHÁC');
    const k = { ...base, id: 'r7', caNhanFb: 300_000, caNhanKhac: 700_000 };
    const r = ntReportExcelRows([k], f)[0];
    expect(r['CÁ NHÂN - KHÁC']).toBe(700_000);
    const cols = Object.keys(r);
    expect(cols[cols.indexOf('CÁ NHÂN - UCALL') + 1]).toBe('CÁ NHÂN - KHÁC');
  });
  it('MC-14: Σ 8 cột cá nhân = CÁ NHÂN - TỔNG và tổng gồm Khác', () => {
    const k = { ...base, id: 'r7', caNhanFb: 300_000, caNhanDangTin: 1, caNhanZalo: 2, caNhanGoogle: 3, caNhanTiktok: 4, caNhanNativeAds: 5, caNhanUCall: 6, caNhanKhac: 700_000 };
    const r = ntReportExcelRows([k], f)[0];
    const sum = ['FB', 'ĐĂNG TIN', 'ZALO', 'GOOGLE', 'TIKTOK', 'NATIVE ADS', 'UCALL', 'KHÁC'].reduce((s, n) => s + (r['CÁ NHÂN - ' + n] as number), 0);
    expect(sum).toBe(r['CÁ NHÂN - TỔNG']); expect(sum).toBe(1_000_021);
    expect(r['TỔNG CHƯA VAT']).toBe(1_000_021); expect(r['TỔNG CỘNG']).toBe(1_000_021);
  });
  it('MC-14: bản trước T11 → CÁ NHÂN - KHÁC = 0 (cột vẫn có)', () => {
    const r = ntReportExcelRows([personal], f)[0];
    expect('CÁ NHÂN - KHÁC' in r).toBe(true); expect(r['CÁ NHÂN - KHÁC']).toBe(0);
  });
  it('MC-14: dòng TỔNG cộng cột KHÁC và khớp buildReport', () => {
    const a = { ...base, id: 'r7', caNhanFb: 300_000, caNhanKhac: 700_000, caNhanNopTien: 3 };
    const b = { ...base, id: 'r8', caNhanKhac: 200_000, caNhanNopTien: 2 };
    const rep = buildReport([a, b, personal], {}, []);
    const rows = ntReportExcelRows(rep.records, f);
    const t = rows[rows.length - 1];
    expect(t['CÁ NHÂN - KHÁC']).toBe(900_000);
    expect(t['TỔNG CHƯA VAT']).toBe(rep.total.cost); expect(t['VAT']).toBe(rep.total.vat);
    expect(t['TỔNG CỘNG']).toBe(rep.total.withVat); expect(t['LEAD']).toBe(rep.total.leads);
  });
  it('MC-14: getSortValue caNhanKhac / hoaDonFb với giá trị công thức', () => {
    expect(getSortValue({ ...base, caNhanKhac: '500000 + 200000' }, 'caNhanKhac')).toBe(700_000);
    expect(getSortValue({ ...base, hoaDonFb: '400000+300000' }, 'hoaDonFb')).toBe(700_000);
  });
});
