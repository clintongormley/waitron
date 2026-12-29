// Side-effect import: makes TypeScript augment the real "@waitron/shared" module rather than
// declare a fresh ambient module of the same name.
import "@waitron/shared";
import type { CreditAdmission } from "@waitron/fiscal";

export type Operacion = "Alta" | "Anulacion";

/** What one month's check left not checked; `month` is `YYYY-MM`. */
export type NotCheckedEntry =
  /** `numbers` is what the alert shows: the first of `invoices`, with how many more. */
  | { month: string; numbers: string; invoices: string[] }
  /** How many records name no invoice, counting as one each page that says it holds data and gives no
   * record; `pages` is how many of `count` are such pages, left out when none is. */
  | { month: string; left: "unplaced"; count: number; pages?: number };

/** An invoice as AEAT's `IDFactura` names it; the date is `DD-MM-YYYY`. */
export interface FacturaParams {
  idEmisorFactura: string;
  numSerieFactura: string;
  fechaExpedicionFactura: string;
}

/** One line of AEAT's reply as it arrived; `tipoOperacion` is its raw operation text. */
export interface LineaParams extends FacturaParams {
  refExterna: string | null;
  tipoOperacion: string | null;
  estado: string | null;
  codigo: number | null;
  mensaje: string | null;
}

/** This package's codes, added to the shared registry by declaration merging (see the design note
 * atop packages/shared/src/errors.ts). */
declare module "@waitron/shared" {
  interface ErrorParams {
    "fiscal.certificate_diagnosis_busy": Record<string, never>;
    "fiscal.certificate_diagnosis_unavailable": Record<string, never>;
    /** Keep these params identical to `apps/server/src/errors.ts` so the server can merge both declarations. */
    "credentials.unusable": { purpose: string; field: string };
    /** Keep these params identical to `apps/server/src/errors.ts` so the server can merge both declarations. */
    "bill.reopened": { workingOrderId: string };

    /**
     * Thrown by ./provisioning-secret.ts for a malformed AEAT-cert blob, and by ./venue-fields.ts
     * for operator-typed fiscal text that would build a record AEAT cannot accept. Names the
     * offending field, never its value. Declared with identical params in
     * `apps/server/src/errors.ts`, like `credentials.unusable` above.
     */
    "setup.request_invalid": { field: string };
    "setup.certificate_refused": {
      field: string;
      reason: string;
      certificateTaxId?: string;
      taxId?: string;
    };

    /**
     * A restore or standby reservation rejects a base over `MAX_BASE_CODE_LENGTH`, leaving room
     * within the 60-character `NumSerieFactura` cap for `-<installation number>/<counter>` with
     * ten digits each.
     */
    "series.code_too_long": { code: string };

    "sif.not_registered": { nodeId: string };

    "sif.id_sistema_invalid": { value: string; maxLength: number };

    "sif.reservation_invalid": { reason: string };
    "sif.allocation_invalid": {
      reason: string;
      recoveryUrl?: string;
      allowedFromMs?: number;
      remainingMs?: number;
      recheckInMs?: number;
    };
    /** A throwaway allocation was asked for where an environment is not exactly "preproduction"
     * (`environment` describes the first such value), or none was named (`"none"`). Thrown by
     * ./throwaway-allocation.ts before any key is made. */
    "sif.throwaway_allocation_refused": { environment: string };
    /** A production start has no software producer settings (./software-identity.ts). */
    "sif.producer_unset": { environment: string };
    /** A producer setting fails Veri*Factu's own check (./software-identity.ts). Names the
     * setting, never its value. */
    "sif.producer_invalid": {
      setting: "WAITRON_PRODUCER_NAME" | "WAITRON_PRODUCER_TAX_ID";
      reason: "too_long" | "wrong_length" | "check_failed" | "rejected";
    };
    /** A production node's open chain was filed under another producer's tax number, and no upgrade's
     * note names the change (./producer-change.ts). */
    "sif.producer_changed": Record<string, never>;
    /** A new installation for a changed producer cannot open yet (./identity-change.ts). */
    "sif.identity_change_waiting": { reason: string };

