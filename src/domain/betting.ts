import { compareIds, holesForSegment, rankEntries, SEGMENTS } from './scoring';
import type {
  BetConfig, BetKind, BetSegmentResult, Carryover, CarryoverInput, LedgerEntry, PairingPayment,
  RoundResult, Settlement, Stakes, Transfer,
} from './types';

export const DEFAULT_TEAM_STAKES: Readonly<Stakes> = Object.freeze({ front: 5000, back: 5000, '18': 10000 });
export const DEFAULT_INDIVIDUAL_STAKES: Readonly<Stakes> = Object.freeze({ front: 2500, back: 2500, '18': 5000 });

function cents(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Money must be nonnegative safe integer cents');
  return value;
}

function add(a: number, b: number): number {
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new Error('Money exceeds safe integer range');
  return result;
}

/** Exact decimal-dollar conversion; sub-cent precision is rejected, not rounded. */
export function dollarsToCents(amount: number | string): number {
  const text = typeof amount === 'number' ? String(amount) : amount.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Dollars must be nonnegative with at most two decimal places');
  const [whole, fractional = ''] = text.split('.');
  const result = BigInt(whole) * 100n + BigInt(fractional.padEnd(2, '0'));
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Money exceeds safe integer range');
  return Number(result);
}

export function centsToDollars(amount: number): number {
  return cents(amount) / 100;
}

/** Equal split; leftover cents go to lexicographically smallest IDs. */
export function splitCents(amount: number, ids: readonly string[]): { id: string; cents: number }[] {
  cents(amount);
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate split recipient');
  if (ids.length === 0) {
    if (amount > 0) throw new Error('Cannot split money without recipients');
    return [];
  }
  const sorted = [...ids].sort(compareIds);
  const base = Math.floor(amount / sorted.length);
  const remainder = amount % sorted.length;
  return sorted.map((id, index) => ({ id, cents: base + (index < remainder ? 1 : 0) }));
}

/**
 * Exact minimum-transfer netting (exponential in nonzero roster size).
 * First find a maximum zero-sum partition using exact debt-settlement search,
 * then net each component directly from original debtors to original creditors.
 * Thus nobody must act as an intermediary or pay more than their net debt.
 */
export function minimizeTransfers(ledger: readonly LedgerEntry[]): Transfer[] {
  if (new Set(ledger.map(entry => entry.playerId)).size !== ledger.length) throw new Error('Duplicate ledger player');
  ledger.forEach(entry => {
    if (!Number.isSafeInteger(entry.netCents)) throw new Error('Ledger must contain integer cents');
  });
  if (ledger.reduce((sum, entry) => add(sum, entry.netCents), 0) !== 0) throw new Error('Ledger must sum to zero');
  const entries = ledger.filter(entry => entry.netCents !== 0).slice().sort((a, b) => compareIds(a.playerId, b.playerId));
  const balances = entries.map(entry => entry.netCents);
  const memo = new Map<string, Transfer[]>();
  const search = (start: number): Transfer[] => {
    while (start < balances.length && balances[start] === 0) start++;
    if (start === balances.length) return [];
    const key = `${start}:${balances.slice(start).join(',')}`;
    const cached = memo.get(key);
    if (cached) return cached;
    const first = balances[start];
    let best: Transfer[] | undefined;
    const seen = new Set<number>();
    for (let index = start + 1; index < balances.length; index++) {
      const other = balances[index];
      if ((first < 0) === (other < 0) || other === 0 || seen.has(other)) continue;
      seen.add(other);
      balances[index] = add(other, first);
      const candidate: Transfer[] = [{
        fromPlayerId: entries[first < 0 ? start : index].playerId,
        toPlayerId: entries[first < 0 ? index : start].playerId,
        cents: Math.abs(first),
      }, ...search(start + 1)];
      balances[index] = other;
      if (!best || candidate.length < best.length) best = candidate;
      if (other + first === 0) break;
    }
    if (!best) throw new Error('Cannot balance ledger');
    memo.set(key, best);
    return best;
  };
  const partitionEdges = search(0);
  const parent = new Map(entries.map(entry => [entry.playerId, entry.playerId]));
  const root = (id: string): string => {
    const next = parent.get(id)!;
    if (next === id) return id;
    const result = root(next);
    parent.set(id, result);
    return result;
  };
  for (const edge of partitionEdges) parent.set(root(edge.toPlayerId), root(edge.fromPlayerId));
  const groups = new Map<string, LedgerEntry[]>();
  for (const entry of entries) {
    const id = root(entry.playerId);
    const group = groups.get(id) ?? [];
    group.push(entry);
    groups.set(id, group);
  }
  const transfers: Transfer[] = [];
  for (const group of groups.values()) {
    const debtors = group.filter(entry => entry.netCents < 0).map(entry => ({ id: entry.playerId, left: -entry.netCents }));
    const creditors = group.filter(entry => entry.netCents > 0).map(entry => ({ id: entry.playerId, left: entry.netCents }));
    let debtor = 0;
    let creditor = 0;
    while (debtor < debtors.length && creditor < creditors.length) {
      const amount = Math.min(debtors[debtor].left, creditors[creditor].left);
      transfers.push({ fromPlayerId: debtors[debtor].id, toPlayerId: creditors[creditor].id, cents: amount });
      debtors[debtor].left -= amount;
      creditors[creditor].left -= amount;
      if (debtors[debtor].left === 0) debtor++;
      if (creditors[creditor].left === 0) creditor++;
    }
  }
  return transfers.sort((a, b) => compareIds(a.fromPlayerId, b.fromPlayerId) || compareIds(a.toPlayerId, b.toPlayerId));
}

