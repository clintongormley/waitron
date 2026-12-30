import { sentCells } from "../widgets/sent-row.js";
import { waitingFoot } from "./table-order-foot-options.js";
import {
  staffPresentationName,
  centsToDecimal,
  formatMoney,
  decimal,
  multiplyDecimal,
  type BillSetMenuState,
  type Decimal,
} from "@waitron/shared";
import { html, nothing, type TemplateResult } from "lit";
import type { TillCourse } from "../api/device-session-api.js";
import type { OrderGroup, TabLine } from "../api/kitchen-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { listedGross } from "../state/adjust-target.js";
import { billLabel, shownBills } from "../state/bill-state.js";
import { heldGroupNames } from "../state/fire-group-name.js";
import { heldGroupIds } from "../state/held-groups.js";
import type { PickGroups } from "../state/portion-selection.js";
import { byFiringOrder } from "../state/sent-panel.js";
import type { SentRow } from "../state/sent-sections.js";
import type { TableSetMenuBill } from "../state/table-set-menu-bill.js";
import {
  discountsUnder,
  dishAndExtraLineIds,
  type BillDiscountsView,
} from "../widgets/bill-discount-row.js";
import { dishQuantityText, sentExtraText, storedExtraLabel } from "../widgets/dish-format.js";
import { optionAnswers } from "../widgets/option-snapshot.js";
import { allergyMark } from "../widgets/party-allergy-mark.js";
import { lineTotal } from "../widgets/price-was.js";
import { sentFallbackRows } from "../widgets/sent-row-prices.js";
import { CourseCompletion } from "../widgets/sent-course-sections.js";
import "../widgets/sent-orders.js";
import type { SentLineInfo, SentReorderDetail } from "../widgets/sent-orders.js";
import type { CancelItemDetail } from "./item-cancellation.js";
import { TakenOffFollow } from "./taken-off-follow.js";
import type { DishSources } from "./table-order-sources.js";
import type { FireGroupDetail, ReorderGroupsDetail } from "./table-service-details.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TableOrderSentDishes } from "./till-table-order-sent-dishes.js";

interface SentViewOptions {
  closesBill(): boolean;
  readonly host: TillTableOrderScreen;
  readonly sent: TableOrderSentDishes;
  readonly allergy: DishSources["allergy"];
  readonly heldInOrder: readonly OrderGroup[];
  readonly setMenuDisplay: TableSetMenuBill | undefined;
  readonly setMenus: BillSetMenuState | undefined;
  readonly unprintedLineIds: ReadonlySet<string>;
  dishSources(): DishSources;
  dishGroupsFor(sources: DishSources): PickGroups;
  discounts(): BillDiscountsView;
  nameForLine(line: TabLine): string;
  nutrition(line: TabLine): TemplateResult | typeof nothing;
  lineGross(line: TabLine): Decimal;
  placeOrderPanels(): void;
  requestFireGroup(group: OrderGroup): void;
  dispatch(type: string, detail: unknown): void;
}

export class TableOrderSentView {
  // Switching between service and drafting replaces the sent list within the same bill visit.
  readonly #folded = new Set<string>();
  readonly #courseCompletion = new CourseCompletion();

  readonly #follow: TakenOffFollow;

