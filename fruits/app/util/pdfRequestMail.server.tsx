import { sendEmail } from "./email.server";

type MailRequest = { organizationId: string; sender: string; name: string };
export function signingBase() {
  const base = new URL(
    process.env.APP_BASE_URL ||
      (process.env.NODE_ENV === "development" ? "http://localhost:3001" : ""),
  );
  if (
    base.protocol !== "https:" &&
    !(
      process.env.NODE_ENV === "development" &&
      base.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(base.hostname)
    )
  )
    throw Error("Set APP_BASE_URL to the HTTPS application origin");
  return base.origin;
}
export async function pdfMail(
  request: MailRequest,
  to: string,
  content: { token: string; expiresAt: string } | { bytes: Buffer },
) {
  const invite = "token" in content;
  const result = await sendEmail({
    organizationId: request.organizationId,
    to: [to],
    subject: invite
      ? "Your signature is requested"
      : "Your signed PDF is ready",
    react: (
      <div style={{ fontFamily: "sans-serif", lineHeight: 1.6, maxWidth: 600 }}>
        <strong>Nopal · Document signing</strong>
        {invite ? (
          <>
            <p>
              {request.sender} has requested your signature on{" "}
              <strong>{request.name}</strong>.
            </p>
            <p>
              <a href={signingBase() + "/sign#" + content.token}>
                Review and sign PDF
              </a>
            </p>
            <p>
              No account needed. This private link expires in 24 hours (
              {new Date(content.expiresAt).toUTCString()}). Do not forward it.
              If you weren’t expecting this document, ignore this message.
            </p>
          </>
        ) : (
          <p>
            Everyone has signed <strong>{request.name}</strong>, requested by{" "}
            {request.sender}. The completed PDF is attached for your records.
          </p>
        )}
      </div>
    ),
    attachments: invite
      ? undefined
      : [
          {
            filename:
              (request.name
                .replace(/\.pdf$/i, "")
                .replace(/[^a-z0-9_-]+/gi, "-")
                .slice(0, 100) || "Document") + "-signed.pdf",
            content: content.bytes,
            contentType: "application/pdf",
          },
        ],
  });
  if (
    !result ||
    ("accepted" in result
      ? result.accepted.length !== 1 || result.rejected.length > 0
      : result.error || !result.data?.id)
  )
    throw Error("Mail was not accepted");
}
