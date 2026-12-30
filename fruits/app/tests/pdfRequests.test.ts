import { describe, it, expect } from "vitest";
import {
  overlapHighlights,
  signatureAt,
  signingDate,
  slotError,
  type Slot,
} from "../util/pdfRequests";
const a: Slot = {
  email: "one@example.com",
  page: 1,
  x: 0.1,
  y: 0.2,
  width: 0.3,
  height: 0.1,
};
const b = { ...a, email: "two@example.com" };
describe("PDF recipients", () => {
  it("centers a signature on the clicked page and keeps edge clicks inside it", () => {
    const box = signatureAt(3, 0.6, 0.75);
    expect(box.page).toBe(3);
    expect(box.x + box.width / 2).toBeCloseTo(0.6);
    expect(box.y + box.height / 2).toBeCloseTo(0.75);
    expect(signatureAt(1, 0, 0)).toMatchObject({ x: 0, y: 0 });
    const corner = signatureAt(2, 1, 1);
    expect(corner.x + corner.width).toBeCloseTo(1);
    expect(corner.y + corner.height).toBeCloseTo(1);
  });
  it("accepts independent signers on different pages or non-overlapping fields", () => {
    expect(slotError([a, { ...b, page: 2 }], 2)).toBe("");
    expect(slotError([a, { ...b, y: 0.6 }], 1)).toBe("");
  });
  it("allows adjacent fields even when their shared edge rounds differently", () => {
    expect(slotError([a, { ...b, y: 0.3 }], 1)).toBe("");
    expect(slotError([a, { ...b, y: 0.299 }], 1)).toMatch(/overlap/);
  });
  it("highlights only the moving signature or date until the overlap clears", () => {
    const dateField = { page: 1, x: 0.15, y: 0.2, width: 0.15, height: 0.05 };
    const signer = { ...b, page: 2, dateField };
    expect([...overlapHighlights([a, signer], a)]).toEqual([a]);
    expect([...overlapHighlights([a, signer], dateField)]).toEqual([dateField]);
    const moved = { ...a, y: 0.5 };
    expect(overlapHighlights([moved, signer], moved).size).toBe(0);
  });
  it("identifies both overlapping fields and their page", () => {
    const dateField = { page: 2, x: 0.1, y: 0.2, width: 0.15, height: 0.05 };
    expect(
      slotError(
        [
          { ...a, dateField },
          { ...b, page: 2 },
        ],
        2,
      ),
    ).toContain(
      "page 2, the signature for two@example.com overlaps the date for one@example.com",
    );
  });
  it("rejects overlaps and duplicate mailboxes", () => {
    expect(slotError([a, b], 1)).toMatch(/overlap/);
    expect(slotError([a, { ...b, email: a.email.toUpperCase() }], 1)).toMatch(
      /different/,
    );
  });
  it("checks dates against the page and every other field", () => {
    const dateField = { page: 1, x: 0.55, y: 0.2, width: 0.15, height: 0.05 };
    expect(
      slotError(
        [
          { ...a, dateField },
          { ...b, page: 2 },
        ],
        2,
      ),
    ).toBe("");
    expect(
      slotError([{ ...a, dateField: { ...dateField, x: 0.12 } }], 1),
    ).toMatch(/overlap/);
    expect(
      slotError(
        [
          { ...a, dateField },
          { ...b, x: 0.5 },
        ],
        1,
      ),
    ).toMatch(/overlap/);
    expect(
      slotError([{ ...a, dateField: { ...dateField, page: 2 } }], 1),
    ).toMatch(/inside/);
  });
  it("uses the local calendar date at signing time", () => {
    const instant = new Date("2026-12-31T01:00:00Z");
    expect(signingDate(instant, "America/Phoenix")).toBe("12/30/2026");
    expect(signingDate(instant, "UTC")).toBe("12/31/2026");
  });
  it.each([
    { page: 0 },
    { page: 1.5 },
    { page: 2 },
    { x: -1 },
    { y: NaN },
    { width: 0 },
    { height: 1 },
    { email: "a@b.com, b@c.com" },
    { email: "one@example.com\r\nCC:other@example.com" },
  ])("rejects invalid slot %o", (change) => {
    expect(slotError([{ ...a, ...change }], 1)).not.toBe("");
  });
});
