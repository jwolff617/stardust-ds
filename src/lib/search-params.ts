import { CARD_TYPES, isWhen, type CardType, type When } from "./cards";
import { RINGS, type Ring, type SearchOpts } from "./entries";

// Read ?q=&type=&ring=&when=&lat=&lng= off a search URL.
export function searchFromUrl(url: string, scope: SearchOpts["scope"]): SearchOpts & { isSearch: boolean } {
  const p = new URL(url).searchParams;
  const list = <T extends string>(key: string, allowed: readonly T[]) => {
    const v = (p.get(key) ?? "").split(",").filter((x): x is T => (allowed as readonly string[]).includes(x));
    return v.length ? v : null;
  };
  const types = list<CardType>("type", CARD_TYPES);
  const rings = list<Ring>("ring", RINGS);
  const w = p.get("when");
  const when: When | undefined = isWhen(w) ? w : undefined;
  const lat = Number(p.get("lat"));
  const lng = Number(p.get("lng"));
  const hasPin = p.has("lat") && p.has("lng") && Number.isFinite(lat) && Number.isFinite(lng);
  const q = p.get("q") ?? "";
  return {
    scope,
    q,
    types,
    rings,
    when,
    lat: hasPin ? lat : null,
    lng: hasPin ? lng : null,
    isSearch: Boolean(q.trim() || types || rings || when || hasPin),
  };
}
