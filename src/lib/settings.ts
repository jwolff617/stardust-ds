"use client";

import { useCallback, useSyncExternalStore } from "react";
import { NO_COSMOS_FILTERS, cleanFilters, type CosmosFilters } from "./cosmos-layout";

// Your settings, saved in this browser. Theme keeps its own key so the
// script in layout.tsx can set it before the page paints.

export const THEMES = ["light", "dark", "device"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_LABELS: Record<Theme, string> = { light: "Light", dark: "Dark", device: "Match my device" };

export const HOMES = ["actions", "cosmos"] as const;
export type HomeScreen = (typeof HOMES)[number];
export const HOME_LABELS: Record<HomeScreen, string> = { actions: "Actions", cosmos: "Cosmos" };

export type Settings = { theme: Theme; home: HomeScreen; labels: boolean; cosmos: CosmosFilters };
export const DEFAULT_SETTINGS: Settings = { theme: "light", home: "actions", labels: true, cosmos: NO_COSMOS_FILTERS };

const KEY = "stardust.settings";
const THEME_KEY = "stardust.theme";
const listeners = new Set<() => void>();
let cache: Settings | null = null;

function read(): Settings {
  if (cache) return cache;
  let s: Settings = { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    if (HOMES.includes(raw.home as HomeScreen)) s.home = raw.home as HomeScreen;
    if (typeof raw.labels === "boolean") s.labels = raw.labels;
    // The cosmos remembers your last Who, What and Ring.
    s.cosmos = cleanFilters(raw.cosmos);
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
