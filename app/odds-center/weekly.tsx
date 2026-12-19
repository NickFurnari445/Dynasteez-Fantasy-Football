import Link from "next/link";
import { getWeeklyView } from "@/lib/odds-data";
import { americanOdds, probabilityLabel } from "@/lib/odds-math";
import { points } from "@/lib/sleeper-model";
import { Avatar } from "../components/avatar";

export default async function Weekly({week}: {week?:number}) {
  const view = await getWeeklyView(week,false,true);
  return <section className="odds-stack">
    <h2>Week {view.week} lines</h2>
    <nav className="po-weeks" aria-label="Weekly odds">{view.weeks.map(w =>
      <Link key={w} className="badge" aria-current={view.week === w ? "page" : undefined} href={"/odds-center?tab=weekly&week="+w}>W{w}</Link>)}</nav>
    <p className="odds-note">Single-week estimates only. Final NFL starters contribute actual points. Remaining projections use league scoring and historical team volatility. Lines pause during a starter’s game. Moneylines exclude ties.</p>
    {!view.games.length && <p>No verified pairings for this week.</p>}
    {view.games.map(game => {
      const current = view.result?.lines[game.id];
      const line = current ?? Object.values(view.archived?.lines ?? {}).find(l => game.sides.every(id => l.rosterIds.includes(id)));
      const reason = view.reason || game.sides.map(id => view.issues[id]).filter(Boolean).join(" / ") || "Incomplete lineup or score data";
      return <article className="odds-card" key={game.id}>
        <div className="eyebrow">{game.bracket ?? "Regular season"} · {game.status}</div>
        {game.sides.map((id,i) => {
          const team = view.data.teams.find(t => t.id===id);
          const side = line?.sides[line.rosterIds.indexOf(id)];
          return <div className="po-line" key={id}><Avatar sources={team?.avatars} size={28}/>
            <strong>{team?.name}</strong>{game.status !== "upcoming" && <b>{points(game.scores[i])}</b>}
            {side && <span>{points(side.projected)} proj · {side.spread} spread · {side.moneyline == null ?
              "ML unavailable (insufficient variation or decisions)" : (americanOdds(side.moneyline) ?? probabilityLabel(side.moneyline))+" ML"}</span>}
          </div>;
        })}
        {line ? <p className="odds-note">{current ? "Estimated" : "Archived pregame"} total · {points(line.sides[0].projected+line.sides[1].projected)}
          {current && game.sides.some(id => view.fallback.has(id)) && " · Uses Sleeper’s standard kicker projection where distance splits are missing. League scoring may differ."}</p> :
          <p className="odds-note">Spread, moneyline and total unavailable · {reason}</p>}
      </article>;
    })}
  </section>;
}
