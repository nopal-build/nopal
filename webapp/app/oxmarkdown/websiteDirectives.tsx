/**
 * NOT A VARIANT OF ITS OWN (2026-12-03). These directives began on the
 * `/v2` website and are now one part of the single Nopal vocabulary every
 * Nopal surface renders -- see `nopalDirectives.tsx` and
 * `oxmarkdown-core`'s `variants.ts`. A page, route or component never
 * calls `buildWebsiteDirectiveRegistry` itself; it calls
 * `buildNopalDirectiveRegistry`, which builds on this. The "website-page-
 * only" wording below is the history of where each one was first needed,
 * not a rule about where it may be written.
 *
 * `/v2` website-page-only directives, registered via `OxRenderer`'s
 * existing caller-supplied `DirectiveRegistry` mechanism
 * (`directiveRegistry.ts`) — none of these need raw mdast children (unlike
 * `:::grid`/`:::gallery`), so they're plain registry entries scoped to
 * `WebsitePageView`, not new `OxRenderer` core built-ins. Nothing about
 * the shared dot-grid `oxmarkdown.css` identity changes; these only apply
 * where a caller explicitly passes this registry in.
 *
 * STATIC-rendering only, same deliberate scope Grid/Gallery/`::daily-log`'s
 * siblings already established — no Editing-mode preview yet (the Vault's
 * `WebsitePageEditor` doesn't register these), which is an accepted,
 * explicitly deferred follow-up, not an oversight.
 *
 * GOTCHA when hand-authoring pages: a container directive's closing fence
 * must be AT LEAST as long as its own opening fence, and (confirmed by a
 * real parse test against `parseOxDocument`, not just spec-reading) a
 * `:::section{...}` that nests MORE THAN ONE sibling container directive
 * at the same 3-colon length (two `:::box{...}` blocks, a `:::toggle{...}`
 * alongside anything else, or more than one `:::section-title{...}`)
 * breaks: the FIRST nested container's own closing `:::` also incorrectly
 * closes the outer section, silently popping every later "nested" block
 * up to the top level instead. A single nested container is fine at
 * matching length, but the safe, ALWAYS-correct rule is: `:::section{...}`
 * should open with FOUR colons (`::::section{...}`) whenever its body
 * contains any `:::box`/`:::flex`/`:::toggle`/`:::section-title`/other
 * container directive, so its own closing fence can never be ambiguous
 * with a
 * 3-colon one nested inside it. The SAME rule applies recursively to ANY
 * container nesting another at matching length, not just `:::section`
 * itself -- e.g. a `:::box{...}` wrapping a `:::flex{...}` title+price
 * row needs `::::box{...}` too. Leaf directives (`::stamp`, `::icon`,
 * `::button`, `::badge`, `::waypoint`, `::line`, `::path`, `::trail`,
 * `::daily-log`) never open a fence at all, so they never trigger this.
 *
 * Directive vocabulary (first functional pass):
 *   :::section{surface="..." palette="..." list="timeline" margin="N"}
 *     — full-bleed colored band; body renders through the ordinary
 *     pipeline. `surface`/`palette` resolve against the page's own
 *     `::swatch`/`::palette` registry (`oxmarkdown-core`'s
 *     `resolveSwatchRole` — see the "Oxmarkdown Colors" garden seed) --
 *     an OPEN vocabulary the page/theme author defines, not a closed
 *     `mint`/`white` enum anymore (that enum, and the `bg=` spelling, are
 *     retired — a real migration, not a silent compatibility shim; see
 *     the garden seed's round 11). Leaving `surface`/`palette` both unset
 *     shows the page's own resting background through instead, reading
 *     as blended-in/invisible rather than a distinct band. `list` swaps
 *     in a NAMED bullet style for the body's own lists (a small dot +
 *     connecting line for `"timeline"` today) -- a whole pre-designed
 *     look, not a raw color. `margin` adds extra top/bottom breathing
 *     room around the section, as a MULTIPLE of the shared `--ox-grid`
 *     unit (41px today) rather than a raw pixel count -- `margin="2"`
 *     means `2 * 41px` = `82px` (see `parseMarginStyle`, below,
 *     for why that stays token-driven instead of a hardcoded number);
 *     negative values pull an adjacent section closer instead.
 *     Deliberately a themeable-area directive, not a fully bespoke-per-
 *     section one: surface/palette/list/margin are the handful of knobs
 *     worth exposing, not every possible CSS property. Heading COLOR is
 *     deliberately NOT one of them -- a section's own headings just read
 *     the ordinary default text color; reach for `:::section-
 *     title{color="..."}` (below) instead when a heading specifically
 *     needs to stand out.
 *   ::stamp{name="coffee|mtn|nopal|quail" rotate="deg" float="left|right|inline" id="..."}
 *     — a complete, pre-designed postage-stamp graphic (see
 *     `websiteStamps.tsx`); `id` doubles as a waypoint.
 *   ::icon{name="..." size="sm|md|lg|#" id="..." position="x,y"
 *     primaryColor="..." secondaryColor="..." palette="..."} — a bare
 *     named illustration, for inline glyphs or standalone floating
 *     shapes. `size` is one of the three named presets OR a literal pixel
 *     width (see `parseIconSize`'s own comment, below). `position` is
 *     optional -- omit it and the icon renders
 *     inline exactly as it always has; give it an `"x,y"` pair (the SAME
 *     literal-pixel, real-measured-anchor coordinate system
 *     `::line{points="..."}`/`::path{points="..."}` use below -- see
 *     `parseIconPosition`'s own comment for the full story -- anchors and
 *     deltas both work) to absolutely position it INSTEAD, relative to
 *     whatever element it's rendered inside (today: `.website-section-
 *     inner`, for `:::section{...}` -- see `PositionedWebsiteIcon`
 *     (`websiteIcons.tsx`) for why other containers need the same
 *     `position: relative` treatment before this works inside THEM too).
 *     `primaryColor`/`secondaryColor` resolve against the page's own
 *     `::swatch`/`::palette` registry exactly like `:::section{surface=
 *     "..."}`/`::line{color="..."}` above (`oxmarkdown-core`'s
 *     `resolveSwatchRole`, role `"color"`) -- an icon name registered with
 *     NO color support (`websiteIcons.tsx`'s no-color tier, e.g.
 *     `sun-home`) silently ignores both; ONE-color icons (`arrow`,
 *     `circle`, `mountaineer-coffee`) use `primaryColor` only, falling
 *     back to that icon's own built-in default when omitted; TWO-color
 *     icons (`quail-walking`) use both independently, each with its own
 *     default. See `websiteIcons.tsx`'s own header for the full tier
 *     breakdown.
 *   ::svg{src="..." darkSrc="..." width="N" alt="..." float="left|right|
 *     inline" id="..."} — renders an arbitrary, already-designed SVG FILE
 *     verbatim, exactly as `::icon`'s own no-color tier does for a
 *     REGISTERED name (plain `<img src>`, no recoloring, no theming) --
 *     except `src` is a literal path the author gives directly, with no
 *     code-side registry entry needed first. For a genuinely one-off,
 *     page-specific illustration (a hand-designed diagram, chart, or
 *     compound graphic with its own baked-in colors) that will likely
 *     never be reused anywhere else -- reach for `::icon{name="..."}`
 *     instead (`websiteIcons.tsx`) when a glyph IS meant to be reused by
 *     name across pages, or needs `primaryColor`/`secondaryColor`
 *     theming. `width` is an optional literal pixel number; omit it and
 *     the file renders at its own natural intrinsic size (from the SVG's
 *     own `width`/`height`), capped responsively by `.ox-content img`'s
 *     own `max-width: 100%` either way, so a wide illustration never
 *     overflows a narrow mobile viewport even with no `width` given.
 *     `float` defaults to `"inline"` (ordinary flow, same as the file's
 *     own `display`) -- `"left"`/`"right"` float it the SAME way
 *     `::stamp{float="..."}` above already does (plain CSS `float` +
 *     margin, `.website-svg-float-{left,right}`), letting surrounding
 *     paragraph text wrap around it instead of pushing it onto its own
 *     line. `alt` defaults to empty (decorative), but SHOULD be given
 *     here unlike `::icon`/`::stamp` -- an ad-hoc illustration like this
 *     is often substantive content (a diagram, a labeled chart), not
 *     pure decoration. `id` doubles as a waypoint, same as `::icon`/
 *     `::stamp`. Missing `src` renders nothing, same "required attribute
 *     absent" convention `::badge{text="..."}`/`::button{text="..."}`
 *     already use (not a visible placeholder -- that's reserved for a
 *     GIVEN name/id that fails to resolve, a different failure mode).
 *     `darkSrc` (2026-10-26, human ask) is OPTIONAL -- a second SVG file
 *     to show instead under `prefers-color-scheme: dark`, for an
 *     illustration whose baked-in colors need a dark-mode-specific
 *     variant (same idea as `::stamp`'s own light/dark pair, just an
 *     author-supplied path instead of a registered name). Omit it and
 *     `::svg` renders exactly as before, one plain `<img>`, no `<picture>`
 *     wrapper at all. Given, the SAME `<picture>`/`<source media=
 *     "(prefers-color-scheme: dark)">` no-JS swap `::stamp` already uses
 *     takes over (see the `svg` registry entry below) -- `width`/`alt`/
 *     `float`/`id` all still apply to the rendered image either way.
 *   ::waypoint{id="..."} — an invisible anchor for `::trail{waypoints="..."}`
 *     (below) to measure; renders nothing visible on its own. Only needed
 *     when nothing else is already at the spot a trail should pass through
 *     -- `::stamp{id="..."}`/`::icon{id="..."}` already double as waypoints
 *     via their own `id`, no separate `::waypoint` needed alongside one of
 *     those.
 *   :::section-title{icon="..." color="..." h-color="..." palette="..."}
 *     — an icon + a real heading + (usually) a `::line{...}` composed
 *     together as one titled-header unit; see `website.css`'s
 *     `.website-section-title` for the layout. The heading stays real
 *     markdown inside it, so an unaware renderer just shows a plain
 *     heading, no visible artifact. `color` is a BASE text color that
 *     reaches everything inside (ordinary CSS inheritance); `h-color`,
 *     when given, is a MORE SPECIFIC override that wins only for heading
 *     tags — the same "ancestor value vs. a more specific descendant
 *     rule" relationship CSS's own cascade already has, not two
 *     unrelated color slots (see the "Oxmarkdown Colors" garden seed,
 *     round 13). Both resolve against the page's own `::swatch`/
 *     `::palette` registry, same open vocabulary as `:::section{surface=
 *     "..."}` above — `::line{color="..."}` below reads the exact SAME
 *     registry/role now too, so a themed heading and a themed line drawn
 *     alongside it can share one real swatch name and stay in sync (the
 *     OLD `data-website-color`-attribute-selector technique, and the
 *     hardcoded `red`/`green`/`purple` enum both directives used to share,
 *     are retired — see the garden seed's round 14). `color`/`h-color`
 *     do NOT also recolor a `::line{...}` nested alongside it; that's
 *     `::line`'s own, independent `color` attribute (below), since a
 *     bare `::line` needs to work with no `:::section-title` around it
 *     at all — give it the SAME swatch name to make them match on purpose.
 *   ::line{points="x,y x,y ..." curve="smooth|straight|bezier" tension="0-1" color="..." palette="..."}
 *     — the shared wavy-line primitive (`WavyLine.tsx` +
 *     `oxmarkdown-core`'s `buildSplinePath`/`resolveLinePoints`),
 *     fixed-points mode: "a line is drawn from one end to the other" — a
 *     cursor starts at the line's own top-left corner and walks forward,
 *     per-axis, per point, in LITERAL PIXELS (see `oxmarkdown-core`'s
 *     `wavyLine.ts` header for why -- a REVERSED design from an earlier
 *     normalized-then-rescaled-to-container version, which made the same
 *     numbers look different, often distorted, depending on the
 *     container they rendered inside). EACH half of a pair is
 *     independently either:
 *       - a plain number — a DELTA: moves the cursor BY that amount, in
 *         real px, from wherever it already was (cumulative) -- NEVER
 *         rescaled by the container's own size.
 *       - a reference letter + optional number (default offset `0`) —
 *         an ANCHOR, referenced to the container's own REAL measured
 *         edge instead of the previous point (this IS container-size-
 *         dependent, on purpose -- that's what "anchor to an edge"
 *         means): `L`/`C`/`R` (left/center/right) for x, `T`/`C`/`B`
 *         (top/center/bottom) for y. Case-insensitive. Same "inset"
 *         convention as CSS's own `top`/`right`/`bottom`/`left`: `T`/`L`
 *         add AWAY from that edge, `B`/`R` subtract INWARD from that
 *         edge, `C` adds in the ordinary positive-axis direction -- the
 *         offset itself is a literal pixel inset, not a percentage of
 *         the container. E.g. `R0` = exactly the right edge, `B10` = 10
 *         real px up from the bottom, `C5` = 5 real px past center.
 *     Anchors and deltas mix freely, per-axis, at any point (including
 *     the first) — e.g. `points="L0,B10 C5,B40 R0,B0"` is three fully-
 *     anchored points (bottom-left, up near center, exactly bottom-
 *     right); `points="0,T0 c,38"` anchors point 2's x to dead-center
 *     while its y still continues normally as a delta (`0 + 38` real px
 *     down). Pure-delta strings like `points="3,10 58,-8 100,10"` behave
 *     exactly as before — the cursor simply starts at `(0,0)`, so point
 *     1's plain numbers already come out absolute with no special-casing
 *     needed. A literal, standalone `|` is a pen-up BREAK -- the next
 *     point starts a brand-new, visually DISCONNECTED stroke, the same
 *     thing a real SVG `M` (moveto) command means: no line/curve segment
 *     connects the point before a `|` to the point after it. The cursor
 *     does NOT reset at a break (matching SVG's own relative `m dx,dy`)
 *     -- a delta/anchor right after one resolves exactly like it always
 *     would; only whether a segment gets DRAWN changes. E.g.
 *     `points="0,0 40,0 | 0,0 0,40"` draws two separate strokes -- a
 *     horizontal line, then (pen lifted, cursor still at `40,0`) a
 *     vertical one starting from there. Built for tracing real, organic
 *     multi-subpath artwork (a branching illustration, a signature, a
 *     multi-stroke logo, ...) where flattening every subpath into one
 *     continuous curve would draw bogus connecting segments straight
 *     across what should be real gaps -- see `oxmarkdown-core`'s
 *     `wavyLine.ts` header and `buildMultiSplinePath`. The line's own
 *     element is sized to exactly fit the resulting (possibly
 *     multi-stroke) path's bounding box (not the whole containing box),
 *     recomputed on every resize ONLY to re-resolve any anchor letters
 *     against the container's new real size -- plain deltas never
 *     change. `color`/`palette` resolve against the page's own
 *     `::swatch`/`::palette` registry (round 8's cascade,
 *     `oxmarkdown-core`'s `resolveSwatchRole`) — the SAME registry/role
 *     `:::section-title{color="..."}`/`{h-color="..."}` above reads, so a
 *     themed heading and a themed line drawn alongside it can share one
 *     real swatch name and stay in sync on purpose (give both the SAME
 *     name). Resolves to a plain CSS value, set directly via `WavyLine`'s
 *     own `color` prop — omit `color`/leave it unresolved and the line
 *     just inherits whatever `currentColor` resolves to (`WavyLine`'s
 *     default). The SAME primitive's `waypoints` mode (measuring live
 *     `data-waypoint-id` positions instead of fixed points, all
 *     absolute — anchor/delta semantics don't apply there) is what
 *     `::trail{waypoints="..."}` (below) uses instead of fixed `points`.
 *   ::path{points="x,y x,y ..." width="#|#%" height="#|#%" start="x,y" curve="smooth|straight|bezier" tension="0-1" color="..." palette="..."}
 *     — the SAME wavy-line primitive as `::line` above, `points` parsed
 *     with the EXACT SAME delta/anchor grammar, but DECOUPLES the traced
 *     shape's own natural proportions from how big it renders and where
 *     it sits, which `::line` bakes directly into the points themselves
 *     instead. Built for tracing a real, complex SVG shape (see the
 *     "SVG → Points" Scratchpad tool) once, then resizing/repositioning
 *     it freely without re-baking any numbers:
 *       - `width`/`height` (optional, independent of each other) — a
 *         plain number is literal px; a trailing `%` is a percentage of
 *         `::path`'s own real measured container size, resolved fresh on
 *         every real resize (so a `%` value stays genuinely responsive,
 *         unlike anything `::line` can express). ALWAYS a uniform scale
 *         -- the shape's own natural proportions are never independently
 *         stretched per axis. Giving only ONE axis scales the shape so
 *         THAT axis matches the target, with the other following
 *         proportionally; giving BOTH fits inside whichever constrains
 *         more (`object-fit: contain`). Omit both entirely and `points`
 *         renders at its own literal, unscaled size -- identical to
 *         `::line`.
 *       - `start="x,y"` (optional) — the SAME anchor/delta vocabulary as
 *         a single `points="..."` pair, positioning the (possibly-scaled)
 *         shape's own bounding-box top-left corner. Omit it and the shape
 *         renders at wherever its own resolved `points` naturally placed
 *         it (scaling aside).
 *     `points`/`curve`/`tension`/`color`/`palette` all behave exactly as
 *     they do on `::line` -- see that entry above for the full grammar.
 *     See `oxmarkdown-core`'s `fitAndPositionPoints` for the underlying
 *     math.
 *   :line-word{text="..." points="x,y x,y ..." width="#|#%" height="#|#%" start="x,y" curve="smooth|straight|bezier" tension="0-1" color="..." palette="..."}
 *     — a TEXT directive (single colon, inline -- sits mid-sentence in
 *     ordinary prose, e.g. `Take the early :line-word{text="waterproof
 *     jacket" points="..."}.`, the SAME tier as the built-in `:ref{...}`
 *     citation mark in `OxRenderer.tsx`/`refDirective.ts`) -- NOT a leaf/
 *     container directive, so it never opens a fence and never needs its
 *     own line. Wraps `text` in an inline-block, `position: relative` span
 *     and draws the SAME `WavyLine` primitive as `::line`/`::path` behind
 *     it (`z-index: -1`, `website.css`) -- a hand-drawn squiggle/circle
 *     decorating ONE word or short phrase, sized to that word's own real
 *     rendered box. `points`/`width`/`height`/`start`/`curve`/`tension`/
 *     `color`/`palette` all behave EXACTLY like `::path{...}` above (same
 *     optional decoupled-scale/position knobs, same grammar) -- see that
 *     entry for the full details; the only new attribute is `text`, the
 *     literal word/phrase to render (a plain attribute, not bracket-label
 *     content, matching how `::button{text="..."}`/`::badge{text="..."}`
 *     already do it elsewhere in this same registry). Renders nothing at
 *     all if either `text` or a usable `points` is missing.
 *   ::trail{waypoints="p1, p2, p3" curve="smooth|straight|bezier" tension="0-1" color="..." palette="..."}
 *     — the SAME wavy-line primitive as `::line`/`::path` above, but its
 *     points come from LIVE DOM MEASUREMENT instead of any fixed
 *     coordinates: `waypoints` is a comma-separated list of ids, each
 *     referring to some OTHER element's own `data-waypoint-id` elsewhere
 *     on the same page -- a bare `::waypoint{id="..."}` anchor, or `id`
 *     on a `::stamp{...}`/`::icon{...}` (which already carry
 *     `data-waypoint-id` for free -- no separate `::waypoint` needed
 *     alongside one of those). Connects them, IN THE ORDER LISTED, through
 *     each one's own live center point (`getBoundingClientRect`),
 *     re-measured on every real resize -- genuinely different from
 *     `::line`/`::path`'s fixed points, which never look at the DOM at
 *     all. No anchor/delta grammar here (there's nothing to anchor
 *     against but the waypoints themselves); `curve`/`tension`/`color`
 *     behave exactly as they do on `::line` above. Needs at least two
 *     resolvable ids to draw anything; an id with no matching element on
 *     the page is silently skipped, same "missing asset doesn't break the
 *     page" spirit `::icon`'s unregistered-name fallback has, though here
 *     it just means one fewer point rather than a visible placeholder.
 *     Like `::icon{position="..."}`, needs a `position: relative`
 *     ancestor spanning every waypoint it connects to have any visible
 *     effect -- `:::section{...}`'s own body (`.website-section-inner`)
 *     already is, for its first real use; a trail meant to span MULTIPLE
 *     sections needs its own wrapping container with that same treatment,
 *     not yet added anywhere since nothing has needed it yet.
 *   :::box{surface="..." border="..." palette="..." margin="N"
 *     scale="N" form-id="..." select-group="..." value="..."
 *     disabled="true"} — a generic bordered container
 *     (border/radius/padding/background only -- composes with plain
 *     markdown + other directives for everything else, unlike the
 *     now-retired `:::pricing-card{...}`'s own bespoke header/CTA
 *     structure). `surface`/`border`/`palette` resolve against the
 *     page's own `::swatch`/`::palette` registry exactly like
 *     `:::section{surface="..."}` above (`oxmarkdown-core`'s
 *     `resolveSwatchRole`), falling back to the same neutral card look
 *     `:::pricing-card{...}` used to have when neither is given.
 *     `margin="N"` is OPTIONAL and behaves exactly like `:::section
 *     {margin="N"}` above (`parseMarginStyle`, shared by both) --
 *     reintroduced (2026-10-25) on top of an earlier "NO margin of its
 *     own" decision (the "Box Directive + Pricing Card UI Fix" garden
 *     seed, resolved question 5/round 7, which left a box's own vertical
 *     spacing entirely to the author's blank lines, same as every other
 *     block) -- that still holds as the DEFAULT (omit `margin` and
 *     nothing changes), but blank lines alone only ever offer two
 *     spacings between stacked boxes, zero or one full `--ox-grid` unit
 *     (~41px), with nothing in between -- a real reported gap once
 *     price-select boxes on `guides.md` needed a SMALLER, author-tunable
 *     gap on mobile than either option gave. `scale="N"` is ALSO
 *     optional (2026-10-25, same motivating page) -- a plain CSS `zoom`
 *     factor (`scale="0.75"` -> `zoom: 0.75`) applied to the box's
 *     whole rendered subtree, not a retuned `--ox-grid` (see
 *     `parseScaleStyle`, below, for why `zoom` and not that -- several
 *     things, headings' own font-size among them, are fixed px values
 *     that never read `--ox-grid` at all, so only retuning that one
 *     token would shrink spacing while leaving type size unchanged).
 *     Omit it and a box renders at its ordinary 1:1 size, unchanged.
 *     Also a `position: relative` ancestor, the same treatment
 *     `.website-section-inner` already has -- so a `::badge{position=
 *     "..."}` (below) rendered inside one has a real container to
 *     anchor against.
 *     `form-id`/`select-group`/`value`, given ALL THREE together, make
 *     the box SELECTABLE -- clicking (or Space/Enter) writes `value`
 *     into a shared, page-level store under `(form-id, select-group)`
 *     (`websiteForms.tsx`'s `BoxDirective`/`OxRenderer.tsx`'s
 *     `WebsiteFormContext`), radio-style: every other box sharing the
 *     same `form-id`+`select-group` stops showing as selected the
 *     moment one of them is picked. Option 4 ("centralized storage, not
 *     centralized building") of the garden seed's own round 4/6 — a
 *     `::button{form-id="..." action="..."}` (below) elsewhere on the
 *     page reads the SAME store at submit time. Missing any of the
 *     three renders an ordinary, unselectable box, unchanged.
 *     `disabled="true"` (2026-10-25) grays the box out (`opacity: 0.5`,
 *     the same convention `stamps/button.css.ts`'s own `&:disabled`
 *     recipe already uses) and makes clicking/Space/Enter a no-op --
 *     first use: a price-select box on `guides.md` for a plan that isn't
 *     actually available yet. Independent of SELECTABLE above -- a
 *     disabled box still renders its own radio/content layout exactly
 *     like any other selectable one (so it reads as "this option exists,
 *     just not right now," not a totally different box shape), just
 *     inert; a plain, non-selectable box can carry `disabled="true"` too,
 *     though with nothing to disable but the graying itself, since it had
 *     no click behavior to begin with.
 *   :::flex{justify="space-between|flex-start|flex-end|center|..."} —
 *     lays out its own direct block children in a single flex row
 *     (`justify` default `space-between`), e.g. a title heading + a price
 *     paragraph side by side -- the exact layout `:::pricing-card{...}`'s
 *     own header bakes in today, factored out here as its own reusable
 *     primitive. Deliberately the simpler sibling of `:::grid{columns=
 *     "N"}`/`::col` above -- no per-item grouping marker, every direct
 *     child block is its own flex item (see the garden seed's resolved
 *     question 2).
 *   `:::pricing-card{...}` is RETIRED (Effort 4 of the "Box Directive +
 *     Pricing Card UI Fix" garden seed) -- fully superseded by
 *     `:::box{...}`/`:::flex{...}`/`::button{...}` above/below; confirmed
 *     no real published content used it before removal.
 *   ::button{text="..." href="..." variant="primary|purple|secondary|yellow|outline"} —
 *     a standalone CTA link, styled with `stamps/button.css`'s own
 *     `button({ variant })` recipe (the site's ordinary buttons elsewhere
 *     in the app) rather than a bespoke website-only look. `variant`
 *     (default `primary`) picks any of the recipe's own variants —
 *     `purple`/`outline` don't bake in their own padding/display (see
 *     `button.css.ts`'s own comments), so this directive supplies the
 *     same fallback values the Stamps guide's own specimen page already
 *     demonstrates for both, rather than rendering an incomplete-looking
 *     button. The pricing card's own `cta`/`cta-href` render through the
 *     exact same recipe.
 *     Second, mutually-exclusive mode: `::button{text="..." form-id="..."
 *     action="..." variant="..."}` — a real `<button type="button">` that
 *     fires a stateful POST of whatever `form-id`'s own shared store has
 *     collected so far (JSON, to `action`), instead of rendering an `<a>`
 *     that navigates. SAME visual recipe/`variant` set as the `href` mode
 *     — a submit button looks identical to an ordinary CTA link on
 *     purpose (round 6's Effort 0 decision: extend this directive, not a
 *     new name). `form-id`+`action` win if somehow given alongside
 *     `href` too — a simple, deterministic tie-break, not an error.
 *   ::badge{text="..." variant="neutral|success|warning|danger"
 *     position="x,y" height="#"} — a status pill, reusing `stamps/Badge`
 *     (same component the "Draft" preview banner already uses) rather
 *     than a bespoke style. `position`/`height` are optional -- omit both
 *     and the badge renders exactly as it always has, inline in ordinary
 *     flow. Give `position` to absolutely position it instead, the EXACT
 *     SAME literal-pixel anchor/delta grammar `::icon{position="..."}`
 *     uses (`parseIconPosition`, below, reused as-is) -- needs a
 *     `position: relative` ancestor (a `:::box{...}`/`:::section{...}`
 *     body) to have any visible effect. An anchor letter is EDGE/CENTER-
 *     AWARE of the badge's own real, MEASURED size (`websiteBadge.tsx`'s
 *     `PositionedWebsiteBadge`, `oxmarkdown-core`'s
 *     `adjustForElementSize`) -- `position="R10,C0"` puts the badge's own
 *     right-center point flush against the container's right-center
 *     point, no hand-computed offset or `height` needed just to center it
 *     (a real gap this closes -- see the garden seed's resolved question
 *     3 for the OLD hand-math this replaces). `height`, separately, still
 *     SETS the badge's own real rendered CSS height when given (e.g.
 *     `height="20"`) -- now a plain "force this exact visual size" knob,
 *     independent of positioning math.
 *   ::daily-log{date="YYYY-MM-DD" project="..."} — a curated, static embed
 *     of one real daily-log Card, resolved server-side (see
 *     `robustness-core/data/website.server.ts`'s
 *     `resolveWebsiteDailyLogEntries`) since it needs real vault/DB access
 *     `OxRenderer` never has on its own.
 *   ::include-ox{file="./relative/path.md"} — inlines another file's own
 *     markdown, rendered through this SAME directive registry (so a
 *     nav-styled link, an icon, even a nested `::include-ox`, all work
 *     inside the included file exactly like they would inline in the
 *     including page). `file` is resolved RELATIVE TO THE INCLUDING
 *     PAGE'S OWN FOLDER (`./`/`../` supported, clamped so it can never
 *     walk above the website project's own root) — resolved server-side
 *     (see `robustness-core/data/website.server.ts`'s
 *     `resolveWebsiteIncludes`), since it needs real vault/DB access
 *     `OxRenderer` never has on its own. A LEAF directive (`::`, two
 *     colons, no children) despite the author-facing name reading like it
 *     might wrap content — it never has any of its own; the included
 *     file supplies everything. Lets an author hand-write one shared
 *     `_footer.md` and include it at the bottom of every page that wants
 *     one (`:::section{...}\n...\n:::` or a plain `::include-ox{...}`
 *     line both work -- nothing about it is constrained to the bottom of
 *     a page, or to footers specifically), rather than one fixed,
 *     settings-driven footer shape auto-rendered on every page (the OLD
 *     `WebsiteSettings.footer`, removed entirely in favor of this).
 *     **KNOWN, ACCEPTED LIMITATION**: an included file's own
 *     `::swatch{...}`/`::palette{...}` registrations do NOT resolve for
 *     the INCLUDING page's own consuming directives (`oxmarkdown-core`'s
 *     `collectSwatchRegistry` only ever scans the CURRENT document's own
 *     top-level children; the included file renders as a genuinely
 *     separate `<OxRenderer>` instance with its own independent registry
 *     -- see that function's own comment). A "shared `_theme.md`"
 *     doesn't work for colors the way it does for a footer -- define
 *     `::swatch`/`::palette` directly at EACH page's own top level
 *     instead. Confirmed and pinned by `swatchIncludeOx.test.tsx`; see
 *     the "Oxmarkdown Colors" garden seed, round 15/16, for the full
 *     history -- a deliberate, accepted limitation, not a bug to fix.
 */
