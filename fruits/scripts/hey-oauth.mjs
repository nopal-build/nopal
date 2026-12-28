// Local, one-shot public client. No CLI credentials or persistent token store.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { probeRange, ProbeError } from "./hey-busy.ts";
import { calendarDiagnostics, mcpBusy, resource } from "./hey-mcp.mjs";
import { cliBusy } from "./hey-cli.mjs";

const issuer = "https://app.hey.com";

const pilotDir = new URL("../tmp/", import.meta.url);
const redirect = new URL("http://127.0.0.1:43827/oauth/hey/callback");
const nonce = () => randomBytes(32).toString("base64url");
class PilotError extends Error {}

const valid = id => typeof id === "string" && /^[\x21-\x7e]{1,512}$/.test(id);

// Public client registration is separate from authorizing a person's HEY account.
// Never save the registration response: it can contain management credentials.
export async function pilotClientId(register, dir = pilotDir) {
  const file = new URL("hey-pilot-client-id", dir);
  try {
    const id = readFileSync(file, "utf8").trim();
    if (!valid(id)) throw new PilotError("Invalid fruits/tmp/hey-pilot-client-id. Check the local pilot registration.");
    return id;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (!register) throw new PilotError("No local HEY pilot registration. Append --register to register the public client once.");
  mkdirSync(dir, { recursive: true });
  const id = await registerHeyClient("Nopal Calendar Pilot", redirect.href);
  writeFileSync(file, id, { flag: "wx", mode: 0o600 });
  return id;
}

export async function registerHeyClient(name, callback) {
  const response = await fetch(`${issuer}/oauth/clients`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: name, redirect_uris: [callback],
      token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"], scope: "read",
    }),
  }).catch(() => { throw new PilotError("HEY registration request failed. Check network access before retrying."); });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = ["invalid_client_metadata", "invalid_redirect_uri", "invalid_scope", "unsupported_grant_type"].includes(body?.error)
      ? `; ${body.error}` : "";
    throw new PilotError(`HEY registration failed (HTTP ${response.status}${reason}).`);
  }
  if (!valid(body?.client_id) || body.client_secret || (body.token_endpoint_auth_method ?? "none") !== "none" ||
      (body.scope ?? "read") !== "read" || (body.redirect_uris !== undefined &&
        (!Array.isArray(body.redirect_uris) || body.redirect_uris.length !== 1 || body.redirect_uris[0] !== callback))) {
    throw new PilotError("Unexpected HEY public client registration. No sign-in attempted.");
  }
  return body.client_id;
}

// Reuse the same installation UUID across client registrations.
function pilotInstallId() {
  const file = new URL("hey-pilot-install-id", pilotDir);
  mkdirSync(pilotDir, { recursive: true });
  try {
    writeFileSync(file, randomUUID(), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const id = readFileSync(file, "utf8").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    throw new PilotError("Invalid fruits/tmp/hey-pilot-install-id. Remove it and retry.");
  }
  return id;
}

export function authorization(installId, clientId) {
  const state = nonce();
  const verifier = nonce();
  const url = new URL("/oauth/authorizations/new", issuer);
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirect.href, response_type: "code", scope: "read", resource, state, install_id: installId,
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  return { url, state, verifier, installId, clientId };
}

export function callbackCode(params, state) {
  const single = (key) => params.getAll(key).length === 1 && params.get(key);
  if (single("state") !== state || single("iss") !== issuer) return null;
  if (single("error") === "invalid_client") throw new PilotError("HEY rejected the pilot registration (invalid_client). Check the client ID with HEY support.");
  if (single("error") === "invalid_target") throw new PilotError("HEY rejected the MCP resource (invalid_target).");
  if (params.has("error") || !single("code")) throw new PilotError("HEY did not authorize the pilot.");
  return params.get("code");
}

async function signIn({ url, state }, diagnose) {
  const server = createServer();
  let timer;
  try {
    server.listen(Number(redirect.port), redirect.hostname);
    await once(server, "listening");
    console.error("HEY read access includes email. Leave Write and Send off.");
    console.error(diagnose ? "Calendar diagnostics: get_week and list_calendars (counts only)." : "This pilot only calls get_week.");
    console.error("Enable Your personal calendar to include externally shared calendars. Do not share this URL.");
    console.error("Open in a browser on this machine within five minutes:\n" + url.href);
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new PilotError("Sign-in timed out. Run the pilot again.")), 300_000);
      server.on("request", (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        let code;
        try {
          if (req.method === "GET" && req.headers.host === redirect.host && req.url.startsWith(redirect.pathname + "?")) {
            code = callbackCode(new URL(req.url, redirect).searchParams, state);
          }
        } catch (error) {
          res.writeHead(400).end("Authorization declined or incomplete. Return to the terminal.");
          reject(error);
          return;
        }
        if (!code) return res.writeHead(400).end("Invalid callback.");
        res.end("Callback received. Close this tab and check the terminal for the result.");
        resolve(code);
      });
    });
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  }
}

