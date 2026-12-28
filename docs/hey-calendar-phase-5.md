# HEY Calendar web integration

**Not enabled by default.** The [local pilot](hey-calendar-phase-0.md) verified a refreshed MCP grant and one merged interval, not the deployed web flow, long-term renewal or provider polling policy. No AI model, CLI, email tools or direct Calendar API fallback are involved in the app.

## Configuration for a controlled test

1. Use an isolated database with migrations 0018–0020. Never enable real sync on a database clone. Provide a stable random `SESSION_SECRET` (at least 32 characters), and an independent per-environment `CALENDAR_ENCRYPTION_KEY` (32 random bytes as 64 hex characters).
2. Register one **web** public OAuth client for this deployment with the [HEY issuer](https://app.hey.com/.well-known/oauth-authorization-server), not the loopback pilot client. Register the exact HTTPS callback `https://<app-host>/api/calendar/hey`, token auth method `none`, response type `code`, grant types `authorization_code` and `refresh_token`, scope `read`. Set `HEY_OAUTH_CLIENT_ID` to its public ID and `HEY_OAUTH_REDIRECT_URI` to the exact registered URL. No per-person registration or client secret. Keep callback query strings, cookies, request/response bodies and authorization headers out of proxy logs and monitoring.
3. Leave `CRON_SECRET` unset for manual validation. Confirm polling frequency and unattended refresh with HEY before setting it. `CALENDAR_SYNC_ENABLED=true` allows the existing worker, manual reads, booking-time checks, picker and disconnect revocation. `HEY_OAUTH_ENABLED=true` additionally opens new connections on the configured origin. Restart after changes. Turning off only OAuth stops new connections; disabling sync also stops live reads and remote revocation. Stale connections continue to suppress offers until refreshed or disconnected.

## Phase 5E: private devbox

Use an isolated, unshared test stack with an existing Guide. For the `onboarding` instance:

1. Run `devbox migrate onboarding`. Verify the browser on Tailscale can reach `https://onboarding.dev.nopal.green/api/health`. HEY redirects the browser, not its server, to `/api/calendar/hey` on that same origin. No public ingress or tunnel is needed.
2. On the host run `node fruits/scripts/hey-devbox.mjs onboarding --register` once. This sends the app name, callback and read-only OAuth metadata to HEY, not user data. It creates `~/.config/nopal-hey/nopal-onboarding.env` outside the checkout. Reruns preserve the existing file. Keep it private and stable; losing the encryption key makes saved credentials unusable.
3. In `devbox sh onboarding`, run `docker compose up -d --no-deps fruits`. The first activation replaces the default development session secret and requires signing in again. Only fruits loads this file. The devbox leaves cron off; initial sync, manual actions and booking-time reads can still contact HEY.
4. Sign in as a Guide, save hours and timezone in Profile → Availability, and complete the checks below. Disconnect before retiring the stack. Do not share callback URLs with query strings or Compose config dumps.

## Flow

- Profile → Availability requires a saved timezone. Explain before redirect that `read` includes email for approved accounts. **Your personal calendar** is optional and required to include some external calendars. Leave Write and Send off. Nopal requests only `list_calendars` and `get_week`; HEY can return full calendar content. Calendar selection filters busy times locally, not HEY permissions or what the week tool can return.
- A same-origin POST starts S256 PKCE. A five-minute, signed, host-only Secure HttpOnly SameSite=Lax cookie binds the verifier, state, owner, installation and callback. The GET callback checks the owner, expiry, issuer and state, clears the cookie, and redirects to Profile without forwarding authorization parameters. No impersonated access. An empty selected list aborts setup and triggers best-effort revocation.
- The initial selection pins the calendar IDs selected in HEY. Profile → Choose calendars loads names and owner email addresses on demand, groups the choices by owner, and requires at least one visible selection. Neither names nor owner emails are persisted; only selected IDs are saved. A change invalidates the old snapshot immediately. Missing selected calendars, ambiguous event IDs or incomplete weeks fail the read, not an empty success. The [freshness policy](hey-calendar-phase-3.md) still applies to the previous snapshot on transient failures.
- The normal sync lease covers OAuth renewal. Replacement credentials are encrypted and saved before reading weeks, even when the subsequent read fails. The booking deadline never initiates a rotating exchange. Disconnect deletes the local record first; if revocation is unavailable or not confirmed, use HEY → Login & Security → Connected Apps. No meeting writes or RSVP changes.

## Before rollout

- Repeat `node fruits/scripts/hey-oauth.mjs FROM UNTIL America/Chicago --compare-cli --diagnose` with UTC dates covering several separate meetings, gaps, external calendars and a recurring event. Require `cliComparison: match` and investigate nonzero `eventsWithoutCalendar` or `eventsOutsideSelection`. Do not share links, event times or provider payloads.
- Verify the web callback, denial, selection narrowing, a removed calendar, refresh across token expiry, disconnect and provider revocation on a consenting test account. Check that only intended slots appear in both the preview and booking page. Test mobile and desktop Profile and the return to Profile → Availability.
- Offline: run `pnpm typecheck`, `pnpm build`, and `pnpm exec vitest run app/tests/calendar*.test.ts app/tests/hey*.test.ts app/tests/scheduler*.test.ts app/tests/potentialClientBox.test.ts scripts/hey-*.test.ts` from `fruits/`. Set `CALENDAR_TEST_SURREAL` to a SurrealDB 3.3.0 executable for disposable database tests. Provider responses in tests are synthetic.
