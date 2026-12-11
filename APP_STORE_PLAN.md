# Stardust 2.0 in the App Store and Google Play

Plan written 2026-12-11. Store rules change often: check each "verify" item when the time comes.

## The approach

Keep the one web app we have (Next.js on Vercel) and wrap it in a native shell with **Capacitor**. One codebase serves the web, iPhone and Android. Updates to screens ship instantly through Vercel; only native changes need a store update.

Apple rejects apps that are "just a website in a box" (guideline 4.2), so the shell must add real native things:
- **Native voice** for Sage. The browser mic is unreliable inside an iPhone app.
- **Push notifications**: "Someone wants to connect", "You matched".
- **Share to Stardust**: share text from any app and it becomes a journal entry or note.
- Haptics, app icon, splash screen, and Sign in with Apple (optional: email and password alone are allowed).

Rewriting in React Native would be months. Capacitor is weeks.

## Phase 0: Decisions (Sage, one sitting)

1. **Seller name.** Apple and Google show the seller publicly.
   - As an individual, the seller shows as Jeremy Wolff. This is free and fast.
   - As an organization, the seller shows as Urban Wolf Studio. Both stores require a legal entity (an LLC) and a free D-U-N-S number, and a sole proprietor's trade name doesn't count. Allow 1 to 3 weeks.
2. **Store name.** "Stardust" alone is surely taken. Pick a subtitle name, like "Stardust: Journal & Notes" or "Stardust Cosmos". Check that it's free in both stores, and do a quick trademark search.
3. **Age rating.** Public notes from strangers, plus dictionary words about sex, mean 17+ on Apple and Mature on Google. That's fine, but it means sign-up states 18+ only. The other choice is a gentler public dictionary.
4. **Budget.** See costs below.
5. **Domain.** Buy stardustcosmos.net ($13.50 a year) before launch, so the store listing, privacy policy and emails all use it. Chosen over .app and .place because school and work filters trust old endings.

## Phase 1: Make the app store-ready (Claude, 1 to 2 weeks)

Both stores require these:
- **Delete my account** inside the app. It erases everything.
- **Block a user.** Apple requires block, report and filtering for any app where strangers' words appear. 2.0 has report but no block yet.
- **Terms of use** you agree to at sign-up, with no tolerance for abuse, and an 18+ check.
- **Privacy policy, terms and support pages** on the site, with real contact info.
- **AI consent.** Apple requires asking before personal data goes to a third-party AI. Sage sends your words to Anthropic, so the first time you use Sage, it asks.
- **Moderation queue** for reported notes, with a promise to act within 24 hours. A second steward would help.

Things a real app needs:
- **Password reset and email confirmation,** with links that open the app (deep links).
- **Real email sending.** Supabase's built-in email allows only a few messages an hour. Use a free sender like Resend.
- **Supabase Pro** ($25/month). The free plan pauses and has no backups.
- **Limits on Sage,** so one person can't run up the AI bill. Example: 100 messages a day.
- **Error reporting,** so we hear about crashes. Sentry has a free tier.
- **A phone layout pass** on every screen, plus a slow-network pass.
- **The dictionary cleanup** from the audit.

## Phase 2: The native shell (Claude, 1 to 2 weeks)

- Capacitor project for iOS and Android, pointed at stardustcosmos.net.
- Plugins: native speech-to-text, push notifications (APNs and Firebase), share target, haptics, deep links.
- App icon (1024×1024) and splash screen: the ✦ on black, or the galaxy.
- **The Mac problem.** iPhone apps must be built on a Mac with Xcode, and Sage is on Windows. Use a cloud build service, such as Codemagic (free tier) or GitHub Actions with a Mac runner, so no Mac is needed. An iPhone is still needed to test.

## Phase 3: Accounts (Sage, about one hour plus waiting)

- **Apple Developer Program:** $99 a year, ID check, 1 to 2 days to approve.
- **Google Play Console:** $25 one time, ID check, a few days.
- **Firebase** (free), for Android push.
- Claude gives click steps for each. Only Sage can sign up, because they need ID and payment.

## Phase 4: Testing (Sage and friends, 2 to 3 weeks)

- **iPhone:** TestFlight. Invite people by email and they install a test version.
- **Android:** new personal Google Play accounts must run a closed test with at least **12 testers for 14 days in a row** before the app can go public (verify). Start recruiting 12 to 15 people now: Y coworkers, refs, friends, family.
- Watch for crashes, confusing screens, and what people write.

## Phase 5: Store listings (Claude writes, Sage approves)

- Name, subtitle, description, keywords, and "what's new".
- Screenshots: iPhone 6.9" and Android phone. The home cards, a journal entry, the cosmos, Sage listening. Google also needs a 1024×500 feature graphic.
- **Apple privacy label and Google data safety form.** Collected: email, name, what you write, voice transcripts (sent to Anthropic for Sage). Not sold. No ads, no tracking.
- Age rating questionnaire.
- Review notes and a demo login for the reviewers.
- Category: Lifestyle or Health & Fitness (journaling).

## Phase 6: Submit (1 to 2 weeks, expect a round or two)

- Apple review takes 1 to 3 days. The likely pushbacks are 4.2 (too much like a website) and 1.2 (user content safety). The native features and Phase 1 are the answers.
- Google review takes hours to days after the closed test.
- Launch in the US first. Seattle is the home base.

## After launch

- Moderation: check reports daily, or a second steward does.
- Watch the AI bill and Supabase usage weekly (Friday admin).
- Store updates only for native changes. Screen changes ship through Vercel as usual.

## Costs

| Item | Cost |
|---|---|
| Apple Developer | $99 a year |
| Google Play | $25 once |
| Supabase Pro | $25 a month |
| Sage AI (Anthropic) | Pennies per conversation on the fast model. Cap it. Budget $20 to $50 a month at first |
| Domain stardustcosmos.net | $13.50 a year |
| Email sender, cloud builds, Sentry, Firebase | free tiers |
| **First year** | **about $550 to $900** |

Money later, if ever: an optional paid tier through the stores (Apple and Google take 15% for small developers). Nothing in this plan needs it.

## Timeline

About 6 to 9 weeks from go, mostly waiting on accounts, testers and review. Claude's build work is Phases 1, 2 and 5. Sage's part is the decisions, the two sign-ups, recruiting testers, and approving the listing.

## Today, free

Stardust already works as a home-screen app. On iPhone, open stardustds.xyz in Safari, tap Share, then "Add to Home Screen". On Android, open it in Chrome, tap ⋮, then "Add to Home screen". Use it daily while the store version gets built. The 2.0 score goes up only with real use.
