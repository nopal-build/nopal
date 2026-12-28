import { afterEach, expect, it, vi } from "vitest";
import { CalendarRetryError } from "robustness-core/data/calendarAvailability";
import { ProbeError } from "robustness-core/data/heyCalendar.server";
import { listHeyCalendars, readHeyMcp, resource } from "robustness-core/data/heyMcp.server";

const day = 86_400_000;
const start = Date.parse("2026-12-29T12:30:00Z");
const input = { start, end: start + day, credentials: { accessToken: "fixture" }, timezone: "UTC", calendarIds: ["42"] };
const list = {
  calendars: [
    { calendar_id: 42, name: "Work", owner_email_address: "private" },
    { calendar_id: "43", name: "Personal" },
    { calendar_id: 44, name: "Hidden" },
  ],
  selected_calendar_ids: ["42", 43],
};
const event = { type: "Event", starts_at: "2026-12-29T12:00:00Z", ends_at: "2026-12-29T13:00:00Z", title: "private" };
const week = { kind: "week", starts_at: "2026-12-28T00:00:00Z", ends_at: "2027-01-03T23:59:59Z", items: [] };
const reply = (id: number, structuredContent: unknown) => Response.json({ jsonrpc: "2.0", id, result: { structuredContent } });

function mockSession(headers?: HeadersInit) {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ jsonrpc: "2.0", id: 1, result: {
    protocolVersion: "2025-06-18", capabilities: { tools: {} },
  } }, { headers })).mockResolvedValueOnce(new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", send);
  return send;
}

afterEach(() => vi.unstubAllGlobals());

it("lists only selected calendars and ignores malformed owner addresses", async () => {
  const send = mockSession().mockResolvedValueOnce(reply(2, list));
  expect(await listHeyCalendars("fixture")).toEqual([{ id: "42", name: "Work" }, { id: "43", name: "Personal" }]);
  expect(send).toHaveBeenCalledTimes(3);
  expect(JSON.parse(send.mock.calls[2][1].body).params).toEqual({ name: "list_calendars", arguments: {} });
  for (const [url, options] of send.mock.calls) {
    expect(url).toBe(resource);
    expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { Authorization: "Bearer fixture" } });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  }
});

it("distinguishes identically named calendars by owner without returning other account details", async () => {
  mockSession().mockResolvedValueOnce(reply(2, {
    calendars: [
      { calendar_id: 42, name: "Maybe", owner_email_address: " work@example.com ", owner_name: "private" },
      { calendar_id: 43, name: "Maybe", owner_email_address: "personal@example.com" },
      { calendar_id: 44, name: "Hidden", owner_email_address: "hidden@example.com" },
      { calendar_id: 45, name: "Shared", owner_email_address: null },
    ],
    selected_calendar_ids: [42, 43, 45],
  }));
  expect(await listHeyCalendars("fixture")).toEqual([
    { id: "42", name: "Maybe", ownerEmail: "work@example.com" },
    { id: "43", name: "Maybe", ownerEmail: "personal@example.com" },
    { id: "45", name: "Shared" },
  ]);
});

it("keeps unnamed calendars selected and labels them without exposing owner data", async () => {
  const unnamed = {
    calendars: [
      { calendar_id: 41 },
      { calendar_id: 42, name: " ", owner_email_address: "private" },
      { calendar_id: 43, name: null },
      { calendar_id: 44 },
      { calendar_id: 45, name: "Work" },
    ],
    selected_calendar_ids: [42, 43, 44, 45],
  };
  mockSession().mockResolvedValueOnce(reply(2, unnamed));
  expect(await listHeyCalendars("fixture")).toEqual([
    { id: "42", name: "Unnamed calendar 1" }, { id: "43", name: "Unnamed calendar 2" },
    { id: "44", name: "Unnamed calendar 3" }, { id: "45", name: "Work" },
  ]);
  mockSession().mockResolvedValueOnce(reply(2, unnamed))
    .mockResolvedValueOnce(reply(3, { ...week, items: [{ ...event, calendar_id: 42 }] }));
  expect(await readHeyMcp(input)).toHaveLength(1);
});

it.each([
  { ...list, selected_calendar_ids: undefined }, { ...list, selected_calendar_ids: [99] },
  { ...list, calendars: [{ calendar_id: " ", name: "Work" }], selected_calendar_ids: [" "] },
  { ...list, calendars: [...list.calendars, { calendar_id: "42", name: "duplicate" }] },
  { ...list, truncation: { continue: { offset: 3 } } }, { ...list, next_offset: 3 }, { ...list, withheld: true },
])("rejects incomplete or ambiguous calendar lists", async data => {
  mockSession().mockResolvedValueOnce(reply(2, data));
  await expect(listHeyCalendars("fixture")).rejects.toBeInstanceOf(ProbeError);
});

it("checks visibility once, filters both event ID shapes and clips the result", async () => {
  const send = mockSession().mockResolvedValueOnce(reply(2, list)).mockResolvedValueOnce(reply(3, { ...week, items: [
    { ...event, calendar_id: 42 },
    { ...event, calendar: { id: "42" }, starts_at: event.ends_at, ends_at: "2026-12-29T14:00:00Z" },
    { ...event, calendar_id: 43, ends_at: "2026-12-29T19:00:00Z" },
    { type: "JournalEntry", content: "private" },
  ] }));
  expect(await readHeyMcp(input)).toEqual([{ startsAt: "2026-12-29T12:30:00.000Z", endsAt: "2026-12-29T14:00:00.000Z" }]);
  expect(send.mock.calls.slice(2).map(([, options]) => JSON.parse(options.body).params.name)).toEqual(["list_calendars", "get_week"]);
});

it("rejects a hidden selection before requesting weeks", async () => {
  const send = mockSession().mockResolvedValueOnce(reply(2, list));
  await expect(readHeyMcp({ ...input, calendarIds: ["42", "44"] })).rejects.toBeInstanceOf(ProbeError);
  expect(send).toHaveBeenCalledTimes(3);
});

it.each([event, { ...event, calendar_id: 999 }, { ...event, calendar_id: 43, calendar: { id: 42 } }])("rejects unidentifiable events rather than returning free time", async item => {
  mockSession().mockResolvedValueOnce(reply(2, list)).mockResolvedValueOnce(reply(3, { ...week, items: [item] }));
  await expect(readHeyMcp(input)).rejects.toBeInstanceOf(ProbeError);
});

it("covers 367 days without listing calendars or stopping at the pilot page limit", async () => {
  const end = start + 367 * day;
  let first = Date.parse(week.starts_at);
  const send = mockSession().mockImplementation(async (_url: string, options: RequestInit) => {
    const { id, params } = JSON.parse(String(options.body));
    expect(params.name).toBe("get_week");
    const starts_at = new Date(first).toISOString();
    first += 7 * day;
    const items = first >= end ? [{ ...event, starts_at: new Date(end - 1000).toISOString(), ends_at: new Date(end).toISOString() }] : [];
    return reply(id, { kind: "week", starts_at, ends_at: new Date(first).toISOString(), items });
  });
  expect(await readHeyMcp({ ...input, end, calendarIds: null })).toEqual([
    { startsAt: new Date(end - 1000).toISOString(), endsAt: new Date(end).toISOString() },
  ]);
  expect(send).toHaveBeenCalledTimes(2 + 53);
});

it("does not start a session for invalid selections, excessive windows or expired deadlines", async () => {
  const send = mockSession();
  await expect(readHeyMcp({ ...input, calendarIds: [] })).rejects.toBeInstanceOf(ProbeError);
  await expect(readHeyMcp({ ...input, end: start + 368 * day })).rejects.toBeInstanceOf(ProbeError);
  await expect(listHeyCalendars("fixture", AbortSignal.abort())).rejects.toBeInstanceOf(ProbeError);
  expect(send).not.toHaveBeenCalled();
});

it("propagates cancellation to the active request and never returns a partial window", async () => {
  const controller = new AbortController();
  let request: AbortSignal | undefined;
  const send = mockSession().mockImplementationOnce(async (_url: string, options: { signal: AbortSignal }) => {
    request = options.signal;
    controller.abort(new Error("private"));
    return reply(2, week);
  });
  await expect(readHeyMcp({ ...input, signal: controller.signal, calendarIds: null })).rejects.toThrow(/No availability/);
  expect(request?.aborted).toBe(true);
  expect(send).toHaveBeenCalledTimes(3);
});

it("honors a deadline that expires during session cleanup", async () => {
  const controller = new AbortController();
  const send = mockSession({ "MCP-Session-Id": "fixture-session" }).mockResolvedValueOnce(reply(2, list))
    .mockImplementationOnce(async () => {
      controller.abort();
      return new Response(null, { status: 204 });
    });
  await expect(listHeyCalendars("fixture", controller.signal)).rejects.toBeInstanceOf(ProbeError);
  expect(send.mock.calls[3][1]).toMatchObject({ method: "DELETE", redirect: "error", signal: { aborted: true } });
});

it("surfaces Retry-After seconds and HTTP dates without retrying or exposing provider errors", async () => {
  const before = Date.now();
  const send = mockSession().mockResolvedValueOnce(new Response("private", { status: 429, headers: { "Retry-After": "60" } }));
  const error: unknown = await readHeyMcp(input).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(CalendarRetryError);
  expect((error as CalendarRetryError).retryAt).toBeGreaterThanOrEqual(before + 60_000);
  expect((error as CalendarRetryError).retryAt).toBeLessThanOrEqual(Date.now() + 60_000);
  expect(send).toHaveBeenCalledTimes(3);
  const date = "Tue, 29 Dec 2026 13:00:00 GMT";
  mockSession().mockResolvedValueOnce(new Response("private", { status: 503, headers: { "Retry-After": date } }));
  await expect(listHeyCalendars("fixture")).rejects.toMatchObject({ retryAt: Date.parse(date) });
});

it("sanitizes transport and parse failures", async () => {
  mockSession().mockRejectedValueOnce(new Error("private"));
  await expect(listHeyCalendars("fixture")).rejects.toThrow(/^Unable to read HEY MCP\. No availability returned\.$/);
  mockSession().mockResolvedValueOnce(new Response("private", { headers: { "Content-Type": "application/json" } }));
  await expect(readHeyMcp(input)).rejects.toThrow(/^Unable to read HEY MCP\. No availability returned\.$/);
});
