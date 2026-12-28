// The pilot keeps its short UTC date range and optional counts-only diagnostics.
import { probeRange } from "robustness-core/data/heyCalendar.server";
import { calendarDiagnostics, readHeyMcpReport, resource } from "robustness-core/data/heyMcp.server";

export { calendarDiagnostics, resource };

/** @param {ReturnType<typeof calendarDiagnostics>} [diagnostics] */
export async function mcpBusy(from, until, token, timezone = Intl.DateTimeFormat().resolvedOptions().timeZone, diagnostics) {
  return readHeyMcpReport({
    ...probeRange(from, until), credentials: { accessToken: token }, calendarIds: null, timezone,
  }, diagnostics);
}
