/**
 * The Budget tab (ADR-033): every cost on one sheet, from the first
 * vague guess to the last paid invoice. Each line is one cost and how
 * sure we are of it; low and high ("yay!" and "oops", Austin's own words
 * from the Sunny sheet) come from the two. Guides write it and everyone
 * on the project reads the same sheet.
 *
 * Since 2026-12-08 a guide also edits one line where it is read: an
 * opened line ends in "Edit" and its detail becomes its edit row there
 * (`LineRow`). What follows describes the sheet and the panel, which
 * is still how many lines are filled in at once.
 *
 * Two modes (Austin's walk, 2026-12-02). Reading is what everyone gets:
 * groups and their figures, nothing else on the page until a row is
 * opened, and then its note, its documents and how it got here. For
 * everyone but a guide nothing in it writes. Editing many lines is a guide's, behind one button, in a floating
 * panel over the sheet: every line with its cost in a small box, hidden
 * lines shown, and the rest of what a guide does to a line behind its
 * caret: what is on it, then a payment or a document's form only once
 * that act is picked. Each row saves on its own, or
 * every touched cost at once from the foot of the panel (a payment and a
 * split keep their own buttons), and the sheet behind follows. Closing
 * the panel with something typed and unsaved asks first. That guard is
 * for closing only: splitting a group, giving it one cost, or another
 * guide's save arriving for the same row still replace what was typed
 * there.
 *
 * It reads as a typed page, not a spreadsheet: the cost in the ink of
 * what it is based on, a guide's note in the pen. All of it is Stamps
 * (`Ledger`, `Disclosure`, `ink`, `Switch`); there is no stylesheet here.
 *
 * Who decides what. Code: low, high, every sum, the support, what is
 * refused. A person: every cost, confidence, basis, note, link and
 * mark, every payment and its route, and whether a line is closed
 * out. The model: nothing. Code never changes a cost a guide saved.
 *
 * Paid to date (ADR-034): a line's payments are what has been paid on
 * it. That is the sheet's last column of figures, and it is drawn as
 * a darker layer over the row's share, a step darker again once the
 * line is closed out. The sheet can be read as of an earlier day
 * (`?asOf=`); nothing is written from that view.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigation, useSearchParams } from "react-router";
import { Stack } from "stamps/Stack";
import { Cluster } from "stamps/Cluster";
import { Input } from "stamps/Input";
import { Select } from "stamps/Select";
import { Chip } from "stamps/Chip";
import { Disclosure } from "stamps/Disclosure";
import { Modal } from "stamps/Modal";
import { Ledger, LedgerRow, LedgerShare, LedgerReach, LedgerUnder, type LedgerFigure } from "stamps/Ledger";
import { ink, margin, paidInk, pen } from "stamps/ink.css";
import { button } from "stamps/button.css";
import { link } from "stamps/link.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";
import { ENTRY_BASES, PHASES, PHASE_WORDS, TAX_LINE, TAX_RATE_MAX, budgetGroup, lowHigh, parseDollars, parsePercent, type Basis, type Phase } from "robustness-core/data/budgetLines";
import {
  ROUTES,
  ROUTE_WORDS,
  cameInUnder,
  carriesHere,
  everyPhase,
  lineUnder,
  taxBase,
  groupClosedOut,
  groupConfidence,
  groupPaid,
  isRoute,
  sheetPaid,
  groupIsShown,
  groupSums,
  paymentsTotal,
  sheetConfidence,
  sheetSums,
  shownLines,
  supportFor,
  type BudgetEntry,
  type BudgetGroup,
  type BudgetLine,
  type BudgetPage,
  type BudgetPayment,
  type LinkedDocument,
  type Shown,
} from "robustness-core/data/budgetSheet";
import { localDateString } from "./TodayLog";

export type BudgetNames = Record<string, string>;

const SWITCH_KEY = "nopal:budget:beyond-build";
/** yay!, the number over its confidence, oops, and paid to date. Paid has
 * its own column (Austin, 2026-12-08: said in words after the name it
 * was "extra text that someone reads every time", and the first thing
 * to wrap on a phone). It is last and in a plain weight: first and
 * heavy, it read as the most important number on the row and left the
 * cost unclear. It is empty where nothing is paid, so early in a
 * project the column is mostly air. The dollar columns are
 * two characters wider than a seven-figure cost, and that slack is the
 * space between them. The confidence has no column: it is a second,
 * smaller line centred under the cost it belongs to (Austin,
 * 2026-12-10), which makes every row with a cost two lines tall. */
const COLUMNS = ["12ch", "18ch", "12ch", "12ch"];
/** Every figure sits in the middle of its column (Austin, 2026-12-10),
 * and the cost's column is wider than the rest: the room either side of
 * the cost is where its two arrows are drawn. */
const mid = { align: "center" } as const;

