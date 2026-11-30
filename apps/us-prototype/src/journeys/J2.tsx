import { useState, useRef } from 'react';
import { MessageSquareText, ArrowRight, CalendarClock, CircleCheck, Loader2, TriangleAlert, PhoneOff, BellRing } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, JourneyHeader, R2, Core, Badge, V } from '../components/ui';
import { Phone, Msg } from '../components/Phone';
import { useRunner } from '../lib/hooks';
import { useStore } from '../lib/store';

const J = JOURNEYS[1];
type Ph = 'idle' | 'sent' | 'replied' | 'proposed' | 'awaiting' | 'confirmed';
const SLOTS: { door: string; rows: { id: string; t: string; c: string; s: string }[] }[] = [
  { door: 'D06', rows: [{ id: 'A-24138', t: '08:30', c: 'Ironleaf Carriers', s: 'ontime' }, { id: 'A-24140', t: '10:00', c: 'Cobalt Line Haul', s: 'x' }, { id: 'A-24146', t: '11:30', c: 'Bluewater Transport', s: 'ontime' }] },
  { door: 'D09', rows: [{ id: 'A-24137', t: '09:15', c: 'Northstar Drayage', s: 'ontime' }, { id: 'open', t: '12:00', c: 'Open slot · 60 min', s: 'open' }, { id: 'A-24158', t: '13:15', c: 'Prairie Express', s: 'ontime' }] },
];

