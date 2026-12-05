import { describe, expect, it } from 'vitest';
import {
  centsToDollars, DEFAULT_INDIVIDUAL_STAKES, DEFAULT_TEAM_STAKES, dollarsToCents, minimizeTransfers,
  scoreRound, settleBets, splitCents,
} from '../index';
import type { BetConfig, LedgerEntry, Settlement, Stakes, Transfer } from '../index';
import { testRound } from './fixtures';

const OFF: Stakes = { front: 0, back: 0, '18': 0 };
const individual = (stakes: Partial<Stakes>, carryover = false): BetConfig => ({
  team: OFF, individual: { ...OFF, ...stakes }, carryover,
});
const team = (stakes: Partial<Stakes>, carryover = false): BetConfig => ({
  individual: OFF, team: { ...OFF, ...stakes }, carryover,
});

function transferLedger(ids: string[], transfers: readonly Transfer[]): LedgerEntry[] {
  const balances = new Map(ids.map(id => [id, 0]));
  for (const transfer of transfers) {
    expect(Number.isSafeInteger(transfer.cents)).toBe(true);
    expect(transfer.cents).toBeGreaterThan(0);
    expect(transfer.fromPlayerId).not.toBe(transfer.toPlayerId);
    balances.set(transfer.fromPlayerId, balances.get(transfer.fromPlayerId)! - transfer.cents);
    balances.set(transfer.toPlayerId, balances.get(transfer.toPlayerId)! + transfer.cents);
  }
  return [...balances].map(([playerId, netCents]) => ({ playerId, netCents }));
}

function expectBalanced(result: Settlement): void {
  const ids = result.ledger.map(entry => entry.playerId);
  expect(result.ledger.reduce((sum, entry) => sum + entry.netCents, 0)).toBe(0);
  expect(transferLedger(ids, result.pairings)).toEqual(result.ledger);
  expect(transferLedger(ids, result.transfers)).toEqual(result.ledger);
  for (const transfer of result.transfers) {
    expect(result.ledger.find(entry => entry.playerId === transfer.fromPlayerId)!.netCents).toBeLessThan(0);
    expect(result.ledger.find(entry => entry.playerId === transfer.toPlayerId)!.netCents).toBeGreaterThan(0);
  }
}

