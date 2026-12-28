# Profile availability and Guide onboarding

Apply `db/migrations/0020_calendar_timezone.surql` after 0018 and 0019. A timezone change invalidates all-day coverage in the same database write, increments the revision so a late refresh cannot put it back, and marks affected connections due. Until fresh coverage arrives, those times are not offered. Changing hours without changing zones keeps coverage.

Signed-out Guide invitees can opt into `/profile?setup=availability#availability` after verification from either welcome sign-in path. Setup is optional. Saving hours does not add a person to an organization scheduler or connect HEY.

Profile → Availability lists the owner's calendar status, last sync and selection count (or all visible calendars). Manual refresh requires the Phase 2 switch. Disconnect removes local credentials and busy times only; it does not revoke provider consent or affect existing meetings. Calendar controls and the preview are unavailable during impersonation.

The on-demand preview reads saved hours and shows up to 40 upcoming starts per meeting length in the owner's timezone. It uses the booking page's offer calculation, scoped to one person and a scheduler they belong to as a Guide. Without a named scheduler it uses the defaults and the first membership's holidays. This personal preview is not a booking link. No live provider calls are made to preview times.

New HEY connections remain disabled pending [OAuth confirmation](hey-calendar-phase-0.md). Keep polling off. Calendar discovery, changing the selected calendars and provider-side revocation still need a verified HEY integration.

For validation run the Phase 3 suites plus `app/tests/calendarOnboarding.test.ts` and `app/tests/potentialClientBox.test.ts`. Set `CALENDAR_TEST_SURREAL` to a local SurrealDB 3.3.0 executable to exercise the timezone event against an isolated database.
