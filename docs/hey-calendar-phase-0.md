# HEY → Nopal busy times: Phase 0

**Current decision:** pilot [HEY's hosted MCP server](https://www.hey.com/mcp/) using a locally registered **Nopal Calendar Pilot** public client. HEY support confirmed that self-registered apps cannot call the direct Calendar API. The [protected resource](https://mcp.hey.com/.well-known/oauth-protected-resource/mcp) is `https://mcp.hey.com/mcp`, with `https://app.hey.com` as issuer. `read` **includes email**. Nopal accepts this for the consenting local pilot only. No model, mail tools, calendar writes, persistent tokens, production connections or scheduler changes.

## What we verified (2026-12-26)

- [Live OAuth discovery](https://app.hey.com/.well-known/oauth-authorization-server) advertises authorization code with S256 PKCE, refresh, revocation, a registration endpoint and client ID metadata documents. Registration is advertised, not proven for Nopal's production callback. **Only `read`, `write`, `send` are listed.** Do not represent `read` as calendar-only. Confirm with HEY whether narrower access exists before collecting credentials. If not, decide explicitly whether broader read access is acceptable; otherwise keep manual hours or offer per-calendar ICS separately.
- The [CLI](https://github.com/basecamp/hey-cli/blob/main/docs/cli.md) supports `hey calendar list`, `hey event day YYYY-MM-DD` and `hey event week YYYY-MM-DD`. `hey event list` returns stored series, not every occurrence. Use the [period API](https://github.com/basecamp/hey-sdk/blob/b10c2a0bbb43c3fe7d7ef203169f5d0b9d5f2e36/go/pkg/hey/calendar_periods.go) for HEY-expanded occurrences, including those without a stored ID. [SDK wire examples](https://github.com/basecamp/hey-sdk/blob/b10c2a0bbb43c3fe7d7ef203169f5d0b9d5f2e36/go/pkg/hey/calendar_periods_test.go).
- Weeks cover the identity's **currently switched-on calendars**, not just its Nopal email account. Hidden calendars can be missed; personal calendars can be included. Don't toggle HEY settings. Before supporting a Nopal picker, check `GET /calendars.json` (`selected_calendar_ids`) and whether every occurrence identifies its calendar. Never infer free time for a selected calendar that disappeared.
- No dedicated free/busy operation, free/transparent flag, cancellation flag or calendar webhook found in the [API model](https://github.com/basecamp/hey-sdk/blob/b10c2a0bbb43c3fe7d7ef203169f5d0b9d5f2e36/spec/hey.smithy). Treat present events as busy except `attendance_status: declined`, including tentative, unanswered and all-day events. Check whether canceled events disappear. Periods can include **other private content**, including journal records; discard it in memory. Never log raw responses.
- [Calendar change feeds](https://github.com/basecamp/hey-sdk/blob/b10c2a0bbb43c3fe7d7ef203169f5d0b9d5f2e36/go/pkg/hey/calendar_changes.go) use cursors, not webhook delivery. Later, use changes to invalidate cached weeks, with periodic full refresh. No numeric quota verified. The model marks 429/503 retryable; production should back off, honor Retry-After and preserve last good coverage. This probe stops on errors.

## Run locally

Use Node 22.18+ from the repository root on the browser machine:

```sh
node fruits/scripts/hey-oauth.mjs 2026-12-28 2027-01-04 America/Chicago --register --compare-cli
```

The original hardcoded public client ID was rejected by HEY with `invalid_client` before consent. The cause is unconfirmed. `--register` explicitly creates a public client at HEY's advertised `/oauth/clients` endpoint only if there is no local ID. Only the public ID is saved to git-ignored `fruits/tmp/hey-pilot-client-id`; subsequent runs reuse it and can omit `--register`. This is for the local pilot, not per-teammate onboarding. If a new ID is also rejected, stop and ask HEY support to check the public ID rather than registering repeatedly.

Open the printed HEY URL within five minutes. With a remote workspace, forward port 43827 privately to the same local port first. The registered callback is `http://127.0.0.1:43827/oauth/hey/callback`. Do not share sign-in or callback URLs. Approve only **Nopal Calendar Pilot**, select the intended accounts and leave Write and Send off. HEY advises enabling **Your personal calendar** to include calendars shared from outside HEY. This is optional; choose it only if comfortable including that content. Use your actual timezone for all-day dates (defaults to the machine zone); dates are UTC, end exclusive, 1–31 days. Omit `--compare-cli` to skip the optional comparison with an independently authenticated local HEY CLI. Neither path exports CLI credentials.

By default the only MCP tool called is [`get_week`](https://www.hey.com/ai/tools/#get_week). It can return full events, journal entries and other private calendar data. The pilot processes structured results in memory, follows numeric offsets for truncated weeks, discards non-event content and merges event times. It repeats the range once with a refreshed grant if issued, then attempts to revoke all tokens, including rotated ones. The new registration requests both authorization code and refresh grants; refresh token issuance is not guaranteed. A successful immediate refresh does not establish unattended access over time or permission to poll.

Share only the final summary or sanitized error, never the sign-in link. `weeks` includes boundary weeks, `pages` counts first-pass tool calls, `busyIntervals` is a merged count, not an event count. `refresh: read verified` means both reads agreed. `cliComparison: match` checks the exact merged UTC intervals locally; a mismatch warrants checking account selection, timezone and external calendar access. Use a range with known events.

**Live MCP pilot (2026-12-28 to 2027-01-04, end exclusive):** Business-only authorization yielded no busy intervals despite CLI conflicts. After including the personal account, MCP and CLI returned exactly the same merged UTC interval. Six in-range MCP event rows contributed to one continuous block; both CLI source calendars were listed and selected by MCP. Both runs reported a 14-day access token lifetime and successful immediate refresh. This verifies merged availability for the tested range, not individual event parity, long-term renewal or polling limits.

**Onboarding implication:** Explain that authorization determines calendar coverage and that read access includes email for authorized accounts. Keep personal access optional. Have the person confirm which calendars should block bookings and preview their availability. A successful sync alone cannot establish that all intended calendars were authorized. Before rollout, compare a second range with several separate busy blocks and known gaps.

For a mismatch, repeat the same command with `--diagnose --compare-cli` (no new registration). This adds one read-only [`list_calendars`](https://www.hey.com/ai/tools/#list_calendars) call. HEY may return calendar names and owner addresses; the report contains counts only. `mcpCounts` counts first-pass rows across whole weeks, including boundary days and possible duplicate events. `inRange` counts non-declined event rows before merging. `cliSources` compares distinct calendar IDs for in-range CLI busy events with the MCP list and selection locally. Missing IDs or different ID formats can make that comparison inconclusive. `personal` counts calendar records marked personal, not the state of the consent switch. Check that the same HEY accounts were selected and **Your personal calendar** was enabled for externally shared calendars.

**Historical direct API result:** the code exchange succeeded with `read`, but the first direct week returned 401 `invalid_token`. `resource=https://app.hey.com` failed with `invalid_target`. The current pilot requests the MCP resource at authorization, exchange and refresh; there is no direct API fallback.

The pilot sends the same `install_id` in the authorization URL and token exchange as required by HEY's SDK. Alongside the public client ID, the random installation UUID persists in git-ignored `fruits/tmp/hey-pilot-install-id`; deleting it may cause a new-device notification. The pilot checks state, issuer, S256 PKCE and an explicit `read` grant, then calls the hosted MCP server. It attempts token revocation on completion or calendar failure. If interrupted or revocation fails, check HEY Connected Apps and disconnect the pilot manually. Each run requires a new authorization. No app-wide login or background sync is configured.

## Historical direct API probe (not for MCP tokens)

Only for an identity already authorized for direct API access with `HEY_TOKEN` supplied by a local secret manager (never in chat, source or command history):

```sh
node fruits/scripts/hey-busy.ts 2026-12-28 2027-01-04
```

Replace dates with the UTC range to inspect, start inclusive, end exclusive, max 31 days. Reads `GET https://app.hey.com/calendar/weeks/YYYY-MM-DD.json`, including boundary weeks for timezone coverage. On a generic 401/403 for the first week it also checks the status of `GET /calendars.json`, discarding its body. A 200 there suggests a week-specific failure. Report only the sanitized failure line, not the authorization URL. Prints only merged `{ startsAt, endsAt }` UTC intervals to stdout; times are still private. No automatic token refresh. A failed run is **not** an empty calendar. Offline tests from `fruits/`: `pnpm exec vitest run scripts/hey-busy.test.ts scripts/hey-oauth.test.ts`.

## Read-only CLI validation while OAuth is pending

From the repository root, using an already signed-in HEY CLI (tested on 1.15.0):

```sh
node fruits/scripts/hey-cli.mjs 2026-12-28 2027-01-04 America/Chicago
```

Replace the example timezone with the person's IANA timezone. The range remains UTC, end exclusive. The zone converts HEY's UTC all-day date labels to local midnights. For the direct API probes above, set `TZ` to the same zone before launching Node. The CLI pilot invokes only `hey event week DATE --all --json`, including adjacent weeks for coverage. It never exports the CLI token. Use a trusted local machine: the CLI can store credentials in plaintext if the OS keyring is unavailable. This is not a production authorization strategy.

Live check: the merged UTC baseline from the CLI matched seven individual day reads. The sample included a recurring occurrence and a multi-day event; the latter appeared on its listed end date but not the next day. Declined events were tested with fixtures only. A merged interval can hide individual meetings inside an all-day block. Run the offline tests above with `scripts/hey-cli.test.ts` as well.

## Live checks before Phase 1

1. Verify the actual HEY consent screen, read-only grant and revocation on a test identity. Test refresh separately with a future long-lived web client. Do not reuse the CLI's OAuth client for Nopal.
2. Compare output locally with HEY's week view: normal, recurring, moved/deleted occurrence, tentative, unanswered, declined, canceled, free, all-day, overlapping and overnight events. Include a DST transition and a week boundary. Check for missing events and extra blocks, not just successful HTTP responses.
3. Confirm selected versus hidden calendars, imported subscriptions and linked accounts. Check whether changing visibility invalidates coverage. If needed, compare against the same test calendar's [ICS feed](https://help.hey.com/article/829-share-a-hey-calendar) manually; no feed URL is required by the probe.
4. Record only discrepancies and timing, not event details. Confirm quota and permission scope before choosing the production refresh cadence. Direct third-party OAuth access and ICS comparison remain unverified.

## Booking semantics

`fruits/app/data/meetingCalendar.ts` emits `METHOD:PUBLISH` with no organizer or attendees, not an RSVP request. Importing it is optional and does not report acceptance or decline. Keep `listBusy()` authoritative for Nopal bookings from creation until canceled or moved in Nopal. Later union these intervals with HEY times in `schedulerOffer()`; duplicate imports shouldn't block extra time. A proposed-time hold or decline-to-release workflow would need separate Nopal state and an explicit response mechanism.
