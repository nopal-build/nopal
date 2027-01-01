/**
 * `project-n03`: what a brand new one is given, and reading one back (see
 * `projectN03.ts` for the layout, `vaultFolderTypes.ts` for the type). A
 * new project gets a `README.md` and its first camp, Orient, in focus
 * from the moment the project starts.
 *
 * Mirrors `website.server.ts`'s `applyWebsiteShape`, and its import cycle
 * with `vault.server.ts`: this file imports that one statically, and that
 * one reaches back here through a lazy `import()` (see the comment above
 * the lazy imports in `vault.server.ts` for why that matters).
 */

import { createHash } from "node:crypto";
import {
  computeMdUpdate,
  createFileRef,
  createVaultFolder,
  deleteFileRef,
  deleteVaultFolderCascade,
  getFileRefById,
  getFolderById,
  listFolderChildren,
  moveVaultFolder,
  systemVaultFolderKey,
  updateFileRef,
  updateVaultFolder,
  validateFolderTypeForParent,
  type VaultFolder,
} from "./vault.server";
import type { Role } from "./humans.server";
import { formatRecord, query } from "./generic.server";
import type { FileRef } from "./vault.types";
import { withReadmeBody } from "./project.types";
import {
  CAMP_FILE,
  CARD_AUTHOR_FIELD,
  CARD_AUTHOR_ID_FIELD,
  FIRST_CAMP_TITLE,
  KANBAN_GARDEN_FOLDER,
  PHASE_START_FIELD,
  QUEST_FILE,
  campFile,
  campFolderName,
  canReorder,
  cardFileName,
  deleteRefusal,
  documentBody,
  findCard,
  findPlace,
  nextCampNumber,
  nextCardNumber,
  nextSideQuestNumber,
  numbered,
  orderAfterFocus,
  orderAfterMove,
  planRenumbering,
  readProjectN03,
  sideQuestFolderName,
  sideQuestRef,
  withCheck,
  withFields,
  type CampMove,
  cardFiling,
  withFiling,
  cardAuthorId,
  cardSaying,
  withAnswer,
  withKind,
  routeText,
  type CardKind,
  type CheckKey,
  type CheckPosition,
  type Person,
  type ProjectN03,
  type RouteCamp,
} from "./projectN03";
import { isLettersFolderType, isProjectN03Folder } from "./vaultFolderTypes";

const README_NAME = "README.md";

/**
 * Gives a `project-n03` project what it starts with. Each part is made
 * only if it is missing: a README if there is none, the first camp if the
 * project has no camp at all. So it adds nothing to a project that has
 * moved on from Orient. Does nothing for a folder that isn't a
 * `project-n03` project itself.
 */
export async function applyProjectN03Shape(folder: VaultFolder, now: Date = new Date()): Promise<VaultFolder> {
  if (!isProjectN03Folder(folder) || !folder.is_folder_type_root) return folder;
  const { folders, files } = await listFolderChildren(folder.human_id, folder._id);

  if (!files.some((f) => f.name.toLowerCase() === README_NAME.toLowerCase())) {
    await createFileRef({
      human_id: folder.human_id,
      name: README_NAME,
      content: `# ${folder.name}\n`,
      content_type: "text/markdown",
      folder_id: folder._id,
    });
  }

  if (!folders.some((f) => numbered(f.name))) {
    const camp = await createVaultFolder({
      human_id: folder.human_id,
      name: campFolderName(0, FIRST_CAMP_TITLE),
      parent_folder_id: folder._id,
    });
    if (!camp) throw new Error("The project's first camp didn't save");
    await createFileRef({
      human_id: folder.human_id,
      name: CAMP_FILE,
      content: campFile({ title: FIRST_CAMP_TITLE, start: now.toISOString() }),
      content_type: "text/markdown",
      folder_id: camp._id,
    });
  }
  return folder;
}

/**
 * Reads a `project-n03` project's camps, side-quests and cards
 * (`readProjectN03`) in three queries whatever its size: the camps, the
 * side-quests inside them, and the markdown in all of those folders. A
 * file that has been archived is on its way out and is not read. What
 * each file says comes back beside the project, by the file's id, for
 * the page to show the documents of the place being looked at.
 *
 * The project's Kanban Garden, if it has one, comes back too: it stands
 * beside the camps, so it is found among them at no further cost. Its
 * columns and cards are a board's, not the path's, and are not read. Nor
 * is the folder its letters are kept in, which stands there too: a
 * letter is no part of the route (`projectN03Letters.server.ts`).
 */
