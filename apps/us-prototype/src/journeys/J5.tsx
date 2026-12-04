import { useState, useEffect } from 'react';
import { BookLock, Flag, ShieldCheck, ShieldAlert, Eye, EyeOff, User, Bot, Server, Truck, Cpu, Paperclip, RotateCcw } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, JourneyHeader, Badge, V, Modal, Hash } from '../components/ui';
import { RECORD, chain, verify, Ev, PX_JOURNEY } from '../data/record';
import { useRunner } from '../lib/hooks';
import { useStore } from '../lib/store';

const J = JOURNEYS[4];
type Role = 'shipper' | 'carrier' | 'facility' | 'agent';
const ROLES: { id: Role; label: string; who: string; sees: string[]; not: string[] }[] = [
  { id: 'shipper', label: 'Shipper / 3PL', who: 'Reference 3PL · Marcus Lee', sees: ['All events at its facilities and on its journeys'], not: ["Other customers' events", "Carriers' internal costs"] },
  { id: 'carrier', label: 'Carrier', who: 'Prairie Express · dispatch', sees: ['Events on its own loads', 'Appointment status', 'Its detention evidence'], not: ["Other carriers' events at the facility", "The shipper's other commercial terms"] },
  { id: 'facility', label: 'Facility operator', who: 'Site operations contractor', sees: ['Arrivals, dock and yard events'], not: ['Commercial terms', 'Internal AI exceptions'] },
  { id: 'agent', label: 'External agent', who: 'Waypoint Dispatch Agent · delegated by Cobalt Line Haul', sees: ['Only what its delegation grants: Cobalt Line Haul appointments at REF-DC-01'], not: ['Everything else'] },
];
const ICON = { human: User, agent: Bot, system: Server, vehicle: Truck, robot: Cpu };
function visible(e: Ev, r: Role) {
  if (r === 'shipper') return true;
  if (r === 'carrier') return e.carrier === 'Prairie Express' && e.cat !== 'exception';
  if (r === 'facility') return e.cat !== 'exception';
  return e.carrier === 'Cobalt Line Haul';
}
const showCommercial = (r: Role) => r === 'shipper' || r === 'carrier';

