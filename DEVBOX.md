# Nopal dev box setup guide

A remote dev box for Nopal: one Minisforum X1-470 (32 GB, 1 TB) running Ubuntu,
reached over Tailscale, edited with Zed over SSH, with Codex as the agent.
**One git worktree = one live Nopal stack.** Nothing here is tested yet; the
"Verify first" section at the end lists the parts most likely to need a fix.

## Decisions

| | |
|---|---|
| OS | Ubuntu Server 26.04 LTS (Linux 7.0 kernel, good for new AMD silicon) |
| Network | Tailscale only. Nothing is exposed to the LAN or the internet. |
| Editor | Zed SSH remote, one Zed window per worktree |
| Agent | Codex (ChatGPT subscription) as a Zed external agent, running on the box |
| Instances | One worktree = one Compose project. Instance name = slugified branch name. |
| Domain | `nopal.green`, with its DNS on Cloudflare (registrar stays Namecheap) |
| Hostnames | `*.dev.nopal.green`, one wildcard cert issued by Caddy (DNS-01) |
| Routing | One shared Caddy on the tailnet IP, outside the repo |
| Provisioning | One idempotent bootstrap script (no NixOS: you provision the host once, but create instances constantly) |
| Concurrency | `devbox up` refuses to start with under 6 GB free. Expect 4-5 stacks at once (an estimate, measure it). |

## Domains

**`nopal.green` moves to Cloudflare DNS. `nopal.build` stays at Namecheap.**

Why not Namecheap DNS for `nopal.green`: Caddy's Namecheap plugin needs API access
(only granted to accounts with 20+ domains, a $50 balance, $50 spent in 2 years, or an
SSL purchase) and every call must come from a whitelisted IPv4 address. A home
connection's IP can change, and certificate renewal then breaks silently.
Cloudflare's free DNS has no IP restriction and the token is scoped to one zone.

Why `nopal.build` stays put:
- It is production. `o.nopal.build` and `nopal.build` are Fly custom domains
  (`docs/phase-7-cutover-runbook.md` uses `fly certs` with a CNAME or A/AAAA records).
- I don't know what else is in its zone (mail records such as MX, SPF, DKIM, DMARC),
  and a missed record breaks mail on the day the nameservers switch.
- The dev box doesn't need it. Dev hostnames live on a separate domain, so the dev DNS
  token can't touch the production zone.

If you move it later: import and compare every record first, turn DNSSEC off before
switching, and keep the Fly records **DNS only** (grey cloud), because proxying
Fly-hosted domains through Cloudflare complicates cert issuance.

## Architecture

```mermaid
flowchart LR
  L[Mac: Zed + browser] -->|Tailscale| C[Caddy :443 on tailnet IP]
  C -->|foo.dev...| F1[foo: fruits]
  C -->|www-foo.dev...| W1[foo: webapp]
  C -->|s3-foo.dev...| M1[foo: minio]
  C -->|mail-foo.dev...| P1[foo: mailpit]
  C -->|bar.dev...| F2[bar: fruits]
  C -->|logs.dev...| D[Dozzle]
```

| URL for instance `foo` | Goes to |
|---|---|
| `https://foo.dev.nopal.green` | fruits (the app) |
| `https://www-foo.dev.nopal.green` | webapp (marketing) |
| `https://s3-foo.dev.nopal.green` | MinIO (presigned upload and download URLs) |
| `https://mail-foo.dev.nopal.green` | Mailpit (login codes) |
| `https://logs.dev.nopal.green` | Dozzle (shared) |

- The wildcard DNS record `*.dev.nopal.green` points at the box's Tailscale IP (a
  `100.x` address). It resolves publicly but is only reachable from your tailnet.
- Caddy gets the wildcard cert via the DNS-01 challenge, so real HTTPS works and
  WebAuthn works.
