import { READ_LIMIT_MS } from "../api/till-request.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { liveGate } from "./live-gate.js";
import type { TillApi } from "../api/client.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { readSetting, writeSetting } from "./local-storage.js";
import { limited } from "./draft-sync.js";

export function canRequestTransfer(
  tabId: string | undefined,
  sent: readonly DepartmentTransfer[] | undefined,
) {
  return (
    tabId !== undefined &&
    sent !== undefined &&
    !sent.some((row) => row.tabId === tabId && row.status === "pending")
  );
}

export interface TransferSnapshot {
  canSend?: boolean;
  incoming: DepartmentTransfer[];
  receivedHistory?: DepartmentTransfer[];
  receivingAllowed: boolean | undefined;
  sent: DepartmentTransfer[];
  selected?: DepartmentTransfer[];
  notifications: DepartmentTransfer[];
  error: unknown;
}
interface Options {
  api: TillApi;
  live?: TillLiveConnection;
  changed(): void;
  issuerNif?(): string | undefined;
  currentSource?(): string | undefined;
  onAccessLost?(code: string): void;
}
function empty(): TransferSnapshot {
  return {
    incoming: [],
    receivingAllowed: undefined,
    sent: [],
    notifications: [],
    error: undefined,
  };
}
function codeOf(error: unknown): string | undefined {
  return error !== null &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : undefined;
}
function sessionLost(error: unknown): boolean {
  const code = codeOf(error);
  const status =
    error !== null && typeof error === "object" && "status" in error ? error.status : undefined;
  return (
    (code !== "department_transfer.not_allowed" && (status === 401 || status === 403)) ||
    code === "session.not_open" ||
    code === "session.required" ||
    code === "session.expired" ||
    code === "device.unauthorized" ||
    code === "device_profile.not_admitted" ||
    code === "person.suspended"
  );
}
function notificationKey(request: DepartmentTransfer): string {
  return `${request.id}:${request.status}:${request.revision}`;
}

export class DepartmentTransferMonitor {
  #snapshot = empty();
  #incomingError: unknown;
  #sourceError: unknown;
  #active?: AbortController;
  #poll?: { stop(): void };
  #sourceTabId?: string;
  #wholeDepartment = false;
  #incomingFlight?: object;
  #sourceFlight?: object;
  #incomingDirty = false;
  #sourceDirty = false;
  #firstRead = true;
  #dismissed = new Set<string>();

  constructor(private readonly options: Options) {}

  get snapshot(): TransferSnapshot {
    return this.#snapshot;
  }
  get running(): boolean {
    return this.#active !== undefined;
  }

