/**
 * The box a potential client is kept in: an account made by booking a
 * public meeting scheduler, which nobody has vouched for yet
 * (`Human.unverifiedSince`).
 *
 * Three things are held here:
 *   - the rule itself (`getUser` and the token path in
 *     `robustness-core/auth/auth.server.ts`), with the session and the
 *     database stood in for;
 *   - which of this app's routes the rule opens to them
 *     (`potentialClientBox.ts`), walked from the route files themselves,
 *     so a route added under an open path fails here until someone lists
 *     it on purpose;
 *   - that no route learns who is signed in any other way, which would
 *     go round the rule.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Human } from "robustness-core/data/humans.server";

const state = vi.hoisted(() => ({
  session: {} as Record<string, unknown>,
  humans: new Map<string, Record<string, unknown>>(),
  token: null as { _id: string; humanId: string; scope: string } | null,
  markEmailVerified: vi.fn(),
}));
vi.mock("robustness-core/auth/session.server", () => ({
  sessionStorage: {
    getSession: vi.fn(async () => ({ get: (key: string) => state.session[key], set: vi.fn(), unset: vi.fn() })),
    commitSession: vi.fn(async () => "session=1"),
  },
}));
vi.mock("robustness-core/data/humans.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/humans.server")>()),
  getHumanById: vi.fn(async (id: string) => state.humans.get(id) ?? null),
  markEmailVerified: state.markEmailVerified,
}));
vi.mock("robustness-core/data/apiTokens.server", () => ({
  getApiTokenByHash: vi.fn(async () => state.token),
  isApiTokenValid: () => true,
  touchApiTokenLastUsed: vi.fn(async () => undefined),
}));
vi.mock("robustness-core/data/impersonationEvents.server", () => ({ recordImpersonationEvent: vi.fn() }));

import { configureAuth, getScopedUserFromRequest, getUser, getUserFromRequest } from "robustness-core/auth/auth.server";
import { POTENTIAL_CLIENT_HOME, potentialClientBox } from "../modules/auth/potentialClientBox";

const lead = { _id: "pat", email: "pat@example.com", name: "Pat Lead", role: "Human", unverifiedSince: "2026-12-07T19:00:00.000Z" } as Human;
const client = { _id: "cam", email: "cam@example.com", name: "Cam Client", role: "Human" } as Human;
const at = (pathname: string, headers: Record<string, string> = {}) => new Request(`https://o.nopal.example${pathname}`, { headers });
const signIn = (human: Human) => {
  state.session = { user: human };
  state.humans.set(human._id, human);
};
/** Where a thrown redirect goes, or what was returned. */
const outcome = async (request: Request) => {
  try {
    const user = await getUser(request);
    return user ? `sees ${user._id}` : "signed out";
  } catch (thrown) {
    if (thrown instanceof Response) return `sent to ${thrown.headers.get("Location")}`;
    throw thrown;
  }
};

beforeEach(() => {
  state.session = {};
  state.humans.clear();
  state.token = null;
  configureAuth({ sendTotpEmail: async () => {}, potentialClientBox });
});

