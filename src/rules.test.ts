import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app'
import {
  arrayUnion,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  initializeFirestore,
  serverTimestamp,
  setLogLevel,
  setDoc,
  terminate,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'

// Ordinary unit runs do not start emulators or contact a production project.
const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const token = 'a'.repeat(64)
const otherToken = 'b'.repeat(64)
const projectId = 'demo-bobs-phx-26'
const clients: { app: FirebaseApp; db: Firestore }[] = []
let emulatorUrl: URL
let owner: Firestore
let guest: Firestore
let stranger: Firestore
let unauthenticated: Firestore

async function assertFails(operation: Promise<unknown>) {
  await expect(operation).rejects.toMatchObject({ code: 'permission-denied' })
}

function assertSucceeds<T>(operation: Promise<T>) {
  return operation
}

async function emulatorRequest(path: string, method: string, body?: string) {
  const response = await fetch(new URL(path, emulatorUrl), {
    method, body, headers: { 'Content-Type': 'application/json' },
  })
  if (!response.ok) throw new Error(await response.text())
}

function testClient(uid?: string): Firestore {
  const app = initializeApp({ projectId }, `rules-${uid ?? 'unauthenticated'}`)
  const db = initializeFirestore(app, {})
  connectFirestoreEmulator(db, emulatorUrl.hostname, Number(emulatorUrl.port), uid ? {
    mockUserToken: { sub: uid, user_id: uid },
  } : undefined)
  clients.push({ app, db })
  return db
}

const audit = (uid: string, data: object = { value: 1 }) =>
  ({ data, updatedBy: uid, updatedAt: serverTimestamp() })

const score = (overrides: Record<string, unknown> = {}) => ({
  roundId: 'round1', playerId: 'player', hole: 1, gross: 4, status: 'played', ...overrides,
})

const scoreId = (data: ReturnType<typeof score>) =>
  `${data.roundId}_${data.playerId}_${data.hole}`

function join(db: Firestore, uid: string, invitation = token, id = 'event') {
  const batch = writeBatch(db)
  batch.set(doc(db, 'tournaments', id, 'joins', uid), {
    token: invitation, tournamentId: id, updatedAt: serverTimestamp(),
  })
  batch.update(doc(db, 'tournaments', id), { memberIds: arrayUnion(uid) })
  return batch.commit()
}

describe.skipIf(!enabled)('Firestore authorization (emulator)', () => {
  beforeAll(async () => {
    setLogLevel('silent')
    emulatorUrl = new URL(`http://${process.env.FIRESTORE_EMULATOR_HOST}`)
    if (!['localhost', '127.0.0.1', '[::1]'].includes(emulatorUrl.hostname)) {
      throw new Error('Rules tests only connect to a local emulator.')
    }
    await emulatorRequest(`/emulator/v1/projects/${projectId}:securityRules`, 'PUT', JSON.stringify({
      rules: { files: [{ content: readFileSync('firestore.rules', 'utf8') }] },
    }))
    owner = testClient('owner')
    guest = testClient('guest')
    stranger = testClient('stranger')
    unauthenticated = testClient()
  })

  beforeEach(async () => {
    await emulatorRequest(`/emulator/v1/projects/${projectId}/databases/(default)/documents`, 'DELETE')
    const batch = writeBatch(owner)
    batch.set(doc(owner, 'tournaments', 'event'), {
      creatorId: 'owner', memberIds: ['owner'], createdAt: serverTimestamp(),
    })
    batch.set(doc(owner, 'tournaments', 'event', 'settings', 'main'), audit('owner'))
    await assertSucceeds(batch.commit())
    await setDoc(doc(owner, 'tournaments', 'event', 'players', 'player'), audit('owner', {
      id: 'player', name: 'Player', index: 0,
    }))
    await setDoc(doc(owner, 'invitations', token), {
      tournamentId: 'event', creatorId: 'owner', createdAt: serverTimestamp(),
    })
  })

  afterAll(async () => {
    await Promise.all(clients.map(async ({ app, db }) => {
      await terminate(db)
      await deleteApp(app)
    }))
  })

  it('denies arbitrary tournament gets, collection discovery, and unauthenticated invite reads', async () => {
    await assertFails(getDoc(doc(stranger, 'tournaments', 'event')))
    await assertFails(getDocs(collection(owner, 'tournaments')))
    await assertFails(getDocs(collection(stranger, 'invitations')))
    await assertFails(getDoc(doc(unauthenticated, 'invitations', token)))
    await assertSucceeds(getDoc(doc(stranger, 'invitations', token)))
    await assertFails(getDoc(doc(stranger, 'tournaments', 'event', 'settings', 'main')))
  })

  it('requires a valid invitation and a fresh atomic self proof', async () => {
    await assertFails(updateDoc(doc(guest, 'tournaments', 'event'), { memberIds: arrayUnion('guest') }))
    await assertFails(join(guest, 'guest', otherToken))
    await assertFails(join(guest, 'stranger'))
    await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'joins', 'guest'), {
      token, tournamentId: 'event', updatedAt: serverTimestamp(),
    }))
    await assertSucceeds(join(guest, 'guest'))
    await assertSucceeds(getDoc(doc(guest, 'tournaments', 'event')))
    await assertFails(updateDoc(doc(stranger, 'tournaments', 'event'), { memberIds: arrayUnion('stranger') }))
  })

  it('does not accept a valid invitation for a different tournament or extra appended UIDs', async () => {
    await setDoc(doc(owner, 'tournaments', 'other'), {
      creatorId: 'owner', memberIds: ['owner'], createdAt: serverTimestamp(),
    })
    await assertFails(join(guest, 'guest', token, 'other'))
    await assertFails(updateDoc(doc(owner, 'tournaments', 'event'), { memberIds: ['owner', 'owner'] }))
    const batch = writeBatch(guest)
    batch.set(doc(guest, 'tournaments', 'event', 'joins', 'guest'), {
      token, tournamentId: 'event', updatedAt: serverTimestamp(),
    })
    batch.update(doc(guest, 'tournaments', 'event'), { memberIds: arrayUnion('guest', 'stranger') })
    await assertFails(batch.commit())
  })

  it('lets only the linked player change their own tee choice', async () => {
    await join(guest, 'guest')
    const player = doc(owner, 'tournaments', 'event', 'players', 'player')
    const asGuest = doc(guest, 'tournaments', 'event', 'players', 'player')
    const teeUpdate = (teeId: string) => ({ 'teeIds.round1': teeId, updatedBy: 'guest', updatedAt: serverTimestamp() })
    await assertFails(updateDoc(asGuest, teeUpdate('gold')))
    await assertSucceeds(setDoc(player, { ...audit('owner', { id: 'player', name: 'Player', index: 0 }), memberUid: 'guest' }))
    await assertSucceeds(updateDoc(asGuest, teeUpdate('gold')))
    await assertFails(updateDoc(asGuest, teeUpdate('bad tee!')))
    await assertFails(updateDoc(asGuest, { 'teeIds.round9': 'gold', updatedBy: 'guest', updatedAt: serverTimestamp() }))
    await assertFails(updateDoc(asGuest, { ...teeUpdate('gold'), memberUid: 'stranger' }))
    await assertFails(updateDoc(asGuest, { 'data.name': 'Hacked', updatedBy: 'guest', updatedAt: serverTimestamp() }))
  })

  it('keeps settings and roster organizer-only but allows audited scoring by any member', async () => {
    await join(guest, 'guest')
    await assertSucceeds(setDoc(doc(owner, 'tournaments', 'event', 'players', 'player'), audit('owner')))
    await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'settings', 'main'), audit('guest')))
    await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'players', 'player'), audit('guest')))
    await assertSucceeds(setDoc(doc(guest, 'tournaments', 'event', 'scores', scoreId(score())), audit('guest', score())))
    await assertSucceeds(getDocs(collection(guest, 'tournaments', 'event', 'scores')))
    await assertFails(setDoc(doc(stranger, 'tournaments', 'event', 'scores', scoreId(score())), audit('stranger', score())))
    await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'scores', scoreId(score())), audit('owner', score())))
    await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'scores', scoreId(score())), {
      ...audit('guest', score()), updatedAt: new Date(0),
    }))
    await assertFails(updateDoc(doc(guest, 'tournaments', 'event'), { creatorId: 'guest' }))
    await assertFails(updateDoc(doc(guest, 'tournaments', 'event'), { memberIds: ['guest'] }))
  })

  it('revokes invites and membership, and cannot reuse a stale join proof', async () => {
    await join(guest, 'guest')
    await updateDoc(doc(owner, 'tournaments', 'event'), { memberIds: ['owner'] })
    await assertFails(updateDoc(doc(guest, 'tournaments', 'event'), { memberIds: arrayUnion('guest') }))
    await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'scores', scoreId(score())), audit('guest', score())))
    await deleteDoc(doc(owner, 'invitations', token))
    await assertFails(join(guest, 'guest'))
    await assertFails(join(stranger, 'stranger'))
    await assertFails(setDoc(doc(stranger, 'invitations', otherToken), {
      tournamentId: 'event', creatorId: 'stranger', createdAt: serverTimestamp(),
    }))
  })

  it('allows only self roster requests and organizer acceptance/linking', async () => {
    await join(guest, 'guest')
    await assertSucceeds(setDoc(doc(guest, 'tournaments', 'event', 'rosterRequests', 'guest'), audit('guest')))
    await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'rosterRequests', 'owner'), audit('guest')))
    await assertFails(getDocs(collection(guest, 'tournaments', 'event', 'rosterRequests')))
    await assertSucceeds(getDocs(collection(owner, 'tournaments', 'event', 'rosterRequests')))
    const batch = writeBatch(owner)
    batch.set(doc(owner, 'tournaments', 'event', 'players', 'existing-player'), {
      ...audit('owner'), memberUid: 'guest',
    })
    batch.delete(doc(owner, 'tournaments', 'event', 'rosterRequests', 'guest'))
    await assertSucceeds(batch.commit())
    await assertFails(updateDoc(doc(guest, 'tournaments', 'event', 'players', 'existing-player'), {
      ...audit('guest'), memberUid: 'owner',
    }))
  })

  it('accepts valid score states and numeric boundaries for any approved player', async () => {
    await join(guest, 'guest')
    await setDoc(doc(owner, 'tournaments', 'event', 'players', 'other-player'), audit('owner'))
    const validScores = [
      score({ gross: 1 }),
      score({ roundId: 'round2', hole: 18, gross: 40 }),
      score({ roundId: 'round3', status: 'pickup', gross: null }),
      score({ status: 'unplayed', gross: null }),
      score({ playerId: 'other-player' }),
    ]
    for (const data of validScores) {
      await assertSucceeds(setDoc(doc(guest, 'tournaments', 'event', 'scores', scoreId(data)), audit('guest', data)))
    }
  })

  it('rejects malformed score payloads, nonexistent players, and noncanonical document IDs', async () => {
    await join(guest, 'guest')
    const missingGross = {
      roundId: 'round1', playerId: 'player', hole: 1, status: 'played',
    }
    const invalidScores = [
      score({ unexpected: true }),
      missingGross,
      score({ roundId: 'round4' }),
      score({ roundId: 1 }),
      score({ playerId: 'nonexistent' }),
      score({ playerId: '' }),
      score({ playerId: null }),
      score({ hole: 0 }),
      score({ hole: 19 }),
      score({ hole: 1.5 }),
      score({ hole: '1' }),
      score({ gross: 0 }),
      score({ gross: 41 }),
      score({ gross: 4.5 }),
      score({ gross: '4' }),
      score({ gross: null }),
      score({ status: 'unknown' }),
      score({ status: 'pickup', gross: 4 }),
      score({ status: 'unplayed', gross: 4 }),
    ]
    for (const data of invalidScores) {
      const key = `${data.roundId}_${data.playerId}_${data.hole}`
      await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'scores', key), audit('guest', data)))
    }
    await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'scores', 'arbitrary-id'), audit('guest', score())))
    await assertFails(setDoc(doc(guest, 'tournaments', 'event', 'scores', 'round1_player_01'), audit('guest', score())))
    await assertSucceeds(setDoc(doc(guest, 'tournaments', 'event', 'scores', scoreId(score())), audit('guest', score())))
    await assertFails(updateDoc(doc(guest, 'tournaments', 'event', 'scores', scoreId(score())), {
      ...audit('guest', score({ gross: 41 })),
    }))
  })
})
