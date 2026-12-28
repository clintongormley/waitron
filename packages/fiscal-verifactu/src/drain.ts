import { sql, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { readDeploymentEnvironment, withTransaction } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { recordIncident } from "@waitron/core";
import type { IncidentSeverity } from "@waitron/core";
import { emptyDrainResult, type DrainResult } from "@waitron/fiscal";
import { AppError, isAppError, jobOrigin } from "@waitron/shared";
import type { ErrorParams, SaleId } from "@waitron/shared";
import type { FiscalDutyDeps } from "@waitron/fiscal";
import { MAX_REGISTROS_POR_ENVIO, resolveEstadoEfectivo } from "@waitron/verifactu";
import type {
  Cabecera,
  EnvioRegistro,
  EstadoEfectivo,
  IDFactura,
  RespuestaConsulta,
  RespuestaLinea,
  VerifactuClient,
  RegistroAlta,
} from "@waitron/verifactu";
import { reportSampleFault, type DrainClient } from "./aeat-transport.js";
import {
  certificateNotAccepted,
  clearCertificateRefusal,
  markCertificateRefused,
} from "./certificate-refusal.js";
import { recordConflictEvidence, type ConflictComparison } from "./conflict-evidence.js";
import type { FacturaParams, LineaParams, Operacion } from "./errors.js";
import {
  openAcceptedWithErrorsCase,
  openFilingCase,
  recordsBefore,
  type FilingCase,
  type FilingCaseCause,
} from "./filing-cases.js";
import { keepAnswerBeforeClearing } from "./history.js";
import { AGENCY_FAULT_CODES } from "./put-right.js";
import { altasOfIdentity, currentAltaRefused, identityOf } from "./refused-current-alta.js";
import { decodeRegistroRow, fromRegistroRow, toAeatDate } from "./registro-row.js";
import type { Entorno, RegistroRow } from "./registro-row.js";
import { letsLaterRecordsGo, waitsAfterAgencyFault } from "./sent-again.js";

/**
 * The fake AEAT's own default (`FakeAeatOptions.tiempoEsperaInicial`, `@waitron/verifactu`): the
 * wait `t` assumed until AEAT has supplied a non-zero one.
 */
export const TIEMPO_ESPERA_INICIAL_SEG = 60;

/**
 * How long a row may sit `enviando` before a later pass treats it as abandoned. The claim commits
 * before the network call, so a crash leaves a real `enviando` row behind. Five minutes is well
 * above one AEAT round trip and well inside art. 16.4's hourly duty. A crashed run's claims are
 * requeued by `resetInFlightClaims` before the next drain of a restarted filing node
 * (`resetBeforeFirstDrain`, `apps/server/src/restart-reset.ts`).
 */
export const RECUPERACION_ENVIANDO_MS = 5 * 60_000;

/**
 * How long after a SKIPPED pass `drain` reports work is due again. Reporting `now` would pin a
 * host sleeping on `nextDueAt` at its minimum tick for as long as a certificate is missing; five
 * minutes still gives twelve retries inside art. 16.4's hour.
 *
 * The server supplies timings.skipRetryMs from @waitron/payments; changing this constant
 * does not change that host default.
 */
export const DEFAULT_SKIP_RETRY_MS = 5 * 60 * 1000;
const MAX_CONSULTA_PAGES = 10;
const deferredBatch = new Error("Wait for a full sending batch");

/** How many records immediately before a never-sent record on its chain, set-aside records
 * skipped (`recordsBefore`), must all be refused with one code for `haltOpenChainClaims` to hold it. A record still awaiting its answer among
 * them breaks the run. The chain's first held record is sent hourly when `claimProbes` finds it
 * due, and the hold is lifted once that send breaks the run (`releaseSettledBrakeHolds`). */
export const SAME_CODE_REFUSAL_LIMIT = 3;
/** AEAT's future-date refusal: a run of it starts no claim hold, so correctly dated sales never
 * wait behind a refused future-dated one (owner, 2026-11-10; A1420 D11). */
export const FUTURE_DATE_REFUSAL = 1112;

/** The first retry's wait, and the per-attempt doubling unit `backoffMs` scales from. */
export const BACKOFF_BASE_MS = 60_000;
/** The retry ceiling: a batch that keeps failing retries hourly, as art. 16.4 requires. */
export const BACKOFF_MAX_MS = 3_600_000;

/** How long a brake-held chain's first held record waits before it is sent again
 * (`claimProbes`), counted from the later of when it was held or last probed and when the record
 * before it was sent. */
export const BRAKE_PROBE_INTERVAL_MS = BACKOFF_MAX_MS;

/**
 * Exponential backoff for the `intentos`-th attempt. `intentos` is 1-indexed — `claimBatch`
 * returns it already incremented — so the first failure waits `BACKOFF_BASE_MS`.
 */
export function backoffMs(intentos: number): number {
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, intentos - 1));
}

/** Every stored retry time is at most `BACKOFF_MAX_MS` after the clock that wrote it, so one
 * further ahead was written before the clock stepped back, and is due. */
function retryDue(column: SQL, now: Date): SQL {
  const latest = new Date(now.getTime() + BACKOFF_MAX_MS).toISOString();
  return sql`(${column} <= ${now.toISOString()} or ${column} > ${latest})`;
}

/** A claim stamped `RECUPERACION_ENVIANDO_MS` before now is abandoned; so is one stamped further
 * ahead than that, before the clock stepped back. */
function claimStale(column: SQL, now: Date): SQL {
  const cutoff = new Date(now.getTime() - RECUPERACION_ENVIANDO_MS).toISOString();
  const latest = new Date(now.getTime() + RECUPERACION_ENVIANDO_MS).toISOString();
  return sql`(${column} < ${cutoff} or ${column} > ${latest})`;
}

export interface DrainDeps {
  setupSample?: FiscalDutyDeps["setupSample"];
  db: Database;
  /**
   * The venue's AEAT transport. A FUNCTION, not a fixed client, so the certificate is decrypted
   * only when this pass actually has something to send.
   */
  resolveClient: () => Promise<DrainClient>;
  /** How long after a skipped pass to report work due again. Required, so a caller that forgets
   * is a compile error rather than a silent cadence. */
  skipRetryMs: number;
  /**
   * Which deployment THIS host is draining for, compared per claimed row against the row's own
   * `entorno`. `claimBatch` refuses a row that disagrees or carries none: submitting a
   * pre-production record to the real AEAT is unrecoverable.
   */
  environment: Entorno;
  /**
   * The batch cap — the most registros claimed, submitted, and counted as a full envío per chunk.
   * Defaults to `MAX_REGISTROS_POR_ENVIO`, the XSD's 1000-row limit; production never sets it.
   * A test seam, so a suite can exercise the over-the-cap split without seeding 1000+ rows.
   */
  maxRegistrosPorEnvio?: number;
  /** Once aborted, the pass claims no further batch. */
  signal?: AbortSignal;
}

/** A due `verifactu_submissions` row joined to enough of its registro to rebuild and order it. `probe` marks a
 * brake-held record `claimProbes` sent while it stays `detenido`, with the code of the run that
 * holds it. */
type DueRow = RegistroRow & {
  technical_incidence: number;
  intentos: number;
  probe?: { runCode: string };
};

/**
 * Is there anything to send, read before the drain opens its own transaction? Lone stale claims
 * count, so `drainDue` can recover them even with no pending row, and so does a brake hold
 * `drainDue` would release.
 *
 * - A due retry is `retryDue`, INCLUSIVE at `now`. A due successor can still wait for an earlier
 *   record's retry or in-flight answer.
 * - A stale claim is `claimStale`, the test `recoverStaleClaims` applies, so a row this reports
 *   stale is a row that pass will recover.
 *
 * Timestamps are compared as TEXT, as everywhere in this file: the `ts` column writes
 * `Date.prototype.toISOString`, fixed-width UTC, so lexical order is chronological order.
 */
async function workIsDue(db: Database, now: Date, environment: Entorno): Promise<boolean> {
  const rows = await db.execute<{ due: number }>(sql`
    select (exists (
      select 1 from verifactu_submissions
      where (estado = 'pendiente' and ${retryDue(sql`proximo_intento_en`, now)})
         or (estado = 'enviando' and ${claimStale(sql`enviado_en`, now)})
    ) or exists (${dueProbes(now, environment)}) or exists (${releasableHeads()})) as due
  `);
  return rows.rows[0]!.due === 1;
}

export async function drain(deps: DrainDeps, now: Date): Promise<DrainResult> {
  const result = emptyDrainResult();
  // Out of range, the cap fails silently in SQL: `0` claims nothing, leaving work `pendiente`
  // forever, and a negative `limit` means no limit on this engine, building an envío over the
  // XSD's cap. A plain Error: this is caller misconfiguration, not a fiscal-domain outcome.
  if (deps.maxRegistrosPorEnvio !== undefined) {
    const cap = deps.maxRegistrosPorEnvio;
    if (!Number.isInteger(cap) || cap < 1 || cap > MAX_REGISTROS_POR_ENVIO) {
      throw new Error(
        `maxRegistrosPorEnvio must be an integer in 1..${MAX_REGISTROS_POR_ENVIO}, got ${cap}`,
      );
    }
  }
  const maxPorEnvio = deps.maxRegistrosPorEnvio ?? MAX_REGISTROS_POR_ENVIO;
  const sample = deps.environment === "preproduction" ? deps.setupSample : undefined;
  if (sample) {
    await deps.db.execute(sql`
      update verifactu_submissions set proximo_intento_en = ${now.toISOString()}
      where estado = 'pendiente'
    `);
  }
  if (await workIsDue(deps.db, now, deps.environment)) {
    // Counted before `resolveClient`: a pass skipped for a missing certificate still had due work,
    // and the host's awaiting-certificate flag must tell that apart from a pass with none.
    result.passesWithWork += 1;
    try {
      await flushTechnicalFailure(deps.db, deps.environment);
      const client = await deps.resolveClient();
      await drainDue(
        deps.db,
        client,
        deps.environment,
        now,
        result,
        maxPorEnvio,
        deps.skipRetryMs,
        deps.signal,
        sample,
      );
      bumpNextDue(result, await nextProbeAt(deps.db, now, deps.environment));
    } catch (error) {
      rememberTechnicalFailure(deps.db, deps.environment, now, []);
      try {
        await flushTechnicalFailure(deps.db, deps.environment);
      } catch {
        // Retain bounded process-local evidence until the database accepts it.
      }
      // Contained: reported in `skipped` rather than thrown, so the host still schedules a retry.
      result.skipped.push({ errorCode: codeOf(error) });
    }
  } else {
    bumpNextDue(result, await nextClaimOpportunity(deps.db, now, deps.environment));
  }
  // A pass that failed before `drainDue` scheduled anything must still report a future instant,
  // or a long-running host stops polling while a `pendiente` row sits past its art. 16.4 hour.
  // Folded as a MINIMUM: `drainDue` may have folded an earlier instant (a backoff) before it
  // threw, and the retry instant must not delay it.
  if (result.skipped.length > 0) {
    bumpNextDue(result, new Date(now.getTime() + deps.skipRetryMs));
  }
  return result;
}

