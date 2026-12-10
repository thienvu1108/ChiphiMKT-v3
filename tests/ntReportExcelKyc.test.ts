import { describe, it, expect } from 'vitest';
import { ntReportExcelRows } from '../lib/vnext/ntReportExcel';
import { prepareKycExport, NT_KYC_EXCEL_HEADERS, KYC_LABEL_MISSING, KYC_LABEL_NO_USER, KYC_LABEL_ERROR, canExportNtKyc } from '../lib/vnext/ntKycExcel';

const f = { team: () => 'T', project: (r: any) => r.projectName || '', code: (r: any) => String(r.id) };
const mk = (id: string, uid: string, o: any = {}) => ({ id, status: 'Đã nghiệm thu', month: '2026-11', teamId: 't1', projectId: 'p1', projectName: 'DA', implementerUid: uid, implementerName: 'N' + id, digitalFb: 1000, caNhanNopTien: 1, ...o });
const db: Record<string, any> = {
  u1: { cccd: '001099000001', accounts: [{ id: 'a1', bankName: 'VCB', bankAccount: '0000111111', accountHolder: 'NGUYEN VAN MAU' }, { id: 'a2', bankName: 'TCB', bankAccount: '0000222222', accountHolder: 'NGUYEN VAN MAU' }] },
  u2: { cccd: '001099000002', accounts: [{ id: 'a1', bankName: 'BIDV', bankAccount: '0000333333', accountHolder: 'B' }, { id: 'a2', bankName: 'ACB', bankAccount: '0000444444', accountHolder: 'B' }], defaultAccountId: 'a2' },
  u3: { cccd: '001099000003', bankAccount: '0000555555', bankName: 'MB', accountHolder: 'C' },
  u4: { cccd: '001099000004', accounts: [{ id: 'z', bankName: 'OCB', bankAccount: '0000666666', accountHolder: 'D' }] },
  u5: {},
};
const users = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'].map((uid) => ({ uid }));
const recs = [mk('r1', 'u1'), mk('r2', 'u2'), mk('r3', 'u3'), mk('r4', 'u4'), mk('r5', 'u5'), mk('r6', '', { implementerManual: true }), mk('r7', 'u6')];
const ns = [{ id: 'n1', ownerUid: 'u1', projectId: 'p1', period: '2026-11', teamId: 't1', kind: 'user', payAccount: { id: 'a2' } }];
const getKyc = async (id: string) => { if (id === 'u6') throw new Error('x'); return db[id] && Object.keys(db[id]).length ? { uid: id, ...db[id] } : null; };

describe('ntReportExcelRows KYC', () => {
  it('không truyền kyc → như cũ', () => {
    const cols = Object.keys(ntReportExcelRows([recs[0]], f)[0]);
    expect(cols.indexOf('DỰ ÁN')).toBe(cols.indexOf('NGƯỜI PHỤ TRÁCH') + 1);
    for (const h of NT_KYC_EXCEL_HEADERS) expect(cols).not.toContain(h);
  });
  it('có kyc → 4 cột sau NGƯỜI PHỤ TRÁCH, các case', async () => {
    const { ctx } = await prepareKycExport({ rows: recs, users, nsLines: ns, haveNsPeriods: ['2026-11'], getKyc, getNsLines: async () => [] });
    const rows = ntReportExcelRows(recs, f, ctx);
    const cols = Object.keys(rows[0]); const i = cols.indexOf('NGƯỜI PHỤ TRÁCH');
    expect(cols.slice(i + 1, i + 5)).toEqual([...NT_KYC_EXCEL_HEADERS]);
    expect(cols[i + 5]).toBe('DỰ ÁN');
    expect(rows[0]['STK NGÂN HÀNG']).toBe('0000222222'); // payAccount trên dòng NS
    expect(rows[1]['STK NGÂN HÀNG']).toBe('0000444444'); // defaultAccountId
    expect(rows[2]['STK NGÂN HÀNG']).toBe('0000555555'); // trường cũ
    expect(rows[3]['STK NGÂN HÀNG']).toBe('0000666666'); // accounts[0]
    expect(rows[4]['SỐ CCCD']).toBe(KYC_LABEL_MISSING);
    expect(rows[5]['SỐ CCCD']).toBe(KYC_LABEL_NO_USER);
    expect(rows[6]['SỐ CCCD']).toBe(KYC_LABEL_ERROR);
    const tot = rows[rows.length - 1];
    expect(Object.keys(tot)).toEqual(cols);
    for (const h of NT_KYC_EXCEL_HEADERS) expect(tot[h]).toBe('');
  });
});
describe('canExportNtKyc', () => {
  const all = () => true;
  it('đặc quyền + 2 quyền', () => {
    for (const role of ['admin', 'super_admin', 'accountant', 'mod']) expect(canExportNtKyc({ role, can: all })).toBe(true);
    expect(canExportNtKyc({ role: 'admin', can: (k) => k === 'vn.kyc.view' })).toBe(false);
  });
  it('khác → false', () => {
    for (const role of ['gd_khoi', 'tro_ly_khoi', 'gdkd', 'user']) expect(canExportNtKyc({ role, can: all })).toBe(false);
    expect(canExportNtKyc({ role: 'admin', can: all, isGDKhoi: true })).toBe(false);
  });
});
