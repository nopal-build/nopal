/**
 * The desk's stacks (`letterStacks.ts`, the desk round, 2026-11-30): a
 * stack is a letter and every letter written back to it, through "Write
 * a letter from this", that you are shown; everything on the desk is
 * built only from what you are shown. These are the round's gates on
 * the rule, held where it lives: the pure builder, fed each viewer's
 * rows by the desk's own filter (`deskRows`). No clock is read: every
 * instant is passed in.
 */
import { describe, expect, it } from "vitest";
import { deskRows, houseMembersFrom, type House, type LetterViewer } from "robustness-core/data/letterHouses";
import { buildDesk, deskForViewer, isOwnLetter, type LetterLink } from "robustness-core/data/letterStacks";

const sharing = [
  { human: "guideA", role: "Guide" },
  { human: "guideB", role: "Guide" },
  { human: "crafter", role: "Crafter" },
  { human: "observer", role: "Observer" },
  { human: "clientA", role: "Client" },
  { human: "clientB", role: "Client" },
];
const members = houseMembersFrom(sharing, []);
const viewer = (humanId: string): LetterViewer => {
  const role = sharing.find((s) => s.human === humanId)!.role;
  return { humanId, house: role === "Client" ? "clients" : "guides", guiding: role === "Guide" };
};

type Row = {
  fileId: string;
  sentDate: string | null;
  firstSentAt: string | null;
  houses: { fromHumanId: string; fromHouse: House; toHouse: House } | null;
  fromHumanId: string | null;
  toHouse: House | null;
  editedSinceSent: boolean;
  purpose: string | null;
};
const base = { editedSinceSent: false, purpose: null };
/** A sent letter. `n` is its place in the order things were first sent. */
const sent = (fileId: string, from: string, to: House, n: number): Row => ({
  ...base,
  fileId,
  sentDate: "2026-11-10",
  firstSentAt: `2026-11-10T10:${String(n).padStart(2, "0")}:00Z`,
  houses: { fromHumanId: from, fromHouse: from.startsWith("client") ? "clients" : "guides", toHouse: to },
  fromHumanId: from,
  toHouse: to,
});
const draft = (fileId: string, by: string, to: House): Row => ({ ...base, fileId, sentDate: null, firstSentAt: null, houses: null, fromHumanId: by.startsWith("client") ? by : null, toHouse: to });
const link = (letterFileId: string, readLetterFileId: string, startedByHumanId: string): LetterLink => ({ letterFileId, readLetterFileId, startedByHumanId });

/** The desk one person is shown: the desk's filter, then the stacks. */
const deskOf = (who: string, rows: Row[], links: LetterLink[]) => buildDesk(deskRows(rows, viewer(who), members, { projectId: "proj" }), links, { humanId: who });
const ids = (rows: { fileId: string }[]) => rows.map((r) => r.fileId);
const shape = (desk: ReturnType<typeof deskOf>) => ({ drafts: ids(desk.drafts), stacks: desk.stacks.map((s) => ({ letters: ids(s.letters), writers: s.writerIds, drafts: ids(s.drafts) })) });

describe("a stack is the sent letters linked through reflections that the viewer is shown", () => {
  // a1 to the clients; a2 written back to it by a client; a3 and a4 both
  // written back to a2 (a branch); alone has no link.
  const rows = [sent("a1", "guideA", "clients", 1), sent("alone", "guideB", "clients", 2), sent("a2", "clientA", "guides", 3), sent("a3", "guideB", "clients", 4), sent("a4", "guideA", "clients", 5)];
  const links = [link("a2", "a1", "clientA"), link("a3", "a2", "guideB"), link("a4", "a2", "guideA")];

  it("in the order they were first sent, the branch included, and its count is that number", () => {
    const desk = deskOf("guideA", rows, links);
    const stack = desk.stacks.find((s) => s.letters.some((l) => l.fileId === "a1"))!;
    expect(ids(stack.letters)).toEqual(["a1", "a2", "a3", "a4"]);
    expect(stack.letters.length).toBe(4);
    // Who wrote in it, each once, in the order they first wrote.
    expect(stack.writerIds).toEqual(["guideA", "clientA", "guideB"]);
  });

  it("a letter with no reflection link is a stack of one", () => {
    const desk = deskOf("guideA", rows, links);
    expect(shape(desk).stacks).toContainEqual({ letters: ["alone"], writers: ["guideB"], drafts: [] });
    expect(desk.stacks.length).toBe(2);
  });

  it("every letter on the desk is in exactly one stack, so each can be opened from it", () => {
    const desk = deskOf("clientA", rows, links);
    expect(desk.stacks.flatMap((s) => ids(s.letters)).sort()).toEqual(["a1", "a2", "a3", "a4", "alone"]);
  });

  it("stacks sit in order of the most recent letter in each", () => {
    expect(deskOf("guideA", rows, links).stacks.map((s) => s.letters[0].fileId)).toEqual(["a1", "alone"]);
    const later = [...rows, sent("newer", "guideB", "clients", 9)];
    expect(deskOf("guideA", later, links).stacks.map((s) => s.letters[0].fileId)).toEqual(["newer", "a1", "alone"]);
  });

  it("a letter sent again keeps its place: the order is by when it was first sent, whatever day its last send was", () => {
    const again = rows.map((r) => (r.fileId === "a1" ? { ...r, sentDate: "2026-11-29" } : r));
    const desk = deskOf("guideA", again, links);
    expect(ids(desk.stacks[0].letters)).toEqual(["a1", "a2", "a3", "a4"]);
    expect(desk.stacks.map((s) => s.letters[0].fileId)).toEqual(["a1", "alone"]);
  });
});

