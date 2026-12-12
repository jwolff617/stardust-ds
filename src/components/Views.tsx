"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_FRAME, KINDS, RINGS, RING_LABELS, type Connections, type Entry, type Kind, type MyProfile, type Person, type Ring, type Scored } from "@/lib/entries";
import type { TimeFrame } from "@/lib/time-frames";
import { CARD_TYPES, TYPE_HINTS, TYPE_LABELS, WHENS, WHEN_LABELS, type CardType, type When } from "@/lib/cards";
import { LinkLists, MentionTextarea } from "./Mentions";
import { CardFieldsEditor, fieldsOf, payloadOf, sameFields, type Fields } from "./CardFields";
import { HOMES, HOME_LABELS, THEMES, THEME_LABELS, useSettings } from "@/lib/settings";
import { Dot, EntryRow, FramePills, KIND_CHOICE, KIND_COLOR, KIND_LABEL, KIND_WHO, Panel, Pills, RingPills, api, timeLeft, when } from "./shared";
import { SharedPanel } from "./SharedPanel";
import { WHAT_LABELS } from "@/lib/cosmos-layout";

export type Go = {
  home: () => void;
  edit: (kind: Kind, entry?: Entry) => void;
  read: (entry: Entry) => void;
  person: (id: string) => void;
  open: (entry: Entry) => void;
};

// ---- Write or edit one entry ----

