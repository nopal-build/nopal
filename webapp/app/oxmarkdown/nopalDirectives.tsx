/**
 * The Nopal variant of OxMarkdown, as the public site renders it: the ONE
 * directive registry every page here hands to `OxRenderer`.
 *
 * OxMarkdown has two variants and no more (`oxmarkdown-core`'s
 * `variants.ts`): base (no `directives` at all) and nopal (base plus this
 * registry). `fruits/app/oxmarkdown/nopalDirectives.tsx` is the app's copy
 * and holds the full reasoning; the two register the same names
 * (`tests/oxVariants.test.tsx` pins this one to the shared list), so
 * markdown written for the Daily Log, a letter or a project page reads the
 * same on a published website page.
 *
 * A page here never calls `buildWebsiteDirectiveRegistry` directly, and
 * never builds a registry of its own.
 */

import type { DirectiveRegistry } from "./directiveRegistry";
import { buildWebsiteDirectiveRegistry, type WebsiteDailyLogEntry } from "./websiteDirectives";

export interface NopalDirectiveOptions {
  /** `::daily-log{date="..." project="..."}` -- see
   * `buildWebsiteDirectiveRegistry`. */
  dailyLogEntries?: Record<string, WebsiteDailyLogEntry>;
  /** `::include-ox{file="..."}` -- see `buildWebsiteDirectiveRegistry`. */
  includes?: Record<string, string>;
  /** Kept for parity with the app's copy; the public site has no preview
   * switch. */
  forcedScheme?: "light" | "dark";
}

/** `::LoadCellGraph{fileId="..."}` is a known name here and always draws
 * nothing: a run's graph offers its CSV for download, which takes a
 * signed-in reader this site never has. The app's copy draws the real
 * card (`fruits/app/oxmarkdown/loadCellGraphDirective.tsx`); its own
 * unresolved case draws nothing too, so the two agree. */
const UNRESOLVED_LOAD_CELL_GRAPH: DirectiveRegistry = {
  LoadCellGraph: () => null,
};

export function buildNopalDirectiveRegistry(opts: NopalDirectiveOptions = {}): DirectiveRegistry {
  return buildWebsiteDirectiveRegistry({
    dailyLogEntries: opts.dailyLogEntries ?? {},
    includes: opts.includes,
    forcedScheme: opts.forcedScheme,
    extend: UNRESOLVED_LOAD_CELL_GRAPH,
  });
}
