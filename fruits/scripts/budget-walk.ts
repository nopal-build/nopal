// A project to walk the Budget by hand on the dev stack (Budget round,
// 2026-12-02). Pulled data is not a fixture for this: cost files hang
// off Cards and pulled data has none, and its access cache comes back
// empty. This makes a "Budget walk" project with two guides, two
// clients, a crafter and an observer through `writeProjectSharing`, and
// fills it with This Healthy House's April estimate, fitted to the
// standard lines, and a handful of cost files of each kind, so every
// case the sheet draws is on screen (`seedBudget` lists them).
//
// Cost files are made the way the app makes them, without a model:
//   - the bytes go up through `/api/daily-log/upload` as their author
//     (the route the Campbell walk uses for small fixtures);
//   - a Card on the author's day names each file with `::file{...}`,
//     and `runDailyLogSync` copies the day into the project;
//   - the reading (kind, vendor, amount, date) is written as the
//     `.filing.md` sidecar the worker's model would have written
//     (`buildFilingContent`), with the copy's own hash so a later run
//     does not ask the model to read a fake PDF again;
//   - a guide confirms through `/api/graphlog/file-marks`, so the
//     confirmation names the reading by the route's own rules (ADR-020).
//
// What it leaves outside the project, and takes back with `--remove`:
// the uploaded originals and the Cards in Austin's local Daily Logs, and
// each Card's line on its day page. The people stay; the letters walks
// use them too.
//
// Local only: it refuses a database that is not on this machine.
//
// From fruits/, with the dev stack up:
//   source ../.env; unset SESSION_SECRET
//   DATABASE_USERNAME=root DATABASE_PASSWORD=root npx vite-node scripts/budget-walk.ts [--remove | --check]
//
// `--check` walks the seeded project over HTTP as Gwen (a Guide who is
// not staff), a crafter, an observer and a client and holds the gates a test without a database
// can't (`checkWalk`): a second link refused by the database, confirmed
// costs only, what a client can open and what their page carries, who
// writes, and a project with no budget started.
import crypto from "node:crypto";
import { cardFileName, removeCardDirectiveMarkdown } from "oxmarkdown-core";
import { loadBudget } from "robustness-core/data/budget.server";
import { createBudgetLink, listBudgetLinks } from "robustness-core/data/budgetLinks.server";
import { budgetSignals, findLine, lineUnder, paymentsTotal, sheetSums } from "robustness-core/data/budgetSheet";
import { PHASES } from "robustness-core/data/budgetLines";
import { createDailyLogCard, getDailyLogByDate, mountCardOnDay, saveDailyLog, saveDailyLogCard } from "robustness-core/data/dailyLog.server";
import { ensureDailyLogsSyncFolder, runDailyLogSync, syncedAttachmentFileName } from "robustness-core/data/dailyLogSync.server";
import { loadProjectFiles } from "robustness-core/data/fileFolders.server";
import { query } from "robustness-core/data/generic.server";
import { createHuman, getHumanByEmail, getHumanById, type Human } from "robustness-core/data/humans.server";
import { writeProjectSharing } from "robustness-core/data/projectSharing.server";
import { buildFilingContent, filingFileName, type Filing } from "robustness-core/data/syncFiling.server";
import { KNOWLEDGE_FOLDER_NAME } from "robustness-core/data/syncKnowledge.server";
import { createFileRef, createVaultFolder, deleteFileRef, deleteVaultFolderCascade, ensureVaultRootFolders, getFileRefById, getOrCreateVaultFolder, listFolderChildren, updateFileRef } from "robustness-core/data/vault.server";
import type { VaultFolder } from "robustness-core/data/vault.types";
import { sessionStorage } from "../app/modules/auth/session.server";

const NAME = "Budget walk";
const APP = process.env.HOST ?? "http://localhost:3001";
const PEOPLE = [
  { email: "walk-guide@example.com", name: "Gwen Guide", role: "Guide" },
  { email: "walk-crafter@example.com", name: "Cal Crafter", role: "Crafter" },
  { email: "walk-client-a@example.com", name: "Ana Client", role: "Client" },
  { email: "walk-client-b@example.com", name: "Ben Client", role: "Client" },
  { email: "walk-observer@example.com", name: "Opal Observer", role: "Observer" },
] as const;

/** The cost files, by the day their Card is on. `confirm` is the tap a
 * guide makes; one of each kind is left unconfirmed. */
