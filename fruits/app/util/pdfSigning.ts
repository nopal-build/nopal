export const consent = "I agree to sign this document electronically.";
export const tools = [
  "Signature",
  "Draw",
  "Initials",
  "Text",
  "Date",
  "Check",
] as const;
export type Tool = (typeof tools)[number];
export type Mark = {
  kind: Tool;
  image: string;
  page: number;
  // Fractions of the visible page, measured from its displayed top left.
  x: number;
  y: number;
  width: number;
  height: number;
};

export function isPdf(file: { name: string; content_type: string }) {
  return file.content_type === "application/pdf" || /\.pdf$/i.test(file.name);
}

export function isSignature(mark: Mark) {
  return mark.kind === "Signature" || mark.kind === "Draw";
}

export function placeNewMark(mark: Mark, existing: Mark[]): Mark {
  const x = (1 - mark.width) / 2;
  const center = (1 - mark.height) / 2;
  const nearby = existing.filter(
    (m) => m.page === mark.page && m.x < x + mark.width && m.x + m.width > x,
  );
  const candidates = [
    center,
    ...nearby.flatMap((m) => [m.y + m.height + 0.01, m.y - mark.height - 0.01]),
  ];
  const y = candidates.find(
    (top) =>
      top >= 0 &&
      top + mark.height <= 1 &&
      nearby.every((m) => top >= m.y + m.height || top + mark.height <= m.y),
  );
  return { ...mark, x, y: y ?? center };
}

export function fit(mark: Mark, scale = 1): Mark {
  const factor = Math.min(scale, 1 / mark.width, 1 / mark.height);
  const width = mark.width * factor;
  const height = mark.height * factor;
  return {
    ...mark,
    width,
    height,
    x: Math.max(0, Math.min(1 - width, mark.x)),
    y: Math.max(0, Math.min(1 - height, mark.y)),
  };
}
