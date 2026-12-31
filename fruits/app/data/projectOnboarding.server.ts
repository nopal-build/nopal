import { RecordId } from "surrealdb";
import { getBooking, listUpcomingBookings, type Booking } from "robustness-core/data/bookings.server";
import { newRecordId, query } from "robustness-core/data/generic.server";
import { displayName } from "robustness-core/data/humanNames";
import { getHumanById, isPotentialClient, type Human } from "robustness-core/data/humans.server";
import { getOrganization, getOrganizationRole, organizationOf } from "robustness-core/data/organizations.server";
import { deleteFromS3, getFileContentType, getPresignedDownloadUrl, getPresignedViewUrl, objectExists, uploadPrivateFileToS3 } from "robustness-core/data/file.server";
import {
  createFileRef,
  ensureVaultRootFolders,
  getFileRefsByFolderIds,
  getFileRefById,
  getFolderById,
  listFolderChildren,
  updateFileRef,
} from "robustness-core/data/vault.server";
import type { VaultFolder } from "robustness-core/data/vault.types";
import { renditionContentType, renditionKey } from "robustness-core/data/mediaKeys";
import { enqueueRenditionsJob } from "robustness-core/data/mediaQueue.server";
import { meetingTime } from "./meetingEmails.server";
import { canStartOnboarding, cancelRefusal } from "./meetings.server";

const onboardingId = (projectId: string) => `onboarding_${projectId}`;
const uploadPrefix = (folderId: string) => `vault/onboarding/${folderId}/`;
export const MAX_UPLOAD = 10 * 1024 * 1024;
const MAX_FILES = 20;

// Older uploads have a generic type and a .bin storage key. Use the saved
// filename for both old and new files, never a MIME type from the brief.
// Only passive browser media can be opened inline (in particular, no SVG).
function uploadType(name: string) {
  const type = /\.avif$/i.test(name) ? "image/avif" : getFileContentType(name);
  return /^(image\/(jpeg|png|gif|webp|avif|bmp|heic|heif)|video\/(mp4|webm|quicktime))$/.test(type)
    ? type : "application/octet-stream";
}

// An exception to staff-only project creation, not a general permission for
// either party. The Guide, organization and parent come only from the booking.
export async function startOnboarding(human: Human, bookingId: string, rawName: string) {
  const name = rawName.trim();
  if (!name || name.length > 100 || /[\\/\p{Cc}]/u.test(name) || name === "." || name === "..") {
    return "Use a project name of up to 100 characters without slashes or line breaks.";
  }
  const { organizationId } = await organizationOf(human);
  const [booking, org] = await Promise.all([getBooking(bookingId), getOrganization(organizationId)]);
  if (!booking || !canStartOnboarding(booking, human, org, new Date())) return "This meeting isn't available for onboarding.";
  const guide = await getHumanById(booking.guide_id);
  if (!guide || guide.suspendedAt || (await getOrganizationRole(guide._id, organizationId)) !== "Guide") {
    return "Your meeting Guide is unavailable. Please contact the organization.";
  }
  const root = (await ensureVaultRootFolders(guide._id)).find((f) => f.vault_root_key === "projects");
  if (!root) return "Couldn't open the projects folder. Please try again.";
  const { folders } = await listFolderChildren(guide._id, root._id);
  if (folders.some((f) => f.name.trim().toLowerCase() === name.toLowerCase())) return "Please choose a different project name.";
  return (await createOnboarding(booking, root._id, name)) ? null : "Couldn't start this project. Refresh your meetings and try again.";
}

