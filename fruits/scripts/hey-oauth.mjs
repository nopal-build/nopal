// Local, one-shot public client. No CLI credentials or persistent token store.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { heyBusy, probeRange, ProbeError } from "./hey-busy.ts";

const issuer = "https://app.hey.com";

// Public identifier from HEY dynamic registration, not a secret.
const clientId = "nepCw45ySt23P5ebJGUyPrLM";
const redirect = new URL("http://127.0.0.1:43827/oauth/hey/callback");
const nonce = () => randomBytes(32).toString("base64url");
class PilotError extends Error {}

// HEY treats a new installation as a new device. Keep only its UUID across pilot runs.
function pilotInstallId() {
  const dir = new URL("../tmp/", import.meta.url);
  const file = new URL("hey-pilot-install-id", dir);
  mkdirSync(dir, { recursive: true });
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

export function authorization(installId) {
  const state = nonce();
  const verifier = nonce();
  const url = new URL("/oauth/authorizations/new", issuer);
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirect.href, response_type: "code", scope: "read", state, install_id: installId,
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  return { url, state, verifier, installId };
}

export function callbackCode(params, state) {
  const single = (key) => params.getAll(key).length === 1 && params.get(key);
  if (single("state") !== state || single("iss") !== issuer) return null;
  if (single("error") === "invalid_target") throw new PilotError("HEY rejected the calendar API resource (invalid_target).");
  if (params.has("error") || !single("code")) throw new PilotError("HEY did not authorize the pilot.");
  return params.get("code");
}

async function signIn({ url, state }) {
  const server = createServer();
  let timer;
  try {
    server.listen(Number(redirect.port), redirect.hostname);
    await once(server, "listening");
    console.error("HEY read access may include email. Only approve Nopal Calendar Pilot if comfortable with this.");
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

function post(path, values) {
  return fetch(issuer + path, {
    method: "POST", body: new URLSearchParams({ client_id: clientId, ...values }),
    headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(15_000),
  });
}

export async function readOnce(from, until, code, { verifier, installId }) {
  const response = await post("/oauth/tokens", {
    grant_type: "authorization_code", redirect_uri: redirect.href, code, code_verifier: verifier, install_id: installId,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const reason = body?.error === "invalid_target" ? "; invalid_target" : "";
    throw new PilotError(`HEY token exchange failed (HTTP ${response.status}${reason}).`);
  }
  const grant = await response.json();
  try {
    if (grant.scope !== "read" || grant.token_type?.toLowerCase() !== "bearer" || typeof grant.access_token !== "string") {
      throw new PilotError("HEY did not confirm a read-only grant. Skipped calendar access.");
    }
    return await heyBusy(from, until, grant.access_token);
  } finally {
    for (const token of [grant.refresh_token, grant.access_token]) {
      if (!token) continue;
      const revoked = await post("/oauth/revoke", { token }).catch(() => null);
      if (!revoked?.ok) console.error("Revocation not confirmed. Disconnect Nopal Calendar Pilot in HEY Connected Apps.");
    }
  }
}

if (import.meta.main) {
  const [, , from, until] = process.argv;
  try {
    probeRange(from, until);
    const request = authorization(pilotInstallId());
    const code = await signIn(request);
    console.log(JSON.stringify(await readOnce(from, until, code, request), null, 2));
  } catch (error) {
    // Never print OAuth payloads, callback URLs, or HEY calendar response bodies.
    console.error(error instanceof PilotError || error instanceof ProbeError ? error.message :
      "Pilot failed. Check local port 43827, network access and HEY Connected Apps.");
    process.exitCode = 1;
  }
}