type CostFile = { name: string; kind: "receipt" | "invoice" | "estimate" | "bid"; vendor: string; amount: string; date: string; confirm: boolean; says: string };
const DAYS: { date: string; says: string; files: CostFile[] }[] = [
  {
    date: "2026-07-14",
    says: "Trent's remediation is done and paid. Kevin's air testing came in on top.",
    files: [
      { name: "trent-remediation-invoice.pdf", kind: "invoice", vendor: "Trent Remediation", amount: "41000.00", date: "2026-07-10", confirm: true, says: "Remediation and demo, final invoice" },
      { name: "kevin-air-testing-receipt.pdf", kind: "receipt", vendor: "Kevin Air Quality", amount: "2500.00", date: "2026-07-14", confirm: true, says: "Additional air testing, paid" },
    ],
  },
  {
    date: "2026-07-20",
    says: "Engineering so far, and the HVAC number we have been carrying.",
    files: [
      { name: "structural-engineering-invoice.pdf", kind: "invoice", vendor: "Sonoran Structural", amount: "9000.00", date: "2026-07-18", confirm: true, says: "Structural engineering to date" },
      { name: "hvac-estimate.pdf", kind: "estimate", vendor: "Desert Air Mechanical", amount: "71500.00", date: "2026-07-19", confirm: true, says: "HVAC, whole house, estimate" },
    ],
  },
  {
    date: "2026-09-10",
    says: "Bids and estimates for the interiors as they come in.",
    files: [
      { name: "cabinet-bid.pdf", kind: "bid", vendor: "Mesquite Millwork", amount: "22000.00", date: "2026-09-08", confirm: true, says: "Cabinets and counters, bid" },
      { name: "cabinet-deposit-invoice.pdf", kind: "invoice", vendor: "Mesquite Millwork", amount: "11000.00", date: "2026-09-09", confirm: true, says: "Cabinets, deposit invoice" },
      { name: "flooring-estimate.pdf", kind: "estimate", vendor: "Saguaro Floors", amount: "11800.00", date: "2026-09-09", confirm: false, says: "Flooring and tile, estimate" },
      { name: "plumbing-bid.pdf", kind: "bid", vendor: "Copper State Plumbing", amount: "33400.00", date: "2026-09-10", confirm: false, says: "Plumbing, bid" },
    ],
  },
  {
    date: "2026-10-05",
    says: "Permit paid, and the electrician's invoice for the service upgrade.",
    files: [
      { name: "permit-receipt.pdf", kind: "receipt", vendor: "City of Phoenix", amount: "3860.00", date: "2026-10-02", confirm: true, says: "Building permit, paid" },
      { name: "electrical-service-invoice.pdf", kind: "invoice", vendor: "Ocotillo Electric", amount: "6400.00", date: "2026-10-05", confirm: false, says: "Service upgrade, invoice" },
      { name: "lumber-receipt.pdf", kind: "receipt", vendor: "Home Depot", amount: "412.18", date: "2026-10-05", confirm: false, says: "Framing lumber" },
    ],
  },
];

/** A one-page PDF that says what it is, so a file opened from the sheet
 * shows something a person can read. */
function pdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const text = `BT /F1 14 Tf 72 720 Td 18 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

async function cookieFor(human: Human): Promise<string> {
  const session = await sessionStorage.getSession();
  session.set("user", human);
  session.set("sessionIssuedAt", Date.now());
  return (await sessionStorage.commitSession(session)).split(";")[0];
}

/** What the seed left in its author's own Daily Logs: the Card for each
 * day, its line on the day page, and the files it named. */
async function removeWalk(project: VaultFolder, author: Human): Promise<void> {
  const file = cardFileName(project._id);
  const cards = await query<[{ id: { id: string } | string; content?: string; date?: string }[]]>(
    `SELECT id, content, date FROM file_refs WHERE source = "daily_log_card" AND project_folder_id = $f AND human_id = $h`,
    { f: project._id, h: author._id },
  );
  for (const card of cards?.[0] ?? []) {
    const cardId = typeof card.id === "string" ? card.id : card.id.id;
    for (const m of (card.content ?? "").matchAll(/fileId="([^"]+)"/g)) await deleteFileRef(m[1]).catch(() => undefined);
    await deleteFileRef(cardId).catch(() => undefined);
    if (card.date) {
      const day = await getDailyLogByDate(author._id, card.date);
      if (day?.content?.includes(file)) await saveDailyLog(author._id, card.date, removeCardDirectiveMarkdown(day.content, file));
    }
  }
  // Each table exists only once something has been written to it.
  for (const table of ["budget_changes", "budget_links", "graphlog_marks"]) {
    await query(`DELETE ${table} WHERE project_folder_id = $f`, { f: project._id }).catch(() => undefined);
  }
  await deleteVaultFolderCascade(project._id);
}

/** The cost files: uploaded, named on a Card, copied into the project,
 * read (by this script, not a model) and, where a guide would have,
 * confirmed. */
async function seedCosts(project: VaultFolder, author: Human, guide: Human): Promise<void> {
  const authorCookie = await cookieFor(author);
  for (const day of DAYS) {
    const named: string[] = [day.says];
    for (const f of day.files) {
      const form = new FormData();
      form.set("date", day.date);
      form.set("file", new File([new Uint8Array(pdf([f.vendor, f.says, `${f.kind}, ${f.date}`, `$${f.amount}`, "", "A made-up document for the Budget walk."]))], f.name, { type: "application/pdf" }));
      const res = await fetch(`${APP}/api/daily-log/upload`, { method: "POST", headers: { cookie: authorCookie }, body: form });
      if (!res.ok) throw new Error(`upload of ${f.name} -> ${res.status} ${await res.text()}`);
      const { fileId } = (await res.json()) as { fileId: string };
      named.push(`::file{name="${f.name}" fileId="${fileId}" caption="${f.says}"}`);
    }
    const card = await createDailyLogCard(author._id, day.date, project._id);
    await saveDailyLogCard(card.fileId, named.join("\n\n"));
    await mountCardOnDay(author._id, day.date, project._id);
  }
  await runDailyLogSync(project._id);

  // The readings, beside the copies.
  const daily = await ensureDailyLogsSyncFolder(project);
  const knowledge = await getOrCreateVaultFolder(project.human_id, KNOWLEDGE_FOLDER_NAME, daily._id);
  const copies = new Map((await listFolderChildren(project.human_id, daily._id)).files.map((c) => [c.name, c]));
  for (const day of DAYS) {
    for (const f of day.files) {
      const copyName = syncedAttachmentFileName(day.date, author._id, f.name);
      const copy = copies.get(copyName);
      if (!copy) throw new Error(`${f.name} was not copied into the project`);
      const filing = filingFor(f);
      const content = buildFilingContent({
        sourceFileId: copy._id,
        hash: (await getFileRefById(copy._id))?.content_hash ?? "seeded",
        skillFingerprint: "budget-walk",
        describedFrom: "pdf",
        filing,
      });
      await createFileRef({
        human_id: project.human_id,
        name: filingFileName(copyName),
        content,
        content_type: "text/markdown",
        content_hash: crypto.createHash("sha256").update(content, "utf8").digest("hex"),
        size: Buffer.byteLength(content, "utf8"),
        folder_id: knowledge._id,
      });
    }
  }

  // The taps.
  const guideCookie = await cookieFor(guide);
  const rows = await loadProjectFiles(project);
  for (const f of DAYS.flatMap((d) => d.files).filter((x) => x.confirm)) {
    const row = rows.find((r) => r.name === f.name);
    if (!row?.cost?.amount) throw new Error(`${f.name} has no reading to confirm`);
    const res = await fetch(`${APP}/api/graphlog/file-marks`, {
      method: "POST",
      headers: { cookie: guideCookie, "content-type": "application/json" },
      body: JSON.stringify({ projectFolderId: project._id, fileId: row.fileId, act: { kind: "confirm-cost", verdict: "correct" } }),
    });
    if (res.status !== 201) throw new Error(`confirming ${f.name} -> ${res.status} ${await res.text()}`);
  }
}

/** The reading of one seeded file, as the model would have written it. */
function filingFor(f: CostFile, amount = f.amount): Filing {
  return { kind: f.kind, reason: `${f.says}.`, cost: { vendor: f.vendor, amount, currency: "USD", date: f.date, readFrom: [f.vendor, `$${amount}`] } };
}

/** The sheet (ADR-033), through `/api/budget` as a guide, so every row
 * is one the route let through: This Healthy House's April estimate
 * fitted to the standard lines and dated 4/22, then what has happened
 * since. Every case the sheet draws is here:
 *   - a group still carrying one guess from before a cost could only
 *     go on a line (Contractor);
 *   - a group that carried one and was split (Interiors), with a line
 *     of this project's own entered in the split (Increase family room);
 *   - numbers of each basis (guess in April, then an invoice and
 *     estimates), four entries with notes;
 *   - payments by each route, with what they do to a line: one paid in
 *     full and closed out (Discovery and design), one closed out for
 *     less than its cost (Permits and fees, a saving), one paid past
 *     its yay! (remediation, the old "demo and remediation"), one paid over its cost
 *     (Landscape), and one paid with no cost on the line (Site prep);
 *     the last three raise signals in a guide's pack;
 *   - a line beyond the build (Land and closing);
 *   - a hidden standard line (Site utilities);
 *   - documents of each kind linked, one of them read again after it
 *     was linked so it reads unconfirmed (HVAC), and lines where what
 *     the documents add up to is not the guide's number.
 * April's contingency ($120,000) lands nowhere: the sheet has no
 * contingency line, the bands replace it. */
async function seedBudget(project: VaultFolder, guide: Human, author: Human): Promise<void> {
  const cookie = await cookieFor(guide);
  const post = async (body: Record<string, unknown>, want = 201): Promise<void> => {
    const res = await fetch(`${APP}/api/budget`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ projectFolderId: project._id, ...body }) });
    if (res.status !== want) throw new Error(`${JSON.stringify(body)} -> ${res.status} ${await res.text()}`);
  };
  const entry = (target: string, amount: number, confidence: number, basis = "guess", date = "2026-04-22", note?: string) => post({ act: "entry", target, amount, confidence, basis, date, ...(note ? { note } : {}) });

  // A group's own number, as saved before 2026-12-13: nothing writes
  // one now (a cost goes on a line, and the API refuses a group), so the
  // two groups that show what an old sheet still holds get their row
  // straight in the table, shaped as `budget.server.ts` appends one.
  const carried = async (target: string, amount: number, confidence: number, note?: string): Promise<void> => {
    await query(`CREATE budget_changes CONTENT $row`, {
      row: { project_folder_id: project._id, author_human_id: guide._id, created_at: new Date().toISOString(), kind: "entry", target, amount, confidence, basis: "guess", date: "2026-04-22", ...(note ? { note } : {}) },
    });
  };

  await post({ act: "start" });
  // April, fitted. Design splits between Nopal's own fees and outside
  // engineering; structure + performance layers and cladding + roofing
  // split evenly (invented); finishes and appliances are one guess for
  // all of Interiors; general conditions is one guess for the Contractor.
  await entry("guide.fees", 35000, 0.9);
  await entry("design.outside", 11000, 0.9);
  await entry("permits.fees", 12000, 0.8);
  await entry("site.demo", 60000, 0.7);
  await entry("structure.foundation", 90000, 0.7);
  await entry("structure.framing", 7500, 0.7);
  await entry("envelope.layers", 7500, 0.7);
  await entry("envelope.roofing", 15000, 0.6);
  await entry("envelope.cladding", 15000, 0.6);
  await entry("envelope.windows", 30000, 0.6);
  await entry("systems.hvac", 75000, 0.8);
  await entry("systems.plumbing", 35000, 0.6);
  await entry("systems.electrical", 40000, 0.6);
  await carried("interiors", 54000, 0.5);
  await entry("outside.landscape", 30000, 0.5);
  await carried("contractor", 108000, 0.8, "One number until the GC's contract is in.");
  // Typed before 2026-12-15, when taxes took a cost: nothing writes one now.
  await carried("taxes.taxes", 30000, 0.8);
  // Not in April: a remodel has no land. Made up, so the switch has a line to turn off.
  await entry("beyond.land", 420000, 1, "invoice", "2026-04-22");
  await post({ act: "hide", lineId: "site.utilities" }, 200);

  // Since April.
  await entry("site.demo", 41000, 0.95, "invoice", "2026-07-14", "Trent's final invoice. Kevin's air testing is on top of this.");
  await entry("guide.fees", 35000, 1, "invoice", "2026-07-20");
  await entry("design.outside", 11000, 0.9, "estimate", "2026-07-20", "Structural is $9,000 so far. Soils still to come.");
  await entry("systems.hvac", 71500, 0.85, "estimate", "2026-07-20", "Desert Air's number. Next step: a second quote.");

  // Interiors, split on 9/10, with the line this project added.
  await post({ act: "add-line", groupId: "interiors", name: "Increase family room" });
  const sheet = await loadBudget(project._id);
  const familyRoom = sheet?.groups.find((g) => g.id === "interiors")?.lines.find((l) => l.added)?.id;
  if (!familyRoom) throw new Error("The added line is not on the sheet");
  await post({
    act: "split",
    groupId: "interiors",
    date: "2026-09-10",
    lines: [
      { lineId: "interiors.drywall", amount: 12000, confidence: 0.6, basis: "guess" },
      { lineId: "interiors.millwork", amount: 22000, confidence: 0.7, basis: "estimate" },
      { lineId: "interiors.flooring", amount: 10000, confidence: 0.6, basis: "guess" },
      { lineId: "interiors.paint", amount: 6000, confidence: 0.6, basis: "guess" },
      { lineId: "interiors.fixtures", amount: 4000, confidence: 0.5, basis: "guess" },
      { lineId: familyRoom, amount: 50000, confidence: 0.6, basis: "guess" },
    ],
  });

  // Linked documents.
  const rows = await loadProjectFiles(project);
  const fileId = (name: string) => {
    const row = rows.find((r) => r.name === name);
    if (!row) throw new Error(`${name} is not one of the project's files`);
    return row.fileId;
  };
  const link = (lineId: string, name: string) => post({ act: "link", lineId, fileId: fileId(name) });
  await link("site.demo", "trent-remediation-invoice.pdf");
  await link("site.demo", "kevin-air-testing-receipt.pdf");
  await link("design.outside", "structural-engineering-invoice.pdf");
  await link("systems.hvac", "hvac-estimate.pdf");
  await link("interiors.millwork", "cabinet-bid.pdf");
  await link("interiors.millwork", "cabinet-deposit-invoice.pdf");
  await link("permits.fees", "permit-receipt.pdf");
  // What has been paid, on the line it belongs to, by the route it took.
  const pay = (lineId: string, amount: number, date: string, route: string, note: string) => post({ act: "payment", lineId, amount, date, route, note });
  await pay("guide.fees", 35000, "2026-07-20", "nopal", "Design fee, in full");
  await post({ act: "close", lineId: "guide.fees" }, 200);
  await pay("beyond.land", 420000, "2026-04-22", "client", "Closing");
  await post({ act: "close", lineId: "beyond.land" }, 200);
  // Closed out under its cost: a saving ($12,000 guessed, $10,400 paid).
  await pay("permits.fees", 10400, "2026-08-04", "coordinated", "City permit");
  await post({ act: "close", lineId: "permits.fees" }, 200);
  await pay("design.outside", 9000, "2026-07-20", "coordinated", "Structural, paid to the engineer");
  // $41,000 at 95%: paid in full is past its yay! of $38,950.
  await pay("site.demo", 38500, "2026-07-14", "gc", "Trent's final invoice");
  await pay("site.demo", 2500, "2026-07-14", "coordinated", "Air testing, paid to Kevin");
  await pay("structure.foundation", 45000, "2026-09-02", "gc", "Footings and stem walls");
  await pay("interiors.flooring", 1840, "2026-09-20", "client", "Tile, bought at the yard");
  // $30,000 at 50%: over its cost, inside its oops.
  await pay("outside.landscape", 31000, "2026-10-12", "client", "Trees and irrigation, their own landscaper");
  // No cost on the line yet.
  await pay("site.prep", 900, "2026-10-20", "gc", "Survey stakes");

  // The HVAC estimate is read again and comes back with a different
  // total: its confirmation no longer names the reading, so the link
  // stays and reads unconfirmed (ADR-020).
  const hvac = DAYS.flatMap((d) => d.files.map((f) => ({ f, date: d.date }))).find((x) => x.f.name === "hvac-estimate.pdf")!;
  const daily = await ensureDailyLogsSyncFolder(project);
  const copyName = syncedAttachmentFileName(hvac.date, author._id, hvac.f.name);
  const copy = (await listFolderChildren(project.human_id, daily._id)).files.find((c) => c.name === copyName)!;
  const knowledge = await getOrCreateVaultFolder(project.human_id, KNOWLEDGE_FOLDER_NAME, daily._id);
  const sidecar = (await listFolderChildren(project.human_id, knowledge._id)).files.find((c) => c.name === filingFileName(copyName));
  if (!sidecar) throw new Error("The HVAC estimate has no reading to change");
  await updateFileRef(sidecar._id, {
    content: buildFilingContent({ sourceFileId: copy._id, hash: (await getFileRefById(copy._id))?.content_hash ?? "seeded", skillFingerprint: "budget-walk", describedFrom: "pdf", filing: filingFor(hvac.f, "73200.00") }),
  });
}

