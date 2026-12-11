// Where each star sits, for each way of looking at the cosmos. Pure math,
// no drawing. Every view keeps the five rings:
//   Spiral and Resources: rings run along the arms, center out.
//   Places, Time, People: rings are height. Home & basic needs is the
//   ground, Stardust is the sky.

import { RINGS, RING_LABELS, type Entry, type Ring } from "./entries";
import type { CosmosView } from "./settings";

export type P3 = { x: number; y: number; z: number };
export type Star = P3 & { e: Entry; t: number; big?: boolean; label?: string; rgb?: readonly [number, number, number] };
export type Guide =
  | { kind: "arms"; arms: number[]; names: string[]; colors: string[]; ringLabels: boolean; legendOnly?: boolean }
  | { kind: "layers"; radius: number }
  | { kind: "calendar"; path: P3[]; marks: { p: P3; text: string; strong?: boolean }[] };
export type Layout = { stars: Star[]; guide: Guide; lines: [P3, P3][]; empty: string | null; note: string | null };

export const TURNS = 1.6; // radians of arm per ring
const KIND_ARM = { journal: 0, shared: (2 * Math.PI) / 3, note: (4 * Math.PI) / 3 } as const;
const HORIZON_H = 24 * 365 * 10;
export const LAYER_GAP = 60;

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

// Height of a ring's layer: Stardust on top, Home at the ground.
export const layerZ = (ring: Ring) => (2 - RINGS.indexOf(ring)) * LAYER_GAP;
export const LAYERS = RINGS.map((r) => ({ ring: r, z: layerZ(r), label: RING_LABELS[r] }));

function armStar(e: Entry, focus: Ring | null, arm: number): Star {
  const ring = RINGS.indexOf(e.ring);
  const j = hash(e.id);
  const theta = focus ? (0.15 + j * (RINGS.length - 0.3)) * TURNS : (ring + 0.15 + j * 0.7) * TURNS;
  const r = 24 + 34 * theta;
  const spread = (hash(e.id + "s") - 0.5) * 18;
  const t = timeScale(e);
  return { e, t, x: Math.cos(theta + arm) * r + spread, y: Math.sin(theta + arm) * r + spread, z: t * 160 - 20 };
}

const jitter = (id: string, k: number) => ({ dx: (hash(id + "x") - 0.5) * k, dy: (hash(id + "y") - 0.5) * k });

