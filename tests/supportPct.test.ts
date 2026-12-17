import { describe, it, expect } from 'vitest';
import { effectiveSupportPct, projectLabelWithPct, pushPctHistory, validPct, banOfProject, pctAtCutoff, baseSupportPctAtPeriod, excelSupportPctFields, EXCEL_PCT_COL, EXCEL_PCT_NOTE_COL, EXCEL_PCT_FALLBACK_NOTE, EXCEL_SUPPORT_NOTE_COL, supportNoteOf, hasSupportCondition, supportNoteKind, SUPPORT_NOTE_MAX, SUPPORT_V2_FROM } from '../lib/vnext/supportPct';
import { periodEndIso } from '../lib/vnext/period';
import { isBanKdManager, isBanKdDeputy, isBanKdLeader } from '../src/lib/orgPermissions';
import { vnDefaultPerms } from '../lib/vnext/featureRegistry';

const bans = [{ id: 'B1', name: 'Ban A', supportPct: 30 }, { id: 'B2', name: 'Ban B' }];
describe('Tỉ lệ hỗ trợ MKT', () => {
  it('chỉ riêng dự án, không rơi về Ban', () => {
    expect(effectiveSupportPct({ banKdId: 'B1', supportPct: 50 }, bans)).toEqual({ pct: 50, source: 'project' });
    expect(effectiveSupportPct({ banKdId: 'B1' }, bans)).toBeNull();
    expect(effectiveSupportPct({ banKdId: 'B1', supportPct: null }, bans)).toBeNull();
    expect(effectiveSupportPct({ banKdName: 'ban a' }, bans)).toBeNull();
    expect(effectiveSupportPct({ banKdId: 'B2', supportPct: 0 }, bans)).toEqual({ pct: 0, source: 'project' });
  });
  it('supportNoteOf / hasSupportCondition', () => {
    expect(SUPPORT_V2_FROM).toBe('2026-12');
    expect(supportNoteOf({ supportNote: 'abc  \n ' })).toBe('abc');
    expect(supportNoteOf({ supportNote: 5 })).toBe(''); expect(supportNoteOf(null)).toBe('');
    expect(supportNoteOf({ supportNote: 'x'.repeat(3000) }).length).toBe(SUPPORT_NOTE_MAX);
    expect(supportNoteOf({ supportNote: 'a\nb' })).toBe('a\nb');
    expect(hasSupportCondition({ supportNote: 'Từ 10 căn' })).toBe(false); // không suy luận theo nội dung
    expect(hasSupportCondition({ supportNote: 'Từ 10 căn', supportConditional: true })).toBe(true);
    expect(hasSupportCondition({ supportConditional: 'true' })).toBe(false);
    expect(hasSupportCondition({})).toBe(false); expect(hasSupportCondition(null)).toBe(false);
  });
  it('supportNoteKind', () => {
    expect(supportNoteKind({})).toBe('none'); expect(supportNoteKind({ supportNote: '  ' })).toBe('none');
    expect(supportNoteKind({ supportNote: 'Chưa có core team', supportConditional: false })).toBe('note');
    expect(supportNoteKind({ supportNote: 'Không có' })).toBe('note');
    expect(supportNoteKind({ supportNote: 'Đạt 10 căn', supportConditional: true })).toBe('conditional');
    expect(supportNoteKind({ supportConditional: true })).toBe('none');
  });
  it('nhãn ô chọn dự án', () => {
    expect(projectLabelWithPct({ name: 'Dự án X', banKdId: 'B1' }, bans)).toBe('Dự án X');
    expect(projectLabelWithPct({ name: 'Dự án Y', supportPct: 12.5 }, bans)).toBe('Dự án Y · Hỗ trợ MKT 12,5%');
    expect(projectLabelWithPct({ name: 'Dự án Y', supportPct: 80, supportNote: 'Đạt 10 căn', supportConditional: true })).toBe('Dự án Y · Hỗ trợ MKT 80% (có điều kiện)');
    expect(projectLabelWithPct({ name: 'Dự án Y', supportPct: 80, supportNote: 'Đạt 10 căn' })).toBe('Dự án Y · Hỗ trợ MKT 80% (có ghi chú)');
    expect(projectLabelWithPct({ name: 'Dự án Y', supportPct: 80, supportNote: 'Không có' })).toBe('Dự án Y · Hỗ trợ MKT 80% (có ghi chú)');
    expect(projectLabelWithPct({ name: 'Dự án Z', supportNote: 'Không có' })).toBe('Dự án Z · Không hỗ trợ MKT');
    expect(projectLabelWithPct({ name: 'Dự án Z', supportNote: 'Chờ chính sách' })).toBe('Dự án Z');
  });
  it('kiểm tra & lịch sử', () => {
    expect(validPct(101)).toBe(false); expect(validPct(-1)).toBe(false); expect(validPct('5')).toBe(false); expect(validPct(100)).toBe(true);
    const h = Array.from({ length: 120 }, (_, i) => ({ at: String(i), byUid: 'a', byName: 'a', from: null, to: i, scope: 'ban' as const }));
    expect(pushPctHistory(h, h[0]).length).toBe(100);
    expect(banOfProject({ banKdId: 'B2' }, bans)?.name).toBe('Ban B');
  });
});

