-- Simple Stardust (2026-12-11). Stardust is the center of the spiral and
-- does three things: a private journal, public notes, and finding people.
-- Every entry stands alone: a title, a body, and a time frame that
-- archives it when its time is up. Sage AI stays, and keeps the Stardust
-- Dictionary to understand people.
--
-- Everything else is dropped. A full backup of every table was saved
-- first, outside the repo (C:\Users\sagep\StardustBackup-2026-12-11).
-- Logins and display names stay.

-- 1. Drop the old tools.
drop table if exists
  post_reports, contacts, contact_swaps, bet_stories, note_archives,
  dictionary_labels, thread_reports, worthy_entries, dictionary_messages,
  after_school_lessons, notices, dictionary_sparks, notes, word_list_words,
  journal_entries, profile_entry_messages, noun_visits, dictionary_comments,
  birthdays, user_dictionaries, post_joins, dictionary_reports,
  board_confirmations, organizations, custom_entries, post_saves,
  after_school_weeks, post_comments, post_boards, post_replies,
  account_entries, post_kinds, word_lists, posts, profile_entry_reports,
  organization_posts, user_blocks, after_school_schedule,
  organization_members, tickers, adult_confirmations, profile_entries,
  my_words, comment_reports, post_votes, dictionary_members, profile_fields,
  personal_definitions, personal_terms
cascade;

-- 2. Keep only the Stardust Dictionary.
delete from stewards where dictionary_id is not null;
delete from dictionaries where address <> 'stardust';
delete from terms t where not exists (select 1 from definitions d where d.term_id = t.id);

-- Sage's old conversations go with the old tools.
delete from conversations;

-- 3. A new account is just a profile.
create or replace function handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into profiles (id, display_name)
  values (new.id, new.raw_user_meta_data->>'display_name');
  return new;
end;
$$;

-- 4. Profiles: a name and a public "how to reach me" line, readable by all.
alter table profiles add column if not exists reach_me text not null default ''
  check (char_length(reach_me) <= 300);
update profiles set preferences = '{}'::jsonb;

do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('profiles', 'dictionaries', 'terms', 'definitions')
  loop
    execute format('drop policy %I on %I', p.policyname, p.tablename);
  end loop;
end $$;

alter table profiles enable row level security;
create policy "anyone reads profiles" on profiles for select using (true);
create policy "you update your profile" on profiles for update using (id = auth.uid()) with check (id = auth.uid());

alter table dictionaries enable row level security;
alter table terms enable row level security;
alter table definitions enable row level security;
create policy "anyone reads the dictionary" on dictionaries for select using (true);
create policy "anyone reads terms" on terms for select using (true);
create policy "anyone reads definitions" on definitions for select using (true);

-- 5. Entries: a journal entry (private) or a note (public). One table.
create table entries (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  kind text not null check (kind in ('journal', 'note')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null default '' check (char_length(body) <= 50000),
  time_frame text not null default 'month'
    check (time_frame in ('day', 'week', 'month', 'year', 'decade', 'life')),
  -- Where it sits on your spiral, center out.
  ring text not null default 'stardust'
    check (ring in ('stardust', 'people', 'play', 'work', 'home')),
  expires_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- No two of your open entries share a title, so a title names one thing.
create unique index entries_owner_title on entries (owner_user_id, lower(btrim(title))) where archived_at is null;
create index entries_owner_idx on entries (owner_user_id, updated_at desc);
create index entries_public_idx on entries (updated_at desc) where kind = 'note' and archived_at is null;

create table entry_reports (
  entry_id uuid not null references entries(id) on delete cascade,
  reporter uuid not null default auth.uid() references profiles(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  primary key (entry_id, reporter)
);

-- Three reports hide a note until a moderator looks.
create or replace function entry_report_count(e uuid)
returns int language sql stable security definer set search_path = public
as $$ select count(*)::int from entry_reports where entry_id = e $$;
grant execute on function entry_report_count(uuid) to anon, authenticated;

alter table entries enable row level security;
create policy "you read your entries" on entries for select using (owner_user_id = auth.uid());
create policy "anyone reads open notes" on entries for select using (
  kind = 'note' and archived_at is null
  and (expires_at is null or expires_at > now())
  and entry_report_count(id) < 3
);
create policy "moderators read notes" on entries for select using (kind = 'note' and is_moderator());
create policy "you write entries" on entries for insert with check (owner_user_id = auth.uid());
create policy "you edit your entries" on entries for update using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());
create policy "you delete your entries" on entries for delete using (owner_user_id = auth.uid());
create policy "moderators delete notes" on entries for delete using (kind = 'note' and is_moderator());

alter table entry_reports enable row level security;
create policy "you report notes" on entry_reports for insert with check (
  reporter = auth.uid()
  and exists (select 1 from entries e where e.id = entry_id and e.kind = 'note' and e.owner_user_id <> auth.uid())
);
create policy "moderators read reports" on entry_reports for select using (is_moderator() or reporter = auth.uid());
create policy "moderators clear reports" on entry_reports for delete using (is_moderator());

-- Time's up: archived. Runs daily from /api/keepalive; reads also check expires_at.
create or replace function sweep_expired_entries()
returns int language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  update entries set archived_at = expires_at
  where archived_at is null and expires_at is not null and expires_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function sweep_expired_entries() to anon, authenticated;

-- 6. Connections. You tap Connect on someone; when they tap it back, you match.
create table connections (
  from_user uuid not null default auth.uid() references profiles(id) on delete cascade,
  to_user uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_user, to_user),
  check (from_user <> to_user)
);

alter table connections enable row level security;
create policy "you see your connections" on connections for select using (from_user = auth.uid() or to_user = auth.uid());
create policy "you connect" on connections for insert with check (from_user = auth.uid());
create policy "you undo or decline" on connections for delete using (from_user = auth.uid() or to_user = auth.uid());

create or replace function is_match(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (select 1 from connections where from_user = a and to_user = b)
     and exists (select 1 from connections where from_user = b and to_user = a)
$$;
grant execute on function is_match(uuid, uuid) to authenticated;

-- 7. The reveal: a line only your matches see (a phone number, an email).
create table reveals (
  user_id uuid primary key default auth.uid() references profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 300)
);

alter table reveals enable row level security;
create policy "you manage your reveal" on reveals for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "matches read your reveal" on reveals for select using (is_match(auth.uid(), user_id));
