---
name: vault
description: Nopal Vault — the file browser at /vault, its root folders (daily-logs, projects, personal, org), folder types (project-n02, website, project-n03, kanban-garden, skills/syncs/graph/letters, sync connectors), Sharing Roles, project status and file references. Use when working on vault routes or data, a project-n03 project (camps, side-quests, cards, the /project-n03 page), or a kanban-garden board (nopal garden, the org Projects board).
---

The vault is where a human (user) goes to find their files. It's a GitHub-style file browser: a cached folder tree on the left, and a main view showing either a folder's contents (folders + files in a table, with README.md rendered below when present) or a single file (markdown rendered, images/videos displayed inline).

URL: /vault (`fruits/app/routes/vault.tsx`)
URL state: `?folder=<folderId>` or `?file=<fileId>`; neither → root view.

The vault terminology:
- Card: Markdown file
- File Tree: the left-hand hierarchical view of folders + files
- Folder view: how we display the contents of a folder
- File view: how we display the contents of a file

## Vault Root Folders

The root of the vault holds only locked, system-provisioned folders — humans cannot create, rename, delete, or move them. Defined in `packages/robustness-core/src/data/vaultRoots.ts` (`VAULT_ROOTS`, a pnpm workspace package shared with the GraphLog pipeline/worker):

- `daily-logs`: one folder per day, sorted latest → oldest. Written by the Daily Log page (`fruits/app/routes/daily-log.tsx`), but humans can add files/folders inside too.
- `projects`: each folder inside is a "project". The only shareable subtree.
- `personal`: general catch-all for the human's own files.
- `org`: one per ORGANIZATION, not per human (`PER_HUMAN_VAULT_ROOT_KEYS` leaves it out), made by the "Ensure Org Kanban Board" admin script rather than `ensureVaultRootFolders`. Holds the Organization's `kanban-garden` Projects board (`org/kanban-projects/` — see "`kanban-garden` boards" below). Not shareable or publishable; reached through Organization role (an org Guide, or staff), not Sharing Roles.

`skills` and `syncs` used to be their own top-level roots; they're now **Vault Folder Types** (below) — sub-folders created one level down, inside a project or `personal`, so every project gets its own identity/data-collection folders instead of one global `skills`/`syncs` for the whole vault.

Every folder carries a denormalized `vault_root_key` (re-stamped on move) identifying its root subtree. Per-root policy (shareable, publishable, child sort order, writable) lives in `VAULT_ROOTS`. `ensureVaultRootFolders` (vault loader + new-user provisioning) iterates `PER_HUMAN_VAULT_ROOT_KEYS` generically, so a new per-human root is auto-provisioned for every human with no other code changes. All four roots are `writable: "owner"` — the Admin/Super gate that used to live on the `skills` root now lives on the `skills` folder TYPE instead (below).

## Vault Folder Types

Where a root is a fixed, system-provisioned top-level container, a folder TYPE (`packages/robustness-core/src/data/vaultFolderTypes.ts`) is a tag a folder carries beyond its root. Four tiers:

**Container types** — `project-n02` (the successor to a retired `project-n01`/PhyLog generation of this same concept — see the `graphlog` skill), `website` and `project-n03` (both below). Every `projects/<name>` folder and the `personal` root default to `project-n02`, stamped at creation (`createVaultFolder`/`ensureVaultRootFolders`) and lazily backfilled onto anything older via `ensureProjectN02`/`resolveProjectN02` (`projectN02.server.ts`) — a human never picks `project-n02` from "New folder", it's automatic. `README.md` is that space's index; a human may only write directly into its `skills`/`syncs` children — everything else (including `Graph/`) is `writable: "system"`, managed by the GraphLog pipeline (see the `graphlog` skill). Folder-object-level operations (rename/delete/move/share/publish) on the anchor ITSELF are a separate, still-owner-writable concern (`canWriteToFolderId`/`canManageCurrent`). A `project-n02`'s own README renders via `ProjectView` — a thin wrapper around plain `OxRenderer` on the front-matter-stripped body, same as the `project-newspaper` page and every other markdown file in the vault. It used to also resolve `::gallery{...}`/`::csv-table{...}`/`::svg{...}` directives into real content (the old `MdxEditorView`/`nopalDirectives.ts` extension mechanism) — dropped when `MdxEditor` was retired (see the `oxmarkdown` skill's Build status); those directives now render as `OxRenderer`'s generic "unknown directive" marker. `getProjectFolders`'s lazy-backfill retrofit only force-converts an UNTYPED folder into `project-n02` — it checks `isContainerFolderTypeKey` first so a `website` (or any future container type) is never clobbered back into project-n02 shape; `resolveProjectN02` (the GraphLog CLI/API chokepoint) fails closed the same way instead of silently retagging one.

### `website` projects

A folder of pages backing a public site — Nopal's own marketing site (`/v2/*`, still being built out) is the first one. Defined in `vaultFolderTypes.ts`'s `CONTAINER_FOLDER_TYPES`, `writable: "owner"` (ordinary Sharing-Roles-gated content — ANY human may be granted a role on it, not just Admin/Super) and deliberately NOT GraphLog-managed: no `skills`/`syncs` children, no auto-seeded GraphLog defaults. `README.md` doubles as both the project's own Sharing Roles doc (same as any other project) AND the site's homepage; any other markdown file or sub-folder (with its own `README.md` as that folder's index — same convention Vault already uses for any folder) becomes another page.

Unlike every other folder type, CREATING one is additionally gated by `creatableBy: "Super"` (`canCreateFolderType`, checked in `validateFolderTypeForParent` alongside the ordinary "must be a direct child of `projects`" context check) — a new kind of restriction this system didn't need before (every prior type only restricted WRITING content, via `writable`, never creation itself). Once created, a `website` project is shareable with anyone regardless of platform role, exactly like any other project — the Super who made it decides who else (Admin or otherwise) gets a Sharing Role on it. `website.server.ts` (`applyWebsiteShape`) seeds a brand new one with a placeholder `README.md` and an empty `_site-settings.json` (nav + footer config for the public site).

Each page's own front matter carries `title`/`description`/`publish` (`draft` | `published`, default `draft` — fail-closed, same instinct as the rest of Vault's permission model). `publish` is deliberately a DIFFERENT key from `status` (Project Status's own reserved front-matter field on every project's README) to avoid colliding with it. `withWebsitePublish`/`setWebsitePagePublish` (gated by the same `canActAsProjectOwner` check, not a platform role) mirror `project.types.ts`'s `withProjectStatus` exactly — rewrite ONLY the `publish` key, dropping it entirely back to the default. `getWebsiteSettings`/`setWebsiteSettings` do the same for `_site-settings.json` wholesale (no partial-merge case — the editor always sends the full object).

