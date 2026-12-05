import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const auth = {
    currentUser: null as { uid: string } | null,
    authStateReady: vi.fn(async () => undefined),
  }
  const batch = { set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn(async () => undefined) }
  return {
    auth,
    batch,
    initializeApp: vi.fn(() => ({})),
    initializeFirestore: vi.fn(() => ({})),
    persistentLocalCache: vi.fn((options: unknown) => options),
    persistentMultipleTabManager: vi.fn(() => ({ multiTab: true })),
    signInAnonymously: vi.fn(async () => ({ user: { uid: 'anonymous-user' } })),
    setDoc: vi.fn(async () => undefined),
    getDoc: vi.fn(),
    onSnapshot: vi.fn((..._arguments: unknown[]) => vi.fn()),
    serverTimestamp: vi.fn(() => 'server-time'),
  }
})

vi.mock('firebase/app', () => ({ initializeApp: mocks.initializeApp }))
vi.mock('firebase/auth', () => ({
  getAuth: () => mocks.auth,
  signInAnonymously: mocks.signInAnonymously,
}))
vi.mock('firebase/firestore', () => ({
  initializeFirestore: mocks.initializeFirestore,
  persistentLocalCache: mocks.persistentLocalCache,
  persistentMultipleTabManager: mocks.persistentMultipleTabManager,
  doc: (...args: unknown[]) => ({ path: args.filter((arg) => typeof arg === 'string').join('/') }),
  collection: (...args: unknown[]) => ({ path: args.filter((arg) => typeof arg === 'string').join('/') }),
  onSnapshot: mocks.onSnapshot,
  serverTimestamp: mocks.serverTimestamp,
  setDoc: mocks.setDoc,
  getDoc: mocks.getDoc,
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: () => mocks.batch,
  arrayUnion: (uid: string) => ({ arrayUnion: uid }),
  arrayRemove: (uid: string) => ({ arrayRemove: uid }),
}))

const envNames = ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'STORAGE_BUCKET', 'MESSAGING_SENDER_ID', 'APP_ID']

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  mocks.auth.currentUser = null
  for (const name of envNames) vi.stubEnv(`VITE_FIREBASE_${name}`, 'test-config')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Firebase backend', () => {
  it('does not initialize with incomplete configuration and reports unconfigured', async () => {
    vi.stubEnv('VITE_FIREBASE_APP_ID', '')
    const backend = await import('./backend')
    expect(backend.configured).toBe(false)
    expect(() => backend.getBackend()).toThrow(backend.FirebaseNotConfiguredError)
    const listener = vi.fn()
    const unsubscribe = backend.subscribeTournament('tournament', listener)
    expect(listener.mock.calls[0][0].sync.status).toBe('unconfigured')
    expect(mocks.initializeApp).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('deduplicates anonymous sign-in and enables multi-tab persistent cache', async () => {
    const backend = await import('./backend')
    const [first, second] = await Promise.all([backend.ensureAnonymousAuth(), backend.ensureAnonymousAuth()])
    expect(first.uid).toBe('anonymous-user')
    expect(second.uid).toBe(first.uid)
    expect(mocks.signInAnonymously).toHaveBeenCalledTimes(1)
    expect(mocks.initializeApp).toHaveBeenCalledTimes(1)
    expect(mocks.persistentLocalCache).toHaveBeenCalledWith({ tabManager: { multiTab: true } })
  })

  it('keeps an existing anonymous identity and queues edits with a server audit', async () => {
    mocks.auth.currentUser = { uid: 'existing-user' }
    const backend = await import('./backend')
    const data = { roundId: 'round1', playerId: 'player', hole: 1, gross: 4, status: 'played' }
    await backend.saveScore('tournament', 'round1_player_1', data)
    expect(mocks.signInAnonymously).not.toHaveBeenCalled()
    expect(mocks.setDoc).toHaveBeenCalledWith(expect.anything(), {
      data, updatedBy: 'existing-user', updatedAt: 'server-time',
    })
  })

  it('generates full 256-bit bearer tokens and rejects short codes before any read', async () => {
    const backend = await import('./backend')
    const tokens = Array.from({ length: 20 }, () => backend.generateInviteToken())
    expect(tokens.every((token) => /^[a-f0-9]{64}$/.test(token))).toBe(true)
    expect(new Set(tokens).size).toBe(tokens.length)
    await expect(backend.joinTournament('ABC123')).rejects.toThrow('Invalid invitation')
    expect(mocks.getDoc).not.toHaveBeenCalled()
  })

  it('commits invitation proof and only the current UID membership in the same batch', async () => {
    mocks.getDoc.mockResolvedValueOnce({
      exists: () => true, data: () => ({ tournamentId: 'tournament' }),
    }).mockRejectedValueOnce({ code: 'permission-denied' })
    const backend = await import('./backend')
    const token = 'a'.repeat(64)
    await expect(backend.joinTournament(token)).resolves.toBe('tournament')
    expect(mocks.batch.set).toHaveBeenCalledWith(expect.anything(), {
      token, tournamentId: 'tournament', updatedAt: 'server-time',
    })
    expect(mocks.batch.update).toHaveBeenCalledWith(expect.anything(), {
      memberIds: { arrayUnion: 'anonymous-user' },
    })
    expect(mocks.batch.commit).toHaveBeenCalledTimes(1)
  })

  it('reports pending cached scores, then server sync, and offline status', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    const backend = await import('./backend')
    const listener = vi.fn()
    const unsubscribe = backend.subscribeTournament('tournament', listener)
    await vi.waitFor(() => expect(mocks.onSnapshot).toHaveBeenCalledTimes(4))
    const callbacks = mocks.onSnapshot.mock.calls.map((call) => call[2] as (value: unknown) => void)
    const synced = { fromCache: false, hasPendingWrites: false }
    callbacks[0]({ exists: () => true, data: () => ({ creatorId: 'owner', memberIds: ['owner'] }), metadata: synced })
    callbacks[1]({ exists: () => false, metadata: synced })
    callbacks[2]({ docs: [], metadata: synced })
    callbacks[3]({
      docs: [{
        id: 'round1_player_1', data: () => ({
          data: { roundId: 'round1', playerId: 'player', hole: 1, gross: 4, status: 'played' },
          updatedBy: 'anonymous-user', updatedAt: null,
        }),
        metadata: { fromCache: true, hasPendingWrites: true },
      }],
      metadata: { fromCache: true, hasPendingWrites: true },
    })
    expect(listener.mock.lastCall?.[0].sync).toMatchObject({
      status: 'offline', pendingWrites: true, pendingDocuments: 1,
    })
    callbacks[3]({ docs: [], metadata: synced })
    expect(listener.mock.lastCall?.[0].sync.status).toBe('synced')
    vi.stubGlobal('navigator', { onLine: false })
    callbacks[3]({ docs: [], metadata: synced })
    expect(listener.mock.lastCall?.[0].sync.status).toBe('offline')
    const count = listener.mock.calls.length
    unsubscribe()
    callbacks[3]({ docs: [], metadata: synced })
    expect(listener).toHaveBeenCalledTimes(count)
  })
})
