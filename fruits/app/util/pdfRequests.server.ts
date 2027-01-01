import { createHash, randomBytes } from "node:crypto";
import { RecordId } from "surrealdb";
import { getDb } from "robustness-core/data/db.server";
import { newRecordId } from "robustness-core/data/generic.server";
import { getHumanById, type Human } from "robustness-core/data/humans.server";
import {
  organizationOf,
  mayEmail,
} from "robustness-core/data/organizations.server";
import { canActAsProjectOwner } from "robustness-core/data/projectSharing.server";
import {
  canViewFileRef,
  canWriteToFolderId,
  getFileRefById,
  getFolderById,
  createFileRef,
} from "robustness-core/data/vault.server";
import { isFileRefLocked } from "robustness-core/data/vault.types";
import {
  downloadFileBytes,
  uploadPrivateFileToS3,
  deleteFromS3,
} from "robustness-core/data/file.server";
import { consent, isPdf } from "./pdfSigning";
import { loadSignable, readInk, signPdf } from "./pdfSigning.server";
import { pdfMail, signingBase } from "./pdfRequestMail.server";
import {
  slotError,
  signingDate,
  validMailbox,
  maxRequestBytes,
  type Slot,
  type RequestStatus,
} from "./pdfRequests";

type Signer = Slot &
  RequestStatus["signers"][number] & {
    digest: string;
    image: string;
    dateText?: string;
    timeZone?: string;
  };
