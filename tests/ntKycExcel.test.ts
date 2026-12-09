import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import {
  NT_KYC_EXCEL_HEADERS, KYC_LABEL_ERROR, KYC_LABEL_MISSING, KYC_LABEL_NO_USER, EMPTY_KYC_CELLS,
  canExportNtKyc, pickPayAccount, payAccountOf, kycCellsFor, withKycCols, forceTextCols, buildNtMktWorksheet,
  resolveKycIds, fetchKycMap, prepareKycExport, nsPeriodsNeeded, type KycExportCtx,
} from '../lib/vnext/ntKycExcel';
import { NT_MKT_EXCEL_MONEY_HEADERS, ntMktExcelMoneyCols } from '../lib/vnext/ntMktExcelCols';
import { ntSuppExcelCols } from '../lib/vnext/ntSuppFilter';
import { getRowComputed, coImplementerOf } from '../src/components/acceptance/acceptanceUtils';
import { VN_FEATURES } from '../lib/vnext/featureRegistry';

// ---- dữ liệu GIẢ ----
const acct = (id: string, bank: string, no: string, holder = 'NGUYEN VAN MAU') => ({ id, bankName: bank, bankAccount: no, accountHolder: holder });
const KYC_FULL = {
  uid: 'u1', cccd: '001099000000', bankAccount: '0000123456', bankName: 'Vietcombank', accountHolder: 'NGUYEN VAN MAU',
  accounts: [acct('a1', 'Vietcombank', '0000123456'), acct('a2', 'Techcombank', '0000987654', 'NGUYEN VAN MAU B')], defaultAccountId: 'a1',
};

const baseRow = (a: any) => {
  const comp = getRowComputed(a);
  return {
    'THÁNG': a.month || '', 'BỔ SUNG': '', 'NGOÀI ĐK NS': '—', 'LÝ DO NGOÀI ĐK NS': '', 'KHỐI': 'K1', 'MÃ TEAM': 'T1', 'GĐKD': 'Giám Đốc Mẫu',
    'NGƯỜI PHỤ TRÁCH': a.implementerName || '', 'DỰ ÁN': a.projectName || '',
    ...ntMktExcelMoneyCols(comp), 'SỐ LEAD': comp.cnNopTien, 'TRẠNG THÁI': 'Đã nghiệm thu', 'GHI CHÚ': '', ...ntSuppExcelCols(a),
  };
};
const rec = (o: any = {}) => ({ id: 'r1', month: '2026-11', projectId: 'p1', projectName: 'Dự án Mẫu', teamId: 't1', implementerUid: 'u1', implementerName: 'Nguyễn Văn Mẫu', digitalFb: '5.000.000', ...o });
const nsLine = (o: any = {}) => ({ id: 'n1', ownerUid: 'u1', projectId: 'p1', period: '2026-11', teamId: 't1', kind: 'user', ...o });

describe('thứ tự & số cột', () => {
  const r = baseRow(rec());
  it('base = 53 cột', () => {
    expect(Object.keys(r)).toHaveLength(53);
    expect(NT_MKT_EXCEL_MONEY_HEADERS).toHaveLength(37);
  });
  it('non-privileged: cells = null → y hệt', () => {
    const out = withKycCols(r, null);
    expect(out).toBe(r);
    expect(Object.keys(out)).toHaveLength(53);
  });
  it('privileged: 57 cột, 4 cột ngay sau NGƯỜI PHỤ TRÁCH, DỰ ÁN sau đó', () => {
    const out = withKycCols(r, EMPTY_KYC_CELLS);
    const keys = Object.keys(out);
    expect(keys).toHaveLength(57);
    const i = keys.indexOf('NGƯỜI PHỤ TRÁCH');
    expect(keys.slice(i + 1, i + 5)).toEqual([...NT_KYC_EXCEL_HEADERS]);
    expect(keys[i + 5]).toBe('DỰ ÁN');
    expect(keys.filter((k) => !NT_KYC_EXCEL_HEADERS.includes(k as any))).toEqual(Object.keys(r));
  });
});

