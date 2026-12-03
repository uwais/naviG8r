import { useState } from 'react';
import { Radio, Play, Gauge, Network, CircleCheck, Hand, Users } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, JourneyHeader, Badge, R2, Core, V } from '../components/ui';
import { LadderControl } from '../components/Ladder';
import { useRunner } from '../lib/hooks';
import { useStore } from '../lib/store';

const J = JOURNEYS[9];
const FEED = [
  { t: '10:38:12', src: 'Warehouse orchestrator (partner)', ev: 'zone.status', d: 'Inbound staging zone D09 · 4 of 6 lanes free', v: 1 as const },
  { t: '10:38:40', src: 'Gate system (partner)', ev: 'gate.check_in', d: 'BWT 7781 · A-24146 · lane 2', v: 1 as const },
  { t: '10:39:05', src: 'Warehouse orchestrator (partner)', ev: 'fleet.status', d: 'Mobile robots 6 of 8 available · 2 charging', v: 1 as const },
  { t: '10:39:51', src: 'Yard truck (partner)', ev: 'vehicle.status', d: 'YT-03 idle at Y20 · battery 71%', v: 1 as const },
  { t: '10:40:20', src: 'Door sensors', ev: 'door.state', d: 'D09 closed · empty · ready', v: 1 as const },
];
type Step = { t: string; dir: 'out' | 'in' | 'rec'; who: string; text: string };
const SEQ: Step[] = [
  { t: '10:41:02', dir: 'out', who: 'NaviG8r → Warehouse orchestrator', text: 'arrival_imminent · A-24129 · RDG 5318 · Door D09 · dock-in 10:55 · 26 pallets' },
  { t: '10:41:03', dir: 'in', who: 'Warehouse orchestrator → NaviG8r', text: 'ack · 2 robots staged to D09 by 10:52' },
];
const SEQ2: Step[] = [
  { t: '10:43:20', dir: 'out', who: 'NaviG8r → Yard truck', text: 'yard_move · RDG 5318 · Y14 → D09 · priority normal' },
  { t: '10:43:21', dir: 'in', who: 'Yard truck → NaviG8r', text: 'accepted · YT-03 · ETA 6 min' },
  { t: '10:49:47', dir: 'in', who: 'Yard truck → NaviG8r', text: 'drop_confirmed · RDG 5318 at D09 · door sensor match' },
  { t: '10:49:48', dir: 'rec', who: 'Journey record', text: 'event #1052 yard.move_completed · actor veh_yt03 · V2 (vehicle telemetry + door sensor)' },
];

function Diagram({ r2 }: { r2: boolean }) {
  const box = (x: number, y: number, w: number, label: string, sub: string, main = false) => (
    <g><rect x={x} y={y} width={w} height={62} rx={10} fill={main ? '#0D1A2B' : '#fff'} stroke={main ? '#0D1A2B' : '#D3DAE3'} />
      <text x={x + w / 2} y={y + 27} textAnchor="middle" fontSize={14} fontWeight={700} fill={main ? '#fff' : '#0F1B2A'}>{label}</text>
      <text x={x + w / 2} y={y + 46} textAnchor="middle" fontSize={11.5} fill={main ? '#8FE3DA' : '#6B7A8D'}>{sub}</text></g>);
  return (
    <svg viewBox="0 0 900 250" width="100%" height={250} data-testid="pa-diagram">
      <defs>
        <marker id="ah" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#0E8F86" /></marker>
        <marker id="av" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#6A4CE0" /></marker>
      </defs>
      {box(20, 20, 220, 'Gate system (partner)', 'check-in / out · cameras')}
      {box(20, 160, 220, 'Carrier telematics', 'ETA · geofence')}
      {box(340, 90, 220, 'NaviG8r', 'journey record · policy · audit', true)}
      {box(660, 20, 220, 'Warehouse orchestrator (partner)', 'robots · staging zones')}
      {box(660, 160, 220, 'Yard truck (partner)', 'autonomous yard moves')}
      <line x1={240} y1={51} x2={338} y2={110} stroke="#0E8F86" strokeWidth={2.5} markerEnd="url(#ah)" />
      <line x1={240} y1={191} x2={338} y2={135} stroke="#0E8F86" strokeWidth={2.5} markerEnd="url(#ah)" />
      <line x1={660} y1={44} x2={562} y2={105} stroke="#0E8F86" strokeWidth={2.5} markerEnd="url(#ah)" />
      <line x1={660} y1={184} x2={562} y2={136} stroke="#0E8F86" strokeWidth={2.5} markerEnd="url(#ah)" />
      <g opacity={r2 ? 1 : 0.25}>
        <line x1={562} y1={118} x2={658} y2={60} stroke="#6A4CE0" strokeWidth={2.5} strokeDasharray="6 5" markerEnd="url(#av)" />
        <line x1={562} y1={128} x2={658} y2={170} stroke="#6A4CE0" strokeWidth={2.5} strokeDasharray="6 5" markerEnd="url(#av)" />
        <text x={646} y={118} fontSize={11} fill="#6A4CE0" fontWeight={700} textAnchor="middle">R2</text>
      </g>
      <text x={290} y={243} fontSize={11.5} fill="#0B776F" fontWeight={600} textAnchor="middle">━ inbound feed (R1)</text>
      <text x={610} y={243} fontSize={11.5} fill="#6A4CE0" fontWeight={600} textAnchor="middle">┅ outbound triggers (R2 preview)</text>
    </svg>
  );
}

