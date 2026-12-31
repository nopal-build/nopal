import { $createHeadingNode, HeadingNode } from "@lexical/rich-text";
import { $createLineBreakNode, $createParagraphNode, $setSelection, $createTextNode, $getRoot, $getSelection, $isRangeSelection, createEditor } from "lexical";
import { serializeOxDocument } from "oxmarkdown-core";
import { describe, expect, it } from "vitest";
import { $insertPrompt, $promptCursor, $promptHeadings } from "../oxmarkdown/WritingPromptsPlugin";
import { exportOxDocument } from "../oxmarkdown/editingTransforms";

const location = { question: "Where is it?", heading: "Project Location" };

function editorForTest() {
  return createEditor({ nodes: [HeadingNode], onError: error => { throw error; } });
}

function markdown() {
  const { doc, join } = exportOxDocument($getRoot(), { frontmatter: null, definitions: [] });
  return serializeOxDocument(doc, join);
}

describe("writing prompts", () => {
  it("tracks existing and inserted titles, including edits and removals, but ignores ordinary text", () => {
    const editor = editorForTest();
    editor.update(() => {
      const root = $getRoot();
      const existing = $createHeadingNode("h3").append($createTextNode("  PROJECT Location  "));
      root.append(existing, $createParagraphNode().append($createTextNode("Timeline")));
      expect($promptHeadings()).toEqual(["project location"]);
      $insertPrompt({ question: "When?", heading: "Timeline" });
      expect($promptHeadings()).toContain("timeline");
      existing.clear().append($createTextNode("Address"));
      expect($promptHeadings()).not.toContain("project location");
      existing.remove();
      expect($promptHeadings()).toEqual(["timeline"]);
    }, { discrete: true });
  });

  it("uses the empty canvas from the first line and puts typing under the heading", () => {
    const editor = editorForTest();
    editor.update(() => {
      const root = $getRoot();
      for (let i = 0; i < 4; i++) root.append($createParagraphNode());
      $insertPrompt(location);
      const caret = $getSelection();
      if (!$isRangeSelection(caret)) throw new Error("Expected a caret");
      expect(caret.isCollapsed()).toBe(true);
      expect(caret.anchor.getNode()).toBe(root.getChildAtIndex(1));
      caret.insertText("Tucson");
      expect(markdown()).toBe("## Project Location\nTucson\n");
    }, { discrete: true });
  });

  it("places a heading above existing text and keeps a collapsed cursor after the menu takes focus", () => {
    const editor = editorForTest();
    editor.update(() => {
      const text = $createTextNode("Keep this");
      const root = $getRoot();
      root.append($createParagraphNode().append(text), $createParagraphNode().append($createTextNode("Next")));
      text.select(0, 4);
      const cursor = $promptCursor();
      $setSelection(null);
      $insertPrompt({ question: "When?", heading: "Timeline", level: "h3" }, cursor);
      const caret = $getSelection();
      if (!$isRangeSelection(caret)) throw new Error("Expected a caret");
      expect(caret.isCollapsed()).toBe(true);
      caret.insertText(" all");
      expect(markdown()).toBe("### Timeline\nKeep all this\n\nNext\n");
    }, { discrete: true });
  });

  it("uses the chosen empty line in the middle of a note", () => {
    const editor = editorForTest();
    editor.update(() => {
      const row = $createParagraphNode();
      $getRoot().append(
        $createParagraphNode().append($createTextNode("Before")),
        row,
        $createParagraphNode().append($createTextNode("After")),
      );
      row.selectStart();
      $insertPrompt(location);
      const caret = $getSelection();
      if (!$isRangeSelection(caret)) throw new Error("Expected a caret");
      caret.insertText("Tucson");
      expect(markdown()).toBe("Before\n## Project Location\nTucson\n\nAfter\n");
    }, { discrete: true });
  });

  it("splits a reloaded paragraph at the preceding line break, keeping both sides of the caret", () => {
    const editor = editorForTest();
    editor.update(() => {
      const city = $createTextNode("Tucson");
      $getRoot().append($createParagraphNode().append(
        $createTextNode("Before"), $createLineBreakNode(), city, $createLineBreakNode(), $createTextNode("After"),
      ));
      city.select(3, 3);
      $insertPrompt(location);
      const caret = $getSelection();
      if (!$isRangeSelection(caret)) throw new Error("Expected a caret");
      caret.insertText("X");
      expect(markdown()).toBe("Before\n## Project Location\nTucXson\nAfter\n");
    }, { discrete: true });
  });
});