/** The gates only a running stack can hold (ADR-033), over HTTP as each
 * person, against the seeded walk. It writes one entry, on a line the
 * seed leaves empty, and takes that one row away again by its own note;
 * anything a person put on that line by hand stays.
 * Vitest holds the rest (`webapp/app/tests/graphlog/budget.test.ts`). */
async function checkWalk(project: VaultFolder, people: { guide: Human; crafter: Human; observer: Human; client: Human }): Promise<number> {
  const lines: string[] = [];
  let failures = 0;
  const check = (label: string, ok: boolean, note = "") => {
    if (!ok) failures++;
    lines.push(`${ok ? "ok  " : "FAIL"} ${label}${note ? ` (${note})` : ""}`);
  };
  const cookies = {
    guide: await cookieFor(people.guide),
    crafter: await cookieFor(people.crafter),
    observer: await cookieFor(people.observer),
    client: await cookieFor(people.client),
  };
  const post = async (who: keyof typeof cookies, body: Record<string, unknown>) => {
    const res = await fetch(`${APP}/api/budget`, { method: "POST", headers: { cookie: cookies[who], "content-type": "application/json" }, body: JSON.stringify({ projectFolderId: project._id, ...body }) });
    return { status: res.status, text: await res.text() };
  };
  const get = async (who: keyof typeof cookies, path: string) => {
    const res = await fetch(`${APP}${path}`, { headers: { cookie: cookies[who] }, redirect: "manual" });
    return { status: res.status, text: await res.text() };
  };
  const base = `/newspaper/${project._id}`;
  const rows = await loadProjectFiles(project);
  const id = (name: string) => rows.find((r) => r.name === name)!.fileId;

  // A document is on one line at most, and the database is what says so.
  const second = await post("guide", { act: "link", lineId: "systems.plumbing", fileId: id("trent-remediation-invoice.pdf") });
  check("a second link for a linked document is refused, naming the line it is on", second.status === 409 && second.text.includes("remediation"), `${second.status}`);
  // Past the route and past `linkDocument`'s look: the CREATE alone. (The database helper logs the refusal below as a failed query.)
  const direct = await createBudgetLink({ projectFolderId: project._id, fileId: id("trent-remediation-invoice.pdf"), lineId: "systems.plumbing", authorHumanId: people.guide._id, vendor: "x", kind: "invoice" });
  check("the same link written straight to the table is refused by the record's id", direct === false);
  check("and the document is still on its first line, once", (await listBudgetLinks(project._id)).filter((l) => l.file_id === id("trent-remediation-invoice.pdf")).map((l) => l.line_id).join() === "site.demo");

  // Only a confirmed cost links.
  const unconfirmed = await post("guide", { act: "link", lineId: "systems.plumbing", fileId: id("plumbing-bid.pdf") });
  check("an unconfirmed cost can't be linked", unconfirmed.status === 400 && unconfirmed.text.includes("Confirm that cost first"), `${unconfirmed.status}`);
  const notACost = await post("guide", { act: "link", lineId: "systems.plumbing", fileId: "no-such-file" });
  check("a file that isn't a cost of this project can't be linked", notACost.status === 400, `${notACost.status}`);

  // A linked document that went stale: still linked, unconfirmed, out of the support, closed to a client.
  const page = async (who: keyof typeof cookies) => {
    const res = await get(who, `${base}.data?tab=budget`);
    return res;
  };
  const guidePage = await page("guide");
  const clientPage = await page("client");
  check("the client's Budget tab loads", clientPage.status === 200 && clientPage.text.includes("systems.hvac"), `${clientPage.status}`);
  const hvacGate = await get("client", `${base}/budget-file/${id("hvac-estimate.pdf")}`);
  check("a linked document whose confirmation went stale can't be opened by a client", hvacGate.status === 404, `${hvacGate.status}`);
  check("nor by a guide through the sheet's gate", (await get("guide", `${base}/budget-file/${id("hvac-estimate.pdf")}`)).status === 404);
  check("its new amount is not sent to a client", !clientPage.text.includes("73200") && guidePage.text.includes("73200"));

  // What a client can and can't open.
  const opened = await get("client", `${base}/budget-file/${id("trent-remediation-invoice.pdf")}`);
  check("a client opens a linked, confirmed document", opened.status === 302, `${opened.status}`);
  for (const name of ["electrical-service-invoice.pdf", "lumber-receipt.pdf", "flooring-estimate.pdf"]) {
    check(`a client can't open ${name}, a cost file that isn't linked`, (await get("client", `${base}/budget-file/${id(name)}`)).status === 404);
  }
  const serve = rows.find((r) => r.name === "trent-remediation-invoice.pdf")!.serveId;
  check("the linked document's bytes stay closed to a client on the Vault's own routes", (await get("client", `/api/vault/view/${serve}`)).status >= 400);
  const costsAsClient = await get("client", `${base}.data?tab=costs`);
  check("a client asking for the cost files is refused", costsAsClient.status === 404, `${costsAsClient.status}`);
  check("the client's Budget page names no cost file", !clientPage.text.includes("lumber-receipt") && !clientPage.text.includes(".pdf"));
  check("a hidden line is not in a client's page, and is in a guide's", !clientPage.text.includes("site.utilities") && guidePage.text.includes("site.utilities"));
  // A line with documents can't be hidden out from under them; nor the last line of a group carrying a number.
  const hideLinked = await post("guide", { act: "hide", lineId: "site.demo" });
  check("a line with documents linked can't be hidden", hideLinked.status === 400 && hideLinked.text.includes("Unlink"), `${hideLinked.status}`);
  check("an observer and a crafter read the sheet", (await page("observer")).status === 200 && (await page("crafter")).status === 200);

  // The client's page data: no file rows, no filenames, no readings.
  for (const leak of [".pdf", "readFrom", "filing", "Home Depot", "Ocotillo", "Copper State", "Saguaro"]) {
    check(`the client's Budget page carries no "${leak}"`, !clientPage.text.includes(leak));
  }
  check("and it carries the linked documents' vendors", clientPage.text.includes("Trent Remediation") && clientPage.text.includes("City of Phoenix"));

  // Only guides write.
  for (const who of ["client", "crafter", "observer"] as const) {
    for (const act of ["start", "entry", "split", "mark", "hide", "unhide", "add-line", "payment", "void-payment", "close", "reopen", "link", "unlink"]) {
      const res = await post(who, { act, target: "systems.plumbing", lineId: "systems.plumbing", groupId: "contractor", amount: 1, confidence: 1, basis: "guess", name: "x", fileId: id("permit-receipt.pdf"), beyondBuild: true, route: "gc", paymentId: "none", lines: [] });
      check(`${who} can't ${act}`, res.status === 403, `${res.status}`);
    }
  }

  const totalAsSeeded = sheetSums((await loadBudget(project._id))!, { beyondBuild: true }).amount;
  const onGroup = await post("guide", { act: "entry", target: "contractor", amount: 81000, confidence: 0.8, basis: "guess" });
  check("an entry on a group carrying one number is refused", onGroup.status === 400 && onGroup.text.includes("Put a cost on one of its lines to replace it"), `${onGroup.status}`);
  const onSum = await post("guide", { act: "entry", target: "systems", amount: 1, confidence: 1, basis: "guess" });
  check("an entry on a group that is the sum of its lines is refused", onSum.status === 400 && onSum.text.includes("Put the cost on a line"), `${onSum.status}`);
  check("and neither moved the total", sheetSums((await loadBudget(project._id))!, { beyondBuild: true }).amount === totalAsSeeded);
  // A cost on a line of a group still carrying one number replaces the
  // group's number: the group is its lines from then. Taken back out
  // after (the split row and the entry), so Contractor still carries
  // its number for whoever walks the sheet by hand.
  const lone = await post("guide", { act: "entry", target: "contractor.fee", amount: 81000, confidence: 0.8, basis: "guess", note: "walk check" });
  const afterLone = (await loadBudget(project._id))!.groups.find((g) => g.id === "contractor")!;
  check("a cost on a line of a group carrying one number is taken", lone.status === 201, `${lone.status} ${lone.text}`);
  check("and the group is its lines from then, the old number kept as what it was before", !afterLone.carrying && afterLone.lines.find((l) => l.id === "contractor.fee")?.current?.amount === 81000 && afterLone.ownHistory[0]?.amount === 108000);
  await query(`DELETE budget_changes WHERE project_folder_id = $f AND ((kind = "split" AND target = "contractor") OR (target = "contractor.fee" AND note = "walk check"))`, { f: project._id });
  check("taken back out, Contractor carries its number again", (await loadBudget(project._id))!.groups.find((g) => g.id === "contractor")!.carrying && sheetSums((await loadBudget(project._id))!, { beyondBuild: true }).amount === totalAsSeeded);
  // Closing out: with the rest as one payment, or under its cost. Both
  // are taken back out after, so the seed's signals stand.
  const beforeClosing = new Date().toISOString();
  const noRoute = await post("guide", { act: "close", lineId: "systems.plumbing", payment: { amount: 35000, route: "" } });
  check("a close whose payment is refused leaves the line open", noRoute.status === 400 && !findLine((await loadBudget(project._id))!, "systems.plumbing")!.closedOut, `${noRoute.status}`);
  const paidUp = await post("guide", { act: "close", lineId: "systems.plumbing", payment: { amount: 35000, route: "gc" } });
  const plumbing = findLine((await loadBudget(project._id))!, "systems.plumbing")!;
  check("a close with the rest as one payment closes the line and counts the payment", paidUp.status === 201 && plumbing.closedOut && paymentsTotal(plumbing) === 35000, `${paidUp.status} ${paidUp.text}`);
  const cameUnder = await post("guide", { act: "close", lineId: "design.outside", under: true });
  const afterUnder = (await loadBudget(project._id))!;
  const outside = findLine(afterUnder, "design.outside")!;
  check("a close under the cost brings the cost down to what was paid, at 100%, and says how far under", cameUnder.status === 201 && outside.closedOut && outside.current?.amount === 9000 && outside.current?.confidence === 1 && lineUnder(outside) === 2000, `${cameUnder.status} ${cameUnder.text}`);
  check("and the total holds the saving", sheetSums(afterUnder, { beyondBuild: true }).amount === totalAsSeeded - 2000);
  check("a crafter can't close a line under its cost", (await post("crafter", { act: "close", lineId: "site.prep", under: true })).status === 403);
  await query(`DELETE budget_changes WHERE project_folder_id = $f AND created_at > $since AND target IN ["systems.plumbing", "design.outside"]`, { f: project._id, since: beforeClosing });
  const restored = (await loadBudget(project._id))!;
  check("taken back out, the sheet is as seeded", sheetSums(restored, { beyondBuild: true }).amount === totalAsSeeded && !findLine(restored, "systems.plumbing")!.closedOut && !findLine(restored, "design.outside")!.closedOut);
  // TPT worked out (ADR-036): a rate, the taxes line follows the lines
  // through the GC, and no cost is typed on it meanwhile. Taken back out after.
  const beforeTax = new Date().toISOString();
  check("a crafter can't give the project a TPT rate", (await post("crafter", { act: "tax-rate", rate: 5 })).status === 403);
  const rated = await post("guide", { act: "tax-rate", rate: 5 });
  const taxed = (await loadBudget(project._id))!;
  const tptOfLines = taxed.groups.flatMap((g) => g.lines).reduce((t, l) => t + l.tpt, 0);
  check("with a rate the taxes line is worked out, and is what the lines' TPT adds up to", rated.status === 200 && !!taxed.tax && taxed.tax.amount > 0 && findLine(taxed, "taxes.taxes")!.current?.workedOut === true && Math.round(tptOfLines * 100) === Math.round(taxed.tax.amount * 100), `${rated.status} ${rated.text}`);
  const typedTax = await post("guide", { act: "entry", target: "taxes.taxes", amount: 1, confidence: 1, basis: "guess" });
  check("no cost is typed on the taxes line", typedTax.status === 400 && typedTax.text.includes("worked out"), `${typedTax.status}`);
  const notGc = await post("guide", { act: "gc", lineId: "systems.hvac", gc: false });
  const afterGc = (await loadBudget(project._id))!;
  check("a line marked not through the GC drops out of the worked-out taxes", notGc.status === 200 && !findLine(afterGc, "systems.hvac")!.gc && findLine(afterGc, "systems.hvac")!.tpt < findLine(taxed, "systems.hvac")!.tpt && afterGc.tax!.amount < taxed.tax!.amount, `${notGc.status}`);
  await query(`DELETE budget_changes WHERE project_folder_id = $f AND created_at > $since AND kind IN ["tax-rate", "gc"]`, { f: project._id, since: beforeTax });
  const untaxed = (await loadBudget(project._id))!;
  check("taken back out, taxes are the typed cost and the total is as seeded", untaxed.tax === null && sheetSums(untaxed, { beyondBuild: true }).amount === totalAsSeeded);
  // Phases: read one at a time they come to the build, nothing twice and nothing left out.
  const byPhase = PHASES.map((p) => sheetSums(restored, { beyondBuild: false, phases: [p] }).amount);
  check("the phases come to the whole of the build", byPhase.reduce((a, b) => a + b, 0) === sheetSums(restored, { beyondBuild: false }).amount, byPhase.join(" + "));
  check("what is beyond the build is outside the phases", sheetSums(restored, { beyondBuild: true, phases: ["design"] }).amount - byPhase[1] === sheetSums(restored, { beyondBuild: true }).amount - sheetSums(restored, { beyondBuild: false }).amount);
  check("a second start is refused", (await post("guide", { act: "start" })).status === 409);
  check("a day that hasn't happened is refused", (await post("guide", { act: "entry", target: "systems.plumbing", amount: 1, confidence: 1, basis: "guess", date: "2099-01-01" })).status === 400);

  // A client sees a saved entry on their next load, with no further step. Put back after.
  const before = (await loadBudget(project._id))!.groups.find((g) => g.id === "outside")!.lines.find((l) => l.id === "outside.flatwork")!;
  const saved = await post("guide", { act: "entry", target: "outside.flatwork", amount: 18765, confidence: 0.55, basis: "guess", note: "walk check" });
  check("a guide saves an entry", saved.status === 201, `${saved.status}`);
  check("the client's next load shows it", (await page("client")).text.includes("18765"));
  check("the line had nothing before, so the walk's entry is the only one", before.history.length === 0);
  await query(`DELETE budget_changes WHERE project_folder_id = $f AND target = "outside.flatwork" AND note = "walk check"`, { f: project._id });

  // A payment: recorded on a line with its route, seen by the client, changing no total, taken back.
  const totalBefore = sheetSums((await loadBudget(project._id))!, { beyondBuild: true }).amount;
  check("the seeded payment reaches the client's page", (await page("client")).text.includes("1840"));
  const paid = await post("guide", { act: "payment", lineId: "outside.flatwork", amount: 4321, note: "walk payment", route: "gc" });
  check("a guide records a payment", paid.status === 201, `${paid.status}`);
  const withPay = (await loadBudget(project._id))!;
  const made = withPay.groups.flatMap((g) => g.lines).find((l) => l.id === "outside.flatwork")!.payments[0];
  check("it is on the line and the client's next load shows it", made?.amount === 4321 && (await page("client")).text.includes("4321"));
  check("it changes no total", sheetSums(withPay, { beyondBuild: true }).amount === totalBefore);
  check("nothing and a day that hasn't happened are refused", (await post("guide", { act: "payment", lineId: "outside.flatwork", amount: 0, route: "gc" })).status === 400 && (await post("guide", { act: "payment", lineId: "outside.flatwork", amount: 5, route: "gc", date: "2099-01-01" })).status === 400);
  check("a payment with no route, and a cost based on paid, are refused", (await post("guide", { act: "payment", lineId: "outside.flatwork", amount: 5 })).status === 400 && (await post("guide", { act: "entry", target: "outside.flatwork", amount: 5, confidence: 1, basis: "paid" })).status === 400);
  const voided = await post("guide", { act: "void-payment", paymentId: made?.id });
  check("a guide takes it back", voided.status === 200 && (await loadBudget(project._id))!.groups.flatMap((g) => g.lines).find((l) => l.id === "outside.flatwork")!.payments.length === 0, `${voided.status}`);
  check("a payment that isn't there can't be taken back", (await post("guide", { act: "void-payment", paymentId: "no-such" })).status === 404);
  await query(`DELETE budget_changes WHERE project_folder_id = $f AND ((kind = "payment" AND note = "walk payment") OR (kind = "void" AND target = $p))`, { f: project._id, p: made?.id ?? "" });

  // Signals: paid past what a line was expected to cost goes to whoever keeps the budget, in their pack, and to nobody else.
  const signalsOf = (text: string) => ["past-yay", "past-cost", "past-oops", "no-cost"].filter((level) => text.includes(`"${level}"`));
  check("a guide's page carries the seeded signals", ["past-yay", "past-cost", "no-cost"].every((l) => signalsOf(guidePage.text).includes(l)), signalsOf(guidePage.text).join(","));
  for (const who of ["client", "crafter", "observer"] as const) check(`a ${who}'s page carries no signal`, signalsOf((await page(who)).text).length === 0);
  const raised = budgetSignals((await loadBudget(project._id))!).map((x) => `${x.target} ${x.level}`);
  check("the seed raises three and no more: a closed-out line (Permits, Discovery and design, Land) raises none", raised.join(", ") === "site.demo past-yay, site.prep no-cost, outside.landscape past-cost", raised.join(", "));

  // The sheet as of an earlier day: that day's costs and payments, for whoever reads it; nobody writes from it.
  const may = await get("client", `${base}.data?tab=budget&asOf=2026-05-01`);
  // Told by a payment's own words: a dollar figure can be some other line's low or high.
  check("as of May the client is sent April's HVAC guess and none of the later costs or payments", may.status === 200 && may.text.includes("75000") && !may.text.includes("71500") && !may.text.includes("Footings and stem walls"), `${may.status}`);
  check("as of May a client is still not sent the line hidden since (Site utilities, hidden on the seed's day)", !may.text.includes("site.utilities") && (await get("guide", `${base}.data?tab=budget&asOf=2026-05-01`)).text.includes("site.utilities"));
  check("a day that hasn't happened is the sheet as it stands", (await get("client", `${base}.data?tab=budget&asOf=2099-01-01`)).text.includes("Footings and stem walls"));
  check("as it stands they are sent both", clientPage.text.includes("71500") && clientPage.text.includes("Footings and stem walls"));
  check("a day that isn't one is the sheet as it stands", (await get("client", `${base}.data?tab=budget&asOf=yesterday`)).text.includes("Footings and stem walls"));

  // A project with no budget shows none to anyone but guides.
  const bare = (await createVaultFolder({ human_id: project.human_id, name: "Budget walk, nothing started", parent_folder_id: project.parent_folder_id }))!;
  try {
    await writeProjectSharing(bare, [
      { human: people.guide._id, role: "Guide" },
      { human: people.crafter._id, role: "Crafter" },
      { human: people.client._id, role: "Client" },
    ]);
    const bareBase = `/newspaper/${bare._id}`;
    check("no budget started: a guide sees a way to start one", (await get("guide", `${bareBase}?tab=budget`)).status === 200);
    check("no budget started: a crafter has no Budget tab", (await get("crafter", `${bareBase}?tab=budget`)).status === 404);
    check("no budget started: a client has no Budget tab", (await get("client", `${bareBase}?tab=budget`)).status === 404);
    check("a client can't open this project's linked document through another project", (await get("client", `${bareBase}/budget-file/${id("trent-remediation-invoice.pdf")}`)).status === 404);
  } finally {
    await deleteVaultFolderCascade(bare._id);
  }

  console.log(lines.join("\n"));
  console.log(failures === 0 ? `\nAll ${lines.length} checks hold.` : `\n${failures} of ${lines.length} checks FAILED.`);
  return failures;
}

