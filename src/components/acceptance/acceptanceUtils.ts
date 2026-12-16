import { ComputedRowValues } from './acceptanceTypes';
import { normalizeMonth } from '../../../lib/vnext/ntReport';
import { personAccountIds, ntUsesBudgetProjects } from '../../../lib/vnext/ntBudgetProjects';
import { parseCurrencyFormula } from '../../../lib/vnext/currencyFormula';
import { HOA_DON_CHANNEL_FIELDS, hasInvoiceChannels, invoiceChannels, invoiceTotal } from '../../../lib/vnext/ntInvoice';
import { ntCoreStatusOf, type CoreIndex, type CoreStatus } from '../../../lib/vnext/coreTeamIndex';
import { lineCoreStatus, lineGroup, usesCoMemberCodes, sanitizeCoMembers, type CoMember, type GroupCore } from '../../../lib/vnext/coMembers';

export { parseCurrencyFormula, HOA_DON_CHANNEL_FIELDS };

/**
 * Người cùng triển khai — đồng bộ với Đăng ký MKT.
 * Tra dòng Đăng ký NS (ns_lines) khớp Người phụ trách (ownerUid) + Dự án + kỳ (period),
 * Ưu tiên NS còn hiệu lực khi xác định được duy nhất một dòng. Bản cũ có thể dùng snapshot đã lưu.
 */
/**
 * Các dòng Đăng ký NS (ns_lines) khớp bản ghi Nghiệm thu: ownerUid ∈ id tài khoản người phụ trách,
 * cùng dự án + kỳ; theo nsLineId, hoặc kind khoi (blockId) / kind user (teamId).
 * Trả null khi bản ghi không áp dụng tra NS (tự nhập, ngoài ĐK NS, thiếu uid/dự án, kỳ cũ).
 */
export const nsLinesOfRow = (row: any, nsLines: any[] = [], users: Parameters<typeof personAccountIds>[0][] = []): any[] | null => {
  if (!row || row.implementerManual || row.ntNoBudget === true) return null;
  const uid = row.implementerUid;
  const pid = row.projectId;
  const m = normalizeMonth(row.supplementFor || row.ntMonth || row.month);
  if (!uid || !pid || !ntUsesBudgetProjects(m)) return null;
  const user = users.find((u) => personAccountIds(u).includes(uid));
  const accounts = new Set(personAccountIds(user, uid));
  return nsLines.filter((l) => l && !l.deleted && accounts.has(l.ownerUid) && l.projectId === pid && l.period === m
    && (row.nsLineId ? l.id === row.nsLineId : l.kind === 'khoi'
      ? !row.blockId || l.blockId === row.blockId
      : (!l.kind || l.kind === 'user') && (!row.teamId || l.teamId === row.teamId)));
};

export const coImplementerOf = (row: any, nsLines: any[] = [], users: Parameters<typeof personAccountIds>[0][] = []): string => {
  if (!row || row.implementerManual || row.ntNoBudget === true) return '';
  const stored = String(row.coImplementer || '');
  const matches = nsLinesOfRow(row, nsLines, users);
  if (!matches) return stored;
  return matches.length === 1 ? String(matches[0].coImplementer || '') : stored;
};

/** MC-23: nhóm người cùng (mã NV) của bản ghi Nghiệm thu — cùng cách coImplementerOf: 1 dòng NS khớp ⇒ lấy từ dòng; còn lại dùng snapshot đã lưu trên bản ghi. */
export const coMembersOf = (row: any, nsLines: any[] = [], users: Parameters<typeof personAccountIds>[0][] = []): CoMember[] => {
  if (!row || row.implementerManual || row.ntNoBudget === true) return [];
  const stored = sanitizeCoMembers(row.coMembers);
  const matches = nsLinesOfRow(row, nsLines, users);
  if (!matches) return stored;
  return matches.length === 1 ? sanitizeCoMembers(matches[0].coMembers) : stored;
};

