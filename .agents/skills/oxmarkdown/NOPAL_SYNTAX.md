---
description: How to write OxMarkdown in Nopal — the markdown every Nopal surface reads (Daily Log, Cards, letters, website pages, the Vault, project pages) and every directive of the Nopal variant, with its attributes.
---

# OxMarkdown — the Nopal variant

OxMarkdown is the markdown Nopal saves and reads. A file is always plain
markdown: anything richer is drawn from it when the page is read, and
degrades to readable text in any other editor.

## Two variants, one for all of Nopal

| Variant | What it is | Where it is used |
| --- | --- | --- |
| **base** | CommonMark + GFM, `==highlight==`, and the built-in directives (`file`, `card`, `ref`, `toggle`, `grid`/`col`, `gallery`, `video`, `swatch`, `palette`). | The bare renderer, outside Nopal. |
| **nopal** | Base plus Nopal's directives (`section`, `box`, `button`, `icon`, `line`, `daily-log`, ...). | Every surface in Nopal. |

This page is the **nopal** variant. The Daily Log, a Card, a letter, a
website page, a Vault file, a project page and the public pages all know
the same directive names. There is no directive that is "website only" or
"Daily Log only".

What a surface can differ in is **data**. A directive that points at
something the page cannot load (see "What needs data" below) draws
nothing. It is never an error, and never an "unknown" marker.

## Markdown

Standard CommonMark and GFM: headings, emphasis, links, images, lists,
blockquotes (`>`), code, tables, `~~strikethrough~~`, and task lists
(`- [ ]` / `- [x]`). On top of that:

- `==highlighted==` marks text.
- **Blank lines are literal.** Each blank line between two blocks is one
  row of space (41px). No blank line means no gap; there is no default
  margin to rely on. Write the blank lines you want to see.
- **A single newline inside a paragraph is a line break**, not a space.
- **YAML front matter** (`---` at the top of the file) is metadata and is
  not drawn.
- **Mentions are ordinary links** whose text starts with `@`:
  `[@Casa Verde Remodel](/abc123:projects/Casa Verde Remodel)`. The path
  is `/humanId:folder/path`. A bare `@name` is plain text.
- Raw HTML is passed through as written.

## Directive syntax

```
:name{key="value"}        text directive: inline, mid-sentence
::name{key="value"}       leaf directive: its own line, no body
:::name{key="value"}      container directive: wraps markdown
body
:::
```

- Names are case-sensitive (`::LoadCellGraph`, not `::loadcellgraph`).
- Attribute values are double-quoted. A value cannot contain `"`; there
  is no escape for it.
- **Nesting containers:** the outer fence must be longer than any fence
  inside it. Open the outer one with four colons and close it with four:

  ```
  ::::section{surface="mint"}
  :::box
  Inside the box.
  :::
  ::::
  ```

  Two sibling containers inside a three-colon parent break the parent, so
  use four colons whenever a container holds another container. Leaf and
  text directives never need this.
- A directive missing a required attribute draws nothing.

## Directives at a glance

| Directive | Shape | Variant | What it draws |
| --- | --- | --- | --- |
| `::file` | leaf | base | An attached file: thumbnail or tile, with a caption |
| `::card` | leaf | base | A project's Card in a day of the Daily Log |
| `:ref` | text | base | A citation: who, when, where from |
| `:::toggle` | container | base | A collapsible title and body |
| `:::grid` / `::col` | container / leaf | base | Equal columns side by side |
| `:::gallery` | container | base | A photo grid from the images inside it |
| `::gallery` | leaf | base | A photo grid from a named folder |
| `::video` | leaf | base | A YouTube or vault video |
| `::swatch` / `::palette` | leaf | base | Named colors for the directives below (draw nothing) |
| `:::section` | container | nopal | A full-width band with a background |
| `:::section-title` | container | nopal | An icon, a heading and a line as one header |
| `:::box` | container | nopal | A bordered box; optionally selectable |
| `:::flex` | container | nopal | Its blocks in one row |
| `::button` | leaf | nopal | A link or submit button |
| `::badge` | leaf | nopal | A status pill |
| `::stamp` | leaf | nopal | A postage-stamp illustration |
| `::icon` | leaf | nopal | A named illustration |
| `::svg` | leaf | nopal | An SVG file by path |
| `::line` | leaf | nopal | A hand-drawn line through fixed points |
| `::path` | leaf | nopal | The same, sized and placed separately from its points |
| `:line-word` | text | nopal | A word with a drawn line behind it |
| `::trail` | leaf | nopal | A line through other elements on the page |
| `::waypoint` | leaf | nopal | An invisible point for a trail |
| `::daily-log` | leaf | nopal | One Card from a Daily Log, embedded |
| `::include-ox` | leaf | nopal | Another file's markdown, inline |
| `::LoadCellGraph` | leaf | nopal | A load-cell test run's stats and charts |