    /**
     * Thrown by `appendToChain` (./chain.ts) once `MAX_APPEND_ATTEMPTS` attempts have each lost a
     * unique-key race. Distinct from `chain.verification_failed`: "the chain could not be extended
     * right now" (retry the sale) is not "a stored link does not match its own huella" (a tamper
     * or corruption alarm).
     */
    "chain.append_contention": { nodeId: string; attempts: number };

    /** Thrown from `appendToChain` (./chain.ts) before anything is written, and from the backend's
     * `refuseNewIssuance`, when a membership chart is held and does not name `nodeId` the serving
     * primary. */
    "fiscal.chain_handed_over": { nodeId: string };
    /** `recordVoid` found the sale's receipt on another chain (another box's, or an earlier
     * installation's on this box) with no answer from AEAT yet. */
    "fiscal.original_unanswered": { saleId: string };
    /** `recordVoid` found a version of the sale's receipt that no later version replaced refused
     * by AEAT, with any code or none. */
    "fiscal.original_refused": { saleId: string };
    /** `recordCredit` (./credit-record.ts) found the receipt `saleId`, the one being credited,
     * not admitted for a credit, for `reason`. */
    "fiscal.credit_not_admitted": {
      saleId: string;
      reason: Extract<CreditAdmission, { eligible: false }>["reason"];
    };

    /**
     * Params carry the offending field names and issue codes — never the offending
     * values. The shared error boundary writes params into `waitron.log`, which the
     * unauthenticated recovery page's report gives anyone on the venue's LAN
     * (`apps/server/src/start-failure-report.ts`), so an operator's data must never travel here.
     */
    "fiscal.return_invalid": { reason: string };
    "bill.returned_payment_conflict":
      | { ids: string[]; lines: unknown[]; more: number; overflow: boolean }
      | {
          document: "receipt" | "invoice";
          old: "payment" | "refund";
          invoice: string;
          taken: string;
          finished: string;
          hasFinished: boolean;
          pending: string;
          orderId: string;
        };
    "fiscal.return_record_clash": Record<string, never>;
    "fiscal.return_clock_ahead": { recordAt: string; clockAt: string };
    /** An incident: an old box's refund of `amount` on `invoice` came back still waiting, and this
     * box will not correct it. */
    "bill.returned_refund_uncorrected": {
      invoice: string;
      amount: string;
      receipt: boolean;
      orderId: string;
    };
    "fiscal.record_invalid": { fields: string[]; codes: string[] };
    "fiscal.record_already_corrected": { registroId: string };
    "fiscal.remedy_invalid": { registroId: string };
    /** `priorOutcome` is set when the kind is on but its reach to that outcome is not. */
    "fiscal.remedy_disabled": { kind: string; priorOutcome?: "accepted-with-errors" };
    "fiscal.remedy_request_invalid": Record<string, never>;
    /** A replacement's day of the sale must be a `YYYY-MM-DD` calendar day no later than the
     * replacement's own issue day or the refused invoice's date, and not before that issue day
     * twenty years back. */
    "fiscal.operation_date_invalid": { field: "operationDate" };
    /** A fix re-files the same invoice, so its rates, bases, VAT, total and a corrective's
     * `ImporteRectificacion` stay as filed; an amount error takes a corrective invoice. */
    "fiscal.remedy_amount_changed": {
      registroId: string;
      field: "breakdown" | "taxTotal" | "total" | "correctionAmounts";
    };
    /** The issuer's name is printed on the invoice, so changing it takes a corrective invoice. */
    "fiscal.remedy_issuer_changed": { registroId: string };
    /** A correction record re-sends the same invoice, so it keeps its invoice type, recipients,
     * correction type and the invoices it corrects or replaces; changing or removing any of them
     * takes a corrective invoice. */
    "fiscal.remedy_printed_fact_changed": {
      registroId: string;
      field:
        | "invoiceType"
        | "recipients"
        | "correctionType"
        | "correctedInvoices"
        | "substitutedInvoices";
    };
    /** A fix re-files the same invoice, so each breakdown line keeps its filed tax type, regime and
     * taxed, not-subject or exempt class. */
    "fiscal.remedy_class_changed": {
      registroId: string;
      field: "taxType" | "regime" | "operationClass" | "exemption";
      line: number;
    };
    "fiscal.fingerprint_mismatch": Record<string, never>;