/**
 * Each chunk is claimed in its own short transaction (T1) that commits before the network call,
 * so the venue file's single writer slot is not held across an AEAT round trip. `client.submit`
 * and Route B's `client.consultar` lookups run outside any transaction; the response is persisted
 * in a second short transaction (T2), or, if `client.submit` or T2 throws, the batch is backed off
 * in one instead.
 *
 * Outside the isolated setup sample, send when `TiempoEsperaEnvio` has elapsed since the last envío OR a full
 * envío has accumulated, whichever comes first.
 *
 *   - Gate (`verifactu_sending_state.proximo_envio_en`) not yet elapsed AND fewer than `maxPorEnvio` rows due:
 *     nothing is sent; the backlog is deferred to the gate.
 *   - Otherwise the pass sends its first chunk, and keeps sending full chunks back to back while at
 *     least `maxPorEnvio` rows remain due. A sub-cap tail left after a chunk has gone is neither a
 *     full envío nor past the wait, so it is deferred to a later pass gated on `t`.
 *   - An envío carries one taxpayer name (see `claimBatch`). Before the wait has passed, and after
 *     a chunk has gone, a chunk a name change would cut short is not sent; the pass ends there.
 *   - Once `signal` is aborted no further chunk is claimed; a chunk already claimed is still sent.
 */
async function drainDue(
  db: Database,
  client: DrainClient,
  environment: Entorno,
  now: Date,
  result: DrainResult,
  maxPorEnvio: number,
  skipRetryMs: number,
  signal: AbortSignal | undefined,
  sample: DrainDeps["setupSample"],
): Promise<void> {
  // Commits before anything else in this pass reads `verifactu_submissions`, so a recovered row is an ordinary
  // `pendiente` row to the later transactions.
  await countOnCommit(db, result, async (tx, counts) => {
    await recoverStaleClaims(tx, now, environment);
    await releaseSettledBrakeHolds(tx, now, counts);
  });

  const { flujo, dueCount0 } = await withTransaction(db, async (tx) => ({
    flujo: await readGate(tx, now),
    dueCount0: await countDue(tx, now, environment),
  }));
  if (dueCount0 === 0) return;

  const gateOpen =
    sample !== undefined ||
    flujo.proximoEnvioEn === null ||
    flujo.proximoEnvioEn.getTime() <= now.getTime();
  if (!gateOpen && dueCount0 < maxPorEnvio) {
    bumpNextDue(result, flujo.proximoEnvioEn);
    return;
  }

  let t = flujo.tiempoEsperaSeg || TIEMPO_ESPERA_INICIAL_SEG;
  let dueCount = dueCount0;
  // Until AEAT's wait has passed, a name change may not cut an envío short (see `claimBatch`).
  let waitPending = !gateOpen;
  // Chains the environment guard refused anywhere in this pass, shared across every claim so a
  // later chunk does not re-discover (and re-incident) them. Fresh each pass, so a chain is
  // re-examined next time rather than assumed still blocked.
  const blockedSifIds = new Set<string>();
  while (dueCount > 0) {
    // Retried until something is sendable or nothing was claimed: a window can hold only rows of
    // chains the environment guard just blocked, and the growing `blockedSifIds` lets the next
    // SELECT reach past them. Bounded: each empty round either blocks a new chain or moves its rows
    // to `detenido` (`haltOpenChainClaims`), and the next SELECT sees neither.
    let claimed: {
      sendable: DueRow[];
      rawCount: number;
      deferred: boolean;
      stopped?: true;
      incidentToken?: string | null;
    };
    for (;;) {
      try {
        let flushedFailure: TechnicalFailure | undefined;
        claimed = await countOnCommit(db, result, async (tx, counts) => {
          // Read once this claim holds the write lock, so a stop raised while it waited claims nothing.
          if (signal?.aborted === true) {
            return { sendable: [], rawCount: 0, deferred: false, stopped: true };
          }
          flushedFailure = technicalFailures.get(db)?.get(environment);
          if (flushedFailure !== undefined) {
            await openTechnicalIncident(tx, environment, flushedFailure);
          }
          const c = await claimBatch(
            tx,
            now,
            environment,
            counts,
            blockedSifIds,
            maxPorEnvio,
            waitPending,
          );
          if (c.deferred) return c;
          const kept = await haltOpenChainClaims(tx, c.sendable, now, counts, sample !== undefined);
          const probes = await claimProbes(
            tx,
            now,
            environment,
            maxPorEnvio - kept.length,
            kept[0]?.nombre_razon_emisor ?? null,
          );
          // Queue counts include rows that a hold or taxpayer-name boundary can exclude. Roll the
          // claim back before committing attempt stamps unless the early send really fills the cap.
          const sendable = [...kept, ...probes];
          if (waitPending && sendable.length > 0 && sendable.length < maxPorEnvio) {
            throw deferredBatch;
          }
          const incidentToken = (await readSendingMarks(tx)).technicalIncidentToken;
          if (incidentToken !== null && sendable.length > 0) {
            await tx.execute(sql`
              update verifactu_submissions set technical_incidence = true
              where registro_id in ${sendable.map((row) => row.id)}
            `);
            for (const row of sendable) row.technical_incidence = 1;
          }
          return {
            sendable,
            rawCount: c.rawCount,
            deferred: c.deferred,
            incidentToken,
          };
        });
        if (flushedFailure !== undefined) forgetTechnicalFailure(db, environment, flushedFailure);
      } catch (error) {
        if (error !== deferredBatch) throw error;
        claimed = { sendable: [], rawCount: 0, deferred: true };
      }
      if (claimed.deferred || claimed.sendable.length > 0 || claimed.rawCount === 0) break;
    }
    if (claimed.stopped === true) {
      // Before any send, return: storing `now + t` would move AEAT's wait later for a send that
      // never happened. After one, break, so the wait AEAT set is stored.
      if (result.batchesSent === 0) return;
      break;
    }
    if (claimed.deferred) {
      if (result.batchesSent === 0) {
        bumpNextDue(result, flujo.proximoEnvioEn);
        return;
      }
      break;
    }
    const batch = claimed.sendable;
    // Due work can wait for an earlier retry or an unresolved original invoice.
    if (batch.length === 0) {
      const next = await withTransaction(db, (tx) => nextClaimOpportunity(tx, now, environment));
      bumpNextDue(result, next ?? new Date(now.getTime() + skipRetryMs));
      if (result.batchesSent === 0) return;
      break;
    }

    const cabecera = cabeceraFor(
      batch[0]!,
      batch.some((row) => row.technical_incidence === 1),
    );
    const registros: EnvioRegistro[] = batch.map(toEnvioRegistro);
    let refused: string | null = null;
    try {
      const respuesta = await client.submit(cabecera, registros);
      // Counted as soon as AEAT has answered: the envío was sent whether or not its reply is kept.
      result.batchesSent += 1;
      result.recordsSubmitted += batch.length;
      waitPending = true;
      const resolved = await resolveLines(client, batch, registros, respuesta);
      const lookupRefused = resolved.lines.some(
        ({ lookup }) =>
          lookup !== null && "failed" in lookup && certificateNotAccepted(lookup.failed),
      );
      if (lookupRefused) refused = client.certificateFingerprint?.() ?? null;

      dueCount = await countOnCommit(db, result, async (tx, counts) => {
        await persistResponse(tx, batch, resolved, respuesta.CSV ?? null, now, counts);
        await closeOnAnswer(tx, environment, now, claimed.incidentToken ?? null, lookupRefused);
        if (refused !== null) await markCertificateRefused(tx, refused, now);
        return countDue(tx, now, environment);
      });
      // `@waitron/verifactu` leaves the wait undefined when AEAT's reply has no usable one. The
      // reply above is saved either way; nothing more is sent this pass, and the gate keeps the
      // last wait AEAT did give, or `TIEMPO_ESPERA_INICIAL_SEG` when none is stored or the stored
      // one is 0.
      if (respuesta.TiempoEsperaEnvio === undefined) break;
      t = respuesta.TiempoEsperaEnvio;
      if (dueCount < maxPorEnvio) break;
    } catch (error) {
      // The claim is committed, so back the batch off rather than leave it stuck `enviando`, and
      // stop. A probe's next send is an hour after its stamped `enviado_en`, so it leaves the
      // count; the batch's ordinary rows stay counted, so the next sending slot is still reported
      // unless a retry instant `backoffBatch` recorded is earlier.
      if (certificateNotAccepted(error)) {
        refused = client.certificateFingerprint?.() ?? null;
        sample?.refused("fiscal.certificate_not_accepted", null);
      } else if (sample) reportSampleFault(sample, error);
      const failure = rememberTechnicalFailure(
        db,
        environment,
        now,
        batch.map((row) => row.id),
        refused,
      );
      await countOnCommit(db, result, async (tx, counts) => {
        await openTechnicalIncident(tx, environment, {
          ...failure,
          ids: [...new Set([...failure.ids, ...batch.map((row) => row.id)])],
        });
        await backoffBatch(tx, batch, now, counts);
      });
      forgetTechnicalFailure(db, environment, failure);
      dueCount = Math.max(0, dueCount - batch.filter((row) => row.probe !== undefined).length);
      break;
    }
  }

  const proximoEnvioEn = new Date(now.getTime() + t * 1000);
  await withTransaction(db, (tx) => upsertFlujo(tx, proximoEnvioEn, t));
  if (dueCount > 0) bumpNextDue(result, proximoEnvioEn);
}

/** Exactly the fields `countOnCommit` copies back: a body cannot write one it would drop. */
type CommittedCounts = Pick<
  DrainResult,
  "recordsAccepted" | "recordsHalted" | "incidentsRaised" | "nextDueAt"
>;

/**
 * Runs `body` in its own transaction against a scratch result, and adds the scratch's outcome
 * counts and next-due instant to `result` only once that transaction has committed, so a pass
 * whose transaction rolled back does not report as kept an outcome, hold or incident it wrote.
 */
