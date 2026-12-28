// =============================================================================
// Seed Runner
// Run via: npm run seed:data
// =============================================================================

import { RecordId } from "surrealdb";
import { getDb } from "robustness-core/data/db.server";
import { humansSeed, nopalGuideIds } from "./tables/humans";
import { setOrganizationMemberRole } from "robustness-core/data/organizations.server";
import { provisionNewUserVault } from "robustness-core/data/dailyLog.server";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * The shape of one record as it goes into the seed — no auto-generated fields.
 * `id` is required so seeds are deterministic and idempotent (upsert by key).
 */
export type SeedRecord<T> = Omit<T, "id" | "_id"> & { id: string };

/**
 * A self-contained seed definition for one SurrealDB table.
 *
 * @example
 * const humansSeed: SeedTable<Human> = {
 *   table: "humans",
 *   records: [{ id: "super_1", name: "Ada", email: "ada@example.com", role: "Super" }],
 * };
 */
export type SeedTable<T = Record<string, unknown>> = {
  /** SurrealDB table name, e.g. "humans" */
  table: string;
  /** Rows to upsert. Each `id` becomes `table:id` in SurrealDB. */
  records: SeedRecord<T>[];
};

// ---------------------------------------------------------------------------
// Registry — add new SeedTable imports and list them here
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const seeds: SeedTable<any>[] = [humansSeed];

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

async function runSeed() {
  console.log("🌱 Starting database seed…");

  const db = await getDb();

  try {
    for (const { table, records } of seeds) {
      console.log(`\n  Table: ${table} (${records.length} record(s))`);

      for (const { id, ...data } of records) {
        const thing = new RecordId(table, id);
        // Preserve fields set during development, such as verified email and office hours.
        await db.query("UPSERT $thing MERGE $data", { thing, data });
        console.log(`    ✓  ${table}:${id}`);
      }
    }

    console.log("\n  Seeding Nopal memberships…");
    for (const { id } of humansSeed.records) {
      const role = nopalGuideIds.has(id) ? "Guide" : "Client";
      const member = await setOrganizationMemberRole(id, role);
      if (member?.role !== role) throw new Error(`Could not seed membership for humans:${id}`);
      console.log(`    ✓  humans:${id} → ${role}`);
    }

    // Provision the daily-logs vault folder + sample entry for every seeded human
    console.log("\n  Provisioning vault for seeded humans…");
    for (const human of humansSeed.records) {
      await provisionNewUserVault(human.id);
      console.log(`    ✓  vault provisioned for humans:${human.id}`);
    }

    console.log("\n✅  Seed complete.\n");
  } catch (err) {
    console.error("\n❌  Seed failed:", err);
    process.exit(1);
  } finally {
    await db.close();
  }
}

// Exit explicitly: this runs under `vite-node`, which loads webapp's
// vite.config.js (and so the React Router plugin). That plugin leaves file
// watchers open, which keep the process alive long after "Seed complete"
// -- `make seed` (and `devbox up`) then sat there forever. The DB
// connection is already closed in runSeed's `finally`.
runSeed().then(() => process.exit(0));