## Base directives

### `::file{name="..." fileId="..." contentType="..." caption="..."}`

An attached vault file. The editor writes this when a file is added
(`/files`, or "add file"). An image draws as a thumbnail that opens
larger; anything else draws as a tile that opens the file. `caption` is
markdown.

### `::card{file="..."}`

Marks where a project's Card sits in a day of the Daily Log. The Card's
words live in their own file; `file` is that file's name. Written by "Add
a card", not by hand.

### `:ref{name="..." datetime="..." location="..." human-id="..." verbose="true" origin="seed|seed-noted"}`

An inline citation. `name`, `datetime` (ISO 8601) and `location` (a path
or link back to the source) are required. GraphLog writes these; they are
read-only.

### `:::toggle{collapsed="true" border="..." palette="..."}`

```
:::toggle
The title line

The body, any markdown.
:::
```

The first paragraph is the title; everything after it is the body. Leave
`collapsed` off for an open toggle. `border`/`palette` color the caret
from a swatch.

### `:::grid{columns="N"}` and `::col`

```
:::grid{columns="2"}
Left
::col
Right
:::
```

`::col` starts the next cell. `columns` is 1 to 6 and defaults to the
number of cells. One column on a narrow screen.

### `:::gallery{max-columns="N"}`

```
:::gallery
![Fence line](/api/vault/view/abc)
![Gate](/api/vault/view/def)
:::
```

Ordinary images, drawn as square tiles; the alt text is the caption. One
photo is one column, two to six are two, seven or more are three.
`max-columns` can only lower that (3 is the most).

### `::gallery{folder="..." title="..."}`

The same grid, filled from a folder of the project by name.

### `::video{url="..." fileId="..." orientation="vertical" poster="..." caption="..." contentType="..."}`

Give `url` (a YouTube link) or `fileId` (a video in the vault); `url`
wins if both are there. `orientation` is `horizontal` (16:9) unless
`vertical`. `poster` replaces the still shown before play; `caption` is
markdown.

### `::swatch` and `::palette` — colors

```
::swatch{role="surface" name="mint" light="#E4F2E7" dark="#22352A"}
::swatch{role="color" name="forest" light="#2E6B3F" dark="#9AD3A8"}
::palette{name="calm" surface="mint" color="forest"}
```

- `::swatch{role name light dark}` names one color. All four are
  required. `role` is `surface`, `color`, `border` or `shadow`; the same
  name under two roles is two colors.
- `light` and `dark` are a hex color, `rgb(...)`/`rgba(...)`, or
  `var(--token)`. CSS color words (`red`) are not accepted, and a swatch
  with a bad value is dropped whole.
- `::palette{name surface color border shadow}` bundles one swatch name
  per role under one name. Every role is optional.
- Both must sit at the **top level** of the file, not inside a
  container, and both draw nothing. A later one with the same name wins.
- They are read by the file they are in. A swatch in a file brought in
  with `::include-ox` does not color the page that includes it.

A directive reads a color by name: its own attribute first
(`surface="mint"`), then its `palette="calm"`, then its built-in look. A
name that was never defined is skipped without a mark.

