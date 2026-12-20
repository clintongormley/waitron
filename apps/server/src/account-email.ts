import { mailLanguage, mailWords } from "./i18n/mail-words.js";
import { formatAbsoluteTime, formatZoneName } from "@waitron/shared";
import { ACCOUNT_EMAIL_WORDS } from "./i18n/account-email.js";
import { emailRoleName } from "./i18n/role-membership-email.js";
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
  roles?: readonly { builtInKey: BuiltInRoleKey | null; name: string | null }[];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function composeAccountEmail(
  message: AccountEmail,
  config: { timeZone: string; privacyNoticeUrl?: string },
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
  const expiry = expiryInVenue(message.expiresAt);
  const codeExpiry = expiryInVenue(message.codeExpiresAt);
  const privacy =
    config.privacyNoticeUrl === undefined
      ? ""
      : `<p><a href="${escapeHtml(config.privacyNoticeUrl)}">${escapeHtml(copy.privacy)}</a></p>`;
  if (message.purpose === "password_reset" || message.purpose === "pin_recovery") {
    const lines =
      message.purpose === "pin_recovery"
        ? [
            subject,
            copy.pinRecoveryCode(message.code),
            copy.codeExpiry(codeExpiry),
            copy.pinRecoveryEntry,
          ]
        : [
            subject,
            copy.temporaryPassword(message.code),
            copy.codeExpiry(codeExpiry),
            copy.temporaryPasswordEntry(message.actionUrl),
          ];
    return {
      subject,
      text: [
        message.displayName,
        "",
        ...lines,
        ...(config.privacyNoticeUrl === undefined ? [] : [copy.privacy, config.privacyNoticeUrl]),
      ].join("\n"),
      html: [message.displayName, ...lines]
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .concat(privacy)
        .join("\n"),
    };
  }
  const roleNames = (message.roles ?? []).map((role) =>
    role.builtInKey === null ? role.name! : emailRoleName(role.builtInKey, message.locale),
  );
  const rolesLine = roleNames.length === 0 ? undefined : copy.yourRoles(roleNames.join(", "));
  if (message.purpose === "invitation") {
    const lines = [
      copy.hello(message.displayName),
      ...(rolesLine === undefined ? [] : [rolesLine]),
      copy.temporaryPassword(message.code),
      copy.codeExpiry(codeExpiry),
      copy.temporaryPasswordEntry(message.actionUrl),
      copy.tillInvitationEntry,
      copy.ignore,
    ];
    return {
      subject,
      text: [
        ...lines,
        ...(config.privacyNoticeUrl === undefined ? [] : [copy.privacy, config.privacyNoticeUrl]),
      ].join("\n"),
      html: lines
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .concat(privacy)
        .join("\n"),
    };
  }
  const codeCopy = copy.emailChangeCode(message.code, codeExpiry);
  const text = [
    copy.hello(message.displayName),
    "",
    `${copy.useLink} ${copy.emailChangeAction}:`,
    message.actionUrl,
    "",
    codeCopy,
    "",
    copy.expires(expiry),
    copy.ignore,
    ...(config.privacyNoticeUrl === undefined ? [] : [copy.privacy, config.privacyNoticeUrl]),
  ].join("\n");
  const html = `<p>${escapeHtml(copy.hello(message.displayName))}</p>
<p><a href="${escapeHtml(message.actionUrl)}">${copy.emailChangeLink}</a></p>
<p>${escapeHtml(codeCopy)}</p>
<p>${escapeHtml(copy.expires(expiry))}</p>
<p>${escapeHtml(copy.ignore)}</p>
${privacy}`;
  return { subject, text, html };
}
