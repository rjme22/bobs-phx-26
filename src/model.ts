export type Hole = { number: number; par: number | null; strokeIndex: number | null; yardage: number | null };
export type Tee = { id: string; name: string; rating: number | null; slope: number | null; yardage: number | null; holeYardages: (number | null)[] };
export type Course = { id: string; name: string; holes: Hole[]; tees: Tee[] };
export type Player = { id: string; name: string; handicapIndex: number; userId?: string };
export type Team = { id: string; name: string; playerIds: string[] };
export type RoundPlayer = { teeId: string; handicapIndex: number; override: number | null };
export type Stakes = { front: number; back: number; full: number };
export type BetSettings = { teamEnabled: boolean; individualEnabled: boolean; team: Stakes; individual: Stakes; carryover: boolean };
export type Round = { id: string; courseId: string; date: string; players: Record<string, RoundPlayer>; teams: Team[] | null; bets: BetSettings | null; betsUnlocked: boolean };
export type Settings = {
  name: string;
  mode: 'stableford' | 'stroke';
  allowance: number;
  normalizeTeams: boolean;
  redrawTeams: boolean;
  courses: Course[];
  players: Player[];
  teams: Team[];
  rounds: Round[];
  bets: BetSettings;
};
export type Score = { roundId: string; playerId: string; hole: number; gross: number | null; status: 'played' | 'pickup' | 'unplayed'; updatedBy: string; updatedAt: number };
export type ScoreMap = Record<string, Score>;

export const scoreKey = (roundId: string, playerId: string, hole: number) => `${roundId}_${playerId}_${hole}`;
export const defaultBets: BetSettings = {
  teamEnabled: true, individualEnabled: true,
  team: { front: 50, back: 50, full: 100 },
  individual: { front: 25, back: 25, full: 50 }, carryover: false,
};
export const courseNames = SEEDED_COURSES.map(c => c.name);
export function initialSettings(): Settings {
  return {
    name: 'Bobs PHX 26', mode: 'stableford', allowance: 1, normalizeTeams: false, redrawTeams: false,
    courses: courseNames.map((name, i) => ({
      id: `course${i + 1}`, name,
      holes: Array.from({ length: 18 }, (_, j) => ({ number: j + 1, par: null, strokeIndex: null, yardage: null })),
      tees: [{ id: 'tee1', name: 'TODO: tee name', rating: null, slope: null, yardage: null, holeYardages: Array(18).fill(null) }],
    })),
    players: [], teams: [],
    rounds: courseNames.map((_, i) => ({ id: `round${i + 1}`, courseId: `course${i + 1}`, date: '', players: {}, teams: null, bets: null, betsUnlocked: false })),
    bets: structuredClone(defaultBets),
  };
}
export function courseReady(course: Course): boolean {
  return course.holes.length === 18 && course.holes.every(h => h.par !== null && h.par >= 3 && h.par <= 6 && Number.isInteger(h.par) && h.strokeIndex !== null && Number.isInteger(h.strokeIndex) && h.strokeIndex >= 1 && h.strokeIndex <= 18) &&
    new Set(course.holes.map(h => h.strokeIndex)).size === 18 &&
    course.tees.length > 0 && course.tees.every(t => t.rating !== null && t.rating >= 50 && t.rating <= 90 && t.slope !== null && Number.isInteger(t.slope) && t.slope >= 55 && t.slope <= 155);
}
export function roundTeams(settings: Settings, round: Round): Team[] {
  return settings.redrawTeams && round.teams ? round.teams : settings.teams;
}
export function playerRound(settings: Settings, round: Round, player: Player): RoundPlayer {
  return round.players[player.id] ?? { teeId: settings.courses.find(c => c.id === round.courseId)!.tees[0].id, handicapIndex: player.handicapIndex, override: null };
}
export function roundHasScores(scores: ScoreMap, roundId: string): boolean {
  return Object.values(scores).some(s => s.roundId === roundId && s.status !== 'unplayed');
}
export function randomId(): string {
  return crypto.randomUUID().replaceAll('-', '');
}
export function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(cents / 100);
}
export function signedIndex(value: number): string {
  return value < 0 ? `+${Math.abs(value)}` : `${value}`;
}
export function validateSettings(settings: Settings): void {
  if (!settings.name?.trim() || settings.name.length > 80) throw new Error('Tournament name must contain 1–80 characters.');
  if (settings.rounds.length !== 3 || settings.courses.length !== 3 || settings.courses.some((c, i) => c.name !== courseNames[i] || c.id !== settings.rounds[i].courseId)) throw new Error('The event requires the three fixed Scottsdale courses, in order.');
  if (!Number.isFinite(settings.allowance) || settings.allowance < 0 || settings.allowance > 1) throw new Error('Allowance must be from 0 to 100%.');
  if (new Set(settings.players.map(p => p.id)).size !== settings.players.length) throw new Error('Player IDs must be unique.');
  if (settings.players.some(p => !p.name.trim() || !Number.isFinite(p.handicapIndex) || p.handicapIndex < -10 || p.handicapIndex > 54)) throw new Error('Each player needs a name and an index from -10 to 54.');
  const validateTeams = (teams: Team[]) => {
    const members = teams.flatMap(t => t.playerIds);
    if (new Set(members).size !== members.length || members.some(id => !settings.players.some(p => p.id === id))) throw new Error('A player may belong to only one team; all team members must be on the roster.');
    if (teams.some(t => !t.name.trim())) throw new Error('Team names cannot be empty.');
  };
  validateTeams(settings.teams);
  settings.rounds.forEach((r, i) => {
    if (r.id !== `round${i + 1}`) throw new Error('Round IDs must match the three fixed rounds.');
    if (r.teams) validateTeams(r.teams);
    const course = settings.courses[i];
    if (course.holes.length !== 18 || course.holes.some((h, hi) => h.number !== hi + 1)) throw new Error('A course requires holes 1–18 in order.');
    for (const rp of Object.values(r.players)) {
      if (!course.tees.some(t => t.id === rp.teeId) || !Number.isFinite(rp.handicapIndex) || rp.handicapIndex < -10 || rp.handicapIndex > 54 ||
        (rp.override !== null && (!Number.isInteger(rp.override) || rp.override < -18 || rp.override > 90))) throw new Error('Check each round tee, index and manual handicap override.');
    }
  });
  const validateBets = (bets: BetSettings) => {
    for (const kind of [bets.team, bets.individual]) if (Object.values(kind).some(stake => !Number.isSafeInteger(stake) || stake < 0 || stake > 100000)) throw new Error('Stakes must be whole dollars between 0 and 100,000.');
  };
  validateBets(settings.bets); settings.rounds.forEach(r => { if (r.bets) validateBets(r.bets); });
}
import { SEEDED_COURSES } from './domain';

