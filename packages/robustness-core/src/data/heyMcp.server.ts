import { CalendarRetryError, calendarWindow, type CalendarChoice, type CalendarProvider } from "robustness-core/data/calendarAvailability";
import { busyCollector, ProbeError } from "robustness-core/data/heyCalendar.server";

export const resource = "https://mcp.hey.com/mcp";
const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const day = 86_400_000;
type Input = Parameters<CalendarProvider["readBusy"]>[0];
type Fields = Record<string, unknown>;
type Tool = { name: "list_calendars"; arguments: Record<string, never> }
  | { name: "get_week"; arguments: { date: string; offset?: number } };
type Call = (tool: Tool) => Promise<Fields>;

export class HeyMcpError extends ProbeError {
  readonly reason: "calendar-format" | "calendar-access" | "calendar-network" | "calendar-tool" | "busy";

  constructor(reason: HeyMcpError["reason"], message: string) {
    super(message);
    this.reason = reason;
  }
}

function requireResult(ok: unknown, stage: string): asserts ok {
  if (!ok) throw new HeyMcpError(stage === "deadline" ? "calendar-network" : "calendar-format",
    `Unexpected HEY MCP ${stage}. No availability returned.`);
}

function fields(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validId(id: unknown): id is string | number {
  return Number.isSafeInteger(id) || (typeof id === "string" && id.trim().length > 0 && id === id.trim());
}

// Ignore progress notifications and server requests. Stop reading SSE at our reply.
async function reply(response: Response, id: number): Promise<unknown> {
  const mime = response.headers.get("content-type")?.split(";")[0]?.trim();
  const stream = mime === "text/event-stream";
  requireResult(response.body && (stream || mime === "application/json"), "content type");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      requireResult(size <= 1024 * 1024, "reply size");
      buffer += decoder.decode(value, { stream: true });
      if (!stream) continue;
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:"))
          .map(line => line.slice(5).trimStart()).join("\n");
        if (!data) continue;
        const message: unknown = JSON.parse(data);
        if (fields(message) && message.id === id && !("method" in message)) return message;
      }
    }
    requireResult(!stream, "stream ending");
    return JSON.parse(buffer + decoder.decode());
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function session<T>(token: string, signal: AbortSignal | undefined, run: (call: Call) => Promise<T>): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`, Accept: "application/json, text/event-stream", "Content-Type": "application/json",
  };
  let sequence = 0;
  function deadline(ms: number) {
    const timeout = AbortSignal.timeout(ms);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
  }
  async function post(method: "initialize" | "notifications/initialized" | "tools/call", params: Fields): Promise<Fields> {
    const id = method === "notifications/initialized" ? undefined : ++sequence;
    const request = deadline(15_000);
    requireResult(!request.aborted, "deadline");
    const response = await fetch(resource, {
      method: "POST", headers: { ...headers }, redirect: "error", signal: request,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      const retry = response.headers.get("retry-after");
      if (retry && (response.status === 429 || response.status === 503)) {
        const at = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry);
        if (Number.isFinite(new Date(at).getTime())) throw new CalendarRetryError(at);
      }
      const reason = response.status === 401 || response.status === 403 ? "calendar-access"
        : response.status === 429 || response.status >= 500 ? "busy" : "calendar-tool";
      throw new HeyMcpError(reason, `HEY MCP ${method} failed (HTTP ${response.status}).`);
    }
    if (id === undefined) {
      void response.body?.cancel().catch(() => {});
      return {};
    }
    if (method === "initialize") {
      const sessionId = response.headers.get("mcp-session-id");
      if (sessionId) headers["MCP-Session-Id"] = sessionId;
    }
    const message = await reply(response, id);
    requireResult(!request.aborted && fields(message) && message.jsonrpc === "2.0" && message.id === id &&
      !("method" in message) && !("error" in message) && fields(message.result), `${method} reply`);
    return message.result;
  }

  let result: T;
  try {
    requireResult(token.trim(), "access token");
    const info = await post("initialize", {
      protocolVersion: versions[0], capabilities: {}, clientInfo: { name: "nopal-calendar", version: "1.0.0" },
    });
    requireResult(typeof info.protocolVersion === "string" && versions.includes(info.protocolVersion) &&
      fields(info.capabilities) && fields(info.capabilities.tools), "protocol or capabilities");
    headers["MCP-Protocol-Version"] = info.protocolVersion;
    await post("notifications/initialized", {});
    result = await run(tool => post("tools/call", tool));
  } catch (error) {
    if (error instanceof ProbeError || error instanceof CalendarRetryError) throw error;
    throw new HeyMcpError(error instanceof SyntaxError ? "calendar-format" : "calendar-network", "Unable to read HEY MCP. No availability returned.");
  } finally {
    if (headers["MCP-Session-Id"] && !signal?.aborted) {
      try {
        const response = await fetch(resource, { method: "DELETE", headers, redirect: "error", signal: deadline(5000) });
        void response.body?.cancel().catch(() => {});
      } catch { /* Session cleanup is best effort. */ }
    }
  }
  requireResult(!signal?.aborted, "deadline");
  return result;
}

function content(result: Fields, tool: Tool["name"]) {
  if (result.isError) throw new HeyMcpError("calendar-tool", `HEY MCP ${tool} returned a tool error.`);
  const data = result.structuredContent;
  requireResult(fields(data) && !data.next_page && !data.next_offset && !data.withheld && !data.truncated &&
    !data.has_more && !data.next_cursor, `${tool} structure`);
  return data;
}

const listTool = { name: "list_calendars", arguments: {} } as const;

function calendarList(result: Fields) {
  const data = content(result, "list_calendars");
  requireResult(Array.isArray(data.calendars) && Array.isArray(data.selected_calendar_ids) &&
    !data.truncation && (data.offset ?? 0) === 0, "calendar list");
  const listed = new Map<string, Fields>(), selected = new Set<string>();
  for (const calendar of data.calendars) {
    requireResult(fields(calendar) && validId(calendar.calendar_id), "calendar identifier");
    const id = String(calendar.calendar_id);
    requireResult(!listed.has(id), "duplicate calendar");
    listed.set(id, calendar);
  }
  for (const id of data.selected_calendar_ids) {
    requireResult(validId(id) && listed.has(String(id)) && !selected.has(String(id)), "selected calendar identifier");
    selected.add(String(id));
  }
  return { listed, selected };
}

export function listHeyCalendars(accessToken: string, signal?: AbortSignal): Promise<CalendarChoice[]> {
  return session(accessToken, signal, async call => {
    const { listed, selected } = calendarList(await call(listTool));
    const calendars: CalendarChoice[] = [];
    let unnamed = 0;
    for (const [id, calendar] of listed) {
      if (!selected.has(id)) continue;
      // Names are display-only. Never drop an unnamed calendar or use its owner's email as a label.
      const name = typeof calendar.name === "string" ? calendar.name.trim() : "";
      const owner = calendar.owner_email_address;
      const ownerEmail = typeof owner === "string" ? owner.trim() : "";
      calendars.push({
        id, name: name || `Unnamed calendar ${++unnamed}`,
        ...(/^[^\s@]+@[^\s@]+$/.test(ownerEmail) ? { ownerEmail } : {}),
      });
    }
    return calendars;
  });
}

// Pilot-only comparison: retain identifiers in closures, never in the report.
export function calendarDiagnostics() {
  const listed = new Set<string>(), selected = new Set<string>(), cli = new Set<string>();
  let missingId = false;
  const counts: {
    items: number; events: number; declined: number; outsideRange: number; inRange: number;
    calendars?: number; selected?: number; external?: number; personal?: number;
    eventsWithoutCalendar: number; eventsOutsideSelection: number;
  } = { items: 0, events: 0, declined: 0, outsideRange: 0, inRange: 0, eventsWithoutCalendar: 0, eventsOutsideSelection: 0 };
  return {
    counts,
    recordList(result: Fields) {
      const list = calendarList(result);
      for (const id of list.listed.keys()) listed.add(id);
      for (const id of list.selected) selected.add(id);
      counts.calendars = listed.size;
      counts.selected = selected.size;
      counts.external = [...list.listed.values()].filter(c => c.external === true).length;
      counts.personal = [...list.listed.values()].filter(c => c.personal === true).length;
    },
    recordEvent(item: Fields) {
      const id = eventCalendar(item);
      if (!id) counts.eventsWithoutCalendar++;
      else if (!selected.has(id)) counts.eventsOutsideSelection++;
    },
    recordCli(id: unknown) {
      if (validId(id)) cli.add(String(id));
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

function eventCalendar(item: Fields) {
  const nested = fields(item.calendar) ? item.calendar.id : undefined;
  const id = item.calendar_id ?? nested;
  if (!validId(id) || (nested != null && (!validId(nested) || String(nested) !== String(id)))) return null;
  return String(id);
}

function weekEnd(first: unknown, next: unknown, covered: number, initial: boolean) {
  const zoned = (value: unknown): value is string => typeof value === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value);
  requireResult(zoned(first) && zoned(next), "week bounds");
  const a = Date.parse(first), b = Date.parse(next);
  const boundary = new Date(b).getUTCSeconds() === 59 ? Math.floor(b / 1000) * 1000 + 1000 : b;
  // The first probe uses the previous UTC date, even for a mid-day scheduler start.
  requireResult(boundary - a >= 6 * day && boundary - a <= 8 * day &&
    (initial ? a <= covered && boundary >= Math.floor(covered / day) * day - day : a === covered && boundary > covered), "week coverage");
  return boundary;
}

export async function readHeyMcpReport(input: Input, diagnostics?: ReturnType<typeof calendarDiagnostics>) {
  const { start, end, timezone, credentials, calendarIds, signal } = input;
  try {
    calendarWindow(new Date(start), new Date(end));
  } catch {
    throw new ProbeError("Invalid HEY MCP calendar window. No availability returned.");
  }
  const filter = calendarIds === null ? null : new Set(calendarIds);
  requireResult(filter === null || filter.size > 0, "calendar selection");
  return session(credentials.accessToken, signal, async call => {
    let known: Set<string> | undefined;
    if (filter || diagnostics) {
      const list = await call(listTool);
      diagnostics?.recordList(list);
      if (filter) {
        const { listed, selected } = calendarList(list);
        known = new Set(listed.keys());
        for (const id of filter) requireResult(selected.has(id), "calendar selection");
      }
    }
    const busy = busyCollector(start, end, timezone);
    const counts = diagnostics?.counts;
    let covered = start;
    let date = new Date(start - day).toISOString().slice(0, 10);
    let weeks = 0, pages = 0;
    while (covered < end) {
      requireResult(++weeks <= Math.ceil((end - start) / (7 * day)) + 2, "week count");
      let offset = 0, page = 0;
      let first: unknown, next: unknown;
      for (;;) {
        requireResult(++page <= 32, "page count");
        pages++;
        const result = await call({ name: "get_week", arguments: offset ? { date, offset } : { date } });
        const week = content(result, "get_week");
        requireResult(week.kind === "week" && Array.isArray(week.items) && (week.offset ?? 0) === offset, "week structure");
        if (!offset) {
          first = week.starts_at;
          next = week.ends_at;
        }
        requireResult(week.starts_at === first && week.ends_at === next, "page bounds");
        if (counts) counts.items += week.items.length;
        for (const item of week.items) {
          requireResult(fields(item) && typeof item.type === "string", "item type");
          if (!["CalendarEvent", "Calendar::Event", "Event", "event"].includes(item.type)) {
            // Unknown types must not silently turn a changed event format into free time.
            requireResult(/^(?:Calendar::|Calendar)?(?:todo|to_do|habit|journal_?entry|journal|time_?track(?:ing|entry)?|time_?entry|habit_?checkin)$/i.test(item.type), "non-event type");
            continue;
          }
          diagnostics?.recordEvent(item);
          if (filter) {
            const id = eventCalendar(item);
            requireResult(id && known?.has(id), "event calendar");
            if (!filter.has(id)) continue;
          }
          const included = busy.add({ type: "CalendarEvent", starts_at: item.starts_at, ends_at: item.ends_at,
            all_day: item.all_day, attendance_status: item.attendance_status });
          if (counts) {
            counts.events++;
            if (included) counts.inRange++;
            else if (item.attendance_status === "declined") counts.declined++;
            else counts.outsideRange++;
          }
        }
        if (!week.truncation) break;
        // Only take a contiguous numeric offset, never a tool, date or arguments.
        requireResult(fields(week.truncation) && fields(week.truncation.continue), "continuation");
        const continuation = week.truncation.continue;
        const cursor = continuation.offset ?? (fields(continuation.arguments) ? continuation.arguments.offset : undefined);
        requireResult(typeof cursor === "number" && Number.isSafeInteger(cursor) && cursor > offset &&
          cursor === offset + week.items.length, "continuation");
        offset = cursor;
      }
      covered = weekEnd(first, next, covered, weeks === 1);
      date = new Date(covered + day).toISOString().slice(0, 10);
    }
    return { weeks, pages, intervals: busy.result() };
  });
}

export const readHeyMcp: CalendarProvider["readBusy"] = async input => (await readHeyMcpReport(input)).intervals;
