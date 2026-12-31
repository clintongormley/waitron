import { knownGuestCount } from "../widgets/floor-question.js";
import { inNumberOrder, type FloorMapDrop } from "@waitron/ui";
import { html, nothing, type TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type {
  FloorAnswer,
  FloorZone,
  JoinMerge,
  TableParty,
  TableState,
  TodayPlacement,
} from "../api/floor-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "../state/draft-sync.js";
import { otherPartyRead, seatedRead } from "../widgets/table-targets.js";
import "../widgets/today-seats-dialog.js";
import type { TodaySeatsDetail } from "../widgets/today-seats-dialog.js";
import "../widgets/join-with-dialog.js";
import type { JoinWithPickDetail } from "../widgets/join-with-dialog.js";
import "../widgets/split-joined-dialog.js";
import type { SplitJoinedDetail, TillSplitJoinedDialog } from "../widgets/split-joined-dialog.js";
import type { TillTodayNameDialog } from "../widgets/today-name-dialog.js";
import {
  type DropAction,
  type SheetAction,
  backGroupRefusal,
  dropAction,
  dropSeatingRefusal,
  groupSplitOf,
  joinSeatHeading,
  nextFloorMoment,
  onTodaysPlan,
  pendingPlaces,
  seatsAtFreeTable,
  seatsGuests,
  sheetActions,
  shownName,
  spareSpot,
  type CarriedRevision,
} from "../state/floor-today.js";
import { soonestBooking } from "../state/floor-look.js";
import { drawnGroupKey, seatsFor, totalSeats } from "../state/floor-map.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import type { Renaming, RenameShown } from "./till-floor-table-dialogs.js";

import { checkedBanner, JoinWarnings } from "./floor-layout-warnings.js";

/** `poll` is the 15-second re-read; `zones` asks for the zones as well as the tables. */
export interface FloorRefreshDetail {
  poll?: true;
  zones?: true;
}

type JoinAction = Extract<DropAction, { kind: "join" }>;

export interface FloorJoinRefusal {
  cause: unknown;
  api: TillApi;
  operatorSession: number;
  parties: readonly { party: TableParty; edits: BillEditExpected[] }[];
  current: () => boolean;
}

/** What a floor change was asked under; a change to any of it retires the question. */
interface FloorContext {
  api: TillApi;
  operatorSession: number;
  connection: number;
  zone: string | undefined;
  selectedZone: string | undefined;
}

interface PendingDrop {
  context: FloorContext;
  places: Map<string, TodayPlacement>;
  acrossZones: boolean;
  answeredAt?: number;
}

interface FloorJoin extends FloorContext {
  drop: PendingDrop;
  action: JoinAction;
  room: Room;
  read: AbortController;
  parties: { party: TableParty; edits: BillEditExpected[] }[];
}

export type ZonedTable = TableState & { zoneId: string };

/** A room and its revision as the screen saw it when a change was asked for. */
interface Room {
  zoneId: string;
  revision: number | null;
}

interface SplitShown {
  joined: TableState;
  parts: TableState[];
  name: string;
  guestsMoveTo(ticked: readonly string[]): string[];
  strandsGuests(ticked: readonly string[]): boolean;
}

interface SplittingJoined {
  tableId: string;
  /** What the window showed when Split was pressed, until its answer arrives. */
  sent: SplitShown | null;
  refusal: { code: string; field?: string } | null;
}

/** A server refusal: its code, and its params as the client spreads them beside it. */
export type Refused = { code?: string; field?: unknown } & Record<string, unknown>;

interface AskingSeats {
  heading: string;
  guestCount?: number | null;
  seats: number | null;
  action: "join" | "save";
  resend: (seats: number) => void;
  context: FloorContext;
  drop?: PendingDrop;
}

interface FloorLayoutEditsOptions {
  host: TillFloorScreen;
  zone: () => { activeKey: string | undefined; view: string; visible: ZonedTable[] };
  openTable: (
    table: TableState,
    seat: { heading: string; withTableIds: string[] },
    seatingRefusal: string | undefined,
  ) => void;
  shownAs: (table: TableState) => string;
  linkOf: (table: TableState) => string | null;
  linkName: (linkId: string) => string;
  mergeName: (table: TableState) => string | null;
  refusalText: (refused: Refused, withBookingTime?: boolean) => string;
  setRefusal: (refusal: string | null, bookedTakeOff?: Refused) => void;
  clearRefusedZone: () => void;
  requestFloorRefresh: (detail?: FloorRefreshDetail) => void;
  openRename: (table: TableState) => void;
  renaming: () => Renaming | null;
  renameShown: (renaming: Renaming) => RenameShown | undefined;
  setRenaming: (renaming: Renaming | null) => void;
}

export class FloorLayoutEdits {
  readonly #todayTurns = new Map<string | null, Promise<void>>();
  readonly warnings = new JoinWarnings(() => this.options.host.requestUpdate());
  #joinWork: FloorJoin | null = null;
  #connection = 0;
  #drops = new Set<PendingDrop>();
  #carried = new Map<string | null, CarriedRevision>();
  #sendingToday: ReadonlySet<string> = new Set();
  #askingSeats: AskingSeats | null = null;
  #joiningWith: { tableId: string } | null = null;
  #splittingJoined: SplittingJoined | null = null;

  constructor(private readonly options: FloorLayoutEditsOptions) {}

  layoutBanner(activeKey: string | undefined) {
    const { host } = this.options;
    const zone = host.zones.find(({ id }) => id === activeKey);
    if (!host.canChangeToday || !zone?.layoutDue) return nothing;
    const { periodName, setId, revision: offered } = zone.layoutDue;
    return checkedBanner(host, periodName, (event, sent) =>
      this.onZoneChange(
        event,
        zone.id,
        (api) => api.updateLayoutToday(zone.id, { setId, revision: offered }, sent),
        { zones: true },
      ),
    );
  }

  zoneMenu(planned: boolean, phone: boolean): TemplateResult | typeof nothing {
    const { host } = this.options;
    const { activeKey, visible } = this.options.zone();
    const zone = host.zones.find((each) => each.id === activeKey) ?? null;
    const zoneId = zone?.id ?? null;
    const canChange = zone !== null && (planned || zone.hasPlan) && host.canChangeToday;
    if (!canChange) return nothing;
    return html`<till-floor-zone-menu
      .api=${host.api}
      .operatorSession=${host.operatorSession}
      .revision=${this.#revision(zoneId)}
      @layout-busy=${() => host.requestUpdate()}
      .zone=${zone}
      .tables=${visible}
      .phone=${phone}
      .embedded=${host.useFloorFooter}
      .canChangeToday=${canChange}
      .offline=${host.offlineAt !== undefined}
      @zone-place-spare=${(event: CustomEvent<{ tableId: string }>) =>
        this.onZoneChange(event, zoneId, (api, revision) =>
          this.send(revision, (sent) =>
            api.placeSpareToday(event.detail.tableId, spareSpot(this.options.zone().visible), sent),
          ),
        )}
      @zone-put-back=${(event: CustomEvent<{ tableId: string }>) =>
        this.onZoneChange(event, zoneId, (api, revision) =>
          this.send(revision, (sent) => api.putBackToday(event.detail.tableId, sent)),
        )}
      @zone-reset=${(event: CustomEvent<{ zoneId: string; revision?: number | null }>) => {
        const { zoneId: id, revision: sent } = event.detail;
        this.onZoneChange(
          event,
          id,
          (api, revision) => api.resetZoneToday(id, sent === undefined ? revision : sent),
          { zones: true },
        );
      }}
    ></till-floor-zone-menu>`;
  }

  get pendingDrops(): ReadonlySet<PendingDrop> {
    return this.#drops;
  }

  isSending(tableId: string): boolean {
    return this.#sendingToday.has(tableId);
  }

  disconnected(): void {
    this.#connection++;
    this.retireStale();
  }

  #setSendingToday(value: ReadonlySet<string>): void {
    if (this.#sendingToday === value) return;
    this.#sendingToday = value;
    this.options.host.requestUpdate();
  }

  #setAskingSeats(value: AskingSeats | null): void {
    if (this.#askingSeats === value) return;
    this.#askingSeats = value;
    this.options.host.requestUpdate();
  }

  #setJoiningWith(value: { tableId: string } | null): void {
    if (this.#joiningWith === value) return;
    this.#joiningWith = value;
    this.options.host.requestUpdate();
  }

  #setSplittingJoined(value: SplittingJoined | null): void {
    if (this.#splittingJoined === value) return;
    this.#splittingJoined = value;
    this.options.host.requestUpdate();
  }

  offersJoinWith(table: TableState): boolean {
    if (seatsGuests(this.options.host.zones.find((zone) => zone.id === table.zoneId))) return true;
    const joining = this.#joining(table.id);
    return joining !== undefined && this.#joinTargets(joining, joining.today.placement).length > 0;
  }

  reconcileDialogs(): void {
    if (this.#joiningWith !== null && this.#joining(this.#joiningWith.tableId) === undefined)
      this.#setJoiningWith(null);
    if (this.#splittingJoined !== null && this.#splitShown(this.#splittingJoined) === undefined) {
      if (this.#splittingJoined.refusal !== null)
        this.options.setRefusal(codeMessage(this.#splittingJoined.refusal.code));
      this.#setSplittingJoined(null);
    }
  }

  sendTodayAction(
    table: TableState,
    call: (api: TillApi, revision: number) => Promise<FloorAnswer>,
  ): void {
    const api = this.options.host.api;
    if (api === undefined || !this.options.host.tables.some((current) => current.id === table.id))
      return;
    if (this.#sendingToday.has(table.id)) return;
    this.options.setRefusal(null);
    this.#setSendingToday(new Set(this.#sendingToday).add(table.id));
    this.#queueToday(table.zoneId, async () => {
      try {
        await this.#settle(this.send(this.#revision(table.zoneId), (sent) => call(api, sent)));
      } finally {
        const sending = new Set(this.#sendingToday);
        sending.delete(table.id);
        this.#setSendingToday(sending);
      }
    });
  }

  #queueToday(zoneId: string | null, run: () => Promise<void>): void {
    const previous = this.#todayTurns.get(zoneId) ?? Promise.resolve();
    const turn = previous.then(run).finally(() => {
      if (this.#todayTurns.get(zoneId) === turn) this.#todayTurns.delete(zoneId);
    });
    this.#todayTurns.set(zoneId, turn);
  }

  #previewDrop(api: TillApi, action: DropAction): PendingDrop {
    const drop = {
      context: this.#context(api),
      places: pendingPlaces(this.options.zone().visible, action),
      acrossZones: action.kind === "move",
    };
    this.#drops = new Set(this.#drops).add(drop);
    this.options.host.requestUpdate();
    return drop;
  }

  #forgetDrop(drop: PendingDrop | undefined): void {
    if (drop === undefined || !this.#drops.delete(drop)) return;
    this.#drops = new Set(this.#drops);
    this.options.host.requestUpdate();
  }

  #dropCurrent(drop: PendingDrop): boolean {
    return this.#drops.has(drop) && this.#inContext(drop.context, drop.acrossZones);
  }

  /** The room's revision as this screen last saw it: the highest of its read and each answer, its
   * own or the app's, that came after that read started. A room's revision only rises within one
   * venue database, so of a read and an answer that overlapped, the higher is the later; an answer
   * that came before the read started is left out, so a lower revision a read brings still counts. */
  #revision(zoneId: string | null): number | null {
    const read =
      this.options.host.tables.find((each) => each.zoneId === zoneId && each.today !== null)?.today!
        .zoneRevision ?? null;
    const answered = [
      this.#carried.get(zoneId),
      this.options.host.carriedRevisions.get(zoneId),
    ].flatMap((carried) =>
      carried !== undefined && this.options.host.tablesReadAt < carried.answeredAt
        ? [carried.revision]
        : [],
    );
    return answered.length === 0 ? read : Math.max(...answered, read ?? 0);
  }

  #dropRoom(tableId: string): Room {
    const { zoneId } = this.options.zone().visible.find((each) => each.id === tableId)!;
    return { zoneId, revision: this.#revision(zoneId) };
  }

  #dropZone(tableId: string): FloorZone | undefined {
    const { zoneId } = this.options.zone().visible.find((each) => each.id === tableId)!;
    return this.options.host.zones.find((zone) => zone.id === zoneId);
  }

  /** A null revision is answered here as a stale one is, without being sent: only the zone routes
   * accept null. */
  send<T>(revision: number | null, call: (revision: number) => Promise<T>): Promise<T> {
    return revision === null ? Promise.reject({ code: "floor_today.out_of_date" }) : call(revision);
  }

  onDragEnd(event: Event): void {
    event.stopPropagation();
    this.#onDrop((event as CustomEvent<FloorMapDrop>).detail);
  }

  #onDrop(drop: FloorMapDrop): void {
    this.clearJoin();
    this.options.setRefusal(null);
    this.options.clearRefusedZone();
    const action = dropAction(this.options.zone().visible, drop);
    if (seatsAtFreeTable(action) && !seatsGuests(this.#dropZone(drop.tableId))) {
      this.options.setRefusal(codeMessage("service_zone.mode_incompatible"));
      return;
    }
    switch (action.kind) {
      case "say":
        this.options.setRefusal(action.message);
        return;
      case "move": {
        const api = this.options.host.api;
        if (api === undefined) return;
        const preview = this.#previewDrop(api, action);
        const { zoneId } = this.#dropRoom(drop.tableId);
        this.#queueToday(zoneId, async () => {
          if (!this.#dropCurrent(preview)) return;
          await this.#settle(
            this.send(this.#revision(zoneId), (revision) =>
              api.moveToday(action.tableId, { x: action.x, y: action.y }, revision),
            ),
            { drop: preview },
          );
        });
        return;
      }
      case "merge": {
        const api = this.options.host.api;
        if (api === undefined) return;
        const preview = this.#previewDrop(api, action);
        const revision = this.#dropRoom(drop.tableId).revision;
        this.#setAskingSeats({
          heading: joinSeatHeading(
            this.options.host.tables,
            action.tableId,
            action.targetId,
            action.heading,
          ),
          seats: this.#joinSeats(action.tableId, action.targetId),
          action: "join",
          resend: (chosen) => void this.#merge(api, action, revision, chosen, preview),
          context: preview.context,
          drop: preview,
        });
        return;
      }
      case "seat": {
        const table = this.options.zone().visible.find((each) => each.id === action.tableId)!;
        this.options.openTable(
          table,
          {
            heading: action.heading,
            withTableIds: action.withTableIds,
          },
          dropSeatingRefusal(action, this.options.zone().visible),
        );
        return;
      }
      case "join": {
        if (this.options.host.api === undefined) return;
        const blocked = dropSeatingRefusal(action, this.options.zone().visible);
        if (blocked !== undefined) {
          this.options.setRefusal(blocked);
          return;
        }
        const preview = this.#previewDrop(this.options.host.api, action);
        const room = this.#dropRoom(drop.tableId);
        void this.#prepareJoin(this.options.host.api, action, room, preview);
        return;
      }
      default:
        return;
    }
  }

  onTodayAction(event: Event): void {
    event.stopPropagation();
    this.options.setRefusal(null);
    const { action: menuAction, tableId } = (
      event as CustomEvent<{ action?: SheetAction; tableId: string }>
    ).detail;
    const action = event.type === "wt-table-bin-drop" ? "take-off" : menuAction;
    const table = this.options.host.tables.find((each) => each.id === tableId);
    const api = this.options.host.api;
    if (api === undefined || table === undefined) return;
    const revision = this.#revision(table.zoneId);
    const send = (call: (revision: number) => Promise<FloorAnswer>) =>
      void this.#settle(this.send(revision, call));
    switch (action) {
      case "join-with":
        this.#setJoiningWith({ tableId });
        return;
      case "split-off":
        this.#setSplittingJoined({ tableId, sent: null, refusal: null });
        return;
      case "rotate":
        send((sent) => api.rotateToday(table.id, sent));
        return;
      case "seats":
        this.#setAskingSeats({
          heading: t("floor.seats_title").replace("{table}", () => this.options.shownAs(table)),
          seats: seatsFor(table) ?? 0,
          action: "save",
          resend: (seats) => send((sent) => api.setSeatsToday(table.id, seats, sent)),
          context: this.#context(api),
        });
        return;
      case "rename":
        this.options.openRename(table);
        return;
      case "back":
        void this.#settle(
          this.send(revision, (sent) => api.backToSavedToday(table.id, sent)),
          {
            offerRefusal: (cause) => {
              const refused = (cause ?? {}) as Refused;
              const member = this.options.host.tables.find(({ id }) => id === refused.tableId);
              const words = backGroupRefusal(refused.code, table, member);
              if (words === undefined) return false;
              this.options.setRefusal(words);
              return true;
            },
          },
        );
        return;
      case "take-off": {
        const context = this.#context(api);
        const view = this.options.zone().view;
        this.#queueToday(table.zoneId, async () => {
          if (!this.#inContext(context, true)) return;
          await this.#settle(
            this.send(this.#revision(table.zoneId), (sent) => api.takeOffToday(table.id, sent)),
            {
              offerRefusal: (cause) => {
                if (!this.#inContext(context, true)) return true;
                const refused = (cause ?? {}) as Refused;
                const canMoveBooking =
                  refused.code === "table.booked" &&
                  this.#inContext(context) &&
                  this.options.zone().view === view &&
                  this.options.host.canChangeToday;
                this.options.setRefusal(
                  this.options.refusalText(refused, true),
                  canMoveBooking ? refused : undefined,
                );
                return true;
              },
            },
          );
        });
        return;
      }
    }
  }

  /** The zone's table Join with… was opened for, while the map draws it. */
  #joining(tableId: string): (ZonedTable & { today: { placement: TodayPlacement } }) | undefined {
    return this.options
      .zone()
      .visible.find(
        (each): each is ZonedTable & { today: { placement: TodayPlacement } } =>
          each.id === tableId && each.today?.placement != null,
      );
  }

  /**
   * One per group of the zone on today's plan, a party linked across groups counting once, its first member
   * in label order named by its linked party's name, else its merge's, else its own, carrying the group's soonest booking, leaving out every group a drop of `table` on it would do nothing with,
   * or would seat guests at a table that cannot take them, sorted by those names.
   */
  #joinTargets(table: TableState, from: TodayPlacement): TableState[] {
    const zoneTables = this.options.zone().visible;
    const seats = seatsGuests(this.options.host.zones.find((zone) => zone.id === table.zoneId));
    const seen = new Set<string>();
    const targets: TableState[] = [];
    const drawn = zoneTables.filter(onTodaysPlan);
    const groupOf = (each: TableState) => drawnGroupKey(each, this.options.linkOf(each));
    for (const each of [...drawn].sort((a, b) => inNumberOrder(a.label, b.label))) {
      const linkId = this.options.linkOf(each);
      const group = groupOf(each);
      if (seen.has(group)) continue;
      seen.add(group);
      const drop = { tableId: table.id, x: from.x, y: from.y, targetId: each.id };
      const action = dropAction(zoneTables, drop);
      if (
        action.kind === "none" ||
        (!seats && seatsAtFreeTable(action)) ||
        dropSeatingRefusal(action, zoneTables) !== undefined
      )
        continue;
      const label = linkId === null ? this.options.mergeName(each) : this.options.linkName(linkId);
      // `tableTarget` draws a table's own name for today ahead of its label.
      targets.push({
        ...each,
        label: label ?? shownName(each),
        today: { ...each.today!, name: null },
        nextReservation: soonestBooking(drawn.filter((member) => groupOf(member) === group)),
      });
    }
    return targets.sort((a, b) => inNumberOrder(a.label, b.label));
  }

  /** The dialog is drawn only while `#joining` finds its table, so the pick finds it too. */
  #onJoinWithPick(event: Event): void {
    event.stopPropagation();
    const { tableId, targetId } = (event as CustomEvent<JoinWithPickDetail>).detail;
    const { x, y } = this.#joining(tableId)!.today.placement;
    this.#onDrop({ tableId, x, y, targetId });
  }

  joinWith(): TemplateResult | typeof nothing {
    const joining =
      this.#joiningWith === null ? undefined : this.#joining(this.#joiningWith.tableId);
    if (joining === undefined) return nothing;
    return html`<till-join-with-dialog
      .table=${joining}
      .targets=${this.#joinTargets(joining, joining.today.placement)}
      .heading=${t("floor.join_with_title").replace("{table}", () => shownName(joining))}
      @join-with-pick=${(event: Event) => this.#onJoinWithPick(event)}
      @join-with-close=${(event: Event) => {
        event.stopPropagation();
        this.#setJoiningWith(null);
      }}
    ></till-join-with-dialog>`;
  }

  clearJoin(): void {
    if (this.#joinWork === null) return;
    this.#joinWork.read.abort();
    this.#forgetDrop(this.#joinWork.drop);
    this.#joinWork = null;
    this.#setAskingSeats(null);
  }

  #context(api: TillApi): FloorContext {
    return {
      api,
      operatorSession: this.options.host.operatorSession,
      connection: this.#connection,
      zone: this.options.zone().activeKey,
      selectedZone: this.options.host.selectedZoneId,
    };
  }

  #inContext(context: FloorContext, acrossZones = false): boolean {
    return (
      this.options.host.isConnected &&
      this.options.host.api === context.api &&
      this.options.host.operatorSession === context.operatorSession &&
      this.#connection === context.connection &&
      (acrossZones ||
        (this.options.zone().activeKey === context.zone &&
          this.options.host.selectedZoneId === context.selectedZone))
    );
  }

  #joinCurrent(asked: FloorJoin): boolean {
    return this.#joinWork === asked && this.#inContext(asked);
  }

  retireStale(): void {
    this.warnings.retireStale();
    if (this.#joinWork !== null && !this.#joinCurrent(this.#joinWork)) this.clearJoin();
    if (this.#askingSeats !== null && !this.#inContext(this.#askingSeats.context))
      this.#closeSeats();
    // A read started before the answer may still show the old placement.
    for (const drop of this.#drops) {
      if (
        !this.#dropCurrent(drop) ||
        (this.options.host.tablesAnswered &&
          drop.answeredAt !== undefined &&
          this.options.host.tablesReadAt > drop.answeredAt)
      )
        this.#forgetDrop(drop);
    }
  }

  /** Closes the seats prompt, retiring its join and putting back what its drop drew. */
  #closeSeats(): void {
    this.#forgetDrop(this.#askingSeats?.drop);
    this.clearJoin();
    this.#setAskingSeats(null);
  }

  async #prepareJoin(
    api: TillApi,
    action: JoinAction,
    room: Room,
    drop: PendingDrop,
  ): Promise<void> {
    const asked: FloorJoin = {
      ...drop.context,
      action,
      drop,
      room,
      read: new AbortController(),
      parties: [],
    };
    this.#joinWork = asked;
    const { merge } = action;
    const heading =
      merge &&
      joinSeatHeading(this.options.host.tables, merge.moving, merge.target, action.heading);
    const limit = limited(TABLE_REQUEST_LIMIT_MS, asked.read.signal);
    try {
      for (const party of [action.party, ...(action.other === null ? [] : [action.other])]) {
        const answer = await api.listDrafts(party.id, { signal: limit.signal });
        if (!this.#joinCurrent(asked)) return;
        asked.parties.push({
          party,
          edits: answer.billEdits.map(({ billId, editorVersion, draftId, draftRevision }) => ({
            billId,
            editorVersion,
            draftId,
            draftRevision,
          })),
        });
      }
      const expectedEdits = asked.parties
        .flatMap(({ edits }) => edits)
        .sort((a, b) => (a.billId < b.billId ? -1 : a.billId > b.billId ? 1 : 0));
      if (new Set(expectedEdits.map(({ billId }) => billId)).size !== expectedEdits.length)
        throw { code: "draft.out_of_date" };
      if (merge === null || heading === null) await this.#join(asked, null, expectedEdits);
      else
        this.#setAskingSeats({
          heading,
          guestCount: knownGuestCount([action.party, action.other]),
          seats: this.#joinSeats(merge.moving, merge.target),
          action: "join",
          resend: (chosen) => void this.#join(asked, { ...merge, seats: chosen }, expectedEdits),
          context: asked,
          drop,
        });
    } catch (cause) {
      if (!this.#joinCurrent(asked)) return;
      const code = (cause as { code?: string } | undefined)?.code;
      this.options.setRefusal(
        code === "draft.taken_over" || code === "draft.out_of_date"
          ? codeMessage(code)
          : t("table.draft_read_failed"),
      );
      this.clearJoin();
      this.options.requestFloorRefresh();
    } finally {
      limit.done();
    }
  }

  async #join(
    asked: FloorJoin,
    merge: JoinMerge | null,
    expectedEdits: BillEditExpected[],
  ): Promise<void> {
    if (!this.#joinCurrent(asked)) return;
    this.#joinWork = null;
    const { api, action, room, drop } = asked;
    const { party, tableId, other } = action;
    const revisions = {
      expectedPartyRevision: party.revision,
      ...otherPartyRead(
        other === null ? null : { id: other.id, revision: other.revision },
        party.id,
      ),
      expectedEdits,
    };
    const call =
      merge === null
        ? api.joinTables(party.id, tableId, revisions).then(() => null)
        : this.send(room.revision, async (zoneRevision) => {
            const answer = await api.joinTables(party.id, tableId, revisions, {
              ...merge,
              zoneRevision,
            });
            const revision = answer.zoneRevisions?.[room.zoneId];
            return revision === undefined ? null : { zoneId: room.zoneId, revision };
          });
    await this.#settle(call, {
      drop,
      offerRefusal: (cause) =>
        this.options.host.offerJoinConflicts?.({
          cause,
          api,
          operatorSession: asked.operatorSession,
          parties: asked.parties,
          current: () => this.#inContext(asked),
        }) === true,
    });
    if (drop.answeredAt !== undefined && this.#inContext(asked)) {
      this.warnings.joined(api, tableId, party, other, () => this.#inContext(asked));
    }
  }

  async #merge(
    api: TillApi,
    action: Extract<DropAction, { kind: "merge" }>,
    revision: number | null,
    seats: number,
    drop: PendingDrop,
  ): Promise<void> {
    drop.acrossZones = true;
    await this.#settle(
      this.send(revision, (sent) =>
        api.mergeToday(
          action.tableId,
          { targetId: action.targetId, side: action.side, seats },
          sent,
        ),
      ),
      { drop },
    );
    const current = () => this.#inContext(drop.context);
    if (drop.answeredAt !== undefined && current())
      this.warnings.show(api, action.tableId, [action.targetId], current);
  }

  #joinSeats(movingId: string, targetId: string): number | null {
    return totalSeats(
      [movingId, targetId].map((id) => {
        const table = this.options.host.tables.find((each) => each.id === id);
        return table === undefined ? null : seatsFor(table);
      }),
    );
  }

  async #settle(
    call: Promise<FloorAnswer | null>,
    {
      refresh,
      drop,
      offerRefusal,
    }: {
      refresh?: FloorRefreshDetail;
      drop?: PendingDrop;
      offerRefusal?: (cause: unknown) => boolean;
    } = {},
  ): Promise<void> {
    try {
      const answer = await call;
      if (drop !== undefined && !this.#dropCurrent(drop)) return;
      this.#carry(answer);
      if (drop !== undefined) drop.answeredAt = nextFloorMoment();
    } catch (cause) {
      if (drop !== undefined && !this.#dropCurrent(drop)) return;
      const refused = (cause ?? {}) as Refused;
      if (offerRefusal?.(cause) !== true)
        this.options.setRefusal(this.options.refusalText(refused));
      this.#forgetDrop(drop);
    }
    this.options.requestFloorRefresh(refresh);
  }

  #carry(answer: FloorAnswer | null): void {
    if (answer !== null)
      this.#carried.set(answer.zoneId, {
        revision: answer.revision,
        answeredAt: nextFloorMoment(),
      });
  }

  seatsPrompt(): TemplateResult | typeof nothing {
    const asking = this.#askingSeats;
    if (asking === null) return nothing;
    return html`<till-today-seats-dialog
      .action=${asking.action}
      .heading=${asking.heading}
      .guestCount=${asking.guestCount ?? null}
      .seats=${asking.seats}
      @today-seats-confirm=${(event: Event) => {
        event.stopPropagation();
        if (this.#askingSeats !== asking) return;
        this.#setAskingSeats(null);
        asking.resend((event as CustomEvent<TodaySeatsDetail>).detail.seats);
      }}
      @today-seats-cancel=${(event: Event) => {
        event.stopPropagation();
        if (this.#askingSeats !== asking) return;
        this.#closeSeats();
      }}
    ></till-today-seats-dialog>`;
  }

  /** The table Split tables… was opened on, while it still offers Split tables…. */
  #splitting(tableId: string): TableState | undefined {
    return this.options.host.tables.find(
      (each) => each.id === tableId && sheetActions(each).includes("split-off"),
    );
  }

  #splitShown(splitting: SplittingJoined): SplitShown | undefined {
    if (splitting.sent !== null)
      return this.options.host.tables.some((each) => each.id === splitting.tableId)
        ? splitting.sent
        : undefined;
    const joined = this.#splitting(splitting.tableId);
    if (joined === undefined) return undefined;
    const group = groupSplitOf(
      joined,
      this.options.host.tables.filter((each) => each.zoneId === joined.zoneId),
    );
    if (group === null) return undefined;
    const { members, name, guestsMoveTo, strandsGuests } = group;
    return { joined, parts: members, name, guestsMoveTo, strandsGuests };
  }

  splitJoined(): TemplateResult | typeof nothing {
    const splitting = this.#splittingJoined;
    const shown = splitting === null ? undefined : this.#splitShown(splitting);
    if (splitting === null || shown === undefined) return nothing;
    return html`<till-split-joined-dialog
      .joined=${shown.joined}
      .parts=${shown.parts}
      .name=${shown.name}
      .guestsMoveTo=${shown.guestsMoveTo}
      .strandsGuests=${shown.strandsGuests}
      .busy=${splitting.sent !== null}
      .refusal=${splitting.refusal}
      @split-joined-confirm=${(event: CustomEvent<SplitJoinedDetail>) => {
        event.stopPropagation();
        void this.#splitOff(event.currentTarget as TillSplitJoinedDialog, event.detail);
      }}
      @split-joined-cancel=${(event: Event) => {
        event.stopPropagation();
        this.#setSplittingJoined(null);
      }}
    ></till-split-joined-dialog>`;
  }

  /**
   * The window stays open while the split is sent. The answer is applied only to the window that
   * sent it: that window closes if the table it was opened on leaves the floor read meanwhile, and
   * another can open. A refusal shows in the window while the floor still offers Split tables…, and
   * otherwise on the floor, unless another Split tables… window has opened.
   */
  async #splitOff(dialog: TillSplitJoinedDialog, detail: SplitJoinedDetail): Promise<void> {
    const splitting = this.#splittingJoined;
    const shown = splitting === null ? undefined : this.#splitShown(splitting);
    const api = this.options.host.api;
    if (splitting === null || shown === undefined || splitting.sent !== null || api === undefined)
      return;
    const sending = { ...splitting, sent: shown, refusal: null };
    this.#setSplittingJoined(sending);
    const revision = this.#revision(shown.joined.zoneId);
    const observed = shown.parts.filter((table) => detail.partIds.includes(table.id));
    const expectedParties = [
      ...new Map(
        observed.flatMap((table) => {
          const party = seatedRead(table);
          return party === null ? [] : [[party.id, party] as const];
        }),
      ).values(),
    ];
    try {
      this.#carry(
        await this.send(revision, (sent) =>
          api.splitOffToday(
            splitting.tableId,
            {
              partIds: detail.partIds,
              expectedParties,
              ...(detail.seats === null ? {} : { seats: detail.seats }),
            },
            sent,
          ),
        ),
      );
      if (this.#splittingJoined === sending) {
        dialog.commit();
        this.#setSplittingJoined(null);
      }
    } catch (cause) {
      const refused = (cause ?? {}) as { code?: string; field?: unknown };
      const code = refused.code ?? "server.internal";
      if (this.#splittingJoined === sending && this.#splitting(splitting.tableId) !== undefined)
        this.#setSplittingJoined({
          ...splitting,
          sent: null,
          refusal: typeof refused.field === "string" ? { code, field: refused.field } : { code },
        });
      else if (this.#splittingJoined === sending || this.#splittingJoined === null) {
        this.#setSplittingJoined(null);
        this.options.setRefusal(codeMessage(code));
      }
    }
    this.options.requestFloorRefresh();
  }

  /** A refusal shows in the window, keeping what was typed, while the window would still be shown
   * before Save; otherwise it shows on the floor and the window closes, unless another Rename window
   * has opened. */
  async rename(dialog: TillTodayNameDialog, name: string | null): Promise<void> {
    const renaming = this.options.renaming();
    const shown = renaming === null ? undefined : this.options.renameShown(renaming);
    const api = this.options.host.api;
    if (renaming === null || renaming.sent !== null || shown === undefined || api === undefined)
      return;
    const sending = { ...renaming, sent: shown, refusal: null };
    this.options.setRenaming(sending);
    try {
      this.#carry(
        await this.send(this.#revision(shown.table.zoneId), (sent) =>
          api.nameToday(renaming.tableId, name, sent),
        ),
      );
      if (this.options.renaming() === sending) {
        dialog.commit();
        this.options.setRenaming(null);
      }
    } catch (cause) {
      const refused = (cause ?? {}) as { code?: string; field?: unknown };
      const code = refused.code ?? "server.internal";
      if (this.options.renaming() === sending && this.options.renameShown(renaming) !== undefined)
        this.options.setRenaming({
          ...renaming,
          refusal: typeof refused.field === "string" ? { code, field: refused.field } : { code },
        });
      else if (this.options.renaming() === sending || this.options.renaming() === null) {
        this.options.setRenaming(null);
        this.options.setRefusal(codeMessage(code));
      }
    }
    this.options.requestFloorRefresh();
  }

  onZoneChange(
    event: Event,
    zoneId: string | null,
    call: (api: TillApi, revision: number | null) => Promise<FloorAnswer>,
    refresh?: FloorRefreshDetail,
  ): void {
    event.stopPropagation();
    this.options.setRefusal(null);
    const api = this.options.host.api;
    if (api === undefined) return;
    void this.#settle(call(api, this.#revision(zoneId)), { refresh });
  }
}
