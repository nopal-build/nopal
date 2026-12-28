import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, statSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { configureDevbox } from "./hey-devbox.mjs";
import { calendarDiagnostics } from "./hey-mcp.mjs";
import { cliBusy } from "./hey-cli.mjs";
import { authorization, callbackCode, pilotClientId, readOnce } from "./hey-oauth.mjs";

afterEach(() => vi.unstubAllGlobals());
const installId = "69ba0aaa-49bd-4227-b55a-da2d5e01fd2a";
const clientId = "fixture-public-client";
const request = authorization(installId, clientId);

function registrationDir() {
  const dir = mkdtempSync(join(tmpdir(), "hey-registration-"));
  return pathToFileURL(dir + "/");
}

it("registers only on request and reuses only the public ID", async () => {
  const dir = registrationDir();
  const send = vi.fn().mockResolvedValueOnce(Response.json({ client_id: clientId, registration_access_token: "private" }, { status: 201 }));
  vi.stubGlobal("fetch", send);
  try {
    await expect(pilotClientId(false, dir)).rejects.toThrow(/--register/);
    expect(send).not.toHaveBeenCalled();
    expect(await pilotClientId(true, dir)).toBe(clientId);
    expect(await pilotClientId(false, dir)).toBe(clientId);
    expect(await pilotClientId(true, dir)).toBe(clientId);
    expect(send).toHaveBeenCalledTimes(1);
    const [url, options] = send.mock.calls[0];
    expect(url).toBe("https://app.hey.com/oauth/clients");
    expect(options.redirect).toBe("error");
    expect(JSON.parse(options.body)).toEqual({ client_name: "Nopal Calendar Pilot", scope: "read", token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      redirect_uris: [request.url.searchParams.get("redirect_uri")] });
    expect(readdirSync(dir)).toEqual(["hey-pilot-client-id"]);
    expect(readFileSync(new URL("hey-pilot-client-id", dir), "utf8")).toBe(clientId);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it("registers a separate HTTPS devbox client once without saving management credentials", async () => {
  const dir = registrationDir();
  const home = fileURLToPath(dir);
  const send = vi.fn().mockResolvedValueOnce(Response.json({ client_id: clientId, registration_access_token: "private" }));
  vi.stubGlobal("fetch", send);
  try {
    await expect(configureDevbox("../other", home)).rejects.toThrow(/Invalid/);
    expect(await configureDevbox("onboarding", home)).toBe(true);
    const callback = "https://onboarding.dev.nopal.green/api/calendar/hey";
    expect(JSON.parse(send.mock.calls[0][1].body)).toMatchObject({ redirect_uris: [callback], scope: "read", token_endpoint_auth_method: "none" });
    const file = join(home, ".config/nopal-hey/nopal-onboarding.env");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const config = readFileSync(file, "utf8");
    expect(config).not.toContain("private");
    expect(config).toContain(callback);
    expect(config).toMatch(/^CRON_SECRET=$/m);
    expect(config).toMatch(/^CALENDAR_ENCRYPTION_KEY=[a-f0-9]{64}$/m);
    expect(config).toMatch(/^SESSION_SECRET=[a-f0-9]{64}$/m);
    expect(await configureDevbox("onboarding", home)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(readFileSync(file, "utf8")).toBe(config);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it("does not persist or expose unexpected registration responses", async () => {
  const dir = registrationDir();
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ error: "invalid_client_metadata", error_description: "private" }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ client_id: clientId, client_secret: "private" })));
  try {
    await expect(pilotClientId(true, dir)).rejects.toThrow(/^HEY registration failed \(HTTP 400; invalid_client_metadata\)\.$/);
    await expect(pilotClientId(true, dir)).rejects.toThrow(/Unexpected HEY public client registration/);
    expect(readdirSync(dir)).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it("requests only read with a new S256 challenge and state for each sign-in", () => {
  const { url, state, verifier } = request;
  expect(url.origin).toBe("https://app.hey.com");
  expect(url.searchParams.get("scope")).toBe("read");
  expect(url.searchParams.get("resource")).toBe("https://mcp.hey.com/mcp");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("code_challenge")).toBe(createHash("sha256").update(verifier).digest("base64url"));
  expect(url.href).not.toContain(verifier);
  expect(url.searchParams.get("client_id")).toBe(clientId);
  expect(authorization(installId, clientId).state).not.toBe(state);
});

it("requires the expected issuer, state and a single code", () => {
  const params = new URLSearchParams({ iss: "https://app.hey.com", state: "pilot", code: "ok" });
  expect(callbackCode(params, "pilot")).toBe("ok");
  expect(callbackCode(params, "different")).toBeNull();
  params.append("code", "other");
  expect(() => callbackCode(params, "pilot")).toThrow(/did not authorize/);
  params.delete("iss");
  expect(callbackCode(params, "pilot")).toBeNull();
});

it("stops on a rejected resource without retrying or printing provider details", async () => {
  const params = new URLSearchParams({ iss: "https://app.hey.com", state: request.state, error: "invalid_target" });
  expect(() => callbackCode(params, request.state)).toThrow(/invalid_target/);
  const send = vi.fn().mockResolvedValueOnce(Response.json({ error: "invalid_target", error_description: "private" }, { status: 400 }));
  vi.stubGlobal("fetch", send);
  await expect(readOnce("2026-12-29", "2026-12-30", "code", request)).rejects.toThrow(
    /^HEY token exchange failed \(HTTP 400; invalid_target\)\.$/,
  );
  expect(send).toHaveBeenCalledTimes(1);
});

const token = { token_type: "Bearer", access_token: "test-only", scope: "read" };
const revoke = () => new Response(null, { status: 204 });

it.each(["read write", "full", undefined])("refuses scope %s before reading any calendar", async (scope) => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ ...token, scope })).mockResolvedValueOnce(revoke());
  vi.stubGlobal("fetch", send);
  await expect(readOnce("2026-12-29", "2026-12-30", "code", request)).rejects.toThrow(/read-only/);
  expect(send.mock.calls.map(([url]) => url)).toEqual(["https://app.hey.com/oauth/tokens", "https://app.hey.com/oauth/revoke"]);
});

