import { failedTillRead, type FailedReadView } from "./first-read.js";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import {
  capitaliseFirst,
  centsToDecimal,
  decimal,
  decimalToCents,
  staffPresentationName,
} from "@waitron/shared";
import { EMPTY_REQUIRED, parseDecimalInput } from "@waitron/ui";
import type { PendingDiscountView } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { ChangedDishAnswer, ChangedDishFields, DiscountApprover } from "../api/order-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { checkWording, discountNames, discountValueText, money } from "./discount-check-words.js";
import {
  pastLimitWords,
  refusedPastLimits,
  type PastLimits,
  type PastLimitWording,
} from "./past-limit-words.js";
import { approverRefusal, type ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";

/** The refusal of a save that changes the price of a dish holding a fixed amount off of its own. */
export const AMOUNT_ON_CHANGED_DISH = "adjustment.amount_on_changed_dish";

type DishName = { name: string; variantName: string | null };

/** One discount the refusal lists: its whole current total, and its dish before and after. */
export interface ChangedDish {
  discountId: string;
  amount: string;
  from: DishName;
  to: DishName;
}

export type ChangedDishChoice = ChangedDishAnswer["choice"];

/** One discount's part of the sheet. */
export interface ChangedDishItem {
  discountId: string;
  label: string;
  sentence: string;
  /** Each button's name, saying which discount it acts on. */
  names: Record<ChangedDishChoice, string>;
  choice: ChangedDishChoice | null;
  /** The new total as typed, while Change amount is chosen. */
  value: string;
  /** Why the typed total cannot be sent. */
  error: string | null;
  /** The box already refused this amount, so show its limit without another press. */
  boxLimit?: boolean;
}

export interface ChangedDishView {
  heading: string;
  back: string;
  items: readonly ChangedDishItem[];
  /** The sheet sends its answers by a Confirm press, not by a single choice. */
  confirm: boolean;
  /** Every discount has an answer that can be sent. */
  ready: boolean;
  /** Why the box refused the answers as a whole. */
  refusal: string | null;
  approversFailure?: { view: FailedReadView; retry: () => Promise<void> };
  /** The button that asks for an approver's PIN, while the refusal is one an approver lifts. */
  approve: string | null;
  /** The approver's PIN step, while it is open. */
  approval: ChangedDishApprovalView | null;
}

/** Who may approve the answers, a refused PIN, and why an approver is needed. */
export interface ChangedDishApprovalView {
  authorizers: StaffMember[];
  error: ApproverRefusal | null;
  prompt: string;
}

export interface ChangedDishChoiceDetail {
  discountId: string;
  choice: ChangedDishChoice;
}

export interface ChangedDishAmountDetail {
  discountId: string;
  value: string;
}

/** The request the box refused, as the sheet answers it. */
export interface ChangedDishRequest {
  /** What the heading says was not done. */
  request: "save" | "pay" | "change";
  /** Sends the same request again; it takes the answers through {@link ChangedDishQuestion.take}. */
  resend: () => unknown;
  /** False once the person has left the bill the request was about. */
  current: () => boolean;
  /** That bill's pending discounts, as last read. */
  held: () => readonly PendingDiscountView[];
}

interface Draft {
  choice: ChangedDishChoice | null;
  value: string;
  /** The most the box said it takes for this discount's new total, when it refused one. */
  limit: string | null;
}

/** Why the box refused the answers as a whole: not permitted, past the limits it names, read
 * against the bill's pending discounts as they were then, or a new total too large, when the sheet
 * cannot tell which answer it refused. */
type Refusal =
  | { permitted: false }
  | { past: PastLimits | null; held: readonly PendingDiscountView[] }
  | { exceeds: true };

interface Asked extends ChangedDishRequest {
  discounts: readonly ChangedDish[];
  drafts: Map<string, Draft>;
  refusal: Refusal | null;
  approval:
    | { authorizers: StaffMember[]; error: ApproverRefusal | null }
    | { failed: FailedReadView }
    | null;
}

const PAST_WORDING: PastLimitWording = {
  over: "discount_check.past_over",
  past: "discount_check.past_reason",
  unknown: "discount_check.past_limit",
  billLimit: "discount_check.past_bill_limit",
};

const TYPED_AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;

/** The permission a refusal names, when it is `authorization.not_permitted`. */
function notPermittedFor(error: unknown): unknown {
  const { code, permission } = (error ?? {}) as { code?: unknown; permission?: unknown };
  return code === "authorization.not_permitted" ? permission : undefined;
}

function isDishName(value: unknown): value is DishName {
  const dish = value as DishName | null | undefined;
  return (
    typeof dish?.name === "string" &&
    (dish.variantName === null || typeof dish.variantName === "string")
  );
}

/** The discounts an `adjustment.amount_on_changed_dish` refusal lists; none when it lists none. */
export function changedDishesOf(error: unknown): ChangedDish[] {
  if ((error as { code?: unknown } | null | undefined)?.code !== AMOUNT_ON_CHANGED_DISH) return [];
  const listed = (error as { discounts?: unknown }).discounts;
  if (!Array.isArray(listed)) return [];
  return listed.filter(
    (one): one is ChangedDish =>
      typeof one?.discountId === "string" &&
      typeof one.amount === "string" &&
      isDishName(one.from) &&
      isDishName(one.to),
  );
}

/** What the sheet says of `changed`. */
export function changedDishWords(changed: ChangedDish) {
  const from = staffPresentationName(changed.from);
  const to = staffPresentationName(changed.to);
  const amount = money(changed.amount);
  const value = { action: "discount_amount", percentBp: null, amount: changed.amount } as const;
  const { the } = discountNames(
    {
      ...value,
      discountId: changed.discountId,
      on: { kind: "dish", targetName: from },
    },
    null,
  );
  const sentence =
    from === to
      ? fill(t("discount_check.dish_repriced"), { dish: from, amount })
      : fill(t("discount_check.dish_changed"), { from, to, amount });
  return {
    label: `${discountValueText(value)} · ${from}`,
    sentence: capitaliseFirst(sentence, currentLocale()),
    names: {
      keep: fill(t("discount_check.keep_named"), { name: the }),
      edit: fill(t("discount_check.change_amount_named"), { name: the }),
      remove: fill(t("discount_check.remove_whole_named"), { name: the }),
    },
  };
}

function whyRefused(refusal: Refusal): string {
  return "exceeds" in refusal
    ? t("discount_check.new_amount_too_large")
    : "permitted" in refusal
      ? t("discount_check.not_permitted")
      : refusal.past === null
        ? t("discount_check.past_limit")
        : pastLimitWords(refusal.past, refusal.held, PAST_WORDING);
}

/** A typed new total as the box takes it, or null while it is not one above zero and no more
 * than `amount`. */
function editAmount(typed: string, amount: string): string | null {
  const number = parseDecimalInput(typed) ?? typed.trim();
  if (!TYPED_AMOUNT.test(number)) return null;
  const cents = decimalToCents(decimal(number.replace(/^0+(?=\d)/, "")));
  return cents <= 0 || cents > decimalToCents(decimal(amount)) ? null : centsToDecimal(cents);
}

const centsOf = (amount: string) => decimalToCents(decimal(amount));

/** The one Change amount answer in `asked` an `adjustment.exceeds_amount` refusal is about, and the
 * most the box takes for it: null unless exactly one new total is the amount it names as requested
 * and that is more than it names as available. */
function refusedEdit(error: unknown, asked: Asked): { discountId: string; limit: string } | null {
  const { requested, available } = error as { requested?: unknown; available?: unknown };
  if (typeof requested !== "string" || typeof available !== "string") return null;
  if (!TYPED_AMOUNT.test(requested) || !TYPED_AMOUNT.test(available)) return null;
  if (centsOf(available) >= centsOf(requested)) return null;
  const matching = asked.discounts.filter(({ discountId, amount }) => {
    const draft = asked.drafts.get(discountId)!;
    const edited = draft.choice === "edit" ? editAmount(draft.value, draft.limit ?? amount) : null;
    return edited !== null && centsOf(edited) === centsOf(requested);
  });
  return matching.length === 1
    ? { discountId: matching[0]!.discountId, limit: centsToDecimal(centsOf(available)) }
    : null;
}

/**
 * The question asked when the box refuses a save because it changes the price of a dish holding a
 * fixed amount off: Keep, Change amount or Remove for each discount. An answer sends the same
 * request again, carrying the answers; Back sends nothing.
 */
export class ChangedDishQuestion implements ReactiveController {
  readonly #host: ReactiveControllerHost & { api?: Pick<TillApi, "listApprovers"> };
  #asked: Asked | null = null;
  /** Answers the next request takes. */
  #answers: ChangedDishAnswer[] | undefined;
  /** The approver the next request takes with its answers, and the one the last request took. */
  #approver: DiscountApprover | undefined;
  #takenApprover: DiscountApprover | undefined;
  /** The question the request in flight answers, so its refusal can ask it again. */
  #carried: Asked | null = null;
  #view: { asked: Asked; locale: string; view: ChangedDishView } | null = null;

  constructor(
    host: ReactiveControllerHost & EventTarget & { api?: Pick<TillApi, "listApprovers"> },
  ) {
    this.#host = host;
    host.addController(this);
    host.addEventListener("changed-dish-choose", (event) =>
      this.#choose((event as CustomEvent<ChangedDishChoiceDetail>).detail),
    );
    host.addEventListener("changed-dish-amount", (event) =>
      this.#type((event as CustomEvent<ChangedDishAmountDetail>).detail),
    );
    host.addEventListener("changed-dish-confirm", () => this.#confirm());
    host.addEventListener("changed-dish-close", () => this.reset());
    host.addEventListener("changed-dish-approve", () => void this.#askApprover());
    host.addEventListener("changed-dish-pin", (event) =>
      this.#approve((event as CustomEvent<DiscountApprover>).detail),
    );
    host.addEventListener("changed-dish-pin-cancel", () => this.#closeApproval());
  }

  /**
   * Opens the sheet when `error` is the refusal it asks about; when the request carried answers,
   * asks again on `adjustment.exceeds_amount` (holding the box's limit on the amount it refused, or
   * saying so once when it cannot tell which), or with the answers as they were on
   * `authorization.not_permitted` for changing discounts or `adjustment.approval_required`,
   * offering an approver's PIN, or with the PIN step showing the refusal when the request carried an
   * approver. The box refuses an approver's wrong PIN as not permitted to approve discounts, so a
   * `pin.invalid` or `pin.throttled` is another PIN's in the same request, a late dish's.
   * False, leaving the refusal to its usual words, for any other.
   */
  ask(error: unknown, request: ChangedDishRequest): boolean {
    const carried = this.#carried;
    this.#carried = null;
    if (!request.current()) return false;
    const discounts = changedDishesOf(error);
    if (discounts.length > 0) {
      const drafts = new Map(
        discounts.map(({ discountId }) => [
          discountId,
          { choice: null, value: "", limit: null } as Draft,
        ]),
      );
      this.#open({ ...request, discounts, drafts, refusal: null, approval: null });
      return true;
    }
    if (carried === null) return false;
    const code = (error as { code?: unknown } | null | undefined)?.code;
    const permission = notPermittedFor(error);
    const approver = this.#takenApprover;
    if (
      approver !== undefined &&
      carried.approval !== null &&
      "authorizers" in carried.approval &&
      (permission === "adjustment.approve" ||
        permission === "adjustment.apply" ||
        code === "adjustment.approval_required")
    ) {
      const error = {
        ...approverRefusal({ code: "authorization.not_permitted" }, approver.personId),
        message: t("discount_check.approver_refused"),
      };
      const approval = { ...carried.approval, error };
      this.#open({ ...carried, ...request, approval });
      return true;
    }
    if (permission === "adjustment.apply") {
      this.#open({ ...carried, ...request, refusal: { permitted: false }, approval: null });
      return true;
    }
    if (code === "adjustment.approval_required") {
      const refusal = { past: refusedPastLimits(error), held: request.held() };
      this.#open({ ...carried, ...request, refusal, approval: null });
      return true;
    }
    if (code === "adjustment.exceeds_amount") {
      const refused = refusedEdit(error, carried);
      if (refused === null) {
        this.#open({ ...carried, ...request, refusal: { exceeds: true }, approval: null });
        return true;
      }
      const drafts = new Map(carried.drafts);
      drafts.set(refused.discountId, { ...drafts.get(refused.discountId)!, limit: refused.limit });
      this.#open({ ...carried, ...request, drafts, refusal: null, approval: null });
      return true;
    }
    return false;
  }

  /** The answers the request being built carries, once; undefined for none. */
  take(): ChangedDishAnswer[] | undefined {
    const answers = this.#answers;
    this.#answers = undefined;
    this.#takenApprover = this.#approver;
    this.#approver = undefined;
    if (answers === undefined) this.#carried = null;
    return answers;
  }

  /** {@link take}, with the approver the answers carry, as the fields a request spreads in. */
  taken(): ChangedDishFields {
    const answers = this.take();
    const approver = this.#takenApprover;
    return answers === undefined
      ? {}
      : {
          changedDishDiscounts: answers,
          ...(approver === undefined ? {} : { discountApprover: approver }),
        };
  }

  /** The request that carried the answers was saved. */
  done(): void {
    this.#carried = null;
  }

  /** Closes the sheet and forgets its answers, as at Back, a sign-out or leaving the bill. */
  reset(): void {
    this.#asked = null;
    this.#answers = undefined;
    this.#approver = undefined;
    this.#carried = null;
    this.#host.requestUpdate();
  }

  hostUpdate(): void {
    if (this.#asked?.current() === false || this.#carried?.current() === false) this.reset();
  }

  get view(): ChangedDishView | null {
    const asked = this.#asked;
    if (asked === null) return null;
    const locale = currentLocale();
    if (this.#view?.asked === asked && this.#view.locale === locale) return this.#view.view;
    const single = asked.discounts.length === 1;
    const items = asked.discounts.map((changed) => {
      const draft = asked.drafts.get(changed.discountId)!;
      const most = draft.limit ?? changed.amount;
      const invalid = draft.choice === "edit" && editAmount(draft.value, most) === null;
      return {
        discountId: changed.discountId,
        ...changedDishWords(changed),
        choice: draft.choice,
        value: draft.value,
        boxLimit: draft.limit !== null,
        error: invalid
          ? draft.value.trim() === ""
            ? EMPTY_REQUIRED
            : fill(t("discount_check.new_amount_invalid"), { amount: money(most) })
          : null,
      };
    });
    const view: ChangedDishView = {
      heading: checkWording(asked.request).heading(items.length),
      back: t("discount_check.back"),
      items,
      confirm: !single || items[0]!.choice === "edit",
      ready: this.#answersOf(asked) !== null,
      refusal: asked.refusal === null ? null : whyRefused(asked.refusal),
      ...(asked.approval && "failed" in asked.approval
        ? { approversFailure: { view: asked.approval.failed, retry: () => this.#askApprover() } }
        : {}),
      approve:
        asked.refusal === null || "exceeds" in asked.refusal
          ? null
          : t("discount_check.ask_approval"),
      approval:
        asked.approval === null || "failed" in asked.approval || asked.refusal === null
          ? null
          : { ...asked.approval, prompt: whyRefused(asked.refusal) },
    };
    this.#view = { asked, locale, view };
    return view;
  }

  #open(asked: Asked): void {
    this.#asked = asked;
    this.#host.requestUpdate();
  }

  #update(discountId: string, change: Partial<Draft>): Asked | null {
    const asked = this.#asked;
    const draft = asked?.drafts.get(discountId);
    if (asked === null || draft === undefined) return null;
    const drafts = new Map(asked.drafts).set(discountId, { ...draft, ...change });
    this.#open({ ...asked, drafts });
    return this.#asked;
  }

  #choose({ discountId, choice }: ChangedDishChoiceDetail): void {
    const asked = this.#update(discountId, { choice });
    if (asked !== null && asked.discounts.length === 1 && choice !== "edit") this.#confirm();
  }

  #type({ discountId, value }: ChangedDishAmountDetail): void {
    this.#update(discountId, { value });
  }

  /** Every discount's answer, or null while one has none or its new total cannot be sent. */
  #answersOf(asked: Asked): ChangedDishAnswer[] | null {
    const answers: ChangedDishAnswer[] = [];
    for (const { discountId, amount } of asked.discounts) {
      const { choice, value, limit } = asked.drafts.get(discountId)!;
      if (choice === null) return null;
      if (choice !== "edit") {
        answers.push({ discountId, choice });
        continue;
      }
      const edited = editAmount(value, limit ?? amount);
      if (edited === null) return null;
      answers.push({ discountId, choice, amount: edited });
    }
    return answers;
  }

  /** Opens the PIN step with who may approve; a failed read says so beside the refusal. */
  async #askApprover(): Promise<void> {
    const asked = this.#asked;
    const api = this.#host.api;
    if (asked === null || (asked.approval && "authorizers" in asked.approval) || api === undefined)
      return;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let authorizers: StaffMember[];
    try {
      authorizers = await api.listApprovers("adjustment.approve", { signal: limit.signal });
    } catch (error) {
      if (this.#asked === asked)
        this.#open({
          ...asked,
          approval: { failed: failedTillRead(error, "discount_check.approvers_failed") },
        });
      return;
    } finally {
      limit.done();
    }
    if (this.#asked === asked && asked.current())
      this.#open({ ...asked, approval: { authorizers, error: null } });
  }

  #closeApproval(): void {
    if (this.#asked !== null) this.#open({ ...this.#asked, approval: null });
  }

  /** Sends the same answers again with `approver`'s PIN. */
  #approve(approver: DiscountApprover): void {
    const approval = this.#asked?.approval;
    if (approval == null || "failed" in approval) return;
    this.#confirm(approver);
  }

  #confirm(approver?: DiscountApprover): void {
    const asked = this.#asked;
    const answers = asked === null ? null : this.#answersOf(asked);
    if (asked === null || answers === null || !asked.current()) return;
    this.#asked = null;
    this.#answers = answers;
    this.#approver = approver;
    this.#carried = asked;
    this.#host.requestUpdate();
    asked.resend();
  }
}
