import { useEffect, useRef, useState } from 'react';
import type { Settings, ScoreMap } from './model';
import { courseReady, roundTeams, scoreKey } from './model';
import { playerTotal, teamTotal, type Totals } from './golf';

type Row = { id: string; name: string; value: number; totals: Totals; rank: number };
export default function Leaderboard({ settings, scores, roundIndex, setRound }: { settings: Settings; scores: ScoreMap; roundIndex: number; setRound: (i: number) => void }) {
  const [kind, setKind] = useState<'individual' | 'team'>('individual');
  const [metric, setMetric] = useState<'netPoints' | 'grossPoints' | 'net' | 'gross'>(settings.mode === 'stroke' ? 'net' : 'netPoints');
  const [tournament, setTournament] = useState(false);
  const previous = useRef<Record<string, number>>({});
  const [movement, setMovement] = useState<Record<string, number>>({});
  const round = settings.rounds[roundIndex];
  const rounds = tournament ? settings.rounds : [round];
  const ready = rounds.every(r => courseReady(settings.courses.find(c => c.id === r.courseId)!));
  const rows: Row[] = [];
  if (ready) {
    if (kind === 'individual') {
      settings.players.forEach(p => {
        const totals = playerTotal(settings, rounds, p, scores);
        rows.push({ id: p.id, name: p.name, value: totals[metric], totals, rank: 0 });
      });
    } else {
      // Fixed teams aggregate across the trip. Redrawn teams have round-only standings.
      roundTeams(settings, round).forEach(t => {
        const totals = teamTotal(settings, rounds, t, scores);
        rows.push({ id: t.id, name: t.name, value: totals.netPoints, totals, rank: 0 });
      });
    }
    const descending = kind === 'team' || metric.endsWith('Points');
    rows.sort((a, b) => (descending ? b.value - a.value : a.value - b.value) || a.name.localeCompare(b.name));
    rows.forEach((r, i) => { r.rank = i > 0 && r.value === rows[i - 1].value ? rows[i - 1].rank : i + 1; });
  }
  const rankSignature = rows.map(r => `${r.id}:${r.rank}`).join('|');
  const view = `${kind}:${metric}:${tournament}:${roundIndex}`;
  const prevView = useRef(view);
  useEffect(() => {
    const next = Object.fromEntries(rows.map(r => [r.id, r.rank]));
    if (prevView.current === view) setMovement(Object.fromEntries(rows.map(r => [r.id, (previous.current[r.id] ?? r.rank) - r.rank])));
    else { setMovement({}); prevView.current = view; }
    previous.current = next;
  }, [rankSignature, view]);
  return <>
    <div className="row"><div><div className="eyebrow">Every shot counts</div><h1>Leaderboard</h1></div><span className="live">Live standings</span></div>
    <label>Round / course<select value={roundIndex} onChange={e => setRound(Number(e.target.value))}>{settings.rounds.map((r, i) => <option key={r.id} value={i}>R{i + 1} · {settings.courses[i].name}</option>)}</select></label>
    <div className="segment"><button className={kind === 'individual' ? 'selected' : ''} onClick={() => setKind('individual')}>Individuals</button><button className={kind === 'team' ? 'selected' : ''} onClick={() => { setKind('team'); if (settings.redrawTeams) setTournament(false); }}>Teams</button></div>
    <div className="segment"><button className={!tournament ? 'selected' : ''} onClick={() => setTournament(false)}>This round</button><button disabled={kind === 'team' && settings.redrawTeams} className={tournament ? 'selected' : ''} onClick={() => setTournament(true)}>Tournament</button></div>
    {kind === 'individual' && <label>Leaderboard metric<select value={metric} onChange={e => setMetric(e.target.value as typeof metric)}><option value="netPoints">Net Stableford</option><option value="grossPoints">Gross Stableford</option><option value="net">Net Stroke Play</option><option value="gross">Gross Stroke Play</option></select></label>}
    {kind === 'team' && <p className="notice">Aggregate net Stableford · {settings.normalizeTeams ? 'average per player' : 'raw total'}. Missing holes earn 0 points and remain flagged. Team thru is the lowest member completion count.{settings.redrawTeams ? ' Redrawn teams compare round-by-round only.' : ''}</p>}
    {!ready && <p className="notice">Standings unavailable: finish the verified course scorecard setup for {tournament ? 'all three rounds' : 'this round'}.</p>}
    {ready && rows.length === 0 && <div className="card empty">Add players and assign teams in Setup.</div>}
    {rows.map(r => <section className="card" key={r.id}>
      <div className="row">
        <span className="rank">{rows.filter(x => x.rank === r.rank).length > 1 ? 'T' : ''}{r.rank}</span>
        <div style={{ flex: 1 }}><div className="leader-name">{r.name}</div><div className="muted">Thru {r.totals.thru}/{rounds.length * 18} {r.totals.flagged ? `· ${r.totals.flagged} flagged` : ''}</div></div>
        <div style={{ textAlign: 'right' }}><div className="leader-points">{Number.isInteger(r.value) ? r.value : r.value.toFixed(1)}</div><small>{kind === 'team' || metric.endsWith('Points') ? 'points' : 'strokes'} {movement[r.id] > 0 ? `↑${movement[r.id]}` : movement[r.id] < 0 ? `↓${-movement[r.id]}` : '—'}</small></div>
      </div>
      {(kind === 'individual' && !metric.endsWith('Points')) && <p className="notice" style={{ marginTop: 12 }}>Live partial total. Unentered holes are excluded. Explicit unplayed / pickup holes use a flagged net-double-bogey cap. Final rank is provisional until all players finish.</p>}
      <div className="split">{(['front', 'back', 'full'] as const).map(segment => <div key={segment}><small>{segment === 'front' ? 'FRONT 9' : segment === 'back' ? 'BACK 9' : 'TOTAL'}</small><strong>{format(r.totals[segment][kind === 'team' ? 'netPoints' : metric])}</strong></div>)}</div>
      <details className="details"><summary>Expand scorecard</summary>
        {kind === 'individual' ? rounds.map(rd => <div key={rd.id}><h3>{settings.courses.find(c => c.id === rd.courseId)?.name}</h3><div className="scorecard">{Array.from({ length: 18 }, (_, i) => {
          const score = scores[scoreKey(rd.id, r.id, i + 1)];
          return <div className={`hole-cell ${score?.status !== 'played' ? 'flagged' : ''}`} key={i}><small>{i + 1}</small><strong>{score?.status === 'played' ? score.gross : score?.status === 'pickup' ? 'P' : '—'}</strong></div>;
        })}</div></div>) : <p className="muted">{roundTeams(settings, round).find(t => t.id === r.id)?.playerIds.map(id => settings.players.find(p => p.id === id)?.name ?? 'Removed player').join(' · ')}</p>}
      </details>
    </section>)}
    <p className="footer-note">Ties share rank. Movement is since the previous live update in this view.</p>
  </>;
}
function format(n: number) { return Number.isInteger(n) ? n : n.toFixed(1); }
