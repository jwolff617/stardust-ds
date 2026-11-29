# Stardust DS

Stardust DS is a dictionary system for sparks. Every person, business, nonprofit, and government is a spark, and everything a spark does here is a word from a dictionary. Sage AI, the assistant built on Claude, acts only through the words of the dictionaries you have on.

Stardust DS starts in one city: Seattle.

**The focus: peaceful living.** Stardust DS is for the heaven level of life: quieting your mind and making connections in your community. Night DS lets you embrace your spark and clear your mind. The boards (Marketplace, Job Match, Manifesto Match, Idea Index) help you find and help the people around you. A new dictionary earns its place if it does one of those two things.

## The pieces

**Sparks.** Anyone who acts in Stardust DS: a person, a business, a nonprofit, or a government.

**Dictionaries.** A dictionary is a named set of terms and their definitions. Two are always on for everyone:

- **Core**: the small shared vocabulary every spark can read end to end.
- **Stardust**: the language of love and human connection (feeling, body, spirit, soul). Sage AI always speaks it. The canonical definitions live in the book, `books/stardust-dictionary/STARDUST_Dictionary_First_Edition.md`.

**Core vocabulary.**

- Verbs: Add, Remove, Edit, Delete, Archive, Restore, Find, Filter, Share, Connect, Match, Message, Email, Call, Vote, Buy, Sell, Trade, Give, Report, Block, Save, Renew
- Both: Label, View
- Nouns: Spark, Person, Business, Nonprofit, Government, Dictionary, Term, Definition, Private Profile, Public Profile, Place, City, Neighborhood, Email Address, Phone Number, Hours, Price, Note, Account, Time Frame, Connection, Post, Reply, Kind, Steward
- The Core Toolbox (0029): the nouns and verbs every dictionary is written from, like Entry, Date, Money, Status, Done, Total, Assign, and Remind. See `dictionaries/Core_Toolbox.md`.

**Classes.** Every dictionary has one class, which sets who sees it by default:

- **Shared** (public): one copy everyone reads. Core, Stardust.
- **Personal** (private): a template each spark gets their own copy of. Night DS, Accounts DS, Worthy DS, the profiles. The Public Profile is personal but public.
- **Group** (members only): a template anyone can copy into a group, like a Facebook page or a Slack channel. The owner adds members by email, and everything in the group is visible to every member. After School DS.

**Labels.** Short words on a dictionary (idea, match, seattle) that power dictionary search. Owners label their own dictionaries.

**Views.** Every dictionary has a Term View (its words and definitions). Personal and group dictionaries also have a Display View built for what they hold.

**Profiles, not boards (0048, 2026-11-22).** Matching is Sage searching profile entries: person (romance, friendship, business), idea, job, resource, each offered or sought, in `profile_entries`. Romance keeps 18+, ages both ways, pause, block; public entries can be reported (three hide one). Worthy is a definition now; Bet Stories is one public journal; Marketplace, Job Match, Idea Index, Manifesto Match, Accounts, Worthy, and Core are cut (hidden; old listings and manifestos moved into entries; delete the rest on or after 2026-12-22). Night Notes is Notes; Public Profile is Profile; Private Profile lives in Settings. Organizations: business, government, nonprofit, or other, with a body and the four fields.

**One page (2026-11-22).** No menu. The page is STARDUST and your name, then WORD: ____, then the rectangle (a word's body, search results, or a dictionary's view), then Place, People, Time, Visibility, then Sage AI with a mic. Login/Logout and Dictionary (a popup of the Stardust Dictionary) sit top right. Signed out, the rectangle shows the spark, and search finds public words only. Everything else is asking Sage: New, View, Search, Match, Edit. "open Worthy" puts Worthy in the rectangle; "settings" opens light or dark and hotkeys 1 to 9 ("4. new entry ..." writes to whatever 4 means). Sage drives the page with two tools in `src/lib/sage-ai/page-tools.ts`: search (the `stardust_search` function, 0046) and show. The page is `src/components/Stardust.tsx`.

**Sage AI: verbs and nouns.** Sage AI's tools are the Core verbs themselves (Add, Edit, Find, Archive, Restore, Delete, Share, Label, Remove), plus Act for a verb a dictionary adds, like Night DS's Done or After School's Regenerate. Each dictionary registers its nouns in `src/lib/sage-ai/nouns/`: the noun's fields, which verbs work on it, and what each verb does. The engine (`src/lib/sage-ai/engine.ts`) checks every field, picks the right dictionary copy, and tells Sage AI exactly what to fix when something's wrong. Sage AI only sees the nouns of dictionaries you have on. A new dictionary registers its nouns and Sage AI can use them, with no new tools. Nouns today: Dictionary, Term, Profile Field, Note, Lesson, Theme, Activity, Account Entry, Worthy Entry, Bet Story, Notepad Note, Contact, Birthday, Listing, Job Post, Idea, Application.

