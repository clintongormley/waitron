export { DishProgress } from "./guest-dish.js";
export type { DishRequest, DishEdit, DishResult } from "./guest-dish.js";
import { sendDish, type DishRequest, type DishResult, type SavedDish } from "./guest-dish.js";
import { awaitingChoice, clearChoice, ownName, chooseOwn, billKey } from "./guest-first-order.js";
import { paymentHistory, type DisplayPayment } from "@waitron/ui/src/bill-money/history.js";
import { billPayBalance, paidOnBill } from "@waitron/ui/src/bill-money/balance.js";
import { formMessage } from "@waitron/ui-core/components/wt-form-actions";
import { amountParts, dishText, guestDishRow } from "./customer-menu-dish.js";
import "./guest-bill-share.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-tabs.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import {
  centsToDecimal,
  stringToCents,
  type guestMenuWords,
  type HardwareUnit,
} from "@waitron/shared";

interface BillLabel {
  billId: string;
  number: number;
  name: string | null;
}
export interface OrderDish {
  name: string;
  quantity: number;
  choices: string[];
  unit?: string;
  hardwareUnit?: HardwareUnit;
  price: string;
}

export interface OrderMoney {
  total: string;
  paid?: string;
  waiting?: string;
  owed?: string;
  overpaid?: string;
  history?: {
    total?: string;
    reduction?: string;
    tips: string;
    timeZone: string;
    payments: DisplayPayment[];
  };
  cancelledDishes?: (OrderDish & {
    lineId?: string;
    courseId?: string | null;
    courseName?: string;
    displayOrder?: number;
  })[];
}

type TableBalance = BillLabel & OrderMoney;

export interface GuestTable {
  table: { name: string; area: string };
  bills: (BillLabel & { paid?: boolean })[];
  askGuests?: boolean;
  guests: number | null;
  payFirst?: boolean;
  tips?: { percents: number[]; showTipsImmediately: boolean } | null;
  phonePayment?: boolean;
  movedAlone: boolean;
  call?: "none" | "calling" | "coming" | "not_offered";
  billRequested?: boolean;
  callFailed?: string;
  sending?: string;
  ordering: { state: string; bookedFor?: string | null };
  bill?: TableBalance & {
    /** The key of a link that opens this bill on another phone. */
    link?: string;
    payments?: import("./table-checkout.js").PhonePayment[];
    tips?: { percents: number[]; showTipsImmediately: boolean } | null;
    printed?: boolean;
    payPrinted?: boolean;
    tillOnly?: boolean;
    readerPending?: boolean;
    /** Who is still to pay, who is paid for, and each share and suggested tip left, in turn. */
    split?: {
      left: number;
      paid: number;
      /** Of those paid for, the ones since the split started. */
      paidSinceStart: number;
      shares: string[];
      tips: string[];
      tip: { percent: number } | { amount: string } | null;
      tipsPaid: string;
    } | null;
    discount: string;
    setMenus: { id: string; name: string; price: string }[];
    courses: {
      courseId?: string | null;
      displayOrder?: number;
      name: string;
      after: string | null;
      dishes: ({
        lineId: string;
        mine: boolean;
        money: "owed" | "being_paid" | "paid";
        quantity: number;
        unit?: string;
        hardwareUnit?: HardwareUnit;
        cancelledQuantity: number;
        name: string;
        choices: string[];
        /** The bill counts extras across all portions. Choices count them per dish. Payment uses the whole row price. */
        breakdown?: {
          dish: string;
          extras: {
            name: string;
            price: string;
            quantity: number;
            unit?: string;
            hardwareUnit?: HardwareUnit;
          }[];
        };
        price: string;
        /** A discount of its own, its set's or the bill's lowers its price. */
        discounted?: true;
        setMenu: string | null;
        state: "held" | "not_started" | "sent" | "preparing" | "ready" | "served";
      } & ({ canChange?: false } | ({ canChange: true } & SavedDish)))[];
    }[];
  };
}

export function tableClosed(table?: GuestTable, changes?: Map<PropertyKey, unknown>) {
  if (!table || table.ordering.state === "open") return false;
  if (!changes) return true;
  const previous = changes.get("table") as GuestTable | undefined;
  return changes.has("table") && table.ordering.state !== previous?.ordering.state;
}

