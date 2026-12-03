import { useState, ReactNode } from 'react';
import { Terminal, KeyRound, ScrollText, Users, Ban, Play, RotateCw, HelpCircle, Bot, User, Server, Cpu, Truck, Plug } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, JourneyHeader, Badge, Drawer, R2, Core } from '../components/ui';
import { useRunner } from '../lib/hooks';
import { useStore } from '../lib/store';

const J = JOURNEYS[8];
type Call = { t: string; req: string; body?: string; code: number; res: string; audit: { action: string; decision: string; why: string; policy: string; level: string } };
const SESSION: Call[] = [
  { t: '08:02:11', req: 'GET /v1/appointments?carrier=CLH&site=REF-DC-01&date=2027-04-27', code: 200, res: '3 appointments · A-24140 12:00 D09 (rescheduled 07:51), A-24163 14:30 D02, A-24171 16:00 D10', audit: { action: 'query_state', decision: 'allowed', why: 'Read within delegated scope: carrier CLH at REF-DC-01.', policy: 'scope appointments:read (carrier=CLH, site=REF-DC-01)', level: 'L0 · read only' } },
  { t: '08:02:13', req: 'POST /v1/events', body: '{ "type": "eta.reported", "appointment": "A-24163", "eta": "15:20", "evidence": "telematics:CLH-3105" }', code: 201, res: 'event #1048 appended · V1 (carrier telematics) · reconcile started', audit: { action: 'report_eta', decision: 'allowed', why: 'ETA writes are granted to the carrier\'s agent; event recorded as V1 because it carries a telematics reference.', policy: 'scope eta:write (carrier=CLH)', level: 'L1 · record only' } },
  { t: '08:02:15', req: 'POST /v1/actions/reschedule_appointment', body: '{ "appointment": "A-24163", "to": { "time": "15:30", "door": "D04" } }', code: 202, res: 'proposal P-3307 created · pending dock approval (L1) · explain: /v1/explain/P-3307', audit: { action: 'reschedule_appointment', decision: 'proposal', why: 'Appointment changes by external agents need a human at L1. The proposal waits for the dock supervisor.', policy: 'autonomy reschedule_appointment = L1', level: 'L1 · human approves' } },
  { t: '08:02:16', req: 'GET /v1/appointments?site=REF-DC-02', code: 403, res: 'out_of_scope · token is not delegated for site REF-DC-02', audit: { action: 'query_state', decision: 'denied', why: 'The token only covers REF-DC-01. Nothing about REF-DC-02 was returned.', policy: 'scope appointments:read (site=REF-DC-01)', level: 'n/a' } },
];
const RETRY: Call = { t: '08:04:40', req: 'GET /v1/appointments?carrier=CLH&site=REF-DC-01', code: 401, res: 'token_revoked · revoked 08:04:31 by Sam Okoye', audit: { action: 'query_state', decision: 'denied', why: 'Token tok_wp_7f3a was revoked. Revocation takes effect on the next call.', policy: 'token status = revoked', level: 'n/a' } };
const decTone: Record<string, string> = { allowed: 'green', proposal: 'blue', denied: 'red', revoked: 'red' };
const ACTORS: { kind: string; I: typeof Bot; name: string; id: string; scope: string; rel: ReactNode }[] = [
  { kind: 'Human', I: User, name: 'Dana Whitfield', id: 'usr_dw01', scope: 'Dock supervisor · REF-DC-01 · approve L1', rel: <Core /> },
  { kind: 'Agent', I: Bot, name: 'NaviG8r AI manager', id: 'agt_core', scope: 'Action catalog per autonomy ladder', rel: <Core /> },
  { kind: 'Agent (external)', I: Bot, name: 'Waypoint Dispatch Agent', id: 'agt_wp_cobalt', scope: 'Delegated by Cobalt Line Haul · CLH at REF-DC-01', rel: <Core label="R1 core · API" /> },
  { kind: 'System', I: Server, name: 'Gate system (partner)', id: 'sys_gate', scope: 'Write gate events · REF-DC-01', rel: <Core /> },
  { kind: 'Robot', I: Cpu, name: 'Warehouse orchestrator (partner)', id: 'rbt_orch', scope: 'Inbound events in R1; receive triggers in R2', rel: <R2 /> },
  { kind: 'Vehicle', I: Truck, name: 'Yard truck (partner)', id: 'veh_yt03', scope: 'Accept yard moves; confirm drop', rel: <R2 /> },
];

