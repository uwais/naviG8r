import { ReactNode } from 'react';
export type Msg = { from: 'out' | 'in'; text: ReactNode; time: string; testid?: string };
export function Phone({ title, subtitle, msgs, footer }: { title: string; subtitle: string; msgs: Msg[]; footer?: ReactNode }) {
  return (
    <div style={{ width: 360, height: 700, borderRadius: 44, background: '#0D1A2B', padding: 12, boxShadow: 'var(--shadow-lg)', flex: 'none' }} data-testid="phone">
      <div style={{ background: '#F4F5F7', borderRadius: 34, height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div style={{ height: 30, display: 'flex', justifyContent: 'space-between', padding: '8px 22px 0', fontSize: 12, fontWeight: 600 }}><span>9:41</span><span style={{ width: 90, height: 22, background: '#0D1A2B', borderRadius: 12, marginTop: -4 }} /><span>5G</span></div>
        <div style={{ textAlign: 'center', padding: '8px 0 10px', borderBottom: '1px solid #E3E6EA', background: '#fff' }}>
          <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#DCE7F2', margin: '0 auto 4px', display: 'grid', placeItems: 'center', fontWeight: 700, color: '#21466B' }}>N8</div>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{title}</div><div style={{ fontSize: 11, color: '#7A8696' }}>{subtitle}</div>
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: '12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {msgs.map((m, i) => (
            <div key={i} className="fadein" data-testid={m.testid} style={{ alignSelf: m.from === 'out' ? 'flex-start' : 'flex-end', maxWidth: '84%' }}>
              <div style={{ background: m.from === 'out' ? '#fff' : '#1F8E5A', color: m.from === 'out' ? '#0F1B2A' : '#fff', border: m.from === 'out' ? '1px solid #E3E6EA' : 0, borderRadius: 16, padding: '8px 11px', fontSize: 12.5, lineHeight: 1.4 }}>{m.text}</div>
              <div style={{ fontSize: 10, color: '#8A97A8', marginTop: 2, textAlign: m.from === 'out' ? 'left' : 'right' }}>{m.time}</div>
            </div>
          ))}
        </div>
        {footer ?? <div style={{ padding: 10, borderTop: '1px solid #E3E6EA', background: '#fff' }}><div style={{ border: '1px solid #DDE1E6', borderRadius: 18, padding: '7px 12px', fontSize: 12, color: '#9AA5B1' }}>Text message</div></div>}
      </div>
    </div>
  );
}
