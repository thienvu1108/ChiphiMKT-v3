import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CoGroupCell, CoGroupBlock, hasGroupInfo } from '../src/vnext/CoreTeamBits';
import { CoMembersField } from '../src/vnext/CoMembersField';
import { buildCoreTeamIndex } from '../lib/vnext/coreTeamIndex';

const idx = buildCoreTeamIndex([{ projectId: 'p1', members: [{ code: 'MH0001', name: 'Người Mẫu 01' }] }] as any, [{ id: 'MH0001', uid: 'u1' }, { id: 'MH0009', uid: 'u9' }] as any);
const line = (o: any = {}) => ({ period: '2027-01', ownerUid: 'u9', ownerName: 'Chủ Mẫu 09', projectId: 'p1', coMembers: [{ code: 'MH0001', name: 'Người Mẫu 01', hasAccount: true }], ...o });
const html = (el: any) => renderToStaticMarkup(el);

describe('CoGroupCell', () => {
  it('nhóm hỗn hợp: từng người + badge + chip', () => {
    const h = html(React.createElement(CoGroupCell, { line: line(), index: idx, ownerName: 'Chủ Mẫu 09' }));
    expect(h.replace(/<[^>]+>/g, '')).toContain('Người Mẫu 01 · MH0001'); expect(h).toContain('whitespace-nowrap" data-testid="vn-co-group-code">MH0001'); expect(h).toContain('Core team'); expect(h).toContain('Ngoài Core team');
    expect(h).toContain('Nhóm hỗn hợp'); expect(h).toContain('Core nhờ người cùng');
  });
  it('chỉ chữ cũ kỳ 2027-01 ⇒ chip «cũ»; kỳ 2026-12 không chip', () => {
    expect(html(React.createElement(CoGroupCell, { line: line({ coMembers: undefined, coImplementer: 'Tên Cũ' }), index: idx }))).toContain('cũ');
    expect(html(React.createElement(CoGroupCell, { line: line({ period: '2026-12', coMembers: undefined, coImplementer: 'Tên Cũ' }), index: idx }))).not.toContain('>cũ<');
  });
  it('không index ⇒ không badge, không crash; hasGroupInfo/Block', () => {
    const h = html(React.createElement(CoGroupCell, { line: line(), index: null }));
    expect(h).not.toContain('Core team');
    expect(hasGroupInfo(line({ coMembers: [], coImplementer: '' }))).toBe(false);
    expect(html(React.createElement(CoGroupBlock, { line: line({ coMembers: [] }), index: idx }))).toBe('');
  });
});

describe('CoMembersField', () => {
  it('render nhóm n/3 + cảnh báo hỗn hợp theo dự án', () => {
    const members = [{ code: 'MH0001', name: 'Người Mẫu 01', hasAccount: true }];
    const h = html(React.createElement(CoMembersField, { index: idx, loaded: true, projectId: 'p1', projectName: 'Dự án Mẫu', ownerCode: 'MH0009', ownerName: 'Chủ Mẫu 09', members, onChange: () => {} }));
    expect(h).toContain('Nhóm: 2/3 người (gồm bạn)'); expect(h).toContain('Nhập Mã NV, vd MH0000'); expect(h).toContain('Dự án Mẫu'); expect(h).toContain('Nhóm có cả người trong và ngoài Core team');
  });
  it('chưa chọn dự án ⇒ không cảnh báo; đủ 2 người ⇒ khoá ô nhập', () => {
    const members = [{ code: 'MH0001', name: '', hasAccount: false }, { code: 'MH0002', name: '', hasAccount: false }];
    const h = html(React.createElement(CoMembersField, { index: idx, loaded: true, projectId: '', projectName: '', ownerCode: 'MH0009', ownerName: 'X', members, onChange: () => {} }));
    expect(h).not.toContain('Nhóm có cả người'); expect(h).toContain('Nhóm đã đủ 3 người'); expect(h).toContain('disabled');
  });
});