export function followTable(
  visit: Promise<string | null>,
  language: string,
  show: (table: GuestTable | undefined, selected: boolean) => void,
  locked: () => boolean,
  dishResult?: (result: DishResult) => void,
  started?: (request: DishRequest) => void,
) {
  const key = billKey();
  let ended = false;
  let current: GuestTable | undefined;
  const display: typeof show = (view, selected) => {
    current = view;
    show(view, selected);
  };
  let issued = 0;
  let applied = 0;
  let pending: string | undefined;
  let attempted: AbortSignal | undefined;
  let editing: AbortSignal | undefined;
  let sending: AbortSignal | undefined;
  return {
    refresh,
    end,
    orderAccepted() {
      applied = issued;
    },
    /** Shows the table a change answered with, in place of any read sent before the answer. */
    take(view: GuestTable) {
      applied = issued;
      display(view, false);
    },
    startOwn() {
      if (current) current = { ...current, bill: undefined };
      pending = undefined;
      applied = issued;
    },
  };
  function end() {
    ended = true;
    display(undefined, false);
  }
  async function refresh(
    signal: AbortSignal,
    selection?: string,
    what?: string,
    dish?: DishRequest,
  ): Promise<void> {
    if (sending && !sending.aborted && (selection || what || pending)) {
      if (selection) pending = selection;
      return;
    }
    let turn = ++issued;
    if (selection) {
      pending = selection;
      applied = turn - 1;
    }
    const pass = await visit;
    if (!pass || ended || signal.aborted) return;
    const retry = sessionStorage.getItem("guest-dish:" + pass);
    if (!what && !selection && (dish || (retry && attempted !== signal))) {
      if (editing && !editing.aborted) return;
      attempted = signal;
      editing = signal;
      applied = turn - 1;
      const result = await sendDish(pass, language, signal, dish, retry, started);
      if (editing === signal) editing = undefined;
      if (signal.aborted || ended) return;
      dishResult?.(result);
      turn = ++issued;
      // A replay returns the bill at the time of the change, even after the visit ended.
    }
    const saved = ownName(pass) ? null : sessionStorage.getItem(key);
    const chosen =
      pending ?? (saved?.startsWith(pass + ":") ? saved.slice(pass.length + 1) : undefined);
    const read = (id?: string) =>
      fetch("/_order/api/table" + (id ? "/" + encodeURIComponent(id) : ""), {
        headers: { Authorization: "Bearer " + pass, "Accept-Language": language },
        cache: "no-store",
        signal,
      });
    try {
      if (what && current) {
        sending = signal;
        applied = turn - 1;
        display({ ...current, sending: what, callFailed: undefined }, false);
        const response = await fetch("/_order/api/call", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + pass,
            "Accept-Language": language,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ what, billId: current.bill?.billId ?? null }),
          signal,
        });
        if (!response.ok && response.status !== 410 && response.status !== 401) throw new Error();
        const result = response.ok ? ((await response.json()) as { table: GuestTable }) : undefined;
        if (signal.aborted || ended) return;
        applied = issued;
        ended = !result;
        display(
          result && ownName(pass) ? { ...result.table, bill: undefined } : result?.table,
          false,
        );
        return;
      }
      let response = await read(chosen);
      if (chosen && (response.status === 409 || response.status === 400)) response = await read();
      let table = response.ok ? ((await response.json()) as GuestTable) : undefined;
      if (table && !table.bill && table.bills.length === 1 && !awaitingChoice(pass)) {
        response = await read(table.bills[0]!.billId);
        table = response.ok ? ((await response.json()) as GuestTable) : undefined;
      }
      if (signal.aborted || ended || locked() || turn <= applied) return;
      ended = response.status === 410 || response.status === 401;
      if (!table && !ended) return;
      applied = turn;
      if (ended) clearChoice();
      if (table?.bill && pending && ownName(pass)) chooseOwn(pass);
      if (table?.bill) sessionStorage.setItem(key, pass + ":" + table.bill.billId);
      else if (response.status !== 410) sessionStorage.removeItem(key);
      if (table && current?.sending && sending && !sending.aborted) table.sending = current.sending;
      if (
        table &&
        current?.callFailed &&
        table.call === current.call &&
        table.billRequested === current.billRequested
      )
        table.callFailed = current.callFailed;
      display(table, !!pending);
      pending = undefined;
    } catch {
      if (what && current && !signal.aborted && !ended) {
        applied = issued;
        display({ ...current, sending: undefined, callFailed: what }, false);
      }
    } finally {
      if (what && sending === signal) {
        sending = undefined;
        if (pending && !signal.aborted) await refresh(signal, pending);
      }
    }
  }
}

