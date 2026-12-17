// packages/stamps/src/InputButtonFlow.tsx
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { CheckIcon, CircleButton, RemoveIcon } from "./CircleButton";
import { cancel, confirm, confirmButton, field, fieldLabel as fieldLabelClass, form, frame, sizer } from "./inputButtonFlow.css";

/** Must match `inputButtonFlow.css.ts`'s `CONFIRM_SIZE`. */
const CONFIRM_SIZE = 28;
/** How far past the box's right edge the × reaches when it sits beside
 * the check (6px gap + check + 4px gap + 20px ×; see the CSS). */
const CANCEL_REACH = 6 + CONFIRM_SIZE + 4 + 20;
/** How close the growing field may come to the window's left edge, in px,
 * before it stops widening and wraps downward instead. */
const VIEWPORT_MARGIN = 8;
const DEFAULT_MAX_WIDTH = 240;
/** Room for the caret past the last character, so text never wraps early. */
const CARET_SLACK = 2;

// `useLayoutEffect` warns when rendered on the server; sizing only matters
// in the browser anyway.
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type InputButtonFlowProps = {
  /** The button's words at rest, and the field's accessible name once open. */
  label: string;
  /** How the button looks at rest: `"primary"` (the default), green, for
   * the page's main action; `"secondary"`, outlined with no fill (like
   * `button({ variant: "outline" })`), for one beside a more important
   * action. Both open into the same field. */
  variant?: "primary" | "secondary";
  /** Called with the trimmed value when the check is pressed (or Enter).
   * Return `false` (or a promise of it) to stay open, e.g. when the save
   * failed and the caller is showing why; anything else closes the field
   * back into the button and clears it. A promise keeps the field busy
   * until it settles. */
  onSubmit: (value: string) => boolean | void | Promise<boolean | void>;
  /** Shown in the open field while it's empty. */
  placeholder?: string;
  /** The open field's own label (e.g. "Name"): small, green and bold, it
   * slides up out of the field to sit just above it as it opens, and is
   * the field's accessible name. Without it, the field is named `label`. */
  fieldLabel?: string;
  /** The check button's accessible name. Defaults to "Done". */
  confirmLabel?: string;
  /** The × button's accessible name. Defaults to "Cancel". */
  cancelLabel?: string;
  /** Where the × slides out to: `"beside"` the check (to its right),
   * `"below"` it, or `"auto"` (the default): beside unless that would run
   * off the window. `"below"` for a spot where something sits close on the
   * right (e.g. the next column). */
  cancelPlacement?: "auto" | "beside" | "below";
  /** The field's `name`, for a caller reading the form itself. */
  name?: string;
  /** The widest the field grows as text is typed, in px, before it wraps
   * downward instead. Defaults to 240. The window's left edge (less 8px)
   * caps it sooner if that's nearer. Never narrower than the button. */
  maxWidth?: number;
  maxLength?: number;
  /** Busy from outside (e.g. a fetcher in flight): the check is disabled. */
  busy?: boolean;
  disabled?: boolean;
  className?: string;
};

/**
 * A button that becomes the field it asks for: "New website" at rest; press
 * it and it turns into a text field of exactly the same size, the cursor
 * already in it, with a small green check just off its right edge. Enter or
 * the check submits; Escape, or leaving it empty, folds it back into the
 * button. With a `fieldLabel`, that label slides up out of the field as it
 * opens and sits just above its left edge, following it as it grows.
 *
 * The component's own box never changes size, so nothing around it moves.
 * The field is laid over that box (pinned to its top right) and grows from
 * there as the text outgrows it: leftward first, over whatever is beside
 * it, until it's `maxWidth` wide (240px by default) or its left edge is 8px
 * from the window's, whichever comes first; then downward, the text
 * wrapping onto more lines. The check is positioned absolutely off the
 * component's own (relative) root and takes no room in the layout: at rest
 * it's tucked behind the button with 4px showing past its right edge, and
 * opening slides it out to sit just past the field's right edge. A plain ×
 * (no circle) then slides out from behind the check to its right, and
 * turns red on hover: it cancels, the same as Escape. Both may hang into a
 * page's padding; where the × would run off the window (a phone), it
 * slides down from behind the check instead, to sit under it.
 *
 * With something typed and focus gone elsewhere (a person clicked away),
 * the field fades back, so it reads as set aside rather than abandoned;
 * coming back to it brings it up again.
 *
 * It's ONE element throughout (a one-row `<textarea>`, so the text can wrap
 * once there's no more room to widen), drawn as a button at rest (readOnly,
 * `role="button"`) and as a field once open, so the change is a CSS
 * transition on the same element and focus never jumps. Enter submits; a
 * newline can't be typed or pasted in. For a quick, one-field create (a
 * name, a title) where a modal would be too much.
 */