async function countOnCommit<T>(
  db: Database,
  result: DrainResult,
  body: (tx: Transaction, counts: CommittedCounts) => Promise<T>,
): Promise<T> {
  const counts: CommittedCounts = emptyDrainResult();
  const value = await withTransaction(db, (tx) => body(tx, counts));
  result.recordsAccepted += counts.recordsAccepted;
  result.recordsHalted += counts.recordsHalted;
  result.incidentsRaised += counts.incidentsRaised;
  bumpNextDue(result, counts.nextDueAt);
  return value;
}

/** Current flow-control state. No row yet means nothing was ever sent, so the gate reads open. */
async function readFlujo(
  tx: Transaction,
): Promise<{ proximoEnvioEn: Date | null; tiempoEsperaSeg: number }> {
  const rows = await tx.execute<{ proximo_envio_en: string; tiempo_espera_seg: number }>(sql`
    select proximo_envio_en, tiempo_espera_seg from verifactu_sending_state
  `);
  const row = rows.rows[0];
  return row
    ? { proximoEnvioEn: new Date(row.proximo_envio_en), tiempoEsperaSeg: row.tiempo_espera_seg }
    : { proximoEnvioEn: null, tiempoEsperaSeg: 0 };
}

/**
 * The flow-control state, with a gate further ahead than its own wait reset to one wait from now
 * and stored: it was written before the clock stepped back, so how long ago the last envío went is
 * unknown, and sending at once could break AEAT's wait. Stored, or each pass would push it on.
 */
async function readGate(
  tx: Transaction,
  now: Date,
): Promise<{ proximoEnvioEn: Date | null; tiempoEsperaSeg: number }> {
  const flujo = await readFlujo(tx);
  const latest = new Date(now.getTime() + flujo.tiempoEsperaSeg * 1000);
  if (flujo.proximoEnvioEn === null || flujo.proximoEnvioEn <= latest) return flujo;
  await upsertFlujo(tx, latest, flujo.tiempoEsperaSeg);
  return { ...flujo, proximoEnvioEn: latest };
}

/** How many rows are due now, including successors held behind an earlier retry, and the probes
 * due now. */
async function countDue(tx: Transaction, now: Date, environment: Entorno): Promise<number> {
  const rows = await tx.execute<{ count: number }>(sql`
    select (
      select count(*) from verifactu_submissions
      where estado = 'pendiente' and ${retryDue(sql`proximo_intento_en`, now)}
    ) + (select count(*) from (${dueProbes(now, environment)})) as count
  `);
  return rows.rows[0]!.count;
}

async function nextClaimOpportunity(
  tx: Database | Transaction,
  now: Date,
  environment: Entorno,
): Promise<Date | null> {
  const rows = await tx.execute<{ next_retry: string | null; oldest_claim: string | null }>(sql`
    select
      min(case when estado = 'pendiente' and not ${retryDue(sql`proximo_intento_en`, now)}
        then proximo_intento_en end) as next_retry,
      min(case when estado = 'enviando' then enviado_en end) as oldest_claim
    from verifactu_submissions where estado in ('pendiente', 'enviando')
  `);
  const row = rows.rows[0];
  const candidates = [
    row?.next_retry ? new Date(row.next_retry).getTime() : null,
    row?.oldest_claim ? new Date(row.oldest_claim).getTime() + RECUPERACION_ENVIANDO_MS + 1 : null,
    (await nextProbeAt(tx, now, environment))?.getTime() ?? null,
  ].filter((value): value is number => value !== null);
  return candidates.length > 0 ? new Date(Math.min(...candidates)) : null;
}

/** Upserts the one flow-control row: when the next envío may go, and the `t` that produced that
 * gate — persisted, never an in-memory timer. */
async function upsertFlujo(tx: Transaction, proximoEnvioEn: Date, t: number): Promise<void> {
  await tx.execute(sql`
    insert into verifactu_sending_state (id, proximo_envio_en, tiempo_espera_seg)
    values (1, ${proximoEnvioEn.toISOString()}, ${t})
    on conflict (id) do update set
      proximo_envio_en = excluded.proximo_envio_en, tiempo_espera_seg = excluded.tiempo_espera_seg
  `);
}

/** Folds one instant into `result.nextDueAt` as a MINIMUM — the earliest instant `drain` needs
 * calling again. */
function bumpNextDue(result: CommittedCounts, at: Date | null): void {
  if (at === null) return;
  result.nextDueAt =
    result.nextDueAt === null ? at : new Date(Math.min(result.nextDueAt.getTime(), at.getTime()));
}

/**
 * Resets timed-out `enviando` rows back to `pendiente`, raising `incidencia` — the signal that this
 * record needed operator attention, even though it will most likely be resubmitted and accepted
 * within the same pass. Raises the flag only, never an `incidents` row.
 */
async function recoverStaleClaims(tx: Transaction, now: Date, environment: Entorno): Promise<void> {
  await requeueClaims(tx, now, true, environment);
}

/**
 * The restart reset (docs/superpowers/specs/2026-09-16-sqlite-litestream-topology-design.md §5.2):
 * every `enviando` row back to `pendiente`, due now, with
 * no staleness gate, raising `incidencia` as `recoverStaleClaims` does. Sound only before this
 * process's first drain pass and while no other process files from this database, so the host
 * calls it before that pass, and again only if that attempt failed. A resend of a record the
 * previous run had filed meets AEAT's duplicate check (error 3000); the drainer checks the stored
 * fingerprint before treating that reply as confirmation of our record.
 */
export async function resetInFlightClaims(db: Database, now: Date): Promise<void> {
  const environment = await readDeploymentEnvironment(db);
  await withTransaction(db, async (tx) => {
    if (environment !== null && (await pendingWasSendable(tx, now, environment))) {
      await openTechnicalIncident(tx, environment, { now, ids: [] });
    }
    await requeueClaims(tx, now, false, environment);
  });
}

/** `enviando` rows back to `pendiente`, due `now`, with `incidencia` raised — only the stale ones
 * (`claimStale`) when `onlyStale`, every one otherwise. */
async function requeueClaims(
  tx: Transaction,
  now: Date,
  onlyStale: boolean,
  environment: Entorno | null,
): Promise<void> {
  const stale = onlyStale ? sql` and ${claimStale(sql`enviado_en`, now)}` : sql.empty();
  const interrupted = await tx.execute<{ id: string; entorno: Entorno | null }>(sql`
    select r.id, r.entorno from verifactu_submissions e join verifactu_records r on r.id = e.registro_id
    where e.estado = 'enviando'${stale}
  `);
  for (const env of new Set(interrupted.rows.map((row) => row.entorno))) {
    if (env === null || (environment !== null && env !== environment)) continue;
    await openTechnicalIncident(tx, env, {
      now,
      ids: interrupted.rows.filter((row) => row.entorno === env).map((row) => row.id),
    });
  }
  const unanswered = { csv: undefined, incidencia: true, proximoIntentoEn: now };
  for (const { id } of interrupted.rows) await setEstado(tx, id, "pendiente", now, unanswered);
}

/**
 * Claim due pending rows → `enviando`, incrementing `intentos` and stamping `enviado_en` at claim
 * time — `enviado_en` is what `recoverStaleClaims` measures staleness from, and the returned
 * `intentos` is what `backoffBatch` computes this attempt's wait from.
 *
 * **What keeps a second drainer off these rows is THIS TRANSACTION, not a clause in the statement.**
 * `withTransaction` runs its body under `db.withWriteLock` (`packages/db/src/tenancy.ts`), whose
 * queue issues `begin immediate` (`packages/store/src/write-queue.ts`), so a second drainer does
 * not begin until the selection and its `enviando` stamp have committed together, and then matches
 * none of those rows. What that prevents is a DUPLICATE SUBMISSION of the same batch to AEAT, so
 * the SELECT and the stamp must stay inside one `withTransaction`, and the SELECT must stamp
 * nothing itself: most of the deployment-environment cases in `drain.test.ts` go red if it does.
 * A second PROCESS on this database is outside that: its restart reset, `resetInFlightClaims`,
 * assumes one process per venue database.
 *
 * **The deployment-environment guard.** Each row's own `entorno` is checked against this host's
 * `environment` before the stamp. A row that disagrees, or carries none, is left untouched and
 * `pendiente`, with an incident on this same transaction, and is never backed off: neither refusal
 * is a fact about AEAT's availability. `fiscal.environment_mismatch` releases when `WAITRON_ENV` is
 * corrected; `fiscal.environment_unknown` never does, because `verifactu_records` is
 * append-only and a NULL `entorno` cannot be corrected in place — see `errors.ts`.
 *
 * `blockedSifIds` keeps chain order behind a refusal: a refused row's successors would otherwise
 * pass their own check and reach AEAT pointing at a huella AEAT never received. Once a row is
 * refused, every later row on its chain this pass is dropped with no second incident, and stays
 * `pendiente` rather than `detenido`, so a corrected `WAITRON_ENV` lets the next pass reclaim the
 * chain in order. The block lives only in this pass's memory, so another drainer cannot see it;
 * whether that gap is reachable on this engine is not established, and persisting the block is an
 * open design decision.
 *
 * The `sif_id not in (...)` exclusion stops a window filled by refused rows from coming back on
 * every retry, which would starve sendable work sorting behind it.
 *
 * **One taxpayer name per envío.** `drainDue` builds the envío's `Cabecera` from its first row, and
 * a rename leaves rows of the old and the new name due together. A row "leads its name" when no
 * earlier row of its chain is still waiting under another name. The call claims one name, that of
 * the earliest-generated candidate row that leads its name (`fecha_hora_huso_gen_registro`, a `ts`
 * column, so one ISO spelling and text order is time order), and from every chain only the rows of
 * that name that lead it. Those rows sort first, so the limit fills with them before any other row;
 * the rest stay `pendiente`, with no incident. Choosing by generation rather than by `sif_id`
 * keeps an old name's rows, which stop growing at a rename, from waiting behind a chain that keeps
 * adding rows under the new name. With `fullOnly`, a window in which rows not claimable this time
 * follow the claimable ones claims nothing and returns `deferred`.
 *
 * `drainDue`'s retry loop relies on `target` never being empty when the query returns rows. A
 * chain's earliest candidate row has no earlier waiting row, since any such row is a candidate
 * itself or excludes it, so it leads its name. A window then keeps no claimable row only when the
 * environment guard refused them all, which grows `blockedSifIds` for the next try.
 */