import type { CSSProperties } from "react";
import type { DirectiveRegistry } from "./directiveRegistry";
import { WebsiteIcon } from "./websiteIcons";
import { WebsiteBadge, toBadgeVariant } from "./websiteBadge";
import { BoxDirective, WebsiteFormButton, WebsiteFormLink } from "./websiteForms";
import { WebsiteStamp } from "./websiteStamps";
import { WavyLine } from "./WavyLine";
import OxRenderer from "../components/OxRenderer";
import { button as stampsButton } from "stamps/button.css";
import { parseLinePoints, type LineCurveKind, type LinePointTokens, type LineSizeSpec } from "oxmarkdown-core";
// No `import "../styles/website.css"` here (unlike fruits' copy) --
// this registry is ONLY ever built by `WebsitePageView`, which is ONLY
// ever reached under `/v2/*` -- see `websiteIcons.tsx`'s own comment for
// why that makes this redundant, and a real repro'd source of an EXTRA
// jump on top of the one this whole change is meant to fix.

const LINE_CURVE_KINDS = ["smooth", "straight", "bezier"] as const;

const WEBSITE_BUTTON_VARIANTS = ["primary", "purple", "secondary", "yellow", "outline"] as const;
type WebsiteButtonVariant = (typeof WEBSITE_BUTTON_VARIANTS)[number];
function toWebsiteButtonVariant(v: string | undefined): WebsiteButtonVariant {
  return (WEBSITE_BUTTON_VARIANTS as readonly string[]).includes(v ?? "")
    ? (v as WebsiteButtonVariant)
    : "primary";
}

