import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { action, loader } from "../routes/api.calendar.hey";
import { action as selection } from "../routes/api.calendar.selection";
import { heyCalendar } from "../data/heyIntegration.server";

const db = vi.hoisted(() => ({
  user: vi.fn(), viewing: vi.fn(), list: vi.fn(), connect: vi.fn(), choices: vi.fn(), save: vi.fn(), sync: vi.fn(),
}));
vi.mock("../modules/auth/auth.server", () => ({ getUser: db.user, isImpersonating: db.viewing }));
vi.mock("robustness-core/data/calendarConnections.server", () => ({
  listCalendarConnections: db.list, calendarChoices: db.choices, selectCalendars: db.save,
}));
vi.mock("robustness-core/data/calendarSync.server", async original => ({
  ...await original<typeof import("robustness-core/data/calendarSync.server")>(),
  connectAndSyncCalendar: db.connect, syncCalendarNow: db.sync,
}));
const origin = "https://app.example";
const callback = `${origin}/api/calendar/hey`;
const send = vi.fn();
const start = (consent = "read", from = origin, setup = "") => action({ request: new Request(callback, {
  method: "POST", headers: { Origin: from }, body: new URLSearchParams({ consent, setup }),
}) } as Parameters<typeof action>[0]);

async function begin(setup = "") {
  const result = await start("read", origin, setup);
  expect(result.status).toBe(303);
  const cookie = result.headers.get("Set-Cookie")!;
  expect(cookie).toMatch(/HttpOnly.*Secure.*SameSite=Lax/);
  const url = new URL(result.headers.get("Location")!);
  expect(url.searchParams.get("redirect_uri")).toBe(callback);
  expect(url.searchParams.get("resource")).toBe("https://mcp.hey.com/mcp");
  const params = new URLSearchParams({ state: url.searchParams.get("state")!, iss: "https://app.hey.com", code: "one-time-code" });
  return (header = cookie.split(";")[0]) => loader({ request: new Request(`${callback}?${params}`, {
    headers: { Cookie: header },
  }) } as Parameters<typeof loader>[0]);
}

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "x".repeat(48));
  vi.stubEnv("HEY_OAUTH_ENABLED", "true");
  vi.stubEnv("HEY_OAUTH_CLIENT_ID", "web");
  vi.stubEnv("HEY_OAUTH_REDIRECT_URI", callback);
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
  vi.stubEnv("CALENDAR_ENCRYPTION_KEY", "a".repeat(64));
  vi.stubGlobal("fetch", send);
  db.user.mockResolvedValue({ _id: "alice", timezone: "America/Chicago" });
  db.list.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetAllMocks();
});

it("requires explicit consent, the configured host, both switches and the real owner", async () => {
  expect((await start("no")).status).toBe(400);
  expect((await start("read", "https://other.example")).status).toBe(403);
  db.viewing.mockResolvedValueOnce(true);
  expect((await start()).status).toBe(403);
  vi.stubEnv("HEY_OAUTH_ENABLED", "false");
  expect((await start()).status).toBe(503);
  vi.stubEnv("HEY_OAUTH_ENABLED", "true");
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "false");
  expect((await start()).status).toBe(503);
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
  vi.stubEnv("HEY_OAUTH_REDIRECT_URI", "https://other.example/api/calendar/hey");
  expect((await start()).status).toBe(503);
  expect(send).not.toHaveBeenCalled();
});

it("rejects missing, expired and switched-owner sign-ins before contacting HEY", async () => {
  const finish = await begin();
  const failed = "/profile?hey=failed#availability";
  expect((await finish("")).headers.get("Location")).toBe(failed);
  db.user.mockResolvedValueOnce({ _id: "other", timezone: "UTC" });
  expect((await finish()).headers.get("Location")).toBe(failed);
  db.viewing.mockResolvedValueOnce(true);
  expect((await finish()).headers.get("Location")).toBe(failed);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 301_000);
  expect((await finish()).headers.get("Location")).toBe(failed);
  expect(send).not.toHaveBeenCalled();
});

function grant(selected: number[]) {
  send.mockResolvedValueOnce(Response.json({ access_token: "private", token_type: "Bearer", scope: "read", refresh_token: "rotate", expires_in: 3600 }))
    .mockResolvedValueOnce(Response.json({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } } }))
    .mockResolvedValueOnce(new Response(null, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ jsonrpc: "2.0", id: 2, result: { structuredContent: {
      calendars: [{ calendar_id: 42, name: "private" }, { calendar_id: 43, name: "excluded" }], selected_calendar_ids: selected,
    } } }));
}

it("pins the authorized selection to the owner and redirects without calendar details or tokens", async () => {
  const finish = await begin();
  grant([42]);
  db.connect.mockResolvedValue({ synced: false });
  const result = await finish();
  expect(db.connect).toHaveBeenCalledWith("alice", heyCalendar, { timezone: "America/Chicago", calendar_ids: ["42"] },
    expect.objectContaining({ accessToken: "private", refreshToken: "rotate", clientId: "web" }));
  expect(result.headers.get("Location")).toBe("/profile?hey=pending#availability");
  expect(result.headers.get("Set-Cookie")).toContain("Max-Age=0");
  expect(result.headers.get("Referrer-Policy")).toBe("no-referrer");
  expect(result.headers.get("Cache-Control")).toContain("no-store");
  expect(send).toHaveBeenCalledTimes(4);
});

it("returns Guides to setup after connection without accepting arbitrary redirects", async () => {
  const finish = await begin("availability");
  grant([42]);
  db.connect.mockResolvedValue({ synced: true });
  expect((await finish()).headers.get("Location")).toBe("/profile?hey=connected&setup=availability#availability");
});

it("revokes an empty authorization rather than connecting a permanently free calendar", async () => {
  const finish = await begin();
  grant([]);
  send.mockImplementation(async () => new Response(null, { status: 204 }));
  expect((await finish()).headers.get("Location")).toBe("/profile?hey=empty#availability");
  expect(db.connect).not.toHaveBeenCalled();
  expect(send.mock.calls.slice(4).map(([url]) => url)).toEqual(Array(2).fill("https://app.hey.com/oauth/revoke"));
});

it("only shows the owner's calendar choices and reloads coverage after saving", async () => {
  const connectionId = "a".repeat(20);
  const submit = (ids?: string[]) => selection({ request: new Request(`${origin}/api/calendar/selection`, {
    method: "POST", headers: { Origin: origin }, body: JSON.stringify({ connectionId, humanId: "bob", ids }),
  }) } as Parameters<typeof selection>[0]);
  db.viewing.mockResolvedValueOnce(true);
  expect((await submit()).status).toBe(403);
  db.choices.mockResolvedValue({ calendars: [{ id: "42", name: "Office" }], selected: ["42", "missing"] });
  const response = await submit();
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(await response.json()).toEqual({ calendars: [{ id: "42", name: "Office", checked: true }], missing: true });
  expect((await submit([])).status).toBe(400);
  db.sync.mockResolvedValue(true);
  expect(await (await submit(["42"])).json()).toEqual({ synced: true });
  expect(db.save).toHaveBeenCalledWith("alice", connectionId, heyCalendar, ["42"]);
  expect(db.sync).toHaveBeenCalledWith("alice", connectionId, heyCalendar);
});
