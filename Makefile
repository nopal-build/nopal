.PHONY: dev start trust-local-certs seed migrate migrate-prod compact-db clone-staging-db down stop reset clean deploy deploy-staging deploy-grafana restart restart-webapp restart-fruits restart-worker install cli release-cli release-cli-dev update-cli-version

# The dev containers run as you, so files they write into the repo are
# yours, not root's (see bin/dev-as-host-user.sh).
export HOST_UID ?= $(shell id -u)
export HOST_GID ?= $(shell id -g)

SURREAL_USER ?= root
SURREAL_PASS ?= root

# ── Prod database access (for data-migration scripts) ─────────────────
DB_APP ?= db-thrumming-water-5938
WEBAPP_APP ?= webapp-billowing-meadow-8538
# The app's own prod Fly app (o.nopal.build) -- see fruits/fly.toml and
# docs/phase-7-cutover-runbook.md. Not yet consumed by migrate-prod below
# (that target still only runs webapp/scripts/* against webapp's own
# credentials) -- kept here so the naming decision lives in one place,
# ready for whenever a fruits-side equivalent is needed.
FRUITS_APP ?= nopal-fruits
PROXY_PORT ?= 8081

# ── Full-stack dev lifecycle ───────────────────────────────────────────────────

## Run unit tests and deploy webapp, fruits, the GraphLog worker, and db to
## Fly.io. webapp/fruits/worker all build from the REPO ROOT (they're pnpm
## workspace members depending on packages/robustness-core +
## packages/oxmarkdown-core), so `fly deploy` runs from here with explicit
## --config/--dockerfile instead of `cd`-ing into each app's own directory.
deploy:
	pnpm --filter remix run test --run
	pnpm --filter fruits run test --run
	cd db && fly deploy
	fly deploy . --config webapp/fly.toml --dockerfile webapp/Dockerfile
	fly deploy . --config fruits/fly.toml --dockerfile fruits/Dockerfile
	fly deploy . --config packages/worker/fly.toml --dockerfile packages/worker/Dockerfile

## Deploy webapp AND fruits, to their respective staging Fly apps (see
## webapp/fly.staging.toml, fruits/fly.staging.toml). Staging has no
## worker/DB of its own — both share prod's SurrealDB instance, scoped to
## an isolated `staging` database (make clone-staging-db populates it).
deploy-staging:
	pnpm --filter remix run test --run
	pnpm --filter fruits run test --run
	fly deploy . --config webapp/fly.staging.toml --dockerfile webapp/Dockerfile
	fly deploy . --config fruits/fly.staging.toml --dockerfile fruits/Dockerfile

## Deploy the self-hosted Grafana instance (ops/grafana) -- monitoring/
## alerting infra, not part of the product apps, so it's its own target
## rather than folded into `deploy`. Builds from ops/grafana itself (no
## repo-root workspace deps), unlike webapp/fruits/worker above.
deploy-grafana:
	cd ops/grafana && fly deploy

## Start the database, webapp, and fruits together, then seed the database.
## --build keeps the dev image (Dockerfile.dev) in sync whenever it
## changes — a no-op, cache-hit rebuild otherwise.
##
## Also brings up a local Caddy reverse proxy (see Caddyfile) fronting
## webapp/fruits at https://nopal.dev / https://o.nopal.dev instead of bare
## localhost:3000/3001 — requires a one-time `/etc/hosts` entry and cert
## trust, see README.md's "Local development domains" section (or just run
## `make trust-local-certs` for the cert half). Plain localhost still works
## too, untouched, if you'd rather skip that setup.
dev:
	docker compose up -d --wait --build

	@echo ""
	@echo "  ✓ SurrealDB  →  http://localhost:8080"
	@echo "  ✓ Webapp     →  http://localhost:3000  (or https://nopal.dev — see README)"
	@echo "  ✓ Fruits      →  http://localhost:3001  (or https://o.nopal.dev — see README)"
	@echo "  ✓ GraphLog worker running (see 'docker compose logs -f worker')"
	@echo "  ✓ Logs       →  http://localhost:9999"
	@echo ""

## Alias for `make dev`.
start: dev

