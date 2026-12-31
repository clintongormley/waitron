import type { KeyRing } from "@waitron/credentials";
import type { Database, DeploymentEnvironment, Transaction } from "@waitron/db";
import type { NodeId, OutputLanguage } from "@waitron/shared";
import type { DrainResult, FiscalBackend } from "./backend.js";
import type { TrustedClock } from "./clock.js";

/** What a host supplies to build the sale-path backend. */
export interface FiscalBackendDeps {
  readonly db: Database;
  readonly clock: TrustedClock;
  /** Which deployment this host is — the value a regime stamps on what it records. */
  readonly environment: DeploymentEnvironment;
}

/** A minimal generic log sink so a regime's duty need not import apps/server's Logger. */
export type FiscalDutyLog = (
  level: "info" | "warn" | "error",
  event: string,
  fields?: Record<string, unknown>,
) => void;

/** An answer the regime could not read. Neither field holds any of the authority's own text. */
export interface UnreadableReply {
  /** `fiscal.unreadable_reply.<request>.<reason>`: the same for every answer of the same form. */
  readonly code: string;
  /** Searches the whole answer, and keeps it in memory: call it at once, for a new `code` only. */
  readonly lines: () => readonly string[];
}

/** What a host injects to run one runtime submission pass. The module owns its transport; the host
 * owns the vault ring, the deployment identity, and the retry cadence. */
export interface FiscalDutyDeps {
  readonly db: Database;
  readonly ring: KeyRing;
  readonly environment: DeploymentEnvironment;
  readonly skipRetryMs: number;
  /** Only the isolated, explicitly requested setup submission can bypass retry delays and the AEAT wait. */
  readonly setupSample?: {
    unavailable: () => void;
    refused: (code: string, message: string | null) => void;
    /** Told why the send gave no answer about the invoice itself, also beside the two above. */
    failed?: (failure: FiscalSampleFailure) => void;
    /** Once aborted, a send still waiting for its answer is given up. */
    signal?: AbortSignal;
  };
  readonly observeTestReply?: (reply: { status: number; receivedAt: string; body: string }) => void;
  readonly log?: FiscalDutyLog;
  /** Told each reason an answer could not be read, before the answer is handed on. A promise it
   * returns is not awaited, and its failures are swallowed: it logs its own. */
  readonly reportUnreadableReply?: (reply: UnreadableReply) => void | Promise<void>;
  /** Once aborted, a running drain claims no further batch. */
  readonly signal?: AbortSignal;
}

export type FiscalSampleFailure = Pick<FiscalCertificateAnswer, "reason" | "details">;

export interface FiscalCertificateAnswer {
  readonly outcome: "installed" | "refused";
  readonly reason: string;
  readonly field?: string;
  readonly details?: Readonly<Record<string, string | number>>;
}

export interface FiscalCertificateReminder {
  subject: string;
  text: string;
  notice: {
    language: OutputLanguage;
    timeZone: string;
    expiresAt: string;
    facts: { date: string } & ({ stage: "due"; daysLeft: number } | { stage: "expired" });
  };
}

/** Told in the caller's lock or transaction that the authority has accepted the installed certificate
 * for the saved tax ID; never of any other answer. */
export type CertificateAccepted = (
  tx: Transaction,
  held: { revision: string | null; taxId: string },
) => Promise<void>;

