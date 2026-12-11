import type { SupabaseClient } from "@supabase/supabase-js";
import { expiresAtFor, isTimeFrame, type TimeFrame } from "./time-frames";

// Stardust holds two things, and each one stands alone:
//   a journal entry (private, only you) and a note (public, anyone).
// Both have a title, a body, and a time frame. When the time is up the
// entry is archived: out of sight, still findable in Search mine.

export type Kind = "journal" | "note";
export type Entry = {
  id: string;
  kind: Kind;
  ring: Ring;
  title: string;
  body: string;
  timeFrame: TimeFrame;
  expiresAt: string | null;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  author?: { id: string; name: string };
  mine?: boolean;
};

// The five rings of the spiral, center out.
export const RINGS = ["stardust", "people", "play", "work", "home"] as const;
export type Ring = (typeof RINGS)[number];
export const RING_LABELS: Record<Ring, string> = {
  stardust: "Stardust",
  people: "Family & friends",
  play: "Community & hobbies",
  work: "Work & school",
  home: "Home & basic needs",
};
export const isRing = (r: unknown): r is Ring => typeof r === "string" && (RINGS as readonly string[]).includes(r);

export const isKind = (k: unknown): k is Kind => k === "journal" || k === "note";
export const DEFAULT_FRAME: Record<Kind, TimeFrame> = { journal: "week", note: "month" };

const COLS = "id, kind, ring, title, body, time_frame, expires_at, archived_at, created_at, updated_at, owner_user_id, owner:profiles!owner_user_id(id, display_name)";

type Row = {
  id: string;
  kind: Kind;
  ring: Ring;
  title: string;
  body: string;
  time_frame: TimeFrame;
  expires_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  owner_user_id: string;
  owner: { id: string; display_name: string | null } | { id: string; display_name: string | null }[] | null;
};

export function nameOf(displayName: string | null | undefined): string {
  return displayName?.trim() || "A spark";
}

function toEntry(r: Row, userId: string | null): Entry {
  const o = Array.isArray(r.owner) ? r.owner[0] : r.owner;
  const expired = r.expires_at !== null && new Date(r.expires_at).getTime() <= Date.now();
  return {
    id: r.id,
    kind: r.kind,
    ring: r.ring,
    title: r.title,
    body: r.body,
    timeFrame: r.time_frame,
    expiresAt: r.expires_at,
    archived: Boolean(r.archived_at) || expired,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    author: { id: r.owner_user_id, name: nameOf(o?.display_name) },
    mine: r.owner_user_id === userId,
  };
}

