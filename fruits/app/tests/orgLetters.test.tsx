/**
 * The Org page's Letters section (2026-12-15): the desk shows sent letters
 * only, drafts wait behind "Drafts", and someone on a team can narrow
 * the desk to the letters to or from it.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { lettersFor, OrgLetters } from "../components/OrgLetters";
import type { OrgLetterLine } from "robustness-core/data/orgLetters.server";

const line = (over: Partial<OrgLetterLine>): OrgLetterLine => ({
  fileId: "x", title: "X", href: "/public/letter/x", draft: false, sentDate: "2026-12-15", updated: false, from: "Gerald", own: false,
  to: "Nopal", fromProject: null, unread: false, toHouse: "org:nopal", fromHouse: "org:nopal", updatedAt: "2026-12-15T10:00:00Z", ...over,
});
const lines = [
  line({ fileId: "toOrg", title: "To everyone" }),
  line({ fileId: "toLead", title: "To leadership", toHouse: "team:nopal:lead", to: "Nopal → Leadership" }),
  line({ fileId: "fromLead", title: "From leadership", fromHouse: "team:nopal:lead" }),
  line({ fileId: "draft1", title: "Half written", draft: true, sentDate: null }),
];
const book = [{ key: "org:nopal", label: "Nopal" }];

describe("the Org page's letters", () => {
  it("shows sent letters only on the desk, with the drafts behind Drafts", () => {
    const html = renderToStaticMarkup(<OrgLetters lines={lines} to={book} from={book} />);
    expect(html).toContain("To everyone");
    expect(html).not.toContain("Half written");
    expect(html).toContain("Drafts (1)");
    expect(html).not.toContain("My drafts");
    expect(html.indexOf("data-org-my-drafts")).toBeLessThan(html.indexOf("data-org-new-letter"));
  });

  it("starts a letter from a button that becomes its title field, with no modal or brief step (2026-12-16)", () => {
    const html = renderToStaticMarkup(<OrgLetters lines={lines} to={book} from={book} />);
    expect(html).toContain('aria-label="New letter"');
    expect(html).toContain('role="button"');
    expect(html).toContain(">Title</label>");
    expect(html).not.toMatch(/Write a brief|Start the letter<\/button>|data-new-letter-step/);
    // No one to write to (not a Guide here): no New letter at all.
    expect(renderToStaticMarkup(<OrgLetters lines={lines} to={[]} from={[]} />)).not.toContain("data-org-new-letter");
  });

  it("offers a filter only to someone on a team, and narrows to the letters to or from it", () => {
    expect(renderToStaticMarkup(<OrgLetters lines={lines} to={book} from={book} />)).not.toContain("data-org-letters-filter");
    const withTeam = renderToStaticMarkup(<OrgLetters lines={lines} to={book} from={book} filters={[{ key: "team:nopal:lead", label: "Leadership" }]} />);
    expect(withTeam).toContain("data-org-letters-filter");
    expect(withTeam).toContain(">Leadership<");
    expect(lettersFor(lines.filter((l) => !l.draft), "team:nopal:lead").map((l) => l.fileId)).toEqual(["toLead", "fromLead"]);
    expect(lettersFor(lines, null)).toHaveLength(4);
  });
});