// Claim the booking and create the entire empty n03 layout together. Unlike
// normal Maker projects there is no Orient camp until a Guide plans the route.
async function createOnboarding(b: Booking, root: string, name: string) {
  const project = newRecordId();
  const folder = onboardingId(project);
  const now = new Date().toISOString();
  const common = { human_id: b.guide_id, created_at: now, updated_at: now };
  const base = { ...common, organization_id: b.organization_id, shared_with: [], vault_root_key: "projects", folder_type: "project-n03" };
  const file = { ...common, md_versions: [], s3_key: null, s3_url: null };
  await query(
    `BEGIN TRANSACTION;
    LET $claimed = (UPDATE $booking SET project_id = $projectId WHERE project_id = NULL AND status = 'scheduled'
      AND starts_at > $now AND kind = 'public' AND booked_by_id = $client AND guide_id = $guide AND organization_id = $org RETURN AFTER);
    IF array::len($claimed) != 1 { THROW 'Booking unavailable' };
    CREATE $project CONTENT $anchor;
    CREATE $folder CONTENT $intake;
    CREATE $readme CONTENT $index;
    CREATE $description CONTENT $brief;
    COMMIT TRANSACTION;`,
    {
      booking: new RecordId("bookings", b._id),
      projectId: project,
      now,
      client: b.booked_by_id,
      guide: b.guide_id,
      org: b.organization_id,
      project: new RecordId("vault_folders", project),
      folder: new RecordId("vault_folders", folder),
      readme: new RecordId("file_refs", newRecordId()),
      description: new RecordId("file_refs", folder),
      anchor: { ...base, name, parent_folder_id: root, is_folder_type_root: true },
      intake: { ...base, name: "onboarding", parent_folder_id: project, is_folder_type_root: false, onboarding_client_id: b.booked_by_id },
      index: { ...file, folder_id: project, name: "README.md", content_type: "text/markdown", content: `# ${name}\n` },
      brief: { ...file, folder_id: folder, name: "description.txt", content_type: "text/plain", content: "" },
    },
  );
  return (await getBooking(b._id))?.project_id === project;
}

// Never expose arbitrary files a Guide may have put beside the client's files.
export async function readOnboarding(project: VaultFolder, clientId?: string) {
  const id = onboardingId(project._id);
  const folder = await getFolderById(id);
  if (
    !folder ||
    folder.parent_folder_id !== project._id ||
    folder.human_id !== project.human_id ||
    folder.organization_id !== project.organization_id ||
    folder.folder_type !== "project-n03" ||
    !folder.onboarding_client_id ||
    (clientId && clientId !== folder.onboarding_client_id)
  )
    return null;
  const files = (await getFileRefsByFolderIds([id])).filter((f) => f.human_id === project.human_id && !f.archived_at);
  const brief = files.find((f) => f._id === id && f.content_type === "text/plain");
  if (!brief) return null;
  return {
    clientId: folder.onboarding_client_id,
    description: brief.content ?? "",
    uploads: files.filter((f) => f.s3_key?.startsWith(uploadPrefix(id))).map((f) => ({ id: f._id, name: f.name, contentType: uploadType(f.name) })),
  };
}

// Moving the review replaces its booking and can change the assigned Guide.
// Follow the project and its original client, independent of project ownership.
export async function guideOnboarding(project: VaultFolder, viewer: Human) {
  const intake = await readOnboarding(project);
  if (!intake) return null;
  const now = new Date();
  const [client, bookings] = await Promise.all([
    getHumanById(intake.clientId),
    project.organization_id
      ? listUpcomingBookings({ organizationId: project.organization_id, projectId: project._id, from: now })
      : [],
  ]);
  const review = bookings.find(b => b.kind === "public" && b.booked_by_id === intake.clientId);
  return {
    description: intake.description,
    uploads: intake.uploads,
    client: client ? { name: displayName(client), email: client.email } : null,
    review: review ? {
      id: review._id,
      startsAt: review.starts_at,
      when: meetingTime(review.starts_at, viewer.timezone),
      minutes: review.minutes,
      location: review.location,
      clientName: client ? displayName(client) : null,
      canCancel: cancelRefusal(review, viewer, now) === null,
    } : null,
  };
}

