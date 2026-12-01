import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TillApi } from "../api/client.js";
import type { TableState, TableParty } from "../api/floor-api.js";
import type { CapabilityFlag } from "../layout.js";
import type { OrderGroup } from "../api/kitchen-api.js";
import type { FloorCollectionJob } from "./floor-jobs.js";
import { reminderDueAt } from "./release-reminder.js";

export type FloorPartyAction = "allergy" | "guests" | "name" | "move" | "finish";

export type FloorOrderAction =
  | { kind: "fire"; partyId: string; groupId: string }
  | { kind: "pay"; partyId: string; billId: string }
  | { kind: FloorPartyAction; partyId: string };

export type FloorOrderOpen = { draft: true } | { floorAction: FloorOrderAction; draft?: true };

export interface OpenTableDetail {
  tableId: string;
  seated: boolean;
  guestCount?: number | null;
  withTableIds?: string[];
  fromBar?: boolean;
  billId?: string;
  draft?: true;
  floorAction?: FloorOrderAction;
}

export function floorOrderAction(table: TableState, kind: string): FloorOrderAction | undefined {
  const party = table.party;
  if (party?.state !== "open") return;
  if (kind === "fire" && party.reminder !== null)
    return { kind, partyId: party.id, groupId: party.reminder.groupId };
  if (kind === "bill" && party.openingBillId !== null)
    return { kind: "pay", partyId: party.id, billId: party.openingBillId };
}

export function canPayFromFloor(
  permissions: readonly string[],
  capabilities: readonly CapabilityFlag[],
  takesCash: boolean,
): boolean {
  return (
    permissions.includes("payment.take") &&
    (takesCash ||
      capabilities.includes("integrated-card-payment") ||
      capabilities.includes("hand-keyed-card-payment"))
  );
}

export function floorFireDue(
  tables: readonly TableState[],
  tableId: string,
  action: Extract<FloorOrderAction, { kind: "fire" }>,
  groups: readonly OrderGroup[],
): boolean {
  const party = tables.find(({ id }) => id === tableId)?.party;
  return (
    party?.id === action.partyId &&
    party.reminder?.groupId === action.groupId &&
    reminderDueAt(party.reminder) <= Date.now() &&
    groups.some(({ id, state }) => id === action.groupId && state === "held")
  );
}

type Items = Parameters<TillApi["markServed"]>[1];
export type FloorServeSettled = (
  scope: Scope,
  partyId: string,
  answer?: { items: Items | null; sent: number; revision: number },
) => Promise<void>;

export type FloorBillRequest = (
  party: TableParty,
  requested: boolean,
  current: () => boolean,
) => Promise<unknown>;

interface Host extends ReactiveControllerHost {
  api?: TillApi;
  operatorSession: number;
  isConnected: boolean;
  canCollectFloorJobs: boolean;
  canChangeToday: boolean;
  floorBillRequest?: FloorBillRequest;
  floorServeSettled?: FloorServeSettled;
}

interface Scope {
  api: TillApi;
  session: number;
}

interface Collection {
  partyId: string;
  items: Items;
  revision: number;
  name: string;
}

export function newestOpeningParty(
  table: TableState | undefined,
  tables: readonly TableState[],
): TableParty | null {
  if (table?.party == null) return null;
  const latest = tables.find((candidate) => candidate.id === table.id)?.party;
  return latest?.id === table.party.id && latest.revision >= table.party.revision
    ? latest
    : table.party;
}

const UNDO_MS = 5_000;

export class FloorJobActions implements ReactiveController {
  #running?: Scope & { refreshing: boolean };
  #undo?: { scope: Scope; collection: Collection; until: number };
  #timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly host: Host,
    private readonly refusal: (cause: unknown) => void,
  ) {
    host.addController(this);
  }

  #current(scope: Scope): boolean {
    return (
      this.host.isConnected &&
      this.host.api === scope.api &&
      this.host.operatorSession === scope.session
    );
  }

  get busy(): boolean {
    return this.#running !== undefined && this.#current(this.#running);
  }

  get undoBusy(): boolean {
    return this.busy && this.#running?.refreshing === false;
  }

  get undoName(): string | undefined {
    if (
      this.#undo !== undefined &&
      this.#current(this.#undo.scope) &&
      this.#undo.until > Date.now()
    )
      return this.#undo.collection.name;
    return undefined;
  }

  collect(job: FloorCollectionJob): void {
    const { party } = job.table;
    const items = job.station.collection?.items;
    if (party === null || !items?.length) return;
    void this.#send({ partyId: party.id, revision: party.revision, items, name: job.name }, false);
  }

  undo(): void {
    if (this.undoName !== undefined) void this.#send(this.#undo!.collection, true);
  }

  async requestBill(party: TableParty, requested: boolean, close: () => void): Promise<void> {
    const { api, floorBillRequest, operatorSession: session } = this.host;
    if (api === undefined || !this.host.canChangeToday || this.busy || !floorBillRequest) return;
    const scope = { api, session, refreshing: false };
    this.#running = scope;
    const current = () => this.#running === scope && this.#current(scope);
    this.refusal(null);
    this.host.requestUpdate();
    try {
      await floorBillRequest(party, requested, current);
    } catch (error) {
      if (current()) {
        close();
        this.refusal(error);
      }
    } finally {
      if (this.#running === scope) {
        this.#running = undefined;
        this.host.requestUpdate();
      }
    }
  }

  hostDisconnected(): void {
    this.#running = this.#undo = undefined;
    clearTimeout(this.#timer);
  }

  async #send(collection: Collection, undo: boolean): Promise<void> {
    const api = this.host.api;
    if (api === undefined || !this.host.canCollectFloorJobs || (undo ? this.undoBusy : this.busy))
      return;
    const scope = { api, session: this.host.operatorSession, refreshing: false };
    this.#running = scope;
    const current = () => this.#running === scope && this.#current(scope);
    this.refusal(null);
    this.host.requestUpdate();
    const { partyId, items, revision } = collection;
    try {
      const command = { expectedPartyRevision: revision, submissionId: crypto.randomUUID() };
      let outcome: Parameters<FloorServeSettled>[2];
      try {
        const answer = undo
          ? await api.unmarkServed(partyId, items, command)
          : await api.markServed(partyId, items, command);
        outcome = { items: undo ? null : items, sent: revision, revision: answer.revision };
        if (current()) this.#offerUndo(scope, collection, undo, answer.revision);
      } catch (error) {
        if (current()) this.refusal(error);
      }
      scope.refreshing = true;
      if (current()) this.host.requestUpdate();
      await this.host.floorServeSettled?.(scope, partyId, outcome);
    } finally {
      if (this.#running === scope) {
        this.#running = undefined;
        this.host.requestUpdate();
      }
    }
  }

  #offerUndo(scope: Scope, collection: Collection, undone: boolean, revision: number): void {
    clearTimeout(this.#timer);
    this.#undo = undone
      ? undefined
      : { scope, collection: { ...collection, revision }, until: Date.now() + UNDO_MS };
    if (!undone)
      this.#timer = setTimeout(() => {
        this.#undo = undefined;
        this.host.requestUpdate();
      }, UNDO_MS);
  }
}
