import { mailTime } from "./mail-time.js";
import { noticeEmail, readNoticeLogo } from "./text-email.js";
import type { MailLogo } from "./mail-brand.js";
import { mailPreference } from "./manager-email-recipients.js";
import { mailLanguage, mailWords } from "./i18n/mail-words.js";
import { shownRoleName } from "@waitron/shared";
import { cloudEmailLocale, cloudNoticeLabel } from "./cloud-email.js";
import type { MailKindOwner } from "./mail-sender.js";
import { persons, readVenue } from "@waitron/db";
import { eq } from "drizzle-orm";
import { readCustomRoleNames, type BuiltInRoleKey } from "@waitron/identity";
import { ROLE_MEMBERSHIP_EMAIL_WORDS } from "./i18n/role-membership-email.js";

interface RoleMembershipWords {
  locale: string;
  logo: MailLogo | null;
  venue: string;
  change: "added" | "removed";
  builtInKey: BuiltInRoleKey | null;
  customRoles: Awaited<ReturnType<typeof readCustomRoleNames>>;
  roleName: string | null;
  editorName: string;
  at: string;
}

export function roleMembershipMail(deps: {
  venueLocale: string;
  readTimeZone(): Promise<string>;
}): MailKindOwner<RoleMembershipWords> {
  return {
    kind: "role_membership_changed",
    deliveryRule: "notice",
    retryDelaysMs: [60000, 120000, 240000, 600000],
    longestWaitMs: 600000,
    async claim(tx, mail) {
      const [person] = await tx
        .select({ email: persons.email, locale: persons.locale })
        .from(persons)
        .where(eq(persons.id, mail.personId!));
      if (person?.email == null) return null;
      return {
        recipient: person.email,
        prepared: {
          locale: person.locale ?? deps.venueLocale,
          logo: await readNoticeLogo(tx),
          venue: (await readVenue(tx)).name,
          change: mail.params.change as RoleMembershipWords["change"],
          builtInKey: mail.params.builtInKey as BuiltInRoleKey | null,
          customRoles: mail.params.builtInKey === null ? [] : await readCustomRoleNames(tx),
          roleName: mail.params.roleName as string | null,
          editorName: mail.params.editorName as string,
          at: mail.params.at as string,
        },
      };
    },
    async compose(words, mail) {
      const timeZone = await deps.readTimeZone();
      const copy = mailWords(ROLE_MEMBERSHIP_EMAIL_WORDS, mailLanguage(words.locale));
      const role = shownRoleName(
        { builtInKey: words.builtInKey, name: words.roleName },
        words.customRoles,
        words.locale,
      ).label;
      const when = mailTime(words.at, words.locale, timeZone);
      return {
        ...(await noticeEmail(
          words.venue,
          words.locale,
          {
            subject: copy[words.change].subject(role),
            text: copy[words.change].text(words.editorName, role, when),
          },
          words.logo,
        )),
        staffNotice: {
          class: "role_membership_changed",
          displayName: words.venue,
          locale: cloudEmailLocale(mailPreference(deps.venueLocale, words.locale).language),
          timeZone,
          expiresAt: mail.notAfter,
          facts: {
            change: words.change,
            editorName: cloudNoticeLabel(words.editorName),
            at: words.at,
            ...(words.builtInKey === null
              ? { roleName: cloudNoticeLabel(role) }
              : { builtInKey: words.builtInKey }),
          },
        },
      };
    },
    async settle() {},
  };
}
