"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { signOut } from "@/app/login/actions";
import type { Entry, Kind, Ring, Scored } from "@/lib/entries";
import type { CardType, When } from "@/lib/cards";
import { readQuery, SUGGESTIONS } from "@/lib/cosmos-search";
import type { Hits } from "@/lib/cosmos-layout";
import { Cosmos } from "./Cosmos";
import { DictionaryPopup } from "./DictionaryPopup";
import { api, cardLine } from "./shared";
import { useSettings } from "@/lib/settings";
import { ConnectionsView, Editor, NotesList, PersonView, ProfileView, Reader, SettingsView, type Go, type StartFilters } from "./Views";

// Stardust 3.0: one calm universe. Your cards are stars filling the screen.
// On top, only a few quiet things: one search box (with suggestions), + Write,
// Find people, Connections, and Sage. Cards open as a clean sheet over the
// universe; close it and you're back in space. See STARDUST_3_PLAN.md.

type Sheet =
  | { v: "none" }
  | { v: "settings" }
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
const TYPE_WORD: Record<CardType, string> = { thought: "thoughts", person: "people", place: "places", event: "events", org: "orgs", resource: "resources" };
const WHEN_WORD: Partial<Record<When, string>> = { week: "this week", upcoming: "upcoming", archived: "archived" };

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

const pill = "rounded-full border border-white/25 bg-black/50 px-4 py-2 text-sm text-white/90 backdrop-blur hover:border-white/60 hover:text-white";

