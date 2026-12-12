"use client";

import { useEffect, useRef, useState } from "react";
import { TYPE_LABELS, type CardType } from "@/lib/cards";
import type { Entry, Links } from "@/lib/entries";
import { EntryRow, api } from "./shared";

type Name = { id: string; title: string; type: CardType };

// The writing box, with @ to mention one of your people, places, events,
// orgs, or resources. Type @ and a few letters; pick one, or keep typing.
export function MentionTextarea({ value, onChange, placeholder, className, enabled }: { value: string; onChange: (v: string) => void; placeholder: string; className: string; enabled: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [names, setNames] = useState<Name[] | null>(null);
  const [token, setToken] = useState<{ start: number; text: string; top: number } | null>(null);
  const [pick, setPick] = useState(0);

  // Load your names the first time you type @.
  useEffect(() => {
    if (!enabled || !token || names) return;
    api<Name[]>("/api/links?names=1").then(setNames).catch(() => setNames([]));
  }, [enabled, token, names]);

  function readToken(el: HTMLTextAreaElement) {
    const before = el.value.slice(0, el.selectionStart);
    const m = /(^|[\s(])@([^@\n]{0,40})$/.exec(before);
    // Which line the cursor is on, roughly, wrapping included, so the list
    // opens just under it.
    const style = getComputedStyle(el);
    const lineH = parseFloat(style.lineHeight) || 26;
    const perLine = Math.max(10, Math.floor(el.clientWidth / (parseFloat(style.fontSize) * 0.52)));
    const lines = before.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
    const top = Math.min(el.offsetTop + lines * lineH - el.scrollTop + 6, el.offsetTop + el.clientHeight);
    setToken(m ? { start: before.length - m[2].length - 1, text: m[2], top } : null);
    setPick(0);
  }

  const t = token?.text.toLowerCase() ?? "";
  const matches = token && names ? names.filter((n) => n.title.toLowerCase().startsWith(t) || (t.length >= 2 && n.title.toLowerCase().includes(t))).slice(0, 6) : [];
  // Hide once what you typed is already a full name and you've moved on.
  const open = Boolean(token) && matches.length > 0 && !(matches.length === 1 && matches[0].title.toLowerCase() === t);

  function choose(n: Name) {
    const el = ref.current;
    if (!el || !token) return;
    const end = token.start + 1 + token.text.length;
    const next = `${value.slice(0, token.start)}@${n.title} ${value.slice(end)}`;
    onChange(next);
    setToken(null);
    const caret = token.start + n.title.length + 2;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  }

  return (
    <div className="relative flex flex-1 flex-col">
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          if (enabled) readToken(e.target);
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "Escape") {
            e.preventDefault(); // closes the list, not the card
            return setToken(null);
          }
          if (!["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(e.key)) return;
          e.preventDefault();
          if (e.key === "ArrowDown") setPick((p) => (p + 1) % matches.length);
          else if (e.key === "ArrowUp") setPick((p) => (p - 1 + matches.length) % matches.length);
          else choose(matches[pick]);
        }}
        onBlur={() => setTimeout(() => setToken(null), 150)}
        placeholder={placeholder}
        className={className}
      />
      {open && (
        <ul role="listbox" aria-label="Mention" style={{ top: token?.top }} className="absolute left-0 z-10 w-64 overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--background)] text-sm shadow-lg">
          {matches.map((n, i) => (
            <li key={n.id} role="option" aria-selected={i === pick}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(n);
                }} className={`flex w-full items-center justify-between px-3 py-2 text-left ${i === pick ? "bg-[var(--soft)]" : ""}`}>
                <span className="truncate">@{n.title}</span>
                <span className="ml-2 shrink-0 text-[10px] uppercase tracking-wider text-[var(--muted)]">{TYPE_LABELS[n.type]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Under a saved card: what it @mentions, and (for a person, place, and so
// on) everything that mentions it.
export function LinkLists({ entry, onOpen, version }: { entry: Entry; onOpen: (e: Entry) => void; version: string }) {
  const [links, setLinks] = useState<Links | null>(null);
  useEffect(() => {
    let live = true;
    api<Links>(`/api/entries/${entry.id}/links`).then((l) => live && setLinks(l)).catch(() => {});
    return () => {
      live = false;
    };
  }, [entry.id, version]);
  if (!links || (links.mentions.length === 0 && links.mentionedIn.length === 0 && entry.type === "thought")) return null;
  return (
    <div className="mt-4 border-t border-[var(--line)] pt-3">
      {links.mentions.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] uppercase tracking-wider text-[var(--muted)]">Mentions</span>
          {links.mentions.map((m) => (
            <button key={m.id} type="button" onClick={() => onOpen(m)} className="rounded-full border border-[var(--line)] px-2.5 py-0.5 text-xs hover:border-[var(--foreground)]">
              @{m.title}
            </button>
          ))}
        </div>
      )}
      {entry.type !== "thought" && (
        <>
          <h4 className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Mentioned in</h4>
          {links.mentionedIn.length === 0 ? (
            <p className="mt-1 text-xs text-[var(--muted)]">Nothing yet. Write @{entry.title} in any journal or note and it shows here.</p>
          ) : (
            <ul className="mt-1 flex flex-col">
              {links.mentionedIn.map((e) => (
                <EntryRow key={e.id} e={e} onOpen={() => onOpen(e)} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