export async function loadProjectN03(
  projectFolder: VaultFolder,
): Promise<{ project: ProjectN03; content: Map<string, string>; kanbanGarden: VaultFolder | null }> {
  const humanId = projectFolder.human_id;
  const childrenOf = async (parentIds: string[]): Promise<VaultFolder[]> => {
    if (!parentIds.length) return [];
    const result = await query<[VaultFolder[]]>(
      `SELECT * FROM vault_folders WHERE human_id = $humanId AND parent_folder_id IN $parentIds`,
      { humanId, parentIds },
    );
    return (result?.[0] ?? []).map(formatRecord);
  };
  const inProject = await childrenOf([projectFolder._id]);
  const kanbanGarden = kanbanGardenAmong(inProject);
  const camps = inProject.filter((f) => !isKanbanGarden(f) && !isLettersFolderType(f.folder_type));
  const sideQuests = await childrenOf(camps.map((f) => f._id));
  const folders = [...camps, ...sideQuests];

  const folderIds = folders.map((f) => f._id);
  const filesResult = folderIds.length
    ? await query<[FileRef[]]>(
        `SELECT id, name, folder_id, content FROM file_refs
         WHERE human_id = $humanId AND folder_id IN $folderIds
           AND (archived_at = NONE OR archived_at = null)`,
        { humanId, folderIds },
      )
    : null;
  const files = (filesResult?.[0] ?? []).map(formatRecord);

  const project = readProjectN03(
    projectFolder._id,
    folders.map((f) => ({ id: f._id, name: f.name, parentId: f.parent_folder_id })),
    files.map((f) => ({ id: f._id, name: f.name, folderId: f.folder_id, content: f.content })),
  );
  return { project, content: new Map(files.map((f) => [f._id, f.content ?? ""])), kanbanGarden };
}

/** A board itself (`kanban-garden`, see `vaultFolderTypes.ts`), not a
 * column inside one, which only inherits the type. */
function isKanbanGarden(folder: Pick<VaultFolder, "folder_type" | "is_folder_type_root">): boolean {
  return folder.folder_type === "kanban-garden" && !!folder.is_folder_type_root;
}

/** The project's Kanban Garden among the folders directly in it. Only
 * one is meant to be; if there are more, it is the first made. */
function kanbanGardenAmong(inProject: VaultFolder[]): VaultFolder | null {
  return inProject.filter(isKanbanGarden).sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null;
}

/** The project's Kanban Garden, if it has one, for a page that wants the
 * board and not the path (`loadProjectN03` hands back both). */
export async function findKanbanGarden(projectFolder: VaultFolder): Promise<VaultFolder | null> {
  return kanbanGardenAmong((await listFolderChildren(projectFolder.human_id, projectFolder._id)).folders);
}

// ─── Writing ─────────────────────────────────────────────────────────────────
//
// What someone who writes the project's content may change from its page.
// Each of these reads the project again first and acts only on a place or
// a card that is in it, so an id from an old page, or from another
// project, changes nothing. Who may call them is the route's to decide
// (`edit` or `campCards`, on the viewer's role), except where a write is
// held to whoever added the card, which is decided here because it is
// read from the card: `saveCard` with `onlyBy`, `setCardKind`, and
// `answerCard` without `anyCard`.

export type ProjectN03Write<T = unknown> = ({ ok: true } & T) | { ok: false; status: 400 | 403 | 404 | 409 | 500; error: string };

const GONE: ProjectN03Write<never> = { ok: false, status: 404, error: "That isn't in this project anymore." };
const SAVE_FAILED: ProjectN03Write<never> = { ok: false, status: 500, error: "That didn't save. Try again." };

/** Saves a markdown file's new content. Yesterday's words go into its
 * versions, as with any markdown file saved in the Vault
 * (`computeMdUpdate`). */
async function writeContent(file: FileRef, newContent: string): Promise<boolean> {
  const { content, md_versions } = computeMdUpdate(file, newContent);
  const content_hash = createHash("sha256").update(content, "utf8").digest("hex");
  return !!(await updateFileRef(file._id, { content, md_versions, content_hash }));
}

/** Rewrites what a document says and keeps its front matter, where its
 * title and a camp's times live. */
async function writeBody(fileId: string, body: string): Promise<boolean> {
  const file = await getFileRefById(fileId);
  return !!file && writeContent(file, withReadmeBody(file.content ?? "", body));
}

/**
 * Sets front matter fields of a camp's `camp.md` or a side-quest's
 * `quest.md` (`fileName`), or takes them out (null), and keeps the rest
 * of the file. A place with no such file yet is given one, with the
 * title it already goes by written down.
 */
async function writeFields(
  projectFolder: VaultFolder,
  place: { id: string; about: string | null; title: string },
  fileName: string,
  changes: Record<string, unknown>,
  body?: string,
): Promise<boolean> {
  if (place.about) {
    const file = await getFileRefById(place.about);
    if (!file) return false;
    const markdown = withFields(file.content ?? "", changes);
    return writeContent(file, body === undefined ? markdown : withReadmeBody(markdown, body));
  }
  const created = await createFileRef({
    human_id: projectFolder.human_id,
    name: fileName,
    content: withFields("", { title: place.title, ...changes }) + (body ?? ""),
    content_type: "text/markdown",
    folder_id: place.id,
  });
  return !!created;
}