function dollars(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

function percent(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

/** `Jul 14, 2026`, the same on the server and in the browser. */
function day(date: string | null): string {
  if (!date) return "";
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

const KIND_WORDS: Record<string, string> = { estimate: "estimates", bid: "bids", invoice: "invoices", receipt: "receipts" };

const quiet = { color: semanticColors.textSubtle };
/** A summary's chevron and its gap: a row with nothing to open sits here. */
const CHEVRON = 20;
/** The viewer's switch: on counts the lines beyond the build, off only what we build. Same words as the line's mark and the group, on purpose (Austin, 2026-12-09). */
const FULL = "beyond the build";
/** A line's own mark, a guide's. */
const BEYOND = "beyond the build";
const CLOSED = "closed out";
/** A line's own mark, a guide's: TPT is worked out on its cost. Shown once the project has a rate. */
const THROUGH_GC = "through the GC";
/** A route as the payment form offers it. */
const ROUTE_PICK: Record<(typeof ROUTES)[number], string> = {
  nopal: "To Nopal",
  coordinated: "Directly, coordinated by Nopal",
  client: "By the client, their own hire",
  gc: "Through the GC",
};

type Ctx = {
  projectFolderId: string;
  page: BudgetPage;
  names: BudgetNames;
  showDirect: boolean;
  /** The phases being read; all of them is the whole project. */
  phases: readonly Phase[];
  /** The largest group's cost within the build: what every row's share is of. */
  most: number;
  act: (body: Record<string, unknown>) => Promise<string | null>;
};

export function BudgetView({
  projectFolderId,
  budget,
  down,
  canStart,
  names,
  onChanged,
}: {
  projectFolderId: string;
  /** Null until a guide starts one. */
  budget: BudgetPage | null;
  /** The sheet couldn't be read just now. Not the same as none started. */
  down?: boolean;
  /** The reader may start one (`budget`). */
  canStart: boolean;
  /** First names by human id, for who saved what. */
  names: BudgetNames;
  onChanged: () => void;
}) {
  // Each viewer's own switch, on their device, on until they turn it off.
  const [showDirect, setShowDirect] = useState(true);
  // Storage can be blocked (private windows, some webviews): the switch
  // then works for the visit and isn't remembered.
  useEffect(() => {
    try {
      if (window.localStorage.getItem(SWITCH_KEY) === "off") setShowDirect(false);
    } catch {}
  }, []);
  const flip = (on: boolean) => {
    setShowDirect(on);
    try {
      window.localStorage.setItem(SWITCH_KEY, on ? "on" : "off");
    } catch {}
  };

  const act = async (body: Record<string, unknown>): Promise<string | null> => {
    // Dated the writer's own day, as a mark is, not the server's clock.
    // A request that never arrives is an answer too, or the row that
    // sent it waits forever with its button off.
    const res = await fetch("/api/budget", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, projectFolderId, today: localDateString() }) }).catch(() => null);
    if (!res) return "That didn't reach us. Check your connection and try again.";
    if (res.ok) {
      onChanged();
      return null;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return data.error ?? "That didn't save.";
  };

  // Which phases of the project are read. Each visit starts on all of
  // them, the whole project, so a total is never part of it without
  // the reader having picked it.
  const [phases, setPhases] = useState<readonly Phase[]>(PHASES);
  // One phase always stays on: a sheet of nothing reads as a broken page.
  const togglePhase = (p: Phase) => setPhases((on) => (on.includes(p) ? (on.length > 1 ? on.filter((x) => x !== p) : on) : PHASES.filter((x) => x === p || on.includes(x))));

  const [editing, setEditing] = useState(false);
  // Gone back in time with the panel open (the page landed after Edit
  // was pressed): the panel is closed for good, not reopened on return.
  const writes = !!budget?.canWrite;
  useEffect(() => {
    if (!writes) setEditing(false);
  }, [writes]);

  if (down) return <Problem>The budget didn't load. Give it a moment and reload the page.</Problem>;
  if (!budget) return canStart ? <StartBudget act={act} /> : null;

  const opts: Shown = { beyondBuild: showDirect, phases };
  const total = sheetSums(budget.sheet, opts);
  const groups = budget.sheet.groups.filter((g) => groupIsShown(g, opts));
  const costs = groups.map((g) => groupCost(g, opts));
  // Measured against the build: land or a loan would dwarf every trade.
  // A row beyond the build that is larger fills the width and stops.
  const most = Math.max(0, ...groups.map((g) => groupCost(g, { beyondBuild: false, phases }))) || Math.max(0, ...costs);
  const ctx: Ctx = { projectFolderId, page: budget, names, showDirect, phases, most, act };
  const under = cameInUnder(groups.flatMap((g) => shownLines(g, opts)));
  const shareAt = (i: number) => (i < 0 || i >= costs.length ? undefined : shareOf(costs[i], most));
  // What has been paid, on the same scale, drawn over the cost: the
  // near range filling in against the far one.
  const spentAt = (i: number) => (i < 0 || i >= groups.length ? undefined : spentShare(groupPaid(groups[i], opts), costs[i], most));
  const paid = sheetPaid(budget.sheet, opts);

  return (
    <Stack gap={4}>
      <Cluster gap={4} align="center" className={textSize.sm} style={{ justifyContent: "space-between" }}>
        <Legend sheet={budget.sheet} />
        <Cluster gap={4} align="center">
          {/* Each chip is on or off by itself (Austin, 2026-12-15): any phases together, with or
              without what is beyond the build. All of them on is the whole project. */}
          <Cluster gap={1} role="group" aria-label="What the sheet shows">
            {PHASES.map((p) => (
              <Chip key={p} active={phases.includes(p)} onClick={() => togglePhase(p)}>
                {PHASE_WORDS[p]}
              </Chip>
            ))}
            <Chip active={showDirect} onClick={() => flip(!showDirect)}>
              {FULL}
            </Chip>
          </Cluster>
          {/* Kept in its place back in time, and off: nothing is changed from an earlier day. */}
          {budget.keepsBudget && (
            <button type="button" className={button({ variant: "outline", size: "compact" })} disabled={!budget.canWrite} title={budget.canWrite ? undefined : "Return to today to change the budget"} onClick={() => setEditing(true)}>
              Edit
            </button>
          )}
        </Cluster>
      </Cluster>
      <TimeTravel asOf={budget.asOf} since={budget.since} />
      <Ledger columns={COLUMNS} label="Budget">
        <LedgerRow tone="head" name="" figures={[{ ...mid, value: "yay!" }, { ...mid, value: "cost" }, { ...mid, value: "oops" }, { ...mid, value: "paid" }]} />
        {groups.map((g, i) => (
          <LedgerShare key={g.id} share={shareAt(i) ?? 0} before={shareAt(i - 1)} after={shareAt(i + 1)} spent={spentAt(i) ?? 0} spentBefore={spentAt(i - 1)} spentAfter={spentAt(i + 1)} done={groupClosedOut(g, opts)} style={{ borderTop: `1px solid ${semanticColors.surfaceBorder}`, padding: "10px 0" }}>
            {isOneLine(g) ? <LineRow ctx={ctx} line={g.lines[0]} top /> : <GroupRow ctx={ctx} group={g} />}
          </LedgerShare>
        ))}
        <LedgerRow
          tone="total"
          name={
            <>
              total
              <Marks words={[!everyPhase(opts) && `${PHASES.filter((p) => phases.includes(p)).map((p) => PHASE_WORDS[p]).join(" + ")} only`, under > 0 && `${dollars(under)} under on closed lines`]} />
            </>
          }
          figures={figures(paid, total.amount, sheetConfidence(budget.sheet, opts), total.low, total.high, null)} />
      </Ledger>
      {budget.canWrite && <EditPanel ctx={ctx} open={editing} onClose={() => setEditing(false)} />}
    </Stack>
  );
}

/** What is typed in the panel and not saved yet, by row. A row with a
 * way to save itself gives it; a form that saves several things at once
 * (a split, a payment) gives null and is only counted. */
type Unsaved = { set: (id: string, save: (() => Promise<boolean>) | null) => void; drop: (id: string) => void };
const UnsavedContext = createContext<Unsaved | null>(null);

/** Counts this row as unsaved while `dirty`, and not after. */
function useUnsaved(id: string, dirty: boolean, save?: () => Promise<boolean>) {
  const unsaved = useContext(UnsavedContext);
  const latest = useRef(save);
  latest.current = save;
  const saves = !!save;
  useEffect(() => {
    if (!dirty || !unsaved) return;
    unsaved.set(id, saves ? () => latest.current!() : null);
    return () => unsaved.drop(id);
  }, [id, dirty, saves, unsaved]);
}

/** The floating panel a guide edits in. It keeps count of what is typed
 * and not saved: the foot of the panel saves all of it at once, and
 * closing with any left asks first (Austin, 2026-12-02: "we want to
 * avoid an accidental loss"). */
function EditPanel({ ctx, open, onClose }: { ctx: Ctx; open: boolean; onClose: () => void }) {
  const rows = useRef(new Map<string, (() => Promise<boolean>) | null>());
  const [count, setCount] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const unsaved = useMemo<Unsaved>(
    () => ({
      set: (id, save) => {
        rows.current.set(id, save);
        setCount(rows.current.size);
      },
      drop: (id) => {
        rows.current.delete(id);
        setCount(rows.current.size);
      },
    }),
    [],
  );
  // Nothing left to lose, however it got saved: the question is over.
  useEffect(() => {
    if (count === 0) setLeaving(false);
  }, [count]);
  const close = () => (rows.current.size > 0 ? setLeaving(true) : onClose());
  const leave = () => {
    setLeaving(false);
    onClose();
  };
  const saveAll = async () => {
    setBusy(true);
    // Still unsaved after: a row that was refused (it says why on
    // itself), or a payment or a split, which have their own buttons.
    let left = 0;
    try {
      // One at a time, in the order they were touched.
      for (const save of [...rows.current.values()]) {
        if (!save || !(await save())) left += 1;
      }
    } finally {
      setBusy(false);
    }
    if (leaving && left === 0) leave();
  };
  const some = `${count} ${count === 1 ? "change" : "changes"}`;
  const canSaveAll = [...rows.current.values()].some(Boolean);
  return (
    <Modal open={open} onClose={close} title="Edit the budget" maxWidth={760}>
      <UnsavedContext.Provider value={unsaved}>
        <EditSheet ctx={ctx} />
      </UnsavedContext.Provider>
      {count > 0 && (
        <Cluster gap={3} align="center" className={textSize.sm} style={{ borderTop: `1px solid ${semanticColors.surfaceBorder}`, paddingTop: 10, marginTop: 10, justifyContent: "flex-end" }}>
          <span style={quiet}>
            {some} not saved{canSaveAll ? "" : ": a payment, saved with its own button"}
            {leaving ? ". Close anyway?" : ""}
          </span>
          {canSaveAll && (
            <button type="button" className={button({ variant: "primary", size: "compact" })} disabled={busy} onClick={saveAll}>
              Save all
            </button>
          )}
          {leaving && (
            <>
              <button type="button" className={link} onClick={leave}>
                Close without saving
              </button>
              <button type="button" className={link} onClick={() => setLeaving(false)}>
                Keep editing
              </button>
            </>
          )}
        </Cluster>
      )}
    </Modal>
  );
}

/** The whole sheet to edit, in the floating panel: every group, its
 * lines in small boxes, under one row of column words. It scrolls
 * inside the panel. */
function EditSheet({ ctx }: { ctx: Ctx }) {
  return (
    <div className={`${sprinkles({ fontFamily: "mono" })} ${textSize.sm}`} style={{ maxHeight: "70vh", overflowY: "auto", paddingRight: 6 }}>
      <EditCells name={null} cost={<span className={margin}>cost</span>} sure={<span className={margin}>how sure</span>} basis={<span className={margin}>based on</span>} />
      {ctx.page.sheet.groups.map((g) => (
        <div key={g.id} style={{ borderTop: `1px solid ${semanticColors.surfaceBorder}`, padding: "10px 0" }}>
          <EditGroup ctx={ctx} group={g} />
        </div>
      ))}
    </div>
  );
}

/** One edit row's layout: room for a caret, a name, then the cost, how
 * sure and the basis in columns that line up down the panel. On a
 * narrow screen the name takes its own line. */
function EditCells({ caret, name, cost, sure, basis }: { caret?: ReactNode; name: ReactNode; cost: ReactNode; sure: ReactNode; basis: ReactNode }) {
  return (
    <Cluster gap={2} align="center" style={{ padding: "2px 0" }}>
      <Cluster gap={1} align="baseline" style={{ flex: "1 1 13rem", minWidth: 0, flexWrap: "nowrap" }}>
        <span style={{ flex: `0 0 ${CHEVRON - 4}px` }}>{caret}</span>
        <span style={{ minWidth: 0 }}>{name}</span>
      </Cluster>
      {/* The three boxes give a little on a narrow phone rather than run off the panel. */}
      <Cluster gap={2} align="center" style={{ flexWrap: "nowrap", flex: "0 1 calc(18.25rem + 16px)", minWidth: 0, maxWidth: "100%" }}>
        <span style={{ flex: "0 1 7rem", minWidth: 0 }}>{cost}</span>
        <span style={{ flex: "0 1 4.5rem", minWidth: 0 }}>{sure}</span>
        <span style={{ flex: "0 1 6.75rem", minWidth: 0 }}>{basis}</span>
      </Cluster>
    </Cluster>
  );
}

/** The twirl-down's caret as a button of its own, for a row that holds
 * boxes: a `Disclosure`'s whole row is its click, and a row you type in
 * can't be that. Same drawing, same turn. */
function Caret({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" aria-expanded={open} aria-label={label} onClick={onToggle} style={{ background: "none", border: 0, padding: "2px 3px", cursor: "pointer", color: semanticColors.textSubtle, lineHeight: 0 }}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" style={{ transform: open ? "rotate(90deg)" : undefined, transition: "transform 120ms ease" }}>
        <path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

function StartBudget({ act }: { act: Ctx["act"] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Stack gap={3}>
      <p className={textSize.sm} style={quiet}>
        No budget here yet. Starting one lays out the standard lines, empty, for you to fill in.
      </p>
      {error && <Problem>{error}</Problem>}
      <div>
        <button
          type="button"
          className={button({ variant: "primary" })}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(await act({ act: "start" }));
            setBusy(false);
          }}
        >
          Start the budget
        </button>
      </div>
    </Stack>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className={textSize.sm} style={{ color: semanticColors.textDanger, margin: 0 }}>
      {children}
    </p>
  );
}

const DAY_MS = 86_400_000;
const dayNumber = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY_MS);
const dayAt = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

