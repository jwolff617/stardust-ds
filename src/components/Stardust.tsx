"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { signOut } from "@/app/login/actions";
import { RINGS, RING_LABELS, type Entry, type Kind, type Ring, type Scored } from "@/lib/entries";
import type { CardType, When } from "@/lib/cards";
import { readQuery } from "@/lib/cosmos-search";
import type { Hits } from "@/lib/cosmos-layout";
import { Cosmos } from "./Cosmos";
import { DictionaryPopup } from "./DictionaryPopup";
import { api, cardLine } from "./shared";
import { useSettings } from "@/lib/settings";
import { ConnectionsView, Editor, NotesList, PersonView, ProfileView, Reader, type Go, type StartFilters } from "./Views";

// Stardust 3.0: one calm universe. Your cards are stars filling the screen.
// On top, only a few quiet things: one search box (with suggestions), + Write,
// Explore, Connections, and Sage. Cards open as a clean sheet over the
// universe; close it and you're back in space. See STARDUST_3_PLAN.md.

type Sheet =
  | { v: "none" }
  | { v: "edit"; kind: Kind; entry?: Entry; key: number }
  | { v: "read"; entry: Entry }
  | { v: "notes"; q: string; f?: StartFilters }
  | { v: "person"; id: string }
  | { v: "connections" }
  | { v: "profile" };

type Directive =
  | { type: "open"; entry: Entry }
  | { type: "list"; title: string; scope: "mine" | "notes"; q: string; types?: CardType[] | null; rings?: Ring[] | null; when?: When }
  | { type: "person"; id: string }
  | { type: "home" }
  | { type: "cosmos" };

const MARK = "\u001e";
const STAR_RGB = { journal: "rgb(246,197,107)", shared: "rgb(180,150,240)", note: "rgb(127,179,255)" } as const;

type SpeechLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { resultIndex: number; results: { length: number; [i: number]: { isFinal: boolean; [j: number]: { transcript: string } } } }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function speech(): (new () => SpeechLike) | undefined {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechLike; webkitSpeechRecognition?: new () => SpeechLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

const TYPE_FILTERS: [CardType, string][] = [["thought", "Thoughts"], ["person", "People"], ["place", "Places"], ["event", "Events"], ["org", "Orgs"], ["resource", "Resources"]];
function chip(on: boolean, label: string, onClick: () => void) {
  return (
    <button
      key={label}
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`shrink-0 rounded-full border px-3 py-1 text-xs ${on ? "border-[rgb(var(--sky-ink)/0.6)] bg-[rgb(var(--sky-ink))] text-[var(--sky-bg)]" : "border-[rgb(var(--sky-ink)/0.15)] bg-[var(--sky-glass)] text-[rgb(var(--sky-ink)/0.65)] hover:text-[rgb(var(--sky-ink))]"}`}
    >
      {label}
    </button>
  );
}

const pill = "rounded-full border border-[rgb(var(--sky-ink)/0.25)] bg-[var(--sky-glass)] px-4 py-2 text-sm text-[rgb(var(--sky-ink)/0.90)] backdrop-blur hover:border-[rgb(var(--sky-ink)/0.60)] hover:text-[rgb(var(--sky-ink))]";

