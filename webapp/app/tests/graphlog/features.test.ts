/**
 * The features list (2026-09-25): what each group gets, read by the
 * server and the screen alike. Gates test 2 (one row), test 4 (promotion
 * limits) and the logic half of tests 1 and 9. The refusals over HTTP
 * are `fruits/scripts/campbell-walk.ts` against a running stack.
 */
import { describe, expect, it } from "vitest";
import { GROUPS, GROUP_FEATURES, featuresOf, groupOf, type Feature, type Group } from "robustness-core/data/features";
import { changedHumans, promotionRefusal, resolveRole } from "robustness-core/data/projectSharing.server";
import { isReachablePhoto, resolveProjectTab, rowsForReader, seesBudgetTab, seesSuggestions, servedFileIds, tabsFor } from "robustness-core/data/projectView.server";
import type { ProjectFileRow } from "robustness-core/data/fileFolders.server";

const row = (id: string, folders: ProjectFileRow["folders"], cost: ProjectFileRow["cost"] = null): ProjectFileRow =>
  ({ fileId: id, serveId: id, folders, cost, context: "what Lucas wrote around it" }) as ProjectFileRow;

const photo = row("photo", ["gallery"]);
const receiptPhoto = row("receipt", ["gallery", "costs"], {
  vendor: "Home Depot",
  amount: "412.00",
  currency: "USD",
  date: null,
  readFrom: [],
  status: "unconfirmed",
  by: null,
  on: null,
});
const drawing = row("drawing", ["documents"]);
const notYetRead = row("unread", ["unsorted"]);
const rows = [photo, receiptPhoto, drawing, notYetRead];

