import { type LitElement, type TemplateResult, html, nothing } from "lit";
import { preventTouchContextMenu } from "@waitron/ui";
import type { PartyAllergyRead } from "@waitron/module";
import { decimal, sumDecimals } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { DeadEndAnswer } from "../api/drafts-api.js";
import type { OrderGroup } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { draftLayout, fireGroups, sendAllGroups, type LayoutGroup } from "../state/draft-layout.js";
import { toWireLineExtras, toWireModifiers, toWireProductIdentity } from "../state/order-line.js";
import type { OrderSelection } from "../state/order-selection.js";
import type { TableSetMenuBill } from "../state/table-set-menu-bill.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillBasket } from "../widgets/basket.js";
import { heldAsItLeaves } from "../widgets/leaving-sheet.js";
import { draftDishSheet } from "../widgets/draft-dish-sheet.js";
import { splitDraftLine } from "../widgets/draft-portions.js";
import { draftSelectBox, draftSelectLabel } from "../widgets/row-selection.js";
import type { OpenDraftRow } from "../widgets/draft-row-open.js";
import { renderFlagChoice } from "../widgets/flag-choice.js";
import { helpBadge } from "../widgets/help-badge.js";
import { allergyGuestWho, allergyMark } from "../widgets/party-allergy-mark.js";
import { renderSelectionFoot } from "../widgets/selection-foot.js";
import { draftCourseHeading, draftNames } from "./draft-course-heading.js";
import { placeOrderSheet } from "./table-action-panel-placement.js";
import type { DraftDrag } from "./draft-drag.js";
import type { DraftMove } from "./draft-move.js";
import type { DraftSelecting } from "./draft-selecting.js";
import { type DraftUndo, undoBar } from "./draft-undo.js";
import { tableDraftPortionRows } from "./table-draft-portions.js";
import {
  draftLine,
  draftRoutingDetail,
  draftRoutingWarning,
  draftSection,
  draftSections,
} from "./till-table-order-draft-panel.js";
import type { Draft, SubmitDraftDetail, TillTableOrderScreen } from "./till-table-order-screen.js";

interface DraftDishesOptions {
  host: LitElement &
    Pick<
      TillTableOrderScreen,
      | "allergyAsking"
      | "api"
      | "billEdit"
      | "busy"
      | "courses"
      | "currentOrders"
      | "draftActionsAllowed"
      | "groupCommandBusy"
      | "sentSelection"
      | "groups"
      | "menus"
      | "products"
      | "orderId"
      | "orderingAllowed"
      | "party"
      | "routingRevision"
      | "sendPending"
      | "serviceVisit"
      | "tablePayFirst"
      | "takesPayment"
      | "wide"
    >;
  drag: DraftDrag;
  move: DraftMove;
  openRow: OpenDraftRow;
  offerMove(
    store: WorkingOrderStore,
    lines: readonly OrderLine[],
    canEdit: (line: OrderLine) => boolean,
  ): ((event: Event) => void) | undefined;
  selected: OrderSelection;
  selecting: DraftSelecting;
  undo: DraftUndo;
  allergy(): PartyAllergyRead["snapshot"] | null;
  canDragDraft(store: WorkingOrderStore): boolean;
  coursePrices(): TableSetMenuBill["draft"] | undefined;
  draftArrangementScope(): string;
  draftOf(store: WorkingOrderStore): Draft;
  draftStore(): WorkingOrderStore | null;
  heldInOrder(): readonly OrderGroup[];
  onSelectionSent(): void;
  payOffered(): boolean;
  readOrderSheetInsets: TillBasket["readOrderSheetInsets"];
  showOrder(): Promise<void>;
  shownName(product: TillProduct): string;
  sizeDockBeforeReveal(): void;
  submit(detail: SubmitDraftDetail): void;
  takingOver(): boolean;
  view(): "menu" | "order";
}

function flagged(line: OrderLine): boolean {
  return (
    line.blocked !== undefined || line.unavailableOnServer === true || line.notOffered === true
  );
}

