import type { Team } from "@/lib/sleeper-types";
import type { Game } from "@/lib/league-results";
import { aggregate, type championshipSlots, type consolationRules } from "@/lib/postseason";
import { points } from "@/lib/sleeper-model";
import { Avatar } from "./avatar";

type Slot = ReturnType<typeof championshipSlots>[number];
export type TournamentProps = {
  teams: Team[];
  slots: Slot[];
  through: number;
  rules: ReturnType<typeof consolationRules>;
  match: (week:number,a?:number,b?:number) => Game | undefined;
  projected: (game:Game|undefined,id:number) => number | undefined;
};

export function Logo({team}: {team:Team}) {
  const initials = team.name.split(/\s+/).slice(0,2).map(word=>word[0]).join("").toUpperCase();
  return <Avatar sources={team.avatars} size={28} fallback={<span className="team-avatar edition-initials" aria-hidden>{initials}</span>}/>;
}

function score(game:Game|undefined,id:number) {
  return game && ["live","final"].includes(game.status) ? game.scores[game.sides.indexOf(id)] : null;
}

function Side({teams,id,winner,value,detail,champion,bye}: {
  teams:Team[]; id?:number; winner?:number|null; value?:number|null; detail?:string; champion?:boolean; bye?:boolean;
}) {
  const index = teams.findIndex(t=>t.id===id);
  const team = teams[index];
  if (!team) return <div className="po-side po-tbd"><span>–</span><i aria-hidden>?</i>TBD</div>;
  const won = winner ? winner===id : undefined;
  return <div className="po-side" data-won={won}>
    <span>{index+1}</span><Logo team={team}/>
    <strong>{team.name}{detail && <small>{detail}</small>}</strong>
    {bye && <em>Bye</em>}
    {won && <em aria-label={champion?"Champion":"Winner"}>{champion?"★":"✓"}</em>}
    <b>{points(value)}</b>
  </div>;
}

export const rounds = ["Quarterfinals","Semifinals","Championship"];
export function Tournament({teams,slots,through,match,rules,projected}:TournamentProps) {
  const picture = through<14;
  const columns = rounds.map((_,i)=>slots.filter(s=>s.round===i+1 && (!s.place || s.place===1)));
  const settled = columns[1].every(s=>s.game && !s.conflict);
  // Put each completed quarterfinal on the same row as its winner's official semifinal.
  if (settled && columns[0][1].game?.w===columns[1][0].b) columns[0].reverse();
  return <>
    <div className="po-tree" aria-label="Championship bracket">
      {columns.map((round,i)=><section className="po-round" key={rounds[i]}>
        <h3>{rounds[i]}<small>Week {15+i}</small></h3>
        <div className="po-draw">
          {round.map((s,j)=>{
            const game = match(15+i,s.a,s.b);
            const winner = through>=15+i ? game?.advanced : undefined;
            const status = picture ? "Hypothetical" : s.conflict ? "Seed conflict" :
              !s.game ? "Awaiting draw" : winner ? "Final" : game?.status==="live" ? "Live" :
              game?.status==="upcoming" ? "Upcoming" : "Pending";
            return <article className="po-game" key={j}>
              <header><span>{i===2 ? winner ? "League champion" : "Title game" : (i===0?"QF ":"SF ")+(j+1)}</span>
                <span data-status={status}>{status}</span></header>
              {[s.a,s.b].map((id,k)=><Side key={k} teams={teams} id={id} winner={winner} champion={i===2}
                bye={i===1 && k===0 && through<15} value={id && score(game,id)}/>)}
            </article>;
          })}
          {i<2 && <svg aria-hidden="true" viewBox="0 0 40 100" preserveAspectRatio="none" className="po-connector">
            <path vectorEffect="non-scaling-stroke" strokeDasharray={!i&&!settled?"4 4":undefined}
              d={i ? "M0 0 H20 V100 H0 M20 50 H40" : settled ? "M0 0 H40 M0 100 H40" : "M0 0 H40 M0 100 H40 M20 0 V100"}/>
          </svg>}
        </div>
      </section>)}
    </div>
    <div className="po-key"><b>Reseeding</b> #1 faces the lowest remaining seed. #2 faces the other quarterfinal winner.</div>
    <h2>Consolation</h2>
    <div className="po-race">{[6,8].map(start=>{
      const ids = teams.slice(start,start+2).map(t=>t.id);
      const games = rules.weeks.map(w=>match(w,...ids));
      const {totals,winner,complete} = aggregate(games,ids,rules);
      const leg = games[0]?.status==="final" ? 1 : 0;
      const status = picture ? "Hypothetical" : winner ? "Final" : complete ? "Decision pending" :
        "Leg "+(leg+1)+" · "+(games[leg]?.status ?? "Pending");
      return <article key={start} className="po-game">
        <header><span>Two-week total</span><span data-status={games[leg]?.status==="live"?"Live":status}>{status}</span></header>
        {ids.map((id,k)=>{
          const first = score(games[0],id);
          const estimate = projected(games[1],id);
          const detail = rules.weeks.map((w,i)=>"W"+w+" "+points(score(games[i],id))).join(" · ")+
            (estimate!=null && first!=null && leg===1 ? " · Proj. "+points(first+estimate) : "");
          return <Side key={id} teams={teams} id={id} winner={winner} value={totals[k]} detail={detail}/>;
        })}
        <footer>{start===8 ? <><b>Winner 1.01</b> · Loser 1.02 + last-place punishment</> :
          <><b>Winner 1.03</b> · Loser 1.04</>}</footer>
      </article>;
    })}</div>
    <div className="po-key">{!rules.confirmed && "Provisional scoring weeks · Awards await league confirmation. "}
      {!rules.tiebreak && "Ties await a league ruling."}</div>
  </>;
}