async function claimBatch(
  tx: Transaction,
  now: Date,
  environment: Entorno,
  result: CommittedCounts,
  blockedSifIds: Set<string>,
  maxPorEnvio: number,
  fullOnly: boolean,
): Promise<{ sendable: DueRow[]; rawCount: number; deferred: boolean }> {
  const alreadyBlocked = blockedSifIds.size > 0 ? [...blockedSifIds] : null;
  const claimed = (
    await tx.execute<Record<string, unknown>>(sql`
    with waiting as materialized (
      -- True when no earlier row of its chain is still waiting under another name: the names of
      -- the chain's waiting rows up to this one are all this row's name.
      select r.id,
        min(r.nombre_razon_emisor) over chain = r.nombre_razon_emisor
          and max(r.nombre_razon_emisor) over chain = r.nombre_razon_emisor as leads_its_name
      from verifactu_submissions e
      join verifactu_records r on r.id = e.registro_id
      where e.estado in ('pendiente', 'enviando')
        and not ${letsLaterRecordsGo("e", "r", retryDue(sql`e.proximo_intento_en`, now))}
      window chain as (partition by r.sif_id order by r.secuencia)
    ),
    holding as materialized (
      -- Each chain's first record that keeps every later one waiting, found once for the whole claim.
      select prior.sif_id, min(prior.secuencia) as secuencia
      from verifactu_submissions earlier
      join verifactu_records prior on prior.id = earlier.registro_id
      where earlier.estado = 'enviando'
        or (earlier.estado = 'pendiente'
          and not ${letsLaterRecordsGo("earlier", "prior", retryDue(sql`earlier.proximo_intento_en`, now))}
          and (not ${retryDue(sql`earlier.proximo_intento_en`, now)}
          or (prior.tipo_registro = 'anulacion' and not ${originalSettled("prior", "prior_original")})))
      group by prior.sif_id
    ),
    candidate as materialized (
      select r.id, r.sif_id, r.secuencia, r.nombre_razon_emisor, r.fecha_hora_huso_gen_registro,
        e.intentos, e.technical_incidence, w.leads_its_name
      from verifactu_submissions e
      join verifactu_records r on r.id = e.registro_id
      join waiting w on w.id = r.id
      where e.estado = 'pendiente' and ${retryDue(sql`e.proximo_intento_en`, now)}
        ${alreadyBlocked === null ? sql`` : sql`and r.sif_id not in ${alreadyBlocked}`}
        -- A cancellation can alter the authority's row under this invoice key before the current alta's
        -- duplicate reply reveals that the row belongs to someone else.
        and (r.tipo_registro != 'anulacion' or ${originalSettled("r", "original")})
        and not exists (
          select 1 from holding
          where holding.sif_id = r.sif_id and holding.secuencia < r.secuencia
        )
    ),
    target as (
      select nombre_razon_emisor from candidate
      where leads_its_name
      order by fecha_hora_huso_gen_registro, sif_id, secuencia
      limit 1
    )
    select r.*, c.intentos, c.technical_incidence,
      (c.leads_its_name and c.nombre_razon_emisor = (select nombre_razon_emisor from target))
        as claimable
    from candidate c
    join verifactu_records r on r.id = c.id
    order by claimable desc, c.sif_id, c.secuencia
    limit ${maxPorEnvio}`)
  ).rows;
  // `r.*` reaches no drizzle column mapper, so the registro's JSON columns arrive as text and
  // `primer_registro` as `0`/`1` — see `decodeRegistroRow`. `intentos` is not this table's
  // column and passes through untouched.
  const decoded = claimed.map(({ claimable, ...columns }) => ({
    row: decodeRegistroRow<DueRow>(columns),
    claimable: claimable === 1,
  }));
  const rows = decoded.map(({ row }) => row);
  const claimableRows = new Set(decoded.filter((entry) => entry.claimable).map(({ row }) => row));

  let sendable: DueRow[] = [];
  for (const row of rows) {
    // A successor of a refusal found earlier in this same call; the SQL exclusion covers earlier
    // calls only.
    if (blockedSifIds.has(row.sif_id)) continue;

    const mismatch =
      row.entorno === null
        ? new AppError("fiscal.environment_unknown", {
            registroId: row.id,
            hostEnvironment: environment,
          })
        : row.entorno !== environment
          ? new AppError("fiscal.environment_mismatch", {
              registroId: row.id,
              recordEnvironment: row.entorno,
              hostEnvironment: environment,
            })
          : null;
    if (mismatch === null) {
      sendable.push(row);
    } else {
      blockedSifIds.add(row.sif_id);
      await raiseIncident(tx, row, "error", mismatch, now, result);
    }
  }

  const leading = sendable.filter((row) => claimableRows.has(row));
  if (leading.length > 0 && leading.length < sendable.length && fullOnly) {
    return { sendable: [], rawCount: rows.length, deferred: true };
  }
  sendable = leading;

  if (sendable.length > 0) {
    const ids = sendable.map((r) => r.id);
    // drizzle expands an array parameter into an already-parenthesised list, so `in ${ids}` takes
    // no parentheses of its own.
    await tx.execute(sql`
      update verifactu_submissions set estado = 'enviando', enviado_en = ${now.toISOString()}, intentos = intentos + 1
      where registro_id in ${ids}
    `);
  }
  // The SELECT read `intentos` before the UPDATE incremented it. `rawCount` counts every row
  // claimed, so `drainDue` can tell "all refused, try past them" from "nothing left".
  return {
    sendable: sendable.map((r) => ({ ...r, intentos: r.intentos + 1 })),
    rawCount: rows.length,
    deferred: false,
  };
}

// The rollback uses the same claim rules without retaining their writes.
async function pendingWasSendable(
  tx: Transaction,
  now: Date,
  environment: Entorno,
): Promise<boolean> {
  await tx.execute(sql`savepoint pending_outage_probe`);
  try {
    const flujo = await readFlujo(tx);
    const gateOpen =
      flujo.proximoEnvioEn === null || flujo.proximoEnvioEn.getTime() <= now.getTime();
    const counts = emptyDrainResult();
    await releaseSettledBrakeHolds(tx, now, counts);
    const blocked = new Set<string>();
    for (;;) {
      const claimed = await claimBatch(
        tx,
        now,
        environment,
        counts,
        blocked,
        MAX_REGISTROS_POR_ENVIO,
        !gateOpen,
      );
      if (claimed.deferred) return false;
      const kept = await haltOpenChainClaims(tx, claimed.sendable, now, counts);
      const probes = await claimProbes(
        tx,
        now,
        environment,
        MAX_REGISTROS_POR_ENVIO - kept.length,
        kept[0]?.nombre_razon_emisor ?? null,
      );
      const size = kept.length + probes.length;
      if (size > 0) return gateOpen || size >= MAX_REGISTROS_POR_ENVIO;
      if (claimed.rawCount === 0) return false;
    }
  } finally {
    await tx.execute(sql`rollback to pending_outage_probe`);
    await tx.execute(sql`release pending_outage_probe`);
  }
}

/**
 * Holds a row `claimBatch` just claimed, in the claim's own transaction so it never reaches
 * `client.submit`, when an earlier row of its chain is `detenido`, or when this is its first
 * claim and the `SAME_CODE_REFUSAL_LIMIT` rows immediately before it on its chain are all
 * `rechazado` with one and the same code other than `FUTURE_DATE_REFUSAL`. A held row becomes
 * `detenido` with `incidencia`, so every later claimed row of its chain is held with it.
 *
 * An ordinary cancellation whose current alta (same invoice identity, on any chain) is `rechazado` is set aside
 * instead (`setAside`): `retenido`, with an incident and a filing case of its own
 * (`fiscal.anulacion_retenida`) for a person to resolve, never sent, and holding nothing behind it.
 *
 * A row still awaiting its answer (`pendiente` or `enviando`) breaks a run. So when the row right
 * after a run was sent and its answer is unreadable or missing, the run rule does not hold the rows
 * added after it: they are sent with its retry, and a later row is held only once the refusals
 * immediately before it make a run of the limit.
 *
 * A held ordinary cancellation is set aside only after its current alta is `rechazado`
 * (`setAsideHeldCancellations`).
 *
 * Short of such a run, a `rechazado` row holds nothing behind it (design §7.1,
 * docs/superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md).
 *
 * The run rule holds only a row claimed for the first time: `claimBatch` has incremented
 * `intentos` in this transaction, so a first claim reads 1 here. A row with `intentos` above 1
 * was claimed before, which includes an envío whose submit failed in transport; it may have
 * reached AEAT, so it is sent again rather than held, or its outcome there would stay unknown.
 * `secuencia` is unique per node (`verifactu_records_node_secuencia_uq`), not per chain, so
 * "immediately before" is the highest positions below this row's on its chain, set-aside records
 * skipped (`recordsBefore`, ./filing-cases.ts).
 *
 * A held row gets no incident and no case of its own: `heldRecords` (./filing-cases.ts) lists each
 * held record beside the case that holds it.
 *
 * Of these holds, only the run's is lifted by the drain: `claimProbes` sends its first held record
 * hourly and `releaseSettledBrakeHolds` releases the chain once that send breaks the run.
 */
async function haltOpenChainClaims(
  tx: Transaction,
  claimed: DueRow[],
  now: Date,
  result: CommittedCounts,
  setupSample = false,
): Promise<DueRow[]> {
  if (claimed.length === 0) return claimed;
  // Set aside first, whatever else applies: the run rule below must already read these as
  // `retenido`, or one claimed beside a later row would break the run that holds it.
  const setAsideFound = await tx.execute<{ id: string }>(sql`
    select r.id from verifactu_records r
    where r.id in ${claimed.map((row) => row.id)} and ${cancelsRefusedOriginal("r")}
  `);
  const setAsideIds = new Set(setAsideFound.rows.map((row) => row.id));
  for (const row of claimed) {
    if (!setAsideIds.has(row.id)) continue;
    await setAside(tx, row, now, result);
    result.recordsHalted += 1;
  }
  const rest = claimed.filter((row) => !setAsideIds.has(row.id));
  if (rest.length === 0 || setupSample) return rest;
  const blocked = await tx.execute<{ id: string }>(sql`
    select r.id from verifactu_records r
    where r.id in ${rest.map((row) => row.id)}
      and (exists (
        select 1 from verifactu_submissions held_envio
        join verifactu_records held on held.id = held_envio.registro_id
        where held.sif_id = r.sif_id and held.secuencia < r.secuencia
          and held_envio.estado = 'detenido'
      ) or (exists (
        select 1 from verifactu_submissions own where own.registro_id = r.id and own.intentos = 1
      ) and ${holdingRunBefore("r")}))
  `);
  if (blocked.rows.length === 0) return rest;
  const blockedIds = new Set(blocked.rows.map((row) => row.id));

  // `claimed` is in `claimBatch`'s chain order, so a chain is held from its first held row on.
  const heldChains = new Set<string>();
  const kept: DueRow[] = [];
  const haltedIds: string[] = [];
  for (const row of rest) {
    if (blockedIds.has(row.id) || heldChains.has(row.sif_id)) {
      heldChains.add(row.sif_id);
      haltedIds.push(row.id);
    } else {
      kept.push(row);
    }
  }
  await tx.execute(sql`
    update verifactu_submissions set estado = 'detenido', incidencia = true where registro_id in ${haltedIds}
  `);
  result.recordsHalted += haltedIds.length;
  return kept;
}

