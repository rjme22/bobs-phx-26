import { initializeApp, type FirebaseApp } from 'firebase/app'
import {
  getAuth,
  signInAnonymously,
  type Auth,
  type User,
} from 'firebase/auth'
import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  type Firestore,
  type SnapshotMetadata,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore'

const env = import.meta.env
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY?.trim(),
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
  projectId: env.VITE_FIREBASE_PROJECT_ID?.trim(),
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET?.trim(),
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim(),
  appId: env.VITE_FIREBASE_APP_ID?.trim(),
}

export const configured = Object.values(firebaseConfig).every(Boolean)

export class FirebaseNotConfiguredError extends Error {
  constructor() {
    super('Firebase is not configured. Set all six VITE_FIREBASE_* values.')
    this.name = 'FirebaseNotConfiguredError'
  }
}

export interface BackendClient {
  app: FirebaseApp
  auth: Auth
  db: Firestore
}

let client: BackendClient | undefined
let signingIn: Promise<User> | undefined

/** Lazy initialization: an unconfigured app can still offer a local-only demo. */
export function getBackend(): BackendClient {
  if (!configured) throw new FirebaseNotConfiguredError()
  if (!client) {
    const app = initializeApp(firebaseConfig, 'tournament-backend')
    const db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    })
    client = { app, db, auth: getAuth(app) }
  }
  return client
}

/** Firebase persists this anonymous identity locally; do not sign out between visits. */
export function ensureAnonymousAuth(): Promise<User> {
  const { auth } = getBackend()
  if (!signingIn) {
    signingIn = (async () => {
      await auth.authStateReady()
      return auth.currentUser ?? (await signInAnonymously(auth)).user
    })().finally(() => {
      signingIn = undefined
    })
  }
  return signingIn
}

export interface AuditedRecord<T extends object = Record<string, unknown>> {
  id: string
  data: T
  updatedBy: string
  /** Null until an offline serverTimestamp write is acknowledged. */
  updatedAt: Timestamp | null
}

export interface TournamentMetadata {
  creatorId: string
  memberIds: string[]
  createdAt: Timestamp | null
}

export interface PlayerRecord<T extends object = Record<string, unknown>> extends AuditedRecord<T> {
  /** Organizer-controlled identity link; membership authorization never trusts this field. */
  memberUid?: string | null
  /** Per-round tee choice; writable by the organizer or the linked player. */
  teeIds?: Record<string, string>
}

export interface SyncState {
  status: 'connecting' | 'synced' | 'syncing' | 'offline' | 'error' | 'unconfigured'
  online: boolean
  fromCache: boolean
  pendingWrites: boolean
  /** Includes pending edits restored from persistent IndexedDB after a reload. */
  pendingDocuments: number
  error?: Error
}

export interface TournamentSnapshot<
  S extends object = Record<string, unknown>,
  P extends object = Record<string, unknown>,
  C extends object = Record<string, unknown>,
> {
  id: string
  metadata: TournamentMetadata | null
  settings: AuditedRecord<S> | null
  players: PlayerRecord<P>[]
  scores: AuditedRecord<C>[]
  sync: SyncState
}

function safeId(id: string): string {
  if (!id || id.includes('/') || id === '.' || id === '..') {
    throw new Error('A nonempty document ID without slashes is required.')
  }
  return id
}

function tournamentRef(id: string) {
  return doc(getBackend().db, 'tournaments', safeId(id))
}

/**
 * Returns immediately; snapshots include optimistic offline edits and their audits.
 * Unsubscribe on unmount. Collections are scoped to one authorized tournament.
 */
export function subscribeTournament<
  S extends object = Record<string, unknown>,
  P extends object = Record<string, unknown>,
  C extends object = Record<string, unknown>,
