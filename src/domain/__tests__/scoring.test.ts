import { describe, expect, it } from 'vitest';
import {
  aggregateTeam, calculateCourseHandicap, calculatePlayingHandicap, golfRound,
  holesForSegment, rankEntries, scoreHole, scorePlayer, scoreRound, SEEDED_COURSES,
  stablefordPoints, strokesOnHole,
} from '../index';
import { scores, testCourse, testRound } from './fixtures';

describe('handicaps and strokes', () => {
  it('uses rating minus par and slope, then rounds before applying allowance', () => {
    expect(calculateCourseHandicap(12.4, 130, 73.5, 72)).toBe(16);
    expect(calculatePlayingHandicap(16, 0.95)).toBe(15);
    expect(calculateCourseHandicap(0, 113, 70, 72)).toBe(-2);
    expect(calculateCourseHandicap(-2.5, 113, 72, 72)).toBe(-2);
    expect(golfRound(-0.5)).toBe(0);
    expect(Object.is(golfRound(-0.5), -0)).toBe(false);
    expect(calculatePlayingHandicap(-7, 0.95)).toBe(-7);
  });

  it('returns unknown handicap instead of inventing missing tee/course data', () => {
    expect(calculateCourseHandicap(8, null, 72, 72)).toBeNull();
    expect(calculateCourseHandicap(8, 113, null, 72)).toBeNull();
    expect(calculateCourseHandicap(8, 113, 72, null)).toBeNull();
    expect(calculatePlayingHandicap(null)).toBeNull();
  });

  it('allocates >18 receiving strokes on lowest stroke indices', () => {
    expect(strokesOnHole(20, 1)).toBe(2);
    expect(strokesOnHole(20, 2)).toBe(2);
    expect(strokesOnHole(20, 3)).toBe(1);
    expect(strokesOnHole(36, 18)).toBe(2);
    expect(strokesOnHole(54, 7)).toBe(3);
  });

  it('gives plus strokes back on highest indices including full cycles', () => {
    expect(strokesOnHole(-2, 18)).toBe(-1);
    expect(strokesOnHole(-2, 17)).toBe(-1);
    expect(strokesOnHole(-2, 16)).toBe(0);
    expect(strokesOnHole(-20, 18)).toBe(-2);
    expect(strokesOnHole(-20, 16)).toBe(-1);
    for (let handicap = -60; handicap <= 60; handicap++) {
      expect(Array.from({ length: 18 }, (_, index) => strokesOnHole(handicap, index + 1))
        .reduce((sum, stroke) => sum + stroke, 0)).toBe(handicap);
    }
  });

  it('uses each player tee and a signed playing override without applying allowance again', () => {
    const course = testCourse();
    course.tees.push({ id: 'harder', name: 'Synthetic harder', rating: 74, slope: 130 });
    const player = { id: 'a', name: 'A', index: 12.4 };
    expect(scorePlayer(course, { player, teeId: 'harder' }, scores(), 0.95).courseHandicap).toBe(16);
    expect(scorePlayer(course, { player, teeId: 'harder' }, scores(), 0.95).playingHandicap).toBe(15);
    expect(scorePlayer(course, { player, teeId: 'test', handicapOverride: -2 }, scores(), 0.5).playingHandicap).toBe(-2);
    expect(scorePlayer(course, { player, teeId: 'test', handicapOverride: 0 }, scores()).playingHandicap).toBe(0);
    course.tees[0].rating = null;
    expect(scorePlayer(course, { player, teeId: 'test', handicapOverride: 20 }, scores()).holes[0].strokes).toBe(2);
  });

  it('rejects invalid inputs rather than producing NaN or fractional strokes', () => {
    expect(() => calculateCourseHandicap(NaN, 113, 72, 72)).toThrow();
    expect(() => calculateCourseHandicap(8, 0, 72, 72)).toThrow();
    expect(() => calculatePlayingHandicap(10, 95)).toThrow();
    expect(() => calculatePlayingHandicap(10, -0.1)).toThrow();
    expect(() => strokesOnHole(2.5, 1)).toThrow();
    expect(() => strokesOnHole(2, 19)).toThrow();
    expect(() => scorePlayer(testCourse(), { player: { id: 'a', name: 'A', index: 0 }, teeId: 'unknown' })).toThrow();
  });
});

