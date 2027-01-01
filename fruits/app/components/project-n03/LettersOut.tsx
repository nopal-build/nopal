// The desk of a `project-n03` project, taken out of the backpack (Austin,
// 2026-12-31: "Let's get letters working well for camps"). Drawn from
// what the other two desks are drawn with: the Org page's heading, count,
// "New" and drafts (`OrgLetters.tsx`, `DraftsAndNew.tsx`), and the Letters
// tab's envelopes and stacks (`LettersView.tsx`). Letters on their own and
// stacks lie side by side.
//
// Out from a camp's icon on the rail it shows that camp's letters, a
// stack whole when any letter in it is from there, with all of them one
// press away. Every link here carries the place the person left and that
// camp, so each way back leads there (`lettersQuery`).
//
// Who is shown which letter was settled on the server
// (`projectN03Letters.server.ts`); nothing here hides one.
import { useState } from "react";
import type { ProjectN03Desk } from "robustness-core/data/projectN03Letters.server";
import { Badge } from "stamps/Badge";
import { Chip } from "stamps/Chip";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { textSize } from "stamps/typography.css";
import { dayLabel } from "../dayLabel";
import { DraftsAndNew } from "../DraftsAndNew";
import { letterPublicPath } from "../letterPaths";
import { LEANS, LETTER_FROM_GONE, LETTER_FROM_YOU, OVERLAP, STACK_COLUMN, stackLine } from "../LettersView";
import { ORG_LETTER_NEW, ORG_LETTERS_EMPTY, unreadLine } from "../OrgLetters";
import { projectN03LetterPath } from "../projectPaths";
import { Envelope } from "../stamps-candidates/Envelope";
import { startLetter } from "./startLetter";
import type { BackpackOut } from "./Backpack";
import { lettersQuery, withQuery } from "./backpackTools";

// Words a person reads (Nopal's voice; listed in the round's return leg).
export const ALL_LETTERS = "All letters";

/** An envelope's column in a stack, at its widest (`STACK_COLUMN`). */
const COLUMN = 210;

/** What the desk hands the backpack's frame (`BackpackToolOut`): the count
 * beside its name, Drafts and New letter at its right, and the letters. */
export function useLettersOut({
  projectId,
  desk,
  here,
  campId,
  of,
}: {
  projectId: string;
  desk: ProjectN03Desk | null;
  /** The place being looked at underneath (`placeQuery`). */
  here: string;
  /** The camp it is in, or is. */
  campId: string | null;
  /** The camp whose icon was pressed. */
  of: { id: string; title: string } | null;
}): Pick<BackpackOut, "beside" | "actions" | "children"> | null {
  const [error, setError] = useState<string | null>(null);
  // The camp someone has pressed "All letters" on. Taken out again, or
  // from another camp, its letters are what shows.
  const [widened, setWidened] = useState<string | null>(null);
  if (!desk) return null;
  const only = of && widened !== of.id ? of : null;
  const carry = lettersQuery(here, only?.id ?? null);
  const stacks = only ? desk.stacks.filter((stack) => stack.letters.some((letter) => letter.campId === only.id)) : desk.stacks;
  const unread = unreadLine(desk.stacks.flatMap((stack) => stack.letters));
  let placed = 0;
  return {
    beside: unread && (
      <span data-org-letters-unread style={{ whiteSpace: "nowrap" }}>
        <Badge variant="accent">{unread}</Badge>
      </span>
    ),
    actions: (
      <DraftsAndNew
        drafts={desk.drafts.map((draft) => ({ ...draft, href: withQuery(projectN03LetterPath(projectId, draft.fileId), carry) }))}
        create={async (name) => {
          const refused = await startLetter({ projectId, name, campId: only?.id ?? campId, carry });
          setError(refused);
          return !refused;
        }}
      />
    ),
    children: (
      <Stack gap={4} data-n03-desk>
        {error && (
          <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textDanger }} role="alert">
            {error}
          </p>
        )}
        {of && (
          <Cluster gap={2} data-n03-desk-of={only?.id ?? ""}>
            <Chip active={!only} onClick={() => setWidened(of.id)}>
              {ALL_LETTERS}
            </Chip>
            <Chip active={!!only} onClick={() => setWidened(null)}>
              {of.title}
            </Chip>
          </Cluster>
        )}
        {stacks.length === 0 ? (
          <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textSubtle }} data-n03-desk-empty>
            {ORG_LETTERS_EMPTY}
          </p>
        ) : (
          <Cluster gap={6} align="flex-start" role="list" aria-label="Letters">
            {stacks.map((stack) => {
              const many = stack.letters.length > 1;
              const line = stackLine(stack.letters, stack.writerIds);
              const papers = stack.letters.map((letter, i) => (
                <Envelope
                  key={letter.fileId}
                  role={many ? "listitem" : undefined}
                  from={!letter.houses ? null : letter.own ? LETTER_FROM_YOU : `From ${letter.from ?? LETTER_FROM_GONE}`}
                  to={`To ${letter.to}`}
                  title={letter.title}
                  href={withQuery(letterPublicPath(letter.fileId), `desk=${projectId}`, carry)}
                  sent={`Sent ${dayLabel(letter.sentDate)}${letter.updated ? ", updated" : ""}`}
                  own={letter.own}
                  tilt={LEANS[placed++ % LEANS.length]}
                  lapped={many ? OVERLAP : 0}
                  style={many ? { display: "grid", gridTemplateRows: "subgrid", gridRow: "span 2", position: "relative", zIndex: i, minWidth: 0 } : undefined}
                  data-letter={letter.fileId}
                  data-unread={letter.unread ? "" : undefined}
                >
                  <span data-letter-unread={letter.unread ? "" : undefined}>{letter.unread && <Badge variant="accent">{ORG_LETTER_NEW}</Badge>}</span>
                </Envelope>
              ));
              if (!many) {
                return (
                  <div key={stack.letters[0].fileId} role="listitem" style={{ width: 232, maxWidth: "100%" }} data-desk-stack={1}>
                    {papers}
                  </div>
                );
              }
              return (
                <Stack key={stack.letters[0].fileId} gap={2} role="listitem" style={{ width: stack.letters.length * COLUMN + OVERLAP, maxWidth: "100%" }} data-desk-stack={stack.letters.length}>
                  <div role="list" aria-label={line ?? undefined} style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, ${STACK_COLUMN})`, rowGap: 8, paddingRight: OVERLAP }}>
                    {papers}
                  </div>
                  <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={{ color: semanticColors.textSubtle }} aria-hidden="true" data-desk-stack-line>
                    {line}
                  </p>
                </Stack>
              );
            })}
          </Cluster>
        )}
      </Stack>
    ),
  };
}