export function Stardust({ isLoggedIn, userName: initialName }: { isLoggedIn: boolean; userName: string | null }) {
  const [view, setView] = useState<Sheet>({ v: "none" });
  const [settings, setSettings] = useSettings();
  // "Match my device" (from before) counts as dark when the device is dark.
  const deviceDark = useSyncExternalStore(
    (l) => {
      const m = window.matchMedia("(prefers-color-scheme: dark)");
      m.addEventListener("change", l);
      return () => m.removeEventListener("change", l);
    },
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
    () => false,
  );
  const dark = settings.theme === "dark" || (settings.theme === "device" && deviceDark);
  const [name, setName] = useState(initialName);
  const [dict, setDict] = useState<"closed" | "open" | "min">("closed");
  const [input, setInput] = useState("");
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [asked, setAsked] = useState(0);
  const [mine, setMine] = useState<Entry[] | null>(null);
  const conversation = useRef<string | null>(null);
  // Sage's box: the last reply folds away (⌄) and comes back (⌃). Chats lists recent talks.
  const [lastReply, setLastReply] = useState("");
  const [convId, setConvId] = useState<string | null>(null); // the ref, mirrored for drawing
  const [chat, setChat] = useState<{ role: string; text: string }[] | null>(null);
  const [chats, setChats] = useState<{ id: string; title: string; updated_at: string }[] | null>(null);
  const openChats = () => {
    setChat(null);
    api<{ id: string; title: string; updated_at: string }[]>("/api/sage-ai/chats").then(setChats).catch(() => setChats([]));
  };
  const openChat = (id: string) => {
    conversation.current = id;
    setConvId(id);
    setChats(null);
    api<{ role: string; text: string }[]>(`/api/sage-ai/chats?id=${id}`).then(setChat).catch(() => setChat([]));
  };
  const newChat = () => {
    conversation.current = null;
    setConvId(null);
    setChat(null);
    setChats(null);
    setReply("");
    setLastReply("");
  };
  const recog = useRef<SpeechLike | null>(null);
  const heard = useRef("");
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The one search box.
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ key: string; items: Scored[] } | null>(null);
  const [spot, setSpot] = useState<{ lat: number; lng: number } | null>(null);
  const [searchNote, setSearchNote] = useState("");
  // Filters are their own buttons and stay on while you type. Typed words
  // that are filter words on their own ("this week", "mine") still work.
  const [fWho, setFWho] = useState<Kind | null>(null);
  const [fType, setFType] = useState<CardType | null>(null);
  const [fWeek, setFWeek] = useState(false);
  const [fNear, setFNear] = useState(false);
  const [ring, setRing] = useState<Ring | null>(null);
  const typed = useMemo(() => readQuery(q), [q]);
  const query = useMemo(
    () => ({
      words: typed.words,
      who: fWho ?? typed.who,
      type: fType,
      when: fWeek ? ("week" as When) : typed.when,
      ring: ring ?? typed.ring,
      near: fNear || typed.near,
    }),
    [typed, fWho, fType, fWeek, fNear, ring],
  );
  const filtering = Boolean(fWho || fType || fWeek || fNear || ring);
  // Tapping the empty box lists your cards, newest first, like a journal.
  const [browsing, setBrowsing] = useState(false);
  const clearAll = () => {
    setQ("");
    setFWho(null);
    setFType(null);
    setFWeek(false);
    setFNear(false);
    setRing(null);
  };
  const searchKey = q.trim() || filtering ? JSON.stringify([query, query.near ? spot : null, reloadKey]) : "";
  const results = searchKey && found?.key === searchKey ? found.items : null;
  const recent = useMemo(() => [...(mine ?? [])].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)), [mine]);
  // The map keeps the last lit stars while a new search loads, so it doesn't flash back to everything.
  const lightUp = searchKey ? (results ?? found?.items ?? null) : null;
  const hits: Hits = useMemo(() => (lightUp ? new Map(lightUp.map((r) => [r.id, r.score ?? 1])) : null), [lightUp]);
  // The match list stays folded so the map shows what the filter lit. Tap to open it at the side.
  const [listOpen, setListOpen] = useState(false);
  // Where the matches sit, quietly: "3 Family & friends · 2 Home". Only rings that have any.
  const ringCount = useMemo(() => {
    if (!results?.length) return "";
    const n = new Map<Ring, number>();
    for (const r of results) n.set(r.ring, (n.get(r.ring) ?? 0) + 1);
    return RINGS.filter((r) => n.get(r)).map((r) => `${n.get(r)} ${RING_LABELS[r]}`).join(" · ");
  }, [results]);
  const swipe = useRef<number | null>(null);

  const flash = useCallback((t: string) => {
    setReply(t);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setReply((r) => (r === t ? "" : r)), 3000);
  }, []);

  const needLogin = useCallback(() => flash("Log in first."), [flash]);
  const quiet = useCallback(() => setView({ v: "none" }), []);
  // Tapping outside a card closes it the way its × does, so your words save.
  const closeSheet = (sheet: HTMLElement) => {
    const x = sheet.querySelector<HTMLButtonElement>('header button[aria-label="Close"]');
    if (x) x.click();
    else quiet();
  };
  // The card you just wrote glows for a moment, so you see where it went.
  const [fresh, setFresh] = useState<string | null>(null);
  const saved = (e: Entry) => {
    setReloadKey((k) => k + 1);
    if (view.v === "edit" && !view.entry) {
      setFresh(e.id);
      setTimeout(() => setFresh((f) => (f === e.id ? null : f)), 6000);
    }
  };

  // A deleted card leaves the universe at once.
  const deleted = (id: string) => {
    setMine((m) => (m ? m.filter((e) => e.id !== id) : m));
    setReloadKey((k) => k + 1);
  };

  const go: Go = useMemo(
    () => ({
      home: () => setView({ v: "none" }),
      edit: (kind, entry) => (isLoggedIn ? setView({ v: "edit", kind, entry, key: Date.now() }) : needLogin()),
      read: (entry) => setView({ v: "read", entry }),
      person: (id) => setView({ v: "person", id }),
      open: (entry) => (entry.mine ? setView({ v: "edit", kind: entry.kind, entry, key: Date.now() }) : setView({ v: "read", entry })),
    }),
    [isLoggedIn, needLogin],
  );

  // People waiting to connect, and your stars (yours plus cards shared with you).
  useEffect(() => {
    if (!isLoggedIn) return;
    api<{ asked: unknown[] }>("/api/connections").then((c) => setAsked(c.asked.length)).catch(() => {});
    api<Entry[]>("/api/entries?archived=open&shared=1").then(setMine).catch(() => setMine([]));
  }, [isLoggedIn, reloadKey]);

  // "Near me": ask the browser once.
  useEffect(() => {
    if (!query.near || spot || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => setSpot({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setSearchNote("Location is off for this site, so nearness can't count."),
      { timeout: 10000, maximumAge: 600000 },
    );
  }, [query.near, spot]);

  // Ranked search. Who narrows what comes back.
  useEffect(() => {
    if (!searchKey || !isLoggedIn) return;
    let live = true;
    const p = new URLSearchParams({ when: query.when });
    if (query.words) p.set("q", query.words);
    if (query.ring) p.set("ring", query.ring);
    if (query.type) p.set("type", query.type);
    if (query.near && spot) {
      p.set("lat", spot.lat.toFixed(4));
      p.set("lng", spot.lng.toFixed(4));
    }
    const t = setTimeout(() => {
      api<Scored[]>(`/api/entries?${p}`)
        .then((items) => live && setFound({ key: searchKey, items: query.who ? items.filter((e) => e.kind === query.who) : items }))
        .catch(() => live && setFound({ key: searchKey, items: [] }));
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [searchKey, isLoggedIn, query, spot]);

  function applyDirective(d: Directive) {
    if (d.type === "open") go.open(d.entry);
    else if (d.type === "list" && d.scope === "notes") setView({ v: "notes", q: d.q, f: { types: d.types ?? [], rings: d.rings ?? [], when: d.when ?? "open" } });
    else if (d.type === "list") {
      // Sage's search of your cards lights your stars.
      setQ(d.q ?? "");
      setFType(d.types?.length === 1 ? d.types[0] : null);
      setFWeek(d.when === "week");
      setRing(d.rings?.length === 1 ? d.rings[0] : null);
      setView({ v: "none" });
    } else if (d.type === "person") setView({ v: "person", id: d.id });
    else setView({ v: "none" });
  }

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || sending) return;
      if (!isLoggedIn) return needLogin();
      setInput("");
      setReply("");
      setChat((c) => (c ? [...c, { role: "user", text: message }] : c));
      setSending(true);
      try {
        const openId = view.v === "edit" ? view.entry?.id : view.v === "read" ? view.entry.id : undefined;
        const res = await fetch("/api/sage-ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message, conversationId: conversation.current, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, openId }),
        });
        if (!res.ok || !res.body) {
          const data = await res.json().catch(() => ({}));
          setReply((data as { error?: string }).error ?? "Something went wrong.");
          return;
        }
        conversation.current = res.headers.get("X-Conversation-Id") || conversation.current;
        setConvId(conversation.current);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          // Pull out every complete directive; keep a half one for later.
          let out = "";
          while (true) {
            const a = buffer.indexOf(MARK);
            if (a < 0) {
              out += buffer;
              buffer = "";
              break;
            }
            const b = buffer.indexOf(MARK, a + 1);
            if (b < 0) {
              out += buffer.slice(0, a);
              buffer = buffer.slice(a);
              break;
            }
            out += buffer.slice(0, a);
            try {
              applyDirective(JSON.parse(buffer.slice(a + 1, b)));
            } catch {}
            buffer = buffer.slice(b + 1);
          }
          if (out) setReply((r) => r + out);
        }
        setReloadKey((k) => k + 1);
        setReply((r) => {
          setLastReply(r);
          setChat((c) => (c ? [...c, { role: "assistant", text: r }] : c));
          return r;
        });
      } catch {
        setReply("Something went wrong.");
      } finally {
        setSending(false);
      }
    },
    // applyDirective only uses setters and go.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sending, isLoggedIn, needLogin, view],
  );

  // Talk to Sage: when you stop speaking, it sends.
  function toggleMic() {
    if (listening) {
      recog.current?.stop();
      return;
    }
    const Ctor = speech();
    if (!Ctor) return flash("This browser can't listen. Try Chrome or Safari.");
    const r = new Ctor();
    r.lang = "en-US";
    r.interimResults = true;
    r.continuous = false;
    heard.current = "";
    r.onresult = (ev) => {
      let text = "";
      for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
      heard.current = text;
      setInput(text);
    };
    r.onend = () => {
      setListening(false);
      if (heard.current.trim()) send(heard.current);
    };
    recog.current = r;
    setListening(true);
    r.start();
  }

  const open = view.v !== "none";
  // Escape closes a card the way its × does, so your words save.
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !sheetRef.current) return;
      const x = sheetRef.current.querySelector<HTMLButtonElement>('header button[aria-label="Close"]');
      if (x) x.click();
      else setView({ v: "none" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const empty = isLoggedIn && mine !== null && mine.length === 0 && !q;
  return (
    <div className="min-h-screen text-[rgb(var(--sky-ink))]">
      <Cosmos entries={mine ?? []} hits={hits} fresh={fresh} focus={ring} onFocus={setRing} onOpen={go.open} labels={isLoggedIn && settings.labels} onToggleLabels={isLoggedIn ? () => setSettings({ labels: !settings.labels }) : undefined} dark={dark} onToggleTheme={() => setSettings({ theme: dark ? "light" : "dark" })} />

      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-4 sm:px-8">
        <span />
        <button
          type="button"
          onClick={() => {
            clearAll();
            quiet();
          }}
          className="pointer-events-auto text-center text-sm font-semibold leading-tight tracking-[0.2em] text-[rgb(var(--sky-ink)/0.90)] sm:text-lg sm:tracking-[0.35em]"
        >
          <span aria-hidden>✦ </span>STARDUST COSMOS<span aria-hidden> ✦</span>
        </button>
        <div className="pointer-events-auto flex items-center gap-3 justify-self-end text-xs text-[rgb(var(--sky-ink)/0.60)]">
          {isLoggedIn ? (
            <>
              <button type="button" onClick={() => setView({ v: "profile" })} className="max-w-[8rem] truncate hover:text-[rgb(var(--sky-ink))]">
                {name || "Me"}
              </button>
              <form action={signOut} className="hidden sm:block">
                <button type="submit" className="uppercase tracking-[0.15em] hover:text-[rgb(var(--sky-ink))]">Log out</button>
              </form>
            </>
          ) : (
            <Link href="/login" className="uppercase tracking-[0.15em] hover:text-[rgb(var(--sky-ink))]">Log in</Link>
          )}
        </div>
      </header>

      {/* The one search box, with suggestions and matches under it. */}
      {isLoggedIn && !open && (
        <div className="pointer-events-none fixed inset-x-0 top-16 z-10 flex flex-col items-center px-4">
          <div className="pointer-events-auto relative w-full max-w-md">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onFocus={() => setBrowsing(true)}
              onBlur={() => setBrowsing(false)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  clearAll();
                  setBrowsing(false);
                  e.currentTarget.blur();
                }
              }}
              placeholder={filtering ? "Add words, or leave blank" : "Search my stars"}
              aria-label="Search my stars: my cards and ones shared with me"
              className="w-full rounded-full border border-[rgb(var(--sky-ink)/0.20)] bg-[var(--sky-glass)] px-5 py-2.5 text-base text-[rgb(var(--sky-ink))] outline-none backdrop-blur placeholder:text-[rgb(var(--sky-ink)/0.40)] focus:border-[rgb(var(--sky-ink)/0.60)]"
            />
            {(q || filtering) && (
              <button type="button" onClick={clearAll} aria-label="Clear search and filters" className="absolute right-3 top-1/2 -translate-y-1/2 px-2 text-lg leading-none text-[rgb(var(--sky-ink)/0.60)] hover:text-[rgb(var(--sky-ink))]">
                ×
              </button>
            )}
          </div>
          {/* Filters: their own buttons, on until you tap them again. One type at a time. */}
          <div className="pointer-events-auto mt-2 flex max-w-full gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
            {ring && chip(true, `${RING_LABELS[ring]} ×`, () => setRing(null))}
            {TYPE_FILTERS.map(([t, label]) => chip(fType === t, label, () => setFType(fType === t ? null : t)))}
            {chip(fWeek, "This week", () => setFWeek(!fWeek))}
            {chip(fNear, "Near me", () => setFNear(!fNear))}
          </div>
          {!(q || filtering) && browsing && (mine?.length ?? 0) > 0 && (
            // Tapping the list keeps the box focused, so the list stays put.
            <div onMouseDown={(e) => e.preventDefault()} className="pointer-events-auto mt-2 w-full max-w-md rounded-xl border border-[rgb(var(--sky-ink)/0.10)] bg-[var(--sky-glass)] backdrop-blur">
              <p className="px-4 pt-2 text-xs uppercase tracking-[0.15em] text-[rgb(var(--sky-ink)/0.45)]">Recent</p>
              <ul className="max-h-[26vh] overflow-y-auto py-1">
                {recent.map((e) => (
                  <li key={e.id}>
                      <button type="button" onClick={() => { setBrowsing(false); go.open(e); }} className={`flex w-full items-start gap-3 px-4 py-2 text-left hover:bg-[rgb(var(--sky-ink)/0.08)] ${e.archived ? "opacity-60" : ""}`}>
                        <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: STAR_RGB[e.kind] }} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm text-[rgb(var(--sky-ink))]">{e.title.replace(/@(?=\S)/g, "")}</span>
                          <span className="block truncate text-xs text-[rgb(var(--sky-ink)/0.50)]">{[cardLine(e), e.archived ? "Archived" : ""].filter(Boolean).join(" · ")}</span>
                        </span>
                      </button>
                    </li>
                ))}
                <li>
                  <button type="button" onClick={() => { setBrowsing(false); setQ("archived"); }} className="w-full px-4 py-2 text-left text-xs text-[rgb(var(--sky-ink)/0.55)] hover:bg-[rgb(var(--sky-ink)/0.08)] hover:text-[rgb(var(--sky-ink))]">
                    Archived cards →
                  </button>
                </li>
              </ul>
            </div>
          )}
          {(q || filtering) && (
            <button type="button" onClick={() => setListOpen(!listOpen)} aria-expanded={listOpen} className="pointer-events-auto mt-2 rounded-full border border-[rgb(var(--sky-ink)/0.20)] bg-[var(--sky-glass)] px-4 py-1.5 text-xs text-[rgb(var(--sky-ink)/0.80)] backdrop-blur hover:text-[rgb(var(--sky-ink))]">
              {results === null ? "Looking…" : `${results.length} ${results.length === 1 ? "star" : "stars"} lit`} · {listOpen ? "Hide list" : "Show list"}
            </button>
          )}
          {!(q || filtering) || !listOpen ? null : (
            // Phone: a drawer from the bottom, map still showing above; swipe it down to close.
            // Wide screens: a quiet panel at the right edge.
            <div className="pointer-events-auto fixed inset-x-0 bottom-[6.5rem] z-20 rounded-t-2xl border border-[rgb(var(--sky-ink)/0.10)] bg-[var(--sky-glass)] backdrop-blur sm:inset-x-auto sm:bottom-auto sm:right-5 sm:top-20 sm:w-72 sm:rounded-xl">
              <div
                className="flex cursor-grab touch-none justify-center pb-1 pt-2 sm:hidden"
                onPointerDown={(e) => (swipe.current = e.clientY)}
                onPointerUp={(e) => {
                  if (swipe.current !== null && e.clientY - swipe.current > 30) setListOpen(false);
                  swipe.current = null;
                }}
                onClick={() => swipe.current === null && setListOpen(false)}
                aria-label="Hide list"
              >
                <span className="h-1 w-10 rounded-full bg-[rgb(var(--sky-ink)/0.25)]" />
              </div>
              {ringCount && <p className="px-4 pt-1 text-xs text-[rgb(var(--sky-ink)/0.45)] sm:pt-2">{ringCount}</p>}
              {results === null ? (
                <p className="px-4 py-3 text-sm text-[rgb(var(--sky-ink)/0.55)]">Looking…</p>
              ) : results.length === 0 ? (
                <p className="px-4 py-3 text-sm text-[rgb(var(--sky-ink)/0.55)]">{query.when === "archived" && !query.words.length ? "No archived cards yet." : "Nothing matches. Try other words."}</p>
              ) : (
                <ul className="max-h-[32vh] overflow-y-auto py-1 sm:max-h-[60vh]">
                  {results.slice(0, 30).map((e) => (
                    <li key={e.id}>
                      <button type="button" onClick={() => go.open(e)} className={`flex w-full items-start gap-3 px-4 py-2 text-left hover:bg-[rgb(var(--sky-ink)/0.08)] ${e.archived ? "opacity-60" : ""}`}>
                        <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: STAR_RGB[e.kind] }} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm text-[rgb(var(--sky-ink))]">{e.title.replace(/@(?=\S)/g, "")}</span>
                          <span className="block truncate text-xs text-[rgb(var(--sky-ink)/0.50)]">{[cardLine(e), e.archived ? "Archived" : "", e.why?.km != null ? `${e.why.km} km` : ""].filter(Boolean).join(" · ")}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {searchNote && query.near && <p className="px-4 pb-2 text-xs text-[rgb(var(--sky-ink)/0.50)]">{searchNote}</p>}
            </div>
          )}
        </div>
      )}

      {/* A new universe, or logged out: one quiet line. */}
      {!open && (empty || !isLoggedIn) && (
        <div className={`pointer-events-none fixed inset-x-6 z-10 flex flex-col items-center gap-4 text-center [text-shadow:0_1px_8px_var(--sky-bg)] ${isLoggedIn ? "top-[24%]" : "top-[18%]"}`}>
          {isLoggedIn ? (
            <p className="text-base text-[rgb(var(--sky-ink)/0.80)]">Write something and it becomes a star.</p>
          ) : (
            <>
              <p className="max-w-md text-lg text-[rgb(var(--sky-ink)/0.85)]">A quiet universe for your thoughts, and a way to find your people.</p>
              <div className="pointer-events-auto flex gap-2">
                <Link href="/login" className={pill}>
                  Log in or sign up
                </Link>
                <button type="button" onClick={() => setView({ v: "notes", q: "" })} className={pill}>
                  Read public notes
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* The legend is also the who filter: tap a color to see only those. */}
      {isLoggedIn && !open && (
        <div className={`fixed left-3 z-10 flex flex-col gap-1 text-xs sm:left-5 ${reply || sending ? "bottom-[12rem]" : "bottom-[9.5rem]"}`}>
          {(["journal", "shared", "note"] as const).map((k) => {
            const on = fWho === k;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => setFWho(on ? null : k)}
                className={`flex items-center gap-2 rounded-full px-2.5 py-1 text-left backdrop-blur ${on ? "bg-[var(--sky-glass)] text-[rgb(var(--sky-ink))] ring-1 ring-[rgb(var(--sky-ink)/0.4)]" : "text-[rgb(var(--sky-ink)/0.65)] hover:text-[rgb(var(--sky-ink))]"}`}
              >
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: STAR_RGB[k] }} />
                {k === "journal" ? "Only me" : k === "shared" ? "Shared" : "Public"}
              </button>
            );
          })}
        </div>
      )}

      {/* The three things to do, above Sage. */}
      {isLoggedIn && !open && (
        <nav className={`fixed inset-x-0 z-10 flex justify-center gap-2 px-4 transition-[bottom] ${reply || sending ? "bottom-[9rem]" : "bottom-[6.5rem]"}`}>
          <button type="button" onClick={() => go.edit("journal")} className={`${pill} border-[rgb(var(--sky-ink)/0.50)] font-semibold`}>
            + Write
          </button>
          <button type="button" onClick={() => setView({ v: "notes", q: "" })} className={pill}>
            Explore
          </button>
          <button type="button" onClick={() => setView({ v: "connections" })} className={pill}>
            Connections{asked > 0 && <span className="ml-1.5 rounded-full bg-[rgb(var(--sky-ink))] px-1.5 text-xs text-[var(--sky-bg)]">{asked}</span>}
          </button>
        </nav>
      )}

      {/* A card or page: a clean sheet over the universe. */}
      {open && (
        <div ref={sheetRef} className="fixed inset-0 z-30 overflow-y-auto bg-[var(--sky-glass)] pb-40 pt-16 backdrop-blur-[2px]" onClick={(e) => e.target === e.currentTarget && closeSheet(e.currentTarget)}>
          <div className="mx-auto w-full max-w-3xl px-3 sm:px-6" onClick={(e) => e.target === e.currentTarget && closeSheet(e.currentTarget.parentElement!)}>
            <div className="rounded-xl bg-[var(--background)] text-[var(--foreground)] shadow-2xl">
              {view.v === "edit" && <Editor key={view.key} kind={view.kind} entry={view.entry} go={go} flash={flash} onSaved={saved} onDeleted={deleted} />}
              {view.v === "read" && <Reader entry={view.entry} go={go} loggedIn={isLoggedIn} flash={flash} />}
              {view.v === "notes" && <NotesList key={JSON.stringify(view)} go={go} initialQ={view.q} initial={view.f} reloadKey={reloadKey} />}
              {view.v === "person" && <PersonView key={view.id} id={view.id} go={go} loggedIn={isLoggedIn} flash={flash} />}
              {view.v === "connections" && <ConnectionsView go={go} onCount={setAsked} />}
              {view.v === "profile" && <ProfileView go={go} flash={flash} onName={setName} />}
            </div>
          </div>
        </div>
      )}

      {/* Sage AI: always there. Type or talk. */}
      <footer className="fixed inset-x-0 bottom-0 z-40 border-t border-[rgb(var(--sky-ink)/0.10)] bg-[var(--sky-glass)] text-[rgb(var(--sky-ink))] backdrop-blur">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-8">
          {chats && (
            <div className="mb-2 max-h-56 overflow-y-auto rounded-lg border border-[rgb(var(--sky-ink)/0.10)] text-sm">
              <div className="flex items-center justify-between px-3 py-1.5 text-xs text-[rgb(var(--sky-ink)/0.55)]">
                <span>Recent chats</span>
                <span className="flex gap-3">
                  <button type="button" onClick={newChat} className="hover:text-[rgb(var(--sky-ink))]">+ New chat</button>
                  <button type="button" onClick={() => setChats(null)} aria-label="Close chats" className="hover:text-[rgb(var(--sky-ink))]">✕</button>
                </span>
              </div>
              {chats.length === 0 && <p className="px-3 py-2 text-[rgb(var(--sky-ink)/0.55)]">No chats yet.</p>}
              {chats.map((c) => (
                <button key={c.id} type="button" onClick={() => openChat(c.id)} className={`block w-full truncate px-3 py-1.5 text-left hover:bg-[rgb(var(--sky-ink)/0.06)] ${c.id === convId ? "font-semibold" : ""}`}>
                  {c.title || "Chat"} <span className="text-xs text-[rgb(var(--sky-ink)/0.45)]">· {new Date(c.updated_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                </button>
              ))}
            </div>
          )}
          {chat && !chats && (
            <div className="relative mb-2">
              <div className="max-h-[40vh] space-y-2 overflow-y-auto pr-8 text-sm">
                {chat.map((m, i) => (
                  <p key={i} className={`whitespace-pre-wrap ${m.role === "user" ? "text-right text-[rgb(var(--sky-ink))]" : "text-[rgb(var(--sky-ink)/0.75)]"}`}>{m.text}</p>
                ))}
                {sending && <p className="whitespace-pre-wrap text-[rgb(var(--sky-ink)/0.75)]">{reply || "..."}</p>}
              </div>
              <button type="button" onClick={() => setChat(null)} aria-label="Fold chat" title="Fold" className="absolute right-0 top-0 grid h-7 w-7 place-items-center rounded-full text-[rgb(var(--sky-ink)/0.5)] hover:bg-[rgb(var(--sky-ink)/0.08)] hover:text-[rgb(var(--sky-ink))]">⌄</button>
            </div>
          )}
          {!chat && !chats && (reply || sending) && (
            <div className="relative mb-2">
              <p className="max-h-32 overflow-y-auto whitespace-pre-wrap pr-8 text-sm text-[rgb(var(--sky-ink)/0.75)]">{reply || "..."}</p>
              {reply && !sending && (
                <button type="button" onClick={() => setReply("")} aria-label="Hide Sage's reply" title="Hide" className="absolute right-0 top-0 grid h-7 w-7 place-items-center rounded-full text-[rgb(var(--sky-ink)/0.5)] hover:bg-[rgb(var(--sky-ink)/0.08)] hover:text-[rgb(var(--sky-ink))]">
                  ⌄
                </button>
              )}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="flex items-center gap-2"
          >
            <span className="text-xs font-semibold uppercase tracking-[0.2em]">Sage</span>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isLoggedIn ? (listening ? "Listening..." : "Tell Sage what to write, or ask anything") : "Log in to talk with Sage"}
              className="min-w-0 flex-1 rounded-full border border-[rgb(var(--sky-ink)/0.20)] bg-[var(--sky-glass)] px-4 py-2.5 text-[rgb(var(--sky-ink))] outline-none placeholder:text-[rgb(var(--sky-ink)/0.40)] focus:border-[rgb(var(--sky-ink)/0.60)]"
            />
            <button
              type="button"
              onClick={toggleMic}
              aria-label={listening ? "Stop listening" : "Talk to Sage"}
              aria-pressed={listening}
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border ${listening ? "border-red-500 bg-red-500 text-white" : "border-[rgb(var(--sky-ink)/0.20)] hover:border-[rgb(var(--sky-ink)/0.60)]"}`}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </button>
          </form>
          <div className="mt-1.5 flex justify-end gap-4">
            {isLoggedIn && !reply && !sending && !chat && lastReply && (
              <button type="button" onClick={() => setReply(lastReply)} className="text-[10px] uppercase tracking-[0.2em] text-[rgb(var(--sky-ink)/0.50)] hover:text-[rgb(var(--sky-ink))]">
                ⌃ Show reply
              </button>
            )}
            {isLoggedIn && convId && !chat && (
              <button type="button" onClick={() => openChat(convId)} className="text-[10px] uppercase tracking-[0.2em] text-[rgb(var(--sky-ink)/0.50)] hover:text-[rgb(var(--sky-ink))]">
                Whole chat
              </button>
            )}
            {isLoggedIn && (
              <button type="button" onClick={() => (chats ? setChats(null) : openChats())} className="text-[10px] uppercase tracking-[0.2em] text-[rgb(var(--sky-ink)/0.50)] hover:text-[rgb(var(--sky-ink))]">
                Chats
              </button>
            )}
            <button type="button" onClick={() => setDict("open")} className="text-[10px] uppercase tracking-[0.2em] text-[rgb(var(--sky-ink)/0.50)] hover:text-[rgb(var(--sky-ink))]">
              Dictionary
            </button>
          </div>
        </div>
      </footer>

      {dict !== "closed" && <DictionaryPopup minimized={dict === "min"} onMinimize={() => setDict("min")} onRestore={() => setDict("open")} onClose={() => setDict("closed")} />}
    </div>
  );
}
