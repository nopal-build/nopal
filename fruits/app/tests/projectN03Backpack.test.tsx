import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Backpack } from "../components/project-n03/Backpack";

const add = { onAdd: () => {}, busy: false, error: null };

describe("an empty project backpack", () => {
  for (const canConfigure of [true, false]) {
    it(`starts as a single icon button for ${canConfigure ? "a Guide" : "a reader"}`, () => {
      const html = renderToStaticMarkup(<Backpack canConfigure={canConfigure} garden={canConfigure ? add : null} />);
      expect(html).toContain('data-n03-backpack="empty"');
      expect(html).toContain('aria-label="Open the backpack"');
      expect(html).toContain('aria-expanded="false"');
      expect(html.match(/<button/g)).toHaveLength(1);
      expect(html).not.toContain(">Backpack<");
      expect(html).not.toContain("Nothing packed yet.");
      expect(html).not.toContain("<a ");
    });

    it(`explains the empty state to ${canConfigure ? "a Guide" : "a reader"} without placeholder tools`, () => {
      const html = renderToStaticMarkup(<Backpack canConfigure={canConfigure} garden={canConfigure ? add : null} defaultOpen />);
      expect(html).toContain('data-n03-backpack="open"');
      expect(html).toContain('aria-label="Close the backpack"');
      expect(html).toContain('aria-expanded="true"');
      expect(html).toContain("Nothing packed yet.");
      expect(html.match(/<button/g)).toHaveLength(canConfigure ? 2 : 1);
      expect(html).not.toMatch(/mock|Placeholder|Add a link|Add an action|See it as a client/i);
    });
  }

  it("opens as a non-modal panel pinned to its corner", () => {
    const html = renderToStaticMarkup(<Backpack canConfigure defaultOpen />);
    expect(html).toContain('role="complementary"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("aria-modal");
    expect(html).toContain("data-n03-backpack-rivet");
  });
});