// Safe inside PostgREST's or() filter: no commas, parens, or wildcards.
function cleanQuery(q: string): string {
  return q.replace(/[,()%*\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function friendly(error: { code?: string; message: string }, title?: string): string {
  if (error.code === "23505") return `You already have one called "${title}". Open it and add to it, or pick another title.`;
  if (error.code === "23514") return "That's too long, or the title is empty.";
  return error.message;
}

// Your own entries, newest first. q searches titles and bodies.
export async function listMine(
  supabase: SupabaseClient,
  userId: string,
  opts: { q?: string; kind?: Kind; archived?: "open" | "archived" | "all" } = {},
): Promise<Entry[]> {
  await supabase.rpc("sweep_expired_entries");
  let query = supabase.from("entries").select(COLS).eq("owner_user_id", userId).order("updated_at", { ascending: false }).limit(200);
  const q = cleanQuery(opts.q ?? "");
  if (q) query = query.or(`title.ilike.%${q}%,body.ilike.%${q}%`);
  if (opts.kind) query = query.eq("kind", opts.kind);
  if (opts.archived === "open" || !opts.archived) query = query.is("archived_at", null);
  if (opts.archived === "archived") query = query.not("archived_at", "is", null);
  const { data } = await query;
  return ((data ?? []) as unknown as Row[]).map((r) => toEntry(r, userId));
}

// Everyone's open notes. The policy only lets public notes through.
export async function searchNotes(supabase: SupabaseClient, userId: string | null, q: string): Promise<Entry[]> {
  let query = supabase.from("entries").select(COLS).eq("kind", "note").is("archived_at", null).order("updated_at", { ascending: false }).limit(60);
  const clean = cleanQuery(q);
  if (clean) query = query.or(`title.ilike.%${clean}%,body.ilike.%${clean}%`);
  const { data } = await query;
  return ((data ?? []) as unknown as Row[]).map((r) => toEntry(r, userId)).filter((e) => !e.archived);
}

export async function getEntry(supabase: SupabaseClient, userId: string | null, id: string): Promise<Entry | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await supabase.from("entries").select(COLS).eq("id", id).maybeSingle();
  return data ? toEntry(data as unknown as Row, userId) : null;
}

// One of yours by title: exact first, then the only one that contains it.
export async function findMineByTitle(supabase: SupabaseClient, userId: string, title: string): Promise<Entry | null> {
  const mine = await listMine(supabase, userId, { q: title, archived: "all" });
  const t = title.trim().toLowerCase();
  const exact = mine.filter((e) => e.title.trim().toLowerCase() === t);
  if (exact.length) return exact.find((e) => !e.archived) ?? exact[0];
  const near = mine.filter((e) => e.title.toLowerCase().includes(t));
  return near.length === 1 ? near[0] : null;
}

export async function createEntry(
  supabase: SupabaseClient,
  userId: string,
  input: { kind: Kind; title: string; body?: string; timeFrame?: string; ring?: string },
  timeZone: string,
): Promise<Result<Entry>> {
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Give it a title." };
  const frame: TimeFrame = isTimeFrame(input.timeFrame) ? input.timeFrame : DEFAULT_FRAME[input.kind];
  const expires = expiresAtFor(frame, new Date(), timeZone);
  const { data, error } = await supabase
    .from("entries")
    .insert({ owner_user_id: userId, kind: input.kind, ring: isRing(input.ring) ? input.ring : "stardust", title, body: input.body ?? "", time_frame: frame, expires_at: expires?.toISOString() ?? null })
    .select(COLS)
    .single();
  if (error) return { ok: false, error: friendly(error, title) };
  return { ok: true, value: toEntry(data as unknown as Row, userId) };
}

// Edit title, body, time frame, or kind. A new time frame starts counting now.
export async function updateEntry(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  patch: { title?: string; body?: string; timeFrame?: string; kind?: string; ring?: string; archived?: boolean },
  timeZone: string,
): Promise<Result<Entry>> {
  const current = await getEntry(supabase, userId, id);
  if (!current || !current.mine) return { ok: false, error: "That isn't yours, or it's gone." };
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.title !== undefined) {
    if (!patch.title.trim()) return { ok: false, error: "Give it a title." };
    row.title = patch.title.trim();
  }
  if (patch.body !== undefined) row.body = patch.body;
  if (isKind(patch.kind)) row.kind = patch.kind;
  if (isRing(patch.ring)) row.ring = patch.ring;
  const frameChanged = isTimeFrame(patch.timeFrame) && patch.timeFrame !== current.timeFrame;
  if (frameChanged) row.time_frame = patch.timeFrame;
  // Restoring, or a new time frame, starts the clock again.
  if (frameChanged || patch.archived === false) {
    const frame = (frameChanged ? patch.timeFrame : current.timeFrame) as TimeFrame;
    row.expires_at = expiresAtFor(frame, new Date(), timeZone)?.toISOString() ?? null;
    row.archived_at = null;
  }
  if (patch.archived === true) row.archived_at = new Date().toISOString();
  const { data, error } = await supabase.from("entries").update(row).eq("id", id).eq("owner_user_id", userId).select(COLS).single();
  if (error) return { ok: false, error: friendly(error, (row.title as string) ?? current.title) };
  return { ok: true, value: toEntry(data as unknown as Row, userId) };
}

export async function deleteEntry(supabase: SupabaseClient, userId: string, id: string): Promise<Result<null>> {
  const { error, count } = await supabase.from("entries").delete({ count: "exact" }).eq("id", id).eq("owner_user_id", userId);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "That isn't yours, or it's gone." };
  return { ok: true, value: null };
}

export async function reportNote(supabase: SupabaseClient, userId: string, id: string, reason: string): Promise<Result<null>> {
  const { error } = await supabase.from("entry_reports").insert({ entry_id: id, reporter: userId, reason: reason.slice(0, 500) });
  if (error && error.code !== "23505") return { ok: false, error: "Couldn't report that." };
  return { ok: true, value: null };
}

// ---- People and connections ----

export type Person = {
  id: string;
  name: string;
  reachMe: string;
  notes: Entry[];
  // none: nothing yet. sent: you connected, waiting on them.
  // asked: they connected to you. matched: both. self: it's you.
  state: "none" | "sent" | "asked" | "matched" | "self";
  reveal: string;
};

export async function getPerson(supabase: SupabaseClient, userId: string | null, personId: string): Promise<Person | null> {
  if (!/^[0-9a-f-]{36}$/i.test(personId)) return null;
  const { data: p } = await supabase.from("profiles").select("id, display_name, reach_me").eq("id", personId).maybeSingle();
  if (!p) return null;
  const { data: rows } = await supabase
    .from("entries")
    .select(COLS)
    .eq("owner_user_id", personId)
    .eq("kind", "note")
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(100);
  const notes = ((rows ?? []) as unknown as Row[]).map((r) => toEntry(r, userId)).filter((e) => !e.archived);
  let state: Person["state"] = "none";
  let reveal = "";
  if (userId === personId) state = "self";
  else if (userId) {
    const { data: links } = await supabase
      .from("connections")
      .select("from_user, to_user")
      .or(`and(from_user.eq.${userId},to_user.eq.${personId}),and(from_user.eq.${personId},to_user.eq.${userId})`);
    const sent = (links ?? []).some((l) => l.from_user === userId);
    const asked = (links ?? []).some((l) => l.from_user === personId);
    state = sent && asked ? "matched" : sent ? "sent" : asked ? "asked" : "none";
    if (state === "matched") {
      const { data: r } = await supabase.from("reveals").select("body").eq("user_id", personId).maybeSingle();
      reveal = r?.body ?? "";
    }
  }
  return { id: p.id, name: nameOf(p.display_name), reachMe: p.reach_me ?? "", notes, state, reveal };
}

