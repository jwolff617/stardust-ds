-- Shared editing (2026-12-11). Everyone on a shared card can edit it, and
-- the card shows who wrote each line.
--   Members edit the title, the writing and the card's details.
--   Only the owner changes who sees it, its ring, how long it lasts, or
--   archives or deletes it (the guard below quietly keeps those as they were).
--   Every change to a shared card's writing is kept with who made it, so the
--   app can tell who wrote which line.

-- Members may update shared cards they're on.
drop policy if exists "members edit shared cards" on entries;
create policy "members edit shared cards" on entries for update
  using (kind = 'shared' and is_entry_member(id))
  with check (kind = 'shared' and is_entry_member(id));

-- The guard: a member's edit can't change owner-only things.
create or replace function guard_member_edit()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and auth.uid() <> old.owner_user_id then
    new.owner_user_id := old.owner_user_id;
    new.kind := old.kind;
    new.ring := old.ring;
    new.time_frame := old.time_frame;
    new.expires_at := old.expires_at;
    new.archived_at := old.archived_at;
  end if;
  return new;
end $$;
drop trigger if exists guard_member_edit on entries;
create trigger guard_member_edit before update on entries
  for each row execute function guard_member_edit();

-- Each version of a shared card's writing, and who wrote it.
create table if not exists entry_edits (
  id bigserial primary key,
  entry_id uuid not null references entries(id) on delete cascade,
  editor uuid references profiles(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists entry_edits_entry_idx on entry_edits (entry_id, id);
alter table entry_edits enable row level security;
drop policy if exists "owner and members read edits" on entry_edits;
create policy "owner and members read edits" on entry_edits for select
  using (is_entry_owner(entry_id) or is_entry_member(entry_id));
-- Written only by the trigger below (security definer); no insert policy.

create or replace function keep_shared_edit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind <> 'shared' then return new; end if;
  -- Becoming shared: the writing so far is the owner's.
  if tg_op = 'INSERT' or old.kind <> 'shared' then
    if not exists (select 1 from entry_edits where entry_id = new.id) then
      insert into entry_edits (entry_id, editor, body) values (new.id, new.owner_user_id, new.body);
    end if;
    if tg_op = 'INSERT' or new.body = old.body then return new; end if;
  end if;
  if tg_op = 'UPDATE' and new.body is distinct from old.body then
    insert into entry_edits (entry_id, editor, body) values (new.id, coalesce(auth.uid(), new.owner_user_id), new.body);
  end if;
  return new;
end $$;
drop trigger if exists keep_shared_edit on entries;
create trigger keep_shared_edit after insert or update of body, kind on entries
  for each row execute function keep_shared_edit();

-- Cards already shared start their history now, as the owner's writing.
insert into entry_edits (entry_id, editor, body)
select e.id, e.owner_user_id, e.body from entries e
where e.kind = 'shared' and not exists (select 1 from entry_edits x where x.entry_id = e.id);
