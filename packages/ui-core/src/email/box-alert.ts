import { formatNumericMinute, formatAbsoluteDate } from "@waitron/shared/src/date-time.js";
import { formatBytes } from "@waitron/shared/src/bytes-format.js";
import { formatDuration } from "@waitron/shared/src/duration-format.js";
import type { NoticeDetails } from "../email.js";
import { backupEmailWords, type BackupEmailFacts } from "./backup.js";
import { catalanTemplate } from "./i18n/catalan-mail.js";
import { mailWords, type RegionalMailLocale } from "./i18n/mail-words.js";
import { fillTemplate } from "./fill-template.js";
import {
  BACKUP_DELETED_EMAIL_WORDS,
  BACKUP_DOWNLOADED_EMAIL_WORDS,
  BANK_ACCOUNT_CHANGED_EMAIL_WORDS,
  BACKUP_REFUSED_EMAIL_WORDS,
  BOX_EMAIL_WORDS,
  FILING_WARNING_WORDS,
  CLOCK_CORRECTED_EMAIL_WORDS,
  REPLACED_EMAIL_WORDS,
  SELLING_UNCONFIRMED_EMAIL_WORDS,
  SHUTDOWN_PAUSED_EMAIL_WORDS,
  SHUTDOWN_UPLOAD_STALLED_EMAIL_WORDS,
  UNPLANNED_STOP_EMAIL_WORDS,
  UPGRADE_ROLLBACK_EMAIL_WORDS,
} from "./i18n/box-emails.js";
export type BoxEmailCode = keyof typeof BOX_EMAIL_WORDS;

/** The alerts the duty emails while they stay open, read from the incidents table; a
 * `clock.corrected` one is emailed even once handled, see `createBoxEmailDuty`'s `remember`. */
export const INCIDENT_EMAIL_CODES = [
  "backup.archives_deleted",
  "clock.corrected",
  "start.unplanned_stop",
  "start.shutdown_paused",
  "start.shutdown_upload_stalled",
  "start.selling_unconfirmed",
  "start.replaced",
] as const;

export type IncidentEmailCode = (typeof INCIDENT_EMAIL_CODES)[number];

/** Emailed once for each unbroken string of backup runs whose `runStopped` names
 * `backup.staging_space_low` that one of its checks sees. */
export const BACKUP_REFUSED_EMAIL_CODE = "backup.run_stopped";

export const UPGRADE_ROLLBACK_EMAIL_CODE = "upgrade.rolled_back";

/** Queued by `queueBankAccountChangedMail`, outside the duty's episodes. */
export const BANK_ACCOUNT_CHANGED_EMAIL_CODE = "venue.bank_account_changed";

/** Queued by `queueBackupDownloadedMail`, for holders of `node.manage` only. */
export const BACKUP_DOWNLOADED_EMAIL_CODE = "backup.downloaded";

export type BoxAlertCode =
  | "fiscal.filing_warning"
  | BoxEmailCode
  | IncidentEmailCode
  | typeof BACKUP_REFUSED_EMAIL_CODE
  | BackupEmailFacts["code"]
  | typeof UPGRADE_ROLLBACK_EMAIL_CODE
  | typeof BANK_ACCOUNT_CHANGED_EMAIL_CODE
  | typeof BACKUP_DOWNLOADED_EMAIL_CODE;
type EmailCode = BoxAlertCode;
/** Each time placeholder and the param holding the offset it is written in. */
const TIME_PLACEHOLDERS = {
  clockAt: "offsetMinutes",
  before: "beforeOffsetMinutes",
  after: "afterOffsetMinutes",
  changedAt: "changedAtOffset",
  downloadedAt: "downloadedAtOffset",
  lastRunningAt: "lastRunningOffsetMinutes",
} as const;