export function InputButtonFlow({
  label,
  variant = "primary",
  onSubmit,
  placeholder,
  fieldLabel,
  confirmLabel = "Done",
  cancelLabel = "Cancel",
  cancelPlacement = "auto",
  name,
  maxWidth = DEFAULT_MAX_WIDTH,
  maxLength,
  busy = false,
  disabled = false,
  className = "",
}: InputButtonFlowProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [focused, setFocused] = useState(false);
  const [cancelBelow, setCancelBelow] = useState(false);
  const [restWidth, setRestWidth] = useState<number | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const labelSizerRef = useRef<HTMLSpanElement>(null);
  const draftSizerRef = useRef<HTMLSpanElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const fieldId = useId();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The button is as wide as its words; the component's box keeps that
  // width whatever the field does over it.
  useBrowserLayoutEffect(() => {
    if (labelSizerRef.current) setRestWidth(Math.ceil(labelSizerRef.current.getBoundingClientRect().width));
  }, [label]);

  // The field's frame over the box (the field fills it, and the label sits
  // on its top left edge): as wide as the text (never narrower than the
  // button), up to `maxWidth` or 8px from the window's left edge, whichever
  // is nearer; past that, as tall as the wrapped text. Set straight on the element, every keystroke, so
  // typing never waits on a re-render; at rest it goes back to filling the
  // box (the CSS).
  useBrowserLayoutEffect(() => {
    const el = fieldRef.current;
    const frameEl = frameRef.current;
    const box = formRef.current;
    if (!el || !frameEl || !box) return;
    const size = () => {
      // At rest, or open with nothing typed yet: the button's own box.
      if (!open || !draft) {
        frameEl.style.width = "";
        frameEl.style.height = "";
        return;
      }
      const rest = box.getBoundingClientRect();
      const roomToTheLeft = rest.right - VIEWPORT_MARGIN;
      const wanted = Math.ceil((draftSizerRef.current?.getBoundingClientRect().width ?? 0) + CARET_SLACK);
      frameEl.style.width = `${Math.max(rest.width, Math.min(wanted, roomToTheLeft, maxWidth))}px`;
      // The wrapped text's height, read with the field let loose for a moment.
      el.style.height = "auto";
      const borders = el.offsetHeight - el.clientHeight;
      const needed = el.scrollHeight + borders;
      el.style.height = "";
      frameEl.style.height = `${Math.max(rest.height, needed)}px`;
    };
    size();
    if (!open) return;
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, [open, draft, restWidth, maxWidth]);

  // Where the × goes: beside the check if the window has room for it,
  // under it if not.
  useBrowserLayoutEffect(() => {
    if (!open || cancelPlacement !== "auto") return;
    const place = () => {
      const box = formRef.current?.getBoundingClientRect();
      if (box) setCancelBelow(box.right + CANCEL_REACH > document.documentElement.clientWidth);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, cancelPlacement]);
  const below = cancelPlacement === "auto" ? cancelBelow : cancelPlacement === "below";

  const working = busy || pending;
  const value = draft.trim();

  function openUp() {
    if (disabled || open) return;
    setDraft("");
    setOpen(true);
    fieldRef.current?.focus();
  }

  function close() {
    setOpen(false);
    setDraft("");
  }

  async function handleSubmit(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    if (!open) return openUp();
    if (!value || working) return;
    setPending(true);
    try {
      const result = await onSubmit(value);
      if (result !== false && mounted.current) close();
    } finally {
      if (mounted.current) setPending(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      // A one-line answer: Enter submits (or opens it, at rest), never a newline.
      e.preventDefault();
      void handleSubmit();
    } else if (!open && e.key === " ") {
      e.preventDefault();
      openUp();
    } else if (open && e.key === "Escape") {
      e.preventDefault();
      close();
    }
  }

  return (
    <form
      ref={formRef}
      className={`${form} ${className}`.trim()}
      data-open={open ? "true" : "false"}
      data-variant={variant}
      // Open with something typed, and focus gone elsewhere: faded back.
      data-idle={open && !focused && value ? "true" : "false"}
      data-cancel={below ? "below" : "beside"}
      onSubmit={handleSubmit}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFocused(false);
        // Leaving it empty folds it back; a half-typed name stays put.
        if (open && !value && !working) close();
      }}
      style={{ width: restWidth ?? `calc(${label.length}ch + 26px)` }}
    >
      <span ref={labelSizerRef} className={sizer} aria-hidden="true">
        {label}
      </span>
      <span ref={draftSizerRef} className={sizer} aria-hidden="true">
        {draft}
      </span>
      <div ref={frameRef} className={frame}>
        {fieldLabel && (
          <label className={fieldLabelClass} htmlFor={fieldId} aria-hidden={!open}>
            {fieldLabel}
          </label>
        )}
        <textarea
          ref={fieldRef}
          id={fieldId}
          className={field}
          name={name}
          rows={1}
          value={open ? draft : label}
          onChange={(e) => setDraft(e.target.value.replace(/[\r\n]+/g, " "))}
          onClick={openUp}
          onKeyDown={handleKeyDown}
          readOnly={!open || working}
          disabled={disabled}
          maxLength={open ? maxLength : undefined}
          placeholder={open ? placeholder : undefined}
          autoComplete="off"
          spellCheck={open}
          role={open ? undefined : "button"}
          // Open with a visible label, that label names it.
          aria-label={open && fieldLabel ? undefined : label}
          aria-expanded={open ? undefined : false}
        />
      </div>
      <span className={confirm} aria-hidden={!open}>
        <CircleButton
          type="submit"
          variant="green"
          className={confirmButton}
          size={CONFIRM_SIZE}
          aria-label={confirmLabel}
          title={confirmLabel}
          tabIndex={open ? 0 : -1}
          // At rest it's green-light (yellow-light in dark mode) behind the button, not disabled (unreachable
          // there anyway: no pointer events, out of the tab order).
          disabled={open && (!value || working)}
        >
          <CheckIcon size={14} />
        </CircleButton>
      </span>
      <button
        type="button"
        className={cancel}
        aria-label={cancelLabel}
        title={cancelLabel}
        aria-hidden={!open}
        tabIndex={open ? 0 : -1}
        disabled={working}
        onClick={() => {
          close();
          // Back on the button it folded into, as Escape leaves it.
          fieldRef.current?.focus();
        }}
      >
        <RemoveIcon size={12} />
      </button>
    </form>
  );
}
