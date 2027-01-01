import type { ActionFunctionArgs } from "react-router";
import { letterForWriter } from "../data/letterWriter.server";
import { sendLetter } from "robustness-core/data/letterSend.server";

/**
 * POST /api/letter/:fileId/send   { date, to? }
 *
 * The writer's click: the letter as it is now becomes its readers' copy
 * (`sendLetter`, the only writer of a letter's sent fields and of its
 * houses), its words go into the graph, the receiving house's flags go
 * up, and the PDF is remade if the link is on. Sending again replaces
 * the copy. Whoever may write the letter (`letterForWriter`: a guide for
 * any that isn't its writer's alone, anyone else for their own; `sendLetter` asks the same
 * again). `date` is the device's
 * day, clamped by `markDate`. `to` is the house the writer picked,
 * one of those they are offered (`letterAddressChoices`): needed when
 * the letter was never addressed (`houseAtSend`), and otherwise it moves
 * the letter there, one already sent included.
 */
export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const got = await letterForWriter(request, params.fileId);
  if (got instanceof Response) return got;
  const body = (await request.json().catch(() => ({}))) as { date?: unknown; to?: unknown };
  const result = await sendLetter(got.user, got.file, { date: typeof body.date === "string" ? body.date : undefined, toHouse: body.to });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  // `missed`: consequences of the send that did not finish (done again at
  // the next send); the page says so beside "Sent".
  return Response.json({ sentAt: result.sentAt, count: result.count, to: result.toHouse, missed: result.missed }, { status: 202 });
}
