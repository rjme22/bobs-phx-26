import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { NumberField } from './components';
import { courseReady, randomId, signedIndex } from './model';
import type { Player, ScoreMap, Settings } from './model';
import type { AuditedRecord } from './backend';

export type JoinRequest = { name: string; handicapIndex?: number };
type Props = {
  settings: Settings; scores: ScoreMap; save: (settings: Settings) => Promise<void>; local: boolean;
  uid: string; myPlayer: string; remember: (id: string) => void;
  invite: () => Promise<string>; revokeInvite: () => Promise<void>;
  members: { id: string; name: string }[]; removeMember: (id: string) => Promise<void>;
  requests: AuditedRecord<JoinRequest>[];
  approve: (memberId: string, request: JoinRequest, existingPlayerId?: string) => Promise<void>;
  dismiss: (memberId: string) => Promise<void>;
  leave: () => void;
};

export function withoutPlayer(settings: Settings, playerId: string): Settings {
  return {
    ...settings, players: settings.players.filter(x => x.id !== playerId),
    teams: settings.teams.map(t => ({ ...t, playerIds: t.playerIds.filter(id => id !== playerId) })),
    rounds: settings.rounds.map(r => ({ ...r, players: Object.fromEntries(Object.entries(r.players).filter(([id]) => id !== playerId)), teams: r.teams?.map(t => ({ ...t, playerIds: t.playerIds.filter(id => id !== playerId) })) ?? null })),
  };
}