export async function clientOnboarding(human: Human, bookingId: string) {
  if (!isPotentialClient(human) || !bookingId) return null;
  const b = await getBooking(bookingId);
  if (
    !b?.project_id ||
    b.booked_by_id !== human._id ||
    b.kind !== "public" ||
    b.status !== "scheduled" ||
    b.organization_id !== (await organizationOf(human)).organizationId
  )
    return null;
  const project = await getFolderById(b.project_id);
  if (
    !project?.is_folder_type_root ||
    project.folder_type !== "project-n03" ||
    project.organization_id !== b.organization_id ||
    project.project_status === "trashed" ||
    project.project_archived
  )
    return null;
  const intake = await readOnboarding(project, human._id);
  return intake && { project, intake };
}

export async function submitOnboarding(context: NonNullable<Awaited<ReturnType<typeof clientOnboarding>>>, form: FormData) {
  const { project, intake } = context;
  const folder = onboardingId(project._id);
  if (form.get("intent") === "describe") {
    const description = form.get("description");
    // Multipart form submissions turn the editor's line breaks into CRLF.
    const content = typeof description === "string" ? description.replaceAll("\r\n", "\n") : null;
    if (typeof content !== "string" || content.length > 20000) return "Use up to 20,000 characters.";
    return (await updateFileRef(folder, { content })) ? null : "Couldn't save the description.";
  }
  const file = form.get("file");
  if (form.get("intent") !== "upload" || !(file instanceof File) || !file.size || file.size > MAX_UPLOAD)
    return "Choose a non-empty file up to 10 MB.";
  if (intake.uploads.length >= MAX_FILES) return "You can upload up to 20 files.";
  const name = file.name.trim();
  if (
    !name ||
    name.length > 180 ||
    /[\\/\p{Cc}]/u.test(name) ||
    [".", "..", "description.txt"].includes(name.toLowerCase()) ||
    intake.uploads.some((f) => f.name.toLowerCase() === name.toLowerCase())
  )
    return "Choose a different file name.";
  const key = uploadPrefix(folder) + newRecordId() + ".bin";
  const url = await uploadPrivateFileToS3(Buffer.from(await file.arrayBuffer()), key);
  const saved = await createFileRef({
    human_id: project.human_id,
    folder_id: folder,
    name,
    s3_key: key,
    s3_url: url,
    content_type: uploadType(name),
    size: file.size,
  });
  if (saved) {
    if (saved.content_type.startsWith("image/")) {
      await enqueueRenditionsJob(saved._id).catch(error => console.error("Could not enqueue onboarding photo:", error));
    }
    return { fileId: saved._id, contentType: saved.content_type };
  }
  await deleteFromS3(key);
  return "Couldn't save the file. Try again.";
}

// Callers authorize the booking or Guide role before requesting a URL.
export async function onboardingFileUrl(
  { project, intake }: { project: VaultFolder; intake: Awaited<ReturnType<typeof readOnboarding>> },
  fileId: string,
  mode: "preview" | "thumb" | "download",
) {
  if (!intake?.uploads.some(file => file.id === fileId)) return null;
  const file = await getFileRefById(fileId);
  const folder = onboardingId(project._id);
  if (file?.folder_id !== folder || file.human_id !== project.human_id || file.archived_at ||
    !file.s3_key?.startsWith(uploadPrefix(folder))) return null;
  if (mode === "download") return getPresignedDownloadUrl(file.s3_key, file.name);
  const type = uploadType(file.name);
  if (type.startsWith("image/") && (mode === "thumb" || type === "image/heic" || type === "image/heif")) {
    const size = mode === "thumb" ? "thumb" : "display";
    const key = renditionKey(file.s3_key, size);
    if (await objectExists(key)) return getPresignedViewUrl(key, 300, renditionContentType(size));
  }
  // Let object storage handle video byte ranges without proxying through SSR.
  return type === "application/octet-stream" ? null : getPresignedViewUrl(file.s3_key, 300, type);
}
