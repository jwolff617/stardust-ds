"use client";

import { useEffect, useState } from "react";
import { HAVE_NEED, type CardType, type HaveNeed } from "@/lib/cards";
import type { Entry, Kind } from "@/lib/entries";
import { Pills, api } from "./shared";

// The one small field each type adds. Thought and person add nothing.

export type Fields = {
  placeArea: string;
  placeAddress: string;
  lat: number | null;
  lng: number | null;
  startsAt: string; // datetime-local text
  endsAt: string;
  link: string;
  haveNeed: HaveNeed;
};

// ISO time to the "2026-12-11T18:30" a datetime-local box wants, in local time.
export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export function fieldsOf(e?: Entry): Fields {
  return {
    placeArea: e?.placeArea ?? "",
    placeAddress: e?.placeAddress ?? "",
    lat: e?.lat ?? null,
    lng: e?.lng ?? null,
    startsAt: toLocalInput(e?.startsAt ?? null),
    endsAt: toLocalInput(e?.endsAt ?? null),
    link: e?.link ?? "",
    haveNeed: e?.haveNeed ?? "have",
  };
}

// What goes to the server for this type.
export function payloadOf(type: CardType, f: Fields) {
  return {
    type,
    placeArea: f.placeArea,
    placeAddress: f.placeAddress,
    lat: f.lat,
    lng: f.lng,
    startsAt: fromLocalInput(f.startsAt),
    endsAt: fromLocalInput(f.endsAt),
    link: f.link,
    haveNeed: f.haveNeed,
  };
}

// Same card on the server and in the box? Compares only what this type keeps.
export function sameFields(type: CardType, f: Fields, e: Entry): boolean {
  const g = fieldsOf(e);
  if (type === "place") return f.placeArea.trim() === g.placeArea && f.placeAddress.trim() === g.placeAddress && f.lat === g.lat && f.lng === g.lng;
  if (type === "event") return f.startsAt === g.startsAt && f.endsAt === g.endsAt && f.placeArea.trim() === g.placeArea;
  if (type === "org") return f.link.trim() === g.link || (!f.link.trim() && !g.link);
  if (type === "resource") return f.haveNeed === g.haveNeed && (f.link.trim() === g.link || (!f.link.trim() && !g.link));
  return true;
}

type Spot = { lat: number; lng: number; area: string; address: string; label: string };

const box = "w-full border-b border-[var(--line)] bg-transparent py-1.5 outline-none focus:border-[var(--foreground)]";
const small = "text-[11px] uppercase tracking-wider text-[var(--muted)]";
const btn = "rounded-full border border-[var(--line)] px-3 py-1 text-xs text-[var(--muted)] hover:border-[var(--foreground)] hover:text-[var(--foreground)] disabled:opacity-40";

export function CardFieldsEditor({ type, kind, f, set }: { type: CardType; kind: Kind; f: Fields; set: (patch: Partial<Fields>) => void }) {
  if (type === "place") return <PlaceFields kind={kind} f={f} set={set} />;
  if (type === "event") {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={small}>Starts</span>
          <input type="datetime-local" value={f.startsAt} onChange={(e) => set({ startsAt: e.target.value })} className={box} />
        </label>
        <label className="block">
          <span className={small}>Ends (optional)</span>
          <input type="datetime-local" value={f.endsAt} min={f.startsAt || undefined} onChange={(e) => set({ endsAt: e.target.value })} className={box} />
        </label>
        <label className="block sm:col-span-2">
          <span className={small}>Where (optional)</span>
          <input value={f.placeArea} onChange={(e) => set({ placeArea: e.target.value })} placeholder="Neighborhood, city" maxLength={120} className={box} />
        </label>
        <p className="text-xs text-[var(--muted)] sm:col-span-2">It won&apos;t archive before it&apos;s over.</p>
      </div>
    );
  }
  if (type === "org") {
    return (
      <label className="block">
        <span className={small}>Website (optional)</span>
        <input value={f.link} onChange={(e) => set({ link: e.target.value })} placeholder="example.org" inputMode="url" className={box} />
      </label>
    );
  }
  if (type === "resource") {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Pills options={HAVE_NEED} labels={{ have: "I have it", need: "I need it" }} value={f.haveNeed} onChange={(haveNeed) => set({ haveNeed })} label="Have or need" />
        </div>
        <label className="block">
          <span className={small}>Link (optional)</span>
          <input value={f.link} onChange={(e) => set({ link: e.target.value })} placeholder="A page with more" inputMode="url" className={box} />
        </label>
      </div>
    );
  }
  return null;
}

