import type { SendMailOptions } from "nodemailer";
import SMTPConnection from "nodemailer/lib/smtp-connection";
import MailComposer from "nodemailer/lib/mail-composer";
import { Socket } from "node:net";
import { Readable } from "node:stream";
import { classifySmtpFailure, type SmtpFailureContext, type SmtpTestCode } from "./smtp-failure.js";

export type SmtpConnection = { url: string; from: string | { name: string; address: string } };
export type SmtpTransport = {
  sendMail(message: SendMailOptions): Promise<unknown>;
  close(): void;
};
export type SmtpSendOutcome =
  | { status: "sent" }
  | { status: "rejected"; reason: SmtpTestCode; serverRefused: boolean; addressRefused?: true }
  | { status: "unknown"; reason: SmtpTestCode };

type SmtpSendOptions = { timeoutMs?: number; ca?: string; signal?: AbortSignal } & (
  | { transport?: SmtpTransport; requireLogin?: never }
  | { transport?: never; requireLogin?: boolean }
);

// Enhanced status codes from RFC 3463 and RFC 7505 that name the recipient's address: X.1.1, X.1.2,
// X.1.3, X.1.6 and X.1.10. Without one, only a 550 or 553 saying "no such user", "unknown user",
// "unknown recipient" or "user unknown" is read as an address refusal; a relay, rcpthosts or
// sender mention never is.
const RECIPIENT_ADDRESS_CODES = new Set(["1.1", "1.2", "1.3", "1.6", "1.10"]);
const RECIPIENT_WORDING = /no such user|unknown (user|recipient)|user unknown/i;

function refusesAddress(error: object, reply: number): boolean {
  if (!("command" in error) || error.command !== "RCPT TO" || reply < 500) return false;
  const text = "response" in error && typeof error.response === "string" ? error.response : "";
  if (/relay|rcpthosts|sender/i.test(text)) return false;
  const codes = text
    .split("\n")
    .map((line) => /^\d{3}[ -](\d)\.(\d{1,3}\.\d{1,3})\b/.exec(line))
    .filter((code) => code !== null);
  if (codes.length > 0) {
    return codes.every((code) => code[1] === "5" && RECIPIENT_ADDRESS_CODES.has(code[2]!));
  }
  return (reply === 550 || reply === 553) && RECIPIENT_WORDING.test(text);
}

export function statusAsBefore(outcome: SmtpSendOutcome): "sent" | "rejected" | "unknown" {
  return outcome.status === "rejected" && !outcome.serverRefused ? "unknown" : outcome.status;
}

export async function sendSmtpMessage(
  config: SmtpConnection,
  message: Omit<SendMailOptions, "from">,
  options: SmtpSendOptions = {},
): Promise<SmtpSendOutcome> {
  const socket = new Socket();
  let connection: SMTPConnection | undefined;
  let stream: Readable | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  let handedOver = false;
  let context: SmtpFailureContext = { encryption: "starttls", hasUser: false };
  const failure = (error: unknown, timedOut = false): SmtpSendOutcome => {
    const reply =
      typeof error === "object" && error !== null && "responseCode" in error
        ? error.responseCode
        : undefined;
    const reason = classifySmtpFailure(error, { ...context, timedOut });
    if (typeof reply === "number" && reply >= 400 && reply <= 599) {
      return refusesAddress(error as object, reply)
        ? { status: "rejected", reason, serverRefused: true, addressRefused: true }
        : { status: "rejected", reason, serverRefused: true };
    }
    return handedOver
      ? { status: "unknown", reason }
      : { status: "rejected", reason, serverRefused: false };
  };
  try {
    const url = new URL(config.url);
    if (url.protocol !== "smtp:" && url.protocol !== "smtps:") return failure(undefined);
    const secure = url.protocol === "smtps:";
    context = { encryption: secure ? "tls" : "starttls", hasUser: url.username !== "" };
    const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
    const port = url.port === "" ? (secure ? 465 : 587) : Number(url.port);
    const auth = context.hasUser
      ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) }
      : undefined;
    const mail = new MailComposer({ ...message, from: config.from }).compile();
    const envelope = mail.getEnvelope();
    if (envelope.to.length !== 1) return failure(undefined);
    const loginMissing: SmtpSendOutcome = {
      status: "rejected",
      reason: "email.test_login_required",
      serverRefused: false,
    };
    if (options.requireLogin && !auth) return loginMissing;
    const timeout = new Promise<SmtpSendOutcome>((resolve) => {
      timer = setTimeout(() => resolve(failure(undefined, true)), options.timeoutMs ?? 30_000);
      options.signal?.addEventListener("abort", () => resolve(failure(undefined)), { once: true });
    });
    let sending: Promise<SmtpSendOutcome>;
    if (options.transport) {
      handedOver = true;
      sending = options.transport
        .sendMail({ ...message, from: config.from })
        .then<SmtpSendOutcome, SmtpSendOutcome>(() => ({ status: "sent" }), failure);
    } else {
      sending = new Promise<SmtpSendOutcome>((resolve) => {
        socket.once("error", (error) => resolve(failure(error)));
        // Owning the dial prevents a late DNS answer from opening a socket after the deadline.
        socket.connect({ host, port }, () => {
          if (finished) return;
          // URL options cannot enable provider logging or weaken certificate checks.
          connection = new SMTPConnection({
            host,
            port,
            secure,
            requireTLS: url.searchParams.get("requireTLS") === "true",
            connection: socket,
            logger: false,
            debug: false,
            tls: {
              rejectUnauthorized: true,
              ...(options.ca === undefined ? {} : { ca: options.ca }),
            },
          });
          connection.on("error", (error) => resolve(failure(error)));
          connection.on("end", () => setImmediate(() => resolve(failure(undefined))));
          const send = () => {
            // SMTPConnection reads the stream only after the server accepts DATA.
            stream = Readable.from(
              (async function* () {
                handedOver = true;
                yield* mail.createReadStream();
              })(),
              { objectMode: false },
            );
            connection!.send(envelope, stream, (error) =>
              resolve(error ? failure(error) : { status: "sent" }),
            );
          };
          connection.connect(() => {
            if (auth && connection!.allowsAuth) {
              connection!.login(auth, (error) => (error ? resolve(failure(error)) : send()));
            } else if (options.requireLogin) resolve(loginMissing);
            else send();
          });
        });
      });
    }
    return await Promise.race([sending, timeout]);
  } catch (error) {
    return failure(error);
  } finally {
    finished = true;
    clearTimeout(timer);
    socket.destroy();
    stream?.destroy();
    try {
      connection?.close();
      options.transport?.close();
    } catch {
      // Cleanup cannot turn a server acceptance into a safe-to-retry refusal.
    }
  }
}
