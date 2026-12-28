# Devbox dashboard

Standalone Rust/Axum server with embedded HTML, CSS and JS. Run **once on the dev box**, as the same trusted user who runs `devbox`, not inside each worktree. `bin/devbox` still owns Git, Docker Compose, memory checks, seeding and routing. No database or frontend build.

## Preview before deploying

From the root of the checkout containing these changes on the box:

```sh
DEVBOX_REPO="$PWD" cargo run --locked --manifest-path ops/devbox/Cargo.toml
```

From your laptop, forward `ssh -N -L 8787:127.0.0.1:8787 <dev-box>` or forward port 8787 in Zed. Open **http://127.0.0.1:8787** (not `localhost`; the Host header is checked). Loopback mode trusts all local users on the box. Do not publish the port. Use a checkout with hub configuration and env files for provisioning new branches; the preview override also changes which checkout the CLI uses.

Click **Set focus** and bookmark `/go/app`, `/go/www` and `/go/mail` on the dashboard origin. The selection is a host-only cookie per browser/container. A missing, removed or stopped selection sends you back to the dashboard. Logs is shared. Counts are running containers, not health checks. Stop keeps the worktree and volumes; deletion stays terminal-only.

## Persistent HTTPS on the tailnet

Access to this API is equivalent to running trusted branches with the devbox user's Git and Docker privileges. Only use trusted repositories/branches. Keep the edge tailnet-only **and** require authentication. The server doesn't authenticate users itself. In this mode it listens only on a private Unix socket, shared with Caddy, not with individual stacks.

1. After the changes land in the detached hub (`devbox update`), run from `~/code/nopal`:

   ```sh
   cargo install --locked --path ops/devbox --root ~/.local --force
   mkdir -p ~/.config/systemd/user ~/.local/state/devbox
   chmod 700 ~/.local/state/devbox
   cp ops/devbox/devbox-dashboard.service ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now devbox-dashboard
   sudo loginctl enable-linger "$USER"
   ```

   The unit assumes the paths in [DEVBOX.md](../../DEVBOX.md). Use `systemctl --user edit devbox-dashboard` for `DEVBOX_REPO`, `DEVBOX_TREES`, `DEVBOX_DOMAIN` or `DEVBOX_MIN_FREE_GB` overrides. Make sure Docker and noninteractive Git fetch work for that user, including SSH agent access if needed. The service does not inherit your interactive shell. Reinstall and restart the service after code or asset updates. Check `journalctl --user -u devbox-dashboard -f` for build output and failures.

   **Deploying before the hub is updated:** keep `bin/devbox`, `bin/sync-website.py`, `bin/import-website.mjs` and `docker-compose.devbox.yml` together in the same directory layout, e.g. under `~/.local/share/devbox`. Link `~/.local/bin/devbox` to that copy's `bin/devbox` and point `DEVBOX_CLI` in the user service at the link. Git and seed configuration still come from the detached hub. Once `devbox update` brings these changes to the hub, point the link back to `~/code/nopal/bin/devbox`, remove the CLI override, then run `systemctl --user daemon-reload` and `systemctl --user restart devbox-dashboard`.

2. Add an explicit DNS record for `dev.nopal.green` pointing to the same Tailscale IP as the wildcard (DNS only). The wildcard certificate doesn't cover the base name. In `/srv/devbox/docker-compose.yml` add this mount under `services.caddy.volumes` (use the absolute home path of the devbox user if running Compose via sudo):

   ```yaml
   - ${HOME}/.local/state/devbox:/run/devbox:ro
   ```

3. Generate a password hash interactively with `docker exec -it devbox-caddy caddy hash-password`. Add a **separate** site to `/srv/devbox/Caddyfile`, replacing the placeholder with that hash:

   ```caddyfile
   {$DEVBOX_DOMAIN} {
       tls {
           dns cloudflare {env.CF_API_TOKEN}
           resolvers 1.1.1.1
       }
       basic_auth {
           devbox REPLACE_WITH_PASSWORD_HASH
       }
       reverse_proxy unix//run/devbox/dashboard.sock {
           header_up -Authorization
           header_up Host {host}
       }
   }
   ```

4. From `/srv/devbox`, validate with `docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile`, then `docker compose up -d caddy`. **Recreating Caddy drops its per-instance network attachments.** Reconnect each running stack with `docker network connect nopal-<slug>_default devbox-caddy` (for example `docker network connect nopal-main_default devbox-caddy`). Confirm `https://dev.nopal.green` asks for credentials and the existing branch URLs work.

## Website sync

Sign in to production using the **host** `nopal` CLI as the user running the service. For remote login, run `nopal login --no-browser` on the box. Before opening its link, forward the printed `port` from your laptop with `ssh -N -L 127.0.0.1:PORT:127.0.0.1:PORT nopal` (replace both `PORT`s with the same number). Open the original login link, finish approval, confirm `nopal whoami` on the box, then close the tunnel.

```sh
devbox sync-website onboarding --dry-run
devbox sync-website onboarding
```

Or choose **Sync website** on a running stack. This is a manual, one-way refresh of `projects/Nopal Web`, not an ongoing two-way sync. The host uses Python 3 and the signed-in CLI to list and download files. Only website data enters the target container, never the production session. Use only trusted worktrees: the copy includes drafts and media. The seeded Super account owns the local website. Sharing grants, production users and revision history are not imported. Vault `/api/vault/view` links still require an app login with access (the seeded `gerald@seed.local` owns the imported files); the importer does not publish private attachments.

The overlay supplies the stable `WEBSITE_PROJECT_FOLDER_ID` even for older blank `.env` files. IDs are preserved for internal media links. The first import may recreate only `webapp` to pick up the setting. Subsequent imports reuse unchanged files, refresh changed content, and invalidate the site's Redis cache. Files removed upstream and extra local files are retained. Name/ID collisions or edited imported content stop a refresh; back up and resolve the conflict before retrying. Run the preview to see counts without downloading files or modifying the stack.

## API

| Request | Result |
| --- | --- |
| `GET /api` | `instances` from `devbox ls --tsv`, `selected`, `logs` URL, latest in-memory `job` or null |
| `POST /api/up` with `{"branch":"feat/one"}` | Start or provision using the full Git branch |
| `POST /api/down` with `{"name":"feat-one"}` | Stop an existing instance by slug |
| `POST /api/sync-website` with `{"name":"onboarding"}` | Refresh the production website copy in a running instance |
| `POST /api/select` with `{"name":"feat-one"}` | Set browser selection (204) |
| `GET /go/{app,www,mail}` | Temporary, uncached redirect |

Send `Content-Type: application/json` and `X-Devbox: 1` for POST. No cross-origin access. Up/down/sync-website return 202; poll `/api` for `job.status` (`running`, `success`, `failed`). A second concurrent dashboard operation returns 409. Direct CLI commands aren't serialized by the server. Avoid restarting the service or running conflicting commands during builds.

Run `cargo test --locked` from this directory. Tests use a fake CLI and don't change Docker or Git state.