export default function Organizer(props: Props) {
  const { settings, scores, save, local } = props;
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [index, setIndex] = useState<number | null>(null);
  const [matches, setMatches] = useState<Record<string, string>>({});
  useEffect(() => {
    if (local) return;
    const id = localStorage.getItem('bobs-phx-tournament');
    const token = id && localStorage.getItem(`bobs-phx-invite-${id}`);
    if (token) setLink(`${window.location.origin}${import.meta.env.BASE_URL}#/join?invite=${token}`);
  }, [local]);
  async function run(action: () => Promise<void>, done: string) {
    setBusy(true); setMessage('');
    try { await action(); setMessage(done); }
    catch (e) { setMessage(`Failed: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setBusy(false); }
  }
  const linked = settings.players.filter(p => p.userId);
  const allCourses = settings.courses.every(courseReady);
  const steps: { done: boolean; title: string; detail: string; to: string; optional?: boolean }[] = [
    { done: settings.players.length >= 2, title: 'Add your golfers', detail: `${settings.players.length} on the roster`, to: '#roster' },
    { done: local || !!link || linked.length > 1, title: 'Invite friends', detail: local ? 'Not needed in the demo' : `${linked.length} joined on their phone`, to: '#invite' },
    { done: settings.teams.length > 0 && settings.teams.some(t => t.playerIds.length > 0), title: 'Pick teams', detail: `${settings.teams.length} teams`, to: '/setup?s=teams', optional: true },
    { done: settings.rounds.every(r => r.date), title: 'Set round dates & tees', detail: `${settings.rounds.filter(r => r.date).length}/3 dated`, to: '/setup?s=rounds', optional: true },
    { done: allCourses, title: 'Enter course scorecards', detail: `${settings.courses.filter(courseReady).length}/3 complete · required before scoring`, to: '/setup?s=courses' },
    { done: true, title: 'Review format & bets', detail: `${settings.mode === 'stroke' ? 'Stroke play' : 'Stableford'} · ${Math.round(settings.allowance * 100)}% allowance`, to: '/setup?s=format', optional: true },
  ];
  const updatePlayer = (p: Player) => run(() => save({ ...settings, players: settings.players.map(x => x.id === p.id ? p : x) }), `${p.name} saved.`);
  const unlinkedPlayers = settings.players.filter(p => !p.userId);

  return <>
    <div className="row"><div><div className="eyebrow">You’re the organizer</div><h1>Organizer</h1></div><span className="pill">{steps.filter(s => s.done).length}/{steps.length} done</span></div>
    {local && <p className="notice">Local demo only. Nothing is shared or uploaded.</p>}
    {message && <p role="status" className={`notice ${message.startsWith('Failed') ? 'error' : 'success'}`}>{message}</p>}

    {props.requests.length > 0 && <section className="card highlight" id="requests">
      <h2>Waiting to join ({props.requests.length})</h2>
      <p className="muted">These friends opened your invite link. Add them to the roster so their phone is linked to their player.</p>
      {props.requests.map(r => {
        const already = settings.players.find(p => p.userId === r.id);
        return <div className="request" key={r.id}>
          <div className="row"><strong className="wrap">{r.data.name}</strong><span className="muted">Index {signedIndex(typeof r.data.handicapIndex === 'number' ? r.data.handicapIndex : 0)}</span></div>
          {already ? <p className="muted">Already on the roster as {already.name}.</p> :
            <label>Add as<select value={matches[r.id] ?? ''} onChange={e => setMatches({ ...matches, [r.id]: e.target.value })}>
              <option value="">New player “{r.data.name}”</option>
              {unlinkedPlayers.map(p => <option key={p.id} value={p.id}>Existing player: {p.name}</option>)}
            </select></label>}
          <div className="grid2">
            {!already && <button className="primary" disabled={busy} onClick={() => void run(() => props.approve(r.id, r.data, matches[r.id] || undefined), `${r.data.name} added to the roster.`)}>Add to roster</button>}
            <button disabled={busy} onClick={() => void run(() => props.dismiss(r.id), already ? 'Cleared.' : `${r.data.name}'s request dismissed.`)}>{already ? 'Clear' : 'Dismiss'}</button>
          </div>
        </div>;
      })}
    </section>}

    <section className="card">
      <h2>Setup checklist</h2>
      <ol className="checklist">{steps.map(s => <li key={s.title} className={s.done ? 'done' : ''}>
        <span className="check-mark" aria-hidden>{s.done ? '✓' : ''}</span>
        <span className="grow"><strong>{s.title}</strong>{s.optional && !s.done && <span className="muted"> · optional</span>}<br /><span className="muted">{s.detail}</span></span>
        {s.to.startsWith('#') ? <a className="go" href={s.to} onClick={e => { e.preventDefault(); document.querySelector(s.to)?.scrollIntoView({ behavior: 'smooth' }); }}>Go</a> : <Link className="go" to={s.to}>Go</Link>}
      </li>)}</ol>
    </section>

    {!local && <section className="card" id="invite">
      <h2>Invite friends</h2>
      <p className="muted">Send one private link to the group chat. Friends open it, type their name, and appear above under “Waiting to join”.</p>
      {link ? <>
        <label>Invite link<input readOnly value={link} onFocus={e => e.target.select()} /></label>
        <div className="grid2">
          {typeof navigator.share === 'function' && <button className="primary" onClick={() => void navigator.share({ title: settings.name, text: `Join ${settings.name} on the golf app:`, url: link }).catch(() => undefined)}>Share…</button>}
          <button className={typeof navigator.share === 'function' ? '' : 'primary'} onClick={async () => { try { await navigator.clipboard.writeText(link); setMessage('Invite link copied.'); } catch { setMessage('Failed: select the link and copy it manually.'); } }}>Copy link</button>
        </div>
      </> : <button className="primary wide" disabled={busy} onClick={() => void run(async () => setLink(await props.invite()), 'Invite link ready. Share it privately.')}>Create invite link</button>}
      <p className="muted">Anyone with this link can join and see the tournament. Keep it in your group chat.</p>
      {link && <details className="details"><summary>Link leaked? Replace or stop it</summary>
        <p className="muted">A new link stops the old one. People who already joined keep access (remove them below).</p>
        <div className="grid2">
          <button disabled={busy} onClick={() => void run(async () => setLink(await props.invite()), 'New invite link created; the old one no longer works.')}>New link</button>
          <button className="danger" disabled={busy} onClick={() => { if (confirm('Stop the invite link? Nobody new can join until you create another.')) void run(async () => { await props.revokeInvite(); setLink(''); }, 'Invite link stopped.'); }}>Stop link</button>
        </div>
      </details>}
    </section>}

    <section className="card" id="roster">
      <h2>Roster ({settings.players.length})</h2>
      {settings.players.length === 0 && <p className="muted">No golfers yet. Add them here, or invite friends to add themselves.</p>}
      {settings.players.map(p => <PlayerRow key={p.id} player={p} me={p.id === props.myPlayer} local={local} busy={busy}
        hasScores={Object.values(scores).some(s => s.playerId === p.id)}
        member={props.members.find(m => m.id === p.userId)}
        onSave={updatePlayer}
        onRemove={() => { if (confirm(`Remove ${p.name} from the roster?`)) void run(() => save(withoutPlayer(settings, p.id)), `${p.name} removed.`); }} />)}
      <div className="add-player">
        <h3>Add a golfer</h3>
        <p className="muted">For friends who won’t use their own phone, or to pre-fill the roster. They can still join later and be matched to this player.</p>
        <label>Name<input maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder="Player name" /></label>
        <NumberField label="Handicap index (optional, plus = negative)" value={index} min={-10} max={54} step={0.1} placeholder="e.g. 12.4" onChange={setIndex} />
        <button className="primary wide" disabled={busy || !name.trim()} onClick={() => void run(async () => {
          await save({ ...settings, players: [...settings.players, { id: randomId(), name: name.trim(), handicapIndex: index ?? 0 }] });
          setName(''); setIndex(null);
        }, `${name.trim()} added.`)}>Add golfer</button>
      </div>
    </section>

    <section className="card">
      <h2>Tournament settings</h2>
      <p className="muted">Format, teams, round dates & tees, course scorecards and bets.</p>
      <Link className="button-link" to="/setup">Open tournament settings →</Link>
    </section>

    {!local && props.members.length > 0 && <details className="details card"><summary>Phones with access ({props.members.length})</summary>
      <p className="muted">Removing a phone stops its access. Also stop the invite link if they shouldn’t rejoin.</p>
      {props.members.map(member => <div className="row" key={member.id}><span className="wrap">{member.name}{member.id === props.uid ? ' (you)' : ''}</span>
        <button className="danger" disabled={member.id === props.uid || busy} onClick={() => {
          if (confirm(`Remove ${member.name}'s phone access?`)) void run(() => props.removeMember(member.id), `${member.name} removed. Data already on their phone can't be erased remotely.`);
        }}>Remove</button></div>)}
    </details>}
    <div className="divider" /><button className="wide" onClick={props.leave}>{local ? 'Exit demo' : 'Switch tournament'}</button>
  </>;
}

