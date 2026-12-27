import { orderBill } from "./guest-first-order.js";
import { availability } from "./guest-modifiers.js";
import type { GuestTable } from "./guest-table.js";
import { html, nothing, type TemplateResult } from "lit";
import {
  decimalToCents,
  type Decimal,
  type PublicGuestMenu,
  type guestMenuWords,
} from "@waitron/shared";
import { lineFor, savedPicks } from "./customer-menu-basket.js";
import { editPrice, type DishEdit, type DishRequest } from "./guest-dish.js";
import { GuestBasket } from "./guest-basket.js";
import type { DishDraft } from "./guest-amount.js";

// Keep the stepper mounted when the count crosses the number already sent.
export function orderBar(
  language: string,
  row: boolean,
  controls: TemplateResult | undefined,
  button: TemplateResult,
  message: TemplateResult | typeof nothing = nothing,
) {
  return html`<wt-foot-button-bar
    class="order-bar"
    layout=${row ? "row" : nothing}
    lang=${language}
  >
    ${message}${controls}${button}
  </wt-foot-button-bar>`;
}

export type MoreEdit = DishEdit & { extra?: GuestBasket; refused?: string };

export type More = {
  amount: Decimal;
  counter: TemplateResult;
  disabled: boolean;
  remove: () => void;
};

export function dishChange(
  edit: MoreEdit,
  draft: DishDraft,
  count: number,
  refresh: ConstructorParameters<typeof GuestBasket>[1],
  menu: PublicGuestMenu,
  table?: GuestTable,
  pass?: string,
) {
  const { dish, picks } = draft;
  const { lineId, billId, quantity, options, extras } = edit;
  const n = Math.min(count, quantity);
  const original = lineFor(dish, savedPicks(edit), n);
  const line = lineFor(dish, picks, n);
  const price = editPrice(
    edit,
    line.selection,
    n,
    decimalToCents(line.amount) - decimalToCents(original.amount),
  );
  const submit = (cancel = false) => {
    const change: DishRequest["change"] = cancel
      ? { kind: "cancel" }
      : {
          kind: "edit",
          quantity: n,
          options: line.selection.options,
          extras: line.selection.extras,
          expectedPrice: price.amount,
          courseId: edit.selectedCourse ?? null,
        };
    edit.result = "pending";
    refresh();
    edit.send({ lineId, billId, change: { ...change, saved: { quantity, options, extras } } });
  };
  const bill = table?.payFirst === false && pass ? orderBill(table, pass) : undefined;
  const { soldOut, dishSoldOut, unavailable } = availability(menu);
  const rejected = edit.extra?.rejectedExtra;
  const shortage = dishSoldOut(dish)
    ? "soldOut"
    : soldOut({ variantId: picks.variant }) || unavailable(dish.modifiers, picks).length
      ? "dish.choice"
      : undefined;
  const unchanged = original.id === line.id && !edit.selectedCourse;
  if (!unchanged || count < quantity) delete edit.refused;
  const allow = unchanged && bill?.billId === billId && !shortage && !rejected && !edit.refused;
  if (!allow && count > quantity) {
    draft.count = quantity;
    if (rejected === "time_closed") edit.refused = "ordersClosed";
    else if (rejected === "not_on_menu") edit.refused = "menuChanged";
    else if (rejected === "sold_out") edit.refused = shortage ?? "order.changed";
    else if (rejected) edit.refused = "dish.choice";
    else
      edit.refused =
        shortage ??
        (table?.bills.some((row) => row.billId === billId && row.paid)
          ? "bill.closed"
          : "ordersClosed");
  }
  const extra = (
    words: ReturnType<typeof guestMenuWords>,
    counter: TemplateResult,
    disabled: boolean,
    close: () => void,
  ) => {
    const part = (edit.extra ??= new GuestBasket(
      menu.ordering!.edition,
      (empty, change) => {
        if (empty && change === "showTableOrder") close();
        refresh(false, change);
      },
      menu,
      false,
    ));
    part.seed(line.id, { offer: dish.menuItemId!, picks, count: count - quantity });
    const remove = () => {
      draft.count = quantity;
      refresh();
    };
    return part.view(
      () => undefined,
      () => undefined,
      menu,
      words,
      false,
      pass,
      undefined,
      undefined,
      bill,
      table,
      undefined,
      { amount: price.amount, counter, disabled, remove },
    ).foot;
  };
  if (!allow || count <= quantity) {
    edit.extra?.cancelCheck();
    delete edit.extra;
  }
  return { ...price, submit, allow, extra, shortage: edit.refused };
}
