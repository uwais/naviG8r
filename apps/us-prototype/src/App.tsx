import { useEffect } from 'react';
import { Layout } from './components/Layout';
import { StoreProvider } from './lib/store';
import { useHashPath } from './lib/hooks';
import { JOURNEYS } from './data/journeys';
import Home from './journeys/Home';
import J1 from './journeys/J1';
import J2 from './journeys/J2';
import J3 from './journeys/J3';
import J4 from './journeys/J4';
import J5 from './journeys/J5';
import J6 from './journeys/J6';
import J7 from './journeys/J7';
import J8 from './journeys/J8';
import J9 from './journeys/J9';
import J10 from './journeys/J10';
import Integrations from './journeys/Integrations';
import Settings from './journeys/Settings';

const PAGES: Record<number, () => JSX.Element> = { 1: J1, 2: J2, 3: J3, 4: J4, 5: J5, 6: J6, 7: J7, 8: J8, 9: J9, 10: J10 };
const CLOCK: Record<string, string> = { '/j/7': 'Scenario · Tue Apr 27 2027 · 05:45 PT', '/j/8': 'Scenario · Mon May 3 2027 · 09:10 PT', '/j/4': 'Scenario · Tue Apr 27 2027 · 13:05 PT', '/j/5': 'Scenario · Tue Apr 27 2027 · 13:05 PT', '/j/6': 'Scenario · Wed Apr 28 2027 · 09:20 PT', '/j/9': 'Scenario · Tue Apr 27 2027 · 08:02 PT', '/j/10': 'Scenario · Tue Apr 27 2027 · 10:40 PT' };
const DEFAULT_USER = { name: 'Dana Whitfield', role: 'Dock supervisor', initials: 'DW' };

export default function App() {
  const path = useHashPath();
  const m = path.match(/^\/j\/(\d+)$/);
  const jid = m ? Number(m[1]) : 0;
  const j = JOURNEYS.find(x => x.id === jid);
  useEffect(() => { document.title = j ? `NaviG8r · ${j.title}` : 'NaviG8r · Console'; document.querySelector('.content')?.scrollTo(0, 0); }, [path, j]);
  const Page = PAGES[jid];
  let body: JSX.Element;
  if (Page) body = <Page key={path} />;
  else if (path === '/integrations') body = <Integrations />;
  else if (path === '/settings') body = <Settings />;
  else body = <Home />;
  const user = j?.user ?? (path === '/integrations' || path === '/settings' ? { name: 'Sam Okoye', role: 'IT / integration owner', initials: 'SO' } : DEFAULT_USER);
  return <StoreProvider><Layout path={path} user={user} clock={CLOCK[path] ?? 'Scenario · Tue Apr 27 2027 · 07:42 PT'}>{body}</Layout></StoreProvider>;
}
