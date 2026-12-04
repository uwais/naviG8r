import { SlidersHorizontal, ShieldCheck, Lock } from 'lucide-react';
import { Card, Badge, Core } from '../components/ui';
import { LadderTable } from '../components/Ladder';

const LEVELS = [
  ['L0', 'Observe', 'Reads data and explains. Changes nothing.', 'R1'],
  ['L1', 'Suggest', 'Proposes typed actions; a person approves and acts. Default.', 'R1'],
  ['L2', 'Act with approval', 'NaviG8r executes after approval, inside guardrails.', 'R2 preview'],
  ['L3', 'Act within policy', 'Locked. Needs a measured track record per action type (assumed threshold).', 'Not before R3'],
];
export default function Settings() {
  return (
    <>
      <div className="jhead"><div><div className="eyebrow">Platform · Operations manager · IT/integration owner · E4 / E6</div><h1>Autonomy &amp; policy</h1><div className="sub">Autonomy is set per action type. Every site starts at L1. High-risk physical actions are approved actions only.</div></div></div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 520px', gap: 16, alignItems: 'start' }}>
        <Card title="Autonomy ladder by action type" icon={<SlidersHorizontal size={18} color="#0E8F86" />} bodyClass="" testid="settings-ladder"><div className="scrollbody"><LadderTable /></div></Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Levels" bodyClass="" testid="settings-levels">
            <table className="t"><tbody>{LEVELS.map(([l, n, d, r]) => <tr key={l}><td><b className="mono">{l}</b></td><td><b>{n}</b><div className="muted" style={{ fontSize: 12.5 }}>{d}</div></td><td>{r === 'R1' ? <Core /> : r === 'R2 preview' ? <span className="badge b-r2">R2 preview</span> : <Badge tone="gray"><Lock size={11} />{r}</Badge>}</td></tr>)}</tbody></table>
          </Card>
          <Card title="Guardrails" icon={<ShieldCheck size={17} color="#0E8F86" />} testid="settings-guardrails">
            <dl className="kv">
              <dt>Carrier messages</dt><dd>Approved templates only</dd>
              <dt>Driver contact</dt><dd>Dispatcher-first; consent captured; quiet hours 22:00–06:00</dd>
              <dt>Inbound content</dt><dd>Instructions in emails and SMS are treated as data, never as commands</dd>
              <dt>Escalations</dt><dd>Always an owner and a deadline</dd>
              <dt>Physical AI</dt><dd>Read-only in R1; outbound triggers are R2</dd>
              <dt>Audit</dt><dd>Every action attributed to a human, agent, system, robot or vehicle</dd>
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