describe('canExportNtKyc', () => {
  const both = () => true;
  it.each(['admin', 'super_admin', 'accountant', 'Kế toán', 'mod', 'Mod', 'điều phối'])('%s + 2 quyền → true', (role) => {
    expect(canExportNtKyc({ role, can: both })).toBe(true);
  });
  it('thiếu 1 quyền → false', () => {
    expect(canExportNtKyc({ role: 'admin', can: (k) => k === 'vn.kyc.view' })).toBe(false);
    expect(canExportNtKyc({ role: 'admin', can: (k) => k === 'vn.nt_export.kyc' })).toBe(false);
  });
  it.each(['gd_khoi', 'tro_ly_khoi', 'gdkd', 'user', 'assistant', ''])('%s → false', (role) => {
    expect(canExportNtKyc({ role, can: both })).toBe(false);
  });
  it('cờ GĐ Khối / Trợ lý loại trừ dù role admin', () => {
    expect(canExportNtKyc({ role: 'admin', can: both, isGDKhoi: true })).toBe(false);
    expect(canExportNtKyc({ role: 'admin', can: both, isTroLyKhoi: true })).toBe(false);
    expect(canExportNtKyc({ role: 'admin', can: both, isAssistant: true })).toBe(false);
  });
  it('mod đủ 2 quyền → withKycCols cho 57 cột', () => {
    expect(canExportNtKyc({ role: 'mod', can: both })).toBe(true);
    expect(Object.keys(withKycCols(baseRow(rec()), EMPTY_KYC_CELLS))).toHaveLength(57);
  });
  it('mod thiếu 1 trong 2 quyền → false', () => {
    expect(canExportNtKyc({ role: 'mod', can: (k) => k === 'vn.kyc.view' })).toBe(false);
    expect(canExportNtKyc({ role: 'mod', can: (k) => k === 'vn.nt_export.kyc' })).toBe(false);
  });
  it('registry có key mới, defaults admin + accountant + mod', () => {
    const f = VN_FEATURES.find((x) => x.key === 'vn.nt_export.kyc')!;
    expect(f.group).toBe('Báo cáo Nghiệm thu');
    expect(f.defaults).toEqual(['admin', 'accountant', 'mod']);
    expect(VN_FEATURES.find((x) => x.key === 'vn.kyc.view')!.defaults).toContain('mod');
  });
});

describe('pickPayAccount', () => {
  it('khớp id theo payAccount', () => expect(pickPayAccount(KYC_FULL, { id: 'a2' })?.bankAccount).toBe('0000987654'));
  it('payAccount không tìm thấy → default', () => expect(pickPayAccount(KYC_FULL, { id: 'zzz' })?.id).toBe('a1'));
  it('không có snap → default', () => expect(pickPayAccount(KYC_FULL, null)?.id).toBe('a1'));
  it('không khớp theo đuôi STK', () => {
    const k = { ...KYC_FULL, defaultAccountId: 'a1' };
    expect(pickPayAccount(k, { id: 'x', bankName: 'Techcombank', tail: '7654' } as any)?.id).toBe('a1');
  });
  it('không có defaultAccountId → trường gốc cũ', () => {
    const k = { ...KYC_FULL, defaultAccountId: undefined, bankAccount: '0000555555', bankName: 'ACB', accountHolder: 'GOC' };
    expect(pickPayAccount(k, null)).toMatchObject({ bankAccount: '0000555555', bankName: 'ACB', accountHolder: 'GOC' });
  });
  it('defaultAccountId không có trong accounts → trường gốc', () => {
    expect(pickPayAccount({ ...KYC_FULL, defaultAccountId: 'nope' }, null)?.bankAccount).toBe('0000123456');
  });
  it('không gốc, không default → accounts[0]', () => {
    const k = { uid: 'u', cccd: '1', bankAccount: '', bankName: '', accountHolder: '', accounts: [acct('b1', 'BIDV', '0000111111'), acct('b2', 'ACB', '0000222222')] };
    expect(pickPayAccount(k, null)?.id).toBe('b1');
  });
  it('userKyc cũ chỉ có bankAccount (không accounts[])', () => {
    const k = { uid: 'u', cccd: '001099000001', bankAccount: '0000444444', bankName: 'BIDV', accountHolder: 'CU' };
    expect(pickPayAccount(k, { id: 'a2' })).toMatchObject({ bankAccount: '0000444444', bankName: 'BIDV', accountHolder: 'CU' });
  });
  it('null kyc → null', () => expect(pickPayAccount(null, null)).toBeNull());
});

