// Local pilot only: let the official CLI handle its own sign-in. Never export a token.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { busyCollector, probeRange, ProbeError } from "robustness-core/data/heyCalendar.server";

const run = promisify(execFile);
const day = 86_400_000;

async function readWeek(date) {
  try {
    const { stdout } = await run("hey", ["event", "week", date, "--all", "--json"], {
      timeout: 20_000, maxBuffer: 8 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch {
    // execFile errors can include private stdout and stderr.
    throw new ProbeError("HEY CLI week read failed. Check hey auth status and try again.");
  }
}

/** @param {{recordCli(id: unknown): void}} [diagnostics] */
export async function cliBusy(from, until, load = readWeek, timezone = Intl.DateTimeFormat().resolvedOptions().timeZone, diagnostics) {
  const { start, end } = probeRange(from, until);
  const busy = busyCollector(start, end, timezone);
  // The CLI returns an event array without week bounds. Sample every seven days
  // plus the last possible local date, padding both UTC edges for timezone offsets.
  for (let cursor = start - day; ; cursor = Math.min(cursor + 7 * day, end)) {
    const result = await load(new Date(cursor).toISOString().slice(0, 10));
    if (result?.ok !== true || !Array.isArray(result.data) || result.notice) {
      throw new ProbeError("Incomplete HEY CLI week. No availability returned.");
    }
    for (const event of result.data) {
      if (busy.add(event)) diagnostics?.recordCli(event.calendar_id ?? event.calendar?.id);
    }
    if (cursor === end) break;
  }
  return busy.result();
}

if (import.meta.main) {
  const [, , from, until, zone] = process.argv;
  try {
    if (!zone) throw new ProbeError("Pass your HEY timezone after the UTC dates, e.g. America/Chicago.");
    const timezone = new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
    console.log(JSON.stringify(await cliBusy(from, until, readWeek, timezone), null, 2));
  } catch (error) {
    console.error(error instanceof ProbeError ? error.message : "Check the timezone and HEY CLI configuration.");
    process.exitCode = 1;
  }
}