const mcp = "https://mcp.hey.com/mcp";
const event = { type: "CalendarEvent", title: "private", starts_at: "2026-12-29T12:00:00Z", ends_at: "2026-12-29T13:00:00Z" };
const week = { kind: "week", starts_at: "2026-12-28T00:00:00Z", ends_at: "2027-01-03T23:59:59Z", items: [event] };
const init = () => Response.json({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } } },
  { headers: { "MCP-Session-Id": "fixture-session" } });
const ready = () => new Response(null, { status: 202 });
const call = (structuredContent: unknown, id = 2) => Response.json({ jsonrpc: "2.0", id, result: { structuredContent } });
const run = () => readOnce("2026-12-29", "2026-12-30", "code", request, "UTC");

it("reads only get_week, verifies a refreshed grant and revokes every token including rotated ones", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ ...token, refresh_token: "refresh", expires_in: 3600 }))
    .mockResolvedValueOnce(init()).mockResolvedValueOnce(ready()).mockResolvedValueOnce(call(week)).mockResolvedValueOnce(revoke())
    .mockResolvedValueOnce(Response.json({ ...token, access_token: "renewed", refresh_token: "rotated" }))
    .mockResolvedValueOnce(init()).mockResolvedValueOnce(ready()).mockResolvedValueOnce(call(week)).mockResolvedValueOnce(revoke())
    .mockImplementation(async () => revoke());
  vi.stubGlobal("fetch", send);
  const result = await run();
  expect(result.summary).toEqual({ weeks: 1, pages: 1, busyIntervals: 1, expiresInSeconds: 3600, refresh: "read verified" });
  expect(JSON.stringify(result)).not.toContain("private");
  const calls = send.mock.calls;
  for (const i of [0, 5]) {
    expect(calls[i][1].body.get("client_id")).toBe(clientId);
    expect(calls[i][1].body.get("resource")).toBe(mcp);
    expect(calls[i][1].body.get("install_id")).toBe(installId);
    expect(calls[i][1].redirect).toBe("error");
  }
  expect(calls[0][1].body.get("code_verifier")).toBe(request.verifier);
  expect(calls[5][1].body.get("refresh_token")).toBe("refresh");
  for (const i of [3, 8]) {
    expect(calls[i][0]).toBe(mcp);
    expect(calls[i][1].headers).toMatchObject({ "MCP-Session-Id": "fixture-session", "MCP-Protocol-Version": "2025-06-18",
      Authorization: i === 3 ? "Bearer test-only" : "Bearer renewed" });
    expect(JSON.parse(calls[i][1].body).params).toEqual({ name: "get_week", arguments: { date: "2026-12-28" } });
    expect(calls[i + 1][1].method).toBe("DELETE");
  }
  expect(calls.slice(10).every(([, options]) => options.body.get("client_id") === clientId)).toBe(true);
  expect(calls.slice(10).map(([, options]) => options.body.get("token")).sort()).toEqual(["refresh", "renewed", "rotated", "test-only"]);
});