describe('payAccountOf (dòng NS)', () => {
  const users = [{ uid: 'u1' }];
  it('1 dòng khớp có payAccount', () => {
    expect(payAccountOf(rec(), [nsLine({ payAccount: { id: 'a2', bankName: 'T', tail: '7654' } })], users)?.id).toBe('a2');
  });
  it('nhiều dòng cùng payAccount.id → dùng', () => {
    const l = [nsLine({ id: 'n1', payAccount: { id: 'a2' } }), nsLine({ id: 'n2', payAccount: { id: 'a2' } })];
    expect(payAccountOf(rec(), l, users)?.id).toBe('a2');
  });
  it('nhiều dòng khác payAccount → null → default', () => {
    const l = [nsLine({ id: 'n1', payAccount: { id: 'a2' } }), nsLine({ id: 'n2', payAccount: { id: 'a1' } })];
    expect(payAccountOf(rec(), l, users)).toBeNull();
    const ctx: KycExportCtx = { kycByUid: new Map([['u1', { status: 'ok', kyc: KYC_FULL }]]), nsLines: l, users };
    expect(kycCellsFor(rec(), ctx)['NGÂN HÀNG']).toBe('Vietcombank');
  });
  it('một dòng có payAccount, một dòng không → null', () => {
    expect(payAccountOf(rec(), [nsLine({ id: 'n1', payAccount: { id: 'a2' } }), nsLine({ id: 'n2' })], users)).toBeNull();
  });
  it('dòng khác kỳ / đã xoá / khác dự án không tính', () => {
    const l = [nsLine({ period: '2026-12', payAccount: { id: 'a2' } }), nsLine({ id: 'n3', deleted: true, payAccount: { id: 'a2' } }), nsLine({ id: 'n4', projectId: 'px', payAccount: { id: 'a2' } })];
    expect(payAccountOf(rec(), l, users)).toBeNull();
  });
  it('khớp nsLineId', () => {
    const l = [nsLine({ id: 'nA', payAccount: { id: 'a1' } }), nsLine({ id: 'nB', payAccount: { id: 'a2' } })];
    expect(payAccountOf(rec({ nsLineId: 'nB' }), l, users)?.id).toBe('a2');
  });
  it('uid cũ (alias) khớp ownerUid', () => {
    expect(payAccountOf(rec({ implementerUid: 'old1' }), [nsLine({ ownerUid: 'u1', payAccount: { id: 'a2' } })], [{ uid: 'u1', migratedFromUid: 'old1' }])?.id).toBe('a2');
  });
  it('dòng tự nhập / ngoài ĐK NS → null', () => {
    expect(payAccountOf(rec({ implementerManual: true }), [nsLine({ payAccount: { id: 'a2' } })], users)).toBeNull();
    expect(payAccountOf(rec({ ntNoBudget: true }), [nsLine({ payAccount: { id: 'a2' } })], users)).toBeNull();
  });
  it('coImplementerOf giữ nguyên hành vi', () => {
    const l = [nsLine({ coImplementer: 'Người Mẫu B' })];
    expect(coImplementerOf(rec(), l, users)).toBe('Người Mẫu B');
    expect(coImplementerOf(rec({ coImplementer: 'cũ' }), [nsLine({ id: 'a', coImplementer: 'x' }), nsLine({ id: 'b', coImplementer: 'y' })], users)).toBe('cũ');
    expect(coImplementerOf(rec({ implementerManual: true, coImplementer: 'cũ' }), l, users)).toBe('');
    expect(coImplementerOf(rec({ month: '2026-10', coImplementer: 'cũ' }), l, users)).toBe('cũ');
  });
});

describe('alias / fetchKycMap', () => {
  const users = [{ uid: 'new1', migratedFromUid: 'old1', aliasUids: ['al1', 'old1'] }];
  it('resolveKycIds đúng thứ tự, bỏ trùng', () => {
    expect(resolveKycIds(users, 'old1')).toEqual(['new1', 'old1', 'al1']);
    expect(resolveKycIds(users, 'new1')).toEqual(['new1', 'old1', 'al1']);
    expect(resolveKycIds([], 'solo')).toEqual(['solo']);
  });
  it('lấy doc tồn tại đầu tiên theo thứ tự; số lần getKyc = số id khác nhau', async () => {
    const getKyc = vi.fn(async (id: string) => (id === 'old1' || id === 'al1' ? ({ uid: id, cccd: id === 'old1' ? 'OLD' : 'AL' } as any) : null));
    const m = await fetchKycMap(['old1', 'new1', 'old1'], users, getKyc);
    expect(getKyc).toHaveBeenCalledTimes(3);
    expect((m.get('old1') as any).kyc.cccd).toBe('OLD');
    expect((m.get('new1') as any).kyc.cccd).toBe('OLD');
  });
  it('không doc nào → none', async () => {
    const m = await fetchKycMap(['new1'], users, async () => null);
    expect(m.get('new1')).toEqual({ status: 'none' });
  });
  it('lỗi đọc 1 uid không ảnh hưởng uid khác', async () => {
    const m = await fetchKycMap(['bad', 'good'], [], async (id) => { if (id === 'bad') throw new Error('permission-denied'); return { uid: id, cccd: 'C' } as any; });
    expect(m.get('bad')).toEqual({ status: 'error' });
    expect(m.get('good')?.status).toBe('ok');
  });
  it('chia lô ≤ 10 song song', async () => {
    let cur = 0, max = 0;
    const ids = Array.from({ length: 25 }, (_, i) => `u${i}`);
    await fetchKycMap(ids, [], async () => { cur++; max = Math.max(max, cur); await Promise.resolve(); cur--; return null; });
    expect(max).toBeLessThanOrEqual(10);
  });
});

