import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import Surreal from "surrealdb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connectCalendar, disconnectCalendar, listCalendarBusy, listCalendarConnections, refreshCalendar } from "robustness-core/data/calendarConnections.server";
import type { CalendarProvider } from "robustness-core/data/calendarAvailability";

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
  }, 12_000);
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

  it("rejects a late snapshot after a competing refresh has committed", async () => {
    const id = await connect("concurrent");
    const delayed = { ...fixture, readBusy: async () => {
      await refreshCalendar("concurrent", id, fixture, from, until);
      return [];
    } };
    await expect(refreshCalendar("concurrent", id, delayed, from, until)).rejects.toThrow(/changed/);
    expect((await listCalendarBusy(["concurrent"], from, until)).get("concurrent")?.busy).toHaveLength(1);
  });

  it("a late read cannot recreate a disconnected calendar", async () => {
    const id = await connect("four");
    const delayed = { ...fixture, readBusy: async () => { await disconnectCalendar("four", id); return []; } };
    await expect(refreshCalendar("four", id, delayed, from, until)).rejects.toThrow(/changed/);
    expect(await listCalendarConnections("four")).toEqual([]);
  });
});
