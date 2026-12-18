/**
 * The action bar on a `project-n03` project's page (`ActionBar.tsx`):
 * what it offers, and which key presses ask for it. Where it floats,
 * how it moves for the backpack and what New then does on the page are a
 * browser's to show.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionBar, actionFor } from "../components/project-n03/ActionBar";
import { Backpack } from "../components/project-n03/Backpack";

const press = (key: string, over: Partial<Parameters<typeof actionFor>[0]> = {}) =>
  actionFor({ key, metaKey: false, ctrlKey: false, altKey: false, repeat: false, defaultPrevented: false, ...over });

describe("the action bar", () => {
  it("offers New, and says the key that does the same", () => {
    const html = renderToStaticMarkup(<ActionBar onNew={() => {}} besideOpenBackpack={false} />);
    expect(html).toContain('role="toolbar"');
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*data-n03-action="new"[^>]*>New <span[^>]*>\(n\)<\/span><\/button>/);
    expect(html).toContain('aria-keyshortcuts="n"');
  });

  it("is marked when the backpack beside it is open, so it can move over", () => {
    const beside = renderToStaticMarkup(<ActionBar onNew={() => {}} besideOpenBackpack />);
    const alone = renderToStaticMarkup(<ActionBar onNew={() => {}} besideOpenBackpack={false} />);
    expect(beside).toContain("n03-actions--beside-open");
    expect(alone).not.toContain("n03-actions--beside-open");
  });

  it("the backpack is marked when there is a bar for it to sit over on a narrow screen, and not otherwise", () => {
    expect(renderToStaticMarkup(<Backpack canConfigure overActionBar />)).toContain("n03-backpack--over-actions");
    expect(renderToStaticMarkup(<Backpack canConfigure />)).not.toContain("n03-backpack--over-actions");
  });
});

describe("the keys", () => {
  it("n on its own is New, in either case", () => {
    expect(press("n")).toBe("new");
    expect(press("N")).toBe("new");
  });

  it("any other key is nothing", () => {
    for (const key of ["m", "Enter", "Escape", " ", "nn", "ArrowDown"]) expect(press(key)).toBeNull();
  });

  it("n with Command, Control or Alt is the browser's or the system's", () => {
    expect(press("n", { metaKey: true })).toBeNull();
    expect(press("n", { ctrlKey: true })).toBeNull();
    expect(press("n", { altKey: true })).toBeNull();
  });

  it("n held down asks once, and a press something else already took asks nothing", () => {
    expect(press("n", { repeat: true })).toBeNull();
    expect(press("n", { defaultPrevented: true })).toBeNull();
  });
});
