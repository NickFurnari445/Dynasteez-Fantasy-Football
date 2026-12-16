import { addResult, emptyRecord, finalGame, lastScored, margin, recordLabel, scoreCents, validWeek, winnerIndex, type Game, type Result } from "./league-results";
import { points, playerName, numeric } from "./sleeper-model";
import type { League, Matchup, Players, Team } from "./sleeper-types";
import { analyzeLineup, startingSlots, type PregamePlayers } from "./newsletter-lineup";
import { probabilityLabel } from "./odds-math";
import { scoringStats, type PlayoffOdds } from "./playoff-odds";
import { playoffDimensions, type Futures } from "./season-odds";
import type { WeeklyLine, WeeklyResult } from "./weekly-odds";

export type EditorialSeason = {
  league: League;
  data: { teams: Team[]; uncertain: Set<number> };
  weeks: { byes?: number[]; completeDraw?: boolean; week: number; games: Game[]; source: { data: Matchup[] | null } }[];
  final: Result[];
};

export function weeklyStandings(season: EditorialSeason, through: number) {
  const { league, data: { teams } } = season;
  const start = validWeek(league.settings.start_week) ? league.settings.start_week : 1;
  const playoff = league.settings.playoff_week_start;
  if (!validWeek(playoff) || !teams.length || teams.length !== (league.total_rosters ?? league.settings.num_teams) ||
    league.settings.league_average_match) return [];
  const end = Math.min(through, playoff - 1);
  if (end < start || end > lastScored(league)) return [];
  for (let week = start; week <= end; week++) {
    const games = season.weeks.find(row => row.week === week)?.games ?? [];
    if (games.length * 2 !== teams.length || !games.every(finalGame) ||
      new Set(games.flatMap(game => game.sides)).size !== teams.length) return [];
  }
  return teams.map(team => {
    const games = season.final.filter(game => game.phase === "regular" && game.week <= end && game.sides.includes(team.id))
      .sort((a, b) => a.week - b.week);
    const results = games.map(game => {
      const side = game.sides[0] === team.id ? 0 : 1;
      return { own: scoreCents(game.scores[side]), against: scoreCents(game.scores[1 - side]) };
    });
    const record = results.reduce((record, row) => {
      addResult(record, row.own / 100, row.against / 100);
      return record;
    }, emptyRecord());
    const { wins, losses, ties, cents } = record;
    const against = results.reduce((sum, row) => sum + row.against, 0);
    const run = results.map(row => Math.sign(row.own - row.against)).reverse();
    const endOfRun = run.findIndex(value => value !== run[0]);
    return { team, wins, losses, ties, cents, against, games: games.length, pct: (wins + ties / 2) / games.length,
      streak: run[0] * (endOfRun === -1 ? run.length : endOfRun), record: recordLabel(record) };
  }).sort((a, b) => b.pct - a.pct || b.cents - a.cents || a.team.id - b.team.id).map((row, i, ordered) => ({
    ...row, rank: ordered.findIndex(other => other.pct === ordered[i].pct && other.cents === ordered[i].cents) + 1,
  }));
}

type Standing = ReturnType<typeof weeklyStandings>[number];
export type NewsletterEvidence = {
  trades?: Record<string, number>;
  previewLines?: WeeklyResult["lines"];
  recapLines?: WeeklyResult["lines"];
  previewPlayers?: PregamePlayers;
  recapPlayers?: PregamePlayers;
  recapRoles?: Record<string, { position?: string; club?: string }>;
  playoffOdds?: PlayoffOdds | null;
  futures?: Futures | null;
  priorFutures?: Futures;
  officialPlayoffs?: Record<number, boolean>;
};
type Evidence = NewsletterEvidence;
const icons = { "Team of the Week": "🏆", "Biggest Blowout": "💥", "Nail-Biter": "😬",
  "Tough Luck Award": "💔", "Biggest Upset": "🚨", "Burger of the Week": "🍔", "Cancun Watch": "🌴" };
type AwardTitle = keyof typeof icons;
type AwardEntry = { ids: number[]; stat: string; body: string; player?: string; detail?: string };
type Story = { headline: string; body: string; featured?: boolean; line?: WeeklyLine };
type Starter = ReturnType<typeof starterScores>[number];
type Score = { id: number; score: number };
const list = new Intl.ListFormat("en", { style: "long", type: "conjunction" });
const score = (value: number) => points(value);
const namedPlayer = (players: Players | null | undefined, id: string) =>
  id === "0" ? "an empty slot" : playerName(players?.[id], id);

export function teamName(season: EditorialSeason, id: number) {
  const team = season.data.teams.find(entry => entry.id === id);
  if (!team) return `Roster #${id}`;
  if (team.customName) return team.customName;
  if ((team.customName === null || team.name.toLowerCase() === team.username?.toLowerCase()) &&
    team.manager && !season.data.uncertain.has(id)) return team.manager;
  return team.name;
}

function manager(season: EditorialSeason, id: number) {
  const team = season.data.teams.find(team => team.id === id);
  if (!team?.manager || season.data.uncertain.has(id)) return teamName(season, id);
  const first = team.manager.split(/\s+/)[0];
  return season.data.teams.some(other => other.id !== id && other.manager?.split(/\s+/)[0] === first)
    ? team.manager : first;
}

function pick<T>(key: string, choices: T[]) {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return choices[(hash >>> 0) % choices.length];
}

type Quip = { category: string; text: string };
type Angle = { id: string; copy: string; alternate?: string; headline?: string; weight: number; quips?: Quip[] };
type Headline = { pattern: string; text: string };

function editionWriter(key: string) {
  const phrases = new Set<string>();
  const jokes = new Set<string>();
  const punchlines = new Set<string>();
  const structures = new Set<string>();
  const patterns = new Set<string>();
  const headlines = new Set<string>();
  return {
    phrase(id: string, text: string, fallback = "") {
      if (phrases.has(id)) return fallback;
      phrases.add(id);
      return text;
    },
    joke(category: string, text: string) {
      if (jokes.has(category) || punchlines.has(text)) return "";
      jokes.add(category);
      punchlines.add(text);
      return text;
    },
    observation(story: string, choices: Quip[]) {
      const unused = choices.filter(choice => !jokes.has(choice.category) && !punchlines.has(choice.text));
      if (!unused.length) return "";
      const choice = pick(`${key}/${story}`, unused);
      jokes.add(choice.category);
      punchlines.add(choice.text);
      return choice.text;
    },
    structure<T extends string>(story: string, options: T[]): T {
      const unused = options.filter(option => !structures.has(option));
      const choice = pick(`${key}/${story}`, unused.length ? unused : options);
      structures.add(choice);
      return choice;
    },
    headline(options: Headline[], fallback: string) {
      const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
      const choice = options.find(option => !patterns.has(option.pattern) && !headlines.has(normalize(option.text)));
      if (choice) patterns.add(choice.pattern);
      const base = choice?.text ?? fallback;
      let text = base;
      for (let suffix = 2; headlines.has(normalize(text)); suffix++) text = `${base} (${suffix})`;
      headlines.add(normalize(text));
      return text;
    },
  };
}
type Writer = ReturnType<typeof editionWriter>;

const seed = (season: EditorialSeason, game: Game, topic: string) =>
  [season.league.season, game.week, ...game.sides, topic].join("/");
const cutoff = (season: EditorialSeason) => {
  const spots = season.league.settings.playoff_teams;
  return Number.isInteger(spots) && spots > 0 && spots < season.data.teams.length ? spots : null;
};
const priorMeeting = (season: EditorialSeason, game: Game) => season.final.filter(row =>
  row.week < game.week && game.sides.every(id => row.sides.includes(id))).sort((a, b) => b.week - a.week)[0];
const gameLine = (game: Game, lines?: WeeklyResult["lines"]) => {
  const line = lines?.[game.id];
  return line?.rosterIds.every((id, i) => id === game.sides[i]) ? line : undefined;
};
const winsAt = (row: Standing) => 2 * row.wins + row.ties;
const standingsAt = (standings: Standing[], id: number) => standings.find(row => row.team.id === id);
const gamesLeft = (season: EditorialSeason, through: number) => season.league.settings.playoff_week_start - through - 1;

export function playoffContext(season: EditorialSeason, game: Game, a?: Standing, b?: Standing) {
  const spots = cutoff(season);
  const left = gamesLeft(season, game.week - 1);
  return !!(game.phase === "regular" && spots && a && b && left > 0 && left <= 5 &&
    [a, b].every(row => Math.abs(row.rank - (spots + 0.5)) <= 1.5));
}

