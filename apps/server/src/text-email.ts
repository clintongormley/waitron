import type { Logger } from "./logger.js";
import { renderNotice, type NoticeDetails } from "@waitron/ui-core/email";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";
import { readThemeLogo, mailLogo, type MailLogo } from "./mail-brand.js";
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

export function readNoticeLogo(tx: Parameters<typeof readThemeLogo>[0], log?: Logger) {
  return readThemeLogo(tx).catch(unavailableLogo(log));
}

function unavailableLogo(log?: Logger) {
  return () => {
    log?.("warn", "box_email.logo_unavailable");
    return null;
  };
}

export function noticeImage(logo: MailLogo | null | undefined, log?: Logger) {
  return logo && mailLogo(logo).catch(unavailableLogo(log));
}

export type { NoticeDetails };

export async function noticeEmail(
  sender: string,
  language: string,
  message: { subject: string; text: string; details?: NoticeDetails },
  logo?: MailLogo | null,
  log?: Logger,
  action?: { label: string; url: string },
) {
  const image = await noticeImage(logo, log);
  return {
    ...renderNotice(SERVER_THEME_DEFAULTS, {
      sender,
      language,
      ...message,
      action,
      logo: image?.size,
    }),
    ...(image && { attachments: [image.attachment] }),
  };
}