/** A code's subject and text, with the slots only that code fills in `values`. */
function wordsFor(
  code: EmailCode,
  language: "en" | "es" | RegionalMailLocale | "gl-ES",
  params?: Readonly<Record<string, unknown>>,
): { subject: string; text: string; values?: Record<string, string>; details?: NoticeDetails } {
  if (code === "fiscal.filing_warning") return FILING_WARNING_WORDS[language];
  const locale = language === "es" ? "es-ES" : language === "en" ? "en-GB" : language;
  if (code === "backup.overdue" || code === "backup.resumed")
    return backupEmailWords({ code, ...params } as BackupEmailFacts, language, locale);
  if (code === "start.shutdown_paused") return mailWords(SHUTDOWN_PAUSED_EMAIL_WORDS, language);
  if (code === "start.shutdown_upload_stalled")
    return mailWords(SHUTDOWN_UPLOAD_STALLED_EMAIL_WORDS, language);
  if (code === "start.unplanned_stop") return mailWords(UNPLANNED_STOP_EMAIL_WORDS, language);
  if (code === "start.selling_unconfirmed")
    return mailWords(SELLING_UNCONFIRMED_EMAIL_WORDS, language);
  if (code === "start.replaced") return mailWords(REPLACED_EMAIL_WORDS, language);
  if (code === "backup.archives_deleted") {
    const words = mailWords(BACKUP_DELETED_EMAIL_WORDS, language);
    const count = params?.["count"];
    const day = (name: string) => {
      const value = params?.[name];
      return typeof value === "string" ? formatAbsoluteDate(value, locale) : "";
    };
    const template =
      params?.["severalDays"] === true ? words.severalDays : count === 1 ? words.one : words.text;
    return {
      subject: words.subject,
      text: template,
      values: { count: String(count), date: day("date"), lastDate: day("lastDate") },
    };
  }
  if (code === BACKUP_REFUSED_EMAIL_CODE) {
    const words = mailWords(BACKUP_REFUSED_EMAIL_WORDS, language);
    const neededBytes = params?.["neededBytes"];
    const availableBytes = params?.["availableBytes"];
    const needed = formatBytes(neededBytes, language);
    const available = formatBytes(availableBytes, language);
    const roundedShortfall =
      needed === available &&
      typeof availableBytes === "number" &&
      typeof neededBytes === "number" &&
      availableBytes < neededBytes;
    return {
      subject: words.subject,
      text: roundedShortfall ? words.rounded : words.text,
      values: { needed, available },
    };
  }
  if (code === UPGRADE_ROLLBACK_EMAIL_CODE) {
    return {
      ...mailWords(UPGRADE_ROLLBACK_EMAIL_WORDS, language),
      values: {
        fromVersion: String(params?.["fromVersion"] ?? ""),
        toVersion: String(params?.["toVersion"] ?? ""),
      },
    };
  }
  if (code === BACKUP_DOWNLOADED_EMAIL_CODE)
    return {
      ...mailWords(BACKUP_DOWNLOADED_EMAIL_WORDS, language),
      values: { editorName: String(params?.["editorName"] ?? "") },
    };
  if (code === BANK_ACCOUNT_CHANGED_EMAIL_CODE) {
    const words = mailWords(BANK_ACCOUNT_CHANGED_EMAIL_WORDS, language);
    const account = (name: string) => {
      const value = params?.[name];
      return typeof value === "string" ? value : words.none;
    };
    const editor = params?.["editorName"];
    const editorName = typeof editor === "string" ? editor.trim() : "";
    const body = editorName ? words.changed : words.changedWithoutName;
    const previousAccount = account("previousAccount");
    const newAccount = account("newAccount");
    return {
      subject: words.subject,
      details: {
        body,
        rows: [
          [
            fillTemplate(words.previous, { previousAccount: "" }).trim().replace(/:$/, ""),
            previousAccount,
          ],
          [fillTemplate(words.current, { newAccount: "" }).trim().replace(/:$/, ""), newAccount],
        ],
        notice: [words.check],
      },
      text: [`${body}\n`, words.previous, `${words.current}\n`, words.check].join("\n"),
      values: {
        editorName,
        previousAccount,
        newAccount,
      },
    };
  }
  if (code === "clock.corrected") {
    const words = mailWords(CLOCK_CORRECTED_EMAIL_WORDS, language);
    const direction = params?.["direction"];
    const step = fillTemplate(
      direction === "forward" ? words.forward : direction === "back" ? words.back : words.moved,
      { duration: formatDuration(params?.["stepMs"], locale) },
    );
    const name = params?.["person"];
    const person = typeof name === "string" ? name : "—";
    const source = params?.["source"];
    let subject: string = words.subject;
    let text: string = words.admin;
    const values: Record<string, string> = { step, person };
    if (params?.["unverified"] === true) {
      subject = words.unverifiedSubject;
      text = words.unverified;
    } else if (source === "staff") {
      const device = params?.["device"];
      values["till"] =
        typeof device === "string" ? fillTemplate(words.namedTill, { device }) : words.unnamedTill;
      text = words.staff;
    } else if (source === "setup") {
      values["person"] =
        typeof name === "string"
          ? fillTemplate(
              language === "ca-ES" || language === "ca-ES-valencia"
                ? catalanTemplate(words.setupPerson, { name })
                : words.setupPerson,
              { name },
            )
          : "";
      text = words.setup;
    }
    return { subject, text, values };
  }
  return mailWords(BOX_EMAIL_WORDS[code], language);
}

export function boxEmailMessage(
  code: EmailCode,
  language: "en" | "es" | RegionalMailLocale | "gl-ES",
  venue: string,
  params?: Readonly<Record<string, unknown>>,
): { subject: string; text: string; details?: NoticeDetails } {
  const words = wordsFor(code, language, params);
  const values: Record<string, string> = { ...words.values };
  for (const [name, offsetName] of Object.entries(TIME_PLACEHOLDERS)) {
    const at = params?.[name];
    const offset = params?.[offsetName];
    if (typeof at === "string" && typeof offset === "number")
      values[name] = formatNumericMinute(
        new Date(Date.parse(at) + offset * 60_000),
        "en-GB",
        "UTC",
      );
  }
  const slots = { venue, ...values };
  const render = (template: string) =>
    fillTemplate(
      language === "ca-ES" || language === "ca-ES-valencia"
        ? catalanTemplate(template, values)
        : template,
      slots,
    );
  return {
    subject: render(words.subject),
    text: render(words.text),
    ...(words.details && { details: { ...words.details, body: render(words.details.body) } }),
  };
}
