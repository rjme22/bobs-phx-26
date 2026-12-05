import { useEffect, useRef, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { configured, ensureAnonymousAuth, subscribeTournament, createTournament, saveSettings, savePlayer, deletePlayer, saveScore,
  createInvite, revokeInvite, joinTournament, requestRosterJoin, subscribeRosterRequests, removeMember, acceptRosterRequest, dismissRosterRequest, savePlayerTee } from './backend';
import type { SyncState, TournamentMetadata, AuditedRecord } from './backend';
import type { Player, Score, ScoreMap, Settings } from './model';
import { initialSettings, scoreKey, validateSettings, roundHasScores, randomId, upgradeCourses } from './model';
import { loadDemo, saveDemo } from './local';
import Landing from './Landing';
import Home from './Home';
import Setup from './Setup';
import Organizer from './Organizer';
import Me from './Me';
import type { JoinRequest } from './Organizer';
import ScoreEntry from './ScoreEntry';
import Leaderboard from './Leaderboard';
import Bets from './Bets';

const savedId = () => localStorage.getItem('bobs-phx-tournament') ?? '';
const validIndex = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= -10 && v <= 54 ? Math.round(v * 10) / 10 : 0;
export default function App() {
  const [trusted, setTrusted] = useState(localStorage.getItem('bobs-phx-trusted') === 'yes');
  const [uid, setUid] = useState('');
  const [id, setId] = useState(savedId);
  const [local, setLocal] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [scores, setScores] = useState<ScoreMap>({});
  const [metadata, setMetadata] = useState<TournamentMetadata | null>(null);
  const [sync, setSync] = useState<SyncState | null>(null);
  const [error, setError] = useState('');
  const [roundIndex, setRoundIndex] = useState(0);
  const [myPlayer, setMyPlayer] = useState('');
  const [requests, setRequests] = useState<AuditedRecord<JoinRequest>[]>([]);
  const [memberRecords, setMemberRecords] = useState<{ id: string; name: string }[]>([]);
  const latest = useRef({ settings, scores });
  latest.current = { settings, scores };
  const location = useLocation();
  const navigate = useNavigate();
  const token = new URLSearchParams(location.search).get('invite') ?? '';
  const organizer = local || metadata?.creatorId === uid;
  const online = useRef(navigator.onLine);
  useEffect(() => {
    const up = () => { online.current = true; };
    const down = () => { online.current = false; };
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  useEffect(() => {
    if (!configured || !trusted) return;
    let disposed = false;
    ensureAnonymousAuth().then(user => { if (!disposed) setUid(user.uid); }).catch(e => { if (!disposed) setError(`Firebase sign-in failed: ${String(e)}`); });
    return () => { disposed = true; };
  }, [trusted]);
  useEffect(() => {
    if (!id || !uid || local || token) return;
    setSettings(null); setScores({}); setMetadata(null); setError('');
    return subscribeTournament<Settings, Player, Score>(id, snapshot => {
      setMetadata(snapshot.metadata); setSync(snapshot.sync);
      if (snapshot.settings) {
        const next = upgradeCourses({ ...snapshot.settings.data, players: snapshot.players.map(p => ({ ...p.data, id: p.id, userId: p.memberUid ?? '', teeIds: p.teeIds ?? {} })) });
        try { validateSettings(next); setSettings(next); } catch (e) { setError(`Invalid tournament settings: ${String(e)}`); }
        setMemberRecords(snapshot.players.filter(p => p.memberUid).map(p => ({ id: p.memberUid!, name: p.data.name })));
      }
      setScores(Object.fromEntries(snapshot.scores.map(record => [record.id, {
        ...record.data, updatedBy: record.updatedBy,
        updatedAt: record.updatedAt?.toMillis() ?? latest.current.scores[record.id]?.updatedAt ?? Date.now(),
      }])));
    }, e => setError(`Shared tournament unavailable: ${e.message}`));
  }, [id, uid, local, token]);
  useEffect(() => {
    if (!id || !uid || !organizer || local || token) { setRequests([]); return; }
    return subscribeRosterRequests<JoinRequest>(id, setRequests, e => setError(`Join requests unavailable: ${e.message}`));
  }, [id, uid, organizer, local, token]);
  useEffect(() => {
    if (!id) return;
    setMyPlayer(localStorage.getItem(`bobs-phx-player-${local ? 'demo' : id}-${local ? 'demo' : uid}`) ?? '');
  }, [id, local, uid]);
  useEffect(() => {
    // Once the organizer links a roster player to this browser, make it the default card.
    if (local || !uid || !settings || settings.players.some(p => p.id === myPlayer)) return;
    const mine = settings.players.find(p => p.userId === uid);
    if (mine) remember(mine.id);
  }, [settings, uid, local, myPlayer]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [location.pathname]);
  const requireOnline = () => {
    if (!online.current) throw new Error('This operation needs an online connection. Score entry can still queue offline.');
  };
  function activate(nextId: string) {
    localStorage.setItem('bobs-phx-tournament', nextId);
    setId(nextId); setLocal(false); setSettings(null); setError('');
  }
  async function create(name: string, handicapIndex: number) {
    requireOnline();
    const nextId = await createTournament(initialSettings());
    const playerId = randomId();
    await savePlayer(nextId, playerId, { name, handicapIndex }, uid);
    localStorage.setItem(`bobs-phx-player-${nextId}-${uid}`, playerId);
    activate(nextId); navigate('/organizer');
  }
  async function join(invite: string, name: string, handicapIndex: number) {
    requireOnline();
    const nextId = await joinTournament(invite);
    // Already-linked members (e.g. reopening the invite) don't need a new roster request.
    await requestRosterJoin(nextId, { name, handicapIndex });
    activate(nextId); navigate('/me', { replace: true });
  }
  async function approve(memberId: string, request: JoinRequest, existingPlayerId?: string) {
    requireOnline();
    const current = latest.current.settings?.players.find(p => p.id === existingPlayerId);
    await acceptRosterRequest(id, memberId, existingPlayerId ?? randomId(),
      current ? { name: current.name, handicapIndex: current.handicapIndex } : { name: request.name.trim().slice(0, 60) || 'Player', handicapIndex: validIndex(request.handicapIndex) });
  }
  async function dismiss(memberId: string) {
    requireOnline();
    await dismissRosterRequest(id, memberId);
  }
  function demo() {
    try {
      const saved = loadDemo();
      saved.settings = upgradeCourses(saved.settings);
      validateSettings(saved.settings);
      setSettings(saved.settings); setScores(saved.scores); setLocal(true); setId('demo'); setMetadata(null); setError(''); navigate('/');
    } catch (e) { setError(`Cannot open local demo: ${String(e)}`); }
  }
  function remember(playerId: string) {
    try { localStorage.setItem(`bobs-phx-player-${local ? 'demo' : id}-${local ? 'demo' : uid}`, playerId); setMyPlayer(playerId); }
    catch (e) { setError(`Player shortcut could not be saved: ${String(e)}`); }
  }
  async function save(next: Settings) {
    validateSettings(next);
    const current = latest.current.settings;
    if (!current) throw new Error('Tournament has not loaded.');
    // Recheck the lock against live scores, not the setup draft's initial snapshot.
    for (const r of next.rounds) {
      const before = current.rounds.find(x => x.id === r.id)!;
      if (roundHasScores(latest.current.scores, r.id) && !r.betsUnlocked &&
        (JSON.stringify(r.bets ?? next.bets) !== JSON.stringify(before.bets ?? current.bets))) {
        throw new Error('Scores were entered while you edited. Unlock this round explicitly before changing its stakes.');
      }
    }
    if (local) {
      saveDemo({ settings: next, scores: latest.current.scores });
      setSettings(next); return;
    }
    requireOnline();
    await Promise.all(next.players.map(p => {
      const { userId, teeIds: _tees, ...data } = p;
      return savePlayer(id, p.id, data, userId || null);
    }));
    await saveSettings(id, { ...next, players: [] });
    await Promise.all(current.players.filter(p => !next.players.some(x => x.id === p.id)).map(p => deletePlayer(id, p.id)));
  }
  async function chooseTee(playerId: string, roundId: string, teeId: string) {
    const current = latest.current.settings;
    if (!current) return;
    const player = current.players.find(p => p.id === playerId);
    if (!player) return;
    if (!local && !organizer && player.userId !== uid) throw new Error('Only the organizer or this golfer can change their tees.');
    const next = { ...current, players: current.players.map(p => p.id === playerId ? { ...p, teeIds: { ...p.teeIds, [roundId]: teeId } } : p) };
    setSettings(next);
    if (local) { saveDemo({ settings: next, scores: latest.current.scores }); return; }
    try { await savePlayerTee(id, playerId, roundId, teeId); }
    catch (e) { setSettings(current); throw e; }
  }
  function write(score: Score) {
    if (!latest.current.settings) return;
    const key = scoreKey(score.roundId, score.playerId, score.hole);
    if (local) {
      try {
        const next = { ...latest.current.scores, [key]: { ...score, updatedBy: 'local-demo' } };
        saveDemo({ settings: latest.current.settings, scores: next }); setScores(next);
      } catch (e) { setError(`Score was NOT saved: ${String(e)}`); }
      return;
    }
    const previous = latest.current.scores[key];
    setScores(s => ({ ...s, [key]: score }));
    const { updatedAt: _time, updatedBy: _user, ...payload } = score;
    void saveScore(id, key, payload).catch(e => {
      setError(`Score ${score.hole} was rejected and is NOT synced: ${String(e)}. Reopen this tournament online before retrying.`);
      setScores(s => {
        if (s[key]?.updatedAt !== score.updatedAt || s[key]?.updatedBy !== score.updatedBy) return s;
        const next = { ...s };
        if (previous) next[key] = previous; else delete next[key];
        return next;
      });
    });
  }
  async function invite() {
    requireOnline();
    const previous = localStorage.getItem(`bobs-phx-invite-${id}`) ?? undefined;
    const created = await createInvite(id, previous);
    localStorage.setItem(`bobs-phx-invite-${id}`, created.token);
    return `${window.location.origin}${import.meta.env.BASE_URL}#/join?invite=${created.token}`;
  }
  async function revoke() {
    requireOnline();
    const active = localStorage.getItem(`bobs-phx-invite-${id}`);
    if (!active) throw new Error('No invite token remembered in this browser. Revoke a known token in Firebase Console if this browser lost it.');
    await revokeInvite(active); localStorage.removeItem(`bobs-phx-invite-${id}`);
  }
  function leave() {
    if (!local && sync?.pendingWrites && !confirm('There are unsynced scores. Switching away will hide them, but Firestore retains its queue. Continue?')) return;
    localStorage.removeItem('bobs-phx-tournament');
    setLocal(false); setId(''); setSettings(null); setScores({}); setMetadata(null); setSync(null); setError(''); navigate('/', { replace: true });
  }
  const members = [...new Map([
    ...(metadata?.memberIds ?? []).map(memberId => ({ id: memberId, name: memberRecords.find(m => m.id === memberId)?.name ?? requests.find(r => r.id === memberId)?.data.name ?? (memberId === uid ? 'This browser' : 'Anonymous member') })),
    ...memberRecords,
  ].map(m => [m.id, m])).values()];
  const ready = !!settings && !token;
  const meProps = settings ? { settings, scores, uid: local ? 'local-demo' : uid, myPlayer, remember, local, organizer, setRound: setRoundIndex, leave, chooseTee,
    pending: !local && !settings.players.some(p => p.userId === uid) } : null!;
  return <div className="app">
    <header className="topbar"><div><div className="brand">Scottsdale golf club</div><h1>{settings?.name ?? 'Bobs PHX 26'}</h1></div><div className="sync" role="status"><span className="sync-dot" />{local ? 'Local demo · not shared' : !configured ? 'Firebase not configured' : !trusted ? 'Device consent needed' : sync?.status === 'synced' ? 'Synced' : sync?.status === 'syncing' ? `Syncing · ${sync.pendingDocuments} pending` : sync?.status === 'offline' ? `Offline · ${sync.pendingWrites ? 'writes queued' : 'cached data'}` : sync?.status === 'error' ? 'Sync error' : 'Connecting…'}</div></header>
    <main className="content">
      {error && ready && <div className="notice error" role="alert">{error}<button className="wide" onClick={() => setError('')}>Dismiss message</button></div>}
      {!ready && (!id || token || local || !uid || !configured || error) && <Landing configured={configured} trusted={trusted} trust={() => { localStorage.setItem('bobs-phx-trusted', 'yes'); setTrusted(true); }} uid={uid} error={error} create={create} join={join} demo={demo} inviteToken={token} />}
      {!ready && id && !token && uid && configured && !error && !local && <div className="loading">Loading your tournament…<button className="wide" onClick={leave}>Return to clubhouse</button></div>}
      {ready && <>
        <Routes>
          <Route path="/" element={<Home settings={settings} scores={scores} setRound={setRoundIndex} local={local} organizer={organizer} />} />
          <Route path="/setup" element={organizer ? <Setup settings={settings} scores={scores} save={save} local={local} chooseTee={chooseTee} /> : <Me {...meProps} />} />
          <Route path="/organizer" element={organizer ? <Organizer settings={settings} scores={scores} save={save} local={local} uid={local ? 'local-demo' : uid} myPlayer={myPlayer} remember={remember}
            invite={invite} revokeInvite={revoke} members={members} requests={requests} approve={approve} dismiss={dismiss} leave={leave}
            removeMember={async memberId => { requireOnline(); await removeMember(id, memberId); }} /> : <Me {...meProps} />} />
          <Route path="/me" element={<Me {...meProps} />} />
          <Route path="/score" element={<ScoreEntry settings={settings} scores={scores} roundIndex={roundIndex} setRound={setRoundIndex} myPlayer={myPlayer} uid={local ? 'local-demo' : uid} write={write} goSetup={() => navigate(organizer ? '/organizer' : '/me')} organizer={organizer} />} />
          <Route path="/leaders" element={<Leaderboard settings={settings} scores={scores} roundIndex={roundIndex} setRound={setRoundIndex} />} />
          <Route path="/bets" element={<Bets settings={settings} scores={scores} roundIndex={roundIndex} setRound={setRoundIndex} />} />
          <Route path="/settle" element={<Bets settings={settings} scores={scores} roundIndex={roundIndex} setRound={setRoundIndex} settlement />} />
          <Route path="*" element={<Home settings={settings} scores={scores} setRound={setRoundIndex} local={local} organizer={organizer} />} />
        </Routes>
        <nav className="tabs" aria-label="Main navigation">{[
          ['/', '⌂', 'Trip'], ['/score', '＋', 'Score'], ['/leaders', '≡', 'Leaders'], ['/bets', '$', 'Bets'], ['/settle', '⇄', 'Settle'],
          organizer ? ['/organizer', '★', 'Organizer'] : ['/me', '☺', 'Me'],
        ].map(([to, icon, label]) => <NavLink key={to} to={to} end className={({ isActive }) => isActive || (to === '/organizer' && location.pathname === '/setup') ? 'active' : ''}>
          <span className="tab-icon" aria-hidden>{icon}</span>{label}{to === '/organizer' && requests.length > 0 && <span className="badge" aria-label={`${requests.length} join requests`}>{requests.length}</span>}
        </NavLink>)}</nav>
      </>}
    </main>
  </div>;
}