/**
 * Adds a card saying `body` to the camp or side-quest whose folder is
 * `placeId`, numbered one past the project's highest
 * (`project-card-<number>.md`). A card is made by being written on, so
 * there is no card without words: an empty one is refused. Blank lines
 * before the first word are left off: on an empty sheet they are only
 * how far down it was pressed before writing began.
 *
 * `by` is who added it, written onto the card then (a Vault file has no
 * author of its own, and a version carries only a date). Saving the
 * card's words later keeps it, whoever saves (`saveCard`).
 *
 * `kind` is what its writer said it is as they wrote it (`CARD_KINDS`):
 * a need starts out waiting. Nothing said stores nothing.
 */
export async function addCard(
  projectFolder: VaultFolder,
  placeId: string,
  body: string,
  by?: Person,
  kind: CardKind | null = null,
): Promise<ProjectN03Write<{ cardId: string }>> {
  if (!body.trim()) return { ok: false, status: 400, error: "Write something on the card first." };
  const { project } = await loadProjectN03(projectFolder);
  const place = findPlace(project, placeId);
  if (!place) return GONE;
  const created = await createFileRef({
    human_id: projectFolder.human_id,
    name: cardFileName(nextCardNumber(project)),
    content: withKind(by ? withFields("", { [CARD_AUTHOR_FIELD]: by.name, [CARD_AUTHOR_ID_FIELD]: by.id }) : "", kind) + body.replace(/^(?:[ \t]*\r?\n)+/, ""),
    content_type: "text/markdown",
    folder_id: place.sideQuest?.id ?? place.camp.id,
  });
  if (!created) return { ok: false, status: 500, error: "The card didn't save. Try again." };
  return { ok: true, cardId: created._id };
}

const NOT_YOURS: ProjectN03Write<never> = { ok: false, status: 403, error: "That card isn't yours to change." };

/** Saves what the card `cardId` says. With `onlyBy`, only if that is who
 * added it: for someone who writes cards here and doesn't write the
 * project (a Client), whose own cards are the ones they may reword. */
export async function saveCard(projectFolder: VaultFolder, cardId: string, body: string, onlyBy?: string): Promise<ProjectN03Write> {
  const { project, content } = await loadProjectN03(projectFolder);
  if (!findCard(project, cardId)) return GONE;
  if (onlyBy !== undefined && cardAuthorId(content.get(cardId) ?? null) !== onlyBy) return NOT_YOURS;
  return (await writeBody(cardId, body)) ? { ok: true } : GONE;
}

/**
 * Says what the card `cardId` is (`withKind`): a kind, or nothing (null).
 * Only whoever added it says so, whatever else they may do here: it is
 * the one thing about a card that only its writer knows. Only the card's
 * file is written, and only those fields, on the file as it is now, so
 * its words, its filing and any answer on it stay (an answer is never
 * taken off by this).
 * Saying what it already says writes nothing.
 */
export async function setCardKind(projectFolder: VaultFolder, cardId: string, kind: CardKind | null, by: string): Promise<ProjectN03Write> {
  const { project } = await loadProjectN03(projectFolder);
  const file = findCard(project, cardId) ? await getFileRefById(cardId) : null;
  if (!file) return GONE;
  const content = file.content ?? "";
  if (cardAuthorId(content) !== by) return NOT_YOURS;
  const changed = withKind(content, kind);
  // Compared as read, not as text: front matter written by hand in
  // another style would otherwise be rewritten by a press that changes nothing.
  if (JSON.stringify(cardSaying(changed)) === JSON.stringify(cardSaying(content))) return { ok: true };
  return (await writeContent(file, changed)) ? { ok: true } : SAVE_FAILED;
}

/**
 * Answers the need waiting on the card `cardId` by writing `answer` on
 * it, in place of any answer before. A need is not quieted with nothing
 * said: an empty answer is refused. So is one for a card whose need is
 * not waiting (answered already from another page, taken off, or never
 * one). `anyCard` is whether `by` may answer a card they didn't add
 * (whoever writes the project); without it only their own, which is
 * all `by` is for: who answered is not written down. Only the need's fields are written, on the file
 * as it is now.
 */
export async function answerCard(projectFolder: VaultFolder, cardId: string, answer: string, by: string, anyCard: boolean): Promise<ProjectN03Write> {
  const said = answer.trim();
  if (!said) return { ok: false, status: 400, error: "Write the answer first." };
  const { project } = await loadProjectN03(projectFolder);
  const file = findCard(project, cardId) ? await getFileRefById(cardId) : null;
  if (!file) return GONE;
  const content = file.content ?? "";
  if (!anyCard && cardAuthorId(content) !== by) return NOT_YOURS;
  if (cardSaying(content).need !== "waiting") return { ok: false, status: 409, error: "This isn't waiting on an answer anymore." };
  return (await writeContent(file, withAnswer(content, said))) ? { ok: true } : SAVE_FAILED;
}

