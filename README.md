# Bobs PHX 26

A phone-first golf tournament app for three Scottsdale rounds. Open **https://rjme22.github.io/bobs-phx-26/** in a phone browser; no GitHub login or installation is needed.

Vite, React, TypeScript, Tailwind, Firebase Anonymous Auth and Firestore. No Cloud Functions, billing-enabled services, email sign-in, payment processing, presses, best ball or alternate team formats.

## Run locally

Requires Node.js 22.12+.

```powershell
npm ci
Copy-Item .env.example .env.local
# Fill in your own Firebase web-app configuration (optional for the local demo).
npm run dev
npm test
npm run build
```

Open the URL printed by Vite, including `/bobs-phx-26/`. Without Firebase configuration the landing page explicitly disables shared create/join and offers a local-only demo. The demo is saved in this browser, never uploaded, and is not a substitute for shared play. It starts with no invented scorecard values.

## Firebase setup (free Spark plan)

1. Create a Firebase project at https://console.firebase.google.com/ on the **Spark** plan. Do not enable billing or Cloud Functions.
2. Add a **Web app**. Copy its configuration into the six `VITE_FIREBASE_*` values in `.env.local`, matching `.env.example`. Firebase browser configuration is public project identification, not a secret. Never commit service-account JSON, private keys or credentials.
3. In **Authentication → Sign-in method**, enable **Anonymous**. Add `rjme22.github.io` and `localhost` in **Authentication → Settings → Authorized domains** if absent.
4. Create **Cloud Firestore → Standard edition**, choose your region carefully, and start in **production mode**. This app uses ordinary client SDK reads/writes only; Spark quotas still apply.
5. Publish the **entire `firestore.rules` file** in the Firestore Rules editor before sharing the app. Do not use test mode or replace the rules with public access. Alternatively, with Firebase CLI signed in to your own project:

   ```powershell
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules --project YOUR_PROJECT_ID
   ```

6. In this GitHub repository, open **Settings → Secrets and variables → Actions → Variables**. Create the six repository variables with the exact names in `.env.example`, using your Firebase browser values. They are injected at build time. Adding them after a build requires a new deployment.
7. In **Settings → Pages → Build and deployment**, select **GitHub Actions**. Run **Actions → Deploy golf app to Pages → Run workflow** on `main`. Check its result before sharing.
8. Open the deployed app, create a tournament and privately share its full invite link. Try joining from a second browser/device to verify anonymous access, roster linkage and live score updates.

There is no server provisioning script or paid backend dependency. If shared play fails, the UI reports the error; it never falls back to local storage silently. See Firebase Console for disabled auth, rejected rules, project/domain mistakes and quota exhaustion.

### Access and browser identity

Invite links are **bearer credentials**, generated with browser cryptography. A six-character display code is not sufficient to join. Anyone with the full private link can join; they can read tournament data and edit every player's hole scores. Only the anonymous creator can configure the event. Share links in your private group, not publicly or in screenshots. Revoke an invite to stop future joins; already joined browsers retain membership.

Anonymous identity is stored in that browser. Clearing site data, private-browser session expiry or switching phones loses that identity; a remembered player shortcut does not grant organizer access. Keep the creator's browser data for the trip. Do not enable automatic anonymous-account deletion during the event. Members need no email, paid service or GitHub account.

Firestore rules deny arbitrary tournament access and tournament/invite listing. Scores record the authenticated editor and a server timestamp. Firebase web config is not authorization; the rules are.
Removed browsers lose server access, but their previously cached data cannot be remotely erased. Revoke the invite as well if a removed member must not rejoin.

## Organizer checklist

1. **Organizer tab:** create “Bobs PHX 26” with your name and handicap, share the invite link, then approve join requests (add as a new golfer or match to an existing one) and assign fixed teams. Invitees use the **Me** tab: once linked, the app knows which golfer they are.
2. Set exactly three round dates:
   - TPC Scottsdale - Stadium Course
   - Troon North - Monument
   - Troon North - Pinnacle
