#!/bin/sh
set -e

# =============================================================================
# migrate.sh — SurrealDB tracked migration runner
#
# Scans migrations/ for files matching [0-9]*.surql (sorted by name), checks
# which ones have already been recorded in the `migration` table, and applies
# the pending ones in order. Each successful migration is recorded so it is
# never applied again.
#
# Usage — local (DB container must be running):
#   make migrate
#   Runs on the host; reaches /surreal inside the container via docker compose exec.
#
# Usage — Fly.io:
#   Invoked automatically via [deploy] release_command in fly.toml.
#   The release container (debian:bookworm-slim + surreal binary) has /bin/sh,
#   so /surreal is called directly.
#   Set credentials as Fly secrets:
#     fly secrets set SURREAL_USER=root DB_PASS=yourpassword
#   (The Makefile passes SURREAL_USER/SURREAL_PASS through as SURREAL_PASS/DB_PASS.)
# =============================================================================

NS="nopal"
DB="opuntia"

# ── Paths ──────────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# Strip trailing slash so a root-level script (/migrate.sh → /) gives
# /migrations rather than //migrations.
MIGRATIONS_DIR="${MIGRATIONS_DIR:-${SCRIPT_DIR%/}/migrations}"

# ── .env ───────────────────────────────────────────────────────────────────────
# Load local credentials from db/.env if present.
# On Fly.io credentials come from Fly secrets instead — no .env in the container.
ENV_FILE="${SCRIPT_DIR}/.env"
if [ -f "${ENV_FILE}" ]; then
  . "${ENV_FILE}"
fi

USER="${SURREAL_USER:-root}"
PASS="${SURREAL_PASS:-root}"


# ── Connection & surreal command ───────────────────────────────────────────────
# On Fly.io the release machine has /surreal available and can reach the
# already-running database via Fly's internal load balancer.
# Locally the SurrealDB container has no shell, so the script runs on the host
# and invokes /surreal through docker compose exec.
if [ -n "$FLY_APP_NAME" ]; then
  ENDPOINT="${SURREAL_ENDPOINT:-http://${FLY_APP_NAME}.internal:8080}"
  _run_surreal() {
    /surreal sql \
      --endpoint "${ENDPOINT}" \
      --username "${USER}" \
      --password "${PASS}" \
      "$@"
  }
else
  ENDPOINT="${SURREAL_ENDPOINT:-http://localhost:8080}"
  _run_surreal() {
    docker compose exec -T db /surreal sql \
      --endpoint "${ENDPOINT}" \
      --username "${USER}" \
      --password "${PASS}" \
      "$@"
  }
fi

# ── SQL helpers ────────────────────────────────────────────────────────────────

# Every call asks for JSON (`--json`), stderr folded in (`2>&1`) so a parse
# error is seen too. Without `--json`, SurrealDB 3's shell prints rows as
# SurrealQL (`[{ name: '0000_init' }]`), which the applied-migrations grep
# below never matched -- so EVERY start re-ran EVERY migration, and
# 0014's seed reset `organizations:nopal`, wiping its teams, holidays,
# schedulers and board pointer on every deploy and restart (found
# 2026-12-16). And an error is not `"status":"ERR"` any more, so
# `check_errors` never fired and nobody saw it.

# Root-level SQL (stdin). No namespace / database pre-selected.
# Used during bootstrap where the namespace may not exist yet.
root_sql() { _run_surreal --json --hide-welcome "$@" 2>&1; }

# SQL (stdin) pre-scoped to $NS / $DB.
app_sql() { _run_surreal --namespace "${NS}" --database "${DB}" --json --hide-welcome "$@" 2>&1; }

# Whether `--json` output holds a failed statement. Each statement's
# result is one element of a top-level array: `null`, a list, or an
# object when it worked, and a bare string (the error message) when it
# didn't. A parse error isn't JSON at all and comes in on stderr.
has_failure() {
  printf '%s' "$1" | grep -q -E 'Parse error|There was a problem|^--<' && return 0
  printf '%s\n' "$1" | grep '^\[' | awk '
    { buf = buf $0 "\n" }
    END {
      d = 0; s = 0; e = 0; found = 0
      n = length(buf)
      for (i = 1; i <= n; i++) {
        c = substr(buf, i, 1)
        if (s) { if (e) e = 0; else if (c == "\\") e = 1; else if (c == "\"") s = 0; continue }
        if (c == "\"") { if (d == 1) { found = 1; break } s = 1; continue }
        if (c == "[" || c == "{") d++
        else if (c == "]" || c == "}") d--
      }
      exit found ? 0 : 1
    }'
}