export interface FiscalCertificateSeat {
  /** The card, as JSON of which the host reads only `revision`: it tells one certificate from another,
   * and is null when none is held. One transaction; `authorize` runs first in it.
   * When `authorize` is null, for a caller that let the person in, nothing is locked or written.
   * A stored file is opened only once the transaction has ended. */
  read(
    deps: {
      db: Database;
      ring: KeyRing;
      nodeId: string;
      authorize: ((tx: Transaction) => Promise<void>) | null;
      nameOf(tx: Transaction, personId: string): Promise<string | null>;
    },
    now: Date,
  ): Promise<Readonly<Record<string, unknown>> & { readonly revision?: string | null }>;
  /** Says whose certificate a file holds, as JSON the host passes on unread. It asks the authority
   * nothing and writes nothing. `authorize` runs before the file is opened. Aborting `signal`
   * rejects. */
  readFile?(
    deps: {
      db: Database;
      nodeId: string;
      environment: DeploymentEnvironment;
      signal: AbortSignal;
      authorize(tx: Transaction): Promise<unknown>;
    },
    body: unknown,
    now: Date,
  ): Promise<Readonly<Record<string, unknown>>>;
  /** Every check, then one write; a refusal is an answer, not a throw. Throws only for the request
   * itself. `authorize` runs in the read before anything leaves the box, and again in the write. */
  install(
    deps: {
      db: Database;
      ring: KeyRing;
      nodeId: string;
      environment: DeploymentEnvironment;
      authorize(tx: Transaction): Promise<{ personId: string }>;
      log?: FiscalDutyLog;
      /** Read after AEAT answers and again in the write; `now` is when the request began. */
      clock?: () => Date;
      accepted?: CertificateAccepted;
    },
    body: unknown,
    now: Date,
  ): Promise<FiscalCertificateAnswer>;
  /** Checks the stored certificate and itself writes nothing. `authorize` runs before the check and after
   * it, `clock` once the authority accepts. Aborting `signal` before the second `authorize` rejects. */
  validate?(
    deps: {
      db: Database;
      ring: KeyRing;
      nodeId: string;
      environment: DeploymentEnvironment;
      signal: AbortSignal;
      authorize(tx: Transaction): Promise<unknown>;
      clock(): Date;
      accepted?: CertificateAccepted;
    },
    body: unknown,
    now: Date,
  ): Promise<{ readonly reason: string; readonly date?: string; readonly unrecorded?: true }>;
  /** Asks the authority whether a file, or the installed certificate when the body carries none, may
   * file for a name and tax ID that need not be the saved ones. It writes nothing itself; an accepted
   * answer is kept in memory for that person, for 15 minutes. `authorize` runs before the file is
   * opened, and answers the tidied, checked name and tax ID. Aborting `signal` rejects.
   * With `sample`, outside production, the question is a trial document the host files with the
   * authority's test service from a database of its own; aborting `signal` does not end it. */
  check?(
    deps: {
      db: Database;
      ring: KeyRing;
      nodeId: string;
      environment: DeploymentEnvironment;
      signal: AbortSignal;
      authorize(tx: Transaction): Promise<{ personId: string; legalName: string; taxId: string }>;
      clock(): Date;
      accepted?: CertificateAccepted;
      sample?(asked: {
        legalName: string;
        taxId: string;
        /** As `provisioningSecret` takes it. */
        secret: unknown;
      }): Promise<{
        status: "accepted" | "rejected" | "uncertain";
        rejectionCode?: string | null;
        failure?: FiscalSampleFailure;
      }>;
    },
    body: unknown,
    now: Date,
  ): Promise<{ reason: string; field?: "taxId"; date?: string; nameBound?: true }>;
  /** Opens a file to install and finds the accepted answer `check` kept for it, asking the authority
   * nothing; it throws when they do not fit `asked`. The caller runs `write` in its own transaction,
   * before its other writes, where it can still throw, and `committed` once that has committed. An
   * undefined `certificate` is a new tax ID saved without a file: `write` then only throws, unless
   * no certificate is installed or the installed one was accepted for it. */
  prepareSave?(
    deps: {
      db: Database;
      ring: KeyRing;
      nodeId: string;
      clock(): Date;
      log?: FiscalDutyLog;
      accepted?: CertificateAccepted;
    },
    asked: { personId: string; legalName: string; taxId: string },
    certificate: unknown | undefined,
  ): Promise<{ write(tx: Transaction, personId: string): Promise<void>; committed(): void }>;
  /** Remembers that the authority did not accept a certificate, for the card to say. */
  refusal?: {
    /** Names the certificate of the newest install that `nodeId` finds, or null; `mark` takes it. */
    installed(tx: Transaction, nodeId: string): Promise<string | null>;
    mark(tx: Transaction, certificate: string, at: Date): Promise<void>;
    clear(tx: Transaction): Promise<void>;
  };
  /** AEAT's refusal of, and the ongoing expiry alerts for, the newest certificate install on
   * `nodeId` or any box it took over from, read in `tx`. */
  alerts(
    tx: Transaction,
    deps: { nodeId: string },
    now: Date,
  ): Promise<
    readonly {
      key: string;
      code: string;
      params: Readonly<Record<string, unknown>>;
      severity: "warning" | "error";
      since: string | null;
      screen?: string;
    }[]
  >;
  reminders: {
    queue(
      tx: Transaction,
      deps: { nodeId: string },
      personIds: readonly string[],
      now: Date,
    ): Promise<number>;
    current(tx: Transaction, nodeId: string): Promise<string | null>;
    word(input: {
      params: Readonly<Record<string, unknown>>;
      language: OutputLanguage;
      now: Date;
    }): FiscalCertificateReminder;
  };
}