/** MC-23: Core team của bản ghi Nghiệm thu. Kỳ ≥ 2027-01 có nhóm ⇒ theo nhóm; còn lại như MC-21 (theo Người phụ trách). Hồ sơ nhập tay ⇒ «Không xác định». */
export const ntCoreOfRow = (index: CoreIndex | null | undefined, row: any, nsLines: any[] = [], users: Parameters<typeof personAccountIds>[0][] = []): CoreStatus => {
  const base = ntCoreStatusOf(index, row);
  if (base.status === 'unknown' || !index) return base;
  const m = normalizeMonth(row.supplementFor || row.ntMonth || row.month);
  if (!usesCoMemberCodes(m)) return base;
  const coMembers = coMembersOf(row, nsLines, users);
  if (!coMembers.length) return base;
  return lineCoreStatus(index, { period: m, ownerUid: row.implementerUid, projectId: row.projectId, coMembers });
};

/** MC-23: nhóm (để hiện badge từng người / chip hỗn hợp) — null khi không có nhóm. */
export const ntGroupOfRow = (index: CoreIndex | null | undefined, row: any, nsLines: any[] = [], users: Parameters<typeof personAccountIds>[0][] = []): { group: GroupCore; coMembers: CoMember[] } | null => {
  if (!index || !row || row.implementerManual || !row.implementerUid) return null;
  const m = normalizeMonth(row.supplementFor || row.ntMonth || row.month);
  if (!usesCoMemberCodes(m)) return null;
  const coMembers = coMembersOf(row, nsLines, users);
  const group = coMembers.length ? lineGroup(index, { period: m, ownerUid: row.implementerUid, projectId: row.projectId, ownerName: row.implementerName, coMembers }) : null;
  return group ? { group, coMembers } : null;
};

export const handleCostInputChange = (value: string, updateFn: (val: string) => void) => {
  const hasFormulaChar = /[+;\nKkMm()a-zA-Z]/.test(value) && !/^\d+$/.test(value.replace(/[.\s]/g, ''));
  if (hasFormulaChar) {
    updateFn(value);
  } else {
    const cleaned = value.replace(/\D/g, '');
    const formatted = cleaned.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    updateFn(formatted);
  }
};

