// Reading the one search box over the universe. Plain words go to ranked
// search. A few words also narrow, so the box replaces every filter:
//   who:   mine / private / journal, shared / us, public / notes
//   when:  this week, upcoming / coming up / soon, archived
//   rings: stardust, family, community, work, school, home. Alone they
//          filter; with other words they only boost (search reads them).
//   type words (events, people, places...) and "near me" are read by search.

import type { Kind, Ring } from "./entries";
import type { When } from "./cards";

export type CosmosQuery = { words: string; who: Kind | null; when: When; ring: Ring | null; near: boolean };

const WHO: [RegExp, Kind][] = [
  [/\b(mine|private|only me|journals?)\b/g, "journal"],
  [/\b(shared|us|together)\b/g, "shared"],
  [/\b(public|notes?)\b/g, "note"],
];
const WHEN: [RegExp, When][] = [
  [/\b(this week|next 7 days|week)\b/g, "week"],
  [/\b(upcoming|coming up|soon)\b/g, "upcoming"],
  [/\b(archived|archive|old)\b/g, "archived"],
];
const RING_ONLY: Record<string, Ring> = {
  stardust: "stardust", family: "people", friends: "people", community: "play", hobbies: "play",
  work: "work", school: "work", home: "home",
};

export function readQuery(q: string): CosmosQuery {
  let text = ` ${q.toLowerCase()} `;
  let who: Kind | null = null;
  let when: When = "open";
  for (const [re, k] of WHO) {
    const next = text.replace(re, " ");
    if (next !== text) {
      who = k;
      text = next;
    }
  }
  for (const [re, w] of WHEN) {
    const next = text.replace(re, " ");
    if (next !== text) {
      when = w;
      text = next;
    }
  }
  const near = /\b(near me|nearby|close by|around me|near here)\b/.test(text);
  let words = text.replace(/\s+/g, " ").trim();
  // A ring word alone ("work") shows that ring.
  let ring: Ring | null = null;
  if (RING_ONLY[words]) {
    ring = RING_ONLY[words];
    words = "";
  }
  return { words, who, when, ring, near };
}

// Suggestions under the empty box: tap instead of type.
export const SUGGESTIONS = ["This week", "Events", "People", "Places", "Shared", "Near me"] as const;
