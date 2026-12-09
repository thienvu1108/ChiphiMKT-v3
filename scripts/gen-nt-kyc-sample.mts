/**
 * MC-16: sinh 2 file Excel mẫu «Nghiệm thu MKT» bằng ĐÚNG code lib (dữ liệu GIẢ).
 * Chạy: npx tsx scripts/gen-nt-kyc-sample.mts <thư-mục-đầu-ra>
 */
import * as XLSX from 'xlsx';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { getRowComputed } from '../src/components/acceptance/acceptanceUtils';
import { ntMktExcelMoneyCols } from '../lib/vnext/ntMktExcelCols';
import { ntSuppExcelCols } from '../lib/vnext/ntSuppFilter';
import { EMPTY_KYC_CELLS, buildNtMktWorksheet, canExportNtKyc, kycCellsFor, prepareKycExport, withKycCols } from '../lib/vnext/ntKycExcel';

const outDir = process.argv[2] || 'samples';
mkdirSync(outDir, { recursive: true });

const users = [
  { uid: 'fake-u1' }, { uid: 'fake-u2' }, { uid: 'fake-u3' }, { uid: 'fake-u4-new', migratedFromUid: 'fake-u4' }, { uid: 'fake-u5' }, { uid: 'fake-u6' },
];
const kycDb: Record<string, any> = {
  'fake-u1': { cccd: '001099000001', accounts: [
    { id: 'a1', bankName: 'Vietcombank', bankAccount: '0000123456', accountHolder: 'NGUYEN VAN MAU' },
    { id: 'a2', bankName: 'Techcombank', bankAccount: '0000987654', accountHolder: 'NGUYEN VAN MAU' }], defaultAccountId: 'a1' },
  'fake-u2': { cccd: '001099000002', accounts: [
    { id: 'a1', bankName: 'BIDV', bankAccount: '0000222222', accountHolder: 'TRAN THI MAU' },
    { id: 'a2', bankName: 'ACB', bankAccount: '0000333333', accountHolder: 'TRAN THI MAU' }], defaultAccountId: 'a2' },
  'fake-u3': { cccd: '001099000003', bankAccount: '0000444444', bankName: 'MB Bank', accountHolder: 'LE VAN CU' },
  // fake-u4: không có userKyc; fake-u6: lỗi đọc
};
const getKyc = async (id: string) => {
  if (id === 'fake-u6') throw new Error('permission-denied');
  return kycDb[id] ? { uid: id, ...kycDb[id] } : null;
};
const nsLines = [
  { id: 'n1', ownerUid: 'fake-u1', projectId: 'p1', period: '2026-11', teamId: 't1', kind: 'user', payAccount: { id: 'a2', bankName: 'Techcombank', tail: '7654' } },
  { id: 'n2', ownerUid: 'fake-u2', projectId: 'p1', period: '2026-11', teamId: 't1', kind: 'user' },
];
const mkRec = (id: string, uid: string, name: string, o: any = {}) => ({ id, month: '2026-11', projectId: 'p1', projectName: 'Dự án Mẫu A', teamId: 't1', teamCode: 'E01.1',
  gdkdName: 'Giám Đốc Mẫu', implementerUid: uid, implementerName: name, digitalFb: '5.000.000', digitalZalo: '2.000.000', cnFb: '1.500.000', status: 'Đã nghiệm thu', ...o });
const recs = [
  mkRec('r1', 'fake-u1', 'Nguyễn Văn Mẫu'),
  mkRec('r2', 'fake-u2', 'Trần Thị Mẫu', { digitalFb: '7.500.000' }),
  mkRec('r3', 'fake-u3', 'Lê Văn Cũ', { digitalFb: '3.000.000' }),
  mkRec('r4', 'fake-u4', 'Phạm Thiếu KYC', { digitalFb: '4.000.000' }),
  mkRec('r5', '', 'Tự Nhập Mẫu', { implementerManual: true, digitalFb: '1.000.000' }),
  mkRec('r6', 'fake-u6', 'Hoàng Lỗi Đọc', { digitalFb: '2.500.000' }),
];
const baseRow = (a: any) => {
  const comp = getRowComputed(a);
  return {
    'THÁNG': a.month, 'BỔ SUNG': '', 'NGOÀI ĐK NS': '—', 'LÝ DO NGOÀI ĐK NS': '', 'KHỐI': 'Khối Mẫu', 'MÃ TEAM': a.teamCode, 'GĐKD': a.gdkdName,
    'NGƯỜI PHỤ TRÁCH': a.implementerName, 'DỰ ÁN': a.projectName, ...ntMktExcelMoneyCols(comp),
    'SỐ LEAD': comp.cnNopTien, 'TRẠNG THÁI': a.status, 'GHI CHÚ': '', ...ntSuppExcelCols(a),
  };
};

async function build(role: string, file: string) {
  const withKyc = canExportNtKyc({ role, can: () => true });
  const ctx = withKyc ? (await prepareKycExport({ rows: recs, users, nsLines: [], haveNsPeriods: [], getKyc, getNsLines: async () => nsLines })).ctx : null;
  const data: any[] = recs.map((a) => { const b = baseRow(a); return ctx ? withKycCols(b, kycCellsFor(a, ctx)) : b; });
  const sum: any = { 'THÁNG': `TỔNG (${recs.length} bản ghi)` };
  for (const r of data) for (const [k, v] of Object.entries(r)) if (typeof v === 'number') sum[k] = (sum[k] || 0) + v;
  data.push(withKyc ? withKycCols(sum, EMPTY_KYC_CELLS) : sum);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildNtMktWorksheet(XLSX, data), 'Nghiệm thu MKT');
  XLSX.writeFile(wb, join(outDir, file));
  console.log(file, Object.keys(data[0]).length, 'cột');
}
await build('admin', 'nt-mkt-admin.xlsx');
await build('gd_khoi', 'nt-mkt-nguoi-thuong.xlsx');
