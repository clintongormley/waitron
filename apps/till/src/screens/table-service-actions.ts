import type { TemplateResult } from "lit";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { TableParty } from "../api/floor-api.js";
import type { CurrentOrders, TabLine } from "../api/kitchen-api.js";
import type { BillEditExpected, GroupCommand } from "../api/order-types.js";
import { currentLocale } from "../i18n/t.js";
import type { BillComposition } from "../state/bill-windows.js";
import type { CounterError } from "../state/counter-error.js";
import { isPartyOutOfDate, tableWriteError } from "../state/refusal-errors.js";
import type { ServedCommand } from "../state/till-app-types.js";
import { servedToast } from "../widgets/served-toast.js";
import type { TableAllergy } from "./table-allergy.js";
import type { PartyKitchenNote } from "./till-party-kitchen-note.js";
import type {
  FireGroupDetail,
  MoveGroupLineDetail,
  ReorderGroupsDetail,
  ServeGroupDetail,
  ServeLinesDetail,
  SnoozeGroupDetail,
  SplitGroupLineDetail,
  UnsnoozeGroupDetail,
} from "./table-service-details.js";

interface TableServiceHost {
  readonly api: TillApi;
  readonly isConnected: boolean;
  readonly operatorSession: number;
  readonly orderVisit: number;
  readonly orderParty: TableParty | null;
  readonly activeTabId: string | undefined;
  readonly tabLines: readonly TabLine[];
  readonly currentOrders: CurrentOrders | null;
  readonly partyKitchenNote: PartyKitchenNote;
  readonly tableAllergy: TableAllergy;
  errorKey: CounterError | undefined;
  groupCommandBusy: boolean;
  servedCommand: ServedCommand | null;
  onPartyOutOfDate(error: unknown): Promise<void>;
  retakePartyFromFloor(): Promise<boolean>;
  loadTabLines(): Promise<boolean>;
  lineOrExcessError(error: unknown, cause: "line" | "send"): CounterError;
  refuseWithGroupsUnread(): Promise<boolean>;
  notePartyRevision(partyId: string, revision: number): void;
  billChoiceCurrent(expected: BillEditExpected): boolean;
  billComposition(billIds: string[]): BillComposition | null;
  billCompositionCurrent(composition: BillComposition): boolean;
  billChoiceEdit(billId: string): BillEditExpected | null;
  orderScreenShown(): boolean;
  takeServedFromMealEnd(
    partyId: string,
    items: { lineId: string; quantity: string }[],
    sentRevision: number,
    answerRevision: number,
  ): void;
  partyRequest(
    party: TableParty,
    revision: number,
    request: (command: GroupCommand) => Promise<{ revision: number }>,
    current: () => boolean,
  ): Promise<number>;
}

export class TableServiceActions {
  #servedTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly host: TableServiceHost) {}

  disconnect(): void {
    clearTimeout(this.#servedTimer);
    this.host.servedCommand = null;
  }

  /** A refused send or group command: a party changed elsewhere is read again and described, and never
   * sent again; anything else reads the order and its groups again, since part of it may have gone,
   * and then says what was refused. */
  async #onReleaseRefusal(error: unknown, cause: "line" | "send" = "line"): Promise<void> {
    if (isPartyOutOfDate(error)) {
      await this.host.onPartyOutOfDate(error);
      return;
    }
    if (isNetworkFailure(error)) await this.host.retakePartyFromFloor();
    await this.host.loadTabLines();
    this.host.errorKey = this.host.lineOrExcessError(error, cause);
  }

