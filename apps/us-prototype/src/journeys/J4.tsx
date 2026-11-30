import { useState } from 'react';
import { Timer, FileCheck2, Receipt, Play, Download, CircleCheck, Lock, ShieldCheck } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, JourneyHeader, Badge, V, Modal, Hash } from '../components/ui';
import { RECORD, PX_JOURNEY } from '../data/record';
import { useRunner } from '../lib/hooks';
import { useStore } from '../lib/store';
import { hash } from '../lib/hash';

const J = JOURNEYS[3];
const EVS = RECORD.filter(e => e.journey === PX_JOURNEY && e.cat !== 'exception');
const tm = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const T0 = tm('07:30'), T1 = tm('12:15');
const pct = (t: number) => ((t - T0) / (T1 - T0)) * 100;
const MILESTONES = ['07:35', '07:41', '07:52', '07:58', '10:00', '10:58', '11:46', '11:55', '12:07'];
const PACKEVS = EVS.filter(e => e.cat !== 'eta');
const PACK_HASH = hash('pack' + EVS.map(e => e.h).join(''));

export default function J4() {
  const { run, busy } = useRunner();
  const { toast } = useStore();
  const [clock, setClock] = useState(0); // minutes of detention elapsed
  const [cursor, setCursor] = useState(-1); // index into MILESTONES reached
  const [replayed, setReplayed] = useState(false);
  const [pack, setPack] = useState(false);
  const [packMade, setPackMade] = useState(false);
  const [matched, setMatched] = useState<'no' | 'run' | 'yes'>('no');
  const [verified, setVerified] = useState(false);
  const shown = replayed ? MILESTONES.length - 1 : cursor;
  const now = shown < 0 ? T0 : tm(MILESTONES[shown]);

  const replay = () => run(async w => {
    setReplayed(false); setClock(0);
    for (let i = 0; i < MILESTONES.length; i++) {
      setCursor(i);
      if (MILESTONES[i] === '10:58' || MILESTONES[i] === '11:46' || MILESTONES[i] === '11:55') { const target = tm(MILESTONES[i]) - 600; for (let c = Math.max(0, tm(MILESTONES[i - 1]) - 600); c <= target; c += 4) { setClock(c); await w(14); } setClock(target); }
      await w(420);
    }
    setReplayed(true); toast('Replay complete · billable detention 1 h 55 m');
  });
  const generate = () => run(async w => { await w(700); setPackMade(true); setPack(true); });
  const match = () => run(async w => { setMatched('run'); await w(1100); setMatched('yes'); });

  const det = replayed ? 115 : clock;
  const hh = Math.floor(det / 60), mm = det % 60;

  return (
    <>
      <JourneyHeader j={J} right={<Badge tone="outline">Journey {PX_JOURNEY}</Badge>} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 440px', gap: 16, alignItems: 'start' }}>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Prairie Express · trailer PRX 4471 · appt A-24109 08:00 · Door 12" icon={<Timer size={18} color="#0E8F86" />} testid="detention-timeline"
            right={<button className="btn primary sm" onClick={replay} disabled={busy} data-testid="detention-replay"><Play size={14} />Replay visit</button>}>
            <div style={{ position: 'relative', height: 92, margin: '6px 8px 0' }}>
              <div style={{ position: 'absolute', top: 40, left: 0, right: 0, height: 10, background: '#EEF1F5', borderRadius: 5 }} />
              <div title="Free time" style={{ position: 'absolute', top: 40, height: 10, left: `${pct(tm('08:00'))}%`, width: `${pct(tm('10:00')) - pct(tm('08:00'))}%`, background: '#C9E9E5' }} />
              <div title="Billable detention" style={{ position: 'absolute', top: 40, height: 10, left: `${pct(tm('10:00'))}%`, width: `${Math.max(0, Math.min(now, tm('11:55')) - tm('10:00')) / (T1 - T0) * 100}%`, background: '#E58C8C', transition: 'width .2s' }} />
              <div style={{ position: 'absolute', top: 18, left: `${pct(tm('08:00'))}%`, fontSize: 11, color: '#0B5F59', fontWeight: 600 }}>Free time · 2 h</div>
              <div style={{ position: 'absolute', top: 18, left: `${pct(tm('10:00')) + 1}%`, fontSize: 11, color: '#9B2C2C', fontWeight: 600 }}>Detention</div>
              {MILESTONES.map((t, i) => <div key={t} style={{ position: 'absolute', top: 36, left: `${pct(tm(t))}%`, width: 18, height: 18, marginLeft: -9, borderRadius: 9, background: i <= shown ? '#0E8F86' : '#fff', border: '2px solid #0E8F86', transition: 'background .2s' }} />)}
              {['08:00', '09:00', '10:00', '11:00', '12:00'].map(t => <span key={t} className="mono faint" style={{ position: 'absolute', top: 66, left: `${pct(tm(t))}%`, transform: 'translateX(-50%)', fontSize: 11 }}>{t}</span>)}
              <div style={{ position: 'absolute', top: 30, bottom: 18, left: `${pct(now)}%`, width: 2, background: shown >= 0 ? '#0F1B2A' : 'transparent' }} />
            </div>
            <table className="t" style={{ marginTop: 6 }} data-testid="detention-events">
              <thead><tr><th style={{ width: 70 }}>Time</th><th>Event</th><th>Source</th><th>Evidence</th><th style={{ width: 60 }}>Level</th></tr></thead>
              <tbody>{EVS.map(e => { const i = MILESTONES.indexOf(e.time); const lit = replayed || cursor < 0 || i <= shown || i < 0; return (
                <tr key={e.seq} style={{ opacity: lit ? 1 : .35, transition: 'opacity .2s' }}>
                  <td className="mono"><b>{e.time}</b></td><td><div style={{ fontWeight: 600 }}>{e.type}</div><div className="muted" style={{ fontSize: 12 }}>{e.summary}</div></td>
                  <td style={{ fontSize: 12.5 }}>{e.source}</td><td className="muted" style={{ fontSize: 12 }}>{e.evidence ?? '—'}</td><td><V level={e.v} /></td></tr>
              ); })}</tbody>
            </table>
            <div className="callout gray" style={{ marginTop: 12 }}>V0 = reported by one party (the 07:35 phone call is shown but never used to start or stop the clock). V1 = recorded by a system. V2 = two independent sources agree.</div>
          </Card>
        </div>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Detention clock" icon={<Timer size={17} color="#C93C3C" />} testid="detention-clock-card" right={replayed ? <Badge tone="green">Case closed 12:08</Badge> : <Badge tone="amber">Replay</Badge>}>
            <div style={{ textAlign: 'center', padding: '6px 0 12px' }}>
              <div className="mono" data-testid="detention-clock" style={{ fontSize: 56, fontWeight: 600, color: det > 0 ? '#C93C3C' : '#0F1B2A', letterSpacing: '-1px' }}>{hh}:{String(mm).padStart(2, '0')}</div>
              <div className="muted">billable detention (h:mm)</div>
            </div>
            <dl className="kv">
              <dt>Appointment</dt><dd>08:00 · arrived 07:52 (V2)</dd>
              <dt>Free time</dt><dd>2 h from appointment → 10:00</dd>
              <dt>Clock stops</dt><dd>Dock-out 11:55 (V2 · seal scan + door sensor)</dd>
              <dt>Billable</dt><dd><b>1 h 55 m</b></dd>
              <dt>Rate</dt><dd className="row" style={{ gap: 6 }}><Lock size={13} color="#6B7A8D" />Per contract PX-2027 · hidden from facility roles</dd>
            </dl>
          </Card>
          <Card title="Evidence pack" icon={<FileCheck2 size={17} color="#0E8F86" />} testid="pack-card" right={packMade ? <Badge tone="green" testid="pack-ready">v1 · ready</Badge> : undefined}>
            <p style={{ marginTop: 0 }} className="muted">One file per visit: every timestamp, its source and verification level, plus an integrity hash anyone can check.</p>
            <div className="row"><button className="btn primary" onClick={generate} disabled={busy} data-testid="pack-generate"><FileCheck2 size={15} />{packMade ? 'Open pack' : 'Generate evidence pack'}</button>
              {packMade && <span className="row muted" style={{ gap: 6, fontSize: 12 }}><ShieldCheck size={14} color="#1E8E50" />Integrity <Hash h={PACK_HASH} /></span>}</div>
          </Card>
          <Card title="Carrier invoice match" icon={<Receipt size={17} color="#0E8F86" />} testid="invoice-card">
            <dl className="kv"><dt>Invoice</dt><dd>INV-PX-55102 · Prairie Express</dd><dt>Line</dt><dd>Detention A-24109 · 2.0 h billed</dd></dl>
            {matched === 'yes' ? (
              <div className="callout ok fadein" data-testid="invoice-result" style={{ marginTop: 10 }}>
                <b>Supported.</b> Evidence shows 1 h 55 m; contract rounds up to the next 0.5 h → 2.0 h. No email thread needed.
                <div className="row" style={{ marginTop: 10 }}>{verified ? <Badge tone="green" testid="invoice-verified"><CircleCheck size={12} />Marked verified for AP</Badge> : <button className="btn sm primary" data-testid="invoice-verify" onClick={() => { setVerified(true); toast('Line marked verified · evidence pack attached for AP'); }}>Mark verified for AP</button>}</div>
              </div>
            ) : <button className="btn" style={{ marginTop: 10 }} onClick={match} disabled={busy} data-testid="invoice-match">{matched === 'run' ? <span className="spin" /> : <Receipt size={15} />}Match against evidence</button>}
            <div className="faint" style={{ fontSize: 11.5, marginTop: 10 }}>Context: carriers invoice ~75% of detention they incur and collect ~55% (ATRI). NaviG8r does not process payments.</div>
          </Card>
        </div>
      </div>
      {pack && (
        <Modal title={<>Evidence pack · A-24109 · PRX 4471</>} onClose={() => setPack(false)} width={760} testid="pack-modal"
          footer={<><span className="faint" style={{ fontSize: 12, marginRight: 'auto' }}>Simulated export · synthetic data</span><button className="btn" onClick={() => setPack(false)}>Close</button><button className="btn primary" data-testid="pack-download" onClick={() => { setPack(false); toast('evidence-pack-A-24109-v1.pdf saved (simulated)'); }}><Download size={15} />Download PDF</button></>}>
          <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 18, background: '#FCFDFE' }}>
            <div className="row"><b style={{ fontSize: 16 }}>Detention evidence pack</b><Badge tone="outline">v1</Badge><span className="faint mono" style={{ marginLeft: 'auto', fontSize: 11.5 }}>{PX_JOURNEY}</span></div>
            <div className="muted" style={{ fontSize: 12.5, margin: '4px 0 12px' }}>Reference 3PL DC (REF-DC-01) · Carrier: Prairie Express · Shipper: Kestrel Pantry Foods · Tue Apr 27 2027</div>
            <table className="t"><thead><tr><th>Time</th><th>Event</th><th>Source</th><th>Level</th><th>Hash</th></tr></thead>
              <tbody>{PACKEVS.map(e => <tr key={e.seq}><td className="mono">{e.time}</td><td>{e.type}</td><td style={{ fontSize: 12 }}>{e.source}</td><td><V level={e.v} /></td><td><Hash h={e.h!} /></td></tr>)}</tbody></table>
            <div className="row" style={{ marginTop: 12, gap: 18, fontSize: 12.5 }}>
              <span><b>Billable:</b> 1 h 55 m</span><span className="row" style={{ gap: 5 }}><Lock size={13} /><b>Rate:</b> withheld in this view</span><span><b>Verification:</b> {PACKEVS.filter(e => e.v === 2).length} of {PACKEVS.length} events V2</span>
            </div>
            <div className="callout gray" style={{ marginTop: 12, fontSize: 12 }}>Integrity: <span className="mono">{PACK_HASH.slice(0, 32)}…</span> · re-hash the event chain to confirm nothing changed after export.</div>
          </div>
        </Modal>
      )}
    </>
  );
}
