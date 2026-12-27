import { afterEach, expect, it, vi } from "vitest";
import { action as tick } from "../routes/api.calendar.sync";
import { action as refresh } from "../routes/api.calendar.refresh";
import { heyCalendar } from "robustness-core/data/heyCalendar.server";

const { user, sync, manual } = vi.hoisted(() => ({ user: vi.fn(), sync: vi.fn(), manual: vi.fn() }));
vi.mock("../modules/auth/auth.server", () => ({ getUserFromRequest: user }));
vi.mock("robustness-core/data/calendarSync.server", async importOriginal => ({
  ...await importOriginal<typeof import("robustness-core/data/calendarSync.server")>(),
  syncDueCalendars: sync, syncCalendarNow: manual,
}));

afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
const connectionId = "12345678901234567890";
const args = (headers: Record<string, string>) => ({
  request: new Request("https://app.example/api/calendar/refresh", {
    method: "POST", headers, body: JSON.stringify({ humanId: "ignored", connectionId }),
  }),
} as Parameters<typeof tick>[0]);

it("requires cron authorization, explicit opt-in and a configured encryption key", async () => {
  vi.stubEnv("CRON_SECRET", "test");
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "false");
  const request = args({ Authorization: "Bearer test" });
  expect((await tick(args({}))).status).toBe(403);
  expect((await tick(request)).status).toBe(503);
  vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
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
