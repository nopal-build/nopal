import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import Surreal from "surrealdb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { action as saveBrief, loader as previewFile } from "../routes/api.onboarding";
import { getBooking } from "robustness-core/data/bookings.server";
import { type Human } from "robustness-core/data/humans.server";
import { addCamp, applyProjectN03Shape, loadProjectN03 } from "robustness-core/data/projectN03.server";
import { getProjectRole } from "robustness-core/data/projectSharing.server";
import {
  clientOnboarding,
  guideOnboarding,
  onboardingFileUrl,
  readOnboarding,
  startOnboarding,
  submitOnboarding,
} from "../data/projectOnboarding.server";

const db = new Surreal();
const client = { _id: "pat", unverifiedSince: "2026-12-01" } as Human;
vi.mock("../modules/auth/auth.server", () => ({ getUser: async () => client }));

async function post(form: FormData, origin = "https://example.org") {
  const request = new Request("https://example.org/api/onboarding?meeting=one", {
    method: "POST", headers: { origin }, body: form,
  });
  request.headers.set("content-length", String((await request.clone().arrayBuffer()).byteLength));
  return saveBrief({ request } as Parameters<typeof saveBrief>[0]);
}

const binary = process.env.ONBOARDING_TEST_SURREAL;
vi.mock("robustness-core/data/db.server", () => ({ getDb: async () => db, invalidateDb: vi.fn() }));
vi.mock("robustness-core/data/organizations.server", async (original) => ({
  ...(await original<typeof import("robustness-core/data/organizations.server")>()),
  organizationOf: async () => ({ organizationId: "org" }),
  getOrganization: async () => ({ _id: "org", schedulers: [{ id: "intro", visibility: "public", projectOnboarding: "project-n03" }] }),
  getOrganizationRole: async (id: string) => (id === "guide" ? "Guide" : null),
}));
vi.mock("robustness-core/data/humans.server", async (original) => ({
  ...(await original<typeof import("robustness-core/data/humans.server")>()),
  getHumanById: async (id: string) => ({ _id: id, name: "Pat Green", email: "pat@example.org", role: "user" }),
}));
vi.mock("robustness-core/data/vault.server", async (original) => ({
  ...(await original<typeof import("robustness-core/data/vault.server")>()),
  ensureVaultRootFolders: async () => [{ _id: "projects", vault_root_key: "projects" }],
}));
vi.mock("robustness-core/data/mediaQueue.server", () => ({ enqueueRenditionsJob: vi.fn(async () => "job") }));
vi.mock("robustness-core/data/file.server", async (original) => ({
  ...(await original<typeof import("robustness-core/data/file.server")>()),
  objectExists: async () => true,
  uploadPrivateFileToS3: async () => "private",
  getPresignedViewUrl: async (_key: string, _expires: number, type: string) => `https://media.example/${type}`,
  getPresignedDownloadUrl: async () => "download",
}));

