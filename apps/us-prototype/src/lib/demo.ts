// Demo-mode helpers: deterministic timing, query params, reset.
function allParams(): URLSearchParams {
  const p = new URLSearchParams(window.location.search);
  const h = window.location.hash;
  const qi = h.indexOf('?');
  if (qi >= 0) new URLSearchParams(h.slice(qi + 1)).forEach((v, k) => p.set(k, v));
  return p;
}
export const params = allParams();
export const isDemo = params.get('demo') === '1';
export const STORAGE_PREFIX = 'n8r.';

export function handleReset() {
  if (allParams().get('reset') === '1') {
    Object.keys(localStorage).filter(k => k.startsWith(STORAGE_PREFIX)).forEach(k => localStorage.removeItem(k));
    sessionStorage.clear();
    // strip reset=1 so a reload doesn't keep wiping
    const url = new URL(window.location.href);
    url.searchParams.delete('reset');
    let hash = url.hash.replace(/([?&])reset=1&?/, '$1').replace(/[?&]$/, '');
    window.history.replaceState(null, '', url.pathname + url.search + hash);
  }
}

/** Scaled duration. Demo mode is faster and fixed; there is no randomness anywhere in the app. */
export function dur(ms: number) { return isDemo ? Math.round(ms * 0.5) : ms; }
export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, dur(ms)));

export function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(STORAGE_PREFIX + key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; }
}
export function save(key: string, v: unknown) { localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(v)); }
