import { createHash, randomUUID } from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  downloadFileBytes,
  uploadPrivateFileToS3,
} from "robustness-core/data/file.server";
import { canActAsProjectOwner } from "robustness-core/data/projectSharing.server";
import {
  canViewFileRef,
  canWriteToFolderId,
  createFileRef,
  getFileRefById,
  getFolderById,
} from "robustness-core/data/vault.server";
import { isFileRefLocked } from "robustness-core/data/vault.types";
import { getUser } from "../modules/auth/auth.server";
import { consent, isPdf } from "../util/pdfSigning";
import { signPdf } from "../util/pdfSigning.server";

const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const maxBytes = 25 * 1024 * 1024;
function fail(status: number, message: string): never {
  throw Response.json({ error: message }, { status });
}

async function source(request: Request, id?: string) {
  const user = await getUser(request);
  if (!user) fail(401, "Please sign in again.");
  const file = id && (await getFileRefById(id));
  if (
    !file ||
    !file.s3_key ||
    !isPdf(file) ||
    !(await canViewFileRef(user._id, file))
  )
    fail(404, "PDF not found.");
  if ((file.size ?? 0) > maxBytes)
    fail(413, "PDF preview and signing are limited to 25 MB.");
  return { user, file, key: file.s3_key };
}

// Same-origin bytes for PDF.js without requiring CORS on the private bucket.
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { key } = await source(request, params.fileId);
  const bytes = await downloadFileBytes(key);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "X-Source-Hash": hash(bytes),
    },
  });
}

export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method !== "POST") fail(405, "Use POST.");
  const { user, file, key } = await source(request, params.fileId);
  const folder = file.folder_id && (await getFolderById(file.folder_id));
  if (
    !folder ||
    isFileRefLocked(file) ||
    !(await canWriteToFolderId(folder._id, user.role)) ||
    !(await canActAsProjectOwner(user._id, folder.human_id, folder._id))
  )
    fail(403, "Cannot sign in this folder.");
  if (request.headers.get("Content-Type") !== "application/json")
    fail(415, "Expected JSON.");
  if (Number(request.headers.get("Content-Length")) > 4000000)
    fail(413, "Too many fields.");
  const body = await request.json().catch(() => null);
  if (body?.consent !== consent)
    fail(400, "Electronic signing consent required.");
  const bytes = await downloadFileBytes(key);
  const sourceHash = hash(bytes);
  if (body.hash !== sourceHash || body.folder !== folder._id)
    fail(409, "The original changed. Reopen it before signing.");
  const signed = await signPdf(bytes, body.marks).catch(() =>
    fail(
      422,
      "Cannot sign this PDF. Check the fields and use an unencrypted PDF without existing digital signatures.",
    ),
  );
  const signedHash = hash(signed);
  const s3Key = `vault/${folder.human_id}/${randomUUID()}.pdf`;
  const url = await uploadPrivateFileToS3(signed, s3Key);
  const copy = await createFileRef({
    human_id: folder.human_id,
    folder_id: folder._id,
    name: file.name.replace(/\.pdf$/i, "") + " - Signed.pdf",
    content_type: "application/pdf",
    content_hash: signedHash,
    size: signed.length,
    s3_url: url,
    s3_key: s3Key,
    pdf_signing: {
      signer_id: user._id,
      signed_at: new Date().toISOString(),
      consent,
      source_id: file._id,
      source_hash: sourceHash,
      signed_hash: signedHash,
    },
  });
  if (!copy) fail(500, "Could not save the signed copy.");
  return Response.json({ id: copy._id }, { status: 201 });
}
