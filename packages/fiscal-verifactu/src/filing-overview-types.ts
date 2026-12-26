import type { ConflictCause } from "./conflict-types.js";
import type { EnvioState, FilingCaseCause } from "./filing-states.js";

/** Type-only imports: the browser bundle must take no database code from this file. */

export interface FilingProgress {
  counts: Record<EnvioState, number>;
  /** The generation time of the oldest record still `pendiente` or `enviando`. */
  oldestWaitingGeneratedAt: string | null;
  lastConfirmedAt: string | null;
}

export interface InvoiceIdView {
  IDEmisorFactura: string;
  NumSerieFactura: string;
  FechaExpedicionFactura: string;
}

export interface SystemView {
  taxId: string | null;
  softwareId: string | null;
  installation: string | null;
}

/** AEAT's reply line for a record, as stored. */
export interface ReplyLineView {
  IDFactura: InvoiceIdView;
  EstadoRegistro: string | null;
  CodigoErrorRegistro: number | null;
  DescripcionErrorRegistro: string | null;
  RegistroDuplicado: {
    EstadoRegistroDuplicado: string | null;
    CodigoErrorRegistro: number | null;
    DescripcionErrorRegistro: string | null;
  } | null;
}

export interface ComparisonView {
  kind: "annulled" | "lookup-mismatch";
  storedFingerprint: string | null;
  storedSystem: SystemView | null;
}

export interface ReplyEvidenceView {
  line: ReplyLineView;
  comparison: ComparisonView;
}

export interface LookupEvidenceView {
  invoice: InvoiceIdView;
  state: string;
  fingerprint: string | null;
  system: SystemView | null;
}

export interface ConflictObservationView extends ReplyEvidenceView {
  attempt: number;
  cause: ConflictCause;
  recordedAt: string;
}

export interface LookupObservationView extends LookupEvidenceView {
  recordedAt: string;
}

export interface FilingCaseView {
  /** A case is named by its record everywhere; no case id leaves the read model. */
  registroId: string;
  cause: FilingCaseCause;
  openedAt: string;
  evidence: { codigo: number | null; mensaje: string | null; csv: string | null };
  record: {
    tipoRegistro: string;
    idEmisorFactura: string;
    numSerieFactura: string;
    fechaExpedicionFactura: string;
    tipoFactura: string | null;
    importeTotal: string | null;
    cuotaTotal: string | null;
    /** Null on a cancellation, which carries no description. */
    descripcionOperacion: string | null;
    huella: string;
    anteriorHuella: string | null;
    fechaHoraHusoGenRegistro: string;
    numeroInstalacion: string;
  };
  submission: {
    estado: string;
    codigoError: string | null;
    mensajeError: string | null;
    enviadoEn: string | null;
  } | null;
  conflicts: ConflictObservationView[];
  lookups: LookupObservationView[];
  /** How many held records name this case as the one holding them. */
  heldBehind: number;
  /** The record's sale was cancelled in Waitron, and AEAT refused every version of its invoice
   * this box holds, each with a code and none as a duplicate (3000): AEAT never held that invoice.
   * The page's "nothing to fix" for it holds only while the `release-held-cancellation` remedy is
   * off (`record-remedy.ts`). */
  cancelledNeverHeld: boolean;
  /** The record's sale is the credit that cancelled a receipt made a full invoice
   * (`sales.credits_sale_id`). No corrective invoice corrects it; only a replacement replaces it,
   * and only once AEAT holds both that receipt and that full invoice (`receiptAndInvoiceHeld`). */
  receiptCredit: boolean;
  /** For a credit, AEAT holds both the receipt it cancelled and the full invoice made with it
   * (`./receipt-and-invoice-held.ts`). */
  receiptAndInvoiceHeld: boolean;
  /** AEAT refused every record of this record's sale filed under its invoice identity (each alta
   * version and any cancellation), none as a duplicate (3000): what a replacement's writer requires
   * (`refusedEveryRecordOf`, ./backend.ts). */
  everyFilingRefused: boolean;
  /** The record's sale corrects an invoice, no later sale issues it again, and its change is still
   * owed: a change of customer alone is not once the invoice has a replacement, which names them. */
  correction: boolean;
  /** For a credit, the numbers of the receipt it cancelled and of the full invoice made with it;
   * otherwise null. */
  creditOf: { receipt: string; invoice: string } | null;
  /** For a full invoice made from a receipt (`sale_reissues`), the number AEAT holds that receipt
   * under; otherwise null. */
  madeFromReceipt: string | null;
}