/** The sheet's timeline, from the first day anything on it is dated to
 * today, with a handle to drag (Austin, 2026-12-08: "the project is
 * shown as a timeline and a slider can be dragged left to right. The
 * date shows as the slider moves like time travel"). The day follows
 * the handle as it moves; the sheet follows a moment after it rests.
 * The button at its left goes back to the start (the handle itself is
 * how you go back a little), and once back, returns to today.
 *
 * The row is always here and always the same height, whichever day is
 * showing, so going back in time moves nothing else on the page. The
 * day is the page's address (`?asOf=`), so it can be sent to somebody;
 * dragging replaces the address and leaves no trail in the Back button. */
function TimeTravel({ asOf, since }: { asOf: string | null; since: string }) {
  const [, setParams] = useSearchParams();
  // Today is the browser's day, known once the page is in it: the
  // server's can be a different one.
  const [today, setToday] = useState("");
  useEffect(() => setToday(localDateString()), []);
  // The day under the handle while it is ahead of what the page has loaded.
  const [held, setHeld] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  useEffect(() => {
    if (held !== null && held === (asOf ?? today)) setHeld(null);
  }, [held, asOf, today]);
  // Once the page has answered and the handle is at rest, the handle
  // shows what was loaded, whatever was asked for: a day the server
  // would not give (its clock a day behind this one) must not leave the
  // handle on a day the sheet is not showing.
  const navigation = useNavigation();
  const asked = useRef(false);
  useEffect(() => {
    if (navigation.state !== "idle" || !asked.current || timer.current) return;
    asked.current = false;
    setHeld(null);
  }, [navigation.state]);

  const first = today && since > today ? today : since;
  const span = today ? dayNumber(today) - dayNumber(first) : 0;
  const shown = held ?? asOf ?? today;
  // Any day the page was given is an earlier one, today's own included
  // (a link, a clock a day off): the way back is always offered.
  const back = held !== null ? !!today && held < today : !!asOf;
  const at = today && shown ? Math.min(span, Math.max(0, dayNumber(shown) - dayNumber(first))) : 0;

  const load = (value: string) =>
    setParams(
      (params) => {
        const next = new URLSearchParams(params);
        if (value < today) next.set("asOf", value);
        else next.delete("asOf");
        return next;
      },
      { preventScrollReset: true, replace: true },
    );
  const go = (value: string, wait: number) => {
    setHeld(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      asked.current = true;
      load(value);
    }, wait);
  };

  return (
    <Cluster gap={3} align="center" className={textSize.sm} style={{ minHeight: "2rem" }}>
      <button type="button" className={button({ variant: "outline", size: "compact" })} style={{ flex: "none", minWidth: "10.5rem" }} disabled={!today || (span === 0 && !back)} onClick={() => go(back ? today : first, 0)}>
        {back ? "Return to today" : "Go back to the start"}
      </button>
      {/* Not a live region: the slider says the day itself (`aria-valuetext`). */}
      <span className={sprinkles({ fontFamily: "mono" })} style={{ flex: "none", minWidth: "8.5rem", ...(back ? {} : quiet) }}>
        {shown ? day(shown) : ""}
      </span>
      <input
        type="range"
        min={0}
        max={Math.max(1, span)}
        step={1}
        value={today ? at : 1}
        disabled={!today || span === 0}
        aria-label="The day the sheet is shown as of"
        aria-valuetext={shown ? day(shown) : undefined}
        onChange={(e) => go(dayAt(dayNumber(first) + Number(e.target.value)), 180)}
        // Wide enough to drag: on a phone it takes the line under the button and the day.
        style={{ flex: "1 1 14rem", minWidth: 0, accentColor: semanticColors.textBrand }}
      />
    </Cluster>
  );
}

/** The inks, named once, so colour is never the only way to tell. */
function Legend({ sheet }: { sheet: BudgetPage["sheet"] }) {
  // `paid` was a basis until 2026-12-07. It is named only while a cost
  // saved that way is still showing.
  const old = sheet.groups.some((g) => (g.carrying && g.own?.basis === "paid") || g.lines.some((l) => !l.hidden && l.current?.basis === "paid"));
  const bases: Basis[] = old ? [...ENTRY_BASES, "paid"] : [...ENTRY_BASES];
  return (
    <span className={sprinkles({ fontFamily: "mono" })} style={quiet}>
      {bases.map((b, i) => (
        <span key={b}>
          {i > 0 && " · "}
          <span className={ink({ basis: b })}>{b}</span>
        </span>
      ))}
    </span>
  );
}

/** A row's four figures: yay!, the number in its ink over the confidence, oops, and what is paid. */
function figures(paid: number, amount: number | null, confidence: number | null, low: number, high: number, basis: Basis | null, /** One number with no range: nothing under yay! or oops. */ one?: boolean): LedgerFigure[] {
  // What has been paid: money that moved, in its own deep green
  // (`paidInk`), in a plain weight on every row (the cost is the row's heavy number), and
  // nothing at all where nothing is.
  const spent: LedgerFigure = paid > 0 ? { ...mid, label: "paid", value: <span className={paidInk} style={{ fontWeight: 400 }}>{dollars(paid)}</span> } : { value: null };
  if (amount === null) return [{ value: null }, { ...mid, value: <span style={quiet}>·</span> }, { value: null }, spent];
  const cost = (
    <LedgerUnder note={confidence === null ? null : percent(confidence)}>
      <span className={basis ? ink({ basis }) : undefined}>{dollars(amount)}</span>
    </LedgerUnder>
  );
  // No arrows where there is no range to reach across: a row whose
  // yay! and oops both print as its cost (100% sure) (Austin, 2026-12-10).
  const ranged = dollars(low) !== dollars(amount) || dollars(high) !== dollars(amount);
  if (one) return [{ value: null }, { ...mid, value: cost }, { value: null }, spent];
  return [
    { ...mid, label: "yay!", value: <span style={quiet}>{dollars(low)}</span> },
    // From the cost out to each end: an arrow off toward yay!, and one toward oops.
    { ...mid, value: ranged ? <LedgerReach>{cost}</LedgerReach> : cost },
    { ...mid, label: "oops", value: <span style={quiet}>{dollars(high)}</span> },
    spent,
  ];
}

function entryFigures(entry: BudgetEntry | null, paid: number): LedgerFigure[] {
  if (!entry) return figures(paid, null, null, 0, 0, null);
  // The worked-out taxes: one number, in no ink (nobody based it on anything), with no confidence under it.
  if (entry.workedOut) return figures(paid, entry.amount, null, entry.amount, entry.amount, null, true);
  const { low, high } = lowHigh(entry);
  return figures(paid, entry.amount, entry.confidence, low, high, entry.basis);
}

/** What the linked documents add up to, one sum per kind, typed small.
 * A tick when one of the sums is the guide's cost. */
function SupportLine({ docs, amount }: { docs: LinkedDocument[]; amount: number | null }) {
  const support = supportFor(docs);
  const unconfirmed = docs.filter((d) => !d.confirmed).length;
  if (support.length === 0 && unconfirmed === 0) return null;
  // To the cent: sums of receipts with cents are not exact in floating point.
  const agrees = amount !== null && support.some((s) => Math.round(s.total * 100) === Math.round(amount * 100));
  return (
    <p className={margin} style={{ margin: 0 }}>
      {agrees && "✓ "}
      {support.map((s) => `${KIND_WORDS[s.kind]} ${dollars(s.total)}`).join(" · ")}
      {unconfirmed > 0 && `${support.length ? " · " : ""}${unconfirmed} not confirmed`}
    </p>
  );
}

/** The entry a note was first written on. An adjusted cost keeps the
 * note that was showing, so the latest entry can carry words somebody
 * else wrote earlier: the pen is signed by whoever wrote them, on the
 * day they did. `entries` is newest first. */
