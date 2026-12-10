/**
 * MC-16c: sinh 2 file Excel mẫu «Báo cáo Nghiệm thu» bằng ĐÚNG code lib (dữ liệu GIẢ).
 * Chạy: npx tsx scripts/gen-nt-report-kyc-sample.mts <thư-mục-đầu-ra>
 */
import * as XLSX from 'xlsx';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { NT_KYC_EXCEL_HEADERS, canExportNtKyc, forceTextCols, prepareKycExport } from '../lib/vnext/ntKycExcel';
import { ntReportExcelRows } from '../lib/vnext/ntReportExcel';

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
async function build(role: string, file: string) {
  const withKyc = canExportNtKyc({ role, can: () => true });
  const kyc = withKyc ? (await prepareKycExport({ rows: recs, users, nsLines: [], haveNsPeriods: [], getKyc, getNsLines: async () => nsLines })).ctx : null;
  const data = ntReportExcelRows(recs, { team: (r: any) => r.teamCode, project: (r: any) => r.projectName, code: (r: any) => r.id }, kyc);
  const ws = XLSX.utils.json_to_sheet(data);
  if (kyc) forceTextCols(XLSX, ws, NT_KYC_EXCEL_HEADERS);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Báo cáo Nghiệm thu');
  XLSX.writeFile(wb, join(outDir, file));
  console.log(file, Object.keys(data[0]).length, 'cột');
}
await build('admin', 'nt-report-admin.xlsx');
await build('gd_khoi', 'nt-report-nguoi-thuong.xlsx');
