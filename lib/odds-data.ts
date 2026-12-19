import "server-only";
import { cache } from "react";
import path from "node:path";
import { hash } from "node:crypto";
import { getCurrentLeagueData, getCurrentSeasonOdds, getLeagueResults, getNflWeek, getPlayers, getWeeklyMatchups, oddsModelVersion } from "./sleeper";
import { lastScored, seasonGames, validWeek } from "./league-results";
import { nflGameStatus, nflTeamCode } from "./nfl-week";
import { startingSlots, type PregamePlayers } from "./newsletter-lineup";
import { archiveTeams, snapshotStore, weeklyStore } from "./odds-history";
import { scoringStats } from "./playoff-odds";
import { historicalDeviation, lineupTotal, simulateWeekly, starterProjection, type PlayerProfile, type WeeklyProfile } from "./weekly-odds";

const localDirectory = process.env.ODDS_HISTORY_DIRECTORY ?? path.join(process.cwd(), ".dynasteez-odds");
export const history = snapshotStore(localDirectory);
export const weeklyHistory = weeklyStore(localDirectory, process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

export async function captureFutures() {
  if (!weeklyHistory.enabled) throw new Error("Missing snapshot storage");
  const data = await getCurrentLeagueData();
  const league = data.league.data;
  const state = data.state.data;
  if (!league || !state || data.league.error || data.users.error || data.rosters.error || data.state.error)
    throw new Error("League data unavailable");
  const week = state.week;
  const start = league.settings.playoff_week_start;
  const last = start + Math.ceil(Math.log2(league.settings.playoff_teams)) - 1;
  if (!["in_season","post_season"].includes(league.status) || state.season_type !== "regular" || state.season !== league.season ||
    !validWeek(week) || !validWeek(start) || week > last || week !== lastScored(league) + 1 ||
    week <= (league.settings.start_week ?? 1)) return "outside capture window";
  if ((await weeklyHistory.list(league.league_id, league.season)).some(row => row.week === week)) return "already captured";
  const [nfl, model, results] = await Promise.all([getNflWeek(league.season, week, false), getCurrentSeasonOdds(), getLeagueResults()]);
  const season = results.seasons.find(row => row.league.league_id === league.league_id);
  const prior = season?.weeks.find(row => row.week === week - 1);
  const slate = season?.weeks.find(row => row.week === week);
  const futures = model?.futures;
  if (!nfl?.games.length || nfl.sources[0].error || !futures?.markets.champion || !prior?.games.length ||
      prior.source.error || prior.games.some(game => game.status !== "final") || prior.completeDraw === false ||
      !slate?.games.length || slate.source.error || slate.completeDraw === false ||
      (week >= start && (!futures.seedsConfirmed || !season?.bracket.length)))
    throw new Error("Waiting for verified results, draw and markets");
  if (!nfl.games.every(game => nflGameStatus(game.status) === "Upcoming" && Date.parse(game.date) > Date.now())
      || slate.games.some(game => game.status !== "upcoming")) return "pregame window closed";
  // A missing optional lineup feed must never block a verified futures snapshot.
  const weekly = await getWeeklyView(week, true).catch(() => null);
  const pregame = weekly?.pregamePlayers ? { players: weekly.pregamePlayers, lines: weekly.result?.lines ?? {} } : undefined;
  if (nfl.games.some(game => Date.parse(game.date) <= Date.now())) return "pregame window closed";
  const saved = await weeklyHistory.save({ league: league.league_id, season: league.season, week, version: oddsModelVersion,
    at: new Date().toISOString(), futures, pregame, teams: archiveTeams(data.teams, futures) });
  return saved ? "captured" : "already captured";
}

const weeklyCache = new Map<string, ReturnType<typeof simulateWeekly>>();

export const getFuturesView = cache(async () => {
  const data = await getCurrentLeagueData();
  const league = data.league.data;
  const result = await getCurrentSeasonOdds();
  let snapshots: Awaited<ReturnType<typeof weeklyHistory.list>> = [];
  let storageAvailable = weeklyHistory.enabled;
  if (league && storageAvailable) {
    try {
      snapshots = (await weeklyHistory.list(league.league_id, league.season)).map(snapshot => ({
        ...snapshot, pregame: undefined,
      }));
    } catch (error) {
      storageAvailable = false;
      console.warn("[Odds Center] Snapshot storage unavailable", error);
    }
  }
  return { data, futures: result?.futures ?? null, playoffOdds: result?.playoffOdds ?? null, snapshots, storageAvailable };
});

export const getWeeklyView = cache(async (requested?: number, capturePlayers = false, display = false) => {
  const data = await getCurrentLeagueData();
  const league = data.league.data;
  const state = data.state.error ? null : data.state.data;
  const nflWeek = state?.season === league?.season && state?.season_type === "regular" && validWeek(state.week) ? state.week : null;
  const regularEnd = validWeek(league?.settings.playoff_week_start) && ["in_season","post_season"].includes(league?.status ?? "")
    ? league.settings.playoff_week_start - 1 : 0;
  const maximum = Math.min(18, Math.max(data.week ?? 0, league ? lastScored(league) : 0, regularEnd,
    ["in_season","post_season"].includes(league?.status ?? "") ? nflWeek ?? 0 : 0));
  const minimum = league && validWeek(league.settings.start_week) ? league.settings.start_week : 1;
  const weeks = Array.from({ length: Math.max(0, maximum - minimum + 1) }, (_, i) => minimum + i);
  const week = validWeek(requested) && weeks.includes(requested) ? requested : data.week;
  const issues: Record<number,string> = {};
  const base = { issues, fallback: new Set<number>(), reason: "", data, weeks, week, record: null as number | null, result: null as ReturnType<typeof simulateWeekly> | null,
    names: {} as Record<string, string>, archived: null as Awaited<ReturnType<typeof history.getPregame>>,
    pregamePlayers: undefined as PregamePlayers | undefined };
  if (!league || week === null || !weeks.includes(week)) return { ...base, games: [] };
  const source = await getWeeklyMatchups(league.league_id, week);
  const results = week >= league.settings.playoff_week_start ? await getLeagueResults() : null;
  let games = results
    ? results.seasons.find(item => item.league.league_id === league.league_id)?.weeks.find(item => item.week === week)?.games ?? []
    : seasonGames(league, data.state.data, week, source.data ?? [], new Set(data.teams.map(team => team.id)));
  const through = lastScored(league);
  if (history.enabled) {
    base.archived = await history.getPregame(league.league_id, league.season, oddsModelVersion, week).catch(error => {
      console.warn("[Odds Center] Pregame archive unavailable", error);
      return null;
    });
  }
  if (display && weeklyHistory.enabled && !Object.keys(base.archived?.lines ?? {}).length) {
    const saved = (await weeklyHistory.list(league.league_id, league.season).catch(() => []))
      .find(row => row.week === week && row.version === oddsModelVersion);
    if (saved?.pregame) base.archived = { ...saved, ...saved.pregame };
  }
  if (week <= through || (display && week !== nflWeek) || (week !== data.week && week !== nflWeek) || !["in_season","post_season"].includes(league.status)
    || !games.length || data.league.error || source.error || data.state.error || data.rosters.error)
    return { ...base, games, reason: week <= through ? "Final week. No matching pregame snapshot." :
      week !== data.week && week !== nflWeek ? "Lines open during the matchup week." : "Waiting for current standings, scores and schedule." };

  const [nfl, historyData] = await Promise.all([getNflWeek(league.season, week, false), getLeagueResults()]);
  const season = historyData.seasons.find(item => item.league.league_id === league.league_id);
  const final = historyData.seasons.flatMap(item => item.final);
  const record = final.length ? Math.max(...final.flatMap(game => game.scores)) : null;
  // The schedule feed only publishes a calendar date. Stop issuing pregame projections
  // at the start of the first game date if a verified kickoff time is unavailable.
  const earliest = nfl?.games.map(game => Date.parse(game.date));
  const allPregame = nfl && !nfl.sources.some(item => item.error) && earliest?.length
    && earliest.every(date => Number.isFinite(date) && date > Date.now())
    && nfl.games.every(game => nflGameStatus(game.status) === "Upcoming");
  const partial = display && nfl && !nfl.sources.some(item => item.error) &&
    nfl.games.some(g => nflGameStatus(g.status) === "Upcoming") &&
    nfl.games.every(g => ["Upcoming","Live","Final"].includes(nflGameStatus(g.status) ?? ""));
  if ((!allPregame && !partial) || !nfl || !earliest) {
    const statuses = nfl && !nfl.sources[0].error ? nfl.games.map(game => nflGameStatus(game.status)) : [];
    if (statuses.length && statuses.every(status => status === "Final")) {
      games = games.map(game => ({ ...game, status: "pending" }));
    } else if (statuses.some(status => status === "Live" || status === "Final")) {
      games = games.map(game => ({ ...game, status: "live" }));
    }
    return { ...base, games, record, reason: statuses.length && statuses.every(s => s === "Final")
      ? "NFL games finished. Awaiting final fantasy scores." : "No verified schedule or current projections." };
  }

  const projections = new Map<string, number>();
  const positions = new Map<string, string>();
  const names: Record<string, string> = {};
  for (const entry of nfl.projections) {
    const score = starterProjection(entry, entry.player?.position, league.scoring_settings);
    if (score !== null) projections.set(entry.player_id, score);
    if (entry.player?.position) positions.set(entry.player_id, entry.player.position);
    names[entry.player_id] = [entry.player?.first_name, entry.player?.last_name].filter(Boolean).join(" ") || entry.player_id;
  }
  const provider = new Set<string>();
  const finished = new Set<string>();
  if (display) {
    const fixtures = new Map(nfl.games.flatMap(g => [g.home,g.away].map(team => [nflTeamCode(team),g] as const)));
    const entries = new Map(nfl.projections.map(p => [p.player_id,p]));
    for (const row of source.data ?? []) {
      if (row.custom_points != null) issues[row.roster_id] = "Commissioner score override";
      row.starters?.forEach((id,i) => {
        const entry = entries.get(id);
        const fixture = entry?.team && fixtures.get(nflTeamCode(entry.team));
        const status = fixture && nflGameStatus(fixture.status);
        const actual = row.starters_points?.[i] ?? row.players_points?.[id];
        if (status === "Final" && typeof actual === "number" && Number.isFinite(actual)) {
          finished.add(id);
          projections.set(id,actual);
        } else if (status !== "Upcoming" || actual || !fixture) {
          projections.delete(id);
          issues[row.roster_id] = status === "Live" ? "Starter in progress. Remaining points unavailable" : "Unverified starter game or score";
        } else if (!projections.has(id) && entry?.player?.position === "K" && entry.stats.fgm_50p > 0 &&
          Number.isFinite(entry.stats.pts_ppr) && Number.isFinite(entry.stats.fgm) && Number.isFinite(entry.stats.xpm)) {
          provider.add(id);
          projections.set(id,entry.stats.pts_ppr);
        }
      });
    }
  }
  const slots = startingSlots(league.roster_positions).length;
  let pregamePlayers: PregamePlayers | undefined;
  if (allPregame && !display && (capturePlayers || history.enabled && !base.archived) && !data.rosters.error) {
    const directory = await getPlayers();
    if (directory.data && earliest.every(date => date > Date.now())) {
      const catalog = directory.data;
      const asOf = Date.now();
      const rosters: PregamePlayers["rosters"] = {};
      const clubs: Record<string, string> = {};
      const injuries: Record<string, string> = {};
      const nflEntries = new Map(nfl.projections.map(entry => [entry.player_id, entry]));
      const locksByClub = new Map(nfl.games.flatMap(game => [game.home, game.away]
        .map(club => [nflTeamCode(club), Date.parse(game.date)] as const)));
      for (const row of source.data ?? []) {
        const roster = data.teams.find(team => team.id === row.roster_id)?.roster;
        if (!roster?.players || !row.players || !row.starters) continue;
        const active = row.players.filter(id => roster.players!.includes(id) && !roster.reserve?.includes(id) && !roster.taxi?.includes(id));
        const eligibility: Record<string, string[]> = {};
        const locks: Record<string, number> = {};
        for (const id of active) {
          const entry = nflEntries.get(id);
          const primary = entry?.player?.position ?? catalog[id]?.position;
          const team = entry?.team ?? catalog[id]?.team;
          eligibility[id] = catalog[id]?.fantasy_positions ?? (primary ? [primary] : []);
          if (team) {
            clubs[id] = nflTeamCode(team);
            const lock = locksByClub.get(clubs[id]);
            if (lock !== undefined) locks[id] = lock;
          }
          const injury = entry?.player?.injury_status ?? (!directory.error ? catalog[id]?.injury_status : null);
          if (injury) injuries[id] = injury;
        }
        rosters[row.roster_id] = { active, starters: row.starters, positions: eligibility, asOf, locks };
      }
      pregamePlayers = { rosters, projections: Object.fromEntries(projections), clubs, injuries, byeTeams: [...nfl.byeTeams] };
    }
  }
  const samples: Record<number, number[]> = {};
  const playerScores = new Map<string, number[]>();
  for (const game of season?.regular ?? []) {
    if (game.week >= week) continue;
    game.sides.forEach((id, i) => { (samples[id] ??= []).push(game.scores[i]); });
  }
  for (const prior of season?.weeks ?? []) {
    if (prior.week >= week || prior.week > through || prior.source.error) continue;
    for (const row of prior.source.data ?? []) {
      row.starters?.forEach((id, index) => {
        const score = row.starters_points?.[index] ?? row.players_points?.[id];
        if (id !== "0" && typeof score === "number" && Number.isFinite(score)) {
          const list = playerScores.get(id) ?? [];
          list.push(score);
          playerScores.set(id, list);
        }
      });
    }
  }
  const profiles: Record<number, WeeklyProfile> = {};
  const allScores = Object.values(samples).flat();
  const scheduled = new Set(games.flatMap(game => game.sides));
  const seen = new Map<string,number>();
  for (const row of source.data ?? []) {
    if (!scheduled.has(row.roster_id)) continue;
    for (const id of row.starters ?? []) {
      const owner = seen.get(id);
      if (owner && id !== "0") issues[owner] = issues[row.roster_id] = "Duplicate starter assignment";
      seen.set(id,row.roster_id);
    }
  }
  const starters: string[] = [];
  for (const row of source.data ?? []) {
    if (!scheduled.has(row.roster_id)) continue;
    const total = lineupTotal(row.starters, slots, projections);
    if (row.starters?.some(id => provider.has(id))) base.fallback.add(row.roster_id);
    if (total === null) issues[row.roster_id] ??= "Incomplete starters or missing scoring projections";
    if (total !== null && !issues[row.roster_id]) {
      profiles[row.roster_id] = { mean: total, deviation: row.starters!.every(id=>finished.has(id)) ? 0 : historicalDeviation(samples[row.roster_id] ?? [], allScores) };
      starters.push(...row.starters!);
    }
  }
  if (display && !allPregame) {
    games = games.map(g => {
      if (g.sides.every(id => profiles[id]?.deviation === 0)) {
        for (const id of g.sides) issues[id] = "All starters finished. Awaiting official scores";
        return {...g,status:"pending"};
      }
      return g;
    });
  }
  const allTeams = scheduled.size === data.teams.length;
  const playerProfiles: PlayerProfile[] = [];
  if (allTeams && starters.length === slots * data.teams.length && new Set(starters).size === starters.length) {
    const withinPosition = new Map<string, { sumSquares: number; degrees: number }>();
    for (const [id, scores] of playerScores) {
      const position = positions.get(id);
      if (scores.length < 3 || !position) continue;
      const degree = scores.length - 1;
      const group = withinPosition.get(position) ?? { sumSquares: 0, degrees: 0 };
      group.sumSquares += scoringStats(scores).deviation ** 2 * degree;
      group.degrees += degree;
      withinPosition.set(position, group);
    }
    for (const id of starters) {
      const scores = playerScores.get(id) ?? [];
      const position = positions.get(id);
      const own = historicalDeviation(scores, []);
      const group = position ? withinPosition.get(position) : undefined;
      const priorWeight = 3;
      const deviation = own !== null && group && group.degrees - (scores.length - 1) >= 8
        ? Math.sqrt((own ** 2 * (scores.length - 1) + priorWeight * group.sumSquares / group.degrees) / (scores.length - 1 + priorWeight))
        : own;
      if (deviation !== null) playerProfiles.push({ id, mean: projections.get(id)!, deviation });
    }
  }
  const players = playerProfiles.length && playerProfiles.length === starters.length ? playerProfiles : null;
  const key = hash("sha256", JSON.stringify([oddsModelVersion, league.league_id, week,
    games.map(({ id, sides, status }) => [id, sides, status]), profiles, record, players, allTeams]));
  let result = weeklyCache.get(key);
  if (!result) {
    result = simulateWeekly(display ? games.map(g => g.status === "live" ? {...g,status:"upcoming"} : g) : games, profiles, record, players, allTeams, Number.parseInt(key.slice(0, 8), 16));
    if (weeklyCache.size >= 8) weeklyCache.clear();
    weeklyCache.set(key, result);
  }
  if (!display && history.enabled && !base.archived && (Object.keys(result.lines).length || pregamePlayers) && earliest.every(date => date > Date.now())) {
    await history.savePregame({ league: league.league_id, season: league.season, week, version: oddsModelVersion,
      at: new Date().toISOString(), lines: result.lines, players: pregamePlayers }).catch(error => {
      console.warn("[Odds Center] Pregame snapshot unavailable", error);
    });
  }
  return { ...base, games, record, result, names, pregamePlayers };
});
