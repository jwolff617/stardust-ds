-- Cards can be archived (Sage, 2026-11-29): hidden from Cards, listed in
-- Settings, where they can be restored or deleted.
alter table my_words add column if not exists archived_at timestamptz;
