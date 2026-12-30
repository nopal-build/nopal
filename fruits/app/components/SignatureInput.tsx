import { useEffect, useRef } from "react";
import SignaturePad from "signature_pad";
import { sprinkles } from "stamps/sprinkles.css";
import { button } from "stamps/button.css";
export function Drawing({
  onChange,
}: {
  onChange: (value: string, aspect: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<SignaturePad>();
  useEffect(() => {
    const el = canvas.current!;
    const signature = new SignaturePad(el, { penColor: "#182444" });
    pad.current = signature;
    const resize = () => {
      el.width = el.clientWidth * 2;
      el.height = el.clientHeight * 2;
      el.getContext("2d")!.scale(2, 2);
      signature.clear();
      onChange("", 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    signature.addEventListener("endStroke", () =>
      onChange(signature.toDataURL(), el.width / el.height),
    );
    return () => {
      observer.disconnect();
      signature.off();
    };
  }, [onChange]);
  return (
    <div
      className={sprinkles({
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 2,
      })}
    >
      <canvas
        ref={canvas}
        aria-label="Draw your signature"
        style={{
          width: "min(100%, 360px)",
          height: 110,
          background: "white",
          outline: "1px solid #aaa",
        }}
      />
      <button
        className={button({ variant: "outline", size: "compact" })}
        onClick={() => {
          pad.current?.clear();
          onChange("", 0);
        }}
      >
        Clear
      </button>
    </div>
  );
}

// Only the opacity of our single-color ink is needed by the PDF. Send fixed-size
// samples, not an image file that would need a server-side media decoder.
export async function signatureInk(preview: string) {
  const image = new Image();
  image.src = preview;
  await image.decode();
  const canvas = document.createElement("canvas");
  const width = (canvas.width = image.naturalWidth);
  const height = (canvas.height = image.naturalHeight);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  let alpha = "";
  for (let i = 3; i < data.length; i += 4)
    alpha += String.fromCharCode(data[i]);
  return `${width}:${height}:${btoa(alpha)}`;
}

// Rasterize once so the preview and saved mark use identical glyphs, even for non-Latin names.
export function textImage(text: string, signature: boolean) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = signature ? "italic 56px cursive" : "48px sans-serif";
  ctx.font = font;
  canvas.width = Math.min(4000, Math.ceil(ctx.measureText(text).width) + 32);
  canvas.height = 88;
  ctx.font = font;
  ctx.fillStyle = "#182444";
  ctx.fillText(text, 16, 62, canvas.width - 32);
  return { image: canvas.toDataURL(), aspect: canvas.width / canvas.height };
}
