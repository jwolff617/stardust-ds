// Reading the one search box over the universe. Plain words go to ranked
// search. A few words also narrow, but only when the whole search is made
// of them ("shared events this week"), so "class notes" or "see you soon"
// stay plain words:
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
  [/\b(shared)\b/g, "shared"],
  [/\b(public|notes?)\b/g, "note"],
];
const WHEN: [RegExp, When][] = [
  [/\b(this week|next 7 days|week)\b/g, "week"],
  [/\b(upcoming|coming up|soon)\b/g, "upcoming"],
  [/\b(archived|archive)\b/g, "archived"],
];
const RING_ONLY: Record<string, Ring> = {
  stardust: "stardust", family: "people", friends: "people", community: "play", hobbies: "play",
  work: "work", school: "work", home: "home",
};

// Words that can stand with filter words and still count as "all filters".
const FILTERISH = /\b(thoughts?|people|persons?|places?|events?|meetups?|orgs?|groups?|resources?|near me|nearby|close by|around me|near here|stardust|family|friends|community|hobbies|work|school|home|my|me|the|all|and|in|on|of)\b/g;

export function readQuery(q: string): CosmosQuery {
  const plain = q.trim().toLowerCase();
  if (!plain) return { words: "", who: null, when: "open", ring: null, near: false };
  let text = ` ${plain} `;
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
  // Mixed with other words, filter words are just words.
  if (text.replace(FILTERISH, " ").trim()) return { words: plain, who: null, when: "open", ring: null, near: /\b(near me|nearby|close by|around me|near here)\b/.test(plain) };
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
export const SUGGESTIONS = ["Thoughts", "This week", "Events", "People", "Places", "Near me"] as const;
