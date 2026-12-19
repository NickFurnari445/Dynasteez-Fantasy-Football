import Link from "next/link";
import { playoffContext } from "@/lib/playoff-view";
import { getCurrentSeasonOdds, getLeagueResults, type SeasonResults } from "@/lib/sleeper";
import { championshipSlots, consolationRules, seedOrder } from "@/lib/postseason";
import { getWeeklyView } from "@/lib/odds-data";
import { lastScored, type Game } from "@/lib/league-results";
import { points } from "@/lib/sleeper-model";
import { probabilityLabel } from "@/lib/odds-math";
import type { Team } from "@/lib/sleeper-types";
import { Tournament, rounds } from "./tournament";
import { Coverage, Storylines } from "./playoff-coverage";

function Race({season,teams}: {season:SeasonResults; teams:Team[]}) {
  const through = lastScored(season.league);
  const next = season.weeks.find(w => w.week === through+1);
  const record = (t:Team) => t.wins! + t.ties!/2;
  const remaining = 14-through;
  return <section className="edition-grid">{[2,6].map(cut => {
    const edge = teams[cut-1];
    const chase = teams[cut];
    const alive = teams.filter(t => record(t)+remaining >= record(edge) && record(t)<=record(chase)+remaining);
    return <article className="panel edition-story" key={cut}><div className="eyebrow">{cut===2?"First-round bye":"Final playoff spot"}</div>
      <h3>{edge.name} holds the line at #{cut}</h3>
      <p>{chase.name} {record(edge) === record(chase) ? "is level on record. Points for, then points against, separate the teams." :
        "trails by "+(record(edge)-record(chase))+" games with "+remaining+" left."}</p>
      {next?.games.filter(g => g.sides.every(id => alive.some(t => t.id===id))).map(g =>
        <p key={g.id}>W{next.week} · {g.sides.map(id => teams.find(t => t.id===id)?.name).join(" vs ")}</p>)}
      {alive.length>0 && <p>Still in contention · {alive.map(t=>t.name).join(", ")}</p>}
      {alive.map(t => {
        const opponent = next?.games.find(g => g.sides.includes(t.id))?.sides.find(id => id!==t.id);
        if (!opponent || teams.filter(o => o!==t && record(o)+remaining>=record(t)).length<cut) return null;
        const threats = teams.filter(o => o!==t && record(o)+remaining-Number(o.id===opponent)>=record(t)+1);
        if (threats.length<cut) return <p key={t.id}>A win guarantees {t.name} a top-{cut} finish.</p>;
        return null;
      })}
    </article>;
  })}</section>;
}