**Public rendering** (`/v2/*`, `webapp/app/routes/v2.tsx`/`v2._index.tsx`/`v2.$.tsx`): `getPrimaryWebsiteFolder` picks the ONE `website` project backing `/v2` today via the `WEBSITE_PROJECT_FOLDER_ID` env var (no multi-site-to-URL mapping yet — a real later problem once more than one exists). `resolveWebsitePageByPath` walks the folder tree itself as the URL tree (no stored `slug`): each path segment matches a child folder by name; exhausting segments inside a folder lands on that folder's own `README.md`; the LAST segment may instead match a plain `.md` file. A `draft` page 404s for an anonymous visitor and renders (with a Draft banner) for anyone with `canViewFileRef` access to the underlying file — not gated to platform Admin/Super, consistent with `website`'s ordinary Sharing-Roles model.

**In-Vault editing** (`fruits/app/routes/vault.tsx`): a markdown file inside a `website` project gets the raw-Markdown/live-Preview split editor (`WebsitePageSplitEditor` over `MarkdownSplitEditor`; it used to be an `OxEditor`), and a markdown file inside a project's `letters` folder gets the same split editor (`LetterSplitEditor`: the website preview, no publish toggle, pictures dropped or pasted into the Markdown pane upload beside the file and land as standard images), each bound to just its BODY — front matter is split off via `project.types.ts`'s `splitFrontmatter` on load and rejoined via `withReadmeBody` on save, both pure/server-free so they're safe to import into client-rendered code (unlike anything from a `.server.ts` file). A `WebsitePublishToggle` (a `stamps/Badge`, clickable when writable) sits above it, PUTting to `/api/vault/website-pages/:fileId/publish`. Its `key` includes the file's `updated_at` (not just its id) so a publish-toggle write — a DIFFERENT mutation path on the same file — always forces a clean remount with fresh front matter, rather than risking a later debounced body-save clobbering it back to stale front matter. The anchor folder's own toolbar gets a "Site settings" button (`SiteSettingsModal`) editing `_site-settings.json` via `PUT /api/vault/website/:folderId/settings`.

### `project-n03` projects

A project laid out as a path of **camps**, kept entirely as folders and markdown files so a downloaded project reads on its own. Still being built: staff start one, and it has none of `project-n02`'s machinery yet. The layout and its rules are in `packages/robustness-core/src/data/projectN03.ts` (a plain module, so the screen reads the same names); seeding, reading and writing in `projectN03.server.ts`; the page in `fruits/app/routes/project-n03.$folderId.tsx` and `fruits/app/components/project-n03/`.

```text
projects/<name>/        the project (folder type `project-n03`)
  README.md             its people and status, as on any project
  0-orient/             a camp; its number is its place on the path
    camp.md             front matter (title, start, end, from), then the camp's summary
    project-card-0.md   a card kept in this camp
    side-1-a-wander/    a side-quest, branching off this camp
      quest.md          front matter (title), then its summary
      project-card-1.md
  1-next/
```

**Type and creation.** `CONTAINER_FOLDER_TYPES["project-n03"]`: `writable: "owner"`, `shareable: true`, `publishable: false`, `creatableBy: ["Super", "Admin"]`. Owner-writable like `website`, so its Guides and Crafters write it through the ordinary vault routes and GraphLog never touches it. It is started through `startProject(user, name, "project-n03")` (`fruits/app/data/startProject.server.ts`), the same one path every project takes: from the Maker's "Kind of project" dropdown (`maker_.projects.tsx`, shown only when `canCreateFolderType("project-n03", role)`), or from `POST /api/vault/folders` at the `projects` root with `folder_type: "project-n03"`, which hands over to `startProject`. The Vault's own "New folder" picker doesn't offer it. `createVaultFolder` then calls `applyProjectN03Shape`, which makes a `README.md` (`# <name>`) and the first camp, `0-orient/camp.md`, in focus from that moment (`start` = now). Each part is made only if missing, so it adds nothing to a project that has moved on. No seeding round is opened and no card is put on the org Projects board. Like `website`, it is never retagged into `project-n02` (`isContainerFolderTypeKey`, `resolveProjectN02`).

**The names carry the structure.**

