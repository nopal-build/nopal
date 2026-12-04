/**
 * The two — and only two — variants of OxMarkdown's directive vocabulary.
 *
 * - **base**: what `OxRenderer`/`OxEditor` draw on their own, with no
 *   `directives` registry passed in. The portable core of the syntax.
 * - **nopal**: base plus Nopal's one shared registry
 *   (`oxmarkdown/nopalDirectives.tsx`, `buildNopalDirectiveRegistry`, in
 *   both `fruits` and `webapp`). Every surface inside Nopal — a website
 *   page, the Daily Log, a Card, a letter, the Vault, a project page —
 *   renders this one, so a directive that works in one place is known in
 *   every other.
 *
 * There is deliberately no third, per-surface vocabulary. A surface can
 * differ in what DATA it can resolve (`::daily-log{...}` needs the entry
 * loaded server-side; `::LoadCellGraph{...}` needs a signed-in reader),
 * and an unresolved directive draws nothing — but the NAMES are the same
 * everywhere. A new directive is added to one of the two lists below and
 * to the matching renderer; never to one surface's own private registry.
 *
 * Framework-agnostic (no React import), so the renderers, the `lint`
 * command (`oxmarkdown-cli`) and the tests that pin the registries and the
 * `nopal skills show oxmarkdown` reference to these lists can all read it.
 */

export type OxVariant = "base" | "nopal";

export const OX_VARIANTS: readonly OxVariant[] = ["base", "nopal"];

/** Built into `OxRenderer.tsx`'s `renderDirective` — drawn with no registry
 * at all. `col` only means something inside a `:::grid`. */
export const BASE_DIRECTIVE_NAMES = [
  "file",
  "card",
  "ref",
  "toggle",
  "grid",
  "col",
  "gallery",
  "video",
  "swatch",
  "palette",
] as const;

/** What `buildNopalDirectiveRegistry` registers on top of the base. Names
 * are case-sensitive: `LoadCellGraph` is spelled exactly so. */
export const NOPAL_REGISTRY_DIRECTIVE_NAMES = [
  "section",
  "section-title",
  "box",
  "flex",
  "button",
  "badge",
  "stamp",
  "icon",
  "svg",
  "waypoint",
  "line",
  "path",
  "line-word",
  "trail",
  "daily-log",
  "include-ox",
  "LoadCellGraph",
] as const;

export const NOPAL_DIRECTIVE_NAMES = [...BASE_DIRECTIVE_NAMES, ...NOPAL_REGISTRY_DIRECTIVE_NAMES] as const;

export function directiveNamesForVariant(variant: OxVariant): readonly string[] {
  return variant === "base" ? BASE_DIRECTIVE_NAMES : NOPAL_DIRECTIVE_NAMES;
}

export function isOxVariant(value: string | undefined): value is OxVariant {
  return value === "base" || value === "nopal";
}
