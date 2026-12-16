/**
 * MC-21: hook chỉ ĐỌC coreTeam + employeeCodes MỘT lần (getDocs), cache theo c.db (TTL 5 phút) cho nhiều màn dùng chung.
 * Không onSnapshot, không ghi. Lỗi ⇒ { error } (UI tự vô hiệu ô lọc, không vỡ màn).
 */
import { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { buildCoreTeamIndex, type CoreIndex, type CoreDocIn, type CodeDocIn } from '../../lib/vnext/coreTeamIndex';

const TTL_MS = 5 * 60 * 1000;
type Loaded = { index: CoreIndex; coreDocs: CoreDocIn[]; codes: CodeDocIn[] };
type Entry = { at: number; promise: Promise<Loaded>; data?: Loaded };
const cache = new WeakMap<object, Entry>();

export function loadCoreTeamData(db: any): Promise<Loaded> {
  const hit = cache.get(db);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise;
  const entry: Entry = {
    at: Date.now(),
    promise: Promise.all([
      getDocs(collection(db, 'coreTeam')), getDocs(collection(db, 'employeeCodes')),
      // MC-23: danh sách mã nghỉ việc — lỗi quyền / chưa có doc ⇒ rỗng (không làm hỏng màn)
      getDoc(doc(db, 'coreTeamMeta', 'retired')).then((d) => (d.exists() ? (d.data() as any)?.codes : []), () => []),
    ]).then(([cs, es, retiredRaw]) => {
      const coreDocs: CoreDocIn[] = []; cs.forEach((d) => { coreDocs.push({ ...(d.data() as any), id: d.id, projectId: (d.data() as any)?.projectId || d.id }); });
      const codes: CodeDocIn[] = []; es.forEach((d) => { const v: any = d.data(); codes.push({ id: d.id, uid: v.uid, source: v.source, at: v.at, name: typeof v.name === 'string' ? v.name : undefined }); });
      const retired = Array.isArray(retiredRaw) ? retiredRaw.map(String) : [];
      const data = { index: buildCoreTeamIndex(coreDocs, codes, retired), coreDocs, codes };
      entry.data = data;
      return data;
    }),
  };
  entry.promise.catch(() => { if (cache.get(db) === entry) cache.delete(db); }); // lỗi thì không cache
  cache.set(db, entry);
  return entry.promise;
}

/** MC-22: xoá cache sau khi Admin áp dụng đối chiếu Mã NV để lần đọc sau lấy dữ liệu mới. */
export function clearCoreTeamCache(db: any): void { cache.delete(db); }

export function useCoreTeamIndex(c: { db: any }, enabled: boolean): { index: CoreIndex | null; coreDocs: CoreDocIn[]; codes: CodeDocIn[]; loaded: boolean; error: boolean } {
  const cached = enabled ? cache.get(c.db)?.data : undefined;
  const [state, setState] = useState<{ data?: Loaded; error: boolean; loaded: boolean }>({ data: cached, error: false, loaded: !!cached });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadCoreTeamData(c.db).then((data) => alive && setState({ data, error: false, loaded: true }), () => alive && setState({ error: true, loaded: true }));
    return () => { alive = false; };
  }, [c.db, enabled]);
  const d = enabled ? state.data : undefined;
  return { index: d?.index ?? null, coreDocs: d?.coreDocs ?? [], codes: d?.codes ?? [], loaded: enabled && state.loaded, error: enabled && state.error };
}
