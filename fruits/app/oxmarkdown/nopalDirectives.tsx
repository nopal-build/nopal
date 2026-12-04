/**
 * The Nopal variant of OxMarkdown: the ONE directive registry every Nopal
 * surface in this app hands to `OxRenderer`/`OxEditor`.
 *
 * OxMarkdown has two variants and no more (`oxmarkdown-core`'s
 * `variants.ts`):
 *
 * - base: `OxRenderer`/`OxEditor` with no `directives` at all. Only the
 *   OxMarkdown guide page (`routes/maker_.stamps_.oxmarkdown.tsx`), which
 *   shows the bare mechanism, renders it.
 * - nopal: base plus this registry. The Daily Log, a Card, a letter, a
 *   website page and its preview, the Vault, a project page and the public
 *   pages all render this, so a directive written in one is known in every
 *   other (2026-12-03: "within the nopal sphere they should all be the
 *   same").
 *
 * So a surface never builds a registry of its own, and never calls
 * `buildWebsiteDirectiveRegistry`/`buildLoadCellGraphDirectiveRegistry`
 * directly -- those are the two parts this is made of
 * (`tests/oxVariants.test.tsx` pins both). What a surface may differ in is
 * DATA: each option below is something only some pages can load, and a
 * directive whose data is absent draws nothing rather than an "unknown"
 * marker.
 *
 * `webapp/app/oxmarkdown/nopalDirectives.tsx` is the public site's copy:
 * the same names, with `LoadCellGraph` always empty (no signed-in reader
 * there to download a run's CSV).
 */

import type { ResolvedLoadCellGraph } from "oxmarkdown-core";
import type { DirectiveRegistry } from "./directiveRegistry";
import type { LoadCellDownloadUrlFn } from "../components/LoadCellGraphCard";
import { buildLoadCellGraphDirectiveRegistry } from "./loadCellGraphDirective";
import { buildWebsiteDirectiveRegistry, type WebsiteDailyLogEntry } from "./websiteDirectives";

export interface NopalDirectiveOptions {
  /** `::daily-log{date="..." project="..."}` -- see
   * `buildWebsiteDirectiveRegistry`. Loaded server-side for a published
   * website page; absent everywhere else today. */
  dailyLogEntries?: Record<string, WebsiteDailyLogEntry>;
  /** `::include-ox{file="..."}` -- see `buildWebsiteDirectiveRegistry`. */
  includes?: Record<string, string>;
  /** A preview's own light/dark switch -- see
   * `buildWebsiteDirectiveRegistry`. */
  forcedScheme?: "light" | "dark";
  /** `::LoadCellGraph{fileId="..."}`, keyed by `fileId` -- see
   * `loadCellGraphDirective.tsx`. */
  loadCellGraphs?: Record<string, ResolvedLoadCellGraph>;
  /** See `buildLoadCellGraphDirectiveRegistry`'s `downloadUrl`: omitted,
   * the signed-in vault route; `null`, no download buttons. */
  loadCellDownloadUrl?: LoadCellDownloadUrlFn | null;
}

export function buildNopalDirectiveRegistry(opts: NopalDirectiveOptions = {}): DirectiveRegistry {
  return buildWebsiteDirectiveRegistry({
    dailyLogEntries: opts.dailyLogEntries ?? {},
    includes: opts.includes,
    forcedScheme: opts.forcedScheme,
    extend: buildLoadCellGraphDirectiveRegistry(
      opts.loadCellGraphs ?? {},
      opts.loadCellDownloadUrl === undefined ? undefined : { downloadUrl: opts.loadCellDownloadUrl },
    ),
  });
}

/** The registry for a surface with nothing to resolve. One shared object,
 * so an `OxEditor` that takes it sees the same `directives` on every
 * render. */
export const NOPAL_DIRECTIVES: DirectiveRegistry = buildNopalDirectiveRegistry();