// Row calculation logic matching exact formula specification
export const getRowComputed = (row: any): ComputedRowValues => {
  if (!row) {
    return {
      dFb: 0, dZalo: 0, dTiktok: 0, dKhac: 0, dTotalChuaVat: 0, dTotalSauVat: 0,
      vFb: 0, vZalo: 0, vTiktok: 0, vDangTin: 0, vTotalChuaVat: 0, vTotalSauVat: 0,
      dtCtyChuaVat: 0, dtCtySauVat: 0,
      cnFb: 0, cnDangTin: 0, cnZalo: 0, cnGoogle: 0, cnTiktok: 0, cnNativeAds: 0, cnUCall: 0, cnKhac: 0, cnTotal: 0,
      cnNapTienCty: 0,
      grandTotal: 0, hoaDonTien: 0, hoaDonNo: 0, cnNopTien: 0,
      hoaDonFb: 0, hoaDonZalo: 0, hoaDonTiktok: 0, hoaDonGoogle: 0, hoaDonDangTin: 0, hoaDonUCall: 0, hoaDonNativeAds: 0, hoaDonKhac: 0,
      hoaDonTong: 0, chenhLechHD: 0
    };
  }

  // Digital chạy (Chưa VAT)
  const dFb = parseCurrencyFormula(row.digitalFb ?? row.fbDigital ?? row.fbDigitalChuaVat).total;
  const dZalo = parseCurrencyFormula(row.digitalZalo).total;
  const dTiktok = parseCurrencyFormula(row.digitalTiktok).total;
  const dKhac = parseCurrencyFormula(row.digitalKhac).total;
  const dTotalChuaVat = dFb + dZalo + dTiktok + dKhac;

  // Cột K: Digital chạy sau VAT (Facebook, Tiktok, Khác 10%, Zalo 8%)
  const dTotalSauVat = Math.round(dFb * 1.10 + dZalo * 1.08 + dTiktok * 1.10 + dKhac * 1.10);

  // Thẻ visa công ty (Chưa VAT)
  const vFb = parseCurrencyFormula(row.visaFb ?? row.fbVisa ?? row.fbVisaCostChuaVat).total;
  const vZalo = parseCurrencyFormula(row.visaZalo).total;
  const vTiktok = parseCurrencyFormula(row.visaTiktok).total;
  const vDangTin = parseCurrencyFormula(row.visaDangTin).total;
  const vTotalChuaVat = vFb + vZalo + vTiktok + vDangTin;

  // Cột Q: Thẻ visa sau VAT (Facebook, Tiktok 10%, Zalo, Đăng tin 8%)
  const vTotalSauVat = Math.round(vFb * 1.10 + vZalo * 1.08 + vTiktok * 1.10 + vDangTin * 1.08);

  // Đăng tin công ty
  const dtCtyChuaVat = parseCurrencyFormula(row.dangTinCtyChuaVat ?? row.dangTinCongTy ?? row.dangTinCongTyChuaVat).total;
  // Cột S: Đăng tin sau VAT 8%
  const dtCtySauVat = Math.round(dtCtyChuaVat * 1.08);

  // Cá nhân chạy ngoài (Tất cả lấy số trước VAT)
  const cnFb = parseCurrencyFormula(row.caNhanFb ?? row.caNhan ?? row.caNhanCost ?? row.otherCost ?? row.cnFb).total;
  const cnDangTin = parseCurrencyFormula(row.caNhanDangTin ?? row.dangTinCaNhanCost).total;
  const cnZalo = parseCurrencyFormula(row.caNhanZalo ?? row.zaloCost).total;
  const cnGoogle = parseCurrencyFormula(row.caNhanGoogle ?? row.googleCost).total;
  const cnTiktok = parseCurrencyFormula(row.caNhanTiktok ?? row.tiktokCost).total;

  // Cột Y: Cá nhân chạy ngoài tổng
  const cnNativeAds = parseCurrencyFormula(row.caNhanNativeAds).total;
  const cnUCall = parseCurrencyFormula(row.caNhanUCall).total;
  const cnKhac = parseCurrencyFormula(row.caNhanKhac).total; // (từ T11) Cá nhân · Khác
  const cnTotal = cnFb + cnDangTin + cnZalo + cnGoogle + cnTiktok + cnNativeAds + cnUCall + cnKhac;

  // Cột: Cá Nhân nạp tiền qua công ty (vị trí bên trái cột TỔNG và được cộng vào TỔNG)
  const cnNapTienCty = parseCurrencyFormula(row.caNhanNapTienQuaCty ?? row.caNhanNapTienCty ?? row.personalDepositViaCompany).total;

  // Cột Z: TỔNG = K + Q + S + Y + Cá nhân nạp tiền qua công ty
  const grandTotal = dTotalSauVat + vTotalSauVat + dtCtySauVat + cnTotal + cnNapTienCty;

  const hoaDonTien = invoiceTotal(row);
  const hoaDonNo = hoaDonTien - grandTotal;
  const hoaDonTong = hoaDonTien;
  const chenhLechHD = grandTotal - hoaDonTong;

  // Cột AA: Số Lead
  const cnNopTien = parseCurrencyFormula(row.caNhanNopTien ?? row.personalPaidToCompany).total;

  return {
    dFb, dZalo, dTiktok, dKhac, dTotalChuaVat, dTotalSauVat,
    vFb, vZalo, vTiktok, vDangTin, vTotalChuaVat, vTotalSauVat,
    dtCtyChuaVat, dtCtySauVat,
    cnFb, cnDangTin, cnZalo, cnGoogle, cnTiktok, cnNativeAds, cnUCall, cnKhac, cnTotal,
    cnNapTienCty,
    grandTotal,
    hoaDonTien,
    hoaDonNo,
    cnNopTien,
    ...invoiceChannels(row),
    hoaDonTong, chenhLechHD
  };
};