3. **Course scorecards come pre-filled** from published data (see [Course data sources](#course-data-sources)). Scoring needs 18 pars, unique stroke indexes 1–18, and at least one tee with rating and slope. The organizer can edit any value or tap *Reset to published scorecard*. Tournaments created before this data existed are upgraded automatically if their courses were never edited.
4. **Tees:** each golfer picks their own tees per round on the **Me** tab (colour, yardage, rating/slope and their resulting course handicap are shown). The organizer can set tees for anyone under Tournament settings → Rounds. A golfer's own choice wins over the round setting; otherwise the course default (Players at TPC, Gold at Troon North) applies. The organizer also sets round handicap index and optional manual playing-handicap override per round. A plus index/handicap is entered as a **negative number**, e.g. `-2` for `+2`. Default allowance is 100%.
5. Choose Stableford (default) or Stroke Play. Team scores always aggregate **net Stableford**, with raw total default or optional average points/player. Uneven teams show an exposure warning. Optional round redraws have round-specific team standings.
6. Confirm tournament bet defaults and any round overrides. Team Front/Back/18 defaults are $50/$50/$100; individual defaults are $25/$25/$50. Whole dollars; zero disables. Each kind has an enable toggle. Stakes lock in the app once a score is entered; organizer unlock is explicit and changes settlement. Rules restrict all settings writes to the organizer, not to a server-managed lock.
7. Save tournament settings with the sticky save bar. (Tee choices and roster changes save immediately.)

## Course data sources

Seeded in `src/domain/courses.ts` from publicly available scorecards (official club and NCRDB pages blocked automated fetches, so values were cross-checked across listings that cite them). Verify against the card on the first tee and correct in the app if needed.

| Course | Par | Tees (rating/slope) | Sources |
|---|---|---|---|
| TPC Scottsdale – Stadium | 71 | Champions/Black 74.7/142 · Champ Combo 72.7/135 · Players 71.5/131 · Players Combo 70.8/126 · Resort 68.4/123 · Forward (women's rating only, not selectable) | USGA NCRDB #13101 (Black, Black/Blue), Par The Course |
| Troon North – Monument | 72 | Black 73.7/149 · Gold 72.5/142 · Silver 70.1/133 · Copper 68.8/128 · Copper/Jade 66.9/124 · Jade 65.3/120 | USGA NCRDB #13177, BlueGolf, TheGrint, Par The Course |
| Troon North – Pinnacle | 71 | Black 73.5/148 · Gold 72.1/142 · Silver 70.1/133 · Copper 69.2/128 · Copper/Jade 66.0/124 · Jade 64.5/117 | USGA NCRDB #13177, BlueGolf, TheGrint, Par The Course |

Caveats: TPC lower-tee colours aren't published, so their swatch colours are approximations; TPC non-Black ratings come from a single secondary source. Hole yardages per tee are included and sum to the listed totals. Firestore rules let a linked golfer change only their own `teeIds`.
## Scoring and settlement conventions

- Course Handicap = `round(Index × (Slope / 113) + (Rating − Par))`; Playing Handicap = `round(Course Handicap × allowance)`, unless overridden. Positive handicaps receive strokes starting at SI 1; plus handicaps give strokes starting at SI 18. More than 18 strokes repeat over all holes.
- Stableford: `max(0, 2 + par − score)`: double bogey or worse 0, bogey 1, par 2, birdie 3, eagle 4, albatross 5, four-under 6. The same formula applies to rarer gross/net scores without an artificial upper cap. Both gross and net views are available.
- Pickup and explicitly unplayed holes earn 0 Stableford points. For these holes stroke play uses net-double-bogey (net par + 2), and every capped/missing hole remains flagged. Played holes retain actual gross/net strokes. Unentered holes are excluded from stroke totals and count 0 points; stroke rankings are provisional until complete.
- Front 9, Back 9 and 18 totals are separate. Team thru is the minimum number of completed holes among its members. A pickup counts as completed; unplayed/missing does not. Ties share rank. Leaderboard movement is relative to the previous live update in the current view.
- Individual bet: every losing player pays one stake divided among tied winning players; winners do not pay each other.
- Team bet: every losing player pays every player on the sole winning team the stake. With tied winning teams, divide each per-winner stake equally among winning teams before distributing it to their players; tied winning teams do not pay each other. Uneven roster size affects money even with normalized points. The app shows pairing-level exposure.
- Carryover is off by default. When enabled, only an **all-entrant tie on a completed segment** carries its stake to the same bet kind and segment in the next round. Front does not carry to Back. Disabled bets do not consume a carryover. A tie remaining after round 3 is unpaid and unresolved; there is no invented fourth round.
- Individual bets use **net** Stroke Play (lower wins) or **net** Stableford (higher wins), matching the event scoring mode; teams always use net Stableford. Gross leaderboard views do not change payouts. Live payouts are projections until every entrant completes the segment. Use completed-only settlement before paying.
- Monetary calculations use integer cents and deterministic remainder allocation. Net balances always sum to zero. Minimized transfers preserve exactly the original balances; they do not change winnings. Sharing prepares plain text for the group chat; it does not send or collect money.

## Offline and phone use

The app runs in a regular phone browser at 375–430px, with large controls, safe-area padding and bottom navigation. Installation is optional: Safari **Share → Add to Home Screen** or the browser's install/menu action. PNG icons and a manifest are provided.

Visit once online and let the service worker finish caching before going offline. The app shell is cached; Firestore handles authenticated tournament and score persistence separately. Open a tournament online first so its data is available. Score writes update locally and queue in Firestore, with offline/pending/synced state shown. Setup, joins and invites require an online connection. Do not clear browser data while writes are pending. Last server-accepted edit to a hole wins; editor/time audit is shown.

Persistent caching is requested only after acknowledging a trusted personal device. Browser storage can be evicted or unavailable. If you cannot use a trusted device, the local-only demo remains available; there is no silent shared-play fallback. Firestore failure is surfaced instead of downgraded access control. Screen Wake Lock is feature-detected, only operates on visible pages and may be released by the phone; unsupported browsers get an explanation.
Use one organizer tab/device for setup edits. The UI detects changed settings while a draft is open; settings writes themselves are last-write-wins, so simultaneous saves should be avoided. Score entry detects a newer edit while a score draft is open and asks before replacing it.

## Deployment

`.github/workflows/deploy.yml` tests and builds `dist`, then publishes a Pages artifact. Vite's repository base is `/bobs-phx-26/` and HashRouter handles phone navigation without server-side rewrites. The built app replaces the root README placeholder. A new build is required whenever Firebase variables change.

Never put a GitHub token or Firebase administrative credentials in the browser bundle. The deploy workflow uses GitHub's scoped Pages identity token.

## Validation

`npm test` covers handicap allocation (including plus and over-18), Stableford, missing/pickup scores, F9/B9/18, aggregate/uneven teams, ties, all payout pairings, carryovers, zero-sum balances and minimized-transfer equivalence. `npm run build` performs strict TypeScript checking and creates the production app.

Firestore security tests use a local emulator (Java 21+):

```powershell
npm run test:rules
```

They do not require real Firebase credentials or a billed project. Test the deployed two-device Firebase flow with your own project after publishing rules and configuring web values; a local build cannot certify a project that has not been supplied.
