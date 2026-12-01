import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  isFirebaseQuotaError,
  localFallbackAllowed,
  localFallbackWriteError,
  assertServerWritesAllowed,
  LOCAL_FALLBACK_WRITE_CODE,
} from '../src/lib/firestoreWritePolicy';

describe('firestoreWritePolicy', () => {
  const orig = (globalThis as any).window;

  beforeEach(() => {
    (globalThis as any).window = { isFirestoreQuotaExceeded: false };
  });

  afterEach(() => {
    if (orig === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = orig;
  });

  it('does not treat unavailable or IndexedDB quota as a Firebase quota error', () => {
    expect(isFirebaseQuotaError({ code: 'unavailable', message: 'the client is offline' })).toBe(false);
    expect(isFirebaseQuotaError({ name: 'QuotaExceededError', message: 'QuotaExceededError: localStorage' })).toBe(false);
    expect(isFirebaseQuotaError({ message: 'connection exhausted retries' })).toBe(false);
  });

  it('recognises genuine Firebase resource-exhausted errors', () => {
    expect(isFirebaseQuotaError({ code: 'resource-exhausted' })).toBe(true);
    expect(isFirebaseQuotaError({ message: 'Free daily read units quota exceeded' })).toBe(true);
  });

  it('local fallback is off by default', () => {
    expect(localFallbackAllowed()).toBe(false);
  });

  it('blocks writes once the session flag is set, so the UI cannot report a false success', () => {
    (globalThis as any).window.isFirestoreQuotaExceeded = true;
    expect(() => assertServerWritesAllowed('setDoc')).toThrow(/chưa được ghi nhận/);
    try {
      assertServerWritesAllowed('setDoc');
    } catch (e: any) {
      expect(e.code).toBe(LOCAL_FALLBACK_WRITE_CODE);
    }
  });

  it('does not throw when the flag is off', () => {
    expect(() => assertServerWritesAllowed('setDoc')).not.toThrow();
  });

  it('localFallbackWriteError has a stable code', () => {
    expect((localFallbackWriteError('updateDoc') as any).code).toBe(LOCAL_FALLBACK_WRITE_CODE);
  });
});
