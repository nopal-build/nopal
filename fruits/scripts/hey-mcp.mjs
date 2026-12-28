// One-shot Streamable HTTP pilot. No dynamic tool selection, model, or server callbacks.
import { busyCollector, probeRange, ProbeError } from "./hey-busy.ts";

export const resource = "https://mcp.hey.com/mcp";
const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const day = 86_400_000;

function requireResult(ok, stage) {
  if (!ok) throw new ProbeError(`Unexpected HEY MCP ${stage}. No availability returned.`);
}

// A POST can return JSON or an event stream. Stop at our reply; ignore progress
// notifications and never execute requests from the server. Do not log wire data.
async function reply(response, id) {
  const mime = response.headers.get("content-type")?.split(";")[0].trim();
  const stream = mime === "text/event-stream";
  requireResult(response.body && (stream || mime === "application/json"), "content type");
  const decoder = new TextDecoder();
  let size = 0, buffer = "";
  for await (const chunk of response.body) {
    size += chunk.length;
    requireResult(size <= 1024 * 1024, "reply size");
    buffer += decoder.decode(chunk, { stream: true });
    if (!stream) continue;
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop();
    for (const frame of frames) {
      const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:"))
        .map(line => line.slice(5).trimStart()).join("\n");
      if (!data) continue;
      const message = JSON.parse(data);
      if (message?.id === id && !message.method) return message;
    }
  }
  requireResult(!stream, "stream ending");
  return JSON.parse(buffer + decoder.decode());
}

// IDs stay in memory for local comparisons. Never attach provider objects to the report.
export function calendarDiagnostics() {
  const listed = new Set(), selected = new Set(), cli = new Set();
  let missingId = false;
  const counts = { items: 0, events: 0, declined: 0, outsideRange: 0, inRange: 0 };
  const valid = id => Number.isSafeInteger(id) || (typeof id === "string" && id.length > 0);
  return {
    counts,
    recordList(result) {
      const data = result?.structuredContent;
      requireResult(!result?.isError && Array.isArray(data?.calendars) && Array.isArray(data.selected_calendar_ids) &&
        !data.truncation && !data.next_page && !data.withheld, "calendar list");
      for (const calendar of data.calendars) {
        requireResult(valid(calendar?.calendar_id), "calendar identifier");
        listed.add(String(calendar.calendar_id));
      }
      for (const id of data.selected_calendar_ids) {
        requireResult(valid(id), "selected calendar identifier");
        selected.add(String(id));
      }
      counts.calendars = listed.size;
      counts.selected = selected.size;
      counts.external = data.calendars.filter(c => c.external === true).length;
      counts.personal = data.calendars.filter(c => c.personal === true).length;
    },
    recordCli(id) {
      if (valid(id)) cli.add(String(id));
      else missingId = true;
    },
    compareCli() {
      return {
        distinctBusyCalendars: cli.size,
        notListedByMcp: [...cli].filter(id => !listed.has(id)).length,
        listedButNotSelected: [...cli].filter(id => listed.has(id) && !selected.has(id)).length,
        missingCalendarIds: missingId,
      };
    },
  };
}

