-- Notes are always private (Sage, 2026-11-29). Shared writing lives in
-- groups and journals, never in a public note.
update notes set visibility = 'private' where visibility <> 'private';
drop policy if exists "public notes are readable by any authenticated user" on notes;
alter table notes drop constraint if exists notes_always_private;
alter table notes add constraint notes_always_private check (visibility = 'private');
