import { inNumberOrder, MediaQueryController, type FloorMapTable } from "@waitron/ui";
import { html, nothing, type TemplateResult } from "lit";
import type { TableState } from "../api/floor-api.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import type { FloorJobActions, FloorOrderOpen } from "../state/floor-job-actions.js";
import {
  detailsHeading,
  groupName,
  needsMovingToday,
  normalGroupName,
  onTodaysPlan,
  savedNameUnder,
  seatsGuests,
  sheetActions,
  shownName,
  tablesTitle,
} from "../state/floor-today.js";
import type { FloorBookingMove } from "../widgets/floor-move-booking.js";
import type { FloorDeliveryMove } from "../widgets/floor-move-delivery.js";
import { floorDetailsSheet, type FloorDetailsOptions } from "../widgets/floor-table-menu.js";
import { leavingSheet } from "../widgets/leaving-sheet.js";
import type { SeatConfirmDetail } from "../widgets/seat-dialog.js";
import "../widgets/today-name-dialog.js";
import type {
  TillTodayNameDialog,
  TodayNameDetail,
  TodayNameRefusal,
} from "../widgets/today-name-dialog.js";
import { UPRIGHT_PHONE } from "../widgets/chooser-styles.js";
import { floorWaitingDialog } from "./floor-list-cards.js";
import {
  floorSeatDialog,
  readSeatBooking,
  seatHeading,
  type FloorSeating,
} from "./floor-seating.js";
import { needsClearing, type Waiting } from "./floor-table-indicators.js";
import type { FloorLayoutEdits } from "./till-floor-layout-edits.js";
import type { TillFloorScreen } from "./till-floor-screen.js";

export interface RenameShown {
  table: TableState;
  heading: string;
  normalName: string;
  savedValue: string;
}

export interface Renaming {
  tableId: string;
  /** The name at opening. The waiter's draft lives in the window's own `value`; this one is never
   * changed, so a floor read never replaces what the waiter typed. */
  value: string;
  /** The tables of its group at opening, or null: a rename in a group renames the group, so the
   * window closes when that changes before Save. */
  group: string | null;
  /** What the window showed at Save, until the answer arrives. */
  sent: RenameShown | null;
  refusal: TodayNameRefusal | null;
}

export interface FloorTableDetails {
  tableId: string;
  restoreFocus: () => void;
  draft: boolean;
}

interface FloorTableDialogsOptions {
  host: TillFloorScreen;
  zone: () => { activeKey: string | undefined; onMap: FloorMapTable[]; visible: TableState[] };
  showAllZones: () => boolean;
  drawnAt: () => number;
  emit: (type: string, detail: unknown) => void;
  layoutEdits: FloorLayoutEdits;
  jobActions: FloorJobActions;
  deliveryMove: FloorDeliveryMove;
  seating: () => FloorSeating | null;
  setSeating: (value: FloorSeating | null) => void;
  clearing: () => TableState | null;
  setClearing: (value: TableState | null) => void;
  moving: () => TableState | null;
  setMoving: (value: TableState | null) => void;
  details: () => FloorTableDetails | null;
  setDetails: (value: FloorTableDetails | null) => void;
  renaming: () => Renaming | null;
  setRenaming: (value: Renaming | null) => void;
  setRefusal: (value: string | null) => void;
  setRefusedZoneId: (value: string | null) => void;
}

export class FloorTableDialogs {
  readonly #uprightPhone: MediaQueryController;

  constructor(private readonly options: FloorTableDialogsOptions) {
    this.#uprightPhone = new MediaQueryController(options.host, UPRIGHT_PHONE);
  }