  /** `cause`: what a refusal for leaving a bill owing less than it received says was refused. */
  async #onGroupCommand(
    send: (party: TableParty) => Promise<unknown>,
    current: () => boolean = () => true,
    cause: "line" | "send" = "line",
  ): Promise<void> {
    if (this.host.groupCommandBusy || !current()) return;
    this.host.groupCommandBusy = true;
    const visit = this.host.orderVisit;
    const session = this.host.operatorSession;
    try {
      this.host.errorKey = undefined;
      if (await this.host.refuseWithGroupsUnread()) return;
      if (
        !(await this.host.partyKitchenNote.flush()) ||
        visit !== this.host.orderVisit ||
        session !== this.host.operatorSession ||
        !current()
      )
        return;
      const party = this.host.orderParty;
      if (party === null) {
        this.host.errorKey = "table.error";
        return;
      }
      try {
        await send(party);
      } catch (error) {
        if (current()) await this.#onReleaseRefusal(error, cause);
        return;
      }
      if (current()) await this.host.loadTabLines();
    } finally {
      this.host.groupCommandBusy = false;
    }
  }

  async #onGroupRequest(
    request: (party: TableParty, command: GroupCommand) => Promise<{ revision: number }>,
    current: () => boolean,
  ): Promise<void> {
    await this.#onGroupCommand(
      (party) =>
        this.host.partyRequest(
          party,
          party.revision,
          (command) => request(party, command),
          current,
        ),
      current,
    );
  }

  async onFireGroup(event: Event): Promise<void> {
    const { groupId } = (event as CustomEvent<FireGroupDetail>).detail;
    await this.fireGroup(groupId);
  }

  async fireGroup(groupId: string, current = () => true): Promise<boolean> {
    let sent = false;
    await this.#onGroupCommand(
      async (party) => {
        const allergy = await this.host.tableAllergy.prepare(
          party.id,
          { kind: "group", groupId },
          current,
        );
        if (allergy === null) return;
        const written = await this.host.tableAllergy.write(allergy, (command, signal) =>
          allergy.api.fireGroup(party.id, groupId, command, { signal }),
        );
        if (written === null) return;
        sent = true;
        if (!allergy.current()) return;
        this.host.notePartyRevision(party.id, written.value.revision);
      },
      current,
      "send",
    );
    return sent;
  }

  async onFireHeldLine(event: Event): Promise<void> {
    const { lineId, ...members } = (event as CustomEvent<{ lineId: string; lineIds?: string[] }>)
      .detail;
    await this.#onGroupCommand(
      async (party) => {
        const allergy = await this.host.tableAllergy.prepare(
          party.id,
          { kind: "held-line", lineId, ...members },
          () => true,
        );
        if (allergy === null) return;
        const written = await this.host.tableAllergy.write(allergy, (command, signal) =>
          allergy.api.fireHeldLine(party.id, lineId, { ...command, ...members }, { signal }),
        );
        if (written === null || !allergy.current()) return;
        this.host.notePartyRevision(party.id, written.value.revision);
      },
      undefined,
      "send",
    );
  }

  async onReorderGroups(event: Event): Promise<void> {
    const { heldGroupIds } = (event as CustomEvent<ReorderGroupsDetail>).detail;
    // Reorder belongs to the party across bill switches and reopened visits.
    await this.#onGroupRequest(
      (party, command) => this.host.api.reorderGroups(party.id, heldGroupIds, command),
      this.#currentTableOrder(),
    );
  }

  async onMoveGroupLine(event: Event): Promise<void> {
    if (this.host.groupCommandBusy) return;
    if (this.host.orderParty === null) {
      this.host.errorKey = "table.error";
      return;
    }
    const { lineId, quantity, target, expectedEdits } = (event as CustomEvent<MoveGroupLineDetail>)
      .detail;
    const row = this.host.currentOrders?.groups
      .flatMap((group) => group.rows)
      .find((row) => row.lineId === lineId);
    const billId =
      row?.workingOrderId ??
      (this.host.tabLines.some((line) => line.id === lineId) ? this.host.activeTabId : undefined);
    const expectedEdit =
      Array.isArray(expectedEdits) && expectedEdits.length === 1 ? expectedEdits[0] : null;
    if (
      billId === undefined ||
      expectedEdit == null ||
      expectedEdit.billId !== billId ||
      !this.host.billChoiceCurrent(expectedEdit)
    ) {
      this.host.errorKey = { code: "draft.out_of_date" };
      return;
    }
    const composition = this.host.billComposition([billId]);
    if (composition === null) return;
    const live = () =>
      this.host.billCompositionCurrent(composition) && this.host.billChoiceCurrent(expectedEdit);
    this.host.groupCommandBusy = true;
    this.host.errorKey = undefined;
    try {
      if (await this.host.refuseWithGroupsUnread()) return;
      if (!(await this.host.partyKitchenNote.flush()) || !live()) return;
      const party = this.host.orderParty!;
      const answer = await composition.api.moveLinesToGroup(
        party.id,
        [{ lineId, quantity }],
        target,
        {
          submissionId: crypto.randomUUID(),
          expectedPartyRevision: party.revision,
          expectedEdits: [{ ...expectedEdit }],
        },
      );
      if (!live()) return;
      this.host.notePartyRevision(party.id, answer.revision);
      await this.host.loadTabLines();
    } catch (error) {
      if (live()) await this.#onReleaseRefusal(error);
    } finally {
      this.host.groupCommandBusy = false;
    }
  }

  async onSplitGroupLine(event: Event): Promise<void> {
    if (this.host.groupCommandBusy) return;
    if (this.host.orderParty === null) {
      this.host.errorKey = "table.error";
      return;
    }
    const { lineId } = (event as CustomEvent<SplitGroupLineDetail>).detail;
    const row = this.host.currentOrders?.groups
      .flatMap((group) => group.rows)
      .find((row) => row.lineId === lineId);
    const billId =
      row?.workingOrderId ??
      (this.host.tabLines.some((line) => line.id === lineId) ? this.host.activeTabId : undefined);
    const expectedEdit = billId === undefined ? null : this.host.billChoiceEdit(billId);
    if (billId === undefined || expectedEdit == null) {
      this.host.errorKey = { code: "draft.out_of_date" };
      return;
    }
    const composition = this.host.billComposition([billId]);
    if (composition === null) return;
    const live = () =>
      this.host.billCompositionCurrent(composition) && this.host.billChoiceCurrent(expectedEdit);
    await this.#onGroupRequest(
      (party, command) =>
        composition.api.splitHeldLineIntoUnits(party.id, lineId, { ...command, expectedEdit }),
      live,
    );
  }

  async #onServiceRequest(
    request: (party: TableParty, command: GroupCommand) => Promise<{ revision: number }>,
  ): Promise<void> {
    const billId = this.host.activeTabId;
    if (billId === undefined) return;
    const visit = this.host.orderVisit;
    const currentTable = this.#currentTableOrder();
    await this.#onGroupRequest(
      request,
      () => currentTable() && billId === this.host.activeTabId && visit === this.host.orderVisit,
    );
  }

  #currentTableOrder(): () => boolean {
    const api = this.host.api;
    const partyId = this.host.orderParty?.id;
    const session = this.host.operatorSession;
    return () =>
      this.host.isConnected &&
      api === this.host.api &&
      partyId === this.host.orderParty?.id &&
      session === this.host.operatorSession &&
      this.host.orderScreenShown();
  }

  async onServeLines(event: Event): Promise<void> {
    const items = (event as CustomEvent<ServeLinesDetail>).detail.items.map((item) => ({
      ...item,
    }));
    await this.#onServiceRequest(this.serveRequest(items));
  }

  serveRequest(items: ServeLinesDetail["items"]) {
    const api = this.host.api;
    const billId = this.host.activeTabId;
    const visit = this.host.orderVisit;
    const session = this.host.operatorSession;
    const rows = [
      ...(this.host.currentOrders?.ungrouped ?? []),
      ...(this.host.currentOrders?.groups.flatMap((group) => group.rows) ?? []),
    ];
    const names = [
      ...new Set(
        items.flatMap(({ lineId }) => {
          const row = rows.find((row) => row.lineId === lineId);
          return row ? [row.name] : [];
        }),
      ),
    ];
    return async (party: TableParty, command: GroupCommand) => {
      const answer = await api.markServed(party.id, items, command);
      this.host.takeServedFromMealEnd(
        party.id,
        items,
        command.expectedPartyRevision,
        answer.revision,
      );
      if (
        this.host.isConnected &&
        api === this.host.api &&
        billId !== undefined &&
        billId === this.host.activeTabId &&
        party.id === this.host.orderParty?.id &&
        visit === this.host.orderVisit &&
        session === this.host.operatorSession &&
        this.host.orderScreenShown() &&
        items.length > 0
      ) {
        clearTimeout(this.#servedTimer);
        this.host.servedCommand = {
          api,
          partyId: party.id,
          billId,
          visit,
          session,
          expiresAt: Date.now() + 5_000,
          items,
          names,
        };
        this.#servedTimer = setTimeout(() => {
          this.host.servedCommand = null;
        }, 5_000);
      }
      return answer;
    };
  }

  currentServedCommand(): ServedCommand | null {
    const served = this.host.servedCommand;
    return served &&
      this.host.isConnected &&
      served.api === this.host.api &&
      served.billId === this.host.activeTabId &&
      served.partyId === this.host.orderParty?.id &&
      served.visit === this.host.orderVisit &&
      served.session === this.host.operatorSession &&
      this.host.orderScreenShown() &&
      Date.now() < served.expiresAt
      ? served
      : null;
  }

  /** The last toast drawn for each place, kept while what it shows is unchanged, so a screen given
   * it as a property draws again only when the toast does. */
  readonly #toasts = new Map<boolean, { key: readonly unknown[]; drawn: TemplateResult }>();

  renderServedToast(served: ServedCommand | null, inPrintChoice = false): TemplateResult {
    const key = [served, this.host.groupCommandBusy, currentLocale()] as const;
    const last = this.#toasts.get(inPrintChoice);
    if (last?.key.every((part, at) => part === key[at])) return last.drawn;
    const drawn = servedToast(served, inPrintChoice, key[1], this.#undo);
    this.#toasts.set(inPrintChoice, { key, drawn });
    return drawn;
  }

  readonly #undo = (command: ServedCommand): void => void this.#undoServed(command);

  async #undoServed(served: ServedCommand): Promise<void> {
    if (this.host.groupCommandBusy || this.currentServedCommand() !== served) return;
    await this.#onServiceRequest(async (party, command) => {
      const answer = await served.api.unmarkServed(party.id, served.items, command);
      if (this.host.servedCommand === served) {
        clearTimeout(this.#servedTimer);
        this.host.servedCommand = null;
      }
      return answer;
    });
  }

  async onUnserveLines(event: Event): Promise<void> {
    const { items } = (event as CustomEvent<ServeLinesDetail>).detail;
    await this.#onServiceRequest((party, command) =>
      this.host.api.unmarkServed(party.id, items, command),
    );
  }

  async onServeGroup(event: Event): Promise<void> {
    const { groupId } = (event as CustomEvent<ServeGroupDetail>).detail;
    await this.#onServiceRequest((party, command) =>
      this.host.api.markGroupServed(party.id, groupId, command),
    );
  }

  async onSnoozeGroup(event: Event): Promise<void> {
    const { groupId, minutes } = (event as CustomEvent<SnoozeGroupDetail>).detail;
    await this.#onServiceRequest((party, command) =>
      this.host.api.snoozeGroup(party.id, groupId, minutes, command),
    );
  }

  async onUnsnoozeGroup(event: Event): Promise<void> {
    const { groupId } = (event as CustomEvent<UnsnoozeGroupDetail>).detail;
    await this.#onServiceRequest((party, command) =>
      this.host.api.unsnoozeGroup(party.id, groupId, command),
    );
  }

  async onSetLineCourse(event: Event): Promise<void> {
    const { lineNo, courseId, expectedEdit } = (
      event as CustomEvent<{
        lineNo: number;
        courseId: string | null;
        expectedEdit: BillEditExpected | null;
      }>
    ).detail;
    const billId = this.host.activeTabId;
    if (billId === undefined) return;
    const composition = this.host.billComposition([billId]);
    if (composition === null) return;
    if (
      expectedEdit == null ||
      expectedEdit.billId !== billId ||
      !this.host.billChoiceCurrent(expectedEdit)
    ) {
      this.host.errorKey = { code: "draft.out_of_date" };
      return;
    }
    const live = () =>
      this.host.billCompositionCurrent(composition) && this.host.billChoiceCurrent(expectedEdit);
    this.host.errorKey = undefined;
    try {
      await composition.api.setLineCourse(billId, lineNo, courseId, expectedEdit);
    } catch (error) {
      if (!live()) return;
      this.host.errorKey = tableWriteError(error);
    }
    if (live()) await this.host.loadTabLines();
  }

  async onSendLines(event: Event): Promise<void> {
    const { lineNos, expectedEdit } = (
      event as CustomEvent<{
        lineNos: number[];
        expectedEdit: BillEditExpected | null;
      }>
    ).detail;
    await this.#sendLines(lineNos, expectedEdit);
  }

  async #sendLines(lineNos: number[], expectedEdit: BillEditExpected | null): Promise<void> {
    const billId = this.host.activeTabId;
    if (billId === undefined) return;
    const composition = this.host.billComposition([billId]);
    if (composition === null) return;
    if (
      expectedEdit == null ||
      expectedEdit.billId !== billId ||
      !this.host.billChoiceCurrent(expectedEdit)
    ) {
      this.host.errorKey = { code: "draft.out_of_date" };
      return;
    }
    const live = () =>
      this.host.billCompositionCurrent(composition) && this.host.billChoiceCurrent(expectedEdit);
    this.host.errorKey = undefined;
    try {
      if (!(await this.host.partyKitchenNote.flush()) || !live()) return;
      const party = this.host.orderParty;
      if (party === null) return;
      const allergy = await this.host.tableAllergy.prepare(
        party.id,
        { kind: "lines", orderId: billId, lineNos },
        live,
      );
      if (allergy === null) return;
      const written = await this.host.tableAllergy.write(allergy, (command, signal) =>
        composition.api.sendLines(billId, lineNos, expectedEdit, command, {
          signal,
        }),
      );
      if (written === null) return;
    } catch (error) {
      if (!live()) return;
      await this.#onReleaseRefusal(error, "send");
      return;
    }
    if (live()) await this.host.loadTabLines();
  }
}
