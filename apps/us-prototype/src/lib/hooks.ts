import { useEffect, useRef, useState, useCallback } from 'react';
import { dur } from './demo';

export function useHashPath() {
  const get = () => (window.location.hash.replace(/^#/, '').split('?')[0] || '/');
  const [path, setPath] = useState(get);
  useEffect(() => { const f = () => setPath(get()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return path;
}

/** Runs async scripted sequences; cancels timers on unmount. Marks <body data-busy> while running so recorders can wait. */
export function useRunner() {
  const alive = useRef(true);
  const timers = useRef<number[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; timers.current.forEach(clearTimeout); timers.current = []; document.body.removeAttribute('data-busy'); };
  }, []);
  const wait = useCallback((ms: number) => new Promise<void>((res, rej) => {
    const t = window.setTimeout(() => alive.current ? res() : rej(new Error('unmounted')), dur(ms));
    timers.current.push(t);
  }), []);
  const run = useCallback(async (fn: (w: typeof wait) => Promise<void>) => {
    setBusy(true); document.body.setAttribute('data-busy', '1');
    try { await fn(wait); } catch { /* unmounted */ }
    finally { if (alive.current) { setBusy(false); document.body.removeAttribute('data-busy'); } }
  }, [wait]);
  return { run, busy, wait };
}

/** Count from a to b over ms (deterministic easing). */
export function useCountUp(target: number, ms = 900, start = 0, active = true) {
  const [v, setV] = useState(active ? start : target);
  useEffect(() => {
    if (!active) { setV(start); return; }
    const d = dur(ms); const t0 = performance.now(); let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / d); const e = 1 - Math.pow(1 - k, 3); setV(start + (target - start) * e); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [target, ms, start, active]);
  return v;
}
