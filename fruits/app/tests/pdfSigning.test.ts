import { describe, expect, it } from "vitest";
import { degrees, PDFDocument, PDFName } from "pdf-lib";
import { fit, placeNewMark, type Mark } from "../util/pdfSigning";
import { placement, signPdf } from "../util/pdfSigning.server";

const mark: Mark = {
  kind: "Signature",
  image: "",
  page: 2,
  x: 0.2,
  y: 0.3,
  width: 0.25,
  height: 0.1,
};

describe("Vault PDF signing", () => {
  it.each([
    [0, 90, 380, 100, 60],
    [90, 170, 140, 150, 40],
    [180, 330, 260, 100, 60],
    [270, 250, 500, 150, 40],
  ])(
    "places an image on a cropped page rotated %i degrees",
    async (angle, x, y, width, height) => {
      const doc = await PDFDocument.create();
      const page = doc.addPage();
      page.setCropBox(10, 20, 400, 600);
      page.setRotation(degrees(angle));
      expect(placement(page, mark)).toEqual({
        x,
        y,
        width,
        height,
        rotate: degrees(angle),
      });
    },
  );

  it("adds fields without covering a signature on the same page", () => {
    const first = placeNewMark(mark, []);
    const date = placeNewMark({ ...mark, kind: "Date" }, [first]);
    expect(date.y).toBeGreaterThan(first.y + first.height);
    expect(placeNewMark({ ...mark, page: 1 }, [first]).y).toBe(first.y);
  });

  it("keeps resized fields entirely on the paper", () => {
    expect(fit({ ...mark, x: 1, y: -1 }, 2)).toMatchObject({
      x: 0.5,
      y: 0,
      width: 0.5,
      height: 0.2,
    });
  });

  it("writes only the requested page to a separate, readable PDF", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.addPage();
    const bytes = Buffer.from(await doc.save());
    const original = Buffer.from(bytes);
    const image = "40:10:" + Buffer.alloc(400, 255).toString("base64");
    const signed = await PDFDocument.load(
      await signPdf(bytes, [{ ...mark, image }]),
    );
    expect(bytes.equals(original)).toBe(true);
    expect(signed.getPageCount()).toBe(2);
    expect(signed.getPage(0).node.Contents()).toBeUndefined();
    expect(signed.getPage(1).node.Contents()).toBeDefined();
    doc.catalog.set(PDFName.of("ByteRange"), doc.context.obj([0, 1, 2, 3]));
    await expect(
      signPdf(Buffer.from(await doc.save()), [{ ...mark, image }]),
    ).rejects.toThrow(/digitally signed/);
  });

  it("rejects missing signatures, out-of-page fields and invalid images", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const bytes = Buffer.from(await doc.save());
    await expect(signPdf(bytes, [{ ...mark, kind: "Date" }])).rejects.toThrow(
      /signature/,
    );
    await expect(signPdf(bytes, [mark])).rejects.toThrow(/Invalid field/);
    await expect(
      signPdf(bytes, [
        { ...mark, page: 1, x: 0.9, image: "data:image/png;base64,AAAA" },
      ]),
    ).rejects.toThrow(/Invalid field/);
    await expect(
      signPdf(bytes, [
        { ...mark, page: 1, image: "data:image/png;base64,AAAA" },
      ]),
    ).rejects.toThrow(/Invalid ink/);
  });
});
