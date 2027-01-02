import { matchLocale } from "@waitron/shared/src/language-match.js";
import { SUPPORTED_LOCALE_CODES, FALLBACK_LOCALE } from "@waitron/shared/src/locales.js";
import { guestMenuWords } from "@waitron/shared/src/i18n/guest-menu.js";
import { fillTemplate } from "./email/fill-template.js";
import { DOCUMENT_LABELS } from "@waitron/shared/src/i18n/document-labels.js";
import { bookingWords, cancellationOpening, invoiceOrderLabel } from "./email/i18n/guest-email.js";
import {
  calendarDateKey,
  formatBusinessDate,
  formatTimeRange,
  formatWeekday,
  formatWeekdayDate,
  formatClockTime,
  formatAbsoluteDate,
} from "@waitron/shared/src/date-time.js";
import { conjunctionList } from "@waitron/shared/src/list.js";
import { formatMoney } from "@waitron/shared/src/money-format.js";
import { numberFormat, moneySpacing } from "@waitron/shared/src/number-format.js";
import { oldBoxSentence, REPORT_MAIL_WORDS } from "./email/i18n/daily-report.js";
import { shownRoleName as sharedRoleName } from "@waitron/shared/src/i18n/person-list-labels.js";
import { ACCOUNT_EMAIL_WORDS } from "./email/i18n/account-email.js";
import { mailTime } from "./email/mail-time.js";
import { mailLanguage, mailWords } from "./email/i18n/mail-words.js";
import type { WaitronDefaults } from "./theme/defaults.js";

interface Link {
  label: string;
  url: string;
}

type Email = {
  sender: string;
  title: string;
  subtitle?: string;
  opening?: { title: string; sentence: string };
  body?: string;
  /** A row of one text is a sentence about the row above it. */
  rows?: readonly (readonly [label: string, value: string] | readonly [sentence: string])[];
  language: string;
  logo?: { width: number; height: number };
  badge?: string;
  noticeLanguage?: string;
  action?: Link;
  notice?: readonly (string | Link)[];
} & (
  | { highlight: { label: string; value: string }; deadline?: string }
  | { highlight?: never; deadline?: never }
);

