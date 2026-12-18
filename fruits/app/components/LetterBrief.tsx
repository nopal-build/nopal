// The chain on a letter's page (Austin, 2026-10-22 to 28): the brief,
// written by a model from the whole graph when the letter was started;
// the writer's talk-through, typed or spoken here; the outline, written
// by the model from the talk (and the brief, when there is one), and
// edited by the writer. The letter itself is written in the editor
// below. For the letter's writer: the loader hands this to whoever may
// write the letter and nobody else, and the routes it calls answer
// nobody else. A client's letter has no brief (`withBrief`).
//
// The talk box and the outline are there with or without a brief
// (Austin, 2026-11-05: "It also allows us to get someone's engagement
// and thoughts into the project"). Without one the outline is made from
// the talk alone. Either way the talk goes on the project's record when
// the letter is sent, not when it is given.
//
// A letter started from what its writer said about a letter they read
// (Austin, 2026-11-06; `LetterReflection`) arrives with that as its
// talk-through, already on the record. It has no brief: the letter they
// read stands where the brief would, and the outline is given it.
//
// Who decides what. A person: starting the letter, the talk, "Write the
// outline", editing the outline, "Write it again", sending, and what to
// make of any of it. Code: the jobs and their state, the Card write at
// Send, that the brief and outline are read-only here unless the writer
// edits the outline (`OxRenderer`, no pen). The model: the words.
//
// How it is drawn (Austin, 2026-11-21: "more like a piece of paper that
// can be taped in place or stacked on top of each other", "referencable
// as you write a letter, not a long scrolling thing at the top you can't
// get back to"): three papers in a `PaperPile` at the top of the editor's
// Preview side, in view however far down the letter the writer is. The
// Preview is what shows; one paper is up at a time, over it, so the
// Markdown and the paper being written from sit side by side. The editor places the pile
// (`MarkdownSplitEditor`'s `previewPapers`); this file says what is on
// each paper and which is up.
import { useCallback, useEffect, useRef, useState } from "react";
import type { LetterBriefForPage, LetterJobForPage } from "robustness-core/data/brief.server";
import { splitFrontmatter } from "robustness-core/data/project.types";
import { Cluster } from "stamps/Cluster";
import { Grid } from "stamps/Grid";
import { Input } from "stamps/Input";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { link } from "stamps/link.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";
import OxRenderer from "./OxRenderer";
import { NOPAL_DIRECTIVES } from "../oxmarkdown/nopalDirectives";
import { DictatedTextBox } from "./DictateButton";
import { PaperPile, type PaperSheet } from "./stamps-candidates/PaperPile";

/** The sentence under the New letter form, and the confirms on the
 * controls that run the model: each is a run, and the click is the
 * decision (the print button's rule, Austin, 2026-10-01 and 2026-10-28). */
export const BRIEF_RUN_NOTE = "Writing the brief first is a model run over everything logged on this project. It takes a few minutes, and each brief costs a run. Going straight to the letter runs nothing, and you can write the brief later from the letter.";
export const BRIEF_AGAIN_ASK = "Write the brief again? It reads everything logged on this project since, replaces this one, and each brief costs a model run.";
export const OUTLINE_ASK = "Write the outline from what you said? Each outline costs a model run. What you said goes on the project's record as yours when you send the letter.";
/** Under the talk box, and beside the talk once it is given. */
export const TALK_HINT = "In your own words, once, top to bottom. It goes on the project's record as yours when you send the letter.";
export const TALK_WAITS = "They go on the project's record when the letter is sent.";
/** What the talk box asks for: about the brief when there is one to
 * read, about the letter when there isn't. */
export const TALK_PROMPT_WITH_BRIEF = "What makes sense, what doesn't, how the pieces fit.";
export const TALK_PROMPT = "What you want this letter to say, and why it matters.";
export const OUTLINE_AGAIN_ASK = "Write the outline again from the same talk-through? It replaces this one, and each outline costs a model run.";
/** The first outline for a talk already given: nothing to replace, and
 * nothing about the record, which a kept reflection is already on. */