function noteOrigin(entry: BudgetEntry, entries: BudgetEntry[]): BudgetEntry {
  let at = entries.findIndex((h) => h.id === entry.id);
  if (at < 0) return entry;
  while (at + 1 < entries.length && entries[at + 1].note === entry.note) at += 1;
  return entries[at];
}

/** Every entry, newest first. A note is said once, on the entry it was
 * first written on, and not at all when it is the one already written
 * above in the pen (`current`'s). */
function History({ entries, names, current }: { entries: BudgetEntry[]; names: BudgetNames; current?: BudgetEntry | null }) {
  if (entries.length === 0) return null;
  const above = current?.note ? noteOrigin(current, entries).id : null;
  return (
    <ul className={margin} style={{ listStyle: "none", padding: 0, margin: 0 }}>
      {entries.map((h, i) => (
        <li key={h.id}>
          {day(h.date)} · {names[h.authorHumanId] ?? "someone"} · <span className={ink({ basis: h.basis })}>{dollars(h.amount)}</span> at {percent(h.confidence)} · {h.basis}
          {h.note && h.note !== entries[i + 1]?.note && h.id !== above && <> · {h.note}</>}
        </li>
      ))}
    </ul>
  );
}

/** One part of what opens under a row, with its word down the left
 * (`payments`, `documents`, `history`), so the eye finds a part by its
 * word and the parts' own lines start on one edge. */
function Part({ word, children }: { word: string; children: ReactNode }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "11ch minmax(0, 1fr)", columnGap: 12, alignItems: "baseline" }} className={margin}>
      <span>{word}</span>
      <div>{children}</div>
    </div>
  );
}

/** What opens under a row when it is read: the guide's note in the pen,
 * then what has been paid, the documents behind the cost, and how it
 * got here, each under its own word. One block, set off by a rule down
 * its left side. */
function Unpacked({ ctx, entry, history, docs, payments, tpt, children, foot }: { ctx: Ctx; entry: BudgetEntry | null; history: BudgetEntry[]; docs?: LinkedDocument[]; payments?: BudgetPayment[]; /** The TPT worked out on the line, in words. */ tpt?: string | null; children?: ReactNode; /** Under everything else: a guide's way to edit the line here. */ foot?: ReactNode }) {
  const wrote = entry?.note ? noteOrigin(entry, history) : null;
  return (
    <div style={{ borderLeft: `2px solid ${semanticColors.surfaceBorder}`, padding: "4px 0 4px 12px", margin: "6px 0 12px" }}>
      <Stack gap={3}>
        {children}
        {entry?.note && wrote && (
          <div>
            <p className={pen} style={{ margin: 0 }}>
              {entry.note}
            </p>
            <p className={margin} style={{ margin: 0 }}>
              {ctx.names[wrote.authorHumanId] ?? "someone"}, {day(wrote.date)}
            </p>
          </div>
        )}
        {payments && payments.length > 0 && (
          <Part word="payments">
            <PaymentList payments={payments} />
          </Part>
        )}
        {tpt && <Part word="TPT">{tpt}</Part>}
        {docs && docs.length > 0 && (
          <Part word="documents">
            <DocumentList ctx={ctx} docs={docs} />
            <SupportLine docs={docs} amount={entry?.amount ?? null} />
          </Part>
        )}
        {history.length > 0 && (
          <Part word="history">
            <History entries={history} names={ctx.names} current={entry} />
          </Part>
        )}
        {foot}
      </Stack>
    </div>
  );
}

/** What was paid on a line, newest first, each with the route it took.
 * `onVoid` is a guide's, while editing. */
function PaymentList({ payments, onVoid }: { payments: BudgetPayment[]; onVoid?: (id: string) => void }) {
  return (
    <Stack gap={1}>
      {payments.map((p) => (
        <Cluster key={p.id} gap={2} className={margin}>
          <span>
            paid {dollars(p.amount)} {ROUTE_WORDS[p.route]} · {day(p.date)}
            {p.note && ` · ${p.note}`}
          </span>
          {onVoid && (
            <button type="button" className={link} onClick={() => onVoid(p.id)}>
              remove
            </button>
          )}
        </Cluster>
      ))}
    </Stack>
  );
}

/** What a line's marks say after its name. */
function lineMarks(line: BudgetLine, docs: LinkedDocument[], withNote: boolean): (string | false)[] {
  return [
    line.closedOut && (lineUnder(line) > 0 ? `closed out ${dollars(lineUnder(line))} under` : "closed out"),
    line.beyondBuild && "beyond the build",
    !!line.current?.workedOut && "worked out",
    withNote && !!line.current?.note && "note",
    docs.length > 0 && `${docs.length} ${docs.length === 1 ? "document" : "documents"}`,
  ];
}

/** The quiet words after a row's name: what there is to open it for. */
function Marks({ words }: { words: (string | false | null | undefined)[] }) {
  const said = words.filter(Boolean);
  return said.length === 0 ? null : <span className={margin}> {said.join(" · ")}</span>;
}

/** A group the standard list gives one line, still holding only that
 * line: drawn as the line. Asked of the list, not of how many lines
 * arrived, because a reader who doesn't write is sent no hidden lines,
 * and a group with all but one hidden must not turn into that line (and
 * lose a cost the group carries). */
function isOneLine(group: BudgetGroup): boolean {
  return group.lines.length === 1 && budgetGroup(group.id)?.lines.length === 1;
}

/** A group's cost on the sheet as it shows: its one cost while it
 * carries one, the sum of its lines after. */
function groupCost(group: BudgetGroup, opts: Shown): number {
  return groupSums(group, opts).amount ?? 0;
}

/** A cost as a share of the build's largest group, for the drawing
 * behind a row; never more than the whole width. */
function shareOf(cost: number | null | undefined, most: number): number {
  return most > 0 && cost && cost > 0 ? Math.min(1, cost / most) : 0;
}

/** What is paid, as a share of the width, on the row's own scale: the
 * part of the row's cost drawing that is spent. A row drawn narrower
 * than the width can run past its cost and show it; a row whose cost
 * already fills the width (the largest group, or land beyond the build)
 * fills up and stops, so an overrun there is in the words only. With no
 * cost on the row, paid is drawn against the build like a cost. */
function spentShare(paid: number, cost: number | null | undefined, most: number): number {
  if (!(paid > 0)) return 0;
  if (!cost || cost <= 0) return shareOf(paid, most);
  return Math.min(1, shareOf(cost, most) * (paid / cost));
}

/** A group, read: closed it is its name and its figures; open, its lines. */
function GroupRow({ ctx, group }: { ctx: Ctx; group: BudgetGroup }) {
  const opts: Shown = { beyondBuild: ctx.showDirect, phases: ctx.phases };
  const lines = shownLines(group, opts);
  const drawn = lines.filter((l) => !l.hidden);
  const lineShare = (i: number) => (i < 0 || i >= drawn.length ? undefined : shareOf(drawn[i].current?.amount, ctx.most));
  const lineSpent = (i: number) => (i < 0 || i >= drawn.length ? undefined : spentShare(paymentsTotal(drawn[i]), drawn[i].current?.amount, ctx.most));
  const carrying = carriesHere(group, opts);
  const under = cameInUnder(lines);
  return (
    <Disclosure
      flush
      summary={
        <LedgerRow
          tone="group"
          name={
            <>
              {group.name}
              <Marks words={[groupClosedOut(group, opts) && "closed out", under > 0 && `${dollars(under)} under`, carrying && !!group.own?.note && "note"]} />
            </>
          }
          figures={groupFigures(ctx, group)}
        />
      }
    >
      {
        <>
          {/* One number for the whole group, from before a cost could
              only go on a line (Austin, 2026-12-13: "why not just show
              all the open lines"). Its lines are here like any group's;
              the first cost on one of them replaces the group's number. */}
          {carrying && (
            <Unpacked ctx={ctx} entry={group.own} history={group.ownHistory}>
              <p className={margin} style={{ margin: 0 }}>
                One cost for all of {group.name} so far.{ctx.page.keepsBudget ? " The first cost on one of its lines replaces it." : ""}
              </p>
            </Unpacked>
          )}
          {drawn.map((l, i) => (
            <LedgerShare key={l.id} share={lineShare(i) ?? 0} before={lineShare(i - 1)} after={lineShare(i + 1)} spent={lineSpent(i) ?? 0} spentBefore={lineSpent(i - 1)} spentAfter={lineSpent(i + 1)} done={l.closedOut} nested>
              <LineRow ctx={ctx} line={l} />
            </LedgerShare>
          ))}
          {!group.carrying && group.ownHistory.length > 0 && (
            <div style={{ paddingLeft: CHEVRON }}>
              <p className={margin} style={{ margin: 0 }}>
                Before it was split{group.split ? `, ${day(group.split.date)}` : ""}:
              </p>
              <History entries={group.ownHistory} names={ctx.names} />
            </div>
          )}
        </>
      }
    </Disclosure>
  );
}

/** A group's own row of figures: its one cost while it carries one, the
 * sum of its lines after with how sure they are together (weighted by
 * cost), nothing while every line is empty. */
