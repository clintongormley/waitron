import { mailPreference } from "./manager-email-recipients.js";
import type { KeyRing } from "@waitron/credentials";
import {
  issueQueuedAccountAction,
  readPersonAccessRoles,
  readCustomRoleNames,
  type AccountMailParams,
  type IssuedAccountAction,
} from "@waitron/identity";
import { composeAccountEmail, type AccountEmail } from "./account-email.js";
import { cloudEmailLocale } from "./cloud-email.js";
import type { MailKindOwner } from "./mail-sender.js";

export function accountActionMail(deps: {
  keyRing: KeyRing;
  emailChangeUrl: string;
  venueLocale: string;
  readTimeZone: () => Promise<string>;
  readPrivacyNoticeUrl: () => Promise<string | null>;
}): MailKindOwner<{
  issued: IssuedAccountAction;
  origin?: string;
  roles?: AccountEmail["roles"];
  customRoles?: AccountEmail["roles"];
}> {
  return {
    kind: "account_action",
    deliveryRule: "notice",
    retryDelaysMs: [60000, 120000, 240000, 600000],
    longestWaitMs: 600000,
    async claim(tx, mail, now) {
      const params = mail.params as AccountMailParams;
      const issued = await issueQueuedAccountAction(
        tx,
        { personId: mail.personId!, params },
        { keyRing: deps.keyRing, now },
      );
      if (issued === null) return null;
      const roles =
        issued.purpose === "invitation"
          ? await readPersonAccessRoles(tx, mail.personId!, issued.locale ?? deps.venueLocale)
          : undefined;
      const customRoles = roles ? await readCustomRoleNames(tx) : undefined;
      return {
        recipient: issued.email,
        prepared: { issued, origin: params.origin, roles, customRoles },
      };
    },
    async compose({ issued, origin, roles, customRoles }) {
      const actionUrl =
        issued.purpose === "invitation" || issued.purpose === "password_reset"
          ? (origin ?? deps.emailChangeUrl)
          : deps.emailChangeUrl;
      const timeZone = await deps.readTimeZone();
      const privacyNoticeUrl = await deps.readPrivacyNoticeUrl();
      const composed = composeAccountEmail(
        { ...issued, actionUrl, locale: issued.locale ?? deps.venueLocale, roles, customRoles },
        { timeZone, ...(privacyNoticeUrl === null ? {} : { privacyNoticeUrl }) },
      );
      return {
        ...composed,
        accountEmail: {
          class: issued.purpose === "pin_recovery" ? "password_reset" : issued.purpose,
          ...(issued.purpose === "pin_recovery" ? { purpose: issued.purpose } : {}),
          recipient: issued.email,
          displayName: issued.displayName,
          locale: cloudEmailLocale(mailPreference(deps.venueLocale, issued.locale).language),
          timeZone,
          expiresAt: issued.purpose === "email_change" ? issued.expiresAt : issued.codeExpiresAt,
          code: issued.code,
          ...(issued.purpose === "email_change" ? { codeExpiresAt: issued.codeExpiresAt } : {}),
        },
      };
    },
    async settle() {},
  };
}