/** `purple`/`outline` deliberately don't bake in their own padding/display
 * (see `stamps/button.css.ts`'s own comments -- `purple` is `primary`
 * minus the padding, `outline` brings both display and padding itself) --
 * a plain markdown attribute has no way to supply arbitrary CSS, so a page
 * author picking either still gets a complete-looking button here,
 * matching the exact fallback values the Stamps guide's own specimen page
 * (`maker_.stamps.tsx`'s `BUTTON_VARIANTS`) already demonstrates for both. */
const WEBSITE_BUTTON_VARIANT_STYLE: Partial<Record<WebsiteButtonVariant, CSSProperties>> = {
  purple: { padding: "8px 20px" },
  outline: { padding: "8px 16px", display: "inline-flex" },
};
function toLineCurveKind(v: string | undefined): LineCurveKind {
  return (LINE_CURVE_KINDS as readonly string[]).includes(v ?? "") ? (v as LineCurveKind) : "smooth";
}

const SIZE_ATTR_PATTERN = /^(-?\d*\.?\d+)(%)?$/;

/** `::path{width="..."}`/`::path{height="..."}` -- a plain number is
 * literal px, a trailing `%` is a percentage of `::path`'s own real
 * measured container size (`WavyLine.tsx`'s `resolveLineSize` resolves
 * the actual number against that real size, on every resize). Returns
 * `undefined` for an absent/unparseable attribute -- `::path` with no
 * `width`/`height` given at all renders `points` at its own literal,
 * unscaled size, identical to `::line` (see `oxmarkdown-core`'s
 * `fitAndPositionPoints`). */
