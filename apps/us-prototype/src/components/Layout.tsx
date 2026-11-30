import { ReactNode } from 'react';
import { Bot, CalendarClock, LayoutDashboard, Timer, BookLock, Scale, Siren, ChartLine, Terminal, Cpu, Plug, SlidersHorizontal, Building2, ChevronDown, Info, CircleCheck } from 'lucide-react';
import { Wordmark } from './Wordmark';
import { JOURNEYS } from '../data/journeys';
import { useStore } from '../lib/store';
import { isDemo } from '../lib/demo';

const ICONS = [Bot, CalendarClock, LayoutDashboard, Timer, BookLock, Scale, Siren, ChartLine, Terminal, Cpu];

export function Layout({ path, user, clock, children }: { path: string; user: { name: string; role: string; initials: string }; clock: string; children: ReactNode }) {
  const { toasts } = useStore();
  return (
    <div className={`app ${isDemo ? 'demo' : ''}`}>
      <nav className="nav">
        <div className="brand"><Wordmark /></div>
        <a href="#/" className={path === '/' ? 'active' : ''} data-testid="nav-home"><LayoutDashboard size={17} />Overview</a>
        <div className="sect">Journeys</div>
        {JOURNEYS.map((j, i) => { const I = ICONS[i]; return (
          <a key={j.id} href={`#/j/${j.id}`} className={path === `/j/${j.id}` ? 'active' : ''} data-testid={`nav-j${j.id}`}><I size={17} />{j.nav}<span className="num">{String(j.id).padStart(2, '0')}</span></a>
        ); })}
        <div className="sect">Platform</div>
        <a href="#/integrations" className={path === '/integrations' ? 'active' : ''} data-testid="nav-integrations"><Plug size={17} />Integrations</a>
        <a href="#/settings" className={path === '/settings' ? 'active' : ''} data-testid="nav-settings"><SlidersHorizontal size={17} />Autonomy &amp; policy</a>
        <div className="foot">Tenant: Reference 3PL (fictitious)<br />Region: US-West · Console v0.3 prototype</div>
      </nav>
      <div className="main">
        <header className="topbar">
          <div className="site" data-testid="site-switcher"><Building2 size={18} color="#5B6B7F" />Reference 3PL DC <small>· REF-DC-01 · 200 truck visits/day</small><ChevronDown size={15} color="#8A97A8" /></div>
          <span className="protobadge" data-testid="proto-badge"><Info size={12} />Prototype · synthetic data</span>
          <div className="spacer" />
          <span className="badge b-green"><CircleCheck size={12} />Feeds healthy · 6/6</span>
          <span className="clock" data-testid="sim-clock">{clock}</span>
          <div className="user"><div className="avatar">{user.initials}</div><div>{user.name}<small>{user.role}</small></div></div>
        </header>
        <main className="content" data-testid="content">{children}</main>
        <footer className="footer">
          <span className="protobadge">Prototype · synthetic data</span>
          <span>All sites, carriers, trailers and people are fictitious. Partner systems shown generically. No live robots, vehicles or US customers. SOC 2: readiness in progress, not certified.</span>
          <span style={{ marginLeft: 'auto' }}>{isDemo ? 'Demo mode' : 'Interactive'} · NaviG8r US buildout v3.2</span>
        </footer>
      </div>
      <div className="toasts">{toasts.map(t => <div key={t.id} className="toast" data-testid="toast"><CircleCheck size={16} color={t.tone === 'warn' ? '#F5B544' : '#2BC4B6'} />{t.text}</div>)}</div>
    </div>
  );
}