export default function J5() {
  const { run, busy } = useRunner();
  const { toast } = useStore();
  const [role, setRole] = useState<Role>('shipper');
  const [evs, setEvs] = useState<Ev[]>(RECORD);
  const [flagOpen, setFlagOpen] = useState(false);
  const [attached, setAttached] = useState(false);
  const [check, setCheck] = useState<{ i: number; state: 'idle' | 'run' | 'ok' | 'bad'; bad?: number }>({ i: -1, state: 'idle' });
  const [tampered, setTampered] = useState(false);
  useEffect(() => { if (evs.length > RECORD.length) { const el = document.querySelector('[data-testid=record-table] .scrollbody'); el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); } }, [evs.length]);
  const R = ROLES.find(x => x.id === role)!;
  const rows = evs.filter(e => visible(e, role));
  const hidden = evs.length - rows.length;

  const submitFlag = () => {
    const last = evs[evs.length - 1];
    const add = chain([
      { seq: last.seq + 1, time: '13:06', type: 'event.flagged', journey: PX_JOURNEY, carrier: 'Prairie Express', summary: 'Flag on #1041: ASN listed 28 pallets, 26 received. Photo of trailer interior attached.', source: 'NaviG8r console', actor: 'Marcus L. (transportation manager)', actorKind: 'human', v: 1, evidence: 'photo-PRX4471-interior.jpg', cat: 'exception' },
      { seq: last.seq + 2, time: '13:06', type: 'party.notified', journey: PX_JOURNEY, carrier: 'Prairie Express', summary: 'Prairie Express dispatch and Kestrel Pantry Foods notified; open item visible to both', source: 'NaviG8r notifications', actor: 'notify-service', actorKind: 'system', v: 1, cat: 'exception' },
    ], last.h);
    setEvs([...evs, ...add]); setFlagOpen(false); setCheck({ i: -1, state: 'idle' });
    toast('Flag appended as events #' + add[0].seq + '–' + add[1].seq + ' · #1041 unchanged');
  };
  const integrity = () => run(async w => {
    setCheck({ i: 0, state: 'run' });
    const bad = verify(evs);
    const stop = bad < 0 ? evs.length : bad + 1;
    for (let i = 0; i < stop; i++) { setCheck({ i, state: 'run' }); await w(90); }
    setCheck(bad < 0 ? { i: evs.length, state: 'ok' } : { i: bad, state: 'bad', bad });
  });
  const tamper = () => { setEvs(evs.map(e => e.seq === 1040 ? { ...e, time: '10:31', summary: e.summary + ' ' } : e)); setTampered(true); setCheck({ i: -1, state: 'idle' }); };
  const restore = () => { setEvs(chain(evs.map(({ prev, h, ...rest }) => rest).map(e => e.seq === 1040 ? { ...e, time: '10:58', summary: e.summary.trimEnd() } : e))); setTampered(false); setCheck({ i: -1, state: 'idle' }); };

  return (
    <>
      <JourneyHeader j={J} right={<Badge tone="outline">Append-only · hash-chained</Badge>} />
      <div className="row" style={{ marginBottom: 14 }}>
        <span className="muted" style={{ fontSize: 13 }}>View as</span>
        <div className="seg" data-testid="role-tabs">{ROLES.map(r => <button key={r.id} className={role === r.id ? 'on' : ''} onClick={() => setRole(r.id)} data-testid={`role-${r.id}`}>{r.label}</button>)}</div>
        <span className="muted" style={{ fontSize: 13 }}>{R.who}</span>
        <div style={{ marginLeft: 'auto' }} className="row">
          <button className="btn" onClick={() => setFlagOpen(true)} disabled={busy || role !== 'shipper' || evs.length > RECORD.length} data-testid="flag-open"><Flag size={15} />Flag an event</button>
          <button className="btn primary" onClick={integrity} disabled={busy} data-testid="integrity-run"><ShieldCheck size={15} />Run integrity check</button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: 16, alignItems: 'start' }}>
        <Card title={<>Journey record · Tue Apr 27 2027 · REF-DC-01</>} icon={<BookLock size={18} color="#0E8F86" />} bodyClass="scrollbody" testid="record-table"
          right={<span className="muted" style={{ fontSize: 12.5 }} data-testid="record-count">{rows.length} visible{hidden ? ` · ${hidden} outside this role's permissions` : ''}</span>}>
          <table className="t">
            <thead><tr><th style={{ width: 56 }}>#</th><th style={{ width: 54 }}>Time</th><th>Event</th><th>Source · actor</th><th style={{ width: 46 }}>Level</th><th style={{ width: 170 }}>Prev → hash</th></tr></thead>
            <tbody>{rows.map(e => { const I = ICON[e.actorKind]; const idx = evs.indexOf(e); const st = check.state === 'idle' ? '' : check.state === 'bad' && idx === check.bad ? 'bad' : idx < check.i || check.state === 'ok' ? 'ok' : ''; const isNew = e.seq > 1044; return (
              <tr key={e.seq} data-testid={`rec-${e.seq}`} style={{ background: st === 'bad' ? '#FBE3E3' : isNew ? '#FFF8EA' : undefined, transition: 'background .2s' }}>
                <td className="mono faint">{e.seq}</td><td className="mono"><b>{e.time}</b></td>
                <td><div className="row" style={{ gap: 6 }}><b>{e.type}</b>{e.carrier !== 'Prairie Express' && <Badge tone="outline">{e.carrier}</Badge>}{isNew && <Badge tone="amber">new</Badge>}</div>
                  <div className="muted" style={{ fontSize: 12.5 }}>{e.summary}</div>
                  {e.commercial && (showCommercial(role) ? <div style={{ fontSize: 12, color: '#46566A', marginTop: 2 }}>Commercial: {e.commercial}</div> : <div className="row" style={{ fontSize: 12, marginTop: 3, gap: 6 }} data-testid="redacted"><EyeOff size={13} color="#8A97A8" /><span style={{ background: '#E4E8EE', borderRadius: 3, width: 150, height: 10, display: 'inline-block' }} /><span className="faint">commercial terms redacted</span></div>)}
                  {e.evidence && <div className="faint" style={{ fontSize: 11.5, marginTop: 2 }}><Paperclip size={11} /> {e.evidence}</div>}</td>
                <td style={{ fontSize: 12.5 }}><div>{e.source}</div><div className="row muted" style={{ gap: 5, fontSize: 12 }}><I size={13} />{e.actor}</div></td>
                <td><V level={e.v} /></td>
                <td style={{ fontSize: 11.5 }}><div className="row" style={{ gap: 4 }}>{st === 'ok' && <ShieldCheck size={13} color="#1E8E50" />}{st === 'bad' && <ShieldAlert size={13} color="#C93C3C" />}<Hash h={e.prev!} /></div><div style={{ paddingLeft: st ? 17 : 0 }}>→ <Hash h={e.h!} /></div></td>
              </tr>
            ); })}</tbody>
          </table>
        </Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title={`${R.label} permissions`} icon={<Eye size={17} color="#0E8F86" />} testid="perm-card">
            <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 6, color: '#1E8E50' }}>Sees</div>
            <ul style={{ margin: '0 0 12px', paddingLeft: 18 }}>{R.sees.map(s => <li key={s}>{s}</li>)}</ul>
            <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 6, color: '#9B2C2C' }}>Does not see</div>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{R.not.map(s => <li key={s}>{s}</li>)}</ul>
            {role === 'agent' && <div className="callout violet" style={{ marginTop: 12 }}>The agent reads this record through the API with a scoped token (Journey 9).</div>}
          </Card>
          <Card title="Integrity" icon={check.state === 'bad' ? <ShieldAlert size={17} color="#C93C3C" /> : <ShieldCheck size={17} color="#1E8E50" />} testid="integrity-card">
            {check.state === 'idle' && <div className="muted">Each event carries the hash of the one before it. Changing any past event breaks every link after it. Scheduled check: hourly.</div>}
            {check.state === 'run' && <div className="row"><span className="spin" />Checking link {check.i + 1} of {evs.length}…</div>}
            {check.state === 'ok' && <div className="callout ok" data-testid="integrity-ok"><div><b>{evs.length} of {evs.length} links valid.</b> No event changed since it was written.</div></div>}
            {check.state === 'bad' && <div className="callout warn" style={{ background: '#FBE3E3', borderColor: '#E9A3A3' }} data-testid="integrity-bad"><div><b>Chain broken at #{evs[check.bad!].seq}.</b> Its contents no longer match its hash, so the edit is visible to every party.</div></div>}
            <div className="row" style={{ marginTop: 12 }}>
              {!tampered ? <button className="btn sm ghost" onClick={tamper} disabled={busy} data-testid="tamper-sim">Simulate an in-place edit of #1040</button> : <button className="btn sm" onClick={restore} disabled={busy} data-testid="tamper-restore"><RotateCcw size={13} />Restore original</button>}
            </div>
          </Card>
          <div className="callout gray" style={{ fontSize: 12.5 }}>The record proves what its sources reported, not that a physical event happened beyond them. V0 events are always labeled.</div>
        </div>
      </div>
      {flagOpen && (
        <Modal title="Flag event #1041 · unload.complete" onClose={() => setFlagOpen(false)} testid="flag-modal"
          footer={<><button className="btn" onClick={() => setFlagOpen(false)}>Cancel</button><button className="btn primary" disabled={!attached} onClick={submitFlag} data-testid="flag-submit"><Flag size={15} />Append flag to record</button></>}>
          <dl className="kv" style={{ marginBottom: 12 }}><dt>Event</dt><dd>11:46 · 26 pallets received against PO 88177 · WMS · V1</dd><dt>Visible to</dt><dd>Prairie Express, Kestrel Pantry Foods, Reference 3PL</dd></dl>
          <label className="faint" style={{ fontSize: 12 }}>Reason</label>
          <div className="input" style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8, margin: '4px 0 12px' }} data-testid="flag-reason">ASN listed 28 pallets, 26 received. Photo of trailer interior attached.</div>
          {attached ? <div className="row" data-testid="flag-attached"><Badge tone="green"><Paperclip size={12} />photo-PRX4471-interior.jpg</Badge><span className="faint" style={{ fontSize: 12 }}>2.1 MB · captured 11:47 by handheld 07</span></div>
            : <button className="btn sm" onClick={() => setAttached(true)} data-testid="flag-attach"><Paperclip size={14} />Attach evidence</button>}
          <div className="callout info" style={{ marginTop: 12 }}>The original event is never edited. The flag is appended as a new event that points at #1041.</div>
        </Modal>
      )}
    </>
  );
}
