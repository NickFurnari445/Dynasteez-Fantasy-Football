import { buildEdition } from "@/lib/weekly-editorial";
import { finalGame, margin, winnerIndex, type Game } from "@/lib/league-results";
import { aggregate } from "@/lib/postseason";
import type { SeasonResults } from "@/lib/sleeper";
import { points } from "@/lib/sleeper-model";
import { Logo, type TournamentProps } from "./tournament";

type Props = TournamentProps & {season:SeasonResults};
const stages = ["Quarterfinal","Semifinal","Championship"];

export function Coverage({season,teams,through,match,slots,rules,projected}:Props) {
  const seed = (id:number)=>teams.findIndex(t=>t.id===id)+1;
  const team = (id:number)=>teams[seed(id)-1];
  const name = (id:number)=>team(id).name;
  const manager = (id:number)=>season.uncertain.has(id) ? name(id) : team(id).manager || name(id);
  const picture = through<14;
  const next = through+1;
  const weekly = picture ? buildEdition(season,next).previews : [];
  const slate = season.weeks.find(w=>w.week===next)?.games ?? [];
  const placed = slots.filter(s=>s.place && s.place!==1);
  const postseason = season.weeks.filter(w=>w.week>=15 && w.week<=Math.min(17,next))
    .flatMap(w=>w.games).filter(g=>!placed.some(s=>s.round+14===g.week && s.a && g.sides.includes(s.a)));
  const previews = picture ? weekly.map(s=>s.game).filter(g=>g.sides.some(id=> {
    const wins = (index:number)=>teams[index].wins!+teams[index].ties!/2;
    const value = wins(seed(id)-1);
    return [2,6].some(cut=>value+14-through>=wins(cut-1) && value<=wins(cut)+14-through);
  })) : slate.filter(g=>postseason.includes(g) && !finalGame(g));
  const recaps = postseason.filter(finalGame).reverse();

  function article(g:Game) {
    const [a,b] = [...g.sides].sort((x,y)=>seed(x)-seed(y));
    const final = finalGame(g);
    const custom = seed(a)>6;
    const leg = rules.weeks.indexOf(g.week)+1;
    const prior = season.regular.findLast(r=>r.week<g.week && r.sides.includes(a) && r.sides.includes(b));
    const stage = picture ? "Playoff race" : custom ? "Consolation · Leg "+leg : stages[g.week-15];
    const pa = projected(g,a), pb = projected(g,b);
    const upset = !custom && pa!=null && pb!=null && pb>pa;
    const story = weekly.find(s=>s.game===g);
    const result = final ? winnerIndex(g) : null;
    const winner = final ? g.advanced ?? (result===null ? undefined : g.sides[result]) : undefined;
    const loser = winner===a ? b : a;
    const official = final && !!g.advanced;
    const opener = custom && leg===2 ? match(rules.weeks[0],a,b) : undefined;
    const openingWinner = opener && finalGame(opener) ? winnerIndex(opener) : null;
    const leader = opener && openingWinner!=null ? opener.sides[openingWinner] : undefined;
    const headline = story?.headline ?? (final ?
      !winner ? name(a)+" and "+name(b)+" finish level" :
      custom ? name(winner)+(leg===1?" takes the opening leg":" wins the second leg") :
      !official ? name(winner)+" leads on points" :
      g.week===17 ? name(winner)+" wins the championship" :
      seed(winner)>seed(loser) ? name(winner)+" knocks out No. "+seed(loser)+" "+name(loser) :
      name(winner)+(g.week===15?" moves into the semifinals":" books a place in the final") :
      custom ? leader ? name(leader)+" has a lead to defend" : seed(a)===9 ?
        name(a)+" and "+name(b)+" play for first pick" : name(b)+" takes aim at pick 1.03" :
      upset ? name(b)+" has the edge on paper as the lower seed" :
      g.week===17 ? name(a)+" and "+name(b)+" meet for the title" :
      g.week===16 ? name(a)+" stands between "+name(b)+" and the final" :
      prior ? name(a)+" and "+name(b)+" meet again" : name(b)+" tests No. "+seed(a)+" "+name(a));
    const recent = (id:number)=>{
      const games = season.final.filter(r=>r.week<g.week && r.sides.includes(id)).slice(-3);
      if (games.length!==3 || g.week-games[0].week>4) return null;
      const values = games.map(r=>r.scores[r.sides.indexOf(id)]);
      return {mean:values.reduce((sum,v)=>sum+v)/3, high:Math.max(...values), low:Math.min(...values)};
    };
    const form = (id:number)=>{
      const last = recent(id);
      const estimate = projected(g,id);
      return [last && "Last 3 · "+points(last.mean)+" PPG",estimate!=null && "Proj. "+points(estimate)].filter(Boolean).join("  /  ");
    };
    const last = prior && winnerIndex(prior);
    const meeting = prior && last!=null ? manager(prior.sides[last])+" won their Week "+prior.week+
      " meeting by "+points(margin(prior))+"." : "";
    const stakes = custom ? seed(a)===9 ? "The lower two-week total brings pick 1.02 and the last-place punishment." :
      "The higher combined score gets the third rookie pick. The other team picks fourth." :
      g.week===15 ? seed(b)===6 ? "For "+manager(a)+", a win means a semifinal against "+teams[1].name+"." :
      "The winner draws the top seed if No. 3 advances, or No. 2 if the sixth seed pulls off the upset." :
      g.week===16 ? "One win puts "+manager(b)+" in the Week 17 title game." :
      "The champion picks tenth in the rookie draft. The runner-up picks ninth.";
    function previewCopy() {
      const first = recent(a), second = recent(b);
      const gap = pa!=null && pb!=null ? Math.abs(pa-pb) : null;
      const favorite = pa!=null && pb!=null && pa!==pb ? pa>pb ? a : b : null;
      const live = g.status==="live" && g.scores[0]!=null && g.scores[1]!=null && g.scores[0]!==g.scores[1] ?
        manager(g.sides[Number(g.scores[1]>g.scores[0])])+" has an early "+points(Math.abs(g.scores[0]-g.scores[1]))+"-point lead." : "";
      if (leader && opener && finalGame(opener)) {
        return [manager(leader===a?b:a)+" has to make up "+points(margin(opener))+" points just to draw level with "+name(leader)+".",live,stakes].join(" ");
      }
      if (custom && seed(a)===9) {
        const trend = first && second && first.mean!==second.mean ?
          manager(first.mean>second.mean?a:b)+" has averaged "+points(Math.abs(first.mean-second.mean))+" more points per game over the last three." : meeting;
        return [live,trend,stakes].filter(Boolean).join(" ");
      }
      if (custom) {
        const repeat = leg===1 && prior && prior.week===g.week-1 && last!=null ?
          "A week after beating "+name(prior.sides[1-last])+" by "+points(margin(prior))+", "+manager(prior.sides[last])+" opens a two-week rematch." : meeting;
        return [repeat,live,stakes].filter(Boolean).join(" ");
      }
      if (g.week===15 && seed(b)===5) {
        const edge = first && second && first.mean!==second.mean ? first.mean>second.mean ? a : b : null;
        const formLead = edge && first && second ? manager(edge)+" has the hotter lineup, averaging "+points(Math.abs(first.mean-second.mean))+" more points per game over the last three." : meeting;
        const contrast = favorite && gap && edge && edge!==favorite ? "Yet "+name(favorite)+" projects to win by "+points(gap)+"." : "";
        return [formLead,contrast,live,stakes].filter(Boolean).join(" ");
      }
      if (g.week===16 && seed(a)===2 && second) {
        return [name(b)+" has scored as many as "+points(second.high)+" and as few as "+points(second.low)+" in its last three games.",meeting,live,stakes].filter(Boolean).join(" ");
      }
      const forecast = favorite && gap ? name(favorite)+" holds a projected "+points(gap)+"-point advantage." : "";
      return [meeting,live || forecast,stakes].filter(Boolean).join(" ");
    }
    const turnaround = final && prior && last!=null && winner && prior.sides[last]===loser ?
      manager(winner)+" reversed a Week "+prior.week+" loss to "+name(loser)+"." : "";
    const body = story?.body ?? (final && custom && winner && leg===2 && leader ?
      manager(winner)+(leader===winner ? " swept both weeks." : " won the return game by "+points(margin(g))+" after dropping the opener.") :
      final && official && winner && result!=null && g.week===17 ?
      manager(winner)+" secured the title by "+points(margin(g))+" points. "+name(loser)+" takes the ninth rookie pick as runner-up." :
      final && official && winner && turnaround && g.week!==17 ?
      turnaround+" This time the margin was "+points(margin(g))+" points." :
      final && official && winner && result!=null && seed(winner)>seed(loser) ?
      "Seeded No. "+seed(winner)+", "+manager(winner)+" ended the No. "+seed(loser)+" seed’s title bid by "+points(margin(g))+" points." :
      final ?
      (winner ? manager(winner)+(result===null?" took the tiebreaker.":" finished "+points(margin(g))+" points ahead of "+manager(loser)+".") :
        "Both teams finished on "+points(g.scores[0])+".") + " " +
      (custom ? leg===1 ? "That score carries into Week "+rules.weeks[1]+"." : "Both weeks count toward the draft order." :
        !official ? "Advancement awaits Sleeper’s ruling." : g.week===17 ? name(loser)+" finishes as runner-up." :
        g.week===15 ? name(loser)+" moves to the fifth-place game." : name(loser)+" moves to the third-place game.") :
      previewCopy());
    return <article className="panel edition-story" key={g.week+"-"+g.id}>
      <p className="edition-tag">Week {g.week} · {stage} · {g.status}</p>
      <h3>{headline}</h3>
      <div className="edition-sides">{[a,b].map(id=><div className="edition-side" key={id}>
        <Logo team={team(id)}/><div><strong>#{seed(id)} {name(id)}</strong><small>{form(id)}</small></div>
        {(final || g.status==="live") && <b>{points(g.scores[g.sides.indexOf(id)])}</b>}
      </div>)}</div>
      <p>{body}</p>
    </article>;
  }

  return <>
    {!!previews.length && <section className="edition-section"><h2>Matchup Previews</h2>
      <div className="edition-grid">{previews.map(article)}</div></section>}
    {!!recaps.length && <section className="edition-section"><h2>Playoff Recaps</h2>
      <div className="edition-grid">{recaps.map(article)}</div></section>}
  </>;
}

