import { orderBill } from "./guest-first-order.js";
import { availability } from "./guest-modifiers.js";
import type { GuestTable } from "./guest-table.js";
import type { TemplateResult } from "lit";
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

export type MoreEdit = DishEdit & { extra?: GuestBasket; saved?: (current: MoreEdit) => void };

export type More = {
  send: (next: () => void) => void;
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
  const submit = (cancel = false, next?: MoreEdit["saved"]) => {
    edit.saved = next;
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
  const send = (next: () => void) => {
    if (original.id === line.id && !edit.selectedCourse) return next();
    const course = edit.selectedCourse;
    submit(false, (current) => {
      Object.assign(current, line.selection, { price: price.amount });
      if (course) {
        current.currentCourse = course;
        current.state = course === "now" ? "not_started" : "held";
        delete current.selectedCourse;
      }
      next();
    });
  };
  const bill = table?.payFirst === false && pass ? orderBill(table, pass) : undefined;
  const { soldOut, dishSoldOut, unavailable } = availability(menu);
  const allow =
    bill?.billId === billId &&
    !dishSoldOut(dish) &&
    !soldOut({ variantId: picks.variant }) &&
    !unavailable(dish.modifiers, picks).length;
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
      { send, amount: price.amount, counter, disabled, remove },
    ).foot;
  };
  if (count <= quantity) {
    edit.extra?.cancelCheck();
    delete edit.extra;
  }
  return { ...price, submit, allow, extra };
}

export function resumeMore(edit: MoreEdit) {
  if (!edit.saved) return false;
  edit.saved(edit);
  delete edit.saved;
  delete edit.result;
  delete edit.progress;
  return true;
}