function waiting(table?: GuestTable) {
  return table?.ordering.state === "booked_soon";
}

export function callButton(
  table: GuestTable,
  what: "waiter" | "bill",
  label: string,
  foot: boolean,
) {
  return html`<wt-button
    variant=${foot ? "primary" : "secondary"}
    data-call=${what}
    ?loading=${table.sending === what}
    ?disabled=${!!table.sending && table.sending !== what}
    >${label}</wt-button
  >`;
}

export function callStatus(
  table: GuestTable | undefined,
  { text, language }: ReturnType<typeof guestMenuWords>,
) {
  if (!table) return nothing;
  const reply = table.call === "calling" || table.call === "coming" ? text[table.call] : "";
  const bill =
    table.billRequested &&
    table.bill &&
    !table.bill.printed &&
    !table.bill.tillOnly &&
    Number(table.bill.owed) > 0
      ? text.requestedBill
      : "";
  return html`<span class="order-announcement" role="status" lang=${language}
    >${[reply, bill].filter(Boolean).join(". ")}</span
  >`;
}

export function callBar(
  table: GuestTable | undefined,
  { text, language }: ReturnType<typeof guestMenuWords>,
  checkout?: import("./table-checkout.js").TableCheckout,
  withdraw?: TemplateResult,
) {
  const due = Number(table?.bill?.owed);
  const refusal = checkout?.refusal(table?.bill, text) ?? "";
  const printed =
    table?.bill?.printed && due > 0 && !(checkout && table.phonePayment && table.bill.payPrinted);
  if (
    printed ||
    (checkout && table?.bill?.readerPending) ||
    (due === 0 && Number(table?.bill?.waiting) > 0)
  )
    return html`<wt-foot-button-bar class="order-bar" data-bill-bar lang=${language}>
      ${withdraw}${printed && refusal === text["pay.payment.not_offered"] ? formMessage(refusal, "message") : nothing}<span
        role="status"
        >${printed ? text.billPrinted : text["pay.payment.in_progress"]}</span
      >
    </wt-foot-button-bar>`;
  const alone = withdraw
    ? html`<wt-foot-button-bar class="order-bar" data-bill-bar lang=${language}
        >${withdraw}</wt-foot-button-bar
      >`
    : nothing;
  if (!table || table.bill?.tillOnly || (withdraw && !table.bill)) return alone;
  const bill = table.bill;
  const offered = checkout && table.phonePayment;
  const pay = offered ? checkout.button(bill, text, language) : undefined;
  const canAsk = !(bill && offered) && table.call && table.call !== "not_offered";
  if (!pay && !refusal && !canAsk) return alone;
  if (bill ? !(Number(bill.owed) > 0) : !waiting(table) || table.call !== "none") return alone;
  const what = bill ? "bill" : "waiter";
  const message = table.callFailed === what ? text.checkFailed! : refusal;
  return html`<wt-foot-button-bar class="order-bar" ?data-bill-bar=${!!bill} lang=${language}>
    ${withdraw}${message === text["pay.split.none"] ? html`<span role="status">${message}</span>` : formMessage(message, "message")}
    ${!canAsk ? nothing : bill && table.billRequested ? html`<span>${text.requestedBill}</span>` : callButton(table, what, bill ? text.askBill! : text.waiter!, true)}${pay}
  </wt-foot-button-bar>`;
}

export function orderTable(table?: GuestTable) {
  if (table?.payFirst) return { ...table, bills: [], bill: undefined };
  if (table?.payFirst !== false || table.movedAlone) return table;
  const bills = table.bills.filter((bill) => !bill.paid);
  if (!bills.some((bill) => bill.paid === false)) return table;
  const paid = table.bills.some((bill) => bill.billId === table.bill?.billId && bill.paid);
  return { ...table, bills, bill: paid ? undefined : table.bill };
}