function groupFigures(ctx: Ctx, group: BudgetGroup): LedgerFigure[] {
  const opts: Shown = { beyondBuild: ctx.showDirect, phases: ctx.phases };
  const paid = groupPaid(group, opts);
  if (carriesHere(group, opts)) return entryFigures(group.own, paid);
  if (shownLines(group, opts).every((l) => !l.current)) return figures(paid, null, null, 0, 0, null);
  const sums = groupSums(group, opts);
  return figures(paid, sums.amount, groupConfidence(group, opts), sums.low, sums.high, null);
}

/** A line, read. It opens when there is something under it, and for
 * whoever keeps the budget whether or not there is, since that is
 * where they edit it. */
function LineRow({ ctx, line, top }: { ctx: Ctx; line: BudgetLine; /** A group of one line, shown as the line. */ top?: boolean }) {
  const docs = ctx.page.documents[line.id] ?? [];
  // Editing where it is read (Austin, 2026-12-08: "an organic way to
  // edit displayed material without crowding in extra UI"). Opening a
  // line is already how a reader asks for more of it; for a guide the
  // opened line ends in one quiet "Edit", and its detail becomes the
  // line's own edit row, here. Closed rows carry nothing extra. The
  // panel behind the sheet's Edit button is still the way to fill in
  // many lines at once.
  // Whoever keeps the budget gets the line laid out for editing whatever
  // day is showing; back in time the way in is there and off, so going
  // back moves nothing on the page.
  const keeps = ctx.page.keepsBudget;
  const canEdit = ctx.page.canWrite;
  const [wantsEdit, setWantsEdit] = useState(false);
  const editing = wantsEdit && canEdit;
  // Something typed and not saved in the block: the cost row, or a
  // payment or a picked document under it.
  const [costDirty, setCostDirty] = useState(false);
  const [moreDirty, setMoreDirty] = useState(false);
  const dirty = costDirty || moreDirty;
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!canEdit) setWantsEdit(false);
  }, [canEdit]);
  useEffect(() => {
    if (!dirty) setAsked(false);
  }, [dirty]);
  if (line.hidden) return null;
  const row = (
    <LedgerRow
      tone={top ? "group" : "line"}
      name={
        <>
          {line.name}
          <Marks words={lineMarks(line, docs, true)} />
        </>
      }
      figures={entryFigures(line.current, paymentsTotal(line))}
    />
  );
  const tax = ctx.page.sheet.tax;
  const workedOut = !!line.current?.workedOut;
  const empty = line.history.length === 0 && docs.length === 0 && line.payments.length === 0 && !workedOut && !(line.tpt > 0);
  // With nothing under it a line doesn't open, except for a guide, who
  // opens it to put something there.
  if (empty && !keeps) return <div style={{ padding: `5px 0 5px ${CHEVRON}px`, ...(line.current ? {} : quiet) }}>{row}</div>;
  return (
    <Disclosure flush summary={<div style={line.current ? undefined : quiet}>{row}</div>}>
      {editing ? (
        <div style={{ borderLeft: `2px solid ${semanticColors.surfaceBorder}`, padding: "4px 0 4px 12px", margin: "6px 0 12px" }}>
          <Stack gap={2}>
            {/* Taxes take a rate and nothing else: no cost row to compete with it. */}
            {line.id !== TAX_LINE && <EditRow key={line.current?.id ?? "empty"} ctx={ctx} target={line.id} from={line.current} label={line.name} shownName={<span className={margin}>cost</span>} onDirty={setCostDirty} autoFocus />}
            {line.id === TAX_LINE && <TaxRate ctx={ctx} />}
            {/* Marking the line beyond the build can take this block away: not while something is typed in it. */}
            <LineMore ctx={ctx} line={line} docs={docs} flush onDirty={setMoreDirty} holdIf={() => costDirty} />
            <Cluster gap={3} align="center">
              {/* The guard is this button's and the mark above. Closing the twirl keeps what is
                  typed, out of sight. A tab, the timeline, the sheet's own Edit panel saving this
                  line, or another guide's save arriving, still drop it without asking. */}
              <button
                type="button"
                className={link}
                aria-label={`Done editing ${line.name}`}
                onClick={() => {
                  if (dirty) return setAsked(true);
                  setWantsEdit(false);
                }}
              >
                Done editing
              </button>
              {asked && dirty && (
                <span className={margin} role="status">
                  Save or cancel what's typed first.
                </span>
              )}
            </Cluster>
          </Stack>
        </div>
      ) : (
        <Unpacked
          ctx={ctx}
          entry={line.current}
          history={line.history}
          docs={docs}
          payments={line.payments}
          tpt={tax && line.tpt > 0 ? tptWords(line, tax.rate) : null}
          foot={
            keeps && (
              <div>
                <button type="button" className={link} aria-label={`Edit ${line.name}`} disabled={!canEdit} title={canEdit ? undefined : "Return to today to change the budget"} style={canEdit ? undefined : { opacity: 0.5, cursor: "default" }} onClick={() => setWantsEdit(true)}>
                  Edit
                </button>
              </div>
            )
          }
        >
          {workedOut && tax && <TaxWords tax={tax} />}
        </Unpacked>
      )}
    </Disclosure>
  );
}

/** A rate as typed: `5.46%`. */
function rateWords(rate: number): string {
  return `${Number(rate.toFixed(4))}%`;
}

/** The TPT on one line, said under it. */
function tptWords(line: BudgetLine, rate: number): string {
  return `${dollars(line.tpt)}: ${rateWords(rate)} of ${line.gc ? `the ${dollars(taxBase(line))} of it that goes through the GC` : `the ${dollars(taxBase(line))} paid through the GC`}`;
}

/** How the taxes line got its number, said where a typed cost would have its note. */
function TaxWords({ tax }: { tax: NonNullable<BudgetPage["sheet"]["tax"]> }) {
  return (
    <p className={margin} style={{ margin: 0 }}>
      TPT, worked out and not typed: {rateWords(tax.rate)} of the {dollars(tax.base)} that goes through the GC.
      {tax.onPaid > 0 && ` ${dollars(tax.onPaid)} of it is on what has been paid through the GC so far.`}
    </p>
  );
}

/** The project's TPT rate, typed once by a guide, and the only thing
 * entered for taxes: with it the taxes line is worked out from the
 * lines that go through the GC. The line takes no typed cost, with a
 * rate or without. */
function TaxRate({ ctx }: { ctx: Ctx }) {
  const tax = ctx.page.sheet.tax;
  const start = tax ? String(Number(tax.rate.toFixed(4))) : "";
  const [typed, setTyped] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setTyped(start), [start]);
  // Read as a number, so "5.0" or "5%" over a saved 5 is no change. Kept to four places, which is what the page says back.
  const cleaned = typed.replace(/[%\s]/g, "");
  const rate = cleaned === "" ? 0 : /^\d+(\.\d+)?$/.test(cleaned) ? Number(Number(cleaned).toFixed(4)) : NaN;
  const dirty = rate !== (tax ? Number(tax.rate.toFixed(4)) : 0);
  useUnsaved("tax-rate", dirty);
  const save = async () => {
    if (!(rate >= 0 && rate <= TAX_RATE_MAX)) return setError(`A TPT rate is a percentage up to ${TAX_RATE_MAX}, like 5.46.`);
    setBusy(true);
    const err = await ctx.act({ act: "tax-rate", rate });
    setBusy(false);
    setError(err);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) void save();
      }}
    >
      <Stack gap={2}>
        <Cluster gap={2} align="flex-end">
          <div style={{ width: "7rem" }}>
            <Input size="small" className={sprinkles({ textAlign: "right" })} label="TPT rate" name="tax-rate" value={typed} placeholder="none" onChange={(e) => setTyped(e.target.value)} />
          </div>
          <span style={{ ...quiet, paddingBottom: 6 }}>%</span>
          {dirty && (
            <>
              <button type="submit" className={button({ variant: "primary", size: "compact" })} disabled={busy}>
                Save
              </button>
              <button type="button" className={link} onClick={() => (setTyped(start), setError(null))}>
                Cancel
              </button>
            </>
          )}
        </Cluster>
        <p className={margin} style={{ margin: 0 }}>
          {tax
            ? `Taxes are worked out: ${rateWords(tax.rate)} of every cost marked "${THROUGH_GC}", less what was paid on it some other way.`
            : "With a rate, taxes are worked out from the costs that go through the GC (the trades and the contractor, unless a line says otherwise). The rate is the only thing entered for taxes. It is the rate on what the GC bills, after any deduction."}
        </p>
        {error && <Problem>{error}</Problem>}
      </Stack>
    </form>
  );
}

function docWords(d: LinkedDocument): string {
  return [d.vendor, d.kind, day(d.date), d.amount === null ? "" : dollars(d.amount)].filter(Boolean).join(" · ");
}

/** A line's linked documents, each opening the file. `onUnlink` is a
 * guide's, while editing. */