- Caddy reaches each instance by container name (`nopal-<instance>-fruits-1`).
  `devbox up` connects Caddy to that instance's Compose network, and `devbox down`
  disconnects it. Instances are **not** attached to a shared network, because Compose
  adds each service name as an alias on every network it joins, so a shared network would
  make `minio` or `mailpit` resolve to another instance's container.

Checked in the repo:
- **WebAuthn:** the RP ID defaults to the request hostname
  (`packages/robustness-core/src/auth/webauthn.server.ts`), so passkeys are per
  hostname. That is fine because each instance has its own database.
- **S3 URLs:** for a non-localhost `S3_PUBLIC_HOSTNAME` with path-style on, URLs become
  `https://<host>/<bucket>/<key>` (`file.server.ts`). `s3-foo.dev.nopal.green` works
  with no code change.
- **Vite:** both dev servers reject unknown `Host` headers, so a small `allowedHosts`
  change is needed (Phase 4).

## Phase 0: before the box arrives

1. **Cloudflare DNS for `nopal.green`:**
   - Create a free Cloudflare account, choose "Add a site", enter `nopal.green`, and
     pick the Free plan.
   - Cloudflare imports the existing records. Compare them against Namecheap
     (Domain List, Manage, Advanced DNS) and add anything missing **before** switching
     nameservers. Check MX records first if you use Namecheap email forwarding or hosted
     email.
   - If DNSSEC is on at Namecheap, turn it off before switching.
   - In Namecheap, Domain List, Manage `nopal.green`, Nameservers, choose **Custom DNS**
     and enter the two nameservers Cloudflare gave you. Activation can take minutes to
     a few hours.
   - If `nopal.green` already serves something important and you'd rather not risk it,
     register a fresh cheap domain and put it on Cloudflare from the start. Then replace
     `nopal.green` everywhere below.
2. **Cloudflare API token:** Profile, API Tokens, Create Token, "Edit zone DNS" template.
   Permissions: **Zone / DNS / Edit** and **Zone / Zone / Read**. Zone resources:
   only `nopal.green`. Save the token.
3. **Tailscale:** install it on your Mac. In the admin console confirm MagicDNS is on.
4. **Codex:** in your ChatGPT security settings, enable device-code login (beta, off by
   default). You need it for the headless login.
5. **GitHub:** have somewhere ready to add a new SSH key.
6. **USB installer:** download the Ubuntu Server 26.04 ISO and write it to a USB stick.

## Phase 1: install the OS

- Either Ubuntu Server variant works. The minimized one leaves out `nano`, `vim` and
  `ping`; the bootstrap below installs what is missing.
- Whole disk, ext4, no LVM. If the disk came with Windows, use the guided "Use an entire
  disk" option (it replaces the old partitions and creates the EFI partition). Doing the
  custom layout by hand leaves "Done" greyed out unless you also create `/boot/efi`.
- Network screen: configure Wi-Fi if you have no cable at install time. Leave the proxy
  blank.
- Enable OpenSSH server and import your GitHub SSH keys.
- Hostname `nopal`, your own username, no featured snaps (the Docker snap would conflict
  with the apt Docker installed below).
- **BIOS:** set "AC power loss" to "Power on", and disable sleep states.
- From your Mac, confirm `ssh <user>@<lan-ip>` works. Everything after this is over SSH.
- Mac side: if SSH asks for a passphrase it used to remember, re-save it with
  `ssh-add --apple-use-keychain ~/.ssh/id_ed25519`.

## Phase 1b: networking (Ethernet primary, Wi-Fi optional fallback)

The installer only configures the interface you set up during install. If that was
Wi-Fi, **the Ethernet port gets no IPv4 configuration**: the link light comes on and
`ip -br a` shows the interface `UP` with only an IPv6 address, but the box is not on the
network over the cable. Fix it before you move the box anywhere:

