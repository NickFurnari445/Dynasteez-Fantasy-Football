import { scoreCents } from "./league-results";
import { numeric } from "./sleeper-model";
import type { Matchup, Players } from "./sleeper-types";

const flex: Record<string, string[]> = {
  FLEX: ["RB", "WR", "TE"], SUPERFLEX: ["QB", "RB", "WR", "TE"],
  REC_FLEX: ["WR", "TE"], WRRB_FLEX: ["WR", "RB"], IDP_FLEX: ["DL", "LB", "DB", "DE", "DT", "CB", "S"],
  DL: ["DL", "DE", "DT"], DB: ["DB", "CB", "S"],
};
export const startingSlots = (positions: string[] = []) =>
  positions.filter(slot => !["BN", "IR", "TAXI"].includes(slot));

export function slotEligible(slot: string, positions: string[]) {
  return (flex[slot === "SUPER_FLEX" ? "SUPERFLEX" : slot] ?? [slot]).some(position => positions.includes(position));
}

export type PregameRoster = {
  active: string[];
  starters: string[];
  positions: Record<string, string[]>;
  asOf?: number;
  locks?: Record<string, number>;
};
export type PregamePlayers = {
  rosters: Record<number, PregameRoster>;
  projections: Record<string, number>;
  clubs?: Record<string, string>;
  injuries?: Record<string, string>;
  byeTeams?: string[];
};

// Rectangular minimum-cost assignment. Each candidate column can fill at most one slot.
function assign(costs: number[][]) {
  const n = costs.length;
  const m = costs[0].length;
  if (m < n) return null;
  const u = Array<number>(n + 1).fill(0);
  const v = Array<number>(m + 1).fill(0);
  const matched = Array<number>(m + 1).fill(0);
  const parent = Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    matched[0] = i;
    let column = 0;
    const best = Array<number>(m + 1).fill(Infinity);
    const used = Array<boolean>(m + 1).fill(false);
    do {
      used[column] = true;
      const row = matched[column];
      let delta = Infinity;
      let next = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cost = costs[row - 1][j - 1] - u[row] - v[j];
        if (cost < best[j]) {
          best[j] = cost;
          parent[j] = column;
        }
        if (best[j] < delta) {
          delta = best[j];
          next = j;
        }
      }
      if (!Number.isFinite(delta)) return null;
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[matched[j]] += delta;
          v[j] -= delta;
        } else best[j] -= delta;
      }
      column = next;
    } while (matched[column]);
    do {
      const previous = parent[column];
      matched[column] = matched[previous];
      column = previous;
    } while (column);
  }
  const solution = Array<number>(n);
  matched.forEach((row, column) => { if (row) solution[row - 1] = column - 1; });
  return solution;
}

