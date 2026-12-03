import { useMemo, useState } from 'react';
import { Truck, Users, Warehouse, Radio, CircleCheck } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, JourneyHeader, Badge, Kpi, Drawer, V } from '../components/ui';
import { APPTS, DOORS, NOW, DAY_START, DAY_END, fmt, YARD, Appt, Status } from '../data/site';
import { useStore } from '../lib/store';

const J = JOURNEYS[2];
const COLORS: Record<Status, { bg: string; bd: string; fg: string; label: string }> = {
  done: { bg: '#EEF1F5', bd: '#DCE2EA', fg: '#6B7A8D', label: 'Complete' },
  ondock: { bg: '#DDF0FF', bd: '#9CC8F2', fg: '#1D4C9E', label: 'On dock' },
  ontime: { bg: '#E6F4F2', bd: '#9ED6CF', fg: '#0B5F59', label: 'On time' },
  risk: { bg: '#FDF1DC', bd: '#EBC27A', fg: '#80530A', label: 'At risk' },
  late: { bg: '#FBE3E3', bd: '#E9A3A3', fg: '#9B2C2C', label: 'Late' },
  noeta: { bg: '#F3EEFF', bd: '#C9B8F5', fg: '#4B33A8', label: 'No ETA' },
};
const W0 = DAY_START, W1 = DAY_END; const span = W1 - W0;
const LABOR_NEED = [6, 8, 10, 12, 13, 12, 10, 11, 13, 12, 10, 9, 8, 7, 6, 5];
const LABOR_FLAT = [10, 10, 10, 12, 12, 12, 12, 12, 12, 12, 10, 10, 10, 10, 8, 8];