  openTable(
    table: TableState,
    seat: { heading: string; withTableIds: string[] } | null = null,
    seatingRefusal?: string,
    job?: FloorOrderOpen,
    bookingChanged = false,
  ): void {
    const { host } = this.options;
    if (host.offlineAt !== undefined || !host.tables.some(({ id }) => id === table.id)) return;
    if (
      host.handheld &&
      job?.draft &&
      !("floorAction" in job) &&
      table.party &&
      host.hasFloorDraft?.(table.party)
    ) {
      this.options.emit("open-table", { tableId: table.id, seated: true, draft: true });
      return;
    }
    const clearing = this.#toClear(table);
    if (clearing) {
      this.options.setClearing(clearing);
      return;
    }
    if (needsMovingToday(table)) {
      this.options.setMoving(table);
      return;
    }
    if (table.party === null && !table.hasOpenTab) {
      const zone = host.zones.find((candidate) => candidate.id === table.zoneId);
      if (zone !== undefined && (!seatsGuests(zone) || (zone.closed && !host.canChangeToday))) {
        this.options.setRefusal(null);
        this.options.setRefusedZoneId(zone.id);
        return;
      }
      this.options.setRefusedZoneId(null);
      if (!host.canChangeToday) {
        this.options.setRefusal(codeMessage("device.forbidden_action"));
        return;
      }
      if (seatingRefusal !== undefined) {
        this.options.setRefusal(seatingRefusal);
        return;
      }
      const seating =
        seat === null
          ? {
              table,
              ...seatHeading(table, this.#mergeOf(table)),
              bookingChanged,
              booking: undefined,
            }
          : { table, ...seat, booking: undefined };
      this.options.setSeating(seating);
      void this.#readSeatBooking(seating);
      return;
    }
    this.options.emit("open-table", { tableId: table.id, seated: true, ...job });
  }

  async #readSeatBooking(seating: FloorSeating): Promise<void> {
    const { host } = this.options;
    const { api, operatorSession } = host;
    const result = await readSeatBooking(api, seating);
    const current = () =>
      host.isConnected &&
      this.options.seating() === seating &&
      host.api === api &&
      host.operatorSession === operatorSession;
    if (!current()) return;
    if (api && !seating.withTableIds?.length && !("failed" in result)) {
      try {
        const list = await api.getSeatBooking(seating.table.id, [], "choices");
        if (current()) this.options.setSeating({ ...seating, ...result, choices: list?.choices });
      } catch {
        if (current()) this.options.setSeating({ ...seating, ...result, failed: true });
      }
      return;
    }
    this.options.setSeating({ ...seating, ...result });
  }

