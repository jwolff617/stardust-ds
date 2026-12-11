"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_FRAME, RING_LABELS, type Connections, type Entry, type Kind, type MyProfile, type Person, type Ring } from "@/lib/entries";
import type { TimeFrame } from "@/lib/time-frames";
import { COSMOS_VIEWS, COSMOS_VIEW_LABELS, HOMES, HOME_LABELS, THEMES, THEME_LABELS, useSettings } from "@/lib/settings";
import { Dot, EntryRow, FramePills, KIND_COLOR, KIND_LABEL, KIND_WHO, Panel, Pills, RingPills, api, timeLeft } from "./shared";

export type Go = {
  home: () => void;
  edit: (kind: Kind, entry?: Entry) => void;
  read: (entry: Entry) => void;
  person: (id: string) => void;
  open: (entry: Entry) => void;
};

// ---- Write or edit one entry ----

export function Editor({ kind: startKind, entry, go, onSaved, flash }: { kind: Kind; entry?: Entry; go: Go; onSaved: (e: Entry) => void; flash: (t: string) => void }) {
  const [kind, setKind] = useState<Kind>(entry?.kind ?? startKind);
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
    : title !== saved.title || body !== saved.body || ring !== saved.ring || frame !== saved.timeFrame || kind !== saved.kind;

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
        ? await api<Entry>(`/api/entries/${saved.id}`, { method: "PATCH", body: JSON.stringify({ title, body, ring, timeFrame: frame, kind }) })
        : await api<Entry>("/api/entries", { method: "POST", body: JSON.stringify({ kind, title, body, ring, timeFrame: frame }) });
      setSaved(e);
      setTitle(e.title);
      onSaved(e);
      flash("Saved.");
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [saved, title, body, ring, frame, kind, onSaved, flash]);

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
        placeholder="Title"
        maxLength={120}
        className="w-full border-b border-[var(--line)] pb-2 text-2xl font-semibold outline-none placeholder:text-[var(--line)]"
      />
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={kind === "journal" ? "What's on your mind?" : "What do you want to share?"}
        className="mt-4 min-h-[16rem] w-full flex-1 resize-y text-base leading-relaxed outline-none placeholder:text-[var(--muted)]"
      />
      <div className="mt-4 flex flex-col gap-3 border-t border-[var(--line)] pt-4">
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
        <button type="button" onClick={() => setKind(kind === "journal" ? "note" : "journal")} className="rounded-full border border-[var(--line)] px-4 py-2 text-[var(--muted)] hover:text-[var(--foreground)]">
          Make it {kind === "journal" ? "a public note" : "a private journal"}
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

// ---- Read someone's public note ----

export function Reader({ entry, go, loggedIn, flash }: { entry: Entry; go: Go; loggedIn: boolean; flash: (t: string) => void }) {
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
    <Panel accent={KIND_COLOR.note} onClose={go.home} title={<span className="flex items-center gap-2"><Dot kind="note" /> Note</span>}>
      <h3 className="text-2xl font-semibold">{entry.title}</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">
        by{" "}
        <button type="button" onClick={() => entry.author && go.person(entry.author.id)} className="underline underline-offset-2 hover:text-[var(--foreground)]">
          {entry.author?.name}
        </button>{" "}
        · {RING_LABELS[entry.ring]} · {timeLeft(entry)}
      </p>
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

// ---- A search box over a list ----

function useSearch<T>(load: (q: string) => Promise<T[]>, initial: string, reloadKey: number) {
  const [q, setQ] = useState(initial);
  const [items, setItems] = useState<T[] | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      load(q).then((r) => live && setItems(r)).catch(() => live && setItems([]));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, load, reloadKey]);
  return { q, setQ, items };
}

function SearchBox({ q, setQ, placeholder }: { q: string; setQ: (q: string) => void; placeholder: string }) {
  return (
    <input
      autoFocus
      value={q}
      onChange={(e) => setQ(e.target.value)}
      placeholder={placeholder}
      className="w-full rounded-full border border-[var(--line)] px-5 py-3 text-lg outline-none focus:border-[var(--foreground)]"
    />
  );
}

export function MineList({ go, initialQ, reloadKey }: { go: Go; initialQ: string; reloadKey: number }) {
  const [archived, setArchived] = useState(false);
  const load = useCallback((q: string) => api<Entry[]>(`/api/entries?archived=${archived ? "all" : "open"}&q=${encodeURIComponent(q)}`), [archived]);
  const { q, setQ, items } = useSearch(load, initialQ, reloadKey);
  return (
    <Panel onClose={go.home} title="Search mine">
      <SearchBox q={q} setQ={setQ} placeholder="Search your journal and notes" />
      <div className="mt-3 flex items-center gap-4 px-2 text-xs text-[var(--muted)]">
        <span className="flex items-center gap-1.5"><Dot kind="journal" /> Journal</span>
        <span className="flex items-center gap-1.5"><Dot kind="note" /> Note</span>
        <label className="ml-auto flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Include archived
        </label>
      </div>
      <ul className="mt-3 flex flex-col">
        {items === null ? <p className="px-3 text-sm text-[var(--muted)]">Looking...</p> : items.length === 0 ? <p className="px-3 text-sm text-[var(--muted)]">{q ? "Nothing matches." : "Nothing yet. Write your first one."}</p> : items.map((e) => <EntryRow key={e.id} e={e} onOpen={() => go.open(e)} />)}
      </ul>
    </Panel>
  );
}

export function NotesList({ go, initialQ, reloadKey }: { go: Go; initialQ: string; reloadKey: number }) {
  const load = useCallback((q: string) => api<Entry[]>(`/api/notes?q=${encodeURIComponent(q)}`), []);
  const { q, setQ, items } = useSearch(load, initialQ, reloadKey);
  return (
    <Panel onClose={go.home} title="Find people">
      <SearchBox q={q} setQ={setQ} placeholder="What are people writing about?" />
      <p className="mt-3 px-2 text-xs text-[var(--muted)]">Everyone&apos;s public notes. Open one, then tap the name to see that person.</p>
      <ul className="mt-3 flex flex-col">
        {items === null ? <p className="px-3 text-sm text-[var(--muted)]">Looking...</p> : items.length === 0 ? <p className="px-3 text-sm text-[var(--muted)]">No notes match yet.</p> : items.map((e) => <EntryRow key={e.id} e={e} showAuthor onOpen={() => go.open(e)} />)}
      </ul>
    </Panel>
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
    }).catch(() => setC({ asked: [], matched: [], sent: [] }));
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
      {row("Cosmos labels", "Names on the stars and rings. Off is calmer; hovering a star still shows it.", <Pills options={["on", "off"] as const} labels={{ on: "On", off: "Off" }} value={s.labels ? "on" : "off"} onChange={(v) => set({ labels: v === "on" })} label="Cosmos labels" />)}
      {row("Cosmos opens on", "The view the cosmos starts with. You can switch any time.", <Pills options={COSMOS_VIEWS} labels={COSMOS_VIEW_LABELS} value={s.cosmosView} onChange={(cosmosView) => set({ cosmosView })} label="Cosmos opens on" />)}
      <p className="mt-auto text-xs text-[var(--muted)]">Settings stay in this browser. A phone and a computer each keep their own.</p>
    </Panel>
  );
}
