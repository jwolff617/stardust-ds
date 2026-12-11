import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TIME_FRAMES } from "../time-frames";
import {
  RINGS,
  connect,
  createEntry,
  deleteEntry,
  findMineByTitle,
  findPeopleByName,
  isKind,
  listMine,
  searchNotes,
  updateEntry,
  type Entry,
} from "../entries";

// What Sage tells the page to show. Slipped into the text stream between
// two record-separator characters.
export const UI_MARK = "\u001e";
export type Directive =
  | { type: "open"; entry: Entry }
  | { type: "list"; title: string; scope: "mine" | "notes"; q: string }
  | { type: "person"; id: string }
  | { type: "home" }
  | { type: "cosmos" };
export const encode = (d: Directive) => UI_MARK + JSON.stringify(d) + UI_MARK;

const str = (description: string) => ({ type: "string" as const, description });
const kind = { type: "string" as const, enum: ["journal", "note"], description: "journal = private, only them. note = public, anyone." };
const ring = { type: "string" as const, enum: [...RINGS], description: "Where it sits on their spiral: stardust (soul, love, meaning), people (family and friends), play (community and hobbies), work (work and school), home (body and basic needs)." };
const frame = { type: "string" as const, enum: [...TIME_FRAMES], description: "How long until it archives itself." };

export const TOOLS: Anthropic.Tool[] = [
  {
    name: "write",
    description: "Make a new journal entry or note. Each stands alone with its own title. Pick the ring from what it's about.",
    input_schema: { type: "object", properties: { kind, title: str("Short title, a few words"), body: str("What they said, in their words"), ring, time_frame: frame }, required: ["kind", "title", "body", "ring"] },
  },
  {
    name: "add_to",
    description: "Add lines to the end of one of their entries, found by title.",
    input_schema: { type: "object", properties: { title: str("The entry's title"), text: str("What to add") }, required: ["title", "text"] },
  },
  {
    name: "edit",
    description: "Change one of their entries, found by title. Only pass what changes. kind switches it between private journal and public note.",
    input_schema: { type: "object", properties: { title: str("The entry's current title"), new_title: str("New title"), body: str("The whole new body"), kind, ring, time_frame: frame }, required: ["title"] },
  },
  {
    name: "open",
    description: "Open one of their entries on the page, found by title.",
    input_schema: { type: "object", properties: { title: str("The entry's title") }, required: ["title"] },
  },
  {
    name: "find_mine",
    description: "Search their own journal entries and notes. Shows the list on the page and returns it to you.",
    input_schema: { type: "object", properties: { q: str("Words to look for; empty lists the newest"), archived: { type: "boolean", description: "Include archived ones" } } },
  },
  {
    name: "find_notes",
    description: "Search everyone's public notes, to find people who write about something.",
    input_schema: { type: "object", properties: { q: str("Words to look for") }, required: ["q"] },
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
    description: "Show the home screen (the four cards) or the cosmos (their entries as stars on the spiral).",
    input_schema: { type: "object", properties: { where: { type: "string", enum: ["home", "cosmos"] } }, required: ["where"] },
  },
];

type Ctx = { supabase: SupabaseClient; userId: string; timeZone: string; emit: (d: Directive) => void };
type Out = { ok: boolean; [k: string]: unknown };

const brief = (e: Entry) => ({ title: e.title, kind: e.kind, ring: e.ring, time_frame: e.timeFrame, archived: e.archived, body: e.body.slice(0, 600) });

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
      const r = await createEntry(supabase, userId, { kind: input.kind, title: s("title") ?? "", body: s("body") ?? "", ring: s("ring"), timeFrame: s("time_frame") }, timeZone);
      if (!r.ok) return { ok: false, error: r.error };
      emit({ type: "open", entry: r.value });
      return { ok: true, saved: brief(r.value) };
    }
    case "add_to": {
      const e = await mine();
      if (!e) return notFound;
      const body = e.body.trim() ? `${e.body.trimEnd()}\n${s("text") ?? ""}` : (s("text") ?? "");
      const r = await updateEntry(supabase, userId, e.id, { body }, timeZone);
      if (!r.ok) return { ok: false, error: r.error };
      emit({ type: "open", entry: r.value });
      return { ok: true, saved: brief(r.value) };
    }
    case "edit": {
      const e = await mine();
      if (!e) return notFound;
      const r = await updateEntry(supabase, userId, e.id, { title: s("new_title"), body: s("body"), kind: s("kind"), ring: s("ring"), timeFrame: s("time_frame") }, timeZone);
      if (!r.ok) return { ok: false, error: r.error };
      emit({ type: "open", entry: r.value });
      return { ok: true, saved: brief(r.value) };
    }
    case "open": {
      const e = await mine();
      if (!e) return notFound;
      emit({ type: "open", entry: e });
      return { ok: true, opened: brief(e) };
    }
    case "find_mine": {
      const q = s("q") ?? "";
      const list = await listMine(supabase, userId, { q, archived: input.archived ? "all" : "open" });
      emit({ type: "list", title: q ? `Yours: "${q}"` : "Yours", scope: "mine", q });
      return { ok: true, count: list.length, items: list.slice(0, 20).map(brief) };
    }
    case "find_notes": {
      const q = s("q") ?? "";
      const list = await searchNotes(supabase, userId, q);
      emit({ type: "list", title: `Notes: "${q}"`, scope: "notes", q });
      return { ok: true, count: list.length, items: list.slice(0, 15).map((e) => ({ title: e.title, by: e.author?.name, body: e.body.slice(0, 300) })) };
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