export function Editor({ kind: startKind, entry, go, onSaved, flash, startType }: { kind: Kind; entry?: Entry; go: Go; onSaved: (e: Entry) => void; flash: (t: string) => void; startType?: CardType }) {
  const [kind, setKind] = useState<Kind>(entry?.kind ?? (startType === "person" ? "journal" : startKind));
  const [type, setTypeRaw] = useState<CardType>(entry?.type ?? startType ?? "thought");
  const [fields, setFieldsState] = useState<Fields>(() => fieldsOf(entry));
  const setFields = useCallback((patch: Partial<Fields>) => setFieldsState((f) => ({ ...f, ...patch })), []);
  // A person card is never public: picking Person makes it a journal.
  const setType = (t: CardType) => {
    setTypeRaw(t);
    if (t === "person" && kind === "note") {
      setKind("journal");
      flash("A person card stays private, so this is a journal now.");
    }
  };
  const [title, setTitle] = useState(entry?.title ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  const [ring, setRing] = useState<Ring>(entry?.ring ?? "stardust");
  const [frame, setFrame] = useState<TimeFrame>(entry?.timeFrame ?? DEFAULT_FRAME[startKind]);
  const [saved, setSaved] = useState<Entry | undefined>(entry);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const titleRef = useRef<HTMLInputElement>(null);

  const dirty = !saved
    ? Boolean(title.trim() || body.trim())
    : title !== saved.title || body !== saved.body || ring !== saved.ring || frame !== saved.timeFrame || kind !== saved.kind || type !== saved.type || !sameFields(type, fields, saved);

  useEffect(() => {
    if (!entry) titleRef.current?.focus();
  }, [entry]);

  const save = useCallback(async (): Promise<boolean> => {
    if (!title.trim()) {
      setError("Give it a title.");
      titleRef.current?.focus();
      return false;
    }
    setBusy(true);
    setError("");
    try {
      const e = saved
        ? await api<Entry>(`/api/entries/${saved.id}`, { method: "PATCH", body: JSON.stringify({ title, body, ring, timeFrame: frame, kind, ...payloadOf(type, fields) }) })
        : await api<Entry>("/api/entries", { method: "POST", body: JSON.stringify({ kind, title, body, ring, timeFrame: frame, ...payloadOf(type, fields) }) });
      setSaved(e);
      setTitle(e.title);
      setFieldsState(fieldsOf(e));
      onSaved(e);
      flash("Saved.");
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [saved, title, body, ring, frame, kind, type, fields, onSaved, flash]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty) save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, save]);

  // Closing keeps your words: it saves first.
  async function close() {
    if (dirty && title.trim()) {
      if (!(await save())) return;
    }
    go.home();
  }

  async function setArchived(archived: boolean) {
    if (!saved) return;
    try {
      const e = await api<Entry>(`/api/entries/${saved.id}`, { method: "PATCH", body: JSON.stringify({ archived }) });
      setSaved(e);
      onSaved(e);
      flash(archived ? "Archived. Out of mind." : "Back. The clock starts again.");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove() {
    if (!saved) return;
    try {
      await api(`/api/entries/${saved.id}`, { method: "DELETE" });
      flash("Deleted.");
      go.home();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Panel
      accent={KIND_COLOR[kind]}
      onClose={close}
      title={
        <span className="flex items-center gap-2">
          <Dot kind={kind} /> {saved ? KIND_LABEL[kind] : `New ${KIND_LABEL[kind].toLowerCase()}`}
          <span className="font-normal normal-case tracking-normal text-[var(--muted)]">· {KIND_WHO[kind]}</span>
        </span>
      }
    >
      <input
        ref={titleRef}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={type === "person" ? "Their name" : type === "place" ? "The place's name" : type === "event" ? "What's happening" : type === "org" ? "The group's name" : type === "resource" ? (fields.haveNeed === "need" ? "What you need" : "What you have") : "Title"}
        maxLength={120}
        className="w-full border-b border-[var(--line)] pb-2 text-2xl font-semibold outline-none placeholder:text-[var(--line)]"
      />
      <div className="mt-3 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="What it is">
        {CARD_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={type === t}
            onClick={() => setType(t)}
            className={`rounded-full px-2.5 py-0.5 text-xs transition ${type === t ? "bg-[var(--foreground)] text-[var(--background)]" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}
          >
            {TYPE_LABELS[t]}
          </button>
        ))}
        {type !== "thought" && <span className="ml-1 text-xs text-[var(--muted)]">{TYPE_HINTS[type]}</span>}
      </div>
      {type !== "thought" && type !== "person" && (
        <div className="mt-3">
          <CardFieldsEditor type={type} kind={kind} f={fields} set={setFields} />
        </div>
      )}
      <MentionTextarea
        enabled
        value={body}
        onChange={setBody}
        placeholder={kind === "journal" ? "What's on your mind? Type @ to mention someone or somewhere." : kind === "shared" ? "What's this for? The people you invite will see it." : "What do you want to share?"}
        className="mt-4 min-h-[12rem] w-full flex-1 resize-y bg-transparent text-base leading-relaxed outline-none placeholder:text-[var(--muted)]"
      />
      <div className="mt-4 flex flex-col gap-3 border-t border-[var(--line)] pt-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="w-12 text-[11px] uppercase tracking-wider text-[var(--muted)]">Who</span>
          <Pills options={type === "person" ? KINDS.filter((k) => k !== "note") : KINDS} labels={KIND_CHOICE} value={kind} onChange={setKind} label="Who sees it" />
          {type === "person" && <span className="text-xs text-[var(--muted)]">A person card is never public.</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="w-12 text-[11px] uppercase tracking-wider text-[var(--muted)]">Ring</span>
          <RingPills value={ring} onChange={setRing} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="w-12 text-[11px] uppercase tracking-wider text-[var(--muted)]">Lasts</span>
          <FramePills value={frame} onChange={setFrame} />
          {saved && <span className="text-xs text-[var(--muted)]">{timeLeft(saved)}</span>}
        </div>
      </div>
      {saved && <LinkLists entry={saved} onOpen={go.open} version={saved.updatedAt} />}
      {saved && saved.kind === "shared" && kind === "shared" && <SharedPanel entry={saved} flash={flash} />}
      {kind === "shared" && (!saved || saved.kind !== "shared") && <p className="mt-3 text-xs text-[var(--muted)]">Save, then invite people you&apos;ve matched with. They can read it and reply.</p>}
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <button
          type="button"
          onClick={save}
          disabled={busy || !dirty}
          className="rounded-full px-5 py-2 font-medium text-white disabled:opacity-40"
          style={{ background: KIND_COLOR[kind] }}
        >
          {busy ? "Saving..." : saved && !dirty ? "Saved" : "Save"}
        </button>
        {saved && (
          <>
            <button type="button" onClick={() => setArchived(!saved.archived)} className="rounded-full border border-[var(--line)] px-4 py-2 text-[var(--muted)] hover:text-[var(--foreground)]">
              {saved.archived ? "Restore" : "Archive"}
            </button>
            {confirmDelete ? (
              <span className="flex items-center gap-2">
                Delete for good?
                <button type="button" onClick={remove} className="rounded-full bg-red-600 px-4 py-2 text-white">
                  Delete
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="text-[var(--muted)]">
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="ml-auto text-[var(--muted)] hover:text-red-600">
                Delete
              </button>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

// ---- A card's own facts: when, where, have or need, a link ----

export function CardFacts({ e }: { e: Entry }) {
  const rows: [string, React.ReactNode][] = [];
  if (e.type === "event" && e.startsAt) rows.push(["When", e.endsAt ? `${when(e.startsAt)} to ${when(e.endsAt)}` : when(e.startsAt)]);
  if ((e.type === "place" || e.type === "event") && (e.placeArea || e.placeAddress)) rows.push(["Where", [e.placeArea, e.placeAddress].filter(Boolean).join(" · ")]);
  if (e.type === "resource") rows.push(["Resource", e.haveNeed === "need" ? "Needs this" : "Has this to give"]);
  if (e.link)
    rows.push([
      "Link",
      <a key="l" href={e.link} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
        {e.link.replace(/^https?:\/\//, "").replace(/\/$/, "")}
      </a>,
    ]);
  if (rows.length === 0) return null;
  return (
    <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-[11px] uppercase tracking-wider text-[var(--muted)] leading-5">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---- Read someone's public note ----

export function Reader(props: { entry: Entry; go: Go; loggedIn: boolean; flash: (t: string) => void }) {
  return props.entry.kind === "shared" ? <SharedReader {...props} /> : <NoteReader {...props} />;
}

// ---- A card a match shared with you ----

function SharedReader({ entry, go, flash }: { entry: Entry; go: Go; flash: (t: string) => void }) {
  return (
    <Panel accent={KIND_COLOR.shared} onClose={go.home} title={<span className="flex items-center gap-2"><Dot kind="shared" /> {entry.type === "thought" ? "Shared" : `${TYPE_LABELS[entry.type]} · shared`}</span>}>
      <h3 className="text-2xl font-semibold">{entry.title}</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">
        by{" "}
        <button type="button" onClick={() => entry.author && go.person(entry.author.id)} className="underline underline-offset-2 hover:text-[var(--foreground)]">
          {entry.author?.name}
        </button>{" "}
        · {RING_LABELS[entry.ring]} · {timeLeft(entry)}
      </p>
      <CardFacts e={entry} />
      <div className="mt-5 whitespace-pre-wrap leading-relaxed">{entry.body}</div>
      <SharedPanel entry={entry} flash={flash} onLeft={go.home} />
    </Panel>
  );
}

function NoteReader({ entry, go, loggedIn, flash }: { entry: Entry; go: Go; loggedIn: boolean; flash: (t: string) => void }) {
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("");
  async function report() {
    try {
      await api("/api/report", { method: "POST", body: JSON.stringify({ id: entry.id, reason }) });
      setReporting(false);
      flash("Reported. Thank you.");
    } catch (err) {
      flash((err as Error).message);
    }
  }
  return (
    <Panel accent={KIND_COLOR.note} onClose={go.home} title={<span className="flex items-center gap-2"><Dot kind="note" /> {entry.type === "thought" ? "Note" : `${TYPE_LABELS[entry.type]} · note`}</span>}>
      <h3 className="text-2xl font-semibold">{entry.title}</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">
        by{" "}
        <button type="button" onClick={() => entry.author && go.person(entry.author.id)} className="underline underline-offset-2 hover:text-[var(--foreground)]">
          {entry.author?.name}
        </button>{" "}
        · {RING_LABELS[entry.ring]} · {timeLeft(entry)}
      </p>
      <CardFacts e={entry} />
      <div className="mt-5 flex-1 whitespace-pre-wrap leading-relaxed">{entry.body}</div>
      {loggedIn && !entry.mine && (
        <div className="mt-6 border-t border-[var(--line)] pt-3 text-sm text-[var(--muted)]">
          {reporting ? (
            <div className="flex flex-wrap items-center gap-2">
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What's wrong with it? (optional)" className="min-w-[14rem] flex-1 border-b border-[var(--line)] py-1 outline-none" />
              <button type="button" onClick={report} className="rounded-full border border-[var(--line)] px-4 py-1.5 hover:text-[var(--foreground)]">
                Send report
              </button>
              <button type="button" onClick={() => setReporting(false)}>Cancel</button>
            </div>
          ) : (
            <button type="button" onClick={() => setReporting(true)} className="hover:text-[var(--foreground)]">
              Report
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}

// ---- Search: one box, optional filters, ranked results ----

type Filters = { who: Kind[]; types: CardType[]; rings: Ring[]; when: When; near: boolean };
export type StartFilters = Partial<Filters>;
const NO_FILTERS: Filters = { who: [], types: [], rings: [], when: "open", near: false };

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-0.5 text-xs transition ${on ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]" : "border-[var(--line)] text-[var(--muted)] hover:border-[var(--foreground)] hover:text-[var(--foreground)]"}`}
    >
      {children}
    </button>
  );
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function SearchPanel({ scope, go, initialQ, initial, reloadKey, title, placeholder, hint }: { scope: "mine" | "public"; go: Go; initialQ: string; initial?: StartFilters; reloadKey: number; title: string; placeholder: string; hint?: string }) {
  const [q, setQ] = useState(initialQ);
  const [f, setF] = useState<Filters>({ ...NO_FILTERS, ...initial });
  const [more, setMore] = useState(Boolean(initial?.rings?.length || (initial?.when && initial.when !== "open")));
  const [spot, setSpot] = useState<{ lat: number; lng: number } | null>(null);
  const [note, setNote] = useState("");
  const [items, setItems] = useState<Scored[] | null>(null);

  // "Near me" in the words or the chip: ask the browser once.
  const wantsNear = f.near || /\b(near me|nearby|close by|around me|near here)\b/i.test(q);
  useEffect(() => {
    if (!wantsNear || spot) return;
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => setSpot({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setNote("Location is off for this site, so nearness can't count."),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    );
  }, [wantsNear, spot]);

  useEffect(() => {
    let live = true;
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (f.types.length) p.set("type", f.types.join(","));
    if (f.rings.length) p.set("ring", f.rings.join(","));
    if (f.when !== "open") p.set("when", f.when);
    if (wantsNear && spot) {
      p.set("lat", spot.lat.toFixed(4));
      p.set("lng", spot.lng.toFixed(4));
    }
    // Mine always goes through ranked search, so cards shared with you are in it too.
    if (scope === "mine" && !p.has("when")) p.set("when", "open");
    const url = (scope === "mine" ? "/api/entries" : "/api/notes") + (p.toString() ? `?${p}` : "");
    const t = setTimeout(() => {
      api<Scored[]>(url).then((r) => live && setItems(r)).catch(() => live && setItems([]));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, f, spot, wantsNear, scope, reloadKey]);

  const filtered = f.who.length + f.types.length + f.rings.length + (f.when !== "open" ? 1 : 0) + (f.near ? 1 : 0);
  // Who is about your own cards, so it filters what came back.
  const shown = items && (f.who.length ? items.filter((e) => f.who.includes(e.kind)) : items);
  const types = scope === "public" ? CARD_TYPES.filter((t) => t !== "person") : CARD_TYPES;
  return (
    <Panel onClose={go.home} title={title}>
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-full border border-[var(--line)] px-5 py-3 text-lg outline-none focus:border-[var(--foreground)]"
      />
      <div className="mt-3 flex flex-wrap items-center gap-1.5 px-1">
        {scope === "mine" &&
          KINDS.map((k) => (
            <Chip key={k} on={f.who.includes(k)} onClick={() => setF({ ...f, who: toggle(f.who, k) })}>
              {KIND_CHOICE[k]}
            </Chip>
          ))}
        {scope === "mine" && <span className="mx-0.5 h-4 w-px bg-[var(--line)]" />}
        {types.map((t) => (
          <Chip key={t} on={f.types.includes(t)} onClick={() => setF({ ...f, types: toggle(f.types, t) })}>
            {WHAT_LABELS[t]}
          </Chip>
        ))}
        <Chip on={f.near} onClick={() => setF({ ...f, near: !f.near })}>
          Near me
        </Chip>
        <button type="button" onClick={() => setMore(!more)} className="ml-1 text-xs text-[var(--muted)] underline underline-offset-2 hover:text-[var(--foreground)]">
          {more ? "Fewer" : "Rings, time"}
        </button>
        {filtered > 0 && (
          <button type="button" onClick={() => setF(NO_FILTERS)} className="ml-auto text-xs text-[var(--muted)] hover:text-[var(--foreground)]">
            Clear ({filtered})
          </button>
        )}
      </div>
      {more && (
        <div className="mt-2 flex flex-col gap-2 px-1">
          <div className="flex flex-wrap gap-1.5">
            {RINGS.map((r) => (
              <Chip key={r} on={f.rings.includes(r)} onClick={() => setF({ ...f, rings: toggle(f.rings, r) })}>
                {RING_LABELS[r]}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(scope === "mine" ? WHENS : WHENS.filter((w) => w !== "archived" && w !== "all")).map((w) => (
              <Chip key={w} on={f.when === w} onClick={() => setF({ ...f, when: w })}>
                {WHEN_LABELS[w]}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {(hint || note) && <p className="mt-3 px-2 text-xs text-[var(--muted)]">{note || hint}</p>}
      <ul className="mt-3 flex flex-col">
        {items === null ? (
          <p className="px-3 text-sm text-[var(--muted)]">Looking...</p>
        ) : shown!.length === 0 ? (
          <p className="px-3 text-sm text-[var(--muted)]">{q || filtered ? "Nothing matches. Try fewer words or filters." : scope === "mine" ? "Nothing yet. Write your first one." : "No notes yet."}</p>
        ) : (
          shown!.map((e) => <EntryRow key={e.id} e={e} showAuthor={scope === "public"} km={e.why?.km ?? null} onOpen={() => go.open(e)} />)
        )}
      </ul>
    </Panel>
  );
}

export function MineList({ go, initialQ, initial, reloadKey }: { go: Go; initialQ: string; initial?: StartFilters; reloadKey: number }) {
  return <SearchPanel scope="mine" go={go} initialQ={initialQ} initial={initial} reloadKey={reloadKey} title="Search mine" placeholder="Search your journal and notes" />;
}

export function NotesList({ go, initialQ, initial, reloadKey }: { go: Go; initialQ: string; initial?: StartFilters; reloadKey: number }) {
  return (
    <SearchPanel
      scope="public"
      go={go}
      initialQ={initialQ}
      initial={initial}
      reloadKey={reloadKey}
      title="Find people"
      placeholder="What are people writing about?"
      hint="Everyone's public notes, best match first. Open one, then tap the name to see that person."
    />
  );
}

// ---- One person ----

export function PersonView({ id, go, loggedIn, flash }: { id: string; go: Go; loggedIn: boolean; flash: (t: string) => void }) {
  const [p, setP] = useState<Person | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => api<Person>(`/api/people/${id}`).then(setP).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);
  async function act(undo: boolean) {
    try {
      await api("/api/connections", { method: "POST", body: JSON.stringify({ to: id, undo }) });
      flash(undo ? "Done." : "Connected.");
      load();
    } catch (err) {
      flash((err as Error).message);
    }
  }
  if (error) return <Panel onClose={go.home} title="Person"><p className="text-sm text-[var(--muted)]">{error}</p></Panel>;
  if (!p) return <Panel onClose={go.home} title="Person"><p className="text-sm text-[var(--muted)]">Opening...</p></Panel>;
  return (
    <Panel onClose={go.home} title="Person">
      <h3 className="text-2xl font-semibold">{p.name}</h3>
      {p.reachMe && <p className="mt-2 whitespace-pre-wrap text-sm"><span className="text-[var(--muted)]">Reach me: </span>{p.reachMe}</p>}
      {p.state === "matched" && (
        <p className="mt-2 rounded-lg bg-[var(--soft)] px-3 py-2 text-sm">
          <span className="font-medium">You matched. </span>
          {p.reveal || "They haven't written a reveal line yet."}
        </p>
      )}
      {loggedIn && p.state !== "self" && (
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          {p.state === "none" && <button type="button" onClick={() => act(false)} className="rounded-full bg-[var(--foreground)] px-5 py-2 text-[var(--background)]">Connect</button>}
          {p.state === "asked" && (
            <>
              <span>{p.name} wants to connect.</span>
              <button type="button" onClick={() => act(false)} className="rounded-full bg-[var(--foreground)] px-5 py-2 text-[var(--background)]">Connect back</button>
              <button type="button" onClick={() => act(true)} className="text-[var(--muted)]">Decline</button>
            </>
          )}
          {p.state === "sent" && (
            <>
              <span className="text-[var(--muted)]">You tapped Connect. When they do too, you&apos;ll see each other&apos;s reveal.</span>
              <button type="button" onClick={() => act(true)} className="text-[var(--muted)] underline">Undo</button>
            </>
          )}
          {p.state === "matched" && <button type="button" onClick={() => act(true)} className="text-[var(--muted)] underline">Disconnect</button>}
        </div>
      )}
      {!loggedIn && <p className="mt-4 text-sm text-[var(--muted)]">Log in to connect.</p>}
      <h4 className="mt-6 text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">Notes</h4>
      <ul className="mt-2 flex flex-col">{p.notes.length === 0 ? <p className="px-3 text-sm text-[var(--muted)]">No public notes right now.</p> : p.notes.map((e) => <EntryRow key={e.id} e={e} onOpen={() => go.open(e)} />)}</ul>
    </Panel>
  );
}

// ---- Connections: the inbox ----

function LinkRow({ id, name, extra, go }: { id: string; name: string; extra?: string; go: Go }) {
  return (
    <li>
      <button type="button" onClick={() => go.person(id)} className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-[var(--soft)]">
        <span className="font-medium">{name}</span>
        {extra && <span className="block text-sm text-[var(--muted)]">{extra}</span>}
      </button>
    </li>
  );
}

function Section({ title, children, empty }: { title: string; children: React.ReactNode[]; empty: string }) {
  return (
    <div className="mb-6">
      <h4 className="text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">{title}</h4>
      <ul className="mt-2">{children.length ? children : <p className="px-3 text-sm text-[var(--muted)]">{empty}</p>}</ul>
    </div>
  );
}


export function ConnectionsView({ go, onCount }: { go: Go; onCount: (n: number) => void }) {
  const [c, setC] = useState<Connections | null>(null);
  useEffect(() => {
    api<Connections>("/api/connections").then((r) => {
      setC(r);
      onCount(r.asked.length);
    }).catch(() => setC({ asked: [], matched: [], sent: [], shared: [] }));
  }, [onCount]);
  return (
    <Panel onClose={go.home} title="Connections">
      {!c ? (
        <p className="text-sm text-[var(--muted)]">Opening...</p>
      ) : (
        <>
          <Section title="Want to connect with you" empty="No one right now.">{c.asked.map((p) => <LinkRow key={p.id} {...p} go={go} extra="Open to connect back" />)}</Section>
          <Section title="Matched" empty="No matches yet.">{c.matched.map((p) => <LinkRow key={p.id} {...p} go={go} extra={p.reveal || "No reveal line yet"} />)}</Section>
          <Section title="Waiting on them" empty="Nothing waiting.">{c.sent.map((p) => <LinkRow key={p.id} {...p} go={go} />)}</Section>
          <Section title="Shared with you" empty="No shared cards yet. When a match invites you to one, it shows here.">
            {(c.shared ?? []).map((e) => <EntryRow key={e.id} e={e} onOpen={() => go.open(e)} />)}
          </Section>
        </>
      )}
    </Panel>
  );
}

// ---- Your profile: name, public reach line, private reveal ----

export function ProfileView({ go, flash, onName, onSettings }: { go: Go; flash: (t: string) => void; onName: (n: string) => void; onSettings: () => void }) {
  const [p, setP] = useState<MyProfile | null>(null);
  useEffect(() => {
    api<MyProfile>("/api/profile").then(setP).catch(() => {});
  }, []);
  async function save() {
    if (!p) return;
    try {
      await api("/api/profile", { method: "PATCH", body: JSON.stringify(p) });
      onName(p.name);
      flash("Saved.");
    } catch (err) {
      flash((err as Error).message);
    }
  }
  const field = (k: keyof MyProfile, label: string, hint: string, multi = false) => (
    <label className="mb-5 block">
      <span className="text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">{label}</span>
      {multi ? (
        <textarea value={p?.[k] ?? ""} onChange={(e) => p && setP({ ...p, [k]: e.target.value })} rows={2} maxLength={300} className="mt-1 w-full border-b border-[var(--line)] py-1 outline-none" />
      ) : (
        <input value={p?.[k] ?? ""} onChange={(e) => p && setP({ ...p, [k]: e.target.value })} maxLength={60} className="mt-1 w-full border-b border-[var(--line)] py-1 text-lg outline-none" />
      )}
      <span className="mt-1 block text-xs text-[var(--muted)]">{hint}</span>
    </label>
  );
  return (
    <Panel onClose={go.home} title="Profile">
      {!p ? (
        <p className="text-sm text-[var(--muted)]">Opening...</p>
      ) : (
        <>
          {field("name", "Name", "Shown on your notes.")}
          {field("reachMe", "Reach me (public)", "Anyone can see this. An Instagram, a website, or leave it blank.", true)}
          {field("reveal", "Reveal (matches only)", "Only people you've matched with see this: a phone number, an email.", true)}
          <div className="flex items-center gap-4">
            <button type="button" onClick={save} className="rounded-full bg-[var(--foreground)] px-5 py-2 text-sm text-[var(--background)]">Save</button>
            <button type="button" onClick={onSettings} className="ml-auto text-sm text-[var(--muted)] hover:text-[var(--foreground)]">⚙ Settings</button>
          </div>
        </>
      )}
    </Panel>
  );
}

// ---- Settings: saved in this browser ----

export function SettingsView({ go }: { go: Go }) {
  const [s, set] = useSettings();
  const row = (label: string, hint: string, control: React.ReactNode) => (
    <div className="mb-6">
      <span className="text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">{label}</span>
      <div className="mt-2">{control}</div>
      <span className="mt-1.5 block text-xs text-[var(--muted)]">{hint}</span>
    </div>
  );
  return (
    <Panel onClose={go.home} title="Settings">
      {row("Look", "Light, dark, or whatever your phone or computer is set to.", <Pills options={THEMES} labels={THEME_LABELS} value={s.theme} onChange={(theme) => set({ theme })} label="Look" />)}
      {row("Home screen", "What you see first: the four action cards, or your cosmos.", <Pills options={HOMES} labels={HOME_LABELS} value={s.home} onChange={(home) => set({ home })} label="Home screen" />)}
      {row("Ring names", "The five ring names on the cosmos. Card names always show.", <Pills options={["on", "off"] as const} labels={{ on: "On", off: "Off" }} value={s.labels ? "on" : "off"} onChange={(v) => set({ labels: v === "on" })} label="Ring names" />)}
      <p className="mt-auto text-xs text-[var(--muted)]">Settings stay in this browser. A phone and a computer each keep their own.</p>
    </Panel>
  );
}
