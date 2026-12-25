import { expect, it } from 'vitest';
import { formatMemberLabel, resolveUnit } from '../lib/vnext/memberUnitLabel';

it.each([
  [' An ', ' KD 01 ', 'An · KD 01'],
  ['An', '', 'An'],
  ['', 'Khối Bắc', 'Mã MH123 · Khối Bắc'],
  [' ', '', 'Mã MH123'],
])('formats name "%s" with unit "%s"', (name, unitLabel, expected) => {
  expect(formatMemberLabel({ code: 'MH123', name, unitLabel })).toBe(expected);
});

it.each([
  [{ teamName: 'Phòng KD 01', teamCode: 'P1', blockName: 'Khối Bắc', blockCode: 'K1' }, 'team', 'Phòng KD 01'],
  [{ teamCode: 'P9', blockName: 'Khối Bắc' }, 'team', 'Phòng P9'],
  [{ blockName: 'Khối Bắc', blockCode: 'K1' }, 'block', 'Khối Bắc'],
  [{ blockCode: 'K9' }, 'block', 'Khối K9'],
  [{}, '', ''],
] as const)('resolves unit %j', (input, unitKind, unitLabel) => {
  expect(resolveUnit(input)).toEqual({ unitKind, unitLabel });
});