/** Removes the card `cardId`, for good. */
export async function deleteCard(projectFolder: VaultFolder, cardId: string): Promise<ProjectN03Write> {
  const { project } = await loadProjectN03(projectFolder);
  if (!findCard(project, cardId)) return GONE;
  await deleteFileRef(cardId);
  return { ok: true };
}

/**
 * Saves the summary of the camp or side-quest whose folder is `placeId`:
 * what its `camp.md` or `quest.md` says. One that has no such file yet
 * (a folder made by hand) is given it, with the title it already goes by
 * written down, so a heading in the summary doesn't rename the place.
 */
export async function saveSummary(projectFolder: VaultFolder, placeId: string, body: string): Promise<ProjectN03Write> {
  const { project } = await loadProjectN03(projectFolder);
  const place = findPlace(project, placeId);
  if (!place) return GONE;
  const { about, title } = place.sideQuest ?? place.camp;
  if (about) return (await writeBody(about, body)) ? { ok: true } : GONE;
  const created = await createFileRef({
    human_id: projectFolder.human_id,
    name: place.sideQuest ? QUEST_FILE : CAMP_FILE,
    // A `quest.md` is written the same way: a title, then what it says.
    content: campFile({ title }, body),
    content_type: "text/markdown",
    folder_id: placeId,
  });
  return created ? { ok: true } : { ok: false, status: 500, error: "The summary didn't save. Try again." };
}

// ─── Checks ──────────────────────────────────────────────────────────────────
//
// A camp's five checks (`projectN03.ts`), kept in its `camp.md`. A person
// calls each one; nothing here works one out. Who may is the route's to
// decide, as for every write here, and is not a lock: the Vault takes the
// same change to a `camp.md` from anyone who writes the project.
//
// Each write here reads the file again and changes only its own part, so
// two people who each opened the page before the other wrote both keep
// what they did: two checks of one camp, a check and a card filed. That
// is about pages gone stale, and is all it is: nothing is locked, so two
// writes to one file that overlap on the server (within the one read and
// write) keep the later one.

/** Changes the `camp.md` of the camp `campId`, making one first for a
 * camp put there by hand that has none. Null if the project has no such
 * camp. A side-quest is not a camp, and has no checks. */
async function writeCamp(
  projectFolder: VaultFolder,
  campId: string,
  change: (markdown: string) => string,
): Promise<boolean | null> {
  const { project } = await loadProjectN03(projectFolder);
  const camp = project.camps.find((c) => c.id === campId);
  if (!camp) return null;
  const file = camp.about
    ? await getFileRefById(camp.about)
    : await createFileRef({
        human_id: projectFolder.human_id,
        name: CAMP_FILE,
        content: campFile({ title: camp.title }),
        content_type: "text/markdown",
        folder_id: camp.id,
      });
  return !!file && writeContent(file, change(file.content ?? ""));
}

/**
 * Sets the check `key` of the camp `campId` to `position`, any of the
 * three, not looked at included, and writes down who set it and when in
 * place of whoever did last, also when it already stood there. No card
 * is changed by it.
 */
export async function setCheck(
  projectFolder: VaultFolder,
  campId: string,
  key: CheckKey,
  position: CheckPosition,
  by: Person,
  now: Date = new Date(),
): Promise<ProjectN03Write> {
  const entry = { is: position, by: by.name, "by-id": by.id, at: now.toISOString() };
  const written = await writeCamp(projectFolder, campId, (markdown) => withCheck(markdown, key, entry));
  if (written === null) return GONE;
  return written ? { ok: true } : SAVE_FAILED;
}

/**
 * Files the card `cardId` under the check `key` (`filed`), or takes it
 * out from under it; with no `key`, takes it out from under all five.
 * Any card of the project, whoever wrote it: a camp's own or one of its
 * side-quests', under the checks of its camp. Only the card's file is
 * written, and only what it is filed under: its words, who added it,
 * every check and every dot stay as they were, and who filed it is not
 * written down. Filing it where it already is writes nothing.
 */
export async function fileCard(
  projectFolder: VaultFolder,
  cardId: string,
  key: CheckKey | null,
  filed: boolean,
): Promise<ProjectN03Write> {
  const { project } = await loadProjectN03(projectFolder);
  const file = findCard(project, cardId) ? await getFileRefById(cardId) : null;
  if (!file) return GONE;
  const content = file.content ?? "";
  const under = cardFiling(content);
  const next = key === null ? [] : filed ? [...under, key] : under.filter((k) => k !== key);
  const changed = withFiling(content, next);
  if (cardFiling(changed).join() === under.join()) return { ok: true };
  return (await writeContent(file, changed)) ? { ok: true } : SAVE_FAILED;
}