## One-time setup: trusts the local Caddy reverse proxy's self-signed CA
## (see Caddyfile) in your OS's trust store, so browsers accept
## https://nopal.dev / https://o.nopal.dev without a security warning.
## `make clean`/`make reset` deliberately preserve the `caddy_data`/
## `caddy_config` volumes (see `clean`'s own comment) so this CA survives
## them and you normally only need to run this once. Still safe to re-run
## any time — e.g. if you ever DO wipe those volumes by hand (a bare
## `docker compose down -v`, or `docker volume rm nopal_caddy_data`), a
## fresh CA gets generated and your OS/browser need re-trusting it, which
## surfaces as a browser cert error (e.g. SEC_ERROR_BAD_SIGNATURE in
## Firefox) until you do. macOS only for now — on Linux, import the
## printed .crt path into your distro's ca-certificates store by hand.
trust-local-certs:
	docker compose up -d caddy
	@echo "Waiting for Caddy to generate its local CA root cert..."
	@for i in $$(seq 1 30); do \
		docker compose exec caddy test -f /data/caddy/pki/authorities/local/root.crt && break; \
		sleep 1; \
	done
	docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt /tmp/nopal-caddy-root.crt
	@if [ "$$(uname)" = "Darwin" ]; then \
		echo "Adding Caddy's local root CA to the macOS System keychain (you'll be prompted for your password)..."; \
		sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain /tmp/nopal-caddy-root.crt; \
		echo "✓ Trusted — restart your browser, then visit https://nopal.dev"; \
	else \
		echo "Non-macOS host — import /tmp/nopal-caddy-root.crt into your OS/browser trust store by hand."; \
		echo "  Debian/Ubuntu: sudo cp /tmp/nopal-caddy-root.crt /usr/local/share/ca-certificates/nopal-caddy.crt && sudo update-ca-certificates"; \
	fi

## Seed the running database with default namespaces, databases, and users.
## Depends on migrate so the tables exist before data is inserted.
## Runs seed:data INSIDE the webapp container (not on the host) — the host
## never has webapp's node_modules installed (docker-compose keeps them in
## an isolated named volume), so a host-side `npm run seed:data` fails with
## "command not found" (Error 127) even when Docker itself is fine.
seed: migrate
	cat db/seed.surql | docker compose exec -T db /surreal sql \
		--endpoint http://localhost:8080 \
		--user $(SURREAL_USER) \
		--pass $(SURREAL_PASS) \
		--pretty
	docker compose exec -T --user $(HOST_UID):$(HOST_GID) \
		-e DATABASE_USERNAME=$(SURREAL_USER) -e DATABASE_PASSWORD=$(SURREAL_PASS) \
		--workdir /app/webapp \
		webapp npm run seed:data
	@echo ""
	@echo "  DB users:"
	@echo "    root   user: $$SURREAL_USER        pass: $$SURREAL_PASS"
	@echo "    admin  user: admin            pass: adminpassword  (NS nopal)"
	@echo "    app    user: app              pass: apppassword    (DB nopal/dev)"
	@echo ""

## Run database migrations against the running local database.
migrate:
	sh db/migrate.sh

