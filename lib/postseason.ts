import { bracketDecided, bracketRows, lastScored, scoreCents, type BracketGame, type Game } from "./league-results";
import type { League, Matchup, NflState, Team } from "./sleeper-types";

// The handbook specifies two legs but no dates or tie rule. Confirm per league ID
// before awarding picks. Week 15 pairings support this provisional opening window.
type Rules = { weeks: [number, number]; confirmed: boolean; tiebreak: "higherSeed" | null };
const overrides: Record<string, Rules> = {};
export function consolationRules(league: League): Rules {
  return overrides[league.league_id] ?? { weeks: [15, 16], confirmed: false, tiebreak: null };
}

export function phase(league: League, state: NflState | null) {
  if (lastScored(league) >= 14 || league.status === "complete") return "Playoffs";
  if (state?.season === league.season && state.season_type === "regular" && state.week >= 1 && !["pre_draft","drafting"].includes(league.status))
    return state.week >= 10 ? "Playoff Picture" : null;
  return "previous";
}

export function seedOrder(teams: Team[], through: number) {
  if (teams.length !== 10 || new Set(teams.map(t => t.id)).size !== 10 ||
      teams.some(t => t.wins == null || t.losses == null || t.ties == null ||
        t.wins + t.losses + t.ties !== Math.min(14, through) || t.pointsFor == null || t.pointsAgainst == null)) return [];
  const compare = (a: Team, b: Team) => (2*b.wins! + b.ties!) - (2*a.wins! + a.ties!) ||
    b.pointsFor! - a.pointsFor! || b.pointsAgainst! - a.pointsAgainst!;
  const sorted = [...teams].sort(compare);
  return sorted.some((t,i) => i && !compare(t, sorted[i-1])) ? [] : sorted;
}

type Slot = { round: number; place?: number; a?: number; b?: number; game?: BracketGame; conflict: boolean };
export function championshipSlots(ids: number[], draw: BracketGame[], through: number) {
  const slots: Slot[] = [];
  function pair(round: number, a?: number, b?: number, place?: number) {
    const candidates = draw.filter(g => g.r === round && (g.p ?? undefined) === place);
    const matches = candidates.filter(g => a && b && [g.t1,g.t2].includes(a) && [g.t1,g.t2].includes(b));
    const game = matches.length === 1 ? matches[0] : undefined;
    const conflict = !!(a && b && !game && candidates.some(g => g.t1 && g.t2 && [g.t1,g.t2].some(id => id === a || id === b)));
    slots.push({round, a, b, place, game, conflict});
    return game && bracketDecided(game) && through >= 14 + round ? game : undefined;
  }
  const first = [pair(1,ids[2],ids[5]), pair(1,ids[3],ids[4])];
  const reseeded = first.every(Boolean) ? first.map(g => g!.w!).sort((a,b) => ids.indexOf(b)-ids.indexOf(a)) : [];
  const left = pair(2, ids[0], reseeded[0]);
  const right = pair(2, ids[1], reseeded[1]);
  if (draw.some(g => g.p === 5)) pair(2,first[0]?.l ?? undefined,first[1]?.l ?? undefined,5);
  pair(3,left?.w ?? undefined,right?.w ?? undefined,1);
  if (draw.some(g => g.p === 3)) pair(3,left?.l ?? undefined,right?.l ?? undefined,3);
  return slots;
}

export function playoffDraw(league: League, teams: Team[], week: number, entries: Matchup[], draw: BracketGame[]) {
  const through = lastScored(league);
  const ids = through >= 14 ? seedOrder(teams, through).map(t => t.id) : [];
  const round = week - 14;
  const slots = championshipSlots(ids, draw, through);
  const official = slots.flatMap(s => s.game ? [s.game] : []);
  const {weeks:legs,confirmed} = consolationRules(league);
  const custom = ids.length && legs.includes(week) ? [6,8].map(i => ({r:round,m:i,t1:ids[i],t2:ids[i+1]})) : [];
  const slate = bracketRows(round, entries, official, custom, new Set(ids));
  if (round === 1 && ids.length && slots.slice(0,2).every(s => s.game)) {
    slate.byes = ids.slice(0,2);
    for (const roster_id of slate.byes) if (!slate.rows.some(r => r.roster_id === roster_id))
      slate.rows.push({roster_id, matchup_id:null});
  }
  for (const [key,label] of slate.labels) if (label === "Consolation")
    slate.labels.set(key, "Consolation · " + (confirmed ? "" : "provisional ") + "leg " + (legs.indexOf(week)+1) + " of 2");
  slate.complete = !!ids.length && slots.filter(s => s.round === round).every(s => s.game) &&
    slate.labels.size === slots.filter(s => s.round === round).length + custom.length;
  return slate;
}

export function aggregate(games: (Game | undefined)[], ids: number[], rules: Rules) {
  const totals = ids.map(id => {
    const values = games.filter(g => g && (g.status === "live" || g.status === "final")).map(g => g!.scores[g!.sides.indexOf(id)]);
    return values.length && !games.some(g => !g || g.status === "pending") && values.every(v => v != null) ? values.reduce<number>((s,v) => s+scoreCents(v!),0)/100 : null;
  });
  const [a,b] = totals;
  const complete = games.length === 2 && games.every((g,i) => g?.week === rules.weeks[i] && g.status === "final");
  const winner = complete && rules.confirmed && a != null && b != null ?
    a === b ? rules.tiebreak ? ids[0] : null : ids[Number(b>a)] : null;
  return { totals, complete, winner };
}