export function Stardust({ isLoggedIn, userName: initialName }: { isLoggedIn: boolean; userName: string | null }) {
  const [view, setView] = useState<Sheet>({ v: "none" });
  const [settings, setSettings] = useSettings();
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
  const recog = useRef<SpeechLike | null>(null);
  const heard = useRef("");
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The one search box.
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ key: string; items: Scored[] } | null>(null);
  const [spot, setSpot] = useState<{ lat: number; lng: number } | null>(null);
  const [searchNote, setSearchNote] = useState("");
  const query = useMemo(() => readQuery(q), [q]);
  const searchKey = q.trim() ? JSON.stringify([query, query.near ? spot : null, reloadKey]) : "";
  const results = searchKey && found?.key === searchKey ? found.items : null;
  const hits: Hits = useMemo(() => (results ? new Map(results.map((r) => [r.id, r.score ?? 1])) : null), [results]);

  const flash = useCallback((t: string) => {
    setReply(t);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setReply((r) => (r === t ? "" : r)), 3000);
  }, []);

  const needLogin = useCallback(() => flash("Log in first."), [flash]);
  const quiet = useCallback(() => setView({ v: "none" }), []);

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
      const words = [d.q, ...(d.types ?? []).map((t) => TYPE_WORD[t]), d.when ? (WHEN_WORD[d.when] ?? "") : ""].filter(Boolean).join(" ");
      setQ(words || d.title);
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
  const empty = isLoggedIn && mine !== null && mine.length === 0 && !q;
  return (
    <div className="min-h-screen text-white">
      <Cosmos entries={mine ?? []} hits={hits} onOpen={go.open} labels={isLoggedIn && settings.labels} onToggleLabels={isLoggedIn ? () => setSettings({ labels: !settings.labels }) : undefined} />

      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-4 sm:px-8">
        <span />
        <button
          type="button"
          onClick={() => {
            setQ("");
            quiet();
          }}
          className="pointer-events-auto text-center text-sm font-semibold leading-tight tracking-[0.2em] text-white/90 sm:text-lg sm:tracking-[0.35em]"
        >
          <span aria-hidden>✦ </span>STARDUST COSMOS<span aria-hidden> ✦</span>
        </button>
        <div className="pointer-events-auto flex items-center gap-3 justify-self-end text-xs text-white/60">
          {isLoggedIn ? (
            <>
              <button type="button" onClick={() => setView({ v: "profile" })} className="max-w-[8rem] truncate hover:text-white">
                {name || "Me"}
              </button>
              <form action={signOut} className="hidden sm:block">
                <button type="submit" className="uppercase tracking-[0.15em] hover:text-white">Log out</button>
              </form>
            </>
          ) : (
            <Link href="/login" className="uppercase tracking-[0.15em] hover:text-white">Log in</Link>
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
              onKeyDown={(e) => e.key === "Escape" && setQ("")}
              placeholder="Search your stars"
              aria-label="Search your stars"
              className="w-full rounded-full border border-white/20 bg-black/50 px-5 py-2.5 text-base text-white outline-none backdrop-blur placeholder:text-white/40 focus:border-white/60"
            />
            {q && (
              <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 px-2 text-lg leading-none text-white/60 hover:text-white">
                ×
              </button>
            )}
          </div>
          {!q ? (
            <div className="pointer-events-auto mt-2 flex max-w-full gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => setQ(s.toLowerCase())} className="shrink-0 rounded-full px-2.5 py-1 text-xs text-white/50 hover:bg-white/10 hover:text-white">
                  {s}
                </button>
              ))}
            </div>
          ) : (
            <div className="pointer-events-auto mt-2 w-full max-w-md rounded-xl border border-white/10 bg-black/60 backdrop-blur">
              {results === null ? (
                <p className="px-4 py-3 text-sm text-white/55">Looking…</p>
              ) : results.length === 0 ? (
                <p className="px-4 py-3 text-sm text-white/55">Nothing matches. Try other words.</p>
              ) : (
                <ul className="max-h-[26vh] overflow-y-auto py-1">
                  {results.slice(0, 30).map((e) => (
                    <li key={e.id}>
                      <button type="button" onClick={() => go.open(e)} className={`flex w-full items-start gap-3 px-4 py-2 text-left hover:bg-white/10 ${e.archived ? "opacity-60" : ""}`}>
                        <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: STAR_RGB[e.kind] }} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm text-white">{e.title}</span>
                          <span className="block truncate text-xs text-white/50">{[cardLine(e), e.archived ? "Archived" : "", e.why?.km != null ? `${e.why.km} km` : ""].filter(Boolean).join(" · ")}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {searchNote && query.near && <p className="px-4 pb-2 text-xs text-white/50">{searchNote}</p>}
            </div>
          )}
        </div>
      )}

      {/* A new universe, or logged out: one quiet line. */}
      {!open && (empty || !isLoggedIn) && (
        <div className={`pointer-events-none fixed inset-x-6 z-10 flex flex-col items-center gap-4 text-center [text-shadow:0_1px_8px_#000] ${isLoggedIn ? "top-[24%]" : "top-[18%]"}`}>
          {isLoggedIn ? (
            <p className="text-base text-white/80">Write something and it becomes a star.</p>
          ) : (
            <>
              <p className="max-w-md text-lg text-white/85">A quiet universe for your thoughts, and a way to find your people.</p>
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

      {/* The three things to do, above Sage. */}
      {isLoggedIn && !open && (
        <nav className={`fixed inset-x-0 z-10 flex justify-center gap-2 px-4 transition-[bottom] ${reply || sending ? "bottom-[9rem]" : "bottom-[6.5rem]"}`}>
          <button type="button" onClick={() => go.edit("journal")} className={`${pill} border-white/50 font-semibold`}>
            + Write
          </button>
          <button type="button" onClick={() => setView({ v: "notes", q: "" })} className={pill}>
            Find people
          </button>
          <button type="button" onClick={() => setView({ v: "connections" })} className={pill}>
            Connections{asked > 0 && <span className="ml-1.5 rounded-full bg-white px-1.5 text-xs text-black">{asked}</span>}
          </button>
        </nav>
      )}

      {/* A card or page: a clean sheet over the universe. */}
      {open && (
        <div className="fixed inset-0 z-30 overflow-y-auto bg-black/45 pb-40 pt-16 backdrop-blur-[2px]" onClick={(e) => e.target === e.currentTarget && quiet()}>
          <div className="mx-auto w-full max-w-3xl px-3 sm:px-6">
            <div className="rounded-xl bg-[var(--background)] text-[var(--foreground)] shadow-2xl">
              {view.v === "edit" && <Editor key={view.key} kind={view.kind} entry={view.entry} go={go} flash={flash} onSaved={() => setReloadKey((k) => k + 1)} />}
              {view.v === "read" && <Reader entry={view.entry} go={go} loggedIn={isLoggedIn} flash={flash} />}
              {view.v === "notes" && <NotesList key={JSON.stringify(view)} go={go} initialQ={view.q} initial={view.f} reloadKey={reloadKey} />}
              {view.v === "person" && <PersonView key={view.id} id={view.id} go={go} loggedIn={isLoggedIn} flash={flash} />}
              {view.v === "connections" && <ConnectionsView go={go} onCount={setAsked} />}
              {view.v === "profile" && <ProfileView go={go} flash={flash} onName={setName} onSettings={() => setView({ v: "settings" })} />}
              {view.v === "settings" && <SettingsView go={go} />}
            </div>
          </div>
        </div>
      )}

      {/* Sage AI: always there. Type or talk. */}
      <footer className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-black/55 text-white backdrop-blur">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-8">
          {(reply || sending) && <p className="mb-2 max-h-32 overflow-y-auto whitespace-pre-wrap text-sm text-white/75">{reply || "..."}</p>}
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
              placeholder={isLoggedIn ? (listening ? "Listening..." : "Talk or type: journal that..., note..., find...") : "Log in to talk with Sage"}
              className="min-w-0 flex-1 rounded-full border border-white/20 bg-black/40 px-4 py-2.5 text-white outline-none placeholder:text-white/40 focus:border-white/60"
            />
            <button
              type="button"
              onClick={toggleMic}
              aria-label={listening ? "Stop listening" : "Talk to Sage"}
              aria-pressed={listening}
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border ${listening ? "border-red-500 bg-red-500 text-white" : "border-white/20 hover:border-white/60"}`}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </button>
          </form>
          <div className="mt-1.5 flex justify-end">
            <button type="button" onClick={() => setDict("open")} className="text-[10px] uppercase tracking-[0.2em] text-white/50 hover:text-white">
              Dictionary
            </button>
          </div>
        </div>
      </footer>

      {dict !== "closed" && <DictionaryPopup minimized={dict === "min"} onMinimize={() => setDict("min")} onRestore={() => setDict("open")} onClose={() => setDict("closed")} />}
    </div>
  );
}