// ─── Changing the map ────────────────────────────────────────────────────────
//
// Camps and side-quests: added, renamed, moved, deleted; and focus moved
// on. What is allowed is decided in `projectN03.ts`, from the project as
// it is read here, so the page and these agree. A change to the path is
// several writes (folders renamed, a `camp.md` or two rewritten), one
// after another; the reader makes sense of a project caught between two
// of them, and doing the change again finishes it.

/** The reader orders the places and their cards; query order in the content map doesn't matter. */
export function planRevision(project: ProjectN03, content: Map<string, string>): string {
  const hash = createHash("sha256").update(JSON.stringify(project));
  for (const camp of project.camps) {
    for (const place of [camp, ...camp.sideQuests]) {
      // Not where a check stands, what a card is filed under or what it is
      // said to be (`routeText`): a draft is not refused over any of them,
      // and so does not guard them. A
      // draft that removes a camp still ahead removes with it any check
      // called on that camp since the draft was opened.
      if (place.about) hash.update(routeText(content.get(place.about) ?? ""));
      for (const card of place.cards) hash.update(routeText(content.get(card.id) ?? ""));
    }
  }
  return hash.digest("hex");
}

function parseRoutePlan(json: string): RouteCamp[] | null {
  let route;
  try {
    route = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(route)) return null;
  const ids = new Set<string>();
  function named(place: { id: string; title: string }, keys: number): boolean {
    if (!place || Object.keys(place).length !== keys || typeof place.id !== "string" || !place.id.trim() || ids.has(place.id)) return false;
    if (typeof place.title !== "string" || !place.title.trim()) return false;
    ids.add(place.id);
    place.title = place.title.trim();
    return true;
  }
  for (const camp of route) {
    if (!named(camp, 6) || typeof camp.summary !== "string" || typeof camp.phaseStart !== "string" || typeof camp.from !== "string") return null;
    if (!Array.isArray(camp.sideQuests) || !camp.sideQuests.every((quest: RouteCamp["sideQuests"][number]) => named(quest, 2))) return null;
    camp.phaseStart = camp.phaseStart.trim();
  }
  return route;
}

const PLAN_FAILED: ProjectN03Write<never> = {
  ok: false, status: 500, error: "The route didn't finish saving. Reload to see what was saved before trying again.",
};

export async function saveRoutePlan(folder: VaultFolder, revision: string, json: string): Promise<ProjectN03Write> {
  const route = parseRoutePlan(json);
  if (!route) return { ok: false, status: 400, error: "Check the route and give every camp and side-quest a name." };
  try {
    const { project, content } = await loadProjectN03(folder);
    if (revision !== planRevision(project, content)) {
      return { ok: false, status: 409, error: "The route has changed. Reload before editing it again." };
    }
    return await applyRoutePlan(folder, project, content, route);
  } catch {
    return PLAN_FAILED;
  }
}

