// packages/stamps/src/Switch.tsx
import type { ReactNode } from "react";
import { input, knob, track, wrapper } from "./switch.css";

type SwitchProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Said beside the switch; clicking it flips the switch too. */
  label: ReactNode;
  name?: string;
  disabled?: boolean;
  className?: string;
};

/**
 * On or off, taking effect as it is flipped. Made for the Budget
 * (2026-12-02), which has used `Chip`s for its on/off states since
 * 2026-12-15; nothing uses this just now. Use `Checkbox` for a choice
 * that is saved with a form, and a row of `Chip`s to pick among several.
 */
export function Switch({ checked, onChange, label, name, disabled, className }: SwitchProps) {
  return (
    <label className={`${wrapper} ${className ?? ""}`.trim()}>
      <input type="checkbox" role="switch" className={input} name={name} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className={track} aria-hidden="true">
        <span className={knob} />
      </span>
      <span>{label}</span>
    </label>
  );
}
