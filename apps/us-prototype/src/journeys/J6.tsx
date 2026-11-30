import { useState } from 'react';
import { Scale, Paperclip, CircleCheck, Camera, Satellite, MonitorSmartphone, ArrowRight, FileCheck2, Bot } from 'lucide-react';
import { JOURNEYS } from '../data/journeys';
import { Card, JourneyHeader, Badge, V, Modal, Hash } from '../components/ui';
import { chain, Ev } from '../data/record';
import { useRunner } from '../lib/hooks';
import { useStore } from '../lib/store';

const J = JOURNEYS[5];
const JID = 'J-REF01-101966';
const base = chain([
  { seq: 977, time: 'Mon 05:40', type: 'appointment.confirmed', journey: JID, carrier: 'Summit Reefer Co.', summary: 'A-23988 · 07:00 · Door 03 · SRC 7742 (reefer)', source: 'Dock scheduling (connector)', actor: 'dock-sched-sync', actorKind: 'system', v: 1, cat: 'appointment' },
  { seq: 981, time: 'Mon 07:31', type: 'gate.check_in', journey: JID, carrier: 'Summit Reefer Co.', summary: 'Checked in at Gate 2 kiosk', source: 'Gate system (partner)', actor: 'gate-2 kiosk', actorKind: 'system', v: 1, evidence: 'kiosk log', cat: 'arrival' },
  { seq: 994, time: 'Mon 09:58', type: 'dock.in', journey: JID, carrier: 'Summit Reefer Co.', summary: 'SRC 7742 at Door 03', source: 'YMS + door sensor', actor: 'yms-sync', actorKind: 'system', v: 2, cat: 'dock' },
  { seq: 1003, time: 'Mon 10:43', type: 'dock.out', journey: JID, carrier: 'Summit Reefer Co.', summary: 'Released from Door 03', source: 'YMS + seal scan', actor: 'yms-sync', actorKind: 'system', v: 2, cat: 'dock' },
  { seq: 1004, time: 'Mon 10:44', type: 'detention.case_closed', journey: JID, carrier: 'Summit Reefer Co.', summary: 'Billable 1 h 12 m · late arrival (07:31): free time runs 2 h from arrival', source: 'NaviG8r rules engine', actor: 'policy: detention-terms v4', actorKind: 'system', v: 1, cat: 'detention' },
], '7c41'.repeat(16));

