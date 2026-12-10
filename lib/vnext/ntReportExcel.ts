/** MC-13/13b: dòng Excel «Báo cáo Nghiệm thu» — cột chi phí như «Nghiệm thu MKT», LEAD, GIÁ/LEAD, dòng TỔNG (khớp KPI buildReport). */
import { recordCostBeforeVat, isNoBudgetRec, cpl, num } from './ntReport.js';
import { ntReportMonth, ntSuppExcelCols } from './ntSuppFilter.js';
import { ntMktExcelMoneyCols } from './ntMktExcelCols.js';
import { kycCellsFor, withKycCols, EMPTY_KYC_CELLS, type KycExportCtx } from './ntKycExcel.js';
import { getRowComputed } from '../../src/components/acceptance/acceptanceUtils.js';

export function ntReportExcelRows(
  records: any[],
  f: { team: (r: any) => string; project: (r: any) => string; code: (r: any) => string },
  kyc?: KycExportCtx | null,
): Record<string, string | number>[] {
  const list = records || [];
  const sums: Record<string, number> = {};
  let tCost = 0, tLead = 0;
  const rows: Record<string, string | number>[] = list.map((r) => {
    const money = ntMktExcelMoneyCols(getRowComputed(r));
    for (const [k, v] of Object.entries(money)) sums[k] = (sums[k] || 0) + (Number(v) || 0);
    const cost = recordCostBeforeVat(r), lead = num(r.caNhanNopTien);
    tCost += cost; tLead += lead;
    const p = cpl(cost, lead);
    const row = {
      'THÁNG': ntReportMonth(r) || '', 'MÃ': f.code(r), 'PHÒNG': f.team(r), 'NGƯỜI PHỤ TRÁCH': r.implementerName || '',
      'DỰ ÁN': f.project(r), ...money,
      'LEAD': lead, 'GIÁ/LEAD': p == null ? '' : p,
      'NGOÀI ĐK NS': isNoBudgetRec(r) ? 'Có' : '—', 'LÝ DO NGOÀI ĐK NS': isNoBudgetRec(r) ? String(r.ntNoBudgetReason || '') : '',
      ...ntSuppExcelCols(r),
    };
    return kyc ? (withKycCols(row, kycCellsFor(r, kyc)) as Record<string, string | number>) : row;
  });
  const p = cpl(tCost, tLead);
  const total: Record<string, string | number> = {
    'THÁNG': `TỔNG (${list.length} bản ghi)`, 'MÃ': '', 'PHÒNG': '', 'NGƯỜI PHỤ TRÁCH': '', 'DỰ ÁN': '',
    ...ntMktExcelMoneyCols(getRowComputed({})),
  };
  for (const k of Object.keys(total)) if (k in sums || typeof total[k] === 'number') total[k] = sums[k] || 0;
  Object.assign(total, {
    'LEAD': tLead, 'GIÁ/LEAD': p == null ? '' : p,
    'NGOÀI ĐK NS': '', 'LÝ DO NGOÀI ĐK NS': '', 'LOẠI': '', 'BỔ SUNG CHO KỲ': '', 'KỲ NỘP': '', 'NGÀY DUYỆT BS': '',
  });
  return rows.concat(kyc ? (withKycCols(total, EMPTY_KYC_CELLS) as Record<string, string | number>) : total);
}
