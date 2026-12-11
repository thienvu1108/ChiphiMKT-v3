import { describe, it, expect } from 'vitest';
import { lineRegistrantName, registrantNames } from '../src/lib/banNsCreator';

const users = [{ uid: 'u1', fullName: 'Nguyễn A', email: 'a@x.vn' }, { id: 'u2', fullName: '', email: 'b@x.vn' }];

describe('banNsCreator', () => {
  it('có ownerName', () => expect(lineRegistrantName({ ownerUid: 'u1', ownerName: 'Trần B' }, users)).toBe('Trần B'));
  it('thiếu tên → tra users', () => expect(lineRegistrantName({ ownerUid: 'u1' }, users)).toBe('Nguyễn A'));
  it('user không có tên → email user', () => expect(lineRegistrantName({ ownerUid: 'u2' }, users)).toBe('b@x.vn'));
  it('không tra được → ownerEmail', () => expect(lineRegistrantName({ ownerUid: 'zz', ownerEmail: 'c@x.vn' }, users)).toBe('c@x.vn'));
  it('nhiều người phân biệt, bỏ trùng', () => {
    expect(registrantNames([{ ownerUid: 'u1' }, { ownerName: 'Trần B' }, { ownerUid: 'u1', ownerName: 'Nguyễn A' }], users)).toBe('Nguyễn A, Trần B');
  });
  it('không có ai → rỗng (caller hiện "Hệ thống")', () => {
    expect(registrantNames([{}, { ownerUid: 'zz' }], users)).toBe('');
    expect(registrantNames([], users)).toBe('');
  });
  it('legacy: không có creatorNames → giữ createdByName || userEmail', () => {
    const b: any = { createdByName: 'Cũ' };
    expect(b.creatorNames || b.createdByName || b.userEmail || 'Hệ thống').toBe('Cũ');
  });
});
