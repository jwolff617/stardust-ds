import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TIME_FRAMES } from "../time-frames";
import { CARD_TYPES, WHENS, isCardType, isWhen, type CardType } from "../cards";
import {
  RINGS,
  connect,
  createEntry,
  deleteEntry,
  findMineByTitle,
  findPeopleByName,
  isKind,
  searchCards,
  updateEntry,
  addMember,
  removeMember,
  sharedInfo,
  listConnections,
  getEntry,
  type Entry,
} from "../entries";

// What Sage tells the page to show. Slipped into the text stream between
// two record-separator characters.
export const UI_MARK = "\u001e";
export type Directive =
  | { type: "open"; entry: Entry }
  | { type: "list"; title: string; scope: "mine" | "notes"; q: string; types?: CardType[] | null; rings?: string[] | null; when?: string }
  | { type: "person"; id: string }
  | { type: "home" }
  | { type: "cosmos" };
export const encode = (d: Directive) => UI_MARK + JSON.stringify(d) + UI_MARK;

const str = (description: string) => ({ type: "string" as const, description });
const kind = { type: "string" as const, enum: ["journal", "shared", "note"], description: "journal = private, only them. shared = them and the matches they invite. note = public, anyone." };
const ring = { type: "string" as const, enum: [...RINGS], description: "Where it sits on their spiral: stardust (soul, love, meaning), people (family and friends), play (community and hobbies), work (work and school), home (body and basic needs)." };
const frame = { type: "string" as const, enum: [...TIME_FRAMES], description: "How long until it archives itself." };
const type = { type: "string" as const, enum: [...CARD_TYPES], description: "What it is. thought (default, plain writing), person (someone in their life; journal only, never a note), place, event (has a date), org (a group or business), resource (something they have to give or need)." };
// The type's own fields. Only the ones for its type are kept.
const cardProps = {
  type,
  place_area: str("place or event: neighborhood and city, like 'Capitol Hill, Seattle'"),
  place_address: str("place: exact street address, only if they gave one"),
  starts_at: str("event: when it starts, ISO 8601 with their offset, like 2026-12-14T19:00:00-08:00"),
  ends_at: str("event: when it ends, same format (optional)"),
  link: str("org or resource: a website (optional)"),
  have_need: { type: "string" as const, enum: ["have", "need"], description: "resource: they have it to give, or they need it" },
};
const filters = {
  types: { type: "array" as const, items: { type: "string" as const, enum: [...CARD_TYPES] }, description: "Only these types" },
  rings: { type: "array" as const, items: ring, description: "Only these rings" },
  when: { type: "string" as const, enum: [...WHENS], description: "open (default), upcoming (events still ahead), week (this week), archived, all" },
};
const cardOf = (input: Record<string, unknown>) => {
  const s = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : undefined);
  return {
    type: s("type"),
    placeArea: s("place_area"),
    placeAddress: s("place_address"),
    startsAt: s("starts_at"),
    endsAt: s("ends_at"),
    link: s("link"),
    haveNeed: s("have_need"),
  };
};
const listOf = <T extends string>(v: unknown, ok: (x: unknown) => x is T): T[] | null => {
  const a = Array.isArray(v) ? v.filter(ok) : [];
  return a.length ? a : null;
};

