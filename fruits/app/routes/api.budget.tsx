import type { ActionFunctionArgs } from "react-router";
import { getUserFromRequest } from "../modules/auth/auth.server";
import { getFolderById } from "robustness-core/data/vault.server";
import { getProjectRole, isProjectFolder } from "robustness-core/data/projectSharing.server";
import { addLine, addPayment, closeOutLine, hideLine, loadBudget, markBeyondBuild, markThroughGc, saveEntry, setTaxRate, splitGroup, startBudget, voidPayment, type BudgetResult } from "robustness-core/data/budget.server";
import { linkDocument, listBudgetLinks, unlinkDocument } from "robustness-core/data/budgetLinks.server";
import { findLine, refuseLink, type SplitLineInput } from "robustness-core/data/budgetSheet";
import { loadProjectFiles } from "robustness-core/data/fileFolders.server";
import { markDate } from "robustness-core/data/graphLogMarks.server";

const ACTS = ["start", "entry", "split", "mark", "hide", "unhide", "add-line", "payment", "void-payment", "close", "reopen", "link", "unlink", "tax-rate", "gc"] as const;
type Act = (typeof ACTS)[number];

/**
 * POST /api/budget — everything a guide does to the Budget sheet
 * (`budget.server.ts`, `budgetLinks.server.ts`; ADR-033). Every act
 * carries `projectFolderId`. The screen also sends `today`, the writer's
 * own day (within a day of the server's, as a mark's is); without it the
 * server's day stands:
 *
 *   start                                         the budget exists, on the standard list
 *   entry    target, amount, confidence, basis,   a number on a line (never on a group
 *            note?, date?                         of lines: that is what they come to)
 *   split    groupId, lines[], date?              a group's number spread across its lines, at once
 *   payment  lineId, amount, route, date?, note?  a payment on a line, and the route it took
 *   void-payment  paymentId                       takes one back
 *   close / reopen  lineId, payment?, under?      a line closed out, or open again; a close can carry
 *                                                 one payment (amount, route, date?, note?), written with it,
 *                                                 or `under: true`: the cost comes down to what was paid
 *   mark     lineId, beyondBuild                 beyond the build, or not
 *   tax-rate rate                                 the project's TPT rate in percent; 0 takes it away
 *   gc       lineId, gc                           a line is paid through the GC (TPT is worked out on it), or not
 *   hide / unhide   lineId                        a line off this project's sheet, or back
 *   add-line groupId, name                        a line only this project has
 *   link     lineId, fileId                       a confirmed cost file on a line; 409 when it is on one already
 *   unlink   fileId
 *
 * Only the `budget` feature writes (Guides; admins through their group,
 * ADR-024): 404 for anyone not on the project, so ids can't be probed,
 * 403 for a member without it. Reading is the page's (`budgetSheet`).
 * Nothing here sets a number a person did not send.
 */
export async function action(args: ActionFunctionArgs) {
  try {
    return await act(args);
  } catch (err) {
    // A read of the sheet or its links failed (they throw rather than
    // read as empty). Nothing was written on the strength of it.
    console.error("api.budget:", err);
    return Response.json({ error: "The budget didn't load just now, so nothing was saved. Try again in a moment." }, { status: 503 });
  }
}

