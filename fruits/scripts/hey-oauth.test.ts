import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { authorization, callbackCode, readOnce } from "./hey-oauth.mjs";

afterEach(() => vi.unstubAllGlobals());
const installId = "69ba0aaa-49bd-4227-b55a-da2d5e01fd2a";
const request = authorization(installId);

it("requests only read with a new S256 challenge and state for each sign-in", () => {
  const { url, state, verifier } = request;
  expect(url.origin).toBe("https://app.hey.com");
  expect(url.searchParams.get("scope")).toBe("read");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("code_challenge")).toBe(createHash("sha256").update(verifier).digest("base64url"));
  expect(url.href).not.toContain(verifier);
  expect(authorization(installId).state).not.toBe(state);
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

it("exchanges the code, returns only busy times and revokes the grant", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(Response.json({
    kind: "week", starts_at: "2026-12-28T00:00:00Z", ends_at: "2027-01-03T23:59:59Z",
    recordings: { CalendarEvent: [{ type: "CalendarEvent", title: "private", starts_at: "2026-12-29T12:00:00Z", ends_at: "2026-12-29T13:00:00Z" }] },
  })).mockResolvedValueOnce(revoke());
  vi.stubGlobal("fetch", send);
  expect(await readOnce("2026-12-29", "2026-12-30", "code", request)).toEqual([
    { startsAt: "2026-12-29T12:00:00.000Z", endsAt: "2026-12-29T13:00:00.000Z" },
  ]);
  expect(request.url.searchParams.has("resource")).toBe(false);
  expect(send.mock.calls[0][1].body.has("resource")).toBe(false);
  expect(request.url.searchParams.get("install_id")).toBe(installId);
  expect(send.mock.calls[0][1].body.get("install_id")).toBe(installId);
  expect(send.mock.calls[0][1].body.get("code_verifier")).toBe(request.verifier);
  expect(send.mock.calls[1][1].headers.Authorization).toBe("Bearer test-only");
  expect(send.mock.calls[2][0]).toBe("https://app.hey.com/oauth/revoke");
});

it("compares a generic 401 with the calendar list without revealing private data", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json(token))
    .mockResolvedValueOnce(Response.json({ message: "private" }, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ calendars: ["private"] })).mockResolvedValueOnce(revoke());
  vi.stubGlobal("fetch", send);
  await expect(readOnce("2026-12-29", "2026-12-30", "code", request)).rejects.toThrow(
    /^HEY calendar read failed \(week 1: HTTP 401; calendar list: HTTP 200\)\.$/,
  );
  expect(send.mock.calls[2][0]).toBe("https://app.hey.com/calendars.json");
  expect(send.mock.calls[3][0]).toBe("https://app.hey.com/oauth/revoke");
});

it("reports a known OAuth error without raw details or another read", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(new Response("private", {
    status: 401, headers: { "WWW-Authenticate": 'Bearer error="invalid_token", error_description="private"' },
  })).mockResolvedValueOnce(revoke());
  vi.stubGlobal("fetch", send);
  await expect(readOnce("2026-12-29", "2026-12-30", "code", request)).rejects.toThrow(
    /^HEY calendar read failed \(week 1: HTTP 401; invalid_token\)\.$/,
  );
  expect(send.mock.calls[2][0]).toBe("https://app.hey.com/oauth/revoke");
});

it("attempts revocation even when the calendar read fails", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(revoke());
  vi.stubGlobal("fetch", send);
  await expect(readOnce("2026-12-29", "2026-12-30", "code", request)).rejects.toThrow(/503/);
  expect(send.mock.calls[2][0]).toBe("https://app.hey.com/oauth/revoke");
});
