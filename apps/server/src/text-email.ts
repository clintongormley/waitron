import type { Logger } from "./logger.js";
import { renderEmail } from "@waitron/ui-core/email";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";
import { mailLogo, type MailLogo } from "./mail-brand.js";
import type { MailMessage } from "./mail-sender.js";
import { sendSmtpMessage, statusAsBefore, type SmtpConnection } from "./smtp-send.js";
import type { SmtpTestCode } from "./smtp-failure.js";

export type TextEmailOutcome = "sent" | "rejected" | "unknown";
export type TextEmailSender = (message: {
  smtp: SmtpConnection;
  recipient: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: MailMessage["attachments"];
}) => Promise<TextEmailOutcome>;

export function createTextEmailSender(
  options: { onFailure?: (reason: SmtpTestCode) => void } = {},
): TextEmailSender {
  return async ({ smtp, recipient, ...message }) => {
    const outcome = await sendSmtpMessage(smtp, { to: recipient, ...message });
    if (outcome.status !== "sent") {
      try {
        options.onFailure?.(outcome.reason);
      } catch {
        // Diagnostics must not change whether a worker may retry this message.
      }
    }
    return statusAsBefore(outcome);
  };
}

export function unavailableLogo(log?: Logger) {
  return () => {
    log?.("warn", "box_email.logo_unavailable");
    return null;
  };
}

export async function noticeEmail(
  sender: string,
  language: string,
  { subject, text }: { subject: string; text: string },
  logo?: MailLogo | null,
  log?: Logger,
  url?: string,
) {
  const image = logo && (await mailLogo(logo).catch(unavailableLogo(log)));
  const heading = subject.startsWith(sender + ": ") ? subject.slice(sender.length + 2) : subject;
  const title = heading.charAt(0).toUpperCase() + heading.slice(1);
  const split = text.lastIndexOf("\n\n");
  const action =
    url && split >= 0 && text.endsWith(url)
      ? {
          label: text
            .slice(split + 2, -url.length)
            .trimEnd()
            .replace(/:$/, ""),
          url,
        }
      : undefined;
  const { html } = renderEmail(SERVER_THEME_DEFAULTS, {
    sender,
    language,
    title,
    body: action ? text.slice(0, split) : text,
    ...(action && { action }),
    ...(image && { logo: image.size }),
  });
  return { subject, text, html, ...(image && { attachments: [image.attachment] }) };
}