export const resolveBlockForTeam = (
  teamRef: any,
  blocks: any[] = [],
  teams: any[] = [],
  findTeam?: (ref: string) => any
): { block: any | null; blockName: string; blockCode: string; blockId: string } => {
  if (!teamRef) {
    return { block: null, blockName: '', blockCode: '', blockId: '' };
  }

  // 1. Locate team object
  let tm: any = null;
  if (typeof teamRef === 'object') {
    if (teamRef.id && (teamRef.name || teamRef.teamCode)) {
      tm = teamRef;
    } else {
      const tId = teamRef.teamId || teamRef.id;
      const tCode = (teamRef.teamCode || '').toLowerCase().trim();
      const tName = (teamRef.teamName || teamRef.name || '').toLowerCase().trim();

      if (findTeam) {
        tm = (tId && findTeam(tId)) || (tCode && findTeam(tCode)) || (tName && findTeam(tName)) || null;
      }
      if (!tm && teams && teams.length > 0) {
        tm = teams.find((t: any) => 
          (tId && (t.id === tId || t.teamCode === tId || t.name === tId)) ||
          (tCode && (t.teamCode?.toLowerCase().trim() === tCode || t.id?.toLowerCase().trim() === tCode)) ||
          (tName && (t.name?.toLowerCase().trim() === tName || t.id?.toLowerCase().trim() === tName))
        ) || null;
      }
    }
  } else if (typeof teamRef === 'string') {
    const s = teamRef.toLowerCase().trim();
    if (findTeam) tm = findTeam(s);
    if (!tm && teams && teams.length > 0) {
      tm = teams.find((t: any) => 
        t.id?.toLowerCase().trim() === s ||
        t.teamCode?.toLowerCase().trim() === s ||
        t.name?.toLowerCase().trim() === s
      ) || null;
    }
  }

  // 2. Direct block match on team or record
  const bId = tm?.blockId || (typeof teamRef === 'object' ? teamRef.blockId : '');
  const bCode = (tm?.blockCode || (typeof teamRef === 'object' ? teamRef.blockCode : '') || '').trim().toUpperCase();
  const bName = (tm?.blockName || (typeof teamRef === 'object' ? teamRef.blockName : '') || '').trim();

  let matchedBlock: any = null;

  if (bId) {
    matchedBlock = (blocks || []).find((b: any) => b.id === bId || b.blockCode?.toUpperCase() === String(bId).toUpperCase());
  }
  if (!matchedBlock && bCode) {
    matchedBlock = (blocks || []).find((b: any) => b.blockCode?.toUpperCase() === bCode || b.id === bCode);
  }
  if (!matchedBlock && bName) {
    matchedBlock = (blocks || []).find((b: any) => b.name?.toLowerCase() === bName.toLowerCase());
  }

  // 3. Match against block's configured teamPrefix / blockCode prefix
  if (!matchedBlock) {
    const teamCode = (tm?.teamCode || (typeof teamRef === 'object' ? teamRef.teamCode : '') || '').trim().toUpperCase();
    const teamName = (tm?.name || (typeof teamRef === 'object' ? teamRef.teamName : '') || '').trim();

    for (const blk of (blocks || [])) {
      if (!blk) continue;
      // Direct blockId/blockCode match
      if (tm?.blockId && (blk.id === tm.blockId || blk.blockCode === tm.blockId)) {
        matchedBlock = blk;
        break;
      }
      if (tm?.blockCode && (blk.blockCode === tm.blockCode || blk.id === tm.blockCode)) {
        matchedBlock = blk;
        break;
      }

      // Check configured teamPrefix or blockCode
      const rawPfx = blk.teamPrefix || blk.blockCode || '';
      if (rawPfx) {
        const prefixes = String(rawPfx)
          .split(/[,;/|\s]+/)
          .map(p => p.trim().toUpperCase())
          .map(p => p === 'MH' ? 'MAY' : p)
          .filter(Boolean);

        if (teamCode && prefixes.some(p => teamCode.startsWith(p))) {
          matchedBlock = blk;
          break;
        }
        if (teamName) {
          const normName = teamName.toUpperCase();
          if (prefixes.some(p => normName.startsWith(p))) {
            matchedBlock = blk;
            break;
          }
        }
      }
    }
  }

  if (matchedBlock) {
    const isId = /^[a-zA-Z0-9]{20}$/.test(matchedBlock.name || '');
    const displayName = (!matchedBlock.name || isId)
      ? (matchedBlock.blockCode ? `Khối ${matchedBlock.blockCode}` : 'Khối')
      : matchedBlock.name;

    return {
      block: matchedBlock,
      blockName: displayName,
      blockCode: matchedBlock.blockCode || '',
      blockId: matchedBlock.id || ''
    };
  }

  // Fallback if stored directly on item
  if (typeof teamRef === 'object' && (teamRef.blockName || teamRef.blockCode)) {
    return {
      block: null,
      blockName: teamRef.blockName || (teamRef.blockCode ? `Khối ${teamRef.blockCode}` : ''),
      blockCode: teamRef.blockCode || '',
      blockId: teamRef.blockId || ''
    };
  }

  return { block: null, blockName: '', blockCode: '', blockId: '' };
};