function PlaceFields({ kind, f, set }: { kind: Kind; f: Fields; set: (patch: Partial<Fields>) => void }) {
  const [areas, setAreas] = useState<string[]>([]);
  const [spots, setSpots] = useState<Spot[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [exact, setExact] = useState(Boolean(f.placeAddress));

  // Your earlier places, as suggestions.
  useEffect(() => {
    api<Entry[]>("/api/entries?type=place&when=all")
      .then((list) => setAreas([...new Set(list.map((e) => e.placeArea).filter((a): a is string => Boolean(a)))].slice(0, 30)))
      .catch(() => {});
  }, []);

  function pick(s: Spot) {
    set({ lat: s.lat, lng: s.lng, placeArea: f.placeArea.trim() || s.area, ...(exact && !f.placeAddress.trim() && s.address ? { placeAddress: s.address } : {}) });
    setSpots(null);
    setMsg(`Pinned: ${s.label.split(",").slice(0, 3).join(",")}`);
  }

  async function find() {
    const q = (exact && f.placeAddress.trim()) || f.placeArea.trim();
    if (!q) return setMsg("Type a neighborhood and city first.");
    setBusy(true);
    setMsg("");
    try {
      const r = await api<Spot[]>(`/api/geocode?q=${encodeURIComponent(q)}`);
      if (r.length === 0) setMsg("Couldn't find that. Try adding the city.");
      else if (r.length === 1) pick(r[0]);
      else setSpots(r);
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function here() {
    if (!navigator.geolocation) return setMsg("This browser can't tell where you are.");
    setBusy(true);
    setMsg("");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const [s] = await api<Spot[]>(`/api/geocode?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`);
          set({ lat: pos.coords.latitude, lng: pos.coords.longitude, placeArea: f.placeArea.trim() || s?.area || "" });
          setMsg(s?.area ? `Pinned where you are: ${s.area}` : "Pinned where you are.");
        } catch {
          set({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setMsg("Pinned where you are.");
        } finally {
          setBusy(false);
        }
      },
      () => {
        setBusy(false);
        setMsg("Location is off for this site.");
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="block">
        <span className={small}>Neighborhood, city</span>
        <input value={f.placeArea} onChange={(e) => set({ placeArea: e.target.value })} placeholder="Capitol Hill, Seattle" list="your-places" maxLength={120} className={box} />
        <datalist id="your-places">
          {areas.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
      </label>
      {exact ? (
        <label className="block">
          <span className={small}>Exact address</span>
          <input value={f.placeAddress} onChange={(e) => set({ placeAddress: e.target.value })} placeholder="1234 Pine St" maxLength={200} className={box} />
        </label>
      ) : (
        <button type="button" onClick={() => setExact(true)} className="self-start text-xs text-[var(--muted)] underline underline-offset-2 hover:text-[var(--foreground)]">
          Add an exact address
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={find} disabled={busy} className={btn}>
          {busy ? "Looking..." : "Find on map"}
        </button>
        <button type="button" onClick={here} disabled={busy} className={btn}>
          Use where I am
        </button>
        {f.lat !== null && (
          <button type="button" onClick={() => (set({ lat: null, lng: null }), setMsg("Pin removed."))} className={btn}>
            Remove pin
          </button>
        )}
        <span className="text-xs text-[var(--muted)]">{msg || (f.lat !== null ? "Pinned. It shows in Places." : "No pin yet. A pin puts it in Places.")}</span>
      </div>
      {spots && (
        <ul className="rounded-lg border border-[var(--line)] text-sm">
          {spots.map((s) => (
            <li key={`${s.lat},${s.lng}`}>
              <button type="button" onClick={() => pick(s)} className="w-full px-3 py-2 text-left hover:bg-[var(--soft)]">
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {kind === "note" && (
        <p className="text-xs text-[var(--muted)]">Public: the pin is rounded to the neighborhood. Never post a home address.</p>
      )}
    </div>
  );
}