type Who = 'carrier' | 'tm';
export default function J6() {
  const { run, busy } = useRunner();
  const { toast } = useStore();
  const [who, setWho] = useState<Who>('carrier');
  const [evs, setEvs] = useState<Ev[]>(base);
  const [open, setOpen] = useState(false);
  const [attached, setAttached] = useState(false);
  const [stage, setStage] = useState<'none' | 'open' | 'corroborated' | 'resolved'>('none');
  const append = (e: Omit<Ev, 'prev' | 'h' | 'journey' | 'carrier'>[]) => setEvs(p => [...p, ...chain(e.map(x => ({ ...x, journey: JID, carrier: 'Summit Reefer Co.' })), p[p.length - 1].h)]);

  const submit = () => run(async w => {
    setOpen(false);
    append([{ seq: 1188, time: 'Wed 08:08', type: 'dispute.opened', summary: 'DSP-0192 · challenges #981: truck arrived 06:58, queued behind a kiosk fault', source: 'Carrier link (web)', actor: 'Kelly T. (Summit Reefer dispatch)', actorKind: 'human', v: 0, evidence: 'telematics-export-SRC7742.csv', cat: 'exception' }]);
    setStage('open'); toast('Dispute DSP-0192 opened inside the record · Reference 3PL notified');
    await w(400);
  });
  const corroborate = () => run(async w => {
    await w(900);
    append([{ seq: 1189, time: 'Wed 08:09', type: 'evidence.corroborated', summary: 'Gate camera: plate and trailer SRC 7742 at Gate 2 lane at 07:01. Matches telematics geofence 06:58', source: 'Gate system (partner) + telematics', actor: 'ai-manager (L1 suggestion)', actorKind: 'agent', v: 2, evidence: 'gate-cam-0701.jpg', cat: 'exception' }]);
    setStage('corroborated');
  });
  const accept = () => run(async w => {
    await w(500);
    append([
      { seq: 1201, time: 'Wed 09:20', type: 'correction.appended', summary: 'Arrival for A-23988 set to 07:01 (V2). #981 kept and marked superseded', source: 'NaviG8r console', actor: 'Marcus L. (transportation manager)', actorKind: 'human', v: 2, cat: 'arrival' },
      { seq: 1202, time: 'Wed 09:20', type: 'detention.recomputed', summary: 'On-time arrival: free time 07:00 → 09:00. Billable 1 h 43 m. Evidence pack v2 issued', source: 'NaviG8r rules engine', actor: 'policy: detention-terms v4', actorKind: 'system', v: 1, cat: 'detention' },
      { seq: 1203, time: 'Wed 09:20', type: 'dispute.resolved', summary: 'DSP-0192 resolved in 1 h 12 m · accepted by Reference 3PL · visible to Summit Reefer Co.', source: 'NaviG8r console', actor: 'Marcus L. (transportation manager)', actorKind: 'human', v: 1, cat: 'exception' },
    ]);
    setStage('resolved'); toast('Correction appended · detention 1:12 → 1:43 · evidence pack v2');
  });
  const resolved = stage === 'resolved';

  return (
    <>
      <JourneyHeader j={J} right={<Badge tone="outline">Journey {JID}</Badge>} />
      <div className="row" style={{ marginBottom: 14 }}>
        <span className="muted" style={{ fontSize: 13 }}>Acting as</span>
        <div className="seg"><button className={who === 'carrier' ? 'on' : ''} onClick={() => setWho('carrier')} data-testid="persona-carrier">Carrier dispatcher · Summit Reefer Co.</button><button className={who === 'tm' ? 'on' : ''} onClick={() => setWho('tm')} data-testid="persona-tm">Transportation manager · Reference 3PL</button></div>
        <span className="faint" style={{ fontSize: 12.5, marginLeft: 'auto' }}>Visit: Mon Apr 26 2027 · A-23988 · Door 03</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 520px', gap: 16, alignItems: 'start' }}>
        <Card title="Journey record · SRC 7742" icon={<Scale size={18} color="#0E8F86" />} bodyClass="" testid="dispute-record">
          <table className="t"><thead><tr><th style={{ width: 52 }}>#</th><th style={{ width: 104 }}>When</th><th>Event</th><th style={{ width: 56 }}>Level</th><th style={{ width: 110 }}>Hash</th></tr></thead>
            <tbody>{evs.map(e => { const sup = e.seq === 981 && resolved; const isNew = e.seq > 1100; return (
              <tr key={e.seq} data-testid={`drec-${e.seq}`} style={{ background: isNew ? '#FFF8EA' : undefined }}>
                <td className="mono faint">{e.seq}</td><td className="mono" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}><b>{e.time}</b></td>
                <td><div className="row" style={{ gap: 6 }}><b className={sup ? 'strike' : ''}>{e.type}</b>{sup && <Badge tone="amber">superseded by #1201</Badge>}{e.seq === 981 && stage !== 'none' && !resolved && <Badge tone="red">disputed</Badge>}</div>
                  <div className="muted" style={{ fontSize: 12.5 }}>{e.summary}</div>
                  <div className="faint row" style={{ fontSize: 11.5, gap: 5 }}>{e.source} · {e.actor}{e.evidence && <> · <Paperclip size={11} />{e.evidence}</>}</div></td>
                <td><V level={e.v} /></td><td style={{ fontSize: 11.5 }}><Hash h={e.h!} /></td>
                {who === 'carrier' && e.seq === 981 && stage === 'none' && <td style={{ width: 1, paddingLeft: 0 }}><button className="btn sm" onClick={() => setOpen(true)} data-testid="dispute-open">Dispute</button></td>}
              </tr>
            ); })}</tbody></table>
        </Card>
        <div className="col" style={{ gap: 16 }}>
          <Card title={stage === 'none' ? 'Detention for this visit' : 'Case DSP-0192'} icon={<Scale size={17} color="#0E8F86" />} testid="case-card"
            right={stage === 'none' ? <Badge tone="gray">No open case</Badge> : resolved ? <Badge tone="green" testid="dispute-resolved"><CircleCheck size={12} />Resolved · 1 h 12 m</Badge> : <Badge tone="amber">Open</Badge>}>
            <div className="row" style={{ gap: 18, marginBottom: 14 }}>
              <div><div className="faint" style={{ fontSize: 12 }}>Billable detention</div><div className="mono" style={{ fontSize: 30, fontWeight: 600 }} data-testid="dispute-detention">{resolved ? <><span className="strike faint" style={{ fontSize: 20 }}>1:12</span> <ArrowRight size={18} /> 1:43</> : '1:12'}</div></div>
              <div style={{ marginLeft: 'auto' }}><div className="faint" style={{ fontSize: 12 }}>Evidence pack</div><div className="row" style={{ gap: 6, marginTop: 6 }}><FileCheck2 size={16} color="#0E8F86" /><b data-testid="dispute-pack">{resolved ? 'v2 · reissued' : 'v1'}</b></div></div>
            </div>
            {stage === 'none' && <div className="muted">The carrier sees its own visit and its detention evidence. Rates and other customers' events stay private.</div>}
            {stage !== 'none' && (
              <>
                <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 8 }}>Arrival evidence</div>
                <table className="t" data-testid="evidence-compare"><thead><tr><th>Source</th><th>Time</th><th>Level</th></tr></thead><tbody>
                  <tr><td className="row" style={{ gap: 6 }}><Satellite size={14} />Carrier telematics export (claim)</td><td className="mono">06:58</td><td><V level={0} /></td></tr>
                  <tr style={{ opacity: stage === 'open' ? .4 : 1 }}><td className="row" style={{ gap: 6 }}><Camera size={14} />Gate camera, lane 2 (independent)</td><td className="mono">{stage === 'open' ? '—' : '07:01'}</td><td>{stage === 'open' ? '—' : <V level={2} />}</td></tr>
                  <tr><td className="row" style={{ gap: 6 }}><MonitorSmartphone size={14} />Gate kiosk check-in (original)</td><td className="mono">07:31</td><td><V level={1} /></td></tr>
                </tbody></table>
                {stage === 'corroborated' && <div className="callout violet fadein" style={{ marginTop: 12 }} data-testid="dispute-suggestion"><Bot size={15} /><b>Suggestion (L1):</b> accept. Two independent sources place the truck at the gate by 07:01; the kiosk was in a fault queue 07:02–07:29 (gate system log). Confidence 0.93.</div>}
                {resolved && <div className="callout ok fadein" style={{ marginTop: 12 }}><b>Resolved inside the record.</b> The original event stays; the correction is a new event. Summit Reefer sees the same outcome.</div>}
              </>
            )}
            <div className="row" style={{ marginTop: 14 }}>
              {stage === 'open' && who === 'tm' && <button className="btn primary" onClick={corroborate} disabled={busy} data-testid="dispute-corroborate">{busy ? <span className="spin" /> : <Camera size={15} />}Check independent sources</button>}
              {stage === 'open' && who === 'carrier' && <span className="muted" style={{ fontSize: 12.5 }}>Waiting for Reference 3PL. Switch persona to continue.</span>}
              {stage === 'corroborated' && who === 'tm' && <><button className="btn" disabled={busy}>Reject with reason</button><button className="btn primary" onClick={accept} disabled={busy} data-testid="dispute-accept"><CircleCheck size={15} />Accept correction</button></>}
            </div>
          </Card>
          <Card title="Dispute resolution time" icon={<Scale size={17} color="#0E8F86" />}>
            <div className="row" style={{ gap: 26 }}>
              <div><div className="faint" style={{ fontSize: 12 }}>This case</div><div style={{ fontSize: 22, fontWeight: 600 }}>{resolved ? '1 h 12 m' : '—'}</div></div>
              <div><div className="faint" style={{ fontSize: 12 }}>Median target</div><div style={{ fontSize: 22, fontWeight: 600 }}>Set from baseline</div></div>
            </div>
            <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>Per PRD, the target is set from the first pilot baseline. Every dispute is opened and closed inside the record.</div>
          </Card>
        </div>
      </div>
      {open && (
        <Modal title="Dispute #981 · gate.check_in 07:31" onClose={() => setOpen(false)} testid="dispute-modal"
          footer={<><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn primary" onClick={submit} disabled={!attached} data-testid="dispute-submit">Open dispute</button></>}>
          <dl className="kv" style={{ marginBottom: 12 }}><dt>Claimed arrival</dt><dd className="mono">Mon 06:58</dd><dt>Reason</dt><dd>Truck queued behind a kiosk fault; driver checked in at 07:31.</dd></dl>
          {attached ? <Badge tone="green" testid="dispute-attached"><Paperclip size={12} />telematics-export-SRC7742.csv</Badge> : <button className="btn sm" onClick={() => setAttached(true)} data-testid="dispute-attach"><Paperclip size={14} />Attach telematics export</button>}
          <div className="callout info" style={{ marginTop: 12 }}>Your claim is recorded as V0 (reported by one party) until an independent source corroborates it.</div>
        </Modal>
      )}
    </>
  );
}