export function heading(
  words: ReturnType<typeof guestMenuWords>,
  page: import("./customer-menu-page.js").CustomerMenuPage,
  closed: boolean,
  table: GuestTable | undefined,
) {
  const { place, area, chooseBill: choosing, orderPass } = page;
  const name = orderPass && ownName(orderPass);
  const toggle = () => {
    page.chooseBill = !choosing;
  };
  const start = () => {
    page.billDraft = "";
    page.billInvalid = false;
  };
  const { text, language } = words;
  const waiter =
    table?.call === "none" && (page.withdrawAction || table.bill || !waiting(table))
      ? callButton(table, "waiter", text.waiter!, false)
      : nothing;
  const outcome = page.orderOutcome;
  const error = html`${table?.callFailed === "waiter" && waiter !== nothing ? formMessage(text.checkFailed!) : nothing}
  ${!outcome ? nothing : outcome === "dish.sent" || outcome === "orderNotSent" ? html`<div>${text[outcome]}</div>` : formMessage(text[outcome] ?? text.orderRejected!)}`;
  const reply = table?.call === "calling" || table?.call === "coming" ? text[table.call] : area;
  const line = html`<span slot="detail">${reply}</span>`;
  const billLabel = (bill: BillLabel) => text.billNumber!.replace("{n}", String(bill.number));
  const share =
    table?.bill?.link && !page.detail
      ? keyed(
          table.bill.billId,
          html`<guest-bill-share
            .link=${table.bill.link}
            .table=${table.table.name}
            .bill=${table.bill.name ?? billLabel(table.bill)}
            .text=${text}
          ></guest-bill-share>`,
        )
      : nothing;
  const actions = (...buttons: unknown[]) =>
    buttons.every((button) => button === nothing)
      ? nothing
      : html`<div class="bill-actions">${buttons}</div>`;
  const state = table?.ordering.state;
  if (state === "menu_only" && !table?.bill) return nothing;
  const showClosure = closed && outcome !== "table.declined";
  const reason =
    state === "declined"
      ? text.ordersClosed
      : state === "booked_soon"
        ? text.bookedSoon!.replace("{time}", table!.ordering.bookedFor!)
        : (text["table." + state] ?? text.ordersClosed);
  const card = html`<div
      class="place"
      lang=${language}
      ?data-closed=${closed || outcome === "table.declined"}
    >
      <wt-icon name="menu-map" size="lg" aria-hidden="true"></wt-icon>
      <div>
        <strong>${place}</strong>
        <div>${line}</div>
        ${showClosure ? html`<div role="status">${reason}</div>` : nothing}
      </div>
      ${waiter}
    </div>
    ${error}`;
  if (table?.bills.length && !table.movedAlone) {
    const bill = table.bill;
    const selected = name || (bill ? (bill.name ?? billLabel(bill)) : undefined);
    return html`<div class="bill-list" lang=${language}>
      ${
        selected
          ? html`<wt-choice-tile
              size="row"
              check-position="none"
              chevron
              aria-expanded=${String(choosing)}
              .label=${place!}
              .hint=${selected}
              @click=${toggle}
            >
              <wt-icon slot="leading" name="menu-map" size="lg" aria-hidden="true"></wt-icon>
              ${line}
            </wt-choice-tile>`
          : card
      }
      ${selected ? error : nothing}${selected ? actions(waiter, share) : nothing}
      ${selected && showClosure ? html`<wt-notice duration="0">${reason}</wt-notice>` : nothing}
      ${
        !selected || choosing
          ? html`${!selected && page.seatingRefused ? formMessage(text.seatingRefused!) : nothing}
              <h2 tabindex="-1" class="bill-question">${text.whichBill}</h2>
              ${table.bills.map((item) => html`<wt-choice-tile size="row" ?chevron=${!selected} check-position=${selected ? "end" : "none"} .selected=${item.billId === bill?.billId} .label=${billLabel(item)} data-bill-id=${item.billId}>${item.name ? html`<span slot="detail">${item.name}</span>` : nothing}</wt-choice-tile>`)}
              ${orderPass && !closed && table.payFirst === false ? html`${name ? html`<wt-choice-tile size="row" check-position="end" selected .label=${name} @click=${toggle}></wt-choice-tile>` : nothing}<wt-button variant="secondary" icon="menu-add" @click=${start}>${text.ownBill}</wt-button>` : nothing}`
          : nothing
      }
    </div>`;
  }
  return outcome || share !== nothing
    ? html`<div class="bill-list" lang=${language}>${card}${actions(share)}</div>`
    : card;
}