async function act({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.projectFolderId !== "string" || !ACTS.includes(body.act as Act)) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  const what = body.act as Act;

  const folder = await getFolderById(body.projectFolderId);
  if (!folder || !(await isProjectFolder(folder))) return Response.json({ error: "Not found" }, { status: 404 });
  const role = await getProjectRole(folder, user._id);
  if (!role) return Response.json({ error: "Not found" }, { status: 404 });
  if (!role.features.includes("budget")) {
    return Response.json({ error: "The guides keep the budget. You can read it." }, { status: 403 });
  }

  const who = { projectFolderId: folder._id, authorHumanId: user._id, today: markDate(typeof body.today === "string" ? body.today : undefined) };
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const day = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const reply = (result: BudgetResult, created = false) =>
    result.ok ? Response.json({ ok: true }, { status: created ? 201 : 200 }) : Response.json({ error: result.error }, { status: result.status });

  if (what === "start") return reply(await startBudget(who), true);
  if (what === "entry") {
    return reply(
      await saveEntry({ ...who, target: str(body.target), amount: body.amount as number, confidence: body.confidence as number, basis: body.basis as never, note: typeof body.note === "string" ? body.note : undefined, date: day(body.date) }),
      true,
    );
  }
  if (what === "split") {
    const lines = Array.isArray(body.lines) ? (body.lines as SplitLineInput[]).filter((l) => l && typeof l === "object") : [];
    return reply(await splitGroup({ ...who, groupId: str(body.groupId), lines, date: day(body.date) }), true);
  }
  if (what === "mark") return reply(await markBeyondBuild({ ...who, lineId: str(body.lineId), beyondBuild: body.beyondBuild === true }));
  if (what === "tax-rate") return reply(await setTaxRate({ ...who, rate: body.rate as number }));
  if (what === "gc") return reply(await markThroughGc({ ...who, lineId: str(body.lineId), gc: body.gc === true }));
  if (what === "hide" || what === "unhide") {
    const lineId = str(body.lineId);
    const linkedCount = what === "hide" ? (await listBudgetLinks(folder._id)).filter((l) => l.line_id === lineId).length : 0;
    return reply(await hideLine({ ...who, lineId, hidden: what === "hide", linkedCount }));
  }
  if (what === "payment") {
    return reply(await addPayment({ ...who, lineId: str(body.lineId), amount: body.amount as number, date: day(body.date), note: typeof body.note === "string" ? body.note : undefined, route: str(body.route) }), true);
  }
  if (what === "close" || what === "reopen") {
    const p = body.payment && typeof body.payment === "object" ? (body.payment as Record<string, unknown>) : null;
    const payment = p ? { amount: p.amount as number, date: day(p.date), note: typeof p.note === "string" ? p.note : undefined, route: str(p.route) } : undefined;
    const under = body.under === true;
    return reply(await closeOutLine({ ...who, lineId: str(body.lineId), closedOut: what === "close", payment, under }), !!payment || under);
  }
  if (what === "void-payment") return reply(await voidPayment({ ...who, paymentId: str(body.paymentId) }));
  if (what === "add-line") return reply(await addLine({ ...who, groupId: str(body.groupId), name: str(body.name) }), true);

  // Links. The sheet has to exist, and the line to be on it.
  const sheet = await loadBudget(folder._id);
  if (!sheet) return Response.json({ error: "This project has no budget yet." }, { status: 404 });
  const fileId = str(body.fileId);
  if (what === "unlink") {
    return (await unlinkDocument(folder._id, fileId)) ? Response.json({ ok: true }) : Response.json({ error: "That document isn't linked to a line." }, { status: 404 });
  }
  const line = findLine(sheet, str(body.lineId));
  if (!line || line.hidden) return Response.json({ error: "That line isn't on this budget." }, { status: 404 });
  // Only a confirmed cost links (ADR-020), judged on the reading as it
  // stands now, from the same rows the Costs tab shows.
  // Only a `project-n02` has cost files: the same rule the sheet is read
  // by (`budgetPage.server.ts`), so a link that no page would show can't
  // be made on any other kind of project.
  const row = folder.folder_type === "project-n02" ? (await loadProjectFiles(folder)).find((r) => r.fileId === fileId) : undefined;
  const refused = refuseLink(row);
  if (refused) return Response.json({ error: refused }, { status: 400 });
  const linked = await linkDocument({ projectFolderId: folder._id, fileId, lineId: line.id, authorHumanId: user._id, vendor: row?.cost?.vendor ?? "", kind: row?.kind ?? "" });
  if (linked.ok) return Response.json({ ok: true }, { status: 201 });
  if (linked.reason === "taken") {
    const on = findLine(sheet, linked.lineId);
    return Response.json({ error: `That document is already on ${on?.name ?? "another line"}. A document counts on one line.`, lineId: linked.lineId }, { status: 409 });
  }
  return Response.json({ error: "That didn't link. Try again." }, { status: 500 });
}