describe("the groups", () => {
  it("Owner reads as Guide; an unknown name is no group and gets nothing", () => {
    expect(groupOf("Owner")).toBe("Guide");
    expect(groupOf("Foreman")).toBeNull();
    expect(featuresOf("Foreman")).toEqual([]);
    expect(featuresOf(null)).toEqual([]);
  });

  it("test 9: a Guide reaches what an Owner did, a Crafter what a Crafter did", () => {
    const guide = resolveRole("Owner");
    expect(guide).toMatchObject({ isOwner: true, guiding: true });
    expect(tabsFor(guide.features)).toEqual(["efforts", "letters", "photos", "files", "sensorData", "budget", "costs", "logbook", "suggestions"]);
    expect(guide.features).toEqual(expect.arrayContaining(["marks", "steepTap", "steepReadings", "dailyLog"]));

    const crafter = resolveRole("Crafter");
    expect(crafter).toMatchObject({ isOwner: true, guiding: false });
    expect(tabsFor(crafter.features)).toEqual(["efforts", "letters", "photos", "files", "sensorData", "costs", "logbook"]);
    expect(crafter.features).not.toContain("steepReadings");
  });

  it("an Observer reads what a Crafter reads, writes Cards and notes, and what they write waits for a Guide", () => {
    const observer = resolveRole("Observer");
    expect(tabsFor(observer.features)).toEqual([...tabsFor(resolveRole("Crafter").features), "suggestions"]);
    expect(observer).toMatchObject({ isOwner: false, guiding: false });
    expect(observer.features).toEqual(expect.arrayContaining(["marks", "dailyLog"]));
    // Moving an entry, filing a file and confirming a cost are `edit`;
    // without `feeds` what they write is a suggestion.
    for (const f of ["edit", "feeds", "suggestions"] as Feature[]) expect(observer.features).not.toContain(f);
  });

  it("only a Guide writes the Budget; everyone on a project reads it (ADR-033)", () => {
    expect(GROUPS.filter((g) => featuresOf(g).includes("budget"))).toEqual(["Guide"]);
    expect(GROUPS.filter((g) => featuresOf(g).includes("budgetSheet"))).toEqual([...GROUPS]);
  });

  it("the Budget is its own tab: everyone once one is started, only a Guide before, to start it", () => {
    for (const g of GROUPS) {
      expect(tabsFor(featuresOf(g), { budgetStarted: true })).toContain("budget");
      expect(seesBudgetTab(featuresOf(g), false)).toBe(g === "Guide");
      expect(tabsFor(featuresOf(g)).includes("budget")).toBe(g === "Guide");
      // A typed URL is refused like any tab that isn't given.
      if (g !== "Guide") expect(resolveProjectTab("budget", tabsFor(featuresOf(g)))).toBeNull();
    }
    // It sits before Costs, and reading without `budgetSheet` gives no tab.
    expect(tabsFor(featuresOf("Crafter"), { budgetStarted: true })).toEqual(["efforts", "letters", "photos", "files", "sensorData", "budget", "costs", "logbook"]);
    expect(seesBudgetTab(["budget"], true)).toBe(false);
  });

  it("a Client gets the Budget tab and never Costs, and the tab brings no cost file with it", () => {
    const client = featuresOf("Client");
    expect(client).not.toContain("costs");
    expect(tabsFor(client, { budgetStarted: true })).toEqual(["efforts", "letters", "photos", "files", "budget"]);
    expect(resolveProjectTab("costs", tabsFor(client, { budgetStarted: true }))).toBeNull();
    // The rows a Client is sent, and the ids the file gates serve, hold
    // no cost file and nothing Unsorted, budget or no budget.
    const sent = rowsForReader(rows, client);
    expect(sent.some((r) => r.folders.includes("costs") || r.folders.includes("unsorted"))).toBe(false);
    expect(sent.every((r) => r.cost === null)).toBe(true);
    expect(Object.keys(servedFileIds(rows, client))).toEqual(sent.map((r) => r.fileId));
    for (const r of rows.filter((x) => x.folders.includes("costs"))) expect(isReachablePhoto(r, client)).toBe(false);
  });

  it("only a Guide takes suggestions; everyone but an Observer feeds the project", () => {
    for (const g of ["Guide", "Crafter", "Client"] as Group[]) expect(featuresOf(g)).toContain("feeds");
    expect(GROUPS.filter((g) => featuresOf(g).includes("suggestions"))).toEqual(["Guide"]);
    expect(seesSuggestions(featuresOf("Crafter"))).toBe(false);
    expect(seesSuggestions(featuresOf("Client"))).toBe(false);
    expect(seesSuggestions(featuresOf("Observer"))).toBe(true);
  });

  it("a Client gets Efforts, Letters, Photos, Files, the pen, their own tap and their own log, and runs nothing", () => {
    const client = resolveRole("Client");
    // The Letters tab since 2026-11-06 (Austin, 2026-11-05: both houses
    // write), drawn with less on it; before that a client reached what
    // was shared through the banner's tile, then the mailbox.
    // Files added 2026-11-03 (Austin: "they need access to that tab").
    expect(tabsFor(client.features)).toEqual(["efforts", "letters", "photos", "files"]);
    expect(client.features).toEqual(expect.arrayContaining(["steepTap", "dailyLog"]));
    expect(client).toMatchObject({ isOwner: false, guiding: false });
    expect(client.features).not.toContain("steepReadings");
    // A note with the pen (Austin, 2026-09-28); moving, filing and
    // confirming a cost are `edit`, which a Client never has.
    expect(client.features).toContain("marks");
    for (const f of ["edit", "costs", "people", "suggestions"] as Feature[]) expect(client.features).not.toContain(f);
  });

  it("the pen's \"Read the full log\" is the Logbook's: every group that marks but a Client (2026-10-01)", () => {
    expect(GROUPS.filter((g) => featuresOf(g).includes("marks") && featuresOf(g).includes("logbook"))).toEqual(["Guide", "Crafter", "Observer"]);
  });
});

describe("test 1: what a Client is sent", () => {
  const client = featuresOf("Client");

  it("the Photos and Files rows: no receipt photo, nothing Unsorted, no cost, not the log's words", () => {
    const sent = rowsForReader(rows, client);
    expect(sent.map((r) => r.fileId)).toEqual(["photo", "drawing"]);
    expect(sent[0].cost).toBeNull();
    expect(sent[0].context).toBe("");
  });

  it("opens a photo, never a photo of a receipt", () => {
    expect(isReachablePhoto(photo, client)).toBe(true);
    expect(isReachablePhoto(receiptPhoto, client)).toBe(false);
    expect(isReachablePhoto(drawing, client)).toBe(false);
  });

  it("a typed tab it isn't given is refused", () => {
    const allowed = tabsFor(client);
    expect(resolveProjectTab("costs", allowed)).toBeNull();
    expect(resolveProjectTab("files", allowed)).toBe("files");
    expect(resolveProjectTab("logbook", allowed)).toBeNull();
    expect(resolveProjectTab("photos", allowed)).toBe("photos");
    expect(resolveProjectTab(null, allowed)).toBe("efforts");
  });

  it("an Observer, who has Costs, still gets Unsorted", () => {
    expect(rowsForReader(rows, featuresOf("Observer")).map((r) => r.fileId)).toContain("unread");
  });

  it("a Guide is sent every row as it was", () => {
    expect(rowsForReader(rows, featuresOf("Guide"))).toEqual(rows);
  });
});

