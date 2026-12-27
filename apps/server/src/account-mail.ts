import type { Logger } from "./logger.js";
import { eq } from "drizzle-orm";
import { outgoingMail, readSettings, VENUE_SETTINGS } from "@waitron/db";
import { readThemeLogo, mailLogo, type MailLogo } from "./mail-brand.js";
import type { KeyRing } from "@waitron/credentials";
import {
  issueQueuedAccountAction,
  readPersonAccessRoles,
  readCustomRoleNames,
  type AccountMailParams,
  type IssuedAccountAction,
} from "@waitron/identity";
import { composeAccountEmail, type AccountEmail } from "./account-email.js";
import { cloudEmailLocale, cloudNoticeLabel } from "./cloud-email.js";
import type { MailKindOwner } from "./mail-sender.js";

function accountLabel(value: string, max: number) {
  return cloudNoticeLabel(value.replace(/[<>\p{Cf}]/gu, ""), "?", max);
}

export function accountActionMail(deps: {
  log?: Logger;
  keyRing: KeyRing;
  emailChangeUrl: string;
  venueLocale: string;
  readTimeZone: () => Promise<string>;
  readPrivacyNoticeUrl: () => Promise<string | null>;
}): MailKindOwner<{
  sender: string;
  logo: MailLogo | null;
  issued: IssuedAccountAction;
  origin?: string;
  roles?: AccountEmail["roles"];
  customRoles?: AccountEmail["roles"];
}> {
  const unavailable = () => {
    deps.log?.("warn", "account.logo_unavailable");
    return null;
  };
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
      if (params.outsideReset || params.purpose === "sign_in")
        await tx
          .update(outgoingMail)
          .set({ params: { ...mail.params, issuedActionId: issued.id } })
          .where(eq(outgoingMail.id, mail.id));
      const roles =
        issued.purpose === "invitation"
          ? await readPersonAccessRoles(tx, mail.personId!, issued.locale ?? deps.venueLocale)
          : undefined;
      const customRoles = roles ? await readCustomRoleNames(tx) : undefined;
      return {
        recipient: issued.email,
        prepared: {
          sender: (await readSettings(tx, VENUE_SETTINGS)).doc.name,
          logo: await readThemeLogo(tx).catch(unavailable),
          issued,
          origin: params.origin,
          roles,
          customRoles,
        },
      };
    },
    async compose({ sender, logo, issued, origin, roles, customRoles }) {
      const actionUrl =
        issued.purpose === "email_change"
          ? deps.emailChangeUrl.replace(/\/$/, "") + "/profile"
          : (origin ?? deps.emailChangeUrl);
      const timeZone = await deps.readTimeZone();
      const privacyNoticeUrl = await deps.readPrivacyNoticeUrl();
      const image = logo && (await mailLogo(logo).catch(unavailable));
      const composed = composeAccountEmail(
        { ...issued, actionUrl, locale: issued.locale ?? deps.venueLocale, roles, customRoles },
        {
          sender,
          ...(image && { logo: image.size }),
          timeZone,
          ...(privacyNoticeUrl === null ? {} : { privacyNoticeUrl }),
        },
      );
      return {
        ...composed,
        ...(image && { attachments: [image.attachment] }),
        accountEmail: {
          ...(issued.purpose === "sign_in"
            ? { class: "password_reset", purpose: issued.purpose, dashboardOrigin: actionUrl }
            : {
                class: issued.purpose === "pin_recovery" ? "password_reset" : issued.purpose,
                ...(issued.purpose === "pin_recovery" ? { purpose: issued.purpose } : {}),
                ...(issued.purpose === "email_change"
                  ? { codeExpiresAt: issued.codeExpiresAt }
                  : {}),
              }),
          recipient: issued.email,
          displayName: accountLabel(sender, 200),
          greetingName: accountLabel(issued.displayName, 80),
          ...(roles && { roles: roles.flatMap(({ builtInKey }) => builtInKey ?? []) }),
          ...(issued.purpose === "password_reset" && {
            dashboardOrigin: deps.emailChangeUrl.replace(/\/$/, ""),
          }),
          locale: cloudEmailLocale(issued.locale ?? deps.venueLocale),
          timeZone,
          expiresAt: issued.purpose === "email_change" ? issued.expiresAt : issued.codeExpiresAt,
          code: issued.code,
        },
      };
    },
    async settle() {},
  };
}
