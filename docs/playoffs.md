# Dynasteez postseason

The league uses 14 regular-season weeks, six qualifiers, two byes and three single-week championship rounds. The regular-season roster record, points for and then higher points against match the season model. An exact tie across all three fields needs confirmation. The board waits for a complete set of equal-length records.

## League configuration

Edit the overrides map in lib/postseason.ts using the Sleeper league ID for that season. Each entry has three fields.

- `weeks` is the ordered pair of scoring weeks. The provisional default is [15, 16]. The current Week 15 feed matches both custom pairs. Week 16 has no published opponents and the handbook gives no dates.
- Set `confirmed` to true only after verifying the scoring window. Until then weekly scores and provisional sums remain visible. No official picks or punishment are awarded from those sums.
- Leave `tiebreak` null for an unresolved tie. Only select `"higherSeed"` if the league explicitly adopts that rule. A different ruling requires a new resolver. The futures model uses its existing random tie split for simulations only.

The site adds scores in hundredths, including commissioner overrides. Weekly spreads and totals refer to a single leg. A projected aggregate appears in the second leg when the opening leg is final and both lineups support a projection. Pick numbers describe original roster slots before trades.

## Season history and odds

The navigation and Overview use the same season selection. During a new league's preseason, the newest completed linked season is shown until NFL regular-season Week 1. Use /playoffs?season=YYYY for a completed year. This depends on Sleeper's previous_league_id chain, historical roster records, winners brackets and weekly scores. There is no new independent database.

Weekly Lines uses the existing team distribution and fair moneyline model. For current estimates the display can substitute a completed NFL starter's actual fantasy score and a published Sleeper kicker projection when long-distance splits are unavailable. The UI identifies the kicker approximation. These estimates never write pregame history. A live starter without verified remaining production pauses that matchup. Season futures continue to use finalized weeks only.

Run npm run test:sleeper for deterministic phase, reseeding, aggregate, archive and probability checks.
