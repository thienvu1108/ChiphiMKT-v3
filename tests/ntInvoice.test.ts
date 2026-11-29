import { describe, expect, it } from 'vitest';
import { hasInvoiceChannels, invoiceChannels, invoiceDebt, invoiceTotal } from '../lib/vnext/ntInvoice';
import { channelValue } from '../lib/vnext/ntReport';
import { buildCostBreakdownsOfRecord, buildInvoicePayload, getRowComputed } from '../src/components/acceptance/acceptanceUtils';

const november = {
  hoaDonFb: 11_748_422,
  hoaDonTong: 11_748_422,
  hoaDonTien: 0,
  hoaDonNo: -12_420_392,
  grandTotal: 12_420_392,
  cnFb: 12_420_392,
};

describe('MC-12 invoice amounts', () => {
  it('recomputes November amounts from channels for the view, payload and report', () => {
    const comp = getRowComputed(november);
    expect(hasInvoiceChannels(november)).toBe(true);
    expect(invoiceTotal(november)).toBe(11_748_422);
    expect(invoiceDebt(november, november.grandTotal)).toBe(-671_970);
    expect(comp).toMatchObject({
      grandTotal: 12_420_392,
      hoaDonTien: 11_748_422,
      hoaDonTong: 11_748_422,
      hoaDonNo: -671_970,
      chenhLechHD: 671_970,
    });
    expect(channelValue(november, 'hoaDonTien')).toBe(11_748_422);
    expect(channelValue(november, 'hoaDonNo')).toBe(-671_970);

    const withStaleLegacy = { ...november, hoaDonTien: 99, hoaDonLines: [{ amount: 99 }] };
    const breakdowns = buildCostBreakdownsOfRecord(withStaleLegacy);
    expect(breakdowns.hoaDonTien).toBeUndefined();
    expect(buildInvoicePayload(withStaleLegacy, getRowComputed(withStaleLegacy), breakdowns)).toMatchObject({
      hoaDonFb: 11_748_422,
      hoaDonTien: 11_748_422,
      hoaDonTong: 11_748_422,
      hoaDonNo: -671_970,
      hoaDonLines: [],
    });
  });

  it('keeps the legacy amount when all channels are absent or empty', () => {
    const row = { hoaDonTien: 5_000_000, hoaDonFb: 0, hoaDonZalo: '0', hoaDonGoogle: '' };
    expect(hasInvoiceChannels(row)).toBe(false);
    expect(invoiceTotal(row)).toBe(5_000_000);
    expect(getRowComputed(row).hoaDonTong).toBe(5_000_000);
    expect(channelValue({ ...row, totalCost: 6_000_000 }, 'hoaDonNo')).toBe(-1_000_000);
  });

  it('sums legacy lines and gives an edited formula precedence', () => {
    const row = { hoaDonTien: 0, hoaDonLines: [{ amount: 3e6 }, { amount: 2e6 }] };
    expect(invoiceTotal(row)).toBe(5_000_000);
    const edited = { ...row, hoaDonTien: '1m (Facebook) + 500k' };
    expect(invoiceTotal(edited)).toBe(1_500_000);
    expect(buildInvoicePayload(edited, getRowComputed(edited), buildCostBreakdownsOfRecord(edited)).hoaDonLines)
      .toEqual([{ amount: 1_000_000, note: 'Facebook' }, { amount: 500_000, note: '' }]);
  });

  it('parses formatted amounts and formulas with the same rules as acceptance', () => {
    const row = { hoaDonFb: '1.000.000', hoaDonZalo: '1000000+500000', hoaDonGoogle: '2m (Google); -500k' };
    expect(invoiceChannels(row)).toMatchObject({ hoaDonFb: 1_000_000, hoaDonZalo: 1_500_000, hoaDonGoogle: 1_500_000 });
    expect(invoiceTotal(row)).toBe(4_000_000);
    expect(getRowComputed(row).hoaDonTien).toBe(4_000_000);
    expect(channelValue(row, 'hoaDonTien')).toBe(4_000_000);
  });
});
