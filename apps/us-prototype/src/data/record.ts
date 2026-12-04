import { hash } from '../lib/hash';

export type ActorKind = 'human' | 'agent' | 'system' | 'robot' | 'vehicle';
export type Ev = {
  seq: number; time: string; type: string; journey: string; carrier: string; summary: string;
  source: string; actor: string; actorKind: ActorKind; v: 0 | 1 | 2; evidence?: string;
  commercial?: string; // field hidden from parties that may not see commercial terms
  cat: 'appointment' | 'arrival' | 'yard' | 'dock' | 'detention' | 'exception' | 'eta';
  prev?: string; h?: string;
};
export const GENESIS = '0'.repeat(64);
export function chain(evs: Omit<Ev, 'prev' | 'h'>[], start = GENESIS): Ev[] {
  let prev = start;
  return evs.map(e => { const h = hash(prev + JSON.stringify(e)); const out = { ...e, prev, h }; prev = h; return out; });
}
export function verify(evs: Ev[]): number { // returns index of first broken link or -1
  let prev = evs[0]?.prev ?? GENESIS;
  for (let i = 0; i < evs.length; i++) { const { prev: p, h, ...rest } = evs[i]; if (p !== prev || hash(p + JSON.stringify(rest)) !== h) return i; prev = h!; }
  return -1;
}
const PX = 'J-REF01-102744', CL = 'J-REF01-102791';
export const BASE: Omit<Ev, 'prev' | 'h'>[] = [
  { seq: 1031, time: '06:10', type: 'appointment.confirmed', journey: PX, carrier: 'Prairie Express', summary: 'A-24109 · 08:00 · Door 12 · PRX 4471', source: 'Dock scheduling (connector)', actor: 'dock-sched-sync', actorKind: 'system', v: 1, cat: 'appointment' },
  { seq: 1032, time: '07:35', type: 'eta.reported', journey: PX, carrier: 'Prairie Express', summary: 'Driver called the gate: "about 5 minutes out"', source: 'Human entry', actor: 'Luis G. (gate clerk)', actorKind: 'human', v: 0, cat: 'eta' },
  { seq: 1033, time: '07:41', type: 'arrival.geofence', journey: PX, carrier: 'Prairie Express', summary: 'Tractor 118 entered site geofence', source: 'Telematics (partner feed)', actor: 'PRX fleet system', actorKind: 'vehicle', v: 1, evidence: 'telematics point 47.38N,-122.24W', cat: 'arrival' },
  { seq: 1034, time: '07:46', type: 'eta.reported', journey: CL, carrier: 'Cobalt Line Haul', summary: 'Dispatcher reply: ETA 11:40 for A-24140', source: 'Carrier link (SMS)', actor: 'Rosa M. (Cobalt dispatch)', actorKind: 'human', v: 0, cat: 'eta' },
  { seq: 1035, time: '07:51', type: 'appointment.rescheduled', journey: CL, carrier: 'Cobalt Line Haul', summary: 'A-24140 moved to 12:00 · Door 09 · carrier confirmed', source: 'NaviG8r console', actor: 'Dana W. (dock supervisor)', actorKind: 'human', v: 1, cat: 'appointment' },
  { seq: 1036, time: '07:52', type: 'gate.check_in', journey: PX, carrier: 'Prairie Express', summary: 'Checked in at Gate 2 · seal 0098812 intact', source: 'Gate system (partner)', actor: 'gate-2 kiosk + camera', actorKind: 'system', v: 2, evidence: 'gate-cam-0752.jpg · kiosk scan', cat: 'arrival' },
  { seq: 1037, time: '07:58', type: 'yard.spot_assigned', journey: PX, carrier: 'Prairie Express', summary: 'Trailer PRX 4471 dropped at Y22', source: 'YMS', actor: 'yms-sync', actorKind: 'system', v: 1, cat: 'yard' },
  { seq: 1038, time: '09:02', type: 'exception.flagged', journey: PX, carrier: 'Prairie Express', summary: 'Door 12 overrun by prior load; crew short 09:00–10:30', source: 'NaviG8r AI manager', actor: 'ai-manager (L1)', actorKind: 'agent', v: 1, cat: 'exception' },
  { seq: 1039, time: '10:00', type: 'detention.clock_started', journey: PX, carrier: 'Prairie Express', summary: 'Free time (2 h from appointment) ended', source: 'NaviG8r rules engine', actor: 'policy: detention-terms v4', actorKind: 'system', v: 1, commercial: 'Rate $50/h after 2 h free (contract PX-2027)', cat: 'detention' },
  { seq: 1040, time: '10:58', type: 'dock.in', journey: PX, carrier: 'Prairie Express', summary: 'PRX 4471 at Door 12', source: 'YMS + door sensor', actor: 'yms-sync · door-12 sensor', actorKind: 'system', v: 2, evidence: 'door-12 sensor log', cat: 'dock' },
  { seq: 1041, time: '11:46', type: 'unload.complete', journey: PX, carrier: 'Prairie Express', summary: '26 pallets received against PO 88177', source: 'WMS', actor: 'wms-sync', actorKind: 'system', v: 1, evidence: 'receiving scan batch R-5521', cat: 'dock' },
  { seq: 1042, time: '11:55', type: 'dock.out', journey: PX, carrier: 'Prairie Express', summary: 'Released from Door 12 · BOL signed', source: 'YMS + seal scan', actor: 'yms-sync · handheld 07', actorKind: 'system', v: 2, evidence: 'seal scan 0098813', cat: 'dock' },
  { seq: 1043, time: '12:07', type: 'gate.check_out', journey: PX, carrier: 'Prairie Express', summary: 'Departed via Gate 1 · plate read matches kiosk scan', source: 'Gate system (partner)', actor: 'gate-1 kiosk + camera', actorKind: 'system', v: 2, evidence: 'gate-cam-1207.jpg', cat: 'arrival' },
  { seq: 1044, time: '12:08', type: 'detention.case_closed', journey: PX, carrier: 'Prairie Express', summary: 'Billable detention 1 h 55 m (10:00 → 11:55)', source: 'NaviG8r rules engine', actor: 'policy: detention-terms v4', actorKind: 'system', v: 1, commercial: '1.92 h × $50/h = $95.83', cat: 'detention' },
];
export const RECORD = chain(BASE);
export const PX_JOURNEY = PX;
