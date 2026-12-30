import { PageRail } from "stamps/PageRail";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { semanticColors } from "stamps/tokens";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";

export function usePdf(url: string, token?: string) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [hash, setHash] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let destroy: (() => void) | undefined;
    async function load() {
      const response = await fetch(url, {
        signal: controller.signal,
        ...(token
          ? {
              headers: { Authorization: "Bearer " + token },
              credentials: "omit",
              referrerPolicy: "no-referrer",
              redirect: "error",
            }
          : {}),
      });
      if (!response.ok) {
        setError((await response.json()).error || "Unable to open PDF.");
        return;
      }
      const data = await response.arrayBuffer();
      const lib = await import("pdfjs-dist");
      if (controller.signal.aborted) return;
      lib.GlobalWorkerOptions.workerSrc = workerUrl;
      const task = lib.getDocument({ data, isEvalSupported: false });
      destroy = () => void task.destroy();
      const doc = await task.promise;
      if (!controller.signal.aborted) {
        setHash(response.headers.get("X-Source-Hash") ?? "");
        setPdf(doc);
      }
    }
    load().catch(() => {
      if (!controller.signal.aborted)
        setError("Cannot preview this PDF. Try an unencrypted copy.");
    });
    return () => {
      controller.abort();
      destroy?.();
    };
  }, [url, token]);
  return { pdf, error, hash };
}

function Paper({
  pdf,
  page,
  thumb = false,
}: {
  pdf: PDFDocumentProxy;
  page: number;
  thumb?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    let generation = 0;
    let cancel: (() => void) | undefined;
    async function render(id: number) {
      const p = await pdf.getPage(page);
      if (id !== generation) return;
      const view = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({
        scale: Math.min(
          (thumb ? 180 : 1800) / view.width,
          (thumb ? 280 : 3000) / view.height,
        ),
      });
      el.width = viewport.width;
      el.height = viewport.height;
      const task = p.render({ canvas: el, viewport });
      cancel = () => task.cancel();
      await task.promise;
    }
    // Allocate full resolution canvases only around the scroll window.
    const observer = new IntersectionObserver(
      ([entry]) => {
        const id = ++generation;
        cancel?.();
        if (entry.isIntersecting)
          void render(id).catch(() => {
            if (id === generation) setFailed(true);
          });
        else el.width = el.height = 0;
      },
      { root: el.closest("[data-pdf-scroll],nav"), rootMargin: "500px 0px" },
    );
    observer.observe(el);
    return () => {
      generation++;
      observer.disconnect();
      cancel?.();
    };
  }, [pdf, page, thumb]);
  return failed ? (
    <span role="alert">Page {page} unavailable</span>
  ) : (
    <canvas
      ref={ref}
      aria-label={thumb ? undefined : `PDF page ${page}`}
      style={{
        width: "100%",
        height: "100%",
        display: "block",
        background: "white",
      }}
    />
  );
}

export const row = sprinkles({
  display: "flex",
  alignItems: "center",
  gap: 2,
  flexWrap: "wrap",
});
export const stack = sprinkles({
  display: "flex",
  flexDirection: "column",
  gap: 3,
});
export const small = button({ variant: "outline", size: "compact" });
export const primary = button({ variant: "primary", size: "compact" });
export function PdfViewer({
  pdf,
  overlay,
  onPage,
  jump,
}: {
  pdf: PDFDocumentProxy;
  overlay?: (page: number, ratio: number) => ReactNode;
  onPage?: (page: number, ratio: number) => void;
  jump?: { page: number; y?: number };
}) {
  const [ratios, setRatios] = useState<number[]>([]);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const [rail, setRail] = useState(true);
  const scroll = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stopped = false;
    async function measure() {
      const sizes: number[] = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        if (stopped) return;
        const view = (await pdf.getPage(i)).getViewport({ scale: 1 });
        sizes.push(view.width / view.height);
      }
      if (!stopped) setRatios(sizes);
    }
    void measure().catch(() => {
      if (!stopped) setError(true);
    });
    return () => {
      stopped = true;
    };
  }, [pdf]);
  function go(n: number, y = 0) {
    const root = scroll.current;
    const el = root?.children[n - 1] as HTMLElement | undefined;
    if (!root || !el) return;
    root.scrollTop =
      el.offsetTop + Math.max(0, y * el.offsetHeight - root.clientHeight / 2);
    setPage(n);
  }
  useEffect(() => {
    if (jump && ratios.length) go(jump.page, jump.y);
  }, [jump, ratios]);
  useEffect(() => {
    if (ratios.length) onPage?.(page, ratios[page - 1]);
  }, [page, ratios, rail, onPage]);
  if (error) return <p role="alert">Unable to open these pages.</p>;
  if (!ratios.length) return <p>Preparing pages…</p>;
  return (
    <div className={stack} style={{ minWidth: 0 }}>
      <div className={row}>
        <button
          className={small}
          aria-expanded={rail}
          onClick={() => setRail(!rail)}
        >
          {rail ? "Hide pages" : "Show pages"}
        </button>
        <span className={textSize.sm}>
          Page {page} of {pdf.numPages}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          height: "min(72dvh, 1050px)",
          gap: 8,
          background: semanticColors.surfaceInset,
          border: "1px solid " + semanticColors.surfaceBorder,
          borderRadius: 6,
          overflow: "hidden",
        }}
      >
        {rail && (
          <PageRail
            label="PDF pages"
            count={ratios.length}
            current={page}
            onSelect={go}
            preview={(n) => (
              <span
                style={{ display: "block", aspectRatio: String(ratios[n - 1]) }}
              >
                <Paper pdf={pdf} page={n} thumb />
              </span>
            )}
          />
        )}
        <div
          ref={scroll}
          data-pdf-scroll=""
          tabIndex={0}
          aria-label="Document pages"
          style={{
            position: "relative",
            flex: 1,
            minWidth: 0,
            overflowY: "auto",
            overscrollBehavior: "contain",
          }}
          onScroll={(e) => {
            const root = e.currentTarget;
            const target = root.scrollTop + root.clientHeight * 0.36;
            let n = 1;
            while (
              n < ratios.length &&
              (root.children[n] as HTMLElement).offsetTop <= target
            )
              n++;
            if (
              root.scrollTop > 0 &&
              root.scrollHeight - root.scrollTop <= root.clientHeight + 1
            )
              n = ratios.length;
            setPage(n);
          }}
        >
          {ratios.map((r, i) => (
            <div
              key={i}
              style={{
                position: "relative",
                aspectRatio: String(r),
                marginBottom: 12,
                background: "white",
              }}
            >
              <Paper pdf={pdf} page={i + 1} />
              {overlay?.(i + 1, r)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
