import { enqueueMail, type Transaction } from "@waitron/db";
import type { FiscalCertificateReminder } from "@waitron/fiscal";
import type { OutputLanguage as Language } from "@waitron/shared";
import { certificateReminderEmail } from "@waitron/ui-core/email";
import {
  calendarDaysLeft,
  localDate,
  nextLocalMidnight,
  reminderPeriod,
  type CertificateStage,
} from "./certificate-dates.js";
import { venueTimeZone } from "./certificate-install.js";
import { latestInstall } from "./certificate-record.js";

const DAY_MS = 86_400_000;

export async function queueReminders(
  tx: Transaction,
  { nodeId }: { nodeId: string },
  personIds: readonly string[],
  now: Date,
): Promise<number> {
  const install = await latestInstall(tx, nodeId);
  if (install === null) return 0;
  const timeZone = await venueTimeZone(tx);
  const schedule = reminderPeriod(install.kind, now, install.validUntil, timeZone);
  if (schedule === null) return 0;

  const { stage, period, endsAt } = schedule;
  const params = { stage, validUntil: install.validUntil.toISOString(), timeZone };
  const notAfter = new Date(endsAt);
  let queued = 0;
  for (const personId of [...personIds].sort()) {
    const result = await enqueueMail(tx, {
      kind: "certificate_reminder",
      dedupeKey: `certificate:${install.id}:${period}:${personId}`,
      subjectId: install.id,
      personId,
      params,
      notAfter,
      now,
    });
    if (result.queued) queued++;
  }
  return queued;
}

export async function currentReminderInstall(
  tx: Transaction,
  nodeId: string,
): Promise<string | null> {
  return (await latestInstall(tx, nodeId))?.id ?? null;
}

export function wordReminder({
  params,
  language,
  now,
}: {
  params: Readonly<Record<string, unknown>>;
  language: Language;
  now: Date;
}): FiscalCertificateReminder {
  const {
    stage,
    validUntil: expiry,
    timeZone,
  } = params as {
    stage: CertificateStage;
    validUntil: string;
    timeZone: string;
  };
  const validUntil = new Date(expiry);
  const date = localDate(validUntil, timeZone);
  const days = calendarDaysLeft(now, validUntil, timeZone);
  const expired = stage === "expired";
  const deadline = expired
    ? now.getTime() + DAY_MS
    : Math.min(validUntil.getTime(), Date.parse(nextLocalMidnight(now, timeZone)));
  const facts: FiscalCertificateReminder["notice"]["facts"] = expired
    ? { stage: "expired", date }
    : { stage: "due", date, daysLeft: days };
  return {
    ...certificateReminderEmail(language, facts),
    notice: {
      language,
      timeZone,
      expiresAt: new Date(deadline).toISOString(),
      facts,
    },
  };
}
