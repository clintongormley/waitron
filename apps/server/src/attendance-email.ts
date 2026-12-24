import { formatAbsoluteDate } from "@waitron/shared";
import { catalanTemplate } from "./i18n/catalan-mail.js";
import { noticeEmail, readNoticeLogo } from "./text-email.js";
import type { MailLogo } from "./mail-brand.js";
import { mailPreference } from "./manager-email-recipients.js";
import { fillTemplate } from "./fill-template.js";
import { mailWords, type RegionalMailLocale } from "./i18n/mail-words.js";
import { eq } from "drizzle-orm";
import { MAIL_LIFETIME_MS, readMail, readVenue, type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import {
  attendanceDays,
  attendanceQuestions,
  readAttendanceInbox,
  readObsoleteRotaQuestions,
  reconcileAttendanceResponses,
  retireObsoleteRotaQuestions,
} from "@waitron/workforce";
import { reconcileAttendanceDay } from "./attendance-discovery.js";
import { ATTENDANCE_EMAIL_WORDS } from "./i18n/attendance-email.js";
import { cloudEmailLocale } from "./cloud-email.js";
import type { RetryCache } from "./paid-mail-retry.js";
import type { MailKindOwner, MailMessage } from "./mail-sender.js";

export interface AttendanceReminder {
  locale: "en" | "es";
  regionalLocale?: RegionalMailLocale;
  businessDay: string;
  venueName: string;
  missingKinds: readonly ("in" | "out")[];
}
export function attendanceReminderMessage(
  { locale, regionalLocale, businessDay, venueName, missingKinds }: AttendanceReminder,
  cloud?: { timeZone: string; expiresAt: string },
): MailMessage {
  const copy = mailWords(ATTENDANCE_EMAIL_WORDS, regionalLocale ?? locale);
  const missing = missingKinds.length === 2 ? "both" : missingKinds[0] === "in" ? "in" : "out";
  const words = { in: copy.missingIn, out: copy.missingOut, both: copy.missingBoth };
  const values = {
    businessDay: formatAbsoluteDate(businessDay, regionalLocale ?? locale),
    venueName,
    missing: words[missing],
  };
  return {
    subject: fillTemplate(copy.subject, values),
    text: fillTemplate(regionalLocale ? catalanTemplate(copy.text, values) : copy.text, values),
    ...(cloud && {
      staffNotice: {
        class: "attendance_question",
        displayName: venueName,
        locale: cloudEmailLocale(locale),
        ...cloud,
        facts: { businessDay, missing },
      },
    }),
  };
}
export const ATTENDANCE_RETRY_MS = 15 * 60_000;
type Prepared = AttendanceReminder & { logo: MailLogo | null; timeZone: string };

export function attendanceReminderMail(deps: {
  nodeId: string;
  venueLanguage: string;
}): MailKindOwner<Prepared> & {
  readRetry(
    tx: Transaction,
    mail: { personId: string | null; subjectId: string | null },
    now?: Date,
    cache?: RetryCache,
  ): Promise<{ recipient: string; prepared: Prepared } | null>;
} {
  async function readQuestion(tx: Transaction, id: string | null) {
    if (id === null) return undefined;
    return (
      await tx
        .select({ question: attendanceQuestions, day: attendanceDays, person: persons })
        .from(attendanceQuestions)
        .innerJoin(attendanceDays, eq(attendanceDays.id, attendanceQuestions.attendanceDayId))
        .innerJoin(persons, eq(persons.id, attendanceQuestions.personId))
        .where(eq(attendanceQuestions.id, id))
    )[0];
  }
  const eligible = ({ question, person }: NonNullable<Awaited<ReturnType<typeof readQuestion>>>) =>
    question.active &&
    question.kind === "missing-times" &&
    question.resolvedByEntryId === null &&
    question.canonicalQuestionId === null &&
    person.status === "active" &&
    !!person.email?.trim();
  async function prepare(
    tx: Transaction,
    current: NonNullable<Awaited<ReturnType<typeof readQuestion>>>,
    missingKinds: AttendanceReminder["missingKinds"],
  ): Promise<{ recipient: string; prepared: Prepared }> {
    const venue = await readVenue(tx);
    const { language, regionalLocale } = mailPreference(deps.venueLanguage, current.person.locale);
    return {
      recipient: current.person.email!.trim(),
      prepared: {
        locale: language,
        regionalLocale,
        businessDay: current.day.businessDay,
        logo: await readNoticeLogo(tx),
        venueName: venue.name,
        timeZone: venue.timeZone,
        missingKinds,
      },
    };
  }
  return {
    kind: "attendance_question",
    deliveryRule: "notice",
    retryDelaysMs: Array.from(
      { length: MAIL_LIFETIME_MS.attendance_question / ATTENDANCE_RETRY_MS },
      () => ATTENDANCE_RETRY_MS,
    ),
    longestWaitMs: ATTENDANCE_RETRY_MS,
    async readRetry(tx, mail, _now, cache) {
      const current = await readQuestion(tx, mail.subjectId);
      if (!current || !eligible(current) || mail.personId !== current.person.id) return null;
      if (current.day.dirtyRevision > current.day.evaluatedRevision) return null;
      const obsolete = await readObsoleteRotaQuestions(tx, current.day);
      if (obsolete.some(({ id }) => id === mail.subjectId)) return null;
      const inbox =
        cache?.inboxes.get(current.person.id) ?? (await readAttendanceInbox(tx, current.person.id));
      cache?.inboxes.set(current.person.id, inbox);
      const prompt = inbox.prompts.find(({ questionId }) => questionId === mail.subjectId);
      return prompt
        ? prepare(
            tx,
            current,
            prompt.missingKinds.filter((kind) => kind === "in" || kind === "out"),
          )
        : null;
    },
    async claim(tx, mail, now) {
      const candidate = await readQuestion(tx, mail.subjectId);
      if (!candidate) return null;
      const later = { later: new Date(now.getTime() + ATTENDANCE_RETRY_MS) };
      if (!eligible(candidate)) return later;
      await reconcileAttendanceResponses(tx, candidate.person.id);
      const day = {
        businessDay: candidate.day.businessDay,
        startAt: candidate.day.startAt,
        endAt: candidate.day.endAt,
      };
      await retireObsoleteRotaQuestions(tx, day);
      const latest = await reconcileAttendanceDay(
        tx,
        { nodeId: deps.nodeId, personId: candidate.person.id, day },
        now,
      );
      if ((await readMail(tx, mail.dedupeKey))?.status === "cancelled") return null;
      const current = await readQuestion(tx, mail.subjectId);
      if (!current || !eligible(current) || !latest.questionIds.includes(current.question.id))
        return later;
      return prepare(
        tx,
        current,
        current.question.openEntryId === null ? current.question.missingKinds : ["out"],
      );
    },
    async compose(prepared, mail) {
      const message = attendanceReminderMessage(prepared, {
        timeZone: prepared.timeZone,
        expiresAt: mail.notAfter,
      });
      return {
        ...message,
        ...(await noticeEmail(
          prepared.venueName,
          prepared.regionalLocale ?? prepared.locale,
          message,
          prepared.logo,
        )),
      };
    },
    async settle() {},
  };
}
