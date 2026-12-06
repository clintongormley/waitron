import { errorText } from "../widgets/counter-error-message.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { CounterError } from "../state/counter-error.js";
import { takeOverRefusalError } from "../state/refusal-errors.js";
import type { TemplateResult } from "lit";
import { t } from "../i18n/t.js";
import type { BillComposition } from "../state/bill-windows.js";
import type { TillApi } from "../api/client.js";
import { type ReadBills, takeOverRemoteConflict } from "../till-app-helpers.js";
import type { FloorJoinRefusal } from "./till-floor-screen.js";
import {
  billEditConflictIncludes,
  billEditConflictRows,
  type BillEditConflict,
} from "../state/bill-edit-conflicts.js";
import type { StringKey } from "../i18n/strings.js";
import { billLabel } from "../state/bill-state.js";
import { partyOf, tableLabels } from "../state/party-change.js";
import type { TableState, TableParty, PartyBill } from "../api/floor-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type {
  ActiveBillEditConflict,
  CounterRelocation,
  RefreshList,
  TableRelocation,
} from "../state/till-app-types.js";

export interface TableBillConflictsHost {
  readonly api: TillApi;
  readonly operatorSession: number;
  readonly orderParty: TableParty | null;
  readonly tables: TableState[];
  loadLinesAndBills(
    balance?: BillBalance,
    follow?: boolean,
    splitRead?: boolean,
  ): Promise<[boolean, ReadBills]>;
  refreshBillDraft(): Promise<void>;
  refreshAfterWrite(list: RefreshList, messageKey: StringKey): Promise<void>;
  readonly checkTimeOffered: boolean;
  readonly partyBills: readonly PartyBill[];
  readonly tableMenus: Parameters<typeof errorText>[1];
  billEditConflicts: ActiveBillEditConflict | null;
  set errorKey(value: CounterError | undefined);
  billChoiceMatches(expected: BillEditExpected): boolean;
  finishCurrent(composition: BillComposition): boolean;
  orderScreenShown(): boolean;
}

export class TableBillConflicts {
  constructor(private readonly host: TableBillConflictsHost) {}

