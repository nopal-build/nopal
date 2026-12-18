import crypto from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import { getUserFromRequest } from "../modules/auth/auth.server";
import { createFileRef, updateFileRef } from "robustness-core/data/vault.server";
import { merge } from "robustness-core/data/generic.server";
import { organizationOf } from "robustness-core/data/organizations.server";
import { ensureOrgLettersFolder, letterPlace, orgAddressBook } from "robustness-core/data/letterHouses.server";
import { HOUSE_NOT_CHOSEN } from "robustness-core/data/letterHouses";
import { letterFileName, newLetterContent } from "robustness-core/data/letters.server";
import { requestOrgBrief } from "robustness-core/data/orgBrief.server";

/**
 * POST /api/org/letters   { name, to, from?, purpose?, brief? }
 *
 * Starts a letter that lives with the viewer's own Organization
 * (2026-12-14: letters go "to and from any house to any house"; "own org"
 * for now): one markdown file in the Organization's Letters folder
 * (`ensureOrgLettersFolder`), made on its first letter.
 *
 * Who: one of the Organization's Guides (`orgAddressBook` is empty for
 * anyone else). Where it goes (`to`) and where it comes from (`from`, the
 * whole org when not given) are picked on the Org page's New letter form,
 * and only from what that form was offered: the whole org, a team, or a
 * side of one of its projects; from the whole org or a team the writer is
 * on. Both are kept on the draft, and the letter is its starter's from
 * this moment (`from_human_id`): nobody else writes it.
 *
 * `purpose` is optional: it's what the Brief step's box says the letter
 * is for, and the brief is written from it (or from the title alone).
 * `brief=write` asks the worker for the brief as the letter opens
 * (`requestOrgBrief`); a queue that refuses leaves a letter with no brief
 * and the desk's own button, never a lost letter.
 */
export async function action({ request }: ActionFunctionArgs) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });

  const { organizationId } = await organizationOf(user);
  const book = await orgAddressBook(organizationId, user._id);
  if (book.to.length === 0) return Response.json({ error: LETTER_ORG_REFUSED }, { status: 403 });

  const form = await request.formData();
  const field = (name: string) => (typeof form.get(name) === "string" ? String(form.get(name)).trim() : "");
  const name = field("name");
  if (!name) return Response.json({ error: "Give the letter a title first." }, { status: 400 });
  const to = field("to");
  if (!book.to.some((c) => c.key === to)) return Response.json({ error: HOUSE_NOT_CHOSEN }, { status: 400 });
  const from = field("from") || book.from[0]?.key;
  if (!from || !book.from.some((c) => c.key === from)) return Response.json({ error: "Pick who this letter is from." }, { status: 400 });
  const purpose = field("purpose");

  const folder = await ensureOrgLettersFolder(organizationId, user._id);
  const content = newLetterContent(name);
  const fileRef = await createFileRef({
    human_id: folder.human_id,
    name: letterFileName(name),
    content,
    content_type: "text/markdown",
    content_hash: crypto.createHash("sha256").update(content, "utf8").digest("hex"),
    size: Buffer.byteLength(content, "utf8"),
    folder_id: folder._id,
  });
  if (!fileRef) return Response.json({ error: "The letter didn't save. Try again." }, { status: 500 });
  // `merge`: the address and the writer are not fields a save may set.
  await merge("file_refs", fileRef._id, { to_house: to, from_house: from, from_human_id: user._id });
  if (purpose) await updateFileRef(fileRef._id, { purpose });

  let briefJobId: string | null = null;
  if (field("brief") === "write") {
    try {
      const place = await letterPlace(fileRef);
      if (place?.kind === "org") {
        const asked = await requestOrgBrief(place, { ...fileRef, purpose, to_house: to, from_house: from, from_human_id: user._id }, user._id);
        if (asked.ok) briefJobId = asked.jobId;
      }
    } catch (err) {
      console.error("Organization brief enqueue error:", err);
    }
  }
  return Response.json({ fileId: fileRef._id, briefJobId }, { status: 201 });
}

// Words a person reads (Nopal's voice).
const LETTER_ORG_REFUSED = "Only a Guide of this Organization can write its letters.";