function race(season: EditorialSeason, standings: Standing[], through: number, evidence: Evidence) {
  const spots = cutoff(season);
  const left = gamesLeft(season, through);
  const byes = spots ? playoffDimensions(spots).byes : 0;
  // Strict record bounds remain true under any points tiebreak or remaining pairing.
  const standard = spots && !season.league.settings.divisions &&
    standings.every(row => !row.team.roster.settings?.division);
  const scheduled = left > 0 && Array.from({ length: left }, (_, i) => through + i + 1).every(week => {
    const ids = season.weeks.find(row => row.week === week)?.games.flatMap(game => game.sides) ?? [];
    return ids.length === standings.length && new Set(ids).size === standings.length;
  });
  return Object.fromEntries(standings.map(row => {
    const id = row.team.id;
    const odds = evidence.playoffOdds?.[id];
    const confirmed = evidence.officialPlayoffs?.[id];
    const others = standings.filter(other => other !== row);
    const ahead = others.filter(other => winsAt(other) > winsAt(row) + 2 * left).length;
    const canCatch = others.filter(other => winsAt(other) + 2 * left >= winsAt(row)).length;
    const strict = standard && scheduled;
    const certified = evidence.futures?.certified.playoffs?.[id];
    const eliminated = confirmed === false || certified === 0 || odds?.status === "eliminated" || odds?.status === "missed" ||
      !!(strict && ahead >= spots);
    const qualified = confirmed === true || certified === 1 || odds?.status === "clinched" || odds?.status === "qualified" ||
      !!(strict && canCatch < spots);
    const bye = !!(standard && byes && ((left <= 0 && season.weeks.find(row => row.week === season.league.settings.playoff_week_start)?.byes?.includes(id)) || (scheduled && canCatch < byes) ||
      (evidence.futures?.seedsConfirmed && evidence.futures.seeds.slice(0, byes).some(seed => seed[id] === 1))));
    const probability = confirmed !== undefined ? Number(confirmed) :
      evidence.futures?.markets.playoffs?.[id] ?? (odds ? odds.percent / 100 : undefined);
    return [id, { eliminated, qualified, bye, probability }];
  }));
}

function starterScores(rows: Matchup[], slots: string[]) {
  return rows.flatMap(row => {
    const seen = new Set<string>();
    return (row.starters ?? []).flatMap((id, index) => {
      const score = numeric(row.starters_points?.[index]) ?? numeric(row.players_points?.[id]);
      if (!id || id === "0" || seen.has(id) || score === null) return [];
      seen.add(id);
      return [{ id, roster: row.roster_id, slot: slots[index], score }];
    });
  });
}

function historicalSamples(season: EditorialSeason, before: number) {
  const samples = new Map<string, number[]>();
  const slots = startingSlots(season.league.roster_positions);
  for (const week of season.weeks) {
    if (week.week >= before) continue;
    const finalIds = new Set(week.games.filter(finalGame).flatMap(game => game.sides));
    for (const player of starterScores((week.source.data ?? []).filter(row => finalIds.has(row.roster_id)), slots)) {
      const entry = samples.get(player.id) ?? [];
      entry.push(player.score);
      samples.set(player.id, entry);
    }
  }
  return samples;
}

function stumbles(starters: Starter[], pregame: PregamePlayers | undefined, history: Map<string, number[]>, players: Players | null | undefined) {
  return starters.flatMap(player => {
    if (!players?.[player.id]) return [];
    const projected = numeric(pregame?.projections[player.id]);
    const samples = history.get(player.id) ?? [];
    const baseline = projected ?? (samples.length >= 3 ? scoringStats(samples).mean : null);
    if (baseline === null || baseline < 8 || baseline - player.score < (projected === null ? 9 : 6)) return [];
    return [{ ...player, projected, baseline, drop: baseline - player.score }];
  }).sort((a, b) => b.drop - a.drop);
}

function lineupAngle(season: EditorialSeason, game: Result, i: number, row: Matchup | undefined,
  players: Players | null | undefined, evidence?: PregamePlayers) {
  if (!row) return null;
  const deficit = (scoreCents(game.scores[1 - i]) - scoreCents(game.scores[i])) / 100;
  const result = analyzeLineup(row, season.league.roster_positions, players,
    deficit > 0 && (row.custom_points == null || row.custom_points === row.points) ? deficit : null,
    evidence?.rosters[row.roster_id], evidence?.projections);
  if (!result?.verified) return null;
  const team = teamName(season, row.roster_id);
  const name = manager(season, row.roster_id);
  const player = (id: string) => namedPlayer(players, id);
  const favorable = result.substitutions.find(swap => swap.knownChoice && (swap.projectionGap ?? 0) >= 4 && swap.delta >= 6);
  const swap = favorable?.flips ? favorable : result.substitutions.find(entry => entry.flips) ?? favorable ?? result.substitutions[0];
  if (swap?.flips) {
    if (swap.knownChoice && (swap.projectionGap ?? 0) >= 4 && swap.out !== "0") return {
      priority: 5, pattern: "projected-sit", headline: `${team} Packed for Different Weather Than the ${player(swap.in)} Forecast`,
      quips: [
        { category: "ignored-forecast", text: `The projection for ${player(swap.in)} came with a heads-up. The box score came with a bill.` },
        { category: "upside-tax", text: `There’s a price for fading ${player(swap.in)}. This week it was a win.` },
      ],
      copy: `${player(swap.in)} was projected ${score(swap.projectionGap!)} points higher than ${player(swap.out)} in the same slot. The swap was worth ${score(swap.delta)} on the scoreboard and would have flipped the result for ${name}.`,
    };
    const incoming = player(swap.in);
    const outgoing = player(swap.out);
    const defensible = (swap.projectionGap ?? 0) <= -3 && swap.knownChoice;
    return { priority: 4, pattern: swap.shifted ? "flex-flip" : "player-flip",
      headline: swap.shifted ? `${team} Had ${score(swap.delta)} Points Hiding in the Flex` : `${incoming} Turned the Bench Into the Main Event`,
      quips: defensible ? [
        { category: "good-process-bad-outcome", text: `${outgoing} had the better projection. Fantasy football reserves the right to charge you for doing the reading.` },
      ] : swap.shifted ? [
        { category: "furniture-moving", text: `The extra points were there on paper. Getting ${incoming} into the lineup would have taken some furniture moving.` },
        { category: "lineup-puzzle", text: `The ${incoming} what-if comes with assembly instructions.` },
      ] : [
        { category: "bench-audition", text: `${incoming} made a fairly persuasive case for a promotion from the bench: ${score(swap.delta)} points, footnotes included.` },
        { category: "alternate-scoreboard", text: `Somewhere in the alternate box score, ${incoming} is getting the game ball for ${name}.` },
      ],
      copy: swap.shifted
        ? `Start ${incoming}, slide ${list.format(swap.moves.slice(1).map(move => player(move.in)))} over, and take out ${outgoing}. That’s ${score(swap.delta)} points against a ${score(deficit)}-point loss for ${name}.`
        : `${incoming} outscored ${outgoing} by ${score(swap.delta)}, enough to turn ${name}'s loss into a win with a straight swap.${defensible ? " The starter had the better projection. It was a defensible call." : " Easy to see now, of course."}` };
  }
  if (result.flips && result.added.length && result.removed.length) return {
    priority: 4, pattern: "combined-flip", headline: `${team}’s Bench Countered With ${score(result.gain)} Points`,
    quips: result.gain - deficit < 3 ? [
      { category: "narrow-counterfactual", text: `Even the director’s cut of this lineup wins by only ${score(result.gain - deficit)}. A lot of editing for a very short victory parade.` },
      { category: "committee-comeback", text: `${name} needed a committee to cover ${score(deficit)} points. On paper, the committee barely got it through.` },
    ] : [
      { category: "bench-union", text: `The bench would like the minutes to reflect that it had a plan.` },
      { category: "fixer-upper", text: `Turning ${score(deficit)} points around takes a renovation here. A single coat of ${player(result.added[0])} doesn’t get it done.` },
    ],
    copy: `One move wasn’t going to cover ${name}’s ${score(deficit)}-point loss. In hindsight, sending in ${list.format(result.added.map(player))} for ${list.format(result.removed.map(player))}${result.changes.length > result.added.length ? " with a flex shuffle" : ""} gets back ${score(result.gain)} and flips the result.`,
  };
  if (swap && swap.delta >= 13) return {
    priority: 2, pattern: "bench-gap", headline: `${player(swap.in)} Outscored ${player(swap.out)} by ${score(swap.delta)}`,
    quips: [{ category: "bench-encore", text: `${player(swap.in)} supplied the encore without getting booked for the show.` }],
    copy: `In hindsight, ${player(swap.in)} had ${score(swap.delta)} more to offer than ${player(swap.out)}${swap.shifted ? " if you shuffle the slots" : ""}.`,
  };
  const call = result.substitutions.find(entry => entry.knownChoice && (entry.projectionGap ?? 0) >= 3 && entry.delta <= -12);
  if (call) return { priority: 2, pattern: "good-call", headline: `${team} Kept ${player(call.out)} and the Extra Points`,
    quips: [{ category: "projection-rebuttal", text: `${player(call.out)} filed a ${score(-call.delta)}-point rebuttal to the projection.` }],
    copy: `Credit ${manager(season, row.roster_id)} for sticking with ${player(call.out)}. ${player(call.in)} had the higher pregame projection, but that switch would have cost ${score(-call.delta)} points.` };
  return null;
}

