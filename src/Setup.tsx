import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BetEditor, Check, CourseEditor, NumberField, TeamEditor } from './components';
import { courseReady, playerRound, roundHasScores, teeRated, publishedCourse } from './model';
import type { Settings, ScoreMap } from './model';

type Props = { settings: Settings; scores: ScoreMap; save: (settings: Settings) => Promise<void>; local: boolean; chooseTee: (playerId: string, roundId: string, teeId: string) => Promise<void> };
export default function Setup(props: Props) {
  const { settings, scores, save } = props;
  const [draft, setDraft] = useState(settings);
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [base, setBase] = useState(JSON.stringify(settings));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [courseIndex, setCourseIndex] = useState(0);
  const section = new URLSearchParams(useLocation().search).get('s');
  useEffect(() => { if (section) document.getElementById(section)?.scrollIntoView(); }, [section]);
  useEffect(() => {
    const incoming = JSON.stringify(settings);
    if (!dirty) { setDraft(settings); setBase(incoming); setConflict(false); }
    else if (incoming !== base) setConflict(true);
  }, [settings, dirty, base]);
  const edit = (next: Settings) => { setDraft(next); setDirty(true); setMessage(''); };
  async function persist() {
    setBusy(true); setMessage('');
    try { await save(draft); setDirty(false); setMessage('Settings saved.'); }
    catch (error) { setMessage(`Save failed: ${error instanceof Error ? error.message : String(error)}`); }
    finally { setBusy(false); }
  }
  const lockedDefaults = settings.rounds.some(r => roundHasScores(scores, r.id) && !r.betsUnlocked);
  return <>
    <div className="row"><div><Link to="/organizer" className="muted">← Organizer</Link><h1>Tournament settings</h1></div></div>
    {props.local && <p className="notice">Local demo only. Nothing is shared or uploaded. Course scorecards come pre-filled from published data.</p>}
    <p className="muted">Roster and invites live on the Organizer tab. Changes here are saved together with the button at the bottom of the screen.</p>
    <>
      <section className="card" id="format">
        <h2>Format</h2>
        <label>Tournament name<input maxLength={80} value={draft.name} onChange={e => edit({ ...draft, name: e.target.value })} /></label>
        <label>Scoring mode<select value={draft.mode} onChange={e => edit({ ...draft, mode: e.target.value as Settings['mode'] })}><option value="stableford">Stableford (default)</option><option value="stroke">Stroke Play</option></select></label>
        <NumberField label="Handicap allowance (%)" value={draft.allowance * 100} min={0} max={100} onChange={v => edit({ ...draft, allowance: (v ?? 100) / 100 })} />
        <Check label="Average team points per player (uneven teams)" checked={draft.normalizeTeams} onChange={normalizeTeams => edit({ ...draft, normalizeTeams })} />
        <Check label="Allow different teams each round" checked={draft.redrawTeams} onChange={redrawTeams => edit({ ...draft, redrawTeams })} />
        <p className="muted">Teams add up every member’s net Stableford points. Raw total is the default.</p>
      </section>
      <section className="card" id="teams"><h2>Teams</h2><TeamEditor settings={draft} teams={draft.teams} onChange={teams => edit({ ...draft, teams })} /></section>
      <section className="card" id="rounds">
        <h2>Rounds, dates & tees</h2>
        {draft.rounds.map((r, ri) => <details key={r.id} className="details"><summary>Round {ri + 1} · {draft.courses[ri].name}</summary>
          <label>Date<input type="date" value={r.date} onChange={e => edit({ ...draft, rounds: draft.rounds.map(x => x.id === r.id ? { ...x, date: e.target.value } : x) })} /></label>
          {draft.players.map(p => {
            const rp = playerRound(draft, r, p);
            const update = (next: typeof rp) => edit({ ...draft, rounds: draft.rounds.map(x => x.id === r.id ? { ...x, players: { ...x.players, [p.id]: next } } : x) });
            return <div className="tee-row" key={p.id}><h3>{p.name}</h3>
              <label>Tee (saves now)<select value={rp.teeId} onChange={e => { const teeId = e.target.value; setMessage(''); props.chooseTee(p.id, r.id, teeId).catch(err => setMessage(`Tee not saved: ${String(err)}`)); }}>{draft.courses[ri].tees.map(t => <option key={t.id} value={t.id} disabled={!teeRated(t)}>{t.name}{t.yardage ? ` · ${t.yardage} yds` : ''}{teeRated(t) ? ` · ${t.rating}/${t.slope}` : ' · not rated'}</option>)}</select></label>
              <div className="grid2">
                <NumberField label="Round index (+ = negative)" value={rp.handicapIndex} min={-10} max={54} step={0.1} onChange={v => update({ ...rp, handicapIndex: v ?? 0 })} />
                <NumberField label="Playing HCP override" value={rp.override} min={-18} max={90} placeholder="Calculated" onChange={override => update({ ...rp, override })} />
              </div>
            </div>;
          })}
          {draft.redrawTeams && <><h3>Round teams</h3><button onClick={() => edit({ ...draft, rounds: draft.rounds.map(x => x.id === r.id ? { ...x, teams: structuredClone(draft.teams) } : x) })}>Copy fixed teams</button><TeamEditor settings={draft} teams={r.teams ?? draft.teams} onChange={teams => edit({ ...draft, rounds: draft.rounds.map(x => x.id === r.id ? { ...x, teams } : x) })} /></>}
          <h3>Round bets</h3>
          {roundHasScores(scores, r.id) && <p className="notice">Stakes lock after the first score. Unlocking changes live and final settlement; confirm with everyone first.</p>}
          {roundHasScores(scores, r.id) && <Check label="Organizer unlock (changes settlement)" checked={r.betsUnlocked} onChange={betsUnlocked => {
            if (betsUnlocked && !confirm('Unlock bets? Changing stakes after play starts changes everyone’s exposure.')) return;
            edit({ ...draft, rounds: draft.rounds.map(x => x.id === r.id ? { ...x, betsUnlocked } : x) });
          }} />}
          <Check label="Override tournament stake defaults" checked={r.bets !== null} disabled={roundHasScores(scores, r.id) && !r.betsUnlocked} onChange={yes => edit({ ...draft, rounds: draft.rounds.map(x => x.id === r.id ? { ...x, bets: yes ? structuredClone(draft.bets) : null } : x) })} />
          {r.bets && <BetEditor value={r.bets} disabled={roundHasScores(scores, r.id) && !r.betsUnlocked} onChange={bets => edit({ ...draft, rounds: draft.rounds.map(x => x.id === r.id ? { ...x, bets } : x) })} />}
        </details>)}
      </section>
      <section className="card" id="courses"><h2>Course scorecards</h2>
        <label>Course<select value={courseIndex} onChange={e => setCourseIndex(Number(e.target.value))}>{draft.courses.map((c, i) => <option value={i} key={c.id}>{c.name}</option>)}</select></label>
        <p className={courseReady(draft.courses[courseIndex]) ? 'notice success' : 'notice'}>{courseReady(draft.courses[courseIndex]) ? 'Required course values complete.' : 'Needs all 18 pars, unique stroke indexes (1–18) and at least one tee with rating/slope.'}</p>
        <CourseEditor course={draft.courses[courseIndex]} published={publishedCourse(courseIndex)} onChange={course => edit({ ...draft, courses: draft.courses.map((c, i) => i === courseIndex ? course : c) })} />
      </section>
      <section className="card" id="bets"><h2>Bet defaults</h2>
        {lockedDefaults && <p className="notice">Defaults locked while a scored round is locked. Unlock affected rounds first.</p>}
        <BetEditor value={draft.bets} disabled={lockedDefaults} onChange={bets => edit({ ...draft, bets })} />
      </section>
      {conflict && <p className="notice error">Another organizer tab changed settings. Reload their changes before saving to avoid overwriting them.<button className="wide" onClick={() => { setDirty(false); setDraft(settings); setBase(JSON.stringify(settings)); setConflict(false); }}>Reload settings (discard this draft)</button></p>}
    </>
    {message && <p role="status" className={`notice ${message.includes('failed') ? 'error' : 'success'}`}>{message}</p>}
    {(dirty || busy) && <div className="save-bar" role="region" aria-label="Unsaved changes">
      <span>Unsaved changes</span>
      <button onClick={() => { setDirty(false); setDraft(settings); setBase(JSON.stringify(settings)); setConflict(false); }} disabled={busy}>Undo</button>
      <button className="primary" disabled={!dirty || busy || conflict || !draft.name.trim()} onClick={() => void persist()}>{busy ? 'Saving…' : 'Save'}</button>
    </div>}
  </>;
}