import { credentialRevision } from "@waitron/credentials";
import { readTaxpayer, withTransaction, type Database, type Transaction } from "@waitron/db";
import { and, desc, gte, sql } from "drizzle-orm";
import type { CertKind } from "./aeat-transport.js";
import { calendarDaysLeft, certificateStage, type CertificateStage } from "./certificate-dates.js";
import { normaliseTaxId } from "./certificate-file.js";
import { venueTimeZone } from "./certificate-install.js";
import { latestInstall } from "./certificate-record.js";
import { certificateRefusedAt } from "./certificate-refusal.js";
import { verifactuSubmissions } from "./schema/index.js";

export interface CertificateCard {
  revision: string | null;
  timeZone: string;
  installed: null | {
    kind: CertKind;
    organisation: string | null;
    taxId: string | null;
    taxIdMatches: boolean | null;
    issuer: string | null;
    validFrom: string;
    validUntil: string;
    daysLeft: number;
    stage: CertificateStage | null;
    /** Present only while `validFrom` is still to come. */
    notYetValid?: true;
    installedAt: string;
    source: "setup" | "dashboard";
    installedByName: string | null;
    lastAcceptedAt: string | null;
    /** When AEAT accepted this certificate; absent when it was given at first setup. */
    checkedAt?: string;
    /** Present only while AEAT's refusal names this install's certificate. */
    notAcceptedAt?: string;
  };
}

export interface CertificateCardDeps {
  db: Database;
  nodeId: string;
  authorize: ((tx: Transaction) => Promise<void>) | null;
  nameOf(tx: Transaction, personId: string): Promise<string | null>;
}

// Every node's envíos count: the vault holds one certificate for the venue and the drain files
// every node's records with it.
export function lastAcceptedQuery(tx: Transaction, since: Date) {
  return tx
    .select({ confirmadoEn: verifactuSubmissions.confirmadoEn })
    .from(verifactuSubmissions)
    .where(
      and(
        // The unary `+` keeps the planner off `verifactu_submissions_drenaje_idx`: through it the query reads every
        // accepted envío and sorts those confirmed at or after `since`, where a newest-first walk of
        // `verifactu_submissions_confirmado_idx` stops at the first accepted one.
        sql`+${verifactuSubmissions.estado} in (${"aceptado"}, ${"aceptado_con_errores"})`,
        gte(verifactuSubmissions.confirmadoEn, since),
      ),
    )
    .orderBy(desc(verifactuSubmissions.confirmadoEn))
    .limit(1);
}

async function lastAcceptedSince(tx: Transaction, since: Date): Promise<Date | null> {
  const [row] = await lastAcceptedQuery(tx, since);
  return row?.confirmadoEn ?? null;
}

/** The facts the certificate card shows, read from the install row and the vault's revision; the
 * vault entry itself is never decrypted. */
export async function readCertificateCard(
  deps: CertificateCardDeps,
  now: Date,
): Promise<CertificateCard> {
  const read = async (tx: Transaction): Promise<CertificateCard> => {
    await deps.authorize?.(tx);
    const revision = await credentialRevision(tx, { purpose: "fiscal.aeat" });
    const timeZone = await venueTimeZone(tx);
    const row = await latestInstall(tx, deps.nodeId);
    if (row === null) return { revision, timeZone, installed: null };

    const taxpayer = await readTaxpayer(tx);
    if (taxpayer === null) {
      throw new Error("taxpayer is empty: there is no taxpayer to match the certificate against");
    }
    const installedByName = row.personId === null ? null : await deps.nameOf(tx, row.personId);
    const lastAccepted = await lastAcceptedSince(tx, row.installedAt);
    const notAcceptedAt = await certificateRefusedAt(tx, row.fingerprint);
    return {
      revision,
      timeZone,
      installed: {
        kind: row.kind,
        organisation: row.organisation,
        taxId: row.taxId,
        taxIdMatches: row.taxId === null ? null : row.taxId === normaliseTaxId(taxpayer.taxId),
        issuer: row.issuer,
        validFrom: row.validFrom.toISOString(),
        validUntil: row.validUntil.toISOString(),
        daysLeft: calendarDaysLeft(now, row.validUntil, timeZone),
        stage: certificateStage(row.kind, now, row.validUntil, timeZone),
        ...(row.validFrom > now ? { notYetValid: true } : {}),
        installedAt: row.installedAt.toISOString(),
        source: row.source,
        installedByName,
        lastAcceptedAt: lastAccepted?.toISOString() ?? null,
        ...(row.checkedAt === null ? {} : { checkedAt: row.checkedAt.toISOString() }),
        ...(notAcceptedAt === null ? {} : { notAcceptedAt: notAcceptedAt.toISOString() }),
      },
    };
  };
  return deps.authorize ? withTransaction(deps.db, read) : deps.db.withReadTransaction(read);
}
