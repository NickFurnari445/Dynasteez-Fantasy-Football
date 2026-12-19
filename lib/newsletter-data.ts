import "server-only";
import { finalGame, lastScored, validWeek } from "./league-results";
import { nflTeamCode } from "./nfl-week";
import { getWeeklyView, weeklyHistory, history as archive } from "./odds-data";
import { getCurrentSeasonOdds, getHistoricalPlayerStats, priorTrades, oddsModelVersion, type SeasonResults } from "./sleeper";
import type { NewsletterEvidence } from "./weekly-editorial";

export async function getNewsletterEvidence(season: SeasonResults, week: number, current: boolean) {
  const { league } = season;
  const through = lastScored(league);
  const end = league.settings.playoff_week_start;
  const snapshot = (target: number) => archive.getPregame(league.league_id, league.season, oddsModelVersion, target)
    .catch(() => null);
  const active = current && ["in_season","post_season"].includes(league.status ?? "") && !season.data.league.error;
  const livePreview = active && week > through && (week === season.data.week || week === season.data.state.data?.week);
  const liveFutures = active && week === through + 1 && through > 0 && through < end;
  const finalRecap = week - 1 <= through && season.weeks.find(row => row.week === week - 1)?.games.some(finalGame);
  const [currentLines, preview, recap, snapshots, odds, stats, trades] = await Promise.all([
    livePreview ? getWeeklyView(week, true) : null,
    livePreview || !archive.enabled ? null : snapshot(week),
    archive.enabled ? snapshot(week - 1) : null,
    weeklyHistory.enabled ? weeklyHistory.list(league.league_id, league.season).catch(() => []) : [],
    liveFutures ? getCurrentSeasonOdds() : null,
    finalRecap ? getHistoricalPlayerStats(league.season, week - 1) : null,
    finalRecap ? priorTrades(league.league_id, week - 1) : undefined,
  ]);
  const currentSnapshot = snapshots.find(entry => entry.week === week);
  const earlierSnapshot = snapshots.find(entry => entry.week === week - 1);
  const participants = new Set(season.bracket.filter(game => game.p == null || game.p === 1)
    .flatMap(game => [game.t1, game.t2, game.w, game.l])
    .filter((id): id is number => typeof id === "number" && season.data.teams.some(team => team.id === id)));
  const officialPlayoffs = validWeek(end) && week >= end && through >= end - 1 && participants.size === league.settings.playoff_teams ?
    Object.fromEntries(season.data.teams.map(team => [team.id, participants.has(team.id)])) : undefined;
  return {
    trades, previewLines: currentLines?.result?.lines ?? currentLines?.archived?.lines ?? preview?.lines ?? currentSnapshot?.pregame?.lines,
    previewPlayers: currentLines?.pregamePlayers ?? currentLines?.archived?.players ?? preview?.players ?? currentSnapshot?.pregame?.players,
    recapLines: recap?.lines ?? earlierSnapshot?.pregame?.lines,
    recapPlayers: recap?.players ?? earlierSnapshot?.pregame?.players, officialPlayoffs,
    recapRoles: stats?.data ? Object.fromEntries(stats.data.map(entry => [entry.player_id, {
      position: entry.player?.position, club: entry.team ? nflTeamCode(entry.team) : undefined,
    }])) : undefined,
    playoffOdds: odds?.playoffOdds, futures: currentSnapshot?.futures ?? odds?.futures,
    priorFutures: earlierSnapshot?.futures,
  } satisfies NewsletterEvidence;
}