describe('individual bets', () => {
  it('uses lower actual net stroke-play totals when requested while teams still use net Stableford', () => {
    const input = testRound([{ id: 'a', front: 3, back: 4 }, { id: 'b', front: 4 }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['b'] },
    ]);
    input.scores.a[8] = { status: 'played', gross: 10 };
    input.scores.a[9] = { status: 'played', gross: 10 };
    const scored = scoreRound(input);
    expect(scored.players[0].totals.front).toMatchObject({ netStableford: 21, netStrokePlay: 41 });
    expect(scored.players[1].totals.front).toMatchObject({ netStableford: 18, netStrokePlay: 36 });
    const config = { team: { ...OFF, front: 100 }, individual: { ...OFF, front: 25 } };
    const stableford = settleBets(scored, config);
    expect(stableford.pairings.map(payment => payment.toPlayerId)).toEqual(['a', 'a']);
    const strokePlay = settleBets(scored, { ...config, individualMetric: 'netStrokePlay' });
    expect(strokePlay.pairings).toEqual([
      { kind: 'team', segment: 'front', fromPlayerId: 'b', toPlayerId: 'a', cents: 100 },
      { kind: 'individual', segment: 'front', fromPlayerId: 'a', toPlayerId: 'b', cents: 25 },
    ]);
    expect(strokePlay.ledger.map(entry => entry.netCents)).toEqual([75, -75]);
    expectBalanced(strokePlay);
    expect(() => settleBets(scored, { ...config, individualMetric: 'invalid' as 'netStrokePlay' })).toThrow();
  });

  it('applies the chosen individual metric consistently in provisional projections and finalized carry settlement', () => {
    const input = testRound([{ id: 'a', front: 3, back: 4 }, { id: 'b', front: 4 }]);
    input.scores.a[8] = { status: 'played', gross: 10 };
    input.scores.a[9] = { status: 'played', gross: 10 };
    delete input.scores.a[18];
    delete input.scores.b[18];
    const carry = [{ kind: 'individual' as const, segment: '18' as const, stakeCents: 100 }];
    const config = { ...individual({ '18': 25 }, true), includeProjections: true };
    const stableford = settleBets(scoreRound(input), config, carry);
    expect(stableford.projections!.pairings[0].toPlayerId).toBe('a');
    const strokePlay = settleBets(scoreRound(input), { ...config, individualMetric: 'netStrokePlay' }, carry);
    expect(strokePlay.projections!.pairings).toEqual([
      { kind: 'individual', segment: '18', fromPlayerId: 'a', toPlayerId: 'b', cents: 125 },
    ]);
    expect(strokePlay.pairings).toEqual([]);
    expect(strokePlay.carryovers).toEqual([
      { kind: 'individual', segment: '18', stakeCents: 100, sourceSegments: ['18'] },
    ]);
    input.scores.a[18] = { status: 'played', gross: 4 };
    input.scores.b[18] = { status: 'played', gross: 4 };
    const finalized = settleBets(scoreRound(input), { ...config, individualMetric: 'netStrokePlay' }, carry);
    expect(finalized.pairings).toEqual(strokePlay.projections!.pairings);
    expect(finalized.projections!.pairings).toEqual(finalized.pairings);
    expect(finalized.carryovers).toEqual([]);
    expectBalanced(finalized);
  });

  it('uses default stakes in cents, separates F9/B9/18, and cancels opposite side wins', () => {
    expect(DEFAULT_TEAM_STAKES).toEqual({ front: 5000, back: 5000, '18': 10000 });
    expect(DEFAULT_INDIVIDUAL_STAKES).toEqual({ front: 2500, back: 2500, '18': 5000 });
    const round = scoreRound(testRound([{ id: 'a', front: 3, back: 5 }, { id: 'b', front: 5, back: 3 }]));
    const result = settleBets(round, { team: OFF });
    expect(result.pairings).toEqual([
      { kind: 'individual', segment: 'front', fromPlayerId: 'b', toPlayerId: 'a', cents: 2500 },
      { kind: 'individual', segment: 'back', fromPlayerId: 'a', toPlayerId: 'b', cents: 2500 },
    ]);
    expect(result.segments.find(segment => segment.kind === 'individual' && segment.segment === '18')!.status).toBe('all-tied');
    expect(result.transfers).toEqual([]);
    expect(result.carryovers).toEqual([]);
    expectBalanced(result);
  });

  it('each loser pays a single stake, equally divided among tied winners with exact remainders', () => {
    const round = scoreRound(testRound([
      { id: 'z', front: 3 }, { id: 'a', front: 3 }, { id: 'b', front: 4 }, { id: 'c', front: 5 },
    ]));
    const result = settleBets(round, individual({ front: 101 }));
    expect(result.pairings).toEqual([
      { kind: 'individual', segment: 'front', fromPlayerId: 'b', toPlayerId: 'a', cents: 51 },
      { kind: 'individual', segment: 'front', fromPlayerId: 'b', toPlayerId: 'z', cents: 50 },
      { kind: 'individual', segment: 'front', fromPlayerId: 'c', toPlayerId: 'a', cents: 51 },
      { kind: 'individual', segment: 'front', fromPlayerId: 'c', toPlayerId: 'z', cents: 50 },
    ]);
    expect(result.ledger).toEqual([
      { playerId: 'a', netCents: 102 }, { playerId: 'b', netCents: -101 },
      { playerId: 'c', netCents: -101 }, { playerId: 'z', netCents: 100 },
    ]);
    expect(result.transfers).toHaveLength(3);
    expectBalanced(result);
  });

  it('drops zero-cent shares without losing cents when winners outnumber cents', () => {
    const round = scoreRound(testRound([{ id: 'a', front: 3 }, { id: 'b', front: 3 }, { id: 'c', front: 3 }, { id: 'd', front: 4 }]));
    const result = settleBets(round, individual({ front: 1 }));
    expect(result.pairings).toEqual([
      { kind: 'individual', segment: 'front', fromPlayerId: 'd', toPlayerId: 'a', cents: 1 },
    ]);
    expectBalanced(result);
  });
});