describe('Base % theo kỳ', () => {
  it('periodEndIso = cuối ngày cuối kỳ giờ VN (20/M kỳ ≤ 2026-11; 31/12/2026; cuối tháng từ 2027-01)', () => {
    expect(periodEndIso('2026-11')).toBe('2026-11-20T16:59:59.999Z');
    expect(periodEndIso('2026-10')).toBe('2026-10-20T16:59:59.999Z');
    expect(periodEndIso('2026-12')).toBe('2026-12-31T16:59:59.999Z');
    expect(periodEndIso('2027-02')).toBe('2027-02-28T16:59:59.999Z');
    expect(periodEndIso('2028-02')).toBe('2028-02-29T16:59:59.999Z');
    expect(periodEndIso('2027-04')).toBe('2027-04-30T16:59:59.999Z');
  });
  it('pctAtCutoff: lịch sử trước kỳ / sau kỳ / hiện tại', () => {
    const cut = periodEndIso('2026-11');
    const hist = [
      { at: '2026-09-01T00:00:00.000Z', from: null, to: 40, scope: 'project' },
      { at: '2026-11-25T00:00:00.000Z', from: 40, to: 55, scope: 'project' }, // sau kỳ 11
    ];
    expect(pctAtCutoff(hist, 55, cut)).toEqual({ value: 40, usedCurrent: false }); // còn 40 trong kỳ 11
    expect(pctAtCutoff([{ at: '2026-12-01T00:00:00.000Z', from: 25, to: 30, scope: 'project' }], 30, cut)).toEqual({ value: 25, usedCurrent: false }); // from của lần đổi sau = kỳ trước
    expect(pctAtCutoff([], 50, cut)).toEqual({ value: 50, usedCurrent: true });
    expect(pctAtCutoff([{ at: '2026-10-01T00:00:00.000Z', from: 10, to: null, scope: 'project', kind: 'pct' }], 50, cut)).toEqual({ value: null, usedCurrent: false });
    expect(pctAtCutoff([{ at: '2026-10-01T00:00:00.000Z', from: 10, to: 20, kind: 'max' }], 50, cut)).toEqual({ value: 50, usedCurrent: true }); // bỏ max
  });
  it('baseSupportPctAtPeriod kỳ cũ (< 2026-12): project > ban; fallback current', () => {
    const bans = [{ id: 'B1', name: 'Ban A', supportPct: 30, supportPctHistory: [{ at: '2026-08-01T00:00:00.000Z', from: null, to: 30, scope: 'ban' }] }];
    const p = { id: 'P1', banKdId: 'B1', supportPct: 55, supportPctHistory: [
      { at: '2026-09-01T00:00:00.000Z', from: null, to: 40, scope: 'project' },
      { at: '2026-11-25T00:00:00.000Z', from: 40, to: 55, scope: 'project' },
    ]};
    expect(baseSupportPctAtPeriod(p, bans, '2026-11')).toEqual({ pct: 40, source: 'project' });
    expect(baseSupportPctAtPeriod({ banKdId: 'B1' }, bans, '2026-11')).toEqual({ pct: 30, source: 'ban' });
    expect(baseSupportPctAtPeriod({ banKdId: 'B1', supportPct: 12 }, bans, '2026-11')).toMatchObject({ pct: 12, source: 'project', fallback: 'current' });
    expect(baseSupportPctAtPeriod({ banKdId: 'Bx' }, [{ id: 'Bx', name: 'X' }], '2026-11')).toBeNull();
  });
});
describe('Kỳ 2026-12 trở đi (mô hình mới)', () => {
  const b50 = [{ id: 'B1', name: 'Ban A', supportPct: 50 }];
  it('không có % riêng + Ban 50%: kỳ 11 = 50 (legacy), kỳ 12 = null', () => {
    expect(baseSupportPctAtPeriod({ banKdId: 'B1' }, b50, '2026-11')).toEqual({ pct: 50, source: 'ban', fallback: 'current' });
    expect(baseSupportPctAtPeriod({ banKdId: 'B1' }, b50, '2026-12')).toBeNull();
    expect(baseSupportPctAtPeriod({ banKdId: 'B1' }, b50, '2027-01')).toBeNull();
    expect(baseSupportPctAtPeriod({ banKdId: 'B1' }, b50, '')).toBeNull();
  });
  it('lịch sử import 2026-12-12: kỳ 11 = 60, kỳ 12 = 70', () => {
    const p = { banKdId: 'B1', supportPct: 70, supportPctHistory: [{ at: '2026-12-12T03:00:00Z', from: 60, to: 70, scope: 'project' }] };
    expect(baseSupportPctAtPeriod(p, b50, '2026-11')).toEqual({ pct: 60, source: 'project' });
    expect(baseSupportPctAtPeriod(p, b50, '2026-12')).toEqual({ pct: 70, source: 'project' });
  });
  it('lịch sử from=null,to=null + Ban 50: kỳ 11 = 50 (legacy), kỳ 12 = null', () => {
    const p = { banKdId: 'B1', supportPct: null, supportPctHistory: [{ at: '2026-12-12T03:00:00Z', from: null, to: null, scope: 'project' }] };
    expect(baseSupportPctAtPeriod(p, b50, '2026-11')).toMatchObject({ pct: 50, source: 'ban' });
    expect(baseSupportPctAtPeriod(p, b50, '2026-12')).toBeNull();
  });
  it('Excel: kỳ 11 không có ghi chú, kỳ 12 có; thứ tự % → ghi chú tỉ lệ → ghi chú hỗ trợ', () => {
    const p = { banKdId: 'B1', supportPct: 80, supportNote: 'Đạt 10 căn' };
    expect(excelSupportPctFields(p, b50, '2026-11')[EXCEL_SUPPORT_NOTE_COL]).toBe('');
    const r12 = excelSupportPctFields(p, b50, '2026-12');
    expect(r12[EXCEL_SUPPORT_NOTE_COL]).toBe('Đạt 10 căn');
    expect(Object.keys(r12)).toEqual([EXCEL_PCT_COL, EXCEL_PCT_NOTE_COL, EXCEL_SUPPORT_NOTE_COL]);
  });
});
describe('Excel xuất tỉ lệ hỗ trợ MKT', () => {
  it('cột số % ngay sau Dự án; ghi chú khi fallback current; khớp projectId', () => {
    const bans = [{ id: 'B1', name: 'Ban A', supportPct: 30, supportPctHistory: [{ at: '2026-08-01T00:00:00.000Z', from: null, to: 30, scope: 'ban' }] }];
    const pHist = { id: 'P1', banKdId: 'B1', supportPct: 55, supportPctHistory: [
      { at: '2026-09-01T00:00:00.000Z', from: null, to: 40, scope: 'project' },
      { at: '2026-11-25T00:00:00.000Z', from: 40, to: 55, scope: 'project' },
    ]};
    const ok = excelSupportPctFields(pHist, bans, '2026-11');
    expect(ok[EXCEL_PCT_COL]).toBe(40);
    expect(ok[EXCEL_PCT_NOTE_COL]).toBe('');
    // Không lịch sử → fallback current + ghi chú *
    const fb = excelSupportPctFields({ id: 'P2', banKdId: 'B1', supportPct: 12 }, bans, '2026-11');
    expect(fb[EXCEL_PCT_COL]).toBe(12);
    expect(fb[EXCEL_PCT_NOTE_COL]).toBe(EXCEL_PCT_FALLBACK_NOTE);
    // Chưa đặt
    const empty = excelSupportPctFields({ id: 'P3', banKdId: 'Bx' }, [{ id: 'Bx', name: 'X' }], '2026-11');
    expect(empty[EXCEL_PCT_COL]).toBe('');
    expect(empty[EXCEL_PCT_NOTE_COL]).toBe('');
    // Ban fallback khi dự án không có % riêng
    const banOnly = excelSupportPctFields({ id: 'P4', banKdId: 'B1' }, bans, '2026-11');
    expect(banOnly[EXCEL_PCT_COL]).toBe(30);
    // Thứ tự cột: Dự án → tỉ lệ → NS (mô phỏng json_to_sheet keys)
    const row = { 'Dự án': 'VH Ocean', ...excelSupportPctFields(pHist, bans, '2026-11'), 'Ngân sách đăng ký (đ)': 1e7 };
    expect(Object.keys(row)).toEqual(['Dự án', EXCEL_PCT_COL, EXCEL_PCT_NOTE_COL, EXCEL_SUPPORT_NOTE_COL, 'Ngân sách đăng ký (đ)']);
  });
});