  constructor(private readonly options: SentViewOptions) {
    const { host } = options;
    this.#follow = new TakenOffFollow(host, () => ({
      bill: host.bills.find((bill) => bill.workingOrderId === host.orderId),
      removing: host.discountRemoving,
      roots: [host.renderRoot.querySelector("till-sent-orders")?.shadowRoot, host.renderRoot],
    }));
    host.addEventListener("cancel-item", (event) => {
      const { lineId, lineIds } = (event as CustomEvent<CancelItemDetail>).detail;
      this.#follow.taking(lineIds ?? [lineId]);
    });
  }

  render(hasDraft = false): TemplateResult {
    const { host } = this.options;
    const billId = host.orderId ?? "";
    const scope = JSON.stringify([host.serviceVisit, host.party?.id ?? null]);
    const api = host.api;
    const bills = shownBills(host.bills);
    const display = this.options.setMenuDisplay;
    return html`<div data-sent-orders>
      ${this.#follow.render()}
      ${
        host.currentOrdersUnread
          ? html`<p role="status" data-sent-unread>${t("table.current_orders_unread")}</p>`
          : nothing
      }
      ${host.currentOrders === null ? this.#sentFallback() : nothing}
      ${host.currentOrders?.waitingForPayment?.map(
        (order) =>
          html`<section data-waiting-order=${order.submissionId}>
            <wt-course-heading
              level="3"
              .expanded=${!this.#folded.has(order.submissionId)}
              @wt-toggle=${(event: CustomEvent<{ open: boolean }>) => {
                if (event.detail.open) this.#folded.delete(order.submissionId);
                else this.#folded.add(order.submissionId);
                host.requestUpdate();
              }}
              >${t("table.awaiting_payment")}</wt-course-heading
            >
            ${
              this.#folded.has(order.submissionId)
                ? nothing
                : order.lines.map((line) => {
                    const name = staffPresentationName({
                      name: line.name,
                      variantName: line.variant,
                    });
                    return html`<div class="sent-row">
                      <div class="sent-row-open">
                        ${sentCells(name, dishQuantityText(name, String(line.quantity), line), [...line.extras.map(({ name, quantity }) => sentExtraText({ name, perDish: quantity })), ...line.options])}
                        <span class="row-price"
                          >${line.price === null ? nothing : formatMoney(line.price, currentLocale())}</span
                        >
                      </div>
                    </div>`;
                  })
            }
            ${
              host.canPayGuestOrder &&
              (!waitingFoot(host, hasDraft)?.order || this.options.closesBill())
                ? html`<wt-button
                    variant="secondary"
                    .loading=${host.payingGuestOrder === order.submissionId}
                    ?disabled=${host.busy || host.newBillBusy || host.currentOrdersUnread}
                    @click=${() => this.options.dispatch("pay-guest-order", order)}
                    >${t("action.pay")}
                    ${formatMoney(centsToDecimal(order.cents), currentLocale())}</wt-button
                  >`
                : nothing
            }
          </section>`,
      )}
      <till-sent-orders
        .courseCompletion=${this.#courseCompletion}
        .sentPicks=${host.sentSelection.picks}
        .toggleSent=${host.sentSelection.available ? host.sentSelection.toggle : undefined}
        .hasDraft=${hasDraft}
        .tablePayFirst=${host.tablePayFirst}
        .allergy=${this.options.allergy}
        .unprintedLineIds=${this.options.unprintedLineIds}
        .lines=${host.lines}
        .setMenus=${this.options.dishSources().setMenus ?? null}
        .coursePrices=${display?.menus.length ? display.sent : undefined}
        .scope=${scope}
        .billId=${billId}
        .heldNames=${heldGroupNames(this.options.heldInOrder, host)}
        .snapshot=${host.currentOrders === null ? null : { scope, billId, current: host.currentOrders }}
        .billLabels=${new Map(bills.map((bill) => [bill.workingOrderId, billLabel(bill)]))}
        .discounts=${this.options.discounts()}
        .busy=${host.busy || host.groupCommandBusy || host.currentOrdersUnread}
        .now=${host.now}
        @wt-row-actions-toggle=${this.options.placeOrderPanels}
        @reorder-held=${(event: CustomEvent<SentReorderDetail>) => {
          event.stopPropagation();
          const { expected, heldGroupIds: order } = event.detail;
          const held = [...heldGroupIds([...host.groups].sort(byFiringOrder))];
          if (
            !host.isConnected ||
            host.busy ||
            host.groupCommandBusy ||
            host.currentOrdersUnread ||
            host.api !== api ||
            host.orderId !== billId ||
            JSON.stringify([host.serviceVisit, host.party?.id ?? null]) !== expected.scope ||
            host.currentOrders?.revision !== expected.revision ||
            held.length !== expected.ids.length ||
            held.some((id, index) => id !== expected.ids[index])
          )
            return;
          this.options.dispatch("reorder-groups", {
            heldGroupIds: order,
          } satisfies ReorderGroupsDetail);
        }}
        .sheetFor=${(row: SentRow, price: string, serves: TemplateResult | typeof nothing) => this.options.sent.sheet(row, price, serves)}
        @sent-line-closed=${(event: Event) => this.options.sent.lineClosed(event)}
        @sent-line-info=${(event: CustomEvent<SentLineInfo>) => this.options.sent.lineInfo(event)}
        @fire-group=${(event: CustomEvent<FireGroupDetail>) => {
          event.stopPropagation();
          if (host.busy || host.groupCommandBusy) return;
          const group = this.options.heldInOrder.find((group) => group.id === event.detail.groupId);
          if (group !== undefined) this.options.requestFireGroup(group);
        }}
      ></till-sent-orders>
    </div>`;
  }

  #sentFallback(): TemplateResult | typeof nothing {
    const { host } = this.options;
    const groups = sentFallbackRows(
      this.options.dishGroupsFor({ ...this.options.dishSources(), setMenus: undefined }).groups,
      this.options.setMenuDisplay,
      this.options.setMenus,
    );
    if (groups.length === 0) return nothing;
    const waiting = host.tablePayFirst && groups.some(({ unsent }) => unsent);
    // Bill lines lack partial serving quantities, so this fallback offers no actions.
    return html`<section class="sent-fallback" data-sent-fallback>
      <h2>${t(waiting ? "table.saved_dishes" : "table.sent_title")}</h2>
      <ul>
        ${groups.map(({ members, extras, left, price }) => {
          const { 0: dish, length: count } = members;
          const lineNos = new Set(members.map((member) => member.lineNo));
          const ids = dishAndExtraLineIds(
            members.map((member) => member.id),
            host.lines.filter((line) => lineNos.has(line.parentLineNo ?? -1)),
            extras,
          );
          return html`<li data-sent-fallback-line=${dish!.id}>
            ${this.#sentFallbackLine(left === dish!.quantity ? dish! : { ...dish!, quantity: left }, count, price)}
            ${discountsUnder(this.options.discounts(), ids.dish, true, ids.unclaimed)}
            <ul>
              ${extras.map((extra, at) => html`<li data-sent-fallback-extra=${extra.id}>${this.#sentFallbackLine(extra, count, price && nothing, dish!.quantity)}${discountsUnder(this.options.discounts(), ids.extras[at]!, true)}</li>`)}
            </ul>
          </li>`;
        })}
      </ul>
    </section>`;
  }

  /** `count` identical portions' line, shown once with its price multiplied; a dish's quantity is
   * multiplied too, while an extra keeps its count per portion (A803 design §3.1). */
  #sentFallbackLine(
    line: TabLine,
    count: number,
    price?: unknown,
    parentQuantity?: string,
  ): TemplateResult {
    const times = (value: Decimal) => multiplyDecimal(value, decimal(String(count)));
    const name = this.options.nameForLine(line);
    const isDish = parentQuantity === undefined;
    const label = isDish
      ? dishQuantityText(name, times(decimal(line.quantity)), line)
      : storedExtraLabel({ ...line, name }, parentQuantity);
    return html`<div class="sent-fallback-row">
      <span class="sent-fallback-name"
        >${label}${this.options.nutrition(line)}${isDish ? allergyMark(this.options.allergy, { kind: "working", id: line.id }) : nothing}
        ${optionAnswers(line.optionSnapshots, { reads: "staff" }).map((answer) => html`<span class="modifier-answer">${answer}</span>`)}${this.#lineNote(line)}
        ${isDish ? this.#sentCourse(line.courseId, line.course) : nothing}
      </span>
      <span class="sent-fallback-price" data-sent-fallback-price
        >${price ?? lineTotal(times(listedGross(line)), times(this.options.lineGross(line)))}</span
      >
    </div>`;
  }

  #sentCourse(
    courseId: string | null,
    retainedCourse?: TillCourse,
  ): TemplateResult | typeof nothing {
    const { courses } = this.options.host;
    if (courses.length === 0 && (retainedCourse === undefined || retainedCourse.id !== courseId))
      return nothing;
    const name =
      courseId === null
        ? t("table.course_none")
        : (courses.find((course) => course.id === courseId)?.name ??
          (retainedCourse?.id === courseId ? retainedCourse.name : courseId));
    return html`<span data-sent-course>${name}</span>`;
  }

  #lineNote(line: TabLine): TemplateResult | typeof nothing {
    return line.note === null
      ? nothing
      : html`<span class="line-note">${t("line.note.kitchen")}: ${line.note}</span>`;
  }
}
