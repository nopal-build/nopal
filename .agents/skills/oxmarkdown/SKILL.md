---
name: oxmarkdown
description: Vision, syntax, and design-language spec for OxMarkdown (OxRenderer + OxEditor), nopal's markdown editor/renderer. Use when discussing or building the nopal editor/renderer, its markdown conventions (generic directives, @ mentions, slash commands), or its visual design (dot grid, typography, mobile UX).
---

# OxMarkdown

**Status: fully built and rolled out — `MdxEditor`/`MdxRenderer` are
retired and deleted.** This skill is a living design doc — read AND update
it as thinking evolves. Keep entries here terse: a fact + a file pointer +
the one-line "why," not a forensic replay of how a bug was found.

The old `mdx-editor` skill (describing the now-deleted `MdxRenderer`/
`MdxEditorView`/`MdxEditorClient`/`MdxEditorWorkable`/`MdxEditorEditable`/
`mdxeditor.css` system) has been deleted along with the code it described —
references to it below are historical context for why OxMarkdown exists,
not a pointer to a real skill anymore.

The umbrella name is **OxMarkdown**: **OxRenderer** is the fully static,
non-interactive renderer (replaces `MdxRenderer` for public/SSR pages).
**OxEditor** is the one interactive component, taking a `mode` prop
(`"interacting"` / `"editing"`) instead of MdxEditor's three separate
components — because Editing is a strict superset of Interacting, there's
no reason for them to be different components.

## Two variants, and only two (2026-12-03)

The directive vocabulary comes in exactly two variants. The names live
in one place, `oxmarkdown-core/src/variants.ts`:

- **base** — what `OxRenderer`/`OxEditor` draw with no `directives`
  registry: `file`, `card`, `ref`, `toggle`, `grid`/`col`, `gallery`,
  `video`, `swatch`, `palette`. Only the guide page that shows the bare
  mechanism (`maker_.stamps_.oxmarkdown.tsx`) renders it.
- **nopal** — base plus one registry, `buildNopalDirectiveRegistry`
  (`oxmarkdown/nopalDirectives.tsx`, a copy in `fruits` and in `webapp`):
  the directives that began on the website (`websiteDirectives.tsx`) and
  `LoadCellGraph`. **Every Nopal surface passes it**: the Daily Log
  (today and past days), Cards, letters, website pages and their
  previews, every Vault markdown view, project pages, public pages.

Why: the website, the Daily Log and project pages had each grown their
own registry (or none), so a directive worked in one place and drew
"Unknown block" in the next.

Rules that keep it at two:

- A surface never builds its own registry, and never calls
  `buildWebsiteDirectiveRegistry`/`buildLoadCellGraphDirectiveRegistry`
  itself; those are parts of the Nopal registry. With nothing to resolve,
  pass the shared `NOPAL_DIRECTIVES` object (stable identity, safe for
  `OxEditor`).
- Surfaces differ in **data**, never in names. `dailyLogEntries`,
  `includes`, `loadCellGraphs`, `resolveGalleryFolder`, `resolveCard` are
  what a surface can load; a directive without its data draws nothing.
  `webapp` registers `LoadCellGraph` as always-empty for this reason.
- A new directive goes into `variants.ts` and the matching renderer, and
  gets an entry in `NOPAL_SYNTAX.md`. `tests/oxVariants.test.tsx` (both
  apps) fails if the registry, the name lists and that reference drift,
  or if a surface reaches for a part instead of the whole.
- A nested renderer (a Card, a caption, `::include-ox`, `::daily-log`)
  inherits the registry of the document around it.

**`NOPAL_SYNTAX.md` (beside this file) is the writing reference for the
Nopal variant** — every directive and its attributes, for someone
writing markdown rather than building the renderer. It is what `nopal
skills show oxmarkdown` prints (`crates/cli/src/skills.rs`); this file is
the design doc and is not shipped in the CLI. `oxmarkdown-cli`'s `lint`
checks names against the Nopal variant by default (`--variant=base` for
the other).

Known gaps, none of them a third vocabulary: swatch colors resolve only
in the static renderer (not Interacting/Editing); the `/` menu's "Note"
command still inserts `::note`, which is in neither variant.

## Why replace MdxEditor

Not because it's broken — its core parser has real structural limits:
`nopalEditorState.ts` splits documents into `\n\n`-delimited paragraphs, each
rendered by an independent `<ReactMarkdown>` call (no single AST for the
whole document, so a container block can't wrap multiple paragraphs with
blank lines inside), and everything non-standard (`[[wiki-links]]`,
`![[embeds]]`, CSV chips, directives) is bolted on via regex
string-preprocessing, not real AST nodes.

OxMarkdown starts from a real block-level document model (mdast, via
`mdast-util-from-markdown`/micromark) so directives, mentions, and future
block kinds are first-class nodes, not regex placeholders.

## Modes: Interacting and Editing

Two modes, replacing MdxEditor's three-tier View/Workable/Editable split.
Editing is Interacting plus free-form typing:

- **Interacting** — select interactables and trigger their built-in
  actions (e.g. checking a checkbox rewrites `[ ]` → `[x]`), but no
  free-form typing/deleting of plain prose.
- **Editing** — everything Interacting allows, plus typing/deleting
  anywhere and inserting new interactables via slash commands.

"Workable" doesn't survive as its own mode — it was always Interacting with
one interactable kind (tasks) enabled. Generalized: **which interactables
are enabled is a per-interactable, permission-driven decision, not a mode
switch.** A logged-out viewer might get zero enabled interactables; a
collaborator might get checkboxes and mentions but not directive popovers;
the owner gets everything — same rendered document throughout.

## Interactables

An **interactable** is any rendered unit that isn't plain flowing text — a
discrete, selectable element with its own behavior: `@`-mentions, directives
(`::name{...}`, `:::name{...}`, `:name{...}`), and task checkboxes
(`[ ]`/`[x]`). (A csv-key chip is a kind of text-directive, not a separate
category.)

**Selection model** — every interactable selects the same way: arrow-key
navigation onto it, or a first Backspace approaching it from the right,
always selects only — never acts and never places a bare caret inside it.
Clicking/tapping always selects, and for some kinds also fires the default
action in the same motion.

**Acting on a selected interactable** (depends on kind and mode):
- Task checkbox — click/tap selects AND toggles in one motion; once
  selected by any method, Space or Tab also toggles it.
- `@mention` — click/tap selects and shows a tooltip with the resolved
  path/target.
- Directive — click/tap selects and shows a tooltip or a popover for
  editing its attributes (e.g. a `::gallery{...}` popover for
  `folder`/`title`/`size` without hand-editing the directive text).
- **Backspace or Delete again, once selected** (Editing mode only) — fully
  removes the interactable. Both keys behave identically; recovery relies
  on ordinary undo. (An earlier design had Backspace *revert to raw text*
  instead; reversed — the export-escaping machinery it needed wasn't worth
  it when retyping via `/` is easy.)

**Range selection is different**: a Shift+arrow or click-drag selection
treats any interactable it contains as a single atomic "character" — deleted
outright, no tooltip/popover/revert step. The select-then-act model only
applies when an interactable is the exact, sole selection target.

## What carries over from MdxEditor unchanged

- **Markdown is the only saved format.** Everything rich is an
  interpretation of markdown at render time, never a divergent internal
  format. Anything OxMarkdown adds must degrade to plain, readable markdown
  elsewhere (Obsidian, GitHub, a bare text editor).
- **Dynamic content references** — linking to typed content (a CSV
  key/value pair, a vault file, a folder of images) and rendering it richly
  inline. Directives are the general mechanism for this; csv-key chips are
  the first concrete case.

## Generic directives (shipped on OxRenderer)

Inspired by `remark-directive`/the CommonMark directives proposal:

```
:name{attrs}        text directive       — inline,  e.g. :csv-key{key="location"}
::name{attrs}       leaf directive       — block, own line, no children
:::name{attrs}      container directive — wraps nested markdown
content
:::
```

- Directives are real mdast nodes via `mdast-util-directive`/
  `micromark-extension-directive`, so container directives work with
  arbitrary nested content.
