"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RINGS, RING_LABELS, type Entry, type Ring } from "@/lib/entries";
import { LAYERS, TURNS, layout, type Layout, type P3, type Star } from "@/lib/cosmos-layout";
import { COSMOS_VIEWS, COSMOS_VIEW_LABELS, type CosmosView } from "@/lib/settings";

// Your cards as stars. Five ways to look, and the five rings in every one:
//   Spiral: two arms (journal, note); along each arm, center out, the rings.
//     Height and brightness are time: soon to archive sits low and bright.
//   Resources: the same spiral with Have and Need as the arms.
//   Places, Time, People: the rings are height. Home & basic needs is the
//     ground, Stardust is the sky. Places sit where they are on the map,
//     events wind out along a calendar spiral, people gather what mentions them.
// Drag to turn, scroll, pinch or +/− to zoom, arrows work too. Click a star to open it.

const STAR = { journal: [246, 197, 107], shared: [180, 150, 240], note: [127, 179, 255] } as const;
const VIEW_HINT: Record<CosmosView, string> = {
  spiral: "Bright and low: soon to let go · Faint and high: lasting",
  places: "Where on the map · Height: Home at the ground, Stardust in the sky",
  time: "One turn a year, today at the top, the future winding out · Height: the rings",
  people: "Each person gathers what mentions them · Height: the rings",
  resources: "Have and Need arms · Rings center out",
};
const START: Record<CosmosView, { yaw: number; pitch: number }> = {
  spiral: { yaw: 0.6, pitch: 1.0 },
  resources: { yaw: 0.6, pitch: 1.0 },
  places: { yaw: 0, pitch: 0.62 },
  time: { yaw: 0, pitch: 0.62 },
  people: { yaw: 0.3, pitch: 0.66 },
};

// Map labels stop at about 24 characters, on a whole word, with "…".
// One very long word is cut mid-word. Hover shows the full title.
function shortTitle(t: string, max = 24): string {
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.5 ? cut.slice(0, space) : t.slice(0, max)).trimEnd() + "…";
}

const zoomBy = (v: { zoom: number }, k: number) => {
  v.zoom = Math.min(6, Math.max(0.3, v.zoom * k));
};