function DocumentList({ ctx, docs, onUnlink }: { ctx: Ctx; docs: LinkedDocument[]; onUnlink?: (fileId: string) => void }) {
  // A linked document opens over the sheet, in a window that closes
  // back onto the line it belongs to (Austin, 2026-12-08: "floating pop
  // ups that allow reviewing the file while still staying clearly
  // connected to the work at hand"). It is still a link: a middle click
  // or a modified one opens it in a tab of its own, as the window's own
  // link does.
  const [viewing, setViewing] = useState<LinkedDocument | null>(null);
  const hrefOf = (d: LinkedDocument) => `/newspaper/${ctx.projectFolderId}/budget-file/${d.fileId}`;
  return (
    <Stack gap={1}>
      {/* On the page's own layer, not this row's: a row is its own stacking context (its share
          drawing), and a window inside one is painted over by every row after it. `viewing` is
          only ever set by a click, so the page is there to hang it on. */}
      {viewing &&
        createPortal(
          <Modal open onClose={() => setViewing(null)} title={docWords(viewing)} maxWidth={960}>
            <Stack gap={2}>
              <iframe title={docWords(viewing)} src={hrefOf(viewing)} style={{ width: "100%", height: "72vh", border: `1px solid ${semanticColors.surfaceBorder}`, borderRadius: 6, background: semanticColors.surfacePage }} />
              <a className={`${link} ${textSize.sm}`} href={hrefOf(viewing)} target="_blank" rel="noreferrer">
                Open it in its own tab
              </a>
            </Stack>
          </Modal>,
          document.body,
        )}
      {docs.map((d) => (
        <Cluster key={d.fileId} gap={2} className={margin}>
          {d.confirmed ? (
            <a
              className={link}
              href={hrefOf(d)}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                // A plain click opens the window here; anything else is the browser's.
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                setViewing(d);
              }}
            >
              {docWords(d)}
            </a>
          ) : (
            <span>{docWords(d)} · not confirmed</span>
          )}
          {onUnlink && (
            <button type="button" className={link} onClick={() => onUnlink(d.fileId)}>
              unlink
            </button>
          )}
        </Cluster>
      ))}
    </Stack>
  );
}

/** A group, edited: always open, every line's cost in a box. */
function EditGroup({ ctx, group }: { ctx: Ctx; group: BudgetGroup }) {
  const one = group.lines.length === 1;
  const lines = group.lines.filter((l) => !l.hidden);
  const hidden = group.lines.filter((l) => l.hidden);
  const carrying = !!(group.carrying && group.own);
  const actions = <GroupActions ctx={ctx} group={group} hidden={hidden} />;
  return (
    <Stack gap={2}>
      {!one && <EditCells name={<strong>{group.name}</strong>} cost={<GroupSum ctx={ctx} group={group} />} sure={<GroupSure group={group} />} basis={null} />}
      {
        <>
          {/* The group's own number is not edited (a cost goes on a line): the first line's cost replaces it. */}
          {carrying && (
            <p className={margin} style={{ margin: 0 }}>
              One cost for all of {group.name} so far. The first cost on one of its lines replaces it.
            </p>
          )}
          {/* A group of one line has no row of its own: what a guide does to the group sits under the line's More. */}
          {lines.map((l) => <EditLine key={l.id} ctx={ctx} line={l} bold={one} more={one ? actions : undefined} />)}
        </>
      }
      {(!one || lines.length === 0) && actions}
    </Stack>
  );
}

/** What a group comes to, said quietly beside its name while editing. */
function GroupSum({ ctx, group }: { ctx: Ctx; group: BudgetGroup }) {
  // The panel lists every line whatever the viewer's switch says, so the
  // sum beside them counts every line too.
  const sums = groupSums(group, { beyondBuild: true });
  if (group.lines.every((l) => l.hidden || !l.current) && !group.own) return null;
  return <span style={{ ...quiet, paddingLeft: "1.1rem" }}>{dollars(group.carrying && group.own ? group.own.amount : sums.amount)}</span>;
}

/** How sure the group's lines are together, beside its sum: worked out
 * from what is saved (not what is typed and unsaved), over every line
 * showing in the panel, like the sum. Nothing while the group carries
 * its own number: that confidence is in the box on the row below. */
function GroupSure({ group }: { group: BudgetGroup }) {
  const sure = groupConfidence(group, { beyondBuild: true });
  if (sure === null) return null;
  return <span style={{ ...quiet, display: "block", textAlign: "right" }}>{percent(sure)}</span>;
}

/** A line, edited: its cost in a box, and behind its caret the rest. */
function EditLine({ ctx, line, bold, more: extra }: { ctx: Ctx; line: BudgetLine; bold?: boolean; more?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (open) setOpened(true);
  }, [open]);
  const docs = ctx.page.documents[line.id] ?? [];
  // A cost saved as "paid" before payments were counted (until
  // 2026-12-07). The sheet proposes the payment it stood for; a guide
  // picks the route and adds it, or doesn't. Nothing is converted
  // without them.
  // Whatever the cost is based on now: changing the basis first must
  // not lose the offer.
  // Offered until the line's payments come to what was marked paid: a
  // payment from before then (a client's, recorded as on top of the
  // cost) must not hide it.
  const marked = line.history.find((h) => h.basis === "paid" && h.amount > 0) ?? null;
  const old = marked && paymentsTotal(line) < marked.amount ? marked : null;
  const [proposed, setProposed] = useState<{ amount: string; date: string } | null>(null);
  const marks = <Marks words={[...lineMarks(line, docs, false), paymentsTotal(line) > 0 && `paid ${dollars(paymentsTotal(line))}`]} />;
  const caret = <Caret open={open} onToggle={() => setOpen(!open)} label={`More on ${line.name}`} />;
  return (
    <div>
      {line.id === TAX_LINE ? (
        // Taxes take a rate and nothing else: the number is said, with no boxes to type in.
        <EditCells
          caret={caret}
          name={
            <span style={{ fontWeight: bold ? 600 : undefined }}>
              {line.name}
              {marks}
            </span>
          }
          cost={line.current ? <span style={{ ...quiet, paddingLeft: "1.1rem" }}>{dollars(line.current.amount)}</span> : null}
          sure={null}
          basis={null}
        />
      ) : (
        <EditRow key={line.current?.id ?? "empty"} ctx={ctx} target={line.id} from={line.current} label={line.name} bold={bold} marks={marks} caret={caret} />
      )}
      {line.id === TAX_LINE && (
        <div style={{ margin: `4px 0 8px ${CHEVRON}px` }}>
          <TaxRate ctx={ctx} />
        </div>
      )}
      {old && !proposed && (
        <p className={margin} style={{ margin: `2px 0 6px ${CHEVRON}px` }}>
          Marked paid before payments were counted.{" "}
          <button
            type="button"
            className={link}
            onClick={() => {
              setProposed({ amount: old.amount.toLocaleString("en-US", { maximumFractionDigits: 2 }), date: old.date });
              setOpen(true);
            }}
          >
            Record {dollars(old.amount)} as paid on {day(old.date)}
          </button>
        </p>
      )}
      {/* Drawn once opened and kept after, so closing the caret keeps a half-typed payment. Taking
          up the offer above starts the block again with the offered payment in its form. */}
      {(open || opened) && (
        <div hidden={!open}>
          <LineMore key={proposed ? "proposed" : "plain"} ctx={ctx} line={line} docs={docs} extra={extra} proposed={proposed} onProposalDone={() => setProposed(null)} />
        </div>
      )}
    </div>
  );
}

/** Behind a line's caret: what is already on the line (payments, linked
 * documents), then one quiet row of what a guide can do to it. A form
 * shows only once its act is picked (Austin, 2026-12-07: "all the info
 * shows up at once, not only what you need to focus on"), one at a time. */
