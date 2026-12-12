"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { KINDS, RINGS, RING_LABELS, type Entry, type Kind, type Ring, type Scored } from "@/lib/entries";
import { KIND_ARM, TURNS, WHATS, WHAT_LABELS, canPick, layout, type CosmosFilters, type Here, type Hits, type Layout, type P3, type Star, type What } from "@/lib/cosmos-layout";
import { KIND_CHOICE, EntryRow, api } from "./shared";

// Your cards as stars, in one galaxy. Three arms (journal, shared, note);
// along each arm, center out, the five rings. A star never moves. Who, What,
// Ring and a search only change which stars light up and how bright (see
// cosmos-layout). Tap an arm in the legend for Who, a ring's name for Ring.
// Drag to turn, scroll, pinch or +/− to zoom, arrows work too. Click a star to open it.

const STAR = { journal: [246, 197, 107], shared: [180, 150, 240], note: [127, 179, 255] } as const;
const ARM_RGB = { journal: "246,197,107", shared: "180,150,240", note: "127,179,255" } as const;
const WHAT_HINT: Record<What, string> = {
  all: "Bright: soon to let go · Faint: lasting",
  thought: "Bright: soon to let go · Faint: lasting",
  person: "Bright: mentioned most · Tap a person to light their cards",
  place: "Bright: close to you, or to the place you tap",
  event: "Bright: soon · Dim: past",
  org: "Bright: mentioned most",
  resource: "Needs shine brighter than haves",
};
const START = { yaw: 0.6, pitch: 1.0 };
const starSize = (s: Star) => (s.big ? 5 : 2.5) + 4 * s.glow;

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
  filters: f,
  onFilters,
  onSeeAll,
  links = [],
}: {
  entries: Entry[];
  onOpen: (e: Entry) => void;
  labels?: boolean;
  onToggleLabels?: () => void;
  actions?: React.ReactNode;
  filters: CosmosFilters;
  onFilters: (f: CosmosFilters) => void;
  onSeeAll?: (q: string) => void;
  links?: { from: string; to: string }[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cam = useRef({ ...START, zoom: 1 });
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const hit = useRef<{ s: Star; sx: number; sy: number; r: number }[]>([]);
  const [hover, setHover] = useState<{ e: Entry; x: number; y: number } | null>(null);
  const dust = useRef<{ x: number; y: number; z: number }[]>([]);
  const draw = useRef<() => void>(() => {});
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const labels = useRef<{ ring: Ring; sx: number; sy: number }[]>([]);
  const state = useRef({ labelsOn: showLabels, f, lay: null as Layout | null, pick: null as string | null });
  // The person or place you tapped (it lights what's tied to it).
  const [pick, setPick] = useState<string | null>(null);
  const [here, setHere] = useState<Here>(null);
  const [locating, setLocating] = useState(false);
  // Search: matching stars light up, best matches brightest.
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; items: Scored[] } | null>(null);
  const words = q.trim();
  const results = words && found?.q === words ? found.items : null;
  const hits: Hits = useMemo(() => (results ? new Map(results.map((r) => [r.id, r.score ?? 1])) : null), [results]);
  useEffect(() => {
    if (!words) return;
    let live = true;
    const t = setTimeout(() => {
      api<Scored[]>(`/api/entries?when=open&q=${encodeURIComponent(words)}`)
        .then((items) => live && setFound({ q: words, items }))
        .catch(() => live && setFound({ q: words, items: [] }));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [words]);

  const lay = useMemo(() => layout(entries, f, links, pick, here, hits), [entries, f, links, pick, here, hits]);
  useEffect(() => {
    state.current.labelsOn = showLabels;
  }, [showLabels]);
  useEffect(() => {
    state.current.f = f;
    state.current.lay = lay;
    state.current.pick = pick;
  }, [f, lay, pick]);

  const set = (patch: Partial<CosmosFilters>) => {
    setPick(null);
    onFilters({ ...f, ...patch });
  };
  const toggleWho = (k: Kind) => set({ who: f.who === k ? null : k });
  const toggleRing = (r: Ring) => set({ ring: f.ring === r ? null : r });
  const clearAll = () => {
    setPick(null);
    setQ("");
    setSearching(false);
    setHere(null);
    onFilters({ who: null, what: "all", ring: null });
  };
  const showing = [f.who && KIND_CHOICE[f.who], f.what !== "all" && WHAT_LABELS[f.what], f.ring && RING_LABELS[f.ring], words && `“${words}”`].filter(Boolean) as string[];

  function nearMe() {
    if (here) return setHere(null);
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
        setLocating(false);
      },
      () => setLocating(false),
      { maximumAge: 300_000, timeout: 10_000 },
    );
  }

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
      const { labelsOn, f: F, lay: L, pick: picking } = state.current;
      if (!L) return;

      for (const d of dust.current) {
        const p = project(d.x, d.y, d.z, w, h);
        ctx.fillStyle = `rgba(255,255,255,${0.15 + 0.2 * p.s})`;
        ctx.fillRect(p.sx, p.sy, 1, 1);
      }

      ctx.textAlign = "center";
      labels.current = [];
      // Three arms, faint: journal, shared, note. Who dims the others.
      KINDS.forEach((k) => {
        const arm = { at: KIND_ARM[k], color: `rgba(${ARM_RGB[k]},${F.who && F.who !== k ? 0.05 : F.who ? 0.4 : 0.16})` };
        ctx.beginPath();
        for (let th = 0; th <= RINGS.length * TURNS; th += 0.05) {
          const r = 24 + 34 * th;
          const p = project(Math.cos(th + arm.at) * r, Math.sin(th + arm.at) * r, 0, w, h);
          if (th === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.strokeStyle = arm.color;
        ctx.lineWidth = 1;
        ctx.stroke();
      });
      // Ring names along the journal arm, center out. Tap one for Ring.
      RINGS.forEach((ring, i) => {
        if (i === 0) return; // the center says Stardust
        const th = (i + 0.5) * TURNS;
        const r = 24 + 34 * th;
        const p = project(Math.cos(th) * r, Math.sin(th) * r, -8, w, h);
        const on = F.ring === ring;
        if (labelsOn || on) {
          ctx.font = on ? "600 11px sans-serif" : "10px sans-serif";
          ctx.fillStyle = on ? "rgba(255,255,255,0.95)" : F.ring ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.28)";
          ctx.fillText(RING_LABELS[ring].toUpperCase(), p.sx, p.sy + 14);
        }
        labels.current.push({ ring, sx: p.sx, sy: p.sy + 10 });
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
      ctx.fillStyle = !F.ring ? "rgba(255,255,255,0.75)" : F.ring === "stardust" ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.3)";
      if (labelsOn || F.ring === "stardust") ctx.fillText("STARDUST", core.sx, core.sy + 40 * core.s + 14);
      labels.current.push({ ring: "stardust", sx: core.sx, sy: core.sy + 40 * core.s + 10 });

      // Lines: the picked person or place to what's tied to it.
      ctx.lineWidth = 1;
      for (const [a, b] of L.lines) {
        const p = P(a, w, h);
        const q = P(b, w, h);
        ctx.strokeStyle = "rgba(255,255,255,0.22)";
        ctx.beginPath();
        ctx.moveTo(p.sx, p.sy);
        ctx.lineTo(q.sx, q.sy);
        ctx.stroke();
      }

      // Stars, far first. Unlit ones are faint dust in their places.
      const drawn = L.stars.map((s) => ({ s, p: P(s, w, h) })).sort((a, b) => a.p.depth - b.p.depth);
      hit.current = [];
      for (const { s, p } of drawn) {
        const [r, gg, b] = s.rgb ?? (s.e.type === "person" ? [235, 235, 245] : STAR[s.e.kind]);
        if (!s.lit) {
          ctx.fillStyle = `rgba(${r},${gg},${b},0.16)`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 1.6 * Math.max(0.6, p.s), 0, Math.PI * 2);
          ctx.fill();
          hit.current.push({ s, sx: p.sx, sy: p.sy, r: 6 });
          continue;
        }
        const size = starSize(s) * Math.max(0.5, p.s);
        const picked = s.e.id === picking;
        const halo = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, size * 3);
        halo.addColorStop(0, `rgba(${r},${gg},${b},${0.55 * s.glow})`);
        halo.addColorStop(1, `rgba(${r},${gg},${b},0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, size * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(${r},${gg},${b},${0.25 + 0.75 * s.glow})`;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, size, 0, Math.PI * 2);
        ctx.fill();
        if (picked) {
          ctx.strokeStyle = "rgba(255,255,255,0.9)";
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, size + 4, 0, Math.PI * 2);
          ctx.stroke();
        }
        hit.current.push({ s, sx: p.sx, sy: p.sy, r: Math.max(8, size * 1.6) });
      }

      // Names of lit stars: big or bright ones, or all when there are few.
      // Most important first; a name that would sit on another is skipped
      // (hover still shows it). Always on; Aa only hides the ring names.
      {
        const lit = drawn.filter(({ s }) => s.lit);
        const taken: { x0: number; y0: number; x1: number; y1: number }[] = [];
        const ranked = lit
          .filter(({ s }) => s.big || s.glow > 0.55 || lit.length <= 12)
          .sort((a, b) => Number(b.s.e.id === picking) - Number(a.s.e.id === picking) || Number(Boolean(b.s.big)) - Number(Boolean(a.s.big)) || b.s.glow - a.s.glow || b.p.depth - a.p.depth);
        for (const { s, p } of ranked) {
          const strong = s.big || s.glow > 0.55;
          ctx.font = `${strong ? "600 " : ""}11px sans-serif`;
          const text = shortTitle(s.label ?? s.e.title, s.label ? 34 : 24);
          const size = starSize(s) * Math.max(0.5, p.s);
          const tw = ctx.measureText(text).width;
          // Above the star, or below it if that spot is taken.
          const spot = [p.sy - size - 6, p.sy + size + 14]
            .map((y) => ({ y, box: { x0: p.sx - tw / 2 - 2, y0: y - 11, x1: p.sx + tw / 2 + 2, y1: y + 3 } }))
            .find(({ box }) => !taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0));
          if (!spot) continue;
          const { y, box } = spot;
          taken.push(box);
          ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.55 * s.glow})`;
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
    <>
    <div ref={box} className={full ? "fixed inset-0 z-50 bg-[#05060a]" : "relative h-[70vh] min-h-[420px] w-full overflow-hidden rounded-xl"}>
      <canvas
        ref={canvas}
        className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
        aria-label={`Your cards as stars${showing.length ? `: ${showing.join(", ")}` : ""}`}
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
            // In People and Places, the first tap on a person or place
            // lights what's tied to it; tapping it again opens it.
            const l = labels.current.find((l) => Math.abs(l.sx - x) < 60 && Math.abs(l.sy - y) < 10);
            if (e && canPick(e) && pick !== e.id) setPick(e.id);
            else if (e) onOpen(e);
            else if (l) toggleRing(l.ring); // a ring's name: show only that ring
            else if (pick) setPick(null);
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
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col gap-1.5 sm:inset-x-4">
        {actions && <div className="pointer-events-auto flex justify-center">{actions}</div>}
        {showing.length > 0 && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 text-[11px] text-white/85">
            <span className="text-white/55">Showing</span>
            <span>{showing.join(" · ")}</span>
            <span className="text-white/45">{lay.lit.length}</span>
            <button type="button" onClick={clearAll} aria-label="Clear filters" className="rounded-full border border-white/30 px-2 text-white/80 hover:text-white">
              ✕
            </button>
          </div>
        )}
        <div className="pointer-events-auto flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-white/70 sm:text-[11px]">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={f.who === k}
              onClick={() => toggleWho(k)}
              title={f.who === k ? "Show everyone's" : `Show only ${KIND_CHOICE[k]}`}
              className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 ${f.who === k ? "border-white/70 text-white" : f.who ? "border-transparent text-white/35" : "border-transparent hover:text-white"}`}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: `rgb(${ARM_RGB[k]})` }} /> {KIND_CHOICE[k]}
            </button>
          ))}
          <select
            aria-label="Ring"
            value={f.ring ?? ""}
            onChange={(e) => set({ ring: (e.target.value || null) as Ring | null })}
            className="rounded-full border border-white/20 bg-black/60 px-2 py-0.5 text-white/80"
          >
            <option value="">All rings</option>
            {RINGS.map((r) => (
              <option key={r} value={r}>
                {RING_LABELS[r]}
              </option>
            ))}
          </select>
          {f.what === "resource" && (
            <>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "rgb(140,220,160)" }} /> Have</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "rgb(240,150,120)" }} /> Need</span>
            </>
          )}
          <span className="hidden text-white/55 sm:inline">{words ? "Bright: best match" : WHAT_HINT[f.what]}</span>
          {f.what === "place" && (
            <button type="button" onClick={nearMe} aria-pressed={Boolean(here)} className={`rounded-full border px-2 py-0.5 ${here ? "border-white bg-white text-black" : "border-white/30 text-white/80 hover:text-white"}`}>
              {locating ? "Finding you…" : here ? "Near me ✕" : "Near me"}
            </button>
          )}
          {pick && (
            <button type="button" onClick={() => setPick(null)} className={`rounded-full border px-2 py-0.5 border-white/30 text-white/80 hover:text-white`}>
              Tap again to open · ✕
            </button>
          )}
          {lay.note && <span className="text-white/55">{lay.note}</span>}
        </div>
      </div>
      <div className="absolute left-2 right-14 top-3 flex flex-col items-center gap-1.5 text-[11px] sm:inset-x-14">
        <div className="flex max-w-full items-center gap-1">
          <div role="tablist" aria-label="What" className="flex min-w-0 gap-0.5 overflow-x-auto rounded-full border border-white/15 bg-black/50 p-0.5 [scrollbar-width:none]">
            {WHATS.map((w) => (
              <button
                key={w}
                type="button"
                role="tab"
                aria-selected={f.what === w}
                onClick={() => set({ what: w })}
                className={`shrink-0 rounded-full px-2.5 py-1 ${f.what === w ? "bg-white text-black" : "text-white/70 hover:text-white"}`}
              >
                {WHAT_LABELS[w]}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Search"
            aria-pressed={searching}
            onClick={() => (searching ? (setSearching(false), setQ("")) : setSearching(true))}
            className={`h-8 w-8 shrink-0 rounded-full border ${searching ? "border-white bg-white text-black" : "border-white/20 bg-black/50 text-white/80 hover:text-white"}`}
          >
            ⌕
          </button>
        </div>
        {searching && (
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (setSearching(false), setQ(""))}
            placeholder="Search your stars"
            className="w-full max-w-xs rounded-full border border-white/30 bg-black/70 px-4 py-1.5 text-sm text-white outline-none placeholder:text-white/40 focus:border-white/70"
          />
        )}
      </div>
      <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-lg border border-white/20 bg-black/50 text-white">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(cam.current, 1.3)} className="h-9 w-9 text-lg hover:bg-white/10">+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(cam.current, 1 / 1.3)} className="h-9 w-9 border-t border-white/20 text-lg hover:bg-white/10">−</button>
        <button type="button" aria-label={full ? "Exit full screen" : "Full screen"} onClick={toggleFull} className="h-9 w-9 border-t border-white/20 text-sm hover:bg-white/10">
          {full ? "⤡" : "⤢"}
        </button>
        {onToggleLabels && (
          <button type="button" aria-label={showLabels ? "Hide ring names" : "Show ring names"} aria-pressed={showLabels} title={showLabels ? "Hide ring names" : "Show ring names"} onClick={onToggleLabels} className={`h-9 w-9 border-t border-white/20 text-xs hover:bg-white/10 ${showLabels ? "" : "text-white/40 line-through"}`}>
            Aa
          </button>
        )}
        <button type="button" aria-label="Reset view" onClick={() => Object.assign(cam.current, START, { zoom: 1 })} className="h-9 w-9 border-t border-white/20 text-xs hover:bg-white/10">⟲</button>
      </div>
      {lay.empty && (
        <p className="absolute inset-x-8 top-1/2 text-center text-sm text-white/60">
          {results?.length && (f.who || f.ring || f.what !== "all") ? (
            <>
              {results.length} {results.length === 1 ? "match is" : "matches are"} outside these filters.{" "}
              <button type="button" onClick={() => onFilters({ who: null, what: "all", ring: null })} className="underline underline-offset-2 hover:text-white">
                Show {results.length === 1 ? "it" : "them"}
              </button>
            </>
          ) : (
            lay.empty
          )}
        </p>
      )}
    </div>
    {results && lay.lit.length > 0 && !full && (
      <div className="mt-3">
        <ul className="flex flex-col">
          {lay.lit.slice(0, 5).map((st) => (
            <EntryRow key={st.e.id} e={st.e} onOpen={() => onOpen(st.e)} />
          ))}
        </ul>
        {onSeeAll && (
          <button type="button" onClick={() => onSeeAll(words)} className="mt-1 px-3 text-xs text-[var(--muted)] underline underline-offset-2 hover:text-[var(--foreground)]">
            See all in Search mine
          </button>
        )}
      </div>
    )}
    </>
  );
}
