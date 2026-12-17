"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RINGS, RING_LABELS, type Entry, type Ring } from "@/lib/entries";
import { HEIGHT, TURNS, armR, armZ, layout, type Hits, type Star } from "@/lib/cosmos-layout";

// The universe: your cards as stars, filling the screen behind everything.
// Still (no spin), so a star stays where you tap. Drag to turn it and tilt it:
// from above it's a flat spiral, tilted it stands up as a pyramid, Stardust on
// top and Home at the bottom. Shift-drag or right-drag moves it like a map.
// Scroll or pinch to zoom toward where you point; two fingers also slide and
// twist. Arrows and +/- work too. A filter glides
// the view to fit what it lit, and glides back when it's cleared. Tap a star to open it. Tap a
// ring's name to make that ring the center; tap the center to go back.
// Color is who (gold only you, purple shared, blue public). Brightness is
// time (soon to let go is bright), or match strength during a search.

// Star colors per sky: bright on the dark sky, deeper on the light one.
const RGB_DARK = { journal: "246,197,107", shared: "180,150,240", note: "127,179,255" } as const;
const RGB_LIGHT = { journal: "190,124,24", shared: "122,88,200", note: "40,104,180" } as const;
// A dying star: a red giant.
const DYING_DARK = [255, 86, 56];
const DYING_LIGHT = [196, 52, 32];
function blend(rgb: string, to: number[], t: number): string {
  const c = rgb.split(",").map(Number);
  return c.map((v, i) => Math.round(v + (to[i] - v) * t)).join(",");
}
// The sky's colors come from the theme (globals.css), so Light makes the
// universe light too, and Match my device follows the device.
function sky() {
  const css = getComputedStyle(document.documentElement);
  const light = css.getPropertyValue("--sky-mode").trim() !== "dark";
  return { light, bg: css.getPropertyValue("--sky-bg").trim() || "#05060a", ink: (css.getPropertyValue("--sky-ink").trim() || "255 255 255").split(/\s+/).join(","), rgb: light ? RGB_LIGHT : RGB_DARK };
}
const START = { yaw: 0.6, pitch: 1.0, zoom: 1, px: 0, py: 0 };
type Cam = typeof START;
const starSize = (s: Star) => (2.5 + 4 * s.glow) * (1 + 0.5 * s.dying);

// Names on stars: no @ marks, and short; hover or open shows the rest.
function shortTitle(t: string, max = 26): string {
  const clean = t.replace(/@(?=\S)/g, "");
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.5 ? cut.slice(0, space) : clean.slice(0, max)).trimEnd() + "…";
}
const ZMIN = 0.4;
const ZMAX = 12;
const FLAT = 0.12;
const TALL = 1.5;
// Zoom toward a point on screen (ox, oy measured from the view's center), so
// what's under your finger or mouse stays under it.
const zoomBy = (v: Cam, k: number, ox = 0, oy = 0) => {
  const z = Math.min(ZMAX, Math.max(ZMIN, v.zoom * k));
  const r = z / v.zoom;
  v.px = ox - (ox - v.px) * r;
  v.py = oy - (oy - v.py) * r;
  v.zoom = z;
};