export async function PlayoffBoard({compact=false,query}:{compact?:boolean;query?:Promise<{season?:string}>}) {
  const context = await playoffContext();
  if (!context && compact) return null;
  const year = (await query)?.season;
  const {seasons,warning} = await getLeagueResults();
  const archive = seasons.filter(s => lastScored(s.league)>=17);
  const season = year ? archive.find(s => s.league.season===year) : seasons.find(s => s.league.league_id===context?.id);
  const links = !compact && <nav className="po-weeks" aria-label="Playoff seasons">
    {context && <Link className="badge" href="/playoffs">Current</Link>}
    {archive.map(s => <Link className="badge" key={s.league.season} href={"/playoffs?season="+s.league.season}>{s.league.season} results</Link>)}
  </nav>;
  if (!season) return <section className="panel po"><h1>Playoffs</h1><p>{warning ?? (year ? "Season unavailable." : "The playoff picture opens in Week 10.")}</p>{links}</section>;
  const {league,data} = season;
  const through = lastScored(league);
  const picture = through<14;
  const teams = seedOrder(data.teams,through);
  if (!teams.length) return <section className="panel po">Waiting for complete standings and verified tiebreakers.{links}</section>;
  const ids = teams.map(t=>t.id);
  const slots = championshipSlots(ids,picture ? [] : season.bracket,through);
  const rules = consolationRules(league);
  const active = !compact && season===seasons[0] && through<17;
  const [model,weekly] = await Promise.all([active ? getCurrentSeasonOdds() : null,
    active && !picture ? getWeeklyView(undefined,false,true) : null]);
  const match = (week:number,a?:number,b?:number) => season.weeks.find(w=>w.week===week)?.games
    .find(g=>a && b && g.sides.includes(a) && g.sides.includes(b));
  const projected = (g:Game|undefined,id:number) => {
    const line = g && g.week===weekly?.week && weekly.result?.lines[g.id];
    return line ? line.sides[line.rosterIds.indexOf(id)]?.projected : undefined;
  };
  const props = {season,teams,slots,through,match,projected,rules};
  const label = picture ? "Playoff Picture" : "Playoffs";
  const Heading = compact ? "h2" : "h1";
  return <><section className="panel po">
    <div className="panel-heading"><div><div className="eyebrow">{league.season} · {picture ? "If the season ended today" : through>=17 ? "Season results" : rounds[through-14]}</div>
      <Heading>{label}</Heading></div>{compact ? <Link href="/playoffs" className="badge">Full bracket ↗</Link> : links}</div>
    {season.sources.some(s=>s.error) && <p>Some Sleeper feeds are delayed. Last available data shown.</p>}
    <Tournament {...props}/>
  </section>
  {!compact && <div className="newsletter po-coverage">
    <Coverage {...props}/>
    {weekly?.fallback.size ? <p className="section-note">Projections use Sleeper kicker estimates when long field goal splits are unavailable.</p> : null}
    <section className="edition-section">
      <h2>Playoff Storylines</h2>
      {picture ? <Race season={season} teams={teams}/> : <Storylines {...props}/>}
    </section>
    <section className="edition-section">
      <h2>Rookie draft order</h2>
      <p>Original slots before trades · The champion picks tenth and the runner-up picks ninth.</p>
      {through>=17 && slots.filter(s=>s.place===1 && s.game?.w && s.game.l).map(s=>
        <p key="final">{teams.find(t=>t.id===s.game?.l)?.name} · 1.09 / {teams.find(t=>t.id===s.game?.w)?.name} · 1.10</p>)}
      <div className="edition-grid">{slots.filter(s=>s.place===3 || s.place===5).map(s=>{
        const pick = s.place===5 ? 5 : 7;
        const result = through>=s.round+14 && s.game?.w && s.game.l ? s.game : null;
        const name = (id?:number|null)=>teams.find(t=>t.id===id)?.name;
        const game = match(s.round+14,s.a,s.b);
        return <article className="panel edition-story" key={pick}>
          <p className="edition-tag">Week {s.round+14} · {s.place===5?"Fifth":"Third"} place</p>
          <h3>{name(s.a) ?? "TBD"} vs. {name(s.b) ?? "TBD"}</h3>
          {game && <p>{game.status}{game.status!=="upcoming" && " · "+[s.a,s.b].map(id=>points(game.scores[game.sides.indexOf(id!)])).join(" – ")}</p>}
          <p>{name(result?.w) ?? "Winner"} · 1.0{pick} / {name(result?.l) ?? "Loser"} · 1.0{pick+1}</p>
        </article>;
      })}</div>
    </section>
    <section className="edition-section">
      {active && <><h2>{picture?"Race to Week 15":"Title chances"}</h2>
        <p>20,000 season simulations through Week {through}. Only guaranteed record outcomes earn clinched or eliminated labels.</p>
        {teams.slice(0,picture?10:6).map((t,i)=>{
          const odds = model?.playoffOdds[t.id];
          const bye = model?.futures?.markets.bye?.[t.id];
          const title = model?.futures?.markets.champion?.[t.id];
          return <div className="po-line" key={t.id}><strong>#{i+1} {t.name}</strong> {t.wins}–{t.losses}{t.ties?"–"+t.ties:""} · {points(t.pointsFor!/Math.min(14,through))} PPG
            {picture ? <span>Playoffs {odds?.status ?? (odds ? probabilityLabel(odds.percent/100) : "—")} · Bye {bye==null?"—":probabilityLabel(bye)}</span> :
              <span>{model?.futures?.certified.champion?.[t.id]===0?"Eliminated":title==null?"Pending":probabilityLabel(title)}</span>}</div>;
        })}</>}
      <Link className="badge" href="/odds-center?tab=weekly">Weekly lines ↗</Link>
    </section>
  </div>}
  </>;
}
