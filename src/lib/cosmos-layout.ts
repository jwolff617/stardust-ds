// Where each star sits, and how bright it is. Pure math, no drawing.
//
// One galaxy for every view. Three arms (journal, shared, note); along each
// arm, center out, the five rings: Stardust, Love, Play, Work, Home. A star
// never moves when the view changes. The view only decides which stars light
// up and what their brightness means:
//   All:       everything; brightness is time (soon to let go is brightest).
//   Places:    places and what mentions them; brightness is nearness.
//   Time:      events; brightness is how soon.
//   People:    people; brightness is how often they're mentioned.
//   Resources: haves and needs; needs shine brighter.
// Everything else fades to faint dust, so you still see where things sit.

import { RINGS, type Entry, type Ring } from "./entries";
import type { CosmosView } from "./settings";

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
export type Layout = { stars: Star[]; lines: [P3, P3][]; empty: string | null; note: string | null };
export type Here = { lat: number; lng: number } | null;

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

function place(e: Entry, focus: Ring | null): P3 {
  const ring = RINGS.indexOf(e.ring);
  const j = hash(e.id);
  const theta = focus ? (0.15 + j * (RINGS.length - 0.3)) * TURNS : (ring + 0.15 + j * 0.7) * TURNS;
  const r = 24 + 34 * theta;
  const spread = (hash(e.id + "s") - 0.5) * 18;
  const arm = KIND_ARM[e.kind];
  // Flat like a galaxy, with a little thickness. Time is brightness, not height.
  return { x: Math.cos(theta + arm) * r + spread, y: Math.sin(theta + arm) * r + spread, z: (hash(e.id + "z") - 0.5) * 14 };
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

// Tapping a star in these views picks it first (lights what's tied to it);
// a second tap opens it.
export function canPick(view: CosmosView, e: Entry): boolean {
  return (view === "people" && e.type === "person") || (view === "places" && e.type === "place");
}

export function layout(
  view: CosmosView,
  all: Entry[],
  focus: Ring | null,
  links: { from: string; to: string }[],
  pick: string | null = null,
  here: Here = null,
): Layout {
  const entries = all.filter((e) => !e.archived && (!focus || e.ring === focus));
  const base = entries.map((e) => ({ e, t: timeScale(e), ...place(e, focus), lit: false, glow: 0 }) as Star);
  const byId = new Map(base.map((s) => [s.e.id, s]));
  const tied = (id: string) => new Set(links.flatMap((l) => (l.from === id ? [l.to] : l.to === id ? [l.from] : [])));
  const linesTo = (id: string, ids: Iterable<string>): [P3, P3][] => {
    const a = byId.get(id);
    if (!a) return [];
    return [...ids].map((k) => byId.get(k)).filter((b): b is Star => Boolean(b)).map((b) => [a, b]);
  };
  const out = (lines: [P3, P3][], empty: string | null, note: string | null = null): Layout => ({
    stars: base,
    lines,
    empty: base.some((s) => s.lit) ? null : empty,
    note,
  });

  if (view === "spiral") {
    for (const s of base) {
      s.lit = true;
      s.glow = 1 - 0.72 * s.t;
    }
    return out([], "Write something and it becomes a star.");
  }

  if (view === "time") {
    const now = Date.now();
    let unDated = 0;
    for (const s of base) {
      if (s.e.type !== "event") continue;
      s.lit = true;
      if (!s.e.startsAt) {
        unDated++;
        s.glow = 0.3;
        continue;
      }
      const d = (new Date(s.e.startsAt).getTime() - now) / DAY;
      const over = (new Date(s.e.endsAt ?? s.e.startsAt).getTime() - now) / DAY < 0;
      // Today brightest, fading over the year; past events dim.
      s.glow = over ? 0.18 : Math.max(0.3, 1 - (0.7 * Math.log1p(Math.max(0, d))) / Math.log1p(365));
      s.big = !over && d <= 14;
      s.label = `${shortDate(s.e.startsAt)} · ${s.e.title}`;
    }
    return out([], "No events yet. Make a card an Event and give it a date.", unDated ? `${unDated} event${unDated === 1 ? " has" : "s have"} no date yet.` : null);
  }

  if (view === "resources") {
    for (const s of base) {
      if (s.e.type !== "resource") continue;
      const need = s.e.haveNeed === "need";
      s.lit = true;
      s.glow = need ? 1 : 0.6;
      s.big = need;
      s.rgb = need ? [240, 150, 120] : [140, 220, 160];
      s.label = `${need ? "Need" : "Have"}: ${s.e.title}`;
    }
    return out([], "No resources yet. Make a card a Resource (something you have or need) and it shows here.");
  }

  if (view === "people") {
    const count = new Map<string, number>();
    for (const l of links) count.set(l.to, (count.get(l.to) ?? 0) + 1);
    const people = base.filter((s) => s.e.type === "person");
    const most = Math.max(1, ...people.map((s) => count.get(s.e.id) ?? 0));
    for (const s of people) {
      const n = count.get(s.e.id) ?? 0;
      s.lit = true;
      s.glow = 0.4 + 0.6 * (n / most);
      s.big = true;
      s.rgb = [235, 235, 245];
      s.label = n ? `${s.e.title} · ${n}` : s.e.title;
    }
    let lines: [P3, P3][] = [];
    if (pick && byId.get(pick)?.e.type === "person") {
      const ids = tied(pick);
      for (const id of ids) {
        const s = byId.get(id);
        if (s && !s.lit) {
          s.lit = true;
          s.glow = 0.9;
        }
      }
      lines = linesTo(pick, ids);
    }
    const lonely = people.filter((s) => !count.get(s.e.id)).length;
    return out(
      lines,
      "No people yet. Make a Person card, then write @their name anywhere.",
      lonely ? `${lonely} ${lonely === 1 ? "person isn't" : "people aren't"} mentioned yet. Write @name in a card.` : null,
    );
  }

  // Places.
  const pickStar = pick ? byId.get(pick) : undefined;
  const from = pickStar && pickStar.e.lat !== null && pickStar.e.lng !== null ? { lat: pickStar.e.lat, lng: pickStar.e.lng } : here;
  const placeIds = new Set(base.filter((s) => s.e.type === "place").map((s) => s.e.id));
  const mentionsPlace = new Set(links.filter((l) => placeIds.has(l.to)).map((l) => l.from));
  let noPin = 0;
  for (const s of base) {
    const e = s.e;
    const pinned = e.lat !== null && e.lng !== null;
    const isPlace = e.type === "place";
    if (!isPlace && !pinned && !e.placeArea && !mentionsPlace.has(e.id)) continue;
    s.lit = true;
    if (isPlace && !pinned) noPin++;
    if (isPlace) {
      s.big = true;
      s.label = e.placeArea && e.placeArea !== e.title ? `${e.title} · ${e.placeArea}` : e.title;
    }
    // Nearness: to the place you picked, or to you. Without either, places
    // shine most, then cards with a place, then cards that mention one.
    if (from && pinned) s.glow = Math.max(0.15, 1 / (1 + km(from, { lat: e.lat!, lng: e.lng! }) / 2));
    else if (from) s.glow = 0.2;
    else s.glow = isPlace ? 0.95 : pinned || e.placeArea ? 0.7 : 0.45;
  }
  let lines: [P3, P3][] = [];
  if (pickStar) {
    const ids = tied(pickStar.e.id);
    for (const id of ids) {
      const s = byId.get(id);
      if (!s) continue;
      s.lit = true;
      s.glow = Math.max(s.glow, 0.9);
    }
    pickStar.glow = 1;
    lines = linesTo(pickStar.e.id, ids);
  }
  return out(
    lines,
    "No places yet. Make a Place card, or give a card a neighborhood.",
    noPin ? `${noPin} place${noPin === 1 ? " has" : "s have"} no pin yet, so nearness can't count ${noPin === 1 ? "it" : "them"}.` : null,
  );
}
