"use client";

import type { Entry, Kind, Ring } from "@/lib/entries";
import { RING_LABELS, RINGS } from "@/lib/entries";
import { TIME_FRAMES, TIME_FRAME_LABELS, type TimeFrame } from "@/lib/time-frames";

// Three colors: journal (you, private), shared (us), note (other, public).
export const KIND_COLOR: Record<Kind, string> = { journal: "#b7791f", shared: "#7c5cc4", note: "#2b6cb0" };
export const KIND_LABEL: Record<Kind, string> = { journal: "Journal", shared: "Shared card", note: "Note" };
export const KIND_WHO: Record<Kind, string> = { journal: "Private · only you", shared: "Shared · you and who you invite", note: "Public · anyone" };
export const KIND_CHOICE: Record<Kind, string> = { journal: "Only me", shared: "Shared", note: "Public" };

export async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", "x-time-zone": Intl.DateTimeFormat().resolvedOptions().timeZone, ...(init.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? "Something went wrong.");
  return data as T;
}

// "Archives in 3 days", "Never archives", "Archived".
export function timeLeft(e: Pick<Entry, "expiresAt" | "archived">): string {
  if (e.archived) return "Archived";
  if (!e.expiresAt) return "Never archives";
  const ms = new Date(e.expiresAt).getTime() - Date.now();
  const h = ms / 3_600_000;
  if (h < 1) return "Archives within the hour";
  if (h < 24) return `Archives in ${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"}`;
  const d = h / 24;
  if (d < 60) return `Archives in ${Math.round(d)} day${Math.round(d) === 1 ? "" : "s"}`;
  const mo = d / 30.4;
  if (mo < 24) return `Archives in ${Math.round(mo)} months`;
  return `Archives in ${Math.round(mo / 12)} years`;
}

// "Sat, Dec 14, 7:00 PM" in the reader's own time.
export function when(iso: string, withTime = true): string {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) });
}

// One short line that says what a card is: "Event · Sat, Dec 14, 7:00 PM".
export function cardLine(e: Entry): string {
  switch (e.type) {
    case "place":
      return ["Place", e.placeArea, e.placeAddress].filter(Boolean).join(" · ");
    case "event": {
      if (!e.startsAt) return "Event";
      const over = new Date(e.endsAt ?? e.startsAt).getTime() < Date.now();
      return `Event · ${when(e.startsAt)}${e.placeArea ? ` · ${e.placeArea}` : ""}${over ? " · over" : ""}`;
    }
    case "resource":
      return `Resource · ${e.haveNeed === "need" ? "Needs" : "Has"}`;
    case "org":
      return e.link ? `Org · ${new URL(e.link).hostname.replace(/^www\./, "")}` : "Org";
    case "person":
      return "Person";
    default:
      return "";
  }
}

export function Dot({ kind, size = 8 }: { kind: Kind; size?: number }) {
  return <span aria-hidden className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: KIND_COLOR[kind] }} />;
}

export function Pills<T extends string>({ options, labels, value, onChange, label, colors }: { options: readonly T[]; labels: Record<T, string>; value: T; onChange: (v: T) => void; label: string; colors?: Partial<Record<T, string>> }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={`rounded-full border px-3 py-1 text-xs tracking-wide transition ${
            value === o ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]" : "border-[var(--line)] text-[var(--muted)] hover:border-[var(--foreground)] hover:text-[var(--foreground)]"
          }`}
        >
          {colors?.[o] && <span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: colors[o] }} />}
          {labels[o]}
        </button>
      ))}
    </div>
  );
}

export const RingPills = (p: { value: Ring; onChange: (r: Ring) => void }) => <Pills options={RINGS} labels={RING_LABELS} label="Ring" {...p} />;
export const FramePills = (p: { value: TimeFrame; onChange: (t: TimeFrame) => void }) => <Pills options={TIME_FRAMES} labels={TIME_FRAME_LABELS} label="Time frame" {...p} />;

// A panel that fills the main area, with an X back home.
export function Panel({ title, onClose, children, accent }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; accent?: string }) {
  return (
    <section className="flex min-h-[60vh] flex-col rounded-xl border border-[var(--line)]" style={accent ? { borderTop: `3px solid ${accent}` } : undefined}>
      <header className="flex items-center gap-3 border-b border-[var(--line)] px-5 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-[0.2em]">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="ml-auto px-2 text-xl leading-none text-[var(--muted)] hover:text-[var(--foreground)]">
          ×
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col p-5">{children}</div>
    </section>
  );
}

export function EntryRow({ e, onOpen, showAuthor, km }: { e: Entry; onOpen: () => void; showAuthor?: boolean; km?: number | null }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={`flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-[var(--soft)] ${e.archived ? "opacity-50" : ""}`}>
        <span className="mt-1.5">
          <Dot kind={e.kind} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{e.title}</span>
          {e.type !== "thought" && <span className="block truncate text-xs text-[var(--muted)]">{cardLine(e)}</span>}
          <span className="block truncate text-sm text-[var(--muted)]">{e.body.split("\n")[0] || " "}</span>
        </span>
        <span className="shrink-0 text-right text-[11px] uppercase tracking-wider text-[var(--muted)]">
          {showAuthor || (e.mine === false && e.kind === "shared") ? e.author?.name : RING_LABELS[e.ring].split(" ")[0]}
          <br />
          {km != null ? `${km < 1 ? "<1" : Math.round(km)} km` : e.archived ? "archived" : e.timeFrame}
        </span>
      </button>
    </li>
  );
}
