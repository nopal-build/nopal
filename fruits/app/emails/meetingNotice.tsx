import { NOPAL_LOGO_SRC } from "./logo";

export type MeetingNoticeProps = {
  /** Who it is to, as "Hi ___,". */
  name: string;
  /** What happened, in a sentence. */
  intro: string;
  /** The meeting's facts, one to a line. A value with `href` is a link. */
  rows: { label: string; value: string; href?: string }[];
  /** Anything else worth a line, under the facts. */
  notes: string[];
  /** Somewhere to go from the email, under the notes. */
  button?: { label: string; url: string };
};

/** News of a meeting booked through a scheduler: that it is scheduled
 * (to the person who booked it and to the Guide it is with), or that it
 * was cancelled. The wording is the app's (`meetingEmails.server.ts`); a
 * scheduled meeting's calendar file rides along as an attachment. */
export function MeetingNotice({ name, intro, rows, notes, button }: MeetingNoticeProps) {
  return (
    <div
      style={{
        color: "#3f2b46",
        margin: "16px auto",
        maxWidth: "600px",
        padding: "16px 0",
        fontFamily: "SF Pro Text, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          marginBottom: "16px",
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
        }}
      >
        <a href="https://nopal.build" target="_blank" rel="noopener noreferrer">
          <img src={NOPAL_LOGO_SRC} alt="nopal" width="131" height="58" style={{ display: "block" }} />
        </a>
        <div style={{ fontStyle: "italic", fontSize: "14px" }}>
          <p>We build for health.</p>
        </div>
      </div>

      <div
        style={{
          background: "#fff9f1",
          border: "1px solid #e5d6c5",
          padding: "24px",
          borderRadius: "8px",
        }}
      >
        <p style={{ margin: "0 0 12px", lineHeight: "1.6" }}>Hi {name},</p>
        <p style={{ margin: "0 0 16px", lineHeight: "1.6" }}>{intro}</p>

        <div
          style={{
            margin: "0",
            padding: "12px 16px",
            borderLeft: "3px solid #5da06d",
            background: "#f5ede0",
            lineHeight: "1.6",
          }}
        >
          {rows.map((row) => (
            <div key={row.label} style={{ overflowWrap: "anywhere" }}>
              <span style={{ fontSize: "13px", color: "#817186" }}>{row.label}: </span>
              {row.href ? (
                <a href={row.href} style={{ color: "#7f5b8b" }}>
                  {row.value}
                </a>
              ) : (
                <strong>{row.value}</strong>
              )}
            </div>
          ))}
        </div>

        {notes.map((note) => (
          <p key={note} style={{ margin: "16px 0 0", fontSize: "13px", lineHeight: "1.6" }}>
            {note}
          </p>
        ))}

        {button && (
          <a
            href={button.url}
            style={{
              display: "inline-block",
              marginTop: "16px",
              background: "#5da06d",
              color: "#fff9f1",
              padding: "10px 20px",
              borderRadius: "6px",
              textDecoration: "none",
              fontWeight: "bold",
            }}
          >
            {button.label}
          </a>
        )}
      </div>
    </div>
  );
}