export default function J3() {
  const { toast } = useStore();
  const [filter, setFilter] = useState<'all' | 'attention'>('all');
  const [sel, setSel] = useState<Appt | null>(null);
  const [staged, setStaged] = useState(false);
  const [tab, setTab] = useState<'arrivals' | 'yard'>('arrivals');
  const counts = useMemo(() => { const c: Record<string, number> = {}; APPTS.forEach(a => c[a.status] = (c[a.status] || 0) + 1); return c; }, []);
  const total = APPTS.length; const drops = 200 - total;
  const attention = (a: Appt) => a.status === 'risk' || a.status === 'late' || a.status === 'noeta';
  const win = APPTS.filter(a => a.start > NOW && a.start <= NOW + 150 && a.dir === 'Inbound');
  const keep = new Set([...win.filter(attention), ...win.filter(a => !attention(a))].slice(0, 10).map(a => a.id));
  const next2h = win.filter(a => keep.has(a.id));
  const plan = staged ? LABOR_NEED.map(n => n) : LABOR_FLAT;
  const idle = LABOR_FLAT.reduce((s, v, i) => s + Math.max(0, v - LABOR_NEED[i]), 0);
  const idleStaged = 4;

  return (
    <>
      <JourneyHeader j={J} right={<span className="badge b-green"><Radio size={12} />Gate · YMS · telematics feeds live (simulated)</span>} />
      <div className="kpis">
        <Kpi l="Truck visits today" v="200" d={`${total} door appointments · ${drops} drop/hook`} />
        <Kpi l="Arrived so far" v={String((counts.done || 0) + (counts.ondock || 0) + 3)} d="as of 07:42" />
        <Kpi l="On dock now" v={String(counts.ondock || 0)} d={`of ${DOORS.length} doors`} />
        <Kpi l="Need attention" v={String((counts.risk || 0) + (counts.late || 0) + (counts.noeta || 0))} tone="amber" d="at risk · late · no ETA" />
        <Kpi l="Yard occupancy" v={`${YARD.filter(y => y.state !== 'free').length}/60`} d="3 on hold" />
        <Kpi l="Labor idle hours (plan)" v={staged ? `${idleStaged} h` : `${idle} h`} tone={staged ? 'green' : undefined} d={staged ? 'staged to ETAs (estimate)' : 'flat shift plan'} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 430px', gap: 16, alignItems: 'start' }}>
        <Card title="Doors · today" icon={<Truck size={18} color="#0E8F86" />} bodyClass="" testid="door-board" right={
          <>
            <div className="seg"><button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')} data-testid="board-filter-all">All</button><button className={filter === 'attention' ? 'on' : ''} onClick={() => setFilter('attention')} data-testid="board-filter-attention">Needs attention</button></div>
          </>}>
          <div style={{ display: 'flex', gap: 14, padding: '10px 16px', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
            {(Object.keys(COLORS) as Status[]).map(s => <span key={s} className="row" style={{ gap: 6 }}><span style={{ width: 12, height: 12, borderRadius: 3, background: COLORS[s].bg, border: `1px solid ${COLORS[s].bd}` }} />{COLORS[s].label}</span>)}
          </div>
          <div style={{ position: 'relative', padding: '6px 16px 12px' }}>
            <div style={{ display: 'flex', marginLeft: 52, height: 22, position: 'relative' }}>
              {Array.from({ length: span / 60 + 1 }, (_, i) => <span key={i} className="mono faint" style={{ position: 'absolute', left: `${(i * 60 / span) * 100}%`, transform: 'translateX(-50%)', fontSize: 11 }}>{fmt(W0 + i * 60).slice(0, 2)}</span>)}
            </div>
            <div style={{ position: 'relative' }}>
              {DOORS.map(d => (
                <div key={d} style={{ display: 'flex', alignItems: 'center', height: 40, borderTop: '1px solid var(--border)' }}>
                  <div style={{ width: 52, fontWeight: 600, fontSize: 12.5 }}>{d}</div>
                  <div style={{ position: 'relative', flex: 1, height: '100%' }}>
                    {APPTS.filter(a => a.door === d).map(a => { const c = COLORS[a.status]; const dim = filter === 'attention' && !attention(a); return (
                      <button key={a.id} data-testid={`board-block-${a.id}`} onClick={() => setSel(a)} title={`${a.id} · ${a.carrier}`}
                        style={{ position: 'absolute', top: 5, bottom: 5, left: `${((a.start - W0) / span) * 100}%`, width: `calc(${(a.len / span) * 100}% - 2px)`, background: c.bg, border: `1px solid ${c.bd}`, color: c.fg, borderRadius: 6, fontSize: 11, fontWeight: 600, padding: '0 6px', textAlign: 'left', overflow: 'hidden', whiteSpace: 'nowrap', cursor: 'pointer', opacity: dim ? .25 : 1, transition: 'opacity .2s', outline: sel?.id === a.id ? '2px solid #0F1B2A' : 'none' }}>
                        {a.trailer.split(' ')[0]}{a.len >= 60 ? ` ${a.id.slice(2)}` : ''}
                      </button>
                    ); })}
                  </div>
                </div>
              ))}
              <div style={{ position: 'absolute', top: -22, bottom: 0, left: `calc(52px + (100% - 52px) * ${(NOW - W0) / span})`, width: 2, background: '#C93C3C' }}>
                <span style={{ position: 'absolute', top: -2, left: 4, background: '#C93C3C', color: '#fff', fontSize: 10.5, fontWeight: 700, padding: '1px 5px', borderRadius: 4 }} className="mono">07:42</span>
              </div>
            </div>
          </div>
        </Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title={tab === 'arrivals' ? 'Arriving next 2.5 hours' : 'Yard · 60 spots'} icon={tab === 'arrivals' ? <Truck size={17} color="#0E8F86" /> : <Warehouse size={17} color="#0E8F86" />} bodyClass="" right={<div className="seg"><button className={tab === 'arrivals' ? 'on' : ''} onClick={() => setTab('arrivals')} data-testid="tab-arrivals">Arrivals</button><button className={tab === 'yard' ? 'on' : ''} onClick={() => setTab('yard')} data-testid="tab-yard">Yard</button></div>}>
            {tab === 'arrivals' ? (
              <table className="t" data-testid="arrivals-table"><thead><tr><th>Appt</th><th>Carrier</th><th>ETA</th><th>Source</th></tr></thead>
                <tbody>{next2h.map(a => { const delta = (a.eta ?? a.start) - a.start; return (
                  <tr key={a.id}><td><b>{fmt(a.start)}</b> <span className="faint">{a.door}</span></td><td>{a.carrier}</td>
                    <td>{a.status === 'noeta' ? <Badge tone="violet">No ETA</Badge> : <span style={{ color: delta > 15 ? 'var(--red)' : delta > 0 ? 'var(--amber)' : 'var(--green)', fontWeight: 600 }}>{fmt(a.eta ?? a.start)}{delta !== 0 && <span style={{ fontSize: 11 }}> {delta > 0 ? '+' : ''}{delta}m</span>}</span>}</td>
                    <td>{a.status === 'noeta' ? <span className="faint">—</span> : <V level={(a.v ?? 1) as 0 | 1 | 2} />}</td></tr>
                ); })}</tbody></table>
            ) : (
              <div style={{ padding: 14 }} data-testid="yard-map">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 5 }}>
                  {YARD.map(y => <div key={y.id} title={`${y.id} · ${y.trailer}`} style={{ height: 34, borderRadius: 5, fontSize: 10, fontWeight: 600, display: 'grid', placeItems: 'center', background: y.state === 'loaded' ? '#DDF0FF' : y.state === 'empty' ? '#EEF1F5' : y.state === 'hold' ? '#FBE3E3' : '#fff', border: `1px ${y.state === 'free' ? 'dashed' : 'solid'} ${y.id === 'Y14' ? '#0F1B2A' : '#DCE2EA'}`, color: '#46566A' }}>{y.id}</div>)}
                </div>
                <div className="row" style={{ gap: 14, marginTop: 10, fontSize: 12 }}><span>■ <span style={{ color: '#1D4C9E' }}>loaded</span></span><span className="muted">■ empty</span><span style={{ color: 'var(--red)' }}>■ hold</span><span className="faint">□ free</span><span style={{ marginLeft: 'auto' }}><b>Y14</b>: RDG 5318 waiting for D07</span></div>
              </div>
            )}
          </Card>
          <Card title="Labor staged to real arrivals" icon={<Users size={17} color="#0E8F86" />} testid="labor-card" right={!staged ? <button className="btn sm primary" data-testid="labor-stage" onClick={() => { setStaged(true); toast('Staging suggestion accepted · shift leads notified'); }}>Stage to ETAs</button> : <Badge tone="green"><CircleCheck size={12} />Staged · L1 accepted</Badge>}>
            <svg viewBox="0 0 380 150" width="100%" height="150">
              {LABOR_NEED.map((n, i) => <rect key={i} x={10 + i * 23} y={130 - n * 8} width={15} height={n * 8} rx={3} fill="#C9E9E5" />)}
              <polyline fill="none" stroke={staged ? '#0E8F86' : '#C47F0A'} strokeWidth={2.5} strokeDasharray={staged ? '0' : '5 4'} points={plan.map((n, i) => `${17 + i * 23},${130 - n * 8}`).join(' ')} style={{ transition: 'all .4s' }} />
              {[5, 9, 13, 17].map(h => <text key={h} x={10 + (h - 5) * 23} y={146} fontSize={10} fill="#8A97A8" fontFamily="JetBrains Mono">{String(h).padStart(2, '0')}:00</text>)}
            </svg>
            <div className="row" style={{ fontSize: 12, gap: 14 }}><span><span style={{ display: 'inline-block', width: 10, height: 10, background: '#C9E9E5', borderRadius: 2 }} /> needed (from ETAs)</span><span style={{ color: staged ? 'var(--primary)' : 'var(--amber)' }}>— planned crew</span><span className="faint" style={{ marginLeft: 'auto' }}>estimate</span></div>
          </Card>
        </div>
      </div>
      {sel && (
        <Drawer title={<>{sel.id} · {sel.carrier}</>} onClose={() => setSel(null)} testid="appt-drawer">
          <div className="row" style={{ marginBottom: 14 }}><span className="badge" style={{ background: COLORS[sel.status].bg, color: COLORS[sel.status].fg }}>{COLORS[sel.status].label}</span><Badge tone="outline">{sel.dir}</Badge></div>
          <dl className="kv">
            <dt>Door / slot</dt><dd>{sel.door} · {fmt(sel.start)}–{fmt(sel.start + sel.len)}</dd>
            <dt>Trailer</dt><dd>{sel.trailer}</dd><dt>PO / client</dt><dd>{sel.po} · {sel.client}</dd>
            <dt>ETA / arrival</dt><dd>{sel.status === 'noeta' ? 'Not confirmed' : fmt(sel.eta ?? sel.start)}</dd>
            <dt>ETA source</dt><dd className="row" style={{ gap: 6 }}>{sel.etaSrc ?? '—'} {sel.v !== undefined && <V level={sel.v} />}</dd>
            {sel.note && <><dt>Note</dt><dd>{sel.note}</dd></>}
          </dl>
          <div className="divider" />
          <div className="callout info"><div style={{ fontWeight: 600, marginBottom: 4 }}>Suggested next step (L1)</div>{sel.status === 'noeta' ? 'Send an ETA request to the carrier dispatcher (request_eta). See Journey 2.' : sel.status === 'risk' || sel.status === 'late' ? 'Review reschedule options (reschedule_appointment). See Journey 1.' : 'None needed. Visit is on plan.'}</div>
        </Drawer>
      )}
    </>
  );
}