```sh
sudo tee /etc/netplan/60-ethernet.yaml >/dev/null <<'EOF'
network:
  version: 2
  ethernets:
    all-en:
      match:
        name: "en*"
      dhcp4: true
      optional: true
EOF
sudo chmod 600 /etc/netplan/60-ethernet.yaml

# Keep Wi-Fi as a fallback that can never delay boot. A separate file, because
# cloud-init owns 50-cloud-init.yaml. Use the key name under `wifis:` in that file.
sudo tee /etc/netplan/70-wifi-optional.yaml >/dev/null <<'EOF'
network:
  version: 2
  wifis:
    wlp194s0:
      optional: true
EOF
sudo chmod 600 /etc/netplan/70-wifi-optional.yaml
echo 'network: {config: disabled}' | sudo tee /etc/cloud/cloud.cfg.d/99-disable-network-config.cfg
sudo netplan try        # press Enter to keep it
```

Check: `ip -br a` shows a `192.168.x.x` address on the `en...` interface, and
`ip route show default` lists it first (metric 100) ahead of Wi-Fi (metric 600).

**Wi-Fi power save (optional).** On Wi-Fi the Tailscale connection to its coordination
server repeatedly stalled and showed the box as offline, while SSH on the LAN kept
working. Turning power save off did **not** fix it for us (Ethernet did), so this is only
worth keeping if you rely on the Wi-Fi fallback:

```sh
sudo tee /etc/systemd/system/wifi-powersave-off.service >/dev/null <<'EOF'
[Unit]
Description=Disable Wi-Fi power saving
After=sys-subsystem-net-devices-wlp194s0.device
Wants=sys-subsystem-net-devices-wlp194s0.device

[Service]
Type=oneshot
ExecStart=/usr/sbin/iw dev wlp194s0 set power_save off

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now wifi-powersave-off.service
```

The interface names (`wlp194s0`, `enp195s0`) are specific to this machine.

## Phase 2: bootstrap (run once, idempotent)

Save as `~/bootstrap.sh` on the box and run it.

```bash
#!/usr/bin/env bash
set -euo pipefail

sudo apt-get update && sudo apt-get -y full-upgrade
sudo apt-get install -y ca-certificates curl git tmux build-essential \
  unattended-upgrades ufw jq htop nano iw iputils-ping dnsutils

# Never sleep
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target

# Docker (need Compose >= 2.24.4 for `!reset`)
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
# `dns`: containers inherited a slow resolver (AAAA lookups took 9+ seconds, which
# starved pnpm's four lookup threads and made installs take minutes).
sudo tee /etc/docker/daemon.json >/dev/null <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" },
  "dns": ["1.1.1.1", "8.8.8.8"]
}
EOF
sudo systemctl restart docker

# Node 22 (host-side tooling + Codex CLI); pnpm via corepack
command -v node >/dev/null || {
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
}
sudo corepack enable
sudo npm install -g @openai/codex

# Rust (crates/ workspace)
command -v rustup >/dev/null || curl -fsSL https://sh.rustup.rs | sh -s -- -y

# Tailscale
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up

# Firewall: tailnet in, SSH from the LAN only for recovery. Adjust the subnet to your
# router's (`ip -br a`): a 10.x or 172.x LAN is blocked by the 192.168 rule below.
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow in on tailscale0
sudo ufw allow from 192.168.0.0/16 to any port 22 proto tcp
sudo ufw --force enable

cat > ~/.tmux.conf <<'EOF'
set -g mouse on
set -g history-limit 50000
set -g detach-on-destroy off
set -g default-terminal "tmux-256color"
EOF

mkdir -p ~/code ~/.local/bin
echo "Log out and back in so the docker group applies."
```

Then:
1. **Tailscale admin console:** disable key expiry for `nopal`, or it drops off the
   tailnet in about six months.
2. **SSH hardening:** once key login over the tailnet works from your Mac, create
   `/etc/ssh/sshd_config.d/10-hardening.conf` with `PasswordAuthentication no` and
   `PermitRootLogin no`, then `sudo systemctl reload ssh`.
3. **GitHub key:** `ssh-keygen -t ed25519`, add `~/.ssh/id_ed25519.pub` to GitHub, and
   set `git config --global user.name` and `user.email`.
