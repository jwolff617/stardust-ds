// Where each star sits, and how bright it is. Pure math, no drawing.
//
// One galaxy. Three arms (journal, shared, note); along each arm, center out,
// the five rings: Stardust, Family & friends, Community, Work & school, Home.
// A star never moves. The cosmos asks the same three questions a card does:
//   Who:  Only me / Shared / Public (which arm)
//   What: Thoughts, People, Places, Events, Orgs, Resources
//   Ring: which ring
// plus an optional search. Stars that match everything light up; the rest
// fade to dust in their places. What also decides what brightness means:
//   All, Thoughts, Orgs: soon to let go is brightest.
//   Places: nearness (to you, or to the place you tap).
//   Events: how soon; past events dim.
//   People: how often they're mentioned.
//   Resources: needs brighter than haves.
//   Any search: how well it matches.

import { CARD_TYPES } from "./cards";
import { KINDS, RINGS, type Entry, type Kind, type Ring } from "./entries";

export const WHATS = ["all", ...CARD_TYPES] as const;
export type What = (typeof WHATS)[number];
export const WHAT_LABELS: Record<What, string> = {
  all: "All",
  thought: "Thoughts",
  person: "People",
  place: "Places",
  event: "Events",
  org: "Orgs",
  resource: "Resources",
};
export type CosmosFilters = { who: Kind | null; what: What; ring: Ring | null };
export const NO_COSMOS_FILTERS: CosmosFilters = { who: null, what: "all", ring: null };
export function cleanFilters(raw: unknown): CosmosFilters {
  const r = (raw ?? {}) as Partial<CosmosFilters>;
  return {
    who: KINDS.includes(r.who as Kind) ? (r.who as Kind) : null,
    what: WHATS.includes(r.what as What) ? (r.what as What) : "all",
    ring: RINGS.includes(r.ring as Ring) ? (r.ring as Ring) : null,
  };
}

export type P3 = { x: number; y: number; z: number };
export type Star = P3 & {
  e: Entry;
  t: number; // time scale: 0 = archives now, 1 = lasting
  lit: boolean;
  glow: number; // 0..1, how bright when lit
  big?: boolean;
  label?: string;
  rgb?: readonly [number, number, number];
};
export type Layout = { stars: Star[]; lines: [P3, P3][]; lit: Star[]; empty: string | null; note: string | null };
export type Here = { lat: number; lng: number } | null;
export type Hits = Map<string, number> | null; // search: card id -> score

export const TURNS = 1.6; // radians of arm per ring
export const KIND_ARM = { journal: 0, shared: (2 * Math.PI) / 3, note: (4 * Math.PI) / 3 } as const;
const HORIZON_H = 24 * 365 * 10;
const DAY = 86_400_000;

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

// 0 = archives now, 1 = never.
export function timeScale(e: Entry): number {
  if (!e.expiresAt) return 1;
  const h = Math.max(0, (new Date(e.expiresAt).getTime() - Date.now()) / 3_600_000);
  return Math.min(0.95, Math.log1p(h) / Math.log1p(HORIZON_H));
}