function parseSizeAttr(raw: string | undefined): LineSizeSpec | undefined {
  if (!raw) return undefined;
  const match = SIZE_ATTR_PATTERN.exec(raw.trim());
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return undefined;
  return match[2] ? { kind: "percent", value } : { kind: "px", value };
}

// `ACCENT_COLOR_VARS`/`toAccentColorVar` (the hardcoded `red`/`green`/
// `purple` -> `--website-accent-*`/`--purple` lookup every color-reading
// directive here used to share) is RETIRED -- round 14 of the "Oxmarkdown
// Colors" garden seed. `color=`/`palette=` on every directive below now
// resolve through the same open, page-defined `::swatch`/`::palette`
// registry instead (`resolveSwatchRole`, supplied on `DirectiveRenderProps`
// -- see `OxRenderer.tsx`'s `boundResolveSwatchRole`), so a themed heading
// and a themed line drawn alongside it share one real swatch name instead
// of two independently-hardcoded enums that happened to agree.

/** `::trail{waypoints="p1, p2, p3"}` -- splits on commas and trims each
 * id, so both `"p1,p2,p3"` and `"p1, p2, p3"` work; drops any empty
 * entries (a stray leading/trailing/doubled comma). Each id refers to a
 * `data-waypoint-id` value some OTHER element in the page already carries
 * -- `::waypoint{id="..."}` itself (an invisible anchor with no other
 * purpose), or `id` on `::stamp{...}`/`::icon{...}` (which double as
 * waypoints for free, no separate `::waypoint` needed alongside one of
 * those). Order matters -- the trail connects them in the order listed
 * here, not document/DOM order. */
