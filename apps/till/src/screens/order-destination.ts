import { billPicker, openBills, type OpenBills } from "./open-bill-picker.js";
import { placementOffer } from "@waitron/menu/src/placement-offer.js";
import { lineBlock } from "../state/menu-refresh.js";
import { LitElement, html, css, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { compareDecimal, decimal, formatMoney } from "@waitron/shared";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { fill, countText, currentLocale, t } from "../i18n/t.js";
import { newOrderItems } from "../state/new-order-count.js";
import { partyActionRow, tablePartyActionStyles } from "../widgets/table-party-actions.js";
import { pickableTables, tablePicker, tablePickerStyles } from "../widgets/table-picker.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { orderSheetPlacement } from "./table-action-panel-placement.js";
import { counterBillEdit } from "../state/bill-edit.js";
import { saveCollectionName } from "./counter-order-check.js";
import { counterSaleLines } from "../state/counter-round.js";
import { guestPad, bookingWarning } from "../widgets/seat-dialog.js";
import { tableWarningBandStyles } from "../widgets/table-status.js";
import { readSeatBooking, type FloorSeating } from "./floor-seating.js";
import { shownName } from "../state/floor-today.js";
import { draftLinePrice, sendAllGroups } from "../state/draft-layout.js";
import { draftPlacementContext } from "../state/table-draft-placement.js";
import { placeDraftLines } from "../state/draft-place.js";
import type { OrderLine } from "../state/working-order.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { ZoneOfferIndex } from "../state/zone-offer-index.js";
import { fromDraftLine, lineKey, toDraftLineInput } from "../state/draft-lines.js";
import { lineProductName } from "../widgets/product-name.js";
import { isNetworkFailure } from "../api/client.js";
import type { SendCheck } from "../widgets/late-send-dialog.js";
import { writeWithClosedZone } from "../widgets/late-send-prompts.js";
import { firstReadNotice, firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import { tableWriteError } from "../state/refusal-errors.js";
import type { TillCounterPlacement, CounterPlacementOptions } from "./till-counter-placement.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

@customElement("till-order-destination")
export class OrderDestination extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    tableWarningBandStyles,
    ...firstReadNoticeStyles,
    actionChoiceStyles,
    tablePartyActionStyles,
    tablePickerStyles,
    css`
      :host {
        display: contents;
      }
      wt-step-sheet:not([modal])::part(rows) {
        padding-inline: var(--wt-space-4);
      }
      wt-step-sheet::part(layer) {
        inset-inline: var(--start) var(--end);
        --wt-row-actions-sheet-inline-inset: 0px;
      }
      wt-step-sheet::part(heading) {
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-lg);
        letter-spacing: normal;
        text-transform: none;
      }
      wt-foot-button-bar {
        --wt-foot-actions-wrap: nowrap;
      }
      wt-foot-button-bar::part(footer) {
        padding-inline: 0;
        border: 0;
      }
      wt-button {
        flex: 1 1 0;
      }
      output {
        display: block;
        text-align: center;
        font-size: calc(2 * var(--wt-font-size-xl));
      }
      p {
        color: var(--wt-color-text-muted);
        margin: 0 var(--wt-space-1) var(--wt-space-2);
      }
    `,
  ];
  @property({ attribute: false }) options!: CounterPlacementOptions;
  @property({ type: Boolean }) seating = false;
  @state() private bookings?: FloorSeating;
  @property({ attribute: false }) counters: NonNullable<SendCheck["counters"]> = [];
  @property({ attribute: false }) placement!: TillCounterPlacement;
  @property({ attribute: false }) courses: TillCourse[] = [];
  @property({ attribute: false }) seated!: (
    tableId: string,
    billId: string,
  ) => Promise<TillTableOrderScreen | null | undefined>;
  @property({ attribute: false }) collected!: (zoneId: string, id: string) => Promise<boolean>;
  @state() private immediate = false;

  #placed(table: TableState) {
    const lines = this.options.store.lines.map((line) => ({ ...line }));
    placeDraftLines(
      draftPlacementContext(lines, this.courses, table.zoneId ?? undefined, null, [], true),
      new Map(),
      lines,
    );
    return lines;
  }

  #sameDish(was: OrderLine, line: OrderLine) {
    const original = toDraftLineInput(was);
    const current = toDraftLineInput(line);
    original.noMerge = current.noMerge;
    return (
      compareDecimal(decimal(was.quantity), decimal(line.quantity)) === 0 &&
      lineKey(original) === lineKey(current)
    );
  }

  #unchanged(before: OrderLine[], after: readonly OrderLine[]) {
    return (
      before.length === after.length &&
      after.every((line, i) => {
        const was = before[i]!;
        return (
          !line.notOffered &&
          !line.earlierPriceUnknown &&
          this.#sameDish(was, line) &&
          compareDecimal(draftLinePrice(was), draftLinePrice(line)) === 0
        );
      }) &&
      sendAllGroups(after, [], () => true).every((group) => group.release === "fire")
    );
  }

  #comparison?: OrderLine[];

  async #preview(zoneId: string, lines: OrderLine[]) {
    const menus = this.options.menuOffers;
    const offers = new ZoneOfferIndex();
    offers.load(await menus.readZoneOffers(zoneId));
    const versions = offers.versions;
    const before: OrderLine[] = [];
    const after: OrderLine[] = [];
    for (const line of lines) {
      const source = menus.counterOffers.byId.get(line.product.menuItemId ?? "");
      if (!source || line.setMenuId !== undefined) return;
      const match = placementOffer(
        source,
        line.product.variantId ?? null,
        line.extras ?? [],
        offers.live,
        versions,
        offers.selectable,
      );
      if (
        typeof match === "string" ||
        "missingExtra" in match ||
        lineBlock(line, offers.byId.get(match.menuItemId))
      )
        return;
      // Compare the same selling identity on both sides while keeping the original price.
      before.push({ ...line, product: { ...line.product, ...match } });
      after.push(
        fromDraftLine(
          { ...toDraftLineInput(line), ...match, unavailable: false },
          offers.byId,
          versions,
        ),
      );
    }
    return { before, immediate: this.#unchanged(before, after) };
  }
  @state() private table?: TableState;
  @state() private guests = "";
  @state() private refusal = "";
  @state() private floor?: { tables: TableState[]; zones: FloorZone[]; visit: number };
  @state() private choosingBill = false;
  private bills?: OpenBills;
  @state() private query?: string;

  async open() {
    const o = this.options;
    this.refusal = "";
    const visit = o.store.loadGeneration;
    const api = o.api();
    if (o.placing() || o.refuseUnreadBasket(false) || o.refuseOverLimit(true)) return;
    o.setPlacing(true);
    try {
      const [tables, zones] = await Promise.all([api.getTablesState(), api.listZones()]);
      const bills = await openBills(api, tables, zones).catch(() => undefined);
      if (visit === o.store.loadGeneration && this.isConnected && o.store.unplaced) {
        this.bills = bills;
        this.choosingBill = false;
        this.table = undefined;
        this.query = undefined;
        this.floor = { tables, zones, visit };
      }
    } catch {
      if (visit === o.store.loadGeneration) o.say("place.error");
    } finally {
      o.setPlacing(false);
    }
  }

  async #move(
    target: { tableId: string } | { counter: { zoneId: string } },
    placed: OrderLine[],
    guestCount: number | null,
    label?: string,
  ) {
    const o = this.options;
    const tableId = "tableId" in target ? target.tableId : undefined;
    const { store } = o;
    const { id, loadGeneration } = store;
    const session = o.operatorSession();
    const current = () =>
      !o.hasLeftCounterOrder(id, session) && loadGeneration === store.loadGeneration;
    let recovered = false;
    const unlock = store.lockEdits();
    let preview;
    this.refusal = "";
    o.setPlacing(true);
    try {
      if (label && (!(await saveCollectionName(o, label, current)) || !current())) return;
      if ("counter" in target) {
        preview = await this.#preview(target.counter.zoneId, placed).catch(() => undefined);
        if (!current()) return;
      }
      const lines = placed.map(toDraftLineInput);
      const saved = store.persisted
        ? await this.placement.syncIfDirty(
            id,
            counterSaleLines(store),
            [...store.lines],
            store.label,
          )
        : await this.placement.parkForPayment(session, loadGeneration);
      if (!current()) return;
      if (!saved) {
        this.floor = undefined;
        return;
      }
      const bill = await o.api().getFindBill(id);
      if (!current()) return;
      const edit = counterBillEdit(bill, id);
      const api = o.api();
      try {
        const moved = await writeWithClosedZone(
          (closedZoneId) =>
            api.moveBill(
              id,
              target,
              {
                partyId: null,
                otherPartyId: null,
                expectedEdits: [edit],
                ...(closedZoneId && { closedZoneId }),
              },
              { placement: { revision: store.revision, guestCount, lines } },
            ),
          o.presentLateSend,
          current,
        );
        if (!moved) return;
      } catch (error) {
        if (!current() || !isNetworkFailure(error)) throw error;
        if ("counter" in target) {
          const order = await api.retrieveWorkingOrder(id).catch(() => undefined);
          if (order?.id !== id || order.unplaced || order.zoneId !== target.counter.zoneId)
            throw error;
          recovered = true;
        } else {
          const placed = await api.getFindBill(id);
          if (
            !placed.partyId ||
            placed.workingOrderId !== id ||
            !(await api.getTablesState()).some(
              (table) => table.id === tableId && table.party?.id === placed.partyId,
            )
          )
            throw error;
        }
      }
    } catch (error) {
      if (!current()) return;
      const e = error as { code?: string; menuItemId?: string; reason?: string; extraId?: string };
      const line = store.lines.find((l) => l.product.menuItemId === e.menuItemId);
      if (e.code === "service_zone.offer_not_allowed" && line) {
        if (e.reason === "extra") {
          const extra = store.lines
            .flatMap((l) => l.extras ?? [])
            .find((x) => x.productId === e.extraId);
          this.refusal = extra
            ? fill(t(tableId ? "floor.destination_extra" : "floor.counter_extra"), {
                extra: extra.name,
                dish: lineProductName(line.product),
              })
            : t("place.error");
          return;
        }
        const key =
          e.reason === "set_menu"
            ? "floor.destination_set_menu"
            : e.reason === "ambiguous"
              ? "floor.destination_ambiguous"
              : e.reason === "allergens"
                ? "floor.destination_allergens"
                : tableId
                  ? "floor.destination_missing"
                  : "floor.counter_missing";
        this.refusal = fill(t(key), { dish: lineProductName(line.product) });
      } else if (e.code === "line_recall.discounted")
        this.refusal = t("floor.destination_discount");
      else if (e.code === "meal_end.already_issued") this.refusal = t("meal_end.ticket_found");
      else {
        this.floor = undefined;
        o.say(tableWriteError(error));
      }
      return;
    } finally {
      unlock();
      if (current()) o.setPlacing(false);
    }
    if (!current()) return;
    this.floor = undefined;
    return { id, recovered, preview };
  }

  async #seat(guestCount: number | null) {
    const o = this.options;
    if (!this.table || !this.floor || o.placing()) return;
    const tableId = this.table.id;
    const place = shownName(this.table);
    const destination = this.#destinationZone;
    const zone = destination?.name ?? place;
    const placed = this.#placed(this.table);
    const immediate = this.immediate;
    const before = this.#comparison ?? placed;
    const moved = await this.#move({ tableId }, placed, guestCount);
    if (!moved) return;
    const { id } = moved;
    o.clearBasket();
    const screen = await this.seated(tableId, id);
    if (!screen) return;
    await screen.updateComplete;
    const draft = screen.draftStore;
    if (screen.orderId !== id || !draft || !screen.isConnected) return;
    if (immediate && this.#unchanged(before, draft.lines)) {
      if (!destination?.tablePayFirst) screen.sendPlacedOrder();
      return;
    }
    this.#review(before, draft.lines, place, zone);
    draft.emit("changed");
  }

  #review(placed: OrderLine[], lines: readonly OrderLine[], place: string, zone: string) {
    for (const [i, line] of lines.entries()) {
      const was = placed[i];
      line.placementReview = { place, zone };
      if (!was) continue;
      // A republish prevents automatic Send, but the row compares prices under the reopened version.
      const before = {
        ...was,
        noMerge: line.noMerge,
        product: { ...was.product, menuVersionId: line.product.menuVersionId },
      };
      if (
        this.#sameDish(before, line) &&
        compareDecimal(draftLinePrice(before), draftLinePrice(line)) !== 0
      )
        line.placementReview.before = before;
    }
  }

  async #readBookings(table: TableState) {
    this.bookings = undefined;
    const seating = { table, heading: shownName(table), booking: undefined };
    const [answer, preview] = await Promise.all([
      readSeatBooking(this.options.api(), seating),
      table.zoneId
        ? this.#preview(table.zoneId, this.#placed(table)).catch(() => undefined)
        : undefined,
    ]);
    if (this.table !== table) return;
    this.immediate = preview?.immediate ?? false;
    this.#comparison = preview?.before;
    this.bookings = { ...seating, ...answer };
  }

  get #destinationZone() {
    return this.floor?.zones.find((z) => z.id === this.table?.zoneId);
  }

  #guestStep() {
    const send = this.bookings && this.immediate && !this.#destinationZone?.tablePayFirst;
    const count = Number(this.guests);
    const busy = this.options.placing() || !this.bookings;
    const confirm = () => {
      if (!busy && count > 0) void this.#seat(count);
    };
    const booking = this.bookings?.booking;
    const warnings = this.bookings?.warnings ?? [];
    return html`${
        booking || warnings.length
          ? html`<div class="table-warning-bands">
              ${booking ? bookingWarning({ ...booking, guestName: booking.name }) : nothing}
              ${warnings.map(bookingWarning)}
            </div>`
          : nothing
      }
      ${this.bookings?.failed ? firstReadNotice({ failed: "seat.bookings_failed" }, () => this.#readBookings(this.table!), true) : nothing}
      ${guestPad(
        this.guests,
        (e) => {
          const value = e.detail.value.replace(/^0+/, "");
          if (value.length <= 3) this.guests = value;
        },
        confirm,
      )}
      ${this.refusal ? formMessage(this.refusal) : nothing}
      <wt-foot-button-bar layout="row"
        ><wt-button variant="secondary" ?disabled=${busy} @click=${() => void this.#seat(null)}
          >${t("floor.destination_skip")}</wt-button
        >
        <wt-button variant="primary" ?disabled=${busy || !count} @click=${confirm}
          >${send ? fill(t("table.foot_send"), { n: String(newOrderItems(this.options.store.lines)) }) : t("seat.confirm")}</wt-button
        ></wt-foot-button-bar
      >`;
  }

  #collection(counter?: string) {
    const floor = this.floor!;
    this.floor = undefined;
    if (counter) return void this.placement.place();
    const o = this.options;
    const n = newOrderItems(o.store.lines);
    const counters = this.counters;
    const check: SendCheck = {
      heading: n === 1 ? t("counter_check.one") : fill(t("counter_check.many"), { n: String(n) }),
      action: fill(t("table.foot_send"), { n: String(n) }),
      askName: true,
      ...(counters.length === 1 ? { counterId: counters[0]!.id } : { counters }),
      insets: o.insets(),
      back: () => void this.open(),
    };
    o.presentLateSend({
      check,
      purpose: "send",
      periodNames: [],
      dishes: [],
      remove: () => {},
      agree: async () => {
        if (!check.counterId || floor.visit !== o.store.loadGeneration || !this.isConnected) return;
        this.floor = floor;
        const zoneId = check.counterId;
        const placed = [...o.store.lines];
        const moved = await this.#move({ counter: { zoneId } }, placed, null, check.label);
        if (!moved || !(await this.collected(zoneId, moved.id))) return;
        const before = moved.preview?.before ?? placed;
        const zone = counters.find((c) => c.id === zoneId)!.name;
        if (
          !moved.recovered &&
          moved.preview?.immediate &&
          this.#unchanged(before, o.store.lines)
        ) {
          await this.placement.place();
          return;
        }
        this.#review(before, o.store.lines, zone, zone);
        o.store.emit("changed");
      },
    });
  }

  override render() {
    const { store } = this.options;
    if (!this.floor || !store.unplaced || this.floor.visit !== store.loadGeneration) return nothing;
    const { tables, zones } = this.floor;
    const newOrder = { ownZoneId: this.options.counterZone(), query: this.query ?? "" };
    const counter = this.counters.find((c) => c.id === newOrder.ownZoneId);
    const free = pickableTables(tables, zones, newOrder).length;
    const picking = this.query !== undefined;
    const pickBill = picking && this.choosingBill;
    const search = t(pickBill ? "find_bill.title" : "floor.destination_search");
    const insets = this.options.insets();
    return html`<wt-step-sheet
      ${trackDialog()}
      open
      .modal=${!insets.start}
      focus-sheet
      heading-back
      .busy=${this.options.placing()}
      .heading=${this.table ? `${shownName(this.table)} · ${t("seat.guest_count")}` : t(pickBill ? "floor.destination_bill" : picking ? "floor.destination_table" : "floor.destination_heading")}
      .backLabel=${picking ? t("action.back") : ""}
      style=${styleMap({ ...orderSheetPlacement(insets), "--start": insets.start + "px", "--end": insets.end + "px" })}
      @wt-step-sheet-dismiss=${() => (this.floor = undefined)}
      @wt-step-sheet-back=${() => {
        if (this.table) this.table = undefined;
        else {
          this.query = undefined;
          this.choosingBill = false;
        }
      }}
    >
      ${
        this.table
          ? this.#guestStep()
          : picking
            ? html`<wt-input
                  type="search"
                  variant="outlined"
                  hide-label
                  label=${search}
                  placeholder=${search}
                  clear-label=${t("menu.clear_search")}
                  .value=${this.query}
                  @wt-change=${(e: CustomEvent<{ value: string }>) => (this.query = e.detail.value)}
                ></wt-input>
                ${
                  pickBill && this.bills
                    ? billPicker(this.bills, this.query ?? "")
                    : tablePicker(
                        tables,
                        (table) => {
                          this.guests = "";
                          this.refusal = "";
                          this.table = table;
                          void this.#readBookings(table);
                        },
                        { zones, newOrder, empty: t("floor.booking_no_tables") },
                      )
                }`
            : html`<p>
                  ${countText(newOrderItems(store.lines), "table.move_dishes_count", "table.move_dishes_count_one")}
                  · ${formatMoney(store.total, currentLocale())}
                </p>
                ${this.refusal ? formMessage(this.refusal) : nothing}
                ${this.seating ? partyActionRow("table", "floor.destination_table", countText(free, "floor.home_free_count", "floor.home_free_one"), () => (this.query = "")) : nothing}
                ${
                  this.bills
                    ? partyActionRow(
                        "bill",
                        "floor.destination_bill",
                        countText(
                          this.bills.length,
                          "floor.destination_open",
                          "floor.destination_open_one",
                        ),
                        () => {
                          this.choosingBill = true;
                          this.query = "";
                        },
                      )
                    : firstReadNotice({ failed: "find_page.load_failed" }, () => this.open(), true)
                }
                ${
                  this.counters.length
                    ? partyActionRow(
                        "name",
                        "floor.destination_name",
                        counter?.name ??
                          (this.counters.length === 1 ? this.counters[0]!.name : null),
                        () => this.#collection(counter?.id),
                      )
                    : nothing
                }`
      }
    </wt-step-sheet>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-order-destination": OrderDestination;
  }
}
