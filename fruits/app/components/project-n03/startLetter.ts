import { projectN03LetterPath } from "../projectPaths";
import { localDateString } from "../TodayLog";
import { withQuery } from "./backpackTools";

/** Starts a letter on a `project-n03` project from its title and opens the
 * page it is written on. Comes back with why not, when it couldn't. */
export async function startLetter({
  projectId,
  name,
  campId,
  carry,
  from,
}: {
  projectId: string;
  name: string;
  /** The camp its writer is in; none is the whole project. */
  campId: string | null;
  /** The place left, for the ways back (`lettersQuery`). */
  carry: string;
  /** The letter it is written back to. */
  from?: string;
}): Promise<string | null> {
  const form = new FormData();
  form.append("name", name);
  form.append("date", localDateString());
  if (campId) form.append("camp", campId);
  if (from) form.append("from", from);
  const res = await fetch(`/api/projects/${projectId}/letters`, { method: "POST", body: form }).catch(() => null);
  if (!res) return "That didn't save. Check your connection and try again.";
  const data = (await res.json().catch(() => ({}))) as { error?: string; fileId?: string };
  if (!res.ok || !data.fileId) return data.error ?? "That didn't save. Try again.";
  window.location.assign(withQuery(projectN03LetterPath(projectId, data.fileId), carry));
  return null;
}