describe('team player-pair bets', () => {
  it('every losing player pays every winning player, including uneven rosters', () => {
    const round = scoreRound(testRound([
      { id: 'a', front: 3 }, { id: 'b', front: 3 },
      { id: 'c', front: 5 }, { id: 'd', front: 5 }, { id: 'e', front: 5 },
    ], [
      { id: 'winner', name: 'Winner', playerIds: ['b', 'a'] },
      { id: 'loser', name: 'Loser', playerIds: ['e', 'd', 'c'] },
    ]));
    const result = settleBets(round, team({ front: 100 }));
    expect(result.pairings.map(payment => [payment.fromPlayerId, payment.toPlayerId, payment.cents])).toEqual([
      ['c', 'a', 100], ['c', 'b', 100], ['d', 'a', 100], ['d', 'b', 100], ['e', 'a', 100], ['e', 'b', 100],
    ]);
    expect(result.ledger.map(entry => entry.netCents)).toEqual([300, 300, -200, -200, -200]);
    expectBalanced(result);
  });

  it('all nonwinning teams pay the winning team, with no payments between losers', () => {
    const round = scoreRound(testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }, { id: 'c', front: 5 }], [
      { id: 'x', name: 'X', playerIds: ['a'] },
      { id: 'y', name: 'Y', playerIds: ['b'] },
      { id: 'z', name: 'Z', playerIds: ['c'] },
    ]));
    const result = settleBets(round, team({ front: 5000 }));
    expect(result.pairings.map(payment => [payment.fromPlayerId, payment.toPlayerId])).toEqual([['b', 'a'], ['c', 'a']]);
    expect(result.ledger.map(entry => entry.netCents)).toEqual([10000, -5000, -5000]);
    expectBalanced(result);
  });

  it('splits per-winner unit stake among tied winning teams, never between winning teammates', () => {
    const round = scoreRound(testRound([
      { id: 'a', front: 4 }, { id: 'b', front: 4 }, { id: 'c', front: 2 }, { id: 'd', front: 5 },
    ], [
      { id: 'x', name: 'Two winners', playerIds: ['b', 'a'] },
      { id: 'y', name: 'One winner', playerIds: ['c'] },
      { id: 'z', name: 'Loser', playerIds: ['d'] },
    ]));
    expect(round.teams[0].totals.front.netStableford).toBe(round.teams[1].totals.front.netStableford);
    const result = settleBets(round, team({ front: 101 }));
    expect(result.pairings.map(payment => [payment.fromPlayerId, payment.toPlayerId, payment.cents])).toEqual([
      ['d', 'a', 51], ['d', 'b', 51], ['d', 'c', 50],
    ]);
    expect(result.ledger.map(entry => entry.netCents)).toEqual([51, 51, 50, -152]);
    expectBalanced(result);
  });

  it('settles NET sum or average consistently with the round team aggregation choice', () => {
    const input = testRound([{ id: 'a', front: 4 }, { id: 'b', front: 4 }, { id: 'c', front: 3 }], [
      { id: 'x', name: 'X', playerIds: ['a', 'b'] }, { id: 'y', name: 'Y', playerIds: ['c'] },
    ]);
    expect(settleBets(scoreRound(input), team({ front: 10 })).segments[0].winnerIds).toEqual(['x']);
    input.teamAggregation = 'average';
    expect(settleBets(scoreRound(input), team({ front: 10 })).segments[0].winnerIds).toEqual(['y']);
  });

  it('settles both bet kinds independently and nets the combined ledger', () => {
    const round = scoreRound(testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }, { id: 'c', front: 5 }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['b', 'c'] },
    ]));
    const result = settleBets(round, { team: { ...OFF, front: 100 }, individual: { ...OFF, front: 25 } });
    // Sum ties 18 + 9 with 27, whereas averaging makes X the winner.
    expect(result.segments[0].status).toBe('all-tied');
    expect(result.ledger.map(entry => entry.netCents)).toEqual([50, -25, -25]);
    const averageInput = testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }, { id: 'c', front: 5 }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['b', 'c'] },
    ]);
    averageInput.teamAggregation = 'average';
    const combined = settleBets(scoreRound(averageInput), { team: { ...OFF, front: 100 }, individual: { ...OFF, front: 25 } });
    expect(combined.ledger.map(entry => entry.netCents)).toEqual([250, -125, -125]);
    expect(combined.pairings).toHaveLength(4);
    expect(combined.transfers).toHaveLength(2);
    expectBalanced(combined);
  });
});