describe("the Logbook's files", () => {
  // A Card names the writer's original; the sync copies it into the
  // project under a new id, and only the copy opens for anyone else.
  const synced = { ...photo, fileId: "original", serveId: "copy" } as ProjectFileRow;
  const fresh = { ...photo, fileId: "posted", serveId: "posted" } as ProjectFileRow;

  it("loads each by the id its file tab loads: the copy once synced, the original until then", () => {
    expect(servedFileIds([synced, fresh, receiptPhoto, drawing], featuresOf("Crafter"))).toEqual({
      original: "copy",
      posted: "posted",
      receipt: "receipt",
      drawing: "drawing",
    });
  });

  it("has no id for a file the reader's tabs would not send", () => {
    const noCosts = featuresOf("Crafter").filter((f) => f !== "costs");
    expect(servedFileIds([synced, receiptPhoto], noCosts)).toEqual({ original: "copy" });
    expect(servedFileIds([synced, receiptPhoto], featuresOf("Client"))).toEqual({ original: "copy" });
  });
});

describe("test 2: one row", () => {
  const withoutPhotos: Record<Group, readonly Feature[]> = {
    ...GROUP_FEATURES,
    Client: GROUP_FEATURES.Client.filter((f) => f !== "photos"),
  };
  const client = featuresOf("Client", withoutPhotos);

  it("taking Photos from clients takes the tab, the rows and the files, and nothing else", () => {
    expect(tabsFor(client)).toEqual(["efforts", "letters", "files"]);
    expect(resolveProjectTab("photos", tabsFor(client))).toBeNull();
    expect(rowsForReader(rows, client).map((r) => r.fileId)).toEqual(["drawing"]);
    expect(isReachablePhoto(photo, client)).toBe(false);
    expect(client).toEqual(expect.arrayContaining(["efforts", "steepTap", "dailyLog"]));
    for (const g of ["Guide", "Crafter", "Observer"] as Group[]) {
      expect(featuresOf(g, withoutPhotos)).toEqual(featuresOf(g));
    }
  });
});

describe("test 4: only an admin makes a Guide", () => {
  const LUCAS = "l1u2c3a4s5l6u7c8a9s0";
  const AARON = "a1a2r3o4n5a6a7r8o9n0";
  const GERALD = "g1e2r3a4l5d6g7e8r9a0";
  const PAUL = "p1a2u3l4p5a6u7l8p9a0";
  const before = [
    { human: LUCAS, role: "Guide" },
    { human: AARON, role: "Crafter" },
    { human: GERALD, role: "Observer" },
    { human: PAUL, role: "Observer" },
  ];
  const staff = new Set([GERALD]);
  const after = (change: Record<string, string | null>) =>
    before.flatMap((e) => (e.human in change ? (change[e.human] ? [{ human: e.human, role: change[e.human]! }] : []) : [e]));

  it("a Guide moves people below Guide: Observer to Client, a Crafter off the project", () => {
    expect(promotionRefusal(changedHumans(before, after({ [PAUL]: "Client" })), staff)).toBeNull();
    expect(promotionRefusal(changedHumans(before, after({ [AARON]: null })), staff)).toBeNull();
  });

  it("makes nobody a Guide, changes no Guide, touches no admin", () => {
    expect(promotionRefusal(changedHumans(before, after({ [AARON]: "Guide" })), staff)).toMatch(/Guide/);
    expect(promotionRefusal(changedHumans(before, [...before, { human: "n1e2w3", role: "Guide" }]), staff)).toMatch(/Guide/);
    expect(promotionRefusal(changedHumans(before, after({ [LUCAS]: "Crafter" })), staff)).toMatch(/Guide/);
    expect(promotionRefusal(changedHumans(before, after({ [LUCAS]: null })), staff)).toMatch(/Guide/);
    expect(promotionRefusal(changedHumans(before, after({ [GERALD]: "Client" })), staff)).toMatch(/admin/);
  });

  it("saving the same list changes nobody", () => {
    expect(changedHumans(before, before)).toEqual([]);
  });
});