## Run a data-migration script from webapp/scripts/ against the PROD database,
## tunneled through a temporary `fly proxy` (no public DB access required).
## Credentials are pulled LIVE from the webapp app's own Fly secrets — the
## exact DATABASE_USERNAME/DATABASE_PASSWORD the deployed app itself
## connects with — via `fly ssh console`, so you never need to know or
## paste the prod password by hand:
##   make migrate-prod SCRIPT=demo-project.ts
##   make migrate-prod SCRIPT=mint-cli-token.ts ARGS="someone@example.com"
## Pass SURREAL_USER=/SURREAL_PASS= explicitly to override (e.g. to connect
## as the SurrealDB root user instead of the app's scoped one) — doing so
## skips the live fetch. ARGS is passed through to the script verbatim;
## the proxy is torn down when the script exits. Scripts should be
## idempotent — safe to re-run if anything goes sideways.
##
## Repair/maintenance scripts that mutate prod data have mostly moved to
## the Admin Scripts registry instead (`adminScriptsRegistry.server.ts`,
## run from /maker/scripts) — this target is now mainly for
## whatever's left under webapp/scripts/ (local/dev tooling like
## `pull-daily-logs.ts`, one-off content imports, etc).
## See that registry's own module doc before adding a new one-off script
## here — if it's likely to be RE-RUN regularly against production,
## register it there instead.
migrate-prod:
	@test -n "$(SCRIPT)" || { echo "Usage: make migrate-prod SCRIPT=<file in webapp/scripts/> [ARGS=\"--dry-run\"]"; exit 1; }
	@test -f "webapp/scripts/$(SCRIPT)" || { echo "webapp/scripts/$(SCRIPT) not found"; exit 1; }
	@if [ "$(origin SURREAL_USER)" = "command line" ] || [ "$(origin SURREAL_PASS)" = "command line" ]; then \
		DB_USER="$(SURREAL_USER)"; DB_PASS="$(SURREAL_PASS)"; \
		echo "Using manually-provided credentials (user: $$DB_USER)."; \
	else \
		echo "Fetching live DB credentials from $(WEBAPP_APP) (same ones the deployed app uses)..."; \
		CREDS=$$(fly ssh console -a $(WEBAPP_APP) -C 'printenv DATABASE_USERNAME DATABASE_PASSWORD' 2>/dev/null); \
		DB_USER=$$(echo "$$CREDS" | sed -n '1p' | tr -d '\r'); \
		DB_PASS=$$(echo "$$CREDS" | sed -n '2p' | tr -d '\r'); \
		if [ -z "$$DB_USER" ] || [ -z "$$DB_PASS" ]; then \
			echo "Couldn't fetch DATABASE_USERNAME/DATABASE_PASSWORD from $(WEBAPP_APP) — is 'fly' logged in with ssh access? Pass SURREAL_USER=... SURREAL_PASS=... to override."; \
			exit 1; \
		fi; \
	fi; \
	printf 'Run webapp/scripts/%s %s against PROD (%s) as %s? [y/N] ' "$(SCRIPT)" "$(ARGS)" "$(DB_APP)" "$$DB_USER"; \
	read -r answer; \
	[ "$$answer" = "y" ] || { echo "Aborted."; exit 1; }; \
	echo "Opening tunnel to $(DB_APP) on localhost:$(PROXY_PORT)..."; \
	fly proxy $(PROXY_PORT):8080 -a $(DB_APP) & \
	PROXY_PID=$$!; \
	trap 'kill $$PROXY_PID 2>/dev/null' EXIT INT TERM; \
	for i in $$(seq 1 30); do \
		curl -s -o /dev/null http://localhost:$(PROXY_PORT)/health && break; \
		sleep 1; \
	done; \
	curl -s -o /dev/null http://localhost:$(PROXY_PORT)/health || { echo "Tunnel never became ready — is 'fly' logged in?"; exit 1; }; \
	echo "Tunnel ready — running $(SCRIPT) $(ARGS) against prod..."; \
	cd webapp && DATABASE_URL=http://localhost:$(PROXY_PORT)/rpc \
		DATABASE_USERNAME="$$DB_USER" DATABASE_PASSWORD="$$DB_PASS" \
		npx vite-node scripts/$(SCRIPT) $(ARGS)

## Export prod DB data to a local, timestamped backup file — step 1 of the
## compaction runbook in db/COMPACTION.md (reclaiming disk space wasted by
## SurrealDB's surrealkv value log). Does not touch the remote volume.
##   make compact-db SURREAL_PASS=yourprodpassword
compact-db:
	@test -n "$(SURREAL_PASS)" || { echo "Usage: make compact-db SURREAL_PASS=<prod-pass>"; exit 1; }
	SURREAL_PASS=$(SURREAL_PASS) DB_APP=$(DB_APP) PROXY_PORT=$(PROXY_PORT) sh db/compact.sh

## Refresh the staging DB (NS nopal / DB staging) from a fresh export of
## prod. Safe to run any time — only ever touches the isolated `staging`
## database, never prod (`opuntia`). See db/clone-to-staging.sh.
##   make clone-staging-db SURREAL_PASS=yourprodpassword
clone-staging-db:
	@test -n "$(SURREAL_PASS)" || { echo "Usage: make clone-staging-db SURREAL_PASS=<prod-pass>"; exit 1; }
	SURREAL_PASS=$(SURREAL_PASS) DB_APP=$(DB_APP) PROXY_PORT=8082 sh db/clone-to-staging.sh

## Restart the webapp container -- a SCOPED `make dev`, not a quick
## `docker compose restart`: rebuilds if `Dockerfile.dev`/dependencies
## changed (plain `restart` never rebuilds, silently serving a stale
## image after e.g. a `main` merge that touched either), and `--wait`
## blocks until the healthcheck actually passes instead of returning the
## instant the restart command fires, before the container's own
## `pnpm install && pnpm run dev` has even finished. Robustness over
## speed, on purpose -- a restart that might not have actually worked
## defeats the entire point of running it. Use this when you only want
## webapp reloaded, not fruits/worker too -- see plain `restart` below
## for "everything."
restart-webapp:
	docker compose up -d --wait --build webapp

## Restart the fruits container -- the fruits-only half of `restart`
## below; see `restart-webapp`'s own comment for why this is a scoped
## `make dev` rather than a plain `docker compose restart`.
restart-fruits:
	docker compose up -d --wait --build fruits

