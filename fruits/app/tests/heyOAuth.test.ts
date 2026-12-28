import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CalendarRetryError } from "robustness-core/data/calendarAvailability";
import { beginHeyOAuth, exchangeHeyOAuth, refreshHeyOAuth, revokeHeyOAuth } from "robustness-core/data/heyOAuth.server";

const issuer = "https://app.hey.com";
const resource = "https://mcp.hey.com/mcp";
const redirectUri = "https://example.test/oauth/hey/callback";
const pending = { redirectUri, state: "expected", verifier: "verifier", installId: "installation" };
const callback = () => new URLSearchParams({ state: pending.state, iss: issuer, code: "code+value" });
const grant = { access_token: "access", refresh_token: "refresh", token_type: "Bearer", scope: "read", expires_in: 3600 };
const credentials = { accessToken: "old", refreshToken: "prior", clientId: "original", installId: pending.installId };
const request = vi.fn();
const now = Date.parse("2026-06-01T00:00:00Z");

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  vi.stubEnv("HEY_OAUTH_CLIENT_ID", "public");
  vi.stubGlobal("fetch", request.mockReset());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function posted(index: number, path: string) {
  const [url, init] = request.mock.calls[index];
  expect(url).toBe(issuer + path);
  expect(init).toMatchObject({ method: "POST", redirect: "error", signal: expect.any(AbortSignal) });
  expect(init.body).toBeInstanceOf(URLSearchParams);
  return Object.fromEntries(init.body);
}

it("starts independent S256 flows without registration or exposing the verifier", () => {
  const flow = beginHeyOAuth(redirectUri);
  const next = beginHeyOAuth(redirectUri);
  expect(flow.installId).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  expect(flow.installId).not.toBe(next.installId);
  expect(flow.state).not.toBe(next.state);
  expect(flow.verifier).not.toBe(next.verifier);
  expect(flow.verifier).toMatch(/^[\w-]{43}$/);
  const url = new URL(flow.url);
  expect(url.origin + url.pathname).toBe(issuer + "/oauth/authorizations/new");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: "public", redirect_uri: redirectUri, response_type: "code", scope: "read", resource,
    state: flow.state, install_id: flow.installId, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
  });
  expect(request).not.toHaveBeenCalled();
});

it("fails closed without a configured client", () => {
  vi.stubEnv("HEY_OAUTH_CLIENT_ID", undefined);
  expect(() => beginHeyOAuth(redirectUri)).toThrow();
  expect(request).not.toHaveBeenCalled();
});

it("rejects missing, repeated, mismatched or denied callback fields before exchange", async () => {
  for (const key of ["state", "code", "iss"]) {
    const params = callback();
    params.append(key, params.get(key)!);
    await expect(exchangeHeyOAuth(params, pending)).rejects.toThrow("Invalid HEY OAuth callback.");
    params.delete(key);
    await expect(exchangeHeyOAuth(params, pending)).rejects.toThrow("Invalid HEY OAuth callback.");
  }
  for (const [key, value] of [["state", "wrong"], ["iss", issuer + "/"], ["code", " "], ["error", "private"]]) {
    const params = callback();
    params.set(key, value);
    await expect(exchangeHeyOAuth(params, pending)).rejects.toThrow("Invalid HEY OAuth callback.");
  }
  expect(request).not.toHaveBeenCalled();
});

it("exchanges the code and retains only credentials with their original installation and client", async () => {
  request.mockResolvedValueOnce(Response.json({ ...grant, extra: "private" }));
  await expect(exchangeHeyOAuth(callback(), pending)).resolves.toEqual({
    accessToken: "access", refreshToken: "refresh", expiresAt: "2026-06-01T01:00:00.000Z",
    clientId: "public", installId: pending.installId,
  });
  expect(posted(0, "/oauth/tokens")).toEqual({
    client_id: "public", install_id: pending.installId, resource, grant_type: "authorization_code",
    code: "code+value", code_verifier: pending.verifier, redirect_uri: redirectUri,
  });
});

