import { useEffect, useState, useRef, useCallback } from "react";
import { Checkbox } from "stamps/Checkbox";
import { Input } from "stamps/Input";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { colors, semanticColors } from "stamps/tokens";
import {
  PdfViewer,
  usePdf,
  stack,
  row,
  primary,
  small,
} from "../components/PdfViewer";
import { Drawing, signatureInk, textImage } from "../components/SignatureInput";
import { signingDate, type Slot } from "../util/pdfRequests";
import { consent } from "../util/pdfSigning";

type SignatureSubmission = {
  image: string;
  consent: string;
  timeZone?: string;
  dateText?: string;
};

export const meta = () => [
  { title: "Sign document · Nopal" },
  { name: "referrer", content: "no-referrer" },
  { name: "robots", content: "noindex, nofollow, noarchive" },
];
type Invitation = {
  slot: Slot;
  name: string;
  sender: string;
  expiresAt: string;
};
const endpoint = "/api/pdf-sign";
async function call(token: string, body?: object) {
  const response = await fetch(endpoint, {
    method: body ? "POST" : "GET",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  return { response, data };
}
export default function Sign() {
  const token = useRef("");
  const [invite, setInvite] = useState<Invitation>();
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Opening your invitation…");
  const [error, setError] = useState("");
  const expire = useCallback(() => {
    setInvite(undefined);
    setExpired(true);
    setMessage(
      "This signing link has expired. We can send a new link to the original email address.",
    );
  }, []);
  useEffect(() => {
    let stopped = false;
    token.current ||= window.location.hash.slice(1);
    if (window.location.hash)
      history.replaceState(history.state, "", window.location.pathname);
    if (!token.current) {
      setMessage("Open the private link from your invitation email.");
      return;
    }
    call(token.current)
      .then(({ response, data }) => {
        if (stopped) return;
        if (response.status === 410) expire();
        else if (response.ok && data?.slot) setInvite(data);
        else setMessage(data?.error || "This signing link is unavailable.");
      })
      .catch(() => {
        if (!stopped)
          setMessage(
            "Unable to load the document. Reopen your invitation to try again.",
          );
      });
    return () => {
      stopped = true;
    };
  }, [expire]);
  async function submit(body: SignatureSubmission | { intent: "resend" }) {
    setBusy(true);
    setError("");
    try {
      const { response, data } = await call(
        token.current,
        "image" in body
          ? { ...body, image: await signatureInk(body.image) }
          : body,
      );
      if (response.status === 410) {
        expire();
        return;
      }
      if (!response.ok || !data?.ok) {
        setError(data?.error || "Could not confirm. Please try again.");
        return;
      }
      setMessage(
        expired
          ? "Check your inbox for a new signing link."
          : data.completed
            ? "Everyone has signed. Look for a copy by email."
            : "Signature received. You’ll receive the PDF by email when everyone has signed.",
      );
      token.current = "";
      setExpired(false);
      setInvite(undefined);
    } catch {
      setError("Unable to confirm. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main
      className={stack + " " + sprinkles({ p: 4 })}
      style={{ maxWidth: 1180, margin: "auto" }}
    >
      <strong>Nopal · Document signing</strong>
      {error && <p role="alert">{error}</p>}
      {invite ? (
        <GuestSigning
          token={token.current}
          invite={invite}
          busy={busy}
          submit={submit}
          expire={expire}
        />
      ) : (
        <Surface className={stack + " " + sprinkles({ p: 4 })}>
          <p role="status">{message}</p>
          {expired && (
            <button
              className={primary}
              disabled={busy}
              onClick={() => submit({ intent: "resend" })}
            >
              Email me a new link
            </button>
          )}
        </Surface>
      )}
    </main>
  );
}
type GuestProps = {
  token: string;
  invite: Invitation;
  busy: boolean;
  submit: (body: SignatureSubmission) => void;
};

type Signature = { image: string; name: string };

function GuestSigning({
  expire,
  ...props
}: GuestProps & { expire: () => void }) {
  const { expiresAt, name, slot, sender } = props.invite;
  const [signature, setSignature] = useState<Signature>();
  const [editing, setEditing] = useState(true);
  useEffect(() => {
    if (props.busy) return;
    const timer = setTimeout(
      expire,
      Math.max(0, Date.parse(expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expire, expiresAt, props.busy]);

  return (
    <div
      className={stack}
      style={{
        width: "100%",
        maxWidth: editing ? 520 : undefined,
        margin: "0 auto",
        overflowWrap: "anywhere",
      }}
    >
      <h1 className={textSize.xl}>{name}</h1>
      <p className={textSize.sm}>
        {sender} requested your signature as {slot.email}. Link expires{" "}
        {new Date(expiresAt).toLocaleString()}.
      </p>
      {editing || !signature ? (
        <SignatureSetup
          initial={signature}
          accept={(value) => {
            setSignature(value);
            setEditing(false);
          }}
        />
      ) : (
        <GuestDocument
          {...props}
          image={signature.image}
          edit={() => setEditing(true)}
        />
      )}
    </div>
  );
}

function SignatureSetup({
  initial,
  accept,
}: {
  initial?: Signature;
  accept: (value: Signature) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [draw, setDraw] = useState(!!initial && !initial.name);
  const [image, setImage] = useState(initial?.image ?? "");
  const [redraw, setRedraw] = useState(false);
  const showPad = draw && (redraw || !initial?.image || !!initial.name);
  return (
    <Surface className={stack + " " + sprinkles({ p: 4 })}>
      <h2 className={textSize.lg}>1. Create your signature</h2>
      <div className={row}>
        <button
          className={draw ? small : primary}
          aria-pressed={!draw}
          onClick={() => {
            if (draw) {
              setDraw(false);
              setImage("");
              setRedraw(true);
            }
          }}
        >
          Type
        </button>
        <button
          className={draw ? primary : small}
          aria-pressed={draw}
          onClick={() => {
            if (!draw) {
              setName("");
              setImage("");
              setDraw(true);
            }
          }}
        >
          Draw
        </button>
      </div>
      {!draw && (
        <Input
          name="signature"
          label="Full name"
          value={name}
          placeholder="Type your full name"
          onChange={(event) => {
            const value = event.target.value.slice(0, 100);
            setName(value);
            setImage(value.trim() ? textImage(value.trim(), true).image : "");
          }}
        />
      )}
      {showPad ? (
        <Drawing onChange={setImage} />
      ) : (
        <>
          <div
            style={{
              background: colors.white,
              border: "1px solid " + semanticColors.fieldBorder,
              borderRadius: 6,
              height: 110,
              display: "grid",
              placeItems: "center",
              overflow: "hidden",
            }}
          >
            {image ? (
              <img
                alt="Signature preview"
                src={image}
                style={{
                  width: "100%",
                  height: 88,
                  objectFit: "contain",
                  minWidth: 0,
                }}
              />
            ) : (
              <span
                className={textSize.sm}
                style={{ color: colors.purpleLight }}
              >
                Signature preview
              </span>
            )}
          </div>
          {draw && (
            <button
              className={small}
              onClick={() => {
                setRedraw(true);
                setImage("");
              }}
            >
              Redraw
            </button>
          )}
        </>
      )}
      <p className={textSize.sm}>
        Accept your signature to review the PDF. Nothing is signed or sent yet.
      </p>
      <button
        className={primary}
        disabled={!image}
        onClick={() => accept({ image, name })}
      >
        Accept signature
      </button>
    </Surface>
  );
}

function GuestDocument({
  token,
  invite,
  busy,
  submit,
  image,
  edit,
}: GuestProps & { image: string; edit: () => void }) {
  const { pdf, error } = usePdf(endpoint + "?pdf=1", token);
  const { slot } = invite;
  const [placed, setPlaced] = useState(false);
  const [agreed, agree] = useState(false);
  const [jump, go] = useState({ page: slot.page, y: slot.y });
  const date = slot.dateField;
  const [timeZone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  );
  const [dateText, setDateText] = useState(() =>
    signingDate(new Date(), timeZone),
  );
  useEffect(() => {
    if (!date) return;
    const timer = setInterval(() => {
      const today = signingDate(new Date(), timeZone);
      if (today !== dateText) {
        setDateText(today);
        agree(false);
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [date, dateText, timeZone]);
  if (!pdf) return <p role="status">{error || "Opening PDF…"}</p>;
  return (
    <>
      <div className={row}>
        <h2 className={textSize.lg}>2. Review and sign</h2>
        <button className={small} disabled={busy} onClick={edit}>
          Change signature
        </button>
        <button
          className={small}
          onClick={() => go({ page: slot.page, y: slot.y })}
        >
          Show signature on page {slot.page}
        </button>
        {date && (
          <button
            className={small}
            onClick={() => go({ page: date.page, y: date.y })}
          >
            Signing date: {dateText} · p. {date.page}
          </button>
        )}
      </div>
      <p className={textSize.sm} role="status">
        {placed
          ? "Signature placed. Review the document and confirm below."
          : "Review the document, then click or tap “Sign here” to place your signature."}
      </p>
      <PdfViewer
        pdf={pdf}
        jump={jump}
        overlay={(n) => (
          <>
            {date && n === date.page && (
              <svg
                aria-label={"Signing date " + dateText}
                viewBox="0 0 100 24"
                style={{
                  position: "absolute",
                  left: date.x * 100 + "%",
                  top: date.y * 100 + "%",
                  width: date.width * 100 + "%",
                  height: date.height * 100 + "%",
                  outline: "1px dashed " + colors.purpleLight,
                }}
              >
                <text
                  x="50"
                  y="18"
                  textAnchor="middle"
                  fill="#182444"
                  fontFamily="Helvetica, Arial, sans-serif"
                  fontSize="19"
                >
                  {dateText}
                </text>
              </svg>
            )}
            {n === slot.page && (
              <button
                type="button"
                aria-label={placed ? "Remove signature" : "Sign here"}
                disabled={busy}
                onClick={() => {
                  setPlaced(!placed);
                  agree(false);
                }}
                style={{
                  position: "absolute",
                  left: slot.x * 100 + "%",
                  top: slot.y * 100 + "%",
                  width: slot.width * 100 + "%",
                  height: slot.height * 100 + "%",
                  outline: "2px dashed " + colors.purpleLight,
                  background: placed ? "transparent" : colors.yellowLight,
                  color: colors.purple,
                  cursor: "pointer",
                  padding: 0,
                  border: 0,
                  overflow: "hidden",
                  lineHeight: 1,
                }}
              >
                {placed ? (
                  <img
                    alt="Your signature"
                    src={image}
                    style={{
                      display: "block",
                      width: "100%",
                      height: "100%",
                      objectFit: "contain",
                    }}
                  />
                ) : (
                  "Sign here"
                )}
              </button>
            )}
          </>
        )}
      />
      {placed && (
        <Surface
          className={row + " " + sprinkles({ p: 3 })}
          style={{
            position: "sticky",
            bottom: 0,
            justifyContent: "space-between",
          }}
        >
          <Checkbox
            label={consent}
            checked={agreed}
            disabled={busy}
            onChange={agree}
          />
          <button
            className={primary}
            disabled={!agreed || busy}
            onClick={() =>
              submit({
                image,
                consent,
                ...(date ? { timeZone, dateText } : {}),
              })
            }
          >
            {busy ? "Signing…" : "Sign document"}
          </button>
        </Surface>
      )}
    </>
  );
}