type Envelope = {
  key: string;
  revision: number;
  fileId: string;
  folderId: string;
  owner: string;
  senderId: string;
  sender: string;
  organizationId: string;
  name: string;
  sourceHash: string;
  createdAt: string;
  state: RequestStatus["state"];
  signers: Signer[];
  consent: string;
  copyId: string;
  outputHash: string;
  delivered: string[];
  lease: number;
};
const sha = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
const record = (key: string) => new RecordId("pdf_requests", key);
const snapshot = (r: Envelope) => `pdf-requests/${r.key}/source.pdf`;
const resultKey = (r: Envelope) => `pdf-requests/${r.key}/signed.pdf`;
const recipients = (r: Envelope) => [
  ...new Set([r.sender, ...r.signers.map((s) => s.email)]),
];
export function reject(status: number, error: string): never {
  throw Response.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
export async function bodyOf(request: Request, limit: number) {
  if (
    request.method !== "POST" ||
    request.headers.get("Content-Type") !== "application/json" ||
    !request.body
  )
    reject(400, "Expected a JSON request.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      reject(413, "Request too large.");
    }
    chunks.push(value);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (data && typeof data === "object") return data;
  } catch {}
  reject(400, "Invalid request.");
}
// Use the DB directly: guest signatures and token digests must stay out of perf traces.
async function rows(sql: string, params: Record<string, unknown>) {
  const db = await getDb();
  const [result] = await db.query<[Envelope[]]>(sql, params);
  if (!Array.isArray(result)) throw Error("Request database unavailable");
  return result;
}
async function read(key: string) {
  if (!/^[a-z0-9_-]{16,64}$/i.test(key)) reject(404, "Invalid signing link.");
  const [r] = await rows("SELECT * OMIT id FROM $target", {
    target: record(key),
  });
  if (!r) reject(404, "Signing request not found.");
  return r;
}
// A conditional whole-envelope update serializes submissions, cancellation and link rotation.
async function tryCommit(r: Envelope) {
  const previous = r.revision++;
  const changed = await rows(
    "UPDATE $target CONTENT $next WHERE revision = $previous RETURN AFTER",
    { target: record(r.key), next: r, previous },
  );
  return changed.length === 1;
}
async function commit(r: Envelope) {
  if (!(await tryCommit(r)))
    reject(409, "The request changed. Please try again.");
}
export async function writableSource(user: Human, fileId: string) {
  const f = await getFileRefById(fileId);
  if (!f || !f.s3_key || !isPdf(f) || !(await canViewFileRef(user._id, f)))
    reject(404, "PDF not found.");
  const folder = f.folder_id && (await getFolderById(f.folder_id));
  if (
    user.suspendedAt ||
    !folder ||
    isFileRefLocked(f) ||
    !(await canWriteToFolderId(folder._id, user.role)) ||
    !(await canActAsProjectOwner(user._id, folder.human_id, folder._id))
  )
    reject(403, "Cannot request signatures here.");
  return { file: f, folder, key: f.s3_key };
}
async function checkSender(r: Envelope) {
  const user = await getHumanById(r.senderId);
  if (!user || user.suspendedAt) reject(403, "Request unavailable.");
  const { folder } = await writableSource(user, r.fileId);
  if (folder._id !== r.folderId || folder.human_id !== r.owner)
    reject(409, "The document has moved. Contact the sender.");
}
function status(r: Envelope): RequestStatus {
  return {
    id: r.key,
    name: r.name,
    state: r.state,
    createdAt: r.createdAt,
    signers: r.signers.map(({ email, signedAt, expiresAt, failed }) => ({
      email,
      signedAt,
      expiresAt,
      failed,
    })),
    copyId: r.outputHash ? r.copyId : null,
    deliveryFailed:
      r.state === "completed" &&
      r.lease <= Date.now() &&
      recipients(r).some((to) => !r.delivered.includes(to)),
  };
}
export async function listRequests(senderId: string, fileId: string) {
  return (
    await rows(
      "SELECT * FROM pdf_requests WHERE senderId = $senderId AND fileId = $fileId ORDER BY createdAt DESC",
      { senderId, fileId },
    )
  ).map(status);
}
function rotate(key: string, s: Signer) {
  const token = key + "." + randomBytes(32).toString("base64url");
  s.digest = sha(token);
  s.expiresAt = new Date(Date.now() + 86400000).toISOString();
  s.failed = false;
  return token;
}
async function notify(r: Envelope, s: Signer, token: string) {
  try {
    await pdfMail(r, s.email, { token, expiresAt: s.expiresAt });
    return true;
  } catch {
    return false;
  }
}
export async function startRequest(
  user: Human,
  source: Awaited<ReturnType<typeof writableSource>>,
  body: { slots: Slot[]; folder: string; hash: string },
) {
  const { file, folder, key } = source;
  const { organizationId } = await organizationOf(user);
  const sender = user.email.trim().toLowerCase();
  if (!validMailbox(sender) || !mayEmail(organizationId, sender))
    reject(400, "A valid sender email is required.");
  signingBase();
  if ((file.size ?? 0) > maxRequestBytes)
    reject(413, "Use a PDF up to 10 MB for email signing.");
  const bytes = await downloadFileBytes(key);
  const sourceHash = sha(bytes);
  if (bytes.length > maxRequestBytes) reject(413, "Use a PDF up to 10 MB.");
  if (body.folder !== folder._id || sourceHash !== body.hash)
    reject(409, "The PDF changed. Reopen it before sending.");
  const pdf = await loadSignable(bytes).catch(() =>
    reject(422, "Use an unencrypted PDF without existing digital signatures."),
  );
  const issue = slotError(body.slots, pdf.getPageCount());
  if (issue) reject(400, issue);
  const signers: Signer[] = body.slots.map(
    ({ email, page, x, y, width, height, dateField }) => ({
      email: email.toLowerCase(),
      ...(dateField
        ? {
            dateField: {
              page: dateField.page,
              x: dateField.x,
              y: dateField.y,
              width: dateField.width,
              height: dateField.height,
            },
          }
        : {}),
      page,
      x,
      y,
      width,
      height,
      digest: "",
      expiresAt: "",
      signedAt: null,
      failed: false,
      image: "",
    }),
  );
  if (signers.some((s) => !mayEmail(organizationId, s.email)))
    reject(
      403,
      "Your organization cannot email one or more of these addresses.",
    );
  const r: Envelope = {
    key: randomBytes(16).toString("hex"),
    revision: 0,
    fileId: file._id,
    folderId: folder._id,
    owner: folder.human_id,
    senderId: user._id,
    sender,
    organizationId,
    name: file.name,
    createdAt: new Date().toISOString(),
    sourceHash,
    signers,
    state: "pending",
    consent,
    copyId: newRecordId(),
    outputHash: "",
    delivered: [],
    lease: 0,
  };
  const tokens = signers.map((s) => rotate(r.key, s));
  await uploadPrivateFileToS3(bytes, snapshot(r));
  await rows("CREATE $target CONTENT $data", {
    target: record(r.key),
    data: r,
  });
  const sent = await Promise.all(
    signers.map((s, i) => notify(r, s, tokens[i])),
  );
  if (sent.includes(false)) {
    sent.forEach((ok, i) => {
      signers[i].failed = !ok;
    });
    await commit(r);
  }
}
async function resend(r: Envelope, s: Signer) {
  if (r.state !== "pending" || s.signedAt)
    reject(409, "Already signed or closed.");
  const token = rotate(r.key, s);
  await commit(r);
  if (!(await notify(r, s, token))) {
    s.failed = true;
    await commit(r);
    reject(503, "Email failed. Ask the sender to resend from Vault.");
  }
}
export async function manageRequest(
  user: Human,
  fileId: string,
  body: { id: string; intent: string; email?: string },
) {
  const r = await read(body.id);
  if (r.senderId !== user._id || r.fileId !== fileId) reject(404, "Not found.");
  if (body.intent === "cancel" && r.state === "pending") {
    r.state = "cancelled";
    for (const s of r.signers) {
      s.digest = "";
      s.image = "";
    }
    await commit(r);
    await deleteFromS3(snapshot(r));
    return;
  }
  if (body.intent === "retry" && r.state === "completed") {
    await finish(r);
    return;
  }
  const signer = r.signers.find((s) => s.email === body.email);
  if (body.intent !== "resend" || !signer) reject(400, "Invalid action.");
  await checkSender(r);
  await resend(r, signer);
}
async function original(r: Envelope) {
  const bytes = await downloadFileBytes(snapshot(r));
  if (sha(bytes) !== r.sourceHash) reject(409, "Document unavailable.");
  return bytes;
}
// One finalizer at a time. A failed run can resume without re-sending accepted messages.
async function finish(r: Envelope) {
  if (r.lease > Date.now()) reject(409, "Delivery is already running.");
  r.lease = Date.now() + 300000;
  await commit(r);
  try {
    let bytes: Buffer;
    if (!r.outputHash) {
      await checkSender(r);
      bytes = await signPdf(
        await original(r),
        r.signers.map((s) => ({ ...s, kind: "Signature" })),
        true,
        r.signers.flatMap((s) =>
          s.dateField && s.dateText
            ? [{ box: s.dateField, text: s.dateText }]
            : [],
        ),
      );
      const key = resultKey(r);
      const url = await uploadPrivateFileToS3(bytes, key);
      const copy = await createFileRef({
        id: r.copyId,
        human_id: r.owner,
        folder_id: r.folderId,
        name: r.name.replace(/\.pdf$/i, "") + " - Signed.pdf",
        content_type: "application/pdf",
        size: bytes.length,
        content_hash: sha(bytes),
        s3_key: key,
        s3_url: url,
      });
      if (!copy) throw Error("Unable to file PDF");
      r.outputHash = sha(bytes);
      for (const s of r.signers) s.image = "";
      await commit(r);
    } else {
      bytes = await downloadFileBytes(resultKey(r));
      if (sha(bytes) !== r.outputHash) throw Error("Signed copy changed");
    }
    for (const to of recipients(r)) {
      if (r.delivered.includes(to)) continue;
      try {
        await pdfMail(r, to, { bytes });
      } catch {
        continue;
      }
      r.delivered.push(to);
      await commit(r);
    }
  } finally {
    r.lease = 0;
    await commit(r);
  }
}
export async function guest(request: Request) {
  const token = request.headers
    .get("Authorization")
    ?.match(/^Bearer ([a-f0-9]{32}\.[\w-]{43})$/)?.[1];
  if (!token) reject(404, "Open your private email link.");
  let r = await read(token.split(".")[0]);
  const digest = sha(token);
  const s = r.signers.find((s) => s.digest === digest);
  if (!s || s.signedAt || r.state !== "pending")
    reject(404, "This link was used, cancelled or replaced.");
  const expired = Date.parse(s.expiresAt) <= Date.now();
  const body = request.method === "POST" ? await bodyOf(request, 500000) : null;
  if (expired && body?.intent === "resend") {
    await checkSender(r);
    await resend(r, s);
    return { ok: true };
  }
  if (expired) reject(410, "This link has expired.");
  await checkSender(r);
  if (request.method === "GET") {
    if (new URL(request.url).searchParams.has("pdf"))
      return new Response(new Uint8Array(await original(r)), {
        headers: {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    const { email, x, y, width, height, page, expiresAt } = s;
    return {
      name: r.name,
      sender: r.sender,
      slot: { email, x, y, width, height, page, dateField: s.dateField },
      expiresAt,
    };
  }
  if (!body || body.consent !== consent)
    reject(400, "Signature and consent required.");
  try {
    readInk(body.image);
  } catch {
    reject(400, "Please enter a visible signature.");
  }
  // Two different signers can submit together. Rebase only this recipient's
  // signature, never a stale envelope or an already consumed invitation.
  for (let attempt = 0; ; attempt++) {
    const signer = r.signers.find((entry) => entry.digest === digest);
    if (!signer || signer.signedAt || r.state !== "pending")
      reject(409, "This invitation is no longer active.");
    if (Date.parse(signer.expiresAt) <= Date.now())
      reject(410, "This link has expired.");
    signer.image = body.image;
    signer.digest = "";
    const instant = new Date();
    signer.signedAt = instant.toISOString();
    if (signer.dateField) {
      if (
        typeof body.timeZone !== "string" ||
        !body.timeZone ||
        body.timeZone.length > 100
      )
        reject(400, "A time zone is required.");
      try {
        signer.dateText = signingDate(instant, body.timeZone);
      } catch {
        reject(400, "Invalid signing time zone.");
      }
      if (body.dateText !== signer.dateText)
        reject(
          409,
          "The signing date has changed. Check your clock and reopen your invitation.",
        );
      signer.timeZone = body.timeZone;
    }
    if (r.signers.every((entry) => entry.signedAt)) r.state = "completed";
    if (await tryCommit(r)) break;
    if (attempt >= 3) reject(409, "The request changed. Please try again.");
    r = await read(r.key);
  }
  if (r.state === "completed")
    await finish(r).catch(() =>
      console.error("PDF delivery needs retry", r.key),
    );
  return { ok: true, completed: r.state === "completed" };
}