/** What the outbox holds, as the Box status page shows it. */
export interface FiscalOutboxState {
  /** The box's clock at the start of the pass whose send the authority last accepted, with or
   * without errors; null if it never has. */
  readonly lastAcceptedAt: string | null;
  /** Records waiting for their next send: not one being sent or set aside. */
  readonly waiting: number;
}

/** A module that fills this also mounts `POST /management-api/fiscal-outbox/retry`: the Box status
 * page draws Retry now whenever `read` answers. */
export interface FiscalOutboxSeat {
  countUnsent(tx: Transaction): Promise<number>;
  needsAttention?(tx: Transaction, nodeId: NodeId): Promise<boolean>;
  /** Select-only; the host calls it in a write-lock turn with no change-log drain. */
  read(tx: Transaction): Promise<FiscalOutboxState>;
}

export interface FiscalDeclarationsSeat {
  /** Stores the declaration of `entry.version` unless that version is already kept. */
  keep(tx: Transaction, entry: { version: string; text: string; at: Date }): Promise<void>;
  /** Every kept version, in no particular order. Select-only; the host calls it on the database
   * itself, in no transaction and no write-lock turn. */
  versions(tx: Transaction): Promise<string[]>;
  /** The kept text of one version, or null when it was never kept. Select-only; called as
   * `versions` is. */
  text(tx: Transaction, version: string): Promise<string | null>;
}

export interface PreparationTaxIdChange {
  nodeId: NodeId;
  expected: string;
  taxId: string;
  operatorId: string;
  readClock: () => Promise<boolean>;
  check: (tx: Transaction) => Promise<void>;
  setTaxId: (tx: Transaction, taxId: string) => Promise<void>;
}

/**
 * A module's contribution to the fiscal slot — the one provision-only, swappable slot. Exactly one
 * enabled module fills it; the framework selects it and refuses zero or two.
 */
