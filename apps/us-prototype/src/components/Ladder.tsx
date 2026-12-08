import { ACTION_TYPES, Level, useStore } from '../lib/store';

const LV: Level[] = ['L0', 'L1', 'L2', 'L3'];
export function LadderControl({ action, compact = false }: { action: string; compact?: boolean }) {
  const { ladder, setLevel } = useStore();
  const cur = ladder[action] ?? 'L1';
  return (
    <div className="seg" data-testid={`ladder-${action}`}>
      {LV.map(l => (
        <button key={l} className={cur === l ? 'on' : ''} disabled={l === 'L3'} data-testid={`ladder-${action}-${l}`}
          title={l === 'L3' ? 'L3 needs a 98%+ lower confidence bound over 500 actions (assumed threshold). Not before R3.' : l === 'L2' ? 'Act after human approval: R2 preview' : l === 'L1' ? 'Suggest (default)' : 'Observe'}
          onClick={() => setLevel(action, l)} style={compact ? { padding: '4px 8px' } : undefined}>{l}</button>
      ))}
    </div>
  );
}
export function LadderTable({ only }: { only?: string[] }) {
  const { ladder } = useStore();
  const rows = ACTION_TYPES.filter(a => !only || only.includes(a.id));
  return (
    <table className="t" data-testid="ladder-table">
      <thead><tr><th>Action type</th><th>Risk</th><th>Level</th></tr></thead>
      <tbody>{rows.map(a => (
        <tr key={a.id}><td><span className="tag">{a.id}</span><div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>{a.note}</div></td>
          <td><span className={`badge b-${a.risk === 'high' ? 'red' : a.risk === 'medium' ? 'amber' : 'gray'}`}>{a.risk}</span></td>
          <td><div className="row"><LadderControl action={a.id} compact />{ladder[a.id] === 'L2' && <span className="badge b-r2">R2</span>}</div></td></tr>
      ))}</tbody>
    </table>
  );
}