function LineMore({
  ctx,
  line,
  docs,
  extra,
  proposed,
  onProposalDone,
  flush,
  onDirty,
  holdIf,
}: {
  ctx: Ctx;
  line: BudgetLine;
  docs: LinkedDocument[];
  extra?: ReactNode;
  /** A payment to start the form with, once. */
  proposed?: { amount: string; date: string } | null;
  /** The offered payment was added or turned down: the next form is empty. */
  onProposalDone?: () => void;
  /** Drawn inside a block that already has its rule and inset (on the sheet). */
  flush?: boolean;
  /** Told whenever a payment is half typed or a document is picked and not linked. */
  onDirty?: (dirty: boolean) => void;
  /** Something else typed beside this block that hiding or marking the line would drop. */
  holdIf?: () => boolean;
}) {
  const [doing, setDoing] = useState<"nothing" | "payment" | "document" | "closing">(proposed ? "payment" : "nothing");
  // What the line's cost still has unpaid, in cents so a cost paid to
  // the cent reads as paid. Closing out a line with some of it unpaid
  // first offers the rest as one payment (Austin, 2026-12-14: closed
  // out "implies that the work is completed and paid for").
  const cost = line.current?.amount ?? null;
  const unpaid = cost === null ? 0 : Math.max(0, Math.round(cost * 100) - Math.round(paymentsTotal(line) * 100)) / 100;
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const typed = ((doing === "payment" || doing === "closing") && paying) || (doing === "document" && pick !== "");
  const told = useRef(onDirty);
  told.current = onDirty;
  useEffect(() => {
    told.current?.(typed);
    return () => told.current?.(false);
  }, [typed]);
  // Hide and beyond the build can take the line, and so this block,
  // off the sheet. Where `holdIf` is given (on the sheet) they wait for
  // what is typed.
  const held = () => {
    if (!holdIf || !(holdIf() || typed)) return false;
    setError("Save or cancel what's typed first.");
    return true;
  };
  const { linkable } = ctx.page;
  const done = () => {
    setPick("");
    setDoing("nothing");
    // Whatever this block last said (a refusal, "save what's typed
    // first") was about what has just been added or put down.
    setError(null);
    if (proposed) onProposalDone?.();
  };
  return (
    <div style={flush ? { padding: "4px 0" } : { borderLeft: `2px solid ${semanticColors.surfaceBorder}`, padding: "4px 0 4px 12px", margin: `4px 0 10px ${CHEVRON}px` }}>
      <Stack gap={3}>
        {line.payments.length > 0 && <PaymentList payments={line.payments} onVoid={async (paymentId) => setError(await ctx.act({ act: "void-payment", paymentId }))} />}
        {docs.length > 0 && <DocumentList ctx={ctx} docs={docs} onUnlink={async (fileId) => setError(await ctx.act({ act: "unlink", fileId }))} />}
        {doing === "payment" && <PaymentForm ctx={ctx} line={line} onDone={done} proposed={proposed} onTyped={setPaying} />}
        {doing === "closing" && <PaymentForm key="closing" ctx={ctx} line={line} onDone={done} closing={unpaid} onTyped={setPaying} />}
        {doing === "document" && linkable.length > 0 && (
          <Cluster gap={2} align="center">
            <Select
              label={`A document for ${line.name}`}
              hideLabel
              name={`link-${line.id}`}
              size="small"
              value={pick}
              placeholder="Link a document…"
              options={linkable.map((d) => ({ value: d.fileId, label: docWords(d) }))}
              onChange={(e) => setPick(e.target.value)}
            />
            {pick && (
              <button
                type="button"
                className={button({ variant: "secondary", size: "compact" })}
                onClick={async () => {
                  const err = await ctx.act({ act: "link", lineId: line.id, fileId: pick });
                  setError(err);
                  if (!err) done();
                }}
              >
                Link it
              </button>
            )}
            <button type="button" className={link} onClick={done}>
              Cancel
            </button>
          </Cluster>
        )}
        {/* While the line is being closed out, its question is the only thing asked here. */}
        {doing !== "closing" && (
        <Cluster gap={4} align="center">
          {(doing === "nothing" || (doing === "document" && linkable.length === 0)) && (
            <button type="button" className={link} onClick={() => setDoing("payment")}>
              Add a payment
            </button>
          )}
          {doing === "nothing" && linkable.length > 0 && (
            <button type="button" className={link} onClick={() => setDoing("document")}>
              Link a document
            </button>
          )}
          {/* Each takes effect as it is pressed and shows how the line stands. Chips, like the
              sheet's own at the top (Austin, 2026-12-15); they were switches before. */}
          <Chip
            active={line.closedOut}
            onClick={async () => {
              // With some of the cost unpaid the chip asks first, and stays off until answered.
              // Not the worked-out taxes: there is no cost of a guide's to bring down to what was paid.
              if (!line.closedOut && unpaid > 0 && !line.current?.workedOut) return setDoing("closing");
              setError(await ctx.act({ act: line.closedOut ? "reopen" : "close", lineId: line.id }));
            }}
          >
            {CLOSED}
          </Chip>
          <Chip active={line.beyondBuild} onClick={async () => (held() ? undefined : setError(await ctx.act({ act: "mark", lineId: line.id, beyondBuild: !line.beyondBuild })))}>
            {BEYOND}
          </Chip>
          {/* Whether TPT is worked out on this line's cost. There once the project has a rate. */}
          {ctx.page.sheet.tax && line.id !== TAX_LINE && (
            <Chip active={line.gc} onClick={async () => setError(await ctx.act({ act: "gc", lineId: line.id, gc: !line.gc }))}>
              {THROUGH_GC}
            </Chip>
          )}
          {/* Taking a line off this project's sheet (a remodel has no site utilities) is the
              panel's: that is where it is brought back, under its group. On the sheet the line
              would vanish with no way back in sight. */}
          {!flush && (
            <button type="button" className={link} onClick={async () => (held() ? undefined : setError(await ctx.act({ act: "hide", lineId: line.id })))}>
              Hide this line
            </button>
          )}
        </Cluster>
        )}
        {extra}
        {error && <Problem>{error}</Problem>}
      </Stack>
    </div>
  );
}

/** A payment on the line: how much, the day (today unless changed),
 * what it was, and the route it took. The route has no starting value:
 * a guide says it each time. It is kept under the line's cost, changes
 * no cost, and counts toward what the line has paid to date. */
function PaymentForm({
  ctx,
  line,
  onDone,
  proposed,
  closing,
  onTyped,
}: {
  ctx: Ctx;
  line: BudgetLine;
  onDone: () => void;
  proposed?: { amount: string; date: string } | null;
  /** The line is being closed out with this much of its cost unpaid: the
   * form starts with it, and saving adds the payment and closes the line
   * in one write. */
  closing?: number;
  /** Told whether an amount or a note is typed. */
  onTyped?: (typed: boolean) => void;
}) {
  const rest = closing === undefined ? null : closing.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const [draft, setDraft] = useState({ amount: rest ?? proposed?.amount ?? "", date: proposed?.date ?? localDateString(), note: "", route: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typed = draft.amount.trim() !== "" || draft.note.trim() !== "";
  useUnsaved(`payment:${line.id}`, typed);
  const paidSoFar = paymentsTotal(line);
  const route = (
    <Select
      label="How it was paid"
      name={`paid-route-${line.id}`}
      size="small"
      value={draft.route}
      placeholder="Which way…"
      options={ROUTES.map((r) => ({ value: r, label: ROUTE_PICK[r] }))}
      onChange={(e) => setDraft({ ...draft, route: e.target.value })}
    />
  );
  const told = useRef(onTyped);
  told.current = onTyped;
  useEffect(() => {
    told.current?.(typed);
    return () => told.current?.(false);
  }, [typed]);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const amount = parseDollars(draft.amount);
        if (amount === null || amount <= 0) return setError("A payment is dollars, like 2,500.");
        if (!isRoute(draft.route)) return setError("Say which way it was paid.");
        setBusy(true);
        const payment = { amount, date: draft.date, note: draft.note, route: draft.route };
        const err = await ctx.act(rest === null ? { act: "payment", lineId: line.id, ...payment } : { act: "close", lineId: line.id, payment });
        setBusy(false);
        setError(err);
        if (!err) onDone();
      }}
    >
      <Stack gap={2}>
        {rest !== null && (
          <p className={margin} style={{ margin: 0 }}>
            Closing out {line.name}: ${rest} of its cost isn't down as paid. Was it?
          </p>
        )}
        <Cluster gap={2} align="flex-end">
          <div style={{ width: "8rem" }}>
            <Input size="small" autoFocus className={sprinkles({ textAlign: "right" })} label="Paid" name={`paid-amount-${line.id}`} value={draft.amount} placeholder="2,500" onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
          </div>
          <Input size="small" type="date" label="Date" name={`paid-date-${line.id}`} value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
          {rest !== null && route}
          {rest === null && (
          <div style={{ flex: "1 1 10rem" }}>
            <Input size="small" label="What it was" name={`paid-note-${line.id}`} value={draft.note} placeholder="Air testing, paid to Kevin" onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
          </div>
          )}
        </Cluster>
        <Cluster gap={3} align="flex-end">
          {rest === null && route}
          <button type="submit" className={button({ variant: "secondary", size: "compact" })} disabled={busy}>
            {rest === null ? "Add it" : "Yes, paid. Close it out"}
          </button>
          {rest !== null && (
            <button
              type="button"
              className={link}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                // Something paid and the rest not owed: the line came in under. Nothing paid at all:
                // the line closes as it stands (work that never happened).
                const err = await ctx.act(paidSoFar > 0 ? { act: "close", lineId: line.id, under: true } : { act: "close", lineId: line.id });
                setBusy(false);
                setError(err);
                if (!err) onDone();
              }}
            >
              {paidSoFar > 0 ? `No, it came in at ${dollars(paidSoFar)}, $${rest} under` : "No, close it with nothing paid"}
            </button>
          )}
          <button type="button" className={link} onClick={onDone}>
            Cancel
          </button>
        </Cluster>
        {error && <Problem>{error}</Problem>}
      </Stack>
    </form>
  );
}

type Draft = { amount: string; confidence: string; basis: Basis; date: string; note: string };

function draftFrom(entry: BudgetEntry | null): Draft {
  return {
    // As saved, not rounded: a row re-saved for its note alone must
    // send back the figures it was given.
    amount: entry ? entry.amount.toLocaleString("en-US", { maximumFractionDigits: 20 }) : "",
    confidence: entry ? String(Number((entry.confidence * 100).toFixed(6))) : "",
    basis: entry?.basis ?? "guess",
    date: localDateString(),
    // The note showing stays with an adjusted cost unless it is reworded.
    note: entry?.note ?? "",
  };
}