describe('Stableford and capped stroke play', () => {
  it.each([
    [8, 0], [6, 0], [5, 1], [4, 2], [3, 3], [2, 4], [1, 5], [0, 6],
  ])('scores par four with gross/net score %i as %i points', (score, points) => {
    expect(stablefordPoints(4, score)).toBe(points);
  });

  it('awards six for a four-under condor and continues above six for high-handicap net scores', () => {
    expect(stablefordPoints(5, 1)).toBe(6);
    expect(scoreHole(testCourse().holes[0], { status: 'played', gross: 1 }, 36)).toMatchObject({
      strokes: 2, gross: 1, net: -1, grossStableford: 5, netStableford: 7,
    });
    expect(scoreHole(testCourse().holes[0], { status: 'played', gross: 1 }, 54).netStableford).toBe(8);
  });

  it('retains actual played strokes, with net-double-bogey maximum only informational', () => {
    const hole = testCourse().holes[0];
    const result = scoreHole(hole, { status: 'played', gross: 10 }, 20);
    expect(result).toMatchObject({
      gross: 10, net: 8, strokes: 2, grossStableford: 0, netStableford: 0,
      netDoubleBogeyCap: 8, grossStrokePlay: 10, netStrokePlay: 8, completed: true,
      flags: [],
    });
    expect(scoreHole(hole, { status: 'played', gross: 8 }, 20).flags).not.toContain('capped');
    expect(scoreHole(hole, { status: 'played', gross: 4 }, 20).netStableford).toBe(4);
  });

  it('retains high played strokes above the cap with a single receiving stroke', () => {
    expect(scoreHole(testCourse().holes[0], { status: 'played', gross: 10 }, 18)).toMatchObject({
      gross: 10, net: 9, strokes: 1, grossStrokePlay: 10, netStrokePlay: 9,
      netDoubleBogeyCap: 7, grossStableford: 0, netStableford: 0, flags: [],
    });
  });

  it('applies plus strokes to actual net score and exposes the lower pickup/unplayed cap', () => {
    const hole = testCourse().holes[17];
    expect(scoreHole(hole, { status: 'played', gross: 4 }, -2)).toMatchObject({
      grossStableford: 2, netStableford: 1, net: 5, strokes: -1, netDoubleBogeyCap: 5,
    });
    expect(scoreHole(hole, { status: 'played', gross: 7 }, -2)).toMatchObject({
      grossStrokePlay: 7, netStrokePlay: 8, flags: [],
    });
  });

  it('gives pickups zero points, cap strokes, and explicit pickup/cap flags', () => {
    expect(scoreHole(testCourse().holes[0], { status: 'pickup' }, 20)).toMatchObject({
      gross: null, net: null, grossStableford: 0, netStableford: 0,
      grossStrokePlay: 8, netStrokePlay: 6, completed: true, flags: ['pickup', 'capped'],
    });
  });

  it('keeps missing holes zero but caps explicitly unplayed stroke play, both incomplete', () => {
    const missing = scoreHole(testCourse().holes[0], undefined, 0);
    const unplayed = scoreHole(testCourse().holes[0], { status: 'unplayed' }, 0);
    expect(missing).toMatchObject({
      grossStableford: 0, netStableford: 0, grossStrokePlay: 0, netStrokePlay: 0,
      completed: false, flags: ['missing-score'],
    });
    expect(unplayed).toMatchObject({
      grossStableford: 0, netStableford: 0, grossStrokePlay: 6, netStrokePlay: 6,
      completed: false, flags: ['unplayed', 'capped'],
    });
    expect(scoreHole(testCourse().holes[0], { status: 'unplayed' }, 20)).toMatchObject({
      gross: null, net: null, netDoubleBogeyCap: 8, grossStrokePlay: 8, netStrokePlay: 6,
      grossStableford: 0, netStableford: 0, completed: false, flags: ['unplayed', 'capped'],
    });
    expect(scoreHole(testCourse().holes[17], { status: 'unplayed' }, -2)).toMatchObject({
      netDoubleBogeyCap: 5, grossStrokePlay: 5, netStrokePlay: 6, completed: false,
    });
  });

  it('flags unknown par/handicap/indices without inventing net points', () => {
    const hole = testCourse().holes[0];
    expect(scoreHole(hole, { status: 'played', gross: 4 }, null)).toMatchObject({
      grossStableford: 2, netStableford: 0, strokes: null, netDoubleBogeyCap: null,
      flags: ['handicap-unavailable'],
    });
    expect(scoreHole({ ...hole, strokeIndex: null }, { status: 'played', gross: 4 }, 2)).toMatchObject({
      netStableford: 0, flags: ['missing-stroke-index'],
    });
    expect(scoreHole({ ...hole, strokeIndex: null }, { status: 'played', gross: 4 }, 0).netStableford).toBe(2);
    expect(scoreHole({ ...hole, par: null }, { status: 'pickup' }, 2)).toMatchObject({
      netStableford: 0, grossStrokePlay: 0, flags: ['missing-par', 'pickup'],
    });
    expect(() => scoreHole(hole, { status: 'played', gross: 0 }, 0)).toThrow();
    expect(() => scoreHole(hole, { status: 'played', gross: 3.5 }, 0)).toThrow();
  });
});