async function applyRoutePlan(folder: VaultFolder, project: ProjectN03, content: Map<string, string>, route: RouteCamp[]): Promise<ProjectN03Write> {
  const camps = new Map(project.camps.map((camp) => [camp.id, camp]));
  const quests = new Map(project.camps.flatMap((camp) => camp.sideQuests.map((quest) => [quest.id, { camp, quest }] as const)));
  const kept = new Set<string>();
  const refs = new Map<string, { camp: number; sideQuest: number }>();
  for (const [index, camp] of route.entries()) {
    const old = camps.get(camp.id);
    if (!old && !camp.id.startsWith("new:")) return GONE;
    kept.add(camp.id);
    // Like editSideQuest, append arrivals after the highest number, even across gaps.
    let next = old ? nextSideQuestNumber(old) : 1;
    for (const quest of camp.sideQuests) {
      const source = quests.get(quest.id);
      if (!source && !quest.id.startsWith("new:")) return GONE;
      kept.add(quest.id);
      refs.set(quest.id, { camp: index, sideQuest: source && source.camp.id === camp.id ? source.quest.number : next++ });
    }
  }
  const used = new Set<string>();
  for (const [index, camp] of route.entries()) {
    if (!camp.from) continue;
    const ref = refs.get(camp.from);
    if (!ref || ref.camp === index || used.has(camp.from)) {
      return { ok: false, status: 400, error: "Choose a side-quest from another camp that hasn't led to a camp already." };
    }
    used.add(camp.from);
  }
  const remove: string[] = [];
  for (const [index, camp] of project.camps.entries()) {
    if (camp.state !== "upcoming" && route[index]?.id !== camp.id) {
      return { ok: false, status: 409, error: "A camp that has had focus must stay in place." };
    }
    for (const sideQuest of [null, ...camp.sideQuests]) {
      const id = sideQuest?.id ?? camp.id;
      if (kept.has(id)) continue;
      const refusal = deleteRefusal({ camp, sideQuest });
      if (refusal) return { ok: false, status: 409, error: refusal };
      remove.push(id);
    }
  }

  // Write each document once, before renames propagate Vault links into its text.
  // Only real folder ids cross the Vault boundary; draft ids are local to this plan.
  const renames = new Map<string, string>();
  const moves = new Map<string, string>();
  for (const [index, camp] of route.entries()) {
    const old = camps.get(camp.id);
    const name = old && old.title === camp.title
      ? old.folderName.replace(/^\d+/, String(index))
      : campFolderName(index, camp.title);
    const id = old?.id ?? (await createVaultFolder({ human_id: folder.human_id, name, parent_folder_id: folder._id }))?._id;
    if (!id) return PLAN_FAILED;
    if (old && name !== old.folderName) renames.set(id, name);
    const changes: Record<string, string | null> = {};
    const summary = old?.about ? documentBody(content.get(old.about) ?? "") : "";
    // A hand-made camp may take its title from a heading in the old summary.
    if (camp.title !== old?.title || camp.summary !== summary) changes.title = camp.title;
    if (camp.phaseStart !== (old?.phaseStart ?? "")) changes[PHASE_START_FIELD] = camp.phaseStart || null;
    const from = camp.from ? sideQuestRef(refs.get(camp.from)!) : null;
    if (from !== (old?.from ? sideQuestRef(old.from) : null)) changes.from = from;
    if (Object.keys(changes).length) {
      const place = old ?? { id, about: null, title: camp.title };
      if (!(await writeFields(folder, place, CAMP_FILE, changes, camp.summary !== summary ? camp.summary : undefined))) return PLAN_FAILED;
    }
    for (const quest of camp.sideQuests) {
      const source = quests.get(quest.id);
      const number = refs.get(quest.id)!.sideQuest;
      const questName = sideQuestFolderName(number, quest.title);
      const moving = source && source.camp.id !== camp.id;
      if (moving) moves.set(quest.id, id);
      if (source && (moving || source.quest.title !== quest.title) && source.quest.folderName !== questName) renames.set(quest.id, questName);
      if (source?.quest.title === quest.title) continue;
      const questId = source?.quest.id ?? (await createVaultFolder({ human_id: folder.human_id, name: questName, parent_folder_id: id }))?._id;
      if (!questId) return PLAN_FAILED;
      const place = source?.quest ?? { id: questId, about: null, title: quest.title };
      if (!(await writeFields(folder, place, QUEST_FILE, { title: quest.title }))) return PLAN_FAILED;
    }
  }
  for (const [id, parentId] of moves) {
    const [quest, parent] = await Promise.all([getFolderById(id), getFolderById(parentId)]);
    if (!quest || !parent || !(await moveVaultFolder(quest, parent))) return PLAN_FAILED;
  }
  for (const [id, name] of renames) {
    if (!(await updateVaultFolder(id, { name }))) return PLAN_FAILED;
  }
  for (const id of remove) await deleteVaultFolderCascade(id);
  return { ok: true };
}

/** Puts the camps in `order` (`planRenumbering`): renames the folders
 * whose number changed, and rewrites the forks that named them. */
async function applyOrder(projectFolder: VaultFolder, project: ProjectN03, order: string[]): Promise<void> {
  const { renames, forks } = planRenumbering(project, order);
  for (const { id, name } of renames) await updateVaultFolder(id, { name });
  for (const { campId, from } of forks) {
    const camp = project.camps.find((c) => c.id === campId);
    if (camp) await writeFields(projectFolder, camp, CAMP_FILE, { from });
  }
}

/** Adds a camp called `title` at the end of the path, still ahead (and
 * so in the path's last phase, if it has one). */
export async function addCamp(projectFolder: VaultFolder, rawTitle: string): Promise<ProjectN03Write<{ placeId: string }>> {
  const title = rawTitle.trim();
  if (!title) return { ok: false, status: 400, error: "Give the camp a name." };
  const { project } = await loadProjectN03(projectFolder);
  const folder = await createVaultFolder({
    human_id: projectFolder.human_id,
    name: campFolderName(nextCampNumber(project), title),
    parent_folder_id: projectFolder._id,
  });
  if (!folder) return SAVE_FAILED;
  await createFileRef({
    human_id: projectFolder.human_id,
    name: CAMP_FILE,
    content: campFile({ title }),
    content_type: "text/markdown",
    folder_id: folder._id,
  });
  return { ok: true, placeId: folder._id };
}

/**
 * Renames the camp `campId`, and says which side-quest it came out of
 * (`fromSideQuestId`, a side-quest of another camp) or that it came out
 * of none (null). Its folder is renamed to match its new name.
 */
