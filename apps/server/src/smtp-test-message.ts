import addressparser from "nodemailer/lib/addressparser/index.js";
import { noticeEmail } from "./text-email.js";
import { smtpTestMessage } from "./i18n/smtp-test.js";
import { sendSmtpMessage, type SmtpConnection } from "./smtp-send.js";
import type { SmtpTestCode } from "./smtp-failure.js";

export type SmtpTestResult = { accepted: true } | { accepted: false; code: SmtpTestCode };

export async function sendSmtpTestMessage(
  config: SmtpConnection,
  recipient: string,
  options: { locale?: string; timeoutMs?: number; ca?: string; requireLogin?: boolean } = {},
): Promise<SmtpTestResult> {
  const language = options.locale ?? "en-GB";
  const sender =
    (typeof config.from === "string" ? addressparser(config.from)[0]?.name : config.from.name) ||
    "Waitron";
  const words = smtpTestMessage(language);
  const outcome = await sendSmtpMessage(
    config,
    {
      to: recipient,
      ...(await noticeEmail(sender, language, words)),
      text: sender + "\n\n" + words.text,
    },
    options,
  );
  return outcome.status === "sent" ? { accepted: true } : { accepted: false, code: outcome.reason };
}
