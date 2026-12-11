# Stardust Cosmos

Store name: Stardust Cosmos. Subtitle: Private journal, public notes. Home-screen name: Stardust. Domain plan: stardustcosmos.net ($13.50/yr, chosen 2026-12-11 over .app/.place because school and work filters trust old endings; buy when there is money). stardustds.xyz until then.

Stardust is the center of the spiral: cosmic interconnectedness. It does three things.

1. **Journal** (private, only you). This is "you".
2. **Note** (public, anyone). This is "other". You and other: love.
3. **Find people** by reading notes, then Connect.

Every entry stands alone: a title, a body, a **ring**, and a **time frame**. Nothing is grouped. To add to something, open it (or tell Sage "add to my Dog note").

- **Rings** (center out): Stardust, Family & friends, Community & hobbies, Work & school, Home & basic needs.
- **Time frames:** day, week, month, year, decade, life. When time is up the entry archives itself: out of mind, still in Search mine, restorable. Journals start at a week, notes at a month.
- **Connect:** tap Connect on someone's page. When both have, it's a match and each sees the other's **reveal** line (private, matches only). Everyone can see your **reach me** line. No messaging inside Stardust.
- **Report:** any public note. Three reports hide it.

**Home:** four cards (New journal, New note, Find people, Search mine), then Cosmos and Connections.

**Cosmos:** your entries as stars in a spiral galaxy. Two arms: journals (gold, you) and notes (blue, other). Along each arm, the five rings center out. Height and brightness are time: soon to archive sits low and bright, lasting entries float high and faint. Drag to turn, scroll to zoom, click a star to open it.

**Sage AI** is always at the bottom: type or tap the mic and talk ("journal that I'm tired of...", "note: ...", "add to Dog...", "find people who write about chess", "show my cosmos"). Sage reads people through the Stardust Dictionary (the book's words, synced into the database). Tools are in `src/lib/sage/tools.ts`, instructions in `src/lib/sage/prompt.ts`.

**Code map:** logic in `src/lib/entries.ts` (used by the API routes and Sage), screens in `src/components/` (`Stardust.tsx` shell, `Views.tsx` panels, `Cosmos.tsx` galaxy). Schema: migration `0063_simple_stardust.sql` (table `entries`, `connections`, `reveals`, `entry_reports`; `profiles.reach_me`). Everything before 0063 is history; the old app is in git before the 0063 commit.

## Run it

```
npm install
npm run dev
```

Needs `.env.local` with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `ANTHROPIC_API_KEY`. Checks before a commit: `npx tsc --noEmit`, `npm run lint`, `npm run build`.

The app is Next.js 16 (read `node_modules/next/dist/docs/` before changing Next code, per `AGENTS.md`) on Supabase. A daily Vercel Cron hits `/api/keepalive`, which keeps the free Supabase project awake and archives expired entries. Entries also archive themselves whenever they are read.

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