  start(): void {
    if (this.#active !== undefined) return;
    const active = new AbortController();
    this.#active = active;
    this.refresh();
    this.#poll = liveGate(this.options.live, {
      types: TILL_LIVE_TYPES.transfers!,
      intervalMs: 15_000,
      run: () => this.refresh(),
      quietWhileConnected: false,
    });
  }

  stop(): void {
    this.#active?.abort();
    this.#active = undefined;
    this.#poll?.stop();
    this.#poll = undefined;
    this.#incomingFlight = undefined;
    this.#sourceFlight = undefined;
    this.#incomingDirty = false;
    this.#sourceDirty = false;
    this.#firstRead = true;
    this.#dismissed.clear();
    this.#sourceTabId = undefined;
    this.#wholeDepartment = false;
    this.#incomingError = undefined;
    this.#sourceError = undefined;
    this.#snapshot = empty();
    this.options.changed();
  }

  watchDepartment(): void {
    if (this.#wholeDepartment) return;
    this.#wholeDepartment = true;
    this.#sourceTabId = undefined;
    this.#resetSource();
  }

  #resetSource(): void {
    this.#sourceError = undefined;
    this.#sourceFlight = undefined;
    this.#sourceDirty = false;
    this.#update({ canSend: false, sent: [], selected: [] });
    this.#readSource();
  }

  watchSource(tabId: string | undefined): void {
    if (!this.#wholeDepartment && tabId === this.#sourceTabId) return;
    this.#wholeDepartment = false;
    this.#sourceTabId = tabId;
    this.#resetSource();
  }

  dismiss(requestId: string): void {
    for (const request of this.#snapshot.notifications)
      if (request.id === requestId) this.#dismissed.add(notificationKey(request));
    this.#update({});
  }

  refresh(result?: DepartmentTransfer): void {
    if (result) {
      // A read started before the write can undo its result. A live answer can also beat the reply.
      this.#sourceFlight = undefined;
      this.#sourceDirty = false;
      const { sent } = this.#snapshot;
      if (result.status === "pending") {
        if (!sent.some((row) => row.id === result.id)) this.#update({ sent: [...sent, result] });
      } else {
        this.#update({
          sent: sent.map((row) =>
            row.id === result.id ? { ...row, ...result, summary: row.summary } : row,
          ),
        });
      }
    }
    void this.#readIncoming();
    this.#readSource();
  }

  #answerKey(department: string): string | null {
    const nif = this.options.issuerNif?.();
    return nif ? `waitron.transferAnswers.${nif}.${department}` : null;
  }

  #restoreAnswers(sent: DepartmentTransfer[]): void {
    const remembered = new Map<string, Set<string>>();
    for (const row of sent) {
      const department = row.sourceDepartmentId;
      if (!remembered.has(department)) {
        const saved = readSetting(this.#answerKey(department));
        remembered.set(department, new Set(saved?.split("\n")));
      }
      if (row.status !== "pending" && !remembered.get(department)!.has(row.id))
        this.#dismissed.add(notificationKey(row));
    }
  }

  #update(patch: Partial<TransferSnapshot>): void {
    const next = { ...this.#snapshot, ...patch, error: this.#incomingError ?? this.#sourceError };
    next.notifications = [
      ...next.incoming,
      ...next.sent.filter((row) => row.status !== "pending"),
    ].filter((row) => !this.#dismissed.has(notificationKey(row)));
    if (
      this.#wholeDepartment &&
      (patch.sent || next.notifications.length < this.#snapshot.notifications.length)
    ) {
      const departments = new Set(
        [...this.#snapshot.sent, ...next.sent].map((row) => row.sourceDepartmentId),
      );
      for (const department of departments) {
        const ids = next.sent
          .filter(
            (row) =>
              row.sourceDepartmentId === department &&
              (row.status === "pending" || !this.#dismissed.has(notificationKey(row))),
          )
          .map((row) => row.id);
        const key = this.#answerKey(department);
        // Until the first department read, local sends tell us nothing about older answers.
        if (this.#firstRead) {
          const saved = readSetting(key);
          if (saved) ids.push(...saved.split("\n"));
        }
        writeSetting(key, [...new Set(ids)].join("\n"));
      }
    }
    this.#snapshot = next;
    this.options.changed();
  }

  #loseAccess(code: string): void {
    this.stop();
    this.options.onAccessLost?.(code);
  }

  async #bounded<T>(
    active: AbortController,
    read: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const limit = limited(READ_LIMIT_MS, active.signal);
    let cancel = (): void => {};
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => reject(new DOMException("Transfer read cancelled", "AbortError"));
      if (limit.signal.aborted) cancel();
      else limit.signal.addEventListener("abort", cancel, { once: true });
    });
    try {
      return await Promise.race([read(limit.signal), cancelled]);
    } finally {
      limit.signal.removeEventListener("abort", cancel);
      limit.done();
    }
  }

  async #readIncoming(): Promise<void> {
    const active = this.#active;
    if (active === undefined) return;
    if (this.#incomingFlight !== undefined) {
      this.#incomingDirty = true;
      return;
    }
    const flight = {};
    this.#incomingFlight = flight;
    try {
      const answer = await this.#bounded(active, (signal) =>
        this.options.api.listIncomingDepartmentTransfers({ signal }),
      );
      if (this.#active !== active || this.#incomingFlight !== flight) return;
      this.#incomingError = undefined;
      this.#update({
        incoming: answer.requests,
        receivedHistory: answer.receivedHistory ?? [],
        receivingAllowed: answer.receiving,
      });
    } catch (error) {
      if (this.#active !== active || this.#incomingFlight !== flight) return;
      if (sessionLost(error)) this.#loseAccess(codeOf(error)!);
      else if (codeOf(error) === "department_transfer.not_allowed") {
        this.#incomingError = undefined;
        this.#update({ incoming: [], receivedHistory: [], receivingAllowed: false });
      } else {
        this.#incomingError = error;
        this.#update({});
      }
    } finally {
      if (this.#active === active && this.#incomingFlight === flight) {
        this.#incomingFlight = undefined;
        if (this.#incomingDirty) {
          this.#incomingDirty = false;
          void this.#readIncoming();
        }
      }
    }
  }

  #readSource(): void {
    const active = this.#active;
    const wholeDepartment = this.#wholeDepartment;
    const tabId = wholeDepartment ? this.options.currentSource?.() : this.#sourceTabId;
    if (active === undefined || (!wholeDepartment && tabId === undefined)) return;
    if (this.#sourceFlight !== undefined) {
      this.#sourceDirty = true;
      return;
    }
    const flight = {};
    this.#sourceFlight = flight;
    void this.#bounded(active, async (signal) => {
      const sent = wholeDepartment
        ? await this.options.api.listDepartmentSentTransfers({ signal })
        : await this.options.api.listSentDepartmentTransfers(tabId!, { signal });
      const selected =
        wholeDepartment && tabId !== undefined
          ? await this.options.api.listSentDepartmentTransfers(tabId, { signal })
          : undefined;
      return {
        canSend: "canSend" in sent && sent.canSend === true,
        sent: sent.requests,
        selected: selected?.requests ?? [],
      };
    })
      .then((answer) => {
        if (this.#active === active && this.#sourceFlight === flight) {
          if (wholeDepartment && this.options.currentSource?.() !== tabId) {
            this.#sourceDirty = true;
            return;
          }
          this.#sourceError = undefined;
          if (wholeDepartment && this.#firstRead) {
            this.#restoreAnswers(answer.sent);
            this.#firstRead = false;
          }
          this.#update(answer);
        }
      })
      .catch((error: unknown) => {
        if (this.#active !== active || this.#sourceFlight !== flight) return;
        if (sessionLost(error)) this.#loseAccess(codeOf(error)!);
        else if (codeOf(error) === "department_transfer.not_allowed") {
          this.#sourceError = undefined;
          this.#update({ canSend: false, sent: [], selected: [] });
        } else {
          this.#sourceError = error;
          this.#update({});
        }
      })
      .finally(() => {
        if (this.#active === active && this.#sourceFlight === flight) {
          this.#sourceFlight = undefined;
          if (this.#sourceDirty) {
            this.#sourceDirty = false;
            this.#readSource();
          }
        }
      });
  }
}