export const getSortValue = (item: any, key: string, teams: any[] = [], blocks: any[] = []) => {
  if (!item) return '';

  // Fast path for non-computed string/metadata fields to avoid expensive getRowComputed
  switch (key) {
    case 'month': return item.month || '';
    case 'blockName':
    case 'block': {
      const resolved = resolveBlockForTeam(item, blocks, teams);
      return resolved.blockName || item.blockName || item.blockCode || '';
    }
    case 'teamCode': return item.teamCode || '';
    case 'teamName': return item.teamName || '';
    case 'gdkdName': return item.gdkdName || '';
    case 'implementerName': return item.implementerName || '';
    case 'coImplementer': return item.coImplementer || '';
    case 'projectName': return item.projectName || '';
    case 'status': return item.status || '';
    case 'notes': return item.notes || '';
  }

  // Fast path for pre-stored numeric values
  if (typeof item[key] === 'number') return item[key];

  // Only calculate computed row values when strictly sorting by a computed column
  const comp = getRowComputed(item);
  switch (key) {
    // Group 1
    case 'digitalFb': return comp.dFb;
    case 'digitalZalo': return comp.dZalo;
    case 'digitalTiktok': return comp.dTiktok;
    case 'digitalKhac': return comp.dKhac;
    case 'digitalTotalChuaVat': return comp.dTotalChuaVat;
    case 'digitalTotalSauVat': return comp.dTotalSauVat;

    // Group 2
    case 'visaFb': return comp.vFb;
    case 'visaZalo': return comp.vZalo;
    case 'visaTiktok': return comp.vTiktok;
    case 'visaDangTin': return comp.vDangTin;
    case 'visaTotalChuaVat': return comp.vTotalChuaVat;
    case 'visaTotalSauVat': return comp.vTotalSauVat;

    // Group 3
    case 'dangTinCtyChuaVat': return comp.dtCtyChuaVat;
    case 'dangTinCtySauVat': return comp.dtCtySauVat;

    // Group 4
    case 'caNhanFb': return comp.cnFb;
    case 'caNhanDangTin': return comp.cnDangTin;
    case 'caNhanZalo': return comp.cnZalo;
    case 'caNhanGoogle': return comp.cnGoogle;
    case 'caNhanTiktok': return comp.cnTiktok;
    case 'caNhanNativeAds': return comp.cnNativeAds;
    case 'caNhanUCall': return comp.cnUCall;
    case 'caNhanKhac': return comp.cnKhac;
    case 'caNhanTotal': return comp.cnTotal;

    // Cột: Cá Nhân nạp tiền qua công ty
    case 'caNhanNapTienQuaCty':
    case 'caNhanNapTienCty':
    case 'cnNapTienCty':
      return comp.cnNapTienCty;

    // Group 5 & 6
    case 'grandTotal': return comp.grandTotal;
    case 'hoaDonTien': return comp.hoaDonTien;
    case 'hoaDonNo': return comp.hoaDonNo;
    case 'hoaDonTong': return comp.hoaDonTong;
    case 'chenhLechHD': return comp.chenhLechHD;
    case 'hoaDonFb': case 'hoaDonZalo': case 'hoaDonTiktok': case 'hoaDonGoogle':
    case 'hoaDonDangTin': case 'hoaDonUCall': case 'hoaDonNativeAds': case 'hoaDonKhac':
      return comp[key];
    case 'caNhanNopTien': return comp.cnNopTien;
    default: return item[key] !== undefined ? item[key] : '';
  }
};