- A camp is `<n>-<slug>/` (`campFolderName`), numbered from 0 with no gaps. The number is its place on the path, so moving a camp renames its folder. Anything pointing at a camp from outside (a link, the page's selection) uses the folder's id, which a rename doesn't change.
- A side-quest is `side-<n>-<slug>/` inside its camp (`sideQuestFolderName`), numbered from 1 within that camp.
- A card is `project-card-<n>.md` and nothing else (`cardNumber`), numbered from 0 across the WHOLE project wherever it is kept (`nextCardNumber`: one past the highest, so a deleted card leaves a gap unless it was the newest). A card has no title; it goes by its number, and a place shows its cards oldest first.
- A place's title is its front-matter `title`, else its first heading, else its folder slug made readable (`titleOf`).
- A camp's state is read from `camp.md`'s two times and stored nowhere else (`campState`): an `end` is a camp reached, a `start` alone is the camp in focus, neither is a camp still ahead. If the files say more than one is in focus, it is the furthest along (`focusCamp`).
- A fork is a camp that came out of a side-quest. Its `camp.md` says so by number, so it reads in a download: `from: 2/side-1`. A side-quest leads to at most one camp (`ledTo`).

**Reading.** `readProjectN03(projectFolderId, folders, files)` is pure. It reads what is there and refuses nothing: a folder or file whose name doesn't fit is passed over, since the Vault lets anyone who may write the project add one. `loadProjectN03(projectFolder)` feeds it in three queries whatever the project's size (the camps, the side-quests inside them, the markdown in those folders), skips archived files, and returns each file's content by id beside the project. Only those two levels are read.

**Writing.** Everything the page changes goes through `projectN03.server.ts`, and each function reads the project again first and acts only on a place or card that is in it, so an id from a stale page or another project changes nothing (`ProjectN03Write`: `ok`, or a status and a sentence to show). What is allowed is decided in `projectN03.ts`, from the project as read, so the page offers exactly what the server will do:

- Cards: `addCard` (an empty one is refused; leading blank lines are left off), `saveCard` (rewrites the body, keeps any front matter), `deleteCard` (for good).
- Summary: `saveSummary` writes the body of `camp.md`/`quest.md`; a place with no such file (a folder made by hand) is given one, with the title it already goes by.
- Camps: `addCamp` (at the end, still ahead), `editCamp` (rename, and which side-quest it came out of; the folder is renamed to match), `moveCamp` (`campMoves`: only a camp still ahead moves, one place at a time, never to before a camp that has had focus), `deletePlace`.
- Focus: `moveFocus` (`canTakeFocus`: only on to a camp still ahead, never back). The new camp's `start` and the old one's `end` are the same instant, and the new camp comes to stand right after the last camp that has had focus (`orderAfterFocus`).
- Side-quests: `addSideQuest`, `editSideQuest` (rename, or move to another camp, where it is numbered after those already there), `deletePlace`.
- Deleting (`deleteRefusal`): a side-quest with no cards, or a camp still ahead with no cards and no side-quests. A camp that has had focus stays on the map.
- Renumbering (`planRenumbering`): putting camps in a new order renames the folders whose number changed and rewrites every fork's `from` that named one of them.

A change to the path is several writes, one after another, with no transaction. The reader makes sense of a project caught between two of them, and doing the change again finishes it; `moveFocus` starts the new camp before ending the old, so a failure in between leaves two in focus (read as the new one), never none. Content is saved with `computeMdUpdate`, so a card or summary keeps `md_versions` like any markdown saved in the Vault.

**The page**, `/project-n03/:folderId` (`projectN03Path`/`projectPath`, `components/projectPaths.ts`). `/newspaper/:id` redirects there for an n03 project, which is how every link that doesn't know a project's kind (the dashboard, the nav, the org Projects board) arrives. Anyone with a group on the project opens it; anyone else, or a project of another kind, gets a 404. The place looked at is in the address, `?camp=<folderId>` or `?quest=<folderId>`; with neither it is `openingCamp` (the camp in focus, else the last reached, else the first).

- `ProjectMap` (`mapLayout.ts`): camps along the path, their side-quests and the forks.
- `PlaceTools`: rename, move, add a side-quest, delete, and "Move focus here", which asks in a modal.
- `PlaceContent`: the place's summary, then its cards, each on a sheet read with `OxRenderer` and edited in place with `OxEditor`. A sheet being written on is saved by its Save button or by Command+Enter (Control+Enter too; `savesSheet`). The key is taken in the capture phase, before the editor would turn Enter into a new line.
- `ActionBar`: a pill at the bottom, left of the backpack, with one action so far, New (`n`). It shows only for someone who writes the project, moves over when the backpack opens, and under 640px takes the corner with the backpack above it. The key is ignored in a field or editor, with Command/Control/Alt held, and while an `aria-modal` dialog is up. New puts an empty sheet after the last card; the file is only made on Save, so Cancel leaves nothing behind.
- `Backpack`: a MOCK (`backpackMock.ts`). One box pinned to the bottom-right corner, growing out of that corner when opened with no backdrop. Its items are stand-ins and nothing is saved.

Every write is a post to the page's own action with an `intent` (`add-card`, `save-card`, `delete-card`, `save-summary`, `add-camp`, `edit-camp`, `move-camp`, `move-focus`, `add-side-quest`, `edit-side-quest`, `delete-place`), sent by `usePlaceWrite`. The action refuses anyone who doesn't write the project's content (`role.isOwner`: a Guide or a Crafter). "Move focus here" is shown to a Guide alone (`canFocus`), which is what the page puts forward, not a lock: the action takes `move-focus` from anyone who writes the project, as the Vault would take the same edit to a `camp.md` (Gerald, 2026-12-08).

**In the Vault** an n03 project is ordinary owner-writable folders and files, so a Guide or Crafter can also change it by hand there, and the reader copes with what it finds. Renaming, deleting or publishing the project itself is its Guide's (`isProjectN03Anchor`, `api.vault.folders.$folderId.tsx`).

**What it doesn't have.** People and status work as on any project (the README's front matter). Nothing else has been brought over: `PROJECT_N03_FEATURES` (`features.ts`) is `["edit", "people"]`, and `featuresForProject` cuts every group's features down to that list on an n03. `isProjectN03Folder` (true for the project and every folder inside it, since the type is inherited) turns it away wherever a website is turned away, one line per feature so each can be lifted on its own: GraphLog runs and the `Graph` folder, syncs, the daily-log sync and its marks and letters projections, daily-log Cards (`getAccessibleProjectFolders`), the seeding round, the Steep-o-meter, and billing in the Maker. No Space type and no `kanban-garden` board can be made inside one (`validateFolderTypeForParent` asks for a `project-n02` parent).

**Not built yet.** Attachments on a card, anything for two people saving the same sheet (the last save wins), checkboxes that can be ticked while reading, and the backpack's real contents. The GraphLog routes have not been audited one by one for n03; they rely on the shared guards above.

Tests: `fruits/app/tests/projectN03*.test.ts(x)` and `startProjectN03.test.ts`.

**Space types** — `skills`, `syncs`, `graph`, and `letters`. Creatable directly inside a `project-n02` folder (a project, or `personal`) — nowhere else. Singleton per parent, enforced server-side (`validateFolderTypeForParent`) against direct children only.

- `skills` codifies the identity of that project — instructions steering how it's built/organized/maintained. `writable: "owner"` (the project's creator, or an owner-tier collaborator — see Sharing Roles). Auto-seeded at creation with four default files: `KNOWLEDGE.md`, `GRAPH.md`, `GRAPH_STRUCTURE.md`, `PROJECT_VIEW.md` (see the `graphlog` skill).
- `syncs` is a pure data-collection container (see "Sync types" below) — files land in connector folders created inside it, not in `syncs` itself.
- `letters` holds the project's letters (`letters.server.ts`): one markdown file each, written at the desk by a guide or a client (or brought in by a guide), shown on the project page's Letters tab as envelopes, open sheets and stacks, made by the first letter started or uploaded from that tab (deterministic id, like `skills`). Each file has its own share switch, `file_refs.shared_at`, written only by `setLetterShared` (a Guide on the project, or staff), and its own public page at `/public/letter/<fileId>`, rendered like a website page with only the file ids the page names served under `/api/letter/<fileId>/...`. `publishable: false`: a letter is shared, never published, because publishing opens the folder-browsing routes too. The link is the file's own id (20 random characters, unguessable); replacing the file keeps the id and so the link. The page offers two downloads: the PDF, which is the public page itself printed by the worker in headless Chromium (`letterPdf.server.ts` for the queue and key, `letterPdfRender.server.ts` for the browser, which only the worker imports), keyed by the file's content hash and rendered when the link turns on and after each replace, served from `/api/letter/<fileId>/pdf`; and the markdown source, the quieter second option.
  Called `deliverables` until 2026-10-27 (Austin: a letter is a human message from one person to another, and the word changed in the UI and the code so humans, the model and the code share one mental model). A folder stored as `deliverables` before then reads as `letters` everywhere (`isLettersFolderType`, `canonicalFolderType`; `SPACE_FOLDER_TYPES.deliverables` is a `legacyOf: "letters"` entry the picker never offers and `validateFolderTypeForParent` never creates) ; production's one such folder was rewritten on 2026-10-27 by a one-time admin script, since removed, and the entry stays for any local or staging database that wasn't. The old addresses keep answering: `/public/deliverable/<fileId>` is a 301 to `/public/letter/<fileId>` (`public.deliverable.$fileId.tsx`), and `?tab=deliverables` opens the Letters tab (`resolveProjectTab`).
- `graph` is GraphLog's own output space — `graph-log-YYYY-MM-DD.md` files plus `graph-structure.md`, written directly by the pipeline's own server code, `writable: "system"`, lazily created on first write (see the `graphlog` skill).

**Sync types** — `sync-one-way`, `sync-two-way`, `sync-api`, and the not-yet-implemented `sync-email` / `sync-custom` (`comingSoon: true`, visible-but-disabled in the picker). Creatable inside a `syncs` folder, one per data source — not singleton. Every sync type's job is the same (land plain files in the vault); mechanism differs:

- `sync-one-way` / `sync-two-way`: the CLI's folder sync (`nopal sync add [--two-way] [--project NAME]`) — a local directory mirrors in (one-way) or both ways (two-way). Resolves/creates the target space's `syncs` folder, then creates the connector folder tagged with the right type.
- `sync-api`: a folder of this type is called an ANALYSIS — the point of collecting this data in the first place. A CLI command, test-bench hardware, or an embedded device defines a typed CSV column schema once, then creates any number of RUNS against it, each one a `<name>.md` (title/notes/photos — an ordinary vault markdown file once created) + `<name>.csv` (a header row snapshotting the schema, plus whatever's been appended since). Two calling patterns share the same primitive: a single bulk append at the end of a session (e.g. `nopal record-load-cell`, which also keeps writing a local CSV as the durable source of truth and best-effort mirrors each row live), or many small batches spread over hours/days (a continuously-monitoring sensor). See `syncApi.server.ts` (schema/run/row-append data layer), `nopal_core::sync_api` (the Rust client), and `nopal sync-api` (manual create/inspect/append CLI, for setup/testing — a real data source calls the Rust module directly instead of shelling out). CLI/API-only for now — not yet exposed as a schema-authoring UI in the "New folder" picker (a human CAN still hand-create the folder there, but has no way to set `_schema.json` without the CLI/API). A run's own `<name>.md` is directly editable in-Vault via `SyncApiRunEditor` (`vault.tsx`) — the same raw-Markdown/live-Preview split chrome `WebsitePageSplitEditor` uses for website pages (`MarkdownSplitEditor`, see the `stamps` skill's case study), minus the publish toggle and website directive registry; gated by the same `canWriteCurrentFile` (folder type `writable: "owner"`) every other owner-writable file uses, so the run's title/notes can be filled in by hand after a test even though the CSV rows themselves only ever come from the API.
  - **Schema** (`_schema.json`, one per analysis, same plain-JSON-file convention as `website`'s `_site-settings.json`): `{ columns: [{ name, type }] }`, `type` one of `string` | `number` | `boolean` | `timestamp`. Set/replaced via `PUT /api/vault/sync-api/:folderId/schema` — changing it only affects runs created AFTER the change; existing runs keep whatever header their own CSV was created with.
  - **Runs**: `GET`/`POST /api/vault/sync-api/:folderId/runs` (create body: `{ name? | prefix?, title?, body? }` — an exact name, or a prefix auto-numbered against existing runs sharing it, e.g. `prefix: "test"` → `test-1`, `test-2`, ...; defaults to prefix `"test"` when neither is given).
  - **Rows**: `POST /api/vault/sync-api/:folderId/runs/:runName/rows`, body `{ rows: [{...}] }` (or `{ row: {...} }`) — always a server-side read-current-CSV-append-write; the caller only ever sends the NEW rows, never the whole file. Validated STRICTLY against the schema (every column required, no unknown keys, values must match their declared type) — a bad row fails the whole call before anything is written, so a run's CSV never ends up with a partially-applied batch.
  - All three routes accept a sync-scoped API token (`getScopedUserFromRequest`, same allow-list pattern as `/api/sync-targets`) — a device (e.g. a continuously-monitoring sensor) can hold a long-lived, revocable, sync-only credential instead of a full personal token.
  - **`POST /api/vault/sync-api/ensure`** (body `{ project?, name, schema }`) is the single-call "get me an analysis folder id" primitive for a CONSTRAINED client that can't walk the vault tree itself — `/api/vault/folders/:folderId/children` (what the CLI's own `nopal_core::sync_api::ensure_analysis` uses, several calls deep) only accepts a FULL bearer token (`getUserFromRequest`), never a sync-scoped one, so a device holding the right (sync-scoped, revocable) credential for something unattended has no other way to discover its own folder id. `ensureSyncApiAnalysis` (`syncApi.server.ts`) does the whole resolve-or-create-syncs-folder-then-resolve-or-create-analysis dance server-side and returns the folder. Its `project` is deliberately a PLAIN PROJECT NAME (a direct child of the caller's own `projects` root), not a full vault path like the CLI's `--project` — simpler for a caller context like a captive-portal form field that shouldn't need vault path syntax. First real consumer: the `hot-box` hardware's `vault.py` (see that project's `hardware/README.md`).
- `sync-email` / `sync-custom`: hooks for forwarded email/text, or a hand-built collector — not built yet.

**Kanban types** — `kanban-garden` (`KANBAN_FOLDER_TYPES`), a board kept as folders. The first type with more than one valid parent context.

### `kanban-garden` boards

A board is a folder tagged `kanban-garden` (the anchor, `is_folder_type_root`). Each direct subfolder is a **column**, and each markdown file in a column is a **card**. Columns and cards carry no type of their own; they inherit `kanban-garden` like any nested folder or file. Moving a card to another column is moving the file (`PATCH /api/vault/:fileId { folder_id }`). `writable: "owner"`, `shareable: true`, `publishable: false`. Not singleton: a parent may hold any number of boards.

**Where one may be made** (`validateFolderTypeForParent`'s kanban branch), always as a direct child of:

- the `projects` root: a standalone board beside the projects. The create route asks `canStartProject` of anyone making a folder there.
- a `project-n02` container (a project, or `personal`). That container is `writable: "system"`, so `api.vault.folders.tsx` skips its generic `canWriteToFolderId` check for exactly this case (`isKanbanGardenInProjectContainer`); the kanban branch is still the authority on context.
- the `org` root: an Organization's own board (below).

Not inside a `website` or a `project-n03`.

**Phases.** The anchor's `README.md` front matter may declare the columns' order and meaning:

```yaml
phases:
  - name: Seed
    type: start
  - name: Discovery
    type: normal
  - name: Done
    type: end
```

`type` is `start`, `normal` or `end`, and `normal` when left out. A phase is matched to a column folder by name, case-insensitively (the org board's folders are `seed`, `discovery`, ... for the phases `Seed`, `Discovery`, ...). A declared phase with no folder is skipped everywhere. A column folder that isn't declared is listed after the declared ones by the CLI, and left out by `listBoardPhases` (so it doesn't show on the All Projects page). A board with no README is a valid board with its columns in name order. The CLI's help says a board needs one `start` and one `end`; nothing enforces it, and the code takes the first of each.

**Working a board.** The web Vault has no board view: a board there is a plain folder tree, and the "New folder" picker doesn't offer the type. A board is worked from the CLI, `nopal garden` (alias `nopal kanban`, `crates/cli/src/garden.rs`). It is a layer of safety rails over the generic vault endpoints, not a security boundary: everything it does could be done with `nopal vault`.

- `init <path>`: make a new board, with any missing folders on the way (the last segment gets `folder_type: "kanban-garden"`). Columns are not made; add each with `nopal vault mkdir` or `phase add`. It only makes a NEW board; an existing folder isn't retyped.
- `boards [scope] [--json]`: every board under a path (the whole vault if left out), found by walking the tree.
- `columns <board> [--json]`: its columns, in declared order, with each one's type.
- `cards <board> [column] [--json]`: the card files, by column.
- `new <board> <column> <name> [--file <local>]`: a card in a column.
- `show <card>`: a card's full content.
- `mv <card> <column>`: move a card to another column of its own board. The board is found from the card's path, the card must sit directly in a column, and an unknown column is refused with the valid ones listed.
- `phase add|rm|mv|rename|set-type <board> ...`: edit the README's `phases` list. `add` also makes the column folder, `rename` renames it too, and `rm` refuses while the column has cards and leaves the folder in place. This is the only way to edit phases short of editing the README by hand.

**The org Projects board**, `org/kanban-projects/`, is the one board with a web view.

- Provisioned per Organization by the `ensure-org-kanban-board` admin script (`ensureKanbanBoardFor`; its argument is the email of the human who will own the folders, since every folder needs a `human_id`). It makes the `org` root, the anchor, a README declaring Seed (`start`), Discovery, Design and Done (`end`), those four folders, and points `organizations.kanban_folder_id` at the anchor. Idempotent. `getOrgBoardAnchor(organizationId)` reads it back, null until then.
- `guideProjectsBoard.server.ts` is the one module that knows the board's shape: `listBoardPhases`, `listPhaseCards`, `createBoardCardForProject`, `createBoardCardForNewProject`, `resolveCardProjectFolderId`, `isProjectCardInEndPhase`.
- A card is a lightweight POINTER file, never the project, which keeps living at `projects/<name>/`. It is `<project name>.md` with front matter `title`, `guide` (a human id), `project` (a `/humanId:path` string, the `frontmatter-field` reference kind under File Referencing, so it survives the project being renamed or moved) and optionally `target_finish`. A `README.md` in a column is not a card.
- `startProject` puts a new `project-n02`'s card in the Start-type phase, found by type and not by the name "Seed" (a no-op when there is no board or no such phase; a `project-n03` gets none). The `backfill-guide-projects-board` admin script adds cards for existing `project-n02` projects: completed ones to the End-type phase, active ones to the Start-type, trashed ones skipped.
- The page is `/guide-projects`, "All Projects" (`routes/guide-projects.tsx`, `components/guide-projects/GuideProjectsBoard.tsx`), for an org Guide or staff. Columns in phase order, filters by guide and by last activity, each card a link to `/newspaper/<projectFolderId>` with a "Move to <next phase> →" button, which is the same generic `PATCH` of the card's `folder_id`. No drag-and-drop.
- Moving a card changes the project's status. `updateFileRef`, on a `folder_id` change into a folder under the `org` root, resolves the card's project and calls `recomputeProjectStatus` (`projectStatus.server.ts`): `completed` if the project is archived or its card sits in an End-type phase, else `active`. It never touches `trashed`.
- Access is by Organization role, not Sharing Roles (the `org` root isn't shareable). An org Guide reads through `canViewFolderOrgAware` and writes through `isOrgGuideForFolder`, inside `canActAsProjectOwner`; `vault.tsx` mirrors that as `viewerIsOrgGuideOnOrgFolder`. `GET /api/vault/folders/root/children` adds the `org` root for an org Guide or staff, which is what makes `org/...` reachable by path from the CLI.

Code comments point at `garden/3-growing/guide-projects-phases.md` and the `kanban-garden-*` seeds for the design; those files are not in this repo.

### Denormalization (`folder_type`, `is_folder_type_root`)

`folder_type` is denormalized onto every descendant folder (same trick `vault_root_key` uses). A folder either DEFINES its type (`is_folder_type_root: true`) or INHERITS its parent's. `is_folder_type_root` folders are STICKY (never overwritten by a move) and PINNED (can't be moved at all — delete-and-recreate to relocate). Moving an ordinary folder containing nested type anchors preserves those anchors' own types (`cascadeFolderType`).

`isFolderUnderSyncs(folderId)` — true for the `syncs` folder itself and every connector inside one, at any depth — is the resource check sync-scoped API tokens are restricted to.

### Write/publish policy (`writable: "owner" | "admin" | "system"`, `shareable`, `publishable`)

Each folder type carries the same three policy knobs `VAULT_ROOTS` does, layered ON TOP of (never replacing) the containing root's own policy — both must agree. `canWriteToFolderId(folderId, role)` / `isFolderIdShareable(folderId)` / `isFolderIdPublishable(folderId)` (`vault.server.ts`) are the single helpers both directions funnel through. `skills.writable` is `"owner"` (a project's creator, no Admin/Super gate) — a Crafter/Observer collaborator's ability to edit `skills` is a separate Role-aware check (see Sharing Roles), not this policy chain. `project-n02.writable` (and `graph.writable`) is `"system"` — no human role can write content there; only GraphLog's server code, via the data layer directly, never the `api.vault.*` write routes. Enforced server-side everywhere a folder/file is created, renamed, moved, deleted, published, or uploaded/replaced:

- `api.vault.folders.tsx` — create (checks the PARENT; validates `folder_type` against `validateFolderTypeForParent`). A direct child of a `projects` root with no type, or with a startable project type (`project-n02`, `project-n03`), is handed to `startProject` instead. A `kanban-garden` board inside a `project-n02` container skips the parent's content lock (see "`kanban-garden` boards").
- `api.vault.folders.$folderId.tsx` — rename/delete/publish (own policy) and move (own + destination policy; blocks moving a folder-type anchor). A `project-n02` anchor is an exception: its own object-level ops need only the ROOT policy, so its owner can still rename/delete/share/publish it even though nothing may be written inside. A `project-n03` anchor's rename/delete/publish is its Guide's in the same way (`isProjectN03Anchor`), with no root-only carve-out, since it is owner-writable inside. No longer handles sharing (see Sharing Roles).
- `api.vault.$fileId.tsx` — PATCH/DELETE (own folder) and move-via-`folder_id`/share (destination policy).
- `api.vault.upload.tsx` / `api.vault.multipart-init.tsx` — target folder's policy.
- `api.vault.replace.$fileId.tsx` — the file's own folder's policy.

Client-side, `fruits/app/routes/vault.tsx` hides write/share/publish UI when these say no — a UX nicety, never a substitute for the server checks. `canWriteCurrent` (content) is folder-type-gated as always; `canManageCurrent` (Rename/Move/Share/Publish/Delete) mirrors the same anchor exception, down to root-level check only.

## Data model

- `vault_folders`: `human_id`, `name`, `parent_folder_id`, `shared_with` (a plain `string[]` of human ids — no "everyone" option, see Sharing Roles), `vault_root_key`, `folder_type`, `is_folder_type_root`
- `file_refs`: `human_id`, `name`, `content` (markdown stored in DB) or `s3_key`/`s3_url` (binary in S3), `content_type`, `folder_id`, `md_versions` (daily snapshots via `computeMdUpdate`), `source` (`"daily_log"` | `"daily_log_card"` — see Daily Logs), `project_folder_id` (only on a `"daily_log_card"` file). Every markdown viewer/editor (`OxRenderer`/`OxEditor`, `SkillFileEditor`, `projectN02.server.ts`'s `getProjectStageSkill`/`listExtraSkillFiles`) reads `content` directly, never S3 — `api.vault.upload.tsx`/`api.vault.replace.$fileId.tsx` special-case a markdown upload (by name/`.md` or `content_type: text/markdown`, under a 5MB inline cap) to store text as `content` with no S3 object, rather than the generic S3-blob path. `replace` also self-heals any file that's markdown-shaped now but was S3-backed from before (switches to content-only, cleans up the orphaned S3 object).
- `sharing_roles`: `name`, `is_owner` — role DEFINITIONS, see Sharing Roles.
- Server functions: `packages/robustness-core/src/data/vault.server.ts`; client-safe types/helpers: `vault.types.ts`, `vaultRoots.ts`, `vaultFolderTypes.ts` (same package).
- `getProjectFolders(humanId)`: every direct child folder of the human's own `projects` root — deliberately NOT `project.server.ts`'s heavier `resolveProjectManifest` (which additionally resolves directive-referenced files for the project detail page, and never fails closed on an invalid manifest). `getAccessibleProjectFolders(humanId)` additionally includes every project shared with them via any Sharing Role — what the Daily Log's Cards feature uses as its target list, since a Card is how any role (including Observer) contributes to a project it doesn't own.

## Actions (policy-gated)

Folder: Upload file, New folder (optionally picking a folder TYPE), Rename (not root containers), Move (not root containers, not folder-type anchors, not shared folders or folders containing shared descendants; re-stamps `vault_root_key`/`folder_type` across the subtree), Share (project folders only — see Sharing Roles).
File: Download (S3-backed files), Replace (same file id, new bytes — `/api/vault/replace/:fileId`).

Enforcement is server-side in `api.vault.folders.$folderId.tsx` / `api.vault.$fileId.tsx`, not just hidden buttons.

## Project Status

Every project (a folder directly under `projects`) carries a lifecycle **status**: `active` (default), `completed`, or `trashed`. Same architecture as Sharing Roles below — the project's own README front matter (`status`) is the source of truth (`project.types.ts`'s `parseProjectStatus`/`withProjectStatus`), and `vault_folders.project_status`/`project_status_at` is a denormalized cache kept in sync by `projectStatus.server.ts`'s `setProjectStatus` — reads that only need "what status is this" (dashboard list, trash-cleanup cron) go straight to the cache. Unlike `shared_with`, status is NOT cascaded to descendants — a single flag on the project folder itself.

- `getProjectStatus(folder)` is a synchronous cache read, no DB call, defaults `"active"`.
- `setProjectStatus(actingHumanId, projectFolder, status)` is the only intended writer — only the project's creator may change it (a personal organizational tool, unlike collaborator-facing Sharing Roles). Rewrites both the README front matter and the cache, stamps `project_status_at`.
- `active`/`completed` is also recomputed (`recomputeProjectStatus`) from the project's `archived` flag and from where its card sits on the org Projects board — see "`kanban-garden` boards". That never touches `trashed`.
- API: `GET`/`PUT /api/vault/projects/:folderId/status`.
- The dashboard (`fruits.tsx`) groups projects by status (`?status=active|completed|trashed`, defaulting to `active`), with a per-project `<select>` to change it.
- **Trashed is a soft-delete**: `POST /api/vault/trash-cleanup`, same `CRON_SECRET` as `archive-cleanup`/`daily-log/sort-all`, same daily cron in `server.js` — permanently deletes (`deleteVaultFolderCascade`) any project `"trashed"` for 30+ days (`getTrashedProjectFoldersForCleanup`, a direct query against the cache).

## Sharing Roles

This app's replacement for the old "private / everyone / specific people" model — sharing a PROJECT (a folder directly under `projects`; nothing else is independently shareable) means giving each collaborator a named Role instead of a flat yes/no. "Shared with everyone" is gone entirely.

- **ADR-023 (2026-09-24):** a fourth default role, `Client`, reaches nothing but its own log: it is never cascaded into `shared_with`, so every view check refuses it. `Owner` (`GUIDING_ROLE`) alone runs the people side, the project's name, status and deletion, and sees others' Steep readings; `Crafter` keeps `is_owner` (content) only. A creator the list doesn't name is Owner (`withCreator`); one it names holds that role, though they still reach their own folders and files through ownership. A project keeps at least one Owner; admins may open any project's people list. `writeProjectSharing` is the cache's only writer. Whatever below still says "creator" or "implicit Owner" predates this.
- **Role DEFINITIONS** (`name` + `is_owner`) live in the `sharing_roles` DB table (`sharingRoles.server.ts`), lazily seeded with four defaults: `Owner` (is_owner: true), `Crafter` (is_owner: true), `Observer` (is_owner: false), `Client` (is_owner: false). `is_owner` is the only permission tier today — an Owner/Crafter acts as a full CO-OWNER of everything inside the project (upload, create/rename/move/delete/replace/publish, change `shared_type`/`is_public`, edit `skills`, change sharing itself), via `projectSharing.server.ts`'s `canActAsProjectOwner`; an Observer gets none of that — just viewing and contributing a daily-log Card.
- **Role ASSIGNMENTS** are NOT a DB table — they live directly in that project's own `README.md` YAML front matter as a `sharing` list: `[{ human: humanId, role: roleName }]` (`project.types.ts`'s `parseProjectSharing`/`withProjectSharing`, `projectSharing.server.ts`). The project's creator is never listed — always an implicit "Owner" (`getProjectRole`). Because this is the ONLY place role assignments live, anything that touches README.md must preserve its front matter, never overwrite/delete the whole file — see the `graphlog` skill's "Reset" section (`withReadmeBody` clears/replaces only the body everywhere generated content gets rewritten).
- `vault_folders.shared_with` is a DERIVED, DENORMALIZED CACHE of the `sharing` list (recomputed + cascaded to every descendant via `cascadeShareVaultFolder` on `setProjectSharing`), kept purely so the existing O(1) view-access plumbing (`canViewFileRef`, `getSharedFoldersForHuman`, the sidebar's "Shared with me") keeps working unchanged. Never write `shared_with` directly for a project folder.
- API: `GET`/`PUT /api/vault/projects/:folderId/sharing` — `PUT` replaces the whole collaborator list, requires an owner-tier role (creator, Owner, or Crafter); Observers may not change sharing. The old `PATCH /api/vault/folders/:folderId { shared_with }` path is gone (400s with a pointer to the new endpoint).
- **Owner-tier collaborators act as full co-owners of project CONTENT.** `canActAsProjectOwner(actingHumanId, ownerHumanId, folderId)` — true when acting human owns it, or holds an owner-tier Role on the project the folder lives under — is the single check every vault write route uses in place of a bare `human_id === user._id` comparison (upload/multipart routes, folder create/rename/move/delete/publish, replace, and file rename/move/delete/publish/`shared_type`/content). `skills.writable` is `"owner"` (creator always writable); a non-owner-tier collaborator (Observer) gets a flat 403 on any `skills` file regardless of the file's own `shared_type`, since `skills.shareable` is `false` (a file inside it can never be individually shared).
- **Excluded from `canActAsProjectOwner`: the project ANCHOR's own object-level lifecycle** — renaming/deleting/publishing the WHOLE project still checks literal `folder.human_id === user._id` (`isProjectN01Anchor` branch). Same precedent as Project Status: an Owner/Crafter can reorganize everything inside a project but can't rename/delete/trash the project itself. A project anchor can't be moved at all (`is_folder_type_root` folders are pinned), so this only matters for rename/delete/publish.
- **`human_id` on anything created inside someone else's folder must be the FOLDER OWNER's, never the acting collaborator's** — `listFolderChildren` queries by `WHERE human_id = $folderOwnerId AND parent_folder_id/folder_id = $id`, so a file/folder stamped with the acting human's own id would silently vanish from the listing it was just added to. `createFileRef`/`createVaultFolder` in the upload/multipart-complete/create-folder routes all pass the TARGET folder's `human_id` (same convention `copyFileIntoFolder` and `ensureSkillFile` already use) — a no-op for a project's own creator.
- **Client-side mirror**: `fruits/app/routes/vault.tsx`'s loader resolves `viewerIsOwnerTierOnProject` (server-side `getProjectRoleForFolderId` check) and ORs it into `isEffectiveOwner = isOwnedByViewer || viewerIsOwnerTierOnProject`, used everywhere a toolbar/menu action is gated. The one exception is `canManageAnchorLifecycle` (`!isProjectN01AnchorCurrent || isOwnedByViewer`), keeping Rename/Delete/Publish on the project anchor itself creator-only, mirroring the server split — Share is exempt from this since `setProjectSharing` treats any owner-tier role as equally authorized. Still just a UX nicety, never a substitute for the server checks.
- `nopal vault share <path> --with email:Role [--with email:Role ...]` / `--private` (CLI) — project folders only; role names checked server-side against `sharing_roles`.
- **A CLI/GUI vault path resolves shared projects exactly like owned ones.** `crates/core/src/vault.rs`'s `Client::children` always requests `GET /api/vault/folders/:folderId/children?withShared=1` — when `:folderId` is the caller's own `projects` root, the server merges in every project shared with them (`getTopLevelSharedFolders`), own-name-wins on collision. This is what makes `nopal graphlog run --project "projects/some-shared-project"` (or `vault ls`/`cat`/`sync add --project`/the GUI app) resolve the same way for an owner-tier collaborator as for the owner. Deliberately opt-in server-side (`withShared` not default) so the web Vault's own "Shared with me" sidebar section doesn't get duplicates — only Rust CLI/GUI consumers request it.
- Markdown files can be public (`is_public`) — public view at `/card/:fileId`.
- File share types (view / workable / editable) correspond to the @mdx-editor modes — orthogonal to Sharing Roles (a per-FILE grant, not project-wide).

## File Referencing & Renaming

`file_references` (`fileReferences.server.ts`) is an index of every outgoing reference a markdown file's content contains, so renaming/moving a file or folder can find and fix every place it's referenced in O(references-to-that-target) instead of scanning the whole vault. ID-only rows (`source_file_id`, `target_type`/`target_id`, `kind`) — `ref_text` is a CACHE of the exact raw text currently expressing the reference, never a second source of truth.

Three reference kinds, deliberately excluding anything already ID-based (`::file{fileId=...}`, `::card{file=... projectFolderId=...}` are skipped entirely):

- **`mention`** — an `@`-mention link (`oxmarkdown/mention.ts`'s `[@Name](/humanId:path/to/target)`), kept in its shipped, human-readable-path form rather than opaque ids, so a targeted rewrite on rename is cheap without changing the saved markdown format. Cross-human: a mention can point into another human's shared project; propagation only ever rewrites the REFERRER's own file, never needing write access to the target owner's vault.
- **`directive-attr`** — a `file="..."`/`folder="..."` attribute on another leaf directive (`::csv-table{file=...}`, `::gallery{folder=...}`), resolved against the attribute's own containing folder's direct children by name. Tracked purely for rename-propagation via `robustness-core/util/nopalDirectives.ts`'s leaf-directive matcher — independent of rendering, since `project.server.ts`'s `resolveProjectManifest` no longer resolves these for display (see the `oxmarkdown` skill's Build status).
- **`frontmatter-field`** — a front-matter field (named in `FRONTMATTER_REFERENCE_FIELDS`, currently just `project`) whose value is a `/humanId:path` string, the exact same format a mention's own href uses, reusing `resolveVaultPath`/`computeCurrentMentionTarget` as-is. Added for a Kanban Projects card (`org/kanban-projects/`, `guide-projects-phases` garden seed) to point back at the real project it's a lightweight display stand-in for.

**Sync** is centralized inside `vault.server.ts`'s `createFileRef`/`updateFileRef` — every markdown save triggers a full delete-and-re-extract resync of that file's own outgoing references, so no route has to remember to do this itself.

**Propagation** — `propagateTargetChange(targets)` handles rename and move identically (both change a target's computed path): finds every `file_references` row pointing at any of `targets`, groups by referencing file, recomputes each one's current path/name, rewrites the exact cached `ref_text` span in place (a `frontmatter-field` is a plain whole-value swap, no separate label to rebuild the way a mention has). A folder rename/move expands `targets` to itself plus every descendant (`collectFolderAndDescendantTargets`) since their paths changed too. Hooked into `updateVaultFolder` (name), `moveVaultFolder` (move), `updateFileRef` (a file's own name/`folder_id` change).

**Deletion** — `propagateTargetDeletion(target, deletedName)`, hooked into `deleteFileRef` and `deleteVaultFolderCascade`. A dead `mention`'s LABEL is rewritten to flag it (`[Name (deleted)](oldHref)`) rather than silently left stale or removed — href left as-is. A `directive-attr` or `frontmatter-field` reference has no label to annotate; its stale value is left untouched. Either way, the now-meaningless `file_references` rows are deleted.

**Out of scope for now**: task/checkbox references (checking one instance across files) — a separate, not-yet-designed feature. **Not built**: a "broken links" scanner — `file_references` plus a resolvability check would make one straightforward to add later.

## Media

File bytes are always served via `/api/vault/view/:fileId` (302 → short-lived presigned S3 URL; ownership re-checked per request). Presigned URLs are signed against the browser-reachable S3 host (`S3_PUBLIC_HOSTNAME`) — see `createPresignS3Client` in `file.server.ts`.

## Daily Logs

Daily logs are stored in the vault (vault is the source of truth; `daily_logs` table is a cache — see `dailyLog.server.ts`). Treat daily-log files like any other vault file, except: past days are locked (`isFileRefLocked`), and each day's `readme.md` lives at `daily-logs/YYYY-MM-DD/`.

### Cards

A Card (`::card{file="..."}` — see the `oxmarkdown` skill's Build status) is an explicit, project-scoped section a human inserts into their daily log. Its content lives in a SEPARATE file alongside that day's `readme.md` (same `daily-logs/YYYY-MM-DD/` folder), named `card-<projectFolderId>.md`, marked `source: "daily_log_card"` + `project_folder_id` + `date` (same locking convention as `readme.md`). The day's `readme.md` is the source of truth for WHICH cards exist and their order — each gets a `::card{file="..." projectFolderId="..."}` leaf directive; `dailyLog.server.ts`'s helpers only resolve WHERE a card's content lives:

- `getDailyLogCards(humanId, date)` — every Card for a day, content included, for SSR-ready loading.
- `createDailyLogCard(humanId, date, projectFolderId)` — idempotent by design: always resolves to the SAME file for a given project/date, creating one only if missing. Makes one-card-per-project-per-day a property of the file layer, not just a client-side filter.
- `saveDailyLogCard(fileId, content)` — a plain content overwrite, no `md_versions` snapshotting (a Card's own history is scoped by the day it belongs to).

File attachments inside a Card use the exact same `::file{...}` upload path as the day's own prose (`POST /api/daily-log/upload-target` to resolve the day's folder, then direct-to-S3 via `vaultUpload.ts`'s `uploadToVaultFolder` — see the `oxmarkdown` skill) — a Card is just another place in the same day's document that can hold one.

### The Sorter and the Release Log

The Sorter (`sorter.server.ts`) turns EXPLICIT signals already present in a CLOSED daily log into Release Log entries — deliberately zero-inference (an unlabeled paragraph is left untouched forever; nothing is force-filed into a catch-all). It only ever acts on:

- An `@mention` in the day's own prose that resolves to one of the human's OWN project folders (cross-human mentions aren't yet actionable here, unlike Cards) — logged as a purely informational backlink, no changeset, can never be reverted.
- A completed task (`[x]`) inside a Card — the Card is already project-scoped, so no inference is needed. Also purely informational.
- A file attachment (`::file{...}`) inside a Card — ACTUALLY filed into the project's ROOT folder (`copyFileIntoFolder`): a new `file_refs` row pointing at the same S3 bytes, no duplication. Cross-human safe (a Card can target a project shared via any Sharing Role, including Observer). The ONE signal kind that produces a real changeset, and so the only kind that can be reverted. Extracted into its own function, `fileCardAttachments`, so this exact deterministic step is reusable by anything else that needs it without going through a separate `nopal sort run` — any such caller shares the same `kind: "file-added"` idempotency key, so running both for the same day never double-files an attachment.

Runs once per closed day per human, idempotently: `DailyLog.sortedAt` short-circuits a re-run unless `force` is passed, and every entry is ALSO idempotent against its own `source_ref` (`findReleaseLogEntryBySource`) — keyed off the originating signal, never off anything a re-run would freshly create. A day with no `daily_logs` cache row at all is left alone entirely (not marked sorted, since `sortedAt` lives on that same row).

Triggered two ways, both landing on the exact same `sortDailyLog(humanId, date)`:

- **The once-a-day cron** — `POST /api/daily-log/sort-all`, same `CRON_SECRET` as `archive-cleanup`, wired into `server.js` alongside it. Calls `sortAllDueDailyLogs()`, which finds every human's `daily_logs` rows strictly before today's UTC date with no `sortedAt` (`getUnsortedDailyLogsBefore`) and sorts each — self-healing if a run is missed.
- **On demand** — `POST /api/daily-log/sort` (session or bearer auth; any non-`"sync"` token scope, including `"sorter"` — see `apiTokens.server.ts`), and `nopal sort run [--date YYYY-MM-DD] [--force]` in the CLI — a thin client over that same endpoint. One real implementation, usable by a human via CLI today and an eventual sorting agent later.
- **A manual "Sort this day" testing button** on the Daily Log page (`SortTestPanel`, below today's entry) — hits the same endpoint with `force: true` and shows the result plus the day's `release-log.md` inline, so a human can iterate without waiting for the cron. Deliberately styled as an obvious dev panel, not a permanent part of daily-log-writing.

**Release Log entries are structured DB rows, not hand-appended markdown** — `release_log_entries` (id, project, date, acting human, `kind`, `summary`, a stable `source_ref`, a project-scoped `sequence`, `reverted_at`) is the source of truth; both markdown files below are pure, regenerated-on-change reflections of it (`regenerateProjectReleaseLog`/`regenerateDailyReleaseLog`), never appended to directly — a deliberate INVERSION of the Sharing Roles pattern (there, the file is truth and the DB is a cache), since a revertible entry needs a stable id and strict order. Each rendered bullet carries an invisible `<!-- release-log-entry:<id> -->` marker so a future UI can target "revert this one" without re-deriving identity from rendered text.

Every entry is reflected into BOTH places (same rows, two views):

- `daily-logs/YYYY-MM-DD/release-log.md` — that human's own receipt for the day, grouped by project (`## <Project Name>`), resolved fresh every time.
- `projects/<name>/release-log.md` — everyone with project access, grouped by date (`## YYYY-MM-DD`). One file per project, right alongside `README.md` (and `skills/`, if present).

**A CHANGESET** (`release_log_changesets`) is one (entry, file) pair recording a full `before`/`after` snapshot of a project file mutation — not a diff (small files, a snapshot is simpler/more robust than `file_refs.md_versions`' own reasoning). An entry with no changesets (a mention or task) is purely informational. Today only the file-attachment signal produces one, action `"created"` (`before: null`, `after`: enough fields to recreate the `file_refs` row).

**Revert/replay is real but deliberately not exposed anywhere yet** (`revertReleaseLogEntry`, `POST /api/release-log/:entryId/revert`, `nopal release-log revert <entryId>`) — built ahead of an actual UI need. Reverting entry N restores every file its changesets touched to its `before` state, then REPLAYS every LATER, not-yet-reverted entry touching those same files (in `sequence` order), reapplying each one's stored `after` snapshot — a `"created"` replay recreates the file under a fresh id, so that entry's own changeset `file_id` is updated in place. Requires an owner-tier Sharing Role; an entry with no changesets is rejected outright.

**A real, explicitly-flagged limitation**: "replay = reapply the stored snapshot" is only guaranteed correct for INDEPENDENT operations — true of every Sorter changeset (each `"created"` is a brand-new file, never touched by another entry). Nothing today produces CHAINED `content-edit` changesets on the same file (successive rewrites of one file, where a later edit might assume an earlier one was already applied) — PhyLog's own capture stage once did, before being retired; GraphLog's `graph-project-view` edits README.md directly rather than through the Release Log at all. Flagged here in case a future producer of chained same-file changesets shows up: reapplying a stored `after` post-revert could reintroduce or duplicate content in that case, and that's not solved.

## GraphLog

Where the Sorter is deliberately zero-inference, GraphLog is the actual "AI magic" layered on top of everything above (Cards, the Sorter, `project-n02` spaces) — a five-stage pipeline that turns a project's daily-log Cards and synced files into a durable, linkable graph of citable statements, then synthesizes an up-to-date, organized README.md from it. Fully documented in its own standalone `graphlog` skill (`.agents/skills/graphlog/SKILL.md`) — consult it for anything touching `graphLogAgent.server.ts`, `syncKnowledge.server.ts`, `syncGraph.server.ts`, `graphStructure.server.ts`, `graphProjectView.server.ts`, `projectN02.server.ts`, `llmProvider.ts`, `anthropicProvider.server.ts`, or `nopal graphlog`. (PhyLog, GraphLog's predecessor, has been fully retired — no code, routes, or CLI commands for it remain.)
