import { useState } from 'react';
import { Bot, Send, Sparkles, Users, Target, Gauge, Loader2, CircleCheck, ShieldCheck, Lock } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, JourneyHeader, R2, Badge } from '../components/ui';
import { LadderControl } from '../components/Ladder';
import { useRunner } from '../lib/hooks';
import { useStore } from '../lib/store';

const J = JOURNEYS[0];
const PROMPT = "Get Tuesday's inbound from Ridgeline Freight unloaded before 2pm";
type Step = { id: string; action: string; text: string; detail: string };
const STEPS: Step[] = [
  { id: 's1', action: 'query_state', text: 'Read 6 Ridgeline inbound appointments for today', detail: 'Two finish after 14:00 as scheduled: A-24129 (13:30, D07) and A-24131 (13:00, D08, 75-min live unload).' },
  { id: 's2', action: 'request_eta', text: 'Request ETAs from Ridgeline dispatch for 4 loads without a telematics fix', detail: 'Template ETA-REQ-01 · dispatcher-first, not the driver · consent on file · inside messaging hours.' },
  { id: 's3', action: 'reschedule_appointment', text: 'Move A-24129 from 13:30 at D07 to 11:00 at D09 (open slot)', detail: 'D09 is free 10:45–12:15; the load is in the yard at Y14 since 06:52 (gate event, V1).' },
  { id: 's4', action: 'stage_dock_resources', text: 'Stage 2 unloaders and 1 forklift at D08 from 12:45', detail: 'Brings the A-24131 live unload to about 50 min (site rule: 25 min per unloader pair, assumed).' },
  { id: 's5', action: 'send_carrier_notice', text: 'Notify Ridgeline dispatch of the new slot for A-24129', detail: 'Approved template APPT-CHG-02 · sent only after step 3 is confirmed.' },
];