/**
 * Individual: every nonwinner owes one stake, divided among tied winners.
 * Team: every member of a nonwinning team pays EVERY member of a winning
 * team one stake. With k tied winning teams, split the per-winner UNIT stake
 * among those k teams, then pay each member of a team that team's unit share.
 * Winners never pay each other. Uneven winning rosters therefore receive
 * different team totals; this is intentionally player-pair betting, not a
 * fixed team pot. Remainders go by team ID, then player ID for individuals.
 *
 * Finalized all-tied segments make no payments and remain unresolved.
 * Carryover is off by default. When on, their effective stake becomes an
 * additional stake ONLY for the same kind and segment in the NEXT round:
 * team Front R1 -> team Front R2, never Front -> Back or team -> individual.
 * Zero stakes disable a segment and neither consume nor increase carryover.
 * Insufficient entrants also preserve existing carryover without adding a
 * new stake. A carryover is a deferred stake, not escrow; no one is debited
 * until a future non-tied result establishes its losers and winners.
 *
 * Until all entrants complete the required segment with known scoring data,
 * results are provisional: no payments, no carryover consumption/application,
 * and no newly accumulated stake. Live provisional winner IDs remain visible.
 * Configured stakes default to cents; currency:'dollars' converts overrides.
 * Carry-in accepts explicit stakeCents or stakeDollars, with outputs in cents.
 * pairings are per-bet transfers; transfers separately minimizes the net ledger.
 * includeProjections:true additionally computes hypothetical payouts from live
 * scores (including matching pending carry), without changing actual payments
 * or carry state. projections includes finalized payments plus those previews.
 * Individual netStableford (default) ranks high first; netStrokePlay ranks low
 * first. Team bets always use NET Stableford, regardless of individualMetric.
 */
