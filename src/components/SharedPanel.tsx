"use client";

import { useCallback, useEffect, useState } from "react";
import type { Entry, SharedInfo } from "@/lib/entries";
import { api, when } from "./shared";

// Under a shared card: who's on it, and the replies. The owner invites
// from their matches and can remove people; a member can leave.
export function SharedPanel({ entry, flash, onLeft }: { entry: Entry; flash: (t: string) => void; onLeft?: () => void }) {
  const [info, setInfo] = useState<SharedInfo | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<SharedInfo>(`/api/entries/${entry.id}/shared`)
      .then(setInfo)
      .catch((e) => setError(e.message));
  }, [entry.id]);
  useEffect(() => {
    load();
  }, [load, entry.updatedAt]);

  async function act(body: Record<string, string>, done?: string) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/entries/${entry.id}/shared`, { method: "POST", body: JSON.stringify(body) });
      if (done) flash(done);
      load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!info) return error ? <p className="mt-4 text-sm text-[var(--muted)]">{error}</p> : null;
  const owner = entry.mine;
  // Who wrote what: once more than one person has written on the card, each
  // run of lines shows its writer's name.
  const writers = new Set(info.lines.filter((l) => l.text.trim()).map((l) => l.author?.id ?? "?"));
  return (
    <div className="mt-4 border-t border-[var(--line)] pt-3">
      {writers.size > 1 && (
        <div className="mb-4">
          <h4 className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Who wrote what</h4>
          <div className="mt-2 flex flex-col text-sm leading-relaxed">
            {info.lines.map((l, i) => {
              const prev = info.lines.slice(0, i).reverse().find((x) => x.text.trim());
              const name = l.text.trim() && (!prev || prev.author?.id !== l.author?.id) ? (l.author?.name ?? "Someone") : "";
              return (
                <div key={i} className="grid grid-cols-[6rem_1fr] gap-3">
                  <span className="truncate pt-0.5 text-xs text-[var(--muted)]">{name}</span>
                  <span className="whitespace-pre-wrap">{l.text || "\u00a0"}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <h4 className="text-[11px] uppercase tracking-wider text-[var(--muted)]">On this card</h4>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-full bg-[var(--soft)] px-2.5 py-0.5">{info.owner.name} · made it</span>
        {info.members.map((m) => (
          <span key={m.id} className="flex items-center gap-1 rounded-full border border-[var(--line)] px-2.5 py-0.5">
            {m.name}
            {owner && (
              <button type="button" aria-label={`Remove ${m.name}`} disabled={busy} onClick={() => act({ remove: m.id }, `${m.name} is off this card.`)} className="text-[var(--muted)] hover:text-red-600">
                ×
              </button>
            )}
          </span>
        ))}
        {owner && info.canInvite.length > 0 && (
          <select
            aria-label="Invite someone"
            value=""
            disabled={busy}
            onChange={(e) => e.target.value && act({ invite: e.target.value }, "Invited. It's on their Connections page.")}
            className="rounded-full border border-dashed border-[var(--line)] bg-transparent px-2 py-0.5 text-[var(--muted)]"
          >
            <option value="">+ Invite a match</option>
            {info.canInvite.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}
        {owner && info.canInvite.length === 0 && info.members.length === 0 && (
          <span className="text-[var(--muted)]">You can invite people you&apos;ve matched with (both tapped Connect).</span>
        )}
        {!owner && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await act({ remove: info.you }, "You left the card.")) onLeft?.();
            }}
            className="ml-auto text-[var(--muted)] underline underline-offset-2 hover:text-[var(--foreground)]"
          >
            Leave
          </button>
        )}
      </div>

      <h4 className="mt-4 text-[11px] uppercase tracking-wider text-[var(--muted)]">Replies</h4>
      <ul className="mt-1 flex flex-col gap-2">
        {info.replies.length === 0 && <p className="text-xs text-[var(--muted)]">No replies yet.</p>}
        {info.replies.map((r) => (
          <li key={r.id} className="rounded-lg bg-[var(--soft)] px-3 py-2 text-sm">
            <span className="text-xs text-[var(--muted)]">
              {r.author.name} · {when(r.createdAt)}
              {(r.mine || owner) && (
                <button type="button" onClick={() => act({ deleteReply: r.id })} className="ml-2 hover:text-red-600">
                  remove
                </button>
              )}
            </span>
            <p className="whitespace-pre-wrap">{r.body}</p>
          </li>
        ))}
      </ul>
      <form
        className="mt-2 flex items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act({ reply: text })) setText("");
        }}
      >
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={5000} placeholder="Reply" className="min-w-0 flex-1 resize-y rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm outline-none focus:border-[var(--foreground)]" />
        <button type="submit" disabled={busy || !text.trim()} className="rounded-full border border-[var(--line)] px-4 py-2 text-sm disabled:opacity-40">
          Send
        </button>
      </form>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