describe("a potential client's box", () => {
  it("gives a route their account on their own pages", async () => {
    signIn(lead);
    expect(await outcome(at("/meetings"))).toBe("sees pat");
    expect(await outcome(at("/schedule/abc123"))).toBe("sees pat");
    expect(await outcome(at("/account"))).toBe("sees pat");
    expect(await outcome(at("/onboarding?meeting=b1"))).toBe("sees pat");
    expect(await outcome(at("/api/passkeys/register-options"))).toBe("sees pat");
  });

  it("tells every other route that nobody is signed in", async () => {
    signIn(lead);
    for (const pathname of ["/", "/daily-log", "/vault", "/profile", "/org", "/maker", "/newspaper/abc", "/api/vault", "/api/dictation/start", "/api/graphlog/run", "/api/sync-tokens", "/api/passkeys", "/api/passkeys/register-options/x", "/account/x", "/onboarding/x", "/project-n03/abc", "/meetings/other", "/schedule", "/meetings2"]) {
      expect(`${pathname}: ${await outcome(at(pathname))}`).toBe(`${pathname}: signed out`);
    }
  });

  it("sends them home from a sign-in page instead of showing it", async () => {
    signIn(lead);
    expect(await outcome(at("/login"))).toBe("sent to /onboarding");
    expect(await outcome(at("/login?redirectTo=/vault"))).toBe("sent to /onboarding");
    expect(await outcome(at("/verify"))).toBe("sent to /onboarding");
  });

  it("reads a page's data request as that page", async () => {
    signIn(lead);
    expect(await outcome(at("/meetings.data"))).toBe("sees pat");
    expect(await outcome(at("/daily-log.data"))).toBe("signed out");
    expect(await outcome(at("/_root.data"))).toBe("signed out");
    expect(await outcome(at("/login.data"))).toBe("sent to /onboarding");
  });

  it("leaves everyone else as they were, anywhere", async () => {
    signIn(client);
    for (const pathname of ["/", "/daily-log", "/vault", "/meetings", "/login", "/api/vault"]) {
      expect(await outcome(at(pathname))).toBe("sees cam");
    }
  });

  it("gives them nothing through a token, even on their own pages", async () => {
    state.humans.set(lead._id, lead);
    state.humans.set(client._id, client);
    const bearer = { authorization: "Bearer abc" };
    state.token = { _id: "t1", humanId: "pat", scope: "full" };
    expect(await getUserFromRequest(at("/api/vault", bearer))).toBeNull();
    expect(await getUserFromRequest(at("/meetings", bearer))).toBeNull();
    state.token = { _id: "t2", humanId: "pat", scope: "sync" };
    expect(await getScopedUserFromRequest(at("/api/vault/sync-manifest", bearer))).toBeNull();
    // The same tokens in an ordinary account's hands still work.
    state.token = { _id: "t3", humanId: "cam", scope: "full" };
    expect((await getUserFromRequest(at("/api/vault", bearer)))?._id).toBe("cam");
  });

  it("keeps them out through the session helpers that take tokens too", async () => {
    signIn(lead);
    expect(await getUserFromRequest(at("/api/vault"))).toBeNull();
    expect(await getScopedUserFromRequest(at("/api/vault/sync-manifest"))).toBeNull();
    expect((await getUserFromRequest(at("/meetings")))?._id).toBe("pat");
  });

  it("signs them out everywhere in an app that has no pages for them", async () => {
    configureAuth({ sendTotpEmail: async () => {} });
    signIn(lead);
    for (const pathname of ["/meetings", "/login", "/daily-log"]) expect(await outcome(at(pathname))).toBe("signed out");
    signIn(client);
    expect(await outcome(at("/daily-log"))).toBe("sees cam");
  });

  it("boxes an admin who is viewing the app as them, and not once that has run out", async () => {
    const admin = { _id: "boss", email: "boss@example.com", name: "Boss", role: "Admin" } as Human;
    state.humans.set(admin._id, admin);
    signIn(lead);
    state.session = { user: lead, impersonatorId: "boss", impersonationExpiresAt: Date.now() + 60_000 };
    expect(await outcome(at("/daily-log"))).toBe("signed out");
    expect(await outcome(at("/meetings"))).toBe("sees pat");
    state.session = { user: lead, impersonatorId: "boss", impersonationExpiresAt: Date.now() - 1 };
    expect(await outcome(at("/daily-log"))).toBe("sees boss");
  });

  it("never sends them from their landing page to itself", async () => {
    configureAuth({ sendTotpEmail: async () => {}, potentialClientBox: { home: "/meetings", rule: () => "home" } });
    signIn(lead);
    expect(await outcome(at("/meetings"))).toBe("sees pat");
    expect(await outcome(at("/anything"))).toBe("sent to /meetings");
  });
});