export async function editCamp(
  projectFolder: VaultFolder,
  campId: string,
  rawTitle: string,
  fromSideQuestId: string | null,
): Promise<ProjectN03Write> {
  const title = rawTitle.trim();
  if (!title) return { ok: false, status: 400, error: "Give the camp a name." };
  const { project } = await loadProjectN03(projectFolder);
  const camp = project.camps.find((c) => c.id === campId);
  if (!camp) return GONE;

  let from: string | null = null;
  if (fromSideQuestId) {
    const source = findPlace(project, fromSideQuestId);
    if (!source?.sideQuest || source.camp.id === campId) return GONE;
    from = sideQuestRef({ camp: source.camp.number, sideQuest: source.sideQuest.number });
  }
  if (!(await writeFields(projectFolder, camp, CAMP_FILE, { title, from }))) return SAVE_FAILED;
  const name = campFolderName(camp.number, title);
  if (name !== camp.folderName) await updateVaultFolder(camp.id, { name });
  return { ok: true };
}

/** Puts the camps in `order` (camp ids, every camp once), when they may
 * stand so (`canReorder`): only camps still ahead move. */
export async function reorderCamps(projectFolder: VaultFolder, order: string[]): Promise<ProjectN03Write> {
  const { project } = await loadProjectN03(projectFolder);
  if (!canReorder(project, order)) return { ok: false, status: 409, error: "The camps can't stand in that order." };
  await applyOrder(projectFolder, project, order);
  return { ok: true };
}

/**
 * Starts a phase called `name` at the camp `campId`, or renames the one
 * that starts there; it runs until the next camp that starts one. An
 * empty `name` ends it there: its camps join the phase before (or none).
 */
export async function setPhaseStart(projectFolder: VaultFolder, campId: string, rawName: string): Promise<ProjectN03Write> {
  const { project } = await loadProjectN03(projectFolder);
  const camp = project.camps.find((c) => c.id === campId);
  if (!camp) return GONE;
  const name = rawName.trim() || null;
  if (name === camp.phaseStart) return { ok: true };
  return (await writeFields(projectFolder, camp, CAMP_FILE, { [PHASE_START_FIELD]: name })) ? { ok: true } : SAVE_FAILED;
}

/** Moves the camp `campId` one place along the path (`campMoves`). */
export async function moveCamp(projectFolder: VaultFolder, campId: string, direction: CampMove): Promise<ProjectN03Write> {
  const { project } = await loadProjectN03(projectFolder);
  if (!project.camps.some((c) => c.id === campId)) return GONE;
  const order = orderAfterMove(project, campId, direction);
  if (!order) return { ok: false, status: 409, error: "That camp can't move there." };
  await applyOrder(projectFolder, project, order);
  return { ok: true };
}

/**
 * Moves focus on to the camp `campId`: it starts now, the camp that had
 * focus ends now, and it comes to stand right after that one on the path
 * (`orderAfterFocus`). Only to a camp still ahead; there is no going
 * back. The new camp is started before the old one is ended, so a write
 * that fails in between leaves two camps in focus, which reads as the
 * new one (`focusCamp`), never none.
 */
export async function moveFocus(projectFolder: VaultFolder, campId: string, now: Date = new Date()): Promise<ProjectN03Write> {
  const { project } = await loadProjectN03(projectFolder);
  const camp = project.camps.find((c) => c.id === campId);
  if (!camp) return GONE;
  const order = orderAfterFocus(project, campId);
  if (!order) return { ok: false, status: 409, error: "Focus only moves on to a camp that hasn't had it." };

  const at = now.toISOString();
  if (!(await writeFields(projectFolder, camp, CAMP_FILE, { start: at }))) return SAVE_FAILED;
  for (const had of project.camps.filter((c) => c.state === "focus")) {
    await writeFields(projectFolder, had, CAMP_FILE, { end: at });
  }
  await applyOrder(projectFolder, project, order);
  return { ok: true };
}

/** Adds a side-quest called `title` to the camp `campId`. */
export async function addSideQuest(
  projectFolder: VaultFolder,
  campId: string,
  rawTitle: string,
): Promise<ProjectN03Write<{ placeId: string }>> {
  const title = rawTitle.trim();
  if (!title) return { ok: false, status: 400, error: "Give the side-quest a name." };
  const { project } = await loadProjectN03(projectFolder);
  const camp = project.camps.find((c) => c.id === campId);
  if (!camp) return GONE;
  const folder = await createVaultFolder({
    human_id: projectFolder.human_id,
    name: sideQuestFolderName(nextSideQuestNumber(camp), title),
    parent_folder_id: camp.id,
  });
  if (!folder) return SAVE_FAILED;
  await createFileRef({
    human_id: projectFolder.human_id,
    name: QUEST_FILE,
    content: campFile({ title }),
    content_type: "text/markdown",
    folder_id: folder._id,
  });
  return { ok: true, placeId: folder._id };
}

