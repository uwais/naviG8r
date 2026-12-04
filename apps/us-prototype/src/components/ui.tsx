import { ReactNode } from 'react';
import { X, FlaskConical, ShieldCheck } from 'lucide-react';
import { JourneyMeta } from '../data/journeys';

export function Badge({ tone = 'gray', children, testid, title }: { tone?: string; children: ReactNode; testid?: string; title?: string }) {
  return <span className={`badge b-${tone}`} data-testid={testid} title={title}>{children}</span>;
}
export function R2({ label = 'R2 preview' }: { label?: string }) {
  return <span className="badge b-r2" title="Planned for Release 2 (Jul–Dec 2027). Not in R1."><FlaskConical size={12} />{label}</span>;
}
export function Core({ label = 'R1 core' }: { label?: string }) {
  return <span className="badge b-core" title="In Release 1 pilot scope (Feb–Jun 2027)"><ShieldCheck size={12} />{label}</span>;
}
export function V({ level }: { level: 0 | 1 | 2 }) {
  const t = ['Reported by one party', 'Recorded by a system', 'Corroborated by two independent sources'][level];
  return <span className={`vlevel v${level}`} title={t}>V{level}</span>;
}
export function Card({ title, right, children, className = '', bodyClass = 'card-b', icon, testid, style }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; icon?: ReactNode; testid?: string; style?: React.CSSProperties }) {
  return (
    <section className={`card ${className}`} data-testid={testid} style={style}>
      {title && <div className="card-h">{icon}<h3>{title}</h3>{right && <div className="r">{right}</div>}</div>}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}
export function JourneyHeader({ j, right }: { j: JourneyMeta; right?: ReactNode }) {
  return (
    <div className="jhead" data-testid={`journey-${j.id}`}>
      <div>
        <div className="eyebrow">Journey {j.id} · {j.persona} · {j.epics.join(' / ')}</div>
        <h1>{j.title}</h1>
        <div className="sub">{j.summary}</div>
      </div>
      <div className="meta">
        {j.release === 'core' && <Core />}
        {j.release === 'r2' && <R2 />}
        {j.release === 'mixed' && <><Core /><R2 /></>}
        {right}
      </div>
    </div>
  );
}
export function Modal({ title, onClose, children, footer, width = 560, testid }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number; testid?: string }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{ width }} onClick={e => e.stopPropagation()} data-testid={testid}>
        <div className="mh"><h3>{title}</h3><button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={onClose} data-testid="modal-close"><X size={16} /></button></div>
        <div className="mb">{children}</div>
        {footer && <div className="mf">{footer}</div>}
      </div>
    </div>
  );
}
export function Drawer({ title, onClose, children, testid, width = 520 }: { title: ReactNode; onClose: () => void; children: ReactNode; testid?: string; width?: number }) {
  return (
    <div className="drawer" style={{ width }} data-testid={testid}>
      <div className="dh"><h3>{title}</h3><button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={onClose} data-testid="drawer-close"><X size={16} /></button></div>
      <div className="db">{children}</div>
    </div>
  );
}
export function Kpi({ l, v, d, tone }: { l: string; v: ReactNode; d?: ReactNode; tone?: string }) {
  return <div className="kpi"><div className="l">{l}</div><div className="v" style={tone ? { color: `var(--${tone})` } : undefined}>{v}</div>{d && <div className="d">{d}</div>}</div>;
}
export function Hash({ h }: { h: string }) { return <span className="mono" style={{ color: '#5B6B7F' }}>{h.slice(0, 6)}…{h.slice(-4)}</span>; }
