import { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { load, save } from './demo';

export type Level = 'L0' | 'L1' | 'L2' | 'L3';
export const ACTION_TYPES: { id: string; risk: 'low' | 'medium' | 'high'; note: string }[] = [
  { id: 'query_state', risk: 'low', note: 'Read-only' },
  { id: 'explain_event', risk: 'low', note: 'Read-only' },
  { id: 'request_eta', risk: 'low', note: 'Templated message to approved dispatcher' },
  { id: 'propose_appointment', risk: 'medium', note: 'Proposal only' },
  { id: 'reschedule_appointment', risk: 'high', note: 'Changes appointments: stays at L2 max through Phase 2' },
  { id: 'confirm_arrival', risk: 'medium', note: 'Writes to journey record' },
  { id: 'stage_dock_resources', risk: 'medium', note: 'Labor / door staging' },
  { id: 'release_trailer', risk: 'high', note: 'Physical release: approved action only' },
  { id: 'dispatch_yard_move', risk: 'high', note: 'Partner yard truck move: R2 preview' },
  { id: 'flag_exception', risk: 'low', note: 'Opens exception' },
  { id: 'build_detention_evidence', risk: 'low', note: 'Generated from record' },
  { id: 'send_carrier_notice', risk: 'medium', note: 'Approved templates only' },
  { id: 'escalate_to_human', risk: 'low', note: 'Owner + deadline required' },
];
const DEFAULT_LADDER: Record<string, Level> = Object.fromEntries(ACTION_TYPES.map(a => [a.id, (a.id === 'query_state' || a.id === 'explain_event') ? 'L0' : 'L1'])) as Record<string, Level>;

type Toast = { id: number; text: string; tone?: 'ok' | 'info' | 'warn' };
type Ctx = {
  ladder: Record<string, Level>; setLevel: (a: string, l: Level) => void;
  toasts: Toast[]; toast: (text: string, tone?: Toast['tone']) => void;
};
const C = createContext<Ctx>(null as unknown as Ctx);
let tid = 1;
export function StoreProvider({ children }: { children: ReactNode }) {
  const [ladder, setLadder] = useState<Record<string, Level>>(() => ({ ...DEFAULT_LADDER, ...load('ladder', {}) }));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const setLevel = useCallback((a: string, l: Level) => setLadder(p => { const n = { ...p, [a]: l }; save('ladder', n); return n; }), []);
  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = tid++; setToasts(p => [...p.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3800);
  }, []);
  return <C.Provider value={{ ladder, setLevel, toasts, toast }}>{children}</C.Provider>;
}
export const useStore = () => useContext(C);