// Opt in with a local binary. Never connect to the app's database or bucket.
describe.skipIf(!binary)("project onboarding on disposable SurrealDB", () => {
  let child: ReturnType<typeof spawn>;
  beforeAll(async () => {
    const password = randomBytes(24).toString("hex");
    const address = "127.0.0.1:43829";
    child = spawn(binary!, ["start", "--bind", address, "--user", "test", "--pass", password, "memory"], {
      stdio: "ignore",
      timeout: 30000,
    });
    for (let i = 0; i < 50; i++) {
      if (
        await fetch(`http://${address}/health`).then(
          (r) => r.ok,
          () => false,
        )
      )
        break;
      await wait(80);
    }
    await db.connect(`http://${address}/rpc`, { versionCheck: false });
    await db.signin({ username: "test", password });
    await db.query("DEFINE NAMESPACE test; USE NS test; DEFINE DATABASE intake;");
    await db.use({ namespace: "test", database: "intake" });
    await db.query(`DEFINE TABLE vault_folders SCHEMALESS; DEFINE TABLE file_refs SCHEMALESS; DEFINE TABLE bookings SCHEMALESS;
      CREATE vault_folders:projects SET human_id = 'guide', vault_root_key = 'projects', parent_folder_id = NULL;
      CREATE bookings:one SET booked_by_id = 'pat', guide_id = 'guide', organization_id = 'org', scheduler_id = 'intro',
        kind = 'public', minutes = 30, status = 'scheduled', starts_at = '2099-01-01T00:00:00.000Z', ends_at = '2099-01-01T00:30:00.000Z', project_id = NULL;`);
  });
  afterAll(async () => {
    await db.close();
    child.kill();
  });

  it("creates one Guide-owned project with no camps and keeps intake separate from project access", async () => {
    const other = { ...client, _id: "else" };
    expect(await startOnboarding(other, "one", "Another")).toBeTruthy();
    expect(await startOnboarding(client, "one", "../bad")).toBeTruthy();
    expect(await startOnboarding(client, "one", " Test project ")).toBeNull();
    expect(await startOnboarding(client, "one", "Duplicate")).toBeTruthy();
    const context = (await clientOnboarding(client, "one"))!;
    expect(context.project).toMatchObject({
      _id: (await getBooking("one"))?.project_id,
      human_id: "guide",
      name: "Test project",
      folder_type: "project-n03",
    });
    expect((await getProjectRole(context.project, "guide"))?.guiding).toBe(true);
    expect(await getProjectRole(context.project, client._id)).toBeNull();
    await applyProjectN03Shape(context.project);
    expect((await loadProjectN03(context.project)).project.camps).toEqual([]);
    expect(await clientOnboarding(other, "one")).toBeNull();
    expect(await readOnboarding(context.project, other._id)).toBeNull();
    const form = new FormData();
    form.set("intent", "describe");
    form.set("description", "Here is our brief.");
    expect(await submitOnboarding(context, form)).toBeNull();
    form.set("intent", "upload");
    form.set("file", new File(["fixture"], "example.pdf"));
    expect((await post(form, "https://other.example")).status).toBe(403);
    const uploaded = await (await post(form)).json();
    expect((await post(form)).status).toBe(400); // Duplicate name.

    expect(uploaded).toMatchObject({ fileId: expect.any(String), contentType: "application/octet-stream" });
    expect((await addCamp(context.project, "Discovery")).ok).toBe(true);
    const { project, content } = await loadProjectN03(context.project);
    expect(project.camps.map((c) => c.title)).toEqual(["Discovery"]);
    expect([...content.values()]).not.toContain("Here is our brief.");
    const intake = (await readOnboarding(context.project))!;
    expect(intake).toMatchObject({ description: "Here is our brief.", uploads: [{ name: "example.pdf" }] });
    expect(uploaded).toMatchObject({ fileId: intake.uploads[0].id });
    expect(await onboardingFileUrl({ ...context, intake }, intake.uploads[0].id, "download")).toBe("download");
    expect(await onboardingFileUrl({ ...context, intake }, "unrelated", "download")).toBeNull();
    const preview = (file: string) => previewFile({
      request: new Request(`https://example.org/api/onboarding?meeting=one&file=${file}`),
    } as Parameters<typeof previewFile>[0]);
    expect((await preview(uploaded.fileId)).status).toBe(404);
    expect((await preview("unrelated")).status).toBe(404);
    form.set("file", new File(["fixture"], "outside.JPG"));
    const photo = await (await post(form)).json();
    expect(photo.contentType).toBe("image/jpeg");
    expect((await preview(photo.fileId)).headers.get("Location")).toBe("https://media.example/image/jpeg");
    const thumb = await preview(photo.fileId + "&thumb=1");
    expect(thumb.headers.get("Location")).toBe("https://media.example/image/webp");
    form.set("file", new File(["fixture"], "walk.mp4"));
    const video = await (await post(form)).json();
    expect((await preview(video.fileId)).headers.get("Location")).toBe("https://media.example/video/mp4");
    form.set("file", new File(["fixture"], "unsafe.svg", { type: "image/jpeg" }));
    expect((await preview((await (await post(form)).json()).fileId)).status).toBe(404);
    const brief = new FormData();
    brief.set("intent", "describe");
    const markdown = `**Garden**\n\n::file{fileId="${uploaded.fileId}" name="example.pdf" caption="Site plan"}`;
    brief.set("description", markdown);
    expect(await (await post(brief)).json()).toEqual({ saved: true });
    expect((await clientOnboarding(client, "one"))?.intake.description).toBe(markdown);
    const viewer = { _id: "guide", timezone: "America/Phoenix", role: "Human" } as Human;
    const review = async () => (await guideOnboarding(context.project, viewer))?.review;
    expect(await review()).toMatchObject({
      id: "one", minutes: 30, clientName: "Pat Green", canCancel: true,
      startsAt: "2099-01-01T00:00:00.000Z",
      when: "Wednesday, December 31 at 5:00 PM MST",
    });
    await db.query("UPDATE bookings:one SET status = 'cancelled'");
    expect(await review()).toBeNull();
    expect((await guideOnboarding(context.project, viewer))?.client).toEqual({
      name: "Pat Green", email: "pat@example.org",
    });
    await db.query(`CREATE bookings:moved SET project_id = $project, organization_id = 'org', kind = 'public',
      booked_by_id = 'pat', guide_id = 'another', status = 'scheduled',
      starts_at = '2099-01-02T17:00:00.000Z', ends_at = '2099-01-02T17:30:00.000Z'`, { project: context.project._id });
    expect((await review())?.canCancel).toBe(false);
    expect((await review())?.when).toBe("Friday, January 2 at 10:00 AM MST");
    expect(await clientOnboarding(client, "one")).toBeNull();
    expect((await preview(photo.fileId)).status).toBe(404);
    expect((await post(brief)).status).toBe(404);
    expect((await post(form)).status).toBe(404);
  });
});