export default function J10() {
  const { run, busy } = useRunner();
  const { ladder, toast } = useStore();
  const [r2, setR2] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [phase, setPhase] = useState<'idle' | 'proposed' | 'done'>('idle');
  const lvl = ladder['dispatch_yard_move'] ?? 'L1';
  const play = () => run(async w => { setSteps([]); setPhase('idle'); for (const s of SEQ) { await w(700); setSteps(p => [...p, s]); } await w(500); setPhase('proposed'); });
  const approve = () => run(async w => { for (const s of SEQ2) { await w(700); setSteps(p => [...p, s]); } setPhase('done'); toast('Yard move completed · recorded as event #1052'); });
  const color = (d: Step['dir']) => d === 'out' ? '#6A4CE0' : d === 'in' ? '#2F68D8' : '#0E8F86';

  return (
    <>
      <JourneyHeader j={J} />
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="seg"><button className={!r2 ? 'on' : ''} onClick={() => setR2(false)} data-testid="pa-mode-r1">R1 · inbound feed</button><button className={r2 ? 'on' : ''} onClick={() => setR2(true)} data-testid="pa-mode-r2">R2 preview · two-way handoff</button></div>
        <span className="muted" style={{ fontSize: 13 }}>Load A-24129 · RDG 5318 · in yard at Y14 · moved to D09 at 11:00 by the AI manager plan (journey 1)</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 440px', gap: 16, alignItems: 'start' }}>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Partner network · Reference 3PL DC" icon={<Network size={18} color="#0E8F86" />} right={r2 ? <R2 /> : <Core label="R1 core · inbound only" />}><Diagram r2={r2} /></Card>
          {!r2 ? (
            <Card title="Inbound partner feed (read-only)" icon={<Radio size={17} color="#0E8F86" />} bodyClass="" testid="pa-feed" right={<Badge tone="green">5 sources live · simulated</Badge>}>
              <table className="t"><thead><tr><th style={{ width: 90 }}>Time</th><th>Source</th><th>Event</th><th>Detail</th><th>Level</th></tr></thead>
                <tbody>{FEED.map(f => <tr key={f.t}><td className="mono">{f.t}</td><td>{f.src}</td><td><span className="tag">{f.ev}</span></td><td>{f.d}</td><td><V level={f.v} /></td></tr>)}</tbody></table>
              <div className="faint" style={{ fontSize: 12, padding: '10px 16px' }}>In R1 NaviG8r only reads partner events and uses them to plan doors and labor. It sends nothing to robots or vehicles.</div>
            </Card>
          ) : (
            <Card title="Handoff · A-24129 · RDG 5318" icon={<Play size={17} color="#6A4CE0" />} bodyClass="" testid="pa-handoff"
              right={<button className="btn violet sm" onClick={play} disabled={busy || phase !== 'idle'} data-testid="pa-play"><Play size={14} />Run handoff</button>}>
              <div style={{ padding: 16, minHeight: 300 }}>
                {steps.length === 0 && <div className="faint">Press "Run handoff". NaviG8r sends an arrival-imminent trigger 14 minutes before dock-in.</div>}
                {steps.map((s, i) => (
                  <div key={i} className="row fadein" style={{ alignItems: 'flex-start', gap: 12, marginBottom: 12 }} data-testid={`pa-step-${i}`}>
                    <span className="mono faint" style={{ width: 70, fontSize: 12 }}>{s.t}</span>
                    <span style={{ width: 10, height: 10, borderRadius: 5, background: color(s.dir), marginTop: 4 }} />
                    <div><div style={{ fontWeight: 600, fontSize: 12.5, color: color(s.dir) }}>{s.who}</div><div>{s.text}</div></div>
                  </div>
                ))}
                {phase === 'proposed' && (
                  <div className="callout violet fadein" data-testid="pa-proposal">
                    <b>Proposed action · dispatch_yard_move.</b> Move RDG 5318 from Y14 to D09 with YT-03. Inputs: door D09 ready (sensor, V2), staging acked, gate event 06:52 (V1).
                    <div className="row" style={{ marginTop: 10 }}>
                      <button className="btn violet sm" onClick={approve} disabled={busy} data-testid="pa-approve"><Hand size={14} />{lvl === 'L1' ? 'Dispatch move (Dana)' : 'Approve, NaviG8r dispatches'}</button>
                      <span className="faint" style={{ fontSize: 12 }}>Autonomy for this action: {lvl}</span>
                    </div>
                  </div>
                )}
                {phase === 'done' && <div className="callout ok fadein" data-testid="pa-done"><CircleCheck size={15} /><b>Handoff complete.</b> The trailer is at D09 at 10:49, 6 minutes before dock-in. All three parties see the same V2 event.</div>}
              </div>
            </Card>
          )}
        </div>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Autonomy · dispatch_yard_move" right={<R2 />}>
            <LadderControl action="dispatch_yard_move" />
            <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Default L1: NaviG8r proposes, a person dispatches. L2 (R2 preview): NaviG8r dispatches after a person approves. L3 is locked.</div>
          </Card>
          <Card title="Trigger latency (simulated)" icon={<Gauge size={17} color="#0E8F86" />} testid="pa-latency">
            <div className="row" style={{ alignItems: 'baseline', gap: 8 }}><span style={{ fontSize: 30, fontWeight: 700 }}>1.4 s</span><span className="muted">p95 trigger → partner ack</span></div>
            <div style={{ height: 8, background: '#EEF1F5', borderRadius: 4, margin: '10px 0 6px', position: 'relative' }}><div style={{ width: '28%', height: 8, background: '#0E8F86', borderRadius: 4 }} /><div style={{ position: 'absolute', left: '60%', top: -4, height: 16, borderLeft: '2px dashed #C47F0A' }} /></div>
            <div className="row faint" style={{ fontSize: 12, justifyContent: 'space-between' }}><span>last 7 days · 412 triggers</span><span>target 3 s (ASSUMED)</span></div>
          </Card>
          <Card title="Three-party measurement" icon={<Users size={17} color="#0E8F86" />} testid="pa-measure">
            <dl className="kv">
              <dt>Site</dt><dd>Door idle minutes, labor staging</dd>
              <dt>Partner</dt><dd>Robot and yard-truck idle minutes</dd>
              <dt>Carrier</dt><dd>Dwell and detention hours</dd>
            </dl>
            <div className="callout gray" style={{ marginTop: 12 }}>Partner revenue share: about $15–25k per site per year against one-time integration effort (ASSUMED); breakeven at 3–5 sites. No live robots or vehicles in this prototype.</div>
          </Card>
        </div>
      </div>
    </>
  );
}