export function analyzeLineup(row: Matchup, positions: string[] | undefined, players: Players | null | undefined,
  deficit: number | null, pregame?: PregameRoster, projections?: Record<string, number>) {
  const slots = startingSlots(positions);
  const starters = row.starters ?? [];
  if (!slots.length || starters.length !== slots.length || !row.players) return null;
  const occupied = starters.filter(id => id && id !== "0");
  if (new Set(occupied).size !== occupied.length) return null;
  const actual = starters.map((id, i) => id && id !== "0"
    ? numeric(row.starters_points?.[i]) ?? numeric(row.players_points?.[id]) : 0);
  if (actual.some(score => score === null)) return null;
  const ids = [...new Set(row.players)].filter(id => id && id !== "0");
  const bench = ids.filter(id => !occupied.includes(id) && (!pregame || pregame.active.includes(id)));
  const candidates = [...occupied, ...bench, ...slots.map((_, i) => `empty:${i}`)];
  const scores = candidates.map((id, i) => i < occupied.length ? actual[starters.indexOf(id)] :
    id.startsWith("empty:") ? 0 : numeric(row.players_points?.[id]));
  const known = (id: string) => pregame?.positions[id] ?? players?.[id]?.fantasy_positions ??
    (players?.[id]?.position ? [players[id].position!] : []);
  const locked = (id: string) => !!pregame && pregame.asOf !== undefined && numeric(pregame.locks?.[id]) !== null &&
    pregame.locks![id] <= pregame.asOf;
  const legal = (id: string, i: number) => id === starters[i] || (!locked(starters[i]) &&
    (id === `empty:${i}` || (!locked(id) && !id.startsWith("empty:") && slotEligible(slots[i], known(id)))));
  const actualCents = actual.reduce<number>((sum, score) => sum + scoreCents(score!), 0);
  const verified = !!pregame && occupied.every(id => pregame.active.includes(id)) &&
    pregame.active.every(id => ids.includes(id) || occupied.includes(id)) &&
    occupied.every(id => pregame.positions[id]?.length) &&
    bench.every(id => pregame.positions[id]?.length && numeric(row.players_points?.[id]) !== null);
  // Empty slots are distinct. Do not replace a scored starter with a vacancy when
  // reporting lineup decisions, even when that starter scored negative points.
  const costs = slots.map((_, i) => candidates.map((id, j) =>
    scores[j] === null || !legal(id, i) || (id.startsWith("empty:") && starters[i] && starters[i] !== "0")
      ? Infinity : -scoreCents(scores[j]!) * (slots.length + 1) + Number(id !== starters[i] && !id.startsWith("empty:"))));
  const assignment = assign(costs);
  if (!assignment) return null;
  const optimalIds = assignment.map(j => candidates[j].startsWith("empty:") ? "0" : candidates[j]);
  const optimalCents = assignment.reduce((sum, j) => sum + scoreCents(scores[j]!), 0);
  const gain = (optimalCents - actualCents) / 100;
  const flips = (delta: number) => deficit !== null && scoreCents(delta) > scoreCents(deficit);
  const changes = optimalIds.flatMap((id, i) => id !== (starters[i] || "0") ? [{ in: id, out: starters[i] || "0", slot: slots[i] }] : []);
  const added = optimalIds.filter(id => id !== "0" && !occupied.includes(id));
  const removed = occupied.filter(id => !optimalIds.includes(id));
  const substitutions = bench.flatMap(id => {
    const score = numeric(row.players_points?.[id]);
    if (score === null) return [];
    // Moving an incumbent into another eligible slot displaces that starter.
    // A shortest path to each slot represents one bench addition and one exit.
    const paths = new Map<number, number[]>();
    slots.forEach((_, i) => { if (legal(id, i)) paths.set(i, [i]); });
    for (const [from, path] of paths) {
      if (!starters[from] || starters[from] === "0") continue;
      slots.forEach((_, to) => {
        if (!paths.has(to) && legal(starters[from], to)) paths.set(to, [...path, to]);
      });
    }
    return [...paths].map(([i, path]) => {
      const outgoing = starters[i] || "0";
      const slot = slots[i];
      const delta = (scoreCents(score) - scoreCents(actual[i]!)) / 100;
      const projectedIn = numeric(projections?.[id]);
      const projectedOut = outgoing === "0" ? 0 : numeric(projections?.[outgoing]);
      const projectionGap = projectedIn !== null && projectedOut !== null ? projectedIn - projectedOut : null;
      const shifted = path.length > 1;
      const knownChoice = !shifted && !!pregame && pregame.starters[i] === outgoing &&
        slotEligible(slot, pregame.positions[id] ?? []);
      const moves = path.map((to, index) => ({ in: index ? starters[path[index - 1]] : id,
        out: starters[to] || "0", slot: slots[to] }));
      return { in: id, out: outgoing, slot, delta, flips: flips(delta), projectionGap, knownChoice, shifted, moves };
    });
  }).sort((a, b) => b.delta - a.delta || Number(a.shifted) - Number(b.shifted));
  return { actual: actualCents / 100, optimal: optimalCents / 100, gain, optimalIds, changes, added, removed,
    efficiency: optimalCents > 0 && actualCents >= 0 ? actualCents / optimalCents : null, verified, substitutions,
    flips: flips(gain), needsMultiple: flips(gain) && added.length > 1 && !substitutions.some(swap => swap.flips) };
}