it("diagnoses empty MCP weeks and mismatched CLI calendar visibility without reporting identifiers", async () => {
  const diagnostics = calendarDiagnostics();
  const list = { calendars: [
    { calendar_id: 12345, name: "private", owner_email_address: "private@example.org", personal: true },
    { calendar_id: 23456, external: true },
  ], selected_calendar_ids: [12345] };
  const send = vi.fn().mockResolvedValueOnce(Response.json({ ...token, refresh_token: "refresh" }))
    .mockResolvedValueOnce(init()).mockResolvedValueOnce(ready()).mockResolvedValueOnce(call(list))
    .mockResolvedValueOnce(call({ ...week, items: [] }, 3)).mockResolvedValueOnce(revoke())
    .mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(init()).mockResolvedValueOnce(ready())
    .mockResolvedValueOnce(call({ ...week, items: [] })).mockImplementation(async () => revoke());
  vi.stubGlobal("fetch", send);
  const result = await readOnce("2026-12-29", "2026-12-30", "code", request, "UTC", diagnostics);
  expect(result.summary).toMatchObject({ busyIntervals: 0, refresh: "read verified" });
  expect(JSON.parse(send.mock.calls[3][1].body).params).toEqual({ name: "list_calendars", arguments: {} });
  expect(diagnostics.counts).toMatchObject({ calendars: 2, selected: 1, external: 1, personal: 1, items: 0, events: 0 });
  const load = async () => ({ ok: true, data: [
    { ...event, calendar: { id: "12345" } }, { ...event, calendar_id: 23456 }, { ...event, calendar_id: 34567 },
    { ...event, calendar_id: 45678, attendance_status: "declined" },
    { ...event, calendar_id: 56789, starts_at: week.starts_at, ends_at: "2026-12-28T02:00:00Z" },
  ] });
  expect(await cliBusy("2026-12-29", "2026-12-30", load, "UTC", diagnostics)).toHaveLength(1);
  expect(diagnostics.compareCli()).toEqual({ distinctBusyCalendars: 3, notListedByMcp: 1, listedButNotSelected: 1, missingCalendarIds: false });
  expect(JSON.stringify([diagnostics, diagnostics.compareCli()])).not.toMatch(/private|12345|23456|34567/);
});

it("distinguishes declined and out-of-range events from non-events", async () => {
  const diagnostics = calendarDiagnostics();
  const items = [{ type: "JournalEntry" }, { ...event, attendance_status: "declined" },
    { ...event, starts_at: week.starts_at, ends_at: "2026-12-28T23:59:59Z" }, event];
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(init()).mockResolvedValueOnce(ready())
    .mockResolvedValueOnce(call({ calendars: [], selected_calendar_ids: [] }))
    .mockResolvedValueOnce(call({ ...week, items }, 3)).mockImplementation(async () => revoke()));
  await readOnce("2026-12-29", "2026-12-30", "code", request, "UTC", diagnostics);
  expect(diagnostics.counts).toMatchObject({ items: 4, events: 3, declined: 1, outsideRange: 1, inRange: 1, eventsWithoutCalendar: 3 });
});

