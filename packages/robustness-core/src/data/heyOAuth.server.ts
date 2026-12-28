import { createHash, randomBytes, randomUUID } from "node:crypto";
import { CalendarRetryError, type CalendarCredentials } from "robustness-core/data/calendarAvailability";
import { resource } from "robustness-core/data/heyMcp.server";

const issuer = "https://app.hey.com";
type Pending = { state: string; verifier: string; installId: string; redirectUri: string };

function configuredClientId() {
  const id = process.env.HEY_OAUTH_CLIENT_ID;
  if (!id || !/^[\x21-\x7e]{1,512}$/.test(id)) throw new Error("HEY OAuth client is not configured.");
  return id;
}

export function beginHeyOAuth(redirectUri: string) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const installId = randomUUID();
  const url = new URL("/oauth/authorizations/new", issuer);
  url.search = new URLSearchParams({
    client_id: configuredClientId(), redirect_uri: redirectUri, response_type: "code", scope: "read",
    resource, state, install_id: installId, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  return { url: url.href, state, verifier, installId };
}

async function post(path: "/oauth/tokens" | "/oauth/revoke", fields: Record<string, string>, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15_000);
  try {
    signal?.throwIfAborted();
    return await fetch(issuer + path, {
      method: "POST", redirect: "error", headers: { Accept: "application/json" },
      body: new URLSearchParams(fields), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch {
    throw new Error("HEY OAuth request failed.");
  }
}

function isToken(value: unknown): value is string {
  return typeof value === "string" && /^[\x21-\x7e]+$/.test(value);
}

async function revokeTokens(clientId: string, ...values: unknown[]) {
  const tokens = new Set(values.filter(isToken));
  const results = await Promise.all([...tokens].map(async token => {
    const response = await post("/oauth/revoke", { client_id: clientId, token }).catch(() => null);
    await response?.body?.cancel().catch(() => {});
    return response?.ok === true;
  }));
  return results.length > 0 && results.every(Boolean);
}

export async function revokeHeyOAuth(credentials: CalendarCredentials): Promise<boolean> {
  if (!credentials.clientId) return false;
  return revokeTokens(credentials.clientId, credentials.accessToken, credentials.refreshToken);
}

async function requestGrant(clientId: string, installId: string, fields: Record<string, string>, signal?: AbortSignal): Promise<CalendarCredentials> {
  const response = await post("/oauth/tokens", { client_id: clientId, install_id: installId, resource, ...fields }, signal);
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const retry = response.headers.get("retry-after");
    if (retry && (response.status === 429 || response.status === 503)) {
      const at = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry);
      if (Number.isFinite(new Date(at).getTime())) throw new CalendarRetryError(at);
    }
    throw new Error(`HEY token request failed (HTTP ${response.status}).`);
  }

  const payload: unknown = await response.json().catch(() => null);
  const grant = payload && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : null;
  const accessToken = grant?.access_token;
  const refreshToken = grant?.refresh_token === undefined ? fields.refresh_token : grant.refresh_token;
  const seconds = grant?.expires_in;
  const expiresAt = new Date(typeof seconds === "number" ? Date.now() + seconds * 1000 : NaN);
  if (grant?.scope !== "read" || "error" in grant || typeof grant.token_type !== "string" ||
      grant.token_type.toLowerCase() !== "bearer" || !isToken(accessToken) || !isToken(refreshToken) ||
      typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds <= 0 || !Number.isFinite(expiresAt.getTime())) {
    // Only revoke tokens returned by this response, not an omitted refresh token from storage.
    await revokeTokens(clientId, accessToken, grant?.refresh_token);
    throw new Error("Invalid HEY OAuth grant.");
  }
  return { accessToken, refreshToken, expiresAt: expiresAt.toISOString(), clientId, installId };
}

export async function exchangeHeyOAuth(params: URLSearchParams, pending: Pending): Promise<CalendarCredentials> {
  const single = (key: string) => params.getAll(key).length === 1 ? params.get(key) : null;
  const code = single("code");
  if (!pending.state || single("state") !== pending.state || single("iss") !== issuer || params.has("error") || !code?.trim()) {
    throw new Error("Invalid HEY OAuth callback.");
  }
  return requestGrant(configuredClientId(), pending.installId, {
    grant_type: "authorization_code", redirect_uri: pending.redirectUri, code, code_verifier: pending.verifier,
  });
}

export async function refreshHeyOAuth(credentials: CalendarCredentials, signal?: AbortSignal): Promise<CalendarCredentials> {
  const { clientId, installId, refreshToken } = credentials;
  if (!clientId || !installId || !isToken(refreshToken)) throw new Error("Incomplete HEY OAuth credentials.");
  return requestGrant(clientId, installId, { grant_type: "refresh_token", refresh_token: refreshToken }, signal);
}
