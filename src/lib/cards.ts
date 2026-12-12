// What a card is, and how a search is read. Safe on client and server.

import { RINGS, type Ring } from "./entries";

export const CARD_TYPES = ["thought", "person", "place", "event", "org", "resource"] as const;
export type CardType = (typeof CARD_TYPES)[number];
export const TYPE_LABELS: Record<CardType, string> = {
  thought: "Thought",
  person: "Person",
  place: "Place",
  event: "Event",
  org: "Org",
  resource: "Resource",
};
export const TYPE_HINTS: Record<CardType, string> = {
  thought: "Plain writing.",
  person: "Someone in your life. Private or shared only, never public.",
  place: "A neighborhood, a city, or an exact address.",
  event: "Something with a date.",
  org: "A group, business, or organization.",
  resource: "Something you have to give, or something you need.",
};
export const isCardType = (t: unknown): t is CardType => typeof t === "string" && (CARD_TYPES as readonly string[]).includes(t);

export const HAVE_NEED = ["have", "need"] as const;
export type HaveNeed = (typeof HAVE_NEED)[number];
export const isHaveNeed = (v: unknown): v is HaveNeed => v === "have" || v === "need";

export const WHENS = ["open", "upcoming", "week", "archived", "all"] as const;
export type When = (typeof WHENS)[number];
export const WHEN_LABELS: Record<When, string> = { open: "Any time", upcoming: "Upcoming", week: "This week", archived: "Archived", all: "Everything" };
export const isWhen = (w: unknown): w is When => typeof w === "string" && (WHENS as readonly string[]).includes(w);

// ---- Reading a search ----

const STOP = new Set(
  "a an and are as at be but by for from has have i in is it its me my of on or our so that the their them then there these they this to was we were what when where which who will with you your about into just".split(" "),
);
// "have" and "need" are stop-ish in English but mean a lot here.
STOP.delete("have");

// Words that name a type. Alone they filter; mixed with other words they boost.
const TYPE_WORDS: Record<string, CardType> = {
  person: "person", persons: "person", people: "person", friend: "person", friends: "person",
  place: "place", places: "place", spot: "place", spots: "place",
  event: "event", events: "event", meetup: "event", meetups: "event",
  org: "org", orgs: "org", organization: "org", organizations: "org", group: "org", groups: "org", business: "org", businesses: "org",
  resource: "resource", resources: "resource",
  thought: "thought", thoughts: "thought",
};

// Words that point at a ring. Kept as words, and boost that ring.
const RING_WORDS: Record<string, Ring> = {
  soul: "stardust", love: "stardust", meaning: "stardust", spirit: "stardust", stardust: "stardust", faith: "stardust",
  family: "people", friend: "people", friends: "people", kids: "people", partner: "people",
  community: "play", hobby: "play", hobbies: "play", play: "play", music: "play", sports: "play", art: "play",
  work: "work", job: "work", jobs: "work", school: "work", class: "work", career: "work",
  home: "home", food: "home", housing: "home", rent: "home", health: "home", body: "home", money: "home", sleep: "home",
};

// A few words people use for the same thing. Each word finds the others.
const SAME: string[][] = [
  ["bike", "bicycle", "cycling"],
  ["car", "auto", "vehicle"],
  ["job", "work", "employment", "hiring"],
  ["food", "groceries", "meal", "meals"],
  ["house", "housing", "apartment", "shelter"],
  ["doctor", "clinic", "medical"],
  ["kid", "kids", "child", "children"],
  ["cafe", "coffee"],
  ["phone", "cell"],
  ["clothes", "clothing", "coat", "coats"],
  ["laptop", "computer"],
  ["ride", "rides", "lift"],
  ["class", "course", "lesson", "lessons"],
  ["walk", "hike", "hiking"],
];
const SAME_MAP = new Map<string, string[]>();
for (const group of SAME) for (const w of group) SAME_MAP.set(w, group.filter((x) => x !== w));

export type ParsedSearch = {
  words: string[]; // each "word|other|spellings", for search_cards
  types: CardType[] | null; // a hard filter, when the search was only type words
  typeHints: CardType[];
  ringHints: Ring[];
  near: boolean; // "near me", "nearby", "close by"
  haveNeed: HaveNeed | null;
};

export function parseSearch(q: string): ParsedSearch {
  let text = q.toLowerCase();
  const near = /\b(near me|nearby|close by|around me|near here)\b/.test(text);
  text = text.replace(/\b(near me|nearby|close by|around me|near here)\b/g, " ");
  const raw = text
    .replace(/[^\p{L}\p{N}'\s-]/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ""))
    .filter((w) => w && w.length <= 40 && !STOP.has(w));
  const seen = new Set<string>();
  const unique = raw.filter((w) => (seen.has(w) ? false : (seen.add(w), true))).slice(0, 12);

  const typeHints = [...new Set(unique.map((w) => TYPE_WORDS[w]).filter(Boolean))];
  const ringHints = [...new Set(unique.map((w) => RING_WORDS[w]).filter(Boolean))].filter((r) => RINGS.includes(r));
  const haveNeed: HaveNeed | null = unique.includes("need") || unique.includes("needs") ? "need" : unique.includes("have") || unique.includes("offer") ? "have" : null;

  // Only type words ("events", "people near me"): show that type, no words.
  const onlyTypes = unique.length > 0 && unique.every((w) => TYPE_WORDS[w]);
  const kept = onlyTypes ? [] : unique.filter((w) => w !== "have");
  const words = kept.map((w) => [w, ...(SAME_MAP.get(w) ?? [])].join("|"));
  return { words, types: onlyTypes ? typeHints : null, typeHints, ringHints, near, haveNeed };
}

// A ring guessed from what someone wrote, for a new card: the first ring word
// wins. Nothing found, no guess.
export function guessRing(text: string): Ring | null {
  for (const w of text.toLowerCase().split(/[^\p{L}]+/u)) if (RING_WORDS[w]) return RING_WORDS[w];
  return null;
}
