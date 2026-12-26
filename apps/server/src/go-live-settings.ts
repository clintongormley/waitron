import { randomUUID } from "node:crypto";
import { CARD_PROVIDERS, STAYING_PAYMENT_PROVIDER } from "@waitron/composition";
import { nowIso } from "@waitron/db";
import type { BoxTransferContext } from "@waitron/module";
import { PAYMENTS_SETTINGS } from "@waitron/payments";
import { MAIL_SETTINGS, type GoLiveDocument } from "@waitron/provisioning";
import {
  BACKUP_SETTINGS,
  type BackupDocument,
  type StoredArchive,
} from "./backup-settings-document.js";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { MODULES_SETTINGS } from "./modules.js";

type Payments = ReturnType<typeof PAYMENTS_SETTINGS.defaults>;

/** A provider the document does not name is on, so each that is off is written out. */
function livePayments(doc: object, { sameTaxpayer }: BoxTransferContext): Payments {
  const payments = doc as Payments;
  const off = sameTaxpayer
    ? [STAYING_PAYMENT_PROVIDER]
    : [...Object.keys(payments.providers), ...CARD_PROVIDERS.map(({ providerId }) => providerId)];
  return {
    ...payments,
    providers: { ...payments.providers, ...Object.fromEntries(off.map((id) => [id, false])) },
  };
}

function liveArchive(practice: StoredArchive | null): StoredArchive | null {
  if (practice === null || practice.destinations.length === 0) return null;
  const archive = { ...practice, revision: randomUUID(), writtenAt: nowIso() };
  delete archive.cloud;
  delete archive.restoredAt;
  return archive;
}

function liveBackup(doc: object): BackupDocument | undefined {
  const { archive: practice, stream } = doc as BackupDocument;
  const archive = liveArchive(practice);
  return archive === null && stream === null ? undefined : { archive, stream };
}

/** The settings going live copies inside one box beyond what a file carries. The venue's own fields
 * come apart from these, so that Cloud's never can. */
export const GO_LIVE_DOCUMENTS: readonly GoLiveDocument[] = [
  { definition: PAYMENTS_SETTINGS, fields: ["providers"], change: livePayments },
  { definition: MODULES_SETTINGS, fields: true },
  { definition: MAIL_SETTINGS, fields: true },
  { definition: DAILY_REPORT_MAIL_SETTINGS, fields: true },
  { definition: BACKUP_SETTINGS, fields: true, change: liveBackup },
];