function positionalAngle(group: Starter[], players: Players | null | undefined,
  evidence: Evidence, writer: Writer, key: string) {
  const positions = (entry: Starter) => evidence.recapRoles?.[entry.id]?.position ??
    evidence.recapPlayers?.rosters[entry.roster]?.positions[entry.id]?.[0] ??
    (["QB", "RB", "WR", "TE"].includes(entry.slot) ? entry.slot : undefined);
  const club = (entry: Starter) => evidence.recapRoles?.[entry.id]?.club ?? evidence.recapPlayers?.clubs?.[entry.id];
  const candidates = ["QB", "RB", "WR"].flatMap(position => {
    const entries = group.filter(entry => positions(entry) === position);
    const total = entries.reduce((sum, entry) => sum + entry.score, 0);
    return entries.length > 1 && total >= entries.length * 15 ? [{ position, entries, total }] : [];
  }).sort((a, b) => b.total - a.total);
  const qb = group.find(entry => positions(entry) === "QB" && entry.score >= 18 && club(entry));
  const receiver = qb && group.find(entry => ["TE", "WR"].includes(positions(entry) ?? "") &&
    entry.score >= 13 && club(entry) === club(qb));
  if (qb && receiver) return `The ${namedPlayer(players, qb.id)}–${namedPlayer(players, receiver.id)} stack was worth ${score(qb.score + receiver.score)} points.`;
  const best = candidates[0];
  if (!best) return "";
  const names = list.format(best.entries.map(entry => namedPlayer(players, entry.id)));
  const rooms: Record<string, string> = { QB: "quarterback", RB: "running back", WR: "receiver" };
  const room = rooms[best.position] ?? best.position;
  const delivery = writer.structure(key, ["position-room", "position-players", "position-points", "position-draft", "position-combo"]);
  if (delivery === "position-draft") return `All that draft prep just to watch ${names} put up ${score(best.total)} on you.`;
  if (delivery === "position-combo") return `${score(best.total)} from the ${room} spots alone. Take a bow, ${names}.`;
  if (delivery === "position-room") return `The ${room} room did its part. ${names} were good for ${score(best.total)} between them.`;
  if (delivery === "position-players") return `${names} made life a lot easier with ${score(best.total)} between them.`;
  return `There’s ${score(best.total)} right there from the ${room} room, courtesy of ${names}.`;
}

function standingsAngle(season: EditorialSeason, game: Result, winner: number, before: Standing[], after: Standing[], evidence: Evidence,
  label: typeof teamName) {
  const id = game.sides[winner];
  const old = standingsAt(before, id);
  const next = standingsAt(after, id);
  const loserId = game.sides[1 - winner];
  const losing = standingsAt(after, loserId);
  const losingBefore = standingsAt(before, loserId);
  const spots = cutoff(season);
  const byes = spots ? playoffDimensions(spots).byes : 0;
  if (old && next && spots && game.phase === "regular") {
    const early = race(season, before, game.week - 1, { futures: evidence.priorFutures });
    const late = race(season, after, game.week, evidence);
    if (late[id]?.bye && !early[id]?.bye) return `First round off for ${label(season, id)}. Enjoy the stress-free Sunday.`;
    if (late[id]?.qualified && !early[id]?.qualified) {
      if (evidence.officialPlayoffs?.[id]) return `${label(season, id)} is in as the No. ${next.rank} seed.`;
      return `${label(season, id)} has a playoff spot locked up.`;
    }
    if (late[loserId]?.eliminated && early[loserId] && !early[loserId]?.eliminated)
      return `${label(season, loserId)} is officially out of the playoff race.`;
    if (old.rank > spots && next.rank <= spots) return `That gets ${label(season, id)} above the cut at No. ${next.rank}.`;
    if (old.rank > byes && byes && next.rank <= byes) return `The win leaves ${label(season, id)} in position for a first-round bye at No. ${next.rank}.`;
    if (losing && losingBefore && losingBefore.rank <= spots && losing.rank > spots)
      return `${label(season, loserId)} goes from No. ${losingBefore.rank} to No. ${losing.rank}, below the playoff line. That’s the part of this score that’s going to linger.`;
  }
  const oldTitle = evidence.priorFutures?.markets.champion?.[id];
  const newTitle = evidence.futures?.markets.champion?.[id];
  if (oldTitle !== undefined && newTitle !== undefined && Math.abs(newTitle - oldTitle) >= .025) {
    return `The Odds Center moved ${label(season, id)}’s title odds from ${probabilityLabel(oldTitle)} to ${probabilityLabel(newTitle)} after the result.`;
  }
  if (next && game.phase === "regular" && next.streak >= 3) return `Make that ${next.streak} straight wins for ${label(season, id)}.`;
  if (losing && game.phase === "regular" && losing.streak <= -3) return `That makes ${-losing.streak} straight losses for ${label(season, losing.team.id)}.`;
  if (old && next && game.phase === "regular" && next.rank <= old.rank - 2) return `That’s also enough to get ${label(season, id)} from No. ${old.rank} to No. ${next.rank}.`;
  const prior = priorMeeting(season, game);
  const previousWinner = prior && winnerIndex(prior);
  if (prior && previousWinner != null && prior.sides[previousWinner] !== id) return `Call it payback for Week ${prior.week}, when ${label(season, id)} was on the other end of this matchup.`;
  return "";
}

function compose(writer: Writer, key: string, angles: Angle[], result: string, fallback: string): Story {
  const ranked = angles.sort((a, b) => b.weight - a.weight);
  const headline = writer.headline(ranked.flatMap(angle => angle.headline
    ? [{ pattern: angle.id, text: angle.headline }] : []), fallback);
  let observations = 0;
  const render = (angle: Angle) => {
    const copy = writer.phrase(`body/${angle.id}`, angle.copy, angle.alternate ?? angle.copy);
    const quip = copy && observations < 2 && angle.quips && writer.observation(`${key}/${angle.id}`, angle.quips);
    if (quip) observations++;
    return quip ? `${copy} ${quip}` : copy;
  };
  const lead = ranked[0] && render(ranked[0]);
  const details = ranked.slice(1, 3).map(render);
  const order = writer.structure(key, lead ? ["lead-result", "result-lead", "lead-detail-result", "detail-lead-result", "result-detail-lead"] : ["result-only"]);
  const first = details.shift();
  const body = {
    "lead-result": [lead, result, first, ...details],
    "result-lead": [result, lead, first, ...details],
    "lead-detail-result": [lead, first, result, ...details],
    "detail-lead-result": [first, lead, ...details, result],
    "result-detail-lead": [result, first, ...details, lead],
    "result-only": [result],
  }[order].filter(Boolean).join(" ");
  return { headline, body };
}

export function matchupLuck(board: Score[], id: number) {
  const own = board.find(row => row.id === id);
  if (!own || board.length < 4 || new Set(board.map(row => row.id)).size !== board.length ||
      board.some(row => !Number.isFinite(row.score))) return null;
  const others = board.filter(row => row.id !== id);
  const beaten = others.filter(row => scoreCents(row.score) < scoreCents(own.score)).length;
  const ahead = others.filter(row => scoreCents(row.score) > scoreCents(own.score)).length;
  return { beaten, ahead, total: others.length };
}