## Restart the GraphLog worker container -- the worker-only half of
## `restart` below; see `restart-webapp`'s own comment for why this is a
## scoped `make dev` rather than a plain `docker compose restart`.
## `worker.ts` reads the root `.env` (ANTHROPIC_API_KEY,
## ANTHROPIC_WORKSPACE_ID, DATABASE_*, ...) exactly ONCE, at its own
## process startup -- neither editing that file nor `worker`'s `--watch`
## dev mode (which only follows the JS import graph, never .env) ever
## reloads it. Any .env change needs this, not just package changes, or
## the worker keeps running on a stale value (a rotated API key, a
## newly-added workspace id, etc.) until it's restarted by hand.
restart-worker:
	docker compose up -d --wait --build worker

## Restart webapp, fruits, AND the worker -- the everyday "just restart
## everything" command, including after any .env change (so no container
## is silently still running on a stale secret) or after pulling/merging
## changes that might need a rebuild.
restart: restart-webapp restart-fruits restart-worker

## Reinstall the dev containers' packages from scratch: webapp, fruits
## and the worker are removed, their node_modules volumes deleted, and
## each comes back up running its own `pnpm install` into an empty
## node_modules before its dev server starts. About a minute: the pnpm
## stores (`*_pnpm_store`) are kept, so nothing is downloaded again that
## was already there. The database and everything else are untouched.
##
## Why from scratch, not a plain `pnpm install`: the worker gets
## `robustness-core`/`oxmarkdown-core` as COPIES (`injectWorkspacePackages`,
## pnpm-workspace.yaml), and a plain install that finds node_modules
## already there says "Already up to date" and leaves those copies as
## they were, however old. Nor do they follow the source while the worker
## runs (webapp and fruits link to the source itself, and do). An empty
## node_modules is the one thing that always copies them again. Run it
## after changing or pulling changes to a workspace package the worker
## uses, after a change to any package.json, or when a dev server says a
## package or one of its `exports` is missing.
##
## Only the containers: the host's own node_modules (what `make deploy`'s
## tests run against) is `pnpm install` on the host.
install:
	docker compose rm --stop --force webapp fruits worker
	@PROJECT=$$(docker compose config --format json | grep -o '"name": *"[^"]*"' | head -1 | sed -E 's/.*"([^"]+)"$$/\1/'); \
	for v in $$(docker compose config --volumes | grep '_node_modules$$'); do \
		id=$$(docker volume ls -q --filter "label=com.docker.compose.project=$$PROJECT" --filter "label=com.docker.compose.volume=$$v"); \
		if [ -n "$$id" ]; then docker volume rm $$id; fi; \
	done
	docker compose up -d --wait --build webapp fruits worker

## Stop all containers (data is preserved in named volumes).
down:
	docker compose down

## Alias for `make down`.
stop: down

## Destroy all data and start fresh.
reset: clean dev migrate seed

## Stop all containers and delete all named volumes EXCEPT `caddy_data`/
## `caddy_config` — all app/DB/node_modules data will be lost, but the
## local Caddy reverse proxy's self-signed CA survives, so you don't need
## to re-run `trust-local-certs` (and restart your browser) after every
## `make clean`/`make reset`. Looks up each volume by its
## `com.docker.compose.volume`/`com.docker.compose.project` labels rather
## than hardcoding a `nopal_`-prefixed name, so this still works if the
## repo ever lives in a differently-named directory (Compose derives the
## project name from the directory unless overridden).
clean:
	docker compose down
	@PROJECT=$$(docker compose config --format json | grep -o '"name": *"[^"]*"' | head -1 | sed -E 's/.*"([^"]+)"$$/\1/'); \
	for v in $$(docker compose config --volumes); do \
		case "$$v" in caddy_data|caddy_config) continue ;; esac; \
		id=$$(docker volume ls -q --filter "label=com.docker.compose.project=$$PROJECT" --filter "label=com.docker.compose.volume=$$v"); \
		[ -n "$$id" ] && docker volume rm $$id; \
	done

## Run the nopal CLI (e.g. `make cli ARGS="login"` or `make cli ARGS="whoami"`).
## Prefer `./bin/nopal <args>` directly during day-to-day testing — same thing,
## without the ARGS="..." quoting.
cli:
	./bin/nopal $(ARGS)

# ── nopal CLI releases ────────────────────────────────────────────────────────────────

