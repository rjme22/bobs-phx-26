import { Link } from 'react-router-dom';
import type { Settings, ScoreMap } from './model';
import { courseReady, roundHasScores } from './model';

export default function Home({ settings, scores, setRound, local, organizer }: { settings: Settings; scores: ScoreMap; setRound: (i: number) => void; local: boolean; organizer: boolean }) {
  return <>
    <section className="hero"><div className="eyebrow">The Scottsdale trip</div><h2>{settings.name}</h2><p>Three rounds. One group. Every shot and friendly wager in one place.</p><div className="row"><span>{settings.players.length} golfers · {settings.teams.length} teams</span><span className="pill" style={{ color: '#123f32' }}>{settings.mode === 'stroke' ? 'Stroke Play' : 'Stableford'}</span></div></section>
    {local && <p className="notice">Local-only demo. Live sharing requires Firebase configuration. Your scores persist in this browser only.</p>}
    {organizer && settings.courses.some(c => !courseReady(c)) && <p className="notice">A course is missing pars, stroke indexes or a rated tee, so scoring is blocked there. <Link to="/setup">Fix course data</Link></p>}
    <div className="row"><h2>The itinerary</h2><span className="muted">Exactly 3 rounds</span></div>
    {settings.rounds.map((r, i) => <section className="card" key={r.id}>
      <div className="row"><span className="eyebrow">Round 0{i + 1}</span><span className="pill">{roundHasScores(scores, r.id) ? 'In play' : 'Upcoming'}</span></div>
      <h3 style={{ marginTop: 14 }}>{settings.courses[i].name}</h3>
      <p className="muted">{r.date ? new Date(`${r.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : 'Date to be set'} · Scottsdale, AZ</p>
      <Link className="primary" style={{ display: 'flex', minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, textDecoration: 'none' }} to="/score" onClick={() => setRound(i)}>Open scorecard →</Link>
    </section>)}
    <div className="grid2"><Link className="card" to="/leaders"><h3>Live standings</h3><span className="muted">Individuals & teams →</span></Link><Link className="card" to="/bets"><h3>The wagers</h3><span className="muted">Front, back & 18 →</span></Link></div>
    <p className="footer-note">No email. No payments. Just golf.<br />Optional Add to Home Screen from your browser menu.</p>
  </>;
}
