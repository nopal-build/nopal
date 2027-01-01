/**
 * Letters (`letters.server.ts`, Austin 2026-10-06 and
 * 2026-10-21): a Guide uploads a markdown page for the client, flips its
 * link, and anyone with the link reads the finished page with no login.
 * What leaves the server is a fixed set of fields; the only files served
 * are the ones the page names; the page takes no writes.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  bodyOpensWithTitle,
  canManageLetters,
  letterFileIds,
  letterPage,
  letterEditedSinceSent,
  letterSendRefusal,
  sentCopyOf,
  letterShareRefusal,
  letterTitle,
  isLettersFolder,
  mailboxLines,
  publicLetterBody,
} from "robustness-core/data/letters.server";
import { resolveRole } from "robustness-core/data/projectSharing.server";
import { featuresOf } from "robustness-core/data/features";
import { resolveProjectTab, tabsFor } from "robustness-core/data/projectView.server";
import { SPACE_FOLDER_TYPES, canonicalFolderType, isLettersFolderType } from "robustness-core/data/vaultFolderTypes";
import { WebsitePageContent } from "stamps/WebsitePageContent";
import OxRenderer from "../components/OxRenderer";
import { buildWebsiteDirectiveRegistry } from "../oxmarkdown/websiteDirectives";
import { LettersView, NewLetterModal, pdfLine } from "../components/LettersView";
import { LetterBrief, paperUpAtStart, OUTLINE_ASK, OUTLINE_FIRST_ASK, talkAboutLine, TALK_HINT, TALK_PROMPT, TALK_PROMPT_WITH_BRIEF, TALK_WAITS, isLetterOnlyItsHeading, splitBriefHalves } from "../components/LetterBrief";
import { MailList } from "../components/ProjectMailbox";
import { LetterSendControl, SEND_AGAIN_ASK, SEND_ASK, sendStateAfterSaves } from "../components/LetterSendControl";
import { preparingPage } from "robustness-core/data/letterPdf.server";

const FILE = "d3l1v3r4bl3";
const PAGE = `---
title: Madison attic
description: What to do first
---
# Madison attic

Air seal before insulation.

![the hatch](/api/vault/view/ntfc5km0612jeex7fjiv)

[walkthrough](/api/vault/view/vid42?type=video)

::file{fileId="filedirective1" name="receipt.jpg"}

::video{fileId="viddirective1"}
`;

describe("the public body", () => {
  const body = publicLetterBody(PAGE, FILE);

  it("drops the front matter and keeps the page", () => {
    expect(body).not.toContain("title: Madison attic");
    expect(body.startsWith("# Madison attic")).toBe(true);
    expect(body).toContain("Air seal before insulation.");
  });

  it("points every file at the letter's own route", () => {
    expect(body).not.toContain("/api/vault/view/");
    expect(body).toContain(`/api/letter/${FILE}/view/ntfc5km0612jeex7fjiv`);
    expect(body).toContain(`/api/letter/${FILE}/view/vid42?type=video`);
  });

  it("serves exactly the ids the page names; a ::file directive draws without its picture; a ::video{fileId=...} directive's own fileId is served too", () => {
    expect([...letterFileIds(PAGE)].sort()).toEqual(["ntfc5km0612jeex7fjiv", "vid42", "viddirective1"]);
    const html = renderToStaticMarkup(
      <WebsitePageContent>
        <OxRenderer
          markdown={body}
          directives={buildWebsiteDirectiveRegistry({ dailyLogEntries: {} })}
          servedFileIds={{}}
          videoViewUrl={(id) => `/api/letter/${FILE}/view/${id}`}
          className="ox-no-dots ox-no-heading-marks website-page-ox"
        />
      </WebsitePageContent>,
    );
    expect(html).not.toContain("filedirective1");
    // A ::video{fileId=...} directive isn't a literal `/api/vault/view/<id>`
    // substring `publicLetterBody` can rewrite (its URL is built at render
    // time) -- so it draws through whatever `videoViewUrl` the page gives
    // `OxRenderer`, which the real route builds from `videoViewUrlBase`
    // (`letterPage`'s own test below).
    expect(html).toContain(`/api/letter/${FILE}/view/viddirective1`);
  });

  it("a body that opens with its own heading carries the title; the page header then shows none", () => {
    expect(bodyOpensWithTitle(publicLetterBody(PAGE, FILE))).toBe(true);
    expect(bodyOpensWithTitle("Air seal first.\n\n# Later heading")).toBe(false);
    expect(bodyOpensWithTitle("#hashtag not a heading")).toBe(false);
  });

  it("the title is the front matter's, else the file name without .md", () => {
    expect(letterTitle({ name: "madison-attic.md", content: PAGE })).toBe("Madison attic");
    expect(letterTitle({ name: "madison-attic.md", content: "# no front matter" })).toBe("madison-attic");
  });
});

const SENT = { _id: FILE, name: "madison-attic.md", content: PAGE, updated_at: "2026-10-21T08:00:00Z", content_hash: "live", shared_at: "2026-10-21T09:00:00Z", sent_content: PAGE, sent_content_hash: "live", sent_at: "2026-10-22T15:00:00Z", sent_date: "2026-10-22", sent_by_human_id: "guide1", sent_count: 1 };

describe("what leaves the server", () => {
  it("is a fixed set of fields, the link keyed by the file's own id, dated by the send", () => {
    const page = letterPage(SENT, "https://o.nopal.build");
    expect(Object.keys(page).sort()).toEqual(["body", "downloadUrl", "fileName", "linkOn", "loadCellGraphs", "pdfUrl", "preview", "resent", "showTitle", "title", "updated", "url", "videoViewUrlBase"]);
    expect(page.loadCellGraphs).toEqual({});
    expect(page.preview).toBe(false);
    expect(page.linkOn).toBe(true);
    expect(page.resent).toBe(false);
    expect(page.url).toBe(`https://o.nopal.build/public/letter/${FILE}`);
    expect(page.downloadUrl).toBe(`/api/letter/${FILE}/download`);
    expect(page.pdfUrl).toBe(`/api/letter/${FILE}/pdf`);
    expect(page.updated).toBe("Oct 22, 2026");
    expect(page.title).toBe("Madison attic");
    // A `::video{fileId="..."}` directive's own route base -- see
    // `OxRenderer.tsx`'s `videoViewUrl` and this route's own use of it.
    expect(page.videoViewUrlBase).toBe(`/api/letter/${FILE}/view`);
  });
});

describe("the sent copy (2026-10-28)", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const draft = { content: "# Draft", content_hash: "d1", shared_at: null };

  it("is nothing for a draft, the record's copy once sent, and the live content for a letter whose link was on before letters had a send", () => {
    expect(sentCopyOf(draft)).toBeNull();
    expect(sentCopyOf(SENT)).toEqual({ content: PAGE, hash: "live", at: "2026-10-22T15:00:00Z", date: "2026-10-22", count: 1, byHumanId: "guide1" });
    // A send from before `sent_date` (never shipped, but cheap): the instant's day.
    expect(sentCopyOf({ ...SENT, sent_date: null })?.date).toBe("2026-10-22");
    const legacy = { content: "# Old link", content_hash: "o1", shared_at: "2026-10-21T09:00:00Z" };
    expect(sentCopyOf(legacy)).toEqual({ content: "# Old link", hash: "o1", at: "2026-10-21T09:00:00Z", date: "2026-10-21", count: 1, byHumanId: null });
  });

  it("does not move when the guide edits the draft, and the letter says so", () => {
    const edited = { ...SENT, content: PAGE + "\n\nOne more line.\n", content_hash: "edited" };
    expect(sentCopyOf(edited)?.content).toBe(PAGE);
    expect(letterEditedSinceSent(SENT)).toBe(false);
    expect(letterEditedSinceSent(edited)).toBe(true);
    expect(letterEditedSinceSent(draft)).toBe(false);
  });

  it("the page is the sent copy, not the draft, and says when it was sent again", () => {
    const edited = { ...SENT, content: "# Not yet\n\nUnsent words.\n", content_hash: "edited", sent_count: 2 };
    const page = letterPage(edited, "https://o.nopal.build");
    expect(page.body).toContain("Air seal before insulation.");
    expect(page.body).not.toContain("Unsent words");
    expect(page.resent).toBe(true);
    // A preview is the draft, for a guide, before the send.
    const preview = letterPage({ ...edited, shared_at: null }, "https://o.nopal.build", true);
    expect(preview.body).toContain("Unsent words");
    expect(preview.linkOn).toBe(false);
  });

  it("the PDF and the source are offered on any sent copy, link on or off, never on a preview (2026-10-29)", () => {
    expect(letterPage({ ...SENT, shared_at: null }, "https://o.nopal.build").linkOn).toBe(false);
    const src = readFileSync(path.join(here, "../routes/public.letter.$fileId.tsx"), "utf8");
    // Nor to someone reading it on a camps project (2027-01-01).
    expect(src).toContain("{!preview && !camps && (");
    expect(src).not.toContain("linkOn &&");
    expect(src).toContain("Sent ${updated}");
  });

  it("sending is refused outside Letters, for a non-markdown file and for anyone who may not write the letter; the link is refused on an unsent letter", () => {
    expect(letterSendRefusal({ writes: true, inLetters: true, isMarkdown: true })).toBeNull();
    expect(letterSendRefusal({ writes: true, inLetters: false, isMarkdown: true })?.status).toBe(400);
    expect(letterSendRefusal({ writes: true, inLetters: true, isMarkdown: false })?.status).toBe(400);
    expect(letterSendRefusal({ writes: false, inLetters: true, isMarkdown: true })).toEqual({ status: 403, error: "This letter isn't yours to send." });
    expect(letterShareRefusal({ manages: true, inLetters: true, isMarkdown: true, sent: false, on: true })).toEqual({ status: 400, error: "Send the letter first. The link is a second step." });
    expect(letterShareRefusal({ manages: true, inLetters: true, isMarkdown: true, sent: false, on: false })).toBeNull();
    expect(letterShareRefusal({ manages: true, inLetters: true, isMarkdown: true, sent: true, on: true })).toBeNull();
  });

  it("the send route is the one writer of the sent fields, with the writer's gate; the save and replace routes no longer ask for a PDF", () => {
    const send = readFileSync(path.join(here, "../routes/api.letter.$fileId.send.tsx"), "utf8");
    expect(send).toContain("letterForWriter(");
    expect(send).toContain("sendLetter(");
    for (const file of ["api.vault.$fileId.tsx", "api.vault.replace.$fileId.tsx"]) {
      expect(readFileSync(path.join(here, "../routes", file), "utf8"), file).not.toMatch(/enqueueLetterPdfIf(Shared|Sent)/);
    }
  });
});

describe("the writer's preview before the letter is sent", () => {
  it("is the same page, the draft's files through the letter's own routes (which serve them to the writer: letterDraftFile), marked as a preview", () => {
    const page = letterPage({ _id: FILE, name: "madison-attic.md", content: PAGE, updated_at: "2026-10-21T08:00:00Z" }, "https://o.nopal.build", true);
    expect(page.preview).toBe(true);
    expect(page.body).toContain(`/api/letter/${FILE}/view/ntfc5km0612jeex7fjiv`);
    expect(page.body).not.toContain("/api/vault/view/");
    expect(page.body).not.toContain("title: Madison attic");
    // A `::video{...}` directive loads from the same route, as on the
    // sent page: since 2026-11-06 the route has a door for a draft's
    // writer, which is how a client sees their own pictures (the Vault's
    // routes refuse a Client, ADR-023).
    expect(page.videoViewUrlBase).toBe(`/api/letter/${FILE}/view`);
  });

});

describe("who manages: upload, replace, the switch", () => {
  const human = { role: null };
  it("a Guide on the project, or staff; never a Client, Crafter or Observer", () => {
    expect(canManageLetters(human, resolveRole("Guide"))).toBe(true);
    expect(canManageLetters(human, resolveRole("Owner"))).toBe(true);
    expect(canManageLetters({ role: "Admin" }, null)).toBe(true);
    expect(canManageLetters({ role: "Super" }, null)).toBe(true);
    for (const group of ["Client", "Crafter", "Observer"]) expect(canManageLetters(human, resolveRole(group))).toBe(false);
    expect(canManageLetters(human, null)).toBe(false);
  });

  it("the switch refuses a file outside the Letters folder, a non-markdown file, and a non-manager, in that order", () => {
    expect(letterShareRefusal({ manages: true, inLetters: false, isMarkdown: true })).toMatchObject({ status: 400 });
    expect(letterShareRefusal({ manages: true, inLetters: true, isMarkdown: false })).toMatchObject({ status: 400 });
    expect(letterShareRefusal({ manages: false, inLetters: true, isMarkdown: true })).toMatchObject({ status: 403 });
    expect(letterShareRefusal({ manages: true, inLetters: true, isMarkdown: true })).toBeNull();
  });

  it("a Letters folder is the type's root, not a folder that merely inherits the type", () => {
    expect(isLettersFolder({ folder_type: "letters", is_folder_type_root: true })).toBe(true);
    expect(isLettersFolder({ folder_type: "letters", is_folder_type_root: false })).toBe(false);
    expect(isLettersFolder({ folder_type: "skills", is_folder_type_root: true })).toBe(false);
    expect(isLettersFolder(null)).toBe(false);
  });

  it("a folder stored as `deliverables` before the rename (2026-10-27) is the same Letters folder, and is never offered as a type", () => {
    expect(isLettersFolder({ folder_type: "deliverables", is_folder_type_root: true })).toBe(true);
    expect(isLettersFolderType("deliverables")).toBe(true);
    expect(isLettersFolderType("letters")).toBe(true);
    expect(isLettersFolderType("skills")).toBe(false);
    expect(canonicalFolderType("deliverables")).toBe("letters");
    expect(canonicalFolderType("skills")).toBe("skills");
    expect(SPACE_FOLDER_TYPES.deliverables.legacyOf).toBe("letters");
    expect(SPACE_FOLDER_TYPES.deliverables.writable).toBe(SPACE_FOLDER_TYPES.letters.writable);
  });
});

describe("the old name keeps answering", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));

  it("the old public route sends a link already in a client's hands to the letter's page, for good", () => {
    const src = readFileSync(path.join(here, "../routes/public.deliverable.$fileId.tsx"), "utf8");
    expect(src).toMatch(/redirect\(`\/public\/letter\/\$\{params\.fileId\}`, 301\)/);
    expect(src).not.toMatch(/export\s+(async\s+)?(function|const)\s+action\b/);
    expect(src).not.toMatch(/export default/);
    expect(src).not.toMatch(/\.server"/);
  });

  it("an old ?tab=deliverables bookmark opens the Letters tab", () => {
    expect(resolveProjectTab("deliverables", ["efforts", "letters"])).toBe("letters");
    expect(resolveProjectTab("deliverables", ["efforts"])).toBeNull();
  });

  it("a Client still gets no bytes for a letter through the Vault's file routes; the cache denies it, not the features list (card 719)", () => {
    // A Client is never in `shared_with` (ADR-023), and `canReadFile`
    // opens only a photo for `photos` or a Card's attachment beyond the
    // cache. It has no branch for the letters folder, so no feature row
    // can open a draft to a Client; the brief (guides only) will need
    // the same to hold against Crafter and Observer, who are in the cache.
    const src = readFileSync(path.join(here, "../../../packages/robustness-core/src/data/featureAccess.server.ts"), "utf8");
    expect(src).toMatch(/export async function canReadFile\(/);
    expect(src).not.toMatch(/letters|isLettersFolder/);
    // Since 2026-11-06 a Client has the tab (`letters`), and the feature
    // still opens no file bytes: a client's own draft reaches them through
    // the letter's own routes (`letterDraftFile`), never the Vault's.
    expect(featuresOf("Client")).toContain("letters");
  });
});

describe("the tab", () => {
  it("every group reads it, second after Efforts; a Client since clients write (2026-11-06)", () => {
    expect(tabsFor(featuresOf("Client")).slice(0, 2)).toEqual(["efforts", "letters"]);
    expect(tabsFor(featuresOf("Guide")).slice(0, 2)).toEqual(["efforts", "letters"]);
    expect(tabsFor(featuresOf("Observer"))).toContain("letters");
  });

  // The tile became the mailbox on 2026-11-05 (`mailbox.test.tsx` has
  // the rest). A letter sent before houses is in everyone's, as it was
  // on everyone's tile.
  it("the mailbox lists what is sent, not merely shared, each with its date; a letter from before houses shows to anyone and raises no flag", () => {
    const lines = mailboxLines(rows, { humanId: "client1", house: "clients" }, new Set([FILE]));
    expect(lines).toEqual([{ fileId: FILE, title: "Madison attic", path: `/public/letter/${FILE}`, sentDate: "2026-10-22", updated: true, fromHumanId: null, unopened: false }]);
    const html = renderToStaticMarkup(<MailList mail={lines.map(({ fromHumanId: _from, ...l }) => ({ ...l, from: null }))} />);
    expect(html).toContain(`href="/public/letter/${FILE}"`);
    expect(html).toContain("Oct 22, 2026");
    expect(html).toContain(", updated");
    expect(html).not.toContain("draft1");
    expect(html).not.toContain("data-unopened");
    expect(mailboxLines([rows[1], rows[2]], { humanId: "client1", house: "clients" })).toEqual([]);
  });

  const rows = [
    { fileId: FILE, name: "madison-attic.md", title: "Madison attic", updatedAt: "2026-10-21T08:00:00Z", size: 10, sharedAt: "2026-10-21T09:00:00Z", contentHash: "h1", purpose: "Tell Susan what the attic floor should be.", sentDate: "2026-10-22", firstSentAt: "2026-10-22", sentCount: 2, sentHash: "h0", editedSinceSent: true, houses: null, fromHumanId: null, toHouse: null, writes: true, pdf: { state: "failed" as const, reason: "the public page answered 500", at: "2026-10-21T09:01:00Z" } },
    { fileId: "draft1", name: "draft.md", title: "Draft", updatedAt: "2026-10-20T08:00:00Z", size: 10, sharedAt: null, contentHash: "h2", purpose: null, sentDate: null, firstSentAt: null, sentCount: 0, sentHash: null, editedSinceSent: false, houses: null, fromHumanId: null, toHouse: null, writes: true, pdf: null },
    // Shared with the link on but never sent can't happen from here on
    // (`letterShareRefusal`); a row like it reads as unsent.
    { fileId: "odd1", name: "odd.md", title: "Odd", updatedAt: "2026-10-20T08:00:00Z", size: 10, sharedAt: "2026-10-20T09:00:00Z", contentHash: "h3", purpose: null, sentDate: null, firstSentAt: null, sentCount: 0, sentHash: null, editedSinceSent: false, houses: null, fromHumanId: null, toHouse: null, writes: true, pdf: null },
  ];
  // A reader's rows, as the loader marks them (`deskRows`): nothing to write,
  // and "edited since" withheld.
  const readerRows = rows.map((r) => ({ ...r, writes: false, editedSinceSent: false }));

  it("a reader sees the list and no controls; a sent page is the client's link, an unsent one is not a link", () => {
    const html = renderToStaticMarkup(<LettersView projectFolderId="proj1" rows={readerRows} manage={false} writes={false} onChanged={() => {}} />);
    expect(html).toContain(`href="/public/letter/${FILE}"`);
    expect(html).not.toContain('href="/public/letter/draft1"');
    expect(html).not.toContain("/vault?file=");
    expect(html).not.toMatch(/Upload a letter|Share link|Stop sharing|Replace|Send it first/);
    expect(html).toContain("Sent Oct 22, 2026, updated");
    expect(html).toContain("Link on");
    expect(html).not.toContain("edited since");
    expect(html).not.toContain("PDF");
  });

  it("a manager reads what became of a shared file's PDF, in the worker's own words", () => {
    const html = renderToStaticMarkup(<LettersView projectFolderId="proj1" rows={rows} manage={true} writes onChanged={() => {}} />);
    expect(html).toContain("PDF couldn&#x27;t be made: the public page answered 500");
    expect(html).toContain('data-pdf-state="failed"');
    expect(pdfLine({ state: "ready" })).toBe("PDF ready");
    expect(pdfLine({ state: "preparing" })).toBe("PDF preparing");
    expect(pdfLine({ state: "none" })).toMatch(/not made yet/);
  });

  it("a manager gets New letter and Upload, and per page the switch and the way to write it; no Replace (2026-11-30)", () => {
    const html = renderToStaticMarkup(<LettersView projectFolderId="proj1" rows={rows} manage={true} writes onChanged={() => {}} />);
    expect(html).toContain("New letter");
    expect(html).toContain("Upload a letter");
    expect(html).toContain('accept=".md,text/markdown,image/*"');
    expect(html).toContain("multiple");
    // The link switch only on a sent letter; the others say to send first.
    expect(html).toContain("Stop sharing");
    expect(html).not.toContain("Share link");
    // A draft has no link to offer and says nothing about one; and
    // nothing under a paper repeats what is on it (2026-11-30).
    expect(html).not.toMatch(/Send it first|\.md · updated/);
    expect((html.match(/data-letter-actions/g) ?? []).length).toBe(3);
    expect(html).toContain("edited since");
    expect(html).not.toMatch(/>Replace<|>Read</);
    expect((html.match(/data-letter-write/g) ?? []).length).toBe(3);
  });

  it("a draft's paper opens it for writing when it is yours to write; a sent letter's opens its page, for its writers too, with Edit under it (Austin, 2026-11-30)", () => {
    const html = renderToStaticMarkup(<LettersView projectFolderId="proj1" rows={rows} manage={true} writes onChanged={() => {}} />);
    expect(html).toMatch(new RegExp(`data-letter="draft1"[^>]*><a href="/newspaper/proj1/letter/draft1"`));
    expect(html).toMatch(new RegExp(`data-letter="${FILE}"[^>]*><a href="/public/letter/${FILE}"`));
    expect(html).toMatch(new RegExp(`<a href="/newspaper/proj1/letter/${FILE}"[^>]*data-letter-write[^>]*>Edit<`));
    expect(html).toMatch(new RegExp(`<a href="/newspaper/proj1/letter/draft1"[^>]*data-letter-write[^>]*>Keep writing<`));
    expect(html).not.toContain("/vault?file=");
    const reader = renderToStaticMarkup(<LettersView projectFolderId="proj1" rows={readerRows} manage={false} writes={false} onChanged={() => {}} />);
    expect(reader).toContain(`<a href="/public/letter/${FILE}"`);
    expect(reader).not.toContain("/vault?file=draft1");
    expect(reader).not.toMatch(/>Edit<|>Keep writing<|>Read<|\/newspaper\/proj1\/letter\//);
    expect(reader).not.toContain("New letter");
  });
});

describe("the purpose line (2026-10-28)", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));

  it("shows under the row that has one, to anyone in the guides' house with the tab (a client's rows carry none: deskRows), and nothing under one that doesn't", () => {
    const html = renderToStaticMarkup(<LettersView projectFolderId="proj1" rows={rows.map((r) => ({ ...r, writes: false }))} manage={false} writes={false} onChanged={() => {}} />);
    expect((html.match(/data-letter-purpose/g) ?? []).length).toBe(1);
    expect(html).toContain("Tell Susan what the attic floor should be.");
  });

  it("New letter asks for a title and what the letter is for, both required, and never through window.prompt", () => {
    const html = renderToStaticMarkup(<NewLetterModal open busy={false} error={null} onClose={() => {}} onStart={() => {}} />);
    expect(html).toContain('name="name"');
    expect(html).toContain("What is this letter for?");
    expect(html).toMatch(/<textarea[^>]*name="purpose"[^>]*required/);
    expect(html).toContain("Write the brief first");
    expect(html).toContain("Go straight to the letter");
    expect(html).toContain("in your words");
    expect(readFileSync(path.join(here, "../components/LettersView.tsx"), "utf8")).not.toContain("window.prompt");
  });

  it("the route refuses a new letter with no purpose, keeps the line on the record, and marks it in the guide's name on their day", () => {
    const src = readFileSync(path.join(here, "../routes/api.projects.$folderId.letters.tsx"), "utf8");
    expect(src).toContain('"Say what this letter is for first."');
    expect(src).toContain("updateFileRef(fileRef._id, { purpose })");
    expect(src).toMatch(/createMark\(\{[\s\S]*authorHumanId: user\._id,[\s\S]*unit: letterPurposeMark\(fileRef\),[\s\S]*suggestion: false,/);
    expect(src).toMatch(/const date = markDate\(/);
    expect((src.match(/createMark\(/g) ?? []).length).toBe(1);
  });

  it("never leaves the server for the public page: the page's fields are the same as before", () => {
    const page = letterPage({ _id: FILE, name: "madison-attic.md", content: PAGE, updated_at: "2026-10-21T08:00:00Z", purpose: "secret-ish" } as never, "https://o.nopal.build");
    expect(Object.keys(page)).not.toContain("purpose");
    expect(JSON.stringify(page)).not.toContain("secret-ish");
  });

  const rows = [
    { fileId: FILE, name: "madison-attic.md", title: "Madison attic", updatedAt: "2026-10-21T08:00:00Z", size: 10, sharedAt: "2026-10-21T09:00:00Z", contentHash: "h1", purpose: "Tell Susan what the attic floor should be.", sentDate: null, firstSentAt: null, sentCount: 0, sentHash: null, editedSinceSent: false, houses: null, fromHumanId: null, toHouse: null, writes: true, pdf: null },
    { fileId: "draft1", name: "draft.md", title: "Draft", updatedAt: "2026-10-20T08:00:00Z", size: 10, sharedAt: null, contentHash: "h2", purpose: null, sentDate: null, firstSentAt: null, sentCount: 0, sentHash: null, editedSinceSent: false, houses: null, fromHumanId: null, toHouse: null, writes: true, pdf: null },
  ];
});

describe("the brief on the letter's page (2026-10-28)", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));

  it("the New letter form says the brief runs the model and going straight to the letter runs nothing", () => {
    const html = renderToStaticMarkup(<NewLetterModal open busy={false} error={null} onClose={() => {}} onStart={() => {}} />);
    expect(html).toContain("Writing the brief first is a model run");
    expect(html).toContain("costs a run");
    expect(html).toContain("Going straight to the letter runs nothing");
  });

  it("going straight to the letter skips the brief: the route asks for one only without brief=skip", () => {
    const src = readFileSync(path.join(here, "../routes/api.projects.$folderId.letters.tsx"), "utf8");
    expect(src).toMatch(/if \(withPurpose && String\(form\.get\("brief"\) \?\? ""\) !== "skip"\) \{\s*try \{\s*const asked = await requestBrief/);
    expect((src.match(/requestBrief\(/g) ?? []).length).toBe(1);
    expect(readFileSync(path.join(here, "../components/LettersView.tsx"), "utf8")).toContain('form.append("brief", "skip")');
  });

  it("no brief yet: the first line and the button; a brief: rendered, with its citation marker and Write it again; failed: the reason", () => {
    const none = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief: null, job: null, talk: { draft: null, sent: null }, outline: null, outlineJob: null }} hasPurpose openByDefault startWith="brief" />);
    expect(none).toContain("This letter has no brief yet.");
    expect(none).toContain("Write the brief");
    expect(none).toContain('data-brief-state="none"');

    const ready = renderToStaticMarkup(
      <LetterBrief
        fileId="l1"
        initial={{ brief: { content: '## The ask\n\n- The problem. :ref{name="Susan" datetime="2026-08-05T12:00:00Z" location="/vault?file=abc"}\n', writtenAt: "2026-10-28T10:00:00Z", byName: "Austin", incomplete: [] }, job: null, talk: { draft: null, sent: null }, outline: null, outlineJob: null }}
        hasPurpose
        openByDefault
      />,
    );
    expect(ready).toContain("Write it again");
    expect(ready).toContain("Written Oct 28, 2026 by Austin");
    expect(ready).toContain("The problem.");
    expect(ready).toContain("data-brief-body");
    expect(ready).toContain('data-brief-state="ready"');
    expect(ready).not.toContain("data-brief-reference");

    const failed = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief: null, job: { state: "failed", error: "the graph holds no nodes", startedAt: null, waitingOnAnotherRun: false }, talk: { draft: null, sent: null }, outline: null, outlineJob: null }} hasPurpose openByDefault />);
    expect(failed).toMatch(/The brief didn(&#x27;|')t get written: the graph holds no nodes/);

    const running = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief: null, job: { state: "active", error: null, startedAt: null, waitingOnAnotherRun: false }, talk: { draft: null, sent: null }, outline: null, outlineJob: null }} hasPurpose openByDefault />);
    expect(running).toContain("Writing the brief…");
    expect(running).not.toContain("Write the brief");
  });

  it("Reference is folded under its own twirl, closed, and the first half reads as the brief", () => {
    const content = `## The ask\n\n- The problem.\n\n---\n\n# Reference\n\n## The client's questions\n\n- A question nobody has to read.\n`;
    expect(splitBriefHalves(content)).toEqual({ first: "## The ask\n\n- The problem.", reference: "## The client's questions\n\n- A question nobody has to read." });
    expect(splitBriefHalves("## The ask\n\n- p\n")).toEqual({ first: "## The ask\n\n- p\n", reference: null });
    const html = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief: { content, writtenAt: "2026-10-28T10:00:00Z", byName: "Austin", incomplete: [] }, job: null, talk: { draft: null, sent: null }, outline: null, outlineJob: null }} hasPurpose openByDefault />);
    expect(html).toContain("The problem.");
    expect(html).toContain('data-brief-reference');
    expect(html).toContain("Nobody has to read it.");
    expect(html).not.toContain("A question nobody has to read.");
  });

  it("the brief's paper carries the talk box beside it while both are wanted (Stamps' Grid), pinned as the brief scrolls; one paper is up at a time and it can be put down; nothing is up over a letter already being written (2026-10-28, papers 2026-11-21)", () => {
    const brief = { content: "## The ask\n\n- The problem.\n", writtenAt: "2026-10-28T10:00:00Z", byName: "Austin", incomplete: [] };
    const open = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief, job: null, talk: { draft: null, sent: null }, outline: null, outlineJob: null }} hasPurpose openByDefault />);
    expect(open).toContain('data-up="brief"');
    expect(open).toContain('data-chain-layout="side-by-side"');
    expect(open).toMatch(/grid-template-columns:repeat\(auto-fit, minmax\(280px, 1fr\)\)/);
    expect(open).toMatch(/data-letter-talk="true" style="position:sticky;top:0"/);
    expect((open.match(/<textarea/g) ?? []).length).toBe(1);
    expect(open).toContain("data-sheet-down");
    expect(open).toContain("Back to Preview");
    // The Preview has no slip of its own (2026-12-15); the sheet's own
    // button goes back to it, and the raised paper's slip is pressed.
    expect(open).not.toContain("data-slip-under");
    expect(open).toMatch(/aria-pressed="true"[^>]*data-slip="brief"/);
    // A slip each, in the chain's order; no outline's until there is a talk to write it from.
    expect(open.indexOf('data-slip="brief"')).toBeLessThan(open.indexOf('data-slip="talk"'));
    expect(open).not.toContain('data-slip="outline"');
    const down = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief, job: null, talk: { draft: null, sent: null }, outline: null, outlineJob: null }} hasPurpose openByDefault={false} />);
    expect(down).toContain('data-up=""');
    expect(down).not.toMatch(/aria-pressed="true"/);
    expect(down).toContain('data-slip="brief"');
    expect(down).not.toContain("data-brief-body");
    expect(down).not.toContain("data-sheet-down");
    expect(down).not.toContain("position:sticky");
    const talked = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief, job: null, talk: { draft: null, sent: { text: "Makes sense.", at: "2026-10-28T11:00:00Z", onRecord: "2026-10-28", byName: "Austin" } }, outline: null, outlineJob: null }} hasPurpose openByDefault startWith="brief" />);
    expect(talked).toContain('data-chain-layout="stacked"');
    expect(talked).not.toContain("<textarea");
    // Which paper is up to begin with.
    const none = { brief: null, job: null, talk: { draft: null, sent: null }, outline: null, outlineJob: null };
    expect(paperUpAtStart(none, true, true)).toBe("talk");
    expect(paperUpAtStart(none, false, true)).toBe(null);
    expect(paperUpAtStart({ ...none, brief }, true, true)).toBe("brief");
    expect(paperUpAtStart({ ...none, brief }, true, false)).toBe("talk");
    // The Preview is the default over a letter being written, a talk half typed included.
    expect(paperUpAtStart({ ...none, brief, talk: { draft: "so far", sent: null } }, false, true)).toBe(null);
    expect(paperUpAtStart({ ...none, brief, outline: { content: "o", writtenAt: "2026-10-28T11:05:00Z", byName: "Austin", incomplete: [], editedAt: null } }, false, true)).toBe(null);
    expect(paperUpAtStart({ ...none, brief, talk: { draft: null, sent: { text: "t", at: "2026-10-28T11:00:00Z", onRecord: null, byName: "Austin" } } }, true, true)).toBe("outline");
    // An Organization's letter (no talk, no outline): the brief is up only
    // when one was asked for before the page opened; else the Preview.
    const orgPile = (initial: Parameters<typeof LetterBrief>[0]["initial"]) => renderToStaticMarkup(<LetterBrief fileId="l1" initial={initial} hasPurpose openByDefault withTalk={false} />);
    expect(orgPile(none)).toContain('data-up=""');
    expect(orgPile({ ...none, brief })).toContain('data-up="brief"');
    expect(orgPile({ ...none, job: { state: "active", error: null, startedAt: null, waitingOnAnotherRun: false } })).toContain('data-up="brief"');
    // Stamps and OxMarkdown draw the chain; no stylesheet of its own.
    const src = readFileSync(path.join(here, "../components/LetterBrief.tsx"), "utf8");
    expect(src).not.toMatch(/import "\.\.\/styles\//);
    expect(existsSync(path.join(here, "../styles/letter.css"))).toBe(false);
  });

  it("the send control reads the record's three states and asks before each send", () => {
    const never = renderToStaticMarkup(<LetterSendControl fileId="l1" state={{ sentDate: null, sentCount: 0, editedSinceSent: false }} onSent={() => {}} />);
    expect(never).toContain('data-sent="never"');
    expect(never).toContain(">Send<");
    const sent = renderToStaticMarkup(<LetterSendControl fileId="l1" state={{ sentDate: "2026-10-28", sentCount: 1, editedSinceSent: false }} onSent={() => {}} />);
    expect(sent).toContain('data-sent="sent"');
    // "Sent v1, <when>" (2026-12-15); the server draws the plain date and
    // `TimeAgo` turns it into words in the browser.
    const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(words(sent)).toContain("Sent v1 Oct 28, 2026");
    expect(sent).toContain("data-time-ago");
    expect(sent).not.toContain("data-send-button");
    const edited = renderToStaticMarkup(<LetterSendControl fileId="l1" state={{ sentDate: "2026-10-28", sentCount: 2, editedSinceSent: true }} onSent={() => {}} />);
    expect(edited).toContain('data-sent="edited"');
    expect(words(edited)).toContain("Sent v2");
    expect(edited).toContain("data-edited-since");
    expect(edited).toContain(">Send again<");
    expect(SEND_ASK).toMatch(/Nothing you change after reaches them until you send again/);
    expect(SEND_AGAIN_ASK).toMatch(/marked as updated/);
    expect(SEND_ASK + SEND_AGAIN_ASK).not.toMatch(/—/);
  });

  // Austin, 2026-10-29: autosave doesn't reload the page, so a sent letter
  // edited in place kept saying "Sent" with no way to send the update.
  it("a save that lands after the load offers Send again without a reload", () => {
    const sent = { sentDate: "2026-10-28", firstSentAt: "2026-10-28", sentCount: 1, editedSinceSent: false };
    const after = sendStateAfterSaves(sent, "l1-t1", "l1-t1");
    expect(after.editedSinceSent).toBe(true);
    expect(renderToStaticMarkup(<LetterSendControl fileId="l1" state={after} onSent={() => {}} />)).toContain(">Send again<");
    // No save since this load, or a save over an older load: the loader's read stands.
    expect(sendStateAfterSaves(sent, "l1-t1", null)).toBe(sent);
    expect(sendStateAfterSaves(sent, "l1-t2", "l1-t1")).toBe(sent);
    // Never sent: the first send is already on offer, nothing to move.
    const never = { sentDate: null, firstSentAt: null, sentCount: 0, editedSinceSent: false };
    expect(sendStateAfterSaves(never, "l1-t1", "l1-t1")).toBe(never);
    // The writing component wires it, for the desk and the Vault alike: the letter's saves go through the handler that says they landed, and a send clears it.
    const page = readFileSync(path.join(here, "../components/LetterWriting.tsx"), "utf8");
    expect(page).toMatch(/const saved = await save\(fileId, content\);\s*if \(saved\) setSavedOver\(loadedKey\);/);
    expect(page).toMatch(/<LetterSplitEditor[\s\S]*?onSave=\{onSave\}/);
    expect(page).toMatch(/state=\{sendStateAfterSaves\(send, loadedKey, savedOver\)\}/);
    expect(page).toMatch(/onSent=\{\(\) => \{\s*setSavedOver\(null\);/);
  });

  it("the New letter form asks for a sentence or three", () => {
    const html = renderToStaticMarkup(<NewLetterModal open busy={false} error={null} onClose={() => {}} onStart={() => {}} />);
    expect(html).toContain("A sentence or three, in your words");
  });

  it("with no brief the talk box and Write the outline are there all the same, asking about the letter; a letter already written carries one line, not an empty box (2026-11-05)", () => {
    const none = { brief: null, job: null, talk: { draft: null, sent: null }, outline: null, outlineJob: null };
    const starting = renderToStaticMarkup(<LetterBrief fileId="l1" initial={none} hasPurpose openByDefault />);
    expect(starting).toContain('data-up="talk"');
    // The brief is a slip away, with its first line and its button.
    expect(starting).toContain('data-slip="brief"');
    expect(renderToStaticMarkup(<LetterBrief fileId="l1" initial={none} hasPurpose openByDefault startWith="brief" />)).toContain("This letter has no brief yet.");
    expect(starting).toContain("<textarea");
    expect(starting).toContain(TALK_PROMPT);
    expect(starting).not.toContain(TALK_PROMPT_WITH_BRIEF.slice(0, 16));
    expect(starting).toContain("Write the outline");
    expect(starting).toContain("when you send the letter");
    // No purpose line stops the brief, not the talk.
    const noPurpose = renderToStaticMarkup(<LetterBrief fileId="l1" initial={none} hasPurpose={false} openByDefault />);
    expect(noPurpose).toContain("<textarea");

    const written = renderToStaticMarkup(<LetterBrief fileId="l1" initial={none} hasPurpose openByDefault={false} />);
    expect(written).toContain('data-up=""');
    expect(written).toContain("Talk it through");
    expect(written).not.toContain("<textarea");
    // A talk half typed says so on its slip, and is there when the slip is picked up.
    const halfTyped = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ ...none, talk: { draft: "so far", sent: null } }} hasPurpose openByDefault={false} />);
    expect(halfTyped).toMatch(/Talk it through<span class="paper-pile__status">started<\/span>/);
    expect(renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ ...none, talk: { draft: "so far", sent: null } }} hasPurpose openByDefault={false} startWith="talk" />)).toContain("so far");

    // Talked through with no brief: the outline up with Write it again, the talk as text on its own paper.
    const sent = { text: "Three things for Susan.", at: "2026-11-05T11:00:00Z", onRecord: null, byName: "Austin" };
    const outline = { content: "## The windows\n\n- They stay cracked an inch through winter.\n", writtenAt: "2026-11-05T11:05:00Z", byName: "Austin", incomplete: [], editedAt: null };
    const done = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ ...none, talk: { draft: null, sent }, outline }} hasPurpose openByDefault />);
    expect(done).toContain('data-up="outline"');
    expect(done).toContain("They stay cracked an inch through winter.");
    expect(done).toContain("data-outline-again");
    expect(done).not.toContain("Three things for Susan.");
    expect(renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ ...none, talk: { draft: null, sent }, outline }} hasPurpose openByDefault startWith="talk" />)).toContain("Three things for Susan.");
    expect(renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ ...none, talk: { draft: null, sent }, outline }} hasPurpose openByDefault startWith="brief" />)).toContain("This letter has no brief yet.");
    for (const words of [OUTLINE_ASK, TALK_HINT, TALK_WAITS, TALK_PROMPT]) expect(words).not.toMatch(/—|\btoday\b/);
  });

  it("a letter started from what its writer said about a letter they read: no brief block, the talk as given with what it was about, the outline's own first question, and never a warning (2026-11-06)", () => {
    const sent = { text: "The fan matters more than the floor.", at: "2026-11-06T11:00:00Z", onRecord: "2026-11-06", byName: "Austin", about: { title: "The attic floor", from: "Lucas" } };
    const html = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief: null, job: null, talk: { draft: null, sent }, outline: null, outlineJob: null }} hasPurpose openByDefault />);
    expect(html).toContain('data-from-reflection="true"');
    expect(html).not.toMatch(/The brief|Write the brief|no brief yet|data-brief-button|data-slip="brief"/);
    const talkUp = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief: null, job: null, talk: { draft: null, sent }, outline: null, outlineJob: null }} hasPurpose openByDefault startWith="talk" />);
    expect(talkUp).toContain("The fan matters more than the floor.");
    expect(talkUp).toContain("Said while reading &quot;The attic floor&quot;, from Lucas.");
    expect(talkUp).toContain("on the record Nov 6, 2026");
    expect(talkUp).not.toContain("<textarea");
    expect(html).not.toContain("<textarea");
    expect(html).toContain("data-outline-again");
    expect(html).toContain("Write the outline");
    expect(talkAboutLine({ title: "Old news", from: null })).toBe('Said while reading "Old news".');
    // The first run asks its own question: nothing to replace, and nothing about Send.
    expect(OUTLINE_FIRST_ASK).not.toMatch(/again|replaces|send/i);
    expect(readFileSync(path.join(here, "../components/LetterBrief.tsx"), "utf8")).toContain("if (!window.confirm(state.outline ? OUTLINE_AGAIN_ASK : OUTLINE_FIRST_ASK)) return;");
    // The page is handed no "Not finished" line for this outline.
    const core = readFileSync(path.join(here, "../../../packages/robustness-core/src/data/brief.server.ts"), "utf8");
    expect(core).toContain("incomplete: about ? [] : (row.outline_incomplete ?? [])");
  });

  it("without a purpose line the button is disabled and says why", () => {
    const html = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief: null, job: null, talk: { draft: null, sent: null }, outline: null, outlineJob: null }} hasPurpose={false} openByDefault startWith="brief" />);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-brief-button|<button[^>]*data-brief-button[^>]*disabled=""/);
    expect(html).toContain("Say what it is for first");
  });

  it("the page hands the workings to the letter's writer only, and the public page and the tab carry none of it", () => {
    const vault = readFileSync(path.join(here, "../routes/vault.tsx"), "utf8");
    expect(vault).toMatch(/resolveLetterForWriter\(file\._id, user\)\);\s*(?:\/\/.*\s*)*if \(writes\?\.writer === "guide" && !\(writes\.project && isProjectN03Folder\(writes\.project\)\)\) \{\s*letterBrief = /);
    // Drawn by the writing component, only when the loader handed one over.
    expect(vault).toContain("brief={letterBrief}");
    expect(readFileSync(path.join(here, "../components/LetterWriting.tsx"), "utf8")).toMatch(/brief \? \(\s*<LetterBrief\s/);
    expect(readFileSync(path.join(here, "../routes/public.letter.$fileId.tsx"), "utf8")).not.toMatch(/brief/i);
    expect(readFileSync(path.join(here, "../../../packages/robustness-core/src/data/letters.server.ts"), "utf8")).not.toMatch(/letter_briefs|brief\.server/);
  });

  it("with a brief and no talk, the talk-through space and Write the outline; after the send, the talk as text and the outline's twirl", () => {
    const brief = { content: "## The ask\n\n- p\n", writtenAt: "2026-10-28T10:00:00Z", byName: "Austin", incomplete: [] };
    const before = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief, job: null, talk: { draft: "so far", sent: null }, outline: null, outlineJob: null }} hasPurpose openByDefault />);
    expect(before).toContain("data-letter-talk");
    expect(before).toContain("Talk it through");
    expect(before).toContain("so far");
    expect(before).toContain("when you send the letter");
    expect(before).not.toContain("when you write the outline");
    expect(before).toContain("What makes sense");
    expect(before).toContain("Write the outline");
    expect(before).not.toContain("data-letter-outline");

    const sent = { text: "I'm trying to give just a limited deliverable.", at: "2026-10-28T11:00:00Z", onRecord: null as string | null, byName: "Austin" };
    const writing = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief, job: null, talk: { draft: null, sent }, outline: null, outlineJob: { state: "active", error: null, startedAt: null, waitingOnAnotherRun: false } }} hasPurpose openByDefault />);
    // The outline's paper is up while it is written; the talk as given is on its own.
    expect(writing).toContain('data-up="outline"');
    const given = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief, job: null, talk: { draft: null, sent }, outline: null, outlineJob: { state: "active", error: null, startedAt: null, waitingOnAnotherRun: false } }} hasPurpose openByDefault startWith="talk" />);
    expect(given).toContain("data-letter-talk-sent");
    expect(given).toContain("limited deliverable.");
    expect(given).toContain("Talked through");
    // Given, and waiting for Send: it says so, and claims no day on the record.
    expect(given).toContain('data-talk-on-record="false"');
    expect(TALK_WAITS).toContain("record when the letter is sent");
    expect(given).toContain("record when the letter is sent");
    expect(given).not.toMatch(/on the record (Oct|Nov)/);
    expect(given).not.toContain("<textarea");
    const landed = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief, job: null, talk: { draft: null, sent: { ...sent, onRecord: "2026-11-02" } }, outline: null, outlineJob: null }} hasPurpose openByDefault startWith="talk" />);
    expect(landed).toContain('data-talk-on-record="true"');
    expect(landed).toContain("on the record Nov 2, 2026");
    expect(landed).not.toContain("record when the letter is sent");
    expect(writing).not.toContain("<textarea");
    expect(writing).toContain("Writing the outline…");
    expect(writing).toContain('data-outline-state="running"');

    const outline = { content: "## The assembly today\n\n- Position: slow, not stop.\n\n## Go do\n\n- Check the windows.\n", writtenAt: "2026-10-28T11:05:00Z", byName: "Austin", incomplete: [], editedAt: null };
    const done = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief, job: null, talk: { draft: null, sent }, outline, outlineJob: null }} hasPurpose openByDefault />);
    expect(done).toContain('data-up="outline"');
    expect(done).toContain("slow, not stop.");
    expect(done).toContain("Check the windows.");
    expect(done).toContain("data-outline-edit");
    expect(done).toContain("Write it again");
    // The brief is back on the pile once the outline exists; its words stay a slip away.
    expect(done).toContain('data-slip="brief"');
    expect(done).not.toContain("data-brief-body");

    const failed = renderToStaticMarkup(<LetterBrief fileId="l1" initial={{ brief, job: null, talk: { draft: null, sent }, outline: null, outlineJob: { state: "failed", error: "the graph holds no nodes", startedAt: null, waitingOnAnotherRun: false } }} hasPurpose openByDefault />);
    expect(failed).toMatch(/The outline didn(&#x27;|')t get written: the graph holds no nodes/);
  });

  it("a letter that is only its heading opens the brief by itself", () => {
    expect(isLetterOnlyItsHeading("---\ntitle: Attic\n---\n\n# Attic\n\n")).toBe(true);
    expect(isLetterOnlyItsHeading("# Attic\n\nDear Susan,")).toBe(false);
  });
});

describe("read only", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const routes = [
    "public.letter.$fileId.tsx",
    "api.letter.$fileId.view.$id.tsx",
    "api.letter.$fileId.rendition.$id.tsx",
    "api.letter.$fileId.download.tsx",
    "api.letter.$fileId.pdf.tsx",
  ];

  it("the public routes take no writes", () => {
    for (const file of routes) {
      const src = readFileSync(path.join(here, "../routes", file), "utf8");
      expect(src, file).not.toMatch(/export\s+(async\s+)?(function|const)\s+action\b/);
    }
  });

  it("the PDF route serves whoever may read the sent copy, and its waiting page has no script", () => {
    const src = readFileSync(path.join(here, "../routes/api.letter.$fileId.pdf.tsx"), "utf8");
    expect(src).toContain("resolveReadableLetter(params.fileId, { viewerHumanId: viewer?._id ?? null })");
    // A reader's PDF route never takes the worker's pass: only the page and its files do.
    expect(src).not.toContain("requestHasRenderPass");
    const html = preparingPage();
    expect(html).toMatch(/<meta http-equiv="refresh" content="\d+">/);
    expect(html).not.toMatch(/<script|<form|<button|<a /);
  });

  it("the PDF is the page printed: the download links take Stamps' print-hide, and the page has no stylesheet of its own", () => {
    const src = readFileSync(path.join(here, "../routes/public.letter.$fileId.tsx"), "utf8");
    expect(src).toContain("className={hideInPrint}");
    expect(src).toContain('from "stamps/print.css"');
    expect(src).not.toMatch(/import "\.\.\/styles\//);
    const stamp = readFileSync(path.join(here, "../../../packages/stamps/src/print.css.ts"), "utf8");
    expect(stamp).toMatch(/"@media":\s*\{\s*print:\s*\{\s*display:\s*"none"/);
  });

  it("paper is decided in OxMarkdown, the same block in both copies, scoped to .ox-content", () => {
    const paperBlock = (file: string) => {
      const css = readFileSync(file, "utf8");
      const at = css.indexOf("/* ── Paper ");
      expect(at).toBeGreaterThan(-1);
      return css.slice(at);
    };
    const fruits = paperBlock(path.join(here, "../styles/oxmarkdown.css"));
    const webapp = paperBlock(path.join(here, "../../../webapp/app/styles/oxmarkdown.css"));
    expect(webapp).toBe(fruits);
    const print = fruits.slice(fruits.indexOf("@media print"));
    expect(print).toMatch(/\.ox-content \{[^}]*--ox-grid:/);
    expect(print).toMatch(/max-width:/);
    expect(print).toMatch(/orphans: 2;[^}]*widows: 2;/);
    expect(print).toMatch(/break-after: avoid;/);
    expect(print).toMatch(/break-inside: avoid;/);
    expect(print).not.toMatch(/:root|@page/);
  });

  it("with the link off, the public route admits the worker's render, then someone on the project once sent, else the letter's writer as a preview", () => {
    const src = readFileSync(path.join(here, "../routes/public.letter.$fileId.tsx"), "utf8");
    const shared = src.indexOf("resolveSharedLetter(");
    const printing = src.indexOf("requestHasRenderPass(request, params.fileId)");
    // The member's door is any house the letter went to or came from (2026-12-14).
    // Read from the loader: `opened` asks about the writer too.
    const loader = src.indexOf("export async function loader");
    const member = src.indexOf("resolveSentLetterForReader(", loader);
    const manager = src.indexOf("resolveLetterForWriter(", loader);
    expect(shared).toBeGreaterThan(-1);
    expect(shared).toBeLessThan(printing);
    expect(printing).toBeLessThan(member);
    expect(member).toBeLessThan(manager);
    expect(src).toContain("resolveLetterPage(printing.file, origin)");
    expect(src).toContain("resolveLetterPage(sent.file, origin)");
    expect(src).toContain("resolveLetterPage(mine.file, origin, true, user!._id)");
    // The letter's file routes open the same doors.
    for (const file of ["api.letter.$fileId.view.$id.tsx", "api.letter.$fileId.rendition.$id.tsx"]) {
      expect(readFileSync(path.join(here, "../routes", file), "utf8"), file).toContain("letterPageFile(fileId, id, viewer?._id ?? null, rendering)");
    }
    const download = readFileSync(path.join(here, "../routes/api.letter.$fileId.download.tsx"), "utf8");
    expect(download).toContain("resolveSentLetterForReader(");
    expect(download).toContain("new Response(sent.content,");
  });

  it("a saved edit refreshes the content hash, so the letter knows it was edited since the send", () => {
    const src = readFileSync(path.join(here, "../routes/api.vault.$fileId.tsx"), "utf8");
    expect(src).toMatch(/updates\.content_hash = crypto\.createHash\("sha256"\)/);
  });

  it("a letter opens in the Vault's split editor, never the read-only render, under either stored folder type", () => {
    const src = readFileSync(path.join(here, "../routes/vault.tsx"), "utf8");
    const branch = src.indexOf("isLettersFolderType(fileFolderType) && isMarkdownFile(current.file) ? (");
    const syncApi = src.indexOf('fileFolderType === "sync-api" && isMarkdownFile(current.file) ? (');
    expect(branch).toBeGreaterThan(-1);
    expect(branch).toBeLessThan(syncApi);
    // The split editor, through the component the desk mounts too (2026-11-06).
    expect(src.slice(branch, syncApi)).toContain("<LetterWriting");
    expect(readFileSync(path.join(here, "../components/LetterWriting.tsx"), "utf8")).toContain("<LetterSplitEditor");
    expect(src).toMatch(/usesMergedHeader =[\s\S]*isLettersFolderType\(fileFolderType\)/);
    expect(src).not.toMatch(/fileFolderType === "(letters|deliverables)"/);
  });

  it("the page renders with no pen, no form and nothing editable, and hands the renderer no served ids", () => {
    const src = readFileSync(path.join(here, "../routes/public.letter.$fileId.tsx"), "utf8");
    expect(src).not.toMatch(/annotations=|interactive=/);
    expect(src).toContain("servedFileIds={{}}");
    const html = renderToStaticMarkup(
      <WebsitePageContent>
        <OxRenderer markdown={publicLetterBody(PAGE, FILE)} directives={buildWebsiteDirectiveRegistry({ dailyLogEntries: {} })} servedFileIds={{}} className="ox-no-dots ox-no-heading-marks website-page-ox" />
      </WebsitePageContent>,
    );
    expect(html).not.toMatch(/<form|<button|<input|<textarea|contenteditable="true"|data-mark-unit/);
  });
});
