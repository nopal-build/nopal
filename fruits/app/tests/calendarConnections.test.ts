import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import Surreal from "surrealdb";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { connectCalendar, disconnectCalendar, listCalendarBusy, listCalendarConnections, refreshCalendar } from "robustness-core/data/calendarConnections.server";
import { CALENDAR_STALE_MS, CalendarRetryError, type CalendarProvider } from "robustness-core/data/calendarAvailability";
import { calendarFreeForBooking, connectAndSyncCalendar, syncCalendarNow, syncDueCalendars } from "robustness-core/data/calendarSync.server";

// Opt in with a local SurrealDB binary. Never use the app database or HEY credentials.
const db = new Surreal();
vi.mock("robustness-core/data/db.server", () => ({ getDb: async () => db }));
const binary = process.env.CALENDAR_TEST_SURREAL;
const from = new Date("2026-12-28");
const until = new Date("2026-12-29");
const connect = (owner: string) => connectCalendar(owner,
  { provider: "hey", timezone: "America/Chicago", calendar_ids: ["42"] }, { accessToken: "fixture-secret" });
const fixture: CalendarProvider = { kind: "hey", readBusy: async () => [
  { startsAt: "2026-12-28T12:00:00Z", endsAt: "2026-12-28T13:00:00Z", title: "fixture-private" },
] };