## Bump the nopal CLI's version and commit it — defaults to a PATCH bump:
##   make update-cli-version         (x.y.z -> x.y.z+1)
##   make update-cli-version MINOR   (x.y.z -> x.y+1.0)
##   make update-cli-version MAJOR   (x.y.z -> x+1.0.0)
## Follow with `make release-cli` to tag, push, and publish the release —
## or just pass PATCH/MINOR/MAJOR to release-cli directly (see below).
update-cli-version:
	@CURRENT=$$(grep -m1 '^version' crates/cli/Cargo.toml | cut -d '"' -f2); \
	MAJOR=$$(echo "$$CURRENT" | cut -d. -f1); \
	MINOR=$$(echo "$$CURRENT" | cut -d. -f2); \
	PATCH=$$(echo "$$CURRENT" | cut -d. -f3); \
	if echo "$(MAKECMDGOALS)" | grep -qw MAJOR; then \
		MAJOR=$$((MAJOR + 1)); MINOR=0; PATCH=0; \
	elif echo "$(MAKECMDGOALS)" | grep -qw MINOR; then \
		MINOR=$$((MINOR + 1)); PATCH=0; \
	else \
		PATCH=$$((PATCH + 1)); \
	fi; \
	NEW="$$MAJOR.$$MINOR.$$PATCH"; \
	perl -i -pe "s/^version = \".*\"/version = \"$$NEW\"/" crates/cli/Cargo.toml; \
	git add crates/cli/Cargo.toml; \
	git commit -m "Bump nopal CLI to v$$NEW"; \
	echo ""; \
	echo "  ✓ Bumped v$$CURRENT -> v$$NEW and committed."; \
	echo "    Next: make release-cli"

## No-op targets so bare-word modifiers (`make update-cli-version MAJOR`,
## `make release-cli PATCH`, etc.) don't error — the real targets read
## $(MAKECMDGOALS) instead of treating these as targets to build.
PATCH MAJOR MINOR:
	@:

## Tag and push a new nopal CLI release, optionally bumping the version
## first (via update-cli-version) in the same step:
##   make release-cli          (release whatever version is currently set)
##   make release-cli PATCH    (bump patch, then release)
##   make release-cli MINOR    (bump minor, then release)
##   make release-cli MAJOR    (bump major, then release)
## Either way this sanity-checks the dist config with `dist plan`, then tags
## (nopal-vX.Y.Z) and pushes, which triggers .github/workflows/release.yml
## to build and publish to GitHub Releases.
release-cli:
	@command -v dist >/dev/null 2>&1 || { echo "'dist' not found — install with: brew install axodotdev/tap/cargo-dist"; exit 1; }
	@if echo "$(MAKECMDGOALS)" | grep -qw MAJOR; then \
		$(MAKE) update-cli-version MAJOR; \
	elif echo "$(MAKECMDGOALS)" | grep -qw MINOR; then \
		$(MAKE) update-cli-version MINOR; \
	elif echo "$(MAKECMDGOALS)" | grep -qw PATCH; then \
		$(MAKE) update-cli-version; \
	fi
	@VERSION=$$(grep -m1 '^version' crates/cli/Cargo.toml | cut -d '"' -f2); \
	TAG="nopal-v$$VERSION"; \
	if git rev-parse "$$TAG" >/dev/null 2>&1; then \
		echo "Tag $$TAG already exists — bump 'version' in crates/cli/Cargo.toml first."; \
		exit 1; \
	fi; \
	echo "Validating dist config for $$TAG..."; \
	dist plan --tag="$$TAG" || exit 1; \
	echo ""; \
	echo "Tagging and pushing $$TAG..."; \
	git tag "$$TAG" && git push origin "$$TAG"; \
	echo ""; \
	echo "  ✓ Pushed $$TAG — GitHub Actions will build and publish the release."; \
	echo "    Watch:   gh run list --workflow=Release --limit 1"; \
	echo "    Release: https://github.com/gwing33/nopal/releases/tag/$$TAG"

## Build and install `nopal-dev` to ~/.cargo/bin -- a second, fully
## independent CLI binary for working against a local/dev server without
## ever touching your real `nopal` login (see the garden's
## `nopal-dev-cli-binary` seed for the full why/how). Deliberately NOT a
## "release" like `release-cli` above -- no version bump, no git tag, no
## push, no GitHub Actions involved. Just a local `cargo install` of the
## one extra `[[bin]]` target in crates/cli/Cargo.toml (itself excluded
## from `release-cli`'s real releases via that file's own `binaries =
## ["nopal"]` allowlist). `--force` makes this safe to re-run any time
## you've changed CLI source and want `nopal-dev` to pick it up.
release-cli-dev:
	cargo install --path crates/cli --bin nopal-dev --force
