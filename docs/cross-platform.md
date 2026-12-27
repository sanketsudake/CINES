# CINES 2.5 test build

[Play CINES](https://playcines.ssudake.com/) in a browser.
Use **Install** or the browser's **Add to Home Screen** command to install the board.
Open it once while online to cache the files.
Use **More → Recent games** to resume a local game on this device.
Use **Save PGN** to keep a separate copy.
A private game does not overwrite the local game.

This is a test deployment.
Stable desktop builds still play offline.
The [design decisions](2.x-decisions.md) and [desktop release checks](../verification/multiplayer/release-plan.md) explain the scope.

## Update a cached board

If you see **Share invitation** with a long code, open the [latest board](https://playcines.ssudake.com/?update) in a new tab.
Keep a game in progress in its original tab.
Refreshing that tab would lose its private seat.
In the new tab, choose **Invite a friend** and **Create room**.
Use **Copy link** or **Share link**.

The browser checks the start page on each new visit.
When the site is slow or offline, it falls back to the last installed board.
An update never reloads an open game.

## Start a game

Make the first move for two players on this device.
For a solo game, choose **Play computer**.
Select **White**, **Black** or **Random**.
Tap or drag the difficulty slider to select **Beginner**, **Casual**, **Intermediate** or **Advanced**.
Use the arrow keys to change the focused control.
The default is White at Casual level.
Choose **Start game**.
The web opponent uses the desktop built-in C++ engine compiled to WebAssembly.
It runs in a background worker on the device and works offline.
Stockfish is an optional desktop engine.
**Undo** takes back your last move and the computer reply together.
Use **More → Redo** to restore that turn before you play another move.
Use **More → Hint** to highlight a suggested move without playing it.
The hint uses the built-in engine on this device.

## Finish or resume a local game

Choose **More → Resign** on your turn.
For two players on one device, use **More → Offer draw** and let the other player answer.
After a result, **Rematch** starts a new game with the same settings.

**More → Recent games** shows up to 50 local games, including the current game.
Select an entry to resume it or review the result.
The list shows completed games and your wins, draws and losses against the computer.
**Clear history** deletes earlier saves and keeps the active save.
Each browser profile has its own saves.
The browser can remove this data if you clear site data or close a private window.
The board reads games from earlier web builds.
Export older games still open in other tabs before reloading those tabs.

## Review and copy moves

Choose **Review** to start at the first position or select a move in the list.
Use the previous and next buttons or the Left and Right arrow keys.
**Home** and **End** show the first and last positions.
Select **Back to game** or press **Escape** to resume.
To try a different move, choose **More → Play from here**.
This opens a separate pass-and-play game.
Your original game stays in **Recent games**.

**More → Copy FEN** copies the position on screen.
**More → Copy PGN** and **Save PGN** include the entire game, even during review.
If the browser blocks clipboard access, copy the selected text.
Use **F6** to focus the board and **F** while it has focus to flip it.
Use **Ctrl+Z** to undo and **Ctrl+Shift+Z** to redo.
On macOS you can also use **Command** in place of **Ctrl**.

Private rooms do not use local history, hints, move review or undo.
Save a completed private game as PGN before leaving or starting a rematch.

## Read the captured pieces

Each player’s row shows the pieces that player took.
For example, two black pawns appear as a black pawn with ×2 beside White.
Only the player ahead in material gets a score such as **+1**.
A pawn is worth 1 point, a bishop or knight 3, a rook 5 and a queen 9.
Promotion changes the material score and does not count as a pawn capture.
Restoring a saved game also restores its captured pieces.

## Play with a friend online

1. Choose **Invite a friend**.
   Choose **White**, **Black** or **Random** and select a time control.
   Select **Create room**.
2. Choose **Share link** where available or **Copy link**.
   Send the link privately.
   Your friend opens it in a browser and chooses **Join game**.
   The invitation works once and expires after ten minutes.
   If the message app removes part of the link, select **Show code**.
   Your friend can paste the link or code in **Join game** on the board.
   Messages, browser history and clipboard history can retain a copy.
   Keep the link private until both players have joined.
3. Compare the assignment code with your friend outside the game.
   The colours must be opposite.
   Leave the room if the code differs or an unexpected player joins.
   Both players select **Ready**.
4. Tap or drag a piece.
   For keyboard play use the arrows and Enter or Space.
   Press Escape to clear a selection.
   A draw offer travels with the next move.
   Resign or accept a draw on your turn.
5. Keep the tab open.
   Reconnection rotates the seat credential.
   Refreshing or closing the tab discards the credential.
   The server clock runs while a player is away.
   The web board shows **Opponent disconnected** when the server detects a lost connection.
   The message clears when the player returns.
   **Opponent left the room** means the other player confirmed **Leave room**.
   Leaving does not count as a resignation.
   Either player can leave an untimed room without a result.
6. Save a completed game before a rematch.
   A rematch swaps colours.
   Both players must confirm the new seats.

For the Qt development build, enable `CINES_BUILD_MULTIPLAYER`.
Choose **Play online**.
The default server is `playcines.ssudake.com` on port `443`.
Use **Copy link** to invite a friend.
Use **Join with an invitation** to paste a link or a code from the hosted service.
Opening a link from a message starts the web board.
The Android and iOS test apps also accept a pasted link through **Join game**.
The existing LAN invitation includes a private certificate and only works with the desktop build.

## Desktop features still missing on the web

| Area | Remaining desktop features |
| --- | --- |
| Local games | Preset and custom clocks with time saved between visits, optional move sounds and a manual theme choice |
| Study | PGN import with annotations and variations, FEN input, position editing and the opening explorer |
| Training | Move evaluation, game analysis, puzzles, progress tracking, arrows and circles |
| Engine and networking | Optional Stockfish and desktop LAN hosting |

## Test boundaries

| Target | Available in this branch | Further checks before a stable release |
| --- | --- | --- |
| 2.0 | Desktop client and a hosted private service | Real device pairs, network loss, TLS renewal, storage failures, installer dependencies and support for the minimum macOS version |
| 2.1 | Browser play, invitations, server decisions and client replay | Browser matrix, accessibility review and long games under load |
| 2.2 | Installable offline board, local resume and PGN | Home screen installation, eviction and suspend on physical phones |
| 2.3 | Android debug build pipeline | Device tests, signing, listing, policy review and store release |
| 2.4 | iOS Simulator build pipeline | Device tests, distribution signing, TestFlight and App Store review |
| 2.5 | Optional player keys, a queue and Elo in local tests | Abuse controls, fairness, account recovery, retention and operational review |

The public test build excludes rated play.
The C++ engine determines move legality, end positions, timeout material and PGN.
The Worker implements the authority in TypeScript.
The desktop TLA+ checks do not establish correctness of the Worker, matching or rating implementation.
No stable tags or store releases are generated by the test workflow.

## Run locally

Use Node 24, Emscripten 6.0.9 and a current Chromium test browser.
Keep `em++` in the shell search path.

```sh
cd web
npm ci
npm run build
npx playwright install chromium --only-shell
npm test
npm run dev
```

Open `http://127.0.0.1:8787/`.
The local emulator uses its own SQLite store.
Stop the local development server before running the tests so they can start with separate room stores and rate counters.
The local server accepts test matches so that integration tests can verify duplicate submissions and score changes.
Use `CINES_RANKED=on npm run build` only to exercise the local rating controls.
Generate two different player keys in separate browser profiles.
Keep a copy of each key in a password manager.
The app holds the key only while the page is open.
Each key starts at 1200.
The queue pairs different keys in arrival order, selects a random colour and uses five minutes plus three seconds per move.
The rating change uses Elo with K set to 24.
Only the server can settle a match.
An abort or cancellation leaves scores unchanged.

For mobile, run `npm run native -- android` or `npm run native -- ios` after building the board.
The first run generates a project.
Subsequent runs sync it.
Use Java 21 and Android SDK 37 for Android.
Use Xcode with an iOS simulator for iOS.
Generated directories stay out of Git.
The [CI workflow](../.github/workflows/play.yml) packages a debug APK and a simulator app.
The simulator app does not install on an iPhone.

## Service operation

The test deployment uses a Worker, static assets and one SQLite Durable Object.
See [Cloudflare pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) for free limits and [route precedence](https://developers.cloudflare.com/workers/configuration/routing/routes/) for domain setup.
The exact route `playcines.ssudake.com/*` takes precedence over the existing wildcard website route.
Keep the custom domain and the exact route together.
Do not change the wildcard or the root domain.

- The native path is `/cines/v1` without an Origin header.
  The web path is `/cines/web/v1`.
  It checks the configured site and both native web view origins.
  Both paths accept `cines.v1`.
  The updated web board requests `cines.presence.v1` to receive connection notices for its own room and game.
  A confirmed departure sends WebSocket close code 4001.
  Connection notices leave chess moves, clocks, scores and revisions unchanged.
  TLS ends at Cloudflare.
  Socket upgrades and frame handling at this boundary differ from the Qt server.
- The Worker applies an admission limit of 20 upgrades per source per minute at the edge.
  One authority accepts up to 128 connections and 256 rooms.
  These limits bound the pilot.
  They do not guarantee a service level.
  Use the Cloudflare usage dashboard to check request, storage and duration limits.
  If the free quotas run out, online play can fail.
  Local play can continue from cached assets.
- SQLite holds game state, hashed credentials and decision receipts.
  The Worker uses the source IP for rate limiting and does not put it in the room record.
  Cloudflare handles network traffic and can process connection data.
  The server can read moves.
  Do not send invitations, keys, database files or raw frames in issue reports.
- The authority schedules expiry with alarms and checks the deadline on each command.
  Waiting rooms expire after ten minutes.
  Finished games remain available for up to ten minutes.
  An untimed game can idle for one day.
  The absolute room limit is seven days.
  Cleanup can occur later if an alarm is delayed.
  Enabled rating servers keep the player digest, rating and game count separately.
- The operator can run `npm run deploy:test` from `web/` after Wrangler sign-in.
  This builds and tests before publishing with rated play off.
  The CI workflow has no deployment credentials.
  Run `CINES_LIVE=1 npm test` only against the authorized test site.
  It plays a real private game.
  For a WebKit touch test install the Playwright WebKit browser and run `CINES_TOUCH=1 CINES_LIVE=1 npx playwright test tests/play.spec.mjs`.
  To check Qt, run `build/net/tests/network_test --gtest_also_run_disabled_tests --gtest_filter=Hosted.DISABLED_CloudflarePrivateGame` from the repository root.
- For an incident, stop new admissions and isolate the service.
  Roll back the Worker and matching assets to a known working version after checking SQLite compatibility.
  Keep the exact route in place to prevent the blog from serving game requests.
  Recheck both sites after any route change.
  For a fresh deployment without a previous good version, replace the test Worker with a maintenance response until the failure is fixed.

## Test evidence on 27 December 2026

The updated test deployment used source commit `7bfa0f6` for the reconnect fix.
The web bundle contained 32,552 bytes of JavaScript and 44,444 bytes of WebAssembly before compression.

- The ten local web and Worker tests passed.
  These include command replay, a duplicate result, disallowed origins and a clock alarm.
- Chromium used a desktop and a phone viewport against the hosted service.
  Tests covered an offline reload, keyboard interaction, promotion, a dropped connection, a draw, a rematch and restoration of the local game.
  All three browser scenarios also passed with WebKit touch input.
  In the local macOS WebKit runner, mouse input timed out on the board and on an isolated test button.
  A direct queue request returned `unavailable`.
- Two Qt development clients played a private game against the public test service and produced identical PGNs.
  The live test requires explicit opt-in.
- The local desktop runs passed 333 tests with networking enabled, 310 tests with it off and 16 regression scenarios.
  The protocol models passed seven configurations, 42 negative controls and both implementation replays.
  The macOS linker warned that the installed Qt and OpenSSL libraries target newer macOS versions than the shipping minimum.

The production desktop release workflow stays separate.