/** @param {ReturnType<typeof calendarDiagnostics>} [diagnostics] */
export async function mcpBusy(from, until, token, timezone, diagnostics) {
  const { start, end } = probeRange(from, until);
  const busy = busyCollector(start, end, timezone);
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json, text/event-stream", "Content-Type": "application/json" };
  let sequence = 0;
  async function post(method, params, notification = false) {
    const id = notification ? undefined : ++sequence;
    const response = await fetch(resource, {
      method: "POST", headers: { ...headers }, redirect: "error", signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new ProbeError(`HEY MCP ${method} failed (HTTP ${response.status}).`);
    }
    if (notification) return response.body?.cancel();
    if (method === "initialize") {
      const session = response.headers.get("mcp-session-id");
      if (session) headers["MCP-Session-Id"] = session;
    }
    const message = await reply(response, id).catch(() => null);
    requireResult(message?.jsonrpc === "2.0" && message.id === id && !message.error && message.result, `${method} reply`);
    return message.result;
  }

  try {
    const info = await post("initialize", {
      protocolVersion: versions[0], capabilities: {}, clientInfo: { name: "nopal-calendar-pilot", version: "1.0.0" },
    });
    requireResult(versions.includes(info.protocolVersion) && info.capabilities?.tools, "protocol or capabilities");
    headers["MCP-Protocol-Version"] = info.protocolVersion;
    await post("notifications/initialized", {}, true);

    if (diagnostics) {
      diagnostics.recordList(await post("tools/call", { name: "list_calendars", arguments: {} }));
    }
    const counts = diagnostics?.counts;
    let covered = start;
    let date = new Date(start - day).toISOString().slice(0, 10);
    let weeks = 0, pages = 0;
    while (covered < end) {
      requireResult(++weeks <= Math.ceil((end - start) / (7 * day)) + 2, "week count");
      let offset = 0, first, next;
      for (;;) {
        requireResult(++pages <= 32, "page count");
        const result = await post("tools/call", { name: "get_week", arguments: offset ? { date, offset } : { date } });
        if (result.isError) throw new ProbeError("HEY MCP get_week returned a tool error.");
        const week = result.structuredContent;
        requireResult(week?.kind === "week" && Array.isArray(week.items) && (week.offset ?? 0) === offset &&
          !week.next_page && !week.next_offset && !week.withheld, "week structure");
        if (!offset) {
          first = week.starts_at;
          next = week.ends_at;
        }
        requireResult(week.starts_at === first && week.ends_at === next, "page bounds");
        if (counts) counts.items += week.items.length;
        for (const item of week.items) {
          requireResult(typeof item?.type === "string", "item type");
          if (["CalendarEvent", "Calendar::Event", "Event", "event"].includes(item.type)) {
            const included = busy.add({ type: "CalendarEvent", starts_at: item.starts_at, ends_at: item.ends_at,
              all_day: item.all_day, attendance_status: item.attendance_status });
            if (counts) {
              counts.events++;
              if (included) counts.inRange++;
              else if (item.attendance_status === "declined") counts.declined++;
              else counts.outsideRange++;
            }
          } else {
            // Unknown types must not silently turn a changed event format into free time.
            requireResult(/^(?:Calendar::|Calendar)?(?:todo|to_do|habit|journal_?entry|journal|time_?track(?:ing|entry)?|time_?entry|habit_?checkin)$/i.test(item.type), "non-event type");
          }
        }
        if (!week.truncation) break;
        // Never accept a tool name, date or arbitrary arguments from the continuation.
        const continuation = week.truncation.continue;
        const cursor = continuation?.offset ?? continuation?.arguments?.offset;
        requireResult(Number.isSafeInteger(cursor) && cursor > offset && cursor === offset + week.items.length, "continuation");
        offset = cursor;
      }
      const a = Date.parse(first), b = Date.parse(next);
      const boundary = new Date(b).getUTCSeconds() === 59 ? Math.floor(b / 1000) * 1000 + 1000 : b;
      requireResult([first, next].every(value => typeof value === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)) &&
        boundary - a >= 6 * day && boundary - a <= 8 * day &&
        (weeks === 1 ? a <= start && boundary >= start - day : a === covered && boundary > covered), "week coverage");
      covered = boundary;
      date = new Date(covered + day).toISOString().slice(0, 10);
    }
    return { weeks, pages, intervals: busy.result() };
  } finally {
    if (headers["MCP-Session-Id"]) {
      await fetch(resource, { method: "DELETE", headers, redirect: "error", signal: AbortSignal.timeout(5000) })
        .then(response => response.body?.cancel()).catch(() => {});
    }
  }
}
