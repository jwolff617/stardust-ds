"use client";

import { useEffect, useState } from "react";
import { ProfileFields } from "./ProfileFields";
import { archiveCard, archivedCards, deleteCard, getDisplayName, setDisplayName, type ArchivedCard } from "@/app/actions/words";
import { HOTKEY_NUMBERS, type Hotkey } from "@/lib/preferences";
import { usePreferences } from "@/lib/use-preferences";

type Theme = "light" | "dark" | "device";

function readTheme(): Theme {
  try {
    const t = window.localStorage.getItem("stardust.theme");
    return t === "dark" || t === "device" ? t : "light";
  } catch {
    return "light";
  }
}

function applyTheme(theme: Theme) {
  try {
    if (theme === "light") {
      window.localStorage.removeItem("stardust.theme");
      delete document.documentElement.dataset.theme;
    } else {
      window.localStorage.setItem("stardust.theme", theme);
      document.documentElement.dataset.theme = theme;
    }
  } catch {
    if (theme !== "light") document.documentElement.dataset.theme = theme;
  }
}

// Opened by typing "settings" to Sage. Light or dark, and hotkeys 1 to 9.
export function Settings({
  isLoggedIn,
  privateProfileId,
}: {
  isLoggedIn: boolean;
  privateProfileId: string | null;
}) {
  const [theme, setTheme] = useState<Theme>(() => (typeof window === "undefined" ? "light" : readTheme()));
  const { prefs, loaded, update } = usePreferences(isLoggedIn);
  const hotkeys = prefs.hotkeys ?? {};

  function setHotkey(n: string, change: Partial<Hotkey>) {
    update((p) => {
      const next = { ...(p.hotkeys ?? {}) };
      const merged: Hotkey = { ...next[n], ...change, meaning: change.meaning ?? next[n]?.meaning ?? "" };
      delete merged.dictionaryId;
      // A new name in Settings: it no longer points at the noun picked on the home screen.
      if (change.meaning !== undefined && change.meaning !== next[n]?.meaning) {
        delete merged.kind;
        delete merged.id;
      }
      if (!merged.meaning.trim()) delete next[n];
      else next[n] = merged;
      return { ...p, hotkeys: next };
    });
  }

  return (
    <div className="flex flex-col gap-8 pr-6">
      <div>
        <h2 className="mb-3 text-sm font-semibold">Screen</h2>
        <div className="flex gap-2">
          {(["light", "dark", "device"] as Theme[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTheme(t);
                applyTheme(t);
              }}
              aria-pressed={theme === t}
              className={`rounded-full border px-4 py-1 text-sm ${theme === t ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]" : "border-[var(--line)]"}`}
            >
              {t === "light" ? "White" : t === "dark" ? "Black" : "Match my device"}
            </button>
          ))}
        </div>
      </div>

      {isLoggedIn && <NameSetting />}

      {isLoggedIn && <ArchivedCards />}

      {privateProfileId && (
        <div>
          <h2 className="mb-1 text-sm font-semibold">Private</h2>
          <p className="mb-3 text-sm opacity-70">Only you see these: your name, email, birthday, anything else.</p>
          <div className="light-card rounded p-2">
            <ProfileFields dictionaries={[{ id: privateProfileId, name: "Private" }]} />
          </div>
        </div>
      )}

      <div>
        <h2 className="mb-1 text-sm font-semibold">Hotkeys</h2>
        <p className="mb-4 text-sm opacity-70">
          Give a number one of your words: a journal, a group, an organization, an idea. Then &ldquo;4. new entry ...&rdquo; goes straight there.
        </p>
        {!isLoggedIn ? (
          <p className="text-sm opacity-60">Log in to set hotkeys.</p>
        ) : !loaded ? (
          <p className="text-sm opacity-60">Loading...</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {HOTKEY_NUMBERS.map((n) => {
              const h = hotkeys[n];
              return (
                <li key={n} className="grid grid-cols-[2rem_1fr] items-center gap-2">
                  <span className="text-xl font-semibold">{n}</span>
                  <input
                    value={h?.meaning ?? ""}
                    onChange={(e) => setHotkey(n, { meaning: e.target.value })}
                    placeholder="A word of yours, like: Playbound City"
                    aria-label={`Hotkey ${n} meaning`}
                    className="min-w-0 border-b border-[var(--line)] py-1 outline-none placeholder:opacity-30"
                  />
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}

// Archived cards: bring one back to Cards, or delete it for good.
function ArchivedCards() {
  const [cards, setCards] = useState<ArchivedCard[] | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    archivedCards().then(setCards).catch(() => setCards([]));
  }, []);
  const drop = (id: string) => setCards((list) => (list ?? []).filter((c) => c.id !== id));
  return (
    <div>
      <h2 className="mb-1 text-sm font-semibold">Archived cards</h2>
      {cards === null ? (
        <p className="text-sm opacity-60">Loading...</p>
      ) : cards.length === 0 ? (
        <p className="text-sm opacity-60">None. Archive a card from Cards and it waits here.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-[var(--line)]">
          {cards.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{c.word}</span>
              <button
                type="button"
                className="text-xs underline opacity-70 hover:opacity-100"
                onClick={async () => {
                  try {
                    await archiveCard(c.id, false);
                    drop(c.id);
                    setNote(`"${c.word}" is back in Cards.`);
                  } catch (e) {
                    setNote((e as Error).message);
                  }
                }}
              >
                Restore
              </button>
              <button
                type="button"
                aria-label={`Delete ${c.word}`}
                className="px-1 text-base leading-none opacity-70 hover:opacity-100"
                onClick={async () => {
                  if (!window.confirm(`Send the card "${c.word}" into the black hole? It can't come back.`)) return;
                  try {
                    await deleteCard(c.id);
                    drop(c.id);
                  } catch (e) {
                    setNote((e as Error).message);
                  }
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="mt-1 text-xs opacity-70">{note}</p>}
    </div>
  );
}

// Your name: what other sparks see on your words and messages.
function NameSetting() {
  const [name, setName] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    getDisplayName()
      .then((n) => {
        setName(n);
        setSaved(n);
      })
      .catch(() => setName(""));
  }, []);

  if (name === null) return null;
  return (
    <div>
      <h2 className="mb-1 text-sm font-semibold">Your name</h2>
      <p className="mb-3 text-sm opacity-70">What other sparks see on your words, groups, and messages. Shows under STARDUST.</p>
      <form
        className="flex items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await setDisplayName(name);
            setSaved(name.trim());
            setNote("Saved. It shows under STARDUST next time the page loads.");
          } catch (err) {
            setNote((err as Error).message);
          }
        }}
      >
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setNote("");
          }}
          maxLength={60}
          aria-label="Your name"
          className="min-w-0 flex-1 border-b border-[var(--line)] py-1 outline-none"
        />
        {name.trim() !== saved && (
          <button type="submit" className="rounded-full border border-[var(--foreground)] px-4 py-0.5 text-sm">
            Save
          </button>
        )}
      </form>
      {note && <p className="mt-1 text-xs opacity-70">{note}</p>}
    </div>
  );
}