/** Các ô tiền được lưu chi tiết từng dòng (costBreakdowns) để xem lại / sửa lại sau khi lưu. */
export const COST_BREAKDOWN_FIELDS = [
  'digitalFb', 'digitalZalo', 'digitalTiktok', 'digitalKhac',
  'visaFb', 'visaZalo', 'visaTiktok', 'visaDangTin',
  'dangTinCtyChuaVat',
  'caNhanFb', 'caNhanDangTin', 'caNhanZalo', 'caNhanGoogle', 'caNhanTiktok', 'caNhanNativeAds', 'caNhanUCall', 'caNhanKhac',
  'caNhanNapTienQuaCty', 'caNhanNapTienCty',
  'caNhanNopTien', 'hoaDonTien',
  ...HOA_DON_CHANNEL_FIELDS,
];

export const buildCostBreakdownsOfRecord = (rowState: any) => {
  const fields = COST_BREAKDOWN_FIELDS;

  const breakdowns: any = {};
  for (const field of fields) {
    if (field === 'hoaDonTien' && hasInvoiceChannels(rowState)) continue;
    const val = rowState[field] || '';
    const parsed = parseCurrencyFormula(val);
    if (parsed.items.length > 0) {
      breakdowns[field] = {
        rawInput: val,
        total: parsed.total,
        items: parsed.items
      };
    }
  }
  return breakdowns;
};

/** Các trường hóa đơn dùng chung khi tạo và cập nhật bản ghi. */
export const buildInvoicePayload = (row: any, comp: ComputedRowValues, costBreakdowns: ReturnType<typeof buildCostBreakdownsOfRecord>) => {
  let hoaDonLines: { amount: number; note: string }[] = [];
  if (!hasInvoiceChannels(row)) {
    const items = (costBreakdowns.hoaDonTien?.items || []) as ReturnType<typeof parseCurrencyFormula>['items'];
    if (items.length) {
      hoaDonLines = items.map(({ amount, label }) => ({ amount, note: label === 'Khoản chi' ? '' : label }));
    } else if (comp.hoaDonTien) {
      hoaDonLines = [{ amount: comp.hoaDonTien, note: '' }];
    }
  }
  return {
    ...Object.fromEntries(HOA_DON_CHANNEL_FIELDS.map((field) => [field, comp[field]])),
    hoaDonTien: comp.hoaDonTien,
    hoaDonNo: comp.hoaDonNo,
    hoaDonTong: comp.hoaDonTong,
    chenhLechHD: comp.chenhLechHD,
    hoaDonLines,
  };
};

/**
 * Format month string for Acceptance Marketing (Nghiệm thu MKT).
 * Rule: Only Month 8 is split into 2 periods: "Kì 1 - Tháng 8", "Kì 2 - Tháng 8".
 * All other months are displayed normally as "MM.YYYY" (e.g. Month 9 is "09.2026").
 */
export const formatAcceptanceMonth = (val: any): string => {
  if (!val) return '';
  const str = String(val).trim().normalize('NFC');

  // Month 8: Kì 1 or Kì 2
  if (/k[iìyỳ]\s*1\s*[-–]\s*th[aá]ng\s*8/i.test(str)) {
    return 'Kì 1 - Tháng 8';
  }
  if (/k[iìyỳ]\s*2\s*[-–]\s*th[aá]ng\s*8/i.test(str)) {
    return 'Kì 2 - Tháng 8';
  }

  // If already MM.YYYY (e.g. 09.2026)
  const dotMatch = str.match(/^(\d{1,2})\.(\d{4})$/);
  if (dotMatch) {
    return `${dotMatch[1].padStart(2, '0')}.${dotMatch[2]}`;
  }

  // YYYY-MM or YYYY.MM (e.g. 2026-09 -> 09.2026)
  const ymMatch = str.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (ymMatch) {
    return `${ymMatch[2].padStart(2, '0')}.${ymMatch[1]}`;
  }

  // MM-YYYY or MM/YYYY (e.g. 9-2026 -> 09.2026)
  const myMatch = str.match(/^(\d{1,2})[-/](\d{4})$/);
  if (myMatch) {
    return `${myMatch[1].padStart(2, '0')}.${myMatch[2]}`;
  }

  // Text like "Tháng 9-2026", "Tháng 9/2026", "Tháng 9", "Kì 1 - Tháng 9", "Kì 2 - Tháng 9"
  const tmMatch = str.match(/(?:k[iìyỳ]\s*\d+\s*[-–]\s*)?th[aá]ng\s*(\d{1,2})(?:[-/. ](\d{4}))?/i);
  if (tmMatch) {
    const m = tmMatch[1].padStart(2, '0');
    const y = tmMatch[2] || '2026';
    return `${m}.${y}`;
  }

  return str;
};