>(
  id: string,
  listener: (snapshot: TournamentSnapshot<S, P, C>) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  safeId(id)
  let closed = false
  const subscriptions: Unsubscribe[] = []
  const states = new Map<string, { metadata: SnapshotMetadata; pending: number }>()
  const snapshot: TournamentSnapshot<S, P, C> = {
    id,
    metadata: null,
    settings: null,
    players: [],
    scores: [],
    sync: {
      status: configured ? 'connecting' : 'unconfigured',
      online: typeof navigator === 'undefined' || navigator.onLine,
      fromCache: true,
      pendingWrites: false,
      pendingDocuments: 0,
    },
  }
  const emit = () => {
    if (closed) return
    const values = [...states.values()]
    const fromCache = values.some((value) => value.metadata.fromCache)
    const pendingWrites = values.some((value) => value.metadata.hasPendingWrites)
    const pendingDocuments = values.reduce((sum, value) => sum + value.pending, 0)
    const online = typeof navigator === 'undefined' || navigator.onLine
    const status = snapshot.sync.error ? 'error'
      : !configured ? 'unconfigured'
      : !online ? 'offline'
      : states.size < 4 ? 'connecting'
      : fromCache ? 'offline'
      : pendingWrites ? 'syncing' : 'synced'
    snapshot.sync = { ...snapshot.sync, status, online, fromCache, pendingWrites, pendingDocuments }
    listener({ ...snapshot, sync: { ...snapshot.sync } })
  }
  const fail = (error: Error) => {
    if (closed) return
    snapshot.sync.error = error
    emit()
    onError?.(error)
  }
  const record = <T extends object>(item: { id: string; data: () => unknown }): AuditedRecord<T> =>
    ({ id: item.id, ...(item.data() as Omit<AuditedRecord<T>, 'id'>) })
  const networkChanged = () => emit()
  if (typeof window !== 'undefined') {
    window.addEventListener('online', networkChanged)
    window.addEventListener('offline', networkChanged)
  }
  emit()
  if (configured) {
    void ensureAnonymousAuth().then(() => {
      if (closed) return
      const ref = tournamentRef(id)
      subscriptions.push(onSnapshot(ref, { includeMetadataChanges: true }, (item) => {
        snapshot.metadata = item.exists() ? item.data() as TournamentMetadata : null
        states.set('metadata', { metadata: item.metadata, pending: Number(item.metadata.hasPendingWrites) })
        emit()
      }, fail))
      subscriptions.push(onSnapshot(doc(ref, 'settings', 'main'), { includeMetadataChanges: true }, (item) => {
        snapshot.settings = item.exists() ? record<S>(item) : null
        states.set('settings', { metadata: item.metadata, pending: Number(item.metadata.hasPendingWrites) })
        emit()
      }, fail))
      subscriptions.push(onSnapshot(collection(ref, 'players'), { includeMetadataChanges: true }, (items) => {
        snapshot.players = items.docs.map((item) => record<P>(item))
        states.set('players', { metadata: items.metadata, pending: items.docs.filter((item) => item.metadata.hasPendingWrites).length })
        emit()
      }, fail))
      subscriptions.push(onSnapshot(collection(ref, 'scores'), { includeMetadataChanges: true }, (items) => {
        snapshot.scores = items.docs.map((item) => record<C>(item))
        states.set('scores', { metadata: items.metadata, pending: items.docs.filter((item) => item.metadata.hasPendingWrites).length })
        emit()
      }, fail))
    }).catch(fail)
  }
  return () => {
    closed = true
    subscriptions.forEach((unsubscribe) => unsubscribe())
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', networkChanged)
      window.removeEventListener('offline', networkChanged)
    }
  }
}

function audit(data: object, uid: string) {
  return { data, updatedBy: uid, updatedAt: serverTimestamp() }
}

/** Resolves after server acknowledgement; offline writes remain queued meanwhile. */
export async function createTournament(settings: object): Promise<string> {
  const user = await ensureAnonymousAuth()
  const { db } = getBackend()
  const ref = doc(collection(db, 'tournaments'))
  const batch = writeBatch(db)
  batch.set(ref, { creatorId: user.uid, memberIds: [user.uid], createdAt: serverTimestamp() })
  batch.set(doc(ref, 'settings', 'main'), audit(settings, user.uid))
  await batch.commit()
  return ref.id
}

