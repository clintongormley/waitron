import { and, eq, gt, inArray, isNull, max } from "drizzle-orm";
import { MAIL_LIFETIME_MS, outgoingMail, type OutgoingMail } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import type { JobView } from "./job-runner.js";

const EMAIL_WAITING_AFTER_MS = 3_600_000;

/** While such an email is retried, the fault is its own, not the sending's. */
const ONE_EMAIL_FAILURES: readonly (string | null)[] = [
  "mail.address_refused",
  "mail.compose_failed",
  "mail.claim_failed",
];

/** When the email should first have gone. */
function firstDue(mail: OutgoingMail): string {
  // A reminder is queued with its booking, however far ahead, and its retries end within the hour.
  if (mail.attempts === 0 || mail.kind === "booking_reminder") return mail.nextAttemptAt;
  if (mail.kind !== "attendance_question") return mail.queuedAt;
  // Reopening a question plans its email anew, and moves the last time with it.
  return new Date(Date.parse(mail.notAfter) - MAIL_LIFETIME_MS.attendance_question).toISOString();
}

export function emailsWaitingAlertSource(
  views: () => Readonly<Record<string, JobView>>,
  clock: () => Date,
): AlertSource {
  let caughtUp = false;
  return {
    area: "box",
    permission: "person.manage",
    async read({ tx, now }): Promise<readonly OngoingAlert[]> {
      const job = views()["mail.send"];
      if (job === undefined || job.state === "not_applicable" || job.state === "stopped") return [];
      // Emails that fell due while the box was off get one chance to go first.
      caughtUp ||=
        job.state === "waiting" &&
        job.lastTurnAt !== null &&
        (job.nextDueAt === null || job.nextDueAt > clock().toISOString());
      if (!caughtUp) return [];
      const hourAgo = new Date(now.getTime() - EMAIL_WAITING_AFTER_MS).toISOString();
      const unsent = await tx
        .select()
        .from(outgoingMail)
        .where(
          and(
            inArray(outgoingMail.status, ["pending", "sending", "rejected"]),
            isNull(outgoingMail.finishedAt),
            gt(outgoingMail.notAfter, now.toISOString()),
          ),
        );
      const late = unsent.flatMap((mail) => {
        // The sender tries a due email at once, so one left this long has no way to go.
        const blocked = mail.status !== "sending" && mail.nextAttemptAt < hourAgo;
        if (!blocked && ONE_EMAIL_FAILURES.includes(mail.failureCode)) return [];
        const since = firstDue(mail);
        return since < hourAgo ? [{ since, blocked }] : [];
      });
      let lastSent = "";
      if (late.some(({ blocked }) => !blocked)) {
        const [sent] = await tx
          .select({ at: max(outgoingMail.finishedAt) })
          .from(outgoingMail)
          .where(eq(outgoingMail.status, "sent"));
        lastSent = sent?.at ?? "";
      }
      const [since] = late
        .filter((mail) => mail.blocked || mail.since > lastSent)
        .map((mail) => mail.since)
        .sort();
      if (since === undefined) return [];
      return [
        {
          key: "email.not_sending",
          code: "email.not_sending",
          params: {},
          severity: "warning",
          since,
          screen: "email",
        },
      ];
    },
  };
}