describe('Trưởng Ban / Phó Ban', () => {
  const ban = { id: 'B1', leaderUid: 'L', deputyUids: ['D1', 'D2'] };
  it('nhận diện', () => {
    expect(isBanKdLeader(ban, { uid: 'L' })).toBe(true);
    expect(isBanKdDeputy(ban, { uid: 'D2' })).toBe(true);
    expect(isBanKdManager(ban, { uid: 'D1' })).toBe(true);
    expect(isBanKdManager(ban, { uid: 'X' })).toBe(false);
  });
  it('registry: Trợ lý Khối Đăng ký MKT + Báo cáo tuần; không còn bổ sung NS', () => {
    for (const r of ['gd_khoi', 'tro_ly_khoi'] as const) { expect(vnDefaultPerms(r)).toContain('vn.ns.khoi_register'); expect(vnDefaultPerms(r)).toContain('vn.weekly.submit'); }
    expect(vnDefaultPerms('admin')).not.toContain('vn.ns.block_edit');
    expect(vnDefaultPerms('truong_ban_kd')).toContain('vn.bankd.projects');
    expect(vnDefaultPerms('user')).toContain('vn.bankd.support_pct');
  });
});
import { cdtNameOf } from '../src/vnext/BanKdPanels';
describe('CĐT của dự án', () => {
  it('tên CĐT theo id, rơi về cdtName', () => {
    expect(cdtNameOf({ cdtId: 'C1', cdtName: 'cũ' }, [{ id: 'C1', name: 'Mới' }])).toBe('Mới');
    expect(cdtNameOf({ cdtId: 'C9', cdtName: 'cũ' }, [])).toBe('cũ');
    expect(cdtNameOf({}, [])).toBe('');
    expect(vnDefaultPerms('admin')).toContain('vn.cdt.manage'); expect(vnDefaultPerms('truong_ban_kd')).not.toContain('vn.cdt.manage');
  });
});
