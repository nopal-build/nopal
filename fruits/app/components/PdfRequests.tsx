import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Input } from "stamps/Input";
import { Modal } from "stamps/Modal";
import { Checkbox } from "stamps/Checkbox";
import { Surface } from "stamps/Surface";
import { colors, palette, semanticColors } from "stamps/tokens";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import type { FileRef } from "robustness-core/data/vault.types";
import {
  signatureAt,
  maxSigners,
  maxRequestBytes,
  slotError,
  overlapHighlights,
  validMailbox,
  type RequestStatus,
  type Slot,
  type FieldBox,
} from "../util/pdfRequests";
import { PdfViewer, primary, small, row, stack } from "./PdfViewer";

const panel = stack + " " + sprinkles({ p: 3 }) + " " + textSize.sm;
// Reserve red for overlapping fields, never a signer identity.
const accents = [
  colors.purple,
  colors.green,
  palette.moonlight[600],
  colors.purpleLight,
  colors.pink,
  colors.greenLight,
];
const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));
function resize(s: FieldBox, factor: number) {
  const width = Math.max(0.05, Math.min(0.95, s.width * factor)),
    height = Math.max(0.015, Math.min(0.6, s.height * factor));
  return {
    ...s,
    width,
    height,
    x: clamp(s.x, 1 - width),
    y: clamp(s.y, 1 - height),
  };
}