describe("what you are shown decides the stack", () => {
  // l1 to the clients; t, the team to the team, written back to l1; l3 to
  // the clients, written back to t. And a later letter, so stack order
  // has something to be worked out from.
  const rows = [sent("l1", "guideB", "clients", 1), sent("t", "guideA", "guides", 2), sent("l3", "guideB", "clients", 3), sent("other", "clientB", "guides", 4)];
  const links = [link("t", "l1", "guideA"), link("l3", "t", "guideB")];

  it("the team's desk shows one stack of three", () => {
    expect(shape(deskOf("guideA", rows, links)).stacks).toContainEqual({ letters: ["l1", "t", "l3"], writers: ["guideB", "guideA"], drafts: [] });
  });

  it("a client's desk shows two stacks, with no count or writer from the team's letter", () => {
    const desk = shape(deskOf("clientA", rows, links));
    expect(desk.stacks).toEqual([
      { letters: ["other"], writers: ["clientB"], drafts: [] },
      { letters: ["l3"], writers: ["guideB"], drafts: [] },
      { letters: ["l1"], writers: ["guideB"], drafts: [] },
    ]);
    expect(JSON.stringify(desk)).not.toContain('"t"');
    expect(JSON.stringify(desk)).not.toContain("guideA");
  });

  it("and nothing on it is worked out from that letter: the desk is the same as if the letter and its links did not exist", () => {
    const without = rows.filter((r) => r.fileId !== "t");
    for (const client of ["clientA", "clientB"]) {
      expect(deskOf(client, rows, links)).toEqual(deskOf(client, without, []));
      // Whenever the team's letter was sent, and whoever wrote it.
      const moved = rows.map((r) => (r.fileId === "t" ? { ...sent("t", "guideB", "guides", 30) } : r));
      expect(deskOf(client, moved, links)).toEqual(deskOf(client, without, []));
    }
  });

  it("a link to a letter that is not on the desk at all (archived, or another project's) joins nothing", () => {
    expect(shape(deskOf("guideA", [sent("x", "guideA", "clients", 1)], [link("x", "gone", "guideA")])).stacks).toEqual([{ letters: ["x"], writers: ["guideA"], drafts: [] }]);
  });
});

describe("drafts are open paper", () => {
  const rows = [sent("l1", "clientA", "guides", 1), sent("l2", "guideA", "clients", 2), draft("mine", "guideA", "clients"), draft("plain", "guideA", "clients"), draft("clientDraft", "clientA", "guides"), draft("clientPlain", "clientA", "guides")];
  const links = [link("l2", "l1", "guideA"), link("mine", "l2", "guideA"), link("clientDraft", "l2", "clientA")];

  it("a draft started from a reflection is on its stack for whoever started it, outside the count and the writers", () => {
    const desk = shape(deskOf("guideA", rows, links));
    expect(desk.stacks).toEqual([{ letters: ["l1", "l2"], writers: ["clientA", "guideA"], drafts: ["mine"] }]);
    expect(desk.drafts).toEqual(["plain"]);
  });

  it("the rest of the team sees that draft where they saw it before, with the other drafts, on no stack", () => {
    for (const mate of ["guideB", "crafter", "observer"]) {
      const desk = shape(deskOf(mate, rows, links));
      expect(desk.drafts, mate).toEqual(["mine", "plain"]);
      expect(desk.stacks, mate).toEqual([{ letters: ["l1", "l2"], writers: ["clientA", "guideA"], drafts: [] }]);
    }
  });

  it("a client's drafts are on no one else's desk, on a stack or off it", () => {
    expect(shape(deskOf("clientA", rows, links))).toEqual({ drafts: ["clientPlain"], stacks: [{ letters: ["l1", "l2"], writers: ["clientA", "guideA"], drafts: ["clientDraft"] }] });
    for (const other of ["clientB", "guideA", "guideB", "crafter", "observer"]) {
      expect(JSON.stringify(shape(deskOf(other, rows, links))), other).not.toMatch(/clientDraft|clientPlain/);
    }
    // And a client is shown no draft of the team's.
    expect(JSON.stringify(shape(deskOf("clientB", rows, links)))).not.toMatch(/mine|plain/);
  });
});