/** Never replace this token with a six-character convenience code. */
export function generateInviteToken(): string {
  const bytes = new Uint8Array(32)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export interface TournamentInvite {
  token: string
  tournamentId: string
}

/** Optionally atomically revoke a previous token while creating its replacement. */
export async function createInvite(id: string, previousToken?: string): Promise<TournamentInvite> {
  const user = await ensureAnonymousAuth()
  safeId(id)
  const { db } = getBackend()
  const token = generateInviteToken()
  const batch = writeBatch(db)
  batch.set(doc(db, 'invitations', token), {
    tournamentId: id, creatorId: user.uid, createdAt: serverTimestamp(),
  })
  if (previousToken) batch.delete(doc(db, 'invitations', validateToken(previousToken)))
  await batch.commit()
  return { token, tournamentId: id }
}

function validateToken(token: string): string {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid invitation token.')
  return token
}

export async function revokeInvite(token: string): Promise<void> {
  await ensureAnonymousAuth()
  await deleteDoc(doc(getBackend().db, 'invitations', validateToken(token)))
}

/**
 * A nonmember never reads the tournament. arrayUnion and the fresh self proof are
 * committed atomically; rules check the invitation again at commit (revocation-safe).
 */
export async function joinTournament(token: string): Promise<string> {
  validateToken(token)
  const user = await ensureAnonymousAuth()
  const { db } = getBackend()
  const invitation = await getDoc(doc(db, 'invitations', token))
  if (!invitation.exists()) throw new Error('This invitation is invalid or has been revoked.')
  const id = safeId(invitation.data().tournamentId as string)
  const ref = tournamentRef(id)
  // A saved anonymous identity may already have joined. Only authorized gets succeed.
  try {
    const existing = await getDoc(ref)
    if (existing.exists() && (existing.data().memberIds as string[]).includes(user.uid)) return id
  } catch (error) {
    if ((error as { code?: string }).code !== 'permission-denied') throw error
  }
  const batch = writeBatch(db)
  batch.set(doc(ref, 'joins', user.uid), { token, tournamentId: id, updatedAt: serverTimestamp() })
  batch.update(ref, { memberIds: arrayUnion(user.uid) })
  await batch.commit()
  return id
}

/** Settings includes course/team configuration; only the organizer may save it. */
export async function saveSettings(id: string, data: object): Promise<void> {
  const user = await ensureAnonymousAuth()
  await setDoc(doc(tournamentRef(id), 'settings', 'main'), audit(data, user.uid))
}

/** Organizer-controlled roster; an omitted memberUid preserves an existing link. */
export async function savePlayer(id: string, playerId: string, data: object, memberUid?: string | null): Promise<void> {
  const user = await ensureAnonymousAuth()
  const fields = memberUid === undefined
    ? audit(data, user.uid) : { ...audit(data, user.uid), memberUid }
  await setDoc(doc(tournamentRef(id), 'players', safeId(playerId)), fields, {
    mergeFields: Object.keys(fields),
  })
}

/** The organizer or the player linked to this browser chooses the tee for one round. */
export async function savePlayerTee(id: string, playerId: string, roundId: string, teeId: string): Promise<void> {
  const user = await ensureAnonymousAuth()
  if (!/^round[123]$/.test(roundId) || !/^[A-Za-z0-9_-]{1,64}$/.test(teeId)) throw new Error('Invalid round or tee.')
  await updateDoc(doc(tournamentRef(id), 'players', safeId(playerId)), {
    [`teeIds.${roundId}`]: teeId,
    updatedBy: user.uid,
    updatedAt: serverTimestamp(),
  })
}

/** Any member can edit any player's score; each edit has a server-verified audit. */
export async function saveScore(id: string, scoreId: string, data: object): Promise<void> {
  const user = await ensureAnonymousAuth()
  await setDoc(doc(tournamentRef(id), 'scores', safeId(scoreId)), audit(data, user.uid))
}

export async function deletePlayer(id: string, playerId: string): Promise<void> {
  await ensureAnonymousAuth()
  await deleteDoc(doc(tournamentRef(id), 'players', safeId(playerId)))
}

export async function deleteScore(id: string, scoreId: string): Promise<void> {
  await ensureAnonymousAuth()
  await deleteDoc(doc(tournamentRef(id), 'scores', safeId(scoreId)))
}

/** Revocation removes access, not historical scores; the creator cannot remove self. */
export async function removeMember(id: string, uid: string): Promise<void> {
  await ensureAnonymousAuth()
  await updateDoc(tournamentRef(id), { memberIds: arrayRemove(safeId(uid)) })
}

/** A member requests a roster identity; they cannot directly change approved players. */
export async function requestRosterJoin(id: string, data: object): Promise<void> {
  const user = await ensureAnonymousAuth()
  await setDoc(doc(tournamentRef(id), 'rosterRequests', user.uid), audit(data, user.uid))
}

/** Organizer-only live request inbox; call only when metadata.creatorId is your UID. */
export function subscribeRosterRequests<T extends object = Record<string, unknown>>(
  id: string,
  listener: (requests: AuditedRecord<T>[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  safeId(id)
  let closed = false
  let unsubscribe: Unsubscribe | undefined
  void ensureAnonymousAuth().then(() => {
    if (closed) return
    unsubscribe = onSnapshot(collection(tournamentRef(id), 'rosterRequests'), {
      includeMetadataChanges: true,
    }, (items) => {
      if (!closed) listener(items.docs.map((item) => ({
        id: item.id, ...item.data(),
      }) as AuditedRecord<T>))
    }, (error) => { if (!closed) onError?.(error) })
  }).catch((error: Error) => { if (!closed) onError?.(error) })
  return () => { closed = true; unsubscribe?.() }
}

/** Atomically approve/link a player and remove their request; organizer-only. */
export async function acceptRosterRequest(
  id: string, uid: string, playerId: string, data: object,
): Promise<void> {
  const user = await ensureAnonymousAuth()
  const { db } = getBackend()
  const ref = tournamentRef(id)
  const batch = writeBatch(db)
  batch.set(doc(ref, 'players', safeId(playerId)), { ...audit(data, user.uid), memberUid: safeId(uid) })
  batch.delete(doc(ref, 'rosterRequests', safeId(uid)))
  await batch.commit()
}

/** The organizer may dismiss; the requesting member may withdraw their own request. */
export async function dismissRosterRequest(id: string, uid: string): Promise<void> {
  await ensureAnonymousAuth()
  await deleteDoc(doc(tournamentRef(id), 'rosterRequests', safeId(uid)))
}
