/** Unknown course facts stay null; they must be verified before scoring. */
export interface CourseHole {
  number: number;
  par: number | null;
  strokeIndex: number | null;
  yardage: number | null;
}

export interface Tee {
  id: string;
  name: string;
  rating: number | null;
  slope: number | null;
}

export interface Course {
  id: string;
  name: string;
  holes: CourseHole[];
  tees: Tee[];
  dataStatus?: 'verified' | 'TODO';
}

export interface Player {
  id: string;
  name: string;
  /** Signed handicap index: a plus handicap is negative (e.g. +2 is -2). */
  index: number;
}

export interface RoundPlayer {
  player: Player;
  teeId: string;
  /** Signed, integer PLAYING handicap; overrides calculation and allowance. */
  handicapOverride?: number | null;
}

export interface Team {
  id: string;
  name: string;
  playerIds: string[];
}

export type HoleScore =
  | { status: 'played'; gross: number }
  | { status: 'pickup' }
  | { status: 'unplayed' };

export type Segment = 'front' | 'back' | '18';
export type TeamAggregation = 'sum' | 'average';
export type ScoreFlag =
  | 'missing-score'
  | 'unplayed'
  | 'pickup'
  | 'capped'
  | 'missing-par'
  | 'missing-stroke-index'
  | 'handicap-unavailable';

export interface HoleResult {
  hole: number;
  status: HoleScore['status'] | 'missing';
  completed: boolean;
  gross: number | null;
  net: number | null;
  strokes: number | null;
  grossStableford: number;
  netStableford: number;
  /** Gross equivalent of pickup/unplayed cap; played strokes are never capped. */
  netDoubleBogeyCap: number | null;
  /** Missing holes contribute zero; explicit unplayed/pickup holes use the cap. */
  grossStrokePlay: number;
  netStrokePlay: number;
  flags: ScoreFlag[];
}

export interface SegmentTotal {
  grossStableford: number;
  netStableford: number;
  grossStrokePlay: number;
  netStrokePlay: number;
  completed: number;
  /** Never treat a flagged/incomplete zero as a finalized stroke-play total. */
  flagged: boolean;
}

export type SegmentTotals = Record<Segment, SegmentTotal>;

export interface PlayerResult {
  player: Player;
  courseHandicap: number | null;
  playingHandicap: number | null;
  holes: HoleResult[];
  totals: SegmentTotals;
  thru: number;
}

export interface TeamSegmentTotal {
  netStableford: number;
  thru: number;
  flagged: boolean;
}

export interface TeamResult {
  team: Team;
  aggregation: TeamAggregation;
  totals: Record<Segment, TeamSegmentTotal>;
  thru: number;
}

export interface Round {
  course: Course;
  players: RoundPlayer[];
  teams?: Team[];
  scores: Record<string, Partial<Record<number, HoleScore>>>;
  /** Fraction, e.g. 0.95, not 95. Defaults to 1. */
  allowance?: number;
  teamAggregation?: TeamAggregation;
}

export interface RankedEntry {
  id: string;
  score: number;
  rank: number;
}

export interface RoundResult {
  players: PlayerResult[];
  teams: TeamResult[];
  playerLeaderboards: Record<Segment, RankedEntry[]>;
  teamLeaderboards: Record<Segment, RankedEntry[]>;
}

export type BetKind = 'team' | 'individual';
/** All monetary inputs and outputs are integer cents. */
export type Stakes = Record<Segment, number>;
export interface BetConfig {
  team?: Partial<Stakes>;
  individual?: Partial<Stakes>;
  carryover?: boolean;
  /** Applies to configured stakes only; defaults and outputs are always cents. */
  currency?: 'cents' | 'dollars';
  /** Hypothetical live payouts, separate from actual settlement and carry state. */
  includeProjections?: boolean;
  /** Individual bets only; stroke play ranks lower totals first. */
  individualMetric?: 'netStableford' | 'netStrokePlay';
}

export interface Carryover {
  kind: BetKind;
  /** Deferred ONLY to this same category/segment in the next round. */
  segment: Segment;
  /** Additional per-loser stake; per-winner-unit stake for team bets. */
  stakeCents: number;
  /** A pending stake, NOT an escrow pot or money already debited. */
  sourceSegments: Segment[];
}

export type CarryoverInput = {
  kind: BetKind;
  segment: Segment;
  sourceSegments?: Segment[];
} & (
  | { stakeCents: number; stakeDollars?: never }
  | { stakeDollars: number | string; stakeCents?: never }
);

export interface PairingPayment {
  kind: BetKind;
  segment: Segment;
  fromPlayerId: string;
  toPlayerId: string;
  cents: number;
}

export interface BetSegmentResult {
  kind: BetKind;
  segment: Segment;
  status: 'disabled' | 'insufficient-entrants' | 'provisional' | 'all-tied' | 'settled';
  finalized: boolean;
  /** Finalized all-participant ties have no payment and remain unresolved. */
  unresolved: boolean;
  stakeCents: number;
  effectiveStakeCents: number;
  /** Hypothetical stake including matching carry; present only when requested. */
  projectedEffectiveStakeCents?: number;
  winnerIds: string[];
  carriedInCents: number;
  carriedOutCents: number;
}

export interface LedgerEntry {
  playerId: string;
  /** Positive = receives; negative = pays. */
  netCents: number;
}

export interface Transfer {
  fromPlayerId: string;
  toPlayerId: string;
  cents: number;
}

export interface SettlementProjection {
  /** Finalized actual pairings plus hypothetical unfinished-segment pairings. */
  pairings: PairingPayment[];
  ledger: LedgerEntry[];
  transfers: Transfer[];
}

export interface Settlement {
  segments: BetSegmentResult[];
  pairings: PairingPayment[];
  ledger: LedgerEntry[];
  /** Exact minimum number of transfers reproducing the net ledger. */
  transfers: Transfer[];
  /** Pass these into the next settlement when carryover is enabled. */
  carryovers: Carryover[];
  /** Display as projected, never use to debit players or advance carryover. */
  projections?: SettlementProjection;
}
