/** Persist the Phòng filter on Quản lý Phòng KD across reloads. */

export const TEAM_FILTER_STORAGE_KEY = 'vn-team-filter';
export const TEAM_FILTER_PARAM = 'team';

export function readStoredTeamFilter(): string {
  try {
    if (typeof window === 'undefined') return '';
    const q = new URLSearchParams(window.location.search).get(TEAM_FILTER_PARAM);
    if (q && q.trim()) return q.trim();
    return (localStorage.getItem(TEAM_FILTER_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function persistTeamFilter(teamId: string): void {
  try {
    if (typeof window === 'undefined') return;
    if (teamId) localStorage.setItem(TEAM_FILTER_STORAGE_KEY, teamId);
    else localStorage.removeItem(TEAM_FILTER_STORAGE_KEY);
    const url = new URL(window.location.href);
    if (teamId) url.searchParams.set(TEAM_FILTER_PARAM, teamId);
    else url.searchParams.delete(TEAM_FILTER_PARAM);
    window.history.replaceState(window.history.state, '', url);
  } catch { /* ignore quota / private mode */ }
}

/** Prefer the stored/URL id when it is still in the allowed list; else the user's team; else the first choice. */
export function resolveTeamFilter(
  choices: { id: string }[],
  preferred: string,
  fallbackId: string,
): string {
  if (preferred && choices.some((t) => t.id === preferred)) return preferred;
  if (fallbackId && choices.some((t) => t.id === fallbackId)) return fallbackId;
  return choices[0]?.id || '';
}
