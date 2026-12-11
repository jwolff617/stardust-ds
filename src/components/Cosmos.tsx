"use client";

import { useEffect, useRef, useState } from "react";
import { RINGS, RING_LABELS, type Entry, type Ring } from "@/lib/entries";

// Your entries as stars in a spiral galaxy.
//   Two arms: journals (you) and notes (other), opposite each other.
//   Along each arm, center out: the five rings, Stardust to Home.
//   Height and brightness: time. Soon to archive sits low, big and bright;
//   a life entry floats high and faint.
// Drag to turn, scroll, pinch or +/− to zoom, arrows work too. Click a star to open it.

const STAR = { journal: [246, 197, 107], note: [127, 179, 255] } as const;
const TURNS = 1.6; // radians of arm per ring
const HORIZON_H = 24 * 365 * 10; // a decade, in hours

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

// 0 = archives now, 1 = never.
function timeScale(e: Entry): number {
  if (!e.expiresAt) return 1;
  const h = Math.max(0, (new Date(e.expiresAt).getTime() - Date.now()) / 3_600_000);
  return Math.min(0.95, Math.log1p(h) / Math.log1p(HORIZON_H));
}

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

type Star = { e: Entry; x: number; y: number; z: number; t: number };

// Whole galaxy: each ring has its stretch of the arms. Focused on one
// ring: that ring's stars spread over the whole spiral, and it's the center.
function place(e: Entry, focus: Ring | null): Star {
  const ring = RINGS.indexOf(e.ring);
  const j = hash(e.id);
  const theta = focus ? (0.15 + j * (RINGS.length - 0.3)) * TURNS : (ring + 0.15 + j * 0.7) * TURNS;
  const r = 24 + 34 * theta;
  const arm = e.kind === "journal" ? 0 : Math.PI;
  const spread = (hash(e.id + "s") - 0.5) * 18;
  const t = timeScale(e);
  return {
    e,
    x: Math.cos(theta + arm) * r + spread,
    y: Math.sin(theta + arm) * r + spread,
    z: t * 160 - 20,
    t,
  };
}

