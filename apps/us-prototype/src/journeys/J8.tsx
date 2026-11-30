import { useState } from 'react';
import { ChartLine, FileText, FlaskConical, Download, CircleCheck } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, JourneyHeader, Badge, Kpi } from '../components/ui';
import { useStore } from '../lib/store';

const J = JOURNEYS[7];
const T = [23.4, 22.1, 24.0, 22.9, 22.6, 21.4, 20.8, 20.1, 19.6, 19.9, 19.2, 19.5];
const H = [22.8, 21.7, 23.6, 22.5, 23.1, 22.9, 23.4, 22.6, 23.2, 23.6, 22.7, 23.3];
const WEEKS = ['Feb 1', 'Feb 8', 'Feb 15', 'Feb 22', 'Mar 1', 'Mar 8', 'Mar 15', 'Mar 22', 'Mar 29', 'Apr 5', 'Apr 12', 'Apr 19'];
const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const DID = (avg(T.slice(8)) - avg(H.slice(8))) - (avg(T.slice(0, 4)) - avg(H.slice(0, 4)));
const VISITS = 2800; // treated half: 100 visits/day x 28 days
const DET_H = Math.round(-DID * VISITS / 100);
const ci = (x: number, p = 0.36) => [Math.round(x * (1 - p)), Math.round(x * (1 + p))];
const DET_USD = Math.round(DET_H * 50 * 0.55);
const COORD_H = 236, COORD_USD = Math.round(COORD_H * 31 * 0.5);
const IDLE_H = 214, IDLE_USD = Math.round(IDLE_H * 28.85);
const PERIOD_USD = DET_USD + COORD_USD + IDLE_USD;
const ANNUAL = Math.round(PERIOD_USD * 26 / 1000);
const k = (n: number) => `$${(n / 1000).toFixed(1)}k`;

function Chart() {
  const W = 1500, Hh = 400, pl = 44, pr = 16, pt = 18, pb = 34;
  const x = (i: number) => pl + i * (W - pl - pr) / (T.length - 1);
  const y = (v: number) => pt + (25 - v) / (25 - 17) * (Hh - pt - pb);
  const line = (a: number[]) => a.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} width="100%" height={Hh} data-testid="did-chart">
      <rect x={x(0) - 10} y={pt} width={x(3) - x(0) + 20} height={Hh - pt - pb} fill="#F1F4F8" />
      <rect x={x(8) - 10} y={pt} width={x(11) - x(8) + 20} height={Hh - pt - pb} fill="#E6F4F2" opacity={.7} />
      <text x={x(0)} y={pt + 14} fontSize={11} fill="#6B7A8D" fontWeight={600}>BASELINE · 4 WEEKS</text>
      <text x={x(8)} y={pt + 14} fontSize={11} fill="#0B5F59" fontWeight={600}>STATEMENT PERIOD</text>
      <line x1={x(4) - 18} x2={x(4) - 18} y1={pt} y2={Hh - pb} stroke="#0F1B2A" strokeDasharray="4 4" /><text x={x(4) - 14} y={Hh - pb - 8} fontSize={11} fill="#0F1B2A">go-live Mar 1</text>
      {[17, 19, 21, 23, 25].map(v => <g key={v}><line x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} stroke="#E4E8EE" /><text x={pl - 8} y={y(v) + 4} fontSize={11} fill="#8A97A8" textAnchor="end" fontFamily="JetBrains Mono">{v}</text></g>)}
      {WEEKS.map((w, i) => <text key={w} x={x(i)} y={Hh - 12} fontSize={11} fill="#8A97A8" textAnchor="middle">{w}</text>)}
      <polyline points={line(H)} fill="none" stroke="#8A97A8" strokeWidth={2.5} />
      <polyline points={line(T)} fill="none" stroke="#0E8F86" strokeWidth={3} />
      <text data-testid="illustrative" x={W / 2} y={Hh / 2 + 10} fontSize={64} fontWeight={800} fill="#C47F0A" opacity={.08} textAnchor="middle" letterSpacing={12}>ILLUSTRATIVE</text>
      {T.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={3.5} fill="#0E8F86" />)}
      {H.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={3} fill="#8A97A8" />)}
    </svg>
  );
}

