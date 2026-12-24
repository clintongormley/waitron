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
  const expiry = expiryInVenue(message.expiresAt);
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
  const roleLine = roles?.length ? [copy.yourRoles(roles.join(", "))] : [];
  const greeting = copy.hello(message.displayName);
  const entry = copy.temporaryPasswordEntry(actionUrl);
  const extra = invitation ? [copy.tillInvitationEntry, copy.ignore] : [];
  const privacy = config.privacyNoticeUrl;
  const codeCopy = copy.emailChangeCode(code, codeExpiry);
  const lines = change
    ? [
        greeting,
        "",
        copy.useLink + " " + copy.emailChangeAction + ":",
        actionUrl,
        "",
        codeCopy,
        "",
        copy.expires(expiry),
        copy.ignore,
      ]
    : [
        ...(invitation ? [greeting, ...roleLine] : [message.displayName, "", subject]),
        label + ": " + code,
        copy.codeExpiry(codeExpiry),
        pin ? copy.pinRecoveryEntry : entry,
        ...extra,
      ];
  const text = [
    ...(config.sender ? [config.sender] : []),
    ...lines,
    ...(privacy ? [copy.privacy, privacy] : []),
  ].join("\n");
  const [before, after] = actionUrl ? entry.split(actionUrl) : [entry];
  const { html } = renderEmail(SERVER_THEME_DEFAULTS, {
    sender: config.sender || "Waitron",
    language: message.locale,
    title: invitation || change ? greeting : subject,
    highlight: { label, value: code },
    ...(config.logo && { logo: config.logo }),
    ...(change && { action: { label: copy.emailChangeLink, url: actionUrl } }),
    notice: [
      ...(change
        ? [
            copy.emailChangeCode(copy.thisCode, codeExpiry),
            "\n\n",
            copy.expires(expiry),
            "\n",
            copy.ignore,
          ]
        : [
            copy.codeExpiry(codeExpiry),
            "\n\n",
            ...(invitation ? roleLine.map((line) => line + "\n") : [greeting, "\n"]),
            ...(pin
              ? [copy.pinRecoveryEntry]
              : [before!, { label: actionUrl, url: actionUrl }, after ?? ""]),
            ...extra.map((line) => "\n\n" + line),
          ]),
      ...(privacy ? ["\n\n", { label: copy.privacy, url: privacy }] : []),
    ],
  });
  return { subject, text, html };
}
