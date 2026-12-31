import { useEffect, useRef, useState } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createHeadingNode, HeadingNode } from "@lexical/rich-text";
import { $isListNode } from "@lexical/list";
import {
  $createParagraphNode, $createTextNode, $getNodeByKey, $getRoot, $getSelection,
  $isLineBreakNode, $isParagraphNode, $isRangeSelection, $isTextNode, $nodesOfType, $splitNode,
  HISTORY_PUSH_TAG, type NodeKey,
} from "lexical";
import { button } from "stamps/button.css";
import OxPopover from "./OxPopover";

export type WritingPrompt = { question: string; heading: string; level?: "h2" | "h3" };

const titleKey = (text: string) => text.trim().toLowerCase();

// Read the actual headings so typing, undo, deletion and reopening a
// saved brief all offer the same prompts without a separate usage log.
export function $promptHeadings() {
  return $nodesOfType(HeadingNode).map(node => titleKey(node.getTextContent()));
}

type Cursor = { key: NodeKey; offset: number };

export function $promptCursor(): Cursor | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  const { key, offset } = selection.focus;
  return { key, offset };
}

/** A heading occupies its own line. Keep an existing answer intact,
 * including its formatting, and restore the caret inside it. */
export function $insertPrompt({ heading, level = "h2" }: WritingPrompt, cursor = $promptCursor()) {
  const title = $createHeadingNode(level).append($createTextNode(heading));
  const node = cursor && $getNodeByKey(cursor.key);
  const root = $getRoot();
  let block = node?.getTopLevelElement();
  if (block && cursor && node) {
    // A single newline in a reloaded note is a LineBreakNode inside a
    // paragraph. Split at the start of that line, never mid-word.
    let child = node;
    while (child !== block && child.getParent() !== block) child = child.getParentOrThrow();
    const offset = node === block ? cursor.offset : child.getIndexWithinParent();
    if ($isParagraphNode(block)) {
      const children = block.getChildren();
      for (let i = offset - 1; i >= 0; i--) {
        if (!$isLineBreakNode(children[i])) continue;
        const answer = $createParagraphNode().append(...children.slice(i + 1));
        children[i].remove();
        block.insertAfter(answer);
        block = answer;
        break;
      }
    } else if ($isListNode(block) && offset > 0 && offset < block.getChildrenSize()) {
      block = $splitNode(block, offset)[1];
    }
    block.insertBefore(title);
    if ($isTextNode(node)) {
      const position = Math.min(cursor.offset, node.getTextContentSize());
      node.select(position, position);
    } else {
      block.selectStart();
    }
    return;
  }

  // Before the first click, or if the recorded node disappeared, use
  // the first trailing padding row, or append when the canvas is full.
  const blocks = root.getChildren();
  let index = blocks.length;
  while (index > 0) {
    const last = blocks[index - 1];
    if (!$isParagraphNode(last) || !last.isEmpty()) break;
    index--;
  }
  const answer = $createParagraphNode();
  root.splice(index, Math.min(2, blocks.length - index), [title, answer]);
  answer.selectStart();
}

export default function WritingPromptsPlugin({ prompts }: { prompts: readonly WritingPrompt[] }) {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  const [headings, setHeadings] = useState<string[]>([]);
  const available = prompts.filter(prompt => !headings.includes(titleKey(prompt.heading)));
  const trigger = useRef<HTMLButtonElement>(null);

  // The popover takes focus. Keep the last real caret for this editor
  // across pointer, touch and keyboard navigation into the menu.
  const cursor = useRef<Cursor | null>(null);
  useEffect(() => editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves }) => {
    editorState.read(() => {
      const point = $promptCursor();
      if (point) cursor.current = point;
      if (!dirtyElements.size && !dirtyLeaves.size) return;
      const next = $promptHeadings();
      setHeadings(previous => previous.length === next.length && previous.every((h, i) => h === next[i]) ? previous : next);
    });
  }), [editor]);

  if (!available.length) return null;

  function choose(prompt: WritingPrompt) {
    const point = cursor.current;
    setOpen(false);
    // Focus inside the tap event so a phone can bring up the keyboard.
    editor.getRootElement()?.focus({ preventScroll: true });
    editor.update(() => $insertPrompt(prompt, point), { tag: HISTORY_PUSH_TAG, discrete: true });
  }

  return (
    <div className="ox-writing-prompts">
      <button
        ref={trigger}
        type="button"
        className={button({ variant: "outline", size: "compact" })}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Writing prompts
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <OxPopover
        open={open}
        anchorEl={trigger.current}
        placement="bottom-end"
        className="ox-prompt-picker"
        onDismiss={() => {
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }}
      >
        <div className="ox-popover-title">Add a section</div>
        {available.map((prompt, index) => (
          <button
            key={prompt.heading}
            type="button"
            className="ox-slash-menu-item"
            autoFocus={index === 0}
            onClick={() => choose(prompt)}
          >
            {prompt.question}
          </button>
        ))}
      </OxPopover>
    </div>
  );
}