describe('disabled stakes and explicit carryover', () => {
  it('disables zero stakes and rejects fractional, negative, or unsafe cents', () => {
    const round = scoreRound(testRound([{ id: 'a', front: 3 }, { id: 'b', front: 5 }]));
    const disabled = settleBets(round, { team: OFF, individual: OFF, carryover: true });
    expect(disabled.segments.every(segment => segment.status === 'disabled')).toBe(true);
    expect(disabled.pairings).toEqual([]);
    expect(disabled.transfers).toEqual([]);
    expect(disabled.carryovers).toEqual([]);
    expect(() => settleBets(round, individual({ front: 0.5 }))).toThrow();
    expect(() => settleBets(round, individual({ front: -1 }))).toThrow();
    expect(() => settleBets(round, individual({ front: Number.MAX_SAFE_INTEGER + 1 }))).toThrow();
  });

  it('all missing players and teams stay provisional without inventing tie carryover', () => {
    const round = scoreRound(testRound([{ id: 'a', missing: true }, { id: 'b', missing: true }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['b'] },
    ]));
    const result = settleBets(round);
    expect(result.segments.every(segment => segment.status === 'provisional' && !segment.finalized)).toBe(true);
    expect(result.carryovers).toEqual([]);
    expect(result.pairings).toEqual([]);
    expectBalanced(result);
  });

  it('defers a tied Front only to next-round Front, never Back or 18', () => {
    const round = scoreRound(testRound([{ id: 'a', front: 4, back: 3 }, { id: 'b', front: 4, back: 4 }]));
    const result = settleBets(round, individual({ front: 50, back: 50, '18': 100 }, true));
    const individualSegments = result.segments.filter(segment => segment.kind === 'individual');
    expect(individualSegments.map(segment => [segment.status, segment.effectiveStakeCents, segment.carriedOutCents])).toEqual([
      ['all-tied', 50, 50], ['settled', 50, 0], ['settled', 100, 0],
    ]);
    expect(individualSegments[0]).toMatchObject({ finalized: true, unresolved: true });
    expect(result.pairings.map(payment => [payment.segment, payment.cents])).toEqual([['back', 50], ['18', 100]]);
    expect(result.ledger.map(entry => entry.netCents)).toEqual([150, -150]);
    expect(result.carryovers).toEqual([
      { kind: 'individual', segment: 'front', stakeCents: 50, sourceSegments: ['front'] },
    ]);
    expectBalanced(result);
  });

  it('exposes independently accumulated team/individual pending stakes for the next round', () => {
    const tied = scoreRound(testRound([{ id: 'a', front: 4 }, { id: 'b', front: 4 }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['b'] },
    ]));
    const result = settleBets(tied, { carryover: true });
    expect(result.carryovers).toEqual([
      { kind: 'team', segment: 'front', stakeCents: 5000, sourceSegments: ['front'] },
      { kind: 'team', segment: 'back', stakeCents: 5000, sourceSegments: ['back'] },
      { kind: 'team', segment: '18', stakeCents: 10000, sourceSegments: ['18'] },
      { kind: 'individual', segment: 'front', stakeCents: 2500, sourceSegments: ['front'] },
      { kind: 'individual', segment: 'back', stakeCents: 2500, sourceSegments: ['back'] },
      { kind: 'individual', segment: '18', stakeCents: 5000, sourceSegments: ['18'] },
    ]);
    expect(result.ledger.map(entry => entry.netCents)).toEqual([0, 0]);
    const next = scoreRound(testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['b'] },
    ]));
    const paid = settleBets(next, { team: { ...OFF, front: 5000 }, individual: { ...OFF, front: 2500 }, carryover: true }, result.carryovers);
    expect(paid.pairings.map(payment => payment.cents)).toEqual([10000, 5000]);
    expect(paid.carryovers).toEqual(result.carryovers.filter(carry => carry.segment !== 'front'));
    expectBalanced(paid);
    expect(() => settleBets(next, {}, result.carryovers)).toThrow();
  });

  it('preserves disabled Front carry without letting enabled Back consume it', () => {
    const round = scoreRound(testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }]));
    const pending = [{ kind: 'individual' as const, segment: 'front' as const, stakeCents: 100, sourceSegments: ['front' as const] }];
    const result = settleBets(round, individual({ back: 50 }, true), pending);
    expect(result.pairings.map(payment => [payment.segment, payment.cents])).toEqual([['back', 50]]);
    expect(result.carryovers).toEqual(pending);
    expect(result.segments.filter(segment => segment.kind === 'individual')[0]).toMatchObject({
      status: 'disabled', effectiveStakeCents: 0, carriedInCents: 100, carriedOutCents: 100,
    });
    const stillPending = settleBets(round, individual({}, true), pending);
    expect(stillPending.carryovers).toEqual(pending);
    expect(pending[0].stakeCents).toBe(100);
  });

  it('does not invent carryover with fewer than two entrants and preserves prior pending stakes', () => {
    const round = scoreRound(testRound([{ id: 'a' }]));
    const result = settleBets(round, individual({ front: 50, back: 50, '18': 100 }, true), [
      { kind: 'individual', segment: 'front', stakeCents: 100, sourceSegments: ['front'] },
    ]);
    expect(result.segments.filter(segment => segment.kind === 'individual').every(segment => segment.status === 'insufficient-entrants')).toBe(true);
    expect(result.carryovers[0].stakeCents).toBe(100);
    expect(result.pairings).toEqual([]);
  });

  it('accumulates repeated finalized same-segment ties across rounds and resolves only that segment', () => {
    const tied = scoreRound(testRound([{ id: 'a' }, { id: 'b' }]));
    const first = settleBets(tied, individual({ front: 50 }, true));
    const second = settleBets(tied, individual({ front: 50 }, true), first.carryovers);
    expect(second.carryovers).toEqual([
      { kind: 'individual', segment: 'front', stakeCents: 100, sourceSegments: ['front', 'front'] },
    ]);
    expect(second.pairings).toEqual([]);
    const next = scoreRound(testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }]));
    const paid = settleBets(next, individual({ front: 50, back: 50 }, true), second.carryovers);
    expect(paid.pairings.map(payment => [payment.segment, payment.cents])).toEqual([['front', 150], ['back', 50]]);
    expect(paid.carryovers).toEqual([]);
    expectBalanced(paid);
  });

  it('keeps missing/partial scores provisional, preserving prior carry until every entrant finishes', () => {
    const input = testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['b'] },
    ]);
    delete input.scores.b[9];
    const carry = [{ kind: 'individual' as const, segment: 'front' as const, stakeCents: 100, sourceSegments: ['front' as const] }];
    const config = { team: { ...OFF, front: 50 }, individual: { ...OFF, front: 50 }, carryover: true };
    const partial = settleBets(scoreRound(input), config, carry);
    expect(partial.segments.filter(segment => segment.segment === 'front').every(segment => segment.status === 'provisional')).toBe(true);
    expect(partial.segments.find(segment => segment.kind === 'individual' && segment.segment === 'front')).toMatchObject({
      effectiveStakeCents: 50, carriedInCents: 100, carriedOutCents: 100, finalized: false, unresolved: false,
    });
    expect(partial.pairings).toEqual([]);
    expect(partial.carryovers).toEqual(carry);
    input.scores.b[9] = { status: 'played', gross: 4 };
    const final = settleBets(scoreRound(input), config, carry);
    expect(final.pairings.map(payment => payment.cents)).toEqual([50, 150]);
    expect(final.carryovers).toEqual([]);
    expectBalanced(final);
  });

  it('finalizes Front while Back/18 remain provisional and counts completed pickups', () => {
    const input = testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }]);
    input.scores.b[9] = { status: 'pickup' };
    input.scores.b[18] = { status: 'unplayed' };
    const result = settleBets(scoreRound(input), individual({ front: 50, back: 50, '18': 100 }, true));
    expect(result.segments.filter(segment => segment.kind === 'individual').map(segment => segment.status)).toEqual([
      'settled', 'provisional', 'provisional',
    ]);
    expect(result.pairings.map(payment => payment.segment)).toEqual(['front']);
    expect(result.carryovers).toEqual([]);
  });

  it('team readiness ignores unteamed players but blocks unknown course scoring data', () => {
    const input = testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }, { id: 'c', missing: true }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['b'] },
    ]);
    const config = { team: { ...OFF, front: 50 }, individual: { ...OFF, front: 25 }, carryover: true };
    const result = settleBets(scoreRound(input), config);
    expect(result.segments[0].status).toBe('settled');
    expect(result.segments.find(segment => segment.kind === 'individual' && segment.segment === 'front')!.status).toBe('provisional');
    input.course.holes[0].par = null;
    const unknown = settleBets(scoreRound(input), config);
    expect(unknown.segments[0].status).toBe('provisional');
    expect(unknown.pairings).toEqual([]);
    expect(unknown.carryovers).toEqual([]);
  });

  it('accepts dollars or integer cents explicitly and always returns per-pairing integer cents', () => {
    expect(dollarsToCents('12.50')).toBe(1250);
    expect(dollarsToCents(0.29)).toBe(29);
    expect(centsToDollars(1250)).toBe(12.5);
    expect(() => dollarsToCents(1.001)).toThrow();
    expect(() => dollarsToCents(-1)).toThrow();
    const round = scoreRound(testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }]));
    const dollars = settleBets(round, { ...individual({ front: 1.25 }, true), currency: 'dollars' }, [
      { kind: 'individual', segment: 'front', stakeDollars: '2.50' },
    ]);
    const centInputs = settleBets(round, individual({ front: 125 }, true), [
      { kind: 'individual', segment: 'front', stakeCents: 250 },
    ]);
    expect(dollars).toEqual(centInputs);
    expect(dollars.pairings).toEqual([
      { kind: 'individual', segment: 'front', fromPlayerId: 'b', toPlayerId: 'a', cents: 375 },
    ]);
    expectBalanced(dollars);
    expect(() => settleBets(round, individual({ front: 125 }, true), [
      { kind: 'individual', segment: 'front', stakeCents: 250, sourceSegments: ['back'] },
    ])).toThrow();
  });

  it('optionally projects live pairings including hypothetical carry without actual payments or carry consumption', () => {
    const input = testRound([{ id: 'a', front: 3 }, { id: 'b', front: 4 }]);
    delete input.scores.b[9];
    const carry = [{ kind: 'individual' as const, segment: 'front' as const, stakeCents: 100, sourceSegments: ['front' as const] }];
    const config = { ...individual({ front: 50 }, true), includeProjections: true };
    const projected = settleBets(scoreRound(input), config, carry);
    expect(projected.pairings).toEqual([]);
    expect(projected.transfers).toEqual([]);
    expect(projected.carryovers).toEqual(carry);
    expect(projected.segments.find(segment => segment.kind === 'individual' && segment.segment === 'front')).toMatchObject({
      status: 'provisional', effectiveStakeCents: 50, projectedEffectiveStakeCents: 150,
      carriedInCents: 100, carriedOutCents: 100,
    });
    expect(projected.projections!.pairings).toEqual([
      { kind: 'individual', segment: 'front', fromPlayerId: 'b', toPlayerId: 'a', cents: 150 },
    ]);
    expect(projected.projections!.ledger).toEqual([
      { playerId: 'a', netCents: 150 }, { playerId: 'b', netCents: -150 },
    ]);
    expect(transferLedger(['a', 'b'], projected.projections!.transfers)).toEqual(projected.projections!.ledger);
    expect(settleBets(scoreRound(input), individual({ front: 50 }, true), carry).projections).toBeUndefined();
    input.scores.b[9] = { status: 'played', gross: 4 };
    const completed = settleBets(scoreRound(input), config, carry);
    expect(completed.projections!.pairings).toEqual(completed.pairings);
    expect(completed.projections!.ledger).toEqual(completed.ledger);
    expect(completed.carryovers).toEqual([]);
  });

  it('combines finalized and provisional team/individual pairings only in the separately labeled projection', () => {
    const input = testRound([{ id: 'a', front: 3, back: 3 }, { id: 'b', front: 4, back: 4 }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['b'] },
    ]);
    delete input.scores.b[18];
    const result = settleBets(scoreRound(input), {
      team: { ...OFF, front: 100, back: 100 },
      individual: { ...OFF, front: 25, back: 25 },
      includeProjections: true,
    });
    expect(result.pairings).toHaveLength(2);
    expect(result.pairings.every(payment => payment.segment === 'front')).toBe(true);
    expect(result.projections!.pairings).toHaveLength(4);
    expect(result.ledger.map(entry => entry.netCents)).toEqual([125, -125]);
    expect(result.projections!.ledger.map(entry => entry.netCents)).toEqual([250, -250]);
    expect(result.carryovers).toEqual([]);
    expectBalanced(result);
    expect(transferLedger(['a', 'b'], result.projections!.pairings)).toEqual(result.projections!.ledger);
  });

  it('does not create payments or new carry for currently all-tied provisional projections', () => {
    const result = settleBets(scoreRound(testRound([{ id: 'a', missing: true }, { id: 'b', missing: true }])), {
      ...individual({ front: 50 }, true), includeProjections: true,
    });
    expect(result.segments.find(segment => segment.kind === 'individual' && segment.segment === 'front')!.status).toBe('provisional');
    expect(result.projections!.pairings).toEqual([]);
    expect(result.projections!.transfers).toEqual([]);
    expect(result.carryovers).toEqual([]);
  });
});

