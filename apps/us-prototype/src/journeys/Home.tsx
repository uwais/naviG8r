import { ArrowRight, ShieldCheck, Users, Layers } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, Core, R2, Kpi } from '../components/ui';

const PERSONAS = [
  ['Dock/yard supervisor', 'Fewer phone calls, a clear picture of arrivals, staging done before trucks arrive', [1, 2, 3, 7, 10]],
  ['Transportation manager', 'Lower detention cost, carrier performance data, evidence for disputes', [1, 4, 5, 6, 8]],
  ['Carrier dispatcher', 'Fast appointment confirmation, no extra app to install', [2, 5, 6]],
  ['IT/integration owner', 'Secure, low-effort integration with existing systems', [9, 10]],
  ['External agent', 'Structured, permissioned, auditable access', [5, 9]],
  ['Finance lead (buyer)', 'Measured ROI that finance accepts', [4, 8]],
  ['Physical-AI partner', 'Arrival-aware handoffs to robots and yard trucks', [10]],
] as const;

export default function Home() {
  return (
    <>
      <div className="jhead" data-testid="home"><div><div className="eyebrow">NaviG8r US buildout · v3.2 · Reference 3PL DC</div><h1>The AI supply chain manager for the dock and yard</h1>
        <div className="sub">A headless control plane that coordinates arrivals, doors, yard, labor and physical AI, and writes every handoff into one shared, verified journey record. This prototype walks through 10 journeys on synthetic data.</div></div></div>
      <div className="kpis">
        <Kpi l="Truck visits today" v="200" d="126 door appointments + 74 drop/hook" />
        <Kpi l="Need attention" v="14" d="exceptions and at-risk visits" tone="amber" />
        <Kpi l="Routine touches without a human" v="58%" d="L1 · illustrative" tone="primary" />
        <Kpi l="Journey-record events" v="1,046" d="hash-chained · checked hourly" />
        <Kpi l="Touchpoints V1 or higher" v="93%" d="target 90%+" />
        <Kpi l="Autonomy" v="L1" d="default · per action type" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 14 }} data-testid="journey-index">
        {JOURNEYS.map(j => (
          <a key={j.id} href={`#/j/${j.id}`} className="card" data-testid={`home-j${j.id}`} style={{ padding: 16, textDecoration: 'none', color: 'inherit', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><span className="mono faint" style={{ fontSize: 12 }}>J{String(j.id).padStart(2, '0')} · {j.epics.join(' / ')}</span>{j.release === 'core' ? <Core /> : <span className="row" style={{ gap: 4 }}><Core /><R2 label="R2" /></span>}</div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{j.title}</div>
            <div className="faint" style={{ fontSize: 12 }}>{j.persona}</div>
            <div className="muted" style={{ fontSize: 12.5, flex: 1 }}>{j.summary}</div>
            <div className="row" style={{ color: 'var(--primary)', fontWeight: 600, fontSize: 13 }}>Open <ArrowRight size={14} /></div>
          </a>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 16, marginTop: 16 }}>
        <Card title="Personas covered" icon={<Users size={17} color="#0E8F86" />} bodyClass="" testid="home-personas">
          <table className="t"><tbody>{PERSONAS.map(([p, n, js]) => <tr key={p}><td style={{ width: 200 }}><b>{p}</b></td><td className="muted" style={{ fontSize: 12.5 }}>{n}</td><td style={{ whiteSpace: 'nowrap' }}>{js.map(x => <a key={x} href={`#/j/${x}`} className="tag" style={{ marginRight: 4 }}>J{x}</a>)}</td></tr>)}</tbody></table>
        </Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Release scope" icon={<Layers size={17} color="#0E8F86" />}>
            <div className="row" style={{ marginBottom: 8 }}><Core /><span className="muted" style={{ fontSize: 12.5 }}>R1 pilot, Feb–Jun 2027: read-only sidecar, L0/L1, journey record v1, evidence packs, ROI ledger, API + webhooks.</span></div>
            <div className="row"><R2 /><span className="muted" style={{ fontSize: 12.5 }}>R2, Jul–Dec 2027: L2 approved actions, MCP, carrier links, robot and yard-truck triggers.</span></div>
          </Card>
          <Card title="What this prototype does not claim" icon={<ShieldCheck size={17} color="#0E8F86" />} testid="home-claims">
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 13 }}>
              <li>No live US customers, robots or vehicles. All names are fictitious.</li>
              <li>SOC 2 readiness is in progress; no certification is claimed.</li>
              <li>ROI figures are illustrative planning values, not results.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