export function Cosmos({ entries, hits = null, fresh = null, focus = null, onFocus, onOpen, labels: ringNames = true, onToggleLabels, dark = false, onToggleTheme }: { entries: Entry[]; hits?: Hits; fresh?: string | null; focus?: Ring | null; onFocus: (r: Ring | null) => void; onOpen: (e: Entry) => void; labels?: boolean; onToggleLabels?: () => void; dark?: boolean; onToggleTheme?: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cam = useRef<Cam>({ ...START });
  // Where the view is gliding to, if anywhere. Touching the map stops the glide.
  const glide = useRef<Cam | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean; turn: boolean } | null>(null);
  const twist = useRef<number | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const hit = useRef<{ s: Star; sx: number; sy: number }[]>([]);
  const nameBoxes = useRef<{ e: Entry; x0: number; y0: number; x1: number; y1: number }[]>([]);
  const [hover, setHover] = useState<{ e: Entry; x: number; y: number } | null>(null);
  const dust = useRef<{ x: number; y: number; z: number; a: number }[]>([]);
  const ringSpots = useRef<{ ring: Ring | null; x0: number; y0: number; x1: number; y1: number }[]>([]);
  const stars = useMemo(() => layout(entries, hits, focus), [entries, hits, focus]);
  const fitRef = useRef<() => void>(() => {});
  const state = useRef({ ringNames, stars, searching: Boolean(hits), fresh, focus });
  useEffect(() => {
    state.current = { ringNames, stars, searching: Boolean(hits), fresh, focus };
  }, [ringNames, stars, hits, fresh, focus]);
  // A new filter result: glide to fit it. Cleared: glide back.
  const hitKey = hits ? [...hits.keys()].sort().join(",") : "";
  const fitted = useRef("");
  useEffect(() => {
    if (hitKey === fitted.current) return;
    fitted.current = hitKey;
    fitRef.current();
  }, [hitKey]);

  // Background dust, made once on the client.
  useEffect(() => {
    for (let i = 0; i < 320; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 20 + Math.random() * 380;
      dust.current.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, z: (Math.random() - 0.5) * 600, a: 0.12 + Math.random() * 0.25 });
    }
  }, []);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;

    const project = (x: number, y: number, z: number, w: number, h: number, v: Cam = cam.current) => {
      const { yaw, pitch, zoom, px, py } = v;
      const x1 = x * Math.cos(yaw) - y * Math.sin(yaw);
      const y1 = x * Math.sin(yaw) + y * Math.cos(yaw);
      const y2 = y1 * Math.cos(pitch) - z * Math.sin(pitch);
      const depth = y1 * Math.sin(pitch) + z * Math.cos(pitch);
      const f = 700 / (700 - depth + 300);
      // Sized to the room between the search box and the buttons, and lifted
      // a little so the outer ring clears them.
      const s = (f * zoom * Math.min(w * 1.3, h * 1.05)) / 580;
      return { sx: w / 2 + px + x1 * s, sy: h * 0.47 + py + y2 * s, s, depth };
    };

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { light, bg, ink, rgb: RGB } = sky();
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      const { ringNames: names, stars: S, searching, fresh: newest, focus: centered } = state.current;

      for (const d of dust.current) {
        const p = project(d.x, d.y, d.z, w, h);
        ctx.fillStyle = `rgba(${ink},${light ? d.a * 0.6 : d.a})`;
        ctx.fillRect(p.sx, p.sy, 1, 1);
      }

      // One arm, faint.
      ctx.beginPath();
      for (let th = 0; th <= RINGS.length * TURNS; th += 0.05) {
        const r = armR(th);
        const p = project(Math.cos(th) * r, Math.sin(th) * r, armZ(th), w, h);
        if (th === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.strokeStyle = `rgba(${ink},${(searching ? 0.07 : 0.14) * (light ? 1.4 : 1)})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // The center glow: Stardust.
      const core = project(0, 0, HEIGHT / 2, w, h);
      const glow = ctx.createRadialGradient(core.sx, core.sy, 0, core.sx, core.sy, 40 * core.s);
      glow.addColorStop(0, light ? "rgba(255,196,110,0.85)" : "rgba(255,255,255,0.9)");
      glow.addColorStop(1, light ? "rgba(255,196,110,0)" : "rgba(255,255,255,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(core.sx, core.sy, 40 * core.s, 0, Math.PI * 2);
      ctx.fill();

      // Ring names along the arm, center out. Card names keep clear of them.
      ctx.textAlign = "center";
      const taken: { x0: number; y0: number; x1: number; y1: number }[] = [];
      const claim = (text: string, x: number, y: number) => {
        const tw = ctx.measureText(text).width;
        taken.push({ x0: x - tw / 2 - 3, y0: y - 12, x1: x + tw / 2 + 3, y1: y + 4 });
      };
      ringSpots.current = [];
      const spot = (ring: Ring | null, text: string, x: number, y: number) => {
        const tw = ctx.measureText(text).width;
        ringSpots.current.push({ ring, x0: x - tw / 2 - 8, y0: y - 14, x1: x + tw / 2 + 8, y1: y + 6 });
      };
      // The center's name: Stardust, or the ring in focus (always shown when focused).
      const centerName = centered ? RING_LABELS[centered].toUpperCase() : "STARDUST";
      if (names || centered) {
        ctx.font = "600 12px sans-serif";
        ctx.fillStyle = `rgba(${ink},0.8)`;
        ctx.fillText(centerName, core.sx, core.sy + 40 * core.s + 16);
        claim(centerName, core.sx, core.sy + 40 * core.s + 16);
        if (centered) {
          ctx.font = "11px sans-serif";
          ctx.fillStyle = `rgba(${ink},0.45)`;
          ctx.fillText("tap to see all rings", core.sx, core.sy + 40 * core.s + 31);
        }
      }
      spot(centered ? null : "stardust", centerName, core.sx, core.sy + 40 * core.s + 16);
      if (!centered) {
        ctx.font = "12px sans-serif";
        ctx.fillStyle = `rgba(${ink},${light ? 0.5 : 0.45})`;
        RINGS.forEach((ring, i) => {
          if (i === 0) return;
          const th = (i + 0.5) * TURNS;
          const r = armR(th);
          const p = project(Math.cos(th) * r, Math.sin(th) * r, armZ(th) - 8, w, h);
          const text = RING_LABELS[ring].toUpperCase();
          if (names) {
            ctx.fillText(text, p.sx, p.sy + 16);
            claim(text, p.sx, p.sy + 16);
          }
          spot(ring, text, p.sx, p.sy + 16);
        });
      }

      // Stars, far first. Unlit ones are faint dust in their places.
      const drawn = S.map((s) => ({ s, p: project(s.x, s.y, s.z, w, h) })).sort((a, b) => a.p.depth - b.p.depth);
      hit.current = [];
      for (const { s, p } of drawn) {
        const rgb: string = s.dying > 0 ? blend(RGB[s.e.kind], light ? DYING_LIGHT : DYING_DARK, 0.35 + 0.65 * s.dying) : RGB[s.e.kind];
        hit.current.push({ s, sx: p.sx, sy: p.sy });
        if (!s.lit) {
          ctx.fillStyle = `rgba(${rgb},${light ? 0.28 : 0.18})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 1.6 * Math.max(0.6, p.s), 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        // A dying star flickers slowly.
        const size = starSize(s) * (1 + 0.12 * s.dying * Math.sin(performance.now() / 600 + s.x)) * Math.max(0.5, p.s);
        const halo = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, size * 3);
        halo.addColorStop(0, `rgba(${rgb},${0.55 * s.glow})`);
        halo.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, size * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(${rgb},${0.3 + 0.7 * s.glow})`;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, size, 0, Math.PI * 2);
        ctx.fill();
        // The card you just wrote: a soft ring, so you see where it went.
        if (s.e.id === newest) {
          ctx.strokeStyle = `rgba(${rgb},${0.5 + 0.4 * Math.sin(performance.now() / 250)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, size + 7, 0, Math.PI * 2);
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }

      // Card names: bright ones, or all when there are few. Brightest first;
      // a name that would sit on another tries below its star, else waits
      // for hover.
      const lit = drawn.filter(({ s }) => s.lit);
      nameBoxes.current = [];
      const ranked = lit.filter(({ s }) => s.glow > 0.5 || s.dying > 0 || lit.length <= 14 || s.e.id === newest).sort((a, b) => b.s.glow - a.s.glow);
      for (const { s, p } of ranked) {
        ctx.font = `${s.glow > 0.6 ? "600 " : ""}12px sans-serif`;
        const text = shortTitle(s.e.title);
        const size = starSize(s) * Math.max(0.5, p.s);
        const tw = ctx.measureText(text).width;
        const spot = [p.sy - size - 7, p.sy + size + 15]
          .map((y) => ({ y, box: { x0: p.sx - tw / 2 - 3, y0: y - 12, x1: p.sx + tw / 2 + 3, y1: y + 4 } }))
          .find(({ box }) => !taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0));
        if (!spot) continue;
        taken.push(spot.box);
        nameBoxes.current.push({ e: s.e, ...spot.box });
        ctx.fillStyle = `rgba(${ink},${0.5 + 0.45 * s.glow})`;
        ctx.fillText(text, p.sx, spot.y);
      }
    };

    // Draw only when something changed: the camera, the stars, the size or
    // the theme. A glowing new star or a dying star keeps a slow animation
    // going; otherwise the sky sits still and the phone rests.
    // Fit the lit stars: same turn, zoom and move so they fill the middle.
    const fit = () => {
      const { stars: S, searching } = state.current;
      const w = c.clientWidth;
      const h = c.clientHeight;
      const lit = S.filter((x) => x.lit);
      if (!searching || !lit.length) return { ...cam.current, zoom: START.zoom, px: 0, py: 0 };
      const base = { ...cam.current, zoom: 1, px: 0, py: 0 };
      const pts = lit.map((x) => project(x.x, x.y, x.z, w, h, base));
      const xs = pts.map((p) => p.sx - w / 2);
      const ys = pts.map((p) => p.sy - h * 0.47);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      // Room between the search box and the buttons; never closer than 4x.
      const zoom = Math.min(4, Math.max(1, Math.min((w * 0.6) / Math.max(1, x1 - x0), (h * 0.4) / Math.max(1, y1 - y0))));
      return { ...base, zoom, px: -((x0 + x1) / 2) * zoom, py: h * 0.03 - ((y0 + y1) / 2) * zoom };
    };
    fitRef.current = () => (glide.current = fit());

    let frame = 0;
    let last = "";
    let lastState: unknown = null;
    let n = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      n++;
      // A slow, calm glide toward the target view.
      const g = glide.current;
      if (g) {
        const v = cam.current;
        let done = true;
        for (const k of ["yaw", "pitch", "zoom", "px", "py"] as const) {
          const d = g[k] - v[k];
          if (Math.abs(d) > (k === "px" || k === "py" ? 0.5 : 0.002)) done = false;
          v[k] += d * 0.08;
        }
        if (done) glide.current = null;
      }
      const { yaw, pitch, zoom, px, py } = cam.current;
      const theme = document.documentElement.dataset.theme ?? "";
      const sig = `${yaw}|${pitch}|${zoom}|${px}|${py}|${c.clientWidth}|${c.clientHeight}|${window.devicePixelRatio}|${theme}`;
      const st = state.current;
      const moving = sig !== last || st !== lastState;
      const pulsing = Boolean(st.fresh) && n % 2 === 0;
      const dying = n % 6 === 0 && st.stars.some((x) => x.dying > 0);
      if (!moving && !pulsing && !dying) return;
      last = sig;
      lastState = st;
      draw();
    };
    frame = requestAnimationFrame(tick);
    const onKey = (e: KeyboardEvent) => {
      const v = cam.current;
      glide.current = null;
      if (e.target instanceof HTMLElement && (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable)) return;
      if (e.key === "ArrowLeft") v.yaw -= 0.1;
      if (e.key === "ArrowRight") v.yaw += 0.1;
      if (e.key === "ArrowUp") v.pitch = Math.max(0, v.pitch - 0.08);
      if (e.key === "ArrowDown") v.pitch = Math.min(1.5, v.pitch + 0.08);
      if (e.key === "+" || e.key === "=") zoomBy(v, 1.15);
      if (e.key === "-") zoomBy(v, 1 / 1.15);
    };
    window.addEventListener("keydown", onKey);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const redraw = () => (last = "");
    media.addEventListener("change", redraw);
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      glide.current = null;
      const b = c.getBoundingClientRect();
      zoomBy(cam.current, Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0015)), ev.clientX - b.left - b.width / 2, ev.clientY - b.top - b.height * 0.47);
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      c.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(frame);
      media.removeEventListener("change", redraw);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // The star under a tap: its name, or the nearest lit star within a finger's reach,
  // else the nearest faint one close by.
  const at = (x: number, y: number, reach: number) => {
    // A card's name opens it too.
    const named = nameBoxes.current.find((n) => x >= n.x0 && x <= n.x1 && y >= n.y0 && y <= n.y1);
    if (named) return named.e;
    let best: { e: Entry; d: number } | null = null;
    for (const h of hit.current) {
      const d = Math.hypot(h.sx - x, h.sy - y);
      const r = h.s.lit ? reach : reach / 2;
      if (d <= r && (!best || d < best.d)) best = { e: h.s.e, d };
    }
    return best?.e ?? null;
  };
  const local = (ev: React.PointerEvent) => {
    const b = canvas.current!.getBoundingClientRect();
    return { x: ev.clientX - b.left, y: ev.clientY - b.top };
  };

  return (
    <div className="fixed inset-0">
      <canvas
        ref={canvas}
        className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
        aria-label="Your cards as stars. Gold is only you, purple is shared, blue is public."
        onPointerDown={(ev) => {
          ev.currentTarget.setPointerCapture(ev.pointerId);
          fingers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          glide.current = null;
          drag.current = { x: ev.clientX, y: ev.clientY, moved: fingers.current.size > 1, turn: !(ev.shiftKey || ev.button === 2) };
        }}
        onPointerMove={(ev) => {
          const d = drag.current;
          if (fingers.current.has(ev.pointerId)) fingers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          // Two fingers: pinch to zoom where they are, slide to move, twist to turn.
          if (fingers.current.size === 2) {
            const [a, b] = [...fingers.current.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            const ang = Math.atan2(b.y - a.y, b.x - a.x);
            const box = canvas.current!.getBoundingClientRect();
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            if (pinch.current) zoomBy(cam.current, dist / pinch.current, mx - box.left - box.width / 2, my - box.top - box.height * 0.47);
            if (twist.current !== null) cam.current.yaw += ang - twist.current;
            if (d && pinch.current) {
              cam.current.px += mx - d.x;
              cam.current.py += my - d.y;
            }
            if (d) {
              d.x = mx;
              d.y = my;
              d.moved = true;
            }
            pinch.current = dist;
            twist.current = ang;
            return;
          }
          if (d) {
            const dx = ev.clientX - d.x;
            const dy = ev.clientY - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
            if (!d.moved) return;
            if (d.turn) {
              cam.current.yaw += dx * 0.006;
              cam.current.pitch = Math.min(1.5, Math.max(0, cam.current.pitch + dy * 0.006));
            } else {
              cam.current.px += dx;
              cam.current.py += dy;
            }
            d.x = ev.clientX;
            d.y = ev.clientY;
            setHover(null);
          } else if (ev.pointerType === "mouse") {
            const { x, y } = local(ev);
            const e = at(x, y, 12);
            setHover(e ? { e, x, y } : null);
          }
        }}
        onPointerCancel={(ev) => {
          fingers.current.delete(ev.pointerId);
          pinch.current = 0;
          twist.current = null;
          drag.current = null;
        }}
        onPointerUp={(ev) => {
          fingers.current.delete(ev.pointerId);
          pinch.current = 0;
          twist.current = null;
          if (fingers.current.size > 0) {
            // One finger left: keep moving from where it is.
            const [f] = [...fingers.current.values()];
            if (drag.current) Object.assign(drag.current, { x: f.x, y: f.y });
            return;
          }
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved) {
            const { x, y } = local(ev);
            const e = at(x, y, ev.pointerType === "mouse" ? 14 : 24);
            const ring = ringSpots.current.find((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1);
            if (e) onOpen(e);
            else if (ring) onFocus(ring.ring === focus ? null : ring.ring);
          }
        }}
        onPointerLeave={() => setHover(null)}
        onContextMenu={(ev) => ev.preventDefault()}
      />
      {hover && (
        <div className="pointer-events-none absolute max-w-[16rem] rounded-md bg-black/85 px-3 py-2 text-xs text-white" style={{ left: hover.x + 14, top: hover.y + 10 }}>
          <span className="font-semibold">{hover.e.title}</span>
          {(hover.e.placeArea || hover.e.startsAt) && (
            <span className="block opacity-80">
              {[hover.e.startsAt ? new Date(hover.e.startsAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "", hover.e.placeArea ?? ""].filter(Boolean).join(" · ")}
            </span>
          )}
          <span className="block opacity-70">{hover.e.body.slice(0, 120)}</span>
        </div>
      )}
      {/* Quiet tools in the corner: light or dark, ring names on or off, and back to the start. */}
      <div className="absolute bottom-[9rem] right-3 flex flex-col overflow-hidden rounded-lg border border-[rgb(var(--sky-ink)/0.15)] bg-[var(--sky-glass)] text-[rgb(var(--sky-ink)/0.7)] sm:right-5">
        {onToggleTheme && (
          <button type="button" aria-label={dark ? "Switch to light" : "Switch to dark"} title={dark ? "Switch to light" : "Switch to dark"} onClick={onToggleTheme} className="h-9 w-9 border-b border-[rgb(var(--sky-ink)/0.15)] text-sm hover:bg-[rgb(var(--sky-ink)/0.08)] hover:text-[rgb(var(--sky-ink))]">
            {dark ? "☀" : "☾"}
          </button>
        )}
        {onToggleLabels && (
          <button type="button" aria-label={ringNames ? "Hide ring names" : "Show ring names"} aria-pressed={ringNames} title={ringNames ? "Hide ring names" : "Show ring names"} onClick={onToggleLabels} className={`h-9 w-9 text-xs hover:bg-[rgb(var(--sky-ink)/0.08)] hover:text-[rgb(var(--sky-ink))] ${ringNames ? "" : "line-through opacity-50"}`}>
            Aa
          </button>
        )}
        <button type="button" aria-label="Tilt: flat spiral or standing pyramid" title="Tilt: flat spiral or standing pyramid" onClick={() => {
            const v = glide.current ?? cam.current;
            glide.current = { ...v, pitch: v.pitch > (FLAT + TALL) / 2 ? FLAT : TALL };
          }} className="h-9 w-9 border-t border-[rgb(var(--sky-ink)/0.15)] text-base hover:bg-[rgb(var(--sky-ink)/0.08)] hover:text-[rgb(var(--sky-ink))]">
          ⇕
        </button>
        {[["+", "Zoom in", 1.4], ["−", "Zoom out", 1 / 1.4]].map(([t, label, k]) => (
          <button key={label as string} type="button" aria-label={label as string} title={label as string} onClick={() => {
              glide.current = { ...cam.current };
              zoomBy(glide.current, k as number);
            }} className="h-9 w-9 border-t border-[rgb(var(--sky-ink)/0.15)] text-base hover:bg-[rgb(var(--sky-ink)/0.08)] hover:text-[rgb(var(--sky-ink))]">
            {t}
          </button>
        ))}
        <button type="button" aria-label="Back to the start" title="Back to the start" onClick={() => {
            glide.current = { ...START };
            onFocus(null);
          }} className="h-9 w-9 border-t border-[rgb(var(--sky-ink)/0.15)] text-sm hover:bg-[rgb(var(--sky-ink)/0.08)] hover:text-[rgb(var(--sky-ink))]">
          ⟲
        </button>
      </div>
    </div>
  );
}
