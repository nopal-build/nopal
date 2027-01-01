export type FieldBox = {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
};
export type Slot = FieldBox & { email: string; dateField?: FieldBox };

export function signatureAt(
  page: number,
  centerX: number,
  centerY: number,
): FieldBox {
  const width = 0.34;
  const height = 0.075;
  return {
    page,
    width,
    height,
    x: Math.max(0, Math.min(centerX - width / 2, 1 - width)),
    y: Math.max(0, Math.min(centerY - height / 2, 1 - height)),
  };
}

export function signingDate(instant: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

export type RequestStatus = {
  id: string;
  name: string;
  state: "pending" | "completed" | "cancelled";
  createdAt: string;
  signers: {
    email: string;
    signedAt: string | null;
    expiresAt: string;
    failed: boolean;
  }[];
  deliveryFailed: boolean;
  copyId: string | null;
};
export const maxSigners = 12;
export const maxRequestBytes = 10 * 1024 * 1024;
export function validMailbox(value: string) {
  return (
    typeof value === "string" &&
    value.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value)
  );
}
function overlaps(a: FieldBox, b: FieldBox) {
  // Normalized coordinates can differ by a rounding error at a shared edge.
  return (
    a.page === b.page &&
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1e-6 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1e-6
  );
}

export function overlapHighlights(slots: Slot[], active?: FieldBox) {
  const fields = slots.flatMap((s) => (s.dateField ? [s, s.dateField] : [s]));
  const highlights = new Set<FieldBox>();
  fields.forEach((field, i) => {
    for (const other of fields.slice(0, i)) {
      // Highlight the moving field, or the later field for an unresolved pair.
      if (overlaps(field, other))
        highlights.add(other === active ? other : field);
    }
  });
  return highlights;
}

export function slotError(slots: Slot[], pages: number) {
  if (!Array.isArray(slots) || !slots.length || slots.length > maxSigners)
    return "Add between 1 and 12 signers.";
  const emails = new Set<string>();
  const fields: { box: FieldBox; label: string }[] = [];
  for (const slot of slots) {
    if (!slot || !validMailbox(slot.email))
      return "Enter a valid email address for each signer.";
    const email = slot.email.toLowerCase();
    if (emails.has(email)) return "Use a different email for each signer.";
    emails.add(email);
    fields.push({ box: slot, label: `signature for ${email}` });
    if (slot.dateField !== undefined) {
      if (!slot.dateField || typeof slot.dateField !== "object")
        return "Invalid date field.";
      fields.push({ box: slot.dateField, label: `date for ${email}` });
    }
  }
  for (const [index, { box, label }] of fields.entries()) {
    const { page, x, y, width, height } = box;
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > pages ||
      ![x, y, width, height].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      width < 0.05 ||
      height < 0.015 ||
      width + x > 1.000001 ||
      height + y > 1.000001
    )
      return "Place each signature and date inside a page.";
    const overlap = fields
      .slice(0, index)
      .find((other) => overlaps(box, other.box));
    if (overlap)
      return `On page ${page}, the ${label} overlaps the ${overlap.label}. Move them apart before sending.`;
  }
  return "";
}
