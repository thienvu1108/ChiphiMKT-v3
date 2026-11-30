/** MC-13: dòng Excel «Báo cáo Nghiệm thu» — có LEAD, TỔNG SAU VAT, GIÁ/LEAD và dòng TỔNG (khớp KPI buildReport). */
import { recordCostBeforeVat, recordVat, isNoBudgetRec, cpl, num } from './ntReport.js';
import { ntReportMonth, ntSuppExcelCols } from './ntSuppFilter.js';

export function ntReportExcelRows(
  records: any[],
  f: { team: (r: any) => string; project: (r: any) => string; code: (r: any) => string },
): Record<string, string | number>[] {
  const list = records || [];
  let tCost = 0, tVat = 0, tLead = 0;
  const rows: Record<string, string | number>[] = list.map((r) => {
    const cost = recordCostBeforeVat(r), vat = recordVat(r), lead = num(r.caNhanNopTien);
    tCost += cost; tVat += vat; tLead += lead;
    const p = cpl(cost, lead);
    return {
      'THÁNG': ntReportMonth(r) || '', 'MÃ': f.code(r), 'PHÒNG': f.team(r), 'NGƯỜI PHỤ TRÁCH': r.implementerName || '',
      'DỰ ÁN': f.project(r), 'CHI PHÍ (TRƯỚC VAT)': cost, 'VAT': vat, 'TỔNG SAU VAT': cost + vat,
      'LEAD': lead, 'GIÁ/LEAD': p == null ? '' : p,
      'NGOÀI ĐK NS': isNoBudgetRec(r) ? 'Có' : '—', 'LÝ DO NGOÀI ĐK NS': isNoBudgetRec(r) ? String(r.ntNoBudgetReason || '') : '',
      ...ntSuppExcelCols(r),
    };
  });
  const p = cpl(tCost, tLead);
  rows.push({
    'THÁNG': `TỔNG (${list.length} bản ghi)`, 'MÃ': '', 'PHÒNG': '', 'NGƯỜI PHỤ TRÁCH': '', 'DỰ ÁN': '',
    'CHI PHÍ (TRƯỚC VAT)': tCost, 'VAT': tVat, 'TỔNG SAU VAT': tCost + tVat, 'LEAD': tLead, 'GIÁ/LEAD': p == null ? '' : p,
    'NGOÀI ĐK NS': '', 'LÝ DO NGOÀI ĐK NS': '', 'LOẠI': '', 'BỔ SUNG CHO KỲ': '', 'KỲ NỘP': '', 'NGÀY DUYỆT BS': '',
  });
  return rows;
}
