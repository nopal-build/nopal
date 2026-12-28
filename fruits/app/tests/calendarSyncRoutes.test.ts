import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { action as disconnect } from "../routes/api.calendar.disconnect";
import { loader as preview } from "../routes/api.calendar.availability";
import { action as tick } from "../routes/api.calendar.sync";
import { action as refresh } from "../routes/api.calendar.refresh";
import { heyCalendar } from "../data/heyIntegration.server";

const { user, sync, manual } = vi.hoisted(() => ({ user: vi.fn(), sync: vi.fn(), manual: vi.fn() }));
const { remove, availability } = vi.hoisted(() => ({ remove: vi.fn(), availability: vi.fn() }));
const guides = vi.hoisted(() => vi.fn());
vi.mock("robustness-core/data/organizations.server", () => ({ getOrganizationIdsWhereGuide: guides }));
const impersonating = vi.hoisted(() => vi.fn());
vi.mock("../modules/auth/auth.server", () => ({ getUserFromRequest: user, getUser: user, isImpersonating: impersonating }));
vi.mock("../data/schedulerBooking.server", () => ({ availabilityPreview: availability }));
vi.mock("robustness-core/data/calendarConnections.server", () => ({ removeCalendar: remove }));
vi.mock("robustness-core/data/calendarSync.server", async importOriginal => ({
  ...await importOriginal<typeof import("robustness-core/data/calendarSync.server")>(),
  syncDueCalendars: sync, syncCalendarNow: manual,
}));

beforeEach(() => { guides.mockResolvedValue(["org"]); });
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
const connectionId = "12345678901234567890";
const args = (headers: Record<string, string>) => ({
  request: new Request("https://app.example/api/calendar/refresh", {
    method: "POST", headers, body: JSON.stringify({ humanId: "ignored", connectionId }),
  }),
} as Parameters<typeof tick>[0]);

it("withholds private calendar actions and previews while viewing another account", async () => {
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
  vi.stubEnv("CALENDAR_ENCRYPTION_KEY", "a".repeat(64));
  user.mockResolvedValue({ _id: "owner" });
  impersonating.mockResolvedValue(true);
  const origin = { Origin: "https://app.example" };
  expect((await disconnect(args(origin))).status).toBe(403);
  expect((await refresh(args(origin))).status).toBe(403);
  expect((await preview(args(origin))).init?.status).toBe(403);
  expect(availability).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(manual).not.toHaveBeenCalled();
});

it("allows former Guides to disconnect but not refresh or preview", async () => {
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
  vi.stubEnv("CALENDAR_ENCRYPTION_KEY", "a".repeat(64));
  user.mockResolvedValue({ _id: "owner" });
  guides.mockResolvedValue([]);
  const origin = { Origin: "https://app.example" };
  expect((await refresh(args(origin))).status).toBe(403);
  expect((await preview(args(origin))).init?.status).toBe(403);
  remove.mockResolvedValue({ disconnected: true, revoked: true });
  expect((await disconnect(args(origin))).status).toBe(200);
  expect(manual).not.toHaveBeenCalled();
  expect(availability).not.toHaveBeenCalled();
});

it("only disconnects the signed-in owner's connection, even with polling off", async () => {
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "false");
  const origin = { Origin: "https://app.example" };
  expect((await disconnect(args({}))).status).toBe(403);
  expect((await disconnect(args(origin))).status).toBe(401);
  user.mockResolvedValue({ _id: "owner" });
  remove.mockResolvedValue({ disconnected: true, revoked: false });
  expect(await (await disconnect(args(origin))).json()).toEqual({ disconnected: true, revoked: false });
  expect(remove).toHaveBeenCalledWith("owner", connectionId, undefined);
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
  vi.stubEnv("CALENDAR_ENCRYPTION_KEY", "a".repeat(64));
  await disconnect(args(origin));
  expect(remove).toHaveBeenLastCalledWith("owner", connectionId, heyCalendar);
});

it("never takes a preview owner from the URL or exposes underlying errors", async () => {
  const request = new Request("https://app.example/api/calendar/availability?humanId=other&scheduler=work");
  const load = () => preview({ request } as Parameters<typeof preview>[0]);
  expect((await load()).init?.status).toBe(401);
  user.mockResolvedValue({ _id: "owner" });
  availability.mockRejectedValue(new Error("private"));
  const result = await load();
  expect(availability).toHaveBeenCalledWith("owner", "work");
  expect(result.init?.status).toBe(503);
  expect(JSON.stringify(result.data)).not.toContain("private");
});

it("isolates calendar polling from general cron and requires both switches and encryption", async () => {
  vi.stubEnv("CRON_SECRET", "general");
  vi.stubEnv("CALENDAR_TICK_SECRET", "calendar-only");
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "false");
  vi.stubEnv("CALENDAR_POLLING_ENABLED", "true");
  vi.stubEnv("CALENDAR_ENCRYPTION_KEY", "a".repeat(64));
  const request = args({ Authorization: "Bearer calendar-only" });
  expect((await tick(args({}))).status).toBe(403);
  expect((await tick(args({ Authorization: "Bearer general" }))).status).toBe(403);
  expect((await tick(request)).status).toBe(503);
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
  vi.stubEnv("CALENDAR_POLLING_ENABLED", "false");
  expect((await tick(request)).status).toBe(503);
  vi.stubEnv("CALENDAR_POLLING_ENABLED", "true");
  vi.stubEnv("CRON_SECRET", "");
  vi.stubEnv("CALENDAR_ENCRYPTION_KEY", "");
  expect((await tick(request)).status).toBe(503);
  expect(sync).not.toHaveBeenCalled();
  vi.stubEnv("CALENDAR_ENCRYPTION_KEY", "a".repeat(64));
  sync.mockResolvedValue({ synced: 1, failed: 0, skipped: 0 });
  expect((await tick(request)).status).toBe(200);
  expect(sync).toHaveBeenCalledWith(heyCalendar);
});

it("requires same-origin sign-in and uses only the authenticated owner for manual refresh", async () => {
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
  vi.stubEnv("CALENDAR_ENCRYPTION_KEY", "a".repeat(64));
  const origin = { Origin: "https://app.example" };
  expect((await refresh(args({ Origin: "https://elsewhere.example" }))).status).toBe(403);
  expect((await refresh(args(origin))).status).toBe(401);
  user.mockResolvedValue({ _id: "owner" });
  manual.mockResolvedValue(true);
  expect(await (await refresh(args(origin))).json()).toEqual({ synced: true });
  expect(manual).toHaveBeenCalledWith("owner", connectionId, heyCalendar);
  manual.mockRejectedValue(new Error("private"));
  const failed = await refresh(args(origin));
  expect(failed.status).toBe(503);
  expect(await failed.text()).not.toContain("private");
});