export function byeNames(season: EditorialSeason, week: number) {
  const slate = season.weeks.find(row => row.week === week);
  const standings = weeklyStandings(season, week - 1);
  return slate?.byes ? slate.byes.map(id => {
    const rank = standingsAt(standings, id)?.rank;
    return (rank ? '#' + rank + ' ' : '') + teamName(season, id);
  }).sort() : (slate?.source.data ?? []).filter(row => row.matchup_id === null).map(row => teamName(season, row.roster_id));
}

export function recap(season: EditorialSeason, game: Result, players?: Players | null, rows: Matchup[] = [],
  before = weeklyStandings(season, game.week - 1), after = weeklyStandings(season, game.week),
  board: Score[] = [], complete = false, evidence: Evidence = {}, history = historicalSamples(season, game.week),
  writer = editionWriter(seed(season, game, "recap"))): Story {
  const winner = winnerIndex(game);
  const teams = game.sides.map(id => season.data.teams.find(team => team.id === id)?.name ?? teamName(season, id));
  const names = game.sides.map(id => manager(season, id));
  const key = seed(season, game, "story");
  if (winner === null) {
    const tied = score(game.scores[0]);
    return { headline: writer.headline([{ pattern: "tie", text: `${teams.join(" and ")} Split It at ${tied}` }], teams.join(" vs. ")),
      body: `${names.join(" and ")} finished dead even at ${tied}. ${writer.joke("tie-decimals", "Good luck resisting the urge to go looking for one more yard.")}`.trim() };
  }
  const loser = 1 - winner;
  const [win, lose] = [names[winner], names[loser]];
  const [winTeam, loseTeam] = [teams[winner], teams[loser]];
  const [won, lost] = [game.scores[winner], game.scores[loser]];
  const gap = margin(game);
  const final = `${score(won)}–${score(lost)}`;
  const starters = starterScores(rows.filter(row => game.sides.includes(row.roster_id)), startingSlots(season.league.roster_positions))
    .filter(entry => players?.[entry.id]).sort((a, b) => b.score - a.score);
  const winners = starters.filter(entry => entry.roster === game.sides[winner]);
  const star = winners[0];
  const wasted = starters.find(entry => entry.roster === game.sides[loser]);
  const player = (id: string) => namedPlayer(players, id);
  const bench = [loser, winner].map(i => lineupAngle(season, game, i,
    rows.find(row => row.roster_id === game.sides[i]), players, evidence.recapPlayers))
    .sort((a, b) => (b?.priority ?? 0) - (a?.priority ?? 0))[0];
  const unlucky = complete && matchupLuck(board, game.sides[loser]);
  const lucky = complete && matchupLuck(board, game.sides[winner]);
  const lowest = lucky && lucky.ahead === lucky.total - 1;
  const current = standingsAt(after, game.sides[winner]);
  const previous = standingsAt(before, game.sides[winner]);
  const spots = cutoff(season);
  const crossesCut = game.phase === "regular" && !!(spots && current && previous && previous.rank > spots && current.rank <= spots);
  const context = standingsAngle(season, game, winner, before, after, evidence, manager);
  const out = context.includes("out of the playoff race");
  const position = positionalAngle(winners, players, evidence, writer, key + "/position");
  const quiet = winners.filter(entry => entry.score <= 5);
  const flop = stumbles(starters, evidence.recapPlayers, history, players)[0];
  const winRank = standingsAt(before, game.sides[winner])?.rank;
  const loseRank = standingsAt(before, game.sides[loser])?.rank;
  const upset = winRank !== undefined && loseRank !== undefined && winRank - loseRank >= 3;
  const quip = (category: string, text: string, alternateCategory: string, alternate: string) =>
    writer.observation(key + category, [{ category, text }, { category: alternateCategory, text: alternate }]);
  const result = `${win} takes it ${final}.`;
  const options: Headline[] = [];
  const title = (pattern: string, text: string) => options.push({ pattern, text });
  const credit = position ||
    (star && star.score >= 16 ? `${player(star.id)} gave ${win} ${score(star.score)} to work with.` : "");
  let opening = result;
  let middle = credit;
  let ending = context;

  if (bench && bench.priority >= 4) {
    title(bench.pattern, bench.headline);
    opening = pick(key, [
      `${bench.copy} That’s a rough way to read a ${final} win for ${win}.`,
      `${win} gets the W, ${final}. Somebody take the lineup screen away from ${lose}. ${bench.copy}`,
    ]);
    middle = [bench.quips && writer.observation(key + "lineup", bench.quips), credit].filter(Boolean).join(" ");
  } else if (unlucky && unlucky.beaten > unlucky.total / 2) {
    const { beaten, total } = unlucky;
    title("crowded-scoreboard", `${loseTeam} Bought the ${score(lost)}-Point Loss`);
    title("schedule-trap", `${loseTeam} Outscores ${beaten} Teams. The Schedule Has Other Ideas`);
    const delivery = writer.structure(key, ["costly-loss", "schedule-trap", "scoreboard-rank"]);
    opening = delivery === "costly-loss"
      ? `How much does an L cost these days? For ${lose}, apparently ${score(lost)}. That beats ${beaten} of the other ${total} teams, but ${win} put up ${score(won)} and happened to be the one name that mattered.`
      : delivery === "schedule-trap"
        ? `A different draw changes the whole conversation for ${lose}: ${score(lost)} beats ${beaten} of the other ${total}. Unfortunately the one score he actually had to beat was ${win}’s ${score(won)}.`
        : `${win} won ${final}, which makes the rest of the scoreboard a fairly cruel read for ${lose}. He’d have beaten ${beaten} of the other ${total} teams for the exact same work.`;
    middle = wasted && wasted.score >= 19
      ? `And before anyone asks what else ${lose} needed, ${player(wasted.id)} already handed over ${score(wasted.score)}. ${quip("wasted-overtime", `Was ${player(wasted.id)} supposed to clock in for the other team too?`, "schedule-receipt", `${player(wasted.id)} has every right to ask for a refund on those points.`)}`
      : credit;
    ending = ending || quip("expensive-return", "That is a lot of fantasy points to spend on the same thing last place gets for free.", "no-consolation", "The scoring column will remember. The win column has already moved on.");
  } else if (star && star.score >= 22 && evidence.trades?.[star.id] === star.roster) {
    title("trade-return", `${winTeam} Cashes In on the ${player(star.id)} Trade`);
    opening = `Remember when ${win} traded for ${player(star.id)}? Well, ${lose} just got the full sales pitch. ${score(star.score)} from the new guy in a ${final} win.`;
    middle = "";
  } else if (crossesCut && current && !out) {
    title("move-cut", `${winTeam} Takes Playoff Spot No. ${current.rank}`);
    title("playoff-climb", `${winTeam} Rides ${star ? player(star.id) : "the Win"} Across the Cut`);
    const route = writer.structure(key, ["cut-score-first", "cut-stakes-first"]);
    opening = route === "cut-score-first"
      ? `${win} gets the ${final} win over ${lose} and comes out of it in playoff position at No. ${current.rank}. ${position || credit}`
      : `There’s a new name at No. ${current.rank}. ${win} gets above the cut by beating ${lose} ${final}, and the box score makes a pretty convincing case for how. ${position || credit}`;
    middle = wasted && wasted.score >= 19
      ? `Meanwhile, ${lose} got ${score(wasted.score)} from ${player(wasted.id)} and still lost by ${score(gap)}. ${quip("supporting-cast", `It takes a special supporting cast to make ${player(wasted.id)}’s line look like an administrative detail.`, "roster-memo", `${player(wasted.id)} appears to have read a different version of the assignment.`)}`
      : quip("cut-seat", `${win} has a chair above the cut now. I wouldn’t get too attached to the upholstery.`, "bubble-nerves", `Finally, ${win} gets to be the one refreshing the standings from the good side of the line.`);
    ending = context || (current.rank === spots ? `For now, ${win} has the last playoff seat. Everybody behind him can do their own math.` : "");
  } else if (flop && flop.roster === game.sides[loser] && flop.drop > gap && flop.score <= 5 && !out) {
    title("missing-star", `${loseTeam} Needed More Than ${score(flop.score)} From ${player(flop.id)}`);
    const baseline = flop.projected === null ? "average in previous starts" : "pregame projection";
    opening = `${lose} needed another ${score(gap)} just to tie ${win}. ${player(flop.id)}’s ${baseline} was ${score(flop.baseline)}. Actual contribution? ${score(flop.score)}. That one’s going to bother me and it’s not even my team.`;
    middle = "";
  } else if (out && gap < 35) {
    title("knockout", `${loseTeam} Falls ${score(gap)} Points Short`);
    opening = `${win} gets a ${final} win. ${lose} gets to start scouting rookies.`;
    middle = wasted && wasted.score >= 25 ? `${player(wasted.id)} tried to keep this thing alive with ${score(wasted.score)}.` : credit;
  } else if (out || gap >= 35) {
    title(out ? "elimination" : "runaway", out ? `${loseTeam} Runs Out of Playoff Road` : `${winTeam} Leaves ${loseTeam} ${score(gap)} Points Back`);
    if (out) title("elimination-margin", `${score(gap)} Points and the Door Closes on ${loseTeam}`);
    title("runaway-margin", `${winTeam} Makes ${score(won)} Look Routine`);
    const route = writer.structure(key, ["runaway-score", "runaway-margin", "mercy", "second-helping", "receipt-check"]);
    const runner = winners[1];
    const spare = star && runner ? gap - star.score - runner.score : 0;
    opening = wasted && wasted.score >= 30
      ? `${player(wasted.id)} dropped ${score(wasted.score)} for ${lose} and the final margin was still ${score(gap)} the wrong way. Somebody go check on him.`
      : star && runner && spare > 0 && runner.score >= 15 && rows.every(row => row.custom_points == null)
        ? `${win} could’ve spotted ${lose} every point from ${player(star.id)} and ${player(runner.id)} and still won by ${score(spare)}. That’s how bad ${final} was.`
        : ({
          "runaway-score": `${win} put up ${score(won)}. I’d ask ${lose} what went wrong, but we’ve only got one paragraph. Final was ${final}.`,
          "runaway-margin": `A ${score(gap)}-point loss for ${lose}. At least nobody’s staying up for stat corrections on this one. ${win} takes it ${final}.`,
          mercy: `Can we get a mercy rule on the agenda? ${win} just beat ${lose} by ${score(gap)}.`,
          "second-helping": `Getting to ${score(lost)} would’ve been enough for ${win} to tie. Apparently the extra ${score(gap)} was personal.`,
          "receipt-check": `${final}. I checked it twice for you, ${lose}. Yep, ${win} really did win by ${score(gap)}.`,
        })[route];
    const support = position && wasted && wasted.score >= 30
      ? `One player can only do so much when ${win} gets production like this in return. ${position}` : credit;
    middle = support || (wasted && wasted.score >= 30
      ? quip("wasted-stunt", `${player(wasted.id)} did everything short of asking to be counted twice.`, "wasted-backpay", `Imagine explaining this result to ${player(wasted.id)} and starting with “hear me out.”`)
      : quip("lopsided-help", `${lose} could have used a second lineup. Preferably one a little less committed to the first lineup’s approach.`, "margin-understatement", `Calling it a rough week for ${lose} is being rather polite to the numbers.`));
    if (out) ending += " " + quip("elimination-homework", "At least the playoff math has stopped assigning homework.",
      "draft-season", `If ${lose} is opening a bracket now, I’d suggest the rookie draft board instead.`);
  } else if (lucky && lucky.ahead > lucky.total / 2) {
    title("escape", lowest ? `${winTeam} Wins the Race to Second-Last` : `${winTeam} Gets Away With ${score(won)}`);
    const route = writer.structure(key, ["receipt", "draw", "gift"]);
    opening = route === "receipt"
      ? `${win}, delete the league scoreboard and just screenshot the ${final} win. ${lucky.ahead} of the other ${lucky.total} lineups would’ve handed you an L.`
      : route === "draw"
        ? `${lose} managed to make ${score(won)} look like a good week. ${win} loses this thing against ${lucky.ahead} of ${lucky.total} opponents and somehow gets to talk trash.`
        : `${win} owes ${lose} dinner. ${score(won)} was good enough for a win by ${score(gap)}, even with ${lucky.ahead} other teams scoring more.`;
    middle = [flop && flop.score <= 5 ? `${player(flop.id)} chipped in ${score(flop.score)}. Even in this matchup, I’m not sure “chipped in” is doing anybody favors.` : credit,
      quip("fine-print-win", "The standings record the result. Thankfully there’s no box for an explanation.", "softest-landing", "There are gentler ways to ask for a win, but apparently this one works.")].filter(Boolean).join(" ");
  } else if (star && star.score >= 30 && star.score > gap && gap > 5) {
    title("carry", `${winTeam} Gets ${score(star.score)} From ${player(star.id)}`);
    opening = pick(key, [
      `I’d love to give ${win} all the credit here, but ${player(star.id)} went nuclear. Take away those ${score(star.score)} points and ${lose} wins by ${score(star.score - gap)}.`,
      `${lose} would’ve been fine with ${player(star.id)} having a decent week. Unfortunately for him, ${player(star.id)} decided on ${score(star.score)}. ${win} takes it ${final}.`,
      `${player(star.id)} hung ${score(star.score)} on ${lose}. The entire margin was ${score(gap)}. I think we know who gets the game ball from ${win}.`,
    ]);
    middle = "";
  } else if (quiet.length >= 3 && (position || star)) {
    title("group-project", `${winTeam} Wins With ${quiet.length} Starters on Mute`);
    title("quiet-winners", `${winTeam} Gets ${quiet.length} Passenger Seats and a Win`);
    const total = quiet.reduce((sum, entry) => sum + entry.score, 0);
    const passengers = list.format(quiet.map(entry => player(entry.id)));
    const route = writer.structure(key, ["quiet-credit", "quiet-box-score"]);
    opening = route === "quiet-credit"
      ? `${win} wins ${final} over ${lose}, but let’s get a look at who actually did the work. ${passengers} gave him ${score(total)} between them. ${position || credit}`
      : `You’re allowed to look twice at ${win}’s lineup. ${passengers} scraped together ${score(total)}, and ${win} still beat ${lose} ${final}. ${position || credit}`;
    middle = quip("group-project", "That’s a group project in the sense that everybody’s name went on it.", "staffing-problem", `${win} got a win out of a lineup that was clearly short-staffed.`);
    if (context.includes("below the playoff line")) ending = `The result stings more for ${lose}, who slips to No. ${standingsAt(after, game.sides[loser])?.rank} and out of playoff position. Nobody gets to put “their opponent had three quiet starters” in the tiebreakers.`;
  } else {
    const line = gameLine(game, evidence.recapLines);
    const underdog = line && line.sides[winner].projected + 5 <= line.sides[loser].projected;
    if (upset || underdog) {
      title("upset", `${winTeam} Ruins ${loseTeam}’s Billing`);
      opening = `${upset ? `No. ${loseRank} against No. ${winRank} looked straightforward in the standings.` : `The Odds Center had ${win} as the underdog.`} That was before ${win} made it ${final} and gave ${lose} a result those numbers couldn’t explain away.`;
      middle = credit || quip("seeding-discount", "Turns out the better number next to your name is worth exactly nothing in the box score.", "upset-receipt", `${win} took one look at the billing and apparently decided to rewrite it.`);
    } else if (wasted && wasted.score >= 25) {
      title("wasted-star", `${player(wasted.id)} Gives ${loseTeam} ${score(wasted.score)} and Gets an L`);
      opening = `What else was ${player(wasted.id)} supposed to do for ${lose}? ${score(wasted.score)} points looks like more than enough of a contribution, right up until ${win} walks out with the ${final} win.`;
      middle = credit;
    } else if (gap <= 5) {
      title("thin-margin", `${winTeam} Keeps ${loseTeam} ${score(gap)} Points Short`);
      opening = `${win} squeaks past ${lose}, ${final}. At ${score(gap)} points apart, I wouldn’t blame either of them for finding a different play to obsess over.`;
    } else if (star && star.score >= 16) {
      title("impact-player", `${player(star.id)} Gives ${winTeam} Room to Breathe`);
      opening = `Start with ${player(star.id)} if you’re wondering how ${win} got to ${score(won)}. That’s ${score(star.score)} from one spot in a ${final} win over ${lose}.`;
      middle = position && !position.includes(player(star.id)) ? position : "";
    }
  }

  if (bench && bench.priority < 4 && (bench.pattern === "good-call" || !middle)) middle = [middle, bench.copy].filter(Boolean).join(" ");
  if (flop && flop.score <= 5 && !middle && !opening.includes(player(flop.id)) && !lowest) {
    const person = manager(season, flop.roster);
    const reference = flop.projected === null ? "his prior-start average" : "his pregame projection";
    const extra = `${person} got ${score(flop.score)} from ${player(flop.id)}, down from ${score(flop.baseline)} on ${reference}. ${quip("numbers-doing-work", "The decimal places are doing a lot of work making that look like production.", "lineup-rent", `I’d have a hard time charging ${player(flop.id)} for taking up a whole starting spot there.`)}`;
    middle = extra;
  }
  if (game.bracket === "Consolation") ending = consolationStakes(game, before);
  if (game.advanced === game.sides[winner] && game.bracket === "Championship playoffs")
    ending = writer.phrase("title-race", `${win} moves on. ${lose} is out of the title race.`, `The trophy’s still in play for ${win}. ${lose} is playing for placement now.`);
  if (game.advanced === game.sides[winner] && game.bracket === "Championship final") ending = `That’s the trophy for ${win}.`;
  return { headline: writer.headline(options.filter(option => option.text.includes(winTeam) || option.text.includes(loseTeam)), `${winTeam} ${score(won)}, ${loseTeam} ${score(lost)}`),
    body: [opening, middle, ending].filter(Boolean).join(" ").replace(/ {2,}/g, " ").trim() };
}