async function main() {
  const db = process.env.DATABASE_URL ?? "http://localhost:8080/rpc";
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(db) || !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(APP)) {
    console.error(`This seeds a local walk only; DATABASE_URL is ${db} and HOST is ${APP}. Nothing was done.`);
    process.exit(1);
  }
  const austin = (await getHumanById("admin_1")) as Human | undefined;
  if (!austin) {
    console.error("No local admin_1 to be the first Guide. Nothing was done.");
    process.exit(1);
  }
  const root = (await ensureVaultRootFolders(austin._id)).find((r) => r.vault_root_key === "projects")!;
  const existing = (await listFolderChildren(austin._id, root._id)).folders.find((f) => f.name === NAME);

  if (process.argv.includes("--remove")) {
    if (existing) await removeWalk(existing, austin);
    console.log("Removed the budget walk, with the Cards and files it left on Austin's days. The people stay.");
    process.exit(0);
  }
  if (process.argv.includes("--check")) {
    if (!existing) {
      console.error("There is no budget walk yet. Run this with no flag first.");
      process.exit(1);
    }
    const by = async (email: string) => (await getHumanByEmail(email))!;
    const failures = await checkWalk(existing, { guide: await by(PEOPLE[0].email), crafter: await by(PEOPLE[1].email), client: await by(PEOPLE[2].email), observer: await by(PEOPLE[4].email) });
    process.exit(failures === 0 ? 0 : 1);
  }
  if (existing) {
    console.log(`The budget walk is already there: ${APP}/newspaper/${existing._id}?tab=budget\nRun with --remove, then again, for a fresh one.`);
    process.exit(0);
  }

  const humans: Human[] = [];
  for (const person of PEOPLE) {
    humans.push((await getHumanByEmail(person.email)) ?? (await createHuman({ email: person.email, name: person.name, role: "Human" }))!);
  }
  const folder = (await createVaultFolder({ human_id: austin._id, name: NAME, parent_folder_id: root._id }))!;
  await writeProjectSharing(folder, [{ human: austin._id, role: "Guide" }, ...humans.map((h, i) => ({ human: h._id, role: PEOPLE[i].role }))]);

  try {
    await seedCosts(folder, austin, austin);
    await seedBudget(folder, austin, austin);
  } catch (err) {
    // A half walk would be taken for a whole one by the next run.
    await removeWalk(folder, austin);
    console.error("The seed stopped partway. What it had made is removed; run it again.");
    throw err;
  }

  console.log(`Budget walk ready: ${APP}/newspaper/${folder._id}?tab=budget
  The cost files: ${APP}/newspaper/${folder._id}?tab=costs

  Sign in as each in its own private window; the code is in Mailpit (http://localhost:8025).
    Guide, staff (you):  ${austin.email}
${PEOPLE.map((p) => `    ${`${p.role}:`.padEnd(20)} ${p.email}`).join("\n")}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
