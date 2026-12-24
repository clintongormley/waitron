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

export async function noticeEmail(
  sender: string,
  language: string,
  { subject, text }: { subject: string; text: string },
  logo?: MailLogo | null,
  url?: string,
) {
  const image = logo && (await mailLogo(logo).catch(() => null));
  const { html } = renderEmail(SERVER_THEME_DEFAULTS, {
    sender,
    language,
    title: subject.startsWith(sender + ": ") ? subject.slice(sender.length + 2) : subject,
    notice: url && text.endsWith(url) ? [text.slice(0, -url.length), { label: url, url }] : [text],
    ...(image && { logo: image.size }),
  });
  return { subject, text, html, ...(image && { attachments: [image.attachment] }) };
}