function previewMarket(season: EditorialSeason, game: Game, evidence: Evidence) {
  const line = gameLine(game, evidence.previewLines);
  const snapshot = evidence.previewPlayers;
  if (!line || !snapshot) return line;
  const slots = startingSlots(season.league.roster_positions).length;
  return game.sides.every(id => {
    const roster = snapshot.rosters[id];
    return slots > 0 && roster?.starters.length === slots && new Set(roster.starters).size === slots &&
      roster.starters.every(player => player !== "0" && roster.active.includes(player) &&
        numeric(snapshot.projections[player]) !== null &&
        !snapshot.byeTeams?.includes(snapshot.clubs?.[player] ?? "") &&
        !["OUT", "DOUBTFUL", "IR", "INACTIVE", "PUP", "SUSPENDED"].includes(snapshot.injuries?.[player]?.toUpperCase() ?? ""));
  }) ? line : undefined;
}

export function preview(season: EditorialSeason, game: Game, standings = weeklyStandings(season, game.week - 1),
  evidence: Evidence = {}, players?: Players | null, writer = editionWriter(seed(season, game, "preview"))): Story {
  const names = game.sides.map(id => teamName(season, id));
  const [first, second] = game.sides.map(id => manager(season, id));
  const people = [first, second];
  const [a, b] = game.sides.map(id => standingsAt(standings, id));
  const prior = priorMeeting(season, game);
  const previousWinner = prior && winnerIndex(prior);
  const left = gamesLeft(season, game.week - 1);
  const slots = cutoff(season);
  const byes = slots ? playoffDimensions(slots).byes : 0;
  const statuses = race(season, standings, game.week - 1, evidence);
  const line = previewMarket(season, game, evidence);
  const angles: Angle[] = [];
  const alive = (row: Standing) => !statuses[row.team.id]?.eliminated;
  if (a && b && game.phase === "regular") {
    const mustWin = slots && left === 1 && !season.league.settings.divisions &&
      standings.every(row => !row.team.roster.settings?.division) && [a, b].find(row => alive(row) &&
        !statuses[row.team.id]?.qualified && standings.filter(other => other !== row && winsAt(other) > winsAt(row)).length >= slots);
    if (mustWin) {
      const name = teamName(season, mustWin.team.id);
      angles.push({ id: "must-win", weight: 100, headline: `${name} Can’t Afford a Loss`,
        copy: `There’s no clever tiebreaker argument for ${manager(season, mustWin.team.id)} if he loses. At least ${slots} teams would have better records.` });
    } else if (alive(a) && alive(b) && playoffContext(season, game, a, b)) {
      angles.push({ id: "bubble", weight: 90, headline: `No. ${a.rank} ${names[0]} Meets No. ${b.rank} ${names[1]} at the Cutoff`,
        copy: `${first} and ${second} are both within reach of the last playoff spot with ${left} games to go. I’d rather have the head-to-head win than spend the week rooting for help.`,
        quips: [{ category: "bubble-favor", text: "The nice thing about playing the guy near you in the standings is you finally get to do some of your own scoreboard watching." }] });
    } else if (byes && left > 0 && left <= 4 && Math.max(a.rank, b.rank) <= byes + 2 &&
      ![a, b].every(row => statuses[row.team.id]?.bye)) {
      angles.push({ id: "bye-race", weight: 88, headline: `${names.join(" and ")} Have a Bye to Play For`,
        copy: `${first} and ${second} are No. ${a.rank} and No. ${b.rank} with ${left} games left and ${byes} byes available. Think of this as a shot at taking a whole week of playoff nonsense off the calendar.` });
    }
    const streak = [a, b].filter(row => Math.abs(row.streak) >= 3).sort((x, y) => Math.abs(y.streak) - Math.abs(x.streak))[0];
    if (streak) {
      const who = teamName(season, streak.team.id);
      const against = names[Number(streak.team.id === a.team.id)];
      angles.push({ id: streak.streak > 0 ? "win-run" : "loss-run", weight: 64 + Math.abs(streak.streak),
        headline: streak.streak > 0 ? `${who} Brings a ${streak.streak}-Game Win Streak to ${against}` : `${who} Looks to Stop a ${-streak.streak}-Game Slide`,
        copy: streak.streak > 0
          ? `${manager(season, streak.team.id)} has won ${streak.streak} straight, which is about when everyone starts volunteering someone else to stop him.`
          : `After ${-streak.streak} straight losses, I suspect ${manager(season, streak.team.id)} would take an ugly win and spare us the style points.` });
    }
    const lower = a.rank > b.rank ? a : b;
    const higher = lower === a ? b : a;
    if (lower.cents > higher.cents) angles.push({ id: "record-score-split", weight: 60,
      headline: `${teamName(season, lower.team.id)} Trails in the Standings, Leads in Points`,
      copy: `${manager(season, lower.team.id)} has scored ${score((lower.cents - higher.cents) / 100)} more this season and is still ${lower.rank - higher.rank} spots back. I wouldn’t handicap this one off the standings alone.` });
  }
  if (prior) angles.push({ id: "rematch", weight: margin(prior) <= 10 ? 78 : 53,
    headline: previousWinner == null ? `${names.join(" and ")} Get Another Shot After a Tie` :
      `${names[game.sides.indexOf(prior.sides[1 - previousWinner])]} Gets Another Shot After a ${score(margin(prior))}-Point Loss`,
    copy: previousWinner == null ? `Their Week ${prior.week} meeting ended level at ${score(prior.scores[0])}.` :
      `${manager(season, prior.sides[previousWinner])} took their Week ${prior.week} meeting by ${score(margin(prior))}.`,
    quips: previousWinner == null ? undefined : margin(prior) <= 10
      ? [{ category: "close-rematch", text: "That’s a small enough number to make the rematch personal without making it predictable." }]
      : [{ category: "rematch-travel", text: "The rematch is a chance to find out how much of that score travels." }] });
  const recent = season.weeks.filter(row => row.week < game.week && row.week >= game.week - 3);
  const recentGames = game.sides.map(id => season.final.filter(row => row.week < game.week && row.week >= game.week - 3 && row.sides.includes(id)));
  const fixedSlots = startingSlots(season.league.roster_positions);
  const recentStarters = game.sides.map(id => recent.flatMap(row =>
    starterScores((row.source.data ?? []).filter(entry => entry.roster_id === id &&
      row.games.some(finished => finalGame(finished) && finished.sides.includes(id))), fixedSlots)));
  if (recentGames.every(group => group.length === 3)) {
    const [x, y] = recentGames.map((group, i) => scoringStats(group.map(row => row.scores[row.sides.indexOf(game.sides[i])])));
    const edge = Math.abs(x.mean - y.mean);
    const ahead = names[Number(y.mean > x.mean)];
    if (edge >= 12) angles.push({ id: "recent-scoring", weight: 70,
      headline: `${ahead} Brings a ${score(edge)}-Point Scoring Edge`,
      copy: `Look at the last three games and it’s ${score(x.mean)} a week for ${first} against ${score(y.mean)} for ${second}.`,
      alternate: `${people[Number(y.mean > x.mean)]} has been scoring ${score(edge)} more a game over the last three weeks.`,
      quips: [
        { category: "average-head-start", text: "That makes a pretty good case, as long as nobody mistakes the average for a head start." },
        { category: "score-trend-grace", text: `If you’re picking ${people[Number(x.mean > y.mean)]}, I admire your willingness to forget the last three scoreboards.` },
      ] });
    else if (Math.abs(x.deviation - y.deviation) >= 12) {
      const volatile = Number(y.deviation > x.deviation);
      angles.push({ id: "volatility", weight: 67, headline: `${names[1 - volatile]} Has the Steadier Scoring Line`,
        copy: `The last three games put their averages within ${score(edge)} points. The difference is ${people[volatile]} has been making the ride a lot less comfortable.` });
    }
    const positions = ["QB", "RB", "WR", "TE"].flatMap(position => {
      const expected = fixedSlots.filter(slot => slot === position).length * 3;
      if (!expected) return [];
      const scores = recentStarters.map(group => group.filter(entry => entry.slot === position));
      if (scores.some(group => group.length !== expected)) return [];
      const totals = scores.map(group => group.reduce((sum, entry) => sum + entry.score, 0) / 3);
      return [{ position, edge: Math.abs(totals[0] - totals[1]), leader: Number(totals[1] > totals[0]) }];
    }).sort((x, y) => y.edge - x.edge);
    const edgeAtPosition = positions[0];
    if (edgeAtPosition && edgeAtPosition.edge >= 8) angles.push({ id: "positional-edge", weight: 55,
      headline: `${names[edgeAtPosition.leader]} Brings the Stronger ${edgeAtPosition.position} Scoring`,
      copy: `If I’m looking for an edge, it’s ${people[edgeAtPosition.leader]} at ${edgeAtPosition.position}. Those slots alone have been worth ${score(edgeAtPosition.edge)} more a game over the last three.`,
      alternate: `${people[edgeAtPosition.leader]} has averaged ${score(edgeAtPosition.edge)} more from the dedicated ${edgeAtPosition.position} slots in that span.` });
  }
  const rosterStars = game.sides.flatMap((id, side) => {
    const roster = evidence.previewPlayers?.rosters[id];
    const latest = Math.max(...recentGames[side].map(row => row.week));
    const recentRoster = season.weeks.find(row => row.week === latest)?.source.data?.find(row => row.roster_id === id)?.players;
    const pool = roster?.active ?? recentRoster;
    const top = recentStarters[side].filter(entry => players?.[entry.id] && pool?.includes(entry.id)).sort((x, y) => y.score - x.score)[0];
    return top && top.score >= 20 ? [{ ...top, name: namedPlayer(players, top.id) }] : [];
  });
  if (rosterStars.length) angles.push({ id: "roster-ceiling", weight: 49,
    headline: rosterStars.length === 2 ? `${rosterStars[0].name} and ${rosterStars[1].name} Set the Ceiling` :
      `${rosterStars[0].name} Gives ${teamName(season, rosterStars[0].roster)} a Scoring Ceiling`,
    copy: `If you’re wondering what the ceiling looks like, start with ${list.format(rosterStars.map(star => `${star.name}’s recent ${score(star.score)} for ${manager(season, star.roster)}`))}.`,
    alternate: rosterStars.map(star => `${manager(season, star.roster)} has already seen what a ${score(star.score)}-point outing from ${star.name} can do.`).join(" ") });
  if (line) {
    const favorite = Number(line.sides[1].projected > line.sides[0].projected);
    const spread = line.sides[favorite].spread;
    angles.push({ id: "preview-market", weight: 57, headline: spread === "PK" ? `Odds Center Calls ${names.join(" vs. ")} a Pick’em` :
      `${names[favorite]} Gets an Early ${spread} Line`,
    copy: spread === "PK" ? "The early Odds Center line is a pick’em." :
      `The early Odds Center line has ${people[favorite]} at ${spread}. I’d call that a lean while rosters settle.` });
  }
  const record = a && b ? writer.phrase("preview-record-conversational", `${first} comes in at ${a.record} against ${b.record} ${second}.`) ||
    writer.phrase("preview-record-even", `It’s ${first} at ${a.record} and ${second} at ${b.record} going into this one.`) ||
    `${first} (${a.record}) gets ${second} (${b.record}).` : `${first} gets ${second} in Week ${game.week}.`;
  const status = game.status === "live" ? " Scoring is in progress." : "";
  const story = compose(writer, `preview/${game.id}`, angles, record, `${names.join(" vs. ")} in Week ${game.week}`);
  const stakes = consolationStakes(game, standings);
  if (game.bracket && a && b) {
    const ordered = [a,b].sort((x,y) => x.rank - y.rank);
    story.headline = ordered.map(row => "#" + row.rank + " " + row.team.name).join(" vs. ");
  }
  return { ...story, line, body: [story.body + status, stakes].filter(Boolean).join(" ") };
}