it("handles SSE and follows only the numeric offset, never instructions or other tools", async () => {
  const page = { ...week, items: [{ type: "JournalEntry", content: "private" }],
    truncation: { continue: { tool: "search_mail", arguments: { offset: 1, query: "private" } } } };
  const data = JSON.stringify({ jsonrpc: "2.0", id: 2, result: { structuredContent: page } });
  const send = vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(init()).mockResolvedValueOnce(ready())
    .mockResolvedValueOnce(new Response(`: ping\r\n\r\ndata: ${data}\r\n\r\n`, { headers: { "Content-Type": "text/event-stream" } }))
    .mockResolvedValueOnce(call({ ...week, offset: 1, items: [event, { ...event, all_day: true, attendance_status: "declined" }] }, 3))
    .mockImplementation(async () => revoke());
  vi.stubGlobal("fetch", send);
  expect((await run()).intervals).toEqual([{ startsAt: "2026-12-29T12:00:00.000Z", endsAt: "2026-12-29T13:00:00.000Z" }]);
  expect(JSON.parse(send.mock.calls[4][1].body).params).toEqual({ name: "get_week", arguments: { date: "2026-12-28", offset: 1 } });
  expect(JSON.stringify(send.mock.calls)).not.toContain("private");
});

it.each([{ ...week, truncation: {} }, { ...week, items: [{ type: "unknown" }] }, { ...week, items: undefined },
  { ...week, starts_at: "2026-12-30T00:00:00Z" }])("rejects incomplete calendar data and closes the session", async page => {
  const send = vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(init()).mockResolvedValueOnce(ready())
    .mockResolvedValueOnce(call(page)).mockImplementation(async () => revoke());
  vi.stubGlobal("fetch", send);
  await expect(run()).rejects.toThrow(/No availability/);
  expect(send.mock.calls[4][1].method).toBe("DELETE");
  expect(send.mock.calls[5][0]).toBe("https://app.hey.com/oauth/revoke");
});

it("never prints tool errors or retries against HEY's direct API", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(init()).mockResolvedValueOnce(ready())
    .mockResolvedValueOnce(Response.json({ jsonrpc: "2.0", id: 2, result: { isError: true, content: "private" } }))
    .mockImplementation(async () => revoke());
  vi.stubGlobal("fetch", send);
  await expect(run()).rejects.toThrow(/^HEY MCP get_week returned a tool error\.$/);
  expect(send.mock.calls.map(([url]) => url)).toEqual(["https://app.hey.com/oauth/tokens", mcp, mcp, mcp, mcp, "https://app.hey.com/oauth/revoke"]);
});

it("keeps a recurring all-day occurrence across the week boundary and ignores declined items", async () => {
  const first = { ...week, items: [{ ...event, all_day: true, recurring: true, starts_at: "2027-01-03T00:00:00Z", ends_at: "2027-01-04T00:00:00Z" }] };
  const second = { ...first, starts_at: "2027-01-04T00:00:00Z", ends_at: "2027-01-10T23:59:59Z",
    items: [...first.items, { ...event, starts_at: "2027-01-05T09:00:00Z", ends_at: "2027-01-05T10:00:00Z", attendance_status: "declined" }] };
  const send = vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(init()).mockResolvedValueOnce(ready())
    .mockResolvedValueOnce(call(first)).mockResolvedValueOnce(call(second, 3)).mockImplementation(async () => revoke());
  vi.stubGlobal("fetch", send);
  const result = await readOnce("2027-01-03", "2027-01-06", "code", request, "America/Chicago");
  expect(result.intervals).toEqual([{ startsAt: "2027-01-03T06:00:00.000Z", endsAt: "2027-01-05T06:00:00.000Z" }]);
  expect(result.summary).toMatchObject({ weeks: 2, pages: 2, refresh: "not issued" });
});

it("refuses a broader refresh grant and still revokes both grants", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ ...token, refresh_token: "refresh" }))
    .mockResolvedValueOnce(init()).mockResolvedValueOnce(ready()).mockResolvedValueOnce(call(week)).mockResolvedValueOnce(revoke())
    .mockResolvedValueOnce(Response.json({ ...token, access_token: "changed", scope: "read write" }))
    .mockImplementation(async () => revoke());
  vi.stubGlobal("fetch", send);
  expect((await run()).summary.refresh).toMatch(/read-only/);
  expect(send.mock.calls.slice(6).map(([url]) => url)).toEqual(Array(3).fill("https://app.hey.com/oauth/revoke"));
});

it("attempts revocation even when the calendar read fails", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(revoke());
  vi.stubGlobal("fetch", send);
  await expect(readOnce("2026-12-29", "2026-12-30", "code", request)).rejects.toThrow(/503/);
  expect(send.mock.calls[2][0]).toBe("https://app.hey.com/oauth/revoke");
});