describe.skipIf(!binary)("calendar connections on ephemeral SurrealDB", () => {
  let child: ReturnType<typeof spawn>;
  beforeAll(async () => {
    const password = randomBytes(24).toString("hex");
    const address = "127.0.0.1:43828";
    vi.stubEnv("CALENDAR_ENCRYPTION_KEY", randomBytes(32).toString("hex"));
    child = spawn(binary!, ["start", "--bind", address, "--user", "pilot", "--pass", password, "memory"], {
      stdio: "ignore", timeout: 30_000,
    });
    for (let i = 0; i < 50; i++) {
      if (child.exitCode !== null) throw new Error("Test database failed to start");
      if (await fetch(`http://${address}/health`).then(r => r.ok, () => false)) break;
      await wait(100);
    }
    await db.connect(`http://${address}/rpc`, { versionCheck: false });
    await db.signin({ username: "pilot", password });
    await db.query("DEFINE NAMESPACE test; USE NS test; DEFINE DATABASE calendar;");
    await db.use({ namespace: "test", database: "calendar" });
    const sql = await readFile(new URL("../../../db/migrations/0018_calendar_connections.surql", import.meta.url), "utf8");
    await db.query(sql);
    await db.query(sql);
    const sync = await readFile(new URL("../../../db/migrations/0019_calendar_sync.surql", import.meta.url), "utf8");
    await db.query(sync);
    await db.query(sync);
    await db.query("DEFINE TABLE organizations SCHEMALESS; DEFINE TABLE humans SCHEMALESS;");
    const timezone = await readFile(new URL("../../../db/migrations/0020_calendar_timezone.surql", import.meta.url), "utf8");
    await db.query(timezone);
    await db.query(timezone);
  }, 12_000);
  afterEach(async () => {
    vi.useRealTimers();
    await db.query("DELETE calendar_connections; DELETE organizations;");
  });
  afterAll(async () => {
    child?.kill();
    vi.unstubAllEnvs();
    await db.close();
  });

  it("isolates owners, encrypts tokens, and removes the entire snapshot on disconnect", async () => {
    const id = await connect("one");
    expect((await listCalendarBusy(["one"], from, until)).get("one")?.complete).toBe(false);
    expect(await listCalendarConnections("two")).toEqual([]);
    await expect(refreshCalendar("two", id, fixture, from, until)).rejects.toThrow(/not found/);
    expect(await disconnectCalendar("two", id)).toBe(false);
    const readBusy = vi.fn(fixture.readBusy);
    await refreshCalendar("one", id, { ...fixture, readBusy }, from, until);
    expect(readBusy).toHaveBeenCalledWith(expect.objectContaining({ credentials: { accessToken: "fixture-secret" }, calendarIds: ["42"] }));
    const [meta] = await listCalendarConnections("one");
    expect(meta).toMatchObject({ _id: id, status: "connected" });
    expect(meta).not.toHaveProperty("credential");
    expect(meta).not.toHaveProperty("snapshot");
    const raw = JSON.stringify(await db.query("SELECT * FROM calendar_connections"));
    expect(raw).not.toContain("fixture-secret");
    expect(raw).not.toContain("fixture-private");
    expect(await disconnectCalendar("one", id)).toBe(true);
    expect((await listCalendarBusy(["one"], from, until)).has("one")).toBe(false);
  });

  it("merges connections, keeps last good data on failure and replaces rather than appends", async () => {
    const a = await connect("three");
    const b = await connect("three");
    const read = async () => (await listCalendarBusy(["three"], from, until)).get("three");
    await refreshCalendar("three", a, fixture, from, until);
    await refreshCalendar("three", b, fixture, from, until);
    expect(await read()).toMatchObject({ complete: true, hasError: false, busy: [{ startsAt: "2026-12-28T12:00:00.000Z" }] });
    expect((await listCalendarBusy(["three"], from, new Date("2026-12-30"))).get("three")?.complete).toBe(false);
    await disconnectCalendar("three", a);
    const failed = { ...fixture, readBusy: async () => { throw new Error("sensitive provider error"); } };
    await expect(refreshCalendar("three", b, failed, from, until)).rejects.toThrow(/^Calendar read failed$/);
    expect(await read()).toMatchObject({ hasError: true, busy: [{ endsAt: "2026-12-28T13:00:00.000Z" }] });
    await refreshCalendar("three", b, { ...fixture, readBusy: async () => [] }, from, until);
    expect(await read()).toMatchObject({ complete: true, busy: [], hasError: false });
  });

  it("never calls the provider with a credential that cannot be decrypted", async () => {
    const key = process.env.CALENDAR_ENCRYPTION_KEY!;
    const id = await connect("wrong-key");
    const readBusy = vi.fn(fixture.readBusy);
    try {
      vi.stubEnv("CALENDAR_ENCRYPTION_KEY", "");
      await expect(connect("no-key")).rejects.toThrow(/CALENDAR_ENCRYPTION_KEY/);
      vi.stubEnv("CALENDAR_ENCRYPTION_KEY", randomBytes(32).toString("hex"));
      await expect(refreshCalendar("wrong-key", id, { ...fixture, readBusy }, from, until)).rejects.toThrow(/credential/);
      expect(readBusy).not.toHaveBeenCalled();
      expect((await listCalendarConnections("wrong-key"))[0].last_error).toBe("credential");
    } finally {
      vi.stubEnv("CALENDAR_ENCRYPTION_KEY", key);
    }
  });

  it("rejects a late snapshot after an expired lease has been reclaimed", async () => {
    const id = await connect("concurrent");
    const delayed = { ...fixture, readBusy: async () => {
      await db.query("UPDATE calendar_connections SET lease_until = null WHERE human_id = 'concurrent'");
      await refreshCalendar("concurrent", id, fixture, from, until);
      return [];
    } };
    await expect(refreshCalendar("concurrent", id, delayed, from, until)).rejects.toThrow(/changed/);
    expect((await listCalendarBusy(["concurrent"], from, until)).get("concurrent")?.busy).toHaveLength(1);
  });

  it("attempts the first read immediately and retries the same connection on failure", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(from);
    vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
    const provider = { ...fixture, readBusy: async () => { throw new Error("private"); } };
    const { connectionId, synced } = await connectAndSyncCalendar("new", provider,
      { timezone: "UTC", calendar_ids: null }, { accessToken: "fixture" });
    expect(synced).toBe(false);
    expect(await listCalendarConnections("new")).toMatchObject([{ _id: connectionId, failures: 1, status: "error" }]);
    vi.setSystemTime(+from + 60_000);
    expect((await syncDueCalendars(fixture)).synced).toBe(1);
    expect(await listCalendarConnections("new")).toMatchObject([{ _id: connectionId, failures: 0, status: "connected" }]);
  });

  it("runs pending connections, respects cooldowns and covers each person's longest scheduler", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(from);
    const id = await connect("guide");
    await connect("other");
    await db.query("CREATE organizations CONTENT $org", { org: { schedulers: [
      { humanIds: ["guide"], maxDaysAhead: 45 }, { humanIds: ["guide"], maxDaysAhead: 3 },
    ] } });
    const readBusy = vi.fn(fixture.readBusy);
    const provider = { ...fixture, readBusy };
    expect(await syncDueCalendars(provider)).toEqual({ synced: 2, failed: 0, skipped: 0 });
    const lengths = readBusy.mock.calls.map(([input]) => (input.end - input.start - CALENDAR_STALE_MS) / 86_400_000);
    expect(lengths.sort((a, b) => a - b)).toEqual([15, 46]);
    expect(await syncCalendarNow("guide", id, provider)).toBe(false);
    expect(await syncCalendarNow("stranger", id, provider)).toBe(false);
    vi.setSystemTime(+from + 60_000);
    expect(await syncCalendarNow("guide", id, provider)).toBe(true);
    expect((await syncDueCalendars(provider)).synced).toBe(0);
    vi.setSystemTime(+from + 5 * 60_000);
    expect((await syncDueCalendars(provider)).synced).toBe(1);
    expect(readBusy).toHaveBeenCalledTimes(4);
  });

  it("backs off, leaves good data intact, flags staleness and resets on recovery", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(from);
    const id = await connect("guide");
    await syncDueCalendars(fixture);
    const state = async () => (await listCalendarBusy(["guide"], from, until)).get("guide");
    const failed = { ...fixture, readBusy: async () => { throw new Error("private"); } };
    for (const [elapsed, next] of [[5, 6], [6, 8], [8, 12]]) {
      vi.setSystemTime(+from + elapsed * 60_000);
      expect((await syncDueCalendars(failed)).failed).toBe(1);
      const [meta] = await listCalendarConnections("guide");
      expect(Date.parse(meta.next_sync_at)).toBe(+from + next * 60_000);
      expect(await syncCalendarNow("guide", id, fixture)).toBe(false);
    }
    expect(await state()).toMatchObject({ stale: false, hasError: true, complete: true });
    vi.setSystemTime(+from + CALENDAR_STALE_MS);
    expect(await state()).toMatchObject({ stale: true, busy: [{ startsAt: "2026-12-28T12:00:00.000Z" }] });
    await syncDueCalendars(fixture);
    expect((await listCalendarConnections("guide"))[0]).toMatchObject({ failures: 0, last_error: null });
    expect(await state()).toMatchObject({ stale: false, hasError: false });
  });

  it("respects provider retry times and isolates a failing connection", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(from);
    await connect("ok");
    const id = await connectCalendar("limited", { provider: "hey", timezone: "UTC", calendar_ids: null }, { accessToken: "limited" });
    const provider: CalendarProvider = { ...fixture, readBusy: async ({ credentials }) => {
      if (credentials.accessToken === "limited") throw new CalendarRetryError(+from + 90 * 60_000);
      return [];
    } };
    expect(await syncDueCalendars(provider)).toEqual({ synced: 1, failed: 1, skipped: 0 });
    vi.setSystemTime(+from + 61 * 60_000);
    expect(await syncCalendarNow("limited", id, provider)).toBe(false);
    expect((await syncDueCalendars(provider)).failed).toBe(0);
  });

  it("prevents overlapping provider reads even when a refresh takes longer than cooldown", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(from);
    const id = await connect("one");
    const readBusy = vi.fn(fixture.readBusy);
    const provider = { ...fixture, readBusy };
    const outer = { ...fixture, readBusy: async () => {
      vi.setSystemTime(+from + 65_000);
      expect(await syncCalendarNow("one", id, provider)).toBe(false);
      expect((await syncDueCalendars(provider)).synced).toBe(0);
      return [];
    } };
    expect(await syncCalendarNow("one", id, outer)).toBe(true);
    expect(readBusy).not.toHaveBeenCalled();
    await disconnectCalendar("one", id);
    vi.setSystemTime(+from + 600_000);
    expect((await syncDueCalendars(provider)).synced).toBe(0);
  });

  it("revalidates the exact meeting window and retains the full horizon when refreshing", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(from);
    vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
    const id = await connect("guide");
    await refreshCalendar("guide", id, { ...fixture, readBusy: async () => [] }, from, until);
    const readBusy = vi.fn(fixture.readBusy);
    const check = (start: number, end: number) => calendarFreeForBooking("guide",
      new Date(+from + start * 3_600_000), new Date(+from + end * 3_600_000), { ...fixture, readBusy }, AbortSignal.timeout(8000));
    vi.setSystemTime(+from + 60_000);
    expect(await check(12, 13)).toBe(false);
    expect(await check(11, 12)).toBe(true);
    expect(await check(13, 14)).toBe(true);
    expect(readBusy).toHaveBeenCalledTimes(1);
    expect(readBusy.mock.calls[0][0].end).toBeGreaterThan(+until);
    vi.stubEnv("CALENDAR_SYNC_ENABLED", "false");
    expect(await check(12, 13)).toBe(false);
    vi.setSystemTime(+from + 60_000 + CALENDAR_STALE_MS);
    expect(await check(11, 12)).toBe(false);
    await disconnectCalendar("guide", id);
    expect(await check(12, 13)).toBe(true);
    expect(readBusy).toHaveBeenCalledTimes(1);
  });

  it("uses a fresh snapshot after provider failure but never treats an old or partial one as free", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(from);
    vi.stubEnv("CALENDAR_SYNC_ENABLED", "true");
    const id = await connect("guide");
    await refreshCalendar("guide", id, fixture, from, until);
    const provider = { ...fixture, readBusy: async () => { throw new Error("provider down"); } };
    const check = (at: string) => calendarFreeForBooking("guide", new Date(at), new Date(Date.parse(at) + 30 * 60_000),
      provider, AbortSignal.timeout(8000));
    vi.setSystemTime(+from + 60_000);
    expect(await check("2026-12-28T10:00Z")).toBe(true);
    expect((await listCalendarConnections("guide"))[0].status).toBe("error");
    expect(await check("2026-12-28T12:45Z")).toBe(false);
    expect(await check("2026-12-28T23:45Z")).toBe(false);
    vi.setSystemTime(+from + CALENDAR_STALE_MS);
    expect(await check("2026-12-28T10:00Z")).toBe(false);
  });

  it("invalidates old all-day coverage and in-flight reads only for the owner changing zones", async () => {
    await db.query("CREATE humans:traveler SET timezone = 'America/Chicago'");
    const id = await connect("traveler");
    await connect("other");
    await refreshCalendar("traveler", id, fixture, from, until);
    await db.query("UPDATE humans:traveler SET timezone = 'America/Chicago'");
    expect((await listCalendarBusy(["traveler"], from, until)).get("traveler")?.complete).toBe(true);
    const delayed = { ...fixture, readBusy: async () => {
      await db.query("UPDATE humans:traveler SET timezone = 'Europe/Paris'");
      return [];
    } };
    await expect(refreshCalendar("traveler", id, delayed, from, until)).rejects.toThrow(/changed/);
    expect((await listCalendarConnections("traveler"))[0]).toMatchObject({ timezone: "Europe/Paris", status: "pending" });
    expect((await listCalendarBusy(["traveler"], from, until)).get("traveler")).toMatchObject({ complete: false, busy: [] });
    expect((await listCalendarConnections("other"))[0].timezone).toBe("America/Chicago");
  });

  it("a late read cannot recreate a disconnected calendar", async () => {
    const id = await connect("four");
    const delayed = { ...fixture, readBusy: async () => { await disconnectCalendar("four", id); return []; } };
    await expect(refreshCalendar("four", id, delayed, from, until)).rejects.toThrow(/changed/);
    expect(await listCalendarConnections("four")).toEqual([]);
  });
});