function consolationStakes(game: Game, standings: Standing[]) {
  if (game.bracket !== "Consolation" || standings.length !== 10) return "";
  const seeds = game.sides.map(id => standingsAt(standings, id)?.rank);
  if (seeds.includes(9) && seeds.includes(10))
    return "Two weeks for the first pick. Lose the aggregate and you get pick No. 2 plus the last-place punishment.";
  if (seeds.includes(7) && seeds.includes(8))
    return "The two-week total decides who picks third and who has to wait until fourth.";
  return "";
}

function leaders<T>(entries: T[], value: (entry: T) => number) {
  const max = Math.max(...entries.map(value));
  return entries.filter(entry => value(entry) === max);
}

function closestMatchup(season: EditorialSeason, games: Game[], standings: Standing[], evidence: Evidence) {
  const weight = (game: Game) => {
    const [a, b] = game.sides.map(id => standingsAt(standings, id));
    const line = previewMarket(season, game, evidence);
    const gap = line ? Math.abs(line.sides[0].projected - line.sides[1].projected) :
      a && b ? Math.abs((a.cents / a.games - b.cents / b.games) / 100) : 14;
    const left = gamesLeft(season, game.week - 1);
    const bubble = playoffContext(season, game, a, b);
    const quality = a && b ? (standings.length * 2 - a.rank - b.rank) / 3 : 0;
    const bye = a && b && left > 0 && left <= 4 && Math.max(a.rank, b.rank) <= 4 ? 6 : 0;
    return 15 - Math.min(gap, 30) / 2 + (bubble ? 17 : 0) + quality + bye;
  };
  return [...games].sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id))[0];
}