function post(path, clientId, values) {
  return fetch(issuer + path, {
    method: "POST", body: new URLSearchParams({ client_id: clientId, ...values }),
    headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(15_000),
  });
}

/** @param {ReturnType<typeof calendarDiagnostics>} [diagnostics] */
export async function readOnce(from, until, code, { verifier, installId, clientId }, timezone = Intl.DateTimeFormat().resolvedOptions().timeZone, diagnostics) {
  const tokens = new Set();
  async function exchange(values) {
    const response = await post("/oauth/tokens", clientId, { ...values, resource, install_id: installId });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const reason = ["invalid_target", "invalid_client", "unauthorized_client"].includes(body?.error) ? `; ${body.error}` : "";
      throw new PilotError(`HEY token exchange failed (HTTP ${response.status}${reason}).`);
    }
    const grant = await response.json();
    for (const token of [grant.refresh_token, grant.access_token]) {
      if (typeof token === "string" && token) tokens.add(token);
    }
    if (grant.scope !== "read" || grant.token_type?.toLowerCase() !== "bearer" ||
        typeof grant.access_token !== "string" || !grant.access_token.trim()) {
      throw new PilotError("HEY did not confirm a read-only grant. Skipped calendar access.");
    }
    return grant;
  }
  try {
    const grant = await exchange({ grant_type: "authorization_code", redirect_uri: redirect.href, code, code_verifier: verifier });
    const result = await mcpBusy(from, until, grant.access_token, timezone, diagnostics);
    const summary = { weeks: result.weeks, pages: result.pages, busyIntervals: result.intervals.length,
      expiresInSeconds: Number.isSafeInteger(grant.expires_in) ? grant.expires_in : null, refresh: "not issued" };
    if (typeof grant.refresh_token === "string" && grant.refresh_token) {
      try {
        const renewed = await exchange({ grant_type: "refresh_token", refresh_token: grant.refresh_token });
        const repeated = await mcpBusy(from, until, renewed.access_token, timezone);
        summary.refresh = JSON.stringify(result.intervals) === JSON.stringify(repeated.intervals)
          ? "read verified" : "read succeeded but busy times changed";
      } catch (error) {
        summary.refresh = error instanceof PilotError || error instanceof ProbeError ? error.message : "refresh failed";
      }
    }
    return { summary, intervals: result.intervals };
  } finally {
    for (const token of [...tokens].reverse()) {
      const revoked = await post("/oauth/revoke", clientId, { token }).catch(() => null);
      if (!revoked?.ok) console.error("Revocation not confirmed. Disconnect Nopal Calendar Pilot in HEY Connected Apps.");
    }
  }
}

if (import.meta.main) {
  const [, , from, until, ...args] = process.argv;
  const zone = args[0]?.startsWith("--") ? undefined : args.shift();
  const flags = new Set(args);
  try {
    probeRange(from, until);
    if (args.some(flag => !["--compare-cli", "--register", "--diagnose"].includes(flag))) {
      throw new PilotError("Supported flags: --register, --compare-cli, --diagnose.");
    }
    let timezone;
    try {
      timezone = new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
    } catch {
      throw new PilotError("Pass a valid timezone after the dates, e.g. America/Chicago.");
    }
    console.error(`Using ${timezone} for all-day events.`);
    const clientId = await pilotClientId(flags.has("--register"));
    const request = authorization(pilotInstallId(), clientId);
    const diagnostics = flags.has("--diagnose") ? calendarDiagnostics() : undefined;
    const code = await signIn(request, !!diagnostics);
    const { summary, intervals } = await readOnce(from, until, code, request, timezone, diagnostics);
    if (diagnostics) summary.mcpCounts = diagnostics.counts;
    if (flags.has("--compare-cli")) {
      try {
        const baseline = await cliBusy(from, until, undefined, timezone, diagnostics);
        summary.cliBusyIntervals = baseline.length;
        if (diagnostics) summary.cliSources = diagnostics.compareCli();
        summary.cliComparison = JSON.stringify(intervals) === JSON.stringify(baseline) ? "match" : "different";
      } catch {
        summary.cliComparison = "CLI comparison unavailable";
      }
    }
    console.log(JSON.stringify(summary, null, 2));
  } catch (error) {
    // Never print OAuth payloads, callback URLs, or HEY calendar response bodies.
    console.error(error instanceof PilotError || error instanceof ProbeError ? error.message :
      "Pilot failed. Check local port 43827, network access and HEY Connected Apps.");
    process.exitCode = 1;
  }
}