export default function J1() {
  const { ladder, toast } = useStore();
  const { run, busy } = useRunner();
  const [input, setInput] = useState('');
  const [sent, setSent] = useState('');
  const [phase, setPhase] = useState<'idle' | 'planning' | 'plan' | 'exec' | 'done'>('idle');
  const [thinking, setThinking] = useState(0);
  const [stepState, setStepState] = useState<Record<string, 'run' | 'done'>>({});
  const asked = phase !== 'idle';

  const send = () => run(async w => {
    setSent(input.trim() || PROMPT); setInput('');
    setPhase('planning'); setThinking(0);
    for (let i = 1; i <= 4; i++) { await w(550); setThinking(i); }
    await w(300); setPhase('plan');
  });
  const approve = () => run(async w => {
    setPhase('exec');
    for (const s of STEPS) { setStepState(p => ({ ...p, [s.id]: 'run' })); await w(s.action === 'request_eta' ? 1100 : 700); setStepState(p => ({ ...p, [s.id]: 'done' })); }
    await w(300); setPhase('done'); toast('Plan executed · 5 actions recorded in the audit log');
  });
  const lvl = (a: string) => ladder[a] ?? 'L1';
  const result = (s: Step) => {
    switch (s.action) {
      case 'query_state': return 'Read-only · no side effects';
      case 'request_eta': return '4 requests sent · 3 replies in 6 min (simulated) · A-24125 ETA 11:50';
      case 'reschedule_appointment': return lvl(s.action) === 'L2' ? 'Approved by Dana W. · executed through the dock-scheduling connector' : 'Suggestion accepted · Dana W. made the change in the dock scheduler';
      case 'stage_dock_resources': return 'Labor plan updated · Team B lead notified by SMS';
      default: return 'Sent to allowlisted recipient · Ridgeline dispatch';
    }
  };
  const thinkingLines = ['Parsing intent: carrier, day, deadline', 'Reading appointments and yard state', 'Checking door and labor capacity', 'Drafting typed actions under site policy'];

  return (
    <>
      <JourneyHeader j={J} />
      <div className="grid" style={{ gridTemplateColumns: '1fr 420px', alignItems: 'start' }}>
        <Card title="AI supply chain manager" icon={<Bot size={18} color="#0E8F86" />} right={<Badge tone="outline">Site REF-DC-01 · Tue Apr 27</Badge>} bodyClass="" testid="ai-panel">
          <div style={{ padding: '18px 20px', minHeight: 640, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {!asked && (
              <div className="fadein" style={{ padding: '40px 10px', textAlign: 'center' }}>
                <div style={{ width: 54, height: 54, borderRadius: 14, background: 'var(--primary-50)', display: 'grid', placeItems: 'center', margin: '0 auto 14px' }}><Sparkles color="#0E8F86" /></div>
                <div style={{ fontSize: 18, fontWeight: 650 }}>What should happen at the dock today?</div>
                <div className="muted" style={{ marginTop: 6 }}>Ask in plain language. You get a plan first; nothing runs until you approve it.</div>
                <div className="row" style={{ justifyContent: 'center', marginTop: 20, flexWrap: 'wrap' }}>
                  <button className="btn" data-testid="ai-suggest-1" onClick={() => setInput(PROMPT)}>Get Tuesday's inbound from Ridgeline Freight unloaded before 2pm</button>
                  <button className="btn" data-testid="ai-suggest-2" onClick={() => setInput('Why was trailer 4471 held three hours?')}>Why was trailer 4471 held three hours?</button>
                </div>
              </div>
            )}
            {asked && <div className="fadein" style={{ alignSelf: 'flex-end', background: '#0F1D2E', color: '#fff', padding: '10px 14px', borderRadius: '14px 14px 4px 14px', maxWidth: '70%' }} data-testid="ai-user-msg">{sent || PROMPT}</div>}
            {phase === 'planning' && (
              <div className="fadein card" style={{ padding: 16, maxWidth: 560 }} data-testid="ai-thinking">
                {thinkingLines.map((t, i) => <div key={t} className="row" style={{ padding: '4px 0', color: i < thinking ? 'var(--ink)' : 'var(--faint)' }}>{i < thinking ? <CircleCheck size={15} color="#1E8E50" /> : i === thinking ? <Loader2 size={15} className="spin" /> : <span style={{ width: 15 }} />}{t}</div>)}
              </div>
            )}
            {(phase === 'plan' || phase === 'exec' || phase === 'done') && (
              <div className="fadein" style={{ border: '1px solid var(--primary-100)', borderRadius: 12, overflow: 'hidden' }} data-testid="plan-card">
                <div style={{ background: 'var(--primary-50)', padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Bot size={18} color="#0B776F" /><b>Proposed plan</b><span className="muted">· 5 typed actions · nothing has run yet</span>
                  <span style={{ marginLeft: 'auto' }} className="badge b-green" data-testid="plan-confidence"><Gauge size={12} />Confidence 0.81 · medium-high</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0, borderBottom: '1px solid var(--border)' }}>
                  <div style={{ padding: '12px 16px', borderRight: '1px solid var(--border)' }}>
                    <div className="row muted" style={{ fontSize: 12, fontWeight: 600 }}><Users size={14} />AFFECTED PARTIES</div>
                    <div className="pill-list" style={{ marginTop: 8 }}><Badge tone="blue">Ridgeline Freight dispatch</Badge><Badge tone="gray">Dock team B</Badge><Badge tone="gray">Yard</Badge><Badge tone="gray">Tamarack Home Goods (client)</Badge></div>
                  </div>
                  <div style={{ padding: '12px 16px' }}>
                    <div className="row muted" style={{ fontSize: 12, fontWeight: 600 }}><Target size={14} />EXPECTED EFFECT</div>
                    <div style={{ marginTop: 6 }}>Last Ridgeline unload done by <b>~13:35</b> instead of 14:20. Detention-risk visits <b>2 → 0</b> (estimate).</div>
                  </div>
                </div>
                <div>
                  {STEPS.map((s, i) => { const st = stepState[s.id]; const l = lvl(s.action); return (
                    <div key={s.id} style={{ display: 'flex', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--border)' }} data-testid={`plan-step-${i + 1}`}>
                      <div className={`stepnum ${st === 'done' ? 'done' : st === 'run' ? 'run' : ''}`}>{st === 'run' ? <Loader2 size={13} className="spin" /> : st === 'done' ? '✓' : i + 1}</div>
                      <div style={{ flex: 1 }}>
                        <div className="row" style={{ gap: 8 }}><span className="tag">{s.action}</span><b style={{ fontWeight: 600 }}>{s.text}</b></div>
                        <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>{st === 'done' ? <span style={{ color: 'var(--green)' }}>{result(s)}</span> : s.detail}</div>
                      </div>
                      <div className="row" style={{ alignItems: 'flex-start', gap: 6 }}>
                        <span className={`badge ${l === 'L2' ? 'b-r2' : l === 'L0' ? 'b-gray' : 'b-blue'}`} data-testid={`plan-step-${i + 1}-level`}>{l} · {l === 'L0' ? 'observe' : l === 'L1' ? 'suggest' : 'approve'}</span>
                      </div>
                    </div>
                  ); })}
                </div>
                <div style={{ padding: '12px 16px', display: 'flex', gap: 10, alignItems: 'center', background: 'var(--surface-2)' }}>
                  <span className="row muted" style={{ fontSize: 12.5 }}><Lock size={13} />Typed actions only · approved templates · allowlisted recipients</span>
                  <div style={{ marginLeft: 'auto' }} className="row">
                    {phase === 'plan' && <><button className="btn" data-testid="plan-edit">Edit plan</button><button className="btn primary" data-testid="plan-approve" onClick={approve} disabled={busy}><ShieldCheck size={15} />Approve plan</button></>}
                    {phase === 'exec' && <span className="row muted"><Loader2 size={15} className="spin" />Running approved actions…</span>}
                    {phase === 'done' && <span className="badge b-green" data-testid="plan-done"><CircleCheck size={13} />Done · audit A-77812 to A-77816</span>}
                  </div>
                </div>
              </div>
            )}
            <div style={{ marginTop: 'auto', display: 'flex', gap: 10, border: '1px solid var(--border-2)', borderRadius: 12, padding: 8, background: '#fff' }}>
              <input className="input" style={{ border: 0, outline: 'none' }} placeholder="Ask the AI manager… e.g. Get Tuesday's inbound from Ridgeline Freight unloaded before 2pm" value={input} onChange={e => setInput(e.target.value)} data-testid="ai-input" onKeyDown={e => { if (e.key === 'Enter' && !busy && !asked) send(); }} />
              <button className="btn primary" onClick={send} disabled={busy || asked} data-testid="ai-send"><Send size={15} />Send</button>
            </div>
          </div>
        </Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Autonomy ladder · this plan" right={<Badge tone="outline">per action type · per site</Badge>} testid="ladder-card">
            <div className="col" style={{ gap: 12 }}>
              {STEPS.map(s => (
                <div key={s.id} className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="tag">{s.action}</span><LadderControl action={s.action} compact />
                </div>
              ))}
            </div>
            <div className="divider" />
            <div style={{ fontSize: 12.5 }} className="col">
              <div><b>L0</b> observe · <b>L1</b> suggest (default) · <b>L2</b> act after approval · <b>L3</b> act within policy limits</div>
              <div className="muted">Promotion uses the lower confidence bound, not the raw rate. Appointment and charge changes stay at L2 through Phase 2. L3 thresholds are assumptions to tune in pilots.</div>
              {lvl('reschedule_appointment') === 'L2' && <div className="callout violet fadein" data-testid="ladder-l2-note"><R2 />reschedule_appointment at L2 executes after your approval. This is planned for R2.</div>}
            </div>
          </Card>
          <Card title="Promotion evidence · reschedule_appointment" testid="promotion-card">
            <div className="kv"><dt>Suggestions (60 days)</dt><dd>236</dd><dt>Accepted</dt><dd>232 (98.3%)</dd><dt>Lower bound (95%)</dt><dd>95.7% · eligible for L2</dd><dt>L2 threshold</dt><dd>95%+ over 100 actions (assumed)</dd></div>
            <div className="callout gray" style={{ marginTop: 12 }}>Illustrative numbers. Written customer authorization and counsel review come before any L2 action.</div>
          </Card>
        </div>
      </div>
    </>
  );
}
