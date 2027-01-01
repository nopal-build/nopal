/**
 * The mailbox and the desk on the page (2026-11-05). `letterHouses.test.ts`
 * holds who is shown what; this holds what is drawn: a mailbox (a pack
 * since 2026-11-30, with a letter set on it where the flag went up) that
 * is always there and never carries a number, a list that marks only the
 * reader's own unopened mail, the choice of house at Send with no default,
 * the desk of envelopes, open sheets and stacks (`letterStacks.test.ts`
 * holds what is in a stack), and one letter alone on its page. What only a
 * person can read (whether it looks like a mailbox, the words) is the
 * walk's.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { canManageLetters, letterShareRefusal } from "robustness-core/data/letters.server";
import { resolveRole } from "robustness-core/data/projectSharing.server";
import { Pack } from "../components/stamps-candidates/Pack";
import { MemoryRouter } from "react-router";
import { MailList, SignalList, signalWords, MAILBOX_EMPTY, MAILBOX_LABEL, MAILBOX_SAYS_NEW, MAILBOX_SAYS_QUIET, PACK_BUDGET_HEADING } from "../components/ProjectMailbox";
import { LetterSendControl, sendAsk } from "../components/LetterSendControl";
import { DESK_EMPTY, DESK_DRAFTS_LABEL, DESK_LETTERS_LABEL, LETTER_FROM_YOU, LETTER_TO_EVERYONE, LETTER_DELETE_DRAFT_ASK, LETTER_FOR_ASK, LETTER_FOR_LABEL, LETTER_START, LettersView, NewLetterModal, letterStartFromLine, stackLine, type LetterTabRow } from "../components/LettersView";
import { LetterReflection, ReflectionTwirl, REFLECT_KEEP, REFLECT_KEEP_ASK, REFLECT_KEPT_NOTE, REFLECT_KEPT_SUGGESTION, REFLECT_INVITE, REFLECT_LABEL, REFLECT_PLACEHOLDER, REFLECT_THEN_WRITE, REFLECT_WRITE_BACK } from "../components/LetterReflection";
import { HOUSE_NOT_CHOSEN } from "robustness-core/data/letterHouses";
import { existsSync } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const route = (name: string) => readFileSync(path.join(here, "../routes", name), "utf8");
const core = (name: string) => readFileSync(path.join(here, "../../../packages/robustness-core/src/data", name), "utf8");

const mail = [
  { fileId: "l2", title: "The attic floor", path: "/public/letter/l2", sentDate: "2026-11-04", updated: false, from: "Lucas", unopened: true },
  { fileId: "l1", title: "Porch screens", path: "/public/letter/l1", sentDate: "2026-10-28", updated: true, from: "Gerald", unopened: false },
  { fileId: "old", title: "Before houses", path: "/public/letter/old", sentDate: "2026-10-12", updated: false, from: null, unopened: false },
];

describe("the mailbox", () => {
  const draw = (waiting: boolean) => renderToStaticMarkup(<Pack letterWaiting={waiting} onOpen={() => {}} description={waiting ? MAILBOX_SAYS_NEW : MAILBOX_SAYS_QUIET} />);
  const drawing = (html: string) => /<svg[\s\S]*?<\/svg>/.exec(html)?.[0] ?? "";

  it("is a pack, drawn with nothing waiting and with a letter set on it: the same pack either way", () => {
    const quiet = draw(false);
    const withMail = draw(true);
    expect(quiet).toContain('data-pack-state="none"');
    // Not `data-letter`: that is a paper on the desk, on the same page.
    expect(quiet + draw(true)).not.toContain("data-letter=");
    expect(quiet).not.toContain("data-pack-letter");
    expect(withMail).toContain('data-pack-state="waiting"');
    expect((withMail.match(/data-pack-letter/g) ?? []).length).toBe(1);
    for (const html of [quiet, withMail]) {
      expect(html).toContain("data-pack");
      expect(html).toContain("<svg");
      // No word under it on the project's page (2026-12-08): the drawing speaks.
      expect(html).not.toContain("<span");
      expect(html).toContain('stroke-linecap="round"');
    }
    // The pack itself does not change: take the letter away and the two
    // drawings are one.
    expect(drawing(withMail).replace(/<g data-pack-letter[\s\S]*?<\/g>/, "")).toBe(drawing(quiet));
    // What a screen reader hears says which, in words.
    expect(quiet).toContain(`aria-label="${MAILBOX_SAYS_QUIET}"`);
    expect(withMail).toContain(`aria-label="${MAILBOX_SAYS_NEW}"`);
  });

  it("one letter is drawn however many are waiting: the page hands the pack a yes or a no", () => {
    const project = readFileSync(path.join(here, "../components/ProjectMailbox.tsx"), "utf8");
    expect(project).toContain("const flagUp = mail.some((m) => m.unopened);");
    expect(project).toContain("letterWaiting={flagUp}");
    // So one waiting and three waiting are the same drawing.
    expect(draw([true].some(Boolean))).toBe(draw([true, true, true].some(Boolean)));
  });

  it("carries no number: nothing to put a count in, and no digit in its words", () => {
    const text = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "");
    expect(text(draw(true))).toBe("");
    expect(text(draw(false))).toBe("");
    // A caller that wants a word under the drawing can still give one.
    expect(text(renderToStaticMarkup(<Pack letterWaiting={false} onOpen={() => {}} label="Tap me" description="Pack." />))).toBe("Tap me");
    expect(MAILBOX_SAYS_NEW + MAILBOX_SAYS_QUIET + MAILBOX_LABEL).not.toMatch(/\d/);
    const src = readFileSync(path.join(here, "../components/stamps-candidates/Pack.tsx"), "utf8");
    expect(src).not.toMatch(/count|badge|length/i);
    expect(readFileSync(path.join(here, "../components/ProjectMailbox.tsx"), "utf8")).not.toMatch(/mail\.length\s*[^=!\s]|\{mail\.length\}|Badge/);
  });

  it("is always on the project's page: mounted with no condition around it, in place of the tile", () => {
    const page = route("newspaper.$folderId.tsx");
    expect(page).toMatch(/<ProjectMailbox mail=\{mail\} [^>]*\/>/);
    expect(page).not.toMatch(/&&\s*<ProjectMailbox/);
    expect(page).not.toContain("LettersTile");
    expect(page).not.toMatch(/\(steep \|\| seeding\?\.mine[^)]*\) && \(\s*<Cluster/);
  });

  it("a guide's pack raises a pennant for the Budget's signals: its own drawing, and the letter still means a letter", () => {
    const flag = (letter: boolean, up: boolean) => renderToStaticMarkup(<Pack letterWaiting={letter} pennantUp={up} onOpen={() => {}} description="Pack." />);
    expect(flag(false, false)).toBe(draw(false).replace(/aria-label="[^"]*"/, 'aria-label="Pack."'));
    expect(flag(false, true)).toContain('data-pack-pennant="up"');
    expect(flag(false, true)).not.toContain("data-pack-letter");
    expect((flag(true, true).match(/data-pack-letter/g) ?? []).length).toBe(1);
    expect((flag(true, true).match(/data-pack-pennant-drawing/g) ?? []).length).toBe(1);
    // The page hands it a yes or a no from the signals it was sent, and
    // sends them only to whoever keeps the budget.
    const project = readFileSync(path.join(here, "../components/ProjectMailbox.tsx"), "utf8");
    expect(project).toContain("pennantUp={signals.length > 0}");
    // The signals are worked out in the one function both pages that show
    // the Budget read it through; this page hands them on to the pack.
    // (The `project-n03` page's use of it is in `projectN03Backpack.test.tsx`.)
    const read = readFileSync(path.join(here, "../data/budgetPage.server.ts"), "utf8");
    expect(read).toMatch(/sheet && features\.includes\("budget"\) \? budgetSignals\(sheet\) : \[\]/);
    expect(route("newspaper.$folderId.tsx")).toContain("const budgetSignalList: BudgetSignal[] = budgetRead.signals;");
  });

  it("lists each signal above the mail in words, each opening the Budget; nothing when there are none", () => {
    const signals = [
      { target: "systems.hvac", name: "HVAC", level: "past-cost" as const, paid: 110000, cost: 100000, past: 100000 },
      { target: "site.prep", name: "Site prep and earthwork", level: "no-cost" as const, paid: 900, cost: null, past: null },
    ];
    expect(renderToStaticMarkup(<SignalList signals={[]} />)).toBe("");
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SignalList signals={signals} budgetPath="/newspaper/p?tab=budget" />
      </MemoryRouter>,
    );
    expect(html).toContain(PACK_BUDGET_HEADING);
    expect(html).toContain("HVAC: $110,000 paid, over its cost of $100,000.");
    expect(html).toContain("Site prep and earthwork: $900 paid, and no cost on the line yet.");
    expect((html.match(/href="\/newspaper\/p\?tab=budget"/g) ?? []).length).toBe(2);
    expect(signalWords({ ...signals[0], level: "past-yay", past: 80000 })).toBe("HVAC: $110,000 paid, past its yay! of $80,000.");
    expect(signalWords({ ...signals[0], level: "past-oops", past: 120000 })).toBe("HVAC: $110,000 paid, past its oops of $120,000.");
  });

  it("opened and empty, says so in a line", () => {
    const html = renderToStaticMarkup(<MailList mail={[]} />);
    expect(html).toContain("data-mailbox-empty");
    expect(html).toContain(MAILBOX_EMPTY);
  });

  it("lists each letter with who wrote it and its day, marks only the unopened ones, and says nothing of how many", () => {
    const html = renderToStaticMarkup(<MailList mail={mail} />);
    expect((html.match(/data-unopened/g) ?? []).length).toBe(1);
    expect(html).toMatch(/data-mail="l2" data-unopened/);
    expect(html).toContain("from Lucas");
    expect(html).toContain("from Gerald");
    expect(html).toContain("Nov 4, 2026");
    expect(html).toContain("Oct 28, 2026, updated");
    // A letter from before houses names nobody.
    expect(html).not.toMatch(/Before houses<\/a><span[^>]*> · from/);
    // Each opens that letter alone, in its own tab.
    expect((html.match(/target="_blank"/g) ?? []).length).toBe(3);
    expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(/\b3\b|\b1 new\b|unread/i);
  });

  it("shows nobody who has or hasn't opened a letter: the page is given the viewer's own flags and no other", () => {
    const page = route("newspaper.$folderId.tsx");
    // The viewer's own flags among the letters on the page, the project's and
    // any its Organization sent it (2026-12-14), and nobody else's.
    expect((page.match(/flaggedAmong\(/g) ?? []).length).toBe(1);
    expect(page).toContain("flaggedAmong(user._id, letterRows.map((r) => r.fileId))");
    const flagsModule = core("letterFlags.server.ts");
    // Nothing reads flags by letter, and nothing but opening a letter lowers one.
    expect(flagsModule).not.toMatch(/WHERE letter_file_id/);
    for (const name of ["letters.server.ts", "letterSend.server.ts", "letterHouses.server.ts"]) expect(core(name), name).not.toContain("lowerLetterFlag(");
    expect((core("letterReading.server.ts").match(/lowerLetterFlag\(/g) ?? []).length).toBe(1);
  });
});

describe("who a letter is for, picked when it is started", () => {
  const modal = (asksHouse: boolean) => renderToStaticMarkup(<NewLetterModal open busy={false} error={null} asksHouse={asksHouse} onClose={() => {}} onStart={() => {}} />);

  it("the New letter form asks with the title and the purpose: a dropdown of houses, starting on the project's first side, no list of people", () => {
    const html = modal(true);
    expect(html).toContain("data-letter-for");
    expect(html).toContain(LETTER_FOR_ASK);
    expect(html.indexOf("What is this letter for?")).toBeLessThan(html.indexOf(LETTER_FOR_ASK));
    expect(html).toContain(LETTER_FOR_LABEL.clients);
    expect(html).toContain(LETTER_FOR_LABEL.guides);
    expect(LETTER_FOR_LABEL).toEqual({ clients: "The clients", guides: "The team" });
    // A dropdown since 2026-12-14, starting on the project (its clients
    // when it has some), with the Organization's houses further down.
    expect((html.match(/<option/g) ?? []).length).toBe(2);
    expect(html).toMatch(/<option[^>]*value="clients"[^>]*selected/);
    expect(html).not.toMatch(/type="radio"/);
  });

  it("on a project with no clients the form doesn't ask", () => {
    expect(modal(false)).not.toContain("data-letter-for");
  });

  it("the route refuses a new letter with nobody picked, keeps the pick on the draft, and is the only writer of it besides Send; anyone's but a guide's says who it is from", () => {
    const src = route("api.projects.$folderId.letters.tsx");
    // The pick, and only a house the form offered beyond the project's sides
    // (the whole project, its Organization and teams, for a Guide).
    expect(src).toMatch(/houseAtStart\(\{\s*writer,\s*projectId: project\._id,\s*projectHasClients: [^}]*asked: form\.get\("to"\) \?\? \(camps \? projectHouseKey\(project\._id\) : null\),\s*(?:\/\/[^\n]*\n\s*)?others: viewer\.guiding \? \[projectHouseKey\(project\._id\), \.\.\.\(await projectOrgChoices\(project\)\)\.map\(\(c\) => c\.key\)\] : \[\],\s*\}\);\s*if \(!address\.ok\) return Response\.json\(\{ error: address\.error \}, \{ status: address\.status \}\);/);
    expect(src).toMatch(/await merge\("file_refs", fileRef\._id, \{\s*to_house: address\.toHouse,/);
    expect((src.match(/to_house/g) ?? []).length).toBe(1);
    expect(src).not.toMatch(/from_house/);
    expect(readFileSync(path.join(here, "../components/LettersView.tsx"), "utf8")).toContain('if (to) form.append("to", to);');
  });
});

describe("the house at Send", () => {
  const control = (state: Parameters<typeof LetterSendControl>[0]["state"]) => renderToStaticMarkup(<LetterSendControl fileId="l1" state={state} onSent={() => {}} />);

  it("a draft with no address (an upload, or one from before the form asked) is asked at Send: two buttons, no default, no list of people", () => {
    const html = control({ sentDate: null, sentCount: 0, editedSinceSent: false, asksHouse: true, toHouse: null });
    expect((html.match(/data-send-button/g) ?? []).length).toBe(2);
    expect(html).toContain(">Send to the clients<");
    expect(html).toContain(">Send to the team<");
    expect(html).not.toMatch(/<select|<option|type="radio"|checked/);
  });

  it("with the house decided there is one button, and a sent letter says where it went", () => {
    const html = control({ sentDate: null, sentCount: 0, editedSinceSent: false, asksHouse: false, toHouse: "guides" });
    expect((html.match(/data-send-button/g) ?? []).length).toBe(1);
    expect(html).toContain(">Send<");
    // Picked when the letter was started; where it is going comes after
    // the button, so the two read as a sentence.
    expect(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).toContain("Send to the team");
    expect(html.indexOf("data-send-button")).toBeLessThan(html.indexOf("data-send-to-note"));
    // A sent letter's line says which send, where it went and when
    // (2026-12-15): "Sent v1 to the clients Nov 5, 2026", then Send again.
    const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const again = control({ sentDate: "2026-11-05", sentCount: 1, editedSinceSent: true, toHouse: "clients" });
    expect(words(again)).toContain("Sent v1 to the clients Nov 5, 2026 · edited since Send again");
    expect(words(control({ sentDate: "2026-11-05", sentCount: 1, editedSinceSent: false, toHouse: "clients" }))).toContain("Sent v1 to the clients Nov 5, 2026");
  });

  it("asks before each send, naming the house, and says a send again raises the flag again", () => {
    expect(sendAsk(false, "clients")).toMatch(/^Send this letter to the clients\?/);
    expect(sendAsk(false, "guides")).toMatch(/^Send this letter to the team\?/);
    expect(sendAsk(true, "clients")).toMatch(/^Send the update to the clients\?.*flag goes up again/);
    expect(sendAsk(false, null)).toMatch(/^Send this letter\?/);
  });

  it("the send route hands the choice to sendLetter, and no save, replace or other module writes a letter's houses", () => {
    expect(route("api.letter.$fileId.send.tsx")).toContain("toHouse: body.to");
    // The editor's save names the keys it takes; a house isn't one.
    for (const name of ["api.vault.$fileId.tsx", "api.vault.replace.$fileId.tsx"]) {
      expect(route(name), name).not.toMatch(/to_house|from_house|from_human_id/);
    }
    for (const name of ["letters.server.ts", "letterReading.server.ts", "letterSync.server.ts", "fileReplace.server.ts", "letterFlags.server.ts"]) {
      expect(core(name), name).not.toMatch(/\b(to_house|from_house):\s/);
    }
    // The send, and re-addressing a letter whose house is gone (2026-12-15),
    // which only `readdressLetter` does.
    const send = core("letterSend.server.ts");
    expect((send.match(/to_house: /g) ?? []).length).toBe(2);
    expect(send.match(/export async function readdressLetter[\s\S]*?\n}/)?.[0]).toContain('merge("file_refs", file._id, { to_house: to });');
    // The one-time backfill for letters from before the send gives no house.
    expect(core("letters.server.ts").match(/export async function ensureSentCopy[\s\S]*?\n}/)?.[0]).not.toMatch(/house|from_human_id/);
  });
});

describe("the desk", () => {
  const row = (over: Partial<LetterTabRow>): LetterTabRow => ({
    fileId: "x", name: "x.md", title: "X", updatedAt: "2026-11-05T08:00:00Z", size: 10, sharedAt: null, contentHash: "h", purpose: null,
    sentDate: null, firstSentAt: null, sentCount: 0, sentHash: null, editedSinceSent: false, houses: null, fromHumanId: null, toHouse: null, writes: true, pdf: null, ...over,
  });
  const rows = [
    row({ fileId: "d1", title: "Being written" }),
    row({ fileId: "s1", title: "The Hales attic", sentDate: "2026-11-04", firstSentAt: "2026-11-04T10:00:00Z", sentCount: 1, from: "Lucas", houses: { fromHumanId: "guideA", fromHouse: "guides", toHouse: "clients" } }),
    row({ fileId: "s2", title: "From a client", sentDate: "2026-11-05", firstSentAt: "2026-11-05T10:00:00Z", sentCount: 2, editedSinceSent: true, from: "Susan", houses: { fromHumanId: "clientA", fromHouse: "clients", toHouse: "guides" } }),
    row({ fileId: "r1", title: "Addressed and not sent", toHouse: "clients" }),
    row({ fileId: "old", title: "Before houses", sentDate: "2026-10-12", firstSentAt: "2026-10-12T10:00:00Z", sentCount: 1 }),
  ];
  const draw = (over: Partial<Parameters<typeof LettersView>[0]> = {}) => renderToStaticMarkup(<LettersView projectFolderId="p" rows={rows} manage={false} writes={false} onChanged={() => {}} {...over} />);
  /** One paper's markup, from its own tag to the next paper or the end. */
  const paper = (html: string, id: string) => html.slice(html.indexOf(`data-letter="${id}"`)).split(/data-letter="/)[1];

  it("is one desk of paper: a sent letter is an envelope, a draft is an open sheet, and nothing sorts, filters or searches it", () => {
    const html = draw();
    expect((html.match(/data-envelope=/g) ?? []).length).toBe(3);
    expect((html.match(/data-open-sheet=/g) ?? []).length).toBe(2);
    // Edited since it was sent, it is still a letter that went.
    for (const id of ["s1", "s2", "old"]) expect(paper(html, id), id).toContain("data-envelope-title");
    for (const id of ["d1", "r1"]) expect(paper(html, id), id).toContain("data-open-sheet-title");
    // The open sheets come first, then the letters.
    expect(html.indexOf("Being written")).toBeLessThan(html.indexOf("The Hales attic"));
    expect(html).not.toMatch(/<select|<input type="search"|Sort|Filter|Search/);
    expect(renderToStaticMarkup(<LettersView projectFolderId="p" rows={[]} manage={false} writes={false} onChanged={() => {}} />)).toContain(DESK_EMPTY);
  });

  it("each envelope says who it is from and where it went, and the day it was sent; a draft says where it is going; a letter from before houses went to everyone", () => {
    const html = draw();
    expect(paper(html, "s1")).toMatch(/data-envelope-from[^>]*>From Lucas</);
    expect(paper(html, "s1")).toMatch(/data-envelope-to[^>]*>To the clients</);
    expect(paper(html, "s1")).toMatch(/data-envelope-sent[^>]*>Sent Nov 4, 2026</);
    expect(paper(html, "s2")).toMatch(/data-envelope-from[^>]*>From Susan</);
    expect(paper(html, "s2")).toMatch(/data-envelope-to[^>]*>To the team</);
    // Sent again, it says so beside its day.
    expect(paper(html, "s2")).toMatch(/data-envelope-sent[^>]*>Sent Nov 5, 2026, updated</);
    expect(paper(html, "r1")).toMatch(/data-open-sheet-to[^>]*>To the clients</);
    expect(paper(html, "d1")).not.toContain("data-open-sheet-to");
    expect(paper(html, "old")).toContain(`>${LETTER_TO_EVERYONE}<`);
    expect(paper(html, "old")).not.toMatch(/data-envelope-from[^>]*>From/);
    // A writer whose account is gone.
    const gone = draw({ rows: rows.map((r) => (r.fileId === "s1" ? { ...r, from: null } : r)) });
    expect(paper(gone, "s1")).toMatch(/data-envelope-from[^>]*>From someone no longer here</);
    // The word for the two groups stays off the screen.
    expect(LETTER_FROM_YOU + LETTER_TO_EVERYONE + DESK_EMPTY + DESK_DRAFTS_LABEL + DESK_LETTERS_LABEL + (stackLine([rows[1], rows[2]], ["guideA", "clientA"]) ?? "")).not.toMatch(/house|—/i);
  });

  it("yours are told apart: the envelope says so and its stamp is filled; nobody else's is", () => {
    const html = draw({ rows: rows.map((r) => (r.fileId === "s1" ? { ...r, own: true } : r)) });
    expect(paper(html, "s1")).toMatch(new RegExp(`data-envelope-from[^>]*>${LETTER_FROM_YOU}<`));
    expect(paper(html, "s1")).toContain('data-envelope-stamp="filled"');
    expect(paper(html, "s2")).toContain('data-envelope-stamp="outline"');
    expect((html.match(/data-own=/g) ?? []).length).toBe(1);
    // Nothing is anyone's until the page says so.
    expect(draw()).not.toContain(LETTER_FROM_YOU);
  });

  it("a stack is its letters side by side, each opened by its own title, with how many and who wrote them under it; a letter alone says neither", () => {
    const stacked = { drafts: ["d1"], stacks: [{ letters: ["s1", "s2"], writerIds: ["guideA", "clientA"], drafts: ["r1"] }, { letters: ["old"], writerIds: [], drafts: [] }] };
    const html = draw({ desk: stacked });
    expect((html.match(/data-desk-stack="/g) ?? []).length).toBe(2);
    expect(html).toContain('data-desk-stack="2"');
    expect(html).toContain('data-desk-stack="1"');
    // Every letter in the stack has its own way in.
    const two = html.slice(html.indexOf('data-desk-stack="2"'), html.indexOf('data-desk-stack="1"'));
    for (const id of ["s1", "s2"]) expect(two).toMatch(new RegExp(`data-letter="${id}"[\\s\\S]*?<a href="/public/letter/${id}"`));
    expect(two).toMatch(/data-desk-stack-line[^>]*>2 letters · Lucas, Susan</);
    // The viewer's own draft back to it lies on the stack, outside the count.
    expect(two).toContain('data-letter="r1"');
    expect((html.match(/data-desk-stack-line/g) ?? []).length).toBe(1);
    expect(stackLine([rows[4]], [])).toBeNull();
    // An id the page has no row for is not drawn, and breaks nothing.
    expect(draw({ desk: { drafts: ["nobody"], stacks: [{ letters: ["s1", "nothing"], writerIds: ["guideA"], drafts: [] }, { letters: ["nothing"], writerIds: [], drafts: [] }] } })).toContain('data-desk-stack="1"');
    // Who wrote in it, each once; the viewer is "you"; a gone writer is said, not skipped.
    expect(stackLine([{ ...rows[1], own: true }, rows[2], { ...rows[1], fileId: "s3", own: true }], ["guideA", "clientA"])).toBe("3 letters · you, Susan");
    expect(stackLine([{ ...rows[1], from: null }, rows[2]], ["guideA", "clientA"])).toBe("2 letters · someone no longer here, Susan");
    // Two different writers who are both gone are said once.
    const goneToo = { ...rows[2], fileId: "s4", from: null, houses: { fromHumanId: "guideZ", fromHouse: "guides" as const, toHouse: "clients" as const } };
    expect(stackLine([{ ...rows[1], from: null }, goneToo, rows[2]], ["guideA", "guideZ", "clientA"])).toBe("3 letters · someone no longer here, Susan");
    // A letter from before houses names nobody: on its envelope, and in the line.
    expect(stackLine([rows[4], rows[1]], ["guideA"])).toBe("2 letters · Lucas");
    expect(stackLine([rows[4], { ...rows[4], fileId: "old2" }], [])).toBe("2 letters");
  });

  it("the page builds the desk through the one function that filters for the viewer, hands it every letter and link, and sends on only its rows and its desk", () => {
    const page = route("newspaper.$folderId.tsx");
    // Every row and every link go in; what the viewer is shown is decided inside (`letterStacks.test.ts`).
    expect(page).toContain("const viewerDesk = tab === \"letters\" ? deskForViewer(letterRows, letterViewer, members, await listLetterLinks(folder._id), { projectId: folder._id }) : null;");
    expect((page.match(/listLetterLinks\(/g) ?? []).length).toBe(1);
    // The tab's rows and the desk both come out of it, and nothing else builds either.
    expect(page).toMatch(/viewerDesk\s*\?\s*await Promise\.all\(\s*viewerDesk\.rows\.map\(/);
    expect(page).toContain("const letterDesk = viewerDesk?.desk ?? null;");
    expect(page).not.toMatch(/buildDesk\(|deskRows\(/);
  });

  it("is two lists to a screen reader, as the two headed lists were: what is being written, and the letters, with a stack of several a list of its own", () => {
    const html = draw({ desk: { drafts: ["d1", "r1"], stacks: [{ letters: ["s1", "s2"], writerIds: ["guideA", "clientA"], drafts: [] }, { letters: ["old"], writerIds: [], drafts: [] }] } });
    expect(html).toMatch(new RegExp(`role="list" aria-label="${DESK_DRAFTS_LABEL}"`));
    expect(html).toMatch(new RegExp(`role="list" aria-label="${DESK_LETTERS_LABEL}"`));
    expect(html).toContain('role="list" aria-label="2 letters · Lucas, Susan"');
    // The two drafts, the two stacks, and the two letters of the stack of two.
    expect((html.match(/role="listitem"/g) ?? []).length).toBe(6);
    // The line under the stack is the list's name; it is not read twice.
    expect(html).toMatch(/aria-hidden="true"[^>]*data-desk-stack-line/);
  });

  it("someone who may not write gets no way to start, send or share a letter; upload, the link and the brief stay a manager's", () => {
    const html = renderToStaticMarkup(<LettersView projectFolderId="p" rows={rows.map((r) => ({ ...r, writes: false }))} manage={false} writes={false} onChanged={() => {}} />);
    expect(html).not.toMatch(/New letter|Upload a letter|>Replace<|>Edit<|>Read<|Share link/);
    for (const group of ["Crafter", "Observer", "Client"]) {
      expect(canManageLetters({ role: "Human" }, resolveRole(group)), group).toBe(false);
      expect(letterShareRefusal({ manages: false, inLetters: true, isMarkdown: true, sent: true, on: true })).toMatchObject({ status: 403 });
    }
    // Starting a letter is for everyone with a group on the project
    // (`letterWriterKind`); the talk box, the outline, the recording and
    // the send sit behind the writer's gate (`letterForWriter`,
    // `mayWriteLetter`); the brief's own writing stays the manager's.
    expect(route("api.projects.$folderId.letters.tsx")).toMatch(/if \(!writer\) \{\s*return Response\.json\(\{ error: LETTER_START_REFUSED \}, \{ status: 403 \}\);/);
    for (const name of ["talk", "outline", "recording", "send"]) {
      expect(route(`api.letter.$fileId.${name}.tsx`), name).toMatch(/letterForWriter\(request, (params\.)?fileId\)/);
    }
    expect(route("api.letter.$fileId.brief.tsx")).toMatch(/export async function action[\s\S]*letterForManager\(request, params\.fileId\)/);
    // And the side door: writing any file in the Letters folder is a Guide's.
    expect(core("projectSharing.server.ts")).toContain("if (project) return writesInFolder(await getProjectRole(project, actingHumanId), folder!);");
  });
});

describe("one letter, alone", () => {
  const page = route("public.letter.$fileId.tsx");

  it("renders one letter's body: one renderer, fed the loader's one body, with nothing listed under it", () => {
    expect((page.match(/<OxRenderer/g) ?? []).length).toBe(1);
    expect(page).toContain("markdown={body}");
    // Nothing on the page loops over letters: one body, no list.
    expect(page).not.toMatch(/\.map\(/);
  });

  it("opening it is what lowers the flag: once the link-on door or the member's door has let the reader in, never for a render, a preview, a prefetch or an admin looking as someone", () => {
    expect(page).toContain("if (shared) return opened(shared, await resolveLetterPage(shared.file, origin), user, person, asThemself, asked);");
    expect(page).toContain("if (sent) return opened(sent, await resolveLetterPage(sent.file, origin), user, person, asThemself, asked);");
    expect(page).toContain("if (printing) return opened(printing, await resolveLetterPage(printing.file, origin), null, false, false, asked);");
    expect(page).toContain("const user = rendering ? null : await getUser(request);");
    expect(page).toContain("const asThemself = !!user && !(await isImpersonating(request));");
    expect(page).toMatch(/const person = asThemself && request\.method === "GET" && [^;]*prefetch[^;]*;/);
    expect(page).toContain("return { ...(await resolveLetterPage(mine.file, origin, true, user!._id)), ...NO_READING, toLabel: null as string | null, readdress: null as { key: string; label: string }[] | null, writeAt: writeAt as string | null, deskAt: deskAt as string | null, camps:");
  });

  it("has no Reply: writing back is a new letter started at the desk, never a button on the letter (Austin, 2026-11-05)", () => {
    expect(page).not.toMatch(/<button|Reply<|\/reply|canReply/);
    expect(existsSync(path.join(here, "../routes/api.letter.$fileId.reply.tsx"))).toBe(false);
    for (const name of ["letterHouses.ts", "letterSend.server.ts", "letters.server.ts", "vault.types.ts"]) expect(core(name), name).not.toMatch(/answers_file_id|replyOffered|startReply/);
  });

  it("the reader's own talk-through is the one thing beside the letter: a line under the header, the box after the letter, both out of print, and only when the loader hands one over (2026-11-06)", () => {
    expect(page).toContain("{reflection && <ReflectionTwirl open={reflecting} keptDate={keptOn} writesBack={!!writeBackIn} onToggle={() => setReflecting((o) => !o)} />}");
    expect(page).toMatch(/\{reflection && fileId && \(\s*<div className=\{`\$\{hideInPrint\}[^>]*data-reflection-column>\s*<LetterReflection /);
    // The box is outside the reading column, which is capped and has no room in it.
    expect(page.indexOf("</WebsitePageContent>")).toBeLessThan(page.indexOf("data-reflection-column"));
    expect(page).toContain("const reading = await readLetter(found.file, found.project, viewer, { lowers: person, reflects: asThemself, role });");
    expect(page).toContain('return { ...page, ...reading, toLabel: await labelOf(reading.toHouse), readdress: asThemself ? await readdressFor(found, viewer) : null, writeAt: asThemself ? await editAtFor(found, viewer) : null, deskAt: role?.features.includes("letters") ? deskPath(found.project._id) : null, camps: null as CampsReading | null };');
    // "Edit" on a sent letter, for whoever may write it and nobody else (2026-12-15).
    expect(page).toContain("if (!viewer || !(await resolveLetterForWriter(found.file._id, viewer))) return null;");
    // The way back to the desk, for a reader who has the Letters tab and
    // nobody else: not a public-link reader, not a client on hold (who
    // keeps the role with no features). Their place is read once.
    // Once for a project's letter; and once for an Organization's letter's
    // reader, on the project it was sent to (`orgLetterDeskFor`, 2026-12-14).
    expect((page.match(/getProjectRole\(/g) ?? []).length).toBe(2);
    expect(page).toMatch(/\{deskAt && \([\s\S]*?<a href=\{deskAt\}[^>]*data-desk-back>/);
    expect(page).toContain("const NO_READING: LetterReading = { from: null, toHouse: null, reflection: null, writeBackIn: null };");
    // Still no action on the page: the reflection's writes are its own route's.
    expect(page).not.toMatch(/export (async )?function action/);
    expect(route("api.letter.$fileId.reflection.tsx")).toContain("letterForReader(request, params.fileId)");
    expect(route("api.dictation.start.tsx")).toMatch(/if \(body\.reflectOn\) \{\s*const got = await letterForReader\(request, body\.reflectOn\);/);

    const none = { draft: null, kept: null };
    const line = renderToStaticMarkup(<ReflectionTwirl open={false} keptDate={null} onToggle={() => {}} />);
    expect(line).toContain("What&#x27;s on your mind after reading this? ▸");
    expect(line).not.toContain("Kept");
    expect(renderToStaticMarkup(<ReflectionTwirl open={false} keptDate="2026-11-06" onToggle={() => {}} />)).toContain("Kept Nov 6, 2026");
    // Someone who may write letters is told a letter back can come of it,
    // in words and before they say anything; nobody else is, and it goes
    // once they have kept what they said (2026-11-30). Never a button.
    expect(line).not.toContain("data-reflection-then-write");
    const told = renderToStaticMarkup(<ReflectionTwirl open={false} keptDate={null} writesBack onToggle={() => {}} />);
    expect(told).toContain(REFLECT_THEN_WRITE.replaceAll("'", "&#x27;"));
    expect((told.match(/<button/g) ?? []).length).toBe(1);
    expect(renderToStaticMarkup(<ReflectionTwirl open={false} keptDate="2026-11-06" writesBack onToggle={() => {}} />)).not.toContain("data-reflection-then-write");
    // Closed, the box draws nothing; open, the box (grey words in it while empty) and Keep it.
    expect(renderToStaticMarkup(<LetterReflection fileId="l1" initial={none} writeBackIn={null} open={false} onKept={() => {}} />)).toBe("");
    const open = renderToStaticMarkup(<LetterReflection fileId="l1" initial={{ draft: "so far", kept: null }} writeBackIn="proj" open onKept={() => {}} />);
    expect(open).not.toContain("data-reflection-prompts");
    expect(renderToStaticMarkup(<LetterReflection fileId="l1" initial={none} writeBackIn="proj" open onKept={() => {}} />)).toContain(`placeholder="${REFLECT_PLACEHOLDER}"`);
    expect(open).toContain("so far");
    expect(open).toContain("data-reflection-keep");
    expect(open).not.toContain("data-reflection-write-back");
    // Kept: their words and, for someone who may write letters, the way to start one. Nobody else gets the link.
    const kept = { draft: null, kept: { text: "The fan matters more than the floor.", date: "2026-11-06", suggestion: false } };
    const mine = renderToStaticMarkup(<LetterReflection fileId="l1" initial={kept} writeBackIn="proj" open onKept={() => {}} />);
    expect(mine).toContain("The fan matters more than the floor.");
    expect(mine).toContain('href="/newspaper/proj?tab=letters&amp;from=l1"');
    expect(mine).not.toContain("<textarea");
    const clients = renderToStaticMarkup(<LetterReflection fileId="l1" initial={{ draft: null, kept: { ...kept.kept, suggestion: true } }} writeBackIn={null} open onKept={() => {}} />);
    expect(clients).not.toContain("data-reflection-write-back");
    expect(clients).toContain(REFLECT_KEPT_SUGGESTION);
    for (const words of [REFLECT_LABEL, REFLECT_INVITE, REFLECT_PLACEHOLDER, REFLECT_THEN_WRITE, REFLECT_KEEP, REFLECT_KEEP_ASK, REFLECT_KEPT_NOTE, REFLECT_KEPT_SUGGESTION, REFLECT_WRITE_BACK, letterStartFromLine({ letterFileId: "l1", title: "The attic floor", from: "Lucas" }), LETTER_START]) {
      expect(words).not.toMatch(/—|\breply\b|\bhouse\b/i);
    }
  });

  it("a letter started from a kept talk-through opens the same form: what it comes from, the same three questions with nothing picked, one button and no brief", () => {
    const html = renderToStaticMarkup(<NewLetterModal open busy={false} error={null} asksHouse startFrom={{ letterFileId: "l1", title: "The attic floor", from: "Lucas" }} onClose={() => {}} onStart={() => {}} />);
    expect(html).toContain("Starting from what you said about &quot;The attic floor&quot;, from Lucas.");
    expect(html).toContain("data-letter-start");
    expect(html).toContain("Start the letter");
    expect(html).not.toMatch(/Write the brief first|Go straight to the letter|data-brief-run-note|a brief is written from it/);
    expect(html).toContain("What is this letter for?");
    expect(html).toContain("data-letter-for");
    expect(html).not.toMatch(/checked=""/);
    // The plain form is as it was.
    const plain = renderToStaticMarkup(<NewLetterModal open busy={false} error={null} asksHouse onClose={() => {}} onStart={() => {}} />);
    expect(plain).toContain("Write the brief first");
    expect(plain).toContain("and a brief is written from it.");
    expect(plain).not.toContain("data-letter-start-from");
    const view = readFileSync(path.join(here, "../components/LettersView.tsx"), "utf8");
    expect(view).toContain('if (from) form.append("from", from.letterFileId);');
    expect(view).toContain('if (!withBrief || from) form.append("brief", "skip");');
  });

  it("at the desk, a letter's writer has a draft's paper open it for writing, Keep writing (Edit on a sent one) under it, and Shred on a draft only; a reader gets none of it (2026-11-06, 2026-11-30)", () => {
    const row = (over: Partial<LetterTabRow>): LetterTabRow => ({
      fileId: "x", name: "x.md", title: "X", updatedAt: "2026-11-05T08:00:00Z", size: 10, sharedAt: null, contentHash: "h", purpose: null,
      sentDate: null, firstSentAt: null, sentCount: 0, sentHash: null, editedSinceSent: false, houses: null, fromHumanId: null, toHouse: null, writes: true, pdf: null, ...over,
    });
    const draftRow = row({ fileId: "d1", title: "Still writing", toHouse: "clients" });
    const sentRow = row({ fileId: "s1", title: "Went out", sentDate: "2026-11-04", sentCount: 1, from: "Lucas", houses: { fromHumanId: "guideA", fromHouse: "guides", toHouse: "clients" } });
    const manager = renderToStaticMarkup(<LettersView projectFolderId="p" rows={[draftRow, sentRow]} manage writes onChanged={() => {}} />);
    expect((manager.match(/data-letter-write/g) ?? []).length).toBe(2);
    // A draft says Keep writing and Shred; a sent letter says Edit. No Replace, no Read.
    expect(manager).toMatch(/data-letter-write[^>]*>Keep writing</);
    expect(manager).toMatch(/data-letter-write[^>]*>Edit</);
    expect(manager).toMatch(/data-letter-delete[^>]*>Shred</);
    expect(manager).not.toMatch(/>Replace<|>Read<|>Delete</);
    // The draft's paper opens it for writing; the sent letter's opens its page.
    expect(manager).toMatch(/data-letter="d1"[^>]*><a href="\/newspaper\/p\/letter\/d1"/);
    expect(manager).toMatch(/data-letter="s1"[^>]*><a href="\/public\/letter\/s1"/);
    expect(manager).toContain('href="/newspaper/p/letter/d1"');
    expect(manager).toContain('href="/newspaper/p/letter/s1"');
    expect((manager.match(/data-letter-delete/g) ?? []).length).toBe(1);
    expect(manager.indexOf("data-letter-delete")).toBeLessThan(manager.indexOf('data-letter="s1"'));
    // A link that was ever on is a letter someone may hold: no Delete.
    const linked = renderToStaticMarkup(<LettersView projectFolderId="p" rows={[row({ fileId: "k1", sharedAt: "2026-10-20T10:00:00Z" })]} manage writes onChanged={() => {}} />);
    expect(linked).not.toContain("data-letter-delete");
    const reader = renderToStaticMarkup(<LettersView projectFolderId="p" rows={[draftRow, sentRow].map((r) => ({ ...r, writes: false }))} manage={false} writes={false} onChanged={() => {}} />);
    expect(reader).not.toMatch(/data-letter-write|data-letter-delete|\/letter\/d1/);
    expect(LETTER_DELETE_DRAFT_ASK).not.toMatch(/—/);
  });

  it("the words around a letter are plain", () => {
    for (const words of [HOUSE_NOT_CHOSEN, MAILBOX_EMPTY, MAILBOX_SAYS_NEW, MAILBOX_SAYS_QUIET, DESK_EMPTY, LETTER_FROM_YOU, LETTER_TO_EVERYONE, LETTER_FOR_ASK, sendAsk(false, "clients"), sendAsk(true, "guides")]) {
      expect(words).not.toMatch(/—|\bhouse\b/);
    }
  });
});

describe("layout that broke on a real screen (2026-11-05)", () => {
  it("the New letter form's three buttons wrap as whole buttons: a wrapping row, no label broken across lines", () => {
    const src = readFileSync(path.join(here, "../components/LettersView.tsx"), "utf8");
    const footer = src.slice(src.indexOf("Cancel") - 400, src.indexOf("Write the brief first") + 200);
    expect(footer).toContain("<Cluster gap={3}");
    // Two side by side on a plain new letter; the third is the one button
    // a letter started from a kept talk-through gets in their place.
    expect((footer.match(/whiteSpace: "nowrap"/g) ?? []).length).toBe(3);
    expect(src).toContain('title="New letter" maxWidth={620}');
    // The two choices are one size: same padding, told apart by colour.
    expect(footer).toContain('className={button({ variant: "purple" })} style={{ whiteSpace: "nowrap", padding: "8px 16px" }}');
    expect(footer).not.toContain('variant: "primary"');
  });

  it("a mailbox row is the title, then who and when under it", () => {
    const html = renderToStaticMarkup(<MailList mail={mail} />);
    expect(html).toMatch(/The attic floor<\/a><span[^>]*data-letter-sent[^>]*>from Lucas · Nov 4, 2026<\/span>/);
    expect(html).toMatch(/flex-direction:column/);
  });

  it("the letter's header sits inside the letter's own column", () => {
    const src = route("public.letter.$fileId.tsx");
    const open = src.indexOf("<WebsitePageContent>");
    expect((src.match(/<WebsitePageContent>/g) ?? []).length).toBe(1);
    expect(open).toBeLessThan(src.indexOf("<header"));
    expect(src.indexOf("<OxRenderer")).toBeLessThan(src.indexOf("</WebsitePageContent>"));
  });
});
