# CINES web analytics

Use **completed games in the last seven full days** as the weekly measure of play.
Report local and private games separately.
GA4 covers the browsers that allow analytics.
The room service counts each private game once across its two seats.

## Read the reports

| Question | Report | What to count |
| --- | --- | --- |
| How many browsers played? | Google Analytics → CINES Chess → Reports → Engagement → Events | Users for `game_start` and `private_start`. Use the union for a combined count. |
| How many visited or came back? | Reports → Acquisition and Retention | Active users over 1, 7 and 30 days, new and returning users, and cohort retention at days 1, 7 and 30. |
| Which sources bring players? | Traffic acquisition | Break down by session source and device. The board passes only selected public referral domains. |
| How many local games finished? | Engagement → Events | Count `game_complete`, the key event. Break down by game mode, difficulty, engine and outcome. |
| Do players finish? | Explore → Funnel exploration | Compare `game_start` and `game_complete`. Use a separate funnel for `room_joined`, `private_start` and `private_complete`. Funnel users can play many games. |
| How many private games finished? | Cloudflare Data Studio | Run [the weekly query](../web/weekly.sql). Use `games_completed`. |
| How much traffic reached the site? | Run `npm run traffic` in `web/` | Seven 24-hour windows of Cloudflare estimates for the play hostname, ending five minutes ago. |
| How close is the account to Free limits? | Run `npm run usage` in `web/` | Account totals and resource warnings since midnight UTC. See [quota controls](cloudflare-free.md). |

Use **Realtime** in the CINES Chess property to check new opted-in activity.
GA4 uses India time.
Select a date range that excludes the partial day.
A browser may represent several people, and a person can play on several devices.
Offline play, privacy signals, blockers and declined visits reduce GA4 coverage.
No events are backfilled.

### Google event definitions

- A page view uses the canonical board URL.
  A single `board_ready` reports load time in `board_ms`.
  Look for `board_error`, `storage_error`, `engine_error` and `engine_fallback`.
- The first human move starts a local game.
  A saved result counts only on the transition from play to a final result.
  `duration_sec` includes pauses and has a seven-day cap.
  `rematch` counts a new rematch.
  Computer outcomes use the player's perspective.
  Divide wins by completed computer games for the win rate.
  Shared games use White, Black or draw.
- `engine_reply` records the first computer move and `reply_ms`.
  In Explore, divide the total milliseconds by the number of reply events for the mean.
  Use the same method for board load and local duration with their own event counts.
- `room_created`, `room_joined`, `invite_failed`, `private_start`, `private_complete`,
  `private_disconnected`, `private_resumed`, `private_left` and `private_aborted` describe participation.
  Each player can send an event.
  Count finished rooms only in the server report.

### Cloudflare reports

Open **Durable Objects**, select the CINES play **Club** namespace and open [Data Studio](https://developers.cloudflare.com/durable-objects/observability/data-studio/).
Select the existing object named `club-v1` and open the query editor.
Run only [weekly.sql](../web/weekly.sql) against `cines_daily`.
The query uses seven complete UTC days.
A partial first week has no earlier data.
Count starts and completions by their event dates.
Dividing joins by invitations gives a period estimate because invitations can cross midnight.
Aborts, unclaimed invitations and manual departures are separate.
The table has one row per active UTC day and drops days older than 399 days on the next update.
It contains no player IDs, moves, links, keys or room IDs.
Reads and writes use the existing Free allowance.

Both command-line reports use the current Wrangler login.
Traffic needs zone read and analytics read access.
Visits and page counts use successful root HTML responses.
Device counts refer to those responses.
Automatic requests and bots can contribute.
Upgrades count successful WebSocket handshakes, including reconnects.
Refused responses are HTTP 403 and 429.
Errors are HTTP 5xx.
These counts alone cannot identify attacks.
The report excludes the `CINES-Test` user agent.
Cloudflare's raw dashboard can still include tests.

## Data boundaries and operation

The **Allow** and **Decline** controls have equal weight below the board.
Use **Analytics on** or **Analytics off** in the footer to change the choice.
The browser remembers the choice.
The Google tag runs only on the separate static site `cinesmetrics.ssudake.com` after permission from the hosted board.
Host-only analytics cookies expire after 90 days of inactivity.
Withdrawal stops forwarding and requests cookie deletion.
The tag receives selected event names, categories and bounded times.
The browser also sends normal request data to Google when it loads the tag.
See [how Google uses site data](https://policies.google.com/technologies/partner-sites).
Advertising consent is denied.
Automatic interaction measurement is off.
No invitation, query, fragment, PGN, board position or player key belongs in analytics.

### Configure a deployment

A fresh checkout has no Google measurement ID.
To enable the consent prompt, set `CINES_GA_STREAM` in the deployment environment to the public GA4 measurement ID for the play host.
For repeat deployments from one machine, put `CINES_GA_HOST` and `CINES_GA_STREAM` in the ignored file `web/.env.deploy.local`, one assignment per line.
Use the exact play hostname without a scheme or path.
The deployment script ignores the file for other hosts.
An explicit environment value takes precedence.
Use `CINES_GA_STREAM="" npm run deploy:test` to deploy without the Google tag.

From `web/`, run `npm run deploy:test -- --dry-run` to build, test and check both Worker packages without publishing.
With a measurement ID, `npm run deploy:test` publishes the isolated static page before the board.
The ID is public in the analytics page script.
The page needs permission from the board to start the tag.
Keep credentials and API secrets out of the build.
Local builds, automation and native packages do not load Google Analytics.
The room service still counts aggregate private play from supported clients.
Test hosts and rooms already active at rollout are excluded.
Never send test games to GA4 or use a live invitation for analytics checks.
The Playwright fixture intercepts requests on reserved test domains.
