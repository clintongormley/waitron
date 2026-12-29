import { changePreparationTaxId } from "./tax-id-change.js";
import { countUnsent } from "./staff-notices.js";
import { and, desc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { readActiveConflicts } from "./conflict-evidence.js";
import { tableExists } from "@waitron/db";
import { hasCode, isAppError } from "@waitron/shared";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import type { FiscalBackendDeps, FiscalContribution } from "@waitron/fiscal";
import { VerifactuBackend } from "./backend.js";
import { runningIdentity } from "./software-identity.js";
import { aeatClientResolver, aeatEndpointFor, mtlsFetch } from "./aeat-transport.js";
import { certificateAlerts } from "./certificate-alerts.js";
import { latestInstall } from "./certificate-record.js";
import {
  clearCertificateRefusal,
  currentCertificateRefusedAt,
  markCertificateRefused,
} from "./certificate-refusal.js";
import { queueReminders, currentReminderInstall, wordReminder } from "./certificate-reminders.js";
import { readCertificateCard } from "./certificate-card.js";
import { installCertificate } from "./certificate-install.js";
import { validateCertificate } from "./certificate-validate.js";
import { makeCertificateDiagnosisChild } from "./certificate-diagnosis-child.js";
import { diagnoseCertificate } from "./certificate-diagnosis.js";
import { drain as runDrain, resetInFlightClaims } from "./drain.js";
import { createRuntimeReconciliation } from "./reconcile-runtime.js";
import { needsAttention } from "./submission-alerts.js";
import { readOutbox } from "./outbox.js";
import { keptDeclarations } from "./declaration/kept.js";
import { currentSif } from "./registro-sif.js";
import {
  inspectSetupAeatCert,
  parseAeatCert,
  sealAeatSecret,
  validateSetupAeatCert,
} from "./provisioning-secret.js";
import {
  validateLegalName,
  validateOperationDescription,
  validateVenueFiscalFields,
} from "./venue-fields.js";

export function makeVerifactuBackend({
  db,
  clock,
  environment,
}: FiscalBackendDeps): VerifactuBackend {
  return new VerifactuBackend({
    identity: runningIdentity(environment),
    clock,
    db,
    environment,
    deploymentEnvironment: environment,
  });
}

/** The fiscal module's slot contribution: the Veri*Factu sale-path backend. Both `environment`
 * (the QR validation host) and `deploymentEnvironment` (the `entorno` stamped on every registro)
 * take the host's deployment, so a preproduction box never files as production. */
export const FISCAL_SLOT: FiscalContribution = {
  id: "verifactu",
  changePreparationTaxId,
  activationReadiness: "accepted-test-submission",
  activationReadinessTarget: (secret) =>
    secret === undefined ? null : aeatEndpointFor("preproduction")(parseAeatCert(secret).certKind),
  hasNonproductionRecords: async (db) => {
    if (!(await tableExists(db, "verifactu_records"))) return false;
    const rows = await db
      .select({ id: verifactuRecords.id })
      .from(verifactuRecords)
      .where(or(isNull(verifactuRecords.entorno), ne(verifactuRecords.entorno, "production")))
      .limit(1);
    return rows.length > 0;
  },
  readinessSampleState: async (db, nodeId) => {
    if ((await readActiveConflicts(db, nodeId)).length) return "conflict";
    const pending = await db
      .select({ state: verifactuSubmissions.estado })
      .from(verifactuSubmissions)
      .where(inArray(verifactuSubmissions.estado, ["pendiente", "enviando"]))
      .limit(1);
    if (pending[0]?.state === "enviando") return "interrupted";
    return pending.length ? "pending" : "fresh";
  },
  readinessRejections: async (db, nodeId, scope) => {
    const refused =
      scope === "latest-record-only" ? null : await currentCertificateRefusedAt(db, nodeId);
    const latest = db
      .select({ id: verifactuRecords.id })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.nodeId, nodeId))
      .orderBy(desc(verifactuRecords.secuencia))
      .limit(1);
    const rejected = await db
      .select({
        code: verifactuSubmissions.codigoError,
        message: verifactuSubmissions.mensajeError,
      })
      .from(verifactuSubmissions)
      .where(
        and(
          or(
            eq(verifactuSubmissions.estado, "rechazado"),
            scope === undefined ? undefined : isNotNull(verifactuSubmissions.codigoError),
          ),
          scope === undefined ? undefined : eq(verifactuSubmissions.registroId, latest),
        ),
      )
      .orderBy(verifactuSubmissions.registroId);
    return refused === null
      ? rejected
      : [{ code: "fiscal.certificate_not_accepted", message: null }, ...rejected];
  },
  makeBackend: (deps) => makeVerifactuBackend(deps),
  refuseSettings: (environment) => {
    runningIdentity(environment);
  },
  // The runtime submission pass. The regime OWNS its transport: it builds a per-pass mTLS resolver
  // (one TLS pool per pass with due work, released in `finally`) and hands `runDrain` only the
  // vault-scoped `resolveClient`. `environment` doubles as `runDrain`'s `Entorno` guard and
  // `aeatEndpointFor`'s host selector — the same `"production" | "preproduction"` union — so no cast.
  drain: async (
    {
      db,
      ring,
      environment,
      skipRetryMs,
      log,
      observeTestReply,
      reportUnreadableReply,
      setupSample,
      signal,
    },
    now,
  ) => {
    const resolver = aeatClientResolver(
      {
        db,
        ring,
        endpointFor: aeatEndpointFor(environment),
        fetchFor: mtlsFetch,
        reportUnreadableReply,
        observeTestReply:
          environment === "preproduction" && setupSample ? observeTestReply : undefined,
      },
      log,
    );
    try {
      return await runDrain(
        { db, resolveClient: resolver.resolve, skipRetryMs, environment, setupSample, signal },
        now,
      );
    } finally {
      await resolver.closeAll();
    }
  },
  resetInFlight: ({ db }, now) => resetInFlightClaims(db, now),
  createReconciliation: createRuntimeReconciliation,
  // The provision-time secret: a Veri*Factu venue's AEAT signing certificate. Required only for a
  // PRODUCTION provision: a preproduction box records its chain locally and never submits.
  // `validate` writes nothing and runs BEFORE `provisionVenue` mints the unrepairable SIF/chain.
  provisioningSecret: {
    required: (environment) => environment === "production",
    validate: validateSetupAeatCert,
    inspect: inspectSetupAeatCert,
    seal: (deps, raw) => sealAeatSecret(deps, raw),
  },
  // The operator-typed fields that reach AEAT verbatim, refused where the operator types them — the
  // alternative is the chain-append guard refusing the venue's first sale at the till, which is the
  // worst place to learn a series code has a space.
  venueFields: {
    validateLegalName,
    validateOperationDescription,
    defaults: { operationDescription: "Venta en establecimiento" },
    validate: validateVenueFiscalFields,
  },
  certificate: {
    diagnose: async (deps, body, now) => {
      const { details, ...result } = await diagnoseCertificate(deps, body, now);
      return {
        ...result,
        ...(details === undefined ? {} : { details: { ...details } }),
        binding: { ...result.binding },
        saved: result.saved === null ? null : { ...result.saved },
      };
    },
    diagnoseInChild: makeCertificateDiagnosisChild(),
    // The spread gives the card's interface the index signature the seat's opaque JSON needs.
    read: async (deps, now) => ({ ...(await readCertificateCard(deps, now)) }),
    install: installCertificate,
    validate: validateCertificate,
    refusal: {
      installed: async (tx, nodeId) => (await latestInstall(tx, nodeId))?.fingerprint ?? null,
      mark: markCertificateRefused,
      clear: clearCertificateRefusal,
    },
    alerts: certificateAlerts,
    reminders: { queue: queueReminders, current: currentReminderInstall, word: wordReminder },
  },
  outbox: { read: readOutbox, countUnsent, needsAttention },
  declarations: keptDeclarations,
  installationStartedAt: async (tx, nodeId) => {
    try {
      return (await currentSif(tx, nodeId)).registradoEn;
    } catch (error) {
      if (isAppError(error) && hasCode(error, "sif.not_registered")) return null;
      throw error;
    }
  },
};
