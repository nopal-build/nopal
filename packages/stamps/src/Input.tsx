// packages/stamps/src/Input.tsx
import { useId, type FocusEventHandler } from "react";
import { field, label as labelRecipe, wrapper } from "./input.css";

type InputProps = {
  type?: "text" | "textarea" | "date" | "time" | "number";
  label: string;
  name: string;
  value?: string;
  defaultValue?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  required?: boolean;
  onFocus?: FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onBlur?: FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** Only meaningful for `type="number"`. */
  min?: number;
  max?: number;
  step?: number;
  /**
   * Visually hides the label (e.g. for compact inline-edit rows that already
   * show a heading elsewhere) while keeping it in the DOM for screen readers.
   */
  hideLabel?: boolean;
  /** `small` sits in a row of small fields, level with `Select`'s
   * `small`; its label, when shown, is small and quiet too. */
  size?: "normal" | "small";
};

export function Input(props: InputProps) {
  const { type = "text", name, defaultValue, value, placeholder } = props;

  const isCompact = type === "date" || type === "time" || type === "number";
  // The label names the field by id (`name` repeats down a list of rows
  // and was never an id): a hidden label is still what a screen reader
  // says, and a shown one focuses its field when pressed.
  const id = useId();

  const commonProps = {
    id,
    defaultValue,
    value,
    name,
    onChange: props.onChange,
    onFocus: props.onFocus,
    onBlur: props.onBlur,
    autoComplete: "off",
    required: props.required,
    placeholder,
    autoFocus: props.autoFocus,
  };

  return (
    <div className={wrapper}>
      <label className={labelRecipe({ hidden: props.hideLabel, small: props.size === "small" })} htmlFor={id}>
        {props.label}
      </label>
      {type == "textarea" ? (
        <textarea
          className={`${field({ multiline: true })} ${props.className ?? ""}`.trim()}
          {...commonProps}
        />
      ) : (
        <input
          className={`${field({ density: props.size === "small" ? "small" : isCompact ? "compact" : "normal" })} ${
            props.className ?? ""
          }`.trim()}
          type={type || "text"}
          min={props.min}
          max={props.max}
          step={props.step}
          {...commonProps}
        />
      )}
    </div>
  );
}
