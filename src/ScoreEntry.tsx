import { useEffect, useMemo, useRef, useState } from 'react';
import type { Player, Score, ScoreMap, Settings } from './model';
import { courseReady, playerRound, scoreKey, signedIndex } from './model';
import { handicapFor, resultFor } from './golf';
import { useWakeLock } from './useWakeLock';
import { Check, TeeSwatch } from './components';

type Props = {
  settings: Settings; scores: ScoreMap; roundIndex: number; setRound: (i: number) => void;
  myPlayer: string; uid: string; write: (score: Score) => void; goSetup: () => void; organizer: boolean;
};
const MAX_GROUP = 6;

export default function ScoreEntry({ settings, scores, roundIndex, setRound, myPlayer, uid, write, goSetup, organizer }: Props) {
  const round = settings.rounds[roundIndex];
  const course = settings.courses[roundIndex];
  const groupKey = `bobs-phx-group-${round.id}`;
  const [group, setGroup] = useState<string[]>(() => initialGroup(settings, myPlayer, localStorage.getItem(groupKey)));
  const [holeNumber, setHoleNumber] = useState(() => firstOpenHole(scores, round.id, initialGroup(settings, myPlayer, localStorage.getItem(groupKey))));
  const [undo, setUndo] = useState<{ label: string; previous: Score[] } | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const wake = useWakeLock();
  useEffect(() => {
    const next = initialGroup(settings, myPlayer, localStorage.getItem(groupKey));
    setGroup(next); setHoleNumber(firstOpenHole(scores, round.id, next)); setUndo(null);
    // Only reset when switching rounds or the roster changes.
  }, [round.id, settings.players.map(p => p.id).join()]);
  useEffect(() => { if (undo) { const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); } }, [undo]);
  const players = group.map(id => settings.players.find(p => p.id === id)).filter((p): p is Player => !!p);
  const ready = courseReady(course);
  const handicaps = useMemo(() => ready ? Object.fromEntries(players.flatMap(p => { try { return [[p.id, handicapFor(settings, round, p)]]; } catch { return []; } })) : {}, [ready, settings, round, group]);

  if (!settings.players.length) return <div className="card empty"><h2>Add your golfers first</h2><p>The organizer builds the roster on the Organizer tab.</p><button onClick={goSetup}>Open roster</button></div>;
  const switcher = <label className="switcher">Round<select value={roundIndex} onChange={e => setRound(Number(e.target.value))}>{settings.rounds.map((r, i) => <option key={r.id} value={i}>R{i + 1} · {settings.courses[i].name}</option>)}</select></label>;
  if (!ready) return <>{switcher}<div className="card"><h2>Scorecard needs course data</h2><p className="notice">Round {roundIndex + 1}: {course.name}. Scoring opens once the organizer enters all 18 pars, unique stroke indexes and tee rating/slope. </p>{organizer ? <button className="primary wide" onClick={goSetup}>Open course setup</button> : <p className="muted">Waiting for the organizer to finish the course details.</p>}</div></>;

  const hole = course.holes[holeNumber - 1];
  const stored = (p: Player, h = holeNumber) => scores[scoreKey(round.id, p.id, h)];
  const allIn = players.length > 0 && players.every(p => stored(p) && stored(p)!.status !== 'unplayed');
  const go = (h: number) => setHoleNumber(Math.min(18, Math.max(1, h)));
  const commit = (changes: { player: Player; gross: number | null; status: Score['status'] }[], label: string) => {
    setUndo({ label, previous: changes.map(c => stored(c.player) ?? { roundId: round.id, playerId: c.player.id, hole: holeNumber, gross: null, status: 'unplayed', updatedBy: uid, updatedAt: 0 }) });
    for (const c of changes) write({ roundId: round.id, playerId: c.player.id, hole: holeNumber, gross: c.gross, status: c.status, updatedBy: uid, updatedAt: Date.now() });
  };
  const yards = (p: Player) => course.tees.find(t => t.id === playerRound(settings, round, p).teeId)?.holeYardages[holeNumber - 1] ?? hole.yardage;
  const firstYards = players[0] ? yards(players[0]) : hole.yardage;
  const missing = players.filter(p => !stored(p) || stored(p)!.status === 'unplayed');

  return <>
    {switcher}
    <section className="card hole-hero" onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }} onTouchEnd={e => {
      if (!touch.current) return;
      const dx = e.changedTouches[0].clientX - touch.current.x;
      const dy = e.changedTouches[0].clientY - touch.current.y;
      if (Math.abs(dx) > 80 && Math.abs(dy) < 40) go(holeNumber + (dx < 0 ? 1 : -1));
      touch.current = null;
    }}>
      <div className="row">
        <button className="icon-button" aria-label="Previous hole" disabled={holeNumber === 1} onClick={() => go(holeNumber - 1)}>‹</button>
        <div className="hole-title"><div className="eyebrow">{holeNumber <= 9 ? 'Front 9' : 'Back 9'}</div><h1>Hole {holeNumber}</h1>
          <div className="muted">Par {hole.par} · SI {hole.strokeIndex}{firstYards ? ` · ${firstYards} yds` : ''}</div></div>
        <button className="icon-button" aria-label="Next hole" disabled={holeNumber === 18} onClick={() => go(holeNumber + 1)}>›</button>
      </div>
      <div className="hole-strip" role="tablist" aria-label="Holes">{course.holes.map(h => {
        const done = players.length > 0 && players.every(p => { const s = stored(p, h.number); return s && s.status !== 'unplayed'; });
        const some = players.some(p => { const s = stored(p, h.number); return s && s.status !== 'unplayed'; });
        return <button key={h.number} role="tab" aria-selected={h.number === holeNumber} aria-label={`Hole ${h.number}${done ? ', complete' : some ? ', partly entered' : ''}`}
          className={`${h.number === holeNumber ? 'current' : ''} ${done ? 'done' : some ? 'partial' : ''}`} onClick={() => go(h.number)}>{h.number}</button>;
      })}</div>
    </section>

    {players.length === 0 && <p className="notice">Choose who you’re scoring for below.</p>}
    {players.map(p => {
      const s = stored(p);
      const entered = s && s.status !== 'unplayed';
      const value = s?.status === 'played' && s.gross !== null ? s.gross : hole.par!;
      const strokes = handicaps[p.id]?.strokes[holeNumber - 1] ?? 0;
      const result = entered ? resultFor(settings, round, p, s!) : null;
      const total = roundTotal(settings, scores, roundIndex, p);
      const relative = entered && s!.status === 'played' ? value - hole.par! : null;
      return <section className={`card player-score ${entered ? 'entered' : ''}`} key={p.id}>
        <div className="row">
          <div className="grow"><div className="leader-name">{p.name}{p.id === myPlayer ? ' (me)' : ''} {(() => { const tee = course.tees.find(t => t.id === playerRound(settings, round, p).teeId); return tee ? <TeeSwatch tee={tee} /> : null; })()}</div>
            <div className="muted">{strokes > 0 ? <span className="dots" aria-label={`Receives ${strokes} stroke${strokes > 1 ? 's' : ''}`}>{'●'.repeat(strokes)}</span> : strokes < 0 ? `gives ${-strokes}` : 'no stroke'} · HCP {signedIndex(handicaps[p.id]?.playing ?? 0)} · Thru {total.thru} · {settings.mode === 'stroke' ? `${total.net} net` : `${total.points} pts`}</div></div>
          <div className="hole-result">{result ? (settings.mode === 'stroke' ? <><strong>{s!.status === 'pickup' ? 'X' : result.net}</strong><small>net</small></> : <><strong>{result.netPoints}</strong><small>pts</small></>) : <small>—</small>}</div>
        </div>
        <div className="stepper">
          <button aria-label={`${p.name}: one fewer stroke`} disabled={value <= 1} onClick={() => commit([{ player: p, gross: (s?.status === 'pickup' ? hole.par! : value) - 1, status: 'played' }], `${p.name} ${value - 1}`)}>−</button>
          <button className={`score-value ${entered ? '' : 'untouched'} ${relative === null ? '' : relative < 0 ? 'under' : relative > 0 ? 'over' : ''}`}
            aria-label={entered ? `${p.name} scored ${s!.status === 'pickup' ? 'pickup' : value}` : `Confirm par ${hole.par} for ${p.name}`}
            onClick={() => { if (!entered) commit([{ player: p, gross: hole.par!, status: 'played' }], `${p.name} par`); }}>
            {s?.status === 'pickup' ? 'X' : value}<small>{s?.status === 'pickup' ? 'pickup' : entered ? label(relative!) : 'tap for par'}</small>
          </button>
          <button aria-label={`${p.name}: one more stroke`} disabled={value >= 15} onClick={() => commit([{ player: p, gross: (s?.status === 'pickup' ? hole.par! : value) + 1, status: 'played' }], `${p.name} ${value + 1}`)}>+</button>
        </div>
        <button className={`text-link pickup ${s?.status === 'pickup' ? 'active' : ''}`} onClick={() => commit([{ player: p, gross: s?.status === 'pickup' ? hole.par! : null, status: s?.status === 'pickup' ? 'played' : 'pickup' }], `${p.name} pickup`)}>
          {s?.status === 'pickup' ? 'Undo pickup' : 'Picked up / no score'}</button>
        {s?.status === 'pickup' && <p className="muted">0 points. Stroke play counts net double bogey (flagged).</p>}
        {s && s.updatedAt > 0 && <p className="audit">Edited {new Date(s.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} by {settings.players.find(x => x.userId === s.updatedBy)?.name ?? (s.updatedBy === uid ? 'you' : 'another phone')}</p>}
      </section>;
    })}

    {players.length > 1 && missing.length > 1 && <button className="wide" onClick={() => commit(missing.map(p => ({ player: p, gross: hole.par!, status: 'played' as const })), 'par for the rest')}>Everyone else made par</button>}
    {allIn && holeNumber < 18 && <button className="primary wide next-hole" onClick={() => go(holeNumber + 1)}>All in · Hole {holeNumber + 1} →</button>}
    {allIn && holeNumber === 18 && <p className="notice success">Round complete for this group. Check Leaders and Bets.</p>}

    {undo && <div className="toast" role="status"><span>Saved {undo.label}</span><button onClick={() => { undo.previous.forEach(prev => write({ ...prev, updatedBy: uid, updatedAt: Date.now() })); setUndo(null); }}>Undo</button></div>}

    <details className="details card"><summary>Who’s in my group? ({players.length})</summary>
      <p className="muted">Pick the players you’re keeping score for. Anyone can score anyone.</p>
      {settings.players.map(p => <Check key={p.id} label={`${p.name}${p.id === myPlayer ? ' (me)' : ''}`} checked={group.includes(p.id)}
        disabled={!group.includes(p.id) && group.length >= MAX_GROUP}
        onChange={on => { const next = on ? [...group, p.id] : group.filter(x => x !== p.id); setGroup(next); localStorage.setItem(groupKey, JSON.stringify(next)); }} />)}
    </details>

    <details className="details card"><summary>Group scorecard</summary>
      <table className="group-card"><thead><tr><th>Hole</th><th>Par</th>{players.map(p => <th key={p.id} className="wrap">{p.name.split(' ')[0]}</th>)}</tr></thead>
        <tbody>{course.holes.map(h => <tr key={h.number} className={h.number === holeNumber ? 'current' : ''} onClick={() => go(h.number)}>
          <td>{h.number}</td><td>{h.par}</td>
          {players.map(p => { const s = stored(p, h.number); const rel = s?.status === 'played' && s.gross !== null ? s.gross - h.par! : null;
            return <td key={p.id} className={rel === null ? (s?.status === 'pickup' ? 'flagged' : '') : rel < 0 ? 'under' : rel > 0 ? 'over' : ''}>{s?.status === 'pickup' ? 'X' : s?.status === 'played' ? s.gross : '·'}</td>; })}
        </tr>)}</tbody></table>
    </details>

    <Check label="Keep screen awake" checked={wake.enabled} onChange={wake.setEnabled} />
    {wake.enabled && <p className="muted" role="status">{wake.message}</p>}
  </>;
}