/** A record this box issued, or an invoice AEAT holds under this box's live series. */
export type ActiveConflictView = (
  { source: "record"; registroId: string } | { source: "series"; registroId: null }
) & {
  invoiceNumber: string;
  installationName: string;
  cause: ConflictCause;
  observedAt: string;
  evidence: ReplyEvidenceView | LookupEvidenceView | null;
};

/** AEAT holds this invoice under a series this box has retired, and this box did not issue it. */
export interface NotIssuedHereView extends LookupObservationView {
  seriesCode: string;
}

/** A new fiscal identity activated after an earlier one, other than by a handover or a producer
 * change: both relinquish the old machine in their approval. */
export interface IdentityChangeView {
  installationName: string;
  earlierInstallationName: string;
  /** The earlier identity's record with the highest chain position that this box holds, if any. */
  lastHeldInvoice: { numSerieFactura: string; fechaExpedicionFactura: string } | null;
  /** A label only: no clock reading decides which changes are listed or their order. */
  activatedAt: string;
}

export interface MissingHistory {
  notIssuedHere: NotIssuedHereView[];
  identityChanges: IdentityChangeView[];
}

export interface FilingOverview {
  readAt: string;
  progress: FilingProgress;
  /** The newest open cases first, at most the read's limit. */
  cases: FilingCaseView[];
  totalCases: number;
  heldWithoutCase: number;
  activeConflicts: ActiveConflictView[];
  /** Scoped to the venue's taxpayer and this database's environment; empty when either is unset. */
  missingHistory: MissingHistory;
}

/** The box's own day, as a replacement corrective issued now is dated. */
export interface BoxToday {
  /** `YYYY-MM-DD` in the venue's zone. */
  day: string;
  /** The venue's offset east of UTC at the box's reading. */
  offsetMinutes: number;
}

/** The answer of `GET /management-api/fiscal-filing`. */
export interface FilingOverviewAnswer extends FilingOverview {
  warnings: FilingWarnings;
  /** Null when this box issues no records here, or when the venue does not list this box or its
   * time zone, venue row or settings cannot be read — each of those logged as
   * `fiscal.filing_day_unread`. Any other error fails the read. */
  today: BoxToday | null;
  filing: boolean;
  awaitingCertificate: boolean;
}

export interface WarnedRecordView {
  numSerieFactura: string;
  fechaExpedicionFactura: string;
  tipoRegistro: string;
  /** Its sending state now; null when it has none. */
  estado: string | null;
}

export interface ReplyMismatchView {
  detectedAt: string;
  csv: string | null;
  /** The records sent, in the order sent. */
  sent: WarnedRecordView[];
  /** AEAT's lines, in AEAT's order. */
  lines: {
    numSerieFactura: string;
    fechaExpedicionFactura: string;
    tipoOperacion: string | null;
    estado: string | null;
    codigo: number | null;
    mensaje: string | null;
  }[];
}

export interface RecordWarningView {
  detectedAt: string;
  kind: "totals" | "flagged";
  fields: string[];
  codes: string[];
  /** Null unless exactly one record of the sale was generated at that second. */
  record: WarnedRecordView | null;
}

/** What one month's check left not checked; `month` is `YYYY-MM`. */
export type NotCheckedEntry =
  /** The invoices named, cut at 20 with how many more. */
  | { month: string; numbers: string }
  /** How many records name no invoice. */
  | { month: string; unplaced: true; count: number };

export interface FilingWarnings {
  replyMismatches: ReplyMismatchView[];
  recordWarnings: RecordWarningView[];
  /** Omitted when every month was checked in full. */
  notChecked?: NotCheckedEntry[];
  /** Open alerts of the other three codes, listed or not, and every `notChecked` line. */
  total: number;
}