| Directive | Attributes that take a swatch name |
| --- | --- |
| `:::section` | `surface`, `palette` |
| `:::section-title` | `color`, `h-color`, `palette` |
| `:::box` | `surface`, `border`, `palette` |
| `:::toggle` | `border`, `palette` |
| `::line`, `::path`, `:line-word`, `::trail` | `color`, `palette` |
| `::icon` | `primaryColor`, `secondaryColor`, `palette` |

## Nopal directives

### Layout

**`:::section{surface="..." palette="..." list="timeline" margin="N"}`**
A full-width band. With no `surface`/`palette` the page's own background
shows through. `list="timeline"` draws the lists inside as a dotted
timeline. `margin` adds space above and below in rows of 41px
(`margin="2"` is 82px); a negative number pulls the next section closer.

**`:::section-title{icon="..." color="..." h-color="..." palette="..."}`**
A titled header: an icon (an `::icon` name), a real markdown heading, and
usually a `::line` under it. `color` colors everything inside; `h-color`
overrides it for the heading alone. A `::line` inside takes its own
`color`.

```
:::section-title{icon="circle" color="forest"}
## How it works
::line{points="0,0 120,4 240,0" color="forest"}
:::
```

**`:::box{surface="..." border="..." palette="..." margin="N" scale="N" disabled="true"}`**
A bordered box around any markdown. `margin` works as on a section.
`scale` shrinks or grows everything inside (`scale="0.75"`).
`disabled="true"` greys it out.

A box with all three of `form-id`, `select-group` and `value` is
**selectable**: picking it stores `value` under that form and group, and
the other boxes of the same group let go, like radio buttons.

**`:::flex{justify="space-between|flex-start|flex-end|center"}`** Lays
its blocks out in one row. `justify` defaults to `space-between`. For
equal columns use `:::grid`.

### Buttons and badges

**`::button{text="..." href="..." variant="primary|purple|secondary|yellow|outline"}`**
`text` is required; `variant` defaults to `primary`. Three modes:

1. `href` alone: a link.
2. `form-id` + `action`: a button that posts what that form has
   collected, as JSON, to `action`. Wins over `href`.
3. `href` + `form-id` + `select-group`: a link that carries the selected
   box's value as a query parameter, named by `param` (default `value`).

```
:::box{form-id="plan" select-group="tier" value="guide"}
**Guide** — one project
:::

::button{text="Meet with a Guide" href="https://example.com/meet" form-id="plan" select-group="tier" param="plan"}
```

**`::badge{text="..." variant="neutral|success|warning|danger" position="x,y" height="N"}`**
A status pill. `text` is required; `variant` defaults to `neutral`.
`position` places it against the box or section it is in (see
"Positions" below); `height` sets its height in pixels.

### Pictures

**`::stamp{name="coffee|mtn|nopal|quail" rotate="deg" float="left|right|inline" id="..."}`**
A postage-stamp illustration, with its own light and dark artwork.

**`::icon{name="..." size="sm|md|lg|N" position="x,y" primaryColor="..." secondaryColor="..." palette="..." id="..."}`**
A named illustration. Names: `sun-home` (fixed colors), `arrow`,
`circle`, `mountaineer-coffee` (one color, `primaryColor`),
`quail-walking` (two colors). `size` is 20, 32 or 64px by name, or a
number of pixels. Without `position` it sits inline.

**`::svg{src="..." darkSrc="..." width="N" alt="..." float="left|right|inline" id="..."}`**
An SVG file by path, drawn as it is. `src` is required. `darkSrc` is the
file to show in dark mode. Give `alt` when the picture carries meaning.

An `id` on a stamp, icon or svg also makes it a waypoint for a `::trail`.

### Lines

**`::line{points="x,y x,y ..." curve="smooth|straight|bezier" tension="0-1" color="..." palette="..."}`**
A hand-drawn line through the points, in pixels.