function PlayerRow({ player, me, local, busy, hasScores, member, onSave, onRemove }: {
  player: Player; me: boolean; local: boolean; busy: boolean; hasScores: boolean; member?: { id: string; name: string };
  onSave: (p: Player) => void; onRemove: () => void;
}) {
  const [draft, setDraft] = useState(player);
  useEffect(() => setDraft(player), [player]);
  const changed = draft.name !== player.name || draft.handicapIndex !== player.handicapIndex;
  return <details className="details">
    <summary><span className="grow wrap">{player.name}{me ? ' (you)' : ''}</span>
      <span className="muted">{signedIndex(player.handicapIndex)} · {local ? '' : player.userId ? '📱 joined' : 'no phone'}</span></summary>
    <label>Name<input value={draft.name} maxLength={60} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
    <NumberField label="Handicap index (plus = negative)" value={draft.handicapIndex} min={-10} max={54} step={0.1} onChange={v => setDraft({ ...draft, handicapIndex: v ?? 0 })} />
    {!local && <p className="muted">{player.userId ? `Linked to ${member?.name ?? 'a joined phone'}.` : 'Not linked to a phone yet. When this friend joins, choose this player in “Waiting to join”.'}</p>}
    <div className="grid2">
      <button className="primary" disabled={busy || !changed || !draft.name.trim()} onClick={() => onSave({ ...draft, name: draft.name.trim() })}>Save</button>
      <button className="danger" disabled={busy || hasScores} title={hasScores ? 'Players with scores cannot be removed' : ''} onClick={onRemove}>Remove</button>
    </div>
    {player.userId && !local && <button className="text-link" disabled={busy} onClick={() => { if (confirm(`Unlink ${player.name} from their phone?`)) onSave({ ...player, userId: '' }); }}>Unlink phone</button>}
  </details>;
}
