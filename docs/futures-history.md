# Weekly futures history

## Local review

Start the app normally and open `/odds-center?tab=history`. The default local archive lives under `.dynasteez-odds/<league>/<season>/entering/` and is ignored by Git. Set `ODDS_HISTORY_DIRECTORY` to an absolute path to use a different persistent local folder. Local file storage is disabled on Vercel.

The authenticated endpoint is `GET /api/cron/futures`. Set a random server-only `CRON_SECRET` before starting the server. Send the header `Authorization: Bearer <CRON_SECRET>` to exercise it locally. A second call should report “already captured”. Ordinary page loads only read the futures archive. The separate legacy pregame lineup cache may also be populated during local newsletter previews.

## Production setup

1. Choose a Supabase Postgres project with the REST Data API enabled. Review the provider’s usage limits and costs first. The adapter uses built-in fetch and requires no SDK.
2. Run [the table setup](../scripts/futures.sql) in the SQL editor. This restricts access to the service role and grants it insert and select on this table.
3. To preserve locally recorded snapshots, run `node scripts/export-futures.cjs` from the repo root and execute the generated `.dynasteez-odds/import.sql` in the same SQL editor. Review that file before running it. Duplicate weeks are skipped. The export keeps the original capture timestamp and model version.
4. Set `SUPABASE_URL` (HTTPS project URL), `SUPABASE_SERVICE_ROLE_KEY` (server-side service-role JWT), and a strong random `CRON_SECRET` in Vercel production. Keep secrets out of public variables, logs and Git. Local instances with database credentials use that database too. Use a separate project for integration tests.
5. After a future production deployment, check the Vercel Cron Jobs dashboard for `/api/cron/futures` at 14:00 UTC daily. Review function logs for 503 failures and check for a new row before kickoff. A failed capture can be retried with the authenticated request during the pregame window.

## Capture rules

A row represents the week **entered**. The league and season, entering week, UTC capture time, model version, original roster IDs, team names, manager names, market IDs, probabilities, displayed prices and confirmed outcomes are stored together. The document also retains the model output for newsletter comparisons and optional pregame evidence for lineup analysis. Each roster and market appears once in its keyed map. A primary key on league, season and week and an insert with conflict-ignore prevent partial or duplicate writes even if two jobs overlap.

The job checks NFL state, the league’s last scored week, the previous finals, the current slate, model readiness, and the postseason draw. It stops at the first NFL game date in UTC because the schedule feed can omit kickoff times. The daily run retries on subsequent pregame days. A missed window stays blank. Week 1 has no prior season sample in this model. An unavailable market remains absent. A simulated zero differs from certified elimination. Price changes are shown as previous and current prices because subtracting across even money is misleading.

Pre-existing files under version-numbered folders used the last scored week and could be created by arbitrary visits. Keep those files separate from verified entering-week snapshots. A present-day Sleeper feed cannot prove the original weekly schedule, corrections, model inputs and capture-time identities. This migration imports only actual entering-week records.
