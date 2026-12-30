import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import {
  compareDecimal,
  decimal,
  formatMoney,
  subtractDecimal,
  sumDecimals,
} from "@waitron/shared";
import { payerAmounts } from "@waitron/ui";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { largeSuccessMark, largeSuccessMarkStyles } from "@waitron/ui/src/success-mark.js";
import type { InvoiceCorrectionView } from "../api/invoice-correction-types.js";
import { currentLocale, elsewhereText, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { positive } from "./give-back-draft.js";
import { footLine } from "./recovery-refusal.js";
import { mainLast } from "./sideways-foot.js";

export const money = (value: string) => formatMoney(value, currentLocale());
export const sumOf = (amounts: readonly string[]) =>
  sumDecimals(amounts.map((amount) => decimal(amount)));

/** On a reopened bill gross includes the tip, but moneyBack counts only refunds. */
export function waitingAmounts(correction: InvoiceCorrectionView, earlier: EarlierPress | null) {
  const { gross, moneyBack, pending, left } = correction;
  const refund =
    correction.reopenedBill || correction.state === "filed"
      ? sumOf([moneyBack, pending, left])
      : gross;
  const kept = subtractDecimal(decimal(gross), decimal(refund));
  const tipOnly = positive(kept) && !positive(refund) && !earlier?.given.length;
  return { refund, kept, tipOnly };
}

export function withEarlier(amount: string, earlier: EarlierPress | null) {
  return money(sumOf([amount, ...(earlier?.given ?? []).map((part) => part.amount)]));
}

/** Money one step gave back, and how; `way` is null when the box's answer does not say. */
export interface GivenBack {
  amount: string;
  way: "cash" | "outside_waitron" | "terminal" | "card" | null;
  /** The card's last digits as `refundCardDigits` words them, "" when not known. */
  card?: string;
}

/** The buttons a step pins in the window's foot, and the refusal above them. */
export interface RefundFoot {
  /** The red line; several things refused, each a line of its own. */
  error?: string | readonly string[];
  recovery?: TemplateResult | symbol;
  main: TemplateResult;
  others?: TemplateResult[];
}

/** A foot's red lines: each thing refused once, on a line of its own, with nothing for an empty
 * one. */
export function refusalLines(...said: (string | readonly string[] | undefined)[]): string[] {
  return [...new Set(said.flat())].filter((line): line is string => !!line);
}

/** What a refund whose answer was lost was sending: each amount and how it was going back. */
export const lostParts = (parts: readonly { amount: string; name?: string }[]) =>
  html`<div class="body-step" data-lost>
    ${parts.map(
      ({ amount, name }) =>
        html`<p class="total">${money(amount)}</p>
          ${name === undefined ? nothing : html`<p>${name}</p>`}`,
    )}
  </div>`;

/** How a refund ended: the window's title and mark, and what the result says. */
export interface RefundEnding {
  title: StringKey;
  /** Whether the success mark is drawn: all the money went back and the refund is recorded. */
  mark: boolean;
  heading: string;
  /** Detail lines in the normal text colour, then the muted ones. */
  now: (string | TemplateResult)[];
  details: (string | TemplateResult | symbol)[];
}

/** The one rule for an ending's title and its mark. */
export function resultTitle(ending: {
  /** Some money went back. */
  back: boolean;
  /** Some money waits for the card company, or for staff to send it. */
  waiting?: boolean;
  /** Some money did not go back. */
  left: boolean;
  unrecorded?: boolean;
  cancelled?: boolean;
  /** Staff refunded on the separate terminal, and the box did not record it. */
  confirmed?: boolean;
}): Pick<RefundEnding, "title" | "mark"> {
  const { back, waiting, left, unrecorded, cancelled, confirmed } = ending;
  if (confirmed) return { title: "give_back.refunded", mark: false };
  if (waiting) return { title: "give_back.result_waiting", mark: false };
  if (!back)
    return {
      title: cancelled ? "give_back.result_cancelled" : "give_back.result_failed",
      mark: false,
    };
  if (left) return { title: "give_back.result_partial", mark: false };
  return { title: "give_back.refunded", mark: !unrecorded };
}

const WAYS = {
  cash: "give_back.refunded_cash",
  outside_waitron: "give_back.refunded_outside",
  terminal: "give_back.refunded_terminal",
  card: "give_back.refunded_card_any",
} as const satisfies Record<string, StringKey>;

const refundedText = ({ amount, way, card }: GivenBack): string =>
  way === "card" && card
    ? fill(t("give_back.refunded_card"), { amount: money(amount), card })
    : fill(t(way === null ? "give_back.refunded_any" : WAYS[way]), { amount: money(amount) });

const sameWay = (a: GivenBack, b: GivenBack) =>
  a.way === b.way && (a.card ?? "") === (b.card ?? "");

/** One line for each way money went back. */
export function refundedLines(parts: readonly GivenBack[]): string[] {
  const ways: GivenBack[] = [];
  for (const part of parts) {
    const same = ways.find((way) => sameWay(way, part));
    if (same) same.amount = sumOf([same.amount, part.amount]);
    else ways.push({ ...part });
  }
  return ways.map(refundedText);
}

/** The total of every step, naming how it went back when all went the same way. With none, that
 * nothing was refunded, what SumUp `returned`, or not recorded once staff `confirmed` a refused one. */
export function refundedHeading(parts: readonly GivenBack[], confirmed = false, returned?: string) {
  if (parts.length === 0 && returned && !confirmed) return elsewhereText(returned);
  if (parts.length === 0)
    return t(confirmed ? "give_back.not_recorded" : "give_back.nothing_refunded");
  const amount = sumOf(parts.map((part) => part.amount));
  const [first] = parts;
  return refundedText(
    parts.every((part) => sameWay(part, first!)) ? { ...first!, amount } : { amount, way: null },
  );
}

/** Tells staff to hand over the cash a payout just gave back or, when the box answered that it had
 * already paid it, to check the customer has it. */
export const cashToHandOver = (amount: string, replayed = false) =>
  fill(t(replayed ? "give_back.uw_cash_check" : "give_back.uw_cash_given"), {
    amount: money(amount),
  });

/** Names no single customer when `parts` belong to more than one payer: it lists what each gets. */
export function cashForPayers(
  parts: Parameters<typeof payerAmounts>[0],
  replayed: boolean,
): RefundEnding["now"] {
  const amount = sumOf(parts.map((part) => part.amount));
  const names = payerAmounts(parts, currentLocale());
  if (!names) return [cashToHandOver(amount, replayed)];
  const give = fill(t("give_back.cash_given"), { amount: money(amount) });
  return [replayed ? cashToHandOver(amount, true) : give, names];
}

export function cancellationLines(
  left: string,
  returned?: string,
  alreadyShown = false,
  covered?: string,
) {
  const lines = [t("counter.collection_cancelled")];
  if (returned && !alreadyShown) lines.push(elsewhereText(returned));
  const owed = returned && !covered ? subtractDecimal(decimal(left), decimal(returned)) : left;
  if (positive(owed)) lines.push(fill(t("counter.collection_owed"), { amount: money(owed) }));
  return lines;
}

/** What the press that left a correction under way did besides it; for a refused press shown beside a
 * correction under way, nothing given and only its red line in the foot. */
export interface EarlierPress {
  collectionCancelled?: boolean;
  given: GivenBack[];
  /** The cash it put in that correction. */
  cash: string;
  /** The box answered that an earlier send had already paid its cash. */
  replayed?: boolean;
  foot: Pick<RefundFoot, "error" | "recovery">;
}

/** How a correction under way ended. `cash` is what this window's cash presses gave of it: all of
 * them together, and the last when it is what ended it, `replayed` when the box answered that an
 * earlier send had paid it. */
export function correctionEnding(
  correction: InvoiceCorrectionView,
  earlier: EarlierPress | null,
  cash: { all: string; last: string | null; replayed: boolean },
  details: RefundEnding["details"],
): RefundEnding {
  const { moneyBack, left, state } = correction;
  const { kept, tipOnly } = waitingAmounts(correction, earlier);
  if (state === "filed" && tipOnly)
    return {
      title: "bill_pay.tip",
      mark: false,
      heading: fill(t("table.kept_as_tip"), { amount: money(kept) }),
      now: [],
      details,
    };
  const cancelled = state === "discarded";
  const last = cash.last ?? "0.00";
  const here: GivenBack[] = [
    {
      amount: subtractDecimal(decimal(moneyBack), decimal(last)),
      way: compareDecimal(decimal(cash.all), decimal(moneyBack)) === 0 ? "cash" : null,
    },
    { amount: last, way: "cash" },
  ];
  const given = [
    ...(earlier?.given ?? []),
    ...here.filter(({ amount }) => !cancelled && positive(amount)),
  ];
  const unrecorded = state === "closed";
  return {
    ...resultTitle({
      back: given.length > 0,
      left: cancelled || positive(left),
      unrecorded,
      cancelled,
    }),
    heading: refundedHeading(given, false, correction.returned),
    now: [
      ...(earlier?.collectionCancelled
        ? cancellationLines(left, correction.returned, false, correction.covered)
        : []),
      ...(correction.covered && !correction.returned ? [elsewhereText(correction.covered)] : []),
      ...(cash.last === null ? [] : [cashToHandOver(cash.last, cash.replayed)]),
      ...(correction.returned && !earlier?.collectionCancelled
        ? [elsewhereText(correction.returned)]
        : []),
      ...(unrecorded ? [t("give_back.not_recorded")] : []),
    ],
    details: [
      ...refundedLines(given.slice(0, -1).filter(({ way }) => way !== null)),
      ...(cancelled && given.length > 0 ? [t("give_back.uw_rest_cancelled")] : []),
      ...details,
    ],
  };
}

/** The result every way a refund ends draws in the window's body. */
export const refundResult = ({ mark, heading, now, details }: RefundEnding) =>
  html`<div class="refund-result" data-outcome ?data-completed=${mark} role="status" tabindex="-1">
    ${mark ? largeSuccessMark : nothing}
    <wt-amount-block
      >${heading}
      <div slot="breakdown">
        ${now.filter((line) => line !== heading).map((line) => html`<p class="now">${line}</p>`)}
        ${details.map((line) => (typeof line === "string" ? html`<p>${line}</p>` : line))}
      </div>
    </wt-amount-block>
  </div>`;

export const backToReceipt = (
  close: () => void,
  variant: "primary" | "secondary",
  { loading = false, disabled = false } = {},
) =>
  html`<wt-button
    variant=${variant}
    data-close
    .loading=${loading}
    .disabled=${disabled}
    @click=${close}
    >${t("give_back.back_receipt")}</wt-button
  >`;

/** The foot of an ending with nothing left to do. */
export const endedFoot = (
  on: { close: () => void; findBill: () => void },
  said: Pick<RefundFoot, "error" | "recovery"> = {},
  busy = false,
): RefundFoot => ({
  ...said,
  main: backToReceipt(on.close, "primary", { loading: busy, disabled: busy }),
  others: [
    html`<wt-button variant="secondary" data-find-bill .disabled=${busy} @click=${on.findBill}
      >${t("floor.bills")}</wt-button
    >`,
  ],
});

/** What goes in the window's `wt-foot-button-bar`. */
export const refundFoot = (
  { error = "", recovery = nothing, main, others = [] }: RefundFoot,
  sideways: boolean,
) =>
  html`${
    [error].flat().every((line) => line === "") && recovery === nothing
      ? nothing
      : footLine(error, recovery)
  }${mainLast(sideways, main, ...others)}`;

export const refundResultStyles = css`
  ${largeSuccessMarkStyles}

  .refund-result {
    padding-block-start: var(--wt-space-4);
  }

  [data-outcome]:focus {
    outline: none;
  }

  .refund-result .large-success-mark {
    margin-inline: auto;
  }

  .refund-result > wt-amount-block:first-child {
    padding-block-start: 0;
  }

  .refund-result > wt-amount-block::part(amount) {
    font-size: calc((var(--wt-font-size-payment-amount) + var(--wt-font-size-lg)) / 2);
    text-wrap: balance;
  }

  .refund-result [slot="breakdown"] {
    display: grid;
    gap: var(--wt-space-3);
    padding-block-start: var(--wt-space-3);
    text-wrap: balance;
  }

  .refund-result .now {
    color: var(--wt-color-text);
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .refund-result {
      margin-block-start: calc(-1 * var(--wt-space-2));
      padding-block-start: 0;
    }

    .refund-result .large-success-mark {
      inline-size: var(--wt-tap-min);
      block-size: var(--wt-tap-min);
    }
  }
`;
