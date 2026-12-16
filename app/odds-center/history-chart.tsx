"use client";

import { useState } from "react";
import { Avatar } from "../components/avatar";
import { americanOdds, probabilityLabel } from "@/lib/odds-math";
import type { OddsSnapshot, Quote } from "@/lib/odds-history";
import { marketLabels } from "@/lib/season-odds";

const colors = ["#6b2dac", "#b8450c", "#007590", "#b32268", "#357b2e", "#544bd1", "#996000", "#9c2121", "#00786b", "#634349"];

const price = (quote: Quote) => quote.status ?? quote.odds ?? "—";
const percent = (quote: Quote) => probabilityLabel(quote.p, undefined, !!quote.status);

export default function HistoryChart({ teams, snapshots, storageAvailable, through }: {
  teams: { id: number; name: string; avatars?: string[] }[]; snapshots: OddsSnapshot[]; storageAvailable: boolean; through: number;
}) {
  const [market, setMarket] = useState("champion");
  const [odds, setOdds] = useState(false);
  const [hidden, setHidden] = useState<number[]>([]);
  const [active, setActive] = useState("");
  const labels: Record<string, string> = { ...marketLabels };
  for (const snapshot of snapshots) snapshot.futures.seeds.forEach((_, i) => {
    labels["seed-" + (i + 1)] = "Final seed #" + (i + 1);
  });
  const roster = new Map(teams.map(team => [team.id, team]));
  for (const snapshot of snapshots) for (const [id, team] of Object.entries(snapshot.teams ?? {})) {
    if (!roster.has(+id)) roster.set(+id, { id: +id, name: team.name });
  }
  const last = Math.max(through, ...snapshots.map(row => row.week), 1);
  const weeks = Array.from({ length: last }, (_, i) => i + 1);
  const byWeek = new Map(snapshots.map(row => [row.week, row]));
  const x = (week: number) => last === 1 ? 204 : 45 + (week - 1) / (last - 1) * 318;
  const y = (p: number) => 192 - p * 170;
  const series = [...roster.values()].map((team, index) => {
    const color = colors[index % colors.length];
    const points = snapshots.flatMap(snapshot => {
      const { week, at } = snapshot;
      const saved = snapshot.teams?.[team.id];
      const quote = saved?.quotes[market];
      if (!saved || !quote) return [];
      const prior = byWeek.get(week - 1)?.teams?.[team.id]?.quotes[market];
      const change = prior ? (quote.p - prior.p) * 100 : null;
      const key = team.id + "/" + week;
      const tip = `Week ${week} · ${saved.name} · ${percent(quote)} · ${price(quote)} · ${at.slice(0, 10)}`;
      return [{ key, week, saved, quote, prior, change, tip, color }];
    });
    return { team, points, color };
  });
  const visible = series.filter(row => !hidden.includes(row.team.id));
  const rows = visible.flatMap(row => row.points).sort((a, b) => b.week - a.week);
  const missing = weeks.filter(week => !series.some(row => row.points.some(point => point.week === week)));
  return <section className="odds-card odds-history">
    <div className="odds-week-heading"><h2>Entering each week</h2>
      <label>Market<select value={market} onChange={event => { setMarket(event.target.value); setActive(""); }}>
        {Object.entries(labels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Vertical axis<select value={Number(odds)} onChange={event => setOdds(event.target.value === "1")}>
        <option value="0">Probability</option><option value="1">American odds</option>
      </select></label>
    </div>
    {!!missing.length && <p className="odds-note">Unavailable weeks · {missing.join(", ")}</p>}
    {!snapshots.length ? <p className="odds-empty">{storageAvailable ? "No recorded snapshots yet." :
      "Weekly archive unavailable. Check snapshot storage."}</p> : <>
      <div className="odds-chart-legend">
        <button type="button" onClick={() => setHidden([])}>Show all</button>
        <button type="button" onClick={() => setHidden([...roster.keys()])}>Clear</button>
        {series.map(({ team, color }) => <button type="button" key={team.id} aria-pressed={!hidden.includes(team.id)}
          onClick={() => setHidden(current => current.includes(team.id) ? current.filter(id => id !== team.id) : [...current, team.id])}>
          <span style={{ backgroundColor: color }}/><Avatar sources={team.avatars} size={19}/>{team.name}</button>)}
      </div>
      {!rows.length ? <p className="odds-empty">{visible.length ? "No recorded values for this selection." : "Choose teams above to compare."}</p> : <>
        <div className="odds-chart-area">
          <svg viewBox="0 0 382 222" role="group" aria-label={labels[market] + " by week"}>
            {(odds ? [0.1, 0.25, 0.5, 0.75, 0.9] : [0, 0.25, 0.5, 0.75, 1]).map(p => <g key={p}>
              <line x1="45" x2="363" y1={y(p)} y2={y(p)} stroke="#e8dfec"/>
              <text x="40" y={y(p) + 4} textAnchor="end">{odds ? americanOdds(p) : p * 100 + "%"}</text>
            </g>)}
            {weeks.filter(w => (last - w) % Math.ceil(last / 8) === 0).map(w =>
              <text key={w} x={x(w)} y="211" textAnchor="middle">W{w}</text>)}
            {visible.map(({ team, points, color }) => <g key={team.id}>
              <path d={points.map(({ week, quote }, i) =>
                `${points[i - 1]?.week === week - 1 ? "L" : "M"}${x(week)},${y(quote.p)}`).join(" ")} fill="none" stroke={color} strokeWidth="2"/>
              {points.map(point => <circle key={point.key} cx={x(point.week)} cy={y(point.quote.p)} r="5"
                fill={color} stroke="white" tabIndex={0} aria-label={point.tip}
                onMouseEnter={() => setActive(point.key)} onFocus={() => setActive(point.key)} onClick={() => setActive(point.key)}/>)}
            </g>)}
          </svg>
        </div>
        <p className="odds-chart-tooltip" aria-live="polite">{rows.find(row => row.key === active)?.tip ??
          "Focus or tap a point for the recorded price. Toggle teams to isolate overlapping lines."}</p>
        <p className="odds-note">Changes compare consecutive weeks. {odds && "Prices follow implied probability, with +100 at even money. "}Swipe the table for price changes.</p>
        <div className="odds-seed-wrap" tabIndex={0} role="region" aria-label="Weekly odds table">
          <table><thead><tr><th>Week</th><th>Team</th><th>Chance</th><th>Δ pp</th><th>Odds</th><th>Previous → current</th></tr></thead>
            <tbody>{rows.map(({ key, week, saved, quote, prior, change, color }) => <tr key={key}>
              <td style={{ borderColor: color }}>{week}</td><td>{saved.name}<small>{saved.manager}</small></td>
              <td>{percent(quote)}</td><td className={change && change > 0 ? "odds-up" : change ? "odds-down" : ""}>
                {change === null ? "—" : (change > 0 ? "+" : "") + change.toFixed(2)}</td>
              <td>{price(quote)}</td><td>{prior ? price(prior) + " → " + price(quote) : "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </>}
  </section>;
}
