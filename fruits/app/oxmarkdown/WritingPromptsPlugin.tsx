import { useRef, useState } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createHeadingNode } from "@lexical/rich-text";
import { $createParagraphNode, $createTextNode, $getRoot, $isParagraphNode, HISTORY_PUSH_TAG } from "lexical";
import { button } from "stamps/button.css";
import OxPopover from "./OxPopover";

export type WritingPrompt = { question: string; heading: string; level?: "h2" | "h3" };

/** Append without replacing the writer's selection. Reuse the blank rows
 * MinRowsPlugin pads the document with so the first prompt starts at the top. */
export function $appendPrompt({ heading, level = "h2" }: WritingPrompt) {
  const root = $getRoot();
  const blocks = root.getChildren();
  let index = blocks.length;
  while (index > 0) {
    const last = blocks[index - 1];
    if (!$isParagraphNode(last) || !last.isEmpty()) break;
    index--;
  }
  const title = $createHeadingNode(level).append($createTextNode(heading));
  const answer = $createParagraphNode();
  root.splice(index, Math.min(2, blocks.length - index), [title, answer]);
  answer.selectStart();
}

export default function WritingPromptsPlugin({ prompts }: { prompts: readonly WritingPrompt[] }) {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  function choose(prompt: WritingPrompt) {
    setOpen(false);
    // Focus inside the tap event so a phone can bring up the keyboard.
    editor.getRootElement()?.focus({ preventScroll: true });
    editor.update(() => $appendPrompt(prompt), { tag: HISTORY_PUSH_TAG, discrete: true });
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
        {prompts.map((prompt, index) => (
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