export const TOOLS: Anthropic.Tool[] = [
  {
    name: "write",
    description: "Make a new card: a journal entry or note. Each stands alone with its own title. Pick the ring from what it's about, and the type if it's clearly a person, place, event, org, or resource.",
    input_schema: { type: "object", properties: { kind, title: str("Short title, a few words. For a person, their name"), body: str("What they said, in their words"), ring, time_frame: frame, ...cardProps }, required: ["kind", "title", "body", "ring"] },
  },
  {
    name: "add_to",
    description: "Add lines to the end of one of their entries, found by title.",
    input_schema: { type: "object", properties: { title: str("The entry's title"), text: str("What to add") }, required: ["title", "text"] },
  },
  {
    name: "edit",
    description: "Change one of their entries, found by title. Only pass what changes. kind switches it between private journal and public note.",
    input_schema: { type: "object", properties: { title: str("The entry's current title"), new_title: str("New title"), body: str("The whole new body"), kind, ring, time_frame: frame, ...cardProps }, required: ["title"] },
  },
  {
    name: "open",
    description: "Open one of their entries on the page, found by title.",
    input_schema: { type: "object", properties: { title: str("The entry's title") }, required: ["title"] },
  },
  {
    name: "find_mine",
    description: "Search their own cards, best match first (word endings and close spellings count). Filter by type, ring, or time: 'what's coming up' is when=upcoming with types=[event]. Shows the list on the page and returns it to you.",
    input_schema: { type: "object", properties: { q: str("Words to look for; empty lists by filters, then newest"), ...filters } },
  },
  {
    name: "find_notes",
    description: "Search everyone's public notes, best match first, to find people, places, events, orgs, and resources others share. 'Anyone have a bike?' is q=bike, types=[resource].",
    input_schema: { type: "object", properties: { q: str("Words to look for"), ...filters } },
  },
  {
    name: "share",
    description: "Invite a match to one of their shared cards (it becomes shared if it was a journal), or take someone off it. Only people they've matched with can be invited.",
    input_schema: { type: "object", properties: { title: str("The card's title"), name: str("The person's name"), remove: { type: "boolean" } }, required: ["title", "name"] },
  },
  {
    name: "archive",
    description: "Archive one of their entries now (out of sight, findable later), or restore an archived one.",
    input_schema: { type: "object", properties: { title: str("The entry's title"), restore: { type: "boolean" } }, required: ["title"] },
  },
  {
    name: "delete",
    description: "Delete an entry for good. Only after they've said yes to deleting that exact entry.",
    input_schema: { type: "object", properties: { title: str("The entry's title") }, required: ["title"] },
  },
  {
    name: "person",
    description: "Open someone's page by name (their public notes, how to reach them). connect=true also taps Connect.",
    input_schema: { type: "object", properties: { name: str("Their name"), connect: { type: "boolean" } }, required: ["name"] },
  },
  {
    name: "go",
    description: "Close whatever is open and go back to their universe (their cards as stars). Home and cosmos are the same screen now.",
    input_schema: { type: "object", properties: { where: { type: "string", enum: ["home", "cosmos"] } }, required: ["where"] },
  },
];

type Ctx = { supabase: SupabaseClient; userId: string; timeZone: string; emit: (d: Directive) => void };
type Out = { ok: boolean; [k: string]: unknown };

// Times as their clock reads them, so Sage never says the UTC day.
const local = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

const brief = (e: Entry, timeZone = "UTC") => ({
  title: e.title,
  kind: e.kind,
  type: e.type,
  ring: e.ring,
  time_frame: e.timeFrame,
  archived: e.archived,
  ...(e.placeArea ? { place: [e.placeArea, e.placeAddress].filter(Boolean).join(", ") } : {}),
  ...(e.startsAt ? { starts: local(e.startsAt, timeZone), ...(e.endsAt ? { ends: local(e.endsAt, timeZone) } : {}) } : {}),
  ...(e.haveNeed ? { have_need: e.haveNeed } : {}),
  ...(e.link ? { link: e.link } : {}),
  body: e.body.slice(0, 600),
});

