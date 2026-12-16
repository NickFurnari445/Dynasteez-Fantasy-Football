// Offline transfer for immutable entering-week archives. No database credentials needed.
const fs = require("node:fs");
const path = require("node:path");
const root = process.env.ODDS_HISTORY_DIRECTORY || path.resolve(".dynasteez-odds");
const statements = [];
for (const league of fs.readdirSync(root).filter(name => /^\d+$/.test(name))) {
  for (const season of fs.readdirSync(path.join(root, league)).filter(name => /^\d{4}$/.test(name))) {
    const folder = path.join(root, league, season, "entering");
    if (!fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder).filter(name => /^week-\d+\.json$/.test(name))) {
      const snapshot = JSON.parse(fs.readFileSync(path.join(folder, name), "utf8"));
      if (snapshot.league !== league || snapshot.season !== season || name !== `week-${snapshot.week}.json` ||
          !Number.isInteger(snapshot.week) || !snapshot.teams || !snapshot.futures) throw new Error("Invalid archive " + name);
      const hex = Buffer.from(JSON.stringify(snapshot)).toString("hex");
      statements.push(`insert into public.dynasteez_futures (league,season,week,snapshot)
values ('${league}','${season}',${snapshot.week},convert_from(decode('${hex}','hex'),'UTF8')::jsonb)
on conflict (league,season,week) do nothing;`);
    }
  }
}
if (!statements.length) throw new Error("No entering-week archives found");
fs.writeFileSync(path.join(root, "import.sql"), statements.join("\n") + "\n");
console.log("Exported", statements.length, "weekly snapshots to", path.join(root, "import.sql"));
