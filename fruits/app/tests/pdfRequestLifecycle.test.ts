import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import type { Human } from "robustness-core/data/humans.server";
import { consent } from "../util/pdfSigning";
import {
  guest,
  listRequests,
  manageRequest,
  startRequest,
  writableSource,
} from "../util/pdfRequests.server";

const test = vi.hoisted(() => ({
  mail: vi.fn(),
  copy: vi.fn(),
  storage: new Map<string, Buffer>(),
  query: vi.fn(),
}));
vi.mock("robustness-core/data/db.server", () => ({
  getDb: async () => ({ query: test.query }),
}));
vi.mock("robustness-core/data/generic.server", () => ({
  newRecordId: () => "copy",
}));
vi.mock("robustness-core/data/humans.server", () => ({
  getHumanById: () => user,
}));
vi.mock("robustness-core/data/organizations.server", () => ({
  organizationOf: () => ({ organizationId: "org" }),
  mayEmail: () => true,
}));
vi.mock("robustness-core/data/projectSharing.server", () => ({
  canActAsProjectOwner: () => true,
}));
vi.mock("robustness-core/data/vault.server", () => ({
  canViewFileRef: () => true,
  canWriteToFolderId: () => true,
  getFileRefById: () => ({
    _id: "file",
    folder_id: "folder",
    name: "Review.pdf",
    content_type: "application/pdf",
    s3_key: "source",
  }),
  getFolderById: () => ({ _id: "folder", human_id: "owner" }),
  createFileRef: test.copy,
}));
vi.mock("robustness-core/data/file.server", () => ({
  uploadPrivateFileToS3: (bytes: Buffer, key: string) => {
    test.storage.set(key, bytes);
    return key;
  },
  downloadFileBytes: (key: string) => test.storage.get(key),
  deleteFromS3: (key: string) => test.storage.delete(key),
}));
vi.mock("../util/pdfRequestMail.server", () => ({
  pdfMail: test.mail,
  signingBase: () => "https://example.com",
}));
const user = {
  _id: "sender",
  role: "Human",
  email: "sender@example.com",
} as Human;
const slots = ["a@example.com", "b@example.com"].map((email, i) => ({
  email,
  x: 0.2,
  y: 0.2 + i * 0.2,
  width: 0.3,
  height: 0.1,
  page: 1,
}));
let links: string[];
let image: string;
function call(token: string, body?: object) {
  return guest(
    new Request("https://example.com/api/pdf-sign", {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
}
async function status() {
  return (await listRequests("sender", "file"))[0];
}
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.clearAllMocks();
  test.storage.clear();
  test.copy.mockResolvedValue({ _id: "copy" });
  test.mail.mockResolvedValue(undefined);
  // In-memory equivalent of this table's conditional revision update.
  let current: { revision: number };
  test.query.mockImplementation(
    (
      sql: string,
      params: { previous: number; next: typeof current; data: typeof current },
    ) => {
      if (sql.startsWith("CREATE")) current = structuredClone(params.data);
      if (sql.startsWith("UPDATE")) {
        if (current.revision !== params.previous) return [[]];
        current = structuredClone(params.next);
      }
      return [[structuredClone(current)]];
    },
  );
  const doc = await PDFDocument.create();
  doc.addPage();
  const original = Buffer.from(await doc.save());
  test.storage.set("source", original);
  image = "40:10:" + Buffer.alloc(400, 255).toString("base64");
  await startRequest(user, await writableSource(user, "file"), {
    slots,
    folder: "folder",
    hash: createHash("sha256").update(original).digest("hex"),
  });
  links = test.mail.mock.calls.map((args) => args[2].token);
  test.mail.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("guest signature lifecycle", () => {
  it("limits each link to one field, enforces consent and closes cancelled requests", async () => {
    const invitation = await call(links[0]);
    expect(invitation).toMatchObject({ slot: slots[0] });
    expect(JSON.stringify(invitation)).not.toContain(slots[1].email);
    await expect(call(links[0], { image })).rejects.toMatchObject({
      status: 400,
    });
    await manageRequest(user, "file", {
      intent: "cancel",
      id: (await status()).id,
    });
    await expect(call(links[0], { image, consent })).rejects.toMatchObject({
      status: 404,
    });
    expect(test.copy).not.toHaveBeenCalled();
  });
  it("prints only the assigned signer’s local date, even when another signer finishes tomorrow", async () => {
    vi.setSystemTime(new Date("2026-12-31T01:00:00Z"));
    const dateField = { page: 1, x: 0.6, y: 0.2, width: 0.2, height: 0.04 };
    await startRequest(user, await writableSource(user, "file"), {
      slots: [{ ...slots[0], dateField }, slots[1]],
      folder: "folder",
      hash: createHash("sha256")
        .update(test.storage.get("source")!)
        .digest("hex"),
    });
    const [first, second] = test.mail.mock.calls.map((args) => args[2].token);
    test.mail.mockClear();
    expect(await call(first)).toMatchObject({ slot: { dateField } });
    expect(await call(second)).not.toHaveProperty("slot.dateField.x");
    const submission = {
      image,
      consent,
      timeZone: "America/Phoenix",
      dateText: "12/30/2026",
    };
    await expect(
      call(first, { ...submission, dateText: "01/01/2000" }),
    ).rejects.toMatchObject({ status: 409 });
    await call(first, submission);
    vi.setSystemTime(new Date("2026-12-31T17:00:00Z"));
    await call(second, { image, consent, dateText: "12/31/2026" });
    const pdf = await PDFDocument.load(test.mail.mock.calls[0][2].bytes);
    const streams = pdf.getPage(0).node.Contents()!;
    if (!("asArray" in streams))
      throw Error("Expected an array of page streams");
    const content = streams
      .asArray()
      .map((_, i) =>
        Buffer.from(
          decodePDFRawStream(streams.lookup(i, PDFRawStream)).decode(),
        ).toString(),
      )
      .join("");
    const dates = Array.from(content.matchAll(/<([0-9a-f]+)> Tj/gi), (m) =>
      Buffer.from(m[1], "hex").toString(),
    );
    expect(dates).toEqual(["12/30/2026"]);
  });
  it("expires after 24 hours and rotates only the original mailbox", async () => {
    vi.setSystemTime(Date.now() + 86400001);
    await expect(call(links[0])).rejects.toMatchObject({ status: 410 });
    await expect(call(links[0], { image, consent })).rejects.toMatchObject({
      status: 410,
    });
    await call(links[0], { intent: "resend", email: "other@example.com" });
    expect(test.mail.mock.calls[0][1]).toBe(slots[0].email);
    await expect(call(links[0])).rejects.toMatchObject({ status: 404 });
    expect(await call(test.mail.mock.calls[0][2].token)).toMatchObject({
      slot: slots[0],
    });
  });
  it("combines concurrent signatures once against the original snapshot and retries only missing deliveries", async () => {
    test.storage.set("source", Buffer.from("replacement"));
    test.mail.mockRejectedValueOnce(new Error("offline"));
    await Promise.all(
      links.map((token) => call(token, { image, consent, slot: slots[1] })),
    );
    expect(test.copy).toHaveBeenCalledTimes(1);
    expect(test.copy.mock.calls[0][0]).toMatchObject({
      human_id: "owner",
      folder_id: "folder",
    });
    expect(test.mail).toHaveBeenCalledTimes(3);
    const state = await status();
    expect(state).toMatchObject({ state: "completed", deliveryFailed: true });
    await expect(call(links[0])).rejects.toMatchObject({ status: 404 });
    await manageRequest(user, "file", { intent: "retry", id: state.id });
    expect(test.mail).toHaveBeenCalledTimes(4);
    expect(test.mail.mock.calls[3][1]).toBe(user.email);
    expect((await status()).deliveryFailed).toBe(false);
  });
});