describe('kycCellsFor — nhãn thiếu', () => {
  const users = [{ uid: 'u1' }];
  const mk = (res: any): KycExportCtx => ({ kycByUid: new Map([['u1', res]]), nsLines: [], users });
  const all = (c: any, v: string) => NT_KYC_EXCEL_HEADERS.forEach((h) => expect(c[h]).toBe(v));
  it('tự nhập / ngoài ĐK NS / không uid → Không liên kết user', () => {
    const ctx = mk({ status: 'ok', kyc: KYC_FULL });
    all(kycCellsFor(rec({ implementerManual: true }), ctx), KYC_LABEL_NO_USER);
    all(kycCellsFor(rec({ ntNoBudget: true }), ctx), KYC_LABEL_NO_USER);
    all(kycCellsFor(rec({ implementerUid: '' }), ctx), KYC_LABEL_NO_USER);
  });
  it('userKyc không tồn tại → Thiếu CCCD / STK ở cả 4 ô', () => all(kycCellsFor(rec(), mk({ status: 'none' })), KYC_LABEL_MISSING));
  it('lỗi đọc → Không đọc được', () => all(kycCellsFor(rec(), mk({ status: 'error' })), KYC_LABEL_ERROR));
  it('uid không có trong map → Không đọc được', () => all(kycCellsFor(rec({ implementerUid: 'zz' }), mk({ status: 'none' })), KYC_LABEL_ERROR));
  it('có STK nhưng thiếu CCCD → chỉ ô CCCD ghi nhãn', () => {
    const c = kycCellsFor(rec(), mk({ status: 'ok', kyc: { ...KYC_FULL, cccd: '' } }));
    expect(c['SỐ CCCD']).toBe(KYC_LABEL_MISSING);
    expect(c['STK NGÂN HÀNG']).toBe('0000123456');
  });
  it('thiếu tên chủ TK → ô đó ghi nhãn', () => {
    const k = { uid: 'u1', cccd: '001099000000', bankAccount: '0000123456', bankName: 'Vietcombank', accountHolder: '' };
    const c = kycCellsFor(rec(), mk({ status: 'ok', kyc: k }));
    expect(c['TÊN CHỦ TK']).toBe(KYC_LABEL_MISSING);
    expect(c['NGÂN HÀNG']).toBe('Vietcombank');
  });
  it('đủ → giá trị nguyên văn, chọn payAccount #2', () => {
    const ctx: KycExportCtx = { kycByUid: new Map([['u1', { status: 'ok', kyc: KYC_FULL }]]), nsLines: [nsLine({ payAccount: { id: 'a2' } })], users };
    expect(kycCellsFor(rec(), ctx)).toEqual({ 'SỐ CCCD': '001099000000', 'STK NGÂN HÀNG': '0000987654', 'NGÂN HÀNG': 'Techcombank', 'TÊN CHỦ TK': 'NGUYEN VAN MAU B' });
  });
});