    /**
     * `attemptAppend` (./chain.ts) wrote a record whose stated totals disagree with its own VAT
     * breakdown. NEVER thrown — AEAT accepts such a record, so refusing the sale would block a
     * record the authority would have taken; built only to hand its `.code`/`.params` to
     * `recordIncident`. Params never carry the amounts (see `fiscal.record_invalid`).
     */
    "fiscal.record_totals_disagree": { fields: string[]; codes: string[] };

    /**
     * `attemptAppend` (./chain.ts) wrote a record that `validate` warned about for a reason other
     * than its totals — one AEAT accepts but reports back. Never thrown; params as
     * `fiscal.record_totals_disagree`.
     */
    "fiscal.record_flagged": { fields: string[]; codes: string[] };

    /**
     * `./drain.ts`'s `applyOutcome`: AEAT rejected this record outright. Constructed, never thrown —
     * only built to hand its `.code`/`.params` to `recordIncident`. `registroId` is there because
     * `incidents` has no foreign key back to `verifactu_records`; it is the only traceback from
     * an incident row to its record, and every code below that carries one uses the same name.
     */
    "fiscal.registro_rechazado": {
      registroId: string;
      codigo: number | null;
      mensaje: string | null;
    };

    /**
     * `./drain.ts`'s `setAside`: a cancellation whose original AEAT refused, set aside
     * (`retenido`) and never sent. Raised as an `error` incident beside its filing case.
     */
    "fiscal.anulacion_retenida": { registroId: string };

    /**
     * `./drain.ts`'s `settleAcceptedWithErrors` and `./reconcile.ts`'s lost-acknowledgement path:
     * AEAT holds this record accepted with errors, as its reply line, the duplicate detail of a
     * re-sent record (3000) or AEAT's consulta says. `codigo`/`mensaje` are the stored copy's own
     * error, not the duplicate reply's 3000. A warning: the record counts as accepted, but a human should still see
     * why AEAT flagged it.
     */
    "fiscal.aceptado_con_errores": {
      registroId: string;
      codigo: number | null;
      mensaje: string | null;
    };

    /**
     * `./drain.ts`: whether AEAT stored this record is unknown — its reply line has a missing or
     * unrecognised status; the line is a duplicate (error 3000) whose lookup failed or did not
     * settle whose record AEAT holds; or the reply gave no line that can be trusted to be this
     * record's. A warning: the record waits for a later send. `estado` is the line's raw status
     * text; `csv` is the envío's, kept because AEAT never returns it again. `lookupFailed` is
     * present only when a duplicate lookup ran: `true` when it failed or its answer held a record
     * that could not be read, `false` when it answered without settling it.
     *
     * Lines are paired with records by position. `operacionEnviada` and `identidadEnviada` (the
     * operation and invoice this record was sent as) are present only for the third cause, and
     * `estado`, `codigo` and `mensaje` are then `null`, since the line may describe another
     * record. With them comes either `lineaRespuesta`, the line at this record's position, when
     * it carries another reference or none, names another invoice, or names another operation; or
     * `lineasEnRespuesta`, the reply's line count, when that differs from the number of records
     * sent (the lines themselves are in `fiscal.respuesta_descuadrada`).
     */
    "fiscal.estado_desconocido": {
      registroId: string;
      estado: string | null;
      codigo: number | null;
      mensaje: string | null;
      csv: string | null;
      lookupFailed?: boolean;
      operacionEnviada?: Operacion;
      identidadEnviada?: FacturaParams;
      lineaRespuesta?: LineaParams;
      lineasEnRespuesta?: number;
    };

    /**
     * `./drain.ts`'s `persistResponse`: AEAT answered an envío with a different number of lines
     * than records sent, so no line was applied and each record is `fiscal.estado_desconocido`.
     * Constructed, never thrown. A warning raised on the sale of the envío's first record;
     * `registroIds` are the envío's records in the order sent, `csv` is the envío's, and
     * `lineasRespuesta` the reply's lines in AEAT's order. While one is open for that sale,
     * `incidents_open_dedup` stores no other, so a later mismatched reply to an envío whose first
     * record belongs to the same sale (that record again, or the sale's cancellation) keeps none of
     * its lines.
     */
    "fiscal.respuesta_descuadrada": {
      registroIds: string[];
      csv: string | null;
      lineasRespuesta: LineaParams[];
    };

