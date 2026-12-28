import { expect, it, vi } from "vitest";
import { cliBusy } from "./hey-cli.mjs";

const day = { type: "Calendar::Event", all_day: true, starts_at: "2026-12-30T00:00:00Z", ends_at: "2026-12-30T00:00:00Z" };

it("includes the last all-day date and merges repeated results from boundary weeks", async () => {
  const read = vi.fn().mockResolvedValue({ ok: true, data: [day, { ...day, ends_at: "2026-12-31T00:00:00Z" }] });
  expect(await cliBusy("2026-12-28", "2027-01-04", read)).toEqual([{
    startsAt: new Date(2026, 11, 30).toISOString(), endsAt: new Date(2027, 0, 1).toISOString(),
  }]);
  expect(read.mock.calls.map(([date]) => date)).toEqual(["2026-12-27", "2027-01-03", "2027-01-04"]);
});

it("keeps expanded timed occurrences but excludes declined ones", async () => {
  const event = { type: "Calendar::Event", occurrence_id: "series_2026-12-30", starts_at: "2026-12-30T15:00:00Z", ends_at: "2026-12-30T16:00:00Z" };
  const read = vi.fn().mockResolvedValue({ ok: true, data: [event, { ...day, attendance_status: "declined" }] });
  expect(await cliBusy("2026-12-28", "2027-01-04", read)).toEqual([
    { startsAt: "2026-12-30T15:00:00.000Z", endsAt: "2026-12-30T16:00:00.000Z" },
  ]);
});

it("never returns partial availability after a truncated week", async () => {
  const read = vi.fn().mockResolvedValueOnce({ ok: true, data: [] }).mockResolvedValueOnce({ ok: true, data: [], notice: "truncated" });
  await expect(cliBusy("2026-12-28", "2027-01-04", read)).rejects.toThrow(/Incomplete/);
});