export function settleBets(round: RoundResult, config: BetConfig = {}, carryIn: readonly CarryoverInput[] = []): Settlement {
  const playerIds = round.players.map(player => player.player.id).sort(compareIds);
  if (new Set(playerIds).size !== playerIds.length) throw new Error('Duplicate settlement player');
  const knownPlayers = new Set(playerIds);
  const teamIds = round.teams.map(result => result.team.id);
  if (new Set(teamIds).size !== teamIds.length) throw new Error('Duplicate settlement team');
  const membership = new Set<string>();
  for (const result of round.teams) {
    if (!result.team.playerIds.length) throw new Error('Teams must have at least one player');
    for (const id of result.team.playerIds) {
      if (!knownPlayers.has(id)) throw new Error(`Unknown team player: ${id}`);
      if (membership.has(id)) throw new Error('Players cannot belong to multiple teams');
      membership.add(id);
    }
  }
  if (config.currency !== undefined && config.currency !== 'cents' && config.currency !== 'dollars') throw new Error('Unknown currency');
  if (config.individualMetric !== undefined && config.individualMetric !== 'netStableford' && config.individualMetric !== 'netStrokePlay') {
    throw new Error('Unknown individual metric');
  }
  if (new Set(carryIn.map(carry => `${carry.kind}:${carry.segment}`)).size !== carryIn.length) throw new Error('Duplicate carryover category/segment');
  const incomingCarryovers: Carryover[] = carryIn.map(carry => {
    if (carry.stakeCents !== undefined && carry.stakeDollars !== undefined) throw new Error('Specify cents OR dollars, not both');
    const amount = carry.stakeCents !== undefined ? cents(carry.stakeCents) : dollarsToCents(carry.stakeDollars!);
    if (carry.kind !== 'team' && carry.kind !== 'individual') throw new Error('Unknown carryover kind');
    if (!SEGMENTS.includes(carry.segment)) throw new Error('Unknown carryover segment');
    const sources = carry.sourceSegments ?? [carry.segment];
    if (sources.some(segment => segment !== carry.segment)) throw new Error('Carryover cannot cross segments');
    return { kind: carry.kind, segment: carry.segment, stakeCents: amount, sourceSegments: [...sources] };
  });
  if (!config.carryover && incomingCarryovers.some(carry => carry.stakeCents > 0)) {
    throw new Error('Incoming carryover requires carryover enabled');
  }
  const pairings: PairingPayment[] = [];
  const projectedPairings: PairingPayment[] = [];
  const segments: BetSegmentResult[] = [];
  const carryovers: Carryover[] = [];
  const balances = new Map(playerIds.map(id => [id, 0]));
  const projectedBalances = new Map(playerIds.map(id => [id, 0]));
  const pay = (kind: BetKind, segment: PairingPayment['segment'], from: string, to: string, amount: number, projectedOnly = false) => {
    if (amount === 0) return;
    cents(amount);
    const payment = { kind, segment, fromPlayerId: from, toPlayerId: to, cents: amount };
    if (!projectedOnly) {
      pairings.push(payment);
      balances.set(from, add(balances.get(from)!, -amount));
      balances.set(to, add(balances.get(to)!, amount));
    }
    if (config.includeProjections) {
      projectedPairings.push(payment);
      projectedBalances.set(from, add(projectedBalances.get(from)!, -amount));
      projectedBalances.set(to, add(projectedBalances.get(to)!, amount));
    }
  };
  const kinds: BetKind[] = ['team', 'individual'];
  for (const kind of kinds) {
    const defaults = kind === 'team' ? DEFAULT_TEAM_STAKES : DEFAULT_INDIVIDUAL_STAKES;
    for (const segment of SEGMENTS) {
      const configuredStake = config[kind]?.[segment];
      const stake = configuredStake === undefined ? defaults[segment] :
        config.currency === 'dollars' ? dollarsToCents(configuredStake) : cents(configuredStake);
      const incoming = incomingCarryovers.find(carry => carry.kind === kind && carry.segment === segment);
      let pending = incoming?.stakeCents ?? 0;
      let sources = [...(incoming?.sourceSegments ?? [])];
      const ranking = rankEntries(kind === 'team'
        ? round.teams.map(result => ({ id: result.team.id, score: result.totals[segment].netStableford }))
        : round.players.map(result => ({
          id: result.player.id,
          score: config.individualMetric === 'netStrokePlay'
            ? -result.totals[segment].netStrokePlay : result.totals[segment].netStableford,
        })));
      const winners = ranking.filter(entry => entry.rank === 1).map(entry => entry.id);
      const carriedInCents = pending;
      const entrants = kind === 'team' ? round.players.filter(player => membership.has(player.player.id)) : round.players;
      const requiredHoles = holesForSegment(segment);
      const complete = entrants.every(player => requiredHoles.every(number => {
        const hole = player.holes.find(result => result.hole === number);
        return hole?.completed && hole.netDoubleBogeyCap !== null &&
          !hole.flags.some(flag => flag === 'missing-par' || flag === 'missing-stroke-index' || flag === 'handicap-unavailable');
      }));
      const finalized = stake > 0 && ranking.length >= 2 && complete;
      const effective = stake === 0 ? 0 : finalized ? add(stake, pending) : stake;
      const projectedEffective = config.includeProjections && stake > 0 && ranking.length >= 2 ? add(stake, pending) : 0;
      const applyPayments = (amount: number, projectedOnly = false) => {
        if (kind === 'individual') {
          const shares = splitCents(amount, winners);
          for (const loser of ranking.filter(entry => entry.rank !== 1)) {
            for (const share of shares) pay(kind, segment, loser.id, share.id, share.cents, projectedOnly);
          }
        } else {
          const units = splitCents(amount, winners);
          const losingTeams = round.teams.filter(result => !winners.includes(result.team.id))
            .sort((a, b) => compareIds(a.team.id, b.team.id));
          for (const loserTeam of losingTeams) {
            for (const loser of [...loserTeam.team.playerIds].sort(compareIds)) {
              for (const unit of units) {
                const winnerTeam = round.teams.find(result => result.team.id === unit.id)!;
                for (const winner of [...winnerTeam.team.playerIds].sort(compareIds)) {
                  pay(kind, segment, loser, winner, unit.cents, projectedOnly);
                }
              }
            }
          }
        }
      };
      let status: BetSegmentResult['status'];
      if (stake === 0) {
        status = 'disabled';
      } else if (ranking.length < 2) {
        status = 'insufficient-entrants';
      } else if (!complete) {
        status = 'provisional';
        if (config.includeProjections && winners.length !== ranking.length) applyPayments(projectedEffective, true);
      } else if (winners.length === ranking.length) {
        status = 'all-tied';
        if (config.carryover) {
          pending = effective;
          sources.push(segment);
        }
      } else {
        status = 'settled';
        applyPayments(effective);
        pending = 0;
        sources = [];
      }
      segments.push({
        kind, segment, status, stakeCents: stake, effectiveStakeCents: effective,
        ...(config.includeProjections ? { projectedEffectiveStakeCents: projectedEffective } : {}),
        finalized, unresolved: status === 'all-tied',
        winnerIds: stake === 0 ? [] : winners, carriedInCents, carriedOutCents: pending,
      });
      if (pending > 0) carryovers.push({ kind, segment, stakeCents: pending, sourceSegments: sources });
    }
  }
  const ledger = playerIds.map(playerId => ({ playerId, netCents: balances.get(playerId)! }));
  const settlement: Settlement = { segments, pairings, ledger, transfers: minimizeTransfers(ledger), carryovers };
  if (config.includeProjections) {
    const projectedLedger = playerIds.map(playerId => ({ playerId, netCents: projectedBalances.get(playerId)! }));
    settlement.projections = {
      pairings: projectedPairings, ledger: projectedLedger, transfers: minimizeTransfers(projectedLedger),
    };
  }
  return settlement;
}
