import type { ExtraSelection, OptionSelection } from "@waitron/shared";

/**
 * One basket line the till sends to the order writer. The server prices it from the menu.
 *
 * `options` answers the dish's options lists, one entry per list, naming the list and the chosen
 * label; `extras` answers its extras lists, one entry per list, naming the PRODUCTS picked off it and
 * how many of each this dish takes. Each key is ABSENT on a line that answered nothing of that kind —
 * never `[]`. Every ACTIVE options list a dish attaches must be answered, or the line is refused
 * `options.label_required` (`validateOptionSelections`, `packages/menu/src/option-contract.ts`).
 *
 * `note` is a NON-FISCAL free-text kitchen instruction, stored on the working-order line only, never on
 * the sale. It is ABSENT for a plain line — a whitespace-only note is omitted.
 */
export interface SaleLine {
  /** Stable server line identity on a retrieved order; omitted for a newly selected line. */
  workingOrderLineId?: string;
  menuItemId?: string;
  variantId?: string;
  /** The menu version an unsaved line was priced against. The server refuses the request
   * `menu.version_changed` when it is not the live one; absent means the live one. */
  menuVersionId?: string;
  setMenuId?: string;
  quantity: string;
  extras?: ExtraSelection[];
  options?: OptionSelection[];
  note?: string;
  makeAt?: string | null;
  /** A custom item: a new line's typed name, VAT-included price and takeaway rate (null eaten
   * here), or `true` for a stored one, which may not send them again. Names no menu dish. */
  custom?: CustomLine | true;
}

export interface CustomLine {
  name: string;
  unitPriceGross: string;
  takeawayRateBp: number | null;
}

/** The takeaway rate staff chose for a stored custom line, sent with a switch to takeaway. */
export interface CustomItemRate {
  lineId: string;
  takeawayRateBp: number;
}

/** The PIN of a person holding `order.custom_item`, for a send adding a custom line for an operator
 * who does not hold it. */
export interface CustomItemApproval {
  override: { personId: string; pin: string };
}
/** What every group command sends: its submission id, and the party's revision as last read. */
export interface GroupCommand {
  submissionId: string;
  expectedPartyRevision: number;
}

export interface BillEditState {
  billId: string;
  editorId: string | null;
  editorName: string | null;
  editorVersion: number;
  draftId: string | null;
  draftRevision: number | null;
}

export type BillEditExpected = Pick<
  BillEditState,
  "billId" | "editorVersion" | "draftId" | "draftRevision"
>;

/** An answer to "Has this table paid?" for a bill copied from the old box. */
export type CopiedBillAnswer =
  { answer: "normal" } | { answer: "paid_on_old_box"; oldInvoiceNumber: string | null };

/** An answer about a fixed amount off a dish whose price a save changes, naming the discount the
 * `adjustment.amount_on_changed_dish` refusal listed; `edit`'s amount is the discount's new total. */
export type ChangedDishAnswer =
  | { discountId: string; choice: "keep" | "remove" }
  | { discountId: string; choice: "edit"; amount: string };

/** An approver's PIN that lets a request's answers remove or lower a discount the person sending
 * it may not. */
export interface DiscountApprover {
  personId: string;
  pin: string;
}

/** A request's answers to the changed-dish question and the approver they carry. */
export interface ChangedDishFields {
  changedDishDiscounts?: ChangedDishAnswer[];
  discountApprover?: DiscountApprover;
}

export type KitchenNoteScope = { workingOrderId: string } | { partyId: string };

export interface KitchenNoteSnapshot {
  scope: KitchenNoteScope;
  note: string | null;
  revision: number;
  ownerRevision: number;
}