    /**
     * `./drain.ts`'s `handleDuplicate` (error 3000): AEAT's own copy of this identity is `Anulada`,
     * and the record is a sale, or a cancellation the lookup did not match to the record AEAT
     * holds. The record is refused and a filing case opened. No `codigo`/`mensaje` params: they
     * would only ever repeat 3000.
     */
    "fiscal.duplicado_anulado": { registroId: string };

    /**
     * `./drain.ts`'s `routeB` (error 3000): AEAT's stored `Huella` for this identity differs from
     * ours — a genuine identity collision, not a resubmission of our own record. Refused like
     * `fiscal.duplicado_anulado` above, and carries no `codigo`/`mensaje` for the same reason.
     */
    "fiscal.huella_divergente": { registroId: string };

    /**
     * `./reconcile.ts`: a record we believe AEAT accepted that AEAT's period consulta has no trace
     * of. Constructed, never thrown.
     *
     * The `IDFactura` triple (`fechaExpedicionFactura` in AEAT's `DD-MM-YYYY` form) rides in these
     * params because the regime-neutral `ReconcileMismatch` carries no Veri*Factu identity, and an
     * operator needs the exact invoice identity to look the record up at AEAT.
     */
    "fiscal.reconcile_no_trace": {
      registroId: string;
      idEmisorFactura: string;
      numSerieFactura: string;
      fechaExpedicionFactura: string;
    };

    /**
     * `./reconcile.ts`: a record we believe accepted that AEAT reports as `AceptadoConErrores`. A
     * WARNING, and a separate code from `fiscal.reconcile_drift_anulada` rather than one code with
     * the state as a param, because the two need different severities and operator responses.
     */
    "fiscal.reconcile_drift_errores": {
      registroId: string;
      idEmisorFactura: string;
      numSerieFactura: string;
      fechaExpedicionFactura: string;
    };

    /**
     * `./reconcile.ts`: a record we believe accepted that AEAT reports as `Anulado` — the authority
     * holds as annulled a record our books count live. An error an operator must resolve.
     */
    "fiscal.reconcile_drift_anulada": {
      registroId: string;
      idEmisorFactura: string;
      numSerieFactura: string;
      fechaExpedicionFactura: string;
    };

    /** `./reconcile-not-checked.ts`: Waitron could not fully check a month against AEAT's list. */
    "fiscal.reconcile_not_checked": { periods: NotCheckedEntry[] };

    /**
     * `./drain.ts`'s `claimBatch`: a registro's own stamped `entorno` disagrees with the draining
     * host's `DrainDeps.environment`. Constructed, never thrown. Never retried with backoff —
     * resubmitting cannot fix a configuration fact, and submitting a pre-production record to the
     * real AEAT is unrecoverable, so the row stays `pendiente` until `WAITRON_ENV` is corrected.
     */
    "fiscal.environment_mismatch": {
      registroId: string;
      recordEnvironment: string;
      hostEnvironment: string;
    };

    /**
     * `./drain.ts`'s `claimBatch`: a registro with no `entorno` at all. A separate code rather than
     * defaulting to "assume production": guessing which deployment an unstamped row belongs to is
     * what this guard exists to avoid.
     */
    "fiscal.environment_unknown": { registroId: string; hostEnvironment: string };

