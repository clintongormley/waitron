import { renderEmail } from "@waitron/ui-core/email";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";
import { mailLanguage, mailWords } from "./i18n/mail-words.js";
import { formatAbsoluteTime, formatZoneName, shownRoleName } from "@waitron/shared";
import { ACCOUNT_EMAIL_WORDS } from "./i18n/account-email.js";
import type { MailMessage } from "./mail-sender.js";
import type { AccountActionPurpose, BuiltInRoleKey } from "@waitron/identity";

export interface AccountEmail {
  purpose: AccountActionPurpose;
  email: string;
  displayName: string;
  actionUrl: string;
  code: string;
  codeExpiresAt: string;
  expiresAt: string;
  locale: string;
  customRoles?: AccountEmail["roles"];
  roles?: readonly { builtInKey: BuiltInRoleKey | null; name: string | null }[];
}

export function composeAccountEmail(
  message: AccountEmail,
  config: {
    sender?: string;
    logo?: { width: number; height: number };
    timeZone: string;
    privacyNoticeUrl?: string;
  },
): MailMessage {
  const spanish = message.locale.startsWith("es");
  const copy = mailWords(ACCOUNT_EMAIL_WORDS, spanish ? "es" : mailLanguage(message.locale));
  const subject =
    message.purpose === "invitation"
      ? copy.invitationSubject
      : message.purpose === "password_reset"
        ? copy.resetSubject
        : message.purpose === "pin_recovery"
          ? copy.pinRecoverySubject
          : copy.emailChangeSubject;
  const expiryInVenue = (iso: string) => {
    const at = new Date(iso);
    const { timeZone } = config;
    return `${formatAbsoluteTime(at, message.locale, { timeZone })} ${formatZoneName(at, message.locale, timeZone)}`;
  };
  const codeExpiry = expiryInVenue(message.codeExpiresAt);
  const { purpose, code, actionUrl } = message;
  const invitation = purpose === "invitation";
  const change = purpose === "email_change";
  const pin = purpose === "pin_recovery";
  const label = change ? copy.changeCodeLabel : pin ? copy.pinRecoveryCode : copy.temporaryPassword;
  const roles = invitation
    ? message.roles?.map(
        (role) => shownRoleName(role, message.customRoles ?? [], message.locale).label,
      )
    : undefined;
  const roleLine = roles?.length ? copy.yourRoles(roles.join(", ")) : undefined;
  const greeting = copy.hello(message.displayName);
  const entry = invitation
    ? copy.invitationEntry(actionUrl)
    : copy.temporaryPasswordEntry(actionUrl);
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
  const { html } = renderEmail(SERVER_THEME_DEFAULTS, {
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
