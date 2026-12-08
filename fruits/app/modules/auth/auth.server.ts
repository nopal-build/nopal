// Re-export shim -- see session.server.ts's comment in this same
// directory. Two real pieces of wiring live here, not in robustness-core
// (`configureAuth` below): how a login code's email actually gets rendered
// + sent -- kept app-local since it needs React email rendering + a mail
// provider, neither of which robustness-core otherwise depends on -- and
// which of this app's paths a potential client may reach
// (`potentialClientBox.ts`).
import { configureAuth } from "robustness-core/auth/auth.server";
import { getHumanByEmail } from "robustness-core/data/humans.server";
import { NOPAL_ORGANIZATION_ID, organizationOf } from "robustness-core/data/organizations.server";
import { sendEmail } from "../../util/email.server";
import { LoginCode } from "../../emails/loginCode";
import { potentialClientBox } from "./potentialClientBox";

configureAuth({
  potentialClientBox,
  sendTotpEmail: async ({ email, code, magicLink }) => {
    // The mail of the Organization the account is in, so a NopaliTwo
    // account at an address NopaliTwo may not write to is sent no code.
    const human = await getHumanByEmail(email);
    await sendEmail({
      organizationId: human ? (await organizationOf(human)).organizationId : NOPAL_ORGANIZATION_ID,
      to: [email],
      subject: "Nopal Login Code",
      react: LoginCode({ code, magicLink }),
    });
  },
});

export * from "robustness-core/auth/auth.server";