    /**
     * Thrown by `VerifactuBackend.recordCorrection` (./backend.ts) when a correction by differences,
     * or a restatement, has no record type under `correctionRecordType` (./correction-record-type.ts): an `F1`, or an
     * `R4` by replacement, is corrected only naming a customer (an `R1` for an article 80 reason, an
     * `R4` otherwise), an `F2`, or an `R5` by replacement, only naming none, and any other
     * original never. Filing the wrong rectificativa is
     * unrepairable, so this refuses rather than mis-types it. Also thrown, with `replaces: true`, for a replacement
     * unless AEAT refused every record Waitron stored of the original, none with code `3000`, and
     * the original is an `F1` replaced naming a customer (an `R4`) or an `F2` replaced naming none
     * (an `R5`). A full invoice's replacement is an `R4` (AEAT's FAQ: «Cuando se haya consignado
     * erróneamente algún dato no monetario de la factura»;
     * docs/compliance/research/2026-11-06-adviser-clock.md); that a wrong date is such a detail is
     * Waitron's reading. `tipoFactura` is the original's type. Thrown with `reason:
     * "restated_figures_invalid"` by `restatementFields`, and with `reason:
     * "filed_figures_unreadable"` or `"replaced_figures_differ"` by `restatementFor`, as their
     * docs in ./restatement-record.ts state. Thrown by `recordCorrection` with `reason:
     * "named_version_unrelated"` when the version a corrective names (`rectifiesSaleId`) is
     * neither the invoice it corrects nor a restatement of that invoice, and `reason:
     * "named_version_superseded"` when a sale other than the corrective restates that version,
     * so it is no longer the invoice's latest; a replacement naming the original it replaces is
     * exempt. A correction issued again (`repeats`) is exempt from both, and is refused with no
     * `reason` unless AEAT refused every record Waitron stored of the one it repeats, none with
     * code `3000`. Thrown by `recordCorrection` with `reason: "reason_differs_from_sale"` when the
     * reason it is asked to file is not the `correction_reason` stored on the corrective's sale.
     */
    "fiscal.correction_unsupported": {
      saleId: string;
      tipoFactura: string;
      replaces?: true;
      reason?:
        | "restated_figures_invalid"
        | "replaced_figures_differ"
        | "filed_figures_unreadable"
        | "named_version_unrelated"
        | "named_version_superseded"
        | "reason_differs_from_sale";
    };

    /** Invalid identity with a non-ES postal country and neither document field supplied. */
    "fiscal.foreign_recipient_unsupported": { countryCode: string };

    /** `recordCaseEvent` (./filing-cases.ts) was handed a record id with no filing case. */
    "filing_case.not_found": { caseRegistroId: string };

    /**
     * `recordCaseEvent`: an event already stored under this `actionKey` says something different, so
     * the call is not a retry of it and cannot be recorded under that key.
     */
    "filing_case.action_mismatch": { caseRegistroId: string; actionKey: string };

    /** `recordCaseEvent`: the case already has its one resolution, recorded under another key. */
    "filing_case.already_resolved": { caseRegistroId: string };

    /**
     * `recordCaseEvent`: a note named a corrective record, or a resolution named the case's own
     * record as its corrective one.
     */
    "filing_case.remedy_invalid": { caseRegistroId: string; remedyRegistroId: string };

    /**
     * An ongoing-alert code from ./submission-alerts.ts, never thrown: `count` records are still
     * waiting to reach AEAT and `hours` is the oldest one's age. `codigo` is AEAT's own fault with it.
     */
    "fiscal.submission_delayed": { count: number; hours: number; faulted?: true; codigo?: string };

    /**
     * An ongoing-alert code from ./submission-alerts.ts, never thrown: `count` records have stopped
     * submitting (`verifactu_submissions.estado = detenido`).
     */
    "fiscal.submission_stopped": { count: number };

    /**
     * The same ongoing check: `count` filing cases (./filing-cases.ts) have no resolution yet. Never
     * thrown.
     */
    "fiscal.filing_cases_open": {
      count: number;
      registroId?: string;
      openCaseRecordIds?: string[];
    };

    /**
     * The same ongoing check, one per chain: AEAT refused `count` records of the chain in a row
     * with the code `codigo`, and the chain's next records are held (./drain.ts,
     * `SAME_CODE_REFUSAL_LIMIT`). Never thrown.
     */
    "fiscal.refusals_repeated": { codigo: string; count: number };

    /**
     * An ongoing-alert code from ./certificate-alerts.ts, never thrown: the node's AEAT certificate
     * ends on the venue-local day `date`, `days` calendar days away.
     */
    "fiscal.certificate_expiring": { days: number; date: string };

    /**
     * The same ongoing check: the node's AEAT certificate ended on the venue-local day `date`.
     * Never thrown.
     */
    "fiscal.certificate_expired": { date: string };

    /**
     * Raised as an ongoing alert by `apps/server/src/alert-sources.ts`, and thrown by the Retry now
     * route (./routes.ts) while the box waits for its certificate. No params: a plain on/off fact.
     */
    "fiscal.awaiting_certificate": Record<string, never>;

    /** Thrown by the Retry now route (./routes.ts) on a box that does not file records now. */
    "fiscal.not_filing": Record<string, never>;

