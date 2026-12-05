import { useState } from 'react';
import { NumberField } from './components';

type Props = {
  configured: boolean; trusted: boolean; trust: () => void; uid: string; error: string;
  create: (name: string, index: number) => Promise<void>;
  join: (token: string, name: string, index: number) => Promise<void>; demo: () => void; inviteToken: string;
};
export default function Landing({ configured, trusted, trust, uid, error, create, join, demo, inviteToken }: Props) {
  const [name, setName] = useState('');
  const [index, setIndex] = useState<number | null>(null);
  const [link, setLink] = useState(inviteToken);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<'choose' | 'create' | 'join'>(inviteToken ? 'join' : 'choose');
  const ready = configured && trusted && !!uid;
  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage('');
    try { await action(); } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  const extractToken = () => {
    const text = link.trim();
    if (/^[a-f0-9]{64}$/i.test(text)) return text.toLowerCase();
    try {
      const url = new URL(text);
      return new URLSearchParams(url.hash.split('?')[1] ?? url.search).get('invite') ?? '';
    } catch { return ''; }
  };
  const you = <>
    <label>Your name<input autoComplete="nickname" value={name} maxLength={60} placeholder="e.g. Bob" onChange={e => setName(e.target.value)} /></label>
    <NumberField label="Your handicap index (optional, plus = negative)" value={index} min={-10} max={54} step={0.1} placeholder="e.g. 12.4" onChange={setIndex} />
  </>;
  return <>
    <section className="hero">
      <div className="eyebrow">Scottsdale, Arizona · Three rounds</div>
      <h2>Good friends.<br />Great golf.</h2>
      <p>Your scorecard, team standings and friendly wagers. All in your phone browser.</p>
      <span className="pill" style={{ color: '#123f32' }}>Bobs PHX 26</span>
    </section>
    {!configured && <div className="notice">Shared play is not set up on this site yet. You can still try the private, local-only demo below.</div>}
    {configured && !trusted && <section className="card">
      <div className="eyebrow">Step 1</div><h2>Use this phone for the trip?</h2>
      <p className="muted">The app remembers you on this browser (no account or email) and keeps scores available offline. Don’t do this on a shared or public device, and don’t clear this site’s data during the trip.</p>
      <button className="primary wide" onClick={trust}>Yes, this is my phone</button>
    </section>}
    {configured && trusted && !uid && !error && <div className="notice" role="status">Connecting…</div>}
    {(error || message) && <div role="alert" className="notice error">{error || message}</div>}
    {ready && mode === 'choose' && <section className="card stack">
      <div className="eyebrow">Step 2</div><h2>What are you doing?</h2>
      <button className="primary wide" onClick={() => setMode('join')}>I got an invite link from the organizer</button>
      <button className="wide" onClick={() => setMode('create')}>I’m the organizer · create the tournament</button>
      <p className="muted">Only one person (the organizer) creates the tournament. Everyone else joins with the organizer’s invite link.</p>
    </section>}
    {ready && mode === 'create' && <section className="card">
      <div className="eyebrow">Organizer</div><h2>Create the tournament</h2>
      <p className="muted">You’ll be added as the first player. Next you’ll share an invite link with your friends.</p>
      {you}
      <button className="primary wide" disabled={busy || !name.trim()} onClick={() => void run(() => create(name.trim(), index ?? 0))}>{busy ? 'Creating…' : 'Create tournament'}</button>
      <button className="text-link wide" onClick={() => setMode('choose')}>← Back</button>
    </section>}
    {ready && mode === 'join' && <section className="card">
      <div className="eyebrow">Player</div><h2>Join your friends</h2>
      {inviteToken ? <p className="notice success">Invite link detected. Just enter your name.</p>
        : <label>Invite link<input value={link} onChange={e => setLink(e.target.value)} placeholder="Paste the link the organizer sent you" autoCapitalize="none" autoCorrect="off" /></label>}
      {you}
      <button className="primary wide" disabled={busy || !name.trim() || !link.trim()} onClick={() => void run(async () => {
        const token = extractToken();
        if (!token) throw new Error('That doesn’t look like a full invite link. Ask the organizer to re-send it — the six-character code alone can’t be used to join.');
        await join(token, name.trim(), index ?? 0);
      })}>{busy ? 'Joining…' : 'Join tournament'}</button>
      <p className="muted">The organizer will confirm you on the roster. Keep the link private — anyone with it can join.</p>
      {!inviteToken && <button className="text-link wide" onClick={() => setMode('choose')}>← Back</button>}
    </section>}
    <button className="wide" onClick={demo}>Just looking? Try the local-only demo</button>
    <p className="footer-note">TPC Scottsdale - Stadium Course<br />Troon North - Monument · Troon North - Pinnacle</p>
  </>;
}