describe('exact ledger minimization', () => {
  it('finds a global minimum instead of greedy payer/receiver order', () => {
    const ledger = [
      { playerId: 'a', netCents: -800 }, { playerId: 'b', netCents: -500 }, { playerId: 'c', netCents: -300 },
      { playerId: 'd', netCents: 300 }, { playerId: 'e', netCents: 500 }, { playerId: 'f', netCents: 800 },
    ];
    const transfers = minimizeTransfers(ledger);
    expect(transfers).toEqual([
      { fromPlayerId: 'a', toPlayerId: 'f', cents: 800 },
      { fromPlayerId: 'b', toPlayerId: 'e', cents: 500 },
      { fromPlayerId: 'c', toPlayerId: 'd', cents: 300 },
    ]);
    expect(transferLedger(ledger.map(entry => entry.playerId), transfers)).toEqual(ledger);
    expect(minimizeTransfers([...ledger].reverse())).toEqual(transfers);
  });

  it('matches an exhaustive zero-sum partition oracle across varied small ledgers', () => {
    // n - maximum disjoint zero-sum groups is the optimum transfer count.
    const oracle = (values: number[]): number => {
      const sums = Array.from({ length: 1 << values.length }, (_, mask) =>
        values.reduce((sum, value, index) => sum + ((mask & (1 << index)) ? value : 0), 0));
      const memo = new Map<number, number>();
      const groups = (mask: number): number => {
        if (mask === 0) return 0;
        if (memo.has(mask)) return memo.get(mask)!;
        const first = mask & -mask;
        let best = 0;
        for (let subset = mask; subset; subset = (subset - 1) & mask) {
          if ((subset & first) && sums[subset] === 0) best = Math.max(best, 1 + groups(mask ^ subset));
        }
        memo.set(mask, best);
        return best;
      };
      return values.length - groups((1 << values.length) - 1);
    };
    let seed = 731;
    for (let trial = 0; trial < 40; trial++) {
      const values: number[] = [];
      for (let index = 0; index < 3 + trial % 5; index++) {
        seed = (seed * 16807) % 2147483647;
        values.push((seed % 17) - 8);
      }
      values.push(-values.reduce((sum, value) => sum + value, 0));
      const nonzero = values.filter(value => value !== 0);
      const ledger = nonzero.map((netCents, index) => ({ playerId: String(index), netCents }));
      const original = JSON.stringify(ledger);
      const transfers = minimizeTransfers(ledger);
      expect(transfers.length).toBe(oracle(nonzero));
      expect(transferLedger(ledger.map(entry => entry.playerId), transfers)).toEqual(ledger);
      for (const transfer of transfers) {
        expect(ledger.find(entry => entry.playerId === transfer.fromPlayerId)!.netCents).toBeLessThan(0);
        expect(ledger.find(entry => entry.playerId === transfer.toPlayerId)!.netCents).toBeGreaterThan(0);
      }
      expect(JSON.stringify(ledger)).toBe(original);
    }
  });

  it('handles empty/all-zero ledgers and rejects invalid money or unbalanced ledgers', () => {
    expect(minimizeTransfers([])).toEqual([]);
    expect(minimizeTransfers([{ playerId: 'a', netCents: 0 }])).toEqual([]);
    expect(() => minimizeTransfers([{ playerId: 'a', netCents: 1 }])).toThrow();
    expect(() => minimizeTransfers([{ playerId: 'a', netCents: 0 }, { playerId: 'a', netCents: 0 }])).toThrow();
    expect(() => minimizeTransfers([{ playerId: 'a', netCents: 0.5 }, { playerId: 'b', netCents: -0.5 }])).toThrow();
    expect(splitCents(101, ['z', 'a'])).toEqual([{ id: 'a', cents: 51 }, { id: 'z', cents: 50 }]);
    expect(() => splitCents(1, [])).toThrow();
  });
});