// Flat like a galaxy, with a little thickness.
function place(e: Entry): P3 {
  const ring = RINGS.indexOf(e.ring);
  const theta = (ring + 0.15 + hash(e.id) * 0.7) * TURNS;
  const r = 24 + 34 * theta;
  const spread = (hash(e.id + "s") - 0.5) * 18;
  const arm = KIND_ARM[e.kind];
  return { x: Math.cos(theta + arm) * r + spread, y: Math.sin(theta + arm) * r + spread, z: (hash(e.id + "z") - 0.5) * 14 };
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const timeGlow = (s: Star) => 1 - 0.72 * s.t;

// Tapping a person or place picks it first (lights what's tied to it);
// a second tap opens it.
export const canPick = (e: Entry) => e.type === "person" || e.type === "place";

const EMPTY: Record<What, string> = {
  all: "Write something and it becomes a star.",
  thought: "No thoughts here yet.",
  person: "No people yet. Make a Person card, then write @their name anywhere.",
  place: "No places yet. Make a Place card, or give a card a neighborhood.",
  event: "No events yet. Make a card an Event and give it a date.",
  org: "No orgs yet. Make an Org card for a group or business.",
  resource: "No resources yet. Make a card a Resource (something you have or need).",
};

export function layout(
  all: Entry[],
  f: CosmosFilters,
  links: { from: string; to: string }[],
  pick: string | null = null,
  here: Here = null,
  hits: Hits = null,
): Layout {
  const stars = all.filter((e) => !e.archived).map((e) => ({ e, t: timeScale(e), ...place(e), lit: false, glow: 0 }) as Star);
  const byId = new Map(stars.map((s) => [s.e.id, s]));
  const mentions = new Map<string, number>();
  for (const l of links) mentions.set(l.to, (mentions.get(l.to) ?? 0) + 1);
  const mostMentioned = Math.max(1, ...stars.filter((s) => s.e.type === "person" || s.e.type === "org").map((s) => mentions.get(s.e.id) ?? 0));
  const placeIds = new Set(stars.filter((s) => s.e.type === "place").map((s) => s.e.id));
  const mentionsPlace = new Set(links.filter((l) => placeIds.has(l.to)).map((l) => l.from));
  const pickStar = pick ? byId.get(pick) : undefined;
  const from = pickStar?.e.type === "place" && pickStar.e.lat !== null && pickStar.e.lng !== null ? { lat: pickStar.e.lat, lng: pickStar.e.lng } : here;
  const topScore = hits ? Math.max(1, ...hits.values()) : 1;
  const now = Date.now();

  // Which stars match What. Places also lights cards that sit somewhere or
  // mention a place, since that's where they happened.
  const matchesWhat = (e: Entry) =>
    f.what === "all" ||
    e.type === f.what ||
    (f.what === "place" && (e.lat !== null || Boolean(e.placeArea) || mentionsPlace.has(e.id)));

  let noPin = 0;
  let unDated = 0;
  for (const s of stars) {
    const e = s.e;
    if (f.who && e.kind !== f.who) continue;
    if (f.ring && e.ring !== f.ring) continue;
    if (!matchesWhat(e)) continue;
    if (hits && !hits.has(e.id)) continue;
    s.lit = true;
    switch (f.what) {
      case "event": {
        if (!e.startsAt) {
          unDated++;
          s.glow = 0.3;
          break;
        }
        const d = (new Date(e.startsAt).getTime() - now) / DAY;
        const over = (new Date(e.endsAt ?? e.startsAt).getTime() - now) / DAY < 0;
        s.glow = over ? 0.18 : Math.max(0.3, 1 - (0.7 * Math.log1p(Math.max(0, d))) / Math.log1p(365));
        s.big = !over && d <= 14;
        s.label = `${shortDate(e.startsAt)} · ${e.title}`;
        break;
      }
      case "person":
      case "org": {
        const n = mentions.get(e.id) ?? 0;
        s.glow = 0.4 + 0.6 * (n / mostMentioned);
        s.big = true;
        s.label = n ? `${e.title} · ${n}` : e.title;
        break;
      }
      case "resource": {
        const need = e.haveNeed === "need";
        s.glow = need ? 1 : 0.6;
        s.big = need;
        s.rgb = need ? [240, 150, 120] : [140, 220, 160];
        s.label = `${need ? "Need" : "Have"}: ${e.title}`;
        break;
      }
      case "place": {
        const pinned = e.lat !== null && e.lng !== null;
        if (e.type === "place") {
          s.big = true;
          s.label = e.placeArea && e.placeArea !== e.title ? `${e.title} · ${e.placeArea}` : e.title;
          if (!pinned) noPin++;
        }
        if (from && pinned) s.glow = Math.max(0.15, 1 / (1 + km(from, { lat: e.lat!, lng: e.lng! }) / 2));
        else if (from) s.glow = 0.2;
        else s.glow = e.type === "place" ? 0.95 : pinned || e.placeArea ? 0.7 : 0.45;
        break;
      }
      default:
        s.glow = timeGlow(s);
        if (e.type === "person") s.rgb = [235, 235, 245];
    }
    // A search: brightness is how well it matches.
    if (hits) s.glow = 0.25 + 0.75 * ((hits.get(e.id) ?? 0) / topScore);
  }

  // A picked person or place lights what's tied to it, with lines.
  const lines: [P3, P3][] = [];
  if (pickStar) {
    const ids = new Set(links.flatMap((l) => (l.from === pickStar.e.id ? [l.to] : l.to === pickStar.e.id ? [l.from] : [])));
    for (const id of ids) {
      const s = byId.get(id);
      if (!s) continue;
      s.lit = true;
      s.glow = Math.max(s.glow, 0.9);
      lines.push([pickStar, s]);
    }
    pickStar.lit = true;
    pickStar.glow = 1;
  }

  const lit = stars.filter((s) => s.lit).sort((a, b) => b.glow - a.glow);
  const filtered = Boolean(f.who || f.ring || f.what !== "all" || hits);
  const empty = lit.length ? null : !stars.length ? EMPTY.all : hits ? "Nothing matches that search here." : filtered ? (f.who || f.ring ? "Nothing matches. Clear a filter?" : EMPTY[f.what]) : EMPTY.all;
  const note =
    f.what === "event" && unDated
      ? `${unDated} event${unDated === 1 ? " has" : "s have"} no date yet.`
      : f.what === "place" && noPin && here
        ? `${noPin} place${noPin === 1 ? " has" : "s have"} no pin, so nearness can't count ${noPin === 1 ? "it" : "them"}.`
        : null;
  return { stars, lines, lit, empty, note };
}
