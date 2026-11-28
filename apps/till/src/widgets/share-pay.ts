import { html, type TemplateResult } from "lit";
import {
  addDecimal,
  compareDecimal,
  decimal,
  equalShares,
  formatMoney,
  multiplyDecimal,
  sumDecimals,
} from "@waitron/shared";
import type { ShareListShare } from "@waitron/ui";
import "@waitron/ui/src/components/wt-share-list.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { BillBalance } from "../api/payments-api.js";
import type { ShareRun } from "../state/share-run.js";

const money = (amount: string): string => formatMoney(decimal(amount), currentLocale());

const guest = (n: number): string => fill(t("split_equally.guest"), { n: String(n) });

/** "Guest 2 of 3": the guests the record has paid come first. */
export function shareTitle(run: ShareRun, stillToPay: number): string {
  return fill(t("split_equally.guest_of"), {
    n: String(run.paidCount + 1),
    m: String(run.paidCount + stillToPay),
  });
}

/** Every guest of the split: the record's guests, this one with `paying`, then the rest's shares of
 * what is left. */
export function shareList(
  run: ShareRun,
  stillToPay: number,
  paying: string,
  outstanding: string,
): TemplateResult {
  const left = decimal(outstanding);
  const enough = compareDecimal(
    multiplyDecimal(decimal("0.01"), decimal(String(stillToPay))),
    left,
  );
  const rest = enough > 0 ? [] : equalShares(left, stillToPay).slice(1);
  const paid = run.paidCount;
  const shares: ShareListShare[] = [
    ...run.paid.map((share, index) => ({
      name: guest(index + 1),
      detail: t(share.state === "card" ? "split_equally.card" : "split_equally.paid"),
      amount: money(share.amount),
      state: share.state === "card" ? ("due" as const) : ("paid" as const),
    })),
    {
      name: guest(paid + 1),
      detail: t("split_equally.paying"),
      amount: money(paying),
      state: "current" as const,
    },
    ...rest.map((share, index) => ({
      name: guest(paid + 2 + index),
      detail: t("split_equally.due"),
      amount: money(share),
      state: "due" as const,
    })),
  ];
  return html`<wt-share-list
    .label=${t("split_equally.shares")}
    .shares=${shares}
  ></wt-share-list>`;
}

/** Whether the bill holds money the record's guests did not pay, such as a payment taken on
 * another device. */
export function holdsOtherPayments(balance: BillBalance | null, run: ShareRun): boolean {
  if (balance === null) return false;
  const held = addDecimal(decimal(balance.received), decimal(balance.reserved));
  const paid = sumDecimals(run.paid.map((share) => decimal(share.amount)));
  return compareDecimal(held, paid) !== 0;
}
