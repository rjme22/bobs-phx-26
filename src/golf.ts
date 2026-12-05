import {
  calculateCourseHandicap, calculatePlayingHandicap, scoreHole, scoreRound, scorePlayer,
  aggregateTeam, strokesOnHole, settleBets as domainBets, minimizeTransfers,
  type RoundResult, type Round as DomainRound, type HoleScore, type SegmentTotal,
  type CarryoverInput, type PairingPayment, type BetConfig,
} from './domain';
import { courseReady, teeRated, playerRound, roundTeams, scoreKey } from './model';
import type { Settings, Score, ScoreMap, Round, Player, Team } from './model';

type Metrics = { gross: number; net: number; grossPoints: number; netPoints: number };
export type Totals = Metrics & { front: Metrics; back: Metrics; full: Metrics; thru: number; flagged: number };
const zero = (): Metrics => ({ gross: 0, net: 0, grossPoints: 0, netPoints: 0 });
const empty = (): Totals => ({ ...zero(), front: zero(), back: zero(), full: zero(), thru: 0, flagged: 0 });
const metrics = (t: SegmentTotal): Metrics => ({ gross: t.grossStrokePlay, net: t.netStrokePlay, grossPoints: t.grossStableford, netPoints: t.netStableford });
function add(a: Metrics, b: Metrics): void { for (const key of ['gross', 'net', 'grossPoints', 'netPoints'] as const) a[key] += b[key]; }
function entry(settings: Settings, round: Round, player: Player) {
  const rp = playerRound(settings, round, player);
  return { player: { id: player.id, name: player.name, index: rp.handicapIndex }, teeId: rp.teeId, handicapOverride: rp.override };
}
function adapt(score: Score | undefined): HoleScore | undefined {
  if (!score) return undefined;
  if (score.status === 'played') {
    if (score.gross === null) throw new Error('Played score is missing its gross value.');
    return { status: 'played', gross: score.gross };
  }
  return { status: score.status };
}
function domainRound(settings: Settings, round: Round, scores: ScoreMap): DomainRound {
  const byPlayer: DomainRound['scores'] = {};
  settings.players.forEach(p => {
    byPlayer[p.id] = {};
    for (let hole = 1; hole <= 18; hole++) {
      const score = adapt(scores[scoreKey(round.id, p.id, hole)]);
      if (score) byPlayer[p.id][hole] = score;
    }
  });
  return {
    course: settings.courses.find(c => c.id === round.courseId)!,
    players: settings.players.map(p => entry(settings, round, p)),
    teams: roundTeams(settings, round).filter(t => t.playerIds.length),
    scores: byPlayer, allowance: settings.allowance,
    teamAggregation: settings.normalizeTeams ? 'average' : 'sum',
  };
}
export function handicapFor(settings: Settings, round: Round, player: Player) {
  const course = settings.courses.find(c => c.id === round.courseId)!;
  const rp = playerRound(settings, round, player);
  const tee = course.tees.find(t => t.id === rp.teeId);
  if (!tee || !courseReady(course) || !teeRated(tee)) throw new Error('Complete course and tee data before calculating handicaps.');
  const courseHcp = calculateCourseHandicap(rp.handicapIndex, tee.slope, tee.rating, course.holes.reduce((n, h) => n + h.par!, 0))!;
  const playing = rp.override ?? calculatePlayingHandicap(courseHcp, settings.allowance)!;
  return { course: courseHcp, playing, strokes: course.holes.map(h => strokesOnHole(playing, h.strokeIndex!)) };
}
export function resultFor(settings: Settings, round: Round, player: Player, score: Score) {
  const course = settings.courses.find(c => c.id === round.courseId)!;
  const result = scoreHole(course.holes[score.hole - 1], adapt(score), handicapFor(settings, round, player).playing);
  return { gross: result.grossStrokePlay, net: result.netStrokePlay, grossPoints: result.grossStableford, netPoints: result.netStableford };
}
export function playerTotal(settings: Settings, rounds: Round[], player: Player, scores: ScoreMap): Totals {
  const total = empty();
  rounds.forEach(r => {
    const dr = domainRound(settings, r, scores);
    const p = scorePlayer(dr.course, entry(settings, r, player), dr.scores[player.id], settings.allowance);
    const front = metrics(p.totals.front), back = metrics(p.totals.back), full = metrics(p.totals['18']);
    add(total.front, front); add(total.back, back); add(total.full, full); add(total, full);
    total.thru += p.thru;
    total.flagged += p.holes.filter(h => h.flags.length > 0).length;
  });
  return total;
}
export function teamTotal(settings: Settings, rounds: Round[], team: Team, scores: ScoreMap): Totals {
  const total = empty();
  rounds.forEach(r => {
    const result = scoreRound(domainRound(settings, r, scores));
    const t = aggregateTeam(team, result.players, settings.normalizeTeams ? 'average' : 'sum');
    total.front.netPoints += t.totals.front.netStableford;
    total.back.netPoints += t.totals.back.netStableford;
    total.full.netPoints += t.totals['18'].netStableford;
    total.netPoints += t.totals['18'].netStableford;
    total.flagged += team.playerIds.reduce((n, id) => n + (result.players.find(p => p.player.id === id)?.holes.filter(h => h.flags.length).length ?? 18), 0);
  });
  total.thru = team.playerIds.length ? Math.min(...team.playerIds.map(id => {
    const player = settings.players.find(p => p.id === id);
    return player ? playerTotal(settings, rounds, player, scores).thru : 0;
  })) : 0;
  return total;
}
export type Pairing = { from: string; to: string; cents: number };
export type BetView = {
  id: string; roundId: string; title: string; enabled: boolean; complete: boolean; leaders: string[];
  margin: number; remaining: number; stakeCents: number; carryCents: number; carried: boolean;
  unresolved: boolean; pairings: Pairing[]; finalPairings: Pairing[]; atStakeCents: number; exposure: Record<string, number>;
};
const pairing = (p: PairingPayment): Pairing => ({ from: p.fromPlayerId, to: p.toPlayerId, cents: p.cents });
export function allBets(settings: Settings, scores: ScoreMap): BetView[] {
  const result: BetView[] = [];
  let carry: CarryoverInput[] = [];
  settings.rounds.forEach((r, ri) => {
    const course = settings.courses.find(c => c.id === r.courseId)!;
    if (!courseReady(course)) { carry = []; return; }
    const dr: RoundResult = scoreRound(domainRound(settings, r, scores));
    const bets = r.bets ?? settings.bets;
    const config: BetConfig = {
      currency: 'dollars',
      team: bets.teamEnabled ? { front: bets.team.front, back: bets.team.back, '18': bets.team.full } : { front: 0, back: 0, '18': 0 },
      individual: bets.individualEnabled ? { front: bets.individual.front, back: bets.individual.back, '18': bets.individual.full } : { front: 0, back: 0, '18': 0 },
      carryover: bets.carryover, includeProjections: true,
      individualMetric: settings.mode === 'stroke' ? 'netStrokePlay' : 'netStableford',
    };
    const settlement = domainBets(dr, config, carry);
    for (const b of settlement.segments) {
      const segmentLabel = b.segment === '18' ? '18 holes' : b.segment === 'front' ? 'Front 9' : 'Back 9';
      const stake = b.projectedEffectiveStakeCents ?? b.effectiveStakeCents;
      const entrants = b.kind === 'individual' ? dr.players.map(p => ({
        id: p.player.id, name: p.player.name,
        points: settings.mode === 'stroke' ? -p.totals[b.segment].netStrokePlay : p.totals[b.segment].netStableford,
        completed: p.totals[b.segment].completed,
      })) : dr.teams.map(t => ({ id: t.team.id, name: t.team.name, points: t.totals[b.segment].netStableford, completed: t.totals[b.segment].thru }));
      const ordered = [...entrants].sort((a, c) => c.points - a.points);
      const leaderPoints = ordered[0]?.points;
      const leaders = entrants.filter(p => p.points === leaderPoints).map(p => p.name);
      const next = ordered.find(p => p.points !== leaderPoints);
      const maxHoles = b.segment === '18' ? 18 : 9;
      const remaining = entrants.length ? maxHoles - Math.min(...entrants.map(e => e.completed)) : maxHoles;
      const finals = settlement.pairings.filter(p => p.kind === b.kind && p.segment === b.segment).map(pairing);
      const projections = (settlement.projections?.pairings ?? settlement.pairings).filter(p => p.kind === b.kind && p.segment === b.segment).map(pairing);
      const exposure: Record<string, number> = Object.fromEntries(settings.players.map(p => [p.id, 0]));
      if (b.status !== 'disabled' && entrants.length >= 2) {
        if (b.kind === 'individual') settings.players.forEach(p => { exposure[p.id] = stake; });
        else {
          const participating = roundTeams(settings, r).filter(t => t.playerIds.length);
          for (const t of participating) {
            const opponents = Math.max(0, ...participating.filter(x => x.id !== t.id).map(x => x.playerIds.length));
            t.playerIds.forEach(id => { exposure[id] = stake * opponents; });
          }
        }
      }
      result.push({
        id: `${r.id}_${b.kind}_${b.segment}`, roundId: r.id, title: `R${ri + 1} · ${b.kind === 'team' ? 'Team' : 'Individual'} ${segmentLabel}`,
        enabled: b.status !== 'disabled' && b.status !== 'insufficient-entrants', complete: b.finalized,
        leaders, margin: next ? leaderPoints - next.points : 0, remaining,
        stakeCents: stake, carryCents: carry.find(c => c.kind === b.kind && c.segment === b.segment)?.stakeCents ?? 0, carried: b.unresolved && bets.carryover && ri < 2,
        unresolved: b.unresolved, pairings: projections, finalPairings: finals,
        atStakeCents: projections.reduce((n, p) => n + p.cents, 0), exposure,
      });
    }
    carry = settlement.carryovers.filter(c => {
      const segment = settlement.segments.find(b => b.kind === c.kind && b.segment === c.segment);
      return segment?.finalized || segment?.status === 'disabled';
    });
  });
  return result;
}
export function settleBets(settings: Settings, bets: BetView[], finalOnly = false) {
  const balances: Record<string, number> = Object.fromEntries(settings.players.map(p => [p.id, 0]));
  const exposure: Record<string, number> = { ...balances };
  bets.forEach(b => {
    (finalOnly ? b.finalPairings : b.pairings).forEach(p => { balances[p.from] -= p.cents; balances[p.to] += p.cents; });
    Object.entries(b.exposure).forEach(([id, cents]) => { exposure[id] += cents; });
  });
  const transfers = minimizeTransfers(Object.entries(balances).map(([playerId, netCents]) => ({ playerId, netCents }))).map(p => ({ from: p.fromPlayerId, to: p.toPlayerId, cents: p.cents }));
  return { balances, exposure, transfers };
}
