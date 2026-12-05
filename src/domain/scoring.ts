import type {
  Course, CourseHole, HoleResult, HoleScore, PlayerResult, RankedEntry,
  Round, RoundPlayer, RoundResult, Segment, SegmentTotal, Team,
  TeamAggregation, TeamResult,
} from './types';

export const SEGMENTS: readonly Segment[] = ['front', 'back', '18'];

function finite(value: number, label: string): void {
  if (!Number.isFinite(value)) throw new Error(`${label} must be finite`);
}

/** Golf rounding: nearest integer, with signed half values rounded toward +infinity. */
export function golfRound(value: number): number {
  finite(value, 'Handicap');
  const rounded = Math.round(value);
  return rounded === 0 ? 0 : rounded;
}

export function coursePar(course: Course): number | null {
  if (course.holes.length !== 18 || course.holes.some(hole => hole.par === null)) return null;
  return course.holes.reduce((sum, hole) => sum + hole.par!, 0);
}

export function calculateCourseHandicap(
  index: number,
  slope: number | null,
  rating: number | null,
  par: number | null,
): number | null {
  finite(index, 'Handicap index');
  if (slope === null || rating === null || par === null) return null;
  finite(slope, 'Slope');
  finite(rating, 'Rating');
  finite(par, 'Par');
  if (slope <= 0 || rating <= 0 || par <= 0) throw new Error('Invalid tee or course data');
  return golfRound(index * slope / 113 + rating - par);
}

export function calculatePlayingHandicap(courseHandicap: number | null, allowance = 1): number | null {
  finite(allowance, 'Allowance');
  if (allowance < 0 || allowance > 1) throw new Error('Allowance must be between 0 and 1');
  if (courseHandicap === null) return null;
  if (!Number.isSafeInteger(courseHandicap)) throw new Error('Course handicap must be an integer');
  return golfRound(courseHandicap * allowance);
}

/** Plus strokes are given back starting at SI 18; >18 handicaps repeat full cycles. */
export function strokesOnHole(handicap: number, strokeIndex: number): number {
  if (!Number.isSafeInteger(handicap)) throw new Error('Handicap must be an integer');
  if (!Number.isInteger(strokeIndex) || strokeIndex < 1 || strokeIndex > 18) {
    throw new Error('Stroke index must be from 1 to 18');
  }
  if (handicap >= 0) return Math.floor(handicap / 18) + (strokeIndex <= handicap % 18 ? 1 : 0);
  const magnitude = -handicap;
  const givenBack = Math.floor(magnitude / 18) + (strokeIndex > 18 - magnitude % 18 ? 1 : 0);
  return givenBack === 0 ? 0 : -givenBack;
}

/** Standard Stableford, with double eagle or better capped at five points. */
export function stablefordPoints(par: number, score: number): number {
  finite(par, 'Par');
  finite(score, 'Score');
  return Math.min(5, Math.max(0, 2 + par - score));
}

export function scoreHole(hole: CourseHole, score: HoleScore | undefined, handicap: number | null): HoleResult {
  if (hole.par !== null && (!Number.isInteger(hole.par) || hole.par < 1)) throw new Error('Invalid hole par');
  if (handicap !== null && !Number.isSafeInteger(handicap)) throw new Error('Handicap must be an integer');
  if (score?.status === 'played' && (!Number.isSafeInteger(score.gross) || score.gross < 1)) {
    throw new Error('Gross score must be a positive integer');
  }
  const flags: HoleResult['flags'] = [];
  if (hole.par === null) flags.push('missing-par');
  if (handicap === null) flags.push('handicap-unavailable');
  if (hole.strokeIndex === null && handicap !== null && handicap !== 0) flags.push('missing-stroke-index');
  const strokes = handicap === null ? null : handicap === 0 ? 0 :
    hole.strokeIndex === null ? null : strokesOnHole(handicap, hole.strokeIndex);
  const status = score?.status ?? 'missing';
  if (status === 'missing') flags.push('missing-score');
  if (status === 'unplayed') flags.push('unplayed');
  if (status === 'pickup') flags.push('pickup');
  const gross = score?.status === 'played' ? score.gross : null;
  const net = gross !== null && strokes !== null ? gross - strokes : null;
  const cap = hole.par !== null && strokes !== null ? hole.par + 2 + strokes : null;
  const capped = cap !== null && (status === 'pickup' || status === 'unplayed');
  if (capped) flags.push('capped');
  const grossStrokePlay = status === 'pickup' || status === 'unplayed'
    ? cap ?? 0 : gross ?? 0;
  return {
    hole: hole.number,
    status,
    completed: status === 'played' || status === 'pickup',
    gross,
    net,
    strokes,
    grossStableford: gross !== null && hole.par !== null ? stablefordPoints(hole.par, gross) : 0,
    netStableford: net !== null && hole.par !== null ? stablefordPoints(hole.par, net) : 0,
    netDoubleBogeyCap: cap,
    grossStrokePlay,
    netStrokePlay: gross !== null ? net ?? 0 :
      (status === 'pickup' || status === 'unplayed') && strokes !== null && cap !== null
        ? grossStrokePlay - strokes : 0,
    flags,
  };
}

export function holesForSegment(segment: Segment): number[] {
  const start = segment === 'back' ? 10 : 1;
  const count = segment === '18' ? 18 : 9;
  return Array.from({ length: count }, (_, index) => start + index);
}

function total(holes: HoleResult[], segment: Segment): SegmentTotal {
  const numbers = new Set(holesForSegment(segment));
  const selected = holes.filter(hole => numbers.has(hole.hole));
  return {
    grossStableford: selected.reduce((sum, hole) => sum + hole.grossStableford, 0),
    netStableford: selected.reduce((sum, hole) => sum + hole.netStableford, 0),
    grossStrokePlay: selected.reduce((sum, hole) => sum + hole.grossStrokePlay, 0),
    netStrokePlay: selected.reduce((sum, hole) => sum + hole.netStrokePlay, 0),
    completed: selected.filter(hole => hole.completed).length,
    flagged: selected.some(hole => hole.flags.length > 0),
  };
}

export function scorePlayer(course: Course, entry: RoundPlayer, scores: Partial<Record<number, HoleScore>> = {}, allowance = 1): PlayerResult {
  validateCourse(course);
  const tee = course.tees.find(item => item.id === entry.teeId);
  if (!tee) throw new Error(`Unknown tee: ${entry.teeId}`);
  const courseHandicap = calculateCourseHandicap(entry.player.index, tee.slope, tee.rating, coursePar(course));
  const calculated = calculatePlayingHandicap(courseHandicap, allowance);
  const playingHandicap = entry.handicapOverride ?? calculated;
  if (playingHandicap !== null && !Number.isSafeInteger(playingHandicap)) throw new Error('Override must be an integer');
  const holes = [...course.holes].sort((a, b) => a.number - b.number)
    .map(hole => scoreHole(hole, scores[hole.number], playingHandicap));
  const totals = { front: total(holes, 'front'), back: total(holes, 'back'), '18': total(holes, '18') };
  return { player: entry.player, courseHandicap, playingHandicap, holes, totals, thru: totals['18'].completed };
}

export function aggregateTeam(team: Team, players: PlayerResult[], aggregation: TeamAggregation = 'sum'): TeamResult {
  if (team.playerIds.length === 0) throw new Error('Teams must have at least one player');
  if (new Set(team.playerIds).size !== team.playerIds.length) throw new Error('Duplicate team player');
  const members = team.playerIds.map(id => {
    const found = players.find(player => player.player.id === id);
    if (!found) throw new Error(`Unknown team player: ${id}`);
    return found;
  });
  const segmentTotal = (segment: Segment) => ({
    netStableford: members.reduce((sum, member) => sum + member.totals[segment].netStableford, 0) /
      (aggregation === 'average' ? members.length : 1),
    thru: Math.min(...members.map(member => member.totals[segment].completed)),
    flagged: members.some(member => member.totals[segment].flagged),
  });
  const totals = { front: segmentTotal('front'), back: segmentTotal('back'), '18': segmentTotal('18') };
  return { team, aggregation, totals, thru: totals['18'].thru };
}

/** Competition ranks: 1, 1, 3. IDs deterministically order tied entries. */
export function rankEntries(entries: { id: string; score: number }[]): RankedEntry[] {
  if (new Set(entries.map(entry => entry.id)).size !== entries.length) throw new Error('Duplicate leaderboard ID');
  entries.forEach(entry => finite(entry.score, 'Leaderboard score'));
  const sorted = [...entries].sort((a, b) => b.score - a.score || compareIds(a.id, b.id));
  let rank = 0;
  return sorted.map((entry, index) => {
    if (index === 0 || entry.score !== sorted[index - 1].score) rank = index + 1;
    return { ...entry, rank };
  });
}

/** Locale-independent ordering for reproducible money/remainder allocation. */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function validateCourse(course: Course): void {
  const numbers = course.holes.map(hole => hole.number);
  if (numbers.length !== 18 || new Set(numbers).size !== 18 ||
    numbers.some(number => !Number.isInteger(number) || number < 1 || number > 18)) {
    throw new Error('Course must contain holes 1 through 18 exactly once');
  }
  const indices = course.holes.flatMap(hole => hole.strokeIndex === null ? [] : [hole.strokeIndex]);
  if (new Set(indices).size !== indices.length ||
    indices.some(index => !Number.isInteger(index) || index < 1 || index > 18)) {
    throw new Error('Known stroke indices must be distinct integers from 1 to 18');
  }
  if (new Set(course.tees.map(tee => tee.id)).size !== course.tees.length) throw new Error('Duplicate tee ID');
}

export function scoreRound(round: Round): RoundResult {
  if (new Set(round.players.map(entry => entry.player.id)).size !== round.players.length) throw new Error('Duplicate player ID');
  const teams = round.teams ?? [];
  if (new Set(teams.map(team => team.id)).size !== teams.length) throw new Error('Duplicate team ID');
  const teamMembers = teams.flatMap(team => team.playerIds);
  if (new Set(teamMembers).size !== teamMembers.length) throw new Error('Players cannot belong to multiple teams');
  validateCourse(round.course);
  const players = round.players.map(entry => scorePlayer(round.course, entry, round.scores[entry.player.id], round.allowance));
  const results = teams.map(team => aggregateTeam(team, players, round.teamAggregation));
  const playerRanks = (segment: Segment) => rankEntries(players.map(player => ({
    id: player.player.id, score: player.totals[segment].netStableford,
  })));
  const teamRanks = (segment: Segment) => rankEntries(results.map(team => ({
    id: team.team.id, score: team.totals[segment].netStableford,
  })));
  return {
    players,
    teams: results,
    playerLeaderboards: { front: playerRanks('front'), back: playerRanks('back'), '18': playerRanks('18') },
    teamLeaderboards: { front: teamRanks('front'), back: teamRanks('back'), '18': teamRanks('18') },
  };
}