  #conflictBillLabel(party: TableParty | undefined, billId: string): string {
    const known = this.host.partyBills.find((bill) => bill.workingOrderId === billId);
    const draft = party?.unsentDrafts.find((entry) => entry.billId === billId);
    const bill = billLabel(known ?? { billNumber: draft?.billNumber ?? null, billName: null });
    if (party === undefined) return bill;
    const tables = tableLabels(this.host.tables, party.tableIds).names || party.displayName;
    return tables === "" ? bill : `${tables} · ${bill}`;
  }

  offerFloorJoinConflicts = ({ cause, api, operatorSession, parties, current }: FloorJoinRefusal) =>
    this.#showBillEditConflicts(
      billEditConflictRows(
        cause,
        parties.map(({ party, edits }) => ({
          partyId: party.id,
          edits,
          label: (billId) => this.#conflictBillLabel(party, billId),
        })),
      ),
      () => current() && this.host.api === api && this.host.operatorSession === operatorSession,
      (row) => takeOverRemoteConflict(api, row),
    );

  offerCounterMoveConflicts(
    error: unknown,
    asked: CounterRelocation,
    chooseAgain: (() => void) | undefined,
    live: () => boolean,
  ): boolean {
    if (billEditConflictIncludes(error, asked.orderId)) {
      this.host.errorKey = "counter.held_move_draft_conflict";
      void this.host.refreshAfterWrite("held", "refresh.held");
      return true;
    }
    const target = asked.target;
    if (target == null) return false;
    const rows = billEditConflictRows(error, [
      {
        partyId: target.id,
        edits: asked.expectedEdits,
        label: (billId) => this.#conflictBillLabel(partyOf(this.host.tables, target.id), billId),
      },
    ]);
    return this.#showBillEditConflicts(
      rows,
      live,
      (row) => takeOverRemoteConflict(asked.api, row),
      chooseAgain === undefined ? undefined : { kind: "table", run: chooseAgain },
    );
  }

  offerBillEditConflicts(
    error: unknown,
    asked: BillComposition,
    relocation?: TableRelocation,
    reviewMove?: () => void,
  ): boolean {
    const current = () => this.host.finishCurrent(asked) && this.host.orderScreenShown();
    if (!current()) return false;
    const target = relocation?.target;
    const rows = billEditConflictRows(error, [
      {
        partyId: asked.partyId,
        edits: asked.expectedEdits,
        label: (billId) => this.#conflictBillLabel(this.host.orderParty ?? undefined, billId),
      },
      ...(relocation === undefined || target == null || target.id === asked.partyId
        ? []
        : [
            {
              partyId: target.id,
              edits: relocation.destination,
              label: (billId: string) =>
                this.#conflictBillLabel(partyOf(this.host.tables, target.id), billId),
            },
          ]),
    ]);
    const resume =
      reviewMove === undefined
        ? undefined
        : {
            kind: "dishes" as const,
            run: () => this.resumeMove(asked, reviewMove),
          };
    return this.#showBillEditConflicts(
      rows,
      current,
      (row, live) => this.#takeOverConflict(asked, row, live),
      resume,
    );
  }

  /** Move dishes again as it was pressed, over the bill read again. */
  resumeMove(asked: BillComposition, review: () => void): void {
    const current = () => this.host.finishCurrent(asked) && this.host.orderScreenShown();
    if (!current()) return;
    void this.host.loadLinesAndBills().then(async ([, read]) => {
      const balanced = await read.balance;
      if (!current()) return;
      if (read.bills !== null && balanced) review();
      else this.host.errorKey = "table.reread_failed";
    });
  }

  #showBillEditConflicts(
    rows: BillEditConflict[],
    current: () => boolean,
    takeOver: (
      row: BillEditConflict,
      live: () => boolean,
    ) => Promise<string | TemplateResult | null>,
    resume?: { kind: "dishes" | "table"; run: () => void },
  ): boolean {
    if (rows.length === 0 || !current()) return false;
    const prompt: ActiveBillEditConflict = {
      rows,
      current,
      resume: resume?.kind,
      takeOver: async (row) => (live() ? takeOver(row, live) : t("table.take_over_changed")),
      close: (review: boolean) => {
        if (this.host.billEditConflicts !== prompt) return;
        this.host.billEditConflicts = null;
        if (review && current()) resume?.run();
      },
    };
    const live = () => this.host.billEditConflicts === prompt && current();
    this.host.billEditConflicts = prompt;
    return true;
  }

  async #takeOverConflict(
    asked: BillComposition,
    row: BillEditConflict,
    current: () => boolean,
  ): Promise<string | TemplateResult | null> {
    const { partyId, edit } = row;
    if (partyId !== asked.partyId) return takeOverRemoteConflict(asked.api, row);
    const { billId, draftId, draftRevision } = edit;
    if (draftId === null || draftRevision === null) return t("table.take_over_changed");
    const sync = asked.sync;
    if (sync === undefined) return t("table.take_over_changed");
    if (!this.host.billChoiceMatches(edit)) await this.host.refreshBillDraft();
    if (!current() || !this.host.billChoiceMatches(edit)) return t("table.take_over_changed");
    const outcome =
      billId === sync.billId
        ? await sync.takeOver(draftId, draftRevision, edit)
        : await sync.takeOverOn(billId, draftId, draftRevision);
    if (outcome === "taken" || (typeof outcome === "object" && "taken" in outcome)) return null;
    if (typeof outcome !== "object") return t("table.error");
    return errorText(
      takeOverRefusalError(outcome.refused),
      this.host.tableMenus,
      this.host.tables,
      undefined,
      this.host.checkTimeOffered,
      "panel",
    );
  }
}
