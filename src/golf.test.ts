import { describe, expect, it } from 'vitest';
import { allBets, handicapFor, playerTotal, settleBets, teamTotal } from './golf';
import { initialSettings, courseReady, scoreKey, validateSettings, playerRound, upgradeCourses, defaultTee } from './model';
import type { Settings, ScoreMap } from './model';

// Synthetic scorecards for mechanics only; these are NOT actual Scottsdale values.
function fixture(): Settings {
  const settings = initialSettings();
  settings.courses.forEach(c => {
    c.holes.forEach((h, i) => { h.par = 4; h.strokeIndex = i + 1; });
    c.tees.forEach(t => { t.rating = 72; t.slope = 113; });
  });
  settings.players = [{ id: 'a', name: 'A', handicapIndex: 0 }, { id: 'b', name: 'B', handicapIndex: 0 }, { id: 'c', name: 'C', handicapIndex: 0 }];
  settings.teams = [{ id: 'ab', name: 'AB', playerIds: ['a', 'b'] }, { id: 'c', name: 'C', playerIds: ['c'] }];
  return settings;
}
function fill(scores: ScoreMap, roundId: string, playerId: string, gross: number, count = 18) {
  for (let h = 1; h <= count; h++) scores[scoreKey(roundId, playerId, h)] = { roundId, playerId, hole: h, gross, status: 'played', updatedBy: 'test', updatedAt: 1 };
}
describe('app/domain integration', () => {
  it('seeds published scorecards and blocks incomplete/duplicate SI cards', () => {
    const s = initialSettings();
    expect(s.name).toBe('Bobs PHX 26');
    expect(s.courses.every(courseReady)).toBe(true);
    const unrated = initialSettings().courses[0];
    unrated.tees.forEach(t => { t.slope = null; });
    expect(courseReady(unrated)).toBe(false);
    const complete = fixture();
    expect(courseReady(complete.courses[0])).toBe(true);
    complete.courses[0].holes[1].strokeIndex = 1;
    expect(courseReady(complete.courses[0])).toBe(false);
  });
  it('applies round-specific index, tee and manual override including plus values', () => {
    const s = fixture(), p = s.players[0], r = s.rounds[0];
    r.players.a = { teeId: s.courses[0].tees[0].id, handicapIndex: -2, override: -3 };
    expect(handicapFor(s, r, p)).toMatchObject({ course: -2, playing: -3 });
    expect(handicapFor(s, r, p).strokes.reduce((a, b) => a + b, 0)).toBe(-3);
  });
  it('combines 3 round splits and flags missing team members in average totals', () => {
    const s = fixture(), scores: ScoreMap = {};
    s.rounds.forEach(r => fill(scores, r.id, 'a', 4));
    const total = playerTotal(s, s.rounds, s.players[0], scores);
    expect(total).toMatchObject({ netPoints: 108, front: { netPoints: 54 }, back: { netPoints: 54 }, thru: 54 });
    s.normalizeTeams = true;
    expect(teamTotal(s, [s.rounds[0]], s.teams[0], scores)).toMatchObject({ netPoints: 18, thru: 0, flagged: 18 });
  });
  it('keeps provisional payouts separate, preserves net balances, and shows uneven maximum exposure', () => {
    const s = fixture(), scores: ScoreMap = {};
    fill(scores, 'round1', 'a', 4, 1); fill(scores, 'round1', 'b', 4, 1); fill(scores, 'round1', 'c', 5, 1);
    const bets = allBets(s, scores).filter(b => b.roundId === 'round1');
    expect(bets.some(b => b.pairings.length > 0)).toBe(true);
    expect(bets.every(b => b.finalPairings.length === 0)).toBe(true);
    const projected = settleBets(s, bets), actual = settleBets(s, bets, true);
    expect(Object.values(projected.balances).reduce((a, b) => a + b, 0)).toBe(0);
    expect(Object.values(actual.balances)).toEqual([0, 0, 0]);
    expect(projected.exposure.c).toBe(50000); // Team 2 winners × $200 + individual $100.
    const reconstructed = { a: 0, b: 0, c: 0 } as Record<string, number>;
    projected.transfers.forEach(t => { reconstructed[t.from] -= t.cents; reconstructed[t.to] += t.cents; });
    expect(reconstructed).toEqual(projected.balances);
  });
  it('does not carry a tied round through a later unfinished segment', () => {
    const s = fixture(), scores: ScoreMap = {};
    s.bets.carryover = true;
    s.players.forEach(p => fill(scores, 'round1', p.id, 4));
    s.players.forEach(p => fill(scores, 'round3', p.id, p.id === 'a' ? 3 : 4));
    const bets = allBets(s, scores);
    expect(bets.find(b => b.id === 'round2_individual_front')?.carryCents).toBe(2500);
    expect(bets.find(b => b.id === 'round3_individual_front')?.carryCents).toBe(0);
  });
  it('rejects duplicate team membership and non-whole-dollar stakes', () => {
    const s = fixture();
    s.teams[1].playerIds.push('a');
    expect(() => validateSettings(s)).toThrow('only one team');
    s.teams[1].playerIds.pop(); s.bets.team.front = 0.5;
    expect(() => validateSettings(s)).toThrow('whole dollars');
  });
  it('uses the lowest member tournament completion total, not a sum of round minima', () => {
    const s = fixture(), scores: ScoreMap = {};
    fill(scores, 'round1', 'a', 4);
    fill(scores, 'round2', 'b', 4);
    expect(teamTotal(s, s.rounds, s.teams[0], scores).thru).toBe(18);
  });
  it('uses each player’s own tee choice before the round tee, then the course default', () => {
    const s = initialSettings(), r = s.rounds[1], course = s.courses[1];
    s.players = [{ id: 'a', name: 'A', handicapIndex: 10 }];
    expect(playerRound(s, r, s.players[0]).teeId).toBe(defaultTee(course).id);
    r.players.a = { teeId: 'silver', handicapIndex: 10, override: null };
    expect(playerRound(s, r, s.players[0]).teeId).toBe('silver');
    s.players[0].teeIds = { [r.id]: 'black' };
    expect(playerRound(s, r, s.players[0]).teeId).toBe('black');
    s.players[0].teeIds = { [r.id]: 'not-a-tee' };
    expect(playerRound(s, r, s.players[0]).teeId).toBe('silver');
    // Monument Black 73.7/149, par 72: 10 * 149/113 + 1.7 = 14.89 -> 15
    s.players[0].teeIds = { [r.id]: 'black' };
    expect(handicapFor(s, r, s.players[0]).course).toBe(15);
  });
  it('upgrades untouched placeholder courses but keeps organizer-entered data', () => {
    const s = initialSettings();
    const blank = (i: number) => ({ ...s.courses[i], defaultTeeId: undefined, source: undefined, holes: s.courses[i].holes.map(h => ({ ...h, par: null, strokeIndex: null, yardage: null })), tees: [{ id: 'tee1', name: 'TODO', rating: null, slope: null, yardage: null, holeYardages: Array(18).fill(null) }] });
    const old: Settings = { ...s, courses: [blank(0), blank(1), s.courses[2]], rounds: s.rounds.map(r => ({ ...r, players: { a: { teeId: 'tee1', handicapIndex: 0, override: null } } })) };
    old.courses[2] = { ...old.courses[2], name: 'Custom' };
    const up = upgradeCourses(old);
    expect(up.courses[0].tees.length).toBeGreaterThan(1);
    expect(up.courses[0].holes.every(h => h.par !== null)).toBe(true);
    expect(up.courses[2].name).toBe('Custom');
    expect(up.rounds[0].players.a.teeId).toBe(defaultTee(up.courses[0]).id);
  });
});