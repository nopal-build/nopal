import { afterEach, expect, it, vi } from "vitest";
import { calendarWindow, normalizeBusy } from "robustness-core/data/calendarAvailability";
import { directHeyProbe as heyCalendar } from "robustness-core/data/heyCalendar.server";

const window = calendarWindow(new Date("2026-03-07"), new Date("2026-03-09T05:00:00Z"));
const input = { ...window, timezone: "America/Chicago", calendarIds: ["42"], credentials: { accessToken: "fixture" } };
const event = {
  type: "Calendar::Event", calendar: { id: 42 }, all_day: true,
  starts_at: "2026-03-08T00:00:00Z", ends_at: "2026-03-08T00:00:00Z",
};
const week = {
  kind: "week", starts_at: "2026-03-02T00:00:00-06:00", ends_at: "2026-03-08T23:59:59-05:00",
};
afterEach(() => vi.unstubAllGlobals());

it("clips half-open ranges, unions adjacent intervals and drops non-time fields", () => {
  const raw = [
    { startsAt: "2026-03-07T00:00:00-06:00", endsAt: "2026-03-07T07:00:00Z", title: "private" },
    { startsAt: "2026-03-04T00:00:00Z", endsAt: "2026-03-07T06:00:00Z" },
    { startsAt: "2026-03-09T05:00:00Z", endsAt: "2026-03-10T05:00:00Z" },
  ];
  expect(normalizeBusy(raw, window)).toEqual([{ startsAt: "2026-03-07T00:00:00.000Z", endsAt: "2026-03-07T07:00:00.000Z" }]);
  expect(() => normalizeBusy([{ startsAt: "2026-03-07", endsAt: "2026-03-08" }], window)).toThrow();
});

it("filters calendars and handles a 23-hour local day independently of the server timezone", async () => {
  const other = { ...event, calendar: { id: 43 }, starts_at: "2026-03-07T00:00:00Z" };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ selected_calendar_ids: [42, 43] }))
    .mockResolvedValueOnce(Response.json({ ...week, recordings: { CalendarEvent: [event, other] } })));
  expect(await heyCalendar.readBusy(input)).toEqual([
    { startsAt: "2026-03-08T06:00:00.000Z", endsAt: "2026-03-09T05:00:00.000Z" },
  ]);
});

it("passes a provider Retry-After deadline to the worker without the response body", async () => {
  const at = "Wed, 09 Jun 2027 10:18:14 GMT";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("private", { status: 429, headers: { "Retry-After": at } })));
  await expect(heyCalendar.readBusy(input)).rejects.toMatchObject({ retryAt: Date.parse(at) });
});

it("rejects hidden calendars and unidentifiable occurrences rather than losing conflicts", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ selected_calendar_ids: [43] }))
    .mockResolvedValueOnce(Response.json({ selected_calendar_ids: [42] }))
    .mockResolvedValueOnce(Response.json({ ...week, recordings: { CalendarEvent: [{ ...event, calendar: null }] } })));
  await expect(heyCalendar.readBusy(input)).rejects.toThrow(/incomplete/);
  await expect(heyCalendar.readBusy(input)).rejects.toThrow(/incomplete/);
});
