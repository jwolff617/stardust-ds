# Cards, search, settings and cosmos views (plan and build, 2026-12-11)

## Status (end of 2026-12-11)

- **Live on main:** step 1 (Settings page, labels on/off, cosmos action bar, home can be the cosmos).
- **Built and tested on branch `cards`, waiting on migrations:** card types, ranked search,
  mentions, the four cosmos views, shared cards, Sage AI support for all of it.
- **To go live:** run `0065_card_types_and_search.sql`, `0066_mentions.sql`,
  `0067_shared_cards.sql` in the Supabase SQL editor, in that order. All three only add things.
  Then merge `cards` into main and push. Tested on a full local copy of the database
  (all 67 migrations from scratch), two test accounts, and a production build.

## What changed from the plan while building

- Search scoring is a points system in `search_cards()` (0065). Words up to 45 points
  (share of words found with endings, title hits, exact words, typos, part-words), intent
  up to 14 (you named a type like "events" or a ring like "work"), near up to 15, time up to 16
  (fresh cards, events in the next two weeks; events already over lose points), trust in
  public search (+6 from a match, -10 per report). A short list of same-meaning words
  (bike/bicycle, job/work/hiring, food/groceries...) lives in `src/lib/cards.ts`.
- Places: "Neighborhood, city" first (suggested from your earlier places), "Add an exact
  address" is a link. Pins come from "Find on map" (OpenStreetMap, asked from our server)
  or "Use where I am". Events also keep a "Where" (neighborhood).
- Cosmos filters (changed 2026-12-11 at Sage's call): one galaxy, stars never move. The cosmos
  asks the card's three questions: Who (tap Only me / Shared / Public in the legend), What
  (All, Thoughts, People, Places, Events, Orgs, Resources) and Ring (tap a ring's name, or the
  dropdown), plus a search (⌕). Matches light up, the rest fade to dust. What sets brightness:
  time to archive, nearness, how soon, how often mentioned, needs over haves; a search makes it
  match strength, and the top matches list under the galaxy. A "Showing … ✕" line clears it
  all. The cosmos remembers your last choices. ⇄ Cards / ⇄ Cosmos sits in the same spot on both
  screens. Cards shared with you sit on the Shared arm. Aa hides only the five ring names.
- Shared cards: invite only people you've matched with. Members read and reply; only the
  owner edits. They show under Connections → Shared with you, and in Search mine.

---


Goal: bring back the best of 1.0 (people, places, events, orgs, resources, collabs)
without bringing back 1.0's weight. Rule: each card gets **one more choice**, and each
choice adds **at most one small field**. Search and the cosmos views come out of that
for free.

## 1. A card answers three questions

| Question | Choices | Exists now? |
|---|---|---|
| Who sees it? | Journal (me) · Shared (me + people I invite) · Note (everyone) | journal/note yes, shared is new |
| What part of life? | the 5 rings: Stardust, Family & friends, Community & hobbies, Work & school, Home & basic needs | yes |
| What is it? | Thought (default) · Person · Place · Event · Org · Resource | new |

"Thought" is the default, so writing stays one tap: title, body, save. The type is a row
of six small chips in the editor, same as the ring chips.

## 2. One small field per type

| Type | Extra field | Why it helps |
|---|---|---|
| Thought | none | plain journal or note |
| Person | none (title is the name) | gathers everything you wrote about them |
| Place | place name + optional pin (tap a map or "use my location") | map view |
| Event | date and time (end optional); time frame defaults to "ends after the event" | time view, "what's coming up" |
| Org | link (website) | find orgs by ring |
| Resource | Have or Need + optional link | Resource Match: my Needs vs. public Haves |

Privacy rules that come with the types:
- Person cards are journal or shared only. No public notes about a person (protects
  people who never joined). Your own profile already covers "public me."
- Public Place pins are stored rounded to the neighborhood (about 1 km). Exact pins only
  on journal and shared cards. No home addresses in public.

## 3. Mentions (the 1.0 power, kept small)

In any card body, type `@` and pick one of your Person, Place, Org or Event cards. Saving
records the link. Opening the Person card shows **"Mentioned in"**: every journal and
note that names them, newest first. That one feature is most of what made 1.0 useful,
and it's what makes search and Sage smart.

## 4. Search

One search box, with filter chips under it (all optional):
- **Who sees it:** Mine · Shared · Public
- **Type:** the six types
- **Ring:** the five rings
- **When:** Upcoming (events) · This week · Archived

Under the hood: Postgres full-text search (ranked, handles word endings) in place of
today's plain text match, plus the filters above as columns. No new service.

Sage gets the same filters as tool options, so it can answer:
- "Who did I meet at the cafe?" → Person cards mentioned in entries that mention the cafe Place.
- "What's coming up this week?" → Events, next 7 days.
- "Anyone have a bike?" → public Resource cards, Have, matching "bike".
- "Where's that note about the food bank?" → full-text, type Place/Org.

## 5. Cosmos views

Same canvas, same stars, same drag/zoom. A small switch at the top picks how stars are
placed. Only the placement math changes.

| View | Stars | Layout |
|---|---|---|
| **Spiral** (default) | all cards | today's galaxy: rings, two arms |
| **Places** | Place cards (+ cards that mention them) | stars at real map positions, no map tiles (private, no outside requests); optional faint street map later |
| **Time** | Event cards | a spiral calendar: one turn = one month, today at the front, future outward |
| **People** | Person cards | each person a star, cards that mention them orbit it; lines between people mentioned together |
| **Resources** | Resource cards | two arms: Have and Need (same idea as journal/note arms) |

## 6. Settings (one page, gear icon in Profile)

- Theme: Device · Light · Dark (CSS already exists)
- Home screen: Actions (the four cards) · Cosmos
- Cosmos labels: On · Off
- Cosmos starting view: Spiral · Places · Time · People · Resources

## 7. Cosmos quick actions

- **Labels button (Aa)** on the cosmos toolbar, next to full screen. Remembers your choice.
- **Action bar** along the cosmos bottom edge: New journal · New note · Search · People.
  Same four as the home grid, small.
- When home is Cosmos, the top-left ✦ flips between Cosmos and Actions.

## 8. Shared projects (collabs)

A **Shared** card is the third "who sees it" choice. You invite people (from your
connections); they can read it and add replies under it. A Shared card can be any type:
a shared Event (a meetup), a shared Resource list, a shared Place, a shared Thought
(a project). That covers collabs without a separate Projects section.

## Build order

| Step | What | Needs a migration? |
|---|---|---|
| 1 | Settings page, labels toggle, cosmos action bar, home-screen choice | No (settings saved in the browser) |
| 2 | Card types + their fields, filter chips, full-text search, Sage filters, Time and Resources views | Yes (0065) |
| 3 | Mentions, "Mentioned in", People view | Yes (0066) |
| 4 | Place pins, Places view | Uses 0065 columns |
| 5 | Shared cards, invites, replies | Yes (0067) |
| later | Move settings from browser into the profile so phone and computer match | small migration |

## Idea, 2026-12-13 (Sage): spiral view for Find people

The spiral should have a view for Find people. Search cards, and see where those cards sit on the spiral (Stardust center, then love, play, work, home). Not scheduled. Written down so it waits its turn.