export function layout(view: CosmosView, all: Entry[], focus: Ring | null, links: { from: string; to: string }[]): Layout {
  const entries = all.filter((e) => !e.archived && (!focus || e.ring === focus));
  const ringArms = { kind: "arms" as const, ringLabels: !focus };

  if (view === "spiral") {
    return {
      // Three arms: journal (you), shared (us), note (other).
      stars: entries.map((e) => armStar(e, focus, KIND_ARM[e.kind])),
      guide: {
        ...ringArms,
        arms: [KIND_ARM.journal, KIND_ARM.shared, KIND_ARM.note],
        names: ["Journal", "Shared", "Note"],
        colors: ["rgba(246,197,107,0.18)", "rgba(180,150,240,0.18)", "rgba(127,179,255,0.18)"],
        legendOnly: true,
      },
      lines: [],
      empty: entries.length ? null : "Write something and it becomes a star.",
      note: null,
    };
  }

  if (view === "resources") {
    const res = entries.filter((e) => e.type === "resource");
    return {
      stars: res.map((e) => ({
        ...armStar(e, focus, e.haveNeed === "need" ? Math.PI : 0),
        label: `${e.haveNeed === "need" ? "Need" : "Have"}: ${e.title}`,
        rgb: e.haveNeed === "need" ? ([240, 150, 120] as const) : ([140, 220, 160] as const),
      })),
      guide: { ...ringArms, arms: [0, Math.PI], names: ["Have", "Need"], colors: ["rgba(140,220,160,0.22)", "rgba(240,150,120,0.22)"] },
      lines: [],
      empty: res.length ? null : "No resources yet. Make a card a Resource (something you have or need) and it shows here.",
      note: null,
    };
  }

  if (view === "places") {
    const byId = new Map(all.map((e) => [e.id, e]));
    const pinned = all.filter((e) => e.lat !== null && e.lng !== null && !e.archived);
    if (pinned.length === 0) {
      return { stars: [], guide: { kind: "layers", radius: 200 }, lines: [], empty: "No places yet. Make a Place card and tap Find on map or Use where I am.", note: null };
    }
    // Flat map around the middle of your places, scaled to fit.
    const lat0 = pinned.reduce((a, e) => a + e.lat!, 0) / pinned.length;
    const lng0 = pinned.reduce((a, e) => a + e.lng!, 0) / pinned.length;
    const kx = 111 * Math.cos((lat0 * Math.PI) / 180);
    const km = (e: Entry) => ({ x: (e.lng! - lng0) * kx, y: -(e.lat! - lat0) * 111 });
    const far = Math.max(1, ...pinned.map((e) => Math.hypot(km(e).x, km(e).y)));
    const scale = 200 / far;
    const spot = new Map(pinned.map((e) => [e.id, { x: km(e).x * scale, y: km(e).y * scale }]));
    const stars: Star[] = [];
    const lines: [P3, P3][] = [];
    for (const e of entries) {
      let at = spot.get(e.id);
      let big = Boolean(at);
      // Not pinned, but it mentions pinned places: sits among them.
      if (!at) {
        const targets = links.filter((l) => l.from === e.id).map((l) => spot.get(l.to)).filter(Boolean) as { x: number; y: number }[];
        if (targets.length === 0) continue;
        const { dx, dy } = jitter(e.id, 24);
        at = { x: targets.reduce((a, p) => a + p.x, 0) / targets.length + dx, y: targets.reduce((a, p) => a + p.y, 0) / targets.length + dy };
        big = false;
      }
      const z = layerZ(e.ring);
      stars.push({ e, t: timeScale(e), x: at.x, y: at.y, z, big, label: big ? (e.placeArea ? `${e.title} · ${e.placeArea}` : e.title) : undefined });
      // A pin: a faint line down to the ground.
      lines.push([{ x: at.x, y: at.y, z }, { x: at.x, y: at.y, z: layerZ("home") - 10 }]);
    }
    const unpinned = all.filter((e) => !e.archived && e.type === "place" && e.lat === null && byId.has(e.id)).length;
    return {
      stars,
      guide: { kind: "layers", radius: 230 },
      lines,
      empty: stars.length ? null : "Nothing pinned in this ring.",
      note: `Across about ${Math.max(1, Math.round(far * 2))} km.${unpinned ? ` ${unpinned} place${unpinned === 1 ? " has" : "s have"} no pin yet.` : ""}`,
    };
  }

  if (view === "time") {
    // A year clock that spirals: one turn a year, months around it like
    // hours, today at the top, the future winding out. Last month inside, faint.
    const DAY = 86_400_000;
    const now = Date.now();
    const days = (iso: string) => (new Date(iso).getTime() - now) / DAY;
    // Time is stretched near today so this week and next have room; the
    // month marks show the stretch.
    const warp = (d: number) => Math.sign(d) * 365 * Math.pow(Math.abs(d) / 365, 0.6);
    const rOf = (d: number) => 70 + 0.45 * (warp(d) + 365 * Math.pow(31 / 365, 0.6));
    const aOf = (d: number) => (warp(d) / 365) * Math.PI * 2 - Math.PI / 2;
    const pt = (d: number, z = layerZ("home") - 12): P3 => ({ x: Math.cos(aOf(d)) * rOf(d), y: Math.sin(aOf(d)) * rOf(d), z });
    const events = entries.filter((e) => e.startsAt && days(e.startsAt) >= -31 && days(e.startsAt) <= 366);
    const path: P3[] = [];
    for (let d = -31; d <= 366; d += 1) path.push(pt(d));
    const marks: { p: P3; text: string; strong?: boolean }[] = [{ p: pt(0), text: "TODAY", strong: true }];
    const first = new Date();
    for (let m = 0; m <= 12; m++) {
      const at = new Date(first.getFullYear(), first.getMonth() + m, 1);
      const d = (at.getTime() - now) / DAY;
      if (d < -31 || d > 366) continue;
      marks.push({ p: pt(d), text: at.toLocaleString(undefined, { month: "short" }).toUpperCase() });
    }
    const stars: Star[] = events.map((e) => {
      const d = days(e.startsAt!);
      const p = pt(d, layerZ(e.ring));
      // Past events fade; the next two weeks shine.
      const t = d < 0 ? 0.9 : Math.min(0.85, d / 60);
      return { e, t, ...p, big: d >= 0 && d <= 14 };
    });
    const lines: [P3, P3][] = stars.map((s) => [{ x: s.x, y: s.y, z: s.z }, { x: s.x, y: s.y, z: layerZ("home") - 12 }]);
    const unDated = entries.filter((e) => e.type === "event" && !e.startsAt).length;
    return {
      stars,
      guide: { kind: "calendar", path, marks },
      lines,
      empty: events.length ? null : "No events in the next year. Make a card an Event and give it a date.",
      note: unDated ? `${unDated} event${unDated === 1 ? " has" : "s have"} no date yet.` : null,
    };
  }

  // People: each person a bright star on their ring's layer; the cards that
  // @mention them gather around, with faint lines.
  const people = entries.filter((e) => e.type === "person");
  if (people.length === 0) {
    return { stars: [], guide: { kind: "layers", radius: 200 }, lines: [], empty: "No people yet. Make a Person card, then write @their name anywhere.", note: null };
  }
  const count = new Map<string, number>();
  for (const l of links) count.set(l.to, (count.get(l.to) ?? 0) + 1);
  const ranked = [...people].sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0) || a.title.localeCompare(b.title));
  const spot = new Map<string, { x: number; y: number }>();
  // A sunflower: the most mentioned near the middle. Few people spread wide.
  const outer = 50 + 34 * Math.sqrt(Math.max(0, ranked.length - 1));
  const grow = outer < 180 ? 180 / outer : 1;
  ranked.forEach((p, i) => {
    const r = (ranked.length === 1 ? 0 : 50 + 34 * Math.sqrt(i)) * grow;
    const a = i * 2.39996;
    spot.set(p.id, { x: Math.cos(a) * r, y: Math.sin(a) * r });
  });
  const stars: Star[] = ranked.map((p) => ({ e: p, t: 0.1, ...spot.get(p.id)!, z: layerZ(p.ring), big: true, label: `${p.title}${count.get(p.id) ? ` · ${count.get(p.id)}` : ""}` }));
  const lines: [P3, P3][] = [];
  for (const e of entries) {
    if (e.type === "person") continue;
    const targets = links.filter((l) => l.from === e.id && spot.has(l.to)).map((l) => ({ ...spot.get(l.to)!, z: layerZ(byRing(people, l.to)) }));
    if (targets.length === 0) continue;
    const { dx, dy } = jitter(e.id, 40);
    const at = { x: targets.reduce((a, p) => a + p.x, 0) / targets.length + dx, y: targets.reduce((a, p) => a + p.y, 0) / targets.length + dy, z: layerZ(e.ring) };
    stars.push({ e, t: timeScale(e), ...at });
    for (const p of targets) lines.push([at, p]);
  }
  const lonely = people.filter((p) => !count.get(p.id)).length;
  return {
    stars,
    guide: { kind: "layers", radius: outer * grow + 40 },
    lines,
    empty: null,
    note: lonely ? `${lonely} ${lonely === 1 ? "person isn't" : "people aren't"} mentioned yet. Write @name in a card.` : null,
  };
}

function byRing(list: Entry[], id: string): Ring {
  return list.find((e) => e.id === id)?.ring ?? "people";
}
