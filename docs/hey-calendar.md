# HEY Calendar and Guide availability

Nopal offers meeting times inside a Guide’s office hours, excluding organization holidays, existing Nopal bookings and busy time from connected HEY calendars. **Calendar setup is optional and belongs in Profile, not client onboarding.** Guides do not need a CLI or a process running on their own computer.

- [Connect and manage calendars](#connect-and-manage-calendars)
- [How Nopal decides what is bookable](#how-nopal-decides-what-is-bookable)
- [Authorization and privacy](#authorization-and-privacy)
- [Automatic sync and recovery](#automatic-sync-and-recovery)
- [Deployment and configuration](#deployment-and-configuration)
- [Troubleshooting](#troubleshooting)
- [Validation](#validation)
- [Local pilot and historical probes](#local-pilot-and-historical-probes)

## Connect and manage calendars

Only signed-in organization Guides can manage availability. A platform Admin or Super role alone is not enough. Impersonation cannot be used to set up a calendar or preview availability. Former Guides can still disconnect an existing grant, but scheduled reads skip them.

1. **Profile → Availability → Office Hours:** save your timezone and weekly hours. This does not connect HEY or add you to a scheduler.
2. **Calendars:** review the disclosure and continue to HEY. **Read access includes email** on the accounts you approve. Leave Write and Send off. Turn on **Your personal calendar** if you want to include calendars shared from outside HEY; it is off by default.
3. **Choose calendars:** Nopal initially uses every calendar selected in HEY at connection time. Narrow the selection to the calendars that should block meetings. The picker groups calendars by owner email when available and numbers unnamed calendars. You must keep at least one selected. The picker filters busy times, not HEY permissions. It never changes HEY settings.
4. **My Available Hours:** compare upcoming openings with your actual calendar. Choose a scheduler and meeting length. The preview shows up to 40 starts per length in your timezone. If you have no named scheduler, it uses the default rules and your first organization’s holidays. This is not a booking link.

**Refresh** recalculates the preview from saved data. **Sync now** requests a fresh HEY read. Check the last successful sync, automatic sync status and selected calendar count in Calendars. A successful sync does not prove that you authorized every intended account.

**Disconnect** removes the local credentials and busy times without canceling meetings. Nopal also tries to revoke access when live sync is enabled. If revocation is not confirmed, remove Nopal in **HEY → Login & Security → Connected Apps**.

## How Nopal decides what is bookable

[The scheduler](../fruits/app/data/schedulerBooking.server.ts) calculates the same offer on page load and submission. It includes only current, unsuspended Guides on that scheduler. It combines saved hours, notice and booking limits, holidays, Nopal bookings and calendar conflicts. A conflict can rule out a longer meeting while leaving a shorter one available.

| Calendar state | What the scheduler offers |
| --- | --- |
| No connection | Office hours minus holidays and Nopal bookings. |
| Connected | Only slots covered by complete snapshots from **every** connection, with each last successful sync less than 30 minutes old. |
| Transient read failure | The last complete snapshot remains usable while fresh. |
| Unsynced, incomplete or stale | No slots for the affected Guide. A failed database read is never an empty calendar. |

The [MCP provider](../packages/robustness-core/src/data/heyMcp.server.ts) reads HEY-expanded weeks, including boundary weeks and paginated results. The [busy collector](../packages/robustness-core/src/data/heyCalendar.server.ts) ignores non-events and declined events. Tentative, unanswered and all-day events count as busy. HEY’s all-day end date is inclusive; local midnights are calculated in the Guide’s timezone. Nopal clips and merges intervals as UTC `[start, end)` ranges. Missing selected calendars, ambiguous event identities or incomplete weeks fail the read rather than returning false availability.

Changing timezone or calendar selection invalidates the old snapshot immediately and fences out in-flight writes. Changing hours alone keeps the snapshot. An explicit selection is pinned to calendar IDs; a stored `null` selection follows all visible calendars.

### Booking and moving meetings

Before writing a booking or move, Nopal rechecks the exact interval. With live sync enabled it first attempts a full-window refresh, subject to the lease, cooldown and backoff. Candidates share an eight-second provider budget. The final database check runs even when the refresh is skipped or fails. A public scheduler may try another available Guide; a private choice never switches Guides. A rejected move keeps the original meeting.

Nopal protects concurrent bookings in its database, but external calendar changes and a Nopal write are not atomic. A change after the read or during cooldown can still be missed. Booking pages receive openings, not busy intervals or provider metadata.

The [emailed calendar file](../fruits/app/data/meetingCalendar.ts) uses `METHOD:PUBLISH`, without organizer or attendees. It is an optional import, not an RSVP request. Nopal bookings block time from creation until canceled or moved in Nopal. Importing the same event into HEY does not double-count it. Declining an import does not release the Nopal booking.

## Authorization and privacy

HEY support confirmed that self-registered clients use [hosted MCP](https://www.hey.com/mcp/), not the direct Calendar API. There is no calendar-only scope or free/busy endpoint. Nopal calls only [`list_calendars`](https://www.hey.com/ai/tools/#list_calendars) and [`get_week`](https://www.hey.com/ai/tools/#get_week). No AI model, email tools, calendar writes or CLI fallback are involved.

- **Issuer:** `https://app.hey.com` ([OAuth discovery](https://app.hey.com/.well-known/oauth-authorization-server)). **MCP endpoint and OAuth resource:** `https://mcp.hey.com/mcp` ([resource metadata](https://mcp.hey.com/.well-known/oauth-protected-resource/mcp)). Send the resource at authorization, exchange and refresh.
- [The web route](../fruits/app/routes/api.calendar.hey.tsx) starts with a same-origin POST and S256 PKCE. A signed, host-only Secure HttpOnly SameSite=Lax cookie binds the owner, verifier, state, installation ID and registered callback for five minutes. The callback rechecks the owner and Guide role, validates state and issuer, clears the cookie and redirects to Profile without authorization parameters. Empty selections abort setup and trigger best-effort revocation.
- HEY can return full events, journal entries and other private content. Process responses in memory. Names and owner emails are display-only; the owner’s picker response is private and not cached. The [connection store](../packages/robustness-core/src/data/calendarConnections.server.ts) persists encrypted credentials, selected IDs, timezone, bounded busy intervals, coverage and sync metadata, not event details. Credentials are sealed with AES-256-GCM and bound to the owner, connection and provider.
- Derive ownership from sign-in, not submitted human IDs. Never log authorization links, callback query strings, cookies, headers, provider bodies, credentials or raw busy times. Keep them out of proxy logs, monitoring and support reports too.

## Automatic sync and recovery

[The app server](../fruits/server.js) starts its polling loop 10–30 seconds after startup when enabled. Each process generates its own internal `CALENDAR_TICK_SECRET` for `POST /api/calendar/sync`. Do not configure or copy it. General `CRON_SECRET` neither starts nor authorizes calendar polling.

| Trigger | Behavior |
| --- | --- |
| Connect or save a selection | Attempt an immediate read. A failed first read leaves a pending or failed connection for retry, not a duplicate. |
| Automatic polling | Check about one minute after each batch. A successful read becomes due five minutes after completion, so expect about five to six minutes between reads. |
| Sync now or booking-time read | May advance the schedule after a one-minute cooldown. Cannot bypass failure backoff. |
| Failure | Retry after 1, 2, 4, 8, 16, 32, then 60 minutes. A later HEY `Retry-After` on 429 or 503 takes precedence. |

The [sync worker](../packages/robustness-core/src/data/calendarSync.server.ts) takes up to 20 due connections, oldest first, processes them serially and stops starting new work after 30 seconds. Each read covers the Guide’s longest scheduler horizon (default 14 days), plus a day for meeting duration and 30 minutes for elapsed time. Success replaces the whole snapshot, not just the requested slot.

The database checks ownership, provider, eligibility and lease in one claim. A two-minute lease lets another process recover after a crash. Each claim increments a revision so a late result cannot overwrite newer data or recreate a disconnected record. HEY requests have 15-second deadlines within a one-minute refresh budget.

[OAuth renewal](../packages/robustness-core/src/data/heyOAuth.server.ts) runs under the same lease when access expires within five minutes. It saves rotated credentials before reading weeks, so a later read failure does not lose the replacement. The short booking deadline never starts a rotating exchange.

## Deployment and configuration

Use a separate OAuth registration and encryption key per environment. **Never enable live access on staging or a production database clone.** Apply [0018](../db/migrations/0018_calendar_connections.surql), [0019](../db/migrations/0019_calendar_sync.surql) and [0020](../db/migrations/0020_calendar_timezone.surql) before deploying. The scheduler reads the calendar table even with polling off. The production database release runs migrations automatically; verify the migration records before enabling the app.

Register one public web client per deployment at `POST https://app.hey.com/oauth/clients`, not one per Guide. Use the exact HTTPS callback, token endpoint authentication `none`, response type `code`, grants `authorization_code` and `refresh_token`, and scope `read`. Do not reuse a CLI or loopback registration.

| `fruits` setting | Purpose |
| --- | --- |
| `SESSION_SECRET` | Stable signing secret of at least 32 characters. Preserve the existing production value. |
| `CALENDAR_ENCRYPTION_KEY` | Independent 32 random bytes encoded as 64 hex characters. Share across machines in one environment. Losing or replacing it makes existing credentials unreadable without re-encryption or reconnection. |
| `HEY_OAUTH_CLIENT_ID` | Public ID returned by web registration. No client secret. |
| `HEY_OAUTH_REDIRECT_URI` | Exact registered URL, `https://<app-host>/api/calendar/hey`. |
| `CALENDAR_SYNC_ENABLED=true` | Allow live reads, selection, booking-time refresh and remote revocation. |
| `HEY_OAUTH_ENABLED=true` | Allow new connections on the configured origin. Requires live sync. |
| `CALENDAR_POLLING_ENABLED=true` | Enable automatic reads separately from general cron. Requires live sync. |

All three switches default off. Restart affected processes after configuration changes. Keep keys outside source control, shell history, Compose dumps and build contexts.

### Private devbox

For an isolated `onboarding` instance with a consenting Guide, run on the devbox host:

```sh
devbox migrate onboarding
node fruits/scripts/hey-devbox.mjs onboarding --register
devbox sh onboarding
```

Inside that instance’s shell, run `docker compose up -d --no-deps fruits`. The [registration helper](../fruits/scripts/hey-devbox.mjs) creates `~/.config/nopal-hey/nopal-onboarding.env` outside the checkout and preserves it on reruns. Only `fruits` loads it. First activation replaces the fallback session secret and requires signing in again. To test polling, set `CALENDAR_POLLING_ENABLED=true` in that private file and recreate `fruits` again. Leave general cron disabled.

Check `https://onboarding.dev.nopal.green/api/health` from a browser on Tailscale. HEY redirects the browser to the callback on that same origin; it does not need inbound access to the devbox. No public tunnel is required. Disconnect before retiring the stack.

### Production and rollback

Production uses Fly app `nopal-fruits` and `https://o.nopal.build/api/calendar/hey`. The initial rollout enabled all six calendar settings in release v108. Both machines passed health checks. The worker runs in `fruits`; there is no separate worker deployment for this integration.

For a new environment, deploy with the switches off first. Enable live sync and OAuth for a controlled account, then enable polling. Check `fly status -a nopal-fruits`, `/api/health`, and aggregate `[cron] calendar/sync` counts. Idle ticks do not log. Verify that **Last synced** advances twice without manual refresh or a booking.

To pause polling, disable `CALENDAR_POLLING_ENABLED` on every app machine. Disable `HEY_OAUTH_ENABLED` to stop new grants. Disable `CALENDAR_SYNC_ENABLED` to stop all live reads and remote revocation. If revocation is required, disconnect before turning off live sync or revoke directly in HEY. Existing connections still constrain scheduling and will hide slots after 30 minutes without fresh coverage. Do not roll back the database or replace the encryption key to pause the service.

## Troubleshooting

Use the `HEY-…` reference shown on the Calendars tab. [The error catalog](../fruits/app/data/heyConnectionErrors.ts) lists the messages and recovery steps. Share only the reference and sanitized message.

- **Sign-in, cookie or state error:** start again from Profile in one browser tab, signed in as the same Guide. Allow cookies and finish within five minutes.
- **Client or resource error:** verify the deployment’s client ID, callback and MCP resource. Do not register repeatedly or try the direct API.
- **Missing calendars or unexpected openings:** check authorized accounts, **Your personal calendar**, visibility in HEY, Nopal’s selection and timezone. If a selected calendar disappears, restore it or deliberately save a new selection. Unnamed calendars are retained by ID.
- **No openings:** check saved hours, holidays, notice, booking window, meeting length and calendar freshness. Use Sync now, then refresh the preview. Repeated failures may be in backoff.
- **Storage or renewal failure:** check the environment’s key, migrations and connection status. If the grant was revoked, disconnect and authorize again. If cleanup failed, check HEY Connected Apps.

## Validation

From `fruits/`, run:

```sh
pnpm typecheck
pnpm exec tsc -p ../packages/robustness-core/tsconfig.json --pretty false
pnpm build
pnpm exec vitest run app/tests/calendar*.test.ts app/tests/hey*.test.ts app/tests/scheduler*.test.ts app/tests/potentialClientBox.test.ts scripts/hey-*.test.ts
```

Set `CALENDAR_TEST_SURREAL` to the absolute path of a SurrealDB 3.3.0 executable to include the disposable database suite. It runs on loopback with synthetic credentials, a simulated clock and test providers, not the app database or live HEY accounts.

**Verified on the private devbox:** web OAuth, two unattended reads 301 seconds apart, and real busy intervals removing otherwise bookable starts. The Guide preview matched the scheduler for each meeting length. Tests also cover concurrent renewal, backoff, stale coverage, timezone changes and disconnect races.

**Live checks to repeat after rollout:**

- Compare a known conflict and a free gap against both Profile and the booking page. Test multiple accounts, shared calendars, a narrowed selection, and a selected calendar that disappears.
- Check recurring, moved, deleted, canceled, declined, tentative, unanswered, all-day, overlapping and overnight events. Include a DST transition and week boundary. Do not assume a cancellation or free/transparent flag is exposed.
- Test authorization denial, disconnect, provider revocation and reconnection with a consenting account. Check desktop and mobile. Verify unattended renewal across actual token expiry and monitor rate limits. The pilot did not establish a numeric quota or long-term renewal reliability.

## Local pilot and historical probes

These are developer diagnostics, **not** steps for a Guide to connect. Use Node 22.18+ from the repository root. Dates are UTC, start inclusive and end exclusive, 1–31 days apart. Substitute dates with known meetings and gaps, and use the Guide’s IANA timezone for all-day events.

```sh
node fruits/scripts/hey-oauth.mjs 2026-12-28 2027-01-04 America/Chicago --register --compare-cli --diagnose
```

`--register` creates **Nopal Calendar Pilot** only if no cached public ID exists. The [pilot](../fruits/scripts/hey-oauth.mjs) keeps the public ID and installation UUID in ignored `fruits/tmp/hey-pilot-client-id` and `fruits/tmp/hey-pilot-install-id`. The same `install_id` accompanies authorization and exchange. Removing it may trigger a new-device notice. Omit `--register` on later runs.

Open the printed URL within five minutes. The callback is `http://127.0.0.1:43827/oauth/hey/callback`; privately forward that port for a remote workspace. Approve Read only. Each run needs new authorization. The pilot reads weeks in memory, repeats the range with a refreshed grant if issued, and attempts revocation of all tokens, including rotated ones. If interrupted or revocation fails, disconnect the pilot in HEY Connected Apps.

- `--compare-cli` compares the exact merged intervals against an independently signed-in [HEY CLI](https://github.com/basecamp/hey-cli/blob/main/docs/cli.md). Omit it if the CLI is unavailable. Use a trusted machine: CLI credentials can fall back to plaintext without an OS keyring.
- `--diagnose` adds `list_calendars` and reports counts, not names or addresses. `weeks` includes boundary weeks; `pages` counts first-pass week calls. `inRange` counts non-declined rows before merging. `busyIntervals` counts merged blocks, not events. `personal` counts calendar records, not the consent switch. Check `cliComparison: match`, `eventsWithoutCalendar: 0` and `eventsOutsideSelection: 0`. Missing IDs can make source comparisons inconclusive.
- `refresh: read verified` means the two reads agreed, not that long-term renewal is proven. Share only the summary or sanitized error, never sign-in links, callback URLs, raw output or event times.

**Pilot findings:** business-only consent missed conflicts. Including the personal account produced the same merged interval as the CLI for the example week. Six in-range rows collapsed into one continuous block across two CLI source calendars. Both runs reported a 14-day access token lifetime and successful immediate refresh. A merged match can hide individual discrepancies. The CLI week baseline matched seven daily reads, including a recurring occurrence and a multi-day event.

### Historical CLI and direct API checks

```sh
node fruits/scripts/hey-cli.mjs 2026-12-28 2027-01-04 America/Chicago
```

The [CLI probe](../fruits/scripts/hey-cli.mjs) uses `hey event week DATE --all --json` including adjacent weeks. `hey event list` returns stored series rather than every occurrence. See the [period SDK](https://github.com/basecamp/hey-sdk/blob/b10c2a0bbb43c3fe7d7ef203169f5d0b9d5f2e36/go/pkg/hey/calendar_periods.go) and [wire examples](https://github.com/basecamp/hey-sdk/blob/b10c2a0bbb43c3fe7d7ef203169f5d0b9d5f2e36/go/pkg/hey/calendar_periods_test.go).

The original direct week read returned `401 invalid_token` after successful authorization. Using `https://app.hey.com` as the resource returned `invalid_target`. The [historical probe](../fruits/scripts/hey-busy.ts) reads `GET /calendar/weeks/YYYY-MM-DD.json` and may check `/calendars.json` after an initial authorization failure. It requires separately authorized direct access, **not** Nopal’s MCP tokens. Only with that access, supply `HEY_TOKEN` via a local secret manager and run `TZ=America/Chicago node fruits/scripts/hey-busy.ts 2026-12-28 2027-01-04`. Its UTC intervals are private, and an error never means free time.

The [API model](https://github.com/basecamp/hey-sdk/blob/b10c2a0bbb43c3fe7d7ef203169f5d0b9d5f2e36/spec/hey.smithy) and [cursor-based change feeds](https://github.com/basecamp/hey-sdk/blob/b10c2a0bbb43c3fe7d7ef203169f5d0b9d5f2e36/go/pkg/hey/calendar_changes.go) informed discovery, not the production transport. A [per-calendar ICS feed](https://help.hey.com/article/829-share-a-hey-calendar) was considered but is not used by this integration.