function parseWaypointIds(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map((id) => id.trim()).filter(Boolean);
}

/** `::icon{position="x,y"}` -- reuses `::line{points="x,y x,y ..."}`'s
 * PARSING grammar (`parseLinePoints`, `oxmarkdown-core`'s `wavyLine.ts`:
 * each half a plain delta number or an `L`/`C`/`R` (x) / `T`/`C`/`B` (y)
 * anchor letter) AND, now, its resolved coordinate SYSTEM too -- literal,
 * stable PIXELS, resolved against `WebsiteIcon`'s own REAL measured
 * container size (`websiteIcons.tsx`'s `PositionedWebsiteIcon`), exactly
 * like `::line{points="..."}`/`::path{points="..."}` already resolve
 * every point they're given. This file only parses+validates down to a
 * single token here; `WebsiteIcon` does the actual real-pixel resolution
 * itself (it's the one with a DOM node to measure).
 *
 * USED TO resolve against a fixed nominal `0-100` (x) / `0-40` (y) box
 * instead, turned directly into a plain CSS percentage -- the reasoning
 * at the time was that a SINGLE point has no multi-point "shape" for x/y
 * to distort by scaling independently the way a multi-point line would,
 * so there seemed to be no "funky at different sizes" problem to fix the
 * same way `::line` needed. That missed a real, reported confusion: a
 * percentage-based single point still means "the same authored number is
 * a different real distance in every differently-sized container" --
 * NOT shape distortion, but the exact same "the numbers don't mean what
 * they look like they mean" problem in spirit, and genuinely confusing
 * for an author who'd already learned `::line`'s own literal-pixel
 * convention and reasonably expected `::icon{position="R10,T0"}` to mean
 * the same thing `::line{points="R10,T0"}` would.
 *
 * Which point of the icon itself an anchor letter describes is now EDGE/
 * CENTER-AWARE, not always the top-left corner -- `R0,T0` puts the icon's
 * own top-RIGHT corner at the container's top-right corner, `C0,C0` puts
 * its own CENTER at the container's center, etc. (see `websiteIcons.tsx`'s
 * `PositionedWebsiteIcon`, which measures the icon's own real rendered
 * size and runs it through `oxmarkdown-core`'s `adjustForElementSize` --
 * no more hand-nudging `x`/`y` by half the icon's own size to fake
 * centering, a real gap this closes). A plain DELTA coordinate (no anchor
 * letter) still means "top-left corner," unchanged -- there's no edge to
 * align without an anchor ref to say which one. Returns `undefined` for
 * an absent/unparseable `position` -- the caller
 * then renders exactly as it always did (ordinary inline flow), matching
 * `::icon{...}`'s own "no position given = unchanged" contract. A bare
 * `|` (pen-up BREAK -- see `oxmarkdown-core`'s `LinePointsEntry`) makes
 * no sense for a SINGLE point, so it's rejected the same as any other
 * unparseable input. */
function parseIconPosition(raw: string | undefined): LinePointTokens | undefined {
  const tokens = parseLinePoints(raw);
  if (tokens.length !== 1 || tokens[0] === "break") return undefined;
  return tokens[0];
}

/** `::icon{size="sm|md|lg|#"}` -- `sm`/`md`/`lg` are the named presets
 * (`websiteIcons.tsx`'s `SIZE_PX`); anything else that parses as a plain
 * finite number is a literal pixel width instead, same "named preset OR a
 * raw pixel number" shape `:::section{margin="N"}` and `::path{width="..."}`
 * already use elsewhere in this file. Falls back to `"md"` for anything
 * else (missing, empty, or unparseable). */
function parseIconSize(raw: string | undefined): "sm" | "md" | "lg" | number {
  if (raw === "sm" || raw === "lg") return raw;
  const px = Number(raw);
  if (raw && Number.isFinite(px)) return px;
  return "md";
}

