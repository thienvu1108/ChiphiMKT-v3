import { describe, it, expect } from 'vitest';
import { resolveTeamFilter } from '../lib/vnext/teamFilter';

const choices = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

describe('resolveTeamFilter', () => {
  it('keeps the stored Phòng when it is still in the list', () => {
    expect(resolveTeamFilter(choices, 'c', 'a')).toBe('c');
  });
  it('falls back to the user team when stored id is gone', () => {
    expect(resolveTeamFilter(choices, 'gone', 'b')).toBe('b');
  });
  it('falls back to the first choice when nothing matches', () => {
    expect(resolveTeamFilter(choices, 'gone', 'nope')).toBe('a');
  });
  it('returns empty when there are no choices yet (teams still loading)', () => {
    expect(resolveTeamFilter([], 'c', 'a')).toBe('');
  });
});