/**
 * True when the current alta the cancellation `record` cites is answered, or held on the
 * cancellation's own chain: a held original holds a cancellation on its own chain anyway; on another
 * chain nothing would. `original` is the subquery's own alias.
 */
export function originalSettled(
  record: "r" | "prior",
  original: "original" | "prior_original",
): SQL {
  const cancellation = sql.raw(record);
  const alta = sql.raw(original);
  const envio = sql.raw(`${original}_envio`);
  return sql`exists (
    select 1 from ${altasOfIdentity(original, identityOf(record))}
    join verifactu_submissions ${envio} on ${envio}.registro_id = ${alta}.id
    where not exists (
        select 1 from verifactu_records replacement
        where replacement.corrects_registro_id = ${alta}.id
      )
      and (${envio}.estado in ('aceptado', 'aceptado_con_errores', 'rechazado')
        or (${envio}.estado = 'detenido' and ${alta}.sif_id = ${cancellation}.sif_id))
  )`;
}

// SinRegistroPrevio=S is the separate absent-original operation, not an ordinary cancellation.
function cancelsRefusedOriginal(record: "r"): SQL {
  const alias = sql.raw(record);
  return sql`(${alias}.tipo_registro = 'anulacion'
    and ${alias}.sin_registro_previo is not 'S' and ${currentAltaRefused(identityOf(record))})`;
}

/** Sets an ordinary cancellation of a refused current alta aside: `retenido`, never sent, with an incident and a
 * filing case of its own for a person to resolve. */
async function setAside(
  tx: Transaction,
  row: Pick<RegistroRow, "id" | "sale_id">,
  now: Date,
  result: CommittedCounts,
): Promise<void> {
  await setEstado(tx, row.id, "retenido", now, { csv: null, incidencia: true });
  await raiseIncident(
    tx,
    row,
    "error",
    new AppError("fiscal.anulacion_retenida", { registroId: row.id }),
    now,
    result,
  );
  await openFilingCase(tx, {
    registroId: row.id,
    cause: "fiscal.anulacion_retenida",
    evidence: { codigo: null, mensaje: null, csv: null },
    now,
  });
}

/** Sets aside each `detenido` ordinary cancellation whose current alta has since been refused, as
 * `haltOpenChainClaims` does at claim time. Already counted halted when it was held. */
async function setAsideHeldCancellations(
  tx: Transaction,
  now: Date,
  result: CommittedCounts,
): Promise<void> {
  const { rows } = await tx.execute<{ id: string; sale_id: string }>(sql`
    select r.id, r.sale_id from verifactu_submissions e
    join verifactu_records r on r.id = e.registro_id
    where e.estado = 'detenido' and ${cancelsRefusedOriginal("r")}
  `);
  for (const row of rows) await setAside(tx, row, now, result);
}

/**
 * True when the `SAME_CODE_REFUSAL_LIMIT` records immediately before `record` on its chain,
 * set-aside records skipped (`recordsBefore`), are all `rechazado` with one and the same code: the
 * run rule, for the alias `record` names in the enclosing query.
 */
function sameCodeRunBefore(record: "r" | "d" | "p"): SQL {
  return sql`(
    select count(run.codigo_error) = ${SAME_CODE_REFUSAL_LIMIT}
      and count(distinct run.codigo_error) = 1
      and sum(run.estado = 'rechazado') = ${SAME_CODE_REFUSAL_LIMIT}
    from (
      select preceding_envio.estado, preceding_envio.codigo_error
      ${recordsBefore(record)}
      order by preceding.secuencia desc
      limit ${SAME_CODE_REFUSAL_LIMIT}
    ) run
  )`;
}

/** `sameCodeRunBefore`, except a run of `FUTURE_DATE_REFUSAL`: the claim hold's run. */
function holdingRunBefore(record: "r"): SQL {
  return sql`(${sameCodeRunBefore(record)} and (
    select preceding_envio.codigo_error
    ${recordsBefore(record)}
    order by preceding.secuencia desc
    limit 1
  ) is not ${String(FUTURE_DATE_REFUSAL)})`;
}

/**
 * Each chain's earliest `detenido` record `d`, with its envío `de`, the record immediately before
 * it `p`, set-aside records skipped (`recordsBefore`), and that record's envío `p_envio`, where `d`
 * has no case of its own.
 */
const HELD_HEADS = sql`
  from verifactu_submissions de
  join verifactu_records d on d.id = de.registro_id
  join verifactu_records p on p.id = (
    select preceding.id ${recordsBefore("d")}
    order by preceding.secuencia desc
    limit 1
  )
  join verifactu_submissions p_envio on p_envio.registro_id = p.id
  where de.estado = 'detenido'
    and not exists (
      select 1 from verifactu_submissions earlier_envio
      join verifactu_records earlier on earlier.id = earlier_envio.registro_id
      where earlier.sif_id = d.sif_id and earlier.secuencia < d.secuencia
        and earlier_envio.estado = 'detenido'
    )
    and de.case_opened_at is null
`;

/**
 * The first held record of each chain the same-code run still holds, for this host's environment,
 * with the instant of the chain's last send: when it was held or last probed, or when the record
 * before it was sent, whichever is later. After a refused probe, the record before it is that probe.
 * A chain with an earlier record still awaiting its answer (`pendiente` or `enviando`) is left out;
 * a record `claimBatch` claimed in the same transaction already reads `enviando`.
 */
function brakeHeldHeads(environment: Entorno): SQL {
  return sql`
    select d.id, max(de.enviado_en, p_envio.enviado_en) as last_sent,
      p_envio.codigo_error as run_code
    ${HELD_HEADS}
      and d.entorno = ${environment}
      and ${sameCodeRunBefore("d")}
      and not exists (
        select 1 from verifactu_submissions awaited_envio
        join verifactu_records awaited on awaited.id = awaited_envio.registro_id
        where awaited.sif_id = d.sif_id and awaited.secuencia < d.secuencia
          and awaited_envio.estado in ('pendiente', 'enviando')
          and not ${waitsAfterAgencyFault("awaited_envio")}
      )
  `;
}

// Retry only the brake head: its answer must settle before followers can pass their own holds.
export async function releaseBrakeHold(
  tx: Transaction,
  registroId: string,
  caseRegistroId: string,
  environment: Entorno,
  now: Date,
): Promise<boolean> {
  const { rows } = await tx.execute<{ registro_id: string }>(sql`
    update verifactu_submissions set estado = 'pendiente', proximo_intento_en = ${now.toISOString()}
    where registro_id in (
      select r.id from (${brakeHeldHeads(environment)}) heads
      join verifactu_records r on r.id = heads.id
      join verifactu_submissions c on c.registro_id = (
        select preceding.id ${recordsBefore("r")}
        order by preceding.secuencia desc limit 1
      )
      where r.id = ${registroId} and c.registro_id = ${caseRegistroId}
        and c.case_cause = 'fiscal.registro_rechazado'
        and not ${cancelsRefusedOriginal("r")}
    )
    returning registro_id
  `);
  if (rows.length === 0) return false;
  return true;
}

/** The brake-held heads due a probe at `now`: the chain's last send is at least
 * `BRAKE_PROBE_INTERVAL_MS` ago, or further ahead than that, stamped before the clock stepped
 * back. */
function dueProbes(now: Date, environment: Entorno): SQL {
  const cutoff = new Date(now.getTime() - BRAKE_PROBE_INTERVAL_MS).toISOString();
  const latest = new Date(now.getTime() + BRAKE_PROBE_INTERVAL_MS).toISOString();
  return sql`
    select heads.id, heads.run_code from (${brakeHeldHeads(environment)}) heads
    where heads.last_sent <= ${cutoff} or heads.last_sent > ${latest}
  `;
}

/** When the next probe falls due after `now`, or null when none does. */
async function nextProbeAt(
  reader: Database | Transaction,
  now: Date,
  environment: Entorno,
): Promise<Date | null> {
  const cutoff = new Date(now.getTime() - BRAKE_PROBE_INTERVAL_MS).toISOString();
  const { rows } = await reader.execute<{ last_sent: string | null }>(sql`
    select min(heads.last_sent) as last_sent from (${brakeHeldHeads(environment)}) heads
    where heads.last_sent > ${cutoff}
  `);
  const lastSent = rows[0]?.last_sent;
  return lastSent ? new Date(new Date(lastSent).getTime() + BRAKE_PROBE_INTERVAL_MS) : null;
}

/**
 * Claims the due probes, at most `room`, in the claim's own transaction: each stays `detenido`,
 * with `enviado_en` stamped and `intentos` incremented, so a restart's reset (which touches only
 * `enviando`) never resends it and its next probe is `BRAKE_PROBE_INTERVAL_MS` after this one.
 * A probe whose record's `entorno` is not this host's environment is never selected, and raises no
 * incident of its own.
 */
async function claimProbes(
  tx: Transaction,
  now: Date,
  environment: Entorno,
  room: number,
  name: string | null,
): Promise<DueRow[]> {
  const { rows } = await tx.execute<Record<string, unknown>>(sql`
    with due as materialized (${dueProbes(now, environment)}), target as (
      select r.nombre_razon_emisor from due
      join verifactu_records r on r.id = due.id
      order by r.fecha_hora_huso_gen_registro, r.sif_id
      limit 1
    )
    select r.*, e.intentos, e.technical_incidence, due.run_code as probe_run_code
    from due
    join verifactu_records r on r.id = due.id
    join verifactu_submissions e on e.registro_id = r.id
    where r.nombre_razon_emisor = coalesce(${name}, (select nombre_razon_emisor from target))
    order by r.sif_id
    limit ${room}
  `);
  if (rows.length === 0) return [];
  const probes = rows.map(({ probe_run_code, ...row }) => ({
    ...decodeRegistroRow<DueRow>(row),
    probe: { runCode: probe_run_code as string },
  }));
  const ids = probes.map((row) => row.id);
  await tx.execute(sql`
    update verifactu_submissions set enviado_en = ${now.toISOString()}, intentos = intentos + 1
    where registro_id in ${ids}
  `);
  return probes.map((row) => ({ ...row, intentos: row.intentos + 1 }));
}