/** `:::section{margin="N"}`/`:::box{margin="N"}` -- `N` MULTIPLIES the
 * shared `--ox-grid` token (oxmarkdown.css, 41px today -- the same
 * single-source-of-truth vertical-rhythm unit every other spacing
 * decision across OxMarkdown already derives from) to get a real
 * `margin-top`/`margin-bottom` in px, e.g. `margin="2"` -> `2 * 41px` =
 * `82px`. `N` is NOT restricted to whole numbers -- `margin="0.5"` ->
 * `20.5px` works fine, for whenever a full grid unit is too coarse (the
 * `:::box{...}` case this was extended for, below: blank-line-only
 * spacing between stacked boxes only ever offers "0" or "~41px," nothing
 * in between). Reads the token via a plain CSS `calc()` in an inline
 * style rather than computing a literal pixel number here in JS, so a
 * block's own margin stays correct even if `--ox-grid` itself is ever
 * retuned (a caller-supplied `oxmarkdown/theme.ts` override, or a future
 * grid-size change) -- matches this whole codebase's own standing
 * preference for reading a shared token over hardcoding its current
 * value. Applies to BOTH top and bottom symmetrically (a single knob for
 * "extra breathing room around this block," not independent per-side
 * control) -- negative numbers work fine too (pulls an adjacent block
 * closer, even overlapping, via ordinary CSS margin math). Returns
 * `undefined` for an absent/unparseable `margin` -- the caller then
 * renders with its own ordinary default spacing, unchanged. Shared by
 * `section`/`box` below rather than two copies of the same formula --
 * nothing else about either directive's own styling overlaps, this is
 * purely the one formula both happen to want verbatim. */
function parseMarginStyle(raw: string | undefined): CSSProperties | undefined {
  const multiplier = Number(raw);
  if (!Number.isFinite(multiplier)) return undefined;
  const margin = `calc(${multiplier} * var(--ox-grid, 41px))`;
  return { marginTop: margin, marginBottom: margin };
}

/** `:::box{scale="N"}` -- scales the box's ENTIRE rendered subtree via
 * a literal CSS `zoom` factor (`scale="0.75"` -> `zoom: 0.75`, 75% of
 * ordinary size), not just a retuned `--ox-grid`. `--ox-grid`-derived
 * line-heights/paddings/spacer-heights/checkbox-sizes are only PART of
 * what a visually smaller box needs smaller -- several things that make
 * up the overall "feel" of a block's own typography (every heading's own
 * fixed-px `font-size`, `.ox-content`'s own base `font-size: 1.2rem`)
 * never read `--ox-grid` at all, so overriding that ONE custom property
 * locally would shrink the LINE SPACING/padding/gutters but leave
 * headings/body text exactly their ordinary size -- an inconsistent mix,
 * not the uniformly-smaller box the name promises. `zoom` sidesteps that
 * entirely: it re-renders the WHOLE subtree as though laid out at a
 * different pixel density, so literally every px-based value inside
 * (font-size, line-height, padding, margin, border-width, background-
 * size, ...) scales together automatically, with ZERO CSS changes needed
 * anywhere else in this stylesheet. Nested scales COMPOUND for free too
 * (a `scale="0.5"` box inside an ancestor already at `zoom: 0.5`
 * renders at a net 25%) -- an emergent property of how browsers already
 * implement `zoom`, not something this function computes by hand the way
 * `parseMarginStyle` above has to for its own `calc()` formula. Every
 * JS-measured feature elsewhere in this file (`::icon{position=...}`,
 * `::badge{position=...}`, `WavyLine`) already reads
 * `getBoundingClientRect()`/`ResizeObserver` sizes that come back
 * PRE-ZOOMED from the browser itself, so none of them need any special-
 * casing to cooperate with a zoomed ancestor. Returns `undefined` for an
 * absent/unparseable/non-positive value (zero or negative zoom is
 * meaningless) -- the caller then renders at its own ordinary 1:1 size,
 * unchanged. */
function parseScaleStyle(raw: string | undefined): CSSProperties | undefined {
  const scale = Number(raw);
  if (!Number.isFinite(scale) || scale <= 0) return undefined;
  return { zoom: scale };
}

/** `::badge{height="20"}` -- a plain literal pixel height, SET on the
 * badge's own real rendered box (see `websiteBadge.tsx`'s `WebsiteBadge`
 * for how, not just documented) so an author's by-hand centering math
 * (`T-10` = half of `20`) stays trustworthy. Returns `undefined` for an
 * absent/unparseable value -- the badge then keeps its own natural
 * height, same "no value given = unchanged" contract `::icon`'s own
 * optional attributes already use. */
function parseBadgeHeight(raw: string | undefined): number | undefined {
  const height = Number(raw);
  return raw && Number.isFinite(height) ? height : undefined;
}

export type WebsiteDailyLogEntry = {
  projectName: string;
  date: string;
  content: string;
};

/** Same key format used on both the resolving (server) and rendering
 * (here) sides — keep in sync by hand with `website.server.ts`'s
 * `resolveWebsiteDailyLogEntries` (same webapp/robustness-core split
 * convention the rest of OxMarkdown's directive rendering already
 * follows). Lowercases the project name so a page author's exact
 * capitalization in `project="..."` doesn't have to match the vault
 * folder's own capitalization exactly. */
export function dailyLogEntryKey(date: string, project: string): string {
  return `${date}::${project.trim().toLowerCase()}`;
}

// `SECTION_BG_CLASS` (the hardcoded `mint`/`white` -> precompiled
// className lookup `:::section{bg="..."}` used to read) is RETIRED --
// round 14 of the "Oxmarkdown Colors" garden seed. `surface=`/`palette=`
// now resolve through the page's own open `::swatch`/`::palette`
// registry instead (see the `section` registry entry below).

