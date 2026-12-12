"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { signOut } from "@/app/login/actions";
import type { Entry, Kind, Ring } from "@/lib/entries";
import type { CardType, When } from "@/lib/cards";
import { Cosmos } from "./Cosmos";
import { DictionaryPopup } from "./DictionaryPopup";
import { KIND_COLOR, api } from "./shared";
import { useSettings } from "@/lib/settings";
import { ConnectionsView, Editor, MineList, NotesList, PersonView, ProfileView, Reader, SettingsView, type Go, type StartFilters } from "./Views";

type View =
  | { v: "home" }
  | { v: "actions" }
  | { v: "settings" }
  | { v: "edit"; kind: Kind; entry?: Entry; key: number }
  | { v: "read"; entry: Entry }
  | { v: "mine"; q: string; f?: StartFilters }
  | { v: "notes"; q: string; f?: StartFilters }
  | { v: "person"; id: string }
  | { v: "connections" }
  | { v: "profile" }
  | { v: "cosmos" };

type Directive =
  | { type: "open"; entry: Entry }
  | { type: "list"; title: string; scope: "mine" | "notes"; q: string; types?: CardType[] | null; rings?: Ring[] | null; when?: When }
  | { type: "person"; id: string }
  | { type: "home" }
  | { type: "cosmos" };

const MARK = "\u001e";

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

// The four cards. Left column is you (journal, search mine), right is
// other (note, find people). Journal and note wear their colors.
const CARDS: { key: string; title: string; line: string; color?: string }[] = [
  { key: "journal", title: "New journal", line: "Private. Only you.", color: KIND_COLOR.journal },
  { key: "note", title: "New note", line: "Public. For anyone.", color: KIND_COLOR.note },
  { key: "mine", title: "Search mine", line: "Your cards, and ones shared with you." },
  { key: "people", title: "Find people", line: "Read what others write." },
];

