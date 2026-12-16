import { useState } from "react";
import { Chip } from "stamps/Chip";
import { MoreMenu } from "stamps/MoreMenu";
import { SearchCollection } from "stamps/SearchCollection";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";

/**
 * A choice made in a sentence (2026-12-15: "Sent v2 to [chip] 3 hours
 * ago"): the current choice is a `Chip` with a caret, and clicking it
 * opens a popover holding a `SearchCollection` of the options, filtered
 * as you type. Picking one closes it. `MoreMenu` owns the popover's
 * open/close, outside-click, Escape and flip-to-fit positioning, so it
 * opens upward when the chip sits at the bottom of the screen.
 *
 * Knows nothing about what it picks: the caller hands it `{ key, label }`
 * options, the chosen key, and `onPick`.
 */
export function ChipPicker({
  options,
  value,
  onPick,
  label,
  placeholder = "Pick one",
  disabled = false,
}: {
  options: readonly { key: string; label: string }[];
  value: string;
  onPick: (key: string) => void;
  /** What is being picked, for a screen reader and the search box ("Who it's for"). */
  label: string;
  /** Shown on the chip when `value` matches no option. */
  placeholder?: string;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const current = options.find((o) => o.key === value);
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
  return (
    <MoreMenu
      align="right"
      label={label}
      trigger={({ open, toggle }) => (
        <span aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current?.label ?? placeholder}`} data-chip-picker>
          <Chip active={open} onClick={disabled ? undefined : toggle}>
            {current?.label ?? placeholder} ▾
          </Chip>
        </span>
      )}
    >
      {({ close }) => (
        <div style={{ width: 300 }} data-chip-picker-panel>
          <SearchCollection
            height={Math.min(240, Math.max(1, shown.length) * 36 + 8)}
            searchInputProps={{ name: "chip-picker-search", label, placeholder: "Search…", value: query, onChange: (e) => setQuery(e.target.value), autoFocus: true }}
            resultsSlot={
              shown.length === 0 ? (
                <p className={textSize.sm} style={{ margin: 8, color: semanticColors.textSubtle }}>
                  Nothing matches.
                </p>
              ) : (
                <div role="listbox" aria-label={label}>
                  {shown.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      role="option"
                      aria-selected={o.key === value}
                      className={textSize.sm}
                      style={{
                        display: "block",
                        width: "100%",
                        textAlign: "left",
                        padding: "8px 10px",
                        border: 0,
                        borderRadius: 6,
                        cursor: "pointer",
                        color: "inherit",
                        background: o.key === value ? semanticColors.surfaceBorder : "transparent",
                        fontWeight: o.key === value ? 600 : 400,
                      }}
                      onClick={() => {
                        onPick(o.key);
                        setQuery("");
                        close();
                      }}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              )
            }
          />
        </div>
      )}
    </MoreMenu>
  );
}