export default function J8() {
  const { toast } = useStore();
  const [tab, setTab] = useState<'overview' | 'statement' | 'method'>('overview');
  const [approved, setApproved] = useState(false);
  const rows = [
    { lever: 'Detention fees avoided', qty: `${DET_H} h`, ci: ci(DET_H).map(v => `${v}`).join('–') + ' h', usd: DET_USD, basis: '$50/h, 55% of invoiced detention collected (ATRI); DiD vs holdout' },
    { lever: 'Coordination labor freed', qty: `${COORD_H} h`, ci: ci(COORD_H, .3).join('–') + ' h', usd: COORD_USD, basis: '$31 per loaded hour, 50% realization rule' },
    { lever: 'Dock labor staged to arrivals', qty: `${IDLE_H} idle h`, ci: ci(IDLE_H, .4).join('–') + ' h', usd: IDLE_USD, basis: '~$60k FTE ($28.85/h); idle hours vs holdout' },
  ];
  return (
    <div style={{ position: 'relative' }}>
            <JourneyHeader j={J} right={<Badge tone="amber" testid="assumed-badge">ASSUMED · illustrative values</Badge>} />
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="seg">{(['overview', 'statement', 'method'] as const).map(t => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)} data-testid={`roi-tab-${t}`}>{t === 'overview' ? 'Overview' : t === 'statement' ? 'Monthly statement' : 'Method'}</button>)}</div>
        <span className="muted" style={{ fontSize: 13 }}>Statement period Mar 29 – Apr 25 2027 · treated half: 100 visits/day · holdout half: 100 visits/day</span>
      </div>
      {tab === 'overview' && (
        <>
          <div className="kpis">
            <Kpi l="Detention hours avoided" v={`${DET_H} h`} d={`90% CI ${ci(DET_H).join('–')} h`} tone="primary" />
            <Kpi l="Diff-in-diff · h per 100 visits" v={DID.toFixed(1)} d="treated vs holdout, vs baseline" />
            <Kpi l="Routine touches without a human" v="58%" d="E2 target at L1: 50%+" />
            <Kpi l="Value this period" v={k(PERIOD_USD)} d="3 committed levers" />
            <Kpi l="Annualized run-rate" v={`$${ANNUAL}k`} d="whole site, if rolled out" />
            <Kpi l="vs $75k planning fee" v={`${(ANNUAL / 75).toFixed(1)}x`} d="PRD conservative case 2.9–6.2x" tone="green" />
          </div>
          <Card title="Detention hours per 100 visits · treated doors vs holdout doors" icon={<ChartLine size={18} color="#0E8F86" />} right={<div className="row" style={{ gap: 14, fontSize: 12.5 }}><span className="row" style={{ gap: 6 }}><span style={{ width: 16, height: 3, background: '#0E8F86' }} />Treated (NaviG8r)</span><span className="row" style={{ gap: 6 }}><span style={{ width: 16, height: 3, background: '#8A97A8' }} />Holdout</span></div>}>
            <Chart />
            <div className="faint" style={{ fontSize: 12 }}>Customer-owned timestamps (gate, YMS, dock scheduling). Weekly averages. Synthetic series for illustration.</div>
          </Card>
        </>
      )}
      {tab === 'statement' && (
        <Card title="ROI statement · April 2027 (period 2 of 3)" icon={<FileText size={18} color="#0E8F86" />} bodyClass="" testid="roi-statement"
          right={approved ? <Badge tone="green" testid="roi-approved"><CircleCheck size={12} />Signed off · Priya Raman, finance</Badge> : <div className="row"><button className="btn sm" onClick={() => toast('roi-statement-2027-04.pdf saved (simulated)')} data-testid="roi-export"><Download size={14} />Export</button><button className="btn sm primary" onClick={() => { setApproved(true); toast('Statement signed off by Priya Raman (finance)'); }} data-testid="roi-approve">Sign off</button></div>}>
          <table className="t">
            <thead><tr><th>Lever</th><th>Measured (treated)</th><th>90% CI</th><th style={{ textAlign: 'right' }}>Value</th><th>Basis (ASSUMED rates)</th></tr></thead>
            <tbody>
              {rows.map(r => <tr key={r.lever}><td><b>{r.lever}</b></td><td className="mono">{r.qty}</td><td className="mono">{r.ci}</td><td className="mono" style={{ textAlign: 'right' }}><b>{k(r.usd)}</b></td><td className="muted" style={{ fontSize: 12.5 }}>{r.basis}</td></tr>)}
              <tr style={{ background: '#F7F9FB' }}><td><b>Total this period</b></td><td /><td /><td className="mono" style={{ textAlign: 'right' }}><b>{k(PERIOD_USD)}</b></td><td className="muted" style={{ fontSize: 12.5 }}>Annualized for whole site: ${ANNUAL}k vs PRD conservative case $214–468k</td></tr>
              <tr><td className="muted">Tender acceptance and rate effect</td><td className="faint">not measured</td><td /><td className="faint" style={{ textAlign: 'right' }}>—</td><td className="faint" style={{ fontSize: 12.5 }}>Upside lever, excluded from commitments</td></tr>
            </tbody>
          </table>
        </Card>
      )}
      {tab === 'statement' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginTop: 16 }}>
          <Card title="Data quality"><dl className="kv"><dt>Visits in period</dt><dd>5,600 (2,800 treated)</dd><dt>V1+ timestamps</dt><dd>97.8% of touchpoints</dd><dt>Excluded days</dt><dd>None</dd></dl></Card>
          <Card title="Holdout integrity"><dl className="kv"><dt>Split</dt><dd>Doors D01–D07 vs D08–D14</dd><dt>Baseline gap</dt><dd>+0.4 h per 100 visits</dd><dt>Assignment</dt><dd>Fixed for the 90-day pilot</dd></dl></Card>
          <Card title="Evidence"><div className="muted">Each line links to the journey-record events behind it, so finance can sample any visit and re-check the math.</div></Card>
        </div>
      )}
      {tab === 'method' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }} data-testid="roi-method">
          <Card title="Measurement plan (signed before go-live)" icon={<FlaskConical size={17} color="#0E8F86" />}>
            <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
              <li><b>Baseline:</b> 4 weeks (Feb 1–28 2027) from customer-owned timestamps.</li>
              <li><b>Holdout:</b> 50/50 split of doors; D01–D07 treated, D08–D14 holdout, fixed for the 90-day pilot.</li>
              <li><b>Estimator:</b> difference-in-differences removes volume, weather and staffing effects.</li>
              <li><b>Realization rule:</b> freed hours count only when redeployed or a hire is avoided (50%).</li>
              <li><b>Output:</b> a monthly statement with confidence intervals.</li>
            </ol>
          </Card>
          <Card title="Planning model (PRD section 20)" icon={<FileText size={17} color="#0E8F86" />} bodyClass="">
            <table className="t"><thead><tr><th>Lever</th><th style={{ textAlign: 'right' }}>Per site per year</th></tr></thead><tbody>
              <tr><td>Coordination labor freed</td><td className="mono" style={{ textAlign: 'right' }}>$41–135k</td></tr>
              <tr><td>Detention fees avoided</td><td className="mono" style={{ textAlign: 'right' }}>$53–93k</td></tr>
              <tr><td>Dock labor staged to arrivals</td><td className="mono" style={{ textAlign: 'right' }}>$120–240k</td></tr>
              <tr style={{ background: '#F7F9FB' }}><td><b>Conservative total</b></td><td className="mono" style={{ textAlign: 'right' }}><b>$214–468k · 2.9–6.2x</b></td></tr>
            </tbody></table>
            <div className="faint" style={{ fontSize: 12, padding: '10px 16px' }}>All planning values are assumptions to validate in pilots. Stress case: about $111k (1.5x).</div>
          </Card>
        </div>
      )}
    </div>
  );
}