export interface FiscalContribution {
  /** The backend's identifying string: what `sales.fiscal_backend` records and what provisioning
   * stamps into `nodes.filing_module`. Equals `makeBackend(...).id`. */
  readonly id: string;
  /** The server-controlled evidence required before first production activation. */
  readonly activationReadiness: "accepted-test-submission" | "not-applicable";
  /** Test service reachable before anyone has supplied a certificate. */
  readonly testServiceHost?: string;
  /** The exact preproduction authority endpoint bound into activation evidence. */
  activationReadinessTarget?(secret: unknown): string | null;
  /** Regimes with stored fiscal records probe their environment before boot migrates anything.
   * An absent regime table is an empty history; an unknown record environment is not production. */
  hasNonproductionRecords?(db: Database): Promise<boolean>;
  readinessSampleState?(
    db: Database,
    nodeId: string,
  ): Promise<"conflict" | "pending" | "interrupted" | "fresh">;
  /** Saved authority refusals from the isolated readiness sample, without changing its records;
   * `code` is the authority's error number, or `fiscal.certificate_not_accepted` when the authority
   * refused the certificate `nodeId`'s latest install names. */
  readinessRejections?(
    db: Database,
    nodeId: string,
    scope?: "latest" | "latest-record-only",
  ): Promise<{ code: string | null; message: string | null }[]>;
  /** The SALE-PATH backend: it records locally and never contacts an authority — nothing external
   * may block a sale. */
  makeBackend(deps: FiscalBackendDeps): FiscalBackend;
  /** Throws what `makeBackend` in `environment` would throw over the process's settings, with no
   * database. A refusal carries no setting's value. */
  refuseSettings?(environment: DeploymentEnvironment): void;
  /** One runtime submission pass: the seat that does contact the authority. */
  drain(deps: FiscalDutyDeps, now: Date): Promise<DrainResult>;
  /** Built once per server start; the host runs it separately from submission and sales. */
  createReconciliation?(
    deps: FiscalDutyDeps & { readonly nodeId: string; readonly clock: TrustedClock },
  ): (now: Date, signal?: AbortSignal) => Promise<{ nextDueAt: Date }>;
  /** Returns every submission a previous run left in flight to the queue, with no wait. The server
   * calls it before its first `drain` (`apps/server/src/restart-reset.ts`), when nothing in flight
   * can belong to a live pass of this process. Required, so a regime that files cannot omit it. */
  resetInFlight(deps: { readonly db: Database }, now: Date): Promise<void>;
  /** The provision-time secret this regime seals into a fresh venue's vault. The host holds the
   * opaque blob but does not know its shape, so it reaches the regime through this seat. */
  readonly provisioningSecret?: {
    /** Whether a provision in `environment` must carry the secret. */
    required(environment: DeploymentEnvironment): boolean;
    /** Validate the secret locally without writes, naming the offending field on refusal.
     * Run BEFORE `provisionVenue` mints the unrepairable SIF/hash chain (CLAUDE.md §5). Answers
     * the checked secret, which the host hands to `seal`, `activationReadinessTarget` and the
     * readiness evidence in place of `raw`. */
    validate(raw: unknown, venue: { taxId: string }): unknown;
    inspect?(raw: unknown): Promise<{
      person?: { legalName: string; taxId: string };
      taxId: string | null;
      legalName: string | null;
    }>;
    /** Seal the secret into the venue's vault in its own transaction. `nodeId` is the node
     * whose vault holds the secret. */
    seal(deps: { db: Database; ring: KeyRing; nodeId: string }, raw: unknown): Promise<void>;
  };
  /** The operator-typed venue fields this regime puts on the wire verbatim, reached through this
   * seat because the host does not know the regime's rules. `validate` throws
   * `setup.request_invalid` naming ONE offending field and writes nothing. Run it BEFORE
   * provisioning mints the unrepairable SIF and hash chain (CLAUDE.md §5). */
  readonly venueFields?: {
    readonly defaults?: { readonly operationDescription: string };
    validateOperationDescription(description: string): void;
    validateLegalName(name: string): void;
    validate(venue: {
      readonly legalName: string;
      readonly seriesCode: string;
      readonly fullSeriesCode: string;
      readonly correctiveSeriesCode: string;
      readonly fullCorrectiveSeriesCode: string;
    }): void;
  };
  changePreparationTaxId?(db: Database, change: PreparationTaxIdChange): Promise<void>;
  readonly certificate?: FiscalCertificateSeat;
  readonly outbox?: FiscalOutboxSeat;
  readonly declarations?: FiscalDeclarationsSeat;
  /** When the current installation began; null when the node has no live fiscal identity. A read
   * that fails throws. */
  installationStartedAt?(tx: Transaction, nodeId: NodeId): Promise<Date | null>;
}
