import { useState } from 'react';

export default function Landing({ configured, uid, error, create, join, demo, inviteToken }: {
  configured: boolean; uid: string; error: string; create: () => Promise<void>;
  join: (token: string, name: string) => Promise<void>; demo: () => void; inviteToken: string;
}) {
  const [name, setName] = useState('');
  const [link, setLink] = useState(inviteToken);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage('');
    try { await action(); } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  const extractToken = () => {
    const text = link.trim();
    if (/^[a-f0-9]{64}$/i.test(text)) return text;
    try {
      const url = new URL(text);
      return new URLSearchParams(url.hash.split('?')[1] ?? url.search).get('invite') ?? '';
    } catch { return ''; }
  };
  return <>
    <section className="hero">
      <div className="eyebrow">Scottsdale, Arizona · Three rounds</div>
      <h2>Good friends.<br />Great golf.</h2>
      <p>Your scorecard, team standings and friendly wagers. All in your phone browser.</p>
      <span className="pill" style={{ color: '#123f32' }}>Bobs PHX 26</span>
    </section>
    {!configured && <div className="notice">Shared play is not configured yet. The organizer must connect Firebase Anonymous Auth and Firestore using the README. You can explore a private, local-only demo below.</div>}
    {(error || message) && <div role="alert" className="notice error">{error || message}</div>}
    <section className="card">
      <div className="eyebrow">Start the trip</div><h2>Create a tournament</h2>
      <p className="muted">Three fixed courses, your roster, your teams. No account or email needed.</p>
      <button className="primary wide" disabled={!configured || !uid || busy} onClick={() => void run(create)}>{busy ? 'Working…' : 'Create Bobs PHX 26'}</button>
    </section>
    <section className="card">
      <div className="eyebrow">Got an invite?</div><h2>Join your friends</h2>
      <label>Your name<input autoComplete="nickname" value={name} maxLength={60} placeholder="Name for organizer" onChange={e => setName(e.target.value)} /></label>
      <label>Secure invite link<input value={link} onChange={e => setLink(e.target.value)} placeholder="Paste the full private invite link" autoCapitalize="none" autoCorrect="off" /></label>
      <button className="primary wide" disabled={!configured || !uid || busy || !name.trim() || !link.trim()} onClick={() => void run(async () => {
        const token = extractToken();
        if (!token) throw new Error('Use the full secure invite link. A six-character code does not grant access.');
        await join(token, name.trim());
      })}>Join tournament</button>
      <p className="muted">The private link grants access. A short display code is not a password.</p>
    </section>
    <button className="wide" onClick={demo}>Explore local-only demo</button>
    <p className="footer-note">TPC Scottsdale - Stadium Course<br />Troon North - Monument · Troon North - Pinnacle</p>
  </>;
}
