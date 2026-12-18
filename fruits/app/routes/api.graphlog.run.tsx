import type { ActionFunctionArgs } from "react-router";
import { getUserFromRequest } from "../modules/auth/auth.server";
import { getFolderById } from "robustness-core/data/vault.server";
import { isProjectN03Folder, isWebsiteFolder } from "robustness-core/data/vaultFolderTypes";
import { getProjectRole } from "robustness-core/data/projectSharing.server";
import { enqueueGraphLogJob, getGraphLogProjectStatus } from "robustness-core/data/graphLogQueue.server";

/**
 * POST /api/graphlog/run
 *
 * Enqueues a `"run"` for one project: the graph (daily-log-sync ->
 * sync-knowledge -> sync-graph -> graph-structure), with the Efforts page
 * held for a print (ADR-030, `runGraphLogPipeline`). The same job the
 * nightly enqueues. Thin client: `nopal graphlog run`. The page itself is
 * `api.graphlog.print.tsx`.
 *
 * Body:
 *   projectFolderId — required.
 */
export async function action({ request }: ActionFunctionArgs) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });

  const body = (await request.json().catch(() => ({}))) as { projectFolderId?: string };
  const { projectFolderId } = body;
  if (!projectFolderId) {
    return Response.json({ error: "projectFolderId is required" }, { status: 400 });
  }

  const folder = await getFolderById(projectFolderId);
  if (!folder) return Response.json({ error: "Project not found" }, { status: 404 });
  if (isWebsiteFolder(folder)) return Response.json({ error: "A website doesn't run GraphLog." }, { status: 400 });
  if (isProjectN03Folder(folder)) return Response.json({ error: "A project-n03 project doesn't run GraphLog." }, { status: 400 });
  const role = await getProjectRole(folder, user._id);
  // An Admin/Super may trigger this against ANY project or personal space,
  // not just ones they own or hold an owner-tier Sharing Role on -- the
  // Vault's own "More Actions" → Run GraphLog entry is gated the same way
  // client-side (see `vault.tsx`). Same "staff override" pattern
  // `api.legal-documents.view.$docId.tsx` already uses.
  const isStaff = user.role === "Admin" || user.role === "Super";
  if (!role?.isOwner && !isStaff) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  // A project already has a job running/queued -- refuse another one
  // rather than letting two pipelines race each other. The Vault UI
  // already disables Run/Reset while `graphlog/status` reports
  // `running: true`; this is the server-side backstop for anything that
  // calls this route directly (the CLI, a stale tab).
  const status = await getGraphLogProjectStatus(projectFolderId);
  if (status.running) {
    return Response.json(
      { error: "GraphLog is already running for this project. Stop it first, or wait for it to finish." },
      { status: 409 },
    );
  }

  try {
    const jobId = await enqueueGraphLogJob("run", {
      actingHumanId: user._id,
      projectFolderId,
    });
    return Response.json({ jobId }, { status: 202 });
  } catch (err) {
    console.error("GraphLog run enqueue error:", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Failed to enqueue run" },
      { status: 500 },
    );
  }
}
