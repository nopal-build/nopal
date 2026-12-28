import { Link } from "react-router";
import { CHECKS, CHECK_POSITIONS, POSITION_WORDS, type CheckKey, type CheckPosition } from "robustness-core/data/projectN03";
import { Chip } from "stamps/Chip";
import { Cluster } from "stamps/Cluster";
import { StatusStrip, type StatusStripItem } from "stamps/StatusStrip";
import { link } from "stamps/link.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { usePlaceWrite } from "./usePlaceWrite";
import "./placeContent.css";

/** One of a camp's checks, as the page shows it. */
export type CheckOnPage = { key: CheckKey; position: CheckPosition };

/** What a check is called on the page. */
export function checkName(key: CheckKey): string {
  return CHECKS.find((check) => check.key === key)?.name ?? key;
}

/** Why a check's name isn't a link just now. */
const HELD = "Save or cancel your open sheet first";

/** How each position is drawn on the strip (`StatusStrip`). */
const MARKS: Record<CheckPosition, StatusStripItem["mark"]> = { clear: "full", open: "dashed", "not-looked-at": "faint" };

/**
 * A camp's five checks (`CHECKS`) as a strip in the camp's head: each
 * one's name and where it stands, in their fixed order, and nothing
 * else. No count, no cards. It reads the same for everyone who opens the
 * project, on a camp nobody has touched too, and it calls nothing.
 *
 * A check's name is a link (`to`): it shows the cards filed under that
 * check alone (`pressed`), and pressed again, all the cards. That is all
 * a press on a name does. Where a check stands is called on the line
 * over its cards (`CheckLine`).
 *
 * While a sheet is being written on (`held`) the names are words, not
 * links: going to another set of cards would take the sheet away with
 * what was written on it, as Plan route waits for the same reason.
 */
export function CampChecks({
  checks,
  pressed,
  held = false,
  to,
}: {
  held?: boolean;
  checks: CheckOnPage[];
  /** The check being looked at, if one is. */
  pressed: CheckKey | null;
  /** The address that looks at one check, or with null at all the cards. */
  to: (key: CheckKey | null) => string;
}) {
  return (
    <StatusStrip
      label="Checks"
      data-n03-checks=""
      items={CHECKS.map(({ key, name, covers }) => {
        const position = checks.find((check) => check.key === key)?.position ?? "not-looked-at";
        const on = pressed === key;
        return {
          id: key,
          label: held ? (
            <span title={HELD} data-n03-check={key} data-position={position}>
              {name}
            </span>
          ) : (
            <Link
              to={to(on ? null : key)}
              preventScrollReset
              replace
              style={{ color: "inherit", textDecoration: on ? "underline" : "none" }}
              aria-current={on ? "true" : undefined}
              title={covers || undefined}
              data-n03-check={key}
              data-position={position}
            >
              {name}
            </Link>
          ),
          note: POSITION_WORDS[position],
          mark: MARKS[position],
          // Heavy until it is clear, as the first build drew it: a check
          // nobody has looked at still wants someone to.
          strong: position !== "clear",
          loud: position === "open",
          pressed: on,
        };
      })}
    />
  );
}

/**
 * The line over the cards of the check being looked at: where it stands,
 * for whoever works the camp (`canCall`: a Guide or a Crafter) as the
 * three to choose from, and the way back to all the cards. Calling it is
 * a post to the page's own action, which decides again who may, and
 * changes no card. Nothing here holds anything up: a check is a record
 * that somebody looked, not a step to get past.
 */
export function CheckLine({
  campId,
  check,
  canCall,
  held = false,
  all,
}: {
  /** A sheet is being written on: no way back to all the cards until it
   * is saved or cancelled (see `CampChecks`). */
  held?: boolean;
  campId: string;
  check: CheckOnPage;
  canCall: boolean;
  /** The address of the camp with no check pressed. */
  all: string;
}) {
  const { post, busy, error } = usePlaceWrite();
  return (
    <div
      className={sprinkles({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 3, flexWrap: "wrap" })}
      data-n03-check-line={check.key}
    >
      {canCall ? (
        <Cluster gap={2} align="center">
          {CHECK_POSITIONS.map((position) => (
            <Chip
              key={position}
              active={check.position === position}
              // Pressing where it already stands writes nothing: no new who and when for no change.
              onClick={() => !busy && check.position !== position && post({ intent: "set-check", camp: campId, check: check.key, position })}
            >
              {POSITION_WORDS[position]}
            </Chip>
          ))}
          {error && (
            <span className={`${textSize.xs} n03-sheet__error`} role="alert">
              {error}
            </span>
          )}
        </Cluster>
      ) : (
        <span className={`${textSize.sm} n03-sheet__quiet`}>Cards filed under {checkName(check.key)}</span>
      )}
      {held ? (
        <span className={`${textSize.sm} n03-sheet__quiet`} title={HELD} data-n03-all-cards>
          All cards
        </span>
      ) : (
        <Link to={all} preventScrollReset replace className={`${link} ${textSize.sm}`} data-n03-all-cards>
          All cards
        </Link>
      )}
    </div>
  );
}
