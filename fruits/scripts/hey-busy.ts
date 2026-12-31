// Historical direct API probe only. Run with Node 22.18+; see docs/hey-calendar.md.
import { heyBusy, ProbeError } from "robustness-core/data/heyCalendar.server";
export { busyCollector, heyBusy, probeRange, ProbeError } from "robustness-core/data/heyCalendar.server";

if (import.meta.main) {
  const [, , from, until] = process.argv;
  try {
    console.log(JSON.stringify(await heyBusy(from, until, process.env.HEY_TOKEN ?? ""), null, 2));
  } catch (error) {
    console.error(error instanceof ProbeError ? error.message : "Unable to fetch or parse the HEY calendar.");
    process.exitCode = 1;
  }
}
