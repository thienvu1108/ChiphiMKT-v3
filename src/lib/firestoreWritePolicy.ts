/**
 * Policy for the firestore-proxy "local demo" fallback.
 *
 * In production this MUST stay off: a transient network error used to flip
 * `window.isFirestoreQuotaExceeded`, after which every set/update/delete
 * appeared to succeed in an in-memory mock DB and was never written to
 * Firebase. Enable only with VITE_FIRESTORE_LOCAL_FALLBACK=1 (explicit demo).
 */

export const LOCAL_FALLBACK_WRITE_CODE = 'local-fallback-blocked';

export function localFallbackAllowed(): boolean {
  try {
    return String((import.meta as any).env?.VITE_FIRESTORE_LOCAL_FALLBACK || '') === '1';
  } catch {
    return false;
  }
}

/** True only for genuine Firebase quota / daily-limit errors — not IndexedDB or generic "unavailable". */
export function isFirebaseQuotaError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toLowerCase();
  const msg = String(err.message || err).toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('daily limit') ||
    msg.includes('free daily read units') ||
    msg.includes('free daily write units')
  );
}

export function localFallbackWriteError(op: string): Error {
  const err = new Error(
    `Không lưu được lên máy chủ (${op}). Dữ liệu chưa được ghi nhận. Tải lại trang và thử lại.`
  );
  (err as any).code = LOCAL_FALLBACK_WRITE_CODE;
  return err;
}

/** If local fallback is active but not explicitly allowed, throw so the UI cannot show a false success. */
export function assertServerWritesAllowed(op: string): void {
  if (typeof window === 'undefined') return;
  if (!(window as any).isFirestoreQuotaExceeded) return;
  if (localFallbackAllowed()) return;
  throw localFallbackWriteError(op);
}
