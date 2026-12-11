-- Mentions (2026-12-11). Write @Dana in any card and it links to your
-- Dana card. Dana's card then shows "Mentioned in": everything you wrote
-- that names her.
--
-- Links are found here in the database, every time a card is saved, so
-- the page, Sage, and any future path all agree. Only your own cards link
-- to your own cards. Thoughts aren't link targets; the other five types are.
-- Renaming a card rewrites "@Old name" to "@New name" in your other cards.

create table if not exists entry_links (
  from_id uuid not null references entries(id) on delete cascade,
  to_id uuid not null references entries(id) on delete cascade,
  owner_user_id uuid not null references profiles(id) on delete cascade,
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index if not exists entry_links_to_idx on entry_links (to_id);
create index if not exists entry_links_owner_idx on entry_links (owner_user_id);

alter table entry_links enable row level security;
drop policy if exists "you read your links" on entry_links;
create policy "you read your links" on entry_links for select using (owner_user_id = auth.uid());
-- Written only by the trigger below (security definer); no insert policy.

-- "@Dana" in this text, not "@Danai". Case doesn't matter.
create or replace function mentions_title(p_body text, p_title text)
returns boolean language sql immutable as $$
  select p_title <> '' and lower(p_body) ~ (
    '@' || regexp_replace(lower(p_title), '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') || '($|[^[:alnum:]_])'
  )
$$;

create or replace function sync_entry_links()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- This card's own mentions.
  if tg_op = 'INSERT' or new.body is distinct from old.body then
    delete from entry_links where from_id = new.id;
    insert into entry_links (from_id, to_id, owner_user_id)
    select new.id, t.id, new.owner_user_id
    from entries t
    where t.owner_user_id = new.owner_user_id
      and t.id <> new.id
      and t.type <> 'thought'
      and position('@' in new.body) > 0
      and mentions_title(new.body, t.title)
    on conflict do nothing;
  end if;

  -- A new card: earlier writing that already said @Its name links to it now.
  if tg_op = 'INSERT' and new.type <> 'thought' then
    insert into entry_links (from_id, to_id, owner_user_id)
    select f.id, new.id, new.owner_user_id
    from entries f
    where f.owner_user_id = new.owner_user_id and f.id <> new.id
      and position('@' in f.body) > 0 and mentions_title(f.body, new.title)
    on conflict do nothing;
  end if;

  -- Became a link target (thought -> person, say): pick up earlier @mentions.
  if tg_op = 'UPDATE' and new.type <> 'thought' and old.type = 'thought' then
    insert into entry_links (from_id, to_id, owner_user_id)
    select f.id, new.id, new.owner_user_id
    from entries f
    where f.owner_user_id = new.owner_user_id and f.id <> new.id
      and position('@' in f.body) > 0 and mentions_title(f.body, new.title)
    on conflict do nothing;
  end if;
  if tg_op = 'UPDATE' and new.type = 'thought' and old.type <> 'thought' then
    delete from entry_links where to_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists entries_sync_links on entries;
create trigger entries_sync_links after insert or update of body, type on entries
  for each row execute function sync_entry_links();

-- Renamed: rewrite "@Old" to "@New" in the cards that link to it. The body
-- change fires the trigger above on each, so links stay right.
create or replace function rename_mentions()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.title is distinct from old.title and new.type <> 'thought' then
    update entries f
    set body = regexp_replace(
      f.body,
      '@' || regexp_replace(old.title, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') || '($|[^[:alnum:]_])',
      '@' || replace(new.title, '\', '\\') || '\1',
      'gi')
    where f.id in (select from_id from entry_links where to_id = new.id)
      and f.owner_user_id = new.owner_user_id;
  end if;
  return new;
end $$;

drop trigger if exists entries_rename_mentions on entries;
create trigger entries_rename_mentions after update of title on entries
  for each row execute function rename_mentions();

-- Link what's already written.
insert into entry_links (from_id, to_id, owner_user_id)
select f.id, t.id, f.owner_user_id
from entries f
join entries t on t.owner_user_id = f.owner_user_id and t.id <> f.id and t.type <> 'thought'
where position('@' in f.body) > 0 and mentions_title(f.body, t.title)
on conflict do nothing;
