-- Card types and ranked search (2026-12-11).
--
-- Every card already answers "who sees it" (journal or note) and "what part
-- of life" (the five rings). Now it also answers "what is it":
--   thought (default), person, place, event, org, resource.
-- Each type adds at most one small field:
--   place    -> place_area ("Capitol Hill, Seattle"), optional place_address, optional pin (lat, lng)
--   event    -> starts_at, optional ends_at
--   org      -> link
--   resource -> have_need ('have' or 'need'), optional link
--   person   -> nothing (the title is the name)
-- Rules:
--   * A person card is never a public note (it protects people who never joined).
--   * A public pin is rounded to about 1 km (neighborhood), done here in the
--     database so no page can skip it.
-- Search: one ranked function, search_cards(), that scores each card with
-- points (words, place, time, nearness, reports). See the comments in it.
-- Purely additive: new columns with defaults, a trigger, an index, a function.

create extension if not exists pg_trgm with schema extensions;

alter table entries
  add column if not exists type text not null default 'thought'
    check (type in ('thought', 'person', 'place', 'event', 'org', 'resource')),
  add column if not exists place_area text check (char_length(place_area) <= 120),
  add column if not exists place_address text check (char_length(place_address) <= 200),
  add column if not exists lat double precision check (lat between -90 and 90),
  add column if not exists lng double precision check (lng between -180 and 180),
  add column if not exists starts_at timestamptz,
  add column if not exists ends_at timestamptz,
  add column if not exists link text check (link ~* '^https?://' and char_length(link) <= 500),
  add column if not exists have_need text check (have_need in ('have', 'need'));

alter table entries drop constraint if exists entries_person_not_public;
alter table entries add constraint entries_person_not_public check (type <> 'person' or kind <> 'note');
alter table entries drop constraint if exists entries_pin_pair;
alter table entries add constraint entries_pin_pair check ((lat is null) = (lng is null));
alter table entries drop constraint if exists entries_event_order;
alter table entries add constraint entries_event_order check (ends_at is null or starts_at is null or ends_at >= starts_at);

-- Public pins: rounded to 2 decimals (about 1 km). Private pins stay exact.
create or replace function round_public_pin()
returns trigger language plpgsql as $$
begin
  if new.kind = 'note' and new.lat is not null then
    new.lat := round(new.lat::numeric, 2)::double precision;
    new.lng := round(new.lng::numeric, 2)::double precision;
  end if;
  return new;
end $$;
drop trigger if exists entries_round_public_pin on entries;
create trigger entries_round_public_pin before insert or update on entries
  for each row execute function round_public_pin();

-- The words of a card, weighted: title A, place B, body C. English
-- stemming, so "walk" finds "walking" and "walked".
alter table entries add column if not exists search tsvector generated always as (
  setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
  setweight(to_tsvector('english', coalesce(place_area, '') || ' ' || coalesce(place_address, '')), 'B') ||
  setweight(to_tsvector('english', coalesce(body, '')), 'C')
) stored;
create index if not exists entries_search_idx on entries using gin (search);
create index if not exists entries_title_trgm on entries using gin (lower(title) extensions.gin_trgm_ops);
create index if not exists entries_type_idx on entries (owner_user_id, type);
create index if not exists entries_starts_idx on entries (starts_at) where starts_at is not null;

-- Distance in km between two points (haversine).
create or replace function km_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 6371 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ))
$$;

-- Ranked search over the cards you can see. Row-level security still
-- decides what's visible; this only filters and scores.
--
--   p_scope  'mine' (your cards) or 'public' (everyone's open notes)
--   p_words  the search words, already split. A word can carry other
--            spellings after a bar: 'bike|bicycle'. (The page strips hint
--            words like "events" or "near me" and passes them as hints.)
--   p_types / p_rings     hard filters from the chips (null = all)
--   p_type_hints / p_ring_hints   soft boosts from words in the search
--   p_when   'open' (default), 'upcoming', 'week', 'archived', 'all'
--   p_lat / p_lng         where you are, if you said "near me"
--
-- Points (a card needs a word match to show, unless there are no words):
--   Words, up to 45:
--     coverage  25 x (share of your words found, with word endings)
--     rank      10 x how dense and early the matches are (title counts most)
--     title     +10 if the whole search is in the title, +5 more if the title starts with it
--     exact     +4 if a word appears exactly as typed, ending and all
--     typos     up to +8 when the title is close but misspelled ("recovry")
--     partial   +4 for part of a word ("bik" in "bike") found nowhere else
--   Intent, up to 14: +8 if the card is the type you named ("events"),
--     +6 if it's the ring you named ("work").
--   Near, up to 15: 15 / (1 + km / 3) when you share where you are.
--   Time, up to 16: fresh cards up to +6 (fades over a month); events in the
--     next two weeks up to +10, sooner is more; events already over -8.
--   Trust (public only): +6 if the writer is a match of yours, -10 per report.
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
        else e.owner_user_id = auth.uid() end)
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