describe('round segments, teams, and ranks', () => {
  it('separates front/back nine and 18 and totals actual completion counts', () => {
    const round = testRound([{ id: 'a', front: 3, back: 5 }]);
    round.scores.a[2] = { status: 'pickup' };
    round.scores.a[10] = { status: 'unplayed' };
    delete round.scores.a[12];
    const player = scoreRound(round).players[0];
    expect(player.totals.front.netStableford).toBe(24);
    expect(player.totals.back.netStableford).toBe(7);
    expect(player.totals['18'].netStableford).toBe(31);
    expect(player.totals.front.completed).toBe(9);
    expect(player.totals.back.completed).toBe(7);
    expect(player.thru).toBe(16);
    expect(player.totals['18'].flagged).toBe(true);
    expect(holesForSegment('front')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(holesForSegment('back')).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(holesForSegment('18')).toHaveLength(18);
  });

  it('aggregates NET points, includes missing roster members in averages, and uses lowest thru', () => {
    const round = testRound([{ id: 'a', front: 4 }, { id: 'b', missing: true }, { id: 'c', front: 3 }], [
      { id: 'x', name: 'X', playerIds: ['a', 'b'] },
      { id: 'y', name: 'Y', playerIds: ['c'] },
    ]);
    round.players[0].handicapOverride = 18;
    const sum = scoreRound(round);
    expect(sum.teams[0].totals['18']).toEqual({ netStableford: 54, thru: 0, flagged: true });
    expect(sum.teams[0].thru).toBe(0);
    expect(sum.teamLeaderboards['18'].map(entry => entry.rank)).toEqual([1, 1]);
    round.teamAggregation = 'average';
    const average = scoreRound(round);
    expect(average.teams[0].totals.front.netStableford).toBe(13.5);
    expect(average.teams[0].totals['18'].netStableford).toBe(27);
    expect(average.teamLeaderboards['18'][0].id).toBe('y');
  });

  it('uses competition ranks and deterministic IDs for ties, without changing inputs', () => {
    const entries = [{ id: 'z', score: 10 }, { id: 'a', score: 10 }, { id: 'b', score: 5 }];
    expect(rankEntries(entries)).toEqual([
      { id: 'a', score: 10, rank: 1 }, { id: 'z', score: 10, rank: 1 }, { id: 'b', score: 5, rank: 3 },
    ]);
    expect(entries[0].id).toBe('z');
    const round = testRound([{ id: 'z', front: 3, back: 5 }, { id: 'a', front: 5, back: 3 }, { id: 'b', missing: true }]);
    const before = JSON.stringify(round);
    const result = scoreRound(round);
    expect(result.playerLeaderboards.front[0].id).toBe('z');
    expect(result.playerLeaderboards.back[0].id).toBe('a');
    expect(result.playerLeaderboards['18'].map(entry => entry.rank)).toEqual([1, 1, 3]);
    expect(JSON.stringify(round)).toBe(before);
  });

  it('validates course shape and team/player identity', () => {
    const malformed = testRound([{ id: 'a' }]);
    malformed.course.holes[17].number = 1;
    expect(() => scoreRound(malformed)).toThrow();
    const duplicateIndex = testRound([{ id: 'a' }]);
    duplicateIndex.course.holes[17].strokeIndex = 1;
    expect(() => scoreRound(duplicateIndex)).toThrow();
    const duplicatePlayer = testRound([{ id: 'a' }, { id: 'a' }]);
    expect(() => scoreRound(duplicatePlayer)).toThrow();
    const player = scoreRound(testRound([{ id: 'a' }])).players[0];
    expect(() => aggregateTeam({ id: 'x', name: 'X', playerIds: [] }, [player])).toThrow();
    expect(() => aggregateTeam({ id: 'x', name: 'X', playerIds: ['unknown'] }, [player])).toThrow();
    expect(() => scoreRound(testRound([{ id: 'a' }], [
      { id: 'x', name: 'X', playerIds: ['a'] }, { id: 'y', name: 'Y', playerIds: ['a'] },
    ]))).toThrow();
  });

  it('seeds the three requested courses with consistent published scorecards', () => {
    expect(SEEDED_COURSES.map(course => course.name)).toEqual([
      'TPC Scottsdale - Stadium Course', 'Troon North - Monument', 'Troon North - Pinnacle',
    ]);
    const pars = [71, 72, 71];
    SEEDED_COURSES.forEach((course, i) => {
      expect(course.dataStatus).toBe('verified');
      expect(course.holes).toHaveLength(18);
      expect(course.holes.reduce((n, h) => n + (h.par ?? 0), 0)).toBe(pars[i]);
      expect([...course.holes.map(h => h.strokeIndex)].sort((a, b) => a! - b!)).toEqual(Array.from({ length: 18 }, (_, j) => j + 1));
      expect(course.tees.some(t => t.id === course.defaultTeeId && t.rating !== null && t.slope !== null)).toBe(true);
      for (const tee of course.tees) {
        expect(tee.holeYardages).toHaveLength(18);
        expect(tee.holeYardages.reduce((n, y) => n! + (y ?? 0), 0)).toBe(tee.yardage);
      }
    });
  });
});