export function tableTabs(
  label: string,
  contents: TemplateResult,
  menuLanguage: string,
  { text, language }: ReturnType<typeof guestMenuWords>,
  menu: TemplateResult,
  page: { showOrder: boolean },
) {
  return html`<wt-tabs
    .value=${page.showOrder ? "order" : "menu"}
    ?data-showing-order=${page.showOrder}
    @wt-tab-change=${(event: CustomEvent<{ value: string }>) => {
      page.showOrder = event.detail.value === "order";
      (event.currentTarget as HTMLElement).toggleAttribute("data-showing-order", page.showOrder);
    }}
    label=${label}
    lang=${language}
    .items=${[
      { key: "menu", label: text.menu },
      { key: "order", label: text.ourOrder },
    ]}
  >
    <div slot="menu" lang=${menuLanguage}>${menu}</div>
    <div slot="order" class="guest-order" lang=${menuLanguage}>${contents}</div>
  </wt-tabs>`;
}

function emptyBill(bill: NonNullable<GuestTable["bill"]>, paidInOrder = false) {
  return (
    !bill.cancelledDishes?.length &&
    (paidInOrder || !bill.history?.payments.length) &&
    !bill.setMenus.length &&
    !bill.courses.some((course) => course.dishes.length)
  );
}

export function visibleTable(table?: GuestTable, paidInOrder = false) {
  const bill = table?.bill;
  if (!table?.payFirst || !bill || !emptyBill(bill, paidInOrder)) return table;
  return {
    ...table,
    bill: undefined,
    bills: table.bills.filter((item) => item.billId !== bill.billId),
  };
}

export function orderDishes(
  dishes: OrderDish[],
  language: string,
  money: (value: string) => string,
  cancelled?: string,
) {
  return html`<ul role="list">
    ${orderRows(dishes, language, money, cancelled)}
  </ul>`;
}

function orderRows(
  dishes: OrderDish[],
  language: string,
  money: (value: string) => string,
  cancelled?: string,
) {
  return dishes.map(
    (dish) =>
      html`<li class="order-line">
        <div>${guestDishRow(dishText(dish, language, true), dish.choices.join(", "))}</div>
        <div class="dish-state">
          <span>${money(cancelled ? "0.00" : dish.price)}</span>
          ${cancelled ? html`<wt-lozenge lang=${language} wrap tone="neutral">${cancelled}</wt-lozenge>` : nothing}
        </div>
      </li>`,
  );
}

export function orderPayments(bill: OrderMoney, language: string, toReturn: string) {
  const { history } = bill;
  const balance = {
    total: history?.total ?? bill.total,
    received: bill.paid ?? "0.00",
    reserved: bill.waiting ?? "0.00",
    outstanding: bill.owed ?? "0.00",
    tips: history?.tips ?? "0.00",
    alreadyRefunded: history?.reduction,
    payments: history?.payments ?? [],
  };
  const overpaid =
    bill.overpaid ??
    centsToDecimal(
      stringToCents(paidOnBill(balance)) -
        stringToCents(balance.total) -
        stringToCents(balance.tips),
    );
  return html`<section class="payments" role="status" lang=${language}>
    ${billPayBalance({ ...balance, overpaid }, language, toReturn)}
    ${paymentHistory(balance, language, history?.timeZone, undefined, false)}
  </section>`;
}