export function Cosmos({
  entries,
  onOpen,
  labels: showLabels = true,
  onToggleLabels,
  actions,
}: {
  entries: Entry[];
  onOpen: (e: Entry) => void;
  labels?: boolean;
  onToggleLabels?: () => void;
  actions?: React.ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef({ yaw: 0.6, pitch: 1.0, zoom: 1 });
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const hit = useRef<{ s: Star; sx: number; sy: number; r: number }[]>([]);
  const [hover, setHover] = useState<{ e: Entry; x: number; y: number } | null>(null);
  const stars = useRef<Star[]>([]);
  const dust = useRef<{ x: number; y: number; z: number }[]>([]);
  const draw = useRef<() => void>(() => {});
  const [focus, setFocus] = useState<Ring | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const focusRef = useRef<Ring | null>(null);
  const labels = useRef<{ ring: Ring; sx: number; sy: number }[]>([]);
  const labelsOn = useRef(showLabels);
  useEffect(() => {
    labelsOn.current = showLabels;
  }, [showLabels]);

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
    focusRef.current = focus;
    stars.current = entries.filter((e) => !e.archived && (!focus || e.ring === focus)).map((e) => place(e, focus));
    view.current.zoom = 1;
  }, [entries, focus]);
  const live = entries.filter((e) => !e.archived && (!focus || e.ring === focus)).length;

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;

    const project = (x: number, y: number, z: number, w: number, h: number) => {
      const { yaw, pitch, zoom } = view.current;
      const x1 = x * Math.cos(yaw) - y * Math.sin(yaw);
      const y1 = x * Math.sin(yaw) + y * Math.cos(yaw);
      const y2 = y1 * Math.cos(pitch) - z * Math.sin(pitch);
      const depth = y1 * Math.sin(pitch) + z * Math.cos(pitch);
      const f = 700 / (700 + depth * -1 + 300);
      const s = f * zoom * Math.min(w, h) / 520;
      return { sx: w / 2 + x1 * s, sy: h / 2 + y2 * s, s, depth };
    };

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

      for (const d of dust.current) {
        const p = project(d.x, d.y, d.z, w, h);
        ctx.fillStyle = `rgba(255,255,255,${0.15 + 0.2 * p.s})`;
        ctx.fillRect(p.sx, p.sy, 1, 1);
      }

      // The two arms, faint, with ring names along them.
      for (const arm of [0, Math.PI]) {
        ctx.beginPath();
        for (let th = 0; th <= RINGS.length * TURNS; th += 0.05) {
          const r = 24 + 34 * th;
          const p = project(Math.cos(th + arm) * r, Math.sin(th + arm) * r, 0, w, h);
          if (th === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.strokeStyle = arm === 0 ? "rgba(246,197,107,0.18)" : "rgba(127,179,255,0.18)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.font = "10px sans-serif";
      ctx.textAlign = "center";
      labels.current = [];
      if (!focusRef.current && labelsOn.current) RINGS.forEach((ring, i) => {
        const th = (i + 0.5) * TURNS;
        const r = 24 + 34 * th;
        for (const arm of [0, Math.PI]) {
          const p = project(Math.cos(th + arm) * r, Math.sin(th + arm) * r, -8, w, h);
          ctx.fillStyle = "rgba(255,255,255,0.28)";
          ctx.fillText(RING_LABELS[ring].toUpperCase(), p.sx, p.sy + 14);
          labels.current.push({ ring, sx: p.sx, sy: p.sy + 10 });
        }
      });

      // The center: Stardust.
      const core = project(0, 0, 0, w, h);
      const g = ctx.createRadialGradient(core.sx, core.sy, 0, core.sx, core.sy, 40 * core.s);
      g.addColorStop(0, "rgba(255,255,255,0.9)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(core.sx, core.sy, 40 * core.s, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "600 11px sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.fillText((focusRef.current ? RING_LABELS[focusRef.current] : "Stardust").toUpperCase(), core.sx, core.sy + 40 * core.s + 14);

      // Stars, far first.
      const drawn = stars.current
        .map((s) => ({ s, p: project(s.x, s.y, s.z, w, h) }))
        .sort((a, b) => a.p.depth - b.p.depth);
      hit.current = [];
      for (const { s, p } of drawn) {
        const [r, gg, b] = STAR[s.e.kind];
        const bright = 1 - 0.72 * s.t;
        const size = (2.5 + 6 * (1 - s.t)) * Math.max(0.5, p.s);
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
        // Soon to go: the title shows.
        if (labelsOn.current && (s.t < 0.45 || stars.current.length <= 12)) {
          ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.55 * bright})`;
          ctx.font = `${s.t < 0.45 ? "600 " : ""}11px sans-serif`;
          ctx.fillText(shortTitle(s.e.title), p.sx, p.sy - size - 6);
        }
        hit.current.push({ s, sx: p.sx, sy: p.sy, r: Math.max(8, size * 1.6) });
      }
    };

    let spin = 0;
    const tick = () => {
      if (!drag.current) view.current.yaw += 0.0007;
      draw.current();
      spin = requestAnimationFrame(tick);
    };
    spin = requestAnimationFrame(tick);
    const onKey = (e: KeyboardEvent) => {
      const v = view.current;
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
      zoomBy(view.current, Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0015)));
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
        aria-label="Your entries as stars in a spiral galaxy"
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
            if (pinch.current) zoomBy(view.current, dist / pinch.current);
            pinch.current = dist;
            if (d) d.moved = true;
            return;
          }
          if (d) {
            const dx = ev.clientX - d.x;
            const dy = ev.clientY - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
            view.current.yaw += dx * 0.006;
            view.current.pitch = Math.min(1.5, Math.max(0, view.current.pitch + dy * 0.006));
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
          <span className="block opacity-70">{hover.e.body.slice(0, 120)}</span>
        </div>
      )}
      {actions && <div className="absolute inset-x-0 bottom-9 flex justify-center px-3">{actions}</div>}
      <div className="pointer-events-none absolute bottom-3 left-4 right-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-white/70">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "rgb(246,197,107)" }} /> Journal · you</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "rgb(127,179,255)" }} /> Note · other</span>
        <span>Bright and low: soon to let go · Faint and high: lasting</span>
        <span className="text-white/45">Drag to turn · scroll or pinch to zoom</span>
      </div>
      <div className="absolute inset-x-14 top-9 flex flex-wrap justify-center gap-1.5 text-[11px] sm:top-3">
        {focus ? (
          <button type="button" onClick={() => setFocus(null)} className="rounded-full border border-white/30 bg-black/50 px-3 py-1 text-white hover:bg-white/10">
            × Back to Stardust
          </button>
        ) : (
          RINGS.map((r) => (
            <button key={r} type="button" onClick={() => setFocus(r)} className="rounded-full border border-white/20 bg-black/40 px-3 py-1 text-white/70 hover:border-white/50 hover:text-white">
              {RING_LABELS[r]}
            </button>
          ))
        )}
      </div>
      <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-lg border border-white/20 bg-black/50 text-white">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(view.current, 1.3)} className="h-9 w-9 text-lg hover:bg-white/10">+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(view.current, 1 / 1.3)} className="h-9 w-9 border-t border-white/20 text-lg hover:bg-white/10">−</button>
        <button type="button" aria-label={full ? "Exit full screen" : "Full screen"} onClick={toggleFull} className="h-9 w-9 border-t border-white/20 text-sm hover:bg-white/10">
          {full ? "⤡" : "⤢"}
        </button>
        {onToggleLabels && (
          <button type="button" aria-label={showLabels ? "Hide labels" : "Show labels"} aria-pressed={showLabels} title={showLabels ? "Hide labels" : "Show labels"} onClick={onToggleLabels} className={`h-9 w-9 border-t border-white/20 text-xs hover:bg-white/10 ${showLabels ? "" : "text-white/40 line-through"}`}>
            Aa
          </button>
        )}
        <button type="button" aria-label="Reset view" onClick={() => Object.assign(view.current, { yaw: 0.6, pitch: 1.0, zoom: 1 })} className="h-9 w-9 border-t border-white/20 text-xs hover:bg-white/10">⟲</button>
      </div>
      {live === 0 && (
        <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-sm text-white/60">Write something and it becomes a star.</p>
      )}
    </div>
  );
}