export function Stardust({ isLoggedIn, userName: initialName }: { isLoggedIn: boolean; userName: string | null }) {
  const [view, setView] = useState<View>({ v: "home" });
  const [settings, setSettings] = useSettings();
  // Home is the four action cards, or the cosmos if you picked that.
  const homeIsCosmos = isLoggedIn && settings.home === "cosmos";
  const showActions = view.v === "actions" || (view.v === "home" && !homeIsCosmos);
  const showCosmos = view.v === "cosmos" || (view.v === "home" && homeIsCosmos);
  const [name, setName] = useState(initialName);
  const [dict, setDict] = useState<"closed" | "open" | "min">("closed");
  const [input, setInput] = useState("");
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [asked, setAsked] = useState(0);
  const [mine, setMine] = useState<Entry[]>([]);
  const [links, setLinks] = useState<{ from: string; to: string }[]>([]);
  const conversation = useRef<string | null>(null);
  const recog = useRef<SpeechLike | null>(null);
  const heard = useRef("");
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((t: string) => {
    setReply(t);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setReply((r) => (r === t ? "" : r)), 3000);
  }, []);

  const needLogin = useCallback(() => flash("Log in first."), [flash]);

  const go: Go = useMemo(
    () => ({
      home: () => setView({ v: "home" }),
      edit: (kind, entry) => (isLoggedIn ? setView({ v: "edit", kind, entry, key: Date.now() }) : needLogin()),
      read: (entry) => setView({ v: "read", entry }),
      person: (id) => setView({ v: "person", id }),
      open: (entry) => (entry.mine ? setView({ v: "edit", kind: entry.kind, entry, key: Date.now() }) : setView({ v: "read", entry })),
    }),
    [isLoggedIn, needLogin],
  );

  // Your count of people waiting to connect, and your stars for the cosmos.
  useEffect(() => {
    if (!isLoggedIn) return;
    api<{ asked: unknown[] }>("/api/connections").then((c) => setAsked(c.asked.length)).catch(() => {});
  }, [isLoggedIn, reloadKey]);
  useEffect(() => {
    if (!isLoggedIn || !showCosmos) return;
    api<Entry[]>("/api/entries?archived=open&shared=1").then(setMine).catch(() => {});
    api<{ from: string; to: string }[]>("/api/links").then(setLinks).catch(() => {});
  }, [isLoggedIn, showCosmos, reloadKey]);

  const openCard = (key: string) => {
    if (key === "journal" || key === "note") go.edit(key);
    else if (key === "people") setView({ v: "notes", q: "" });
    else if (isLoggedIn) setView({ v: "mine", q: "" });
    else needLogin();
  };

  function applyDirective(d: Directive) {
    if (d.type === "open") go.open(d.entry);
    else if (d.type === "list") setView({ v: d.scope, q: d.q, f: { types: d.types ?? [], rings: d.rings ?? [], when: d.when ?? "open" }, key: Date.now() } as View);
    else if (d.type === "person") setView({ v: "person", id: d.id });
    else if (d.type === "cosmos") setView({ v: "cosmos" });
    else setView({ v: "home" });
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

  return (
    <div className="flex min-h-screen flex-col">
      <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-4 sm:px-8">
        <button
          type="button"
          onClick={() => (homeIsCosmos && showCosmos ? setView({ v: "actions" }) : go.home())}
          aria-label={homeIsCosmos && showCosmos ? "Actions" : "Home"}
          title={homeIsCosmos && showCosmos ? "Actions" : "Home"}
          className="justify-self-start text-2xl leading-none hover:opacity-70"
        >
          ✦
        </button>
        <button type="button" onClick={go.home} className="text-center text-sm font-semibold leading-tight tracking-[0.2em] sm:text-xl sm:tracking-[0.35em]">
          <span aria-hidden>✦ </span>STARDUST COSMOS<span aria-hidden> ✦</span>
        </button>
        <div className="flex items-center gap-3 justify-self-end text-xs uppercase tracking-[0.15em] text-[var(--muted)]">
          {isLoggedIn ? (
            <>
              <button type="button" onClick={() => setView({ v: "profile" })} className="hidden max-w-[10rem] truncate normal-case tracking-normal hover:text-[var(--foreground)] sm:inline">
                {name || "Profile"}
              </button>
              <button type="button" onClick={() => setView({ v: "settings" })} aria-label="Settings" title="Settings" className="text-base leading-none hover:text-[var(--foreground)]">
                ⚙
              </button>
              <form action={signOut}>
                <button type="submit" className="hover:text-[var(--foreground)]">Log out</button>
              </form>
            </>
          ) : (
            <Link href="/login" className="hover:text-[var(--foreground)]">Log in</Link>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pb-40 sm:px-8">
        {showActions && (
          <>
            {isLoggedIn && <ScreenBar title="Cards" switchTo="Cosmos" onSwitch={() => setView({ v: "cosmos" })} />}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {CARDS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => openCard(c.key)}
                  className="group flex min-h-[9rem] flex-col justify-end rounded-xl border border-[var(--line)] p-6 text-left transition hover:border-[var(--foreground)] sm:min-h-[13rem]"
                  style={c.color ? { borderTop: `3px solid ${c.color}` } : undefined}
                >
                  <span className="text-2xl font-semibold tracking-tight">{c.title}</span>
                  <span className="mt-1 text-sm text-[var(--muted)]">{c.line}</span>
                </button>
              ))}
            </div>
            <nav className="mt-6 flex justify-center gap-6 text-xs uppercase tracking-[0.2em] text-[var(--muted)]">
              {!isLoggedIn && (
                <button type="button" onClick={needLogin} className="hover:text-[var(--foreground)]">
                  ✦ Cosmos
                </button>
              )}
              <button type="button" onClick={() => (isLoggedIn ? setView({ v: "connections" }) : needLogin())} className="hover:text-[var(--foreground)]">
                Connections{asked > 0 && <span className="ml-1 rounded-full bg-[var(--foreground)] px-1.5 text-[var(--background)]">{asked}</span>}
              </button>
              {isLoggedIn && (
                <button type="button" onClick={() => setView({ v: "profile" })} className="hover:text-[var(--foreground)] sm:hidden">
                  Profile
                </button>
              )}
            </nav>
          </>
        )}
        {view.v === "edit" && <Editor key={view.key} kind={view.kind} entry={view.entry} go={go} flash={flash} onSaved={() => setReloadKey((k) => k + 1)} />}
        {view.v === "read" && <Reader entry={view.entry} go={go} loggedIn={isLoggedIn} flash={flash} />}
        {view.v === "mine" && <MineList key={JSON.stringify(view)} go={go} initialQ={view.q} initial={view.f} reloadKey={reloadKey} />}
        {view.v === "notes" && <NotesList key={JSON.stringify(view)} go={go} initialQ={view.q} initial={view.f} reloadKey={reloadKey} />}
        {view.v === "person" && <PersonView key={view.id} id={view.id} go={go} loggedIn={isLoggedIn} flash={flash} />}
        {view.v === "connections" && <ConnectionsView go={go} onCount={setAsked} />}
        {view.v === "profile" && <ProfileView go={go} flash={flash} onName={setName} onSettings={() => setView({ v: "settings" })} />}
        {view.v === "settings" && <SettingsView go={go} />}
        {showCosmos && (
          <section>
            <ScreenBar title="Your cosmos" switchTo="Cards" onSwitch={() => setView({ v: "actions" })} onClose={homeIsCosmos ? undefined : go.home} />
            <Cosmos
              entries={mine}
              onOpen={go.open}
              labels={settings.labels}
              links={links}
              filters={settings.cosmos}
              onFilters={(cosmos) => setSettings({ cosmos })}
              onSeeAll={(q) => setView({ v: "mine", q })}
              onToggleLabels={() => setSettings({ labels: !settings.labels })}
              actions={
                <div className="flex max-w-full gap-1.5 overflow-x-auto text-[11px] [scrollbar-width:none] sm:flex-wrap sm:justify-center">
                  {CARDS.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => openCard(c.key)}
                      className="shrink-0 rounded-full border border-white/25 bg-black/60 px-3 py-1.5 text-white/85 hover:border-white/60 hover:text-white"
                      style={c.color ? { borderColor: c.color } : undefined}
                    >
                      {c.title}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setView({ v: "connections" })}
                    className="shrink-0 rounded-full border border-white/25 bg-black/60 px-3 py-1.5 text-white/85 hover:border-white/60 hover:text-white"
                  >
                    Connections{asked > 0 && <span className="ml-1 rounded-full bg-white px-1.5 text-black">{asked}</span>}
                  </button>
                </div>
              }
            />
          </section>
        )}
      </main>

      {/* Sage AI: always there. Type or talk. */}
      <footer className="fixed inset-x-0 bottom-0 border-t border-[var(--line)] bg-[var(--background)]/95 backdrop-blur">
        <div className="mx-auto max-w-4xl px-4 py-3 sm:px-8">
          {(reply || sending) && <p className="mb-2 max-h-32 overflow-y-auto whitespace-pre-wrap text-sm text-[var(--muted)]">{reply || "..."}</p>}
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
              className="min-w-0 flex-1 rounded-full border border-[var(--line)] px-4 py-2.5 outline-none focus:border-[var(--foreground)]"
            />
            <button
              type="button"
              onClick={toggleMic}
              aria-label={listening ? "Stop listening" : "Talk to Sage"}
              aria-pressed={listening}
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border ${listening ? "border-red-500 bg-red-500 text-white" : "border-[var(--line)] hover:border-[var(--foreground)]"}`}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </button>
          </form>
          <div className="mt-1.5 flex justify-end">
            <button type="button" onClick={() => setDict("open")} className="text-[10px] uppercase tracking-[0.2em] text-[var(--muted)] opacity-60 hover:opacity-100">
              Dictionary
            </button>
          </div>
        </div>
      </footer>

      {dict !== "closed" && <DictionaryPopup minimized={dict === "min"} onMinimize={() => setDict("min")} onRestore={() => setDict("open")} onClose={() => setDict("closed")} />}
    </div>
  );
}

// The top of the Cards and Cosmos screens: the same ⇄ in the same spot on
// both, so flipping between them is one tap each way. × goes home when home
// is the other screen.
function ScreenBar({ title, switchTo, onSwitch, onClose }: { title: string; switchTo: string; onSwitch: () => void; onClose?: () => void }) {
  return (
    <div className="mb-3 flex items-center gap-1">
      <h2 className="text-sm font-semibold uppercase tracking-[0.2em]">{title}</h2>
      <button
        type="button"
        onClick={onSwitch}
        aria-label={`Switch to ${switchTo}`}
        title={`Switch to ${switchTo}`}
        className="ml-auto flex items-center gap-1.5 rounded-full border border-[var(--line)] px-3 py-1 text-xs uppercase tracking-[0.15em] text-[var(--muted)] hover:border-[var(--foreground)] hover:text-[var(--foreground)]"
      >
        <span className="text-base leading-none">⇄</span> {switchTo}
      </button>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Close" className="px-2 text-xl leading-none text-[var(--muted)] hover:text-[var(--foreground)]">
          ×
        </button>
      )}
    </div>
  );
}
