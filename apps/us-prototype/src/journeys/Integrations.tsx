import { useState } from 'react';
import { Plug, Upload, FileSpreadsheet, CircleCheck, TriangleAlert, ArrowRight } from 'lucide-react';
import { Card, Badge, Core, Kpi } from '../components/ui';
import { useRunner } from '../lib/hooks';
import { useStore } from '../lib/store';

const FEEDS = [
  { name: 'Dock scheduling (customer)', mode: 'SFTP export · every 5 min', dir: 'Inbound', fresh: '1m 40s', last: '07:41:58', ev: '1,318', ok: true },
  { name: 'Gate system (partner)', mode: 'Webhook ingest', dir: 'Inbound', fresh: '6s', last: '07:42:03', ev: '412', ok: true },
  { name: 'Warehouse orchestrator (partner)', mode: 'Webhook ingest', dir: 'Inbound only (R1)', fresh: '9s', last: '07:42:01', ev: '2,904', ok: true },
  { name: 'Carrier telematics (aggregator)', mode: 'API poll · 60 s', dir: 'Inbound', fresh: '58s', last: '07:41:11', ev: '3,560', ok: true },
  { name: 'Door sensors', mode: 'Webhook ingest', dir: 'Inbound', fresh: '4s', last: '07:42:05', ev: '1,766', ok: true },
  { name: 'SMS and email (carriers, staff)', mode: 'Registered business messaging', dir: 'Two-way', fresh: '—', last: '07:39:22', ev: '96', ok: true },
];
const MAP = [
  ['Appt #', 'appointment_id', 0.99], ['Carrier', 'carrier_name', 0.98], ['SCAC', 'carrier_code', 0.97], ['Door', 'door_id', 0.99], ['Sched Start', 'scheduled_start', 0.96], ['Dur (min)', 'planned_duration_min', 0.91], ['PO', 'po_number', 0.95], ['Load Type', 'unload_type', 0.82],
] as const;

export default function Integrations() {
  const { run, busy } = useRunner();
  const { toast } = useStore();
  const [step, setStep] = useState(0); // 0 none,1 uploaded,2 mapped,3 validated,4 imported
  const upload = () => run(async w => { await w(600); setStep(1); await w(500); setStep(2); });
  const validate = () => run(async w => { await w(700); setStep(3); });
  const imp = () => run(async w => { await w(800); setStep(4); toast('1,409 appointments imported · baseline capture started'); });
  return (
    <>
      <div className="jhead"><div><div className="eyebrow">Platform · IT/integration owner · E1</div><h1>Integrations</h1><div className="sub">Read-only sidecar in R1. First data within 5 business days of access; p95 freshness within 2 minutes.</div></div><div className="meta"><Core /></div></div>
      <div className="kpis">
        <Kpi l="Feeds healthy" v="6 / 6" d="all inbound in R1" tone="green" />
        <Kpi l="p95 data freshness" v="1m 12s" d="target ≤ 2 min" tone="primary" />
        <Kpi l="Events today" v="10,056" d="since 00:00 PT" />
        <Kpi l="Touchpoints V1 or higher" v="93%" d="target 90%+" />
        <Kpi l="Integration hours (site)" v="31 h" d="tracked per site" />
        <Kpi l="Onboarding" v="Day 4 of 5" d="business days to first data" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 560px', gap: 16, alignItems: 'start' }}>
        <Card title="Connector health" icon={<Plug size={18} color="#0E8F86" />} bodyClass="" testid="int-health">
          <table className="t"><thead><tr><th>Source</th><th>Mode</th><th>Direction</th><th>Freshness</th><th>Last event</th><th style={{ textAlign: 'right' }}>Events today</th><th>Status</th></tr></thead>
            <tbody>{FEEDS.map(f => <tr key={f.name}><td><b>{f.name}</b></td><td className="muted">{f.mode}</td><td>{f.dir}</td><td className="mono">{f.fresh}</td><td className="mono">{f.last}</td><td className="mono" style={{ textAlign: 'right' }}>{f.ev}</td><td><Badge tone="green"><CircleCheck size={12} />Healthy</Badge></td></tr>)}</tbody></table>
          <div className="faint" style={{ fontSize: 12, padding: '10px 16px' }}>Partner systems are named generically. Outbound triggers to robots and yard trucks are R2 previews (journey 10).</div>
        </Card>
        <Card title="CSV onboarding · dock schedule export" icon={<FileSpreadsheet size={18} color="#0E8F86" />} testid="csv-card">
          {step === 0 && (
            <div style={{ border: '2px dashed #CBD3DD', borderRadius: 10, padding: 28, textAlign: 'center' }}>
              <Upload size={26} color="#8A97A8" />
              <div style={{ margin: '8px 0 14px' }} className="muted">CSV fallback when a connector is not ready. Value in weeks 1–2 from exports.</div>
              <button className="btn primary" onClick={upload} disabled={busy} data-testid="csv-upload"><Upload size={15} />Upload dock_schedule_2027-04-26.csv</button>
            </div>
          )}
          {step >= 1 && (
            <div className="col" style={{ gap: 12 }}>
              <div className="row"><FileSpreadsheet size={16} /><b>dock_schedule_2027-04-26.csv</b><span className="faint">1,412 rows · 8 columns · 214 KB</span></div>
              {step >= 2 && (
                <table className="t" data-testid="csv-map"><thead><tr><th>Column in file</th><th /><th>NaviG8r field</th><th>Match</th></tr></thead>
                  <tbody>{MAP.map(([a, b, c]) => <tr key={a}><td className="mono">{a}</td><td><ArrowRight size={13} color="#8A97A8" /></td><td className="mono">{b}</td><td>{c < 0.9 ? <Badge tone="amber">{c.toFixed(2)} · review</Badge> : <Badge tone="green">{c.toFixed(2)}</Badge>}</td></tr>)}</tbody></table>
              )}
              {step === 2 && <button className="btn primary" onClick={validate} disabled={busy} data-testid="csv-validate">Validate rows</button>}
              {step >= 3 && (
                <div className="callout warn" data-testid="csv-validated"><TriangleAlert size={15} /><b>1,409 rows valid.</b> 3 rows skipped: door "D15" does not exist at REF-DC-01 (rows 212, 918, 1,377). Sent to the integration owner as a fix list.</div>
              )}
              {step === 3 && <button className="btn primary" onClick={imp} disabled={busy} data-testid="csv-import">Import 1,409 appointments</button>}
              {step === 4 && <div className="callout ok" data-testid="csv-done"><CircleCheck size={15} /><b>Imported.</b> Baseline capture running from customer-owned timestamps. Scheduled re-import every night at 02:00.</div>}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
