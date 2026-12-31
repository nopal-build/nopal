import { HeadingNode } from "@lexical/rich-text";
import { $createParagraphNode, $createTextNode, $getRoot, $getSelection, $isRangeSelection, createEditor } from "lexical";
import { serializeOxDocument } from "oxmarkdown-core";
import { describe, expect, it } from "vitest";
import { $appendPrompt } from "../oxmarkdown/WritingPromptsPlugin";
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
  it("uses the empty canvas from the first line and puts typing under the heading", () => {
    const editor = editorForTest();
    editor.update(() => {
      const root = $getRoot();
      for (let i = 0; i < 4; i++) root.append($createParagraphNode());
      $appendPrompt(location);
      const caret = $getSelection();
      if (!$isRangeSelection(caret)) throw new Error("Expected a caret");
      expect(caret.isCollapsed()).toBe(true);
      expect(caret.anchor.getNode()).toBe(root.getChildAtIndex(1));
      caret.insertText("Tucson");
      expect(markdown()).toBe("## Project Location\nTucson\n");
    }, { discrete: true });
  });

  it("appends a subsection without replacing the writer's selection", () => {
    const editor = editorForTest();
    editor.update(() => {
      const text = $createTextNode("Keep this");
      $getRoot().append($createParagraphNode().append(text));
      text.select(0, 4);
      $appendPrompt({ question: "When?", heading: "Timeline", level: "h3" });
      const caret = $getSelection();
      if (!$isRangeSelection(caret)) throw new Error("Expected a caret");
      caret.insertText("April");
      expect(markdown()).toBe("Keep this\n### Timeline\nApril\n");
    }, { discrete: true });
  });
});
