import { mailTime } from "./mail-time.js";
import { mailLanguage, mailWords } from "./i18n/mail-words.js";
import { EMAIL_CHANGED_WORDS } from "./i18n/email-changed-email.js";
import { SECURITY_CHANGE_EMAIL_WORDS } from "./i18n/security-change-email.js";
import { ROLE_MEMBERSHIP_EMAIL_WORDS } from "./i18n/role-membership-email.js";

type Edit = { locale: string; editorName: string; at: string };

export function emailChanged(words: Edit & { venue: string }, timeZone: string) {
  const copy = mailWords(EMAIL_CHANGED_WORDS, mailLanguage(words.locale));
  const when = mailTime(words.at, words.locale, timeZone);
  return { subject: copy.subject, text: copy.text(words.editorName, words.venue, when) };
}

export function roleMembershipEmail(
  words: Edit & { change: "added" | "removed" },
  role: string,
  timeZone: string,
) {
  const copy = mailWords(ROLE_MEMBERSHIP_EMAIL_WORDS, mailLanguage(words.locale))[words.change];
  const when = mailTime(words.at, words.locale, timeZone);
  return { subject: copy.subject(role), text: copy.text(words.editorName, role, when) };
}

export type SecurityChange =
  | { change: keyof typeof SECURITY_CHANGE_EMAIL_WORDS.en.changes }
  | { change: "pin_changed_by_manager"; editorName: string };

export function securityChangeEmail(
  locale: string,
  venue: string,
  at: string,
  timeZone: string,
  facts: SecurityChange,
) {
  const language = mailLanguage(locale);
  const copy = mailWords(SECURITY_CHANGE_EMAIL_WORDS, language);
  if (facts.change === "pin_changed_by_manager") {
    const when = mailTime(at, language === "en" ? "en-GB" : locale, timeZone);
    return {
      subject: copy.managerPin.subject,
      text: copy.managerPin.text(facts.editorName, venue, when),
    };
  }
  const when = mailTime(at, locale, timeZone);
  return { subject: copy.subject, text: copy.text(venue, copy.changes[facts.change], when) };
}
