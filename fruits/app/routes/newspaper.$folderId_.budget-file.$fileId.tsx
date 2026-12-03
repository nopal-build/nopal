// app/routes/newspaper.$folderId_.budget-file.$fileId.tsx → /newspaper/:folderId/budget-file/:fileId
// (the underscore keeps the project page's loader from running too)
//
// A document linked to a budget line, for the people who read the sheet
// (ADR-033). A Client can't open the project's cost files otherwise
// (`rowsForReader`: no cost file for a Client), so this is the Budget's
// own gate, the shape of the bill's (`pay.$chargeId_.file.$fileId.tsx`):
// the file has to be linked to a line that is on this project's sheet
// (not hidden), its reading has to be confirmed as it stands now
// (ADR-020), and the viewer has to read this project's Budget. Anything
// else is a 404 that names nothing: an unlinked cost file, a link whose
// confirmation went stale, a hidden line's document, another project's
// file, someone off the project, a Client on hold (no features).
//
// This is the one way the Budget hands a Client a cost file: the whole
// document, for the ones a guide linked and nobody else's.
//
// The id in the URL is the original's, the one a link holds; the copy
// that is served is looked up here. Redirects to a short-lived presigned
// URL, as `/api/vault/view/:fileId` does.
import type { LoaderFunctionArgs } from "react-router";
import { data, redirect } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import { getBudgetLink } from "robustness-core/data/budgetLinks.server";
import { loadBudget } from "robustness-core/data/budget.server";
import { linkedFileIsOpen } from "robustness-core/data/budgetSheet";
import { loadProjectFiles } from "robustness-core/data/fileFolders.server";
import { getPresignedViewUrl } from "robustness-core/data/file.server";
import { getProjectRole, isProjectFolder } from "robustness-core/data/projectSharing.server";
import { getFileRefById, getFolderById } from "robustness-core/data/vault.server";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const notFound = () => data("Not found", { status: 404 });
  const viewer = await getUser(request);
  if (!viewer) throw notFound();
  const folder = await getFolderById(params.folderId!);
  if (!folder || !(await isProjectFolder(folder))) throw notFound();
  const role = await getProjectRole(folder, viewer._id);
  if (!role?.features.includes("budgetSheet")) throw notFound();
  const link = await getBudgetLink(folder._id, params.fileId!);
  const sheet = link ? await loadBudget(folder._id) : null;
  if (!link || !sheet) throw notFound();
  const row = (await loadProjectFiles(folder)).find((r) => r.fileId === params.fileId);
  if (!row || !linkedFileIsOpen(sheet, link, row)) throw notFound();
  const file = await getFileRefById(row.serveId);
  if (!file?.s3_key) throw notFound();
  return redirect(await getPresignedViewUrl(file.s3_key, 900, file.content_type));
}