it.each([undefined, "rotated"])("refreshes using the stored client (replacement: %s)", async replacement => {
  request.mockResolvedValueOnce(Response.json({ ...grant, refresh_token: replacement }));
  await expect(refreshHeyOAuth(credentials)).resolves.toEqual({
    ...credentials, accessToken: "access", refreshToken: replacement ?? "prior", expiresAt: "2026-06-01T01:00:00.000Z",
  });
  expect(posted(0, "/oauth/tokens")).toEqual({
    client_id: "original", install_id: pending.installId, resource, grant_type: "refresh_token", refresh_token: "prior",
  });
});

it.each([
  { scope: "read write" }, { scope: undefined }, { token_type: "Basic" }, { access_token: " " },
  { refresh_token: undefined }, { expires_in: 0 }, { expires_in: -1 }, { expires_in: 1.5 },
  { expires_in: "3600" }, { expires_in: undefined }, { expires_in: Number.MAX_SAFE_INTEGER },
])("rejects invalid initial grants: %j", async override => {
  request.mockResolvedValueOnce(Response.json({ ...grant, ...override })).mockResolvedValue(new Response());
  await expect(exchangeHeyOAuth(callback(), pending)).rejects.toThrow("Invalid HEY OAuth grant.");
});

it("rejects invalid refresh grants and tries both returned tokens even if revocation fails", async () => {
  request.mockResolvedValueOnce(Response.json({ ...grant, scope: "write" }))
    .mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce(new Response());
  await expect(refreshHeyOAuth(credentials)).rejects.toThrow("Invalid HEY OAuth grant.");
  expect(posted(1, "/oauth/revoke")).toEqual({ client_id: "original", token: "access" });
  expect(posted(2, "/oauth/revoke")).toEqual({ client_id: "original", token: "refresh" });
});

it("does not treat an explicitly empty refresh token as omitted", async () => {
  request.mockResolvedValueOnce(Response.json({ ...grant, refresh_token: "" })).mockResolvedValueOnce(new Response());
  await expect(refreshHeyOAuth(credentials)).rejects.toThrow("Invalid HEY OAuth grant.");
  expect(request).toHaveBeenCalledTimes(2);
  expect(posted(1, "/oauth/revoke").token).toBe("access");
});

it("reports whether all revocations succeeded", async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValue(new Response());
  await expect(revokeHeyOAuth(credentials)).resolves.toBe(false);
  await expect(revokeHeyOAuth(credentials)).resolves.toBe(true);
  expect(request).toHaveBeenCalledTimes(4);
});

it("honors both Retry-After formats without exposing provider details", async () => {
  const date = "Wed, 09 Jun 2027 10:18:14 GMT";
  for (const [status, retry, retryAt] of [[429, "45", now + 45_000], [503, date, Date.parse(date)]] as const) {
    request.mockResolvedValueOnce(new Response("private", { status, headers: { "Retry-After": retry } }));
    const result = refreshHeyOAuth(credentials);
    await expect(result).rejects.toBeInstanceOf(CalendarRetryError);
    await expect(result).rejects.toMatchObject({ retryAt });
  }
});

it("sanitizes network, HTTP and malformed JSON errors", async () => {
  request.mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce(new Response("private", { status: 400 }))
    .mockResolvedValueOnce(new Response("private"));
  await expect(refreshHeyOAuth(credentials)).rejects.toThrow("HEY OAuth request failed.");
  await expect(refreshHeyOAuth(credentials)).rejects.toThrow("HEY token request failed (HTTP 400).");
  await expect(refreshHeyOAuth(credentials)).rejects.toThrow("Invalid HEY OAuth grant.");
});

it("combines the refresh deadline with caller cancellation without leaking the reason", async () => {
  const controller = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout");
  request.mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  }));
  const result = refreshHeyOAuth(credentials, controller.signal);
  controller.abort(new Error("private"));
  await expect(result).rejects.toThrow("HEY OAuth request failed.");
  expect(timeout).toHaveBeenCalledWith(15_000);
});