4. **Codex login:** `codex login --device-auth`, open the printed link on your Mac and
   enter the code. Confirm with `codex login status`.

Add to `~/.ssh/config` on your Mac:

```
Host nopal
  HostName nopal
  User <your-user>
```

## Phase 3: the shared edge (Caddy and Dozzle, outside the repo)

```bash
docker network create devbox
docker volume create devbox_pnpm_store
sudo mkdir -p /srv/devbox && sudo chown "$USER" /srv/devbox && cd /srv/devbox
```

`/srv/devbox/.env` (a secret: `chmod 600 /srv/devbox/.env`, never commit it or paste it
into docs):
```
TS_IP=<output of: tailscale ip -4>
CF_API_TOKEN=<your Cloudflare token>
DEVBOX_DOMAIN=dev.nopal.green
```

`/srv/devbox/Dockerfile`:
```dockerfile
FROM caddy:2-builder AS build
RUN xcaddy build --with github.com/caddy-dns/cloudflare
FROM caddy:2
COPY --from=build /usr/bin/caddy /usr/bin/caddy
```

`/srv/devbox/docker-compose.yml`:
```yaml
services:
  caddy:
    build: .
    container_name: devbox-caddy
    restart: unless-stopped
    ports: ["${TS_IP}:443:443"]       # bound to the tailnet IP only
    environment: [CF_API_TOKEN, DEVBOX_DOMAIN]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
    networks: [devbox]
  dozzle:
    image: amir20/dozzle:latest
    container_name: dozzle
    restart: unless-stopped
    environment: { DOZZLE_NO_ANALYTICS: "true" }
    volumes: ["/var/run/docker.sock:/var/run/docker.sock"]
    networks: [devbox]
networks:
  devbox: { external: true }
volumes:
  caddy_data:
```

`/srv/devbox/Caddyfile`:
```
*.{$DEVBOX_DOMAIN} {
	tls {
		dns cloudflare {env.CF_API_TOKEN}
		resolvers 1.1.1.1
	}

	@logs host logs.{$DEVBOX_DOMAIN}
	handle @logs {
		reverse_proxy dozzle:8080
	}

	@www header_regexp www Host ^www-([a-z0-9-]+)\.
	handle @www {
		reverse_proxy nopal-{re.www.1}-webapp-1:3000
	}

	@s3 header_regexp s3 Host ^s3-([a-z0-9-]+)\.
	handle @s3 {
		reverse_proxy nopal-{re.s3.1}-minio-1:9000
	}

	@mail header_regexp mail Host ^mail-([a-z0-9-]+)\.
	handle @mail {
		reverse_proxy nopal-{re.mail.1}-mailpit-1:8025
	}

	handle {
		reverse_proxy nopal-{labels.3}-fruits-1:3000
	}
}
```

`{labels.3}` is the first label of `foo.dev.nopal.green` (labels count from the right:
`green`=0, `nopal`=1, `dev`=2, `foo`=3).

Build it once by hand:

```bash
docker compose up -d --build
```

**Make it survive reboots.** Caddy publishes port 443 on the Tailscale IP. At boot Docker
starts the container before Tailscale has that address, the start fails with
`failed to bind host port 100.x.x.x:443: cannot assign requested address`, and Docker's
restart policy does not retry a failed start. Nothing answers until you restart Caddy by
hand. (An `After=tailscaled.service` drop-in on `docker.service` is not enough: it orders
the services but does not wait for the address.) Use a unit that waits for the address:

`/srv/devbox/edge-up.sh`:
```sh
#!/bin/sh
set -eu
cd /srv/devbox
i=0
until tailscale ip -4 2>/dev/null | grep -q '^100\.'; do
  i=$((i+1))
  [ "$i" -gt 60 ] && { echo "tailscale address never appeared" >&2; exit 1; }
  sleep 2
done
docker compose up -d
# Re-attach Caddy to every instance network (a recreated Caddy loses them).
for n in $(docker network ls --filter 'name=^nopal-.*_default$' --format '{{.Name}}'); do
  docker network connect "$n" devbox-caddy 2>/dev/null || true
done
```