  #onSeatConfirm(detail: SeatConfirmDetail, seating: FloorSeating): void {
    const { host } = this.options;
    if (
      this.options.seating() !== seating ||
      !host.canChangeToday ||
      [seating.table.id, ...(seating.withTableIds ?? [])].some(
        (id) => !host.tables.some((table) => table.id === id),
      )
    )
      return;
    this.options.setSeating(null);
    const { table, withTableIds } = seating;
    this.options.emit("open-table", {
      tableId: table.id,
      seated: false,
      ...detail,
      ...(withTableIds === undefined ? {} : { withTableIds }),
    });
  }

  showDetails(tableId: string, restoreFocus: () => void, draft: boolean): void {
    const { host } = this.options;
    if (host.offlineAt === undefined && host.tables.some(({ id }) => id === tableId))
      this.options.setDetails({ tableId, restoreFocus, draft });
  }

  /** The tables of the merge `table` is drawn in, or null for a table drawn on its own. */
  #mergeOf(table: TableState): TableState[] | null {
    const joinId = table.today?.joinId;
    if (joinId == null) return null;
    const { activeKey, onMap, visible } = this.options.zone();
    if (this.options.showAllZones() && table.zoneId !== activeKey) {
      if (!onTodaysPlan(table)) return null;
      return this.options.host.tables.filter(
        (each) =>
          each.zoneId === table.zoneId && each.today?.joinId === joinId && onTodaysPlan(each),
      );
    }
    const ids = new Set(onMap.filter((drawn) => drawn.joinId === joinId).map((drawn) => drawn.id));
    return ids.has(table.id) ? visible.filter((each) => ids.has(each.id)) : null;
  }

  /** The name of the merge `table` is drawn in, or null for a table drawn on its own. */
  mergeName(table: TableState): string | null {
    const members = this.#mergeOf(table);
    return members === null ? null : groupName(members);
  }

  /** The name `table` is shown under: its merge's, else its own. */
  shownAs(table: TableState): string {
    return this.mergeName(table) ?? shownName(table);
  }

  /** The party `table` is linked to on the map (a party drawn as two or more groups), or null. */
  linkOf(table: TableState): string | null {
    return this.options.zone().onMap.find((drawn) => drawn.id === table.id)?.linkId ?? null;
  }

  /** A linked party's name as one list: every one of its tables, a group with a name for today
   * by that name once, in their first tables' order. */
  linkName(linkId: string): string {
    const { onMap, visible } = this.options.zone();
    const ids = new Set(onMap.filter((drawn) => drawn.linkId === linkId).map((drawn) => drawn.id));
    const tables = visible.filter((each) => ids.has(each.id));
    if (tables.every((each) => each.today?.name == null && each.today?.joinName == null))
      return tablesTitle(tables.map((each) => each.label).sort(inNumberOrder));
    const groups = new Map<string, TableState[]>();
    for (const each of tables) {
      const key = each.today?.joinId ?? `table:${each.id}`;
      groups.set(key, [...(groups.get(key) ?? []), each]);
    }
    const firstLabel = (members: TableState[]) =>
      members.map((each) => each.label).sort(inNumberOrder)[0]!;
    return tablesTitle(
      [...groups.values()]
        .sort((a, b) => inNumberOrder(firstLabel(a), firstLabel(b)))
        .flatMap((members) => {
          const joinName = members[0]!.today?.joinName;
          return joinName == null ? members.map(shownName).sort(inNumberOrder) : [joinName];
        }),
    );
  }

  #detailsSheet(bookingMove: FloorBookingMove): TemplateResult | typeof nothing {
    const { host, layoutEdits, jobActions, deliveryMove } = this.options;
    const details = this.options.details();
    if (details === null) return nothing;
    const table = host.tables.find((candidate) => candidate.id === details.tableId)!;
    const members = this.#mergeOf(table);
    const heading = detailsHeading(
      table,
      members === null ? null : (table.today?.joinName ?? normalGroupName(members)),
    );
    const close = () => {
      if (this.options.details() !== details) return;
      this.options.setDetails(null);
      details.restoreFocus();
    };
    const jobs = host.orderJobs;
    const inGroup = (id: string) =>
      id === table.id ||
      table.party?.tableIds.includes(id) ||
      members?.some((member) => member.id === id);
    const waiting = jobs?.orders.find((row) => "alert" in row && inGroup(row.tableId));
    const declined = jobs?.orders.find((row) => !("alert" in row) && inGroup(row.tableId));
    const booked = table.nextReservation?.due
      ? table
      : host.tables.find((other) => other.nextReservation?.due && inGroup(other.id));
    return floorDetailsSheet({
      group: host.tables.filter((each) => inGroup(each.id)),
      reviewOrder:
        jobs && waiting && host.offlineAt === undefined && jobs.busy !== waiting.submissionId
          ? () => {
              close();
              jobs.choose(waiting);
            }
          : undefined,
      allowOrders:
        jobs && declined && host.offlineAt === undefined && jobs.busy !== declined.submissionId
          ? () => {
              close();
              jobs.choose(declined);
            }
          : undefined,
      table,
      close,
      heading,
      savedName: savedNameUnder(table, heading),
      now: this.options.drawnAt(),
      primary: this.#detailsPrimary(table, details.draft),
      actions: host.canChangeToday,
      canAnswerWarnings: host.canAnswerWarnings,
      answeringWarnings: host.answeringWarnings,
      tables: host.tables,
      offersJoinWith: layoutEdits.offersJoinWith(table),
      api: host.api,
      personId: host.personId,
      billBusy: jobActions.busy,
      choose: (kind, partyId) =>
        this.openTable(table, null, undefined, {
          floorAction: { kind, partyId },
          ...(details.draft ? { draft: true } : {}),
        }),
      requestBill: (party, requested) => void jobActions.requestBill(party, requested, close),
      todayAction: (event) => layoutEdits.onTodayAction(event),
      moveBooking:
        host.canChangeToday && host.offlineAt === undefined && booked
          ? () => {
              close();
              bookingMove.open(booked);
            }
          : undefined,
      moveDelivery: host.canChangeToday ? deliveryMove.open : undefined,
    });
  }

  #toClear(table: TableState): TableState | undefined {
    return needsClearing(table) ? table : this.#mergeOf(table)?.find(needsClearing);
  }

  #detailsPrimary(table: TableState, draft: boolean): FloorDetailsOptions["primary"] {
    const clearing = this.#toClear(table);
    if (clearing)
      return { clearing, label: "floor.mark_cleared", run: () => this.markCleared(clearing) };
    if (needsMovingToday(table))
      return this.options.host.canChangeToday
        ? { label: "floor.mark_moved", run: () => this.markMoved(table) }
        : undefined;
    if (table.party !== null || table.hasOpenTab)
      return {
        label: "floor.menu_open",
        run: () => this.openTable(table, null, undefined, draft ? { draft: true } : undefined),
      };
    if (this.options.host.canChangeToday)
      return { label: "floor.menu_seat", run: () => this.openTable(table) };
  }

  markCleared(table: TableState): void {
    const { host } = this.options;
    if (host.offlineAt !== undefined || !host.tables.some(({ id }) => id === table.id)) return;
    this.options.setClearing(null);
    this.options.emit("mark-cleared", { tableId: table.id });
  }

  markMoved(table: TableState): void {
    if (this.options.host.offlineAt !== undefined) return;
    this.options.setMoving(null);
    this.options.layoutEdits.sendTodayAction(table, (api, sent) =>
      api.markMovedToday(table.id, sent),
    );
  }

  leaveHere(table: TableState): void {
    if (this.options.host.offlineAt !== undefined) return;
    this.options.setMoving(null);
    this.options.layoutEdits.sendTodayAction(table, (api, sent) =>
      api.leaveHereToday(table.id, sent),
    );
  }

  /** A table in a group renames the group. */
  renameOpening(table: TableState): Renaming {
    const members = this.#mergeRead(table);
    return {
      tableId: table.id,
      value: (members === null ? table.today?.name : table.today?.joinName) ?? "",
      group: this.#groupKey(table),
      sent: null,
      refusal: null,
    };
  }

  /** The tables of `table`'s merge in the floor read now, or null for a table on its own.
   * `#mergeOf` gives the merge as last drawn, which a floor read can be ahead of. */
  #mergeRead(table: TableState): TableState[] | null {
    const joinId = table.today?.joinId ?? null;
    if (joinId === null || !onTodaysPlan(table)) return null;
    return this.options.host.tables.filter(
      (each) => each.zoneId === table.zoneId && each.today?.joinId === joinId && onTodaysPlan(each),
    );
  }

  #groupKey(table: TableState): string | null {
    const members = this.#mergeRead(table);
    return members === null
      ? null
      : members
          .map((each) => each.id)
          .sort()
          .join(" ");
  }

  /** The table Rename was opened on, while it still offers Rename. */
  #renamable(tableId: string): TableState | undefined {
    return this.options.host.tables.find(
      (each) => each.id === tableId && sheetActions(each).includes("rename"),
    );
  }

  /** While its name is out, the window keeps what it showed until its table leaves the floor read;
   * otherwise it is shown, as the floor reads the table now, while the table offers Rename in the
   * group it was opened in. */
  renameShown(renaming: Renaming): RenameShown | undefined {
    if (renaming.sent !== null)
      return this.options.host.tables.some((each) => each.id === renaming.tableId)
        ? renaming.sent
        : undefined;
    const table = this.#renamable(renaming.tableId);
    if (table === undefined || this.#groupKey(table) !== renaming.group) return undefined;
    const members = this.#mergeRead(table);
    const name = members === null ? shownName(table) : groupName(members);
    return {
      table,
      heading: t("floor.rename_title").replace("{table}", () => name),
      normalName: members === null ? table.label : normalGroupName(members),
      savedValue: (members === null ? table.today?.name : table.today?.joinName) ?? "",
    };
  }

  #renameWindow(): TemplateResult | typeof nothing {
    const renaming = this.options.renaming();
    const shown = renaming === null ? undefined : this.renameShown(renaming);
    if (renaming === null || shown === undefined) return nothing;
    return html`<till-today-name-dialog
      .heading=${shown.heading}
      .value=${renaming.value}
      .savedValue=${shown.savedValue}
      .normalName=${shown.normalName}
      .busy=${renaming.sent !== null}
      .refusal=${renaming.refusal}
      @today-name-confirm=${(event: CustomEvent<TodayNameDetail>) => {
        event.stopPropagation();
        void this.options.layoutEdits.rename(
          event.currentTarget as TillTodayNameDialog,
          event.detail.name,
        );
      }}
      @today-name-cancel=${(event: Event) => {
        event.stopPropagation();
        this.options.setRenaming(null);
      }}
    ></till-today-name-dialog>`;
  }

  #waitingDialog(kind: Waiting): TemplateResult | typeof nothing {
    return floorWaitingDialog(
      kind,
      kind === "clear" ? this.options.clearing() : this.options.moving(),
      this.#actsOn(kind),
      {
        close: () => {
          if (kind === "clear") this.options.setClearing(null);
          else this.options.setMoving(null);
        },
        leaveHere: (table) => this.leaveHere(table),
        markWaiting: (action, table) => this.#markWaiting(action, table),
      },
      this.#uprightPhone.matches,
    );
  }

  #actsOn(kind: Waiting): boolean {
    return kind === "clear" || this.options.host.canChangeToday;
  }

  #markWaiting(kind: Waiting, table: TableState): void {
    if (kind === "clear") this.markCleared(table);
    else this.markMoved(table);
  }

  render(bookingMove: FloorBookingMove) {
    const { host, layoutEdits, deliveryMove } = this.options;
    return html`${floorSeatDialog(
      this.options.seating(),
      host,
      (detail, seating) => this.#onSeatConfirm(detail, seating),
      (seat) => {
        const pending = { ...seat, booking: undefined, failed: false };
        this.options.setSeating(pending);
        return this.#readSeatBooking(pending);
      },
      () => {
        this.options.setSeating(null);
      },
    )}
    ${this.#waitingDialog("clear")} ${this.#waitingDialog("move")}
    ${leavingSheet(this.#detailsSheet(bookingMove))} ${leavingSheet(layoutEdits.seatsPrompt())}
    ${leavingSheet(layoutEdits.splitJoined())} ${this.#renameWindow()} ${layoutEdits.joinWith()}
    ${leavingSheet(deliveryMove.render())} ${leavingSheet(bookingMove.render())}`;
  }
}
