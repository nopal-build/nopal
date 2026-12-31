import { directiveAttrs, isDirectiveNode, parseOxDocument } from "oxmarkdown-core";
import { SKIP, visit } from "unist-util-visit";

// A Guide reads someone else's markdown. Keep ordinary formatting, but
// never activate client-supplied embeds, Vault references or app commands.
export type OnboardingUpload = { id: string; name: string; contentType?: string };
type Media = { file: OnboardingUpload; caption?: string };

export function onboardingDocument(description: string, files: OnboardingUpload[], media?: Map<number, Media>) {
  const doc = parseOxDocument(description);
  visit(doc, (node, index, parent) => {
    if (!parent || index === undefined) return;
    let value: string;
    if (isDirectiveNode(node)) {
      const attrs = directiveAttrs(node);
      if (node.name === "file" && node.type === "leafDirective") {
        const file = files.find(f => f.id === attrs.fileId);
        if (parent === doc && file && isMedia(file)) media?.set(index, { file, caption: attrs.caption });
        value = [file?.name ?? "Attachment unavailable", attrs.caption].filter(Boolean).join(" — ");
      } else {
        value = description.slice(node.position?.start.offset, node.position?.end.offset);
      }
    } else if (node.type === "image" || node.type === "imageReference" || node.type === "html" ||
      ((node.type === "link" || node.type === "definition") && !/^https?:\/\//i.test(node.url))) {
      value = description.slice(node.position?.start.offset, node.position?.end.offset);
    } else return;
    const text = { type: "text" as const, value };
    parent.children[index] = parent.type === "root" || parent.type === "blockquote" || parent.type === "listItem"
      ? { type: "paragraph", children: [text] }
      : text;
    return SKIP;
  });
  return doc;
}

function isMedia(file: OnboardingUpload) {
  return file.contentType?.startsWith("image/") || file.contentType?.startsWith("video/");
}

// Keep media at its place in the brief. Older uploads, including files
// removed from the note, are still shared and belong after the text.
export function onboardingSections(description: string, files: OnboardingUpload[]) {
  const media = new Map<number, Media>();
  const doc = onboardingDocument(description, files, media);
  const sections: (Media | { doc: typeof doc })[] = [];
  const remaining = new Set(files.filter(isMedia));
  let start = 0;
  for (const [index, item] of media) {
    if (index > start) sections.push({ doc: { ...doc, children: doc.children.slice(start, index) } });
    sections.push(item);
    remaining.delete(item.file);
    start = index + 1;
  }
  if (start < doc.children.length) sections.push({ doc: { ...doc, children: doc.children.slice(start) } });
  for (const file of remaining) sections.push({ file });
  return sections;
}
