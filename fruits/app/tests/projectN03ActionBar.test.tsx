/**
 * The action bar on a `project-n03` project's page (`ActionBar.tsx`):
 * what it offers, and which key presses ask for it. Where it floats,
 * how it moves for the backpack and what New then does on the page are a
 * browser's to show.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionBar, actionFor } from "../components/project-n03/ActionBar";

const press = (key: string, over: Partial<Parameters<typeof actionFor>[0]> = {}) =>
  actionFor({ key, metaKey: false, ctrlKey: false, altKey: false, repeat: false, defaultPrevented: false, ...over });

describe("the action bar", () => {
  it("offers New, and says the key that does the same", () => {
    const html = renderToStaticMarkup(<ActionBar onNew={() => {}} />);
    expect(html).toContain('role="toolbar"');
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*data-n03-action="new"[^>]*>New <span[^>]*>\(n\)<\/span><\/button>/);
    expect(html).toContain('aria-keyshortcuts="n"');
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