/** What a draft says, as the API takes it, or what is wrong with it. */
function readDraft(d: Draft): { amount: number; confidence: number; basis: Basis; date: string; note: string } | string {
  const amount = parseDollars(d.amount);
  if (amount === null) return "A cost is dollars, like 41,000.";
  const confidence = parsePercent(d.confidence);
  if (confidence === null) return "How sure is a percentage from 0 to 100.";
  return { amount, confidence, basis: d.basis, date: d.date, note: d.note };
}

function BasisChips({ value, onChange }: { value: Basis; onChange: (b: Basis) => void }) {
  return (
    <Cluster gap={1} role="group" aria-label="Based on">
      {ENTRY_BASES.map((b) => (
        <Chip key={b} active={value === b} onClick={() => onChange(b)}>
          {b}
        </Chip>
      ))}
    </Cluster>
  );
}

/** A cost for a line or a group, in boxes on its own row: the cost, how
 * sure, what it is based on. Stepping into one opens the rest (a note, the
 * date, which is today unless changed). Save and Cancel come once
 * something in the row has changed: a cost can't be saved again as it
 * stands, so confirming a figure on a later day means changing its
 * date, its basis or its note. */
function EditRow({
  ctx,
  target,
  from,
  label,
  bold,
  marks,
  caret,
  onCancel,
  shownName,
  onDirty,
  autoFocus,
}: {
  ctx: Ctx;
  target: string;
  from: BudgetEntry | null;
  /** What the row is, for its boxes' labels and, unless `shownName`, on the page. */
  label: string;
  bold?: boolean;
  marks?: ReactNode;
  caret?: ReactNode;
  onCancel?: () => void;
  /** Shown in place of the name, where the name is already above the row (on the sheet). */
  shownName?: ReactNode;
  /** Told whenever the row has, or no longer has, something typed and unsaved. */
  onDirty?: (dirty: boolean) => void;
  /** Put the cursor in the cost box when the row appears (opened by a press of "Edit"). */
  autoFocus?: boolean;
}) {
  const [start, setStart] = useState<Draft>(() => draftFrom(from));
  const [draft, setDraft] = useState<Draft>(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = (Object.keys(start) as (keyof Draft)[]).some((k) => draft[k] !== start[k]);
  // Stepping into a row opens its note and date, so a note can be
  // reworded without touching a figure.
  const [touched, setTouched] = useState(false);
  const open = dirty || touched || !!onCancel;
  // Save and Cancel show only when there is something to save or put
  // back (or a row to close: the group's one cost). A row merely stepped
  // into has neither, and a Save there would post the same entry again.
  const canSave = dirty || !!onCancel;
  const flight = useRef<Promise<boolean> | null>(null);
  const read = readDraft(draft);
  const band = typeof read === "string" ? null : lowHigh(read);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  // A line shows its latest cost by day. One dated before the cost
  // already there is kept, and does not replace it: say so before saving.
  const behind = !!from && draft.date < from.date;
  const send = async (): Promise<boolean> => {
    if (typeof read === "string") {
      setError(read);
      return false;
    }
    setBusy(true);
    const err = await ctx.act({ act: "entry", target, ...read });
    setBusy(false);
    setError(err);
    if (err) return false;
    // Saved, so no longer a change. A cost dated before the one showing
    // went to the history and the row goes back to what the line says.
    if (behind) setDraft(start);
    else setStart(draft);
    setTouched(false);
    onCancel?.();
    return true;
  };
  // One save in flight per row: the row's own button and Save all can be
  // pressed in the same moment, and the table keeps every entry it gets.
  const save = (): Promise<boolean> => (flight.current ??= send().finally(() => (flight.current = null)));
  // Save all took its list before it started. A row saved or put back
  // since has nothing to send.
  useUnsaved(target, dirty, async () => (dirty ? save() : true));
  const told = useRef(onDirty);
  told.current = onDirty;
  useEffect(() => {
    told.current?.(dirty);
    return () => told.current?.(false);
  }, [dirty]);
  return (
    <form
      onFocus={() => setTouched(true)}
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) void save();
      }}
    >
      <Stack gap={2}>
        <EditCells
          caret={caret}
          name={
            shownName ?? (
              <span style={{ fontWeight: bold ? 600 : undefined }}>
                {label}
                {marks}
              </span>
            )
          }
          cost={
            <Cluster gap={1} align="center" style={{ flexWrap: "nowrap" }}>
              <span style={quiet}>$</span>
              <div style={{ flex: "1 1 0", minWidth: 0 }}>
                <Input size="small" className={sprinkles({ textAlign: "right" })} label={`${label}, cost`} hideLabel autoFocus={autoFocus} name={`amount-${target}`} value={draft.amount} placeholder="cost" onChange={(e) => set({ amount: e.target.value })} />
              </div>
            </Cluster>
          }
          sure={
            <Cluster gap={1} align="center" style={{ flexWrap: "nowrap" }}>
              <div style={{ flex: "1 1 0", minWidth: 0 }}>
                <Input size="small" className={sprinkles({ textAlign: "right" })} label={`${label}, how sure, in percent`} hideLabel name={`confidence-${target}`} value={draft.confidence} placeholder="80" onChange={(e) => set({ confidence: e.target.value })} />
              </div>
              <span style={quiet}>%</span>
            </Cluster>
          }
          basis={<Select label={`${label}, based on`} hideLabel name={`basis-${target}`} size="small" value={draft.basis} options={(start.basis === "paid" ? [...ENTRY_BASES, "paid" as const] : ENTRY_BASES).map((b) => ({ value: b, label: b }))} onChange={(e) => set({ basis: e.target.value as Basis })} />}
        />
        {open && (
          <div style={{ borderLeft: `2px solid ${semanticColors.surfaceBorder}`, padding: "4px 0 4px 12px", margin: `0 0 8px ${CHEVRON}px` }}>
            <Stack gap={2}>
              <Cluster gap={2} align="flex-end">
                <div style={{ flex: "1 1 18rem" }}>
                  <Input size="small" label="A note, if it helps" name={`note-${target}`} value={draft.note} placeholder="Next step: get a quote." onChange={(e) => set({ note: e.target.value })} />
                </div>
                <Input size="small" type="date" label="Date" name={`date-${target}`} value={draft.date} onChange={(e) => set({ date: e.target.value })} />
              </Cluster>
              {band && (
                <p className={margin} style={{ margin: 0 }}>
                  yay! {dollars(band.low)} · oops {dollars(band.high)}
                </p>
              )}
              {behind && (
                <p className={textSize.sm} style={{ ...quiet, margin: 0 }}>
                  That date is before the cost showing now ({day(from!.date)}). It will be kept in the history, and the line stays as it is.
                </p>
              )}
              {error && <Problem>{error}</Problem>}
              {canSave && (
                <Cluster gap={2}>
                  <button type="submit" className={button({ variant: "primary", size: "compact" })} disabled={busy}>
                    Save
                  </button>
                  <button
                    type="button"
                    className={link}
                    onClick={() => {
                      setDraft(start);
                      setTouched(false);
                      setError(null);
                      onCancel?.();
                    }}
                  >
                    Cancel
                  </button>
                </Cluster>
              )}
            </Stack>
          </div>
        )}
      </Stack>
    </form>
  );
}

function HiddenLines({ ctx, hidden }: { ctx: Ctx; hidden: BudgetLine[] }) {
  const [error, setError] = useState<string | null>(null);
  if (hidden.length === 0) return null;
  return (
    <Stack gap={1}>
      {hidden.map((l) => (
        <Cluster key={l.id} gap={2} className={margin}>
          <span>{l.name} is hidden on this project.</span>
          <button type="button" className={link} onClick={async () => setError(await ctx.act({ act: "unhide", lineId: l.id }))}>
            Bring it back
          </button>
        </Cluster>
      ))}
      {error && <Problem>{error}</Problem>}
    </Stack>
  );
}

/** What a guide does to a group itself: a line of this project's own,
 * hidden lines back. Never a cost: that goes on a line. */
function GroupActions({ ctx, group, hidden }: { ctx: Ctx; group: BudgetGroup; hidden: BudgetLine[] }) {
  const [mode, setMode] = useState<"none" | "add">("none");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Stack gap={2}>
      <HiddenLines ctx={ctx} hidden={hidden} />
      {mode === "add" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const err = await ctx.act({ act: "add-line", groupId: group.id, name });
            setError(err);
            if (!err) {
              setName("");
              setMode("none");
            }
          }}
        >
          <Cluster gap={2} align="flex-end">
            <Input label={`A line of your own in ${group.name}`} name={`add-${group.id}`} value={name} placeholder="Increase family room" onChange={(e) => setName(e.target.value)} autoFocus />
            <button type="submit" className={button({ variant: "primary", size: "compact" })}>
              Add it
            </button>
            <button type="button" className={link} onClick={() => setMode("none")}>
              Cancel
            </button>
          </Cluster>
        </form>
      )}
      {mode === "none" && (
        <Cluster gap={3} className={textSize.sm}>
          <button type="button" className={link} onClick={() => setMode("add")}>
            Add a line
          </button>
        </Cluster>
      )}
      {error && <Problem>{error}</Problem>}
    </Stack>
  );
}
