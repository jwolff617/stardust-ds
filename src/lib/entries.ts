import type { SupabaseClient } from "@supabase/supabase-js";
import { expiresAtFor, isTimeFrame, type TimeFrame } from "./time-frames";
import { isCardType, isHaveNeed, parseSearch, type CardType, type HaveNeed, type When } from "./cards";

// Stardust holds two things, and each one stands alone:
//   a journal entry (private, only you) and a note (public, anyone).
// Both have a title, a body, and a time frame. When the time is up the
// entry is archived: out of sight, still findable by searching "archived".

export const KINDS = ["journal", "shared", "note"] as const;
export type Kind = (typeof KINDS)[number];
export type Entry = {
  id: string;
  kind: Kind;
  ring: Ring;
  type: CardType;
  title: string;
  body: string;
  timeFrame: TimeFrame;
  placeArea: string | null;
  placeAddress: string | null;
  lat: number | null;
  lng: number | null;
  startsAt: string | null;
  endsAt: string | null;
  link: string | null;
  haveNeed: HaveNeed | null;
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

export const isKind = (k: unknown): k is Kind => typeof k === "string" && (KINDS as readonly string[]).includes(k);
// Journals stay until you let them go; shared and public cards fade on their own.
export const DEFAULT_FRAME: Record<Kind, TimeFrame> = { journal: "life", shared: "month", note: "month" };

const COLS = "id, kind, ring, type, place_area, place_address, lat, lng, starts_at, ends_at, link, have_need, title, body, time_frame, expires_at, archived_at, created_at, updated_at, owner_user_id, owner:profiles!owner_user_id(id, display_name)";

type Row = {
  id: string;
  kind: Kind;
  ring: Ring;
  type: CardType;
  place_area: string | null;
  place_address: string | null;
  lat: number | null;
  lng: number | null;
  starts_at: string | null;
  ends_at: string | null;
  link: string | null;
  have_need: HaveNeed | null;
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
    type: r.type ?? "thought",
    placeArea: r.place_area,
    placeAddress: r.place_address,
    lat: r.lat,
    lng: r.lng,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    link: r.link,
    haveNeed: r.have_need,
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

// The type's own fields, cleaned. Fields that don't belong to the type are
// cleared, so a card never carries a hidden address or date.
export type CardFields = {
  type?: string;
  placeArea?: string | null;
  placeAddress?: string | null;
  lat?: number | null;
  lng?: number | null;
  startsAt?: string | null;
  endsAt?: string | null;
  link?: string | null;
  haveNeed?: string | null;
};

const clip = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
const when = (v: unknown) => {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const num = (v: unknown, lim: number) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= lim ? v : null);
function cleanLink(v: unknown): string | null {
  const t = clip(v, 500);
  if (!t) return null;
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    return u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

function cardRow(type: CardType, f: CardFields): Record<string, unknown> {
  const lat = num(f.lat, 90);
  const lng = num(f.lng, 180);
  const pin = lat !== null && lng !== null;
  let starts = when(f.startsAt);
  let ends = when(f.endsAt);
  if (starts && ends && ends < starts) [starts, ends] = [ends, starts];
  return {
    type,
    place_area: type === "place" || type === "event" ? clip(f.placeArea, 120) : null,
    place_address: type === "place" ? clip(f.placeAddress, 200) : null,
    lat: type === "place" && pin ? lat : null,
    lng: type === "place" && pin ? lng : null,
    starts_at: type === "event" ? starts : null,
    ends_at: type === "event" && starts ? ends : null,
    link: type === "org" || type === "resource" ? cleanLink(f.link) : null,
    have_need: type === "resource" ? (isHaveNeed(f.haveNeed) ? f.haveNeed : "have") : null,
  };
}

// An event never archives before it's over: a day after it ends, at the earliest.
function expiryFor(frame: TimeFrame, timeZone: string, row: Record<string, unknown>): string | null {
  const base = expiresAtFor(frame, new Date(), timeZone);
  const end = (row.ends_at ?? row.starts_at) as string | null;
  if (!base || !end) return base?.toISOString() ?? null;
  const after = new Date(new Date(end).getTime() + 86_400_000);
  return (after > base ? after : base).toISOString();
}

const PERSON_PUBLIC = "A person card stays private (journal). Write a note about a place, an event, or an idea instead.";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function friendly(error: { code?: string; message: string }, title?: string): string {
  if (error.code === "23505") return `You already have one called "${title}". Open it and add to it, or pick another title.`;
  if (error.code === "23514") {
    if (error.message.includes("person_not_public")) return PERSON_PUBLIC;
    return "That's too long, or the title is empty.";
  }
  return error.message;
}

// Your own entries, newest first. q searches titles and bodies.
export async function listMine(
  supabase: SupabaseClient,
  userId: string,
  opts: { q?: string; kind?: Kind; archived?: "open" | "archived" | "all" } = {},
): Promise<Entry[]> {
  await supabase.rpc("sweep_expired_entries");
  let query = supabase.from("entries").select(COLS).eq("owner_user_id", userId).order("updated_at", { ascending: false }).limit(1500);
  const q = cleanQuery(opts.q ?? "");
  if (q) query = query.or(`title.ilike.%${q}%,body.ilike.%${q}%`);
  if (opts.kind) query = query.eq("kind", opts.kind);
  if (opts.archived === "open" || !opts.archived) query = query.is("archived_at", null);
  if (opts.archived === "archived") query = query.not("archived_at", "is", null);
  const { data } = await query;
  return ((data ?? []) as unknown as Row[]).map((r) => toEntry(r, userId));
}

// Every card you own, newest first, as plain text you can keep anywhere.
export async function exportMine(supabase: SupabaseClient, userId: string, timeZone: string): Promise<string> {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from("entries").select(COLS).eq("owner_user_id", userId).order("created_at", { ascending: false }).range(from, from + 999);
    const page = (data ?? []) as unknown as Row[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const who = { journal: "Only me", shared: "Shared", note: "Public" } as const;
  const day = (d: string) => new Date(d).toISOString().slice(0, 10);
  const cards = rows.map((r) => {
    const e = toEntry(r, userId);
    const facts = [who[e.kind], RING_LABELS[e.ring], e.type === "thought" ? "" : e.type, `written ${day(e.createdAt)}`, e.startsAt ? `on ${new Date(e.startsAt).toLocaleString("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" })}` : "", e.placeArea ?? "", e.link ?? "", e.archived ? "archived" : ""].filter(Boolean);
    return `## ${e.title}\n\n_${facts.join(" · ")}_\n\n${e.body.trim()}\n`;
  });
  return `# My Stardust cards\n\n${rows.length} cards, downloaded ${day(new Date().toISOString())}.\n\n${cards.join("\n---\n\n")}`;
}

export type SearchOpts = {
  scope: "mine" | "public";
  q?: string;
  types?: CardType[] | null;
  rings?: Ring[] | null;
  when?: When;
  lat?: number | null;
  lng?: number | null;
  limit?: number;
};
export type Scored = Entry & { score?: number; why?: Record<string, number | null> };

// Ranked search: the words are read (stop words out, type and ring words
// noticed, other spellings added), then search_cards() scores each card.
export async function searchCards(supabase: SupabaseClient, userId: string | null, o: SearchOpts): Promise<Scored[]> {
  if (o.scope === "mine" && !userId) return [];
  // Expired cards are archived when your cards load (listMine), not on
  // every keystroke of a search.
  const p = parseSearch(o.q ?? "");
  const types = o.types?.length ? o.types : p.types;
  const { data: hits, error } = await supabase.rpc("search_cards", {
    p_scope: o.scope,
    p_words: p.words,
    p_types: types?.length ? types : null,
    p_rings: o.rings?.length ? o.rings : null,
    p_type_hints: p.typeHints,
    p_ring_hints: p.ringHints,
    p_when: o.when ?? "open",
    p_lat: o.lat ?? null,
    p_lng: o.lng ?? null,
    p_limit: o.limit ?? 60,
  });
  if (error || !hits?.length) return [];
  const rows = hits as { id: string; score: number; parts: Record<string, number | null> }[];
  const { data } = await supabase.from("entries").select(COLS).in("id", rows.map((h) => h.id));
  const byId = new Map(((data ?? []) as unknown as Row[]).map((r) => [r.id, toEntry(r, userId)]));
  return rows.flatMap((h) => {
    const e = byId.get(h.id);
    return e ? [{ ...e, score: h.score, why: h.parts }] : [];
  });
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
  input: { kind: Kind; title: string; body?: string; timeFrame?: string; ring?: string } & CardFields,
  timeZone: string,
): Promise<Result<Entry>> {
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Give it a title." };
  const type: CardType = isCardType(input.type) ? input.type : "thought";
  if (type === "person" && input.kind === "note") return { ok: false, error: PERSON_PUBLIC };
  const frame: TimeFrame = isTimeFrame(input.timeFrame) ? input.timeFrame : DEFAULT_FRAME[input.kind];
  const card = cardRow(type, input);
  const { data, error } = await supabase
    .from("entries")
    .insert({ owner_user_id: userId, kind: input.kind, ring: isRing(input.ring) ? input.ring : "stardust", title, body: input.body ?? "", time_frame: frame, expires_at: expiryFor(frame, timeZone, card), ...card })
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
  patch: { title?: string; body?: string; timeFrame?: string; kind?: string; ring?: string; archived?: boolean } & CardFields,
  timeZone: string,
): Promise<Result<Entry>> {
  const current = await getEntry(supabase, userId, id);
  if (!current) return { ok: false, error: "That isn't yours, or it's gone." };
  // People on a shared card edit its title, writing and details; the rest
  // stays the owner's (the database guards this too).
  if (!current.mine) {
    if (current.kind !== "shared") return { ok: false, error: "That isn't yours, or it's gone." };
    delete patch.kind;
    delete patch.ring;
    delete patch.timeFrame;
    delete patch.archived;
  }
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.title !== undefined) {
    if (!patch.title.trim()) return { ok: false, error: "Give it a title." };
    row.title = patch.title.trim();
  }
  if (patch.body !== undefined) row.body = patch.body;
  if (isKind(patch.kind)) row.kind = patch.kind;
  if (isRing(patch.ring)) row.ring = patch.ring;
  // Any card field sent: the whole card is rewritten from the merge.
  const cardKeys = ["type", "placeArea", "placeAddress", "lat", "lng", "startsAt", "endsAt", "link", "haveNeed"] as const;
  const cardChanged = cardKeys.some((k) => patch[k] !== undefined);
  const type: CardType = isCardType(patch.type) ? patch.type : current.type;
  if (cardChanged) {
    const merged: CardFields = { ...current };
    for (const k of cardKeys) if (patch[k] !== undefined) (merged as Record<string, unknown>)[k] = patch[k];
    Object.assign(row, cardRow(type, merged));
  }
  if (type === "person" && (row.kind ?? current.kind) === "note") return { ok: false, error: PERSON_PUBLIC };
  const frameChanged = isTimeFrame(patch.timeFrame) && patch.timeFrame !== current.timeFrame;
  if (frameChanged) row.time_frame = patch.timeFrame;
  // Restoring, a new time frame, or a new date starts the clock again.
  const dateChanged = cardChanged && (row.starts_at !== current.startsAt || row.ends_at !== current.endsAt);
  if (frameChanged || patch.archived === false || dateChanged) {
    const frame = (frameChanged ? patch.timeFrame : current.timeFrame) as TimeFrame;
    row.expires_at = expiryFor(frame, timeZone, { starts_at: row.starts_at ?? current.startsAt, ends_at: row.ends_at ?? current.endsAt });
    row.archived_at = null;
  }
  if (patch.archived === true) row.archived_at = new Date().toISOString();
  let query = supabase.from("entries").update(row).eq("id", id);
  if (current.mine) query = query.eq("owner_user_id", userId);
  const { data, error } = await query.select(COLS).single();
  if (error) return { ok: false, error: current.mine ? friendly(error, (row.title as string) ?? current.title) : "Couldn't save. You may have left this card." };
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
export type Connections = { asked: Link[]; matched: Link[]; sent: Link[]; shared?: Entry[] };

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

// ---- Mentions ----

export type Links = { mentions: Entry[]; mentionedIn: Entry[] };

// What this card names with @, and what names it.
export async function linksOf(supabase: SupabaseClient, userId: string, id: string): Promise<Links> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { mentions: [], mentionedIn: [] };
  const [{ data: out }, { data: inc }] = await Promise.all([
    supabase.from("entry_links").select("to_id").eq("from_id", id).eq("owner_user_id", userId),
    supabase.from("entry_links").select("from_id").eq("to_id", id).eq("owner_user_id", userId),
  ]);
  const ids = [...new Set([...(out ?? []).map((l) => l.to_id as string), ...(inc ?? []).map((l) => l.from_id as string)])];
  if (ids.length === 0) return { mentions: [], mentionedIn: [] };
  const { data } = await supabase.from("entries").select(COLS).in("id", ids);
  const all = new Map(((data ?? []) as unknown as Row[]).map((r) => [r.id, toEntry(r, userId)]));
  const pick = (list: string[]) => list.map((x) => all.get(x)).filter((e): e is Entry => Boolean(e)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { mentions: pick((out ?? []).map((l) => l.to_id as string)), mentionedIn: pick((inc ?? []).map((l) => l.from_id as string)) };
}

// Every link you have, for the People view of the cosmos.
export async function allLinks(supabase: SupabaseClient, userId: string): Promise<{ from: string; to: string }[]> {
  const { data } = await supabase.from("entry_links").select("from_id, to_id").eq("owner_user_id", userId).limit(5000);
  return (data ?? []).map((l) => ({ from: l.from_id as string, to: l.to_id as string }));
}

// Your cards that can be @mentioned (everything but thoughts).
export async function mentionables(supabase: SupabaseClient, userId: string): Promise<{ id: string; title: string; type: CardType }[]> {
  const { data } = await supabase
    .from("entries")
    .select("id, title, type")
    .eq("owner_user_id", userId)
    .neq("type", "thought")
    .order("updated_at", { ascending: false })
    .limit(500);
  return (data ?? []) as { id: string; title: string; type: CardType }[];
}

// ---- Shared cards: members and replies ----

export type Member = { id: string; name: string };
export type Reply = { id: string; body: string; createdAt: string; author: Member; mine: boolean };
export type Line = { text: string; author: Member | null };
export type SharedInfo = { you: string; owner: Member; members: Member[]; replies: Reply[]; canInvite: Member[]; lines: Line[] };

// Who wrote each line: walk the card's versions in order. A line that's new
// in a version belongs to whoever saved it; a line carried over keeps its
// writer. Lines from before the history began are the owner's.
export function whoWroteLines(body: string, versions: { editor: string | null; body: string }[], owner: string): { text: string; by: string | null }[] {
  let prev: { text: string; by: string | null }[] = [];
  for (const v of versions) {
    const pool = new Map<string, (string | null)[]>();
    for (const l of prev) pool.set(l.text, [...(pool.get(l.text) ?? []), l.by]);
    prev = v.body.split("\n").map((text) => {
      const kept = pool.get(text);
      if (kept?.length) return { text, by: kept.shift()! };
      return { text, by: v.editor ?? owner };
    });
  }
  // The live writing wins if it ever differs from the last version.
  const pool = new Map<string, (string | null)[]>();
  for (const l of prev) pool.set(l.text, [...(pool.get(l.text) ?? []), l.by]);
  return body.split("\n").map((text) => ({ text, by: pool.get(text)?.shift() ?? (prev.length ? null : owner) }));
}

export async function sharedInfo(supabase: SupabaseClient, userId: string, id: string): Promise<SharedInfo | null> {
  const e = await getEntry(supabase, userId, id);
  if (!e || e.kind !== "shared") return null;
  const [{ data: m }, { data: r }, { data: v }] = await Promise.all([
    supabase.from("entry_members").select("user_id").eq("entry_id", id),
    supabase.from("entry_replies").select("id, body, created_at, author").eq("entry_id", id).order("created_at").limit(500),
    supabase.from("entry_edits").select("editor, body").eq("entry_id", id).order("id").limit(500),
  ]);
  const lines = whoWroteLines(e.body, (v ?? []) as { editor: string | null; body: string }[], e.author!.id);
  const memberIds = (m ?? []).map((x) => x.user_id as string);
  // Who the owner could still invite: their matches not already in.
  let matches: string[] = [];
  if (e.mine) {
    const c = await listConnections(supabase, userId);
    matches = c.matched.map((x) => x.id).filter((x) => !memberIds.includes(x));
  }
  const ids = [...new Set([e.author!.id, ...memberIds, ...matches, ...(r ?? []).map((x) => x.author as string), ...lines.flatMap((l) => (l.by ? [l.by] : []))])];
  const { data: people } = await supabase.from("profiles").select("id, display_name").in("id", ids);
  const who = (pid: string): Member => ({ id: pid, name: nameOf(people?.find((p) => p.id === pid)?.display_name) });
  return {
    you: userId,
    owner: who(e.author!.id),
    members: memberIds.map(who),
    replies: (r ?? []).map((x) => ({ id: x.id, body: x.body, createdAt: x.created_at, author: who(x.author), mine: x.author === userId })),
    canInvite: matches.map(who),
    lines: lines.map((l) => ({ text: l.text, author: l.by ? who(l.by) : null })),
  };
}

export async function addMember(supabase: SupabaseClient, userId: string, id: string, memberId: string): Promise<Result<null>> {
  const e = await getEntry(supabase, userId, id);
  if (!e?.mine) return { ok: false, error: "Only the person who made it can invite." };
  if (e.kind !== "shared") return { ok: false, error: "Make it shared first." };
  const { error } = await supabase.from("entry_members").insert({ entry_id: id, user_id: memberId });
  if (error && error.code !== "23505") return { ok: false, error: "You can invite people you've matched with." };
  return { ok: true, value: null };
}

// The owner removes someone, or you leave.
export async function removeMember(supabase: SupabaseClient, userId: string, id: string, memberId: string): Promise<Result<null>> {
  const { error } = await supabase.from("entry_members").delete().eq("entry_id", id).eq("user_id", memberId);
  if (error) return { ok: false, error: "Couldn't do that." };
  return { ok: true, value: null };
}

export async function addReply(supabase: SupabaseClient, userId: string, id: string, body: string): Promise<Result<null>> {
  const text = body.trim().slice(0, 5000);
  if (!text) return { ok: false, error: "Write something first." };
  const { error } = await supabase.from("entry_replies").insert({ entry_id: id, author: userId, body: text });
  if (error) return { ok: false, error: "Only the people on this card can reply." };
  return { ok: true, value: null };
}

export async function deleteReply(supabase: SupabaseClient, replyId: string): Promise<Result<null>> {
  const { error, count } = await supabase.from("entry_replies").delete({ count: "exact" }).eq("id", replyId);
  if (error || !count) return { ok: false, error: "Couldn't remove that." };
  return { ok: true, value: null };
}

// Cards others shared with you.
export async function sharedWithMe(supabase: SupabaseClient, userId: string): Promise<Entry[]> {
  const { data: m } = await supabase.from("entry_members").select("entry_id").eq("user_id", userId);
  const ids = (m ?? []).map((x) => x.entry_id as string);
  if (!ids.length) return [];
  const { data } = await supabase.from("entries").select(COLS).in("id", ids).eq("kind", "shared").is("archived_at", null).order("updated_at", { ascending: false });
  return ((data ?? []) as unknown as Row[]).map((r) => toEntry(r, userId));
}
