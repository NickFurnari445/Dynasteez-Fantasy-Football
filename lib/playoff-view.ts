import { cache } from "react";
import { getCurrentLeagueData, getLeagueResults } from "./sleeper";
import { phase } from "./postseason";
import { lastScored } from "./league-results";

export const playoffContext = cache(async () => {
  const data = await getCurrentLeagueData();
  const league = data.league.data;
  if (!league) return null;
  const label = phase(league,data.state.data);
  if (label !== "previous") return label && { label, id: league.league_id };
  const prior = (await getLeagueResults()).seasons.find(s => lastScored(s.league) >= 17);
  return prior ? { label: "Playoffs", id: prior.league.league_id } : null;
});
