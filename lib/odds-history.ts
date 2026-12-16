import { mkdir, readdir, readFile, writeFile, link, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { americanOdds, probabilityLabel } from "./odds-math";
import type { Team } from "./sleeper-types";
import type { Futures, Market } from "./season-odds";
import type { WeeklyResult } from "./weekly-odds";
import type { PregamePlayers } from "./newsletter-lineup";

export type Quote = { p: number; odds: string | null; status?: string };
export type ArchivedTeam = { name: string; manager: string | null; quotes: Record<string, Quote> };
export type OddsSnapshot = {
  teams?: Record<number, ArchivedTeam>;
  pregame?: { lines: WeeklyResult["lines"]; players?: PregamePlayers };
  league: string; season: string; week: number; version: string; at: string; futures: Futures;
};
type PregameSnapshot = Pick<OddsSnapshot, "league" | "season" | "week" | "version" | "at"> & {
  lines: WeeklyResult["lines"]; players?: PregamePlayers;
};

export function snapshotStore(root?: string) {
  const base = root && path.isAbsolute(root) && !process.env.VERCEL ? root : null;
  const directory = (league: string, season: string, version: string) => {
    if (!base || !/^\d+$/.test(league) || !/^\d{4}$/.test(season) || !/^\w[\w.-]*$/.test(version)) return null;
    return path.join(base, league, season, version);
  };
  async function save(snapshot: OddsSnapshot | PregameSnapshot, prefix: string, canonical = false) {
    const folder = directory(snapshot.league, snapshot.season, canonical ? "entering" : snapshot.version);
    if (!folder || !Number.isInteger(snapshot.week) || snapshot.week < 1 || snapshot.week > 18) return false;
    await mkdir(folder, { recursive: true });
    const temporary = path.join(folder, randomUUID() + ".tmp");
    try {
      await writeFile(temporary, JSON.stringify(snapshot), { flag: "wx" });
      await link(temporary, path.join(folder, `${prefix}-${snapshot.week}.json`));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    } finally {
      await unlink(temporary).catch(() => {});
    }
  }
  return {
    enabled: !!base,
    save: (snapshot: OddsSnapshot, canonical = false) => save(snapshot, "week", canonical),
    savePregame: (snapshot: PregameSnapshot) => save(snapshot, "pregame"),
    async getPregame(league: string, season: string, version: string, week: number): Promise<PregameSnapshot | null> {
      const folder = directory(league, season, version);
      if (!folder || !Number.isInteger(week) || week < 1 || week > 18) return null;
      try {
        const filename = path.join(/* turbopackIgnore: true */ folder, `pregame-${week}.json`);
        return JSON.parse(await readFile(/* turbopackIgnore: true */ filename, "utf8")) as PregameSnapshot;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async list(league: string, season: string, version: string) {
      const folder = directory(league, season, version);
      if (!folder) return [];
      const files = await readdir(/* turbopackIgnore: true */ folder).catch(error => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      });
      const snapshots = await Promise.all(files.filter(file => /^week-\d+\.json$/.test(file)).map(async file => {
        const filename = path.join(/* turbopackIgnore: true */ folder, file);
        const data = JSON.parse(await readFile(/* turbopackIgnore: true */ filename, "utf8")) as OddsSnapshot;
        return data;
      }));
      return snapshots.sort((a, b) => a.week - b.week);
    },
  };
}


// Keep the model output for newsletter comparisons and freeze presentation separately.
export function archiveTeams(teams: Team[], futures: Futures): Record<number, ArchivedTeam> {
  return Object.fromEntries(teams.map(({ id, name, manager }) => {
    const quotes: Record<string, Quote> = {};
    function add(key: string, p: number, certainty?: number) {
      if (!Number.isFinite(p) || p < 0 || p > 1) throw new Error("Incomplete futures market");
      const status = certainty === 1 ? key === "playoffs" ? "Clinched" : "Confirmed"
        : certainty === 0 ? "Eliminated" : undefined;
      quotes[key] = { p, odds: status ? null : americanOdds(p) ?? probabilityLabel(p), status };
    }
    for (const key of Object.keys(futures.markets) as Market[]) {
      add(key, futures.markets[key]![id], futures.certified[key]?.[id]);
    }
    futures.seeds.forEach((seed, i) => add("seed-" + (i + 1), seed[id],
      futures.seedsConfirmed || futures.certified.playoffs?.[id] === 0 ? seed[id] : undefined));
    return [id, { name, manager, quotes }];
  }));
}

// One atomic document per league/season/entering week. Model upgrades never change the key.
export function weeklyStore(root?: string, url?: string, secret?: string, request = fetch) {
  const local = snapshotStore(root);
  if (!url && !secret) return {
    enabled: local.enabled,
    list: (league: string, season: string) => local.list(league, season, "entering"),
    save: (snapshot: OddsSnapshot) => local.save(snapshot, true),
  };
  async function query(params: string, snapshot?: OddsSnapshot) {
    if (!url || !secret || !url.startsWith("https://")) throw new Error("Check snapshot configuration");
    const response = await request(url.replace(/\/$/, "") + "/rest/v1/dynasteez_futures?" + params, {
      cache: "no-store", method: snapshot ? "POST" : "GET", signal: AbortSignal.timeout(10000),
      headers: { apikey: secret, Authorization: "Bearer " + secret, "Content-Type": "application/json",
        Prefer: "resolution=ignore-duplicates,return=representation" },
      body: snapshot ? JSON.stringify({ league: snapshot.league, season: snapshot.season, week: snapshot.week, snapshot }) : undefined,
    });
    if (!response.ok) throw new Error("Snapshot storage returned HTTP " + response.status);
    return await response.json() as { snapshot: OddsSnapshot }[];
  }
  return {
    enabled: !!url && !!secret,
    async list(league: string, season: string) {
      const params = new URLSearchParams({ league: "eq." + league, season: "eq." + season, select: "snapshot", order: "week.asc" });
      return (await query(params.toString())).map(row => row.snapshot);
    },
    async save(snapshot: OddsSnapshot) {
      return (await query("on_conflict=league,season,week", snapshot)).length === 1;
    },
  };
}