`/etc/systemd/system/devbox-edge.service`:
```ini
[Unit]
Description=Nopal dev box edge (Caddy, Dozzle)
After=docker.service tailscaled.service network-online.target
Wants=tailscaled.service network-online.target
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/srv/devbox/edge-up.sh

[Install]
WantedBy=multi-user.target
```

```bash
sudo chmod +x /srv/devbox/edge-up.sh && sudo systemctl daemon-reload
sudo systemctl enable --now devbox-edge.service
```

A bind error from Docker in `journalctl -u docker` right after boot is expected; the unit
starts Caddy a few seconds later. `systemctl status devbox-edge.service` should say
`active (exited)`.

In Cloudflare, add one DNS record: type **A**, name `*.dev`, content = the Tailscale IP
from `.env`, proxy status **DNS only** (grey cloud). A proxied record can't work because
the address is private.

## Phase 4: repo changes (commit these to Nopal)

**1. `docker-compose.devbox.yml`** (new, layered over `docker-compose.yml`):

```yaml
services:
  db:      { ports: !reset [] }
  redis:   { ports: !reset [] }
  mailpit: { ports: !reset [] }
  minio:   { ports: !reset [] }
  fruits:
    ports: !reset []
    volumes: ["devbox_pnpm_store:/pnpm-store"]
    environment:
      S3_PUBLIC_HOSTNAME: s3-${INSTANCE}.${DEVBOX_DOMAIN}
      APP_BASE_URL: https://${INSTANCE}.${DEVBOX_DOMAIN}
      DEV_ALLOWED_HOST: .${DEVBOX_DOMAIN}
  webapp:
    ports: !reset []
    volumes: ["devbox_pnpm_store:/pnpm-store"]
    environment:
      S3_PUBLIC_HOSTNAME: s3-${INSTANCE}.${DEVBOX_DOMAIN}
      APP_BASE_URL: https://${INSTANCE}.${DEVBOX_DOMAIN}
      DEV_ALLOWED_HOST: .${DEVBOX_DOMAIN}
  worker:
    volumes: ["devbox_pnpm_store:/pnpm-store"]
    environment:
      S3_PUBLIC_HOSTNAME: s3-${INSTANCE}.${DEVBOX_DOMAIN}
volumes:
  devbox_pnpm_store: { external: true }
```

- It removes every published host port, because the shared Caddy does the routing.
- All instances share one pnpm store, so a new instance doesn't re-download every
  package. The base file used one store per service (to avoid install races), so watch
  the first concurrent installs.
- Caddy and Dozzle from the base file are never started per instance, because `devbox up`
  starts an explicit service list.

**2. Vite `allowedHosts`**, in both `fruits/vite.config.js` and `webapp/vite.config.js`:

```js
allowedHosts: [
  /* existing entries */,
  ...(process.env.DEV_ALLOWED_HOST ? [process.env.DEV_ALLOWED_HOST] : []),
],
```

A leading-dot value such as `.dev.nopal.green` allows the domain and all subdomains.
Branches created before this lands need a rebase onto `main`.

**3. `bin/devbox`** (committed in the repo; it is the source of truth, so this guide
no longer copies it). Link it onto your PATH on the box:

```bash
chmod +x ~/code/nopal/bin/devbox
ln -s ~/code/nopal/bin/devbox ~/.local/bin/devbox
```