/**
 * Compare acceptance record month with active filter.
 * Handles month 8 periods and regular MM.YYYY formats seamlessly.
 */
export const isAcceptanceMonthMatch = (recordMonth: string, filterMonth: string): boolean => {
  if (!filterMonth || filterMonth === 'all') return true;
  if (!recordMonth) return false;
  if (recordMonth === filterMonth) return true;

  const r = recordMonth.trim().toLowerCase().replace(/kỳ/g, 'kì');
  const f = filterMonth.trim().toLowerCase().replace(/kỳ/g, 'kì');
  if (r === f) return true;

  const normR = formatAcceptanceMonth(recordMonth);
  const normF = formatAcceptanceMonth(filterMonth);
  if (normR && normF && normR === normF) return true;

  // Kì 1 / Kì 2 của Tháng 8 là 2 kỳ riêng (không gộp, Phong chốt 24/10/2026): so khớp đúng số Kì.
  const kyOf = (x: string) => { const m = /k[iìyỳ]\s*([12])\s*[-–]\s*th[aá]ng\s*(\d{1,2})/i.exec(x); return m ? `${m[1]}-${Number(m[2])}` : ''; };
  const fK = kyOf(f), rK = kyOf(r);
  if (fK || rK) return fK === rK;

  return false;
};

// Dùng chung toàn web: lib/vnext/projectRef.ts
export { makeProjectResolver, resolveAcceptanceProject, matchesProjectFilter } from '../../../lib/vnext/projectRef';

/**
 * Lưu trữ chuẩn (từ 24/10/2026): month = 'YYYY-MM'; kỳ con (Kì 1 / Kì 2 của Tháng 8) → kyPart = 1 | 2.
 * Giao diện vẫn hiển thị nhãn quen thuộc ('09.2026', 'Kì 1 - Tháng 8') qua acceptanceMonthLabel.
 */
export const storeAcceptanceMonth = (label: any): { month: string; kyPart: number | null } => {
  const s = String(label ?? '').trim().normalize('NFC');
  const ky = /k[iìyỳ]\s*([12])\s*[-–]\s*th[aá]ng/i.exec(s);
  const f = formatAcceptanceMonth(ky ? s.replace(/^.*?(th[aá]ng)/i, '$1') : s); // MM.YYYY
  const m = /^(\d{2})\.(\d{4})$/.exec(f);
  return { month: m ? `${m[2]}-${m[1]}` : s, kyPart: ky ? Number(ky[1]) : null };
};
/** Nhãn hiển thị từ bản ghi (chấp nhận cả dữ liệu cũ chưa chuẩn hoá). */
export const acceptanceMonthLabel = (rec: any): string => {
  const raw = rec?.month;
  const k = Number(rec?.kyPart);
  const f = formatAcceptanceMonth(raw);
  if ((k === 1 || k === 2) && /^\d{2}\.\d{4}$/.test(f)) return `Kì ${k} - Tháng ${Number(f.slice(0, 2))}`;
  return f || (raw ?? '');
};

/** Tổng các bản ghi (đang lọc): số bản ghi, trước VAT, VAT, TỔNG (= cột TỔNG trên màn hình), lead. */
export const preVatOf = (c: ComputedRowValues) => c.dTotalChuaVat + c.vTotalChuaVat + c.dtCtyChuaVat + c.cnTotal + c.cnNapTienCty;
export function ntTotals(records: any[]) {
  let preVat = 0, total = 0, leads = 0;
  for (const r of records || []) { const c = getRowComputed(r); preVat += preVatOf(c); total += c.grandTotal; leads += c.cnNopTien; }
  return { count: (records || []).length, preVat, vat: total - preVat, total, leads };
}
