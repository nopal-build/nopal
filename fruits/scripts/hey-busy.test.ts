import { afterEach, expect, it, vi } from "vitest";
import { heyBusy } from "./hey-busy";

afterEach(() => vi.unstubAllGlobals());
const week = {
  kind: "week",
  starts_at: "2026-03-02T00:00:00-06:00",
  ends_at: "2026-03-08T23:59:59-05:00",
};
const event = {
  type: "Calendar::Event",
  occurrence_id: "1_2026-03-03",
  title: "Confidential",
  starts_at: "2026-03-03T09:00:00-06:00",
  ends_at: "2026-03-03T10:00:00-06:00",
};

it("reads expanded occurrences, clips and merges busy times, and emits no event details", async () => {
  const fetchWeek = vi.fn().mockResolvedValue(Response.json({ ...week, recordings: {
    "Calendar::Event": [
      { ...event, attendance_status: "tentative", starts_at: "2026-03-03T15:30:00Z", ends_at: "2026-03-03T17:00:00Z" },
      event, event,
      { ...event, attendance_status: "declined", starts_at: "2026-03-03T01:00:00Z" },
      { ...event, attendance_status: "needs_action", starts_at: "2026-03-03T23:00:00Z", ends_at: "2026-03-04T02:00:00Z" },
    ],
    "Calendar::Todo": [{ type: "Calendar::Todo", content: "Private" }],
  } }));
  vi.stubGlobal("fetch", fetchWeek);
  expect(await heyBusy("2026-03-03", "2026-03-04", "test")).toEqual([
    { startsAt: "2026-03-03T15:00:00.000Z", endsAt: "2026-03-03T17:00:00.000Z" },
    { startsAt: "2026-03-03T23:00:00.000Z", endsAt: "2026-03-04T00:00:00.000Z" },
  ]);
  expect(fetchWeek).toHaveBeenCalledTimes(1);
  expect(fetchWeek).toHaveBeenCalledWith("https://app.hey.com/calendar/weeks/2026-03-02.json", {
    headers: { Authorization: "Bearer test", Accept: "application/json" }, redirect: "error", signal: expect.any(AbortSignal),
  });
});

it("covers a 23-hour all-day event across DST and reads through an empty following week", async () => {
  const read = vi.fn().mockResolvedValueOnce(Response.json({ ...week, recordings: { CalendarEvent: [
    { type: "CalendarEvent", all_day: true, starts_at: "2026-03-08T00:00:00-06:00", ends_at: week.ends_at },
  ] } })).mockResolvedValueOnce(Response.json({
    kind: "week", starts_at: "2026-03-09T00:00:00-05:00", ends_at: "2026-03-15T23:59:59-05:00",
  }));
  vi.stubGlobal("fetch", read);
  expect(await heyBusy("2026-03-08", "2026-03-10", "test")).toEqual([
    { startsAt: "2026-03-08T06:00:00.000Z", endsAt: "2026-03-09T05:00:00.000Z" },
  ]);
  expect(read).toHaveBeenCalledTimes(2);
});

it("refuses incomplete coverage, malformed times and HTTP errors without leaking the response", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json(week)).mockResolvedValueOnce(Response.json(week))
    .mockResolvedValueOnce(Response.json({ ...week, recordings: { CalendarEvent: [{ ...event, ends_at: null }] } }))
    .mockResolvedValueOnce(new Response("private", { status: 429 })));
  const run = () => heyBusy("2026-03-08", "2026-03-10", "test");
  await expect(run()).rejects.toThrow(/incomplete/);
  await expect(run()).rejects.toThrow(/incomplete/);
  await expect(run()).rejects.toThrow(/^HEY calendar read failed \(HTTP 429\).$/);
});

it("rejects invalid or overlong windows before requesting data", async () => {
  const read = vi.fn();
  vi.stubGlobal("fetch", read);
  await expect(heyBusy("2026-02-30", "2026-03-03", "test")).rejects.toThrow(/UTC dates/);
  await expect(heyBusy("2026-01-01", "2026-03-01", "test")).rejects.toThrow(/UTC dates/);
  expect(read).not.toHaveBeenCalled();
});