export async function connect(supabase: SupabaseClient, userId: string, personId: string): Promise<Result<null>> {
  if (personId === userId) return { ok: false, error: "That's you." };
  const { error } = await supabase.from("connections").insert({ from_user: userId, to_user: personId });
  if (error && error.code !== "23505") return { ok: false, error: "Couldn't connect." };
  return { ok: true, value: null };
}

// Undo your Connect, or decline theirs: removes both directions.
export async function disconnect(supabase: SupabaseClient, userId: string, personId: string): Promise<Result<null>> {
  await supabase.from("connections").delete().eq("from_user", userId).eq("to_user", personId);
  await supabase.from("connections").delete().eq("from_user", personId).eq("to_user", userId);
  return { ok: true, value: null };
}

export type Link = { id: string; name: string; reveal?: string };
export type Connections = { asked: Link[]; matched: Link[]; sent: Link[] };

// Your inbox: who wants to connect, who you've matched, who you're waiting on.
export async function listConnections(supabase: SupabaseClient, userId: string): Promise<Connections> {
  const { data } = await supabase.from("connections").select("from_user, to_user").or(`from_user.eq.${userId},to_user.eq.${userId}`);
  const out = new Set((data ?? []).filter((l) => l.from_user === userId).map((l) => l.to_user as string));
  const inc = new Set((data ?? []).filter((l) => l.to_user === userId).map((l) => l.from_user as string));
  const ids = [...new Set([...out, ...inc])];
  if (ids.length === 0) return { asked: [], matched: [], sent: [] };
  const [{ data: people }, { data: reveals }] = await Promise.all([
    supabase.from("profiles").select("id, display_name").in("id", ids),
    supabase.from("reveals").select("user_id, body").in("user_id", ids),
  ]);
  const name = (id: string) => nameOf(people?.find((p) => p.id === id)?.display_name);
  const reveal = (id: string) => reveals?.find((r) => r.user_id === id)?.body ?? "";
  return {
    asked: [...inc].filter((id) => !out.has(id)).map((id) => ({ id, name: name(id) })),
    matched: [...out].filter((id) => inc.has(id)).map((id) => ({ id, name: name(id), reveal: reveal(id) })),
    sent: [...out].filter((id) => !inc.has(id)).map((id) => ({ id, name: name(id) })),
  };
}

// Find someone by the name they write under.
export async function findPeopleByName(supabase: SupabaseClient, name: string): Promise<{ id: string; name: string }[]> {
  const clean = cleanQuery(name);
  if (!clean) return [];
  const { data } = await supabase.from("profiles").select("id, display_name").ilike("display_name", `%${clean}%`).limit(10);
  return (data ?? []).map((p) => ({ id: p.id, name: nameOf(p.display_name) }));
}

export type MyProfile = { name: string; reachMe: string; reveal: string };

export async function getMyProfile(supabase: SupabaseClient, userId: string): Promise<MyProfile> {
  const [{ data: p }, { data: r }] = await Promise.all([
    supabase.from("profiles").select("display_name, reach_me").eq("id", userId).maybeSingle(),
    supabase.from("reveals").select("body").eq("user_id", userId).maybeSingle(),
  ]);
  return { name: p?.display_name ?? "", reachMe: p?.reach_me ?? "", reveal: r?.body ?? "" };
}

export async function saveMyProfile(supabase: SupabaseClient, userId: string, patch: Partial<MyProfile>): Promise<Result<null>> {
  const row: Record<string, string> = {};
  if (patch.name !== undefined) row.display_name = patch.name.trim().slice(0, 60);
  if (patch.reachMe !== undefined) row.reach_me = patch.reachMe.trim().slice(0, 300);
  if (Object.keys(row).length) {
    const { error } = await supabase.from("profiles").update(row).eq("id", userId);
    if (error) return { ok: false, error: error.message };
  }
  if (patch.reveal !== undefined) {
    const { error } = await supabase.from("reveals").upsert({ user_id: userId, body: patch.reveal.trim().slice(0, 300) });
    if (error) return { ok: false, error: error.message };
  }
  return { ok: true, value: null };
}