export function billRows(
  bill: NonNullable<GuestTable["bill"]>,
  { text, language }: ReturnType<typeof guestMenuWords>,
  money: (value: string) => string,
  edit?: (dish: SavedDish, description: string) => TemplateResult | undefined,
) {
  const empty = emptyBill(bill);
  const sets = new Map(bill.setMenus.map((set) => [set.id, set.name]));
  const available = stringToCents(bill.owed ?? bill.total) + stringToCents(bill.discount);
  const courses = [...bill.courses];
  const cancellations = new Map<object, OrderDish[]>();
  for (const dish of bill.cancelledDishes ?? []) {
    const { courseId: id = null, courseName: name = "", displayOrder } = dish;
    let course = courses.find((c) => (c.courseId ?? null) === id);
    if (!course) {
      course = { courseId: id, name, displayOrder, after: null, dishes: [] };
      courses.push(course);
    }
    const target = course.dishes.find((d) => d.lineId === dish.lineId) ?? course;
    cancellations.set(target, [...(cancellations.get(target) ?? []), dish]);
  }
  courses.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  const removed = (target: object) =>
    orderRows(cancellations.get(target) ?? [], language, money, text.cancelledFree);
  return html`
    ${courses.map(
      (course) => html`
        ${course.name ? html`<h2 class="subheading order-summary">${course.name} ${course.after ? html`<small lang=${language}>${text.afterCourse!.replace("{course}", course.after)}</small>` : nothing}</h2>` : nothing}
        <ul role="list">
          ${course.dishes.map((dish) => {
            const name = dishText(dish, language, true);
            const change = dish.canChange
              ? edit?.(
                  {
                    ...dish,
                    currentCourse: course.courseId ?? null,
                    minimumCents: stringToCents(dish.price) - available,
                  },
                  [name, ...dish.choices].join(", "),
                )
              : nothing;
            const price = dish.breakdown?.dish ?? dish.price;
            const extras = dish.breakdown?.extras ?? [];
            const options = dish.choices.slice(0, dish.choices.length - extras.length);
            return html`<li class="order-line">
                <div>
                  ${guestDishRow(name, options.join(", "), change)}
                  ${dish.setMenu === null ? nothing : html`<span class="description" lang=${language}>${text.inSet!.replace("{set}", () => sets.get(dish.setMenu!)!)}</span>`}
                </div>
                <div class="dish-state">
                  ${dish.setMenu === null || price !== "0.00" ? html`<span>${dish.setMenu === null ? "" : "+"}${money(price)}</span>` : nothing}
                  ${dish.cancelledQuantity > 0 ? html`<wt-lozenge lang=${language} wrap tone="neutral">${dish.cancelledQuantity === dish.quantity ? text.cancelled : text.cancelledCount!.replace("{n}", amountParts(dish.cancelledQuantity, dish, language).filter(Boolean).join("\u00a0"))}</wt-lozenge>` : nothing}
                  ${dish.cancelledQuantity === dish.quantity || (dish.state === "held" && course.after) ? nothing : html`<wt-lozenge lang=${language} wrap tone=${dish.state === "ready" ? "success" : dish.state === "preparing" ? "current" : "neutral"}>${text["dish." + dish.state]}</wt-lozenge>`}
                </div>
                ${extras.map((extra) => html`<span class="description extra-name">${dishText(extra, language)}</span><span class="extra-price">${dish.setMenu !== null && extra.price === "0.00" ? nothing : money(extra.price)}</span>`)}
              </li>
              ${removed(dish)}`;
          })}
          ${removed(course)}
        </ul>
      `,
    )}
    ${bill.setMenus.map((set) => html`<div class="order-summary"><span>${set.name}</span><span>${money(set.price)}</span></div>`)}
    ${bill.discount !== "0.00" ? html`<div class="order-summary"><span lang=${language}>${text.discount}</span><span>${money("-" + bill.discount)}</span></div>` : nothing}
    ${
      empty
        ? html`<span lang=${language}>${text.emptyBill}</span>`
        : bill.history?.payments.length || Number(bill.paid) > 0 || Number(bill.waiting) > 0
          ? orderPayments(bill, language, text.toReturn!)
          : html`<strong class="order-summary"
              ><span lang=${language}>${text.orderTotal}</span
              ><span>${money(bill.total)}</span></strong
            >`
    }
  `;
}

export function focusOrder(root: ParentNode) {
  const tab = root
    .querySelector("wt-tabs")
    ?.shadowRoot?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  (tab ?? root.querySelector<HTMLElement>("header .menu-title"))?.focus();
}

export function showNoticeAtTop(
  page: import("./customer-menu-page.js").CustomerMenuPage,
  changed: Map<PropertyKey, unknown>,
) {
  return (
    (changed.has("seatingRefused") && page.seatingRefused) ||
    tableClosed(page.table, changed) ||
    (changed.has("orderState") && page.orderState === "closed") ||
    (changed.has("menuChanged") && page.menuChanged)
  );
}
