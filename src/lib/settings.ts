"use client";

import { useCallback, useSyncExternalStore } from "react";

// Your settings, saved in this browser. Theme keeps its own key so the
// script in layout.tsx can set it before the page paints.

export const THEMES = ["light", "dark", "device"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_LABELS: Record<Theme, string> = { light: "Light", dark: "Dark", device: "Match my device" };

export type Settings = { theme: Theme; labels: boolean };
export const DEFAULT_SETTINGS: Settings = { theme: "light", labels: true };

const KEY = "stardust.settings";
const THEME_KEY = "stardust.theme";
const listeners = new Set<() => void>();
let cache: Settings | null = null;

function read(): Settings {
  if (cache) return cache;
  let s: Settings = { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    if (typeof raw.labels === "boolean") s.labels = raw.labels;
    const t = localStorage.getItem(THEME_KEY);
    if (THEMES.includes(t as Theme)) s = { ...s, theme: t as Theme };
  } catch {}
  cache = s;
  return s;
}

function applyTheme(t: Theme) {
  const el = document.documentElement;
  if (t === "light") delete el.dataset.theme;
  else el.dataset.theme = t;
}

export function saveSettings(patch: Partial<Settings>) {
  const next = { ...read(), ...patch };
  cache = next;
  try {
    const { theme, ...rest } = next;
    localStorage.setItem(KEY, JSON.stringify(rest));
    localStorage.setItem(THEME_KEY, theme);
  } catch {}
  if (patch.theme) applyTheme(patch.theme);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === THEME_KEY) {
      cache = null;
      l();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

// The server has no settings; it renders the defaults, and the browser
// switches to yours right after.
export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const s = useSyncExternalStore(subscribe, read, () => DEFAULT_SETTINGS);
  const set = useCallback((patch: Partial<Settings>) => saveSettings(patch), []);
  return [s, set];
}