export function Cosmos({
  entries,
  onOpen,
  labels: showLabels = true,
  onToggleLabels,
  actions,
  view: mode = "spiral",
  onView,
  links = [],
}: {
  entries: Entry[];
  onOpen: (e: Entry) => void;
  labels?: boolean;
  onToggleLabels?: () => void;
  actions?: React.ReactNode;
  view?: CosmosView;
  onView?: (v: CosmosView) => void;
  links?: { from: string; to: string }[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cam = useRef({ ...START[mode], zoom: 1 });
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const hit = useRef<{ s: Star; sx: number; sy: number; r: number }[]>([]);
  const [hover, setHover] = useState<{ e: Entry; x: number; y: number } | null>(null);
  const dust = useRef<{ x: number; y: number; z: number }[]>([]);
  const draw = useRef<() => void>(() => {});
  const [focus, setFocus] = useState<Ring | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const labels = useRef<{ ring: Ring; sx: number; sy: number }[]>([]);
  const state = useRef({ labelsOn: showLabels, focus: null as Ring | null, lay: null as Layout | null });

  const lay = useMemo(() => layout(mode, entries, focus, links), [mode, entries, focus, links]);
  useEffect(() => {
    state.current.labelsOn = showLabels;
  }, [showLabels]);
  useEffect(() => {
    state.current.focus = focus;
    state.current.lay = lay;
  }, [focus, lay]);
  // A new view starts from its own best angle.
  useEffect(() => {
    Object.assign(cam.current, START[mode], { zoom: 1 });
  }, [mode, focus]);

  // Full screen: the browser's own full screen where it works, and the
  // whole window everywhere else (iPhone). Esc or the button comes back.
  useEffect(() => {
    const sync = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
    };
    document.addEventListener("fullscreenchange", sync);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  function toggleFull() {
    const next = !full;
    setFull(next);
    if (next) box.current?.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  // Background dust, made once on the client.
  useEffect(() => {
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 20 + Math.random() * 330;
      dust.current.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, z: (Math.random() - 0.5) * 360 });
    }
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;

    const project = (x: number, y: number, z: number, w: number, h: number) => {
      const { yaw, pitch, zoom } = cam.current;
      const x1 = x * Math.cos(yaw) - y * Math.sin(yaw);
      const y1 = x * Math.sin(yaw) + y * Math.cos(yaw);
      const y2 = y1 * Math.cos(pitch) - z * Math.sin(pitch);
      const depth = y1 * Math.sin(pitch) + z * Math.cos(pitch);
      const f = 700 / (700 + depth * -1 + 300);
      const s = (f * zoom * Math.min(w, h)) / 520;
      return { sx: w / 2 + x1 * s, sy: h / 2 + y2 * s, s, depth };
    };
    const P = (p: P3, w: number, h: number) => project(p.x, p.y, p.z, w, h);

    draw.current = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== w * dpr) {
        c.width = w * dpr;
        c.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#05060a";
      ctx.fillRect(0, 0, w, h);
      const { labelsOn, focus: focused, lay: L } = state.current;
      if (!L) return;

      for (const d of dust.current) {
        const p = project(d.x, d.y, d.z, w, h);
        ctx.fillStyle = `rgba(255,255,255,${0.15 + 0.2 * p.s})`;
        ctx.fillRect(p.sx, p.sy, 1, 1);
      }

      ctx.textAlign = "center";
      labels.current = [];
      const g = L.guide;
      if (g.kind === "arms") {
        // Two arms, faint, with ring names along them.
        g.arms.forEach((arm, k) => {
          ctx.beginPath();
          for (let th = 0; th <= RINGS.length * TURNS; th += 0.05) {
            const r = 24 + 34 * th;
            const p = project(Math.cos(th + arm) * r, Math.sin(th + arm) * r, 0, w, h);
            if (th === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
          }
          ctx.strokeStyle = g.colors[k];
          ctx.lineWidth = 1;
          ctx.stroke();
          if (labelsOn && !g.legendOnly) {
            const th = RINGS.length * TURNS + 0.15;
            const r = 24 + 34 * th;
            const p = project(Math.cos(th + arm) * r, Math.sin(th + arm) * r, 0, w, h);
            ctx.font = "600 11px sans-serif";
            ctx.fillStyle = g.colors[k].replace(/[\d.]+\)$/, "0.8)");
            ctx.fillText(g.names[k].toUpperCase(), p.sx, p.sy);
          }
        });
        ctx.font = "10px sans-serif";
        if (g.ringLabels && labelsOn)
          RINGS.forEach((ring, i) => {
            const th = (i + 0.5) * TURNS;
            const r = 24 + 34 * th;
            // Names along one arm; more would crowd the middle.
            for (const arm of g.arms.length > 2 ? g.arms.slice(0, 1) : g.arms) {
              const p = project(Math.cos(th + arm) * r, Math.sin(th + arm) * r, -8, w, h);
              ctx.fillStyle = "rgba(255,255,255,0.28)";
              ctx.fillText(RING_LABELS[ring].toUpperCase(), p.sx, p.sy + 14);
              labels.current.push({ ring, sx: p.sx, sy: p.sy + 10 });
            }
          });
        // The center: Stardust.
        const core = project(0, 0, 0, w, h);
        const glow = ctx.createRadialGradient(core.sx, core.sy, 0, core.sx, core.sy, 40 * core.s);
        glow.addColorStop(0, "rgba(255,255,255,0.9)");
        glow.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(core.sx, core.sy, 40 * core.s, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = "600 11px sans-serif";
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.fillText((focused ? RING_LABELS[focused] : "Stardust").toUpperCase(), core.sx, core.sy + 40 * core.s + 14);
      } else {
        // The five layers: faint rings stacked, Home at the ground, Stardust on top.
        const radius = g.kind === "layers" ? g.radius : 330;
        for (const layer of LAYERS) {
          if (focused && layer.ring !== focused) continue;
          ctx.beginPath();
          for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.08) {
            const p = project(Math.cos(a) * radius, Math.sin(a) * radius, layer.z, w, h);
            if (a === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
          }
          ctx.strokeStyle = layer.ring === "stardust" ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.07)";
          ctx.lineWidth = 1;
          ctx.stroke();
          const p = project(-radius, 0, layer.z, w, h);
          if (labelsOn) {
            ctx.font = "10px sans-serif";
            ctx.textAlign = "right";
            ctx.fillStyle = "rgba(255,255,255,0.32)";
            ctx.fillText(layer.label.toUpperCase(), p.sx - 6, p.sy + 3);
            ctx.textAlign = "center";
          }
          labels.current.push({ ring: layer.ring, sx: p.sx - 60, sy: p.sy });
        }
        if (g.kind === "calendar") {
          ctx.beginPath();
          g.path.forEach((pt, i) => {
            const p = P(pt, w, h);
            if (i === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
          });
          ctx.strokeStyle = "rgba(255,255,255,0.14)";
          ctx.stroke();
          for (const m of g.marks) {
            const p = P(m.p, w, h);
            ctx.fillStyle = m.strong ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.35)";
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, m.strong ? 3 : 1.5, 0, Math.PI * 2);
            ctx.fill();
            if (labelsOn || m.strong) {
              ctx.font = `${m.strong ? "600 " : ""}10px sans-serif`;
              ctx.fillText(m.text, p.sx, p.sy + 13);
            }
          }
        }
      }

      // Lines: pins down to the ground, people to what mentions them.
      ctx.lineWidth = 1;
      for (const [a, b] of L.lines) {
        const p = P(a, w, h);
        const q = P(b, w, h);
        ctx.strokeStyle = "rgba(255,255,255,0.12)";
        ctx.beginPath();
        ctx.moveTo(p.sx, p.sy);
        ctx.lineTo(q.sx, q.sy);
        ctx.stroke();
      }

      // Stars, far first.
      const drawn = L.stars.map((s) => ({ s, p: P(s, w, h) })).sort((a, b) => a.p.depth - b.p.depth);
      hit.current = [];
      for (const { s, p } of drawn) {
        const [r, gg, b] = s.rgb ?? (s.e.type === "person" ? [235, 235, 245] : STAR[s.e.kind]);
        const bright = 1 - 0.72 * s.t;
        const size = (s.big ? 6 : 2.5 + 6 * (1 - s.t)) * Math.max(0.5, p.s);
        const glow = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, size * 3);
        glow.addColorStop(0, `rgba(${r},${gg},${b},${0.55 * bright})`);
        glow.addColorStop(1, `rgba(${r},${gg},${b},0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, size * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(${r},${gg},${b},${bright})`;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, size, 0, Math.PI * 2);
        ctx.fill();
        hit.current.push({ s, sx: p.sx, sy: p.sy, r: Math.max(8, size * 1.6) });
      }

      // Names: big stars, soon-to-go stars, or everything when there are few.
      // Most important first; a name that would sit on another is skipped
      // (hover still shows it).
      if (labelsOn) {
        const taken: { x0: number; y0: number; x1: number; y1: number }[] = [];
        const ranked = drawn
          .filter(({ s }) => s.big || s.t < 0.45 || L.stars.length <= 12)
          .sort((a, b) => Number(Boolean(b.s.big)) - Number(Boolean(a.s.big)) || a.s.t - b.s.t || b.p.depth - a.p.depth);
        for (const { s, p } of ranked) {
          const strong = s.big || s.t < 0.45;
          ctx.font = `${strong ? "600 " : ""}11px sans-serif`;
          const text = shortTitle(s.label ?? s.e.title, s.label ? 34 : 24);
          const size = (s.big ? 6 : 2.5 + 6 * (1 - s.t)) * Math.max(0.5, p.s);
          const tw = ctx.measureText(text).width;
          const y = p.sy - size - 6;
          const box = { x0: p.sx - tw / 2 - 2, y0: y - 11, x1: p.sx + tw / 2 + 2, y1: y + 3 };
          if (taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0)) continue;
          taken.push(box);
          ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.55 * (1 - 0.72 * s.t)})`;
          ctx.fillText(text, p.sx, y);
        }
      }
    };

    let spin = 0;
    const tick = () => {
      if (!drag.current) cam.current.yaw += 0.0007;
      draw.current();
      spin = requestAnimationFrame(tick);
    };
    spin = requestAnimationFrame(tick);
    const onKey = (e: KeyboardEvent) => {
      const v = cam.current;
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === "ArrowLeft") v.yaw -= 0.1;
      if (e.key === "ArrowRight") v.yaw += 0.1;
      if (e.key === "ArrowUp") v.pitch = Math.max(0, v.pitch - 0.08);
      if (e.key === "ArrowDown") v.pitch = Math.min(1.5, v.pitch + 0.08);
      if (e.key === "+" || e.key === "=") zoomBy(v, 1.15);
      if (e.key === "-") zoomBy(v, 1 / 1.15);
    };
    window.addEventListener("keydown", onKey);
    // Scroll or pinch over the galaxy zooms it, and the page stays put.
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      zoomBy(cam.current, Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0015)));
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      c.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(spin);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const at = (x: number, y: number) => {
    const found = [...hit.current].reverse().find((h) => (h.sx - x) ** 2 + (h.sy - y) ** 2 <= h.r ** 2);
    return found?.s.e ?? null;
  };
  const local = (ev: React.PointerEvent) => {
    const b = canvas.current!.getBoundingClientRect();
    return { x: ev.clientX - b.left, y: ev.clientY - b.top };
  };

  return (
    <div ref={box} className={full ? "fixed inset-0 z-50 bg-[#05060a]" : "relative h-[70vh] min-h-[420px] w-full overflow-hidden rounded-xl"}>
      <canvas
        ref={canvas}
        className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
        aria-label={`Your cards as stars: ${COSMOS_VIEW_LABELS[mode]} view`}
        onPointerDown={(ev) => {
          ev.currentTarget.setPointerCapture(ev.pointerId);
          fingers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          drag.current = { x: ev.clientX, y: ev.clientY, moved: fingers.current.size > 1 };
        }}
        onPointerMove={(ev) => {
          const d = drag.current;
          // Two fingers: pinch to zoom.
          if (fingers.current.has(ev.pointerId)) fingers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          if (fingers.current.size === 2) {
            const [a, b] = [...fingers.current.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinch.current) zoomBy(cam.current, dist / pinch.current);
            pinch.current = dist;
            if (d) d.moved = true;
            return;
          }
          if (d) {
            const dx = ev.clientX - d.x;
            const dy = ev.clientY - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
            cam.current.yaw += dx * 0.006;
            cam.current.pitch = Math.min(1.5, Math.max(0, cam.current.pitch + dy * 0.006));
            d.x = ev.clientX;
            d.y = ev.clientY;
            setHover(null);
          } else {
            const { x, y } = local(ev);
            const e = at(x, y);
            setHover(e ? { e, x, y } : null);
          }
        }}
        onPointerCancel={(ev) => {
          fingers.current.delete(ev.pointerId);
          pinch.current = 0;
          drag.current = null;
        }}
        onPointerUp={(ev) => {
          fingers.current.delete(ev.pointerId);
          pinch.current = 0;
          if (fingers.current.size > 0) return;
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved) {
            const { x, y } = local(ev);
            const e = at(x, y);
            if (e) onOpen(e);
            else {
              // A ring's name: make it the center.
              const l = labels.current.find((l) => Math.abs(l.sx - x) < 60 && Math.abs(l.sy - y) < 10);
              if (l) setFocus(l.ring);
            }
          }
        }}
      />
      {hover && (
        <div className="pointer-events-none absolute max-w-[16rem] rounded-md bg-black/80 px-3 py-2 text-xs text-white" style={{ left: hover.x + 14, top: hover.y + 10 }}>
          <span className="font-semibold">{hover.e.title}</span>
          {(hover.e.placeArea || hover.e.startsAt) && (
            <span className="block opacity-80">
              {[hover.e.startsAt ? new Date(hover.e.startsAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "", hover.e.placeArea ?? ""].filter(Boolean).join(" · ")}
            </span>
          )}
          <span className="block opacity-70">{hover.e.body.slice(0, 120)}</span>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-4 bottom-3 flex flex-col gap-2">
      {actions && <div className="pointer-events-auto flex justify-center">{actions}</div>}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-white/70 sm:gap-x-4 sm:text-[11px]">
        {mode === "resources" ? (
          <>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "rgb(140,220,160)" }} /> Have arm</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "rgb(240,150,120)" }} /> Need arm</span>
          </>
        ) : (
          <>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "rgb(246,197,107)" }} /> Journal · you</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "rgb(180,150,240)" }} /> Shared · us</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "rgb(127,179,255)" }} /> Note · other</span>
            {mode === "people" && <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-white" /> Person</span>}
          </>
        )}
        <span className="hidden sm:inline">{VIEW_HINT[mode]}</span>
        {lay.note && <span className="text-white/55">{lay.note}</span>}
        <span className="hidden text-white/45 sm:inline">Drag to turn · scroll or pinch to zoom</span>
      </div>
      </div>
      <div className="absolute left-2 right-14 top-3 flex flex-col items-center gap-1.5 text-[11px] sm:inset-x-14">
        {onView && (
          <div role="tablist" aria-label="Cosmos view" className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-white/15 bg-black/50 p-0.5 [scrollbar-width:none]">
            {COSMOS_VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={mode === v}
                onClick={() => onView(v)}
                className={`shrink-0 rounded-full px-2.5 py-1 sm:px-3 ${mode === v ? "bg-white text-black" : "text-white/70 hover:text-white"}`}
              >
                {COSMOS_VIEW_LABELS[v]}
              </button>
            ))}
          </div>
        )}
        <select
          aria-label="Ring"
          value={focus ?? ""}
          onChange={(e) => setFocus((e.target.value || null) as Ring | null)}
          className="rounded-full border border-white/20 bg-black/60 px-3 py-1 text-white/80 sm:hidden"
        >
          <option value="">All rings</option>
          {RINGS.map((r) => (
            <option key={r} value={r}>
              {RING_LABELS[r]}
            </option>
          ))}
        </select>
        <div className="hidden flex-wrap justify-center gap-1.5 sm:flex">
          {focus ? (
            <button type="button" onClick={() => setFocus(null)} className="rounded-full border border-white/30 bg-black/50 px-3 py-1 text-white hover:bg-white/10">
              × All rings ({RING_LABELS[focus]})
            </button>
          ) : (
            RINGS.map((r) => (
              <button key={r} type="button" onClick={() => setFocus(r)} className="rounded-full border border-white/20 bg-black/40 px-3 py-1 text-white/70 hover:border-white/50 hover:text-white">
                {RING_LABELS[r]}
              </button>
            ))
          )}
        </div>
      </div>
      <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-lg border border-white/20 bg-black/50 text-white">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(cam.current, 1.3)} className="h-9 w-9 text-lg hover:bg-white/10">+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(cam.current, 1 / 1.3)} className="h-9 w-9 border-t border-white/20 text-lg hover:bg-white/10">−</button>
        <button type="button" aria-label={full ? "Exit full screen" : "Full screen"} onClick={toggleFull} className="h-9 w-9 border-t border-white/20 text-sm hover:bg-white/10">
          {full ? "⤡" : "⤢"}
        </button>
        {onToggleLabels && (
          <button type="button" aria-label={showLabels ? "Hide labels" : "Show labels"} aria-pressed={showLabels} title={showLabels ? "Hide labels" : "Show labels"} onClick={onToggleLabels} className={`h-9 w-9 border-t border-white/20 text-xs hover:bg-white/10 ${showLabels ? "" : "text-white/40 line-through"}`}>
            Aa
          </button>
        )}
        <button type="button" aria-label="Reset view" onClick={() => Object.assign(cam.current, START[mode], { zoom: 1 })} className="h-9 w-9 border-t border-white/20 text-xs hover:bg-white/10">⟲</button>
      </div>
      {lay.empty && <p className="pointer-events-none absolute inset-x-8 top-1/2 text-center text-sm text-white/60">{lay.empty}</p>}
    </div>
  );
}
