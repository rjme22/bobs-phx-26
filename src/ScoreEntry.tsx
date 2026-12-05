import { useEffect, useRef, useState } from 'react';
import type { Settings, Score, ScoreMap } from './model';
import { courseReady, playerRound, scoreKey, signedIndex } from './model';
import { handicapFor, resultFor } from './golf';
import { useWakeLock } from './useWakeLock';
import { Check } from './components';

export default function ScoreEntry({ settings, scores, roundIndex, setRound, myPlayer, uid, write, goSetup }: {
  settings: Settings; scores: ScoreMap; roundIndex: number; setRound: (i: number) => void;
  myPlayer: string; uid: string; write: (score: Score) => void; goSetup: () => void;
}) {
  const [playerId, setPlayerId] = useState(myPlayer || settings.players[0]?.id || '');
  const [holeNumber, setHoleNumber] = useState(1);
  const round = settings.rounds[roundIndex];
  const course = settings.courses[roundIndex];
  const player = settings.players.find(p => p.id === playerId);
  const hole = course.holes[holeNumber - 1];
  const stored = scores[scoreKey(round.id, playerId, holeNumber)];
  const [gross, setGross] = useState(stored?.gross ?? hole.par ?? 0);
  const [status, setStatus] = useState<Score['status']>(stored?.status ?? 'played');
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const loadedKey = useRef('');
  const touch = useRef<{ x: number; y: number } | null>(null);
  const wake = useWakeLock();
  useEffect(() => {
    const key = scoreKey(round.id, playerId, holeNumber);
    if (loadedKey.current === key && dirty) { setConflict(true); return; }
    loadedKey.current = key;
    setGross(stored?.gross ?? hole.par ?? 0);
    setStatus(stored?.status ?? 'played');
    setDirty(false);
    setConflict(false);
  }, [stored?.gross, stored?.status, stored?.updatedAt, holeNumber, playerId, roundIndex, hole.par]);
  useEffect(() => {
    if (!settings.players.some(p => p.id === playerId)) setPlayerId(settings.players[0]?.id ?? '');
  }, [settings.players, playerId]);
  const safeNavigate = (action: () => void) => {
    if (dirty && !confirm('Discard the unsaved score? Tap Save score first to keep it.')) return;
    action();
  };
  if (!player) return <div className="card empty"><h2>Add your golfers first</h2><p>The organizer can build the roster in Setup.</p><button onClick={goSetup}>Go to setup</button></div>;
  if (!courseReady(course)) return <div className="card"><h2>Scorecard needs verified data</h2><p className="notice">Round {roundIndex + 1}: {course.name}. Scoring is blocked until all pars, unique stroke indices and tee ratings/slopes are provided. No course values are invented.</p><button className="primary wide" onClick={goSetup}>Open course setup</button></div>;
  const rp = playerRound(settings, round, player);
  const handicap = handicapFor(settings, round, player);
  const preview = resultFor(settings, round, player, { roundId: round.id, playerId, hole: holeNumber, gross: status === 'played' ? gross : null, status, updatedBy: uid, updatedAt: Date.now() });
  return <>
    <div className="row"><div><div className="eyebrow">On the course</div><h1>Score entry</h1></div>
      {myPlayer && <button onClick={() => safeNavigate(() => setPlayerId(myPlayer))}>My card</button>}
    </div>
    <label className="switcher">Round / course<select value={roundIndex} onChange={e => safeNavigate(() => { setRound(Number(e.target.value)); setHoleNumber(1); })}>{settings.rounds.map((r, i) => <option key={r.id} value={i}>R{i + 1} · {settings.courses[i].name}</option>)}</select></label>
    <label>Scoring for<select value={playerId} onChange={e => safeNavigate(() => setPlayerId(e.target.value))}>{settings.players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <section className="card" onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }} onTouchEnd={e => {
      if (!touch.current) return;
      const dx = e.changedTouches[0].clientX - touch.current.x;
      const dy = e.changedTouches[0].clientY - touch.current.y;
      if (Math.abs(dx) > 80 && Math.abs(dy) < 40) safeNavigate(() => setHoleNumber(h => Math.min(18, Math.max(1, h + (dx < 0 ? 1 : -1)))));
      touch.current = null;
    }}>
      <div className="row"><h2>Hole {holeNumber}</h2><span className="pill">{holeNumber <= 9 ? 'Front 9' : 'Back 9'}</span></div>
      <div className="hole-stats">
        <div><strong>{hole.par}</strong><small>PAR</small></div>
        <div><strong>{hole.strokeIndex}</strong><small>INDEX</small></div>
        <div><strong>{course.tees.find(t => t.id === rp.teeId)?.holeYardages[holeNumber - 1] ?? hole.yardage ?? 'TODO'}</strong><small>YARDS</small></div>
        <div><strong>{handicap.strokes[holeNumber - 1] > 0 ? '+' : ''}{handicap.strokes[holeNumber - 1]}</strong><small>STROKES</small></div>
      </div>
      <p className="muted">{course.tees.find(t => t.id === rp.teeId)?.name} · Index {signedIndex(rp.handicapIndex)} · Course HCP {signedIndex(handicap.course)} · Playing HCP {signedIndex(handicap.playing)}{rp.override !== null ? ' (manual)' : ''}</p>
      <div className="score-controls">
        <button aria-label="Decrease gross score" disabled={status !== 'played' || gross <= 1} onClick={() => { setGross(v => Math.max(1, v - 1)); setDirty(true); }}>−</button>
        <div className="score-number" aria-live="polite">{status === 'played' ? gross : '—'}</div>
        <button aria-label="Increase gross score" disabled={status !== 'played' || gross >= 40} onClick={() => { setGross(v => Math.min(40, v + 1)); setDirty(true); }}>+</button>
      </div>
      <label>Hole status<select value={status} onChange={e => { setStatus(e.target.value as Score['status']); setDirty(true); }}><option value="played">Played</option><option value="pickup">Pickup (flagged)</option><option value="unplayed">Unplayed (flagged)</option></select></label>
      <div className="split"><div><small>NET STROKES</small><strong>{preview.net}</strong></div><div><small>NET POINTS</small><strong>{preview.netPoints}</strong></div><div><small>GROSS POINTS</small><strong>{preview.grossPoints}</strong></div></div>
      {status !== 'played' && <p className="notice">0 Stableford points. Stroke play uses net double bogey (par + 2 net), flagged as incomplete/pickup.</p>}
      {conflict && <p className="notice">Another edit arrived while you were entering a score. Your unsaved value is retained. Saving will replace that edit.</p>}
      <button className="primary wide" style={{ marginTop: 18 }} onClick={() => {
        if (conflict && !confirm('Replace the newer score with your unsaved value?')) return;
        write({ roundId: round.id, playerId, hole: holeNumber, gross: status === 'played' ? gross : null, status, updatedBy: uid, updatedAt: Date.now() });
        setDirty(false);
        setConflict(false);
      }}>{dirty ? 'Save score' : stored ? 'Save / confirm score' : 'Save score'}</button>
      {stored && <p className="muted" style={{ marginTop: 12 }}>Last edit {new Date(stored.updatedAt).toLocaleString()} · {settings.players.find(p => p.userId === stored.updatedBy)?.name ?? stored.updatedBy.slice(0, 8)}<br />{stored.status === 'unplayed' ? 'Unplayed' : stored.status === 'pickup' ? 'Pickup' : `Gross ${stored.gross}`}</p>}
      <div className="row" style={{ marginTop: 14 }}><button disabled={holeNumber === 1} onClick={() => safeNavigate(() => setHoleNumber(h => h - 1))}>← Previous</button><button disabled={holeNumber === 18} onClick={() => safeNavigate(() => setHoleNumber(h => h + 1))}>Next →</button></div>
    </section>
    <Check label="Keep screen awake" checked={wake.enabled} onChange={wake.setEnabled} />
    {wake.enabled && <p className="muted" role="status">{wake.message}</p>}
    <div className="card"><h3>{player.name}'s card</h3><div className="scorecard">{course.holes.map(h => {
      const score = scores[scoreKey(round.id, playerId, h.number)];
      return <button key={h.number} className={`hole-cell ${score?.status !== 'played' ? 'flagged' : ''}`} aria-label={`Edit hole ${h.number}`} onClick={() => safeNavigate(() => setHoleNumber(h.number))}><small>{h.number}</small><strong>{score?.status === 'played' ? score.gross : score?.status === 'pickup' ? 'P' : '—'}</strong></button>;
    })}</div></div>
  </>;
}