- The old legacy path (`webapp/app/util/nopalDirectives.ts`'s
  `preprocessDirectives`/`extractLeafDirectives`, wired into `MdxRenderer`
  and `project.server.ts`'s old `resolveProjectManifest`) is deleted along
  with `MdxEditor` — a hand-rolled regex preprocessor that didn't support
  container directives spanning blank lines. `nopalDirectives.ts` itself
  survives, trimmed to just the leaf-directive matcher
  `fileReferences.server.ts` uses for rename propagation (unrelated to
  rendering).
- `csv-key` (the old `[key]` bracket syntax) is fully retired in favor of
  `:csv-key{key="..."}` — the template for how new conventions replace old
  ones: build the primitive, prove it in one real feature, then delete the
  old path.

## `@` mentions (replaces `[[wiki-links]]`) — shipped

`@` replaces `[[double-bracket]]` wiki-links: one tap vs. two on mobile,
reads naturally as "at," and is muscle memory from Zed/Slack/Notion/GitHub.

- **Saved as an ordinary markdown link**, not a directive: selecting a
  result inserts `[@Name](path)` — real `[text](url)` CommonMark, so no new
  parsing/rendering is needed (`link` mdast nodes already round-trip
  through `editingTransforms.ts` and render via `OxRenderer`'s existing
  `case "link"`). A mention is just a link — a caret inside it is ordinary.
- **Path is human-readable, not an opaque ID**, scoped to a human's vault
  tree: `/humanId:root/.../Name` — the colon separates human id from folder
  path, needed because folders/files can be shared between humans.
- **`@` never appears bare in saved markdown** — it's purely the trigger
  character; the resulting `[...]` brackets make the label unambiguous.
- **Search is a plain function `OxEditor` is handed**: `mentionSearch`,
  `(query: string) => MentionItem[] | Promise<MentionItem[]>`
  (`oxmarkdown/mention.ts`) — the editor has no concept of "vault" or
  "human," it just calls this and shows what comes back. "Create a page
  when nothing matches" isn't a mention-plugin feature either: an
  implementation can include a synthetic "create" result and act on it
  once selected. See `fruits/maker/stamps/oxmarkdown` (`#mentions`) for a
  working mock.
- Built on `@lexical/react`'s `LexicalTypeaheadMenuPlugin` +
  `useBasicTypeaheadTriggerMatch("@", { minLength: 0 })` — already
  implements "`@` at the start of a word" (`user@example.com` doesn't
  trigger it).
- **Deliberately deferred**: a real Vault-backed `mentionSearch` (currently
  an in-memory mock) and "embed" (`![[...]]`'s old job — see the
  directive-based plan in "Key resolved decisions").

## `/` slash commands

Typing `/` opens a menu (headings, list types, directive blocks, etc.) for
*inserting* things. **`/` never appears in saved markdown** — it's purely
UI sugar over the real syntax (directives, mentions), most valuable on
mobile where remembering `::name{attrs}` by hand isn't reasonable.

## Design principle

Ease of typing/input is a first-class constraint, on par with correctness —
Obsidian and Zed are the reference points (fast fuzzy-find, low-punctuation
syntax, keyboard-first but not keyboard-only). Weigh every syntax decision
against "how does this feel to type on a phone, one-handed, in a hurry,"
not just "is this a clean file format." Lean on established conventions
(front matter, directives, `@`-mentions) over new punctuation unless
ease-of-input clearly demands otherwise.

## Design language

The dot-grid visual identity (`webapp/app/styles/oxmarkdown.css`,
`.ox-content`) — confirmed working in light and dark mode (see
`dark-mode-review` skill to re-verify after changes):

- **41×41px dot grid background** behind all content, on a NESTED
  `.ox-dot-grid` child `<div>` inside `.ox-content`
  (`OxEditor.tsx`/`OxRenderer.tsx` both render
  `<div class="ox-content ..."><div class="ox-dot-grid">...`), not on
  `.ox-content` itself. Any modifier suppressing the dots for one surface
  (e.g. `.ox-file-caption-editor`) must target
  `.ox-content.<modifier> > .ox-dot-grid`, not just `.ox-content.<modifier>`
  — `background-image` isn't inherited, so overriding it on the outer
  element alone is a silent no-op.
- **Vertical rhythm locked to the grid.** Every block element's
  `line-height` is exactly `41px` (`var(--ox-grid)`, one cell) — this must
  hold even for INLINE decorated elements: `.ox-content code`'s own
  vertical padding was found inflating whichever wrapped line it sat on by
  2px despite a correct computed `line-height`, fixed with an explicit
  `line-height: 1` on the inline element (padding on a padded inline
  element can still grow its line's rendered height even when line-height
  looks right). `.ox-code-block code` (a block's nested element) needs its
  own `line-height: inherit` right back, same specificity/later in cascade,
  so it isn't caught by that same fix.
- **Gutter markers** — `#`/`##`/`###`/`>` render as absolutely positioned,
  low-opacity monospace pseudo-elements to the left of headings/
  blockquotes (`left: -38px`), echoing the raw markdown next to its
  rendered form. `.ox-content`'s `padding` reserves a full `--ox-grid`
  (41px) on BOTH the left and right — the right side lets a `::file{...}`
  directive's remove button stick out past the row's own right edge the
  same way markers stick out past the left, without `overflow-x: hidden`
  clipping it. A caller needing neither band (a `::file{...}` caption)
  opts out of both via `.ox-no-gutter`.
- **Color tokens** (`webapp/app/styles/root.css`): `--purple` (primary
  text), `--purple-light` (accents/headings), `--moon` (light-mode dot
  color), `--text-subtle`; full dark-mode counterparts via
  `prefers-color-scheme`, no in-app toggle.
- **Three separate color tokens in `.ox-tokens` (`oxmarkdown.css`)** for
  headings/decorative accents/links — `--ox-color-heading` (h1, and
  h2/h3/h4 via `--ox-color-accent`), `--ox-color-accent` (h2/h3/h4,
  blockquote border, checkbox border, bullets, table headers, popover
  title), and `--ox-color-link` (`<a>`, "add file," a Card's "open
  project" link). Genuinely independent even though light mode shares
  values today, so dark mode can diverge per-token (`--ox-color-heading`/
  `--ox-color-accent` → `--moon`, `--ox-color-link` → plain `white`, so a
  link never blends into heading text). **Convention**: give a token a
  different dark-mode value by swapping to a DIFFERENT named token at the
  point of use, never by relying on a CSS custom-property fallback on a
  variable nopal already defines unconditionally (`var(--purple-light,
  #a78bfa)`-style fallbacks are dead code there and shipped as a real,
  invisible bug once already).
- **Editing mode specifically must act like a code editor**: one line in
  the markdown = one row in the editor, every row the same height off the
  41px grid — no margins standing in for blank lines that should just be
  real rows. (The static `OxRenderer` now follows this SAME "no implied
  margin" principle too, just expressed differently — see "Between
  blocks," below, for the current, REVERSED policy. Don't trust an older
  memory of "the static renderer keeps ordinary document-style margin
  rhythm instead" — that used to be true and was a deliberate decision at
  the time, but it was reversed for good, explicit reasons; see below.)
- **Every space in the saved markdown is preserved on screen, exactly,
  on ALL THREE surfaces (static, Interacting, Editing) — both WITHIN a
  line (multiple spaces) and BETWEEN blocks (blank-line rhythm).** Two
  genuinely separate rules, easy to conflate (a real, confirmed mix-up
  the first time this was investigated — the WITHIN-a-line fix below was
  shipped first, on its own, and did nothing for the actual reported
  screenshot, because the real bug was the BETWEEN-blocks one):
  - **Within a line**: `.ox-content { white-space: break-spaces }` (not
    the browser default, `normal`, which collapses a run of ASCII spaces
    to one). Deliberately `break-spaces`, not `pre-wrap`: the one
    `white-space` value that both preserves a run of spaces faithfully
    AND still lets that run wrap at the container edge instead of
    overflowing; `pre` (block code's own browser default, unaffected by
    this rule) additionally never wraps at all, correct for code but
    wrong for prose. Safe alongside `OxRenderer.tsx`'s
    `renderTextWithBreaks` (embedded `\n` → real `<br />`, see item 17 in
    Build status below): that function's own `.split("\n")` already
    removes every literal `\n` from the strings it hands to React, so
    there's never a raw newline character left in a DOM text node for
    this rule to also start rendering as a second, doubled break.
    Doesn't touch `.ox-code-block`/`.ox-content
    code.ox-code-block-editing` — a `<pre>` element's own UA-stylesheet
    default (`white-space: pre`) is an explicit rule on that element,
    which wins outright over an INHERITED value from an ancestor
    regardless of the ancestor's specificity, so those two keep their
    own (stricter, no-wrap) whitespace handling unchanged.
  - **Between blocks — REVERSED POLICY, read this in full before ever
    reaching for a default/baseline `margin-top` rule here again.** For a
    long stretch, the static/Interacting renderer gave every block ONE
    implied grid unit of margin for the ordinary "exactly one blank line
    apart" case — a bare CSS rule (`.ox-dot-grid > *:not(:first-child) {
    margin-top: var(--ox-grid) }`, repeated once per container
    `renderBlockNodes` ever renders a run of blocks into: the top-level
    document, a blockquote's body, a list item's own body, a toggle's
    body, a grid cell, `:::section{...}`'s own body, ...), reasoned about
    at the time as necessary to match Editing mode's own "blank lines are
    real, always-visible rows." `.ox-blank-line-spacer` only ever added
    MORE on top of that baseline for blank lines beyond the first, and a
    `.ox-no-gap-before` class (attached via `cloneElement`, since block
    nodes don't share one common wrapper) clawed the baseline back to
    zero for the one case it could detect (a list/heading/blockquote
    interrupting a paragraph with NO blank line at all, legal per
    CommonMark's own interrupt rules).

    **That whole three-part system is GONE now, deliberately reversed** —
    it kept silently reappearing (added, "lost," re-added, found missing
    on some new container type, re-added again — this happened enough
    times that a real product owner explicitly asked "how do we make sure
    we stop adding this margin") precisely because a class-based default
    plus an exception-class override is easy to reintroduce piecemeal on
    a new container without anyone noticing the DEFAULT itself is the
    actual problem. The design goal was reframed: **a published page's
    spacing must come ENTIRELY from the file's own actual content** — its
    real blank-line count, or an explicit knob like
    `:::section{margin="N"}` (`website.css`) — never an invisible
    per-transition rhythm a page author never asked for. OxMarkdown
    should function more like a plain-text editor and less like a
    document renderer that imposes its own typographic decisions.

    `renderBlockNodes` (`OxRenderer.tsx`) now computes the ENTIRE gap
    itself, directly and LITERALLY from `countBlankLines` (`oxmarkdown-
    core`, the RAW blank-line count — no reduction), and expresses it
    ONLY as `.ox-blank-line-spacer` elements — one per literal blank line
    in the source, full stop. No CSS margin rule of any kind is needed on
    ANY block-list container anymore, and no `cloneElement`/class-
    injection mechanism either (`ox-no-gap-before` no longer exists — the
    zero-blank-line CommonMark-interrupt case just naturally gets zero
    spacers). **The concrete effect**: zero blank lines still means zero
    gap, but a single blank line between two ordinary paragraphs/headings
    (the overwhelmingly common case in normal prose) now DOES get exactly
    one `--ox-grid` unit — it's a real line in the file, so it earns real
    space, no different from any other blank line. Two blank lines gives
    two units; three gives three; and so on, with NO "first one is free"
    discount. **A first attempt at this fix used `countExtraBlankLines`
    (`max(0, blankLines - 1)`) instead — WRONG, confirmed via a real
    screenshot comparison against the actual source file**: it made the
    ordinary single-blank-line case render with ZERO gap too, which
    LOOKED like it satisfied "no invisible default" but actually violated
    the real goal even more directly — a page author's own real, literal
    blank line was being silently erased instead of rendering as nothing
    BUT what's actually there. The correct rule is the simplest possible
    one: `.ox-blank-line-spacer` count == literal blank-line count,
    always, with no reduction of any kind.

    **This also means Editing mode and the static renderer now agree
    EXACTLY**, for the first time, on how many grid units a given
    blank-line count is worth — both ultimately read `countBlankLines`
    directly (`editingTransforms.ts`'s `convertBlockList` for Editing
    mode, unchanged; `renderBlockNodes` above for static/Interacting) — so
    the earlier-flagged "deliberate divergence between the two" this
    bullet used to document doesn't exist anymore either; that was a
    symptom of the `countExtraBlankLines` mistake above, not a real,
    separate design tradeoff worth keeping.
  - **NOTE (merge of `main`, 2026-10-01):** `main` had independently found
    and fixed the same missing-baseline-margin bug this REVERSED POLICY
    bullet above describes abandoning — reintroducing
    `.ox-dot-grid > *:not(:first-child) { margin-top: var(--ox-grid) }` +
    `ox-no-gap-before`, plus a further "headings and lists keep one fixed
    rhythm regardless of the source's blank lines" rule layered on top of
    it (Austin, 2026-09-28). None of that was kept here — it's the exact
    three-part system the REVERSED POLICY bullet above deliberately tore
    out, and `OxRenderer.tsx` no longer applies `ox-no-gap-before` at all,
    so keeping main's CSS verbatim would have silently reintroduced the
    over-eager baseline gap for every non-heading, non-list block while
    leaving the CommonMark-interrupt case with no way back to zero. If the
    headings/lists fixed-rhythm behavior is still wanted, it needs
    re-expressing in terms of the literal `.ox-blank-line-spacer` model
    above instead (e.g. collapsing/forcing specific spacer counts around a
    heading or list) — see the matching NOTE in both `oxmarkdown.css`
    copies. **Resolved for headings (2026-10-20), exactly that way:**
    - **Reading surfaces, REVERSED (2026-10-25):** the original rule here
      (`blankLineUnits`, `oxmarkdown-core`, read `countBlankLines` but
      raised to at least 1 when the NEXT block was a heading) is RETIRED
      outright, not just refined. Real report against a live page: an
      eyebrow heading directly above a title heading (`### Good Building`
      then `# The Terrain`, no blank line typed between them) still got a
      forced spacer, even after a same-day attempt had already carved out
      "unless the thing above is ANOTHER heading" to fix exactly that
      case. The follow-up made the real intent explicit and stricter than
      either version: every reading surface defers to the file's own
      blank lines, full stop, with NO exceptions for ANY block type,
      headings included — "if there's no newline in the markdown, there
      shouldn't be one in the render." `blankLineUnits` no longer exists;
      both `OxRenderer` copies' `renderBlockNodes` now call
      `countBlankLines` directly for every sibling pair (headings
      included), exactly the same function Editing mode's own import
      already used — so the two surfaces still agree exactly, just
      without the old heading carve-out.
    - **Editing mode** stays literal (`countBlankLines`): a forced line
      there would be a row not in the file. (Unaffected by the reversal
      above — it was always literal.)
    - **Saving adds no lines**: `blankLineJoin` returns 0 for a heading
      directly against a real block (the default join used to save
      `## H\nbody` as `## H\n\nbody`, which then reloaded as a phantom row).
      Interacting-mode `commit()` serializes with `sourceBlankLineJoin`,
      which reuses the source's own count, so a checkbox click no longer
      reformats the file.
    - **Model-written pages**: GraphLog's Efforts `update_section` runs the
      model's content through `normalizeHeadingSpacing` (one line above a
      heading, none under, ends trimmed), and `joinReadmeSections` puts a
      blank line before each `## ` it writes.
    - Lists keep no fixed rhythm; nobody has asked for one since.
    - Tests: `fruits/app/tests/headingSpacing.test.tsx`,
      `webapp/app/tests/headingSpacing.test.tsx`.
  - **`ox-plain` (2026-09-28): pages the skills write render on plain
    paper.** No dot grid and no heading/blockquote gutter glyphs; list
    markers stay. `ProjectView` (the Efforts page) passes it; a daily log,
    a Card and the Logbook don't, and keep the dot grid. Same modifier
    pattern as `ox-no-gutter`, in both `oxmarkdown.css` copies.
  - **Nested (2nd-order+) list indentation was ALSO only ever applied
    editor-only** (`.ox-editing-surface li > ul`/`ol`) — the static/
    Interacting renderer relied solely on a bullet-glyph change (`—` vs
    `–`) to signal nesting, with zero visual indent, a DELIBERATE decision
    at the time ("ordinary passive prose, no code-editor expectation to
    match"). REVERSED after a real screenshot (a public page,
    `public.file.$fileId.tsx`) showed a 2-space-indented sub-item reading
    as flat, un-nested prose — the glyph change alone wasn't enough signal
    on its own to a reader. Broadened to a plain `.ox-content li > ul,
    .ox-content li > ol { margin-left: var(--ox-grid) }` (oxmarkdown.css)
    instead of the `.ox-editing-surface`-scoped version, since every
    surface's root already carries `.ox-content` — now indents identically
    on all three surfaces (static, Interacting, Editing).
- **TODO — typewriter font.** Explore a monospace body font for precise
  gutter/column alignment. Needs a real visual pass before committing.
- **Every block element in `.ox-content` must explicitly zero its own
  `margin`** (`p`, `:is(ul, ol)`, `table`, `.ox-code-block` all already did)
  — REAL BUG found and fixed: `:is(h1, h2, h3, h4, h5, h6)` and
  `blockquote` never got this, so they silently fell back to the browser's
  own UA-stylesheet margin (~23px top/bottom for h1; `1em 40px` for
  blockquote). Confirmed with a real repro (pasting `"# title\nplain
  text\n# another title\nplain text"`, see `normalizePastedLines` below):
  the FIRST heading in a document looked fine (its margin-top collapses
  invisibly against the container, masking the bug), but every subsequent
  heading showed a large, unwanted gap on both sides in Editing mode —
  directly violating "blank lines are real rows, not CSS margin" above.
  Verified fixed by direct screenshot (`scripts/visual-check.ts`), both
  color schemes, after confirming via a headless Lexical import test that
  the underlying document model was already correct (exactly 4 sibling
  nodes, no extra empty paragraphs) — i.e. this was purely a missing CSS
  reset, not a paste/import bug.

## Key resolved decisions

Designs that were tried, found lacking, and revised — recorded so they
aren't re-litigated from scratch:

- **A controlled `OxEditor` must never mount with a placeholder value
  before the REAL one is known.** Rendering it with `markdown=""` before
  hydration fills in the real content actively corrupted saved data once
  (Daily Log's `TodayLogEntry`): the editor's own mount-time reseed can
  itself fire an `onChange("")` echo that lands AFTER the real hydration
  update, silently overwriting it. Fixed by not mounting the component at
  all until the real value is known (`{today && <TodayLogEntry .../>}`),
  matching how `pastEntries` was already gated. Generalizes: any controlled
  `OxEditor` without a synchronously-known initial `markdown` should stay
  unmounted, not mount with a temporary value.
- **Foundation for Editing mode: trimmed Lexical, not a custom
  `<textarea>`.** A `<textarea>` can't render real checkbox glyphs/
  directive pills/the dot grid inline, so rich rendering would need a
  pixel-synced overlay — more risk than contentEditable. A trimmed
  `@lexical/react` config measured ~48 KB gzip vs. the old
  `MdxEditorEditable` chunk's 287 KB gzip (almost entirely
  CodeMirror/Sandpack/Radix/table weight nopal doesn't use).
- **Backspace and Delete are symmetric** — both fully remove a selected
  interactable (no "revert to raw text" step; retyping via `/` is easy
  enough that the extra export-escaping machinery wasn't worth it).
- **The static renderer's block-to-block spacing has NO default/baseline
  margin, full stop — reversed from an earlier design.** See "Between
  blocks" under Design language above for the complete history/reasoning;
  this entry exists so it's ALSO found here, in the section explicitly for
  "don't re-litigate this." Short version: `renderBlockNodes`
  (`OxRenderer.tsx`) renders `N` real blank lines in the source as exactly
  `N` `.ox-blank-line-spacer` grid units — LITERAL, no reduction (an
  interim version of this fix used `N - 1`, treating the first blank line
  as "free"; WRONG, confirmed by a real screenshot comparison against the
  source file — an author's own real, single blank line was rendering
  with no visible gap at all). There is NO CSS rule anywhere that gives a
  block margin just for being a non-first sibling. **Before adding one**
  (even scoped to one new container type, even just to "restore
  missing-looking rhythm" you noticed in a screenshot): the fix you
  actually want is almost certainly either (a) the source is genuinely
  missing a blank line where visible space is wanted (add one, don't add
  CSS), or (b) the container needs an explicit spacing attribute of its
  own (the pattern: `:::section{margin="N"}`,
  `website.css`/`websiteDirectives.tsx`) — not a default rhythm rule. This
  exact mistake (a class-based default plus an exception-class override,
  silently missing on whatever container is new this time) was made and
  "corrected" enough times that it's the reason this entry exists at all.
- **No hand-splitting the document by `\n\n`.** Parse once into a real
  mdast tree (`mdast-util-from-markdown` + micromark); `mdast-util-directive`,
  `micromark-extension-directive`, `mdast-util-frontmatter`, and
  `micromark-extension-frontmatter` were already transitive deps via
  `@mdxeditor/editor`, so adopting them directly cost nothing new.
- **Embedding gets no new punctuation.** Folded into the directive
  mechanism (e.g. `::embed{ref="Some Page"}`) reached through an
  `@mention`'s popover ("Embed" action), with a symmetric "Convert to
  link" action on the embed side. General pattern: when two forms are just
  different presentations of the same reference, make converting between
  them an interaction, not a second syntax.
- **Nested interactables inside a container directive are individually
  navigable by default** — the natural behavior on a real mdast tree.
  Treating a directive as fully atomic is a per-kind exception to add only
  if a real use case needs it.
- **No roaming caret in Interacting mode.** Keyboard focus moves between
  enabled interactables via Tab/Shift+Tab, matching ordinary web
  accessibility expectations.
- **Boundary detection ("caret has nowhere left to move") reads the
  document TREE, not native ArrowUp/Down outcome.** Cross-editor arrow
  navigation (`CrossEditorArrowPlugin.tsx`) checks selection against
  `$getRoot().getFirstDescendant()`/`getLastDescendant()` directly before
  dispatching a key — watching whether the browser's own native arrow
  press moved the caret is NOT reliable (a native ArrowDown from a
  paragraph into a following list can simply fail to move the caret,
  indistinguishable from a real boundary).
- **Undo/redo coalescing** uses `@lexical/history`'s default time/pause-based
  grouping (not word/punctuation-boundary-based) — matches Zed/VS Code, no
  custom work needed.
- **Blank lines between blocks are real rows, not CSS margin, in Editing
  mode.** Ordinary empty `ParagraphNode`s (`convertBlockList` in
  `editingTransforms.ts`), giving full native text-editing behavior for
  free. Export uses a stateless `blankLineJoin` (`mdast-util-to-markdown`'s
  `join` option) that inspects adjacent real mdast nodes directly, so N
  empty paragraphs serialize to exactly N blank lines. The static
  `OxRenderer` renders the SAME `N` as `N` real `.ox-blank-line-spacer`
  grid units now (see "Between blocks" in Design language, above) — the
  two surfaces agree exactly on how much space a given blank-line count is
  worth, for the first time (a past version of this bullet said the
  static side used `.ox-content > *:not(:first-child)` CSS margin instead,
  and a version after that said it used `N - 1` spacer units — both
  superseded; see "Between blocks" for why).
- **Checklists never use `@lexical/list`'s native `"check"` list type.**
  Every list is plain `"bullet"`; whether an item has a checkbox is a field
  on a custom `OxListItemNode extends ListItemNode`
  (`oxmarkdown/OxListItemNode.ts`), via Lexical's `{replace, with,
  withKlass}` node-override config. Lets one `<ul>` freely mix checkbox and
  plain-bullet items (needed so Enter's outdent can downgrade a checkbox
  item to a plain bullet in place). `isRealCheckbox()` (`checked !==
  undefined`) is the one predicate both rendering and export use. An empty
  checkbox item's state survives export via a zero-width-space placeholder
  paragraph (`CHECKBOX_PLACEHOLDER`/`\u200b`), since GFM's own
  checkbox-injection regex can't otherwise represent an empty item's
  checkbox.
- **Paste is always "paste without formatting."** `MarkdownPastePlugin.tsx`
  prefers `text/plain`; falls back to stripping `text/html` tags to text
  (converting block boundaries to newlines first, and normalizing `&nbsp;`/
  U+00A0 to a plain space). The only saved format is markdown, so paste
  should never let external styling leak in.
  **`normalizePastedLines` inserts a blank line ONLY between two adjacent
  PLAIN lines** (neither is already a real CommonMark block-starter: a
  heading, list item, blockquote, thematic break, or code fence) — real
  block-starters already end/begin a block on a single `\n` per spec (an
  ATX heading or list item CAN interrupt a paragraph with zero blank
  lines), so `"# title\nplain text\n# another title\nplain text"` parses
  as 4 separate blocks completely unmodified; forcing an unneeded blank
  line there would just add a pointless visible empty row in Editing mode
  (blank lines are real rows there, not CSS margin — see "Design
  language" above). The one case real CommonMark syntax genuinely can't
  tell apart on its own: two plain lines with no special syntax on either
  side, which is the literal spec-defined difference between "two
  paragraphs" and "one paragraph, soft-wrapped across two lines" — left
  over from a checklist/list pasted from an external source (Apple Notes,
  Google Docs, Figma text layers, ...) with no markdown syntax of its own,
  those lines would otherwise silently fuse into one block/item (confirmed
  by a real repro: converting the first of two such fused lines to a
  heading pulled the second line into the same heading). REVISED TWICE—
  first from a version that tried to guess "real paragraph break vs. soft
  wrap" by counting the source's own HTML block tags (wrong: a source can
  join two conceptually separate lines with a tag-less break while using
  real block tags everywhere else in the very same paste), then from a
  version that unconditionally doubled EVERY newline (wrong: forced
  pointless blank-row gaps even where CommonMark's own heading/list/
  blockquote interrupt rules already worked correctly, confirmed by a
  second repro pasting `"# title\nplain text\n..."`). Skipped entirely
  Skipped entirely
  when the text contains a code fence or looks like a markdown table,
  since those depend on their own internal lines staying adjacent. Only
  affects PASTE, not typed content or whole-document loads — the existing
  bare-`\n`-as-real-line-break rule (item 17 below) is unchanged for those
  paths. **The block-starter check allows up to 3 leading spaces before
  the marker** (`BLOCK_STARTER_LINE_RE`), matching CommonMark's own
  leniency (a heading/list/blockquote indented 1-3 spaces is still a real
  block-starter; only 4+ triggers an indented code block) — confirmed as a
  real gap by a third repro: an indented `"  # heading"` line (e.g. a
  source that indents continuation lines) looked "plain" to a
  column-0-only check and got an unwanted blank line forced in front of
  it, reproducing the exact same symptom as the original bug this whole
  mechanism exists to fix.
- **Popover positioning is one shared component**, `oxmarkdown/OxPopover.tsx`,
  on `@floating-ui/react` (already transitive via `@lexical/react`).
  Handles `flip`/`shift`/`size`/`offset`/`autoUpdate`; below `640px`
  renders as a full-width, bottom-anchored sheet instead of a floating
  dropdown. Used by the slash-command menu and directive-attribute
  popover; the `@`-mention menu uses its own already-safe
  `LexicalTypeaheadMenuPlugin` anchor instead, with the same mobile
  treatment via a plain media query.
- **Nested-editor focus handoff must explicitly clear the losing editor's
  selection** (`$setSelection(null)`), or the next keystroke in the editor
  that just gained focus bounces back to whichever editor still has a
  stale `RangeSelection` — Lexical reconciles that stale selection back
  into the DOM on any unrelated update and visibly steals focus, since a
  nested `<OxEditor>` (e.g. a `::file` caption, a `::card`'s content) is a
  DOM descendant of the outer editor's root. A deferred/microtask focus
  shift does NOT fix this; the stale selection must be cleared explicitly.
  Keyboard-driven handoffs (arrow keys, Backspace, Enter) clear it in their
  own plugins; a plain MOUSE CLICK into a nested editor doesn't go through
  any of them, so `oxmarkdown/NestedEditorBlurPlugin.tsx` (mounted on every
  Editing-mode `OxEditor`) covers that generically via Lexical's
  `BLUR_COMMAND` + checking `document.activeElement` a frame later. Applies
  to any current/future nested-editor entry point without each one
  remembering to clear selection by hand.
- **A block-level decorator (or `OxToggleNode`) can never be the first row
  of a document** — `oxmarkdown/LeadingBlockGuardPlugin.tsx`, a `RootNode`
  transform that splices a plain paragraph ahead of the first child
  whenever it's a block decorator/toggle. Guarantees a real, clickable row
  always precedes it (nothing to ArrowUp from otherwise), including for
  documents already loaded/pasted/undone into that state.
- **`isShadowRoot` was considered and rejected** as a fix for toggle-body
  paragraphs not getting live-typing shortcuts (`- `, `**bold**`, `# `):
  it satisfies `@lexical/markdown`'s "parent must be root/shadow root"
  check, but has a much wider blast radius across Lexical's own core
  (caret-boundary lookups, `canBeEmpty` exemptions, indent/outdent,
  select-all boundaries). Used a narrower, proven workaround instead
  (`oxmarkdown/ToggleListPlugin.tsx`, mirroring
  `ChecklistUpgradePlugin.tsx`'s own pattern): a plain
  `registerUpdateListener` matching typed text against
  `@lexical/markdown`'s own list `regExp`s and converting by hand, entirely
  outside `MarkdownShortcutPlugin`'s dispatch.
- **Optimistic UI is only safe when the client can predict the server's
  own key.** "Add a card" adds a placeholder to the UI and appends the
  `::card{...}` markdown synchronously, before the server round trip
  resolves — possible only because a Card's filename is deterministic from
  the project folder id alone (`cardFileName`, an isomorphic helper in
  `oxmarkdown/cardDirective.ts`), so the client computes the same filename
  the server will. The one thing the client can't predict (the real vault
  file id) gets a synthetic placeholder (`pendingCardFileId`/
  `isPendingCardFileId`) that renders a dimmed, non-interactive "Creating
  card…" state until the real id lands.

## Mobile UX — needs a dedicated hands-on pass

Some decisions are made, but this area needs real-device iteration before
being considered settled:

- **Popovers/menus: full-width, bottom-anchored sheet** (see `OxPopover`
  above) rather than a floating dropdown — one predictable location beats
  a contextually-positioned one that risks fighting the on-screen keyboard.
- **Tap targets sized to the grid**: an interactable's tappable area
  should round out to a full 41px grid cell even when the visible glyph is
  smaller.
- **Discoverability via a persistent quick-actions bar** (not yet built):
  `@`, `[ ]`, `/`, `#` as always-visible buttons (e.g. an accessory bar
  above the keyboard), so users don't have to remember trigger characters.
  Typing the real characters should still work.

## Build status

Sequenced by risk/dependency: the Lexical-vs-custom decision only ever
blocked *Editing* mode, so the document model, directives, mentions,
checkboxes, and the interactables model were built and shipped for
Interacting mode first, without needing that decision resolved.

1. **Done — real document model + `OxRenderer`.** `oxmarkdown/document.ts`
   (parse/serialize, no React import), `OxRenderer`/`OxTreeRenderer`
   (`components/OxRenderer.tsx`), themed via `styles/oxmarkdown.css` +
   `oxmarkdown/theme.ts`. Demo/decision log:
   `fruits/app/routes/styles_.oxmarkdown.tsx`.
2. **Done — interactables + Interacting-mode `OxEditor`**, no Lexical
   needed. `oxmarkdown/interactive.ts` (the `OxInteractive` contract),
   `OxTreeRenderer` (so `OxEditor` mutates the exact tree it renders, not a
   fresh re-parse), `components/OxEditor.tsx`. Shipped: task checkboxes and
   a generic directive-attribute popover.
3. **Done — foundation spike, resolved: trimmed Lexical.** See "Key
   resolved decisions." Spike code deleted per the temp-code convention;
   findings preserved here.
4. **Done — full Editing mode**, on trimmed Lexical (`@lexical/rich-text` +
   `list` + `link` + `code` + custom nodes).
   - `oxmarkdown/editingTransforms.ts` converts real mdast ↔ Lexical nodes
     (not `@lexical/markdown`'s own parser — that stays reserved for
     live-typing shortcuts like `**x**`/`# `/`> ` auto-formatting).
   - `oxmarkdown/editingNodes.tsx`: `OxDirectiveNode` (reuses
     `InteractiveDirective` from `OxRenderer.tsx` — Interacting and Editing
     render directives through the same component) and `OxOpaqueNode`, a
     lossless read-only passthrough for anything not yet mapped (tables,
     raw HTML), select-then-remove like a directive.
   - `oxmarkdown/InteractablesPlugin.tsx` implements select-as-unit and
     select-then-remove once, generically, against Lexical's own
     `$isDecoratorNode`.
   - `oxmarkdown/SlashCommandPlugin.tsx` — `/` menu (headings, list types,
     divider, directive blocks).
   - Live-typing/paste conversion: `checklistTransformer.ts` (`[ ] `/`[x] `
     → checkbox), `ChecklistUpgradePlugin.tsx` (closes the `- [ ] `
     with-dash gap the transformer alone can't reach),
     `DirectiveShortcutPlugin.tsx` (Enter after a leaf directive on its own
     line converts it), `MarkdownPastePlugin.tsx` (routes plain-text paste
     through the real `parseOxDocument`/`importOxDocument` pipeline for
     full fidelity).
   - Known, deliberate limitations: a container directive's nested content
     isn't independently editable yet (renders read-only via the static
     renderer, except `:::toggle` — see step 12); checklist visuals are
     matched, not pixel-identical, to Interacting mode's static rendering.
   - Bundle cost: `OxEditor`'s own code is ~23 KB gzip; the shared Lexical
     vendor chunk is ~108 KB gzip — well under half the old (deleted)
     `MdxEditorEditable` chunk's 287 KB gzip.
5. **Not started — dedicated mobile UX pass.** Quick-actions bar and
   grid-sized tap targets (see "Mobile UX" above). Deliberately last —
   needs real-device iteration, not a spec implemented blind.
6. **Done — full migration, `MdxEditor` fully deleted.** Was incremental,
   route by route; the whole `MdxEditor*`/`MdxRenderer` family (plus
   supporting files: `csvRefPlugin.tsx`, `refPopoverPlugin.tsx`,
   `wikiLinkPlugin.tsx`, `util/nopalEditorState.ts`, `util/nopalMarkdown.ts`,
   `util/decodeMarkdownEntities.ts`, `styles/mdxeditor.css`, the
   `@mdxeditor/editor`/`react-markdown`/`rehype-raw`/`remark-gfm` npm deps,
   and the `mdx-editor` skill itself) is deleted now that every consumer is
   migrated. `robustness-core/util/nopalDirectives.ts` is the one survivor —
   trimmed down to just the leaf-directive matcher
   (`findLeafDirectiveOccurrences`/`replaceDirectiveAttrInMatch`)
   `fileReferences.server.ts` still uses for File Referencing & Renaming's
   rename propagation, independent of rendering.
   - **Done**: Daily Log (`fruits/app/routes/daily-log.tsx`) — rebuilt fresh on
     `OxEditor` (today's entry `mode="editing"`, past entries
     `mode="interacting"`), not a compatibility-preserving port. `@`
     mentions, file/image upload (step 10), and Cards (step 11) are all
     real, vault-backed features here, not mocks. Deliberately dropped as a
     product decision: carrying a previous day's unchecked tasks forward
     (confusing in practice) — today always starts blank. The page's
     visual frame (`DayContainer`/`DayTitle`,
     `components/DailyLogDay.tsx`, `styles/dailyLog.css`) was promoted out
     of the (deleted) `daily-log-v2` mockup once its design settled, giving
     a Card real visual contrast against the day's prose.
   - **Gotcha, generalizes beyond this route**: a descendant's negative-margin
     "bleed" (e.g. `.ox-card-directive` overhanging `.ox-content`'s own
     gutter) is clipped at `.ox-content`'s OWN border-box edge by its
     `overflow-x: hidden`, no matter how large the negative margin —
     padding never moves that edge, only the ancestor's own margin does.
     `.ox-card-host` (an `OxEditor` `className` modifier) works around this
     by widening `.ox-content`'s own border-box with a small negative
     margin + matching inward padding increase (so text position doesn't
     shift), giving the bleeding child a wider edge to land against.
   - **Done — every markdown view in the Vault and its public/card routes,
     including `ProjectView.tsx`.** `fruits/app/routes/vault.tsx` (folder
     README fallback, file-view fallback, `skills`/`graph` carve-outs, and
     the `project-n01` anchor README branch via `ProjectView`),
     `card.$fileId.tsx`, `public.file.$fileId.tsx`,
     `public.folder.$folderId.tsx`, and the Newspaper route
     (`fruits/app/routes/newspaper.$folderId.tsx`) all render via plain
     `OxRenderer` now. `ProjectView.tsx` dropped its whole `csv-table`/`gallery`/`svg`/
     `note` directive registry and `layout: "grid"`/per-block `size`
     support entirely, rather than porting it — an explicit product
     decision, not an oversight: legacy directives in old `project-n01`
     README content render as `OxRenderer`'s generic "unknown directive"
     marker unless rewritten. `project.server.ts`'s `resolveProjectManifest`
     was trimmed to match (`ResolvedProject` is now just `{ manifest, body
     }` — no more `files`/`folders`/`csvFields` directive resolution).
     A project's own `skills/*.md` files (see the `vault`/`graphlog`
     skills) render via a real `<OxEditor>`
     (`SkillFileEditor` in `fruits/app/routes/vault.tsx`, mode `"editing"`/
     `"interacting"` per the existing write-permission check), since they
     never contained the legacy directive registry's directives at all.
7. **Done — `@` mentions** (`oxmarkdown/mention.ts`, `MentionPlugin.tsx`).
   See "`@` mentions" above. Next: a real Vault-backed `mentionSearch`
   (including real "create a page on the fly" behavior) and resolving a
   mention's `/humanId:path` href into real in-app navigation instead of a
   literal browser-followed `<a href>`.
8. **Done — cross-editor arrow navigation**, for when several independent
   `OxEditor`s are stacked and should feel like one continuous document
   (Daily Log Cards: each Card is its own file/`OxEditor` instance, not
   nested markdown — see the `vault` skill's Daily Log section). Wrap the
   stack in `oxmarkdown/OxEditorGroup.tsx`'s `<OxEditorGroup order={[...]}>`
   and give each `OxEditor` a matching `groupId`; ArrowDown/Up at an
   editor's edge jumps into the next/previous
   (`oxmarkdown/CrossEditorArrowPlugin.tsx`). Editing mode only; opt-in;
   each editor's document/undo history stays fully separate. The
   underlying machinery is also used internally by the Card/file-caption
   arrow flows (`CardEditorArrowPlugin.tsx`, `FileCaptionArrowPlugin.tsx`),
   but the real Daily Log route doesn't yet wrap its prose+Cards stack in
   an explicit `<OxEditorGroup>`.
9. **Done — minimum-rows padding**, so an Editing-mode document is always
   clickable anywhere within a minimum box. `oxmarkdown/MinRowsPlugin.tsx`
   tops the document up to a `minRows` prop (default `DEFAULT_MIN_EDITOR_ROWS
   = 4`, clamped via `normalizeMinRows`) with real empty `ParagraphNode`s —
   only ever adds, never removes. `.ox-editing-surface`'s `min-height`
   reads the SAME clamped value via an inline `--ox-min-rows` custom
   property so CSS and JS can't drift apart. Never leaks into saved
   markdown — `exportOxDocument` always trims wholly-blank trailing
   paragraphs first. A `::file{...}` caption uses `minRows={1}`.
10. **Done — the `::file{...}` interactable**, a built-in leaf directive
    (own row, no children) for an attached file: a 74×74px thumbnail
    offset into the gutter (`margin-left: calc(-1 * var(--ox-grid))`) plus
    a caption alongside it. `oxmarkdown/fileDirective.ts` holds the shared
    insertion logic (pure Lexical-tree code) and native-file-picker
    wrapper.
    - **Upload is real** via `OxEditor`'s `onUploadFile` prop
      (`(file: File) => Promise<{fileId, contentType}>`, `UploadFileFn` in
      `fileDirective.ts`) — `OxEditor` itself stays ignorant of
      vault/folder specifics, just calls this and writes the result back
      onto the same node (found again by key, since async time passes
      before the upload resolves). The Daily Log's implementation
      (`TodayLog.tsx`'s `uploadDailyLogFile`) resolves that day's own
      vault folder via `POST /api/daily-log/upload-target`, then uploads
      the bytes DIRECTLY to S3 (`vaultUpload.ts`'s `uploadToVaultFolder`,
      chunked multipart over 100 MB), marking `source: "daily_log"`/`date`
      (the same convention `isFileRefLocked` uses) via a passthrough
      `meta` param both `api.vault.upload.tsx` and
      `api.vault.multipart-complete.tsx` accept. The older
      `POST /api/daily-log/upload` (whole file, buffered into memory
      TWICE, no size cap) is kept only for small test-fixture uploads
      (`scripts/campbell-walk.ts`) — a real video sent through it OOM-
      killed the app mid-request (2026-11-01), which the browser only saw
      as a hung, response-less POST; nothing in the actual editor UI calls
      it anymore. Omitting `onUploadFile` falls back to filename-only,
      no-bytes-leave-the-browser behavior. A real upload failure sets
      `uploadError="1"` rather than looking stuck.
    - Once `fileId`/`contentType` land, the thumbnail renders as a real
      `<img src="/api/vault/view/:fileId">` (`FileDirectiveLayout` in
      `components/OxRenderer.tsx`) for image types; anything else with a
      `fileId` is a tile (`.ox-file-tile`: kind label from the extension
      via `fileKindLabel`, the name, opens `/api/vault/view/:fileId` in a
      new tab). Only an upload still in flight keeps the blank box; a
      failed one says "failed" in it (2026-10-13).
    - Reachable via the `/files` (or `/file`) slash command (gated by
      `allowFileAttachments`, inserts at the cursor's block) or a
      persistent "add file" link below the editor
      (`oxmarkdown/AddFileLinkPlugin.tsx`, gated by a separate
      `showAddFileLink` prop, always appends at the document's end). Both
      call directly into `$`-prefixed Lexical functions rather than
      opening a second nested `editor.update()` — a nested update queues
      instead of running immediately when already inside one (e.g. inside
      `SlashCommandPlugin`'s `runCommand`), which silently broke opening
      the file dialog synchronously from the trusted click.
    - The caption is a REAL, live nested `<OxEditor>` in Editing mode (the
      first use of the "leaf directive mounts a nested independent
      OxEditor" pattern later reused by `::card`), made possible by
      `oxmarkdown/OxEditorContext.tsx` — breaks what would otherwise be a
      circular import between `OxEditor.tsx` and `editingNodes.tsx` by
      having `OxEditor.tsx` provide itself as a context value. Confirmed
      safe to nest one live Lexical editor inside another's decorator —
      Lexical's own event system guards against double-handling a bubbled
      DOM event across editor boundaries.
    - The caption flows ArrowUp/ArrowDown into a sibling file's caption
      (`oxmarkdown/fileCaptionFlow.ts` + `FileCaptionArrowPlugin.tsx`, plus
      the reverse direction `FileDirectiveArrowPlugin.tsx`, mounted
      unconditionally on every Editing-mode `OxEditor`), falls through to
      the nearest outer content once sibling captions are exhausted, and
      double-Enter on an already-empty caption line "escapes" to the outer
      document instead of padding another blank row. Both directions use
      the nested-editor selection-clearing fix from "Key resolved
      decisions."
    - The static/Interacting-mode path renders the same caption as plain
      read-only markdown (`FileDirectiveLayout`/`FileDirectiveStatic` in
      `components/OxRenderer.tsx`) — no live editor when free-form typing
      isn't allowed anyway.
    - Bypasses the generic `DirectiveRegistry`/attrs-popover entirely (same
      category as task checkboxes — a built-in interactable, not a
      caller-registered directive).
    - The caption editor uses `.ox-no-gutter` (general-purpose modifier,
      `oxmarkdown.css`) to disable the left gutter band/marker glyphs, and
      a custom `placeholder` prop (`"add words"`).
    - After inserting, the first new file's caption gets focus
      automatically (`focusFileCaptionOnceMounted`, polling across a few
      frames since the nested editor's own mount isn't synchronous with
      the outer `editor.update()` returning).
    - The thumbnail sets `contentEditable={false}` on its own root so
      clicking it can't place a native caret (the caption's own nested
      `contenteditable="true"` region is unaffected, nested inside a
      `false` ancestor normally).
    - A `.circle-btn-red` `CircleButton` removes the whole directive on
      click, rendered only when Editing mode supplies `onRemove`. Lives
      OUTSIDE the row's flex layout (`position: absolute` against
      `.ox-file-directive`), sticking `--ox-grid` past the row's right
      edge to mirror the thumbnail's left overhang — only works because
      `.ox-content`'s `padding-right` is `--ox-grid` too (see Design
      language's gutter-markers note).
    - **Done — click-to-zoom modal**, `FileImageModal` (`OxRenderer.tsx`),
      shared by both rendering paths via `FileDirectiveLayout` itself
      (owns its own open/closed state, no per-caller wiring). Clicking an
      image thumbnail opens a `good-box`-panel modal on a dimmed backdrop
      (closes on Escape or a backdrop click); the SAME `caption` node
      (live nested `<OxEditor>` in Editing mode, plain rendered markdown
      otherwise) moves into the modal below the image while it's open —
      never rendered in both the inline row AND the modal at once, since
      two mounted copies of the same live caption editor would drift out
      of sync the moment either is typed in (each mounts independent
      Lexical state from the same initial `markdown` prop). Moving it
      costs a remount (loses cursor position, not content) on open/close,
      an accepted trade-off. Two-step zoom: opens "fit" (`object-fit:
      contain`, never upscales past the image's real size), and a further
      click on the image enlarges to true 100% (`canZoomFurther`, compares
      `naturalWidth`/`naturalHeight` against the fit-rendered
      `clientWidth`/`clientHeight`) — an image that was never scaled down
      to fit in the first place skips this second state entirely and just
      always renders at its real size, per product decision (never
      artificially upscale a small image, and don't offer a meaningless
      second zoom click).
    - `AddFileLinkPlugin.tsx`'s link is excluded
      (`:not(.ox-add-file-link)`) from `.ox-content`'s own
      `*:not(:first-child) { margin-top: var(--ox-grid) }` static-rhythm
      rule, which otherwise silently overrides its own smaller
      `margin-top` at equal specificity.
11. **Done — the `::card{file="..."}` interactable**, a built-in leaf
    directive marking where a Card appears in a day's flow. See the
    `vault` skill's "Cards" section for the vault-side data model
    (`dailyLog.server.ts`) — this entry covers OxMarkdown-side rendering.
    - Unlike a file's caption, a Card's content is never an attribute on
      this directive — it's a whole separate vault file, resolved from
      outside via `OxEditor`'s `resolveCard` prop
      (`oxmarkdown/cardDirective.ts`'s `CardResolver`), same spirit as
      `mentionSearch`/`onUploadFile`.
    - Reached via "Add a card" (`AddCardSection`, project chips filtered to
      projects without a card yet today) working at the plain mdast level
      (parse → append `::card{...}` → re-serialize) rather than through a
      live editor instance, since it's triggered from outside any
      `OxEditor` (a chip click). Optimistic-UI mechanics: see "Key resolved
      decisions."
    - Reuses `OxEditorContext` to mount its own nested `<OxEditor>` (whole
      document, not a short caption; `allowFileAttachments`/
      `showAddFileLink` both on). A new `UploadFileContext` threads the
      OUTER editor's own `onUploadFile` down so a Card's own attachments
      upload to the same place the outer document's do.
    - Renders differently per mode, all in `OxRenderer.tsx`'s
      `CardDirectiveStatic`/`CardDirectiveLayout` and
      `editingNodes.tsx`'s `OxDirectiveDecorator`: a real nested
      `<OxEditor>` in both Editing AND Interacting mode (a past day's card
      still needs working checkboxes/thumbnails), but plain static
      markdown (`OxStaticNodes`) with NO live interaction at all when
      there's no `interactive` context (e.g. a public unauthenticated
      view) — mounting a live editor there would let a checkbox toggle
      silently call `resolved.onChange` (a save) with nothing that should
      be saving.
    - Visually bleeds outward past `.ox-content`'s own gutters on both
      sides (same technique as `::file`'s thumbnail, here on both sides);
      `.good-box` fill/border; header row (project name, "open project →"
      link, remove button) + content slot. Ported from the deleted
      `daily-log-v2` mockup's `CardBox`.
    - Symmetric arrow-key flow in/out of a card via `oxmarkdown/cardFlow.ts`
      + `CardDirectiveArrowPlugin.tsx`/`CardEditorArrowPlugin.tsx`, same
      selection-clearing fix as the file-caption pair. **Known, deliberate
      scope line**: no sibling-card-to-sibling-card flow, no double-Enter
      escape gesture yet — can grow the same way `::file`'s flow did if a
      real need shows up.
    - **Deliberately out of scope**: cross-human projects as Card targets,
      and nested cards (a `::card{...}` inside another Card's content
      resolves to nothing — `resolveCard` isn't threaded that deep).
12. **Done — the Toggle List** (`:::toggle{collapsed="true"}`), a
    Notion-style collapsible title + body block, triggered by typing `> `
    at the start of a line (repurposed from blockquotes — see below).
    Motivating case: a generic replacement for a bespoke "release-item"
    directive in the Release Log (see the `vault` skill).
    - **Architecturally a real container `ElementNode`
      (`oxmarkdown/OxToggleNode.ts`), NOT a directive/decorator** — the one
      deliberate exception to "leaf directive, own row, no children" every
      other built-in interactable follows, sidestepping the
      directive/decorator system's "container content isn't independently
      editable" limitation for this one proven need (same reasoning that
      gave checklists their own `OxListItemNode`). Proven safe by the same
      pattern blockquotes already used.
    - **Markdown shape**: the node's own first child is always the title
      (any inline markdown, not a lossy `title="..."` attribute string);
      everything after is body content:
      ```
      :::toggle
      Release: **Sunny**

      - fence-line.jpg file put in [./gallery/fence-line.jpg](...)
      :::
      ```
      `collapsed="true"` only appears when true. Degrades gracefully for
      hand-edited/foreign markdown that doesn't follow the
      "first-child-is-title" convention (treated as body with a blank
      title, nothing lost).
    - `OxToggleNode`'s children are always `[OxToggleSummaryNode, ...body]`
      — the summary is a thin `ElementNode` subclass so
      rendering/CSS/keyboard behavior can target it specifically; always
      present as the first child (same "always a real clickable row"
      invariant `MinRowsPlugin`/`LeadingBlockGuardPlugin` use elsewhere).
    - **`> ` moved from blockquotes to the Toggle List** (a product
      decision — reads like Notion's own mnemonic). Blockquotes moved to
      `"` (literal double-quote + space) —
      `oxmarkdown/quoteTransformer.ts`/`toggleTransformer.ts` are
      trigger-`regExp`-only forks of `@lexical/markdown`'s default `QUOTE`
      transformer; `OxEditor.tsx`'s `OX_TRANSFORMERS` filters the
      library's own `QUOTE` out of `TRANSFORMERS` so the two don't
      conflict.
    - **Click-to-collapse/expand differs by rendering path, on purpose**:
      Editing mode (`oxmarkdown/OxTogglePlugin.tsx`) hit-tests a CSS
      `::before` pseudo-element's own computed width (same convention
      `OxChecklistPlugin.tsx` established), mirrored to the LEFT since the
      caret sits in the gutter before the title. Static/Interacting mode
      is a real native `<details>`/`<summary>` pair, needing zero JS — its
      collapse state is deliberately EPHEMERAL (native `open` state seeded
      from the saved attribute, not re-saved), unlike Editing mode's own
      persisted `OxToggleNode.__collapsed` field. Both paths suppress the
      native disclosure marker (`::-webkit-details-marker`/`::marker`)
      since only the static path's `<summary>` actually has one.
    - **Full keyboard-flow parity** (`OxTogglePlugin.tsx` unless noted):
      guarded from ever being the document's first line
      (`LeadingBlockGuardPlugin.tsx`, extended to cover `OxToggleNode` too,
      not just decorators); double-Enter on the body's last empty line
      escapes to the outer document (same idea as the file-caption escape,
      adapted for a multi-paragraph body); Backspace on a wholly empty
      toggle removes it outright; `OxToggleSummaryNode.insertNewAfter`
      reuses an existing empty next-sibling paragraph on Enter rather than
      always creating a new one (a real bug — creating an extra one broke
      the double-Enter-escape check, which requires the current empty
      paragraph to be the toggle's actual last child).
    - Lists (`- `/`* `/`+ `/`1. `) work inside a toggle's own body via
      `oxmarkdown/ToggleListPlugin.tsx` — see "Key resolved decisions" for
      why this needed a hand-rolled workaround rather than an
      `isShadowRoot` override.
    - **Caret glyph is a thin open chevron** (CSS mask on
      `.ox-toggle-summary::before`, `oxmarkdown.css`), not a filled
      triangle — purely a visual update (see the "FAQ toggle design"
      garden seed), same rotate(90deg)/rotate(0deg) collapse mechanics as
      before, no JS changes.
    - **Optional `border=`/`palette=` attributes, STATIC/Interacting-mode
      only** (same seed) — the caret's own color resolves against the
      page's own `::swatch`/`::palette` registry via `resolveSwatchRole`
      (`OxRenderer.tsx`'s toggle branch, the same "promote a
      website-proven pattern to a core built-in" step `::box` already
      took), falling back to the ordinary `--ox-color-accent` default
      when neither resolves — an unadorned `:::toggle` renders exactly as
      before. Deliberately **not** modeled on `OxToggleNode`/Editing mode
      at all: `editingTransforms.ts`'s `convertToggle` still reads only
      `collapsed`, so `border`/`palette` are silently dropped if a toggle
      using them is ever opened and re-saved through the WYSIWYG editor —
      an accepted limitation (that editor is a lightweight daily-logging
      surface, not the full-power authoring path for expressive content
      like a website FAQ, which is authored through the raw-markdown
      split editor instead), mirroring `:::grid`'s own already-accepted
      "attributes don't round-trip while editing" limitation below.
13. **Done — a basic grid (`:::grid{columns="N"}` / `::col`), STATIC/
    Interacting-mode rendering only, by deliberate, documented design.**
    Motivating case: side-by-side layouts (image comparisons, small
    galleries of cells) with no live-editing need.
    - **Built directly into `renderDirective` (`components/OxRenderer.tsx`),
      NOT a caller-registered `DirectiveRegistry` entry** — a registry
      entry was tried first but rejected once cell-splitting needed the
      container's RAW child mdast nodes, which the `DirectiveRenderer`
      contract doesn't expose (it only ever hands back already-rendered
      `children: ReactNode`).
    - `::col` is a LEAF directive used as a flat cell-break marker inside
      `:::grid{...}`'s own children (`splitGridCells`); content before the
      first `::col` is always the first cell, so zero `::col` markers
      degrades to one full-width cell rather than erroring. `columns`
      defaults to the cell count (`clampGridColumns`, clamped `1..6`), only
      needing to be set to force a different count than the number of
      `::col` groups.
    - `.ox-grid-directive`/`.ox-grid-cell` (`oxmarkdown.css`): plain CSS
      Grid, `gap: var(--ox-grid)`, collapsing to one column below `640px`.
    - **Deliberately, explicitly NOT given an Editing-mode rendering** —
      `editingTransforms.ts`'s `convertBlock` has no `"grid"` case, so it
      falls through to the generic `$createOxDirectiveNode(node)`/"Unknown
      block" placeholder while editing. Nothing is lost: the mdast node
      round-trips losslessly through export regardless — confirmed via the
      three-leg testing convention below. Promote it the way Toggle List
      was promoted if live grid editing becomes a real need.
14. **Done — a basic gallery (`:::gallery{max-columns="N"}`), STATIC/
    Interacting-mode rendering only, same deliberate scope as Grid (13).**
    Purpose-built for photos, with an auto-computed column count instead
    of an explicit `columns` attribute.
    - Same built-in-vs-registry reasoning as Grid (needs raw child mdast
      nodes, recursively, to find every `image` node).
    - **No new per-photo syntax** — children are ordinary `![alt](url)`
      images; `collectGalleryImages` walks descendants recursively
      (`collectGalleryImages`), so a renderer that doesn't understand
      `gallery` at all still shows every photo, just stacked.
    - Column count: 1 photo → 1 column, 2–6 → 2, 7+ → 3
      (`computeGalleryColumns`'s `auto`), then capped by `max-columns`
      (default AND hard cap `GALLERY_COLUMN_CAP = 3` — unlike Grid's `6`
      sanity ceiling, this is a real current product constraint; there's
      no way to get 4+ columns today). Final count is `min(auto,
      clamp(max-columns, 1, 3))`.
    - `.ox-gallery-directive`/`.ox-gallery-item` (`oxmarkdown.css`): CSS
      Grid, square `aspect-ratio: 1 / 1` tiles, `alt` text doubling as an
      optional `<figcaption>`.
    - **Deliberately, explicitly NOT given an Editing-mode rendering** —
      identical mechanism and reasoning to Grid.
15. **Done — a folder-based gallery (`::gallery{folder="..." title="..."}`),
    the LEAF-directive sibling of 14 above, same name, distinguished by
    mdast node TYPE (`leafDirective` vs `containerDirective`), same
    deliberate STATIC/Interacting-mode-only scope.** Added after
    discovering PhyLog's own capture stage (since retired) had been
    instructing its AI to write exactly this syntax the whole time, under
    the mistaken assumption it was an MdxEditor-only directive being
    retired along with everything else — it wasn't; OxMarkdown just didn't
    have it yet.
    - Resolved from OUTSIDE via `resolveGalleryFolder`
      (`GalleryFolderResolver`, `oxmarkdown-core/galleryDirective.ts`),
      same "resolved externally" shape as `::card{file="..."}`'s
      `CardResolver` — threaded through `OxRendererProps`/
      `OxTreeRendererProps`/`RenderCtx`/`OxEditorProps` (Interacting mode
      only, mirroring `resolveCard`'s own threading) exactly in parallel.
    - `project.server.ts`'s `resolveProjectManifest` is the one real
      implementation today: scans the body for `::gallery{folder="..."}`
      occurrences via `nopalDirectives.ts`'s (still-alive)
      `findLeafDirectiveOccurrences`, resolves each named folder's direct
      children images, returns them as `ResolvedProject.galleryFolders`.
      `ProjectView.tsx` closes over that map to build the resolver it
      hands `OxRenderer`.
    - Shares `renderGalleryGrid`/`computeGalleryColumns`/
      `.ox-gallery-directive`/`.ox-gallery-item` with the container form —
      same visual result either way, they only differ in where `images`
      came from. Adds an optional `title` attribute (rendered via the
      existing generic `.ox-directive-title` class) since a named-folder
      reference has no natural place to write a heading inline the way the
      container form does (a heading just above `:::gallery{...}` in the
      surrounding markdown).
    - Renders nothing at all (not an empty box, not an error marker) when
      `resolveGalleryFolder` is omitted, the name doesn't resolve, or it
      resolves to zero images.
16. **Done — `==highlighted==` syntax, all three surfaces (static,
    Interacting, Editing).** Needed because GraphLog's `GRAPH.md` skill
    wraps every verbatim quote it pulls from a daily log in `==...==`
    (see the `graphlog` skill) — nothing parsed this at all before.
    - Hand-rolled, not a package (`micromark-extension-highlight-mark`
      exists but wasn't used) — `oxmarkdown-core/src/highlightMark.ts` is a
      real micromark tokenizer + `mdast-util-from/to-markdown` extension
      pair, modeled on the shape of the already-vendored
      `micromark-extension-gfm-strikethrough`/`mdast-util-gfm-
      strikethrough` (`~~text~~` → mdast `delete`), just with a fixed
      two-character delimiter instead of `~`'s one-or-two-character one.
      Produces a new mdast node type, `mark` (`children:
      PhrasingContent[]`, same shape as `delete`/`strong`/`emphasis`),
      registered into `mdast`'s own `PhrasingContentMap`/`RootContentMap`
      via a local `declare module` augmentation in that same file (see its
      comment for why `RootContentMap` needs it too, not just
      `PhrasingContentMap`).
    - The small `micromark-util-*` packages the tokenizer needs (character
      classification, event splicing, resolver chaining) are declared as
      direct `oxmarkdown-core` dependencies rather than imported as
      undeclared transitives of `micromark-extension-gfm` — pnpm's strict
      linking would otherwise make that a phantom-dependency break waiting
      to happen.
    - Static/Interacting: `OxRenderer.tsx`'s `renderNode` gets a `case
      "mark"`, identical shape to `case "delete"`. Editing: uses Lexical's
      OWN built-in `"highlight"` `TextFormatType` (confirmed present,
      `IS_HIGHLIGHT`) exactly like `delete` uses `"strikethrough"` — no
      custom Lexical node or theme class needed, since Lexical already
      maps `IS_HIGHLIGHT` to a real `<mark>` element on its own
      (`getElementOuterTag`), which `.ox-content mark` (`oxmarkdown.css`)
      then styles the same as the static path.
    - An unmatched/unpaired `==` (no closing partner) is left as plain
      text by the resolver, then defensively backslash-escaped on
      serialize (`\=\=`) — confirmed this is pre-existing, identical
      behavior to an unmatched `~` today, not a new footgun.
17. **Done — bare single `\n` inside a paragraph renders as a real line
    break, all three surfaces.** Previously collapsed into flowing prose
    (`"a\nb"` rendered as `"a b"`), which didn't match what the editor
    actually stores or what a hard-wrapped source file looks like.
    - No parser/mdast changes: `fromMarkdown` already turns a bare `\n`
      into a literal `\n` character INSIDE a `text` node's `.value`
      (confirmed directly against `mdast-util-from-markdown`, not
      assumed) — never a separate `break` node, never collapsed to a
      space. This is the single source of truth in both directions; only
      the rendering/editing-transform layers needed to change.
    - Static/Interacting: `OxRenderer.tsx`'s `case "text"` now calls
      `renderTextWithBreaks`, splitting on `\n` and interleaving `<br />`.
    - Editing import: `editingTransforms.ts`'s `convertInline`'s `case
      "text"` splits on `\n` and interleaves `$createLineBreakNode()`
      between `$createTextNode()` pieces, mirroring the existing real-hard-
      break (`case "break"`) handling so both look identical once in the
      editor.
    - Editing export: the risky direction. `exportInline` NEVER emits an
      mdast `break` node for a Lexical `LineBreakNode` anymore — confirmed
      directly that `mdast-util-to-markdown` serializes an explicit
      `break` node as a backslash line continuation (`"a\\\nb"`), NOT a
      bare newline, which would have silently rewritten every ordinary
      soft-wrapped line into escaped syntax the instant a file containing
      one was loaded and re-saved. Instead a `LineBreakNode` merges into a
      bare `\n` joined onto the surrounding plain-text run
      (`pushPlainText`), matching what `fromMarkdown` itself would have
      produced for the same source.
    - **Known pre-existing limitation, not introduced by this work**:
      confirmed a formatted run (bold, highlight, ...) that itself spans
      an embedded line break re-exports as two separate adjacent runs
      instead of one run with an embedded newline (e.g. `"a **bold\ntext**
      b"` round-trips as `"a **bold**\n**text** b"`) — reproduced
      identically with plain `**bold**` with zero `mark`/highlight
      involved, so this predates both features above. Only matters for
      Editing mode (load-and-save); static/Interacting rendering is
      unaffected. Would need `exportInline` to merge adjacent
      identically-formatted Lexical text/line-break runs into one mdast
      node before wrapping, rather than wrapping node-by-node as it does
      today — not attempted here since it's pre-existing and out of this
      change's actual scope (`==...==`/line-break rendering).
18. **Done — `::LoadCellGraph{fileId="..."}`, STATIC/Interacting-mode
    rendering only (project README/Efforts pages, via `ProjectView.tsx`).**
    Embeds one load-cell test run's Sensor Data tab widget (summary stats,
    raw/cleaned CSV download buttons, Force vs. Time + Force vs.
    Displacement charts) directly into a document, e.g.:
    ```
    ### Test Results
    ::LoadCellGraph{fileId="bws98xswj2t0i6ltmoec"}
    ```
    - A LEAF directive (`::`, own row, no children) — `fileId` is the run's
      RAW csv vault file id, matching the already-established
      `::file{fileId="..."}`/`::video{fileId="..."}` convention for
      referencing one existing vault file directly by its stable id (as
      opposed to `::gallery{folder="..."}`'s by-NAME lookup, which exists
      because a gallery has no single stable id to reference). An optional
      `title="..."` attribute overrides the embed's heading (defaults to
      the run's own name).
    - **Since 2026-12-03 part of the one Nopal registry**
      (`nopalDirectives.tsx`, see "Two variants" above), so every
      surface knows the name; `ProjectView` no longer passes a registry
      of its own. What follows is why it is a registry entry at all.
    - **A CALLER-REGISTERED directive, deliberately NOT a new
      `OxRenderer.tsx`/`oxmarkdown-core` built-in** like `::gallery`/
      `::video` — unlike those, this is `robustness-core`-specific domain
      knowledge (the one recognized load-cell CSV shape,
      `loadCellSensorData.server.ts`), not a generic markdown-rendering
      concern either copy of `OxRenderer.tsx` (fruits/webapp) has any
      reason to know about. `oxmarkdown/loadCellGraphDirective.tsx`
      (fruits-only) builds a `DirectiveRegistry` entry from a pre-resolved
      `Record<fileId, ResolvedLoadCellGraph>` map, passed into
      `ProjectView`'s own `directives` prop — the same "resolve server-side
      by scanning raw directive occurrences, hand the result down as a
      plain data prop" shape `galleryFolders` already uses
      (`oxmarkdown-core/loadCellGraphDirective.ts` holds the shared,
      vault-agnostic TYPES only, mirroring `galleryDirective.ts`/
      `cardDirective.ts`; the real resolution
      (`resolveLoadCellGraphByFileId`) lives in `robustness-core`, called
      from `project.server.ts`'s `resolveProjectManifest` for every
      `::LoadCellGraph{...}` occurrence found in the README body).
    - Renders via `LoadCellGraphCard.tsx` (fruits), the SAME component the
      Sensor Data tab's own run view uses (extracted from
      `SensorDataView.tsx` rather than duplicated) — minus the cleaned-rows
      table (`showTable`, opt-in, the tab passes it but the directive
      doesn't): a few-hundred-row table dropped into an otherwise-prose
      document is more than "a summary of the data" calls for; download the
      cleaned CSV for the full rows instead.
    - Renders nothing (not an empty box, not an error marker) when the
      fileId doesn't resolve — unknown id, not a recognized load-cell CSV
      shape, or this render context never wired a `loadCellGraphs` map in
      at all. **Deliberately NOT wired into the public/shared Efforts page**
      (`public.newspaper.$folderId.tsx`) — downloading the raw/cleaned CSV
      needs authentication (`/api/vault/download/:fileId`), same
      restriction the Sensor Data tab itself already has, so an unresolved
      embed there just silently renders nothing rather than a broken
      widget.

## Testing convention — verify three things together, never one alone

The core principle: **the editor should almost always represent the
markdown it will produce.** Little should be held as UI-only state that
renders differently from what's exported — an action (click, popover
field, toggle) should write straight to the markdown-backed model, not
layer display-only state on top that could drift from it.

Every check verifies all three legs together, in this order:

1. **Input markdown** — the exact source being loaded/edited.
2. **Rendered editor** — what it actually looks like/produces as DOM.
3. **Output markdown** — what re-serializing the live document produces.

Checking only 1-vs-2 or only 2-vs-3 is exactly the gap that let a real bug
(checklist checkbox rendering disagreeing with what the exported markdown
could actually contain) ship twice before being caught by hand-testing — a
decorator/glyph can render something plausible that export can't
reproduce, or vice versa, and nothing catches it unless both are checked
side by side, every time.

## Related skills

- `graphlog` — GraphLog's `GRAPH.md` skill is the main real-world producer
  of `==highlighted==` text (16, above) today; its daily `graph-log-*.md`
  files are also the main real-world use of the `:ref{...}` directive.
