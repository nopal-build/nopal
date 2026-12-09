/**
 * The backpack on a `project-n03` project's page (`Backpack.tsx`), a mock
 * for now (`backpackMock.ts`): the small box it starts as, the same box
 * opened, and the two things it can hold then, a Guide's and everyone
 * else's. Where it sits and what a press does are a browser's to show;
 * what each state draws is pinned here.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Backpack, BackpackContents, BackpackSetup } from "../components/project-n03/Backpack";
import { BACKPACK_BOX_COUNT, MOCK_BACKPACK, mockItem, moved } from "../components/project-n03/backpackMock";

const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length;
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);
const disabled = (html: string) => [...html.matchAll(/<button[^>]*disabled=""[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);

describe("the mock's items", () => {
  it("are stand-ins of both kinds, more than the box shows, each with its own id", () => {
    expect(MOCK_BACKPACK.length).toBeGreaterThan(BACKPACK_BOX_COUNT);
    expect(new Set(MOCK_BACKPACK.map((item) => item.id)).size).toBe(MOCK_BACKPACK.length);
    expect(new Set(MOCK_BACKPACK.map((item) => item.kind))).toEqual(new Set(["link", "action"]));
    expect(MOCK_BACKPACK.every((item) => item.description.startsWith("Placeholder."))).toBe(true);
  });

  it("one that is added is of the kind asked for, with an id no other has", () => {
    expect(mockItem("link", 1)).toMatchObject({ kind: "link", title: "A new link" });
    expect(mockItem("action", 2)).toMatchObject({ kind: "action", title: "A new action" });
    expect(mockItem("link", 1).id).not.toBe(mockItem("link", 2).id);
    expect(MOCK_BACKPACK.map((item) => item.id)).not.toContain(mockItem("link", 1).id);
  });

  it("an item moves one place, and stays put at either end", () => {
    const ids = (items: typeof MOCK_BACKPACK) => items.map((item) => item.id);
    const three = MOCK_BACKPACK.slice(0, 3);
    expect(ids(moved(three, 0, 1))).toEqual(["mock-2", "mock-1", "mock-3"]);
    expect(ids(moved(three, 2, -1))).toEqual(["mock-1", "mock-3", "mock-2"]);
    expect(moved(three, 0, -1)).toBe(three);
    expect(moved(three, 2, 1)).toBe(three);
    expect(moved(three, 7, -1)).toBe(three);
    // The list handed in is left as it was.
    expect(ids(three)).toEqual(["mock-1", "mock-2", "mock-3"]);
  });
});

describe("the box", () => {
  for (const canConfigure of [true, false]) {
    it(`starts small, showing the first few items and how many more there are (${canConfigure ? "a Guide" : "anyone else"})`, () => {
      const html = renderToStaticMarkup(<Backpack canConfigure={canConfigure} />);
      expect(html).toContain('data-n03-backpack="small"');
      expect(count(html, /data-n03-backpack-row=/g)).toBe(BACKPACK_BOX_COUNT);
      expect(html).toContain(`data-n03-backpack-row="${MOCK_BACKPACK[0].id}"`);
      expect(html).not.toContain(`data-n03-backpack-row="${MOCK_BACKPACK[BACKPACK_BOX_COUNT].id}"`);
      expect(html).toContain(`${MOCK_BACKPACK.length - BACKPACK_BOX_COUNT} more`);
      expect(html).toContain('aria-label="Open the backpack"');
      expect(html).toContain('aria-expanded="false"');
      // Nobody takes the stand-ins for the real thing.
      expect(html).toContain("mock");
      // What it holds opened isn't drawn until it is.
      expect(html).not.toContain("data-n03-backpack-open");
    });
  }

  it("opened, it is the same box grown, holding everything in place of its rows", () => {
    const small = renderToStaticMarkup(<Backpack canConfigure />);
    const opened = renderToStaticMarkup(<Backpack canConfigure defaultOpen />);
    // One box either way, never a second one beside or over it.
    expect(count(small, /data-n03-backpack=/g)).toBe(1);
    expect(count(opened, /data-n03-backpack=/g)).toBe(1);
    expect(opened).toContain('data-n03-backpack="open"');
    expect(opened).toContain("n03-backpack--open");
    expect(opened).toContain('aria-label="Close the backpack"');
    expect(opened).toContain('aria-expanded="true"');
    expect(count(opened, /data-n03-backpack-row=/g)).toBe(0);
    expect(count(opened, /data-n03-backpack-item=/g)).toBe(MOCK_BACKPACK.length);
  });

  it("a Guide opens it to the set-up, everyone else to what each thing is", () => {
    expect(renderToStaticMarkup(<Backpack canConfigure defaultOpen />)).toContain('data-n03-backpack-open="setup"');
    const reading = renderToStaticMarkup(<Backpack canConfigure={false} defaultOpen />);
    expect(reading).toContain('data-n03-backpack-open="reading"');
    expect(reading).not.toContain("Take out");
    expect(reading).not.toContain("See it as a client");
  });

  it("is pinned to its corner by one rivet, small or opened", () => {
    for (const html of [renderToStaticMarkup(<Backpack canConfigure />), renderToStaticMarkup(<Backpack canConfigure defaultOpen />)]) {
      expect(count(html, /data-n03-backpack-rivet/g)).toBe(1);
      expect(html).toContain("n03-backpack__stud");
      expect(html).toContain("n03-backpack__stitch");
    }
  });

  it("is a layer over the page, not a dialog in front of it: nothing dims what is behind", () => {
    const opened = renderToStaticMarkup(<Backpack canConfigure defaultOpen />);
    expect(opened).not.toContain('role="dialog"');
    expect(opened).not.toContain("aria-modal");
    expect(opened).toContain('role="complementary"');
  });
});

describe("opened, for everyone but a Guide", () => {
  const html = renderToStaticMarkup(<BackpackContents items={MOCK_BACKPACK} />);

  it("every item, with what it is and how it is used", () => {
    expect(count(html, /data-n03-backpack-item=/g)).toBe(MOCK_BACKPACK.length);
    expect(html).toContain("A link");
    expect(html).toContain("what this opens");
    expect(html).toContain("what happens when this is pressed");
    expect(html).toContain(">Link<");
    expect(html).toContain(">Action<");
  });

  it("nothing to change", () => {
    expect(html).not.toContain("<button");
  });
});

describe("opened, for a Guide", () => {
  const noop = () => {};
  const html = renderToStaticMarkup(<BackpackSetup items={MOCK_BACKPACK} onMove={noop} onRemove={noop} onAdd={noop} />);

  it("every item can be moved or taken out, and more can be added", () => {
    expect(count(html, /data-n03-backpack-item=/g)).toBe(MOCK_BACKPACK.length);
    expect(count(html, />Move up</g)).toBe(MOCK_BACKPACK.length);
    expect(count(html, />Move down</g)).toBe(MOCK_BACKPACK.length);
    expect(count(html, />Take out</g)).toBe(MOCK_BACKPACK.length);
    expect(buttons(html).slice(-2)).toEqual(["Add a link", "Add an action"]);
  });

  it("the first can't move up and the last can't move down", () => {
    expect(disabled(html)).toEqual(["Move up", "Move down"]);
    const lone = renderToStaticMarkup(<BackpackSetup items={MOCK_BACKPACK.slice(0, 1)} onMove={noop} onRemove={noop} onAdd={noop} />);
    expect(disabled(lone)).toEqual(["Move up", "Move down"]);
  });

  it("says which items the box shows", () => {
    expect(count(html, /in the box/g)).toBe(BACKPACK_BOX_COUNT);
    expect(html.indexOf("in the box")).toBeLessThan(html.indexOf(`data-n03-backpack-item="${MOCK_BACKPACK[1].id}"`));
    expect(html.lastIndexOf("in the box")).toBeLessThan(html.indexOf(`data-n03-backpack-item="${MOCK_BACKPACK[BACKPACK_BOX_COUNT].id}"`));
  });
});