export const OUTLINE_FIRST_ASK = "Write the outline from what was said? Each outline costs a model run.";
/** Under a talk-through that began as its writer's words about a letter
 * they read. */
export function talkAboutLine(about: { title: string; from: string | null }): string {
  return about.from ? `Said while reading "${about.title}", from ${about.from}.` : `Said while reading "${about.title}".`;
}

/** A letter not yet written: front matter and its own title heading, and
 * nothing else. The brief opens by itself then. */
export function isLetterOnlyItsHeading(content: string): boolean {
  const body = splitFrontmatter(content).body.trim();
  return body === "" || /^#\s+[^\n]*$/.test(body);
}

/** The brief is its first half; Reference is there to look things up in
 * while writing, and nobody has to read it (Austin, 2026-10-28: the
 * first production brief's Reference ran to 2,100 words). Split on the
 * `# Reference` heading the skill names. Pure. */
export function splitBriefHalves(content: string): { first: string; reference: string | null } {
  const at = content.search(/^#\s+Reference\s*$/m);
  if (at === -1) return { first: content, reference: null };
  const first = content.slice(0, at).replace(/\n---\s*$/, "").trimEnd();
  const reference = content.slice(at).replace(/^#\s+Reference\s*$/m, "").trim();
  return { first, reference: reference || null };
}

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

async function readError(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return data.error ?? fallback;
}

/** The words for a job in flight. */
export function briefJobLine(job: LetterJobForPage, now: number, what = "the brief"): string {
  if (job.state === "waiting") return "Waiting its turn…";
  if (job.state === "active") {
    if (job.waitingOnAnotherRun) return "Waiting for another run on this project…";
    const elapsed = job.startedAt ? ` · ${clock(now - new Date(job.startedAt).getTime())}` : "";
    return `Writing ${what}…${elapsed}`;
  }
  return "";
}

const isRunning = (job: LetterJobForPage | null) => job?.state === "waiting" || job?.state === "active";

const twirlStyle = { background: "transparent", border: "none", padding: 0, cursor: "pointer", color: "inherit" } as const;

/** Reference, folded: closed until wanted. */
function BriefReference({ markdown }: { markdown: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-brief-reference data-open={open ? "true" : "false"}>
      <button type="button" className={`${textSize.sm} ${sprinkles({ fontWeight: "semibold" })}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} style={twirlStyle}>
        Reference {open ? "▾" : "▸"}
      </button>
      <span className={textSize.xs} style={{ marginLeft: 8, color: semanticColors.textSubtle }}>
        For looking things up while you write. Nobody has to read it.
      </span>
      {open && (
        <div data-brief-reference-body style={{ marginTop: 8 }}>
          <OxRenderer markdown={markdown} directives={NOPAL_DIRECTIVES} className="ox-no-dots ox-no-heading-marks" />
        </div>
      )}
    </div>
  );
}

/** A paper brought up from outside its pile: `n` counts the asks, 0 for none yet. */
export type PaperRaise = { key: string; n: number };

/** The three papers of a letter's workings. */
export type LetterPaper = "brief" | "talk" | "outline";

/** Which paper is up when the page opens. None: the Preview is what a
 * writer comes back to (Austin, 2026-11-21: "The preview should be the
 * obvious default view"). The one exception is a letter that is still
 * only its heading, where there is nothing to preview yet: the furthest
 * the chain has got is up, the outline, else the brief (written, being
 * written, or failed), else the talk box. Pure. */
export function paperUpAtStart(initial: LetterBriefForPage, openByDefault: boolean, withBrief: boolean): LetterPaper | null {
  if (!openByDefault) return null;
  if (initial.outline || initial.outlineJob || initial.talk.sent) return "outline";
  return withBrief && (initial.brief || initial.job) ? "brief" : "talk";
}

export function LetterBrief({
  fileId,
  initial,
  hasPurpose,
  openByDefault,
  withBrief = true,
  withTalk = true,
  startWith,
  extraSheets,
  raise,
  slipsInto,
  briefPath,
  noun = "letter",
  againAsk = BRIEF_AGAIN_ASK,
}: {
  /** Where the brief is read and asked for (GET/POST). A letter's,
   * `/api/letter/:fileId/brief`, by default; a website page's is
   * `/api/vault/website-pages/:fileId/brief` (2026-12-16). The talk and
   * the outline are a letter's alone and stay on the letter's routes. */
  briefPath?: string;
  /** What the brief is for, in its sentences ("This page has no brief yet"). */
  noun?: string;
  /** The confirm before "Write it again". */
  againAsk?: string;
  /** Put the papers' buttons in this element (the page's toolbar) instead
   * of above the Preview (2026-12-15). */
  slipsInto?: HTMLElement | null;
  /** False on an Organization's letter (2026-12-14): its talk-through and
   * outline would land on a project's record, and it has none. The pile
   * is the brief (and the editor's Photos) alone. */
  withTalk?: boolean;
  /** Papers that are not the letter's workings, after them in the pile
   * (the editor's Photos sheet). */
  extraSheets?: PaperSheet[];
  /** A paper to bring up from outside the pile: `key` is raised each
   * time `n` changes ("Add photos" in the editor's toolbar). */
  raise?: PaperRaise | null;
  /** The paper that is up to begin with, when the caller knows better
   * than `paperUpAtStart`; null for none. */
  startWith?: LetterPaper | null;
  fileId: string;
  initial: LetterBriefForPage;
  /** Without a purpose line there is nothing to brief from. */
  hasPurpose: boolean;
  /** False on a client's letter: a client does not get the brief
   * (Austin, 2026-11-05), so the block is not drawn, not even greyed.
   * The talk box and the outline stay. */
  withBrief?: boolean;
  /** True while the letter is still only its heading: a paper is up
   * then, because the brief is read before the letter is written. */
  openByDefault: boolean;
}) {
  const [state, setState] = useState<LetterBriefForPage>(initial);
  // Which paper is up. One at a time, over the Preview.
  const [up, setUp] = useState<string | null>(() => {
    const first = startWith !== undefined ? startWith : paperUpAtStart(initial, openByDefault, withBrief);
    // Without the talk and outline (an Organization's letter), the brief is
    // the only paper, and it is up only when there is one to read: written
    // or being written because the writer asked for it before they got
    // here (2026-12-15). Otherwise the Preview.
    return withTalk || first === null || first === "brief" ? first : null;
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [talk, setTalk] = useState(initial.talk.draft ?? "");
  const hadBrief = useRef(!!initial.brief);
  const [talkSaved, setTalkSaved] = useState<"" | "Saving…" | "Saved">("");
  const [editing, setEditing] = useState(false);
  const [outlineDraft, setOutlineDraft] = useState("");
  const alive = useRef(true);
  const talkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (talkTimer.current) clearTimeout(talkTimer.current);
    };
  }, []);

  // Started from a reflection, or a client's: no brief on this letter.
  const about = state.talk.sent?.about ?? null;
  const briefShown = withBrief && !about;
  const briefRunning = isRunning(state.job);
  const outlineRunning = isRunning(state.outlineJob);
  const running = briefRunning || outlineRunning;

  const briefUrl = briefPath ?? `/api/letter/${fileId}/brief`;
  const refresh = useCallback(async () => {
    const res = await fetch(briefUrl);
    if (!res.ok) throw new Error(await readError(res, `Couldn't read the ${noun}'s workings.`));
    const data = (await res.json()) as LetterBriefForPage;
    if (alive.current) setState(data);
    return data;
  }, [briefUrl, noun]);

  // While a job runs, the page asks every three seconds and the clock
  // ticks every second. Survives a reload: the loader hands the jobs in.
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => {
      refresh().catch((err) => alive.current && setMessage(err instanceof Error ? err.message : "Couldn't read the letter's workings."));
    }, 3000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [running, refresh]);

  // A brief arriving comes up, the talk box beside it.
  useEffect(() => {
    if (state.brief && !hadBrief.current) {
      hadBrief.current = true;
      setUp("brief");
    }
  }, [state.brief]);

  // The outline arriving comes up in the brief's place.
  const hadOutline = useRef(!!initial.outline);
  useEffect(() => {
    if (state.outline && !hadOutline.current) {
      hadOutline.current = true;
      setUp("outline");
    }
  }, [state.outline]);

  const post = async (path: string, body?: unknown, method = "POST"): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(path === "brief" ? briefUrl : `/api/letter/${fileId}/${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      if (!res.ok) {
        setMessage(await readError(res, "That didn't go through. Try again."));
        return false;
      }
      await refresh();
      return true;
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "That didn't go through. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  // The talk-through's draft, kept after a pause in typing, so nothing is
  // lost before the click that puts it on the record.
  const onTalkChange = (value: string) => {
    setTalk(value);
    setTalkSaved("Saving…");
    if (talkTimer.current) clearTimeout(talkTimer.current);
    talkTimer.current = setTimeout(() => {
      fetch(`/api/letter/${fileId}/talk`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ draft: value }) })
        .then((res) => alive.current && setTalkSaved(res.ok ? "Saved" : ""))
        .catch(() => alive.current && setTalkSaved(""));
    }, 1500);
  };

  const briefFailed = state.job?.state === "failed" ? state.job.error : null;
  const outlineFailed = state.outlineJob?.state === "failed" ? state.outlineJob.error : null;
  const halves = state.brief ? splitBriefHalves(state.brief.content) : { first: "", reference: null };
  const briefState = briefRunning ? "running" : briefFailed ? "failed" : state.brief ? "ready" : "none";
  const outlineState = outlineRunning ? "running" : outlineFailed ? "failed" : state.outline ? "ready" : "none";

  const briefButton = (label: string) => (
    <button
      type="button"
      className={button({ variant: "secondary", size: "compact" })}
      disabled={busy || running || !hasPurpose}
      title={hasPurpose ? undefined : `Say what this ${noun} is for first`}
      onClick={() => {
        if (state.brief && !window.confirm(againAsk)) return;
        void post("brief").then((ok) => ok && setUp("brief"));
      }}
      data-brief-button
    >
      {label}
    </button>
  );

  const onUp = useCallback((key: string | null) => setUp(key), []);
  const raisedKey = raise?.key;
  const raisedN = raise?.n;
  useEffect(() => {
    if (raisedKey && raisedN) setUp(raisedKey);
  }, [raisedKey, raisedN]);

  const messageLine = message && (
    <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }} role="alert">
      {message}
    </p>
  );

  // ── The talk box ── on its own paper, and beside the brief while the
  // brief is up (Austin, 2026-10-28: the space to talk should be there
  // while reading the brief), pinned there so it stays in view as the
  // brief scrolls under the tape. Only the paper that is up is drawn, so
  // there is one box on the page at a time.
  const talkBox = (pinned: boolean) => (
    <Stack gap={2} data-letter-talk style={pinned ? { position: "sticky", top: 0 } : undefined}>
      {/* Thinking out loud is the point here, so it can be dictated.
          The letter itself never can (see DictateButton's header). */}
      <DictatedTextBox target={{ letterFile: fileId }} value={talk} onChange={onTalkChange} name="talk" label="Talk it through" placeholder={state.brief ? TALK_PROMPT_WITH_BRIEF : TALK_PROMPT} />
      <p className={textSize.xs} style={{ margin: 0, color: semanticColors.textSubtle }}>
        {TALK_HINT}
        {talkSaved ? ` · ${talkSaved}` : ""}
      </p>
      <div>
        <button
          type="button"
          className={button({ variant: "primary", size: "compact" })}
          disabled={busy || running || !talk.trim()}
          onClick={() => {
            if (!window.confirm(OUTLINE_ASK)) return;
            // The pending draft save is dropped: a late PUT would write
            // the draft back over a row the send has already cleared.
            if (talkTimer.current) clearTimeout(talkTimer.current);
            void post("talk", { text: talk }).then((ok) => ok && setUp("outline"));
          }}
          data-outline-button
        >
          Write the outline
        </button>
      </div>
    </Stack>
  );

  // ── The brief ──
  // The talk box sits beside the brief until the talk is given; never on a letter without one.
  const briefBeside = withTalk && !!state.brief && !state.talk.sent;
  const briefPaper = (
    <Stack gap={3} data-chain-brief>
      <Cluster gap={3} align="center">
        {briefRunning && state.job && (
          <span className={textSize.sm} style={{ color: semanticColors.textSubtle }} data-brief-progress>
            {briefJobLine(state.job, now)}
          </span>
        )}
        {!briefRunning && state.brief && (
          <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
            Written {longDate(state.brief.writtenAt)} by {state.brief.byName}
          </span>
        )}
        {!briefRunning && (state.brief ? briefButton("Write it again") : briefButton("Write the brief"))}
      </Cluster>
      {briefFailed && !briefRunning && (
        <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }} role="alert" data-brief-error>
          The brief didn't get written: {briefFailed}
        </p>
      )}
      {!briefRunning && !state.brief && !briefFailed && (
        <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textSubtle }}>
          {hasPurpose ? `This ${noun} has no brief yet.` : `This ${noun} has no brief yet. Say what it is for first.`}
        </p>
      )}
      {messageLine}
      {state.brief &&
        (() => {
          // Stamps' Grid: two columns when the paper is wide enough for
          // both, one when it isn't. A Stack once the talk is given.
          const Chain = briefBeside ? Grid : Stack;
          return (
            <Chain gap={briefBeside ? 6 : 4} {...(briefBeside ? { minColumnWidth: 280, style: { alignItems: "start" } } : {})} data-chain-layout={briefBeside ? "side-by-side" : "stacked"}>
              <Stack gap={2}>
                {state.brief.incomplete.length > 0 && (
                  <p className={textSize.xs} style={{ margin: 0, color: semanticColors.textSubtle }} data-brief-incomplete>
                    Not finished: {state.brief.incomplete.join("; ")}. Writing it again may finish it.
                  </p>
                )}
                <div data-brief-body>
                  <OxRenderer markdown={halves.first} directives={NOPAL_DIRECTIVES} className="ox-no-dots ox-no-heading-marks" />
                </div>
                {halves.reference && <BriefReference markdown={halves.reference} />}
              </Stack>
              {briefBeside && talkBox(true)}
            </Chain>
          );
        })()}
    </Stack>
  );

  // ── The talk-through ── the box until it is given, then the words.
  const talkPaper = state.talk.sent ? (
    <Stack gap={1} data-letter-talk-sent data-talk-on-record={state.talk.sent.onRecord ? "true" : "false"}>
      <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
        {state.talk.sent.onRecord ? `${state.talk.sent.byName}'s words, on the record ${longDate(`${state.talk.sent.onRecord}T12:00:00`)}` : `${state.talk.sent.byName}'s words. ${TALK_WAITS}`}
      </span>
      {about && (
        <span className={textSize.xs} style={{ color: semanticColors.textSubtle }} data-talk-about>
          {talkAboutLine(about)}
        </span>
      )}
      <p className={textSize.sm} style={{ margin: 0, whiteSpace: "pre-wrap" }}>
        {state.talk.sent.text}
      </p>
    </Stack>
  ) : (
    <Stack gap={2}>
      {messageLine}
      {talkBox(false)}
    </Stack>
  );

  // ── The outline ──
  const outlinePaper = (
    <Stack gap={3} data-letter-outline>
      <Cluster gap={3} align="center">
        {outlineRunning && state.outlineJob && (
          <span className={textSize.sm} style={{ color: semanticColors.textSubtle }} data-outline-progress>
            {briefJobLine(state.outlineJob, now, "the outline")}
          </span>
        )}
        {!outlineRunning && state.outline && (
          <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
            Written {longDate(state.outline.writtenAt)} by {state.outline.byName}
            {state.outline.editedAt ? `, edited ${longDate(state.outline.editedAt)}` : ""}
          </span>
        )}
        {!outlineRunning && state.outline && !editing && (
          <button
            type="button"
            className={`${link} ${textSize.xs}`}
            disabled={busy}
            onClick={() => {
              setOutlineDraft(state.outline?.content ?? "");
              setEditing(true);
            }}
            data-outline-edit
          >
            Edit
          </button>
        )}
        {!outlineRunning && state.talk.sent && (
          <button
            type="button"
            className={button({ variant: "secondary", size: "compact" })}
            disabled={busy || running}
            onClick={() => {
              if (!window.confirm(state.outline ? OUTLINE_AGAIN_ASK : OUTLINE_FIRST_ASK)) return;
              void post("outline");
            }}
            data-outline-again
          >
            {state.outline ? "Write it again" : "Write the outline"}
          </button>
        )}
      </Cluster>
      {outlineFailed && !outlineRunning && (
        <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }} role="alert" data-outline-error>
          The outline didn't get written: {outlineFailed}
        </p>
      )}
      {messageLine}
      {state.outline && !editing && (
        <Stack gap={2}>
          {state.outline.incomplete.length > 0 && (
            <p className={textSize.xs} style={{ margin: 0, color: semanticColors.textSubtle }} data-outline-incomplete>
              Not finished: {state.outline.incomplete.join("; ")}. Writing it again may finish it.
            </p>
          )}
          <div data-outline-body>
            <OxRenderer markdown={state.outline.content} directives={NOPAL_DIRECTIVES} className="ox-no-dots ox-no-heading-marks" />
          </div>
        </Stack>
      )}
      {editing && (
        <Stack gap={2} data-outline-editing>
          <Input type="textarea" name="outline" label="The outline, in your hands" value={outlineDraft} onChange={(e) => setOutlineDraft(e.target.value)} />
          <Cluster gap={3} align="center">
            <button
              type="button"
              className={button({ variant: "primary", size: "compact" })}
              disabled={busy || !outlineDraft.trim()}
              onClick={() => void post("outline", { content: outlineDraft }, "PUT").then((ok) => ok && setEditing(false))}
            >
              Save
            </button>
            <button type="button" className={`${link} ${textSize.sm}`} disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </Cluster>
        </Stack>
      )}
    </Stack>
  );

  // The papers, in the order the chain runs. The outline's is there once
  // there is a talk to write it from.
  const hasOutlinePaper = !!(state.talk.sent || state.outline || outlineRunning || outlineFailed);
  const sheets: PaperSheet[] = [
    ...(briefShown ? [{ key: "brief", label: "The brief", status: briefRunning ? "writing…" : briefFailed ? "didn't get written" : undefined, content: briefPaper }] : []),
    // A talk half typed says so on its slip, since the slip may be all that shows.
    ...(withTalk ? [{ key: "talk", label: state.talk.sent ? "Talked through" : "Talk it through", status: !state.talk.sent && talk.trim() ? "started" : undefined, content: talkPaper }] : []),
    ...(withTalk && hasOutlinePaper ? [{ key: "outline", label: "The outline", status: outlineRunning ? "writing…" : outlineFailed ? "didn't get written" : undefined, content: outlinePaper }] : []),
    ...(extraSheets ?? []),
  ];

  return (
    <PaperPile
      under="Preview"
      sheets={sheets}
      up={up}
      onUp={onUp}
      aria-label={briefShown ? "The brief, the talk-through and the outline" : "The talk-through and the outline"}
      slipsInto={slipsInto}
      // Still paper slips, only now in the toolbar (2026-12-15).
      slipClassName="paper-pile__slip"
      data-letter-brief
      data-brief-state={briefState}
      data-outline-state={outlineState}
      data-from-reflection={about ? "true" : undefined}
    />
  );
}
