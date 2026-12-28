// Run on the devbox host, never inside the app or as part of startup.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { registerHeyClient } from "./hey-oauth.mjs";

export async function configureDevbox(instance, home = homedir()) {
  if (!instance || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(instance)) throw new Error("Invalid devbox name");
  const dir = join(home, ".config", "nopal-hey");
  const file = join(dir, `nopal-${instance}.env`);
  if (existsSync(file)) return false;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const callback = `https://${instance}.dev.nopal.green/api/calendar/hey`;
  const id = await registerHeyClient("Nopal Calendar Devbox", callback);
  if (!/^[a-zA-Z0-9._~-]+$/.test(id)) throw new Error("Unexpected HEY client ID format");
  writeFileSync(file, [
    `SESSION_SECRET=${randomBytes(32).toString("hex")}`,
    `CALENDAR_ENCRYPTION_KEY=${randomBytes(32).toString("hex")}`,
    `HEY_OAUTH_CLIENT_ID=${id}`,
    `HEY_OAUTH_REDIRECT_URI=${callback}`,
    "HEY_OAUTH_ENABLED=true",
    "CALENDAR_SYNC_ENABLED=true",
    "CRON_SECRET=",
    "",
  ].join("\n"), { mode: 0o600, flag: "wx" });
  return true;
}

if (import.meta.main) {
  const [instance, flag] = process.argv.slice(2);
  if (!instance || flag !== "--register" || process.argv.length !== 4) {
    console.error("Usage: node fruits/scripts/hey-devbox.mjs INSTANCE --register");
    process.exitCode = 1;
  } else {
    try {
      console.log(await configureDevbox(instance) ? "Created private devbox configuration. Recreate fruits to activate." : "Configuration exists. Nothing changed.");
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
