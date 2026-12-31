import type { Transaction } from "@waitron/db";

/** A notice is news, not a fault: only an ongoing source raises one, never a recorded incident. */
export type AlertSeverity = "warning" | "error" | "notice";

/** One alert as the dashboard receives it. An event is a recorded incident and stays until someone
 * marks it handled; an ongoing alert exists only while the check that raised it still finds it. */
export interface Alert {
  readonly key: string;
  readonly kind: "event" | "ongoing";
  readonly code: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly severity: AlertSeverity;
  readonly since: string | null;
  readonly area: string;
  readonly screen?: string;
  readonly handledAt?: string;
  readonly handledBy?: string | null;
  /** An event's source: `device`, or the job that raised it. Ongoing alerts carry none. */
  readonly source?: string;
  readonly deviceId?: string | null;
  /** The device's name when the source is `device`, else null. */
  readonly deviceName?: string | null;
}

/** What a source returns; the registry stamps `kind` and `area` from the source itself. */
export type OngoingAlert = Pick<Alert, "key" | "code" | "params" | "severity" | "since" | "screen">;

export interface AlertReadContext {
  readonly tx: Transaction;
  readonly now: Date;
  readonly held?: ReadonlySet<string>;
}

/** An ongoing check, asked only when the session holds `permission`. */
export interface AlertSource {
  readonly area: string;
  readonly permission: string;
  /** External reads receive the plain database as `tx`, with no rollback on failure. They must
   * only read database rows; provider I/O runs after the route releases its write transaction. */
  readonly readOutsideTransaction?: boolean;
  /** A source whose alerts mean something only on a box whose settings send fiscal records; the
   * server leaves it out where the settings send none. */
  readonly filingOnly?: boolean;
  read(ctx: AlertReadContext): Promise<readonly OngoingAlert[]>;
}

/** Incidents whose code starts with `prefix` belong to `area` and need `permission` to see. */
export interface AlertEventClaim {
  readonly prefix: string;
  readonly area: string;
  readonly permission: string;
  /** The screen where the incident is dealt with, offered beside Mark handled. */
  readonly screen?: string;
  /** Leaves an incident the box itself marked handled out of the handled alerts, for one whose
   * problem can still be open on `screen`. */
  readonly unlistedWhenHandledByBox?: true;
}

export interface ModuleAlerts {
  readonly events?: readonly AlertEventClaim[];
  readonly sources?: readonly AlertSource[];
}
