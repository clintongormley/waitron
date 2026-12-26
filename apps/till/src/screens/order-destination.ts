import { REASON_WORDS } from "../widgets/basket-refresh-dialog.js";
import { codeMessage } from "../i18n/codes.js";
import { billEditConflictRows } from "../state/bill-edit-conflicts.js";
import { takeOverRemoteConflict } from "../till-app-helpers.js";
import type { BillEditConflictsPrompt } from "../widgets/bill-edit-conflicts-dialog.js";
import { counterBillEdit, expectedEditOf } from "../state/bill-edit.js";
import { priceWasStyles } from "../widgets/price-was.js";
import { billPicker, openBills, type OpenBills, type OpenBill } from "./open-bill-picker.js";
import { draftRow, draftRowStyles } from "../widgets/draft-row.js";
import { lineGross } from "../state/order-line.js";
import { counterSetMenuPrices } from "./counter-set-menu-prices.js";
import { setMenuLineOf } from "../state/set-menus.js";
import type { PartyBill } from "../api/floor-api.js";
import { placementOffer, placementSetOffer } from "@waitron/menu/src/placement-offer.js";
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
import { saveCollectionName } from "./counter-order-check.js";
import { isOrderGone } from "../state/counter-copies-read.js";
import type { CurrentOrders, OrderGroup } from "../api/kitchen-api.js";
import { readPlacedAfterFirstSend, counterSaleLines } from "../state/counter-round.js";
import { guestPad, bookingWarning } from "../widgets/seat-dialog.js";
import { tableWarningBandStyles } from "../widgets/table-status.js";
import { readSeatBooking, type FloorSeating } from "./floor-seating.js";
import { shownName } from "../state/floor-today.js";
import { draftLinePrice, sendAllGroups } from "../state/draft-layout.js";
import { draftPlacementContext } from "../state/table-draft-placement.js";
import type { DraftLine } from "../api/drafts-api.js";
import { placeDraftLines } from "../state/draft-place.js";
import type { OrderLine } from "../state/working-order.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { pricingMenu, ZoneOfferIndex } from "../state/zone-offer-index.js";
import { fromDraftLine, lineKey, toDraftLineInput } from "../state/draft-lines.js";
import { lineProductName } from "../widgets/product-name.js";
import { isNetworkFailure } from "../api/client.js";
import type { SendCheck } from "../widgets/late-send-dialog.js";
import { writeWithClosedZone } from "../widgets/late-send-prompts.js";
import { firstReadNotice, firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import { tableWriteError } from "../state/refusal-errors.js";
import type { TillCounterPlacement, CounterPlacementOptions } from "./till-counter-placement.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

type Comparison = OrderLine & { setPrice?: NonNullable<OrderLine["placementReview"]>["setPrice"] };

@customElement("till-order-destination")
export class OrderDestination extends LitElement {
  static override styles = [
    baseStyles,
    draftRowStyles,
    priceWasStyles,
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
      wt-step-sheet:has(> :is([data-row-choice], wt-answer-row))::part(rows) {
        padding-inline: 0;
      }
      wt-step-sheet:has(> :is([data-row-choice], wt-answer-row))
        > :not([data-row-choice], wt-answer-row) {
        margin-inline: var(--wt-space-4);
      }
      wt-answer-row {
        --wt-menu-row-padding-start: var(--wt-space-4);
      }
      wt-step-sheet > :is([data-row-choice], wt-answer-row) + .form-message {
        width: auto;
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

  @property({ attribute: false }) allowsZone!: (id: string) => boolean;
  #placed(
    table: TableState,
    orders: CurrentOrders | null = null,
    groups: OrderGroup[] = [],
    draft: DraftLine[] = [],
  ) {
    const lines = this.options.store.lines.map((line) => ({ ...line }));
    // The move appends only the new lines. Existing courses affect timing, but their
    // slots cannot be shifted or shared with a separately submitted round.
    const existing = draft.map((row) => ({
      ...fromDraftLine(row, new Map()),
      courseId: row.courseId ?? row.course?.id,
      course: row.course,
      place: undefined,
    }));
    const all = [...existing, ...lines];
    placeDraftLines(
      draftPlacementContext(
        all,
        this.courses,
        table.zoneId ?? undefined,
        orders,
        groups,
        orders === null,
      ),
      new Map(existing.map((line) => [line, line.courseId ?? null])),
      all,
    );
    const offset = Math.max(0, ...draft.map((row) => row.slot));
    for (const line of lines)
      if (line.place?.kind === "new")
        line.place = { ...line.place, slot: line.place.slot + offset };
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

  #unchanged(before: Comparison[], after: readonly OrderLine[]) {
    return (
      before.length === after.length &&
      after.every((line, i) => {
        const was = before[i]!;
        return (
          !line.notOffered &&
          !line.earlierPriceUnknown &&
          !was.setPrice?.before &&
          this.#sameDish(was, line) &&
          (line.setMenuId === undefined || compareDecimal(lineGross(was), lineGross(line)) === 0) &&
          compareDecimal(draftLinePrice(was), draftLinePrice(line)) === 0
        );
      }) &&
      sendAllGroups(after, [], () => true).every((group) => group.release === "fire")
    );
  }

  #comparison?: OrderLine[];

  #sourceSet(line: OrderLine) {
    const menus = this.options.menuOffers;
    if (!line.setMenuId) return;
    const source = menus.ownCounterSetMenuOffer(setMenuLineOf(line));
    const copies = [
      ...(menus.currentCounterSetMenuBill?.setMenuCopies ?? []),
      ...menus.counterOffers.setMenus,
    ];
    return (
      copies.find(
        (copy) => copy.menuId === line.setMenuId && copy.offers.some((offer) => offer === source),
      ) ?? copies.find((copy) => copy.menuId === line.setMenuId)
    );
  }

  #offerError(line: OrderLine, e: { reason?: string; extraId?: string }, tableId = false) {
    const set = this.#sourceSet(line);
    const name = lineProductName(line.product);
    const dish = set ? set.name + " · " + name : name;
    if (set && (e.reason === "missing" || e.reason === "set_menu"))
      return fill(t(tableId ? "floor.table_set_missing" : "floor.counter_set_missing"), {
        set: set.name,
        dish: name,
      });
    if (e.reason === "extra") {
      const extra = this.options.store.lines
        .flatMap((l) => l.extras ?? [])
        .find((x) => x.productId === e.extraId);
      return extra
        ? fill(t(tableId ? "floor.destination_extra" : "floor.counter_extra"), {
            extra: extra.name,
            dish,
          })
        : t("place.error");
    }
    const key =
      e.reason === "set_menu" && !set
        ? "floor.destination_set_menu"
        : e.reason === "ambiguous"
          ? "floor.destination_ambiguous"
          : e.reason === "allergens"
            ? "floor.destination_allergens"
            : tableId
              ? "floor.destination_missing"
              : "floor.counter_missing";
    return fill(t(key), { dish });
  }
  async #preview(
    zoneId: string,
    lines: OrderLine[],
    named = false,
    bill?: Pick<PartyBill, "setMenus" | "setMenuCopies">,
  ) {
    const menus = this.options.menuOffers;
    const offers = new ZoneOfferIndex();
    const destination = await menus.readZoneOffers(zoneId);
    offers.load(destination);
    const mainMenuId = pricingMenu(destination.menus);
    const versions = offers.versions;
    const lookup = offers.setMenuLookup(bill);
    const before: Comparison[] = [];
    const after: OrderLine[] = [];
    for (const line of lines) {
      const entry = setMenuLineOf(line);
      const set = entry.setMenuId !== undefined;
      const source = set
        ? menus.ownCounterSetMenuOffer(entry)
        : menus.counterOffers.byId.get(entry.menuItemId);
      if (!source) {
        if (named)
          this.refusal = this.#offerError(line, {
            reason: line.setMenuId !== undefined ? "set_menu" : "missing",
          });
        return;
      }
      const selected = set ? lookup({ ...entry, menuVersionId: null }) : undefined;
      if (named && selected && lineBlock(line, selected.offer)?.reason === "unavailable") {
        this.refusal = fill(t(REASON_WORDS.unavailable), { name: lineProductName(line.product) });
        return;
      }
      const match = set
        ? placementSetOffer(
            source,
            line.product.variantId ?? null,
            line.extras ?? [],
            selected?.offer,
            selected?.versionId,
          )
        : placementOffer(
            source,
            line.product.variantId ?? null,
            line.extras ?? [],
            offers.live,
            versions,
            offers.selectable,
            mainMenuId,
          );
      if (typeof match === "string" || "missingExtra" in match) {
        if (named)
          this.refusal = this.#offerError(
            line,
            typeof match === "string"
              ? { reason: match }
              : { reason: "extra", extraId: match.missingExtra },
          );
        return;
      }
      const block = lineBlock(line, selected?.offer ?? offers.byId.get(match.menuItemId));
      if (block) {
        if (named) this.refusal = t(REASON_WORDS[block.reason]).replace("{name}", () => block.name);
        return;
      }
      // Compare the same selling identity on both sides while keeping the original price.
      const was: Comparison = { ...line, product: { ...line.product, ...match } };
      if (set) {
        const old = this.#sourceSet(line);
        const next = offers
          .ordering(bill)
          .find(({ copy }) => copy.menuId === entry.setMenuId)?.copy;
        if (!old || !next) return;
        const changed =
          !before.some((row) => row.setMenuId === entry.setMenuId) &&
          compareDecimal(decimal(old.terms.price), decimal(next.terms.price)) !== 0;
        was.setPrice = {
          name: next.name,
          now: next.terms.price,
          before: changed ? old.terms.price : undefined,
        };
      }
      before.push(was);
      after.push(
        fromDraftLine(
          { ...toDraftLineInput(line), ...match, unavailable: false },
          offers.byId,
          versions,
          lookup,
        ),
      );
    }
    return { before, after, immediate: this.#unchanged(before, after) };
  }
  #seating?: FloorSeating;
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
    const session = o.operatorSession();
    const left = () => visit !== o.store.loadGeneration || session !== o.operatorSession();
    const api = o.api();
    if (o.placing() || o.refuseUnreadBasket(false) || o.refuseOverLimit(true)) return;
    o.setPlacing(true);
    try {
      const [tables, zones] = await Promise.all([api.getTablesState(), api.listZones()]);
      const bills = await openBills(api, tables, zones).catch(() => undefined);
      if (!left() && this.isConnected && o.store.unplaced) {
        this.conflict = undefined;
        this.named = undefined;
        this.bills = bills?.filter(({ order, table }) => {
          const zone = table?.zoneId ?? order.zoneId;
          return !!zone && this.allowsZone(zone);
        });
        this.choosingBill = false;
        this.table = undefined;
        this.query = undefined;
        this.floor = { tables, zones, visit };
      }
    } catch {
      if (!left()) o.say("place.error");
    } finally {
      o.setPlacing(false);
    }
  }

  @state() private named?: {
    bill: OpenBill;
    before: OrderLine[];
    lines: OrderLine[];
    send: () => void;
  };

  @state() private conflict?: BillEditConflictsPrompt;

  async #choose(bill: OpenBill, refresh = false) {
    const o = this.options;
    if (o.placing() || !this.floor) return;
    if ("partyId" in bill.order) {
      if (!bill.table?.party) {
        this.refusal = t("place.error");
        return;
      }
      return this.#seat(null, bill);
    }
    const floor = this.floor;
    const { id } = bill.order;
    const placed = [...o.store.lines];
    const payload = o.basketPayload();
    const session = o.operatorSession();
    const left = () =>
      this.floor !== floor ||
      floor.visit !== o.store.loadGeneration ||
      session !== o.operatorSession() ||
      !this.isConnected;
    this.refusal = "";
    o.setPlacing(true);
    try {
      const order = await o.api().retrievePlacedOrder(id);
      if (left()) return o.setPlacing(false);
      if (!order.zoneId || !order.canAddRound) throw { code: "working_order.not_placed" };
      const zoneId = order.zoneId;
      const preview = await this.#preview(zoneId, placed, true, order);
      if (left()) {
        this.refusal = "";
        return o.setPlacing(false);
      }
      if (!preview || payload !== o.basketPayload()) throw { code: "place.error" };
      const send = () => {
        if (o.placing()) return;
        if (payload !== o.basketPayload()) return void this.#choose(bill, true);
        void this.#move({ counter: { zoneId } }, placed, null, undefined, {
          bill,
          revision: order.revision,
          before: preview.before,
        });
      };
      this.#review(preview.before, preview.after, bill.name, bill.place);
      if (refresh || !preview.immediate)
        this.named = { bill, before: preview.before, lines: preview.after, send };
      else {
        o.setPlacing(false);
        send();
        return;
      }
    } catch (error) {
      if (!left()) {
        this.named = undefined;
        this.refusal ||=
          (error as { code?: string })?.code === "working_order.not_placed"
            ? bill.name + " — " + codeMessage("tab.not_open")
            : t("place.error");
      }
    }
    o.setPlacing(false);
  }

  #priceStep({ bill, lines, send }: NonNullable<OrderDestination["named"]>) {
    return html`<wt-banner
        tone="warning"
        .message=${fill(t("floor.named_check"), { name: bill.name })}
      ></wt-banner>
      <div class="order-lines">
        ${lines.map((line, index) => draftRow({ line, index, price: draftLinePrice(line), coursePrice: line.placementReview?.setPrice ? { amount: lineGross(line), covered: true, names: [line.placementReview.setPrice.name] } : undefined, nutrition: nothing, extraNutrition: () => undefined, lastAdded: false, opened: false, dragging: false, plain: true, disabled: true, open: () => {} }))}
      </div>
      <wt-foot-button-bar layout="row">
        <wt-button disabled variant="secondary">${t("action.pay")}</wt-button>
        <wt-button variant="primary" ?disabled=${this.options.placing()} @click=${send}
          >${fill(t("table.foot_send"), { n: String(newOrderItems(lines)) })}</wt-button
        >
      </wt-foot-button-bar>`;
  }

  async #showNamed(id: string, session: number, recovered = false) {
    const o = this.options;
    if (!recovered && o.afterFirstSend()) return;
    const visit = o.store.loadGeneration;
    const left = () => visit !== o.store.loadGeneration || session !== o.operatorSession();
    const unlock = o.store.lockEdits();
    const loaded = await readPlacedAfterFirstSend((signal) =>
      o.loadPlacedCounterOrder(id, left, signal),
    );
    unlock();
    if (loaded !== undefined) o.navigation.openCounterCollect(id);
    else if (!left()) o.say("held.reread_failed");
  }

  async #move(
    target: { tableId: string } | { counter: { zoneId: string } },
    placed: OrderLine[],
    guestCount: number | null,
    label?: string,
    named?: { bill: OpenBill; revision: number; before: OrderLine[] },
    selected?: OpenBill,
  ) {
    const o = this.options;
    const tableId = "tableId" in target ? target.tableId : undefined;
    const { store } = o;
    const { id, loadGeneration } = store;
    const session = o.operatorSession();
    const current = () =>
      !o.hasLeftCounterOrder(id, session) && loadGeneration === store.loadGeneration;
    let earlier = new Set<string>();
    let recovered = false;
    const unlock = store.lockEdits();
    let preview;
    this.refusal = "";
    let placing = true;
    const release = () => {
      if (placing) o.setPlacing(false);
      placing = false;
    };
    o.setPlacing(true);
    try {
      if (label && (!(await saveCollectionName(o, label, current)) || !current())) return;
      const party = selected?.table?.party;
      let destinationEdit;
      let receivingBill: PartyBill | undefined;
      if (selected?.table && party) {
        const partyId = party.id;
        const [snapshot, orders, groups, bills] = await Promise.all([
          o.api().listDrafts(partyId),
          o.api().readCurrentOrders(partyId),
          o.api().listGroups(partyId),
          placed.some((line) => line.setMenuId) ? o.api().getPartyBills(partyId) : [],
        ]);
        if (!current()) return;
        receivingBill = bills.find((row) => row.workingOrderId === selected.order.id);
        const dest = snapshot.billEdits.find((row) => row.billId === selected.order.id);
        if (!dest) throw { code: "draft.out_of_date" };
        destinationEdit = expectedEditOf(dest);
        const draft = snapshot.drafts.find((row) => row.billId === selected.order.id)?.lines ?? [];
        earlier = new Set(draft.map((line) => line.id));
        placed = this.#placed(selected.table, orders, groups.groups, draft);
      }
      if (selected?.table?.zoneId) {
        preview = await this.#preview(selected.table.zoneId, placed, false, receivingBill).catch(
          () => undefined,
        );
        if (!current()) return;
      }
      if (!named && "counter" in target) {
        preview = await this.#preview(target.counter.zoneId, placed).catch(() => undefined);
        if (!current()) return;
      }
      const lines = placed.map(toDraftLineInput);
      if (named)
        lines.forEach(
          (line, i) => (line.menuVersionId = named.before[i]!.product.menuVersionId ?? null),
        );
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
      const edits = [counterBillEdit(bill, id)];
      const targetBillId = named?.bill.order.id ?? selected?.order.id;
      if (destinationEdit) {
        edits.push(destinationEdit);
      } else if (targetBillId) {
        edits.push(counterBillEdit(await o.api().getFindBill(targetBillId), targetBillId));
        if (!current()) return;
      }
      const api = o.api();
      try {
        const moved = await writeWithClosedZone(
          (closedZoneId) =>
            api.moveBill(
              id,
              target,
              {
                partyId: null,
                otherPartyId: party?.id ?? null,
                ...(party && { expectedOtherPartyRevision: party.revision }),
                expectedEdits: edits.sort((a, b) => a.billId.localeCompare(b.billId)),
                ...(closedZoneId && { closedZoneId }),
              },
              {
                placement: {
                  revision: store.revision,
                  guestCount,
                  lines,
                  ...(targetBillId && { targetBillId }),
                  ...(named && { targetRevision: named.revision }),
                },
              },
            ),
          o.presentLateSend,
          current,
        );
        if (!moved || !current()) return;
        if (named) {
          this.floor = undefined;
          release();
          o.clearBasket();
          void o.refreshListsAfterWrite(session, [
            ["waiting", "refresh.waiting_after_place"],
            ["held", "refresh.held"],
          ]);
          if (moved.invoice) {
            o.setResult(moved.invoice);
            o.showTicket(moved.billId, true, { surface: "counter", cashChange: null });
          } else await this.#showNamed(moved.billId, session);
          return;
        }
      } catch (error) {
        if (selected && party && current()) {
          const rows = billEditConflictRows(error, [
            {
              partyId: party.id,
              edits: edits.filter((edit) => edit.billId === targetBillId),
              label: () => selected.name,
            },
          ]);
          if (rows.length) {
            this.conflict = {
              rows,
              resume: "table",
              takeOver: (row) => takeOverRemoteConflict(api, row),
              close: (resume) => {
                this.conflict = undefined;
                if (resume && current()) void this.#choose(selected);
              },
            };
            return;
          }
        }
        if (!current() || !isNetworkFailure(error)) throw error;
        if (named || selected) {
          if (
            named &&
            (await o.recoverSettlingEdit(named.bill.order.id, error, "counter", current))
          ) {
            this.floor = undefined;
            release();
            o.clearBasket();
            return;
          }
          if (!current()) return;
          const gone = await api.retrieveWorkingOrder(id).then(() => false, isOrderGone);
          if (!gone || !current()) throw error;
          if (named) {
            this.floor = undefined;
            release();
            o.clearBasket();
            void o.refreshListsAfterWrite(session, [
              ["waiting", "refresh.waiting_after_place"],
              ["held", "refresh.held"],
            ]);
            await this.#showNamed(named.bill.order.id, session, true);
            return;
          }
          recovered = true;
        } else if ("counter" in target) {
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
      if (named && e?.code === "menu.version_changed") {
        unlock();
        release();
        await this.#choose(named.bill, true);
        return;
      }
      if (selected && e?.code === "party.out_of_date") {
        unlock();
        release();
        await this.open();
        if (!current()) return;
      }
      if ((named || selected) && e?.code !== "service_zone.offer_not_allowed") {
        this.named = undefined;
        this.query = undefined;
        this.choosingBill = false;
        const reason =
          e?.code === "line_recall.discounted"
            ? t(named ? "floor.named_discount" : "floor.destination_discount")
            : e?.code
              ? codeMessage(e.code)
              : t("place.error");
        this.refusal = e?.code ? (named?.bill.name ?? selected?.name) + " — " + reason : reason;
        return;
      }
      const line = store.lines.find((l) => l.product.menuItemId === e.menuItemId);
      if (named || selected) this.named = undefined;
      if (e.code === "service_zone.offer_not_allowed" && line) {
        this.refusal = this.#offerError(line, e, !!tableId);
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
      release();
    }
    if (!current()) return;
    this.floor = undefined;
    return { id: selected?.order.id ?? id, recovered, preview, earlier };
  }

  async #seat(guestCount: number | null, selected?: OpenBill) {
    const o = this.options;
    const table = selected?.table ?? this.table;
    if (!table || !this.floor || o.placing()) return;
    const destination = this.floor.zones.find((z) => z.id === table.zoneId);
    const placed = this.#placed(table);
    const moved = await this.#move(
      { tableId: table.id },
      placed,
      guestCount,
      undefined,
      undefined,
      selected,
    );
    if (!moved) return;
    const { id, earlier } = moved;
    o.clearBasket();
    const screen = await this.seated(table.id, id);
    if (!screen) return;
    if (moved.recovered) return;
    await screen.updateComplete;
    const draft = screen.draftStore;
    if (screen.orderId !== id || !draft || !screen.isConnected) return;
    const added = draft.lines.filter((line) => !earlier.has(line.draftLineId ?? ""));
    const before = moved.preview?.before ?? (selected ? placed : (this.#comparison ?? placed));
    const place = shownName(table);
    const immediate =
      (selected ? moved.preview?.immediate : this.immediate) && this.#unchanged(before, added);
    if (!immediate) this.#review(before, added, place, destination?.name ?? place);
    screen.sendPlacedOrder(earlier, !!immediate && !destination?.tablePayFirst);
    if (!immediate) draft.emit("changed");
  }

  #review(placed: Comparison[], lines: readonly OrderLine[], place: string, zone: string) {
    for (const [i, line] of lines.entries()) {
      const was = placed[i];
      line.placementReview = { place, zone, setPrice: was?.setPrice };
      if (!was) continue;
      // A republish prevents automatic Send, but the row compares prices under the reopened version.
      const before = {
        ...was,
        noMerge: line.noMerge,
        product: { ...was.product, menuVersionId: line.product.menuVersionId },
      };
      if (
        this.#sameDish(before, line) &&
        (compareDecimal(draftLinePrice(before), draftLinePrice(line)) !== 0 ||
          (line.setMenuId !== undefined &&
            compareDecimal(lineGross(before), lineGross(line)) !== 0))
      )
        line.placementReview.before = before;
    }
  }

  async #readBookings(table: TableState) {
    this.bookings = undefined;
    const seating = (this.#seating = { table, heading: shownName(table), booking: undefined });
    const [answer, preview] = await Promise.all([
      readSeatBooking(this.options.api(), seating),
      table.zoneId
        ? this.#preview(table.zoneId, this.#placed(table)).catch(() => undefined)
        : undefined,
    ]);
    if (this.#seating !== seating) return;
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
    if (this.conflict)
      return html`<till-bill-edit-conflicts-dialog
        .prompt=${this.conflict}
      ></till-bill-edit-conflicts-dialog>`;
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
      .heading=${this.named?.bill.name ?? (this.table ? `${shownName(this.table)} · ${t("seat.guest_count")}` : t(pickBill ? "floor.destination_bill" : picking ? "floor.destination_table" : "floor.destination_heading"))}
      .backLabel=${picking ? t("action.back") : ""}
      style=${styleMap({ ...orderSheetPlacement(insets), "--start": insets.start + "px", "--end": insets.end + "px" })}
      @wt-step-sheet-dismiss=${() => (this.floor = undefined)}
      @wt-step-sheet-back=${() => {
        this.refusal = "";
        if (this.named) {
          this.floor = undefined;
          this.named = undefined;
        } else if (this.table) this.table = undefined;
        else {
          this.query = undefined;
          this.choosingBill = false;
        }
      }}
    >
      ${
        this.named || this.table
          ? this.named
            ? this.#priceStep(this.named)
            : this.#guestStep()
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
                    ? html`${billPicker(this.bills, this.query ?? "", (bill) => void this.#choose(bill))}${this.refusal ? formMessage(this.refusal) : nothing}`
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
                  ·
                  ${formatMoney(counterSetMenuPrices(this.options.menuOffers.currentCounterSetMenuBill?.setMenus, store).total ?? store.total, currentLocale())}
                </p>
                ${
                  this.seating
                    ? partyActionRow(
                        "table",
                        "floor.destination_table",
                        countText(free, "floor.home_free_count", "floor.home_free_one"),
                        () => {
                          this.refusal = "";
                          this.query = "";
                        },
                      )
                    : nothing
                }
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
                          this.refusal = "";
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
                }
                ${formMessage(this.refusal)}`
      }
    </wt-step-sheet>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-order-destination": OrderDestination;
  }
}