export function PdfRequests({
  pdf,
  file,
  hash,
  preparing,
  setPreparing,
  self,
  onSaved,
}: {
  pdf: PDFDocumentProxy;
  file: FileRef;
  hash: string;
  preparing: boolean;
  setPreparing: (v: boolean) => void;
  self: ReactNode;
  onSaved: (id: string) => void;
}) {
  const url = "/api/vault/pdf-requests/" + encodeURIComponent(file._id);
  const [requests, setRequests] = useState<RequestStatus[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<FieldBox>();
  const [reviewing, setReviewing] = useState(false);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selected, setSelected] = useState(0);
  const [editingDate, setEditingDate] = useState(false);
  function select(i: number, date = false) {
    setSelected(i);
    setEditingDate(date);
  }
  const [page, current] = useState(1);
  const [jump, go] = useState<{ page: number; y?: number }>();
  const [cancel, setCancel] = useState("");
  const drag = useRef<{ x: number; y: number }>();
  const fetchStatus = useCallback(
    async (body?: object) => {
      setBusy(true);
      setError("");
      try {
        const response = await fetch(
          url,
          body
            ? {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              }
            : {},
        );
        const data = await response.json();
        if (!response.ok)
          throw Error(data.error || "Could not update the request.");
        setRequests(data.requests);
        setCancel("");
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Request failed.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [url],
  );
  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);
  const signer = slots[selected];
  const active = editingDate ? signer?.dateField : signer;
  const issue = slotError(slots, pdf.numPages);
  const conflicts = issue ? overlapHighlights(slots, active) : undefined;
  function change(next: Slot[]) {
    setSlots(next);
    setReviewing(false);
    setError("");
  }
  function move(i: number, s: Slot) {
    change(slots.map((old, j) => (i === j ? s : old)));
  }
  function moveBox(i: number, date: boolean, box: FieldBox) {
    const slot = slots[i];
    move(i, date ? { ...slot, dateField: box } : { ...slot, ...box });
  }
  function moveToPage(index: number, date: boolean) {
    const slot = slots[index];
    const previous = date ? slot?.dateField : slot;
    const box: FieldBox = {
      page,
      x: date ? 0.68 : 0.3,
      y: slot?.y ?? 0.34,
      width: previous?.width ?? (date ? 0.18 : 0.34),
      height: previous?.height ?? (date ? 0.035 : 0.075),
    };
    if (date && slot.page === page) {
      box.x = clamp(slot.x + slot.width + 0.025, 1 - box.width);
      box.y = clamp(slot.y + (slot.height - box.height) / 2, 1 - box.height);
    }
    const rest = slots.filter((_, i) => i !== index);
    for (let step = 0; step < maxSigners; step++) {
      const next = date ? { ...slot, dateField: box } : { ...slot, ...box };
      if (!slotError([...rest, next], pdf.numPages)) break;
      box.y = 0.012 + ((step + 5) % maxSigners) * 0.082;
    }
    moveBox(index, date, box);
    select(index, date);
    go({ page, y: box.y });
  }
  function close() {
    setPreparing(false);
    change([]);
    setPending(undefined);
    select(0);
    current(1);
    go(undefined);
  }
  const canPlace = !busy && !reviewing && !pending && slots.length < maxSigners;
  const tooLarge = (file.size ?? 0) > maxRequestBytes;
  return (
    <>
      {error && !reviewing && (
        <p role="alert" style={{ color: semanticColors.textDanger }}>
          {error}
        </p>
      )}
      {!preparing ? (
        <>
          <div className={row}>
            {self}
            <button
              className={small}
              disabled={busy || tooLarge || !hash}
              onClick={() => setPreparing(true)}
            >
              Request signatures
            </button>
            {tooLarge && "Email signing requires a PDF up to 10 MB."}
          </div>
          {requests.map((r) => (
            <Surface key={r.id} className={panel}>
              <div className={row}>
                <strong>
                  {r.state === "cancelled"
                    ? "Cancelled"
                    : r.state === "completed"
                      ? "All signed"
                      : "Awaiting signatures"}{" "}
                  · {r.signers.filter((s) => s.signedAt).length} of{" "}
                  {r.signers.length}
                </strong>
                <span>
                  {r.name} · {new Date(r.createdAt).toLocaleString()}
                </span>
                <button
                  className={small}
                  disabled={busy}
                  onClick={() => fetchStatus()}
                >
                  Refresh
                </button>
                {r.copyId && (
                  <button className={small} onClick={() => onSaved(r.copyId!)}>
                    Open signed copy
                  </button>
                )}
              </div>
              {r.state !== "cancelled" &&
                r.signers.map((s) => (
                  <div key={s.email} className={row}>
                    <strong style={{ overflowWrap: "anywhere" }}>
                      {s.email}
                    </strong>
                    {s.signedAt ? (
                      "Signed " + new Date(s.signedAt).toLocaleString()
                    ) : (
                      <>
                        {s.failed
                          ? "Email failed"
                          : Date.parse(s.expiresAt) <= Date.now()
                            ? "Expired"
                            : "Link expires " +
                              new Date(s.expiresAt).toLocaleString()}
                        <button
                          className={small}
                          disabled={busy}
                          onClick={() =>
                            fetchStatus({
                              intent: "resend",
                              id: r.id,
                              email: s.email,
                            })
                          }
                        >
                          Resend
                        </button>
                      </>
                    )}
                  </div>
                ))}
              {r.deliveryFailed && (
                <div className={row}>
                  Delivery incomplete.
                  <button
                    className={small}
                    disabled={busy}
                    onClick={() => fetchStatus({ intent: "retry", id: r.id })}
                  >
                    Retry delivery
                  </button>
                </div>
              )}
              {r.state === "pending" && (
                <div className={row}>
                  {cancel === r.id ? (
                    <>
                      <span>
                        Invalidate all links and discard pending signatures?
                      </span>
                      <button
                        className={small}
                        disabled={busy}
                        onClick={() =>
                          fetchStatus({ intent: "cancel", id: r.id })
                        }
                      >
                        Confirm cancellation
                      </button>
                      <button className={small} onClick={() => setCancel("")}>
                        Keep request
                      </button>
                    </>
                  ) : (
                    <button
                      className={small}
                      disabled={busy}
                      onClick={() => setCancel(r.id)}
                    >
                      Cancel request
                    </button>
                  )}
                </div>
              )}
            </Surface>
          ))}
        </>
      ) : (
        <>
          <Surface className={panel}>
            <div className={row}>
              <strong style={{ flex: "1 1 260px" }}>
                {slots.length === maxSigners
                  ? "All 12 signers added."
                  : "Click or tap the PDF to place a signature, then enter the signer’s email."}
              </strong>
              <button
                className={primary}
                disabled={busy || !!issue || !!pending}
                onClick={() => {
                  setError("");
                  setReviewing(true);
                }}
              >
                Review &amp; send
              </button>
              <button className={small} disabled={busy} onClick={close}>
                Cancel
              </button>
            </div>
            {slots.length > 0 && (
              <div className={row}>
                {slots.map((s, i) => (
                  <button
                    key={s.email}
                    className={selected === i ? primary : small}
                    aria-pressed={selected === i}
                    style={{
                      borderLeft: "5px solid " + accents[i % accents.length],
                      overflowWrap: "anywhere",
                    }}
                    onClick={() => {
                      select(i);
                      go({ page: s.page, y: s.y });
                    }}
                  >
                    {i + 1}. {s.email} · p. {s.page}
                    {s.dateField && ` · Date p. ${s.dateField.page}`}
                  </button>
                ))}
              </div>
            )}
            {active && (
              <div className={row}>
                <Checkbox
                  label="Include signing date"
                  checked={!!signer.dateField}
                  disabled={busy}
                  onChange={(checked) => {
                    if (checked) moveToPage(selected, true);
                    else {
                      move(selected, { ...signer, dateField: undefined });
                      select(selected);
                    }
                  }}
                />
                {signer.dateField && (
                  <>
                    <button
                      className={editingDate ? small : primary}
                      aria-pressed={!editingDate}
                      onClick={() => {
                        select(selected);
                        go({ page: signer.page, y: signer.y });
                      }}
                    >
                      Signature
                    </button>
                    <button
                      className={editingDate ? primary : small}
                      aria-pressed={editingDate}
                      onClick={() => {
                        select(selected, true);
                        go({
                          page: signer.dateField!.page,
                          y: signer.dateField!.y,
                        });
                      }}
                    >
                      Date
                    </button>
                  </>
                )}
                <button
                  className={small}
                  disabled={busy}
                  onClick={() =>
                    moveBox(selected, editingDate, resize(active, 0.9))
                  }
                >
                  Smaller
                </button>
                <button
                  className={small}
                  disabled={busy}
                  onClick={() =>
                    moveBox(selected, editingDate, resize(active, 1.1))
                  }
                >
                  Larger
                </button>
                {page !== active.page && (
                  <button
                    className={small}
                    disabled={busy}
                    onClick={() => moveToPage(selected, editingDate)}
                  >
                    Move to page {page}
                  </button>
                )}
                <button
                  className={small}
                  disabled={busy}
                  onClick={() => {
                    change(slots.filter((_, i) => i !== selected));
                    select(0);
                  }}
                >
                  Remove signer
                </button>
              </div>
            )}
            <span
              role="status"
              style={{
                position: "absolute",
                width: 1,
                height: 1,
                overflow: "hidden",
                clipPath: "inset(50%)",
              }}
            >
              {conflicts?.size ? issue : ""}
            </span>
            {slots.length > 0 && issue && !conflicts?.size && (
              <p role="alert" style={{ color: semanticColors.textDanger }}>
                {issue}
              </p>
            )}
          </Surface>
          {pending && (
            <AssignSigner
              box={pending}
              slots={slots}
              dismiss={() => setPending(undefined)}
              assign={(slot) => {
                change([...slots, slot]);
                select(slots.length);
                setPending(undefined);
              }}
            />
          )}
          <Modal
            open={reviewing}
            title="Confirm signature request"
            maxWidth={480}
            onClose={() => {
              if (!busy) setReviewing(false);
            }}
          >
            <div
              className={stack + " " + textSize.sm}
              style={{
                maxHeight: "70dvh",
                overflowY: "auto",
                overflowWrap: "anywhere",
              }}
            >
              <strong>{file.name}</strong>
              <ol className={stack}>
                {slots.map((s, i) => (
                  <li key={s.email}>
                    {i + 1}. {s.email}
                    <br />
                    <span style={{ color: semanticColors.textSubtle }}>
                      Signature on page {s.page}
                      {s.dateField && ` · Date on page ${s.dateField.page}`}
                    </span>
                  </li>
                ))}
              </ol>
              <p>
                Each signer will receive a private link valid for 24 hours. No
                account is needed.
              </p>
              <p>
                Once everyone signs, a copy will be saved in this folder and
                emailed to you and all listed signers.
              </p>
              {error && (
                <p role="alert" style={{ color: semanticColors.textDanger }}>
                  {error}
                </p>
              )}
              <div className={row}>
                <button
                  autoFocus
                  className={small}
                  disabled={busy}
                  onClick={() => setReviewing(false)}
                >
                  Back to editing
                </button>
                <button
                  className={primary}
                  disabled={busy || !!issue}
                  onClick={async () => {
                    if (
                      await fetchStatus({
                        intent: "send",
                        hash,
                        folder: file.folder_id,
                        slots,
                      })
                    )
                      close();
                  }}
                >
                  {busy ? "Sending…" : "Send invitations"}
                </button>
              </div>
            </div>
          </Modal>
          <PdfViewer
            pdf={pdf}
            onPage={current}
            jump={jump}
            overlay={(n) => (
              <>
                {canPlace && (
                  <button
                    type="button"
                    aria-label={`Place signature on page ${n}`}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      background: "transparent",
                      border: 0,
                      cursor: "crosshair",
                    }}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      // Keyboard activation starts in the center; arrow keys can fine-tune the box.
                      setPending(
                        signatureAt(
                          n,
                          e.detail === 0
                            ? 0.5
                            : (e.clientX - rect.left) / rect.width,
                          e.detail === 0
                            ? 0.5
                            : (e.clientY - rect.top) / rect.height,
                        ),
                      );
                    }}
                  />
                )}
                {pending?.page === n && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      left: pending.x * 100 + "%",
                      top: pending.y * 100 + "%",
                      width: pending.width * 100 + "%",
                      height: pending.height * 100 + "%",
                      border: `2px dashed ${accents[slots.length % accents.length]}`,
                      background: colors.white,
                      opacity: 0.85,
                    }}
                  />
                )}
                {slots.flatMap((slot, i) =>
                  [slot, slot.dateField].map((s, index) => {
                    if (!s || s.page !== n) return null;
                    const date = index === 1;
                    const invalid = conflicts?.has(s);
                    return (
                      <button
                        key={slot.email + index}
                        aria-invalid={invalid || undefined}
                        disabled={busy || reviewing || !!pending}
                        aria-label={
                          (date ? "Date for " : "Signature for ") + slot.email
                        }
                        className={textSize.sm}
                        style={{
                          position: "absolute",
                          left: s.x * 100 + "%",
                          top: s.y * 100 + "%",
                          width: s.width * 100 + "%",
                          height: s.height * 100 + "%",
                          touchAction: "none",
                          cursor: "move",
                          overflow: "hidden",
                          whiteSpace: "nowrap",
                          textOverflow: "ellipsis",
                          zIndex: s === active ? 1 : undefined,
                          color: invalid ? colors.white : colors.purple,
                          background: invalid ? colors.red : colors.white,
                          border: `2px ${s === active ? "solid" : "dashed"} ${invalid ? colors.red : accents[i % accents.length]}`,
                          opacity: 0.9,
                        }}
                        onFocus={() => select(i, date)}
                        onPointerDown={(e) => {
                          select(i, date);
                          const rect = e.currentTarget.getBoundingClientRect();
                          drag.current = {
                            x: e.clientX - rect.left,
                            y: e.clientY - rect.top,
                          };
                          e.currentTarget.setPointerCapture(e.pointerId);
                        }}
                        onPointerMove={(e) => {
                          if (
                            !drag.current ||
                            !e.currentTarget.hasPointerCapture(e.pointerId)
                          )
                            return;
                          const rect =
                            e.currentTarget.parentElement!.getBoundingClientRect();
                          moveBox(i, date, {
                            ...s,
                            x: clamp(
                              (e.clientX - rect.left - drag.current.x) /
                                rect.width,
                              1 - s.width,
                            ),
                            y: clamp(
                              (e.clientY - rect.top - drag.current.y) /
                                rect.height,
                              1 - s.height,
                            ),
                          });
                        }}
                        onKeyDown={(e) => {
                          if (!e.key.startsWith("Arrow")) return;
                          e.preventDefault();
                          moveBox(i, date, {
                            ...s,
                            x: clamp(
                              s.x +
                                (e.key === "ArrowLeft"
                                  ? -0.003
                                  : e.key === "ArrowRight"
                                    ? 0.003
                                    : 0),
                              1 - s.width,
                            ),
                            y: clamp(
                              s.y +
                                (e.key === "ArrowUp"
                                  ? -0.003
                                  : e.key === "ArrowDown"
                                    ? 0.003
                                    : 0),
                              1 - s.height,
                            ),
                          });
                        }}
                      >
                        {i + 1}. {date ? "Date" : slot.email}
                      </button>
                    );
                  }),
                )}
              </>
            )}
          />
        </>
      )}
    </>
  );
}

function AssignSigner({
  box,
  slots,
  dismiss,
  assign,
}: {
  box: FieldBox;
  slots: Slot[];
  dismiss: () => void;
  assign: (slot: Slot) => void;
}) {
  const [email, setEmail] = useState("");
  const address = email.trim().toLowerCase();
  const duplicate = slots.some((slot) => slot.email === address);
  const valid = validMailbox(address) && !duplicate;
  return (
    <Modal
      open
      title={`Assign signature on page ${box.page}`}
      onClose={dismiss}
    >
      <form
        className={stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) assign({ ...box, email: address });
        }}
      >
        <Input
          name="recipient"
          label="Signer email"
          autoFocus
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@example.com"
        />
        {duplicate && (
          <p role="alert">This signer already has a signature field.</p>
        )}
        <div className={row}>
          <button className={primary} type="submit" disabled={!valid}>
            Add signer
          </button>
          <button className={small} type="button" onClick={dismiss}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
