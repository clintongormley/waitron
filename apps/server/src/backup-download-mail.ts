import { enqueueMail, MAIL_LIFETIME_MS, readVenue, type Transaction } from "@waitron/db";
import { timeZoneOffsetMinutes } from "@waitron/shared";
import { BACKUP_DOWNLOADED_EMAIL_CODE } from "./box-alert-email.js";
import { readStaffEmailRecipients } from "./manager-email-recipients.js";

/** `editorId` is who saved the file; their name is read when the mail is claimed. */
export async function queueBackupDownloadedMail(
  tx: Transaction,
  input: { editorId: string; activityId: string; now: Date },
): Promise<void> {
  const { editorId, activityId, now } = input;
  const wording = JSON.stringify({
    editorId,
    downloadedAt: now.toISOString(),
    downloadedAtOffset: timeZoneOffsetMinutes((await readVenue(tx)).timeZone, now),
  });
  // Only the person ids are kept: each mail's language is resolved when it is sent.
  for (const { personId } of await readStaffEmailRecipients(tx, "en", "node.manage"))
    await enqueueMail(tx, {
      kind: "box_alert",
      dedupeKey: `backup-download:${activityId}:${personId}`,
      subjectId: null,
      personId,
      params: { code: BACKUP_DOWNLOADED_EMAIL_CODE, wording },
      now,
      notAfter: new Date(now.getTime() + MAIL_LIFETIME_MS.box_alert),
    });
}