export class TableOrderDraftDishes {
  readonly #host: DraftDishesOptions["host"];

  constructor(private readonly options: DraftDishesOptions) {
    this.#host = options.host;
  }

  #draftAllergyGuest(line: OrderLine): string | undefined {
    const id = line.draftLineId;
    return id === undefined
      ? undefined
      : allergyGuestWho(this.options.allergy(), { kind: "draft", id });
  }

  draftAllergyMark(line: OrderLine): TemplateResult | typeof nothing {
    const id = line.draftLineId;
    return id === undefined
      ? nothing
      : allergyMark(this.options.allergy(), {
          kind: "draft",
          id,
        });
  }

  readonly #openPortions = new WeakMap<OrderLine, string>();

  #routingRows = new WeakMap<
    OrderLine,
    { row: DeadEndAnswer["deadEnds"][number]; stations: DeadEndAnswer["stations"] }
  >();
  /** Saved ids survive rebuilds; a local line keeps its object key until its id is assigned. */
  #kept = new Map<OrderLine | string, string>();
  #keptScope?: string;

  #flagKey(line: OrderLine): string {
    return JSON.stringify([line.blocked ?? null, !!line.unavailableOnServer, !!line.notOffered]);
  }

  refreshKept(): void {
    const store = this.options.draftStore();
    const scope = JSON.stringify([
      this.#host.orderId,
      this.#host.party?.id,
      this.#host.serviceVisit,
      store?.id,
      this.#host.billEdit?.editorVersion,
    ]);
    if (scope !== this.#keptScope) this.#kept.clear();
    this.#keptScope = scope;
    const lines = new Map((store?.lines ?? []).map((line) => [line.draftLineId ?? line, line]));
    const kept = new Map<OrderLine | string, string>();
    for (const [previous, warning] of this.#kept) {
      const key = typeof previous === "string" ? previous : (previous.draftLineId ?? previous);
      const line = lines.get(key);
      if (line !== undefined && flagged(line) && this.#flagKey(line) === warning)
        kept.set(key, warning);
    }
    this.#kept = kept;
  }
  #routingTimer?: ReturnType<typeof setTimeout>;
  #routingChecked?: string;
  #automaticRouting?: {
    checkId: number;
    store: WorkingOrderStore;
    sent: readonly OrderLine[];
    key: string;
    api: TillApi | undefined;
  };

  #routingKey(): string | undefined {
    const edit = this.#host.billEdit;
    if (
      this.#host.routingRevision === null ||
      edit === null ||
      edit.billId !== this.#host.orderId ||
      edit.draftId === null ||
      edit.draftRevision !== this.#host.routingRevision
    )
      return undefined;
    return JSON.stringify([edit.billId, edit.editorVersion, edit.draftId, edit.draftRevision]);
  }

  cancelAutomaticRouting(): void {
    clearTimeout(this.#routingTimer);
    this.#routingTimer = undefined;
    this.#automaticRouting = undefined;
  }

  resetAutomaticRouting(): void {
    this.cancelAutomaticRouting();
    this.#routingChecked = undefined;
  }

  clearRows(): void {
    this.#kept.clear();
    this.#routingRows = new WeakMap();
  }

  #automaticRoutingCurrent(): boolean {
    const check = this.#automaticRouting;
    return (
      check !== undefined &&
      this.#host.isConnected &&
      check.store === this.options.draftStore() &&
      check.key === this.#routingKey() &&
      check.api === this.#host.api &&
      !check.store.sending &&
      !check.store.editsLocked &&
      !this.#host.groupCommandBusy &&
      check.sent.length === check.store.lines.length &&
      check.sent.every((line, index) => line === check.store.lines[index])
    );
  }

  watchAutomaticRouting(): void {
    const store = this.options.draftStore();
    const key = this.#routingKey();
    if (
      !this.#host.isConnected ||
      store === null ||
      store.lineCount === 0 ||
      key === undefined ||
      store.sending ||
      store.editsLocked ||
      this.#host.groupCommandBusy
    ) {
      this.cancelAutomaticRouting();
      return;
    }
    if (this.#routingChecked === key || this.#automaticRouting?.key === key) return;
    this.cancelAutomaticRouting();
    const check = {
      checkId: ++this.#checkId,
      store,
      sent: [...store.lines],
      key,
      api: this.#host.api,
    };
    this.#automaticRouting = check;
    this.#routingTimer = setTimeout(() => {
      this.#routingTimer = undefined;
      if (!this.#automaticRoutingCurrent()) return;
      this.#routingChecked = key;
      this.#host.dispatchEvent(
        new CustomEvent("check-dead-ends", {
          detail: { sent: check.sent, checkId: check.checkId, automatic: true },
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
    }, 400);
  }

  #checkId = 0;
  #selectedIndexes(lines: readonly OrderLine[]): Set<number> {
    return new Set(
      lines.flatMap((line, index) => (this.options.selected.has(line) ? [index] : [])),
    );
  }

  refreshDraftRouting(store: WorkingOrderStore, sent: readonly OrderLine[]): void {
    if (
      !this.#host.isConnected ||
      store !== this.options.draftStore() ||
      sent.some((line) => !store.lines.includes(line))
    )
      return;
    this.resetAutomaticRouting();
    this.#host.requestUpdate();
  }

  currentDeadEndsCheck(checkId: number): boolean {
    return this.#automaticRouting?.checkId === checkId && this.#automaticRoutingCurrent();
  }

  answerDeadEnds(sent: readonly OrderLine[], answer?: DeadEndAnswer, checkId?: number): void {
    if (checkId !== undefined && !this.currentDeadEndsCheck(checkId)) return;
    const automatic = this.#automaticRouting;
    if (automatic !== undefined && automatic.checkId === checkId) {
      if (answer === undefined) return;
      const rows = answer.deadEnds.flatMap((row) => {
        const line = sent[Number(row.key)];
        return line === undefined ? [] : [[line, row] as const];
      });
      for (const line of sent) this.#routingRows.delete(line);
      for (const [line, row] of rows) {
        if (
          line.makeAt !== undefined &&
          !answer.stations.some((station) => station.id === line.makeAt)
        )
          automatic.store.setLineMakeAt(automatic.store.lines.indexOf(line), undefined);
        this.#routingRows.set(line, { row, stations: answer.stations });
      }
      this.#host.requestUpdate();
      return;
    }
  }

  lastAdded(store: WorkingOrderStore): TemplateResult | typeof nothing {
    const line = store.lastAdded;
    return line === undefined
      ? nothing
      : html`<till-last-added
          .store=${store}
          .readOnly=${!this.canEditDraftLine(store, line)}
          @remove-last-added=${(event: CustomEvent<{ line: OrderLine }>) => void this.removeDraftLines(store, [event.detail.line])}
          @open-line-details=${(event: CustomEvent<{ line: OrderLine }>) => void this.#openLastAdded(store, event.detail.line)}
        ></till-last-added>`;
  }

  async #openLastAdded(store: WorkingOrderStore, line: OrderLine): Promise<void> {
    if (
      store !== this.options.draftStore() ||
      store.lastAdded !== line ||
      store.sending ||
      store.editsLocked
    )
      return;
    const generation = store.loadGeneration;
    if (this.options.view() !== "order") await this.options.showOrder();
    await this.#host.updateComplete;
    if (
      store !== this.options.draftStore() ||
      generation !== store.loadGeneration ||
      store.lastAdded !== line ||
      store.sending ||
      store.editsLocked
    )
      return;
    const index = store.lines.indexOf(line);
    const basket = [...this.#host.renderRoot.querySelectorAll<TillBasket>("till-basket")].find(
      (basket) =>
        basket.store === store &&
        (basket.lineIndexes === undefined ||
          basket.lineIndexes.includes(index) ||
          basket.querySelector(`[data-draft-family-latest="${index}"]`) !== null),
    );
    if (basket === undefined) return;
    await basket.updateComplete;
    if (
      store === this.options.draftStore() &&
      generation === store.loadGeneration &&
      store.lastAdded === line
    )
      basket.openLineDetails(line);
  }

  draftLayout(store: WorkingOrderStore): LayoutGroup[] {
    return this.#layout(store.lines);
  }

  #layout(lines: readonly OrderLine[]): LayoutGroup[] {
    return draftLayout({
      lines: this.#host.tablePayFirst
        ? lines.map((line) => ({ ...line, place: { kind: "fire" } }))
        : lines,
      courses: this.#host.courses,
      groups: this.#host.groups,
      locale: currentLocale(),
    });
  }

  draftSections(store: WorkingOrderStore): TemplateResult {
    const layout = this.draftLayout(store);
    const names = draftNames(store, layout, this.options.heldInOrder(), this.#host);
    const scope = this.options.draftArrangementScope();
    const api = this.#host.api;
    return draftSections({
      choosingSent: this.#host.sentSelection.active,
      layout,
      names,
      payFirst: this.#host.tablePayFirst,
      showNewCourse:
        this.options.drag.dragging && !this.#host.tablePayFirst && !this.options.selecting.active,
      drawHeading: (group, heading) =>
        this.#host.tablePayFirst
          ? nothing
          : draftCourseHeading(
              this.#host,
              store,
              group,
              layout,
              heading,
              () => this.options.canDragDraft(store),
              this.options.selecting.active
                ? {
                    selected: this.options.selected,
                    disabled: this.#tickOff(store),
                    toggle: (lines) => {
                      if (!this.#tickOff(store)) this.options.selecting.toggleCourse(lines);
                    },
                  }
                : undefined,
            ),
      drawSection: (group, section) => {
        const place = JSON.stringify([group.key, section.course?.id]);
        const rows = tableDraftPortionRows({
          coursePrices: this.options.coursePrices(),
          store,
          section: section.indexes,
          place,
          openPortions: this.#openPortions,
          selecting: this.options.selecting.active,
          selected: this.options.selected,
          tickOff: this.#tickOff(store),
          canToggle: () =>
            !this.#host.busy &&
            scope === this.options.draftArrangementScope() &&
            api === this.#host.api,
          payFirst: this.#host.tablePayFirst,
          canEdit: (line) => this.canEditDraftLine(store, line),
          marked: (line) => this.#draftAllergyGuest(line) !== undefined,
          mustShow: (line) =>
            (line.makeAt === undefined && this.#routingRows.has(line)) ||
            (this.options.openRow.line(store) === line &&
              !this.options.openRow.isGroupOpen(store, line)),
          dragging: (line) =>
            this.options.drag.dragging && this.options.drag.press?.chosen.includes(line) === true,
          line: (line, index, portion) => this.#draftLine(store, line, index, place, portion),
          tick: (lines) => this.options.selecting.tick(lines, true),
          tickControl: (line, index, ticked, toggle) =>
            this.#draftTick(line, index, ticked, undefined, store, toggle),
          sheet: (family, index, current) => this.#groupSheet(store, family, index, current),
          update: () => this.#host.requestUpdate(),
        });
        return draftSection({
          courseId: section.course?.id ?? "",
          readOrderSheetInsets: this.options.readOrderSheetInsets,
          draftParent: this.#host,
          orderInFlight: this.#host.groupCommandBusy,
          openedLine: this.options.openRow.line(store),
          draftRemoval: {
            allows: (line) => this.canEditDraftLine(store, line),
            run: (lines) => void this.removeDraftLines(store, lines),
          },
          draggedLines: this.options.drag.dragging ? this.options.drag.press?.chosen : undefined,
          selectingLines: this.options.selecting.active
            ? this.options.selected.ticked(store.lines)
            : undefined,
          payFirst: this.#host.tablePayFirst,
          store,
          revealAdded: this.#host.wide || this.options.view() === "order",
          onRevealAdded: this.options.sizeDockBeforeReveal,
          rows,
          coursePrices: this.options.coursePrices(),
        });
      },
    });
  }

  #groupSheet(
    store: WorkingOrderStore,
    family: readonly OrderLine[],
    index: number,
    current: () => boolean,
  ) {
    const first = family[0]!;
    const last = family.at(-1)!;
    const count = sumDecimals(family.map((line) => decimal(line.quantity)));
    const row = this.options.openRow;
    return {
      open: () => {
        if (current()) row.open(store, first, undefined, true);
      },
      wrap: (opener: TemplateResult) =>
        draftDishSheet(
          opener,
          index,
          this.options.shownName(first.product),
          {
            place: (sheet) => {
              const insets = this.options.readOrderSheetInsets?.();
              if (insets) placeOrderSheet(sheet, insets);
            },
          },
          heldAsItLeaves(
            row.controls(
              store,
              first,
              index,
              {
                allowed: current(),
                move: this.options.offerMove(store, family, (line) =>
                  this.canEditDraftLine(store, line),
                ),
                run: () => {
                  if (current()) void this.removeDraftLines(store, family);
                },
              },
              false,
              {
                lines: family,
                count,
                step: (next) => {
                  if (!current()) return;
                  if (next > Number(count)) store.addPortionOf(last);
                  else if (Number(last.quantity) > 1)
                    store.setLineQuantity(
                      store.lines.indexOf(last),
                      String(Number(last.quantity) - 1),
                    );
                  else {
                    void this.removeDraftLines(store, [last], false);
                    if (next === 1 && !store.lines.includes(last))
                      row.open(store, first, () => true);
                  }
                },
              },
              undefined,
              this.options.coursePrices(),
            ),
            true,
          ),
        ),
    };
  }

  #draftLine(
    store: WorkingOrderStore,
    line: OrderLine,
    index: number,
    place: string,
    portion = false,
  ): TemplateResult | typeof nothing {
    const scope = this.options.draftArrangementScope();
    const api = this.#host.api;
    const current = () =>
      this.canEditDraftLine(store, line) &&
      !this.#host.busy &&
      scope === this.options.draftArrangementScope() &&
      api === this.#host.api;
    const isFlagged = flagged(line);
    const singlePortion = portion && line.noMerge === true && Number(line.quantity) === 1;
    const tools = [
      ...(isFlagged ? [this.#flagChoice(store, line, index)] : []),
      this.#draftRoutingWarning(store, line, index, true),
    ].filter((tool): tool is TemplateResult => tool !== nothing);
    const mark = this.draftAllergyMark(line);
    const guest = this.#draftAllergyGuest(line);
    return draftLine({
      line,
      index,
      mark,
      editsLocked: store.editsLocked,
      selecting: this.options.selecting.active,
      payFirst: this.#host.tablePayFirst,
      tools,
      isFlagged,
      current,
      tick: () =>
        this.#draftTick(line, index, this.options.selected.has(line), guest, store, () =>
          this.options.selecting.tick([line]),
        ),
      onSplit: () => {
        this.#openPortions.set(line, place);
        splitDraftLine(store, line);
      },
      controls: () =>
        this.options.openRow.controls(
          store,
          line,
          index,
          {
            allowed: this.canEditDraftLine(store, line),
            binWithoutStepper: singlePortion,
            move: this.options.offerMove(store, [line], (item) =>
              this.canEditDraftLine(store, item),
            ),
            run: () => void this.removeDraftLines(store, [line]),
          },
          singlePortion,
          undefined,
          undefined,
          this.options.coursePrices(),
        ),
      warning: () => this.#draftRoutingWarning(store, line, index),
    });
  }

  #draftRoutingWarning(
    store: WorkingOrderStore,
    line: OrderLine,
    index: number,
    detail = false,
  ): TemplateResult | typeof nothing {
    const routing = this.#routingRows.get(line);
    if (routing === undefined || line.makeAt !== undefined) return nothing;
    if (!detail) return draftRoutingWarning(routing.row, index);
    const current = () =>
      this.#host.isConnected &&
      store === this.options.draftStore() &&
      this.#routingRows.get(line) === routing &&
      store.lines.includes(line) &&
      !store.editsLocked &&
      !store.sending &&
      !this.#host.groupCommandBusy;
    return draftRoutingDetail({
      row: routing.row,
      stations: routing.stations,
      index,
      quantity: line.quantity,
      inert: store.sending || store.editsLocked || this.#host.groupCommandBusy,
      onMakeAt: (event: CustomEvent<{ key: string; stationId: string }>) => {
        event.stopPropagation();
        if (
          !current() ||
          !routing.stations.some((station) => station.id === event.detail.stationId)
        )
          return;
        store.setLineMakeAt(store.lines.indexOf(line), event.detail.stationId);
        this.#routingRows.delete(line);
        this.#host.requestUpdate();
      },
      onRemove: (event: Event) => {
        event.stopPropagation();
        if (!current()) return;
        store.removeLine(store.lines.indexOf(line));
        this.#host.requestUpdate();
      },
    });
  }

  #tickOff(store: WorkingOrderStore): boolean {
    return (
      this.#host.sentSelection.active ||
      store.editsLocked ||
      store.sending ||
      this.#host.groupCommandBusy
    );
  }

  #draftTick(
    line: OrderLine,
    index: number,
    selected: boolean,
    guest: string | undefined,
    store: WorkingOrderStore,
    toggle: () => void,
  ): TemplateResult {
    const selecting = this.options.selecting.active;
    return html`<button
      slot=${`grip-${index}`}
      type="button"
      class="draft-row-select"
      ?data-until-focused=${!selecting && !this.#host.tablePayFirst}
      ?data-wide-tap=${!selecting && this.#host.tablePayFirst}
      data-draft-select=${index}
      role="checkbox"
      aria-label=${draftSelectLabel(line, guest)}
      @contextmenu=${preventTouchContextMenu}
      aria-checked=${selected}
      ?disabled=${this.#tickOff(store)}
      @click=${() => {
        if (!this.#tickOff(store)) toggle();
      }}
    >
      ${draftSelectBox(selected)}
    </button>`;
  }

  #flagChoice(store: WorkingOrderStore, line: OrderLine, index: number): TemplateResult {
    return renderFlagChoice({
      line,
      index,
      name: this.options.shownName(line.product),
      kept: this.#kept.has(line.draftLineId ?? line),
      busy: !this.canEditDraftLine(store, line),
      onRemove: () => void this.#removeFlagged(store, line),
      onKeep: () => void this.#keepFlagged(store, line),
    });
  }

  canEditDraftLine(store: WorkingOrderStore, line: OrderLine): boolean {
    return (
      this.#host.isConnected &&
      store === this.options.draftStore() &&
      store.lines.includes(line) &&
      !store.sending &&
      !store.editsLocked &&
      !this.#host.groupCommandBusy &&
      !this.options.takingOver() &&
      (this.#host.draftActionsAllowed ?? this.#host.orderingAllowed)
    );
  }

  /** The line's row goes with it, so focus goes to the order's heading. */
  async #removeFlagged(store: WorkingOrderStore, line: OrderLine): Promise<void> {
    if (!this.canEditDraftLine(store, line)) return;
    store.removeLine(store.lines.indexOf(line));
    await this.#host.updateComplete;
    this.#host.renderRoot.querySelector<HTMLElement>("#draft-title")?.focus();
  }

  /** The replaced choice keeps focus inside the row's panel. */
  async #keepFlagged(store: WorkingOrderStore, line: OrderLine): Promise<void> {
    if (!this.canEditDraftLine(store, line)) return;
    this.#kept.set(line.draftLineId ?? line, this.#flagKey(line));
    this.#host.requestUpdate();
    await this.#host.updateComplete;
    this.#host.renderRoot
      .querySelector<HTMLElement>(`[slot="detail-${store.lines.indexOf(line)}"] [data-flag-kept]`)
      ?.focus();
  }

  #placement?: { earlier: Set<string>; added: Set<string> };

  sendPlacedOrder(earlier: Set<string>, immediate: boolean) {
    const store = this.options.draftStore();
    if (!store) return;
    const added = store.lines.filter((line) => !earlier.has(line.draftLineId ?? ""));
    this.#placement = { earlier, added: new Set(added.map((line) => line.draftLineId!)) };
    if (immediate && !this.#host.tablePayFirst && added.every((line) => this.draftSendable(line)))
      this.submitArrangement(store, false);
  }

  draftSendable(line: OrderLine): boolean {
    const placement = this.#placement;
    if (
      placement?.earlier.has(line.draftLineId ?? "") &&
      this.options.draftStore()?.lines.some((row) => placement.added.has(row.draftLineId ?? ""))
    )
      return false;
    return (
      !flagged(line) && (this.#routingRows.get(line) === undefined || line.makeAt !== undefined)
    );
  }

  sendOrder(draft: readonly OrderLine[]): OrderLine[] {
    const lines = this.#displayOrder(draft);
    if (this.#host.tablePayFirst) return lines;
    return sendAllGroups(lines, this.#host.groups, () => true).flatMap(({ indexes }) =>
      indexes.map((index) => lines[index]!),
    );
  }

  #displayOrder(lines: readonly OrderLine[]): OrderLine[] {
    return this.#layout(lines).flatMap((group) =>
      group.sections.flatMap((section) => section.indexes.map((index) => lines[index]!)),
    );
  }

  submitArrangement(store: WorkingOrderStore, selectedOnly: boolean): boolean {
    if (
      !this.#host.isConnected ||
      store !== this.options.draftStore() ||
      store.sending ||
      store.editsLocked ||
      this.#host.groupCommandBusy ||
      !(this.#host.draftActionsAllowed ?? this.#host.orderingAllowed) ||
      (this.#host.tablePayFirst &&
        (selectedOnly || !this.#host.takesPayment || !this.options.payOffered()))
    )
      return false;
    const lines = this.#displayOrder(store.lines);
    const sendable = (index: number) => this.draftSendable(lines[index]!);
    if (this.#host.tablePayFirst && !lines.every((line) => this.draftSendable(line))) return false;
    const groups = this.#host.tablePayFirst
      ? [{ release: "fire" as const, indexes: lines.map((_, index) => index) }]
      : selectedOnly
        ? fireGroups(lines, this.#selectedIndexes(lines), sendable)
        : sendAllGroups(lines, this.#host.groups, sendable);
    const indexes = groups.flatMap((group) => group.indexes);
    if (indexes.length === 0) return false;
    const sent = indexes.map((index) => lines[index]!);
    const positions = new Map(indexes.map((index, position) => [index, position]));
    const detail: SubmitDraftDetail = {
      ...(this.#host.tablePayFirst ? { intent: "pay-and-send" } : {}),
      lines: sent.map((line) => ({
        ...toWireProductIdentity(line.product),
        quantity: line.quantity,
        ...toWireLineExtras(line),
        ...toWireModifiers(line),
        ...(line.courseId === undefined ? {} : { courseId: line.courseId }),
      })),
      groups: groups.map(({ indexes, ...group }) => ({
        ...group,
        lineIndexes: indexes.map((index) => positions.get(index)!),
      })),
      store,
      sent,
      draft: this.options.draftOf(store),
    };
    this.options.submit(detail);
    return true;
  }

  draftActionsBusy(store: WorkingOrderStore): boolean {
    return (
      store.sending ||
      store.editsLocked ||
      this.#host.groupCommandBusy ||
      !(this.#host.draftActionsAllowed ?? this.#host.orderingAllowed)
    );
  }

  /** The send is saving the draft or reading the allergy question, with no question open. */
  sendLoading(store: WorkingOrderStore): boolean {
    return store.sending && this.#host.sendPending && !this.#host.allergyAsking;
  }

  sendAllDisabled(store: WorkingOrderStore): boolean {
    return this.draftActionsBusy(store) || !store.lines.some((line) => this.draftSendable(line));
  }

  sendHelp(): TemplateResult {
    return helpBadge("help.order.send", t("action.send"), {
      guide: "table-service.phone-order",
    });
  }

  /** The pay-first foot's bin for the ticked dishes. */
  payFirstRemoveButton(store: WorkingOrderStore): TemplateResult {
    const removable = () =>
      store.lines.filter(
        (line) => this.options.selected.has(line) && this.canEditDraftLine(store, line),
      );
    const count = removable().length;
    return html`<wt-button
      data-draft-remove
      data-selected-bin
      icon="menu-delete"
      aria-label=${fill(t("table.remove_selected"), { n: String(count) })}
      variant="secondary"
      ?disabled=${count === 0}
      @click=${() => void this.removeDraftLines(store, removable())}
    ></wt-button>`;
  }

  /** The foot's bins, an opened row's bin, and a drop on the Remove area, which leaves focus
   * alone so a pointer drop draws no focus ring. */
  async removeDraftLines(
    store: WorkingOrderStore,
    chosen: readonly OrderLine[],
    refocus = true,
  ): Promise<void> {
    const lines = chosen.filter((line) => this.canEditDraftLine(store, line));
    if (lines.length === 0) return;
    this.#undoInMenu = !this.#host.wide && this.options.view() === "menu";
    this.options.undo.remove(store, lines);
    for (const line of lines) this.options.selected.delete(line);
    this.#host.requestUpdate();
    if (refocus) await this.#focusAfterRemoval();
  }

  #undoInMenu = false;

  endStaleUndo(): void {
    if (this.options.undo.store !== undefined && !this.#undoAllowed()) this.options.undo.end();
  }

  undoBar(pane: "menu" | "order"): TemplateResult | typeof nothing {
    const inMenu = !this.#host.wide && this.#undoInMenu;
    return (pane === "menu") === inMenu
      ? undoBar(this.options.undo, () => void this.#undoRemoval())
      : nothing;
  }

  #undoAllowed(): boolean {
    return (
      this.options.undo.store === this.options.draftStore() &&
      (this.#host.draftActionsAllowed ?? this.#host.orderingAllowed) &&
      (this.#host.wide || this.#undoInMenu === (this.options.view() === "menu"))
    );
  }

  async #undoRemoval(): Promise<void> {
    if (!this.#undoAllowed()) return;
    this.options.undo.undo();
    await this.#focusAfterRemoval();
  }

  async #focusAfterRemoval(): Promise<void> {
    await this.#host.updateComplete;
    this.#host.renderRoot
      .querySelector<HTMLElement>(
        !this.#host.wide && this.options.view() === "menu" ? "[data-menu-sheet]" : "#draft-title",
      )
      ?.focus();
  }

  selectionFoot(
    store: WorkingOrderStore,
    message: TemplateResult | typeof nothing,
  ): TemplateResult {
    const counts = this.options.selected.counts(
      store.lines,
      (line) => this.canEditDraftLine(store, line),
      (line) => this.draftSendable(line),
    );
    const off = this.#host.busy || this.draftActionsBusy(store);
    return renderSelectionFoot({
      removeCount: counts.remove,
      sendCount: counts.send,
      removeDisabled: off || counts.remove === 0,
      moveDisabled: off || !this.options.canDragDraft(store),
      sendDisabled: off || counts.send === 0,
      sendLoading: this.sendLoading(store),
      message,
      onRemove: () => {
        const lines = this.options.selected
          .ticked(store.lines)
          .filter((line) => this.canEditDraftLine(store, line));
        this.options.selecting.end();
        void this.removeDraftLines(store, lines);
      },
      onMove: () => this.options.move.open(store),
      onSend: () => {
        if (this.submitArrangement(store, true)) this.options.onSelectionSent();
      },
    });
  }
}
