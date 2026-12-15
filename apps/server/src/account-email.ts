import { formatAbsoluteTime, formatZoneName } from "@waitron/shared";
import { ACCOUNT_EMAIL_WORDS } from "./i18n/account-email.js";
import { ROLE_MEMBERSHIP_EMAIL_WORDS } from "./i18n/role-membership-email.js";
import type { MailMessage } from "./mail-sender.js";
import type { AccountActionPurpose, BuiltInRoleKey } from "@waitron/identity";

export interface AccountEmail {
  purpose: AccountActionPurpose;
  email: string;
  displayName: string;
  actionUrl: string;
  code?: string;
  codeExpiresAt?: string;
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
  const copy = spanish ? ACCOUNT_EMAIL_WORDS.es : ACCOUNT_EMAIL_WORDS.en;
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
  const codeExpiry = expiryInVenue(message.codeExpiresAt ?? message.expiresAt);
  const privacy =
    config.privacyNoticeUrl === undefined
      ? ""
      : `<p><a href="${escapeHtml(config.privacyNoticeUrl)}">${escapeHtml(copy.privacy)}</a></p>`;
  if (message.purpose === "password_reset" || message.purpose === "pin_recovery") {
    if (message.code === undefined)
      throw new Error(
        `Missing ${message.purpose === "pin_recovery" ? "PIN recovery" : "password reset"} code`,
      );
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
  const codeCopy =
    message.code !== undefined ? copy.emailChangeCode(message.code, codeExpiry) : undefined;
  const roleNames = (message.roles ?? []).map((role) =>
    role.builtInKey === null
      ? role.name!
      : ROLE_MEMBERSHIP_EMAIL_WORDS[spanish ? "es" : "en"].roles[role.builtInKey],
  );
  const rolesLine = roleNames.length === 0 ? undefined : copy.yourRoles(roleNames.join(", "));
  if (message.purpose === "invitation") {
    if (message.code === undefined) throw new Error("Missing invitation code");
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
  const text = [
    copy.hello(message.displayName),
    "",
    `${copy.useLink} ${copy.emailChangeAction}:`,
    message.actionUrl,
    ...(codeCopy === undefined ? [] : ["", codeCopy]),
    "",
    copy.expires(expiry),
    copy.ignore,
    ...(config.privacyNoticeUrl === undefined ? [] : [copy.privacy, config.privacyNoticeUrl]),
  ].join("\n");
  const html = `<p>${escapeHtml(copy.hello(message.displayName))}</p>
<p><a href="${escapeHtml(message.actionUrl)}">${copy.emailChangeLink}</a></p>
${codeCopy === undefined ? "" : `<p>${escapeHtml(codeCopy)}</p>`}
<p>${escapeHtml(copy.expires(expiry))}</p>
<p>${escapeHtml(copy.ignore)}</p>
${privacy}`;
  return { subject, text, html };
}
