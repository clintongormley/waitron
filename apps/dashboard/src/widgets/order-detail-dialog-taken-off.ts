import {
  formatMoney,
  formatNameWithQuantity,
  readableQuantity,
  resolveSnapshotText,
  staffPresentationName,
} from "@waitron/shared";
import { currentContentLanguages } from "@waitron/ui";
import { html } from "lit";
import type { OrderDetailDto } from "../api/orders-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { quantity } from "../quantity.js";

type TakenOff = OrderDetailDto["takenOffByBox"];

export function itemLabel(line: Omit<TakenOff[number]["dishes"][number], "total">): string {
  const name = staffPresentationName(line);
  const read = readableQuantity(line.quantity, line.hardwareUnit);
  const unit =
    read.unit ??
    resolveSnapshotText(
      line.unitName ?? {},
      currentLocale(),
      currentContentLanguages().defaultLanguage,
    );
  return formatNameWithQuantity(quantity(read.quantity), name, unit);
}

/** One section for each night the box took dishes off the bill. */
export const takenOffSections = (nights: TakenOff, date: (at: string) => string) =>
  nights.map(
    ({ at, dishes }) =>
      html`<section>
        <h3>${t("orders.detail.taken_off_by_box")} · ${date(at)}</h3>
        <ul>
          ${dishes.map((dish) => html`<li>${itemLabel(dish)}${dish.total === null ? "" : ` — ${formatMoney(dish.total, currentLocale())}`}</li>`)}
        </ul>
      </section>`,
  );
