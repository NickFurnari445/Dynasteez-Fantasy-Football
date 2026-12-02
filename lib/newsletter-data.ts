import "server-only";
import { finalGame, lastScored, validWeek } from "./league-results";
import { nflTeamCode } from "./nfl-week";
import { getWeeklyView } from "./odds-data";
import { snapshotStore } from "./odds-history";
import { getCurrentSeasonOdds, getHistoricalPlayerStats, oddsModelVersion, type SeasonResults } from "./sleeper";
import type { NewsletterEvidence } from "./weekly-editorial";

const archive = snapshotStore(process.env.ODDS_HISTORY_DIRECTORY);

export async function getNewsletterEvidence(season: SeasonResults, week: number, current: boolean) {
  const { league } = season;
  const through = lastScored(league);
  const end = league.settings.playoff_week_start;
  const snapshot = (target: number) => archive.getPregame(league.league_id, league.season, oddsModelVersion, target)
    .catch(() => null);
  const active = current && league.status === "in_season" && !season.data.league.error;
  const livePreview = active && week > through && (week === season.data.week || week === season.data.state.data?.week);
  const liveFutures = active && week === through + 1 && through > 0 && through < end;
  const finalRecap = week - 1 <= through && season.weeks.find(row => row.week === week - 1)?.games.some(finalGame);
  const [currentLines, preview, recap, snapshots, odds, stats] = await Promise.all([
    livePreview ? getWeeklyView(week, true) : null,
    livePreview || !archive.enabled ? null : snapshot(week),
    archive.enabled ? snapshot(week - 1) : null,
    archive.enabled ? archive.list(league.league_id, league.season, oddsModelVersion).catch(() => []) : [],
    liveFutures ? getCurrentSeasonOdds() : null,
    finalRecap ? getHistoricalPlayerStats(league.season, week - 1) : null,
  ]);
  const currentSnapshot = snapshots.find(entry => entry.week === week - 1);
  const earlierSnapshot = snapshots.find(entry => entry.week === week - 2);
  const participants = new Set(season.bracket.filter(game => game.p == null || game.p === 1)
    .flatMap(game => [game.t1, game.t2, game.w, game.l])
    .filter((id): id is number => typeof id === "number" && season.data.teams.some(team => team.id === id)));
  const officialPlayoffs = validWeek(end) && week >= end && through >= end - 1 && participants.size === league.settings.playoff_teams ?
    Object.fromEntries(season.data.teams.map(team => [team.id, participants.has(team.id)])) : undefined;
  return {
    previewLines: currentLines?.result?.lines ?? currentLines?.archived?.lines ?? preview?.lines,
    previewPlayers: currentLines?.pregamePlayers ?? currentLines?.archived?.players ?? preview?.players,
    recapLines: recap?.lines, recapPlayers: recap?.players, officialPlayoffs,
    recapRoles: stats?.data ? Object.fromEntries(stats.data.map(entry => [entry.player_id, {
      position: entry.player?.position, club: entry.team ? nflTeamCode(entry.team) : undefined,
    }])) : undefined,
    playoffOdds: odds?.playoffOdds, futures: currentSnapshot?.futures ?? odds?.futures,
    priorFutures: earlierSnapshot?.futures,
  } satisfies NewsletterEvidence;
}