| Command | What it does |
|---|---|
| `devbox up <branch>` | Create the worktree if needed (from the local branch, else `origin/<branch>`, else a new branch off the freshly fetched `origin/main`), start its stack, seed it if its database is new, print the URLs. |
| `devbox down <name>` | Stop the stack; keep its data and worktree. |
| `devbox rm <name>` | Delete the stack, its data and its worktree. Uses `--force`: **push first**, uncommitted and unpushed work is lost. |
| `devbox ls` | List instances and their URLs. `--tsv` prints name, running container count and Git branch for the dashboard. |
| `devbox sh <name>` | tmux session in the worktree, with the instance's Compose environment set, so plain `docker compose ps` and `make migrate` work inside it. Detach with `Ctrl-b d`; `devbox sh <name>` reattaches. An existing session keeps the environment it was created with (`tmux kill-session -t <name>` to recreate it). |
| `devbox logs <name> [service...]` | Follow the instance's logs (default: all services). Plain `docker compose logs` in a worktree finds nothing, because Compose guesses the project from the folder name (`main`), not `nopal-main`. |
| `devbox migrate <name>` | Apply pending migrations to a running stack. `up` only migrates a brand-new database. |
| `devbox sync-website <name> [--dry-run]` | Pull production `projects/Nopal Web` into a running dev stack. See [website sync](ops/devbox/README.md#website-sync) for setup and conflict handling. |
| `devbox update` | Move the hub to the latest `origin/main` (so `devbox` and `docker-compose.devbox.yml` are current) and fast-forward the `main` worktree. Never touches feature worktrees. Prints a hint if new migrations arrived. |

**4. The hub checkout.** `~/code/nopal` is a hub, not a place to work. Git won't allow
`main` in two worktrees, so detach it after cloning:

```bash
git clone git@github.com:nopal-build/nopal.git ~/code/nopal
cd ~/code/nopal && git switch --detach origin/main
cp .env-example .env && cp db/.env-example db/.env   # then fill in real values
```

`devbox up` copies `.env` and `db/.env` into each new worktree, because they are
gitignored.

**5. Optional [Rust dashboard and API](ops/devbox/README.md).** Start or stop stacks, open services and choose which instance the permanent `/go/app`, `/go/www` and `/go/mail` bookmarks follow. Runs once on the host, not inside an instance. Use the SSH tunnel for a quick preview or the authenticated Caddy setup for `https://dev.nopal.green`.

`devbox up` expects the original branch (e.g. `feat/onboarding`), not just its slug. It refuses to reuse a worktree checked out on a different branch, including collisions after truncation to 30 characters.

## Phase 5: Zed, Codex and tmux

1. **Zed:** with Tailscale on, open `ssh://nopal/~/code/nopal-wt/<name>` (or add it via
   the Remote Projects dialog). One Zed window per worktree.
2. **Codex:** in a remote project, run `zed: acp registry`, install Codex, and start a
   thread. It should use the login in `~/.codex` on the box.
3. **Confirm the agent runs on the box:** ask it to run `hostname`. It must print
   `nopal`, not your Mac. The Zed docs don't say where an external agent runs in a
   remote project, so this is the one check that can't be skipped. If it prints your Mac's
   name, stop and sort that out before relying on it.
4. **tmux:** `devbox sh <name>` gives each instance a persistent session that survives a
   dropped connection or a closed Zed window. Use it for anything long: `devbox up`,
   `make install`, test runs, an agent working overnight. Zed's own terminal is fine for
   quick commands. For logs, `devbox logs <name> fruits` works anywhere; so does
   `docker logs -f nopal-<name>-fruits-1`, and Dozzle at `https://logs.dev.nopal.green`.

## Phase 6: verify, in this order

1. `tailscale status` from your Mac, and `ssh nopal` works.
2. In `/srv/devbox`, `docker compose logs caddy`: look for a certificate issued for
   `*.dev.nopal.green`.
3. `devbox up main`. Open `https://main.dev.nopal.green`, sign in with an email code
   from `https://mail-main.dev.nopal.green`, register a passkey, upload a file.
4. `devbox up some-feature`. Confirm both instances load and the second doesn't affect
   the first.
5. Run 4-5 instances at once and watch `docker stats --no-stream` and `htop`. Replace the
   4-5 GB per instance estimate with the real number and adjust `DEVBOX_MIN_FREE_GB`.
6. Reboot (see "Reboot and recovery" below). Caddy and Dozzle come back through
   `devbox-edge.service`. Instances do not: run `devbox up <branch>` again for each.

## Verify first (not tested)

- **Caddy routing:** `header_regexp` with named captures and placeholders in the upstream
  address (`{re.www.1}`, `{labels.3}`). Run
  `docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile`, then test with
  `curl --resolve`.
- **Cloudflare token permissions:** the Caddy plugin needs both Zone / Zone / Read and
  Zone / DNS / Edit. A 403 in the Caddy logs usually means one is missing.
- **DNS rebind protection:** some routers and Pi-hole setups drop public names that
  resolve to private or `100.64.0.0/10` addresses. If `foo.dev.nopal.green` doesn't
  resolve on your Mac, allow-list `dev.nopal.green` in the resolver, or query
  `1.1.1.1` directly.
- **Compose `!reset`:** needs Compose 2.24.4 or newer. Check `docker compose version`.
- **Docker install script:** if `get.docker.com` doesn't support Ubuntu 26.04's codename
  yet, install Docker from Docker's apt repository by hand.
- **Reboot race:** fixed by `devbox-edge.service` (Phase 3). If Caddy is ever missing from
  `docker ps` after a boot, `sudo systemctl restart devbox-edge.service`.
- **Edge network connections:** if you recreate the Caddy container, it loses its
  connections to running instances. Run `devbox up <branch>` again for each, which
  reconnects.
- **Shared pnpm store:** after a reboot `fruits` once crashed with
  `ERR_MODULE_NOT_FOUND: @react-router/express` although `pnpm install` had "succeeded".
  The cause is not proven (the shared store racing with the worker's boot-time install is
  one candidate, a slow network during install another). `make install` in that worktree
  (see "Troubleshooting") fixed it. If it recurs, revert to one pnpm store per service in
  the overlay.
- **`make seed` under the overlay:** it relies on `COMPOSE_FILE` and `COMPOSE_PROJECT_NAME`
  being exported by `devbox`. If it targets the wrong stack, run `docker compose ps`
  to see which project it found.
- **Fresh instances are slow:** each new one runs a full `pnpm install` and seed. A
  pre-seeded database volume to clone from would speed that up; not included.
- **Docker and ufw:** Docker bypasses ufw for published ports. The only published port
  is Caddy's, bound to the Tailscale IP, so this is fine as long as you don't publish
  others.

## Day to day

```sh
devbox up my-feature              # worktree + stack, URLs printed
# Zed: open ssh://nopal/~/code/nopal-wt/my-feature, edit and commit
git push -u origin HEAD           # first push: publish and track the same branch name
git fetch && git rebase origin/main    # inside the worktree, when main moves
devbox migrate my-feature         # if the rebase brought new migrations
devbox logs my-feature fruits     # follow one service's logs (omit it for all)
devbox down my-feature            # free the RAM; data and worktree stay
devbox rm my-feature              # after merge (push first!)
git -C ~/code/nopal branch -D my-feature   # optional: drop the leftover local branch
devbox update                     # refresh the hub and the main worktree
```

- A new feature branch starts from the freshly fetched `origin/main` **without tracking it**.
  You never need to update `main` first. After the first push, `git status -sb` should show
  `my-feature...origin/my-feature`. A branch created from an existing `origin/my-feature`
  tracks that remote branch immediately. Existing local branches keep their configuration.
- A stale **local** branch with the same name wins over `origin/<name>`. Delete leftovers
  after `devbox rm`.
- Run `devbox update` when `bin/devbox` or `docker-compose.devbox.yml` changed on `main`,
  because `devbox up` reads both from the hub, not from the worktree.

## Reboot and recovery

| Piece | After a power cycle |
|---|---|
| Ubuntu, SSH, Tailscale, Docker | Come back by themselves (BIOS "AC power loss" must be "Power on"). |
| Caddy, Dozzle | Come back through `devbox-edge.service` once the Tailscale address exists. |
| Nopal instances | **Do not.** Only the worker has a restart policy. Run `devbox up <branch>` for each (known gap: adding `restart: unless-stopped` to every service in `docker-compose.devbox.yml` would fix it, untested against start-order problems). |
| tmux sessions | Lost. Zed's SSH session reconnects. |

Prefer `sudo poweroff` to pulling the plug; the SurrealDB volumes are dev data but an
unclean stop can corrupt them. Boot with no network can take several minutes (the
network wait, then up to two minutes for the Tailscale address); that is a delay, not a
hang.

Acceptance test before leaving it somewhere without a screen:
1. `sudo reboot`, then reach it with `ssh nopal` without touching it.
2. `sudo poweroff`, unplug, plug back in: it must power on by itself.
3. With only the Ethernet cable connected, `tailscale status` shows `nopal` online
   (a `-` in the status column) and `https://logs.dev.nopal.green` loads.
4. Run `devbox up main` and open `https://main.dev.nopal.green`.

## Troubleshooting (things that actually happened)

- **`ssh nopal` works but `tailscale status` says `nopal` is `offline`.** Both peers are on
  the same LAN, so they connect directly and need no coordination server. `offline` means
  the box cannot reach Tailscale's control server. Remote access will not work from
  elsewhere until it can. Check with `sudo journalctl -u tailscaled -n 30`
  (`long-poll timed out` / `context canceled` every ~2 minutes) and `tailscale netcheck`.
  On this machine it only happened over Wi-Fi.
- **Ethernet plugged in, box unreachable.** See Phase 1b: no IPv4 configuration for the
  port. `ip -br a` shows `UP` with only `fd..`/`fe80::` addresses.
- **`https://<instance>.dev.nopal.green` returns 502.** Caddy is up but cannot resolve
  `nopal-<instance>-fruits-1` (`server misbehaving` in `docker logs devbox-caddy`): the
  container exited or Caddy is not on the instance network. `docker ps -a --filter
  name=nopal-<instance>`, then `docker logs` the failing service, then
  `docker network connect nopal-<instance>_default devbox-caddy`.
- **A dev server shows `unhealthy` for minutes after `make install` / `devbox up`.** It is
  still running `pnpm install`; the healthcheck allows about three minutes. Watch
  `docker logs -f nopal-<instance>-webapp-1`. `[WARN] Request took 71540ms: registry.npmjs.org/...`
  means slow DNS inside containers (see the Docker `dns` setting in Phase 2).
- **`make install` for one instance.** It needs the environment `devbox` exports:
  ```sh
  cd ~/code/nopal-wt/<name>
  export COMPOSE_PROJECT_NAME=nopal-<name> INSTANCE=<name> DEVBOX_DOMAIN=dev.nopal.green \
    COMPOSE_FILE=$PWD/docker-compose.yml:$HOME/code/nopal/docker-compose.devbox.yml \
    HOST_UID=$(id -u) HOST_GID=$(id -g)
  make install      # blocks until healthy; run it inside `devbox sh <name>` (tmux)
  ```
  It deletes only the instance's `node_modules` volumes, not its database.
- **Seed logins.** `gerald@seed.local`, `austin@seed.local`, and `lucas@seed.local`
  are Nopal Guides. All other seeded humans are Nopal Clients. Organization roles
  are independent of platform roles (Gerald is also Super). The login code arrives
  in `https://mail-<instance>.dev.nopal.green`.
- **Migration `0010` "failed" on a fresh database, and `make seed` hanging after
  "Seed complete".** Both were repo bugs, fixed in the repo (a multi-line migration that
  the line-by-line `surreal sql` shell reported as parse errors; a seed script that never
  exited because the Vite plugin left file watchers open). If you see either, update your
  `main` worktree with `devbox update`.
- **Stuck on the Ubuntu storage screen with "Done" greyed out.** The disk has no EFI
  partition; use the guided "Use an entire disk" option (Phase 1).
