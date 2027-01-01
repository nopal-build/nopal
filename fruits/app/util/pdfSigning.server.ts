import {
  degrees,
  drawImage,
  PDFDict,
  PDFDocument,
  PDFName,
  StandardFonts,
  rgb,
  type PDFPage,
} from "pdf-lib";
import { isSignature, tools, type Mark } from "./pdfSigning";
import type { FieldBox } from "./pdfRequests";

// PDF.js displays the intersection of CropBox and MediaBox, after rotation.
// pdf-lib draws from the bottom left in unrotated PDF user space.
export function placement(page: PDFPage, mark: FieldBox) {
  const a = page.getMediaBox(),
    b = page.getCropBox();
  const left = Math.max(a.x, b.x),
    bottom = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const top = Math.min(a.y + a.height, b.y + b.height);
  const w = right - left,
    h = top - bottom;
  if (w <= 0 || h <= 0) throw new Error("Invalid page size");
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const size = {
    width: mark.width * (angle % 180 ? h : w),
    height: mark.height * (angle % 180 ? w : h),
    rotate: degrees(angle),
  };
  const x = mark.x,
    y = mark.y + mark.height;
  switch (angle) {
    case 0:
      return { ...size, x: left + x * w, y: top - y * h };
    case 90:
      return { ...size, x: left + y * w, y: bottom + x * h };
    case 180:
      return { ...size, x: right - x * w, y: bottom + y * h };
    case 270:
      return { ...size, x: right - y * w, y: top - x * h };
    default:
      throw new Error("Unsupported rotation");
  }
}

export async function loadSignable(bytes: Buffer) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  // Rewriting a certified PDF would invalidate its existing signature.
  if (
    pdf.context
      .enumerateIndirectObjects()
      .some(
        ([, obj]) => obj instanceof PDFDict && obj.has(PDFName.of("ByteRange")),
      )
  ) {
    throw new Error("Already digitally signed");
  }
  return pdf;
}

// A PDF soft mask has one opacity byte per sample. Reject malformed or empty
// fields before accepting a signature, including when other signers are pending.
export function readInk(value: string) {
  if (typeof value !== "string" || value.length > 480000)
    throw Error("Invalid ink");
  const [w, h, data, extra] = value.split(":");
  const width = Number(w),
    height = Number(h);
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 352000 ||
    !data ||
    extra !== undefined
  )
    throw Error("Invalid ink");
  const alpha = Buffer.from(data, "base64");
  if (alpha.length !== width * height || !alpha.some((sample) => sample > 32))
    throw Error("Invalid ink");
  return { width, height, alpha };
}

export async function signPdf(
  bytes: Buffer,
  marks: Mark[],
  contain = false,
  dates: { box: FieldBox; text: string }[] = [],
) {
  if (!Array.isArray(marks) || marks.length > 50 || !marks.some(isSignature)) {
    throw new Error("A signature is required");
  }
  const pdf = await loadSignable(bytes);
  for (const mark of marks) {
    const { page, x, y, width, height, image } = mark;
    if (
      !tools.includes(mark.kind) ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > pdf.getPageCount() ||
      ![x, y, width, height].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      width <= 0 ||
      height <= 0 ||
      x + width > 1.000001 ||
      y + height > 1.000001
    )
      throw new Error("Invalid field");
    const ink = readInk(image);
    const target = pdf.getPage(page - 1);
    const context = pdf.context;
    const attrs = {
      Type: "XObject",
      Subtype: "Image",
      Width: ink.width,
      Height: ink.height,
      BitsPerComponent: 8,
    };
    const mask = context.register(
      context.flateStream(ink.alpha, { ...attrs, ColorSpace: "DeviceGray" }),
    );
    const color = Buffer.alloc(
      ink.width * ink.height * 3,
      Buffer.from([24, 36, 68]),
    );
    const ref = context.register(
      context.flateStream(color, {
        ...attrs,
        ColorSpace: "DeviceRGB",
        SMask: mask,
      }),
    );
    const name = target.node.newXObject("Image", ref);
    let box = mark;
    if (contain) {
      // Match the guest preview's object-fit: contain, including rotated pages.
      const size = placement(target, mark);
      const scale = Math.min(size.width / ink.width, size.height / ink.height);
      const fitted = { width: ink.width * scale, height: ink.height * scale };
      const width = (mark.width * fitted.width) / size.width;
      const height = (mark.height * fitted.height) / size.height;
      box = {
        ...mark,
        width,
        height,
        x: x + (mark.width - width) / 2,
        y: y + (mark.height - height) / 2,
      };
    }
    target.pushOperators(
      ...drawImage(name, {
        ...placement(target, box),
        xSkew: degrees(0),
        ySkew: degrees(0),
      }),
    );
  }
  if (dates.length) {
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    for (const { box, text } of dates) {
      const page = pdf.getPage(box.page - 1);
      const { width, height } = placement(page, box);
      const size = Math.min(
        height * 0.8,
        width / font.widthOfTextAtSize(text, 1),
      );
      // Position the baseline in displayed page coordinates before applying rotation.
      const baseline = placement(page, {
        ...box,
        x:
          box.x +
          (box.width * (1 - font.widthOfTextAtSize(text, size) / width)) / 2,
        height: box.height * (0.5 + (0.35 * size) / height),
      });
      page.drawText(text, {
        font,
        size,
        x: baseline.x,
        y: baseline.y,
        rotate: baseline.rotate,
        color: rgb(24 / 255, 36 / 255, 68 / 255),
      });
    }
  }
  return Buffer.from(await pdf.save({ updateFieldAppearances: false }));
}
