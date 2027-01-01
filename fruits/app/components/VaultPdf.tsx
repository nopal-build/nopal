import { useCallback, useRef, useState } from "react";
import { Drawing, signatureInk, textImage } from "./SignatureInput";
import { PdfViewer, usePdf, small, row, stack, primary } from "./PdfViewer";
import { PdfRequests } from "./PdfRequests";
import { Checkbox } from "stamps/Checkbox";
import { Select } from "stamps/Select";
import { Input } from "stamps/Input";
import { button } from "stamps/button.css";
import type { FileRef } from "robustness-core/data/vault.types";
import {
  consent,
  fit,
  isSignature,
  placeNewMark,
  tools,
  type Mark,
  type Tool,
} from "../util/pdfSigning";

export function VaultPdf({
  file,
  writable,
  onSaved,
}: {
  file: FileRef;
  writable: boolean;
  onSaved: (id: string) => void;
}) {
  const url = `/api/vault/pdf/${encodeURIComponent(file._id)}`;
  const { pdf, hash, error: loadError } = usePdf(url);
  const [page, setPage] = useState(1);
  const [ratio, setRatio] = useState(0);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<Tool>("Signature");
  const [text, setText] = useState("");
  const [drawing, setDrawing] = useState("");
  const aspectRef = useRef(0);
  const recordDrawing = useCallback((image: string, aspect: number) => {
    aspectRef.current = aspect;
    setDrawing(image);
  }, []);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [selected, setSelected] = useState(-1);
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);

  const drag = useRef<{ x: number; y: number; index: number }>();

  const setCurrent = useCallback((n: number, r: number) => {
    setPage(n);
    setRatio(r);
  }, []);
  const [preparing, setPreparing] = useState(false);
  function change(next: Mark[]) {
    setMarks(next);
    setAgreed(false);
    setError("");
  }
  function update(index: number, mark: Mark) {
    change(marks.map((m, i) => (i === index ? mark : m)));
  }
  function add() {
    const { image, aspect } =
      kind === "Draw"
        ? {
            image: drawing,
            aspect: aspectRef.current,
          }
        : textImage(text.trim(), kind === "Signature");
    const height = kind === "Draw" ? 0.085 : 0.045;
    const width = (height * aspect) / ratio;
    const mark = fit(
      { kind, image, page, width, height, x: 0, y: 0 },
      Math.min(1, 0.8 / width),
    );
    change([...marks, placeNewMark(mark, marks)]);
    setSelected(marks.length);
  }
  async function save() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hash,
          folder: file.folder_id,
          consent: agreed ? consent : null,
          marks: await Promise.all(
            marks.map(async (mark) => ({
              ...mark,
              image: await signatureInk(mark.image),
            })),
          ),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.id)
        throw new Error(data.error || "Could not save the signed copy.");
      onSaved(data.id);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Save failed. Please try again.",
      );
      setSaving(false);
    }
  }
  const btn = small;
  const receipt = file.pdf_signing;
  const active = marks[selected];
  return (
    <section
      className={stack}
      style={{ minWidth: 0, width: "100%" }}
      aria-label="PDF viewer"
    >
      {receipt && receipt.signed_hash === file.content_hash && (
        <p>
          Electronically signed ·{" "}
          {new Date(receipt.signed_at).toLocaleDateString()}
        </p>
      )}
      {(loadError || error) && <p role="alert">{loadError || error}</p>}
      {!pdf ? (
        !loadError && "Opening PDF…"
      ) : (
        <>
          {writable && !editing && (
            <PdfRequests
              pdf={pdf}
              file={file}
              hash={hash}
              preparing={preparing}
              setPreparing={setPreparing}
              onSaved={onSaved}
              self={
                <button
                  className={primary}
                  disabled={!ratio || !hash}
                  onClick={() => setEditing(true)}
                >
                  Sign myself
                </button>
              }
            />
          )}
          {editing && (
            <fieldset
              disabled={saving}
              className={stack}
              style={{ minWidth: 0 }}
            >
              <div className={row}>
                <Select
                  label="Field type"
                  name="pdf-field-type"
                  hideLabel
                  size="small"
                  options={tools.map((t) => ({
                    value: t,
                    label: t === "Draw" ? "Draw signature" : t,
                  }))}
                  value={kind}
                  onChange={(e) => {
                    const tool = e.target.value as Tool;
                    setKind(tool);
                    setDrawing("");
                    setText(
                      tool === "Date"
                        ? new Date().toLocaleDateString()
                        : tool === "Check"
                          ? "✓"
                          : "",
                    );
                  }}
                />
                {kind !== "Draw" && kind !== "Check" && (
                  <Input
                    size="small"
                    name="pdf-text"
                    hideLabel
                    value={text}
                    label={kind}
                    placeholder={
                      kind === "Signature" ? "Type your full name" : kind
                    }
                    onChange={(e) => setText(e.target.value.slice(0, 100))}
                  />
                )}
                <button
                  className={btn}
                  disabled={
                    !ratio ||
                    marks.length >= 50 ||
                    !(kind === "Draw" ? drawing : text.trim())
                  }
                  onClick={add}
                >
                  Add to page
                </button>
              </div>
              {kind === "Draw" && <Drawing onChange={recordDrawing} />}
              <div className={row}>
                Drag fields or use arrow keys to position.
                {active && (
                  <>
                    <button
                      className={btn}
                      disabled={active.height < 0.012}
                      onClick={() => update(selected, fit(active, 0.9))}
                    >
                      Smaller
                    </button>
                    <button
                      className={btn}
                      onClick={() => update(selected, fit(active, 1.1))}
                    >
                      Larger
                    </button>
                    <button
                      className={btn}
                      onClick={() => {
                        change(marks.filter((_, i) => i !== selected));
                        setSelected(-1);
                      }}
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
              <p className="subtle-text">
                The original stays unchanged. The signed copy will be visible to
                people with access to this folder.
              </p>
              <div className={row}>
                <Checkbox
                  label={consent}
                  checked={agreed}
                  disabled={!marks.some(isSignature)}
                  onChange={setAgreed}
                />
                <button
                  className={button({ variant: "primary", size: "compact" })}
                  disabled={!writable || !agreed || !ratio}
                  onClick={save}
                >
                  {saving ? "Saving…" : "Save signed copy"}
                </button>
                <button
                  className={btn}
                  onClick={() => {
                    change([]);
                    setEditing(false);
                    setSelected(-1);
                    setText("");
                    setKind("Signature");
                    setDrawing("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </fieldset>
          )}
          {(!preparing || !writable) && (
            <PdfViewer
              pdf={pdf}
              onPage={setCurrent}
              overlay={(page) =>
                marks.map(
                  (m, i) =>
                    m.page === page && (
                      <button
                        key={i}
                        autoFocus={i === selected}
                        disabled={saving}
                        aria-label={`${m.kind} ${i + 1}`}
                        onFocus={() => setSelected(i)}
                        style={{
                          position: "absolute",
                          left: `${100 * m.x}%`,
                          top: `${100 * m.y}%`,
                          width: `${100 * m.width}%`,
                          height: `${100 * m.height}%`,
                          padding: 0,
                          border: 0,
                          background: "transparent",
                          cursor: "move",
                          touchAction: "none",
                          outline:
                            i === selected
                              ? "2px solid #79569b"
                              : "1px dashed #888",
                        }}
                        onKeyDown={(e) => {
                          if (
                            ![
                              "ArrowLeft",
                              "ArrowRight",
                              "ArrowUp",
                              "ArrowDown",
                            ].includes(e.key)
                          )
                            return;
                          e.preventDefault();
                          update(
                            i,
                            fit({
                              ...m,
                              x:
                                m.x +
                                (e.key === "ArrowLeft"
                                  ? -0.002
                                  : e.key === "ArrowRight"
                                    ? 0.002
                                    : 0),
                              y:
                                m.y +
                                (e.key === "ArrowUp"
                                  ? -0.002
                                  : e.key === "ArrowDown"
                                    ? 0.002
                                    : 0),
                            }),
                          );
                        }}
                        onPointerDown={(e) => {
                          const box = e.currentTarget.getBoundingClientRect();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          drag.current = {
                            x: e.clientX - box.left,
                            y: e.clientY - box.top,
                            index: i,
                          };
                          setSelected(i);
                        }}
                        onLostPointerCapture={() => {
                          drag.current = undefined;
                        }}
                        onPointerMove={(e) => {
                          const start = drag.current;
                          if (
                            !start ||
                            start.index !== i ||
                            !e.currentTarget.hasPointerCapture(e.pointerId)
                          )
                            return;
                          const rect =
                            e.currentTarget.parentElement!.getBoundingClientRect();
                          update(
                            i,
                            fit({
                              ...m,
                              x: (e.clientX - rect.left - start.x) / rect.width,
                              y: (e.clientY - rect.top - start.y) / rect.height,
                            }),
                          );
                        }}
                      >
                        <img
                          draggable={false}
                          src={m.image}
                          alt=""
                          style={{ width: "100%", height: "100%" }}
                        />
                      </button>
                    ),
                )
              }
            />
          )}
        </>
      )}
    </section>
  );
}