export function buildWebsiteDirectiveRegistry(opts: {
  dailyLogEntries: Record<string, WebsiteDailyLogEntry>;
  /** Resolved `::include-ox{file="..."}` references -- see
   * `website.server.ts`'s `resolveWebsiteIncludes`. Keyed by the literal
   * `file="..."` attribute string (not an absolute path), each value the
   * included file's own already-frontmatter-stripped markdown body.
   * Defaults to `{}` so existing callers that don't pass it don't break. */
  includes?: Record<string, string>;
  /** Forces `::stamp{...}`'s AND `::svg{darkSrc="..."}`'s light/dark asset
   * pick, bypassing their own `<picture>`/`<source media="...">`
   * OS-driven selection -- see `WebsiteStamp`'s own `forcedScheme` comment
   * (`websiteStamps.tsx`) for why that needs an explicit override instead
   * of a CSS trick (the `svg` registry entry below does the exact same
   * thing inline, with no separate component to hold the comment). Always
   * undefined here (webapp has no preview toggle) -- kept for parity
   * with fruits' copy since this function's shape is meant to stay
   * identical. */
  forcedScheme?: "light" | "dark";
  /** The rest of the Nopal vocabulary (`nopalDirectives.tsx`), folded into
   * this same registry object so a file drawn through `::include-ox{...}`
   * or a Card drawn through `::daily-log{...}` knows every name the page
   * around it does. An entry here never replaces one of this file's own. */
  extend?: DirectiveRegistry;
}): DirectiveRegistry {
  const includes = opts.includes ?? {};
  // Builds `include-ox`'s OWN handler for one step of the include CHAIN
  // so FAR (every `file` already an ancestor of this exact render --
  // i.e. currently in the middle of being rendered, however many hops
  // up) -- real cycle detection, not just a side effect of
  // `resolveWebsiteIncludes` only ever resolving ONE level deep from the
  // entry page today. That shallow resolution already happens to make a
  // MUTUAL two-file cycle (a.md includes b.md, b.md includes a.md)
  // harmless on its own -- the second file's own `file="..."}` was never
  // a key in `includes` to begin with, since only the ENTRY page's body
  // was ever scanned -- but a DIRECT self-reference (a file including
  // itself, or any chain that loops back to a file already being
  // rendered) genuinely recurses forever without this: `includes` is one
  // shared, unconditional lookup table, so re-encountering the same
  // `file="..."` while rendering ITS OWN resolved content would resolve
  // successfully again, nest another `OxRenderer`, hit the same
  // directive again, forever. This guard is also what makes the system
  // correct independent of today's one-level-deep resolution -- if
  // `resolveWebsiteIncludes` ever became recursive (to support e.g. a
  // footer that itself includes a shared partial), a REAL multi-hop
  // cycle would become reachable, and this is what would still catch it.
  //
  // Scoped to one render BRANCH (a fresh `chain` array per nested call,
  // not one mutable Set shared across the whole page) -- the SAME file
  // included from two separate, unrelated places on one page is fine;
  // only a genuine ancestor cycle trips this. Keyed by the raw `file="..."`
  // string, same as `includes` itself -- two different relative spellings
  // that happen to resolve to the same physical file (e.g. `./x.md` from
  // one page vs. `../x.md` from a nested one) won't be caught as the same
  // ancestor, but that's moot under today's one-level resolution anyway
  // (see above) and not worth the extra bookkeeping until it stops being
  // moot.
  function includeOxHandler(chain: readonly string[]) {
    return ({ attrs }: { attrs: Record<string, string> }) => {
      const file = attrs.file;
      if (!file) return null;
      if (chain.includes(file)) return null;
      const content = includes[file];
      // Unresolved (bad/missing relative path, or the referenced file no
      // longer exists) renders nothing -- same fail-soft convention
      // `::daily-log{...}`/`::gallery{folder="..."}` already use.
      if (!content) return null;
      // `directives={...}` -- THIS SAME registry, recursively, so the
      // included file's own directives (nav-styled links, icons, a
      // nested `::include-ox` of its own, ...) resolve exactly like they
      // would inline in the including page -- except `include-ox` itself
      // is swapped for a fresh handler carrying the EXTENDED chain, so a
      // cycle is caught no matter how many hops deep it loops back.
      // `className` matches `WebsitePageView`'s own outer `OxRenderer`
      // call exactly (suppress the dot-grid background + literal `#`
      // heading marks) so the included content blends into the page
      // seamlessly instead of reading as its own nested editing-surface
      // card (contrast `::daily-log{...}`'s OWN nested `OxRenderer`
      // above, which deliberately omits this -- that one renders inside
      // its own visually-distinct bordered embed box, not meant to blend
      // in).
      return (
        <OxRenderer
          markdown={content}
          directives={{ ...registry, "include-ox": includeOxHandler([...chain, file]) }}
          className="ox-no-heading-marks ox-no-dots website-page-ox"
        />
      );
    };
  }

  // Named (not an inline `return { ... }`) so `include-ox`'s own handler
  // (defined above, but only ever INVOKED later at render time) can
  // close over this SAME object to spread into each nested call's own
  // registry. This works despite `includeOxHandler` being defined BEFORE
  // `registry` is fully assigned below, since closures only need the
  // variable to exist by the time they're actually CALLED, not defined.
  const registry: DirectiveRegistry = {
    ...opts.extend,

    section({ attrs, children, resolveSwatchRole }) {
      const surface = resolveSwatchRole({ role: "surface", explicit: attrs.surface, palette: attrs.palette });
      return (
        <section
          className="website-section"
          data-website-list={attrs.list || undefined}
          style={{ ...parseMarginStyle(attrs.margin), background: surface }}
        >
          <div className="website-section-inner">{children}</div>
        </section>
      );
    },

    stamp({ attrs }) {
      const rotate = Number(attrs.rotate);
      const float = attrs.float === "left" || attrs.float === "right" ? attrs.float : "inline";
      return (
        <WebsiteStamp
          name={attrs.name ?? ""}
          rotate={Number.isFinite(rotate) ? rotate : 0}
          float={float}
          waypointId={attrs.id}
          forcedScheme={opts.forcedScheme}
        />
      );
    },

    icon({ attrs, resolveSwatchRole }) {
      const size = parseIconSize(attrs.size);
      return (
        <WebsiteIcon
          name={attrs.name ?? ""}
          size={size}
          waypointId={attrs.id}
          position={parseIconPosition(attrs.position)}
          primaryColor={resolveSwatchRole({ role: "color", explicit: attrs.primaryColor, palette: attrs.palette })}
          secondaryColor={resolveSwatchRole({ role: "color", explicit: attrs.secondaryColor, palette: attrs.palette })}
        />
      );
    },

    svg({ attrs }) {
      if (!attrs.src) return null;
      const width = Number(attrs.width);
      const float = attrs.float === "left" || attrs.float === "right" ? attrs.float : "inline";
      const floatClass = float === "inline" ? "" : ` website-svg-float-${float}`;
      const style = attrs.width && Number.isFinite(width) ? { width, height: "auto" } : undefined;
      // Picks the light src directly, same as always, UNLESS the Vault
      // editor's own preview toggle forces dark -- see `forcedScheme`'s own
      // comment above (the exact same reasoning `WebsiteStamp` documents
      // for why `<source media="...">` can't be overridden by CSS).
      const src = opts.forcedScheme === "dark" && attrs.darkSrc ? attrs.darkSrc : attrs.src;
      const img = (
        <img
          src={src}
          alt={attrs.alt ?? ""}
          className={`website-svg${floatClass}`}
          style={style}
          data-waypoint-id={attrs.id || undefined}
        />
      );
      // No `darkSrc` given (the overwhelming majority of `::svg` uses
      // today) -- or a forced preview scheme already picked a side above --
      // renders the exact same bare `<img>` as before `darkSrc` existed at
      // all, zero markup change. Only a REAL public page with a `darkSrc`
      // gets the `<picture>` wrapper -- the browser's own media-query
      // engine, not React, decides which `src` paints, so there's no
      // hydration mismatch risk either.
      if (!attrs.darkSrc || opts.forcedScheme) return img;
      return (
        <picture>
          <source srcSet={attrs.darkSrc} media="(prefers-color-scheme: dark)" />
          {img}
        </picture>
      );
    },

    waypoint({ attrs }) {
      // Invisible anchor — the (not-yet-built) wavy connector overlay
      // measures this element's live position via `data-waypoint-id`, the
      // same attribute `::stamp`/`::icon` can also carry. Renders nothing
      // visible on its own.
      return <span className="website-waypoint" aria-hidden="true" data-waypoint-id={attrs.id || undefined} />;
    },

    "section-title"({ attrs, children, resolveSwatchRole }) {
      // `color` is a BASE text color (ordinary CSS inheritance reaches
      // everything inside, including the heading); `h-color`, when given,
      // is a MORE SPECIFIC override that wins only for heading tags -- see
      // the private `--website-section-title-h-color` custom property +
      // `website.css`'s own `:is(h1, ..., h6)` rule reading it (round 13 of
      // the "Oxmarkdown Colors" garden seed). Falls back to `color`'s own
      // resolved value when `h-color` isn't given, so a bare `color="..."`
      // alone still reaches the heading too, matching today's real default.
      const color = resolveSwatchRole({ role: "color", explicit: attrs.color, palette: attrs.palette });
      const hColor = resolveSwatchRole({ role: "color", explicit: attrs["h-color"], palette: attrs.palette });
      return (
        <div
          className="website-section-title"
          style={{ color, "--website-section-title-h-color": hColor ?? color } as CSSProperties}
        >
          {attrs.icon && <WebsiteIcon name={attrs.icon} size="md" />}
          {children}
        </div>
      );
    },

    line({ attrs, resolveSwatchRole }) {
      const points = parseLinePoints(attrs.points);
      if (points.length < 2) return null;
      const tension = attrs.tension ? Number(attrs.tension) : undefined;
      return (
        <WavyLine
          mode="points"
          points={points}
          curve={toLineCurveKind(attrs.curve)}
          tension={Number.isFinite(tension) ? tension : undefined}
          color={resolveSwatchRole({ role: "color", explicit: attrs.color, palette: attrs.palette })}
          className="website-line"
        />
      );
    },

    path({ attrs, resolveSwatchRole }) {
      const points = parseLinePoints(attrs.points);
      if (points.length < 2) return null;
      const tension = attrs.tension ? Number(attrs.tension) : undefined;
      // `start` is always exactly ONE point -- a bare `|` (pen-up BREAK)
      // makes no sense there, so it's rejected the same as any other
      // unparseable value.
      const startToken = parseLinePoints(attrs.start)[0];
      const start = startToken && startToken !== "break" ? startToken : undefined;
      return (
        <WavyLine
          mode="points"
          points={points}
          targetWidth={parseSizeAttr(attrs.width)}
          targetHeight={parseSizeAttr(attrs.height)}
          start={start}
          curve={toLineCurveKind(attrs.curve)}
          tension={Number.isFinite(tension) ? tension : undefined}
          color={resolveSwatchRole({ role: "color", explicit: attrs.color, palette: attrs.palette })}
          className="website-path"
        />
      );
    },

    "line-word"({ attrs, resolveSwatchRole }) {
      const points = parseLinePoints(attrs.points);
      if (points.length < 2 || !attrs.text) return null;
      const tension = attrs.tension ? Number(attrs.tension) : undefined;
      const startToken = parseLinePoints(attrs.start)[0];
      const start = startToken && startToken !== "break" ? startToken : undefined;
      return (
        // `zIndex: 0` (NOT just `position: relative`) is load-bearing --
        // it's what makes THIS span its own stacking context. Without it,
        // `.website-line-word`'s own `z-index: -1` (see `website.css`) has
        // no local context to sink behind and instead escapes all the way
        // up to the nearest ANCESTOR that does establish one -- which for
        // an inline word sitting mid-paragraph is arbitrarily far up the
        // tree, painting the line below that far-away ancestor's own
        // opaque background (i.e. fully invisible) rather than just
        // behind this word's own text. Confirmed by direct pixel sampling:
        // the DOM/layout was already 100% correct (real path `d`, real
        // position, real resolved stroke color) but literally zero pixels
        // painted on screen until this was added.
        <span style={{ position: "relative", zIndex: 0, display: "inline-block" }}>
          {attrs.text}
          <WavyLine
            mode="points"
            points={points}
            targetWidth={parseSizeAttr(attrs.width)}
            targetHeight={parseSizeAttr(attrs.height)}
            start={start}
            curve={toLineCurveKind(attrs.curve)}
            tension={Number.isFinite(tension) ? tension : undefined}
            color={resolveSwatchRole({ role: "color", explicit: attrs.color, palette: attrs.palette })}
            className="website-line-word"
          />
        </span>
      );
    },

    trail({ attrs, resolveSwatchRole }) {
      const waypointIds = parseWaypointIds(attrs.waypoints);
      if (waypointIds.length < 2) return null;
      const tension = attrs.tension ? Number(attrs.tension) : undefined;
      return (
        <WavyLine
          mode="waypoints"
          waypointIds={waypointIds}
          curve={toLineCurveKind(attrs.curve)}
          tension={Number.isFinite(tension) ? tension : undefined}
          color={resolveSwatchRole({ role: "color", explicit: attrs.color, palette: attrs.palette })}
          className="website-trail"
        />
      );
    },

    box({ attrs, children, resolveSwatchRole }) {
      const surface = resolveSwatchRole({
        role: "surface",
        explicit: attrs.surface,
        palette: attrs.palette,
        fallback: "var(--color-surface-card)",
      });
      const border = resolveSwatchRole({
        role: "border",
        explicit: attrs.border,
        palette: attrs.palette,
        fallback: "var(--color-surface-border)",
      });
      return (
        <BoxDirective
          style={{
            background: surface,
            borderColor: border,
            ...parseMarginStyle(attrs.margin),
            ...parseScaleStyle(attrs.scale),
          }}
          formId={attrs["form-id"]}
          selectGroup={attrs["select-group"]}
          value={attrs.value}
          disabled={attrs.disabled === "true"}
        >
          {children}
        </BoxDirective>
      );
    },

    flex({ attrs, children }) {
      return (
        <div className="website-flex" style={{ justifyContent: attrs.justify || "space-between" }}>
          {children}
        </div>
      );
    },

    button({ attrs }) {
      if (!attrs.text) return null;
      const variant = toWebsiteButtonVariant(attrs.variant);
      // `stamps/button.css`'s own recipe -- see this file's header comment
      // for why the `::button` directive uses the site's ordinary button
      // look instead of a bespoke one. `textDecoration: "none"` inline --
      // the recipe is applied polymorphically to `<button>`/`<a>`/`<Link>`
      // across the app and never bakes in an anchor-specific reset itself
      // (same convention `v2.tsx`'s own nav `<Link>` already uses).
      // `website-button-link` -- see `oxmarkdown.css`'s own `.ox-content a`
      // rule (and `website.css`'s comment on this class) for why a plain
      // recipe class alone isn't enough on an `<a>` here: a REAL BUG, not
      // just belt-and-suspenders (confirmed via a real render, not just
      // CSS-reading) -- `.ox-content a`'s own `color` rule is MORE specific
      // than the recipe's own plain class and was winning the cascade
      // regardless of variant. Shared across BOTH of this directive's two
      // mutually-exclusive modes (round 6's Effort 0 decision: extend
      // `::button`, not a new directive name) -- a submit button looks
      // identical to an ordinary CTA link on purpose.
      const className = `${stampsButton({ variant })} website-button-link`;
      const style = { textDecoration: "none", ...WEBSITE_BUTTON_VARIANT_STYLE[variant] };

      // Mode 2: `form-id`+`action` -- fires a stateful POST via the shared
      // `WebsiteFormContext` store (see `websiteForms.tsx`'s
      // `WebsiteFormButton`), never navigates. Checked FIRST -- if both
      // this and `href` are somehow given, `form-id`/`action` wins, a
      // simple deterministic tie-break rather than rendering nothing.
      if (attrs["form-id"] && attrs.action) {
        return (
          <WebsiteFormButton
            text={attrs.text}
            className={className}
            style={style}
            formId={attrs["form-id"]}
            action={attrs.action}
          />
        );
      }

      // Mode 3: `href` + `form-id` + `select-group` (no `action`) -- still
      // a navigating `<a>`, but with whatever's currently selected in
      // that `(form-id, select-group)` appended as a query param (see
      // `websiteForms.tsx`'s `WebsiteFormLink`) -- e.g. a shared "Meet
      // with a Guide" button carrying the selected pricing plan through
      // to a Calendly link. Checked before Mode 1 so a bare `href` alone
      // (no `form-id`/`select-group`) still falls through unchanged.
      // `param` defaults to `"value"` if omitted, same "degrade
      // gracefully, don't error" convention as every other optional
      // attribute here.
      if (attrs["form-id"] && attrs["select-group"] && attrs.href) {
        return (
          <WebsiteFormLink
            text={attrs.text}
            className={className}
            style={style}
            href={attrs.href}
            formId={attrs["form-id"]}
            selectGroup={attrs["select-group"]}
            param={attrs.param || "value"}
          />
        );
      }

      // Mode 1 (original): a standalone CTA link.
      if (!attrs.href) return null;
      return (
        <a className={className} href={attrs.href} style={style}>
          {attrs.text}
        </a>
      );
    },

    badge({ attrs }) {
      if (!attrs.text) return null;
      return (
        <WebsiteBadge
          text={attrs.text}
          variant={toBadgeVariant(attrs.variant)}
          position={parseIconPosition(attrs.position)}
          height={parseBadgeHeight(attrs.height)}
        />
      );
    },

    "daily-log"({ attrs }) {
      const date = attrs.date;
      const project = attrs.project;
      if (!date || !project) return null;
      const entry = opts.dailyLogEntries[dailyLogEntryKey(date, project)];
      // Unresolved (typo'd date/project, or that day never got a Card for
      // that project) renders nothing — same fail-soft convention
      // `::gallery{folder="..."}` already uses for an unresolved folder.
      if (!entry) return null;
      return (
        <div className="website-daily-log-embed">
          <div className="website-daily-log-embed-header">
            <span className="website-daily-log-embed-project">{entry.projectName}</span>
            <span className="website-daily-log-embed-date">{entry.date}</span>
          </div>
          {/* The Card is Nopal markdown like the page around it, so it
              gets this same registry -- less `daily-log` itself: a Card
              that embeds its own day would draw itself without end. */}
          <OxRenderer markdown={entry.content} directives={{ ...registry, "daily-log": () => null }} />
        </div>
      );
    },

    "include-ox": includeOxHandler([]),
  };
  return registry;
}