describe('text format + dòng TỔNG', () => {
  const ctx: KycExportCtx = { kycByUid: new Map([['u1', { status: 'ok', kyc: KYC_FULL }]]), nsLines: [], users: [{ uid: 'u1' }] };
  const build = () => {
    const rows: any[] = [rec(), rec({ id: 'r2', implementerManual: true })].map((a) => withKycCols(baseRow(a), kycCellsFor(a, ctx)));
    const sum: any = { 'THÁNG': 'TỔNG (2 bản ghi)' };
    for (const row of rows) for (const [k, v] of Object.entries(row)) if (typeof v === 'number') sum[k] = (sum[k] || 0) + v;
    rows.push(withKycCols(sum, EMPTY_KYC_CELLS));
    return rows;
  };
  it('4 cột là chuỗi, z=@, giữ số 0 đầu', () => {
    const ws = buildNtMktWorksheet(XLSX, build());
    const range = XLSX.utils.decode_range(ws['!ref']!);
    const cols = NT_KYC_EXCEL_HEADERS.map((h) => { for (let c = 0; c <= range.e.c; c++) if (ws[XLSX.utils.encode_cell({ r: 0, c })]?.v === h) return c; return -1; });
    expect(cols.every((c) => c >= 0)).toBe(true);
    for (let r = 1; r <= range.e.r; r++) for (const c of cols) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      expect(cell.t).toBe('s'); expect(cell.z).toBe('@');
    }
    expect(ws[XLSX.utils.encode_cell({ r: 1, c: cols[0] })].v).toBe('001099000000');
    expect(ws[XLSX.utils.encode_cell({ r: 1, c: cols[1] })].v).toBe('0000123456');
    expect(ws[XLSX.utils.encode_cell({ r: 2, c: cols[0] })].v).toBe(KYC_LABEL_NO_USER);
  });
  it('dòng TỔNG: 4 cột trống đúng vị trí; sheet 57 cột', () => {
    const ws = buildNtMktWorksheet(XLSX, build());
    const aoa: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    expect(aoa[0]).toHaveLength(57);
    expect(aoa[0].slice(7, 13)).toEqual(['NGƯỜI PHỤ TRÁCH', ...NT_KYC_EXCEL_HEADERS, 'DỰ ÁN']);
    const total = aoa[aoa.length - 1];
    expect(total[0]).toMatch(/^TỔNG/);
    expect(total.slice(8, 12)).toEqual(['', '', '', '']);
    expect(aoa[0][8]).toBe('SỐ CCCD');
  });
  it('forceTextCols chỉ động vào cột theo header', () => {
    const ws = XLSX.utils.json_to_sheet([{ A: 1, 'SỐ CCCD': '001' }]);
    forceTextCols(XLSX, ws, ['SỐ CCCD']);
    expect(ws.A2.t).toBe('n');
    expect(ws.B2.z).toBe('@');
  });
  it('non-privileged: sheet 53 cột, không cột KYC', () => {
    const ws = buildNtMktWorksheet(XLSX, [baseRow(rec())]);
    const aoa: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1 });
    expect(aoa[0]).toHaveLength(53);
    NT_KYC_EXCEL_HEADERS.forEach((h) => expect(aoa[0]).not.toContain(h));
  });
});

describe('prepareKycExport', () => {
  const users = [{ uid: 'u1' }];
  const rows = [rec(), rec({ id: 'r2', month: '2026-12' }), rec({ id: 'r3', implementerManual: true, implementerUid: 'uX' }), rec({ id: 'r4', ntNoBudget: true, implementerUid: 'uY' })];
  it('nsPeriodsNeeded chỉ kỳ của dòng đủ điều kiện', () => expect(nsPeriodsNeeded(rows)).toEqual(['2026-11', '2026-12']));
  it('bỏ dòng tự nhập / ngoài ĐK NS khi đọc; chỉ đọc kỳ thiếu', async () => {
    const getKyc = vi.fn(async () => KYC_FULL as any);
    const getNsLines = vi.fn(async () => [nsLine({ id: 'z', period: '2026-12' })]);
    const r = await prepareKycExport({ rows, users, nsLines: [nsLine()], haveNsPeriods: ['2026-11'], getKyc, getNsLines });
    expect(getKyc).toHaveBeenCalledTimes(1);
    expect(getNsLines).toHaveBeenCalledWith(['2026-12']);
    expect(r.ctx.nsLines).toHaveLength(2);
    expect(r.failed).toBe(false);
  });
  it('kỳ đã có hết → không gọi getNsLines', async () => {
    const getNsLines = vi.fn(async () => []);
    await prepareKycExport({ rows, users, nsLines: [], haveNsPeriods: ['2026-11', '2026-12'], getKyc: async () => null, getNsLines });
    expect(getNsLines).not.toHaveBeenCalled();
  });
  it('lỗi đọc → failed, không ném', async () => {
    const r = await prepareKycExport({ rows, users, nsLines: [], haveNsPeriods: [], getKyc: async () => { throw new Error('permission-denied'); }, getNsLines: async () => { throw new Error('403'); } });
    expect(r.failed).toBe(true);
    expect(r.ctx.kycByUid.get('u1')).toEqual({ status: 'error' });
    expect(kycCellsFor(rows[0], r.ctx)['SỐ CCCD']).toBe(KYC_LABEL_ERROR);
  });
  it('non-privileged: fetch không được gọi (spy = 0)', () => {
    const spy = vi.fn();
    const withKyc = canExportNtKyc({ role: 'gd_khoi', can: () => true });
    if (withKyc) spy();
    expect(spy).toHaveBeenCalledTimes(0);
  });
});
