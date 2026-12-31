import { directiveAttrs, isDirectiveNode, parseOxDocument } from "oxmarkdown-core";
import { SKIP, visit } from "unist-util-visit";

// A Guide reads someone else's markdown. Keep ordinary formatting, but
// never activate client-supplied embeds, Vault references or app commands.
// Actual download links come from the verified upload list below the brief.
export function onboardingDocument(description: string, files: { id: string; name: string }[]) {
  const doc = parseOxDocument(description);
  visit(doc, (node, index, parent) => {
    if (!parent || index === undefined) return;
    let value: string;
    if (isDirectiveNode(node)) {
      const attrs = directiveAttrs(node);
      if (node.name === "file" && node.type === "leafDirective") {
        const file = files.find(f => f.id === attrs.fileId);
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