// ── The routes ──────────────────────────────────────────────────────────────

const ROUTES_DIR = path.resolve(import.meta.dirname, "../routes");
const routeFiles = readdirSync(ROUTES_DIR).filter((file) => /\.tsx?$/.test(file)).sort();

/** A route file's path, by the flat-routes naming this app uses
 * (`@react-router/fs-routes`): dots are slashes, `$name` is a parameter
 * (any text stands in for it here), a trailing `_` on a part only stops
 * nesting, and `_index` is the page at its parent's own path. */
function pathOf(file: string): string {
  const parts = file
    .replace(/\.tsx?$/, "")
    .split(".")
    .filter((part) => part !== "_index")
    .map((part) => part.replace(/_$/, ""))
    .map((part) => (part.startsWith("$") ? "x" : part));
  return `/${parts.join("/")}`;
}

describe("the routes a potential client's box opens", () => {
  it("reads route file names the way the router does", () => {
    expect(pathOf("_index.tsx")).toBe("/");
    expect(pathOf("meetings.tsx")).toBe("/meetings");
    expect(pathOf("schedule.$schedulerId.tsx")).toBe("/schedule/x");
    expect(pathOf("maker_.projects_.$folderId_.billing.tsx")).toBe("/maker/projects/x/billing");
    expect(pathOf("api.vault.folders.$folderId.children.tsx")).toBe("/api/vault/folders/x/children");
  });

  it("finds the route files", () => {
    expect(routeFiles.length).toBeGreaterThan(150);
    expect(routeFiles).toContain("vault.tsx");
  });

  // Adding a route here is deciding that someone nobody has vouched for
  // may use it. Everything it loads and every action it takes is then
  // theirs to reach.
  it("are exactly these", () => {
    const open = routeFiles.filter((file) => potentialClientBox.rule(pathOf(file)) === "in");
    expect(open).toEqual([
      "account.tsx",
      "api.onboarding.tsx",
      "api.passkeys.register-options.tsx",
      "api.passkeys.register-verify.tsx",
      "meetings.tsx",
      "onboarding.tsx",
      "schedule.$schedulerId.tsx",
    ]);
  });

  it("send them home from exactly these", () => {
    const home = routeFiles.filter((file) => potentialClientBox.rule(pathOf(file)) === "home");
    expect(home).toEqual(["login.tsx", "verify.tsx"]);
  });

  it("include their landing page, which exists", () => {
    expect(POTENTIAL_CLIENT_HOME).toBe("/onboarding");
    expect(potentialClientBox.home).toBe(POTENTIAL_CLIENT_HOME);
    expect(potentialClientBox.rule(POTENTIAL_CLIENT_HOME)).toBe("in");
    expect(routeFiles.map(pathOf)).toContain(POTENTIAL_CLIENT_HOME);
  });
});

describe("how a route learns who is signed in", () => {
  // The box is in `getUser`. A route that read the session itself would
  // hand a potential client's account to its own code unboxed.
  it("is never by reading the session itself, but for signing out and an invite's first sign-in", () => {
    const direct = routeFiles.filter((file) => /sessionStorage|session\.server|getSession\(/.test(readFileSync(path.join(ROUTES_DIR, file), "utf8")));
    expect(direct).toEqual(["logout.tsx", "welcome.$token.tsx"]);
  });

  it("is never by importing the shared auth module around this app's own, which is what configures the box", () => {
    const appDir = path.resolve(import.meta.dirname, "..");
    const around: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "tests") walk(full);
        } else if (/\.tsx?$/.test(entry.name) && /from "robustness-core\/auth\/auth\.server"/.test(readFileSync(full, "utf8"))) {
          around.push(path.relative(appDir, full));
        }
      }
    };
    walk(appDir);
    // The app's own module re-exports it; the box's list only takes a type from it.
    expect(around.sort()).toEqual(["modules/auth/auth.server.ts", "modules/auth/potentialClientBox.ts"]);
  });
});
