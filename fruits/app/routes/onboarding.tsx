import { useCallback, useEffect, useRef, useState } from "react";
import { useFetcher, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { Cluster } from "stamps/Cluster";
import { Input } from "stamps/Input";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { MeetingsPage, type PageMeeting } from "../components/MeetingsPage";
import { loadMeetingPage } from "../data/meetingPage.server";
import { DayContainer } from "../components/DailyLogDay";
import OxEditor from "../components/OxEditor";
import { FilePreviewContext } from "../components/OxRenderer";
import { NOPAL_DIRECTIVES } from "../oxmarkdown/nopalDirectives";
import type { UploadFileFn } from "../oxmarkdown/fileDirective";
import { textSize } from "stamps/typography.css";
import type { action as meetingsAction } from "./meetings";
import "../styles/onboarding.css";

const projectPrompts = [
  { question: "What’s the project location?", heading: "Project Location" },
  { question: "What’s the biggest unknown?", heading: "Biggest Unknown" },
  { question: "What do you want to accomplish?", heading: "Project Goals" },
  { question: "Which dates matter most?", heading: "Timeline" },
];

export function loader({ request }: LoaderFunctionArgs) {
  return loadMeetingPage(request, "/onboarding");
}

export const meta = () => [{ title: "Onboarding" }];

export default function Onboarding() {
  const page = useLoaderData<typeof loader>();
  return <MeetingsPage page={page} project={meeting => <Project meeting={meeting} />} />;
}

function Project({ meeting }: { meeting: PageMeeting }) {
  const start = useFetcher<typeof meetingsAction>();
  if (meeting.canStartOnboarding) {
    return (
      <Surface className={sprinkles({ p: 5 })}>
        <start.Form method="post" action="/meetings">
          <input type="hidden" name="intent" value="start-onboarding" />
          <input type="hidden" name="id" value={meeting.id} />
          <Stack gap={4}>
            <Input name="name" label="Project name" required />
            <span>Next, you can describe your project and upload files for your Guide.</span>
            <Cluster className={sprinkles({ justifyContent: "flex-end" })}>
              <button className={button({})} disabled={start.state !== "idle"}>
                {start.state === "idle" ? "Start project" : "Starting…"}
              </button>
            </Cluster>
            {start.data && !start.data.ok && <span role="alert">{start.data.error}</span>}
          </Stack>
        </start.Form>
      </Surface>
    );
  }
  if (!meeting.canResumeOnboarding) return null;
  if (!meeting.intake) return <span role="alert">Your project couldn’t be loaded. Reload the page to try again.</span>;
  return <ProjectEditor meetingId={meeting.id} intake={meeting.intake} />;
}

async function submit(target: string, form: FormData) {
  const response = await fetch(target, { method: "POST", body: form, keepalive: form.get("intent") === "describe" });
  const result = await response.json();
  if (!response.ok || result.error) throw new Error(result.error || "Couldn't save your changes.");
  return result;
}

function ProjectEditor({ meetingId, intake }: { meetingId: string; intake: NonNullable<PageMeeting["intake"]> }) {
  const target = `/api/onboarding?meeting=${encodeURIComponent(meetingId)}`;
  const [markdown, setMarkdown] = useState(intake.description);
  const [files, setFiles] = useState(intake.files);
  const preview = useCallback((id: string) => {
    const file = files.find(file => file.id === id);
    if (!file || !/^(image|video)\//.test(file.contentType)) return;
    const src = `${target}&file=${encodeURIComponent(id)}`;
    return { contentType: file.contentType, src, thumb: `${src}&thumb=1` };
  }, [files, target]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const draft = useRef(markdown);
  const saved = useRef(markdown);
  const editing = useRef(false);
  const saving = useRef(false);
  const uploads = useRef(0);
  const uploadQueue = useRef(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout>>();

  // Never race two writes for this meeting or save a temporary file node
  // while the editor is waiting for its permanent id.
  const flush = useCallback(async function save() {
    clearTimeout(timer.current);
    if (saving.current || uploads.current) return;
    const value = draft.current;
    if (saved.current === value) {
      setStatus("");
      return;
    }
    saving.current = true;
    setError("");
    setStatus("Saving…");
    const form = new FormData();
    form.set("intent", "describe");
    form.set("description", value);
    try {
      await submit(target, form);
      saved.current = value;
      setStatus("Saved");
    } catch (cause) {
      setStatus("");
      setError(cause instanceof Error ? cause.message : "Couldn't save your changes.");
    } finally {
      saving.current = false;
      if (draft.current !== value) void save();
    }
  }, [target]);

  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      if (timer.current) void flush();
    };
  }, [flush]);

  const change = useCallback((value: string) => {
    setMarkdown(value);
    // Lexical can normalize old plain text while seeding. Opening the
    // page alone must never rewrite the client's original brief.
    if (!editing.current) return;
    draft.current = value;
    clearTimeout(timer.current);
    setError("");
    setStatus("Saving…");
    timer.current = setTimeout(flush, 1500);
  }, [flush]);

  const upload = useCallback<UploadFileFn>((file, progress) => {
    editing.current = true;
    uploads.current++;
    // A multi-file pick starts several callbacks together. Sequence them
    // so each upload sees the prior names and file count on the server.
    const task = uploadQueue.current.then(async () => {
      if (!file.size || file.size > 10 * 1024 * 1024) throw new Error("Choose a non-empty file up to 10 MB.");
      const form = new FormData();
      form.set("intent", "upload");
      form.set("file", file);
      const result = await submit(target, form);
      if (!result.fileId) throw new Error("Couldn't upload the file.");
      setFiles(previous => [...previous, { id: result.fileId, name: file.name, contentType: result.contentType }]);
      progress?.(1);
      return result;
    });
    uploadQueue.current = task.then(() => {}, () => {});
    return task.finally(() => {
      uploads.current--;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 1500);
    });
  }, [target, flush]);

  return (
    <Stack gap={2}>
      <Cluster className={sprinkles({ justifyContent: "space-between" })}>
        <strong>Describe your project</strong>
        <span role="status" className={textSize.xs} style={{ color: semanticColors.textSubtle }}>{status}</span>
      </Cluster>
      <span>Share what you’d like your Guide to know before the meeting.</span>
      <div
        onFocusCapture={() => { editing.current = true; }}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) void flush();
        }}
      >
        <DayContainer marginBottom={0}>
          <FilePreviewContext.Provider value={preview}>
            <OxEditor
              mode="editing"
              markdown={markdown}
              onChange={change}
              directives={NOPAL_DIRECTIVES}
              writingPrompts={projectPrompts}
              allowFileAttachments
              showAddFileLink
              addFileHint="Up to 20 files, 10 MB each"
              onUploadFile={upload}
              placeholder="What are you working on? Type / for commands…"
              className="ox-card-host onboarding-brief"
            />
          </FilePreviewContext.Provider>
          {(error || files.length > 0) && (
            <Stack gap={2} className={sprinkles({ px: 5, mt: 3 })}>
              {error && (
                <Cluster>
                  <span role="alert" style={{ color: semanticColors.textDanger }}>{error}</span>
                  <button type="button" className={button({ size: "compact" })} onClick={() => void flush()}>Retry save</button>
                </Cluster>
              )}
              {files.length > 0 && (
                <details className={textSize.sm}>
                  <summary>Files shared with your Guide ({files.length})</summary>
                  <p>Removing a file from the note keeps the uploaded copy with your Guide.</p>
                  {files.map(file => {
                    const media = preview(file.id);
                    return (
                      <div key={file.id} style={{ overflowWrap: "anywhere" }}>
                        {media ? (
                          <a href={media.src} target="_blank" rel="noopener noreferrer">
                            <Cluster>
                              {media.contentType.startsWith("image/") && (
                                <img src={media.thumb} loading="lazy" alt="" width={74} height={74} style={{ objectFit: "contain" }} />
                              )}
                              {file.name}
                            </Cluster>
                          </a>
                        ) : file.name}
                      </div>
                    );
                  })}
                </details>
              )}
            </Stack>
          )}
        </DayContainer>
      </div>
    </Stack>
  );
}