describe("whose letters", () => {
  const rows = [sent("byA", "guideA", "clients", 1), sent("byB", "guideB", "guides", 2), sent("byClient", "clientA", "guides", 3), { ...sent("before", "guideA", "clients", 0), houses: null, fromHumanId: null, toHouse: null }];

  it("yours are the ones you wrote yourself; your house's letters by others are not", () => {
    const own = (who: string) => deskRows(rows, viewer(who), members, { projectId: "proj" }).filter((r) => isOwnLetter(r, { humanId: who })).map((r) => r.fileId);
    expect(own("guideA")).toEqual(["byA"]);
    expect(own("guideB")).toEqual(["byB"]);
    expect(own("clientA")).toEqual(["byClient"]);
    expect(own("clientB")).toEqual([]);
  });

  it("a crafter's and an observer's desk is the team's letters, with nothing theirs", () => {
    const team = shape(deskOf("guideB", rows, []));
    for (const reader of ["crafter", "observer"]) {
      expect(shape(deskOf(reader, rows, [])), reader).toEqual(team);
      expect(deskRows(rows, viewer(reader), members, { projectId: "proj" }).some((r) => isOwnLetter(r, { humanId: reader })), reader).toBe(false);
    }
  });

  it("a letter from before houses still shows to everyone, as a stack, and is nobody's", () => {
    for (const who of sharing.map((s) => s.human)) {
      const desk = deskOf(who, rows, []);
      expect(desk.stacks.flatMap((s) => ids(s.letters)), who).toContain("before");
      expect(isOwnLetter(rows[3], { humanId: who }), who).toBe(false);
    }
    // It names nobody, in a stack's writers as on its envelope.
    expect(shape(deskOf("clientB", rows, [])).stacks).toContainEqual({ letters: ["before"], writers: [], drafts: [] });
    const withBefore = deskOf("guideA", rows, [link("byA", "before", "guideA")]).stacks.find((s) => s.letters.length === 2)!;
    expect(ids(withBefore.letters)).toEqual(["before", "byA"]);
    expect(withBefore.writerIds).toEqual(["guideA"]);
  });
});

describe("the desk as the page is handed it", () => {
  // Every letter on the project and every link, as the page's loader has
  // them: l1 to the clients, t the team to the team from l1, l3 to the
  // clients from t; a guide's draft and a client's.
  const all = [sent("l1", "guideB", "clients", 1), sent("t", "guideA", "guides", 2), sent("l3", "guideB", "clients", 3), draft("teamDraft", "guideA", "clients"), draft("clientDraft", "clientA", "guides")];
  const links = [link("t", "l1", "guideA"), link("l3", "t", "guideB"), link("teamDraft", "l3", "guideA"), link("clientDraft", "l3", "clientA")];

  it("does its own filtering: handed everything, a client's rows and desk hold only what that client is shown", () => {
    const { rows, desk } = deskForViewer(all, viewer("clientB"), members, links, { projectId: "proj" });
    expect(ids(rows)).toEqual(["l1", "l3"]);
    expect(desk).toEqual({ drafts: [], stacks: [{ letters: ["l3"], writerIds: ["guideB"], drafts: [] }, { letters: ["l1"], writerIds: ["guideB"], drafts: [] }] });
    // Nothing of the team's letter, the team's draft or the other client's draft, by id or by writer.
    expect(JSON.stringify({ rows, desk })).not.toMatch(/"t"|teamDraft|clientDraft|guideA/);
  });

  it("is the same desk as the builder makes from the viewer's rows, by letter id, for everyone on the project", () => {
    for (const who of sharing.map((s) => s.human)) {
      const built = deskOf(who, all, links);
      expect(deskForViewer(all, viewer(who), members, links, { projectId: "proj" }).desk, who).toEqual({ drafts: ids(built.drafts), stacks: built.stacks.map((st) => ({ letters: ids(st.letters), writerIds: st.writerIds, drafts: ids(st.drafts) })) });
    }
    expect(deskForViewer(all, viewer("guideA"), members, links, { projectId: "proj" }).desk.stacks).toEqual([{ letters: ["l1", "t", "l3"], writerIds: ["guideB", "guideA"], drafts: ["teamDraft"] }]);
  });
});
