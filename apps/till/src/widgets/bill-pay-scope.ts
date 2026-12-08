import type { AllocationPreview, BillBalance } from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import { typedAmount } from "../state/bill-payment.js";
import { paysOnNewBill } from "../state/pay-for-items.js";
import type { PayLine, PayRequest, PayWay } from "./bill-pay-dialog.js";
import { pickedDishNames, reviewedPicks } from "./items-pay.js";
import { PEOPLE } from "./split-equally-pay.js";

interface PayScope {
  way: PayWay;
  balance: BillBalance | null;
  asked: PayRequest | null;
  preview: AllocationPreview | null;
  lines: PayLine[];
  picks: ReadonlyMap<number, number>;
  amount: string;
  people: string;
  money: (value: string) => string;
}

/** Describes the choice before the box allocates it. */
export function payScope(scope: PayScope): string {
  const { way, balance, asked, preview, lines, picks, money } = scope;
  switch (way) {
    case "whole":
      return balance === null
        ? ""
        : t("table.bill_to_pay").replace("{amount}", () =>
            money(
              asked?.choice.kind === "whole" && preview !== null
                ? preview.applied
                : balance.outstanding,
            ),
          );
    case "items": {
      const shown = reviewedPicks(lines, picks);
      const picked = lines.filter((line) => shown.has(line.lineNo));
      if (picked.length === 0) return t("bill_pay.scope_items_none");
      const names = pickedDishNames(picked, shown);
      return paysOnNewBill(preview)
        ? fill(t("bill_pay.scope_items"), { items: names, amount: money(preview.total) })
        : fill(t("bill_pay.scope_items_unpriced"), { items: names });
    }
    case "contribution": {
      const amount = typedAmount(scope.amount);
      return amount === null
        ? t("bill_pay.scope_contribution_empty")
        : t("bill_pay.scope_contribution").replace("{amount}", () => money(amount));
    }
    case "share": {
      const outstanding = money(balance?.outstanding ?? "0");
      const people = scope.people.trim();
      return PEOPLE.test(people)
        ? t("bill_pay.scope_share")
            .replace("{amount}", () => outstanding)
            .replace("{n}", people)
        : t("bill_pay.scope_share_empty").replace("{amount}", () => outstanding);
    }
  }
}

/** The Pay sheet's heading: Payments when it shows only them; on a handheld, Pay and its table. */
export function payHeading(view: {
  paymentsOnly: boolean;
  handheld: boolean;
  tableName: string;
}): string {
  if (view.paymentsOnly) return t("bill_pay.payments");
  if (!view.handheld) return t("bill_pay.title");
  return view.tableName === ""
    ? t("action.pay")
    : t("bill_pay.title_table").replace("{table}", () => view.tableName);
}
