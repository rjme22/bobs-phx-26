import { useState } from 'react';
import { Link } from 'react-router-dom';
import { courseReady, playerRound, roundTeams, signedIndex } from './model';
import type { ScoreMap, Settings } from './model';
import { handicapFor } from './golf';
import { TeePicker, TeeSwatch } from './components';

type Props = {
  settings: Settings; scores: ScoreMap; uid: string; myPlayer: string; remember: (id: string) => void;
  local: boolean; organizer: boolean; pending: boolean; setRound: (i: number) => void; leave: () => void;
  chooseTee: (playerId: string, roundId: string, teeId: string) => Promise<void>;
};

export default function Me({ settings, scores, uid, myPlayer, remember, local, organizer, pending, setRound, leave, chooseTee }: Props) {
  const player = settings.players.find(p => p.id === myPlayer);
  const choices = settings.players.filter(p => local || !p.userId || p.userId === uid);
  const canEdit = !!player && (local || organizer || player.userId === uid);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return <>
    <div className="row"><div><div className="eyebrow">Your trip</div><h1>{player ? player.name : 'Me'}</h1></div><span className="pill">{organizer ? 'Organizer' : 'Player'}</span></div>
    {organizer && <p className="notice">Roster, invites and settings are on the <Link to="/organizer">Organizer</Link> tab.</p>}
    {pending && !organizer && <section className="card highlight">
      <div className="eyebrow">You’re in</div><h2>Waiting for the organizer</h2>
      <p>You’ve joined <strong>{settings.name}</strong>. The organizer will add you to the roster — this page updates automatically.</p>
      <p className="muted">Meanwhile you can browse the itinerary, leaderboard and bets.</p>
    </section>}
    {!player && <section className="card">
      <h2>Which golfer are you?</h2>
      <p className="muted">Pick yourself so “My card” opens your scorecard. {pending ? 'If your name isn’t listed yet, wait for the organizer.' : ''}</p>
      <label>I am<select value={myPlayer} onChange={e => remember(e.target.value)}>
        <option value="">Choose your name</option>{choices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
    </section>}
    {player && <>
      <section className="card">
        <div className="row"><h2>My card</h2><span className="muted">Index {signedIndex(player.handicapIndex)}</span></div>
        {settings.rounds.map((r, i) => {
          const course = settings.courses[i];
          const rp = playerRound(settings, r, player);
          const tee = course.tees.find(t => t.id === rp.teeId);
          const team = roundTeams(settings, r).find(t => t.playerIds.includes(player.id));
          const holes = Object.values(scores).filter(s => s.roundId === r.id && s.playerId === player.id).length;
          let hcp = 'after course setup';
          if (courseReady(course)) { try { hcp = signedIndex(handicapFor(settings, r, player).playing); } catch { /* incomplete tee */ } }
          return <div className="tee-row" key={r.id}>
            <div className="row"><strong>R{i + 1} · {course.name}</strong></div>
            <p className="muted">{r.date ? new Date(`${r.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : 'Date TBD'} · {tee ? <><TeeSwatch tee={tee} /> {tee.name}</> : 'Tee TBD'} · Playing HCP {hcp}{team ? ` · Team ${team.name}` : ''}</p>
            <details className="details"><summary>{canEdit ? 'Choose my tees' : 'Tees'}</summary>
              <TeePicker course={course} player={{ handicapIndex: rp.handicapIndex }} value={rp.teeId} disabled={!canEdit || busy}
                onChoose={teeId => { setBusy(true); setErr(''); chooseTee(player.id, r.id, teeId).catch(e => setErr(String(e))).finally(() => setBusy(false)); }} />
              <p className="muted">CH = your course handicap from these tees.</p>
            </details>
            <Link className="button-link" to="/score" onClick={() => setRound(i)}>{holes ? `Continue scoring (${holes}/18)` : 'Score this round'} →</Link>
          </div>;
        })}
        {err && <p className="notice">{err}</p>}
        <p className="muted">{canEdit ? 'Handicap wrong? Ask the organizer to change it.' : 'Only this golfer (on their linked phone) or the organizer can change tees.'}</p>
      </section>
      {!local && player.userId !== uid && <p className="muted">This shortcut is only on this phone. The organizer links your phone to your player.</p>}
      <details className="details card"><summary>Not {player.name}?</summary>
        <label>Switch to<select value={myPlayer} onChange={e => remember(e.target.value)}>
          {choices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
      </details>
    </>}
    <section className="card">
      <h3>Good to know</h3>
      <ul className="muted tips">
        <li>Anyone in the group can enter scores for anyone — handy when one person keeps the card.</li>
        <li>Scores save on your phone first and sync when you have signal.</li>
        <li>Stay signed in: don’t clear this site’s data during the trip.</li>
      </ul>
    </section>
    <div className="divider" /><button className="wide" onClick={leave}>{local ? 'Exit demo' : 'Switch tournament'}</button>
    <p className="footer-note">Tip: add this page to your Home Screen from your browser’s share menu.</p>
  </>;
}
