"use client";

import { useEffect, useState } from "react";

type Entry = { id: string; term: string; body: string; partOfSpeech: string };

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

// The Stardust Dictionary in a window over the page, about three
// quarters of the screen. X closes it; minimize keeps your page and
// leaves a small tab to bring it back.
export function DictionaryPopup({
  minimized,
  onMinimize,
  onRestore,
  onClose,
}: {
  minimized: boolean;
  onMinimize: () => void;
  onRestore: () => void;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const [letter, setLetter] = useState("");
  const [items, setItems] = useState<Entry[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page) });
    if (letter) params.set("letter", letter);
    fetch(`/api/stardust-dictionary?${params}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        setItems(data.items ?? []);
        setTotalPages(data.totalPages ?? 1);
        if (letter) {
          setLetter("");
          setPage(data.page ?? 1);
        }
        setLoading(false);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [page, letter]);

  useEffect(() => {
    if (minimized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setPage((p) => Math.min(totalPages, p + 1));
      if (e.key === "ArrowLeft") setPage((p) => Math.max(1, p - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [minimized, onClose, totalPages]);

  if (minimized) {
    return (
      <button
        type="button"
        onClick={onRestore}
        className="fixed bottom-4 left-4 z-50 rounded-full border border-[var(--line)] bg-[var(--background)] px-4 py-2 text-sm tracking-widest shadow-lg"
      >
        DICTIONARY ▴
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Stardust Dictionary"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[80vh] w-full max-w-5xl flex-col rounded-lg border border-[var(--line)] bg-[var(--background)] text-[var(--foreground)] shadow-2xl sm:h-[75vh] sm:w-[75vw]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--line)] px-5 py-3">
          <h2 className="text-sm font-semibold">Stardust Dictionary</h2>
          <button type="button" onClick={onMinimize} aria-label="Minimize" className="ml-auto px-2 text-lg text-[var(--muted)] hover:text-[var(--foreground)]">
            –
          </button>
          <button type="button" onClick={onClose} aria-label="Close" className="px-2 text-lg text-[var(--muted)] hover:text-[var(--foreground)]">
            ×
          </button>
        </div>

        <div className="flex flex-wrap gap-x-2 gap-y-1 border-b border-[var(--line)] px-5 py-2 text-xs">
          {LETTERS.map((l) => (
            <button key={l} type="button" onClick={() => setLetter(l)} className="text-[var(--muted)] hover:text-[var(--foreground)]">
              {l}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading && items.length === 0 ? (
            <p className="text-sm opacity-50">Opening the dictionary...</p>
          ) : items.length === 0 ? (
            <p className="text-sm opacity-60">Nothing here yet.</p>
          ) : (
            <dl className="flex flex-col gap-4">
              {items.map((e) => (
                <div key={e.id}>
                  <dt>
                    <span className="font-semibold">{e.term}</span>
                    <span className="ml-2 text-[11px] uppercase tracking-wider text-[var(--muted)]">{e.partOfSpeech}</span>
                  </dt>
                  <dd className="mt-1 text-sm leading-relaxed text-[var(--muted)]">{e.body}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--line)] px-5 py-3 text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="disabled:opacity-30">
            ← Previous
          </button>
          <span className="opacity-60">
            Page {page} of {totalPages}
          </span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="disabled:opacity-30">
            Next →
          </button>
        </div>
      </div>
    </div>
  );
}