# Exit with an error if any statement failed.
check_errors() {
  _out="$1"
  _label="$2"
  if has_failure "${_out}"; then
    printf '\n✗  %s failed:\n%s\n' "${_label}" "${_out}" >&2
    exit 1
  fi
}

# ── Header ─────────────────────────────────────────────────────────────────────
printf 'SurrealDB migration runner\n'
printf 'endpoint : %s\n' "${ENDPOINT}"
printf 'target   : %s / %s\n\n' "${NS}" "${DB}"

# ── 1. Bootstrap ───────────────────────────────────────────────────────────────
# Idempotently creates the namespace, database, and migration-tracking table.
printf 'Bootstrapping...\n'
bootstrap_out=$(root_sql << EOF
DEFINE NAMESPACE IF NOT EXISTS ${NS};
USE NS ${NS}; DEFINE DATABASE IF NOT EXISTS ${DB};
USE NS ${NS} DB ${DB}; DEFINE TABLE IF NOT EXISTS migration SCHEMAFULL;
USE NS ${NS} DB ${DB}; DEFINE FIELD IF NOT EXISTS name   ON migration TYPE string;
USE NS ${NS} DB ${DB}; DEFINE FIELD IF NOT EXISTS run_at ON migration TYPE datetime VALUE time::now() READONLY;
USE NS ${NS} DB ${DB}; DEFINE INDEX IF NOT EXISTS migration_name_unique ON migration FIELDS name UNIQUE;
EOF
)
check_errors "${bootstrap_out}" "bootstrap"

# ── 2. Already-applied migrations ─────────────────────────────────────────────
applied_out=$(printf 'SELECT name FROM migration ORDER BY name ASC;' | app_sql)
check_errors "${applied_out}" "reading applied migrations"
applied=$(printf '%s' "${applied_out}" \
  | grep -o '"name":"[^"]*"' \
  | sed 's/"name":"//g; s/"//g')

# Never re-run everything because the list couldn't be read: if the table
# has rows and none were understood, stop (this is what went wrong before).
count_out=$(printf 'SELECT count() AS n FROM migration GROUP ALL;' | app_sql)
recorded=$(printf '%s' "${count_out}" | grep -o '"n":[0-9]*' | sed 's/"n"://' | head -1)
if [ -n "${recorded}" ] && [ "${recorded}" -gt 0 ] && [ -z "${applied}" ]; then
  printf '\n✗  %s migrations are recorded but none could be read back; refusing to re-run them.\n%s\n' "${recorded}" "${applied_out}" >&2
  exit 1
fi

# ── 3. Apply pending migrations ────────────────────────────────────────────────
applied_count=0
skipped_count=0

for filepath in "${MIGRATIONS_DIR}"/[0-9]*.surql; do
  # If the glob matched nothing, $filepath is still the literal pattern string.
  [ -f "${filepath}" ] || { printf 'No migration files found in %s\n' "${MIGRATIONS_DIR}"; break; }

  name=$(basename "${filepath}" .surql)

  if printf '%s\n' "${applied}" | grep -qxF "${name}"; then
    printf '  ↷  %s\n' "${name}"
    skipped_count=$((skipped_count + 1))
    continue
  fi

  printf '  →  %s\n' "${name}"

  migration_out=$(cat "${filepath}" | app_sql)
  check_errors "${migration_out}" "${name}"

  record_out=$(printf 'CREATE migration SET name = "%s", run_at = time::now();' "${name}" | app_sql)
  check_errors "${record_out}" "recording ${name}"

  applied_count=$((applied_count + 1))
done

printf '\n✓  %d applied, %d skipped.\n' "${applied_count}" "${skipped_count}"
