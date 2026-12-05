import { useState } from 'react';
import type { Settings, ScoreMap } from './model';
import { money, courseReady, roundTeams } from './model';
import { allBets, settleBets } from './golf';

export default function Bets({ settings, scores, roundIndex, setRound, settlement = false }: {
  settings: Settings; scores: ScoreMap; roundIndex: number; setRound: (i: number) => void; settlement?: boolean;
}) {
  const [tournament, setTournament] = useState(false);
  const [finalOnly, setFinalOnly] = useState(false);
  const [shareText, setShareText] = useState('');
  const [message, setMessage] = useState('');
  const bets = allBets(settings, scores);
  const selected = bets.filter(b => tournament || b.roundId === settings.rounds[roundIndex].id);
  const ledger = settleBets(settings, selected.filter(b => !finalOnly || b.complete), finalOnly);
  const name = (id: string) => settings.players.find(p => p.id === id)?.name ?? id;
  const teams = roundTeams(settings, settings.rounds[roundIndex]);
  const uneven = new Set(teams.map(t => t.playerIds.length)).size > 1;
  const summary = [
    `${settings.name} · ${tournament ? 'Tournament' : `Round ${roundIndex + 1}`} ${finalOnly ? 'completed bets only' : 'PROVISIONAL (live)'}`,
    ...selected.filter(b => !finalOnly || b.complete).map(b => `${b.title}: ${b.enabled ? `${b.leaders.join(' / ') || 'No entrants'} · ${money(b.stakeCents)}/player${b.complete ? '' : ' (in progress)'}${b.carryCents ? ` · ${money(b.carryCents)} carried` : ''}` : 'disabled'}`),
    'Net balances (+ receives, - pays):',
    ...Object.entries(ledger.balances).map(([id, cents]) => `${name(id)}: ${cents >= 0 ? '+' : ''}${money(cents)}`),
    'Minimized transfers:',
    ...ledger.transfers.map(t => `${name(t.from)} → ${name(t.to)} ${money(t.cents)}`),
    'No payment processing. Confirm with the group before settling.',
  ].join('\n');
  async function share() {
    setShareText(summary);
    try {
      if (navigator.share) await navigator.share({ title: settings.name, text: summary });
      else if (navigator.clipboard) { await navigator.clipboard.writeText(summary); setMessage('Summary copied for group text.'); }
      else setMessage('Copy the text below into your group chat.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage(`Share unavailable. Copy the text below. ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return <>
    <div className="eyebrow">{settlement ? 'Keep it friendly' : 'A little skin in the game'}</div><h1>{settlement ? 'Settlement' : 'Live bets'}</h1>
    <label>Round / course<select value={roundIndex} onChange={e => setRound(Number(e.target.value))}>{settings.rounds.map((r, i) => <option key={r.id} value={i}>R{i + 1} · {settings.courses[i].name}</option>)}</select></label>
    <div className="segment"><button className={!tournament ? 'selected' : ''} onClick={() => setTournament(false)}>This round</button><button className={tournament ? 'selected' : ''} onClick={() => setTournament(true)}>Tournament</button></div>
    <p className="notice">Team: every losing player pays every player on the winning team the stake. Tied winning teams split that stake per winning team; winners do not pay each other. Individual: each loser pays one stake divided across winners.</p>
    {uneven && <p className="notice">Uneven teams: points use {settings.normalizeTeams ? 'average per player' : 'raw totals'}. Dollar exposure still depends on the number of winning opponents. Normalizing points does not normalize money.</p>}
    {!settings.courses.every(courseReady) && <p className="notice">Bets for courses with TODO values cannot be evaluated. Complete scorecard setup before play.</p>}
    {!settlement && selected.map(b => <section className="card" key={b.id}>
      <div className="row"><h3>{b.title}</h3><span className="pill">{!b.enabled ? 'Off' : b.complete ? 'Complete' : 'Live / provisional'}</span></div>
      {b.enabled ? <><p className="leader-name">{b.leaders.length ? b.leaders.join(' / ') : 'Waiting for entrants'}</p>
        <div className="split"><div><small>MARGIN</small><strong>{b.margin.toFixed(Number.isInteger(b.margin) ? 0 : 1)}</strong></div><div><small>HOLES LEFT</small><strong>{b.remaining}</strong></div><div><small>STAKE / PLAYER</small><strong style={{ fontSize: 17 }}>{money(b.stakeCents)}</strong></div></div>
        <p className="muted">{b.complete ? 'Final segment' : 'Unplayed holes are 0 points; payouts are projected, not final.'}{b.carried ? ` All entrants tied: ${money(b.stakeCents)} carries to the same bet in the next round.` : b.unresolved ? ' Unresolved all-entrant tie: no payment.' : ''}{b.carryCents > 0 ? ` Includes ${money(b.carryCents)} from an earlier tied round.` : ''}</p>
        <details className="details"><summary>Pairing breakdown · {money(b.atStakeCents)} projected</summary>{b.pairings.length ? b.pairings.map((p, i) => <p key={i} className="row"><span>{name(p.from)} → {name(p.to)}</span><span className="money">{money(p.cents)}</span></p>) : <p className="muted">No transfers: tied, disabled, or waiting.</p>}</details>
      </> : <p className="muted">Zero stake or bet toggle disabled.</p>}
    </section>)}
    <section className="card"><h2>Maximum loss exposure</h2><p className="muted">All enabled selected bets, including carryovers. Worst case per player before netting; not a forecast.</p>
      {Object.entries(ledger.exposure).map(([id, cents]) => <div className="row" key={id}><span>{name(id)}</span><span className="money">{money(cents)}</span></div>)}
    </section>
    <section className="card"><h2>{finalOnly ? 'Completed bet balances' : 'Live projected balances'}</h2>
      <label className="check"><input type="checkbox" checked={finalOnly} onChange={e => setFinalOnly(e.target.checked)} />Only completed bets</label>
      {!finalOnly && selected.some(b => b.enabled && !b.complete) && <p className="notice">Provisional: at least one bet is still in play. Use completed-only before paying.</p>}
      {Object.entries(ledger.balances).map(([id, cents]) => <div className="row" key={id} style={{ padding: '9px 0' }}><span>{name(id)}</span><span className={`money ${cents >= 0 ? 'balance-positive' : 'balance-negative'}`}>{cents > 0 ? '+' : ''}{money(cents)}</span></div>)}
      <p className="muted">Positive receives · Negative pays · Balances sum to $0.00</p>
      <h3>Minimized transfers</h3>
      {ledger.transfers.length ? ledger.transfers.map((t, i) => <p className="row" key={i}><span>{name(t.from)} → {name(t.to)}</span><span className="money">{money(t.cents)}</span></p>) : <p className="muted">Everyone is even.</p>}
      <details className="details"><summary>Settlement by bet</summary>{selected.map(b => <div className="tee-row" key={b.id}><h3>{b.title}</h3>{b.pairings.map((p, i) => <p className="row" key={i}><span>{name(p.from)} → {name(p.to)}</span><span>{money(p.cents)}</span></p>)}{b.carried && <p className="muted">Carryover, no payment on this segment.</p>}</div>)}</details>
      <button className="primary wide" onClick={() => void share()}>Share group-text summary</button>
      {shareText && <label>Text to share<textarea readOnly value={shareText} onFocus={e => e.target.select()} /></label>}
      {message && <p role="status" className="notice">{message}</p>}
    </section>
  </>;
}