    /**
     * Thrown inside `mtlsFetch` (./aeat-transport.ts) on a redirect to `page`, erro4011.html (certificate
     * not verified) or erro4033.html (none arrived): docs/compliance/first-aeat-contact.md, 2026-11-25.
     * Also the ongoing alert from ./certificate-alerts.ts, never thrown with `date`: AEAT first
     * refused the vault's certificate on the venue-local day `date`.
     */
    "fiscal.certificate_not_accepted": { page: string } | { date: string };

    /** `installCertificate` (./certificate-install.ts): another install changed the vault after the
     * dialog read the card. */
    "fiscal.certificate_changed": Record<string, never>;

    /** `installCertificate`: a malformed request body. Names the field, never its value. */
    "fiscal.certificate_request_invalid": { field: string };

    /**
     * `refuseBeforeFirstIssueDate` (./first-issue-date.ts): the box's clock reads a date before
     * 28-10-2024, the earliest FechaExpedicionFactura `@waitron/verifactu` accepts (its
     * `FECHA_EXPEDICION_BEFORE_MINIMUM`). `clockAt` is the reading's instant, ISO 8601, and
     * `offsetMinutes` its offset, in which the date was judged.
     */
    "clock.unusable": { clockAt: string; offsetMinutes: number };

    /**
     * Recorded, never thrown, by `recordCorrected` (./clock-corrected-incident.ts) for each step of the
     * box's clock, and for a `setup` step by the server at the venue's first full start that is
     * neither a mirror nor fenced.
     * `confirmationId` is the step's confirmation, null when the step was not verified (`verified`
     * false, `unverified` true), its source is `setup`, or Live received the step from Preparation. `person` is the administrator's or staff member's
     * display name, and `deviceId` and `device` the till's id and label when the reading came from
     * one, else null. `before` and `after` are ISO 8601 instants, each with its own offset;
     * `stepMs` the measured step, `direction` its sign. `byAdmin` and `byStaff` say which person
     * confirmed. A `setup` step was made from the setup or restore page before the venue existed
     * and raised at its first full start that is neither a mirror nor fenced: `bySetupAdmin` when
     * `person` names the administrator, `bySetup` when it names nobody.
     */
    "clock.corrected": {
      confirmationId: string | null;
      source: "admin" | "staff" | "setup";
      person: string | null;
      deviceId: string | null;
      device: string | null;
      before: string;
      beforeOffsetMinutes: number;
      after: string;
      afterOffsetMinutes: number;
      stepMs: number;
      direction: "forward" | "back";
      verified: boolean;
      unverified: boolean;
      byAdmin: boolean;
      byStaff: boolean;
      bySetup?: true;
      bySetupAdmin?: true;
    };

    /** A declaration's text holds a `‹…›` slot nothing fills; `slot` is the slot, brackets included. */
    "declaration.slot_unfilled": { slot: string };
    /** A declaration still carries `release-blocker` lines; `count` is how many. */
    "declaration.release_blocked": { count: number };
    /** A declaration's 1.a, 1.b, 1.e or 1.f differs from `SOFTWARE_IDENTITY`, or its 1.c is missing or differs from the version; `item` is e.g. `1.b`. */
    "declaration.disagrees": { item: string };
    /** A `- ` line of `declarations/functions.md` has no ` — ` route; `line` is 1-based. */
    "declaration.functions_malformed": { line: number };
    /** A declaration's signing date is not a calendar date written `YYYY-MM-DD`, in the year 1000 or later; `date` is as given. */
    "declaration.date_invalid": { date: string };
    /** A declaration's item 1.l) signing date is not words `spanishDate` writes; `line` is the words after its last `: ` (the whole bullet when it has none), without a closing full stop; `""` when there is no 1.l) bullet. */
    "declaration.date_unreadable": { line: string };
    /** The `declaration` command refused its arguments; `argument` is the subcommand as given (`""` for none), the option at fault (such as `--place` or `-x`), or a stray argument. */
    "declaration.argument_invalid": { argument: string };
    /** A release's declaration folder already holds files, so it was left as it was; `folder` is its path as given. */
    "declaration.folder_not_empty": { folder: string };
    /** A producer value given to the declaration holds a line break or control character; `field` names it, never its value. */
    "declaration.producer_invalid": { field: "name" | "taxId" | "address" };
  }
}