export async function runTool(name: string, input: Record<string, unknown>, ctx: Ctx): Promise<Out> {
  const { supabase, userId, timeZone, emit } = ctx;
  const s = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : undefined);
  const mine = async () => {
    const t = s("title") ?? "";
    const e = await findMineByTitle(supabase, userId, t);
    return e ?? null;
  };
  const notFound = { ok: false, error: `Nothing of theirs is titled "${s("title")}". Use find_mine, or ask.` };

  switch (name) {
    case "write": {
      if (!isKind(input.kind)) return { ok: false, error: "kind must be journal or note" };
      const r = await createEntry(supabase, userId, { kind: input.kind, title: s("title") ?? "", body: s("body") ?? "", ring: s("ring"), timeFrame: s("time_frame"), ...cardOf(input) }, timeZone);
      if (!r.ok) return { ok: false, error: r.error };
      emit({ type: "open", entry: r.value });
      return { ok: true, saved: brief(r.value, timeZone) };
    }
    case "add_to": {
      const e = await mine();
      if (!e) return notFound;
      const body = e.body.trim() ? `${e.body.trimEnd()}\n${s("text") ?? ""}` : (s("text") ?? "");
      const r = await updateEntry(supabase, userId, e.id, { body }, timeZone);
      if (!r.ok) return { ok: false, error: r.error };
      emit({ type: "open", entry: r.value });
      return { ok: true, saved: brief(r.value, timeZone) };
    }
    case "edit": {
      const e = await mine();
      if (!e) return notFound;
      const card = cardOf(input);
      const r = await updateEntry(supabase, userId, e.id, { title: s("new_title"), body: s("body"), kind: s("kind"), ring: s("ring"), timeFrame: s("time_frame"), ...Object.fromEntries(Object.entries(card).filter(([, v]) => v !== undefined)) }, timeZone);
      if (!r.ok) return { ok: false, error: r.error };
      emit({ type: "open", entry: r.value });
      return { ok: true, saved: brief(r.value, timeZone) };
    }
    case "open": {
      const e = await mine();
      if (!e) return notFound;
      emit({ type: "open", entry: e });
      return { ok: true, opened: brief(e, timeZone) };
    }
    case "find_mine": {
      const q = s("q") ?? "";
      const types = listOf<CardType>(input.types, isCardType);
      const rings = listOf(input.rings, (x): x is (typeof RINGS)[number] => (RINGS as readonly unknown[]).includes(x));
      const when = isWhen(input.when) ? input.when : undefined;
      const list = await searchCards(supabase, userId, { scope: "mine", q, types, rings, when });
      emit({ type: "list", title: q ? `Yours: "${q}"` : "Yours", scope: "mine", q, types, rings, when });
      return { ok: true, count: list.length, items: list.slice(0, 20).map((e) => brief(e, timeZone)) };
    }
    case "find_notes": {
      const q = s("q") ?? "";
      const types = listOf<CardType>(input.types, isCardType);
      const rings = listOf(input.rings, (x): x is (typeof RINGS)[number] => (RINGS as readonly unknown[]).includes(x));
      const when = isWhen(input.when) ? input.when : undefined;
      const list = await searchCards(supabase, userId, { scope: "public", q, types, rings, when });
      emit({ type: "list", title: `Notes: "${q}"`, scope: "notes", q, types, rings, when });
      return { ok: true, count: list.length, items: list.slice(0, 15).map((e) => ({ ...brief(e, timeZone), body: e.body.slice(0, 300), by: e.mine ? "them (their own note)" : e.author?.name })) };
    }
    case "share": {
      const e = await mine();
      if (!e) return notFound;
      const c = await listConnections(supabase, userId);
      const n = (s("name") ?? "").trim().toLowerCase();
      const pool = input.remove ? (await sharedInfo(supabase, userId, e.id))?.members ?? [] : c.matched;
      const hits = pool.filter((p) => p.name.toLowerCase() === n || p.name.toLowerCase().startsWith(n));
      if (hits.length === 0) return { ok: false, error: input.remove ? "No one by that name is on it." : "No match by that name. Only people they've matched with can be invited.", matches: c.matched.map((p) => p.name) };
      if (hits.length > 1) return { ok: false, error: "More than one fits. Ask which.", names: hits.map((p) => p.name) };
      if (input.remove) {
        const r = await removeMember(supabase, userId, e.id, hits[0].id);
        if (!r.ok) return { ok: false, error: r.error };
      } else {
        if (e.kind !== "shared") {
          const u = await updateEntry(supabase, userId, e.id, { kind: "shared" }, timeZone);
          if (!u.ok) return { ok: false, error: u.error };
        }
        const r = await addMember(supabase, userId, e.id, hits[0].id);
        if (!r.ok) return { ok: false, error: r.error };
      }
      const fresh = await getEntry(supabase, userId, e.id);
      if (fresh) emit({ type: "open", entry: fresh });
      return { ok: true, [input.remove ? "removed" : "invited"]: hits[0].name };
    }
    case "archive": {
      const e = await mine();
      if (!e) return notFound;
      const r = await updateEntry(supabase, userId, e.id, { archived: !input.restore }, timeZone);
      if (!r.ok) return { ok: false, error: r.error };
      emit({ type: "open", entry: r.value });
      return { ok: true, archived: !input.restore };
    }
    case "delete": {
      const e = await mine();
      if (!e) return notFound;
      const r = await deleteEntry(supabase, userId, e.id);
      if (!r.ok) return { ok: false, error: r.error };
      emit({ type: "home" });
      return { ok: true, deleted: e.title };
    }
    case "person": {
      const found = await findPeopleByName(supabase, s("name") ?? "");
      if (found.length === 0) return { ok: false, error: "No one by that name." };
      if (found.length > 1 && !found.some((p) => p.name.toLowerCase() === (s("name") ?? "").toLowerCase())) {
        return { ok: false, error: "More than one person fits. Ask which.", names: found.map((p) => p.name) };
      }
      const p = found.find((x) => x.name.toLowerCase() === (s("name") ?? "").toLowerCase()) ?? found[0];
      if (input.connect) {
        const r = await connect(supabase, userId, p.id);
        if (!r.ok) return { ok: false, error: r.error };
      }
      emit({ type: "person", id: p.id });
      return { ok: true, opened: p.name, connected: Boolean(input.connect) };
    }
    case "go": {
      emit({ type: input.where === "cosmos" ? "cosmos" : "home" });
      return { ok: true };
    }
  }
  return { ok: false, error: `No tool called ${name}.` };
}
