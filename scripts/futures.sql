create table if not exists public.dynasteez_futures (
  league text not null,
  season text not null,
  week smallint not null check (week between 1 and 18),
  snapshot jsonb not null,
  primary key (league, season, week),
  check (snapshot @> jsonb_build_object('league', league, 'season', season, 'week', week))
);
alter table public.dynasteez_futures enable row level security;
revoke all on public.dynasteez_futures from anon, authenticated, service_role;
grant select, insert on public.dynasteez_futures to service_role;
