import { forkOf, type ProjectN03, type RouteCamp } from "robustness-core/data/projectN03";

export function routeDraft(project: ProjectN03, summaries: Record<string, string>): RouteCamp[] {
  return project.camps.map((c) => ({
    id: c.id,
    title: c.title,
    summary: summaries[c.id] ?? "",
    phaseStart: c.phaseStart ?? "",
    from: forkOf(project, c.id)?.id ?? "",
    sideQuests: c.sideQuests.map(({ id, title }) => ({ id, title })),
  }));
}

export function blankCamp(id: string, title = ""): RouteCamp {
  return { id, title, summary: "", phaseStart: "", from: "", sideQuests: [] };
}

/** Preview ids are stable across keystrokes. Each applied section gets a new prefix. */
export function parseSketch(text: string, prefix: string) {
  const draft: RouteCamp[] = [];
  let pending = "";
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    const camp = draft.at(-1);
    const fail = (message: string) => ({ draft, error: `Line ${index + 1}: ${message}` });
    if (!line) {
      if (camp?.summary) camp.summary += "\n";
      continue;
    }
    const mark = /^([#+>])(?:\s|$)/.exec(line)?.[1];
    const name = line.slice(1).trim();
    if (mark && !name) return fail("Give this item a name.");
    if (mark === "#") {
      if (pending) return fail("Add a camp under the previous phase first.");
      pending = name;
    } else if (mark === "+") {
      draft.push({ ...blankCamp(`${prefix}:${draft.length}`, name), phaseStart: pending });
      pending = "";
    } else if (!camp || pending) {
      return fail("Start a camp with + before adding its description or side-quests.");
    } else if (mark === ">") {
      camp.sideQuests.push({ id: `${camp.id}:q${camp.sideQuests.length}`, title: name });
    } else {
      camp.summary += (camp.summary ? "\n" : "") + raw;
    }
  }
  for (const camp of draft) camp.summary = camp.summary.trimEnd();
  return { draft, error: pending ? `Add a camp under ${pending}.` : "" };
}

export function sketchAfter(camps: RouteCamp[], selected: number, lockedThrough: number) {
  let i = Math.max(selected, lockedThrough);
  while (i + 1 < camps.length && !camps[i + 1].phaseStart) i++;
  return i;
}

export function phaseImpact(camps: RouteCamp[], after: number, draft: RouteCamp[]) {
  const last = [...draft].reverse().find((c) => c.phaseStart);
  if (!last) return "";
  const following = [];
  for (let i = after + 1; i < camps.length && !camps[i].phaseStart; i++) following.push(camps[i].title);
  return following.length ? `Also joining ${last.phaseStart}: ${following.join(", ")}.` : "";
}
