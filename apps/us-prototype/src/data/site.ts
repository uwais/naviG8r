import { mulberry } from '../lib/hash';

export const CARRIERS = ['Ridgeline Freight', 'Cobalt Line Haul', 'Prairie Express', 'Summit Reefer Co.', 'Bluewater Transport', 'Ironleaf Carriers', 'Northstar Drayage', 'Harbor & Pine Logistics'];
export const CODES: Record<string, string> = { 'Ridgeline Freight': 'RDG', 'Cobalt Line Haul': 'CLH', 'Prairie Express': 'PRX', 'Summit Reefer Co.': 'SRC', 'Bluewater Transport': 'BWT', 'Ironleaf Carriers': 'ILC', 'Northstar Drayage': 'NSD', 'Harbor & Pine Logistics': 'HPL' };
export const CLIENTS = ['Tamarack Home Goods', 'Kestrel Pantry Foods', 'Lumen Outdoor Supply'];
export const DOORS = Array.from({ length: 14 }, (_, i) => `D${String(i + 1).padStart(2, '0')}`);
export const NOW = 7 * 60 + 42; // 07:42 scenario time
export const DAY_START = 5 * 60, DAY_END = 21 * 60;

export type Status = 'done' | 'ondock' | 'ontime' | 'risk' | 'late' | 'noeta';
export type Appt = { id: string; door: string; start: number; len: number; carrier: string; trailer: string; po: string; client: string; dir: 'Inbound' | 'Outbound'; status: Status; eta?: number; etaSrc?: string; v?: 0 | 1 | 2; note?: string };

export const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;

const FIXED: Appt[] = [
  { id: 'A-24117', door: 'D04', start: 7 * 60 + 30, len: 60, carrier: 'Ridgeline Freight', trailer: 'RDG 5302', po: '88201', client: 'Tamarack Home Goods', dir: 'Inbound', status: 'ondock', v: 2, etaSrc: 'Gate system (partner)' },
  { id: 'A-24140', door: 'D06', start: 10 * 60, len: 75, carrier: 'Cobalt Line Haul', trailer: 'CLH 2290', po: '88302', client: 'Kestrel Pantry Foods', dir: 'Inbound', status: 'noeta', note: 'No telematics fix · ETA not confirmed' },
  { id: 'A-24129', door: 'D07', start: 13 * 60 + 30, len: 75, carrier: 'Ridgeline Freight', trailer: 'RDG 5318', po: '88216', client: 'Tamarack Home Goods', dir: 'Inbound', status: 'risk', eta: 6 * 60 + 52, etaSrc: 'Gate event (in yard Y14)', v: 1, note: 'Finishes after 14:00 deadline as scheduled' },
  { id: 'A-24131', door: 'D08', start: 13 * 60, len: 75, carrier: 'Ridgeline Freight', trailer: 'RDG 5331', po: '88220', client: 'Tamarack Home Goods', dir: 'Inbound', status: 'risk', eta: 12 * 60 + 40, etaSrc: 'Telematics (partner feed)', v: 1, note: 'Live unload ends ~14:15' },
  { id: 'A-24152', door: 'D11', start: 8 * 60 + 30, len: 60, carrier: 'Summit Reefer Co.', trailer: 'SRC 7710', po: '88340', client: 'Kestrel Pantry Foods', dir: 'Inbound', status: 'late', eta: 9 * 60 + 25, etaSrc: 'Telematics (partner feed)', v: 1, note: 'Reefer · 55 min late vs appointment' },
];

function gen(): Appt[] {
  const r = mulberry(2027);
  const out: Appt[] = [...FIXED];
  const used = new Set(out.map(a => a.id));
  let n = 24000;
  for (const d of DOORS) {
    let t = DAY_START + Math.floor(r() * 3) * 15;
    while (t < DAY_END - 45) {
      const len = [45, 60, 60, 75, 90][Math.floor(r() * 5)];
      const clash = out.some(a => a.door === d && t < a.start + a.len + 10 && a.start < t + len + 10);
      if (!clash) {
        const carrier = CARRIERS[Math.floor(r() * CARRIERS.length)];
        const end = t + len; let status: Status;
        if (end <= NOW) status = 'done'; else if (t <= NOW) status = 'ondock';
        else { const x = r(); status = x < 0.07 ? 'risk' : x < 0.1 ? 'late' : 'ontime'; }
        let id = `A-${n++}`;
        while (used.has(id)) id = `A-${n++}`;
        used.add(id);
        const eta = status === 'risk' ? t + 20 + Math.floor(r() * 4) * 10 : status === 'late' ? t + 45 + Math.floor(r() * 3) * 15 : t - 10 + Math.floor(r() * 3) * 5;
        out.push({ id, door: d, start: t, len, carrier, trailer: `${CODES[carrier]} ${1000 + Math.floor(r() * 8999)}`, po: String(87000 + Math.floor(r() * 2000)), client: CLIENTS[Math.floor(r() * 3)], dir: r() < 0.68 ? 'Inbound' : 'Outbound', status, eta, etaSrc: r() < 0.6 ? 'Telematics (partner feed)' : 'Dispatcher reply (SMS link)', v: r() < 0.6 ? 1 : 0 });
      }
      t += len + 15 + Math.floor(r() * 4) * 15;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
export const APPTS = gen();
export const YARD = (() => { const r = mulberry(99); return Array.from({ length: 60 }, (_, i) => { const x = r(); return { id: `Y${String(i + 1).padStart(2, '0')}`, state: i === 13 ? 'loaded' : x < 0.42 ? 'loaded' : x < 0.63 ? 'empty' : x < 0.68 ? 'hold' : 'free' as 'loaded' | 'empty' | 'hold' | 'free', trailer: i === 13 ? 'RDG 5318' : `${['RDG', 'CLH', 'PRX', 'SRC', 'BWT', 'ILC'][Math.floor(r() * 6)]} ${1000 + Math.floor(r() * 8999)}` }; }); })();
