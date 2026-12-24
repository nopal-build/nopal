import { useState } from "react";
import { CHECKS, CHECK_POSITIONS, POSITION_WORDS, type CheckKey, type CheckPosition } from "robustness-core/data/projectN03";
import { Checkbox } from "stamps/Checkbox";
import { Chip } from "stamps/Chip";
import { Cluster } from "stamps/Cluster";
import { Disclosure } from "stamps/Disclosure";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { usePlaceWrite } from "./usePlaceWrite";
import "./placeContent.css";

/** A card a check can point at: one of the camp's, or of one of its
 * side-quests (`where`: that side-quest's name). */
export type CheckCard = {
  id: string;
  number: number;
  /** The card's first line, whole. */
  line: string;
  where: string | null;
};

/** One of a camp's checks, as the page shows it. `cards` are the ones it
 * points at that are still there; one that has gone is left out. */
export type CheckOnPage = { key: CheckKey; position: CheckPosition; cards: string[] };

const quiet = `${textSize.sm} n03-sheet__quiet`;

/** A card in a line: its number, then how it starts, then the side-quest
 * it is kept in if it isn't the camp's own. */
function cardLine(card: CheckCard): string {
  return `Card ${card.number} · ${card.line}${card.where ? ` (in ${card.where})` : ""}`;
}

/**
 * A camp's five checks (`CHECKS`), on a sheet between its summary and
 * its cards: each with where it stands, and under it the cards it points
 * at, which are what say what is open. Everyone who opens the project
 * reads all five, on a camp nobody has touched too.
 *
 * For a Guide (`canSet`) a check opens where it is: it can be set to any
 * of the three, and pointed at cards of the camp or its side-quests.
 * Each is a post to the page's own action, which decides again who may.
 * Nothing here holds anything up: a check is a record that somebody
 * looked, not a step to get past.
 */
export function CampChecks({
  campId,
  checks,
  cards,
  canSet,
}: {
  campId: string;
  checks: CheckOnPage[];
  /** Every card a check here could point at, in the order made. */
  cards: CheckCard[];
  canSet: boolean;
}) {
  const { post, busy, error } = usePlaceWrite();
  // One check open at a time, so the sheet stays a list.
  const [open, setOpen] = useState<CheckKey | null>(null);
  // The check the last write was for: the one an error is about.
  const [wrote, setWrote] = useState<CheckKey | null>(null);
  const write = (key: CheckKey, fields: Record<string, string>) => {
    if (busy) return;
    setWrote(key);
    post({ camp: campId, check: key, ...fields });
  };
  const byId = new Map(cards.map((card) => [card.id, card]));
  const clear = checks.filter((check) => check.position === "clear").length;

  return (
    <Surface className="n03-sheet" data-n03-checks={campId}>
      <div className="n03-sheet__head">
        <span className={`${textSize.xs} n03-sheet__quiet`}>Checks</span>
        <span className={`${textSize.xs} n03-sheet__quiet`}>
          {clear} of {CHECKS.length} clear
        </span>
      </div>
      <Stack gap={canSet ? 0 : 3} className="n03-sheet__rows">
        {CHECKS.map(({ key, name, covers }) => {
          const check = checks.find((c) => c.key === key) ?? { key, position: "not-looked-at" as const, cards: [] };
          const pointed = check.cards.flatMap((id) => byId.get(id) ?? []);
          const row = (
            <Stack gap={1} data-n03-check={key} data-position={check.position}>
              <div className={sprinkles({ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 3 })}>
                <span>
                  <span className={sprinkles({ fontWeight: check.position === "clear" ? "normal" : "semibold" })}>{name}</span>
                  {covers && <span className={quiet}> {covers}</span>}
                </span>
                <span
                  className={`${textSize.sm} ${sprinkles({ flexShrink: 0 })} ${check.position === "open" ? sprinkles({ fontWeight: "semibold" }) : "n03-sheet__quiet"}`}
                >
                  {POSITION_WORDS[check.position]}
                </span>
              </div>
              {pointed.map((card) => (
                <span key={card.id} className={quiet} data-n03-check-card={card.id}>
                  {cardLine(card)}
                </span>
              ))}
            </Stack>
          );
          if (!canSet) return <div key={key}>{row}</div>;
          return (
            <Disclosure key={key} summary={row} open={open === key} onToggle={(event) => setOpen(event.currentTarget.open ? key : open === key ? null : open)}>
              <Stack gap={3}>
                <Cluster gap={2}>
                  {CHECK_POSITIONS.map((position) => (
                    <Chip
                      key={position}
                      active={check.position === position}
                      // Pressing where it already stands writes nothing: no new who and when for no change.
                      onClick={() => check.position !== position && write(key, { intent: "set-check", position })}
                    >
                      {POSITION_WORDS[position]}
                    </Chip>
                  ))}
                </Cluster>
                <Stack gap={2}>
                  <span className={quiet}>{cards.length ? "Point at a card" : "No cards here to point at yet."}</span>
                  {cards.map((card) => {
                    const on = check.cards.includes(card.id);
                    return (
                      <Checkbox
                        key={card.id}
                        label={cardLine(card)}
                        checked={on}
                        disabled={busy}
                        onChange={() =>
                          write(key, {
                            intent: "point-check",
                            cards: (on ? check.cards.filter((id) => id !== card.id) : [...check.cards, card.id]).join(","),
                          })
                        }
                      />
                    );
                  })}
                </Stack>
                {error && wrote === key && (
                  <span className={`${textSize.xs} n03-sheet__error`} role="alert">
                    {error}
                  </span>
                )}
              </Stack>
            </Disclosure>
          );
        })}
      </Stack>
    </Surface>
  );
}