export default function J2() {
  const { run, busy } = useRunner();
  const { toast } = useStore();
  const [ph, setPh] = useState<Ph>('idle');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const done = useRef(false);
  const add = (m: Msg) => setMsgs(p => [...p, m]);
  const at = (p: Ph) => ['idle', 'sent', 'replied', 'proposed', 'awaiting', 'confirmed'].indexOf(ph) >= ['idle', 'sent', 'replied', 'proposed', 'awaiting', 'confirmed'].indexOf(p);

  const request = () => run(async w => {
    add({ from: 'out', time: '07:42', testid: 'sms-eta-request', text: <>NaviG8r for Reference 3PL DC: ETA check for appt <b>A-24140</b> (PO 88302), today 10:00, Door 06. Reply with an ETA like "10:15" or tap <u>n8r.link/e/7Q2K</u>. Reply STOP to opt out.</> });
    setPh('sent'); await w(1400);
    add({ from: 'in', time: '07:46', testid: 'sms-eta-reply', text: 'Truck 2290 is stuck in traffic on I-5. ETA 11:40.' });
    await w(500); setPh('replied'); await w(900); setPh('proposed');
  });
  const approve = () => run(async w => {
    add({ from: 'out', time: '07:49', testid: 'sms-reschedule', text: <>New time proposed for <b>A-24140</b>: today <b>12:00, Door 09</b>. Tap to confirm or pick another slot:<div style={{ marginTop: 6 }}><button className="btn sm primary" data-testid="carrier-confirm" onClick={() => confirm()}>Confirm 12:00 · D09</button></div></> });
    setPh('awaiting'); await w(200);
  });
  const confirm = () => { if (done.current) return; done.current = true; run(async w => {
    add({ from: 'in', time: '07:51', text: 'Confirmed via link ✓' });
    await w(600); setPh('confirmed'); toast('Dock team A notified · D09 staged for 12:00 · journey record updated');
  }); };

  const rowState = (id: string) => {
    if (ph !== 'confirmed') return id;
    if (id === 'A-24140') return 'moved';
    if (id === 'open') return 'filled';
    return id;
  };

  return (
    <>
      <JourneyHeader j={J} />
      <div style={{ display: 'grid', gridTemplateColumns: '360px 1fr 470px', gap: 20, alignItems: 'start' }}>
        <div className="col" style={{ gap: 10, alignItems: 'center' }}>
          <Phone title="NaviG8r · Reference 3PL DC" subtitle="Cobalt Line Haul dispatch · Rosa M." msgs={msgs} />
          <div className="faint" style={{ fontSize: 12, textAlign: 'center' }}>Carrier dispatcher's phone · no app install<br />Dispatcher-first, never the driver · consent on file</div>
        </div>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Appointment A-24140 · Cobalt Line Haul" icon={<CalendarClock size={18} color="#0E8F86" />} right={ph === 'idle' ? <Badge tone="amber" testid="eta-status">ETA not confirmed</Badge> : ph === 'sent' ? <Badge tone="blue" testid="eta-status">Awaiting reply</Badge> : ph === 'confirmed' ? <Badge tone="green" testid="eta-status">Rescheduled · confirmed</Badge> : <Badge tone="red" testid="eta-status">ETA conflicts with appointment</Badge>}>
            <div className="kv"><dt>Trailer / PO</dt><dd>CLH 2290 · PO 88302 · Kestrel Pantry Foods</dd><dt>Appointment</dt><dd>Today 10:00 · Door 06 · live unload 75 min</dd><dt>ETA source</dt><dd>{at('replied') ? <span className="row" style={{ gap: 6 }}>Dispatcher reply by SMS <V level={0} /> <span className="muted">no telematics fix</span></span> : 'None · no telematics fix for this tractor'}</dd></div>
            <div className="divider" />
            <div className="row">
              {ph === 'idle' && <button className="btn primary" data-testid="eta-request" onClick={request} disabled={busy}><MessageSquareText size={15} />Request ETA by SMS</button>}
              {ph === 'idle' && <span className="muted" style={{ fontSize: 12.5 }}><span className="tag">request_eta</span> · L1 · template ETA-REQ-01</span>}
              {ph === 'sent' && <span className="row muted"><Loader2 size={15} className="spin" />Waiting for dispatcher reply…</span>}
              {at('replied') && <span className="row" style={{ gap: 6 }}><PhoneOff size={15} color="#1E8E50" /><b style={{ color: 'var(--green)' }}>Answered without a phone call</b></span>}
            </div>
          </Card>
          {at('replied') && (
            <Card title="Reconcile ETA against appointment" testid="reconcile-card" className="fadein" right={<Core />}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr auto 1fr', gap: 14, alignItems: 'center' }}>
                <div className="kpi" style={{ boxShadow: 'none' }}><div className="l">Appointment</div><div className="v">10:00</div><div className="d">Door 06</div></div>
                <ArrowRight color="#8A97A8" />
                <div className="kpi" style={{ boxShadow: 'none' }}><div className="l">Reported ETA</div><div className="v" style={{ color: 'var(--red)' }}>11:40</div><div className="d">+100 min</div></div>
                <ArrowRight color="#8A97A8" />
                <div className="kpi" style={{ boxShadow: 'none', borderColor: 'var(--amber)' }}><div className="l">Impact</div><div className="v" style={{ fontSize: 17 }}>D06 conflict</div><div className="d">Overlaps A-24146 at 11:30</div></div>
              </div>
            </Card>
          )}
          {at('proposed') && (
            <Card title="Suggested reschedule" testid="proposal-card" className="fadein" right={<><span className="tag">reschedule_appointment</span><R2 label="L2 approve · R2 preview" /></>}>
              <table className="t"><tbody>
                <tr className="hl"><td><b>12:00 · Door 09</b><div className="muted" style={{ fontSize: 12 }}>Open 60-min slot · Team A has 2 unloaders free</div></td><td><Badge tone="green">Best fit</Badge></td><td className="muted">No downstream conflict</td></tr>
                <tr><td>12:30 · Door 06</td><td><Badge tone="gray">Option</Badge></td><td className="muted">Pushes A-24149 by 15 min</td></tr>
                <tr><td>Keep 10:00 and work in on arrival</td><td><Badge tone="amber">Risk</Badge></td><td className="muted">Likely 40+ min wait for the driver</td></tr>
              </tbody></table>
              <div className="row" style={{ marginTop: 14 }}>
                {ph === 'proposed' && <button className="btn violet" data-testid="reschedule-approve" onClick={approve} disabled={busy}><CircleCheck size={15} />Approve 12:00 · D09 and send to carrier</button>}
                {ph === 'awaiting' && <span className="row muted" data-testid="awaiting-carrier"><Loader2 size={15} className="spin" />Waiting for carrier to confirm via link…</span>}
                {ph === 'confirmed' && <span className="badge b-green" data-testid="reschedule-done"><CircleCheck size={13} />Carrier confirmed · dock notified · recorded as event #1035</span>}
                <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>In R1 this stays a suggestion you apply in the dock scheduler.</span>
              </div>
            </Card>
          )}
          {!at('replied') && <div className="callout gray"><TriangleAlert size={16} />The dispatcher gets a templated message. Free-text replies are treated as data: they can update an ETA but never trigger an action on their own.</div>}
        </div>
        <Card title="Dock board · Doors 06 and 09" icon={<BellRing size={17} color="#0E8F86" />} right={<Badge tone="outline">live</Badge>} testid="mini-board">
          {SLOTS.map(d => (
            <div key={d.door} style={{ marginBottom: 14 }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>{d.door}</div>
              <div className="col" style={{ gap: 6 }}>
                {d.rows.map(r => { const s = rowState(r.id); const moved = s === 'moved', filled = s === 'filled'; const atRisk = r.id === 'A-24140' && at('replied') && !moved; return (
                  <div key={r.id} data-testid={`slot-${d.door}-${r.id}`} className={filled ? 'fadein' : ''} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 11px', borderRadius: 8, border: `1px solid ${filled ? 'var(--primary)' : atRisk ? '#EFC4C4' : 'var(--border)'}`, background: filled ? 'var(--primary-50)' : r.s === 'open' ? 'repeating-linear-gradient(45deg,#fff,#fff 6px,#F3F5F8 6px,#F3F5F8 12px)' : atRisk ? 'var(--red-50)' : '#fff', opacity: moved ? .55 : 1 }}>
                    <span className="mono" style={{ width: 44, fontWeight: 600 }}>{r.t}</span>
                    <span style={{ flex: 1 }} className={moved ? 'strike' : ''}>{filled ? <><b>A-24140</b> · Cobalt Line Haul</> : r.id === 'open' ? <span className="muted">{r.c}</span> : <><b>{r.id}</b> · {r.c}</>}</span>
                    {atRisk && <Badge tone="red">ETA 11:40</Badge>}
                    {moved && <Badge tone="gray">Moved → D09</Badge>}
                    {filled && <Badge tone="green">Confirmed</Badge>}
                  </div>
                ); })}
              </div>
            </div>
          ))}
          <div className="divider" />
          <div className="kv" style={{ gridTemplateColumns: '1fr auto' }}>
            <dt>Routine touches today without a human</dt><dd data-testid="touch-rate">{ph === 'confirmed' ? '58%' : '57%'}</dd>
            <dt>E2 target at L1</dt><dd>50%+</dd>
          </div>
          <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>Illustrative values</div>
        </Card>
      </div>
    </>
  );
}
