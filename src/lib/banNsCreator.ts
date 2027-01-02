/** Ngân sách Ban — xác định tên người đăng ký cho dòng gộp từ ns_lines. Pure (không đọc Firestore). */

type LineLike = { ownerUid?: string; ownerName?: string; ownerEmail?: string };
type UserLike = { uid?: string; id?: string; fullName?: string; displayName?: string; email?: string };

/** Tên người đăng ký của 1 dòng ns_lines: ownerName → tra users theo ownerUid → ownerEmail. Rỗng nếu không xác định. */
export function lineRegistrantName(line: LineLike, users: UserLike[] = []): string {
  const direct = String(line?.ownerName || '').trim();
  if (direct) return direct;
  const uid = line?.ownerUid;
  if (uid) {
    const u = (users || []).find((x) => x && (x.uid === uid || x.id === uid));
    const n = String(u?.fullName || u?.displayName || '').trim();
    if (n) return n;
    const ue = String(u?.email || '').trim();
    if (ue) return ue;
  }
  return String(line?.ownerEmail || '').trim();
}

/** Tên phân biệt (giữ thứ tự xuất hiện) của các dòng, nối bằng ", ". Rỗng nếu không ai → caller hiện "Hệ thống". */
export function registrantNames(lines: LineLike[], users: UserLike[] = []): string {
  const seen = new Set<string>();
  for (const l of lines || []) {
    const n = lineRegistrantName(l, users);
    if (n) seen.add(n);
  }
  return [...seen].join(', ');
}