function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderEmail({ light, dark }: WaitronDefaults, mail: Email) {
  const { sender, title, highlight, action, notice, badge } = mail;
  const caption = badge ? title + " · " + badge : title;
  const text = [
    [
      sender,
      ...(mail.opening ? [mail.opening.title, mail.opening.sentence, ""] : []),
      caption,
      ...(mail.subtitle ? [mail.subtitle] : []),
      ...(highlight ? [highlight.label, highlight.value] : []),
      ...(mail.deadline ? [mail.deadline] : []),
    ].join("\n"),
    mail.body,
    mail.rows?.map((row) => row.join("  ")).join("\n"),
    action && action.label + ":\n" + action.url,
    notice?.map((part) => (typeof part === "string" ? part : part.label)).join(""),
  ]
    .filter(Boolean)
    .join("\n\n");

  const link = ({ label, url }: Link, button = false) => {
    if (!/^(https?:\/\/|mailto:)/i.test(url)) return escape(label);
    const style = button
      ? "display:block;padding:12px;border-radius:8px;text-align:center;font-weight:600;text-decoration:none;background:" +
        light["--wt-color-primary"] +
        ";color:" +
        light["--wt-color-on-primary"]
      : "text-decoration:underline;color:" + light["--wt-color-primary-text"];
    return `<a class="${button ? "action" : "contact"}" href="${escape(url)}" style="${style}">${escape(label)}</a>`;
  };
  const border = `border-top:1px solid ${light["--wt-color-border"]}`;
  const rows = mail.rows
    ?.map(([label, value]) =>
      value === undefined
        ? `<tr><td colspan="2" style="padding:0 0 10px">${escape(label)}</td></tr>`
        : `<tr><th scope="row" class="fact" style="${border};overflow-wrap:normal;text-align:left;font-weight:400;padding:10px 12px 10px 0">${escape(label)}</th><td class="fact" style="${border};text-align:right;font-weight:600;font-variant-numeric:tabular-nums;padding:10px 0">${escape(value)}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html><html lang="${escape(mail.language)}"><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<style>@media (prefers-color-scheme: dark) {
.paper {background:${dark["--wt-color-surface"]} !important;color:${dark["--wt-color-text"]} !important}
.contact {color:${dark["--wt-color-primary-text"]} !important}
.action {background:${dark["--wt-color-primary"]} !important;color:${dark["--wt-color-on-primary"]} !important}
${rows ? `.fact {border-color:${dark["--wt-color-border"]} !important}` : ""}}</style></head>
<body class="paper" style="margin:0;background:${light["--wt-color-surface"]};color:${light["--wt-color-text"]}">
<div style="max-width:560px;margin:auto;padding:24px 16px;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere">
${mail.logo ? `<img src="cid:logo@waitron" alt="" width="${mail.logo.width}" height="${mail.logo.height}" style="display:block;width:auto;height:auto;aspect-ratio:auto;max-width:${mail.logo.width}px;max-height:${mail.logo.height}px;border-radius:4px">` : ""}
<h2 style="margin:8px 0 24px;font:bold 20px/1.3 system-ui,sans-serif">${escape(sender)}</h2>
${mail.opening ? '<h3 style="margin:0;font-size:18px">' + escape(mail.opening.title) + '</h3><p style="margin:8px 0 24px">' + escape(mail.opening.sentence) + "</p>" : ""}<h3 style="margin:0;font-size:18px">${escape(title)}${badge ? '&nbsp; <span style="display:inline-block;font-size:14px;border:1px solid currentColor;padding:3px 6px;border-radius:4px">' + escape(badge) + "</span>" : ""}</h3>${mail.subtitle ? '<p style="margin:8px 0 0">' + escape(mail.subtitle) + "</p>" : ""}
${highlight ? `<p style="margin:8px 0 0">${escape(highlight.label)}<br><strong style="font-size:36px;line-height:1.25;font-variant-numeric:tabular-nums">${escape(highlight.value)}</strong>${mail.deadline ? "<br>" + escape(mail.deadline) : ""}</p>` : ""}
${mail.body ? '<div style="margin-top:22px">' + escape(mail.body).replaceAll("\n", "<br>") + "</div>" : ""}${rows ? '<table width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px">' + rows + "</table>" : ""}${action ? '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:24px"><tr><td class="action" align="center" style="border-radius:8px;mso-padding-alt:12px;background:' + light["--wt-color-primary"] + '">' + link(action, true) + "</td></tr></table>" : ""}
${notice ? `<div lang="${escape(mail.noticeLanguage ?? mail.language)}" style="margin-top:22px">` + notice.map((part) => (typeof part === "string" ? escape(part).replaceAll("\n", "<br>") : link(part))).join("") + "</div>" : ""}
</div></body></html>`;
  return { text, html };
}

export {
  invoicePrivacyNotice,
  INVOICE_EMAIL_NOTICE_WORDS,
  type InvoiceEmailPrivacy,
} from "./email/i18n/invoice-email-notice.js";
export { fillTemplate } from "./email/fill-template.js";
export { mailWords, mailLanguage, type RegionalMailLocale } from "./email/i18n/mail-words.js";
export {
  shiftSwapEmail,
  type ShiftSwapFacts,
  attendanceEmail,
  monthlyHoursEmail,
} from "./email/hours.js";
export { collectionReadyEmail } from "./email/i18n/guest-email.js";

type EmailRole = {
  builtInKey: "staff" | "supervisor" | "manager" | "admin" | null;
  name: string | null;
};

export const shownRoleName: (
  role: EmailRole,
  venueRoles: readonly EmailRole[],
  locale: string,
) => { name: string; qualifier?: string; label: string } = sharedRoleName;

export function accountEmail(
  defaults: WaitronDefaults,
  message: {
    purpose: "invitation" | "password_reset" | "email_change" | "pin_recovery" | "sign_in";
    locale: string;
    displayName: string;
    actionUrl: string;
    code: string;
    codeExpiresAt: string;
    roles?: readonly EmailRole[];
    customRoles?: readonly EmailRole[];
  },
  config: {
    sender?: string;
    logo?: { width: number; height: number };
    timeZone: string;
    privacyNoticeUrl?: string;
  },
) {
  const spanish = message.locale.startsWith("es");
  const copy = mailWords(ACCOUNT_EMAIL_WORDS, spanish ? "es" : mailLanguage(message.locale));
  const login = message.purpose === "sign_in";
  const subject = login
    ? copy.loginSubject
    : message.purpose === "invitation"
      ? copy.invitationSubject
      : message.purpose === "password_reset"
        ? copy.resetSubject
        : message.purpose === "pin_recovery"
          ? copy.pinRecoverySubject
          : copy.emailChangeSubject;
  const codeExpiry = mailTime(message.codeExpiresAt, message.locale, config.timeZone);
  const { purpose, code, actionUrl } = message;
  const invitation = purpose === "invitation";
  const change = purpose === "email_change";
  const pin = purpose === "pin_recovery";
  const label =
    change || login ? copy.changeCodeLabel : pin ? copy.pinRecoveryCode : copy.temporaryPassword;
  const roles = invitation
    ? message.roles?.map(
        (role) => shownRoleName(role, message.customRoles ?? [], message.locale).label,
      )
    : undefined;
  const roleLine = roles?.length ? copy.yourRoles(roles.join(", ")) : undefined;
  const greeting = copy.hello(message.displayName);
  const entry = invitation
    ? copy.invitationEntry(actionUrl)
    : login
      ? copy.loginEntry(actionUrl)
      : actionUrl;
  const privacy = config.privacyNoticeUrl;
  const deadline = copy.codeExpiry(codeExpiry);
  const [before, after] = actionUrl ? entry.split(actionUrl) : [entry];
  const instructions = change
    ? [copy.emailChangeCode]
    : pin
      ? [copy.pinRecoveryEntry]
      : [before!, { label: actionUrl, url: actionUrl }, after ?? ""];
  const notice = [
    ...instructions,
    ...(login ? ["\n\n", copy.loginWarning] : []),
    ...(invitation || change ? ["\n\n", copy.ignore] : []),
    ...(privacy ? ["\n\n", { label: copy.privacy, url: privacy }] : []),
  ];
  const text = [
    ...(config.sender ? [config.sender, ""] : []),
    greeting,
    ...(roleLine ? [roleLine] : []),
    label + ": " + code,
    deadline,
    ...(change ? ["", copy.emailChangeLink + ":", actionUrl] : []),
    "",
    notice
      .map((part) =>
        typeof part === "string"
          ? part
          : part.label === part.url
            ? part.label
            : part.label + "\n" + part.url,
      )
      .join(""),
  ].join("\n");
  const { html } = renderEmail(defaults, {
    sender: config.sender || "Waitron",
    language: message.locale,
    title: greeting,
    ...(roleLine && { subtitle: roleLine }),
    highlight: { label, value: code },
    deadline,
    ...(config.logo && { logo: config.logo }),
    ...(change && { action: { label: copy.emailChangeLink, url: actionUrl } }),
    notice,
  });
  return { subject, text, html };
}
export { ACCOUNT_EMAIL_WORDS };
export {
  emailChanged,
  roleMembershipEmail,
  securityChangeEmail,
  type SecurityChange,
} from "./email/account-notices.js";
export { EMAIL_CHANGED_WORDS } from "./email/i18n/email-changed-email.js";
export { ROLE_MEMBERSHIP_EMAIL_WORDS } from "./email/i18n/role-membership-email.js";
export { SECURITY_CHANGE_EMAIL_WORDS } from "./email/i18n/security-change-email.js";

export interface NoticeDetails {
  body: string;
  rows: [string, string][];
  notice: string[];
}

export function renderNotice(
  defaults: WaitronDefaults,
  {
    sender,
    language,
    subject,
    text,
    details,
    action,
    logo,
  }: Pick<Email, "sender" | "language" | "action" | "logo"> & {
    subject: string;
    text: string;
    details?: NoticeDetails;
  },
) {
  const heading = subject.startsWith(sender + ": ") ? subject.slice(sender.length + 2) : subject;
  const title = heading.charAt(0).toUpperCase() + heading.slice(1);
  const { html } = renderEmail(defaults, {
    sender,
    language,
    title,
    body: text,
    ...details,
    action,
    logo,
  });
  return {
    subject,
    text: action ? text + "\n\n" + action.label + ": " + action.url : text,
    html,
  };
}
export type { BackupState, BackupEmailFacts } from "./email/backup.js";
export { BACKUP_STOPPED_EMAIL_WORDS } from "./email/i18n/backup.js";
export * from "./email/box-alert.js";
export * from "./email/i18n/box-emails.js";

export { certificateReminderEmail } from "./email/i18n/certificate-reminder.js";
export { oldBoxSentence, REPORT_MAIL_WORDS };

export function dailyReportEmail(
  defaults: WaitronDefaults,
  {
    sender,
    locale,
    businessDay,
    totals,
    salesUrl,
    logo,
    stuckOrders,
    fromOldBox,
  }: {
    sender: string;
    locale: string;
    businessDay: string;
    totals: {
      billsClosed: { count: number; total: string };
      received: string;
      deferredPayments: string;
      gross: string;
      tips: string;
    };
    salesUrl: string;
    logo?: Email["logo"];
    stuckOrders?: { numbers: readonly number[]; more: number };
    fromOldBox?: { gross: string; received: string };
  },
) {
  const localLanguage = mailLanguage(locale);
  const copy = REPORT_MAIL_WORDS[localLanguage];
  const { numbers, more } = stuckOrders ?? { numbers: [], more: 0 };
  const names = numbers.map(String);
  if (more) names.push(copy.more(more));
  const money = (amount: string) => moneySpacing(formatMoney(amount, localLanguage), localLanguage);
  const day = formatAbsoluteDate(businessDay, localLanguage);
  const oldBox = (amount?: string) =>
    oldBoxSentence(copy, amount, money).map((words) => `${words}.`);
  const stuck =
    names.length > 1
      ? [copy.stuckOrders(conjunctionList(names, localLanguage === "en" ? "en-GB" : localLanguage))]
      : numbers.map(copy.stuckOrder);

  return {
    subject: `${copy.mailTitle} · ${day}`,
    ...renderEmail(defaults, {
      sender,
      language: locale,
      title: copy.mailTitle,
      subtitle: day,
      ...(logo && { logo }),
      highlight: { label: copy.gross, value: money(totals.gross) },
      body: [...oldBox(fromOldBox?.gross), ...stuck].join("\n\n"),
      rows: [
        [copy.billsClosed, `${totals.billsClosed.count} · ${money(totals.billsClosed.total)}`],
        [copy.received, money(totals.received)],
        ...oldBox(fromOldBox?.received).map((words) => [words] as const),
        [copy.tips, money(totals.tips)],
        [copy.deferred, money(totals.deferredPayments)],
      ],
      action: { label: copy.fullReport, url: salesUrl },
    }),
  };
}

export function invoiceEmail(
  theme: WaitronDefaults,
  facts: {
    sender: string;
    locale: string;
    language?: string;
    labels?: Record<
      | "invoice"
      | "simplifiedInvoice"
      | "correctiveInvoice"
      | "duplicate"
      | "practice"
      | "taxTotalColumn",
      string
    >;
    invoiceNumber: string;
    invoiceType: "F1" | "F2" | "R1" | "R4" | "R5";
    total: string;
    duplicate?: boolean;
    practice?: boolean;
    logo?: Email["logo"];
    orderUrl?: string;
    cancellation?: { number: number; amount: string };
    receiptMessage?: (amount: string) => string | undefined;
    notice?: Pick<Email, "notice" | "noticeLanguage">;
  },
) {
  const { sender, locale, invoiceNumber, invoiceType, cancellation, orderUrl, logo } = facts;
  const labels =
    facts.labels ??
    DOCUMENT_LABELS[
      locale === "en-GB" || locale === "gl-ES"
        ? locale
        : locale === "ca-ES" || locale === "ca-ES-valencia"
          ? "ca-ES"
          : "es-ES"
    ];
  const title =
    invoiceType === "F1"
      ? labels.invoice
      : invoiceType === "F2"
        ? labels.simplifiedInvoice
        : labels.correctiveInvoice;
  const caption = `${title} ${invoiceNumber}`;
  const amount = moneySpacing(formatMoney(facts.total, locale), locale);
  const body = invoiceType === "F2" && facts.receiptMessage?.(amount);
  const badge = [
    ...(facts.practice ? [labels.practice] : []),
    ...(facts.duplicate ? [labels.duplicate] : []),
  ].join(" · ");
  return {
    subject: badge ? caption + " · " + badge : caption,
    ...renderEmail(theme, {
      language: facts.language ?? locale,
      ...(logo && { logo }),
      sender,
      title: caption,
      ...(cancellation && {
        opening: cancellationOpening(
          locale,
          cancellation.number,
          formatMoney(cancellation.amount, locale),
        ),
      }),
      ...(body && { body }),
      highlight: { label: labels.taxTotalColumn, value: amount },
      ...(badge && { badge }),
      ...(orderUrl && { action: { label: invoiceOrderLabel(locale), url: orderUrl } }),
      ...facts.notice,
    }),
  };
}

export interface BookingEmail {
  class: Extract<keyof typeof bookingWords.en, `booking_${string}`>;
  displayName: string;
  locale: string;
  fallback?: string;
  timeZone: string;
  logo?: { width: number; height: number };
  facts: {
    businessDay: string;
    arrival: string;
    until?: string;
    party: number;
    holdMinutes: number;
    guestName: string;
    area?: string;
    venueAddress: string;
    venuePhone: string;
    changeUntil?: string;
    bookingUrl?: string;
    bookAgainUrl?: string;
    message?: string;
  };
}

export function bookingSummary(
  locale: string,
  timeZone: string,
  facts: Pick<
    BookingEmail["facts"],
    "businessDay" | "arrival" | "until" | "changeUntil" | "holdMinutes"
  >,
  sameDay: (day: string, locale: string) => string = formatWeekdayDate,
) {
  const language = matchLocale(
    [{ range: locale, weight: 1, index: 0 }],
    SUPPORTED_LOCALE_CODES,
    FALLBACK_LOCALE,
  );
  const words = mailWords(bookingWords, mailLanguage(language));
  const day = (instant: string) => calendarDateKey(instant, timeZone);
  const time = (instant: string) => formatClockTime(instant, timeZone, language);
  const count = numberFormat(language, {});
  const arrivalDay = day(facts.arrival);
  const arrival = time(facts.arrival);
  // Keep the clocks together when a narrow email wraps at the dash.
  const hours = facts.until
    ? formatTimeRange(arrival + "\u2060", "\u2060" + time(facts.until))
    : arrival;
  const when =
    arrivalDay === facts.businessDay
      ? sameDay(arrivalDay, language) + " " + hours
      : fillTemplate(words.night, {
          day: formatWeekday(facts.businessDay, language, "long"),
          time: hours,
          date: formatBusinessDate(arrivalDay, language).replaceAll(" ", "\u00a0"),
        });
  const { changeUntil, holdMinutes } = facts;
  const deadline = changeUntil
    ? fillTemplate(words.deadline, {
        time: time(changeUntil),
        date: formatBusinessDate(day(changeUntil), language).replace(/\.$/, ""),
      })
    : "";
  const hold = !holdMinutes
    ? ""
    : holdMinutes === 1
      ? words.one
      : fillTemplate(words.hold, { minutes: count.format(holdMinutes) });
  return { when, deadline, hold, declined: words.booking_declined, missed: words.booking_missed };
}

export function bookingEmail(defaults: WaitronDefaults, input: BookingEmail) {
  const { class: kind, displayName, locale, timeZone, facts, logo } = input;
  const language = matchLocale(
    [locale, input.fallback ?? FALLBACK_LOCALE].map((range, index) => ({
      range,
      weight: 1,
      index,
    })),
    SUPPORTED_LOCALE_CODES,
    FALLBACK_LOCALE,
  );
  const words = mailWords(bookingWords, mailLanguage(language));
  const count = numberFormat(language, {});
  const { when, deadline, hold } = bookingSummary(language, timeZone, facts);
  const subject =
    kind === "booking_reminder" && calendarDateKey(Date.now(), timeZone) >= facts.businessDay
      ? words.reminderToday
      : words[kind];
  const refused = kind === "booking_declined" || kind === "booking_missed";
  const request = kind === "booking_requested";
  const rows: [string, string][] = [
    [refused ? words.asked : words.when, when],
    [guestMenuWords(language, "es").text.partyGuests!, count.format(facts.party)],
  ];
  if (!refused && !request && facts.area) rows.push([words.area, facts.area]);
  if (!refused) rows.push([words.name, facts.guestName.replace(/\s+/g, " ").trim()]);
  if (!refused && !request && facts.venueAddress.trim())
    rows.push([words.address, facts.venueAddress]);
  if (facts.venuePhone.trim()) rows.push([words.phone, facts.venuePhone]);

  let body;
  if (kind === "booking_confirmed" || kind === "booking_changed") {
    body = [deadline, hold].filter(Boolean).join(" ");
  } else if (request) body = words.pending;
  else if (kind === "booking_declined") body = facts.message;
  else if (kind === "booking_reminder") body = words.reminder;

  const again = kind === "booking_cancelled" || kind === "booking_declined";
  const url = again ? facts.bookAgainUrl : facts.bookingUrl;
  const label = again ? words.again : request ? words.request : words.view;
  const mail: Email = { sender: displayName, title: subject, language, rows };
  if (logo) mail.logo = logo;
  if (body) mail.body = body;
  if (url && kind !== "booking_missed") mail.action = { label, url };
  return { subject, ...renderEmail(defaults, mail) };
}
