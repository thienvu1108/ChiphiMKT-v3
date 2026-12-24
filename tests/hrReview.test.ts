import { expect, it } from 'vitest';
import { ambiguousReason, batches, planReview, reviewRows } from '../lib/vnext/hrReview';
import type { HrConflictDoc } from '../lib/vnext/hrStaff';

const row = (id: string, code = id, uid = id, kind = 'code', reason = ambiguousReason) =>
  ({ id, code, uid, kind, reason, status: 'pending', hrValue: 'Hà', userValue: 'Đức' } as HrConflictDoc);
const docs = [row('a'), row('b', 'a'), row('c', 'c', 'b'), row('d'),
  ...['code', 'cccd', 'name', 'phone', 'new'].map(k => row(k, k, k, k, 'diff'))];
const search = (q: string) => reviewRows(docs, q, d => d.id === 'a' ? 'Nguyễn Phong abc@example.com' : '');
it('classifies against all pending rows before accent-insensitive search', () => {
  expect(search('').map(d => d.category)).toEqual(['multiple_accounts', 'multiple_accounts', 'multiple_accounts',
    'code_match', 'code', 'cccd', 'name', 'phone', 'other']);
  for (const q of ['nguyen', 'ABC@']) expect(search(q).map(d => d.category)).toEqual(['multiple_accounts']);
  for (const q of ['duc', 'ha']) expect(search(q)).toHaveLength(docs.length);
  expect(search('phone')).toHaveLength(1);
});
it('limits selection to visible rows, skips ambiguous assignments and batches 198 ids', () => {
  const rows = search('').slice(2, 5);
  const selected = new Set(docs.map(d => d.id));
  expect(planReview(rows, selected, 'apply_hr')).toMatchObject({ all: true, ids: ['code'], skipped: [{ id: 'c' }, { id: 'd' }] });
  expect(planReview(rows, selected, 'keep_user').ids).toEqual(['c', 'd', 'code']);
  expect(planReview(rows, new Set(['c']), 'keep_user').all).toBe(false);
  const ids = Array.from({ length: 198 }, (_, i) => String(i));
  expect(batches(ids).map(b => b.length)).toEqual([50, 50, 50, 48]);
  expect(batches(ids).flat()).toEqual(ids);
});
