import { smtpTestMessage } from "./i18n/smtp-test.js";
import { sendSmtpMessage, type SmtpConnection } from "./smtp-send.js";
import type { SmtpTestCode } from "./smtp-failure.js";

export type SmtpTestResult = { accepted: true } | { accepted: false; code: SmtpTestCode };

export async function sendSmtpTestMessage(
  config: SmtpConnection,
  recipient: string,
  options: { locale?: string; timeoutMs?: number; ca?: string; requireLogin?: boolean } = {},
): Promise<SmtpTestResult> {
  const outcome = await sendSmtpMessage(
    config,
    {
      to: recipient,
      ...smtpTestMessage(options.locale ?? "en-GB"),
    },
    options,
  );
  return outcome.status === "sent" ? { accepted: true } : { accepted: false, code: outcome.reason };
}
