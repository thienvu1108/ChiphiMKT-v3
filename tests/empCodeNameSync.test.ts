import { describe, it, expect } from 'vitest';
import { planNameSync } from '../lib/vnext/empCodeNameSync';

const users = [{ uid: 'u1', fullName: 'Người Mẫu 01' }, { uid: 'u2', displayName: 'Người Mẫu 02' }, { uid: 'u3' }, { uid: 'u4', fullName: 'Người Mẫu 04' }];
describe('planNameSync', () => {
  it('chỉ mã có uid, ngoài Core, chưa có tên, user có họ tên', () => {
    const docs = [
      { id: 'MH0001', uid: 'u1' }, { id: 'MH0002', uid: 'u2' }, { id: 'MH0003', uid: 'u3' },
      { id: 'MH0004', uid: 'u4', name: 'Đã có' }, { id: 'MH0005', uid: 'u1' }, { id: 'MH0006' }, { id: 'MH0007', uid: 'ux' },
    ];
    expect(planNameSync(docs, new Set(['MH0005']), users)).toEqual([{ code: 'MH0001', name: 'Người Mẫu 01' }, { code: 'MH0002', name: 'Người Mẫu 02' }]);
  });
  it('fullName ưu tiên hơn displayName; mã Core viết thường vẫn nhận', () => {
    expect(planNameSync([{ id: 'MH0001', uid: 'a' }], ['mh0001'], [{ uid: 'a', fullName: 'X' }])).toEqual([]);
    expect(planNameSync([{ id: 'MH0001', uid: 'a' }], [], [{ uid: 'a', fullName: ' F ', displayName: 'D' }])).toEqual([{ code: 'MH0001', name: 'F' }]);
  });
  it('rỗng', () => expect(planNameSync([], [], [])).toEqual([]));
});