**Profile dictionaries.** Every spark gets two, locked on:

- **Private Profile**: registration and payment info, seen only by you. Card numbers are rejected; payment runs through a processor.
- **Public Profile**: contact info, neighborhood, city, and who you are. You choose which fields are public. Other sparks can find it in search.

## The DS list

A DS is a personal dictionary. Only its template shows up in search. Adding it creates your own private copy, named for you ("Sage's Notes").

| DS | Status | What it does |
|---|---|---|
| **Night DS** | Built | Notes that live in the now. Each note has a time frame (day, week, month, year, decade, life) and archives itself when its time is up, so you keep letting go and starting fresh. One label per note (goal, lesson, memory, idea, person, or place). Filter by time frame and label. Mark notes Done to keep a Done archive of what you finished. |
| **Accounts DS** | Built | A bank account for your whole life. Nine accounts in three groups: Matrix (Savings, Home, Avatar), Life (Friends, Community, Hobbies), Imagination (Ideas, Reflections, Memories). Each account keeps dated entries with an optional quantity (a number or a word) and a note, and shows how many entries it has. |
| **Worthy DS** | Built | Urban Wolf Studio's betting system: save half of every win. Log deposits, wins, savings, and balance snapshots. See savings owed and saved, savings and balance as a share of deposits, and loss, over a day, week, month, year, decade, or life. Keep Bet Stories with the Worthy principles as labels. |
| **After School DS** | Built | A group dictionary for an after-school program. Make a group for your site and add staff by email. Lessons: a Monday-to-Friday template on top, copied into each new week, with five weeks shown at a time and a regenerate button that recopies the template into them. Calendar: weeks by month, each with a theme and five activities. |
| **Notepad** | Built | Plain notes that stay until you delete them, in a 3x3 grid with as many pages as it takes. The first box is always a new note; edit any note where it sits. Night DS is for letting go; Notepad is for keeping. |
| **Address Book** | Built | The people you know: name, phone, email, address, notes. |
| **Birthdays** | Built | Name, month, day, and the year if you know it. Who's next is on top, with how many days away and how old they turn. |
| **Marketplace** | Built | The first board on Posts, the shared piece every board uses. Kinds: For Sale, Free, Wanted, Trade, Housing, each with its own fields (condition, pickup, rent, move-in). Up to 4 photos, shrunk on the phone first. Newest first, no ads, no boosts. Private messages with a Your Turn count; closing a post sends one kind note to everyone who wrote. Posts expire (14 to 30 days) and renew with a tap. Report (with a reason), Block both ways, Save, a scam note under risky messages, and a fair-housing wording check. Stewards review hidden posts. See `dictionaries/Marketplace_DS.md`. |
| **Job Match** | Built | Jobs, gigs, people looking for work, and free training, on Posts. Every job and gig says what it pays. Fair chance and No experience filters. Apply with a short message from any phone, with a starter to fill in. Jobs promise when they'll answer, and Mark filled sends everyone who applied a kind note. Looking posts show "Matches you" on jobs that share a label. Fair-hiring wording check. See `dictionaries/Job_Match_DS.md`. |
| **Idea Index** | Built | Ideas on Posts: Idea, Building, and Need, each with its own fields (the problem, a first small step, who you're looking for). Spark to say you love it (no downvotes, no leaderboard), sort by newest or most sparked, open comments with one level of replies, and I'm In to say you'd help build it and what you'd bring. Report any comment; three hide it until a steward looks. Port of `../idea-index/`. See `dictionaries/Idea_Index_DS.md`. |
| **Manifesto Match** | Built | Write who you are in your own words: pick 5 to 12 words (Presence, Honest, Roots, Play...) and say what each means to you. Match with people by the words you share, most shared first. Friends and Business Partners are open; Dating is built (age, who you are, who you hope to meet, ages, fits both ways) and opens when Sage says. 18+ for the whole board, and you see others only while yours is up. Say hello starting from a shared word. Pause any time. Port of `../manifesto-match/`. See `dictionaries/Manifesto_Match_DS.md`. |
| Universal Transcript DS | Outline | Reads your Night DS Done notes and builds a transcript of your strengths. See `dictionaries/Universal_Transcript_DS.md`. |

## Run it

```
npm install
npm run dev
```

Needs `.env.local` with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `ANTHROPIC_API_KEY`. Checks before a commit: `npx tsc --noEmit`, `npm run lint`, `npm run build`.

The app is Next.js 16 (read `node_modules/next/dist/docs/` before changing Next code, per `AGENTS.md`) on Supabase. A daily Vercel Cron hits `/api/keepalive`, which keeps the free Supabase project awake and archives expired Night DS notes. Notes also archive themselves whenever they are read.

**Basic apps.** Notepad, Address Book, and Birthdays share one pattern. Each is one entry in `src/lib/basics.ts` (its table, fields, order, and summary line), and that entry drives its API (`/api/basics`), its Display View (`BasicsView`), and its Sage AI noun. A new basic app (Checklist, Recipes) is a migration plus one entry there.

## Database

Schema changes live in `supabase/migrations/`, numbered and run in order. `supabase/seed/` holds the starting dictionaries for a fresh database.

**Live project:** 0001 to 0045 applied (0045 on 2026-11-22). 0046 and 0047 and 0048 applied 2026-11-22; 0049 to 0057 applied 2026-11-23; 0058 to 0060 applied 2026-11-24; 0061 (notes always private) and 0062 (archive cards) applied 2026-11-29. Earlier: plus the first steward. 0039 (Stardust book sync), 0040 (cuts, organizations, Official), 0041 (Journal, New notebook, phone swaps, new names), 0042 (Notepad into Night Notes), 0043 (shared notebooks), and 0044 (Dating open) applied 2026-11-19. To resync after the book changes, run `python apps/stardust-ds/supabase/sync_stardust_from_book.py <next number>` from the UrbanWolfStudio root. See `dictionaries/BUILD_LOG.md` for what each adds and what to test.

Run each file in order in the Supabase SQL editor, or with the Supabase CLI linked to the project: `supabase db push`.

## Ideas, not built

- **Numbered hotkeys for organizations (Sage, 2026-11-23).** 1 to 50 stay free for each spark to set. 51 to 999 are reserved numbers a business or organization buys; a # box at the bottom left jumps to the noun a number belongs to. A revenue idea. Open question first: Sage AI's rules say Stardust never sells to users and has no ads or paid promotion, and a paid number is a kind of paid placement. Decide whether this fits the mission (maybe: flat price, no ranking, nonprofits free) before building.

Notes on where Stardust DS could go. Nothing here exists yet.

- **Your Stardust order.** Your profile is a dictionary whose word order you can change, so the words that matter most to you sit on top. That order shapes your connections: who you are close to and who is farther away, scored by points.
- **Matching.** Three spectrums:
  - geographic: where you are, by city name
  - spiritual: your Stardust order
  - body: where you are from 0 to 10. Match with the same score or the inverse, and say who you want their self-score to be (a confidence measure).
- **Problem solver.** Say the problem, the budget, and the city. Housing comes back as options like a tent, a shelter, or roommates. Transportation comes back as a bike, a car, or a train. Healthcare and education come next.
- **Like Facebook for the age of AI.** No engagement farming and no ads. A simple site, like early Craigslist, with an AI assistant. Profile names for everyone, some fields private by default and others public. Code small enough to read every line in a couple of hours.
- **Trust.** User verification. Payments are low priority.
- **Start with the spectrum.** Love, God, community.
- **The thesis.** An AI of stories, of imagination. Just connection. What people want is a date.
- **Notes on the spectrum.** A note gets placed on the heaven-to-hell spectrum, up high or down low, so it reminds you how much it matters. The words work like floating clouds of priority: love, feeling, god, and sex up high; fear and hate down low. WACK's Map is the same idea drawn for a reader, a spectrum of feeling filled with the dictionary's own nouns.
- **After School DS (2026-10-21).** A one-line generator for after-school staff: type "outdoor game, 2nd grade, 20 kids, no equipment" and get the exact activity card, ready to run. Sage defines the words (game, include, line, transition, cool-down, the include/exclude chart) and the AI builds from his dictionary, so output reads like someone who runs a Y program wrote it. Sold under the Wolffie name, kept apart from Sage Peace. Order: sell hand-made PDF game guides first to prove demand and build the dictionary, then sell the generator. Free competitors exist (MagicSchool, plain ChatGPT/Claude), so the edge has to be the after-school setting and his tested games. Each generation costs API money, so it needs a subscription, not a one-time price. No trademarked characters (no Star Wars pages).
- **Fairness Index, for Worthy DS (2026-10-22).** While you watch a game, mark the teams and players who earn your rooting, for one of two reasons:
  - **Unlucky:** they looked great but lost anyway. Root for them in their next games.
  - **Dominant:** they looked so amazing that you want to keep rooting for them.

  Each mark gets one line on what you saw. Over time, the index shows who you've been pulling for and why, and whether it held up in later games.
- **More dictionaries past the profile.** The private profile dictionary is basically your settings. From there you can open any public dictionary you want: a review dictionary, a blog dictionary, a newsletter dictionary.

**Buying and selling.** Sparks can buy, sell, trade, and give with each other, so Buy, Sell, Trade, and Give stay in Core. Stardust DS itself never sells to users, and there is no advertising or paid promotion. Think of it as an AI version of Craigslist for the marketplace, combined with Facebook-style profiles, in its own product.
