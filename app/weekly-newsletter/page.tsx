import { Fragment, Suspense } from "react";
import { Avatar } from "../components/avatar";
import { BrandLogo } from "../components/brand-logo";
import { DataStatus, Empty, LoadingLeague } from "../components/league-views";
import { NewsletterActions } from "../components/newsletter-actions";
import { buildEdition, teamName } from "@/lib/weekly-editorial";
import { getLeagueResults, getPlayers, type SeasonResults } from "@/lib/sleeper";
import { finalGame, lastScored, margin, winnerIndex, type Game } from "@/lib/league-results";
import { americanOdds, probabilityLabel } from "@/lib/odds-math";
import { getNewsletterEvidence } from "@/lib/newsletter-data";
import { points } from "@/lib/sleeper-model";
import type { WeeklyLine } from "@/lib/weekly-odds";

export const metadata = { title: "Weekly Newsletter" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
type Season = { season: SeasonResults };

function TeamAvatar({ season, id, size = 34 }: Season & { id: number; size?: number }) {
  const team = season.data.teams.find(entry => entry.id === id);
  const initials = teamName(season, id).split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  return <Avatar sources={team?.avatars} size={size} fallback={
    <span className="team-avatar edition-initials" style={{ width: size, height: size }} aria-hidden>{initials}</span>
  }/>;
}

function TeamLabel({ season, id }: Season & { id: number }) {
  return <span className="edition-team"><TeamAvatar season={season} id={id} size={28}/><strong>{teamName(season, id)}</strong></span>;
}

function Story({ season, game, headline, body, records, isRecap, featured, line, archive }: Season & {
  game: Game; headline: string; body: string; records?: Map<number, string>; isRecap?: boolean;
  featured?: boolean; line?: WeeklyLine; archive?: boolean;
}) {
  const final = isRecap && finalGame(game) ? game : null;
  const winner = final ? winnerIndex(final) : null;
  return <article className={`panel edition-story${featured ? " edition-featured" : ""}`}>
    {featured && <p className="edition-tag">Game of the Week</p>}
    {game.bracket && <p className="edition-tag">{game.bracket}</p>}
    <h3>{headline}</h3>
    <div className="edition-sides">{game.sides.map((id, i) => {
      const team = season.data.teams.find(entry => entry.id === id);
      const market = line?.sides[i];
      const moneyline = market?.moneyline == null ? null : americanOdds(market.moneyline);
      const result = final?.scores[i] ?? (!archive && game.status === "live" ? game.scores[i] : null);
      return <div className="edition-side" key={id}>
        <TeamAvatar season={season} id={id}/>
        <div><strong>{teamName(season, id)}</strong><small>
          {season.uncertain.has(id) ? "Manager attribution unavailable" : team?.manager}
          {records?.has(id) && ` · ${records.get(id)}`}
        </small>{market && <small>{points(market.projected)} projected · {market.spread}{moneyline && ` spread · ${moneyline} ML`}</small>}</div>
        {result != null && <b>{points(result)}</b>}
      </div>;
    })}</div>
    {final && <p className="edition-result">{winner === null ? "Final · Tie" :
      `Final · ${teamName(season, final.sides[winner])} won by ${points(margin(final))}`}</p>}
    {line && <p className="edition-line-label">{archive || game.status === "live" ? "Archived pregame line" : "Early Odds Center snapshot"}</p>}
    <p>{body}</p>
  </article>;
}

async function EditionPage({ searchParams }: Props) {
  const [{ seasons, warning }, query, players] = await Promise.all([getLeagueResults(), searchParams, getPlayers()]);
  const season = seasons.find(item => item.league.season === query.season) ?? seasons[0];
  if (!season) return <div className="newsletter"><h1>Dynasteez Weekly</h1><Empty>{warning ?? "Sleeper has no available league seasons."}</Empty></div>;
  const start = season.weeks[0]?.week ?? 1;
  const through = lastScored(season.league);
  const available = new Set([start]);
  for (const row of season.weeks) {
    if (row.week <= through && row.games.some(finalGame)) available.add(row.week + 1);
    if (row.week <= through + 1 && row.games.length && season.league.status !== "complete") available.add(row.week);
  }
  const editions = [...available].sort((a, b) => b - a);
  const week = editions.find(value => String(value) === query.week) ?? editions[0];
  const archive = season !== seasons[0] || week <= through || season.league.status === "complete";
  const evidence = await getNewsletterEvidence(season, week, season === seasons[0]);
  const edition = buildEdition(season, week, players.data, evidence);
  const { standings, slots, byeSlots, statuses } = edition;
  const opening = week === start;
  const records = new Map(opening ? season.data.teams.map(team => [team.id, "0–0"]) : standings.map(row => [row.team.id, row.record]));
  const seasonOver = season.league.status === "complete" && week > through;
  const standingRows = opening ? season.data.teams.map(team => ({ team, record: "0–0", cents: 0, rank: null })) : standings;
  return <div className="newsletter section-page">
    <div className="newsletter-toolbar">
      <form className="filters" action="/weekly-newsletter">
        <label>Season<select name="season" defaultValue={season.league.season}>
          {seasons.map(item => <option key={item.league.season}>{item.league.season}</option>)}
        </select></label>
        <label>Edition<select name="week" defaultValue={String(week)}>
          <option value="">Latest available</option>
          {editions.map(value => <option key={value} value={value}>Week {value}</option>)}
        </select></label>
        <button className="button primary" type="submit">Read edition</button>
      </form>
      <NewsletterActions/>
    </div>
    <div className="newsletter-data"><DataStatus sources={[...season.sources, players]}/>
      {warning && <p className="section-note">{warning}</p>}</div>
    <div id="newsletter-edition">
      <header className="panel newsletter-masthead">
        <BrandLogo className="newsletter-logo"/>
        <p className="eyebrow">{season.league.season} season · {seasonOver ? `Week ${through} season wrap` : `Week ${week} edition`}</p>
        <h1>Dynasteez Weekly</h1>
        <p>{edition.intro}</p>
      </header>
      <section className="edition-section">
        <h2>{opening ? "Previous week recap" : `Week ${week - 1} recap`}</h2>
        {edition.recaps.length ? <div className="edition-grid">{edition.recaps.map(story =>
          <Story key={story.game.id} season={season} {...story} isRecap/>)}</div> :
          <Empty>{opening ? "This edition opens the season." : "Sleeper has yet to verify completed matchups for this recap."}</Empty>}
      </section>
      {!!edition.awards.length && <section className="edition-section">
        <h2>Weekly Superlatives</h2>
        <div className="edition-awards">{edition.awards.map(award => <article className="panel edition-award" key={award.title}>
          <h3><span className="edition-award-icon" aria-hidden>{award.icon}</span>{award.title}</h3>
          {award.entries.map(entry => <div className="edition-award-entry" key={entry.ids.join("/")}>
            {entry.player && <p className="edition-award-player">{entry.player}</p>}
            <div className="edition-award-teams">{entry.ids.map(id => <TeamLabel key={id} season={season} id={id}/>)}</div>
            <strong className="edition-award-stat">{entry.stat}</strong>
            {entry.detail && <p className="edition-award-detail">{entry.detail}</p>}
            <p>{entry.body}</p>
          </div>)}
        </article>)}</div>
      </section>}
      <section className="edition-section">
        <h2>Standings and playoff picture</h2>
        {standings.length || opening ? <div className="panel edition-standings">
          <p className="edition-standings-note">{opening ? "Opening records" :
            `Regular season through Week ${Math.min(week - 1, season.league.settings.playoff_week_start - 1)}`}</p>
          <table className="edition-table">
            <thead><tr><th scope="col">Seed</th><th scope="col">Team</th><th scope="col">Record</th>
              <th scope="col"><abbr title="Points For">PF</abbr></th><th scope="col">Playoffs</th></tr></thead>
            <tbody>{standingRows.map((row, index) => {
              const state = statuses[row.team.id];
              const certification = state?.eliminated ? "Eliminated" : state?.bye ? "Bye clinched" : state?.qualified ? "Playoff spot clinched" : null;
              const probability = state?.probability === undefined ? undefined : probabilityLabel(state.probability, undefined,
                state.eliminated || state.qualified);
              const cutoff = row.rank !== null && (standingRows[index + 1]?.rank ?? Infinity) > row.rank
                ? row.rank === byeSlots ? "First-round bye cutoff" : row.rank === slots ? "Playoff cutoff" : null : null;
              return <Fragment key={row.team.id}>
                <tr><td>{row.rank ?? "—"}</td>
                  <th scope="row"><TeamLabel season={season} id={row.team.id}/>
                    {certification && <small className="edition-certification">{certification}</small>}</th>
                  <td>{row.record}</td><td>{points(row.cents / 100)}</td><td>{probability ?? "—"}</td></tr>
                {cutoff && <tr className={`edition-cutoff${row.rank === byeSlots ? " edition-bye-cutoff" : ""}`}>
                  <td colSpan={5}><span>{cutoff}</span></td></tr>}
              </Fragment>;
            })}</tbody>
          </table>
          {!opening && <p className="section-note">Positions use record and points for. Official seeds follow Sleeper’s bracket and league rules.</p>}
        </div> : <Empty>A complete regular-season standings snapshot is unavailable for this edition.</Empty>}
      </section>
      <section className="edition-section">
        <h2>{seasonOver ? "Looking ahead" : `Week ${week} preview`}</h2>
        {edition.previews.length ? <div className="edition-grid">{edition.previews.map(story =>
          <Story key={story.game.id} season={season} {...story} records={records} archive={archive}/>)}</div> :
          <Empty>{seasonOver ? "The season is complete. The archive will remain available as Dynasteez rolls into its next season." : "Sleeper has yet to publish paired matchups for this week."}</Empty>}
        {!!edition.byes.length && <p className="section-note">First-round byes · {edition.byes.join(", ")}.</p>}
      </section>
      <footer className="edition-closing"><p>{edition.closing}</p></footer>
    </div>
  </div>;
}

export default function NewsletterPage(props: Props) {
  return <Suspense fallback={<LoadingLeague/>}><EditionPage {...props}/></Suspense>;
}