/**
 * The held heads the records before them on their chain no longer hold: the ones before the head
 * are not a same-code run, and the record before it is settled with a same-code run before THAT
 * record.
 */
function releasableHeads(): SQL {
  return sql`
    select d.id, d.node_id, d.sif_id, d.secuencia
    ${HELD_HEADS}
      and (p_envio.estado in ('aceptado', 'aceptado_con_errores', 'rechazado')
        or ${waitsAfterAgencyFault("p_envio")})
      and ${sameCodeRunBefore("p")}
      and not ${sameCodeRunBefore("d")}
  `;
}

/**
 * First sets aside the held cancellations whose original is now refused
 * (`setAsideHeldCancellations`), then releases each `releasableHeads` chain: its head and the
 * `detenido` records after it go back to `pendiente`, due `now`, up to the first `detenido` record
 * with a case of its own. Each one's claim is given back (`intentos - 1`), so a first claim after
 * the release still reads 1 in `haltOpenChainClaims`.
 */
async function releaseSettledBrakeHolds(
  tx: Transaction,
  now: Date,
  result: CommittedCounts,
): Promise<void> {
  await setAsideHeldCancellations(tx, now, result);
  const heads = await tx.execute<{
    id: string;
    node_id: string;
    sif_id: string;
    secuencia: number;
  }>(releasableHeads());
  for (const head of heads.rows) {
    await tx.execute(sql`
      update verifactu_submissions set estado = 'pendiente', proximo_intento_en = ${now.toISOString()},
        intentos = max(intentos - 1, 0)
      where estado = 'detenido' and registro_id in (
        select r.id from verifactu_records r
        where r.node_id = ${head.node_id} and r.sif_id = ${head.sif_id}
          and r.secuencia >= ${head.secuencia}
          and not exists (
            select 1 from verifactu_records stop
            join verifactu_submissions stop_envio on stop_envio.registro_id = stop.id
            where stop.node_id = r.node_id and stop.sif_id = r.sif_id
              and stop.secuencia > ${head.secuencia} and stop.secuencia <= r.secuencia
              and stop_envio.estado = 'detenido' and stop_envio.case_opened_at is not null
          )
      )
    `);
  }
}

/**
 * Backs a failed batch off: `enviando` -> `pendiente`, `incidencia = true`, and each row's own
 * `proximo_intento_en` pushed out by `backoffMs(row.intentos)`. The whole batch is treated as
 * "retry later": there is no persisted response to read per-line outcomes from. A probe stays
 * `detenido`: its stamped `enviado_en` schedules the next one.
 */
async function backoffBatch(
  tx: Transaction,
  batch: DueRow[],
  now: Date,
  result: CommittedCounts,
): Promise<void> {
  for (const row of batch) {
    if (row.probe === undefined) await waitAndSendAgain(tx, row, now, result);
  }
}

/** Puts a sent record back to be sent again. With no `answer`, what AEAT did with it is unknown:
 * an earlier error moves to the history, so later records of its chain wait behind it. */
async function waitAndSendAgain(
  tx: Transaction,
  row: DueRow,
  now: Date,
  result: CommittedCounts,
  answer: Parameters<typeof setEstado>[4] = { csv: undefined },
): Promise<void> {
  const proximoIntentoEn = new Date(now.getTime() + backoffMs(row.intentos));
  await setEstado(tx, row.id, "pendiente", now, { ...answer, incidencia: true, proximoIntentoEn });
  bumpNextDue(result, proximoIntentoEn);
}

async function readSendingMarks(tx: Transaction): Promise<{
  technicalIncidentToken: string | null;
  certificateRefusedFingerprint: string | null;
}> {
  const { rows } = await tx.execute<{
    technical_incident_token: string | null;
    certificate_refused_fingerprint: string | null;
  }>(sql`
    select technical_incident_token, certificate_refused_fingerprint
    from verifactu_sending_state where id = 1
  `);
  return {
    technicalIncidentToken: rows[0]?.technical_incident_token ?? null,
    certificateRefusedFingerprint: rows[0]?.certificate_refused_fingerprint ?? null,
  };
}

async function markTechnicalCohort(
  tx: Transaction,
  environment: Entorno,
  now: Date,
  attemptedIds: string[] = [],
): Promise<void> {
  await tx.execute(sql`
    update verifactu_submissions set technical_incidence = true
    where registro_id in (
      select r.id from verifactu_records r
      join verifactu_submissions e on e.registro_id = r.id
      where r.entorno = ${environment}
        and not ${cancelsRefusedOriginal("r")}
        and (e.estado in ('pendiente', 'enviando')
          or e.registro_id in (select id from (${dueProbes(now, environment)}))
          ${attemptedIds.length === 0 ? sql.empty() : sql`or e.registro_id in ${attemptedIds}`})
    )
  `);
}

async function openTechnicalIncident(
  tx: Transaction,
  environment: Entorno,
  { now, ids, refusedFingerprint }: TechnicalFailure,
): Promise<void> {
  await tx.execute(sql`
    insert into verifactu_sending_state (id, proximo_envio_en, tiempo_espera_seg, technical_incident_token)
    values (1, ${now.toISOString()}, 0, ${randomUUID()})
    on conflict (id) do update set technical_incident_token = excluded.technical_incident_token
  `);
  if (refusedFingerprint !== undefined) await markCertificateRefused(tx, refusedFingerprint, now);
  await markTechnicalCohort(tx, environment, now, ids);
}

/** Ends what an answer from AEAT ends: the interruption its request observed, and AEAT's refusal
 * of the certificate unless a lookup in this batch was refused for it. */
async function closeOnAnswer(
  tx: Transaction,
  environment: Entorno,
  now: Date,
  observedToken: string | null,
  lookupRefusedCertificate: boolean,
): Promise<void> {
  const marks = await readSendingMarks(tx);
  if (marks.certificateRefusedFingerprint !== null && !lookupRefusedCertificate) {
    await clearCertificateRefusal(tx);
  }
  if (marks.technicalIncidentToken === null) return;
  await markTechnicalCohort(tx, environment, now);
  if (observedToken === null) return;
  await tx.execute(sql`
    update verifactu_sending_state set technical_incident_token = null
    where id = 1 and technical_incident_token = ${observedToken}
  `);
}

// At most one failed metadata transaction per environment is retained: no more work is claimed
// until it can commit. A process loss cannot preserve this uncommitted evidence.
type TechnicalFailure = { now: Date; ids: string[]; refusedFingerprint?: string };
const technicalFailures = new WeakMap<Database, Map<Entorno, TechnicalFailure>>();

function rememberTechnicalFailure(
  db: Database,
  environment: Entorno,
  now: Date,
  ids: string[],
  refusedFingerprint: string | null = null,
): TechnicalFailure {
  let failures = technicalFailures.get(db);
  if (failures === undefined) {
    failures = new Map();
    technicalFailures.set(db, failures);
  }
  const failure =
    failures.get(environment) ??
    (refusedFingerprint === null ? { now, ids } : { now, ids, refusedFingerprint });
  failures.set(environment, failure);
  return failure;
}

function forgetTechnicalFailure(
  db: Database,
  environment: Entorno,
  failure: TechnicalFailure,
): void {
  const failures = technicalFailures.get(db);
  if (failures?.get(environment) === failure) failures.delete(environment);
}

async function flushTechnicalFailure(db: Database, environment: Entorno): Promise<void> {
  const failure = technicalFailures.get(db)?.get(environment);
  if (failure === undefined) return;
  await withTransaction(db, (tx) => openTechnicalIncident(tx, environment, failure));
  forgetTechnicalFailure(db, environment, failure);
}

function toEnvioRegistro(row: RegistroRow): EnvioRegistro {
  const record = fromRegistroRow(row);
  // RefExterna is our registro id. Not a huella input, so safe to attach after hashing.
  if (row.tipo_registro === "anulacion") {
    return { RegistroAnulacion: { ...record, RefExterna: row.id } as never };
  }
  return { RegistroAlta: { ...(record as RegistroAlta), RefExterna: row.id } };
}

/** The obligado emisor is on every stored row (`nombre_razon_emisor`/`id_emisor_factura`). */
function cabeceraFor(row: RegistroRow, technicalIncidence: boolean): Cabecera {
  return {
    ObligadoEmision: { NombreRazon: row.nombre_razon_emisor, NIF: row.id_emisor_factura },
    ...(technicalIncidence ? { RemisionVoluntaria: { Incidencia: "S" as const } } : {}),
  };
}

/** The error AEAT reports for the copy it stored under an invoice key. */
interface StoredError {
  codigo: number | null;
  mensaje: string | null;
}

/** A missing fingerprint or invoice leaves the duplicate unresolved. `storedError` is set when
 * AEAT's consulta shows the stored copy accepted with errors. */
type Lookup =
  | {
      matched: true;
      storedError: StoredError | null;
    }
  | {
      matched: null;
      storedError: StoredError | null;
    }
  | {
      matched: false;
      storedError: StoredError | null;
      comparison: Extract<ConflictComparison, { kind: "lookup-mismatch" }>;
    }
  | { failed: unknown };

/** A reply line matched to its claimed row. */
interface ResolvedLine {
  row: DueRow;
  linea: RespuestaLinea;
  efectivo: EstadoEfectivo;
  lookup: Lookup | null;
  duplicateAcceptedWithErrors: boolean;
}

/** A claimed row no reply line can be applied to, with what its incident says instead. */
interface UnmatchedRow {
  row: DueRow;
  answer: UnknownAnswer;
}

interface ResolvedReply {
  lines: ResolvedLine[];
  unmatched: UnmatchedRow[];
  /** The reply's lines, when their count differs from the records sent; otherwise `null`. */
  descuadrada: LineaParams[] | null;
}