export default function J9() {
  const { run, busy } = useRunner();
  const { toast } = useStore();
  const [log, setLog] = useState<Call[]>([]);
  const [revoked, setRevoked] = useState(false);
  const [explain, setExplain] = useState<Call | null>(null);
  const [tab, setTab] = useState<'session' | 'actors'>('session');
  const start = () => run(async w => { setLog([]); for (const c of SESSION) { await w(650); setLog(l => [...l, c]); } });
  const revoke = () => { setRevoked(true); toast('Token tok_wp_7f3a revoked · Cobalt Line Haul notified'); };
  const retry = () => run(async w => { await w(500); setLog(l => [...l, RETRY]); });

  return (
    <>
      <JourneyHeader j={J} />
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="seg"><button className={tab === 'session' ? 'on' : ''} onClick={() => setTab('session')} data-testid="cp-tab-session">Agent session (REST API)</button><button className={tab === 'actors' ? 'on' : ''} onClick={() => setTab('actors')} data-testid="cp-tab-actors">Actors &amp; MCP</button></div>
        <span className="muted" style={{ fontSize: 13 }}>Same policy engine, autonomy ladder and audit log for every caller.</span>
      </div>
      {tab === 'session' ? (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 420px', gap: 16, alignItems: 'start' }}>
          <div className="col" style={{ gap: 16 }}>
            <Card title="Waypoint Dispatch Agent → NaviG8r API" icon={<Terminal size={18} color="#0E8F86" />} bodyClass="" testid="cp-log"
              right={<div className="row">{!revoked ? <button className="btn primary sm" onClick={start} disabled={busy} data-testid="cp-run"><Play size={14} />Run agent session</button> : <button className="btn sm" onClick={retry} disabled={busy || log.includes(RETRY)} data-testid="cp-retry"><RotateCw size={14} />Agent retries</button>}</div>}>
              <div style={{ background: '#0D1A2B', color: '#D6E2F0', fontFamily: 'JetBrains Mono, monospace', fontSize: 12.5, padding: 16, minHeight: 330, borderRadius: '0 0 12px 12px' }}>
                {log.length === 0 && <div style={{ color: '#6E819A' }}># External agent operated by Cobalt Line Haul. Token tok_wp_7f3a (scoped). Press "Run agent session".</div>}
                {log.map((c, i) => (
                  <div key={i} className="fadein" style={{ marginBottom: 14 }} data-testid={`cp-call-${i}`}>
                    <div><span style={{ color: '#6E819A' }}>{c.t}</span>  <span style={{ color: '#7FE0D6' }}>{c.req}</span></div>
                    {c.body && <div style={{ color: '#A9B8CB', paddingLeft: 78 }}>{c.body}</div>}
                    <div style={{ paddingLeft: 78 }}><span style={{ color: c.code < 300 ? '#6BD69A' : c.code < 400 ? '#86AEF5' : '#F08A8A', fontWeight: 600 }}>← {c.code}</span> <span>{c.res}</span></div>
                  </div>
                ))}
              </div>
            </Card>
            <Card title="Audit log" icon={<ScrollText size={17} color="#0E8F86" />} bodyClass="" testid="cp-audit">
              <table className="t"><thead><tr><th style={{ width: 80 }}>Time</th><th>Actor</th><th>Action</th><th>Decision</th><th>Policy</th><th style={{ width: 90 }} /></tr></thead>
                <tbody>{log.length === 0 ? <tr><td colSpan={6} className="faint" style={{ textAlign: 'center', padding: 18 }}>No calls yet</td></tr> : log.map((c, i) => (
                  <tr key={i} data-testid={`cp-audit-${i}`}><td className="mono">{c.t}</td><td><div className="row" style={{ gap: 5 }}><Bot size={14} /><b>agt_wp_cobalt</b></div><div className="faint" style={{ fontSize: 11.5 }}>via tok_wp_7f3a · delegated by Rosa M.</div></td>
                    <td><span className="tag">{c.audit.action}</span></td><td><Badge tone={decTone[c.audit.decision]}>{c.audit.decision} · {c.code}</Badge></td><td className="muted" style={{ fontSize: 12 }}>{c.audit.policy}</td>
                    <td><button className="btn sm ghost" onClick={() => setExplain(c)} data-testid={`cp-explain-${i}`}><HelpCircle size={14} />Explain</button></td></tr>
                ))}</tbody></table>
            </Card>
          </div>
          <div className="col" style={{ gap: 16 }}>
            <Card title="Scoped token" icon={<KeyRound size={17} color="#0E8F86" />} testid="cp-token" right={revoked ? <Badge tone="red" testid="cp-revoked">Revoked</Badge> : <Badge tone="green">Active</Badge>}>
              <dl className="kv">
                <dt>Token</dt><dd className="mono">tok_wp_7f3a••••</dd>
                <dt>Actor</dt><dd>Waypoint Dispatch Agent</dd>
                <dt>Delegated by</dt><dd>Cobalt Line Haul · Rosa M.</dd>
                <dt>Expires</dt><dd>May 27 2027 (30 days)</dd>
              </dl>
              <div style={{ fontWeight: 600, fontSize: 12.5, margin: '12px 0 6px' }}>Scopes</div>
              <div className="col" style={{ gap: 6 }}>
                {['appointments:read · carrier=CLH · site=REF-DC-01', 'eta:write · carrier=CLH', 'proposals:create · reschedule_appointment (L1)'].map(s => <span key={s} className="tag" style={{ alignSelf: 'flex-start', opacity: revoked ? .45 : 1 }}>{s}</span>)}
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                <button className="btn danger" onClick={revoke} disabled={revoked || busy || log.length < SESSION.length} data-testid="cp-revoke"><Ban size={15} />Revoke token</button>
                <span className="faint" style={{ fontSize: 12 }}>Takes effect on the next call</span>
              </div>
            </Card>
            <Card title="Webhooks" icon={<Plug size={17} color="#0E8F86" />}>
              <dl className="kv"><dt>appointment.changed</dt><dd>https://hooks.waypoint.example/n8r · 200</dd><dt>proposal.decided</dt><dd>https://hooks.waypoint.example/n8r · 200</dd></dl>
              <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>Signed payloads; retries with backoff. Endpoint is fictitious.</div>
            </Card>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 460px', gap: 16, alignItems: 'start' }}>
          <Card title="Actor registry" icon={<Users size={18} color="#0E8F86" />} bodyClass="" testid="cp-actors">
            <table className="t"><thead><tr><th>Kind</th><th>Identity</th><th>Scope of authority</th><th>Audit trail</th><th>Release</th></tr></thead>
              <tbody>{ACTORS.map(a => <tr key={a.id}><td><div className="row" style={{ gap: 6 }}><a.I size={15} />{a.kind}</div></td><td><b>{a.name}</b><div className="mono faint" style={{ fontSize: 11.5 }}>{a.id}</div></td><td style={{ fontSize: 12.5 }}>{a.scope}</td><td className="muted" style={{ fontSize: 12.5 }}>Every action attributed</td><td>{a.rel}</td></tr>)}</tbody></table>
            <div className="faint" style={{ fontSize: 12, padding: '10px 16px' }}>Robots and autonomous vehicles take over handoff steps as actors, without changing the product. No live robots or vehicles in this prototype.</div>
          </Card>
          <Card title="MCP server" icon={<Terminal size={17} color="#6A4CE0" />} testid="cp-mcp" right={<R2 />}>
            <div className="muted" style={{ marginBottom: 10 }}>The same catalog, scopes and audit as the REST API, exposed as MCP tools for agent frameworks.</div>
            <div style={{ background: '#0D1A2B', color: '#D6E2F0', fontFamily: 'JetBrains Mono, monospace', fontSize: 12, padding: 14, borderRadius: 8, lineHeight: 1.7 }}>
              <div style={{ color: '#6E819A' }}># tools/list (preview)</div>
              <div>navig8r.query_state</div><div>navig8r.report_eta</div><div>navig8r.propose_reschedule</div><div>navig8r.explain_event</div>
            </div>
            <div className="callout violet" style={{ marginTop: 12 }}>R2 preview (Jul–Dec 2027). In R1, external agents use the REST API and webhooks only.</div>
          </Card>
        </div>
      )}
      {explain && (
        <Drawer title={<>Explain · {explain.audit.action} · {explain.t}</>} onClose={() => setExplain(null)} testid="cp-explain-drawer">
          <div className="row" style={{ marginBottom: 14 }}><Badge tone={decTone[explain.audit.decision]}>{explain.audit.decision} · {explain.code}</Badge><Badge tone="outline">{explain.audit.level}</Badge></div>
          <dl className="kv">
            <dt>Request</dt><dd className="mono" style={{ fontSize: 12 }}>{explain.req}</dd>
            <dt>Actor</dt><dd>Waypoint Dispatch Agent (agt_wp_cobalt)</dd>
            <dt>On behalf of</dt><dd>Cobalt Line Haul · Rosa M.</dd>
            <dt>Rule applied</dt><dd>{explain.audit.policy}</dd>
          </dl>
          <div className="divider" />
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Why</div>
          <div>{explain.audit.why}</div>
          <div className="callout gray" style={{ marginTop: 14 }}>Explanations come from the policy engine's decision record, not generated after the fact.</div>
        </Drawer>
      )}
    </>
  );
}