function label(rel: number) {
  return rel <= -3 ? 'albatross' : rel === -2 ? 'eagle' : rel === -1 ? 'birdie' : rel === 0 ? 'par' : rel === 1 ? 'bogey' : rel === 2 ? 'double' : `+${rel}`;
}
function initialGroup(settings: Settings, myPlayer: string, saved: string | null): string[] {
  try {
    const ids = (JSON.parse(saved ?? 'null') as string[] | null)?.filter(id => settings.players.some(p => p.id === id));
    if (ids?.length) return ids;
  } catch { /* fall through */ }
  if (settings.players.length <= 4) return settings.players.map(p => p.id);
  const me = settings.players.find(p => p.id === myPlayer);
  return me ? [me.id] : [settings.players[0].id];
}
function firstOpenHole(scores: ScoreMap, roundId: string, group: string[]): number {
  for (let h = 1; h <= 18; h++) if (group.some(id => { const s = scores[scoreKey(roundId, id, h)]; return !s || s.status === 'unplayed'; })) return h;
  return 18;
}
function roundTotal(settings: Settings, scores: ScoreMap, roundIndex: number, player: Player) {
  const round = settings.rounds[roundIndex];
  let thru = 0, points = 0, net = 0;
  for (let h = 1; h <= 18; h++) {
    const s = scores[scoreKey(round.id, player.id, h)];
    if (!s || s.status === 'unplayed') continue;
    const r = resultFor(settings, round, player, s);
    thru++; points += r.netPoints; net += r.net ?? 0;
  }
  return { thru, points, net };
}
