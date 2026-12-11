-- Shared cards (2026-12-11). A third answer to "who sees it":
--   journal  only you
--   shared   you and the people you invite (from your matches)
--   note     everyone
-- Members read the card and add replies under it; only the owner edits
-- the card itself. Any type can be shared: a meetup (event), a list of
-- what a group needs (resource), a project (thought), even a person card.
-- Switching a shared card back to journal keeps the member list hidden, so
-- sharing it again brings the same people back.

alter table entries drop constraint if exists entries_kind_check;
alter table entries add constraint entries_kind_check check (kind in ('journal', 'shared', 'note'));

create table if not exists entry_members (
  entry_id uuid not null references entries(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (entry_id, user_id)
);
create index if not exists entry_members_user_idx on entry_members (user_id);

create table if not exists entry_replies (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references entries(id) on delete cascade,
  author uuid not null default auth.uid() references profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists entry_replies_entry_idx on entry_replies (entry_id, created_at);

-- Definer helpers, so the policies below don't loop through each other.
create or replace function is_entry_member(e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from entry_members where entry_id = e and user_id = auth.uid())
$$;
create or replace function is_entry_owner(e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from entries where id = e and owner_user_id = auth.uid())
$$;
create or replace function is_shared_entry(e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from entries where id = e and kind = 'shared')
$$;
grant execute on function is_entry_member(uuid), is_entry_owner(uuid), is_shared_entry(uuid) to authenticated;

drop policy if exists "members read shared cards" on entries;
create policy "members read shared cards" on entries for select
  using (kind = 'shared' and is_entry_member(id));

alter table entry_members enable row level security;
drop policy if exists "owner and members see the members" on entry_members;
create policy "owner and members see the members" on entry_members for select
  using (is_entry_owner(entry_id) or user_id = auth.uid() or (is_shared_entry(entry_id) and is_entry_member(entry_id)));
drop policy if exists "owner invites a match" on entry_members;
create policy "owner invites a match" on entry_members for insert
  with check (is_entry_owner(entry_id) and user_id <> auth.uid() and is_match(auth.uid(), user_id));
drop policy if exists "owner removes, or you leave" on entry_members;
create policy "owner removes, or you leave" on entry_members for delete
  using (is_entry_owner(entry_id) or user_id = auth.uid());

alter table entry_replies enable row level security;
drop policy if exists "owner and members read replies" on entry_replies;
create policy "owner and members read replies" on entry_replies for select
  using (is_shared_entry(entry_id) and (is_entry_owner(entry_id) or is_entry_member(entry_id)));
drop policy if exists "owner and members reply" on entry_replies;
create policy "owner and members reply" on entry_replies for insert
  with check (author = auth.uid() and is_shared_entry(entry_id) and (is_entry_owner(entry_id) or is_entry_member(entry_id)));
drop policy if exists "you or the owner remove a reply" on entry_replies;
create policy "you or the owner remove a reply" on entry_replies for delete
  using (author = auth.uid() or is_entry_owner(entry_id));

-- Search: "mine" now includes cards shared with you.
create or replace function search_cards(
  p_scope text default 'mine',
  p_words text[] default '{}',
  p_types text[] default null,
  p_rings text[] default null,
  p_type_hints text[] default '{}',
  p_ring_hints text[] default '{}',
  p_when text default 'open',
  p_lat double precision default null,
  p_lng double precision default null,
  p_limit int default 60
)
returns table (id uuid, score real, parts jsonb)
language sql stable security invoker
set search_path = public, extensions
as $$
  with q as (
    select
      coalesce(array(select lower(btrim(w)) from unnest(p_words) w where btrim(w) <> ''), '{}') as words,
      -- The search as typed: the first spelling of each word.
      lower(btrim(array_to_string(array(select split_part(w, '|', 1) from unnest(p_words) w), ' '))) as phrase,
      -- Any of the words or their other spellings (OR), with endings: for the rank.
      (select string_agg('(' || plainto_tsquery('english', a)::text || ')', ' | ')
         from unnest(p_words) w, unnest(string_to_array(lower(w), '|')) a
         where plainto_tsquery('english', a)::text <> '')::tsquery as any_word
  ),
  base as (
    select e.*
    from entries e
    where
      (case when p_scope = 'public'
        then e.kind = 'note' and e.archived_at is null and (e.expires_at is null or e.expires_at > now())
        else e.owner_user_id = auth.uid() or (e.kind = 'shared' and is_entry_member(e.id)) end)
      and (p_types is null or e.type = any (p_types))
      and (p_rings is null or e.ring = any (p_rings))
      and (case coalesce(p_when, 'open')
        when 'all' then true
        when 'archived' then e.archived_at is not null or (e.expires_at is not null and e.expires_at <= now())
        when 'upcoming' then e.archived_at is null and e.starts_at is not null and coalesce(e.ends_at, e.starts_at) >= now()
        when 'week' then e.archived_at is null and (
          (e.starts_at is not null and e.starts_at < now() + interval '7 days' and coalesce(e.ends_at, e.starts_at) >= now())
          or (e.starts_at is null and e.updated_at > now() - interval '7 days'))
        else e.archived_at is null and (e.expires_at is null or e.expires_at > now()) end)
  ),
  scored as (
    select
      b.id,
      b.updated_at,
      q.words,
      -- Words found with endings allowed.
      (select count(*) from unnest(q.words) w where exists (
        select 1 from unnest(string_to_array(w, '|')) a
        where numnode(plainto_tsquery('english', a)) > 0 and b.search @@ plainto_tsquery('english', a))) as found,
      -- Words found as plain text anywhere (part of a word counts).
      (select count(*) from unnest(q.words) w where exists (
        select 1 from unnest(string_to_array(w, '|')) a
        where char_length(a) >= 3 and lower(b.title || ' ' || b.body || ' ' || coalesce(b.place_area, '') || ' ' || coalesce(b.place_address, '')) like '%' || a || '%')) as plain,
      -- Words found exactly as typed.
      (select count(*) from unnest(q.words) w
        where lower(b.title || ' ' || b.body) ~ ('\m' || regexp_replace(split_part(w, '|', 1), '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') || '\M')) as exact,
      case when cardinality(q.words) = 0 then 0
        else coalesce(ts_rank_cd('{0.1, 0.2, 0.4, 1.0}', b.search, q.any_word, 1), 0)
      end as rank,
      case when q.phrase = '' then 0 else word_similarity(q.phrase, lower(b.title)) end as sim,
      q.phrase <> '' and lower(b.title) like '%' || q.phrase || '%' as in_title,
      q.phrase <> '' and lower(b.title) like q.phrase || '%' as title_starts,
      b.type = any (p_type_hints) as type_hit,
      b.ring = any (p_ring_hints) as ring_hit,
      case when p_lat is not null and b.lat is not null then km_between(p_lat, p_lng, b.lat, b.lng) end as km,
      extract(epoch from now() - b.updated_at) / 86400.0 as age_days,
      case when b.starts_at is null then null else extract(epoch from b.starts_at - now()) / 86400.0 end as days_until,
      b.starts_at is not null and coalesce(b.ends_at, b.starts_at) < now() as event_over,
      p_scope = 'public' and auth.uid() is not null and b.owner_user_id <> auth.uid()
        and exists (select 1 from connections c where c.from_user = auth.uid() and c.to_user = b.owner_user_id)
        and exists (select 1 from connections c where c.from_user = b.owner_user_id and c.to_user = auth.uid()) as from_match,
      case when p_scope = 'public' then entry_report_count(b.id) else 0 end as reports
    from base b, q
  ),
  pts as (
    select s.*,
      case when cardinality(s.words) = 0 then 0 else
        25.0 * s.found / cardinality(s.words)
        + 10.0 * least(1.0, s.rank * 4)
        + case when s.in_title then 10 else 0 end
        + case when s.title_starts then 5 else 0 end
        + case when s.exact > 0 then 4 else 0 end
        + case when s.sim >= 0.4 then 8.0 * s.sim else 0 end
        + case when s.plain > s.found then 4 else 0 end
      end as p_words,
      (case when s.type_hit then 8 else 0 end) + (case when s.ring_hit then 6 else 0 end) as p_intent,
      case when s.km is null then 0 else 15.0 / (1 + s.km / 3) end as p_near,
      6.0 * exp(-greatest(s.age_days, 0) / 30.0)
        + case when s.days_until is not null and s.days_until >= -0.5 and s.days_until <= 14 then 10.0 * (1 - greatest(s.days_until, 0) / 14.0) else 0 end
        - case when s.event_over and coalesce(p_when, 'open') not in ('archived', 'all') then 8 else 0 end as p_time,
      (case when s.from_match then 6 else 0 end) - 10 * s.reports as p_trust
    from scored s
  )
  select
    p.id,
    (p.p_words + p.p_intent + p.p_near + p.p_time + p.p_trust)::real as score,
    jsonb_build_object(
      'words', round(p.p_words::numeric, 1), 'intent', p.p_intent, 'near', round(p.p_near::numeric, 1),
      'time', round(p.p_time::numeric, 1), 'trust', p.p_trust, 'km', round(p.km::numeric, 1)
    ) as parts
  from pts p
  where cardinality(p.words) = 0 or p.found > 0 or p.plain > 0 or p.sim >= 0.4
  order by score desc, p.updated_at desc
  limit least(greatest(coalesce(p_limit, 60), 1), 200)
$$;
grant execute on function search_cards(text, text[], text[], text[], text[], text[], text, double precision, double precision, int) to anon, authenticated;