/**
 * Renames the side-quest `sideQuestId` and, if `toCampId` is another
 * camp, moves it there: its folder goes into that camp's, numbered after
 * the side-quests already there, and the camp it led to (if any) is told
 * where it is now.
 */
export async function editSideQuest(
  projectFolder: VaultFolder,
  sideQuestId: string,
  rawTitle: string,
  toCampId: string,
): Promise<ProjectN03Write> {
  const title = rawTitle.trim();
  if (!title) return { ok: false, status: 400, error: "Give the side-quest a name." };
  const { project } = await loadProjectN03(projectFolder);
  const place = findPlace(project, sideQuestId);
  const to = project.camps.find((c) => c.id === toCampId);
  if (!place?.sideQuest || !to) return GONE;
  const sideQuest = place.sideQuest;

  if (!(await writeFields(projectFolder, sideQuest, QUEST_FILE, { title }))) return SAVE_FAILED;
  const moving = to.id !== place.camp.id;
  const number = moving ? nextSideQuestNumber(to) : sideQuest.number;
  if (moving) {
    const [folder, parent] = await Promise.all([getFolderById(sideQuest.id), getFolderById(to.id)]);
    if (!folder || !parent) return GONE;
    await moveVaultFolder(folder, parent);
  }
  const name = sideQuestFolderName(number, title);
  if (name !== sideQuest.folderName) await updateVaultFolder(sideQuest.id, { name });
  if (moving && sideQuest.ledTo) {
    const led = project.camps.find((c) => c.id === sideQuest.ledTo);
    if (led) await writeFields(projectFolder, led, CAMP_FILE, { from: sideQuestRef({ camp: to.number, sideQuest: number }) });
  }
  return { ok: true };
}

/**
 * Deletes the camp or side-quest whose folder is `placeId`, when it can
 * be (`deleteRefusal`): with its summary, for good. A camp that came out
 * of a deleted side-quest no longer says so; the camps after a deleted
 * camp close up. Comes back with the camp to look at next: a deleted
 * side-quest's camp, or none.
 */
export async function deletePlace(
  projectFolder: VaultFolder,
  placeId: string,
): Promise<ProjectN03Write<{ campId: string | null }>> {
  const { project } = await loadProjectN03(projectFolder);
  const place = findPlace(project, placeId);
  if (!place) return GONE;
  const refusal = deleteRefusal(place);
  if (refusal) return { ok: false, status: 409, error: refusal };

  if (place.sideQuest) {
    const led = project.camps.find((c) => c.id === place.sideQuest!.ledTo);
    if (led) await writeFields(projectFolder, led, CAMP_FILE, { from: null });
    await deleteVaultFolderCascade(place.sideQuest.id);
    return { ok: true, campId: place.camp.id };
  }
  await deleteVaultFolderCascade(place.camp.id);
  await applyOrder(
    projectFolder,
    project,
    project.camps.filter((c) => c.id !== place.camp.id).map((c) => c.id),
  );
  return { ok: true, campId: null };
}

// ─── The Kanban Garden ──────────────────────────────────────────────────────────

/**
 * Gives the project its Kanban Garden: a `kanban-garden` board
 * (`vaultFolderTypes.ts`) in a folder of its own beside the camps, which
 * the backpack on the project's page links to. A project has one
 * (Gerald, 2026-12-10); whether it may have this one is the Vault's own
 * check (`validateFolderTypeForParent`), the same one a board made from
 * the CLI goes through, so the two never disagree. `actingRole` is the
 * platform role that check is given. Adding it is a Guide's, which is
 * the route's to decide, as for every write here.
 *
 * The board starts with no columns. Its id is worked out from the
 * project, as the Letters folder's is, so two people adding it at once
 * make the one folder.
 */
export async function addKanbanGarden(
  projectFolder: VaultFolder,
  actingRole: Role,
): Promise<ProjectN03Write<{ folderId: string }>> {
  const refusal = await validateFolderTypeForParent(projectFolder, "kanban-garden", actingRole);
  if (refusal) return { ok: false, status: 409, error: refusal };
  // A folder of that name that isn't a board: two of one name in a
  // folder can't be told apart by path.
  const { folders } = await listFolderChildren(projectFolder.human_id, projectFolder._id);
  if (folders.some((f) => f.name.toLowerCase() === KANBAN_GARDEN_FOLDER)) {
    return { ok: false, status: 409, error: `This project already has a folder called ${KANBAN_GARDEN_FOLDER}. Rename it in the Vault first.` };
  }
  const folder = await createVaultFolder({
    human_id: projectFolder.human_id,
    name: KANBAN_GARDEN_FOLDER,
    parent_folder_id: projectFolder._id,
    folder_type: "kanban-garden",
    id: systemVaultFolderKey(projectFolder.human_id, KANBAN_GARDEN_FOLDER, projectFolder._id),
  });
  return folder ? { ok: true, folderId: folder._id } : SAVE_FAILED;
}