export function Storylines({season,teams,through,match,slots,rules}:Props) {
  const team = (id:number)=>teams.find(t=>t.id===id)!;
  const title = slots.find(s=>s.place===1);
  const champ = through>=17 && title?.game?.w && title.game.l ? team(title.game.w) : null;
  const scorer = [...teams.slice(0,6)].sort((a,b)=>b.pointsFor!-a.pointsFor!)[0];
  const path = champ && season.final.filter(g=>g.week>=15 && g.advanced===champ.id);
  const surviving = slots.filter(s=>s.round===through-14 && !s.place && s.game?.w && s.game.l);
  return <div className="edition-grid">
    {through>=15 && !champ && !surviving.length && <article className="panel edition-story">
      <h3>{scorer.name} led the playoff field in regular-season scoring</h3>
      <p>The No. {teams.indexOf(scorer)+1} seed averaged {points(scorer.pointsFor!/14)} points per game. The latest round still awaits an official decision.</p>
    </article>}
    {through===14 && <>
      <article className="panel edition-story edition-featured"><p className="edition-tag">Reseeding</p>
        <h3>{teams[0].name} has three possible opponents</h3>
        <p>Watch {teams[5].name} first. A win over {teams[2].name} sends the sixth seed straight to No. 1.
          Otherwise, {teams[0].name} gets whichever team survives the meeting between {teams[3].name} and {teams[4].name}.</p></article>
      <article className="panel edition-story"><p className="edition-tag">Regular-season scoring</p>
        <h3>{scorer.name} sets the pace among the final six</h3>
        <p>The No. {teams.indexOf(scorer)+1} seed scored {points(scorer.pointsFor)} points in 14 weeks, an average of {points(scorer.pointsFor!/14)}.
          {teams.indexOf(scorer)>=2 ? " Even with that scoring output, the road to a title takes three straight wins." : " A first-round bye cuts the path to two wins."}</p></article>
    </>}
    {surviving.map(s=>{
      const t = team(s.game!.w!);
      const seed = teams.indexOf(t)+1;
      const next = slots.find(n=>n.round===s.round+1 && (!n.place || n.place===1) && n.game && [n.a,n.b].includes(t.id));
      const other = next && (next.a===t.id ? next.b : next.a);
      return <article key={t.id} className="panel edition-story"><p className="edition-tag">Road to the title</p>
        <h3>{t.name} {seed>2?"keeps the run alive":"defends a top-two seed"}</h3>
        <p>After beating {team(s.game!.l!).name}, the No. {seed} seed {other ? "faces "+team(other).name : "awaits a confirmed opponent"} in Week {through+1}.</p></article>;
    })}
    {champ && path && <article className="panel edition-story edition-featured"><p className="edition-tag">Season in review</p>
      <h3>How {champ.name} won it all</h3><p>From the No. {teams.indexOf(champ)+1} seed, {champ.name} finished the season as champion.
        {path.length>0 && " The title run included wins over "+new Intl.ListFormat("en").format(path.map(g=>team(g.sides.find(id=>id!==champ.id)!).name))+"."}</p></article>}
    {through>=rules.weeks[0] && [8,6].map(start=>{
      const ids = teams.slice(start,start+2).map(t=>t.id);
      const {totals,winner,complete} = aggregate(rules.weeks.map(w=>match(w,...ids)),ids,rules);
      const [a,b] = totals;
      if (a==null || b==null) return null;
      const leader = team(ids[Number(b>a)]), other = team(ids[Number(a>=b)]);
      return <article key={start} className="panel edition-story"><p className="edition-tag">Rookie draft</p>
        <h3>{leader.name} {winner?"earns "+(start===8?"1.01":"1.03"):a===b?"is level with "+other.name:"leads on aggregate"}</h3>
        <p>{other.name} {a===b?"also scored "+points(a):"trails by "+points(Math.abs(a-b))} points.
          {winner ? start===8?" The second pick and last-place punishment go to "+other.name+".":" "+other.name+" gets the fourth pick." :
            complete?" The league has yet to confirm the outcome.":" The second leg counts toward the same total."}</p></article>;
    })}
  </div>;
}
