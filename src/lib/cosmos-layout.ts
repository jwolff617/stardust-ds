// Where each star sits, and how bright it is. Pure math, no drawing.
//
// One galaxy, one spiral arm. Along it, center out, the five rings:
// Stardust, Family & friends, Community, Work & school, Home. A busy ring
// gets a wider arm. A star never moves. One meaning for color: who. One meaning for
// brightness: recent is bright (new writing, events coming up), older
// settles. A card about to archive turns red and swells, like a dying star.
// During a search, only matches light, and the best match is brightest.

import { RINGS, type Entry, type Ring } from "./entries";

export type P3 = { x: number; y: number; z: number };
export type Star = P3 & { e: Entry; lit: boolean; glow: number; dying: number };
export type Hits = Map<string, number> | null; // search: card id -> score

export const TURNS = 2.4; // radians of arm per ring
export const armR = (theta: number) => 24 + 24 * theta; // distance from the center
// Height: the spiral is a pyramid. Stardust at the top, Home (basic needs) at
// the bottom. Seen from above it's a flat spiral; tilt it and it stands up.
export const HEIGHT = 240;
export const armZ = (theta: number) => HEIGHT * (0.5 - theta / (RINGS.length * TURNS));
const HORIZON_H = 24 * 365 * 10;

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

const DAY = 86_400_000;

// 1 = written today, settling toward 0.3 over a year. An event coming up in
// the next two weeks shines as if new.
export function recency(e: Entry, now = Date.now()): number {
  const days = Math.max(0, (now - new Date(e.updatedAt).getTime()) / DAY);
  let r = 1 - Math.min(1, Math.log1p(days) / Math.log1p(365));
  if (e.startsAt) {
    const until = (new Date(e.startsAt).getTime() - now) / DAY;
    if (until >= -0.5 && until <= 14) r = Math.max(r, 1 - Math.max(0, until) / 14);
  }
  return 0.3 + 0.7 * r;
}

// 0 = fine, 1 = archives any moment. Starts in the last three days.
const DYING_H = 72;
export function dying(e: Entry, now = Date.now()): number {
  if (!e.expiresAt) return 0;
  const h = (new Date(e.expiresAt).getTime() - now) / 3_600_000;
  return h >= DYING_H ? 0 : Math.min(1, 1 - Math.max(0, h) / DYING_H);
}

// Flat like a galaxy, with a little thickness. With a ring in focus, that
// ring becomes the center and its stars spread along the whole arm. The arm
// is wider where a ring holds more stars, so a busy ring never piles up.
function place(e: Entry, focus: Ring | null, crowd: number): P3 {
  const ring = RINGS.indexOf(e.ring);
  const theta = focus ? (0.15 + hash(e.id) * (RINGS.length - 0.3)) * TURNS : (ring + 0.1 + hash(e.id) * 0.8) * TURNS;
  const width = 14 + Math.min(46, 4 * Math.sqrt(crowd / (focus ? RINGS.length : 1)));
  const r = armR(theta) + (hash(e.id + "s") - 0.5) * width;
  return { x: Math.cos(theta) * r, y: Math.sin(theta) * r, z: armZ(theta) + (hash(e.id + "z") - 0.5) * 14 };
}

export function layout(entries: Entry[], hits: Hits = null, focus: Ring | null = null): Star[] {
  const top = hits ? Math.max(1, ...hits.values()) : 1;
  const shown = entries.filter((e) => !e.archived && (!focus || e.ring === focus));
  const crowd = new Map<Ring, number>();
  for (const e of shown) crowd.set(e.ring, (crowd.get(e.ring) ?? 0) + 1);
  return shown.map((e) => {
    const lit = !hits || hits.has(e.id);
    const glow = !lit ? 0 : hits ? 0.25 + 0.75 * ((hits.get(e.id) ?? 0) / top) : recency(e);
    return { e, ...place(e, focus, crowd.get(e.ring) ?? 1), lit, glow, dying: dying(e) };
  });
}
