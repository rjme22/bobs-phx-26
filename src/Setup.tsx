import { useEffect, useState } from 'react';
import { BetEditor, Check, CourseEditor, NumberField, TeamEditor } from './components';
import { courseReady, playerRound, randomId, roundHasScores, signedIndex } from './model';
import type { Settings, ScoreMap, Player } from './model';

type Props = {
  settings: Settings; scores: ScoreMap; organizer: boolean; uid: string; myPlayer: string;
  remember: (id: string) => void; save: (settings: Settings) => Promise<void>;
  invite: () => Promise<string>; revokeInvite: () => Promise<void>;
  leave: () => void; local: boolean;
  members: { id: string; name: string }[];
  removeMember: (id: string) => Promise<void>;
};
export default function Setup(props: Props) {
  const { settings, scores, organizer, save } = props;
  const [draft, setDraft] = useState(settings);
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [base, setBase] = useState(JSON.stringify(settings));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [index, setIndex] = useState<number>(0);
  const [courseIndex, setCourseIndex] = useState(0);
  useEffect(() => {
    const incoming = JSON.stringify(settings);
    if (!dirty) { setDraft(settings); setBase(incoming); setConflict(false); }
    else if (incoming !== base) setConflict(true);
  }, [settings, dirty, base]);
  const edit = (next: Settings) => { setDraft(next); setDirty(true); setMessage(''); };
  async function persist() {
    setBusy(true); setMessage('');
    try { await save(draft); setDirty(false); setMessage('Tournament settings saved.'); }
    catch (error) { setMessage(`Save failed: ${error instanceof Error ? error.message : String(error)}`); }
    finally { setBusy(false); }
  }
  const lockedDefaults = settings.rounds.some(r => roundHasScores(scores, r.id) && !r.betsUnlocked);
  const updatePlayer = (p: Player) => edit({ ...draft, players: draft.players.map(x => x.id === p.id ? p : x) });
  return <>
    <div className="row"><div><div className="eyebrow">The clubhouse</div><h1>Tournament setup</h1></div><span className="pill">{organizer ? 'Organizer' : 'Member'}</span></div>
    {props.local && <p className="notice">Local demo only. Nothing is shared or uploaded. Course values still need verified scorecards.</p>}
    <section className="card">
      <h2>Your player card</h2>
      <label>Remember my player on this device<select value={props.myPlayer} onChange={e => props.remember(e.target.value)}>
        <option value="">Choose player</option>{settings.players.filter(p => props.local || !p.userId || p.userId === props.uid).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <p className="muted">A shortcut, not identity verification. Members can enter scores for any player. Anonymous access belongs to this browser; do not clear site data during the trip.</p>
      {!props.local && organizer && <div>
        <button className="primary wide" onClick={async () => { try { setLink(await props.invite()); } catch (e) { setMessage(`Invite failed: ${String(e)}`); } }}>Create secure invite link</button>
        {link && <label>Bearer invite link<input readOnly value={link} onFocus={e => e.target.select()} /><button onClick={async () => { try { await navigator.clipboard.writeText(link); setMessage('Invite copied.'); } catch { setMessage('Select the link and copy it manually.'); } }}>Copy link</button></label>}
        <p className="notice">Anyone holding this link can join and see this tournament. Share privately. Revoking the link stops new joins but does not remove current members.</p>
        <button className="danger wide" onClick={async () => { if (!confirm('Revoke the active invite? Existing members keep access.')) return; try { await props.revokeInvite(); setLink(''); setMessage('Invite revoked.'); } catch (e) { setMessage(`Revoke failed: ${String(e)}`); } }}>Revoke invite</button>
      </div>}
      {!props.local && organizer && <details className="details"><summary>Member access ({props.members.length})</summary>{props.members.map(member => <div className="row" key={member.id}><span className="muted">{member.name} · {member.id.slice(0, 6)}</span><button className="danger" disabled={member.id === props.uid} onClick={async () => {
        if (!confirm(`Remove ${member.name}'s browser access? Revoke the invite too if they must not rejoin.`)) return;
        try { await props.removeMember(member.id); setMessage('Member removed. Existing local caches on their device cannot be remotely erased.'); } catch (e) { setMessage(`Removal failed: ${String(e)}`); }
      }}>Remove</button></div>)}</details>}
    </section>
    {!organizer && <p className="notice">Only the creator can edit roster, teams, courses, handicap settings and stakes. Ask the organizer to link your player card.</p>}
    {organizer && <>
      <section className="card">
        <h2>Event & format</h2>
        <label>Tournament name<input maxLength={80} value={draft.name} onChange={e => edit({ ...draft, name: e.target.value })} /></label>
        <label>Scoring mode<select value={draft.mode} onChange={e => edit({ ...draft, mode: e.target.value as Settings['mode'] })}><option value="stableford">Stableford (default)</option><option value="stroke">Stroke Play</option></select></label>
        <NumberField label="Handicap allowance (%)" value={draft.allowance * 100} min={0} max={100} onChange={v => edit({ ...draft, allowance: (v ?? 100) / 100 })} />
        <Check label="Average team points per player (uneven teams)" checked={draft.normalizeTeams} onChange={normalizeTeams => edit({ ...draft, normalizeTeams })} />
        <Check label="Optional per-round team redraw" checked={draft.redrawTeams} onChange={redrawTeams => edit({ ...draft, redrawTeams })} />
        <p className="muted">Teams always aggregate net Stableford. Raw total is the default. No best ball or alternate formats.</p>
      </section>
      <section className="card">
        <h2>Players</h2>
        {draft.players.map(p => <details key={p.id} className="details"><summary>{p.name} · index {signedIndex(p.handicapIndex)}</summary>
          <label>Name<input value={p.name} maxLength={60} onChange={e => updatePlayer({ ...p, name: e.target.value })} /></label>
          <NumberField label="Handicap index (plus = negative)" value={p.handicapIndex} min={-10} max={54} step={0.1} onChange={v => updatePlayer({ ...p, handicapIndex: v ?? 0 })} />
          <label>Link to joined browser<select value={p.userId ?? ''} onChange={e => updatePlayer({ ...p, userId: e.target.value })}>
            <option value="">Not linked</option>{props.members.map(m => <option key={m.id} value={m.id}>{m.name || 'Anonymous member'} · {m.id.slice(0, 6)}</option>)}
          </select></label>
          <button className="danger" disabled={Object.values(scores).some(s => s.playerId === p.id)} onClick={() => edit({
            ...draft, players: draft.players.filter(x => x.id !== p.id),
            teams: draft.teams.map(t => ({ ...t, playerIds: t.playerIds.filter(id => id !== p.id) })),
            rounds: draft.rounds.map(r => ({ ...r, players: Object.fromEntries(Object.entries(r.players).filter(([id]) => id !== p.id)), teams: r.teams?.map(t => ({ ...t, playerIds: t.playerIds.filter(id => id !== p.id) })) ?? null })),
          })}>Remove unscored player</button>
        </details>)}
        <label>New player<input maxLength={60} value={playerName} onChange={e => setPlayerName(e.target.value)} placeholder="Player name" /></label>
        <NumberField label="Handicap index (plus = negative)" value={index} min={-10} max={54} step={0.1} onChange={v => setIndex(v ?? 0)} />
        <button className="primary wide" disabled={!playerName.trim()} onClick={() => { edit({ ...draft, players: [...draft.players, { id: randomId(), name: playerName.trim(), handicapIndex: index }] }); setPlayerName(''); setIndex(0); }}>Add player</button>
      </section>
      <section className="card"><h2>Fixed teams</h2><TeamEditor settings={draft} teams={draft.teams} onChange={teams => edit({ ...draft, teams })} /></section>
      <section className="card">
        <h2>Three rounds</h2>
        {draft.rounds.map((r, ri) => <details key={r.id} className="details"><summary>Round {ri + 1} · {draft.courses[ri].name}</summary>
          <label>Date<input type="date" value={r.date} onChange={e => edit({ ...draft, rounds: draft.rounds.map(x => x.id === r.id ? { ...x, date: e.target.value } : x) })} /></label>
          {draft.players.map(p => {
            const rp = playerRound(draft, r, p);
            const update = (next: typeof rp) => edit({ ...draft, rounds: draft.rounds.map(x => x.id === r.id ? { ...x, players: { ...x.players, [p.id]: next } } : x) });
            return <div className="tee-row" key={p.id}><h3>{p.name}</h3>
              <label>Tee<select value={rp.teeId} onChange={e => update({ ...rp, teeId: e.target.value })}>{draft.courses[ri].tees.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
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
      <section className="card"><h2>Course scorecards</h2>
        <label>Course<select value={courseIndex} onChange={e => setCourseIndex(Number(e.target.value))}>{draft.courses.map((c, i) => <option value={i} key={c.id}>{c.name}</option>)}</select></label>
        <p className={courseReady(draft.courses[courseIndex]) ? 'notice success' : 'notice'}>{courseReady(draft.courses[courseIndex]) ? 'Required course values complete.' : 'TODO: verify all 18 pars, unique SIs and every tee rating/slope before scoring.'}</p>
        <CourseEditor course={draft.courses[courseIndex]} onChange={course => edit({ ...draft, courses: draft.courses.map((c, i) => i === courseIndex ? course : c) })} />
      </section>
      <section className="card"><h2>Tournament bet defaults</h2>
        {lockedDefaults && <p className="notice">Defaults locked while a scored round is locked. Unlock affected rounds first.</p>}
        <BetEditor value={draft.bets} disabled={lockedDefaults} onChange={bets => edit({ ...draft, bets })} />
      </section>
      {conflict && <p className="notice error">Another organizer tab changed settings. Reload their changes before saving to avoid overwriting them.<button className="wide" onClick={() => { setDirty(false); setDraft(settings); setBase(JSON.stringify(settings)); setConflict(false); }}>Reload settings (discard this draft)</button></p>}
      <button className="primary wide" disabled={!dirty || busy || conflict || !draft.name.trim()} onClick={() => void persist()}>{busy ? 'Saving… (requires online)' : 'Save all setup changes'}</button>
    </>}
    {message && <p role="status" className={`notice ${message.includes('failed') ? 'error' : ''}`}>{message}</p>}
    <div className="divider" /><button className="wide" onClick={props.leave}>Switch tournament / exit demo</button>
    <p className="footer-note">Built for a phone browser. Installation is optional.<br />Add to Home Screen using your browser’s share/menu controls.</p>
  </>;
}
