import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NtCardCoInfo } from '../src/components/acceptance/NtCoGroup';
import { ntGroupOfRow } from '../src/components/acceptance/acceptanceUtils';
import { buildCoreTeamIndex } from '../lib/vnext/coreTeamIndex';

const idx = buildCoreTeamIndex([{ projectId: 'p1', members: [{ code: 'MH0001', name: 'Người Mẫu 01' }] }] as any, [{ id: 'MH0001', uid: 'u1' }, { id: 'MH0009', uid: 'u9' }] as any);
const co = [{ code: 'MH0001', name: 'Người Mẫu 01', hasAccount: true }];
const row = { implementerUid: 'u9', projectId: 'p1', month: '01.2027', coMembers: co };
const h = (p: any) => renderToStaticMarkup(React.createElement(NtCardCoInfo, p));

describe('NtCardCoInfo (thẻ mobile Nghiệm thu)', () => {
  it('kỳ 2027-01 có nhóm hỗn hợp: từng người + badge + chip', () => {
    const g = ntGroupOfRow(idx, row, [], [])!;
    const out = h({ coreKey: 'core', group: g.group, coMembers: g.coMembers, text: '' });
    expect(out).toContain('Người cùng triển khai:'); expect(out).toContain('Người Mẫu 01 (MH0001)');
    expect(out).toContain('nt-co-member'); expect(out).toContain('Core team');
    expect(out).toContain('Nhóm hỗn hợp'); expect(out).toContain('Core nhờ người cùng');
  });
  it('kỳ cũ chỉ có chữ: «Người cùng triển khai: <chữ>», không badge nhóm', () => {
    const out = h({ coreKey: '', group: null, coMembers: [], text: 'Tên Cũ' });
    expect(out).toContain('Người cùng triển khai:'); expect(out).toContain('Tên Cũ'); expect(out).not.toContain('Core team');
  });
  it('không dữ liệu ⇒ rỗng', () => {
    expect(h({ coreKey: '', group: null, coMembers: [], text: '' })).toBe('');
  });
});
