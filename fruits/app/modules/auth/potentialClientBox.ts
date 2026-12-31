// app/modules/auth/potentialClientBox.ts
// What a potential client may reach in this app (2026-12-07): the account
// someone gets by booking a public meeting scheduler, before anyone at the
// Organization has vouched for them (`Human.unverifiedSince`). The rule
// that enforces this is `getUser`'s (`robustness-core/auth/auth.server.ts`,
// `PotentialClientBox`); this is only the list of paths, handed to it by
// `auth.server.ts` beside this file.
//
// They get their meetings, a small profile of their own with the two calls
// that add a passkey to it, and the scheduler pages. Everywhere else they
// are treated as not signed in, which is the answer for any path not named
// here: a route added tomorrow is closed to them until it is added below.
// `potentialClientBox.test.ts` holds the list of routes this opens, so
// adding to it is a change someone has to make on purpose.
//
// The app's Profile page stays closed to them: it lists every admin and
// lets an account change its email. Their own is `account.tsx`.
//
// Plain module (no `.server`): only strings.
import type { PotentialClientBox } from "robustness-core/auth/auth.server";

/** Where a potential client lands, and is sent back to. */
export const POTENTIAL_CLIENT_HOME = "/onboarding";

/** Their pages, and the calls those pages make, by exact path. */
const PAGES = new Set([
  POTENTIAL_CLIENT_HOME,
  "/account",
  // Booking-scoped editor saves and uploads only.
  "/api/onboarding",
  // Existing email links and the shared meeting actions.
  "/meetings",
  // Adding a passkey to their own account, from `/account`. Each answers
  // for the account that is signed in and no other.
  "/api/passkeys/register-options",
  "/api/passkeys/register-verify",
]);
/** Their pages, by what the path starts with. A scheduler's page decides
 * for itself what a potential client gets: a public one books, a private
 * one says it doesn't exist. */
const TREES = ["/schedule/"];
/** Pages for signing in: someone already signed in is sent home from them. */
const SIGN_IN = new Set(["/login", "/verify"]);

export const potentialClientBox: PotentialClientBox = {
  home: POTENTIAL_CLIENT_HOME,
  rule(pathname) {
    if (PAGES.has(pathname) || TREES.some((tree) => pathname.startsWith(tree))) return "in";
    if (SIGN_IN.has(pathname)) return "home";
    return "out";
  },
};