export function buildEdition(season: EditorialSeason, week: number, players?: Players | null, evidence: Evidence = {}) {
  const writer = editionWriter(`${season.league.season}/${week}`);
  const previous = season.weeks.find(row => row.week === week - 1);
  const upcoming = season.weeks.find(row => row.week === week);
  const games = (previous?.games ?? []).filter(finalGame);
  const rows = previous?.source.data ?? [];
  const before = weeklyStandings(season, week - 2);
  const standings = weeklyStandings(season, week - 1);
  const slots = cutoff(season);
  const byes = slots ? playoffDimensions(slots).byes : 0;
  const statuses = race(season, standings, week - 1, evidence);
  const wins = games.flatMap(game => {
    const winner = winnerIndex(game);
    if (winner === null) return [];
    const loser = 1 - winner;
    const winRank = standingsAt(before, game.sides[winner])?.rank;
    const lossRank = standingsAt(before, game.sides[loser])?.rank;
    return [{ game, winner, loser, upset: winRank && lossRank ? winRank - lossRank : 0, winRank, lossRank }];
  });
  const combined = (game: Result) => scoreCents(game.scores[0]) + scoreCents(game.scores[1]);
  const featured = [...games].sort((a, b) => margin(a) - margin(b) || combined(b) - combined(a) ||
    (wins.find(row => row.game === b)?.upset ?? 0) - (wins.find(row => row.game === a)?.upset ?? 0) || a.id.localeCompare(b.id))[0];
  const board = games.flatMap(game => game.sides.map((id, i) => ({ id, score: game.scores[i] })));
  const complete = !!previous?.games.length && previous.games.every(finalGame) &&
    new Set(board.map(row => row.id)).size === board.length &&
    (previous.completeDraw ?? (board.length === season.data.teams.length));
  const history = historicalSamples(season, week - 1);
  const fullBoard = complete && board.length >= 4;
  const recaps = games.map(game => ({ game, ...recap(season, game, players, rows, before, standings, board, fullBoard, evidence, history, writer) }));
  const schedule = upcoming?.games ?? [];
  const gameOfWeek = closestMatchup(season, schedule, standings, evidence);
  const previews = schedule.map(game => ({ game, ...preview(season, game, standings, evidence, players, writer), featured: game === gameOfWeek }))
    .sort((a, b) => Number(b.featured) - Number(a.featured));
  const scores = board.map(row => scoreCents(row.score));
  const beaten = (value: number) => scores.filter(other => other < scoreCents(value)).length;
  const matchupAward = (game: Result, body: string) => ({ ids: [...game.sides], stat: `${score(margin(game))} pt margin`, body });
  const top = leaders(board, row => scoreCents(row.score));
  const blowout = leaders(wins, row => scoreCents(margin(row.game)));
  const close = leaders(games, game => -scoreCents(margin(game)));
  const unlucky = leaders(wins.filter(({ game, loser }) => {
    const luck = matchupLuck(board, game.sides[loser]);
    return luck && luck.beaten > luck.total / 2;
  }), row => scoreCents(row.game.scores[row.loser]));
  const upsets = leaders(wins.filter(row => row.upset > 0), row => row.upset);
  const flops = complete ? games.flatMap(game => game.sides.flatMap((id, i) =>
    stumbles(starterScores(rows.filter(row => row.roster_id === id), startingSlots(season.league.roster_positions)),
      evidence.recapPlayers, history, players).map(entry => ({
      ...entry, hurt: winnerIndex(game) === 1 - i,
      swing: winnerIndex(game) === 1 - i && scoreCents(entry.drop) > scoreCents(margin(game)),
    })))).sort((a, b) => Number(b.projected !== null) - Number(a.projected !== null) ||
      (b.drop + Number(b.swing) * 4 + Number(b.hurt) * 2) - (a.drop + Number(a.swing) * 4 + Number(a.hurt) * 2)) : [];
  const burger = flops[0];
  const left = gamesLeft(season, week - 1);
  const cancun = standings.filter(row => {
    const status = statuses[row.team.id];
    return (left >= 0 && left <= 5 && status.eliminated) || (left > 0 && left <= 5 && !status.qualified &&
      status.probability !== undefined && status.probability <= .08);
  });
  const entries: Record<AwardTitle, AwardEntry[]> = {
    "Team of the Week": top.map(row => ({ ids: [row.id], stat: `${score(row.score)} pts`,
      body: top.length > 1 ? "A share of the league lead." : "The highest-scoring lineup this week." })),
    "Biggest Blowout": blowout.map(({ game, winner }) => matchupAward(game,
      `${teamName(season, game.sides[winner])} scored ${score(game.scores[winner])}, good for the widest margin of the week.`)),
    "Nail-Biter": close.map(game => matchupAward(game, !margin(game) ? "Even the decimal places refused to pick a winner." :
      margin(game) <= 3 ? writer.joke("decimal-finish", "A rounding error with bragging rights attached.") || "The closest result of the week." : "The closest result of the week.")),
    "Tough Luck Award": unlucky.map(({ game, loser }) => {
      const value = game.scores[loser];
      return { ids: [game.sides[loser]], stat: `${score(value)} pts in a loss`,
        body: `No. ${1 + scores.filter(other => other > scoreCents(value)).length} in weekly scoring. That total beats ${beaten(value)} of the other ${board.length - 1} scores.` };
    }),
    "Biggest Upset": upsets.map(({ game, winner, loser, upset, winRank, lossRank }) => {
      const line = gameLine(game, evidence.recapLines);
      const spread = line?.sides[winner].spread;
      return { ids: [game.sides[winner], game.sides[loser]], stat: `${upset} places apart`,
        body: `Entering-week No. ${winRank} beat No. ${lossRank} by ${score(margin(game))}.${spread?.startsWith("+") ? ` The archived line had the winner at ${spread}.` : ""}` };
    }),
    "Burger of the Week": burger ? [{ ids: [burger.roster], player: namedPlayer(players, burger.id), stat: `${score(burger.score)} pts`,
      detail: `${score(burger.baseline)} ${burger.projected === null ? "prior-start average" : "pregame projection"} · ${score(burger.drop)} below`,
      body: burger.swing ? "The shortfall alone was larger than the margin of defeat." :
        writer.joke("burger-menu", "Fries were extra. Points apparently were too.") }] : [],
    "Cancun Watch": cancun.map(row => ({ ids: [row.team.id],
      stat: statuses[row.team.id].eliminated ? "Eliminated" : `${probabilityLabel(statuses[row.team.id].probability!)} to qualify`,
      detail: `${row.record} · ${Math.max(left, 0)} games left`,
      body: statuses[row.team.id].eliminated
        ? writer.joke("playoff-vacation", "The playoff gate is closed. The boarding gate is open.") || `${teamName(season, row.team.id)} is out of the playoff race.`
        : `The playoff model gives ${teamName(season, row.team.id)} a narrow path.` })),
  };
  const awards = (Object.keys(icons) as AwardTitle[]).flatMap(title =>
    entries[title].length && (complete || title === "Cancun Watch") ? [{ title, icon: icons[title], entries: entries[title] }] : []);
  const awardsFor = (title: AwardTitle) => awards.find(award => award.title === title)?.entries[0];
  const upset = awardsFor("Biggest Upset");
  const tough = awardsFor("Tough Luck Award");
  const high = awardsFor("Team of the Week");
  const cutoffMoves = slots && before.length ? standings.filter(row => row.rank <= slots &&
    (standingsAt(before, row.team.id)?.rank ?? 0) > slots) : [];
  const heater = standings.filter(row => row.streak >= 4).sort((a, b) => b.streak - a.streak)[0];
  const intro = upset && upsets[0].upset >= 3
    ? `Week ${week - 1} had a busted form guide. ${teamName(season, upset.ids[0])} knocked off ${teamName(season, upset.ids[1])}, and the standings had to make room for the result.`
    : tough && unlucky[0] && beaten(unlucky[0].game.scores[unlucky[0].loser]) >= Math.ceil(board.length * .6)
      ? writer.joke("schedule-luck", `Trade schedules with ${teamName(season, tough.ids[0])} and see how long you can go without complaining. ${tough.stat} will do that to a person.`) ||
        `${teamName(season, tough.ids[0])} scored ${score(unlucky[0].game.scores[unlucky[0].loser])} in Week ${week - 1} and still lost.${high ? ` The week's highest score was ${high.stat} from ${teamName(season, high.ids[0])}.` : ""}`
      : cancun.length && left > 0
        ? `With ${left} regular-season ${left === 1 ? "game" : "games"} left, ${list.format(cancun.map(row => teamName(season, row.team.id)))} made the Cancun Watch. ${high ? `${teamName(season, high.ids[0])} had a different sort of week, leading the league with ${high.stat}.` : "The standings are getting a lot more interesting around the cutoff."}`
        : cutoffMoves && cutoffMoves.length && week <= season.league.settings.playoff_week_start
          ? `New faces above the cutoff. ${list.format(cutoffMoves.map(row => teamName(season, row.team.id)))} moved into playoff position, which should make the next round of scoreboard watching even less relaxing.`
          : heater && week <= season.league.settings.playoff_week_start && heater.streak % 2 === 0
            ? `${teamName(season, heater.team.id)} has won ${heater.streak} straight and sits No. ${heater.rank}. At some point the league has to stop calling it a nice little run.`
            : high ? pick(`${season.league.season}/${week}/intro`, [
        `${teamName(season, high.ids[0])} put ${high.stat} on the board in Week ${week - 1}. The rest of the league has a box score to chase and some decisions to explain.`,
        `Somebody had to set the pace. ${teamName(season, high.ids[0])} put up ${high.stat} in Week ${week - 1}, and we've got the lineup receipts to go with it.`,
        `Week ${week - 1} brought ${high.stat} from ${teamName(season, high.ids[0])} and a fresh stack of lineup receipts. Let's get into it.`,
      ]) : games.length ? `The Week ${week - 1} finals are coming in. Here's what the completed box scores have given the group chat so far.`
        : week === (season.league.settings.start_week ?? 1)
          ? "Opening week. This is the part of the season where every roster still looks great in theory."
          : "The recap is waiting on verified finals. The next matchup slate still gives the group chat plenty to argue about.";
  const gotw = previews[0];
  const closing = gotw ? writer.phrase("closing-pair", pick(`${season.league.season}/${week}/closing`, [
    `Start with ${list.format(gotw.game.sides.map(id => teamName(season, id)))} when Week ${week} gets underway.`,
    `If you only follow one score in Week ${week}, make it ${gotw.game.sides.map(id => teamName(season, id)).join(" vs. ")}.`,
  ])) : standings.length && games.length ? `The standings archive closes with ${teamName(season, standings[0].team.id)} at No. 1.`
    : "The next edition picks up once Sleeper verifies the scores.";
  return { featured, recaps, previews, awards, standings, before, slots, byeSlots: byes, statuses, intro, closing,
    byes: byeNames(season, week) };
}