Each half of a point is one of:

- a number: a **step** from the previous point (`40,0` moves 40 right);
- a letter and a number: an **anchor** to the container's edge. `L`, `C`,
  `R` for x; `T`, `C`, `B` for y. The number is the inset from that edge:
  `R0` is the right edge, `B10` is 10px up from the bottom, `C5` is 5px
  past center.

Steps and anchors mix freely: `points="L0,B10 C0,B40 R0,B0"`. A lone `|`
lifts the pen, so the next point starts a separate stroke.

**`::path{points="..." width="N|N%" height="N|N%" start="x,y" ...}`** The
same line, with its size and place set apart from its points. `width` and
`height` scale the shape evenly (a `%` is of the container); `start`
places its top-left corner, in the same grammar as one point. Takes
`curve`, `tension`, `color` and `palette` too.

**`:line-word{text="..." points="..." ...}`** Inline. Draws `text` with
the line behind it, sized to the word: an underline or a circle around a
phrase. Takes everything `::path` does. Needs both `text` and `points`.

```
Take the :line-word{text="waterproof jacket" points="L0,B4 R0,B4"}.
```

**`::trail{waypoints="a, b, c" curve="..." tension="..." color="..." palette="..."}`**
A line through other elements on the page, in the order listed, found by
their `id`. Needs at least two that exist; a missing one is skipped. The
trail and its waypoints must sit in the same `:::section`.

**`::waypoint{id="..."}`** An invisible point for a trail, for a spot
where no stamp, icon or svg already has an `id`.

**Positions.** `position="x,y"` on an `::icon` or `::badge` uses the
anchor grammar above for a single point, against the section or box it is
in. An anchor places the matching edge or center of the element:
`R10,C0` puts its right-center 10px in from the container's right-center.

### Embeds

**`::daily-log{date="YYYY-MM-DD" project="..."}`** Embeds that project's
Card from that day. Both are required; the project name is not
case-sensitive.

**`::include-ox{file="./relative/path.md"}`** Draws another file's
markdown in place, with the same directives. The path is relative to the
file that includes it and cannot leave the project. A file that includes
itself is skipped. For a shared footer, write `_footer.md` once and
include it from each page.

**`::LoadCellGraph{fileId="..." title="..."}`** A load-cell test run:
summary numbers, the raw and cleaned CSV, and force-over-time and
force-over-displacement charts. `fileId` is the run's raw CSV file id
(`nopal vault info <path>` prints it). `title` replaces the run's name as
the heading.

## What needs data

Every surface knows every name. These directives also need something
loaded for them, and draw nothing where it is not:

| Directive | Draws on |
| --- | --- |
| `::card` | The Daily Log |
| `::daily-log` | A published website page |
| `::include-ox` | A website page, published or in its Vault preview |
| `::LoadCellGraph` | A project page (signed in) and a letter |
| `::gallery{folder="..."}` | A project page |
| `::file`, `::video{fileId="..."}` | Wherever the reader may open that file |

Two limits of the editor, as opposed to a page being read:

- Swatch colors are applied when a page is read. In the Daily Log's
  editor a directive that names a swatch draws with its built-in look.
- While today's entry is being typed, `:::grid`, `:::gallery`, `::video`,
  `::swatch` and `::palette` show as a placeholder block. The markdown is
  kept as written and draws once the day is read.

## Typing shortcuts

These are the editor's, and never appear in a saved file:

- `@` searches for a page or person and inserts a mention link.
- `/` opens a menu to insert a heading, list, divider or file.
- `[ ] ` at the start of a line makes a checkbox.
- `> ` at the start of a line makes a `:::toggle`; `" ` makes a
  blockquote (saved as an ordinary `>`).

## Checking a file

Inside a Nopal checkout, `lint` reports any directive name outside the
Nopal variant and a few missing required attributes:

```sh
pnpm --dir packages/oxmarkdown-cli start -- lint path/to/file.md
```

Add `--variant=base` to check against the base variant instead.
