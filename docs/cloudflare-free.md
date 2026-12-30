# CINES on Cloudflare Free

The pilot serves `playcines.ssudake.com`.
Keep ranked play off.
[Deployment instructions](cross-platform.md#service-operation) cover the custom domain and exact route.
Leave the blog, zone wildcard and subscriptions unchanged.

## Protect the connection

The following two rules live in the Cloudflare dashboard.
Wrangler does not create or replace them.

1. The custom rule **CINES - reject invalid multiplayer requests** uses **Block**.

   ```text
   (http.host eq "playcines.ssudake.com" and starts_with(http.request.uri.path, "/cines/") and (not http.request.uri.path in {"/cines/v1" "/cines/web/v1"} or http.request.method ne "GET" or http.request.uri.query ne "" or not any(lower(http.request.headers["upgrade"][*])[*] eq "websocket")))
   ```

2. The [Free rate limit rule](https://developers.cloudflare.com/waf/rate-limiting-rules/) **CINES - limit multiplayer connection bursts** counts by IP.
   Block traffic above 16 requests in 10 seconds for 10 seconds.

   ```text
   (http.request.uri.path in {"/cines/v1" "/cines/web/v1"})
   ```

   Free supports path matching across the zone.
   Check for the same paths on other hosts before reusing these rules.
   Shared networks can hit the limit together.
   The Worker also limits upgrades to 20 per minute per source at each location.

The [WAF inspects the initial connection](https://developers.cloudflare.com/network/websockets/).
The service enforces command limits after the upgrade.
It accepts 10 commands per second per socket.
The five-second deadline for a new socket still applies during server verification.

## Admit players

- Stop new rooms at 48 active or waiting games or 16 unclaimed invitations.
  Allow two unclaimed invitations per source.
  Reject a duplicate open invitation.
  Delete an abandoned invitation after a one-minute reconnect window or its original deadline, whichever comes first.
- Keep the last 16 of 128 connections for returning seats.
  A new room or guest cannot take a connection above 112.
  Up to 16 sockets may wait for the first command.
  Allow eight additional pending sockets for the resume protocol.
  All clients must still prove the seat.
  A full handshake queue can temporarily delay a reconnect.
- Count successful starts in the last minute.
  At four starts from a source, 20 starts in total, or 12 unclaimed invitations, require verification for new browser hosts.
  Stop at eight starts per source or 32 in total.
  Clients without verification support receive a busy response when a check is required.
  Joins and resumes do not require Turnstile.
  A rematch needs new capacity.
- The managed Turnstile widget **CINES private rooms** allows only `playcines.ssudake.com` with pre-clearance off.
  Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` as encrypted Worker bindings through Cloudflare.
  Keep both values out of Git, shell history, logs and support reports.
  If either is absent, a request that needs verification receives a busy response.
- Only the hosted browser on the presence protocol may retry a create command with a proof.
  This command can use up to 3,200 bytes including a proof of up to 2,048 characters.
  The normal command limit stays at 1,024 bytes.
  The server checks the [Siteverify response](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), hostname, action and request ID.
  It checks capacity again before creating the room.
  No player keys or invitations go to Siteverify.

## Watch usage

See [CINES web analytics](analytics.md) for hostname traffic, weekly private games and reporting limits.

Run `npm run usage` in `web/` after signing in with Wrangler.
For multiple accounts, set `CLOUDFLARE_ACCOUNT_ID` to select the account.
The command reads aggregate analytics for the current UTC day.
It returns 2 at 50%, 70% or 85% of a monitored limit or on reported resource errors.
It returns 1 if the query fails.
The report covers Worker requests and SQLite rows read and written across the account.
Check the dashboard for Durable Object requests, duration and storage.

The Worker records a daily estimate for its own private game writes.
It reserves small blocks with each live room and charges cleanup when it runs.
It counts receipt inserts, room updates, admissions, meter updates and alarm changes.
It stops new rooms and rematches at 70,000 estimated writes.
It still accepts eligible joins, resumes, moves and cleanup.
This leaves a reserve for games in progress.
The meter starts at rollout and resets at midnight UTC.
It cannot see earlier usage or consumption by other services.

In Workers Logs, look for **CINES daily write estimate** at 50,000, 70,000 and 85,000 writes.
**CINES admission pressure** indicates ten refusals in a minute in one running instance.
Hibernation can reset that signal.
Request invocation logs and traces stay disabled.
These alerts do not send email.

If traffic spikes, compare WAF events with the report.
Check for shared networks before tightening a rule.
If necessary, temporarily block only the multiplayer paths on the CINES host.
Keep the static board available and verify both sites after changes.
The [Free limits](https://developers.cloudflare.com/durable-objects/platform/pricing/) can still interrupt online games.
Do not use a paid plan as an automatic fallback.
