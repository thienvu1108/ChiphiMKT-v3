import { describe, it, expect } from 'vitest';
import { ntReportExcelRows } from '../lib/vnext/ntReportExcel';
import { buildReport, cpl } from '../lib/vnext/ntReport';

const f = { team: (r: any) => r.teamName || '', project: (r: any) => r.projectName || '', code: (r: any) => String(r.id).slice(-6) };
const base = { status: 'Đã nghiệm thu', month: '2026-11', teamId: 't1', projectId: 'p1', projectName: 'DA1', implementerName: 'A' };
const personal = { ...base, id: 'r1', caNhanFb: 1_000_000, caNhanNopTien: 38 };
const digital = { ...base, id: 'r2', digitalFb: 2_000_000, caNhanNopTien: 10 };
const supp = { ...base, id: 'r3', digitalFb: 500_000, caNhanNopTien: 4, supplementFor: '2026-10', supplementStatus: 'approved', supplementIn: '2026-11' };
const legacy = { ...base, id: 'r4', month: '2026-10', caNhanFb: 300_000, caNhanNopTien: '12' };
const zero = { ...base, id: 'r5', caNhanFb: 100_000, caNhanNopTien: 0 };

describe('ntReportExcelRows', () => {
  it('cột đúng thứ tự', () => {
    const cols = Object.keys(ntReportExcelRows([personal], f)[0]);
    expect(cols.slice(0, 12)).toEqual(['THÁNG', 'MÃ', 'PHÒNG', 'NGƯỜI PHỤ TRÁCH', 'DỰ ÁN', 'CHI PHÍ (TRƯỚC VAT)', 'VAT', 'TỔNG SAU VAT', 'LEAD', 'GIÁ/LEAD', 'NGOÀI ĐK NS', 'LÝ DO NGOÀI ĐK NS']);
  });
  it('bản ghi chỉ cá nhân: VAT 0, LEAD 38', () => {
    const r = ntReportExcelRows([personal], f)[0];
    expect(r['VAT']).toBe(0); expect(r['LEAD']).toBe(38);
    expect(r['GIÁ/LEAD']).toBe(Math.round((r['CHI PHÍ (TRƯỚC VAT)'] as number) / 38));
  });
  it('digitalFb có VAT', () => {
    const r = ntReportExcelRows([digital], f)[0];
    expect(r['VAT']).not.toBe(0);
    expect(r['TỔNG SAU VAT']).toBe((r['CHI PHÍ (TRƯỚC VAT)'] as number) + (r['VAT'] as number));
  });
  it('bổ sung đã duyệt + legacy lead chuỗi', () => {
    const rows = ntReportExcelRows([supp, legacy], f);
    expect(rows[0]['LEAD']).toBe(4); expect(rows[1]['LEAD']).toBe(12);
    expect(rows[2]['LEAD']).toBe(16);
  });
  it('lead 0 → GIÁ/LEAD rỗng', () => {
    expect(ntReportExcelRows([zero], f)[0]['GIÁ/LEAD']).toBe('');
  });
  it('dòng TỔNG khớp buildReport', () => {
    const recs = [personal, digital, supp, legacy, zero];
    const rep = buildReport(recs, {}, []);
    const rows = ntReportExcelRows(rep.records, f);
    const t = rows[rows.length - 1];
    expect(t['THÁNG']).toBe(`TỔNG (${rep.records.length} bản ghi)`);
    expect(t['CHI PHÍ (TRƯỚC VAT)']).toBe(rep.total.cost); expect(t['VAT']).toBe(rep.total.vat);
    expect(t['TỔNG SAU VAT']).toBe(rep.total.withVat); expect(t['LEAD']).toBe(rep.total.leads);
    expect(t['GIÁ/LEAD']).toBe(cpl(rep.total.cost, rep.total.leads) ?? '');
  });
});
