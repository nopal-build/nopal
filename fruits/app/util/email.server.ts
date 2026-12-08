// DUPLICATED from webapp/app/util/email.server.ts -- both apps send real
// email (this one: login codes, invites, profile changes; webapp: contact
// form, WC waiver), and this stayed out of the shared robustness-core
// package on purpose (no React/email-provider deps anywhere else in it --
// see the auth.server.ts `configureAuth` seam in
// packages/robustness-core/src/auth/ for the same reasoning). Not shared;
// keep both in sync by hand if you touch how mail actually gets sent.
//
// One difference, on purpose: mail from this app is some Organization's
// (`organizationId`), and an Organization can be held to certain domains
// (`mailDomainsOf`: the NopaliTwo test Organization only ever writes to
// nopal.build). webapp's mail (the contact form, the WC waiver) is no
// Organization's, so its copy has no such thing.
import { render } from "@react-email/render";
import { ReactNode, ReactElement } from "react";
import { createTransport } from "nodemailer";
import { Resend } from "resend";
import { mailDomainsOf, mayEmail } from "robustness-core/data/organizations.server";

export type EmailAttachment = {
  filename: string;
  content: Buffer;
  contentType?: string;
};

export type SendEmailBody = {
  /** The Organization this mail comes out of: the one whose project,
   * scheduler or account it is about. Required, so that nothing new can
   * send without saying; `sendEmail` holds the mail to that
   * Organization's domains. */
  organizationId: string;
  to: string[];
  subject: string;
  react: ReactNode;
  attachments?: EmailAttachment[];
};

const isDev = process.env.NODE_ENV === "development";

const resend =
  !isDev && process.env.RESEND_API_KEY
    ? new Resend(process.env.RESEND_API_KEY)
    : undefined;

const smtpTransport = isDev
  ? createTransport({
      host: process.env.SMTP_HOST ?? "localhost",
      port: Number(process.env.SMTP_PORT ?? 1025),
      secure: false,
      auth: undefined,
    })
  : undefined;


/**
 * Sends one email, to whichever of `to` its Organization may write to.
 * An address it may not is left off, and when that is all of them
 * nothing is sent: logged, not thrown, and `undefined` comes back, as it
 * does when no mail provider is set up. Whatever the email was about has
 * happened either way.
 */
export async function sendEmail({
  organizationId,
  to: asked,
  subject,
  react,
  attachments,
}: SendEmailBody) {
  const to = asked.filter((address) => mayEmail(organizationId, address));
  const held = asked.filter((address) => !mayEmail(organizationId, address));
  if (held.length > 0) {
    console.log(`[email] Not sent: "${organizationId}" only emails ${(mailDomainsOf(organizationId) ?? []).join(", ")}.`, {
      notSentTo: held,
      subject,
    });
    if (to.length === 0) return;
  }

  if (smtpTransport) {
    console.log("[email] Sending via SMTP (Mailpit)...", {
      host: process.env.SMTP_HOST ?? "localhost",
      port: process.env.SMTP_PORT ?? 1025,
      to,
      subject,
    });
    const html = await render(react as ReactElement);
    const result = await smtpTransport.sendMail({
      from: "Nopal Rowbot <rowbot@nopal.build>",
      to: to.join(", "),
      subject,
      html,
      attachments: attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
    });
    console.log("[email] Sent via SMTP (Mailpit).", {
      messageId: result.messageId,
      accepted: result.accepted,
      rejected: result.rejected,
      to,
      subject,
    });
    return result;
  }

  if (resend) {
    console.log("[email] Sending via Resend...", { to, subject });
    const result = await resend.emails.send({
      from: "Nopal Rowbot <rowbot@nopal.build>",
      to,
      subject,
      react,
      attachments: attachments?.map((a) => ({
        filename: a.filename,
        // Resend accepts Buffer directly
        content: a.content,
      })),
    });
    if (result.error) {
      console.error("[email] Resend error:", result.error);
    } else {
      console.log("[email] Sent via Resend.", {
        id: result.data?.id,
        to,
        subject,
      });
    }
    return result;
  }

  console.log("[email] No RESEND_API_KEY or SMTP config, email not sent.", {
    to,
    subject,
  });
}

type NewsletterSubscription = {
  email: string;
  firstName: string;
  lastName: string;
};

export async function subscribeToNewsletter({
  email,
  firstName,
  lastName,
}: NewsletterSubscription) {
  if (!resend) {
    console.log("No RESEND_API_KEY, user not subscribed.", {
      email,
      firstName,
      lastName,
    });
    return;
  }

  const result = await resend.contacts.create({ email, firstName, lastName });
  if (result.error) {
    // Resend's contacts API returns { data: null, error } rather than
    // throwing — surface it as a real error so the caller's try/catch
    // (and therefore the user-facing form) actually sees the failure
    // instead of silently treating it as a successful subscription.
    throw new Error(result.error.message ?? "Failed to subscribe to newsletter");
  }
}
