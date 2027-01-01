/**
 * The desk as paper (Austin, 2026-11-30): "make these all look like paper
 * things, like letters that were written", and of letters written back
 * to each other, "you can see that 4 were replied to each other, and
 * there's a long string going here, versus 1 was just the first letter",
 * "it should be obvious who is on that string".
 *
 * The rule: a stack is a letter and every letter written back to it,
 * through "Write a letter from this", that you are shown. Everything on
 * the desk is built only from what you are shown.
 *
 * - What links two letters is the kept reflection one was started from
 *   (`carryReflectionIntoLetter`), and nothing else. No reply, no field a
 *   writer fills in.
 * - Letters that connect that way, directly or through each other, are
 *   one stack, in the order they were first sent, branches included. A
 *   letter sent again keeps its place (`firstSentAt`).
 * - A letter that answers one the viewer is not shown starts its own
 *   stack for them. The desk is built as if a letter they can't open did
 *   not exist: no count, name, position or ordering is worked out from
 *   it. That is held here by the first thing `buildDesk` does: a link
 *   with an end outside the rows it was handed is dropped before
 *   anything is computed. The caller hands it the viewer's rows
 *   (`deskRows`) and sends the browser the result, never the links.
 * - A draft started from a reflection sits on the stack it answers for
 *   whoever started it, outside the stack's count and writers. For
 *   anyone else who is shown that draft (the rest of the team, for a
 *   guide's) it is with the other drafts, as it was (Austin, 2026-11-30).
 * - Stacks sit in order of the most recent letter in each.
 *
 * The 2026-10-29 ruling (one letter at a time: no thread, no quoted
 * text, no count of replies) is lifted on the desk only. A letter's own
 * page still shows that letter alone.
 *
 * Pure: no database, no clock.
 */
import { deskRows, type DeskRowFields, type House, type LetterHouses, type LetterViewer } from "./letterHouses";

/** One letter started from what its writer kept about another. */
export type LetterLink = {
  /** The letter that was started. */
  letterFileId: string;
  /** The letter its writer was reading. */
  readLetterFileId: string;
  /** Who started it: whose reflection it carries. */
  startedByHumanId: string | null;
};

/** A tab row as the desk reads it (`LetterRow` has all of it). */
export type StackRowFields = {
  fileId: string;
  sentDate: string | null;
  firstSentAt: string | null;
  houses: LetterHouses | null;
};

export type DeskStack<R> = {
  /** The sent letters, first sent first. Its length is the count. */
  letters: R[];
  /** Who wrote them, each once, in the order they first wrote. A letter
   * from before houses is from nobody, here as everywhere, and adds no
   * one. */
  writerIds: string[];
  /** The viewer's own drafts started from a letter in this stack. */
  drafts: R[];
};

export type Desk<R> = {
  /** Drafts on no stack, in the order they were handed in. */
  drafts: R[];
  /** Most recent letter first. */
  stacks: DeskStack<R>[];
};

/** Who a sent letter is from: whoever its houses name. A letter from
 * before houses names nobody: not on its envelope, not in the pack's
 * list, not on its own page, and not in a stack's writers. */
export function letterWriterId(row: Pick<StackRowFields, "houses">): string | null {
  return row.houses?.fromHumanId ?? null;
}

/** The desk as it leaves the server: the same shape by letter id. The
 * page draws each id from the viewer's rows. */
export type DeskIds = { drafts: string[]; stacks: { letters: string[]; writerIds: string[]; drafts: string[] }[] };

/** One viewer's desk from every letter on the project: their rows
 * (`deskRows`: what they are shown, and whether they may write each) and
 * the desk built from those rows and nothing else. The filter is inside,
 * so a caller cannot build a desk from letters the viewer is not shown;
 * `links` may be every link on the project. */
export function deskForViewer<R extends StackRowFields & DeskRowFields>(
  rows: readonly R[],
  viewer: LetterViewer,
  members: readonly { human: string; house: House | null }[],
  links: readonly LetterLink[],
  /** The project the desk is of, and whether it lists only the viewer's
   * own drafts (`deskRows`). */
  of: { projectId: string; ownDrafts?: boolean },
): { rows: (R & { writes: boolean })[]; desk: DeskIds } {
  const shown = deskRows(rows, viewer, members, of);
  const desk = buildDesk(shown, links, viewer);
  const ids = (list: readonly { fileId: string }[]) => list.map((r) => r.fileId);
  return { rows: shown, desk: { drafts: ids(desk.drafts), stacks: desk.stacks.map((s) => ({ letters: ids(s.letters), writerIds: s.writerIds, drafts: ids(s.drafts) })) } };
}

/** Whether this person wrote the letter themself. Their house's letters
 * by others are not theirs, and a letter from before houses is nobody's
 * on the desk. */
export function isOwnLetter(row: Pick<StackRowFields, "houses">, viewer: { humanId: string }): boolean {
  return !!row.houses && row.houses.fromHumanId === viewer.humanId;
}

export function buildDesk<R extends StackRowFields>(rows: readonly R[], links: readonly LetterLink[], viewer: { humanId: string }): Desk<R> {
  const sent = rows.filter((r) => !!r.sentDate);
  const sentIds = new Set(sent.map((r) => r.fileId));
  const draftIds = new Set(rows.filter((r) => !r.sentDate).map((r) => r.fileId));
  // First, before anything is worked out: only links between two letters
  // on this desk, and from a draft on it to a letter on it.
  const between = links.filter((l) => sentIds.has(l.letterFileId) && sentIds.has(l.readLetterFileId));
  const draftOn = new Map(
    links.filter((l) => draftIds.has(l.letterFileId) && sentIds.has(l.readLetterFileId) && l.startedByHumanId === viewer.humanId).map((l) => [l.letterFileId, l.readLetterFileId]),
  );

  // Letters that connect, directly or through each other, are one stack.
  const parent = new Map<string, string>(sent.map((r) => [r.fileId, r.fileId]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  for (const link of between) parent.set(find(link.letterFileId), find(link.readLetterFileId));

  const byRoot = new Map<string, DeskStack<R>>();
  for (const row of sent) {
    const root = find(row.fileId);
    const stack = byRoot.get(root) ?? { letters: [], writerIds: [], drafts: [] };
    stack.letters.push(row);
    byRoot.set(root, stack);
  }
  const drafts: R[] = [];
  for (const row of rows) {
    if (row.sentDate) continue;
    const on = draftOn.get(row.fileId);
    if (on) byRoot.get(find(on))!.drafts.push(row);
    else drafts.push(row);
  }

  const at = (r: R) => r.firstSentAt ?? "";
  const firstSentFirst = (a: R, b: R) => at(a).localeCompare(at(b)) || a.fileId.localeCompare(b.fileId);
  const stacks = [...byRoot.values()];
  for (const stack of stacks) {
    stack.letters.sort(firstSentFirst);
    for (const letter of stack.letters) {
      const writer = letterWriterId(letter);
      if (writer && !stack.writerIds.includes(writer)) stack.writerIds.push(writer);
    }
  }
  const latest = (s: DeskStack<R>) => s.letters[s.letters.length - 1];
  stacks.sort((a, b) => firstSentFirst(latest(b), latest(a)));
  return { drafts, stacks };
}
