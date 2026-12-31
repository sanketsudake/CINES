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
If the new files are still downloading, the previous board can open for one more visit.
An update never reloads an open game.

## Start a game

With no saved game, you start as White against the computer at **Casual** level.
Make a move to start.
Choose **Pass and play** for two players on this device.
To set up a solo game, choose **Change settings** or **New game → Play computer**.
Select **White**, **Black** or **Random**.
Tap or drag the difficulty slider to select **Beginner**, **Casual**, **Intermediate** or **Advanced**.
Use the arrow keys to change the focused control.
Choose **Start game**.

**Stockfish 19** Lite is the default.
It runs in a background worker on the device.
The first search in a browser downloads about 1.9 MB.
Let it play one move while online before relying on the cached engine.
If it cannot start, the board uses the built-in C++ opponent compiled to WebAssembly.
This fallback keeps the game playable offline and leaves the default unchanged.
Select **Built-in** when you start a game to remember that choice on this device.
The mobile test packages include both engines.
See the [unmodified Stockfish.js source](https://github.com/nmrugg/stockfish.js/tree/6ab3d63f7fe06d609b113f1caff2eac039542843) and the license under **Credits**.

In untimed games you can take back a turn or ask for a hint.
**Undo** takes back your last move and the computer reply together.
Use **More → Redo** to restore that turn before you play another move.
Use **More → Hint** to highlight a suggested move without playing it.
The hint uses the selected engine at its strongest level.

## Use local clocks

Choose **New game**, set the clock and select **Play computer** or **Pass and play**.
The default is **Untimed**.
For **3 + 2**, each player starts with three minutes and gets two seconds after each move.
Other presets are **1 + 0**, **5 + 0** and **10 + 5**.
Use **Custom** for 1 to 86,400 starting seconds and 0 to 3,600 extra seconds per move.

The clock starts when the game opens.
The clock runs while you choose a promotion or answer a draw offer.
It pauses when you hide the page or leave the local board.
Close the app normally to save the remaining time.
A private room uses the server clock and keeps running while you are away.
During timed local play the board disables hints, undo, replay, study and markings.
Review becomes available after the game ends.
Press **T** with the board focused to send the turn and clocks to the screen reader.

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

## Study and practice

Select **Study** beside **Moves** on the starting board or choose **More → Study** during an untimed local game.

- **Puzzles** has the same 1,200 exercises, daily rotation, levels and themes as desktop.
  Use **Practise my level** to progress after ten distinct solutions per level.
  The board plays replies and accepts any immediate checkmate.
  Solved puzzles and streaks stay on this device.
- **Openings** searches 3,865 lines by name, ECO code or moves.
  Select **Continue my moves** for an exact match to the current move order.
  Step through a line and use **Play this position** to keep the moves up to that point.
- **Open PGN** accepts a file or pasted text.
  **Edit study** opens the notation of the current game.
  Put the cursor after a move and use **Comment** or **Variation** to insert delimiters.
  Choose **Open main line** to retain the PGN with its headers, comments and variations.
  Selecting a variation opens its moves from its own starting position.
  **Play from here** creates a playable copy.
  The reader checks one game up to 1 MB, 4,096 half-moves per line, 16,384 in total, 2,048 variations and 32 levels of nesting.
  It also limits repeated replay during validation of complex branches.
- **Set up position** accepts FEN or a board you edit by hand.
  Choose **Update board** to display pasted text.
  Choose a piece and tap squares to place it.
  Set the side to move, castling rights, en passant target and move counters.
  **Play position** checks the FEN before switching games.
- **Analyse game** reviews the full line, including in replay.
  **Review move** checks the selected move.
  Tap a point on the graph, use the move list or choose **Next blunder**.
  Compare **Show best move** with **Show played move**.
  The desktop built-in search provides estimates, even if Stockfish played the game.
  Closing the dialog stops the analysis and keeps the original board.

### Board preferences

Use **More → Board settings** to select the system, light or dark theme and switch move sound on or off.
Right-click to circle a square or drag the right button to draw an arrow.
On touch screens choose **More → Mark board**.
In a live private game, choose **Mark board** beside **Flip**.
Your opponent cannot see your marks.
Tap two squares for an arrow or the same square twice for a circle.
Choose **Done** to play again.
Repeat a mark to remove it.
Escape or a move clears the marks.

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
   The invitation works once for up to ten minutes.
   Keep the board open.
   If you disconnect before your friend joins, reconnect within one minute.
   During a burst of room creation, the website can ask you to complete a Cloudflare check.
   If the service is busy, use **Local board** or try again later.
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

## Differences from desktop

The browser uses the hosted service for private games.
LAN hosting and custom native engine executables remain desktop features.
The default web engine is the single-thread Lite edition.
The opening book, studies, puzzles and preferences are local to the browser profile.
Study imports and puzzle progress do not affect match statistics.
Use **Save PGN** for a portable backup.
Browser storage limits can reduce the number of large studies you can keep.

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
The hosted board offers [optional Google Analytics](analytics.md) on a separate static origin.
The desktop and native apps do not load the Google tag.
See [Cloudflare pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) for free limits and [route precedence](https://developers.cloudflare.com/workers/configuration/routing/routes/) for domain setup.
The exact route `playcines.ssudake.com/*` takes precedence over the existing wildcard website route.
Keep the custom domain and the exact route together.
Do not change the wildcard or the root domain.

### Configure another host

[hosting.json](../hosting.json) contains the public defaults for Qt, the web and mobile apps, Worker deployments and the traffic report.
To use a different service, copy this file outside the checkout and set `CINES_HOSTING_CONFIG` to the absolute path of the copy.
Set `zone` to your DNS zone.
Use two different lowercase subdomain labels for `playLabel` and `metricsLabel` and two distinct Worker names for `playWorker` and `metricsWorker`.
Keep credentials and measurement IDs out of this file.
Configure [optional analytics](analytics.md#configure-a-deployment) separately.

Use the same configuration to build all clients so they accept the same invitation links.
Qt reads the environment variable on first configuration.
For an existing CMake build, pass `-DCINES_HOSTING_CONFIG=/absolute/path/to/hosting.json` when you configure it again.
Before publishing, check the new host's certificate, [firewall and Turnstile settings](cloudflare-free.md).
Run `npm run deploy:test -- --dry-run` in `web/` to test both packages without changing any routes.

### Run the service

- The native path is `/cines/v1` without an Origin header.
  The web path is `/cines/web/v1`.
  It checks the configured site and both native web view origins.
  Both paths accept `cines.v1`.
  The updated web board requests `cines.presence.v1` to receive connection notices for its own room and game.
  It uses `cines.resume.v1` for a reconnect.
  This channel accepts only a seat proof as the first command.
  A confirmed departure sends WebSocket close code 4001.
  Connection notices leave chess moves, clocks, scores and revisions unchanged.
  TLS ends at Cloudflare.
  Socket upgrades and frame handling at this boundary differ from the Qt server.
- The Worker applies an admission limit of 20 upgrades per source per minute at the edge.
  One authority accepts up to 128 connections and stores up to 256 rooms, including completed games.
  See [admission and quota controls](cloudflare-free.md) for the lower limits on new rooms.
  These limits bound the pilot.
  They do not guarantee a service level.
  Use the Cloudflare usage dashboard to check request, storage and duration limits.
  If the free quotas run out, online play can fail.
  Local play can continue from cached assets.
- SQLite holds game state, hashed credentials and decision receipts.
  The Worker uses the source IP for rate limiting and does not put it in the room record.
  It compares sources with a digest that uses a random salt for the UTC day.
  On a browser verification, Cloudflare also processes the challenge.
  Cloudflare handles network traffic and can process connection data.
  The server can read moves.
  Do not send invitations, keys, database files or raw frames in issue reports.
- The authority schedules expiry with alarms and checks the deadline on each command.
  Waiting rooms expire after ten minutes.
  An unclaimed room expires earlier if the host stays disconnected for one minute.
  Finished games remain available for up to ten minutes.
  An untimed game can idle for one day.
  The absolute room limit is seven days.
  Cleanup can occur later if an alarm is delayed.
  Enabled rating servers keep the player digest, rating and game count separately.
- On first use after the service wakes, the Worker replays the game and checks the recorded moves against the decision receipts.
  The Worker checks the saved clock bounds, result and socket bindings.
  If an expected binding is missing on recovery, the Worker closes a waiting room or stops a live game without a winner.
  A normal disconnect still allows a player to return.
  Invalid records remain unavailable until cleanup.
  Test recovery and timekeeping on the hosted service before a stable release.
- When a room receives an update, the Worker scopes older credential records to the room and role.
  Old and new decision receipts can coexist.
  An older Worker cannot read the new credentials or compact receipts.
  Allow active test rooms to close before rolling back to an older format.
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
