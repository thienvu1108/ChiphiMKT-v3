import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { AcceptanceFooter } from '../src/components/acceptance/AcceptanceFooter';
import { AcceptanceRow } from '../src/components/acceptance/AcceptanceRow';
import { AcceptanceTableHeader } from '../src/components/acceptance/AcceptanceTableHeader';
import { HOA_DON_CHANNEL_FIELDS } from '../lib/vnext/ntInvoice';

function cells(markup: string, tag: 'td' | 'th') {
  return [...markup.matchAll(new RegExp(`<${tag}\\b([^>]*)>(.*?)</${tag}>`, 'gs'))].map(([, attrs, html]) => ({
    colSpan: Number(attrs.match(/\bcolspan="(\d+)"/i)?.[1] ?? 1),
    rowSpan: Number(attrs.match(/\browspan="(\d+)"/i)?.[1] ?? 1),
    classes: attrs.match(/\bclass="([^"]*)"/)?.[1].split(/\s+/) ?? [],
    html,
  }));
}

it('aligns the November header, view row and totals across all 31 columns', () => {
  const noop = () => {};
  const formatCurrency = (amount: number) => amount.toLocaleString('vi-VN');
  const item = {
    id: 'november',
    month: '2026-11',
    caNhanFb: 12_420_392,
    ...Object.fromEntries(HOA_DON_CHANNEL_FIELDS.map((field, index) => [field, index + 1])),
    hoaDonFb: 11_748_422,
  };
  const header = renderToStaticMarkup(createElement(AcceptanceTableHeader, {
    newLayout: true, sortConfig: { key: null, direction: null }, onSort: noop,
    selectedAcceptanceIds: [], onSelectAll: noop, isAllSelected: false,
  }));
  const row = renderToStaticMarkup(createElement(AcceptanceRow, {
    newLayout: true, item, index: 0, isSelected: false, isEditing: false,
    teams: [], projects: [], blocks: [], monthsList: [], formatCurrency,
    onSelectRow: noop, onStartEdit: noop, onCancelEdit: noop, onSaveEdit: noop,
    onOpenCalculator: noop, onDelete: noop, onOpenHistory: noop,
    renderBreakdownTooltip: formatCurrency,
  }));
  const footer = renderToStaticMarkup(createElement(AcceptanceFooter, {
    newLayout: true, records: [item, { hoaDonFb: 1 }], formatCurrency,
  }));

  const [top, bottom] = [...header.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs)].map(([, html]) => cells(html, 'th'));
  const body = cells(row, 'td');
  const totals = cells(footer, 'td');
  const width = (entries: typeof top) => entries.reduce((sum, cell) => sum + cell.colSpan, 0);
  expect([top.length, bottom.length, body.length, totals.length]).toEqual([16, 17, 31, 24]);
  expect(width(top)).toBe(31);
  expect(width(top.filter((cell) => cell.rowSpan === 2)) + width(bottom)).toBe(31);
  expect(width(body)).toBe(31);
  expect(width(totals)).toBe(31);
  expect(totals[0].colSpan).toBe(7);
  const stickyCells = totals.filter((cell) => cell.classes.some((name) => /(?:^|:)sticky$/.test(name)));
  expect(stickyCells).toEqual(totals.slice(-1));
  expect(stickyCells[0].classes).toContain('md:right-0');
  expect(totals[0].html).toMatch(/^<div class="sticky left-2 inline-block text-left"><div data-testid="vn-acc-footer-total">/);

  const group = top.findIndex((cell) => cell.html === 'TIỀN TRÊN HÓA ĐƠN');
  expect(group).toBeGreaterThanOrEqual(0);
  const beforeGroup = top.slice(0, group);
  const invoiceColumn = width(beforeGroup);
  expect(invoiceColumn).toBe(19);
  const childColumn = width(beforeGroup.filter((cell) => cell.rowSpan === 1));
  expect(bottom.slice(childColumn).map((cell) => cell.html))
    .toEqual(['FACEBOOK', 'ZALO', 'TIKTOK', 'GOOGLE ADS', 'ĐĂNG TIN', 'UCALL', 'NATIVE ADS', 'KHÁC']);
  const expandedTotals = totals.flatMap((cell) => Array<string>(cell.colSpan).fill(cell.html));
  const expected = HOA_DON_CHANNEL_FIELDS.map((field) => formatCurrency(item[field]));
  expect(body.slice(invoiceColumn, invoiceColumn + expected.length).map((cell) => cell.html)).toEqual(expected);
  expect(expandedTotals.slice(invoiceColumn, invoiceColumn + expected.length))
    .toEqual(['11.748.423', ...expected.slice(1)]);
});