/**
 * Pairs line i of the reply with row i of the envío. No document we hold promises that AEAT
 * answers in the order sent, so a line is applied only when it carries its row's `RefExterna`,
 * names the invoice the row was sent as, and names no other `TipoOperacion`; any other row is
 * unmatched, and so is every row when the reply's line count differs from the envío's. A line in
 * another position can then only leave records unknown, never be applied to a record it does not
 * name.
 * Route B's lookups run one at a time; a lookup's failure is kept rather than thrown, so it leaves
 * only its own record unknown (`handleDuplicate`).
 */
async function resolveLines(
  client: VerifactuClient,
  batch: DueRow[],
  registros: EnvioRegistro[],
  respuesta: Awaited<ReturnType<VerifactuClient["submit"]>>,
): Promise<ResolvedReply> {
  const reply = respuesta.RespuestaLinea;
  const tallies = reply.length === batch.length;
  const lines: ResolvedLine[] = [];
  const unmatched: UnmatchedRow[] = [];
  for (const [i, row] of batch.entries()) {
    const operacionEnviada = operacionOf(registros[i]!);
    const identidadEnviada = sentIdentityOf(registros[i]!);
    const linea = tallies ? reply[i]! : undefined;
    const tipo = linea?.Operacion?.TipoOperacion;
    if (
      linea === undefined ||
      linea.RefExterna !== row.id ||
      !sameFactura(linea.IDFactura, identidadEnviada) ||
      (tipo !== undefined && tipo !== operacionEnviada)
    ) {
      unmatched.push({
        row,
        answer: {
          estado: null,
          codigo: null,
          mensaje: null,
          operacionEnviada,
          identidadEnviada: facturaParams(identidadEnviada),
          ...(linea === undefined
            ? { lineasEnRespuesta: reply.length }
            : { lineaRespuesta: lineaParams(linea) }),
        },
      });
      continue;
    }
    const resolved = resolveEstadoEfectivo(linea);
    const efectivo =
      linea.CodigoErrorRegistro === 3000 &&
      (resolved === "accepted" || resolved === "accepted_with_errors")
        ? "duplicate_unknown"
        : resolved;
    const routeBCovers =
      efectivo === "duplicate_unknown" ||
      (efectivo === "duplicate_annulled" && row.tipo_registro === "anulacion");
    lines.push({
      row,
      linea,
      efectivo,
      lookup: routeBCovers ? await lookUp(client, row) : null,
      duplicateAcceptedWithErrors:
        linea.CodigoErrorRegistro === 3000 && resolved === "accepted_with_errors",
    });
  }
  return { lines, unmatched, descuadrada: tallies ? null : reply.map(lineaParams) };
}

function operacionOf(registro: EnvioRegistro): Operacion {
  return "RegistroAlta" in registro ? "Alta" : "Anulacion";
}

/** The invoice a record names on the wire; an anulación names it under the `...Anulada` fields. */
function sentIdentityOf(registro: EnvioRegistro): IDFactura {
  if ("RegistroAlta" in registro) {
    const { IDEmisorFactura, NumSerieFactura, FechaExpedicionFactura } =
      registro.RegistroAlta.IDFactura;
    return { IDEmisorFactura, NumSerieFactura, FechaExpedicionFactura };
  }
  const id = registro.RegistroAnulacion.IDFactura;
  return {
    IDEmisorFactura: id.IDEmisorFacturaAnulada,
    NumSerieFactura: id.NumSerieFacturaAnulada,
    FechaExpedicionFactura: id.FechaExpedicionFacturaAnulada,
  };
}

function sameFactura(a: IDFactura, b: IDFactura): boolean {
  return (
    a.IDEmisorFactura === b.IDEmisorFactura &&
    a.NumSerieFactura === b.NumSerieFactura &&
    a.FechaExpedicionFactura === b.FechaExpedicionFactura
  );
}

function facturaParams(id: IDFactura): FacturaParams {
  return {
    idEmisorFactura: id.IDEmisorFactura,
    numSerieFactura: id.NumSerieFactura,
    fechaExpedicionFactura: id.FechaExpedicionFactura,
  };
}

function lineaParams(linea: RespuestaLinea): LineaParams {
  return {
    refExterna: linea.RefExterna ?? null,
    tipoOperacion: linea.Operacion?.TipoOperacion ?? null,
    ...facturaParams(linea.IDFactura),
    ...answerOf(linea),
  };
}

async function lookUp(client: VerifactuClient, row: DueRow): Promise<Lookup> {
  try {
    return await routeB(client, row);
  } catch (failed) {
    return { failed };
  }
}

/**
 * Applies every matched line with its own outcome, whatever an earlier line of the same reply did
 * (design §7.1,
 * docs/superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md), and marks
 * each unmatched row unknown (`resolveLines`). This reply is never returned again.
 */
async function persistResponse(
  tx: Transaction,
  batch: DueRow[],
  { lines, unmatched, descuadrada }: ResolvedReply,
  csv: string | null,
  now: Date,
  result: CommittedCounts,
): Promise<void> {
  const sentIds = batch.map((row) => row.id);

  for (const line of lines) {
    await applyOutcome(tx, line, csv, now, result);
  }
  for (const { row, answer } of unmatched) {
    await awaitReadableAnswer(tx, row, csv, now, result, answer);
  }
  if (descuadrada !== null) {
    await raiseIncident(
      tx,
      batch[0]!,
      "warning",
      new AppError("fiscal.respuesta_descuadrada", {
        registroIds: sentIds,
        csv,
        lineasRespuesta: descuadrada,
      }),
      now,
      result,
    );
  }
  await releaseSettledBrakeHolds(tx, now, result);
}

/** Routes one resolved line to its estado transition + side effects. */
async function applyOutcome(
  tx: Transaction,
  { row, linea, efectivo, lookup, duplicateAcceptedWithErrors }: ResolvedLine,
  csv: string | null,
  now: Date,
  result: CommittedCounts,
): Promise<void> {
  switch (efectivo) {
    case "accepted":
      // CSV is written in the SAME transaction as the response: AEAT never returns it again.
      // drain.test.ts's TEETH test fails if this write is dropped.
      await setEstado(tx, row.id, "aceptado", now, { csv, confirmadoEn: now });
      result.recordsAccepted += 1;
      return;
    case "accepted_with_errors":
      await settleAcceptedWithErrors(
        tx,
        row,
        {
          codigo: linea.CodigoErrorRegistro ?? null,
          mensaje: linea.DescripcionErrorRegistro ?? null,
        },
        csv,
        now,
        result,
      );
      return;
    case "rejected": {
      const codigo = linea.CodigoErrorRegistro ?? null;
      const mensaje = linea.DescripcionErrorRegistro ?? null;
      if (AGENCY_FAULT_CODES.includes(String(codigo))) {
        const answer = { csv, codigoError: codigo, mensajeError: mensaje };
        return waitAndSendAgain(tx, row, now, result, answer);
      }
      await setEstado(tx, row.id, "rechazado", now, {
        csv,
        codigoError: codigo,
        mensajeError: mensaje,
        incidencia: true,
      });
      // A probe refused with its run's code lengthens the run that `fiscal.refusals_repeated`
      // already reports; an incident would add a new alert for each such refusal.
      if (row.probe === undefined || String(codigo) !== row.probe.runCode) {
        await raiseIncident(
          tx,
          row,
          "error",
          new AppError("fiscal.registro_rechazado", { registroId: row.id, codigo, mensaje }),
          now,
          result,
        );
      }
      await openCase(tx, row, "fiscal.registro_rechazado", linea, csv, now);
      result.recordsHalted += 1;
      return;
    }
    case "status_unknown":
      await awaitReadableAnswer(tx, row, csv, now, result, answerOf(linea));
      return;
    // duplicate_annulled / duplicate_unknown — error 3000; see `handleDuplicate`.
    default:
      await handleDuplicate(
        tx,
        row,
        linea,
        efectivo,
        lookup,
        duplicateAcceptedWithErrors,
        csv,
        now,
        result,
      );
  }
}

/**
 * Still an accept: AEAT stored the record. A warning marks the difference, and a case asks a person
 * to correct it unless AEAT exempts the error (`openAcceptedWithErrorsCase`). `original` is the
 * stored copy's own error.
 */
async function settleAcceptedWithErrors(
  tx: Transaction,
  row: DueRow,
  original: StoredError,
  csv: string | null,
  now: Date,
  result: CommittedCounts,
): Promise<void> {
  await setEstado(tx, row.id, "aceptado_con_errores", now, { csv, confirmadoEn: now });
  await raiseIncident(
    tx,
    row,
    "warning",
    new AppError("fiscal.aceptado_con_errores", { registroId: row.id, ...original }),
    now,
    result,
  );
  await openAcceptedWithErrorsCase(tx, { registroId: row.id, ...original, csv, now });
  result.recordsAccepted += 1;
}

/** The case a person decides, opened in the same transaction as the outcome. */
async function openCase(
  tx: Transaction,
  row: DueRow,
  cause: FilingCaseCause,
  linea: RespuestaLinea,
  csv: string | null,
  now: Date,
): Promise<FilingCase> {
  return openFilingCase(tx, {
    registroId: row.id,
    cause,
    evidence: {
      codigo: linea.CodigoErrorRegistro ?? null,
      mensaje: linea.DescripcionErrorRegistro ?? null,
      csv,
    },
    now,
  });
}

type UnknownAnswer = Omit<ErrorParams["fiscal.estado_desconocido"], "registroId" | "csv">;

function answerOf(linea: RespuestaLinea): Pick<UnknownAnswer, "estado" | "codigo" | "mensaje"> {
  return {
    estado: linea.EstadoRegistro ?? null,
    codigo: linea.CodigoErrorRegistro ?? null,
    mensaje: linea.DescripcionErrorRegistro ?? null,
  };
}

/**
 * An unreadable reply, a duplicate lookup that failed or did not settle whose record AEAT holds,
 * or a reply with no line to trust for this record, stays pending for a later send; a probe stays
 * `detenido` for its next probe instead. The incident keeps the envío's CSV.
 */
async function awaitReadableAnswer(
  tx: Transaction,
  row: DueRow,
  csv: string | null,
  now: Date,
  result: CommittedCounts,
  answer: UnknownAnswer,
): Promise<void> {
  if (row.probe === undefined) await waitAndSendAgain(tx, row, now, result);
  await raiseIncident(
    tx,
    row,
    "warning",
    new AppError("fiscal.estado_desconocido", { registroId: row.id, csv, ...answer }),
    now,
    result,
  );
}

/**
 * Writes one row's estado transition. `csv` is REQUIRED: every branch has the envío's own CSV in
 * hand, since AEAT's CSV is per submission, not per line. `codigoError` is converted to text here
 * because `codigo_error` is a text column.
 * With `csv: undefined`, when the answer is unknown, the earlier CSV and confirmation stay.
 */
async function setEstado(
  tx: Transaction,
  registroId: string,
  estado: string,
  now: Date,
  opts: {
    csv: string | null | undefined;
    confirmadoEn?: Date;
    codigoError?: number | null;
    mensajeError?: string | null;
    incidencia?: boolean;
    proximoIntentoEn?: Date;
  },
): Promise<void> {
  const codigoError =
    opts.codigoError !== undefined && opts.codigoError !== null ? String(opts.codigoError) : null;
  await keepAnswerBeforeClearing(
    tx,
    registroId,
    "drain",
    {
      csv: opts.csv,
      codigoError: opts.codigoError ?? null,
      mensajeError: opts.mensajeError ?? null,
      confirmadoEn: opts.csv === undefined ? undefined : (opts.confirmadoEn ?? null),
    },
    now,
  );
  await tx.execute(sql`
    update verifactu_submissions set
      estado = ${estado},
      csv = ${opts.csv === undefined ? sql`csv` : opts.csv},
      confirmado_en = ${opts.csv === undefined ? sql`confirmado_en` : (opts.confirmadoEn?.toISOString() ?? null)},
      codigo_error = ${codigoError},
      mensaje_error = ${opts.mensajeError ?? null},
      incidencia = ${opts.incidencia ? 1 : 0} or incidencia,
      proximo_intento_en = coalesce(${opts.proximoIntentoEn?.toISOString() ?? null}, proximo_intento_en)
    where registro_id = ${registroId}
  `);
}

/**
 * Raises a structured fiscal incident on THIS transaction, so an incident can never commit while
 * the estado update it describes rolls back.
 */
async function raiseIncident(
  tx: Transaction,
  row: Pick<RegistroRow, "sale_id">,
  severity: IncidentSeverity,
  error: AppError,
  now: Date,
  result: CommittedCounts,
): Promise<void> {
  await recordIncident(tx, {
    origin: jobOrigin("fiscal_filing"),
    saleId: row.sale_id as SaleId,
    error,
    severity,
    detectedAt: now,
  });
  result.incidentsRaised += 1;
}

/**
 * A targeted consulta compares the stored fingerprint and installation identity before a duplicate
 * can confirm our record. An absent record or fingerprint leaves the answer unresolved; when the
 * fingerprint matches, missing installation identity also leaves it unresolved.
 *
 * `Ejercicio`/`Periodo` come from `fecha_operacion` when set, else `fecha_expedicion_factura`, as
 * AEAT files the record (service specification v1.0.3, p. 31, `PeriodoImputacion`).
 */
async function routeB(
  client: VerifactuClient,
  row: DueRow,
): Promise<Exclude<Lookup, { failed: unknown }>> {
  const [ejercicio, periodo] = (row.fecha_operacion ?? row.fecha_expedicion_factura).split("-");
  const fecha = toAeatDate(row.fecha_expedicion_factura);
  let page: RespuestaConsulta["ClavePaginacion"];
  const seenPages = new Set<string>();
  // Rotating page keys must not keep a claimed record inside one network pass forever.
  for (let pagesRead = 0; pagesRead < MAX_CONSULTA_PAGES; pagesRead += 1) {
    const respuesta: RespuestaConsulta = await client.consultar(
      { ObligadoEmision: { NombreRazon: row.nombre_razon_emisor, NIF: row.id_emisor_factura } },
      {
        Ejercicio: ejercicio,
        Periodo: periodo,
        NumSerieFactura: row.num_serie_factura,
        FechaExpedicionFactura: fecha,
        DatosAdicionalesRespuesta: { MostrarSistemaInformatico: "S" },
        ...(page === undefined ? {} : { ClavePaginacion: page }),
      },
    );
    if (respuesta.registrosNoLeidos.length > 0)
      throw new Error("consulta returned a record that could not be read");
    const stored = respuesta.registros.find(
      (r) =>
        r.IDFactura.IDEmisorFactura === row.id_emisor_factura &&
        r.IDFactura.NumSerieFactura === row.num_serie_factura &&
        r.IDFactura.FechaExpedicionFactura === fecha,
    );
    const huella = stored?.DatosRegistroFacturacion.Huella;
    if (huella !== undefined) {
      const storedError =
        stored!.EstadoRegistro === "AceptadoConErrores"
          ? {
              codigo: stored!.CodigoErrorRegistro ?? null,
              mensaje: stored!.DescripcionErrorRegistro ?? null,
            }
          : null;
      const sistema = stored?.DatosRegistroFacturacion.SistemaInformatico;
      const comparison = {
        kind: "lookup-mismatch" as const,
        storedFingerprint: huella,
        storedSystem:
          typeof sistema === "object" && sistema !== null
            ? {
                taxId: "NIF" in sistema && typeof sistema.NIF === "string" ? sistema.NIF : null,
                softwareId:
                  "IdSistemaInformatico" in sistema &&
                  typeof sistema.IdSistemaInformatico === "string"
                    ? sistema.IdSistemaInformatico
                    : null,
                installation:
                  "NumeroInstalacion" in sistema && typeof sistema.NumeroInstalacion === "string"
                    ? sistema.NumeroInstalacion
                    : null,
              }
            : null,
      };
      if (huella !== row.huella) return { matched: false, storedError, comparison };
      if (typeof sistema !== "object" || sistema === null) return { matched: null, storedError };
      const original = fromRegistroRow(row).SistemaInformatico;
      const matched =
        "NIF" in sistema &&
        sistema.NIF === original.NIF &&
        "IdSistemaInformatico" in sistema &&
        sistema.IdSistemaInformatico === original.IdSistemaInformatico &&
        "NumeroInstalacion" in sistema &&
        sistema.NumeroInstalacion === original.NumeroInstalacion;
      return matched ? { matched: true, storedError } : { matched: false, storedError, comparison };
    }
    const next = respuesta.ClavePaginacion;
    if (respuesta.IndicadorPaginacion !== "S" || next === undefined) return UNSETTLED;
    const key = JSON.stringify(next);
    if (seenPages.has(key)) return UNSETTLED;
    seenPages.add(key);
    page = next;
  }
  return UNSETTLED;
}

const UNSETTLED = { matched: null, storedError: null } as const;

/**
 * The error-3000 duplicate cases:
 *
 *   - Route A (`duplicate_annulled` on an alta): AEAT's own copy of this identity is `Anulada`. This
 *     record can never become a confirmed accept under this identity, so it is refused with
 *     `fiscal.duplicado_anulado` rather than retrying forever.
 *   - Route B (all other duplicates): a consulta reads the record AEAT holds under this identity.
 *     A matching fingerprint and installation confirm our record. A mismatch is refused; missing
 *     evidence leaves the row pending, or a probe `detenido` for its next probe. An anulación
 *     belongs here because `Anulada` on a resent anulación is most likely AEAT holding that very
 *     anulación: the verifactu library's live preproduction check asserts that the final consulta
 *     "reports the invoice as `Anulado` with the cancellation record's hash" (`sources/README.md`;
 *     the "final cancelled-record consulta" stage in `scripts/live-aeat.mjs`), no recorded run of
 *     it is cited here, and the library's fake does the same.
 *
 * `resolveLines` makes Route B's consulta before this transaction opens; a failed one leaves this
 * record unknown, as missing evidence does.
 *
 * A conflict is `rechazado` with AEAT's code and opens a case. AEAT preproduction accepted, without
 * a warning, a successor of a record refused with 3000 for changed contents (design §7.1,
 * "Successor receipt, 2026-10-12 (W41s-1c …)"):
 * docs/superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md.
 */
async function handleDuplicate(
  tx: Transaction,
  row: DueRow,
  linea: RespuestaLinea,
  efectivo: EstadoEfectivo,
  lookup: Lookup | null,
  duplicateAcceptedWithErrors: boolean,
  csv: string | null,
  now: Date,
  result: CommittedCounts,
): Promise<void> {
  const annulled = efectivo === "duplicate_annulled";
  if (lookup !== null) {
    if ("failed" in lookup) {
      await awaitReadableAnswer(tx, row, csv, now, result, {
        ...answerOf(linea),
        lookupFailed: true,
      });
      return;
    }
    if (lookup.matched) {
      if (duplicateAcceptedWithErrors || lookup.storedError !== null) {
        // The line's own code is 3000. The stored copy's error is in the duplicate detail, which
        // AEAT may omit, or in the consulta; when neither names it, the case opens with no code.
        const detail = linea.RegistroDuplicado;
        const original =
          detail?.CodigoErrorRegistro !== undefined
            ? {
                codigo: detail.CodigoErrorRegistro,
                mensaje: detail.DescripcionErrorRegistro ?? null,
              }
            : (lookup.storedError ?? { codigo: null, mensaje: null });
        await settleAcceptedWithErrors(tx, row, original, csv, now, result);
        return;
      }
      await setEstado(tx, row.id, "aceptado", now, { csv, confirmadoEn: now });
      result.recordsAccepted += 1;
      return;
    }
    if (lookup.matched === null) {
      await awaitReadableAnswer(tx, row, csv, now, result, {
        ...answerOf(linea),
        lookupFailed: false,
      });
      return;
    }
  }
  const cause = annulled ? "fiscal.duplicado_anulado" : "fiscal.huella_divergente";
  await setEstado(tx, row.id, "rechazado", now, {
    csv,
    codigoError: linea.CodigoErrorRegistro ?? null,
    mensajeError: linea.DescripcionErrorRegistro ?? null,
    incidencia: true,
  });
  // As for a refusal: a probe that conflicts with its run's code lengthens the run that
  // `fiscal.refusals_repeated` already reports.
  if (row.probe === undefined || String(linea.CodigoErrorRegistro) !== row.probe.runCode) {
    await raiseIncident(tx, row, "error", new AppError(cause, { registroId: row.id }), now, result);
  }
  await openCase(tx, row, cause, linea, csv, now);
  await recordConflictEvidence(tx, {
    registroId: row.id,
    attempt: row.intentos,
    cause,
    evidence: {
      line: linea,
      csv,
      comparison: lookup === null ? { kind: "annulled" } : lookup.comparison,
    },
    now,
  });
  result.recordsHalted += 1;
}

function codeOf(error: unknown): string {
  return isAppError(error) ? error.code : "unknown";
}
