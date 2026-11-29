import { sentMenuDishes, type OrderingCopy, type OwnSetMenuOffers } from "../state/set-menus.js";
import { watchFirstRead, type FirstReadView } from "../state/first-read.js";
import { tableOrderLoading, tableOrderLoadingStyles } from "./table-order-loading.js";
import { TableDraftPreview, draftPreviewAuthority } from "../state/table-draft-preview.js";
import {
  setMenuOrder,
  tableSetMenuBill,
  type TableSetMenuBill,
} from "../state/table-set-menu-bill.js";
import {
  setMenuSend,
  tableSetMenuRows,
  tableSetMenuSwitch,
  tableOrderViewSwitch,
  tableSetMenuViewStyles,
} from "./table-set-menu-views.js";
import {
  focusSheetOverCovered,
  menuSheetFoot,
  menuSheetNotices,
  returnCoveredFocusToSheet,
  tableMenuSheet,
  tableMenuSheetStyles,
} from "./table-menu-sheet.js";
import type { PartyAllergyRead } from "@waitron/module";
import {
  allergyGuestId,
  allergyGuestWho,
  allergyMark,
  allergyMarkStyles,
} from "../widgets/party-allergy-mark.js";
import { allergenLabel } from "../i18n/allergen-names.js";
import { DraftStore, type RetainedDraftCandidate } from "../state/draft-sync.js";
import { groupNumberText } from "../widgets/group-name.js";
import { asServedAllergens, asServedDiet } from "../state/as-served.js";
import { nutritionIcons, nutritionIconStyles } from "../widgets/nutrition-icons.js";
import { nutritionDietLabels } from "../diet-labels.js";
import type { LineNutrition } from "../api/kitchen-api.js";
import type { DiningChoice, ZoneDining } from "../api/menu-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import "../widgets/order-kitchen-note.js";
import type { SaveKitchenNoteDetail } from "../widgets/order-kitchen-note.js";
import { serviceClosed, servicePeriod, servicePeriodStyles } from "../widgets/service-period.js";
import type { MenuState, TillApi } from "../api/client.js";
import type { MealEndUnservedDish } from "../api/floor-api.js";
import { optionAnswers } from "../widgets/option-snapshot.js";
import {
  rowActionTail,
  ContentLanguageController,
  floorChipStyles,
  formatDecimalInput,
  formMessage,
  formMessageStyles,
  Gestures,
  inNumberOrder,
  leaveCoordinatorFor,
  preventTouchContextMenu,
} from "@waitron/ui";
import { pointerElementsAt, scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import type { TillBasket } from "../widgets/basket.js";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import {
  LitElement,
  type PropertyValues,
  type TemplateResult,
  css,
  html,
  nothing,
  unsafeCSS,
} from "lit";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { customElement, property, state } from "lit/decorators.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { tableActionPanel, tableActionPanelStyles, tableActionStep } from "./table-action-panel.js";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, focusFirstInvalid, submitOnEnter } from "@waitron/ui";
import "../widgets/fired-ago.js";
import "../widgets/sent-orders.js";
import type { SentLineInfo, SentReorderDetail } from "../widgets/sent-orders.js";
import { byFiringOrder, sentPanel, type SentSlice, waitsForFire } from "../state/sent-panel.js";
import { type SentWindowCount, partlyServed, sentWindowShare } from "../state/sent-window.js";
import { sentLineNet } from "../state/sent-window.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import {
  conjunctionList,
  addDecimal,
  allowsChangeAfterSending,
  compareDecimal,
  decimal,
  formatMoney,
  multiplyDecimal,
  perDishOptionQuantity,
  subtractDecimal,
  type BillSetMenuState,
  type Decimal,
  type PlacedDish,
  type Dining,
} from "@waitron/shared";
import { diningControl, diningShown, type UnreadDiningChoice } from "../widgets/dining-choice.js";
import { clockTime, countText, currentLocale, fill, named, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import {
  type MenuFilters,
  EMPTY_MENU_FILTERS,
  memoVisibleProducts,
  shownMenu,
} from "../menu-filter.js";
import { lineProductName, productName } from "../widgets/product-name.js";
import {
  quantityText,
  servableDishes,
  serveListed,
  trimQuantity,
  unservedDishText,
} from "../widgets/dish-format.js";
import { WorkingOrderStore, type OrderLine } from "../state/working-order.js";
import { lineNutrition } from "../widgets/line-nutrition.js";
import { toWireLineExtras, toWireModifiers, toWireProductIdentity } from "../state/order-line.js";
import "../widgets/basket.js";
import { draftSelectBox, draftSelectLabel } from "../widgets/draft-row.js";
import {
  draftFamilyHeader,
  draftSplitArrow,
  foldDraftFamily,
  splitDraftLine,
} from "../widgets/draft-portions.js";
import { OpenDraftRow, draftSlotStyles } from "../widgets/draft-row-open.js";
import { areaTop, scrollAreaOf } from "../widgets/row-text.js";
import "../widgets/last-added.js";
import "../widgets/menu-browser.js";
import "../widgets/tender-pay.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "../widgets/menu-switcher.js";
import "../widgets/diet-filter.js";
import "../widgets/modifier-picker.js";
import type {
  ModifierChangeDetail,
  ModifierConfirmDetail,
  TillModifierPicker,
} from "../widgets/modifier-picker.js";
import { deriveExtraSelections, sameExtraSelections } from "../state/held-extras.js";
import { deriveOptionSelections, sameOptionSelections } from "../state/held-options.js";
import { offeredListsOf } from "../state/order-line.js";
import type { LineSelection, SelectedExtra } from "../state/working-order.js";
import {
  partyScope,
  partyTablesLabel,
  seatedRead,
  tablesLabel,
  tableChoice,
  tableTarget,
  tableTargetStyles,
  type SeatedRead,
} from "../widgets/table-targets.js";
import {
  billLabel,
  billLabelInText,
  billName,
  billNumberLabel,
  canCloseRefundedZeroBill,
  finishBlocker,
  overpaidOf,
  owing,
  paidInPart,
  printBillOffered,
  shownBills,
  stillOwed,
} from "../state/bill-state.js";
import { receiptLanguageLabel, shownReceiptLanguage } from "../widgets/receipt-language.js";
import { helpBadge } from "../widgets/help-badge.js";
import {
  billGross,
  isStarted,
  lineAdjustTarget,
  rowAdjustTarget,
  listedGross,
  tabLineGross,
} from "../state/adjust-target.js";
import { openBillTotal } from "../state/bill-total.js";
import { lineTotal, priceWasStyles } from "../widgets/price-was.js";
import { orderLayoutStyles } from "./table-order-layout.js";
import "../widgets/party-name-dialog.js";
import "../widgets/party-guests-dialog.js";
import "../widgets/table-status.js";
import type { PartyNameDetail } from "../widgets/party-name-dialog.js";
import "../widgets/bill-name-dialog.js";
import type { BillNameDetail } from "../widgets/bill-name-dialog.js";
import type { PartyGuestsDetail } from "../widgets/party-guests-dialog.js";
import type { OrderLinePatch } from "../api/orders-api.js";
import type { FloorZone, TableState, TableParty, PartyBill } from "../api/floor-api.js";
import type { DeadEndAnswer, Draft as PartyDraft, SplitSources } from "../api/drafts-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type {
  CurrentOrderGroup,
  CurrentOrderRow,
  CurrentOrders,
  GroupLine,
  OrderGroup,
  Station,
  PrintProblem,
  TabLine,
} from "../api/kitchen-api.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import type { SaleLine } from "../api/order-types.js";
import type { ConfirmPaymentDetail, RetainedTender } from "../widgets/tender-pay.js";
import { heldGroupIds } from "../state/held-groups.js";
import type { DraftGroup } from "../state/draft-groups.js";
import { memoNewOrderByProduct, newOrderItems } from "../state/new-order-count.js";
import { segmentedOptionStyles } from "../widgets/segmented-control-styles.js";
import type { Place } from "../state/draft-place.js";
import {
  draftLayout,
  fireGroups,
  panelTotal,
  sendAllGroups,
  type LayoutGroup,
  type SubmitGroup,
} from "../state/draft-layout.js";
import { billRequestOf } from "../state/table-signals.js";
import { defaultReceiptGuestCount } from "../state/receipt-guests.js";
import {
  detailsHeading,
  groupName,
  mergeMembersOf,
  seatsGuests,
  shownName as tableShownName,
} from "../state/floor-today.js";
import type { AdjustKind, AdjustTarget } from "../widgets/adjustment-dialog.js";
import type { PayLine, PayWay } from "../widgets/bill-pay-dialog.js";
import "../widgets/dead-ends-section.js";
import { payLines } from "../state/bill-payment.js";
import { billHasUnsent, billUnsentText } from "../state/bill-unsent.js";
import {
  type SentRowPortionKey,
  apartInSetMenus,
  sentPortionsApart,
  sentRowPortionKey,
  tabLinePortionKey,
} from "../state/portion-groups.js";
import { formsOneSentRow } from "../state/sent-sections.js";
import {
  pickGroups,
  pickRows,
  pickedLineIds,
  tidyPicks,
  type PickGroups,
  type PickRow,
  type Picks,
} from "../state/portion-selection.js";
import "../widgets/portion-picker.js";
import "../widgets/split-picker.js";
import type { SplitTakeOverDetail, TillSplitPicker } from "../widgets/split-picker.js";
import {
  leftWithNothingToPay,
  anywayNote,
  nothingStays,
  rowsOf,
  heldSelected,
  splitSourcesFrom,
  splitSummary,
  tidySplit,
  toSelection,
  type SplitPicks,
  type SplitSelection,
  type SplitSource,
} from "../state/split-selection.js";
import {
  guestsStepper,
  guestsStepperStyles,
  parseGuestCount,
  sameGuestCount,
  type SplitGuestsDetail,
} from "../widgets/guest-count.js";
import {
  billActionRow,
  billActions,
  billControlStyles,
  billSwitcher,
} from "./table-bill-controls.js";
import { barHolder, barSize, dockSize } from "./table-order-footer-size.js";
import { tablePartyMenu, tablePartyMenuStyles, type TablePartyAction } from "./table-party-menu.js";
import {
  beingPaidNotice,
  billMoneyNoticeStyles,
  finishOverpaidRefusal,
  overpaidNotice,
} from "./bill-money-notice.js";

/** The screen's own width, in CSS pixels, from which browsing and the order show side by side.
 * Narrower, a Menu / Order switch shows one at a time. */
export const DRAFT_SIDE_BY_SIDE_MIN_WIDTH = 720;

/** Group `lineIndexes` refer to `sent`, which may be only part of `store.lines`. */
export interface SubmitDraftDetail {
  lines: GroupLine[];
  groups: (DraftGroup & Pick<SubmitGroup, "joinGroupId" | "afterGroupId">)[];
  joinGroupId?: string;
  billId?: string;
  store: WorkingOrderStore;
  sent: readonly OrderLine[];
  draft: Draft;
}

/** One draft, from its first line until its store is empty again, through its partial submissions.
 * `laterAddition`: the party already had a group when the draft got its first line. `tally`: the
 * groups its submissions have filed so far, which the app counts. */
export interface Draft {
  readonly laterAddition: boolean;
  readonly tally: { fired: number; held: number; joined: number };
}

export interface OtherDraft {
  id: string;
  revision: number;
  ownerName: string;
  takenFromYou: boolean;
  lines: readonly OrderLine[];
}

/** `take-over-draft`: another person's draft, at the revision the screen showed, the person
 * confirmed taking over. */
export interface TakeOverDraftDetail {
  draftId: string;
  revision: number;
  /** Set when Split a table's panel asked, with that panel's prompt: the bill the draft is on. */
  billId?: string;
  prompt?: object;
}

/** A bill-less draft comes from the order screen, a bill's from Split a table's panel. */
type TakeOverAsked = Pick<OtherDraft, "id" | "revision"> & {
  ownerName: string | null;
  billId?: string;
};

/** A dish the table's offers no longer hold has no name to show, so it reads as not offered. */
function shownName(product: TillProduct): string {
  return lineProductName(product) || t("basket.not_offered");
}

function flagged(line: OrderLine): boolean {
  return (
    line.blocked !== undefined || line.unavailableOnServer === true || line.notOffered === true
  );
}

/** The table actions that name a table: Move guests, Join a table and Move this bill. */
type TableVerb = "move" | "join" | "move-bill";
type ActionVerb = TableVerb | "merge" | "move-dishes";
type DishDestination = string | null | { toTableId: string; prompt: object };

export type MoveDishesDetail = {
  lineIds: string[];
  toBillId: string | null;
  review?: () => void;
} & ({ toTableId?: never } | { toTableId: string; prompt: object });
/** The pay section's controls by what a tap on one starts: the tender's Cash and Card, the
 * bill-payment ways and Pay the rest, or the handheld's Pay. */
type PayControl = "tender" | "bill-pay" | "sheet";

interface ActionDraft {
  tableId: string | null;
  picks: Picks;
  moveTo: DishDestination | undefined;
  whole: ReadonlySet<string>;
  billPicks: ReadonlyMap<string, Picks>;
  staying: string;
  leaving: string;
}

/** Move this bill's choice: to a table, with who the picker showed seated there, or to the counter. */
export interface MoveBillDetail {
  to: { tableId: string; seated: SeatedRead } | { counter: true };
  prompt?: object;
}

export interface TableRelocationOpenDetail {
  verb: TableVerb | "move-dishes";
  table: TableState | null;
  prompt: object;
  ready: () => void;
  refused?: (message: string) => void;
}

export type SplitTableDetail = {
  tableId: string;
  selection: SplitSelection;
  guestCounts: SplitGuestsDetail;
  prompt?: object;
  /** The revision of the read that drew the rows the waiter pressed on. */
  partyRevision: number;
};

type SplitSide = "staying" | "leaving";

/** The app's answer to a refused split: what was sent, and why. The panel reopens from `selection`,
 * with the message under `field`'s stepper, or above the buttons with no `field`. */
export type SplitRefusal = {
  tableId: string;
  selection: SplitSelection;
  staying: string;
  leaving: string;
  prompt?: object;
} & (
  | { field: SplitSide; message: string }
  | { field?: undefined; message: string | TemplateResult | null }
);

/** `split-refusal-declined`: the panel did not reopen because the waiter has other work open, so
 * nothing on screen has said the refusal and the app says it on its banner. */
export interface SplitRefusalDeclinedDetail {
  refusal: SplitRefusal;
}

interface DraftMoveOpening {
  scope: string;
  groups: string;
  api: TillApi | undefined;
  epoch: number;
  selected: readonly OrderLine[];
}

function samePicks(a: Picks, b: Picks): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

function sameBillPicks(a: ReadonlyMap<string, Picks>, b: ReadonlyMap<string, Picks>): boolean {
  return (
    a.size === b.size &&
    [...a].every(([id, picks]) => {
      const other = b.get(id);
      return other !== undefined && samePicks(picks, other);
    })
  );
}

function sameActionDraft(a: ActionDraft, b: ActionDraft): boolean {
  return (
    a.tableId === b.tableId &&
    a.moveTo === b.moveTo &&
    samePicks(a.picks, b.picks) &&
    samePicks(a.whole, b.whole) &&
    sameBillPicks(a.billPicks, b.billPicks) &&
    sameGuestCount(a.staying, b.staying) &&
    sameGuestCount(a.leaving, b.leaving)
  );
}

/** What Split a table's rows are made from. */
interface SplitInputs {
  read: SplitSources;
  bills: readonly PartyBill[];
  drafts: readonly PartyDraft[];
  personId: string;
  allergy: PartyAllergyRead["snapshot"] | null;
}

function sameSplitInputs(a: SplitInputs, b: SplitInputs): boolean {
  return (
    a.read === b.read &&
    a.bills === b.bills &&
    a.drafts === b.drafts &&
    a.personId === b.personId &&
    a.allergy === b.allergy
  );
}

const NO_SPLIT_PICKS: SplitPicks = { whole: new Set(), picks: new Map() };

/** What the list of the bill's dishes and rows in Move dishes are grouped from. */
interface DishSources {
  lines: readonly TabLine[];
  balance: BillBalance | null;
  allergy: PartyAllergyRead["snapshot"] | null;
  setMenus?: BillSetMenuState;
}

function sameSources(a: DishSources, b: DishSources): boolean {
  return (
    a.lines === b.lines &&
    a.balance === b.balance &&
    a.allergy === b.allergy &&
    a.setMenus === b.setMenus
  );
}

/** The key that groups a bill's dishes as the screen lists them. Portions also differ by the
 * allergy mark the list prints of each. */
function fallbackPortionKeys({
  lines,
  allergy,
}: Pick<DishSources, "lines" | "allergy">): (dish: TabLine) => string | null {
  return (dish) =>
    tabLinePortionKey(dish, lines, allergyGuestId(allergy, { kind: "working", id: dish.id }));
}

/** `fire-group`: a held group the waiter confirmed firing. */
export interface FireGroupDetail {
  groupId: string;
}

/** `reorder-groups`: every held group of the party, in the order they are to go. */
export interface ReorderGroupsDetail {
  heldGroupIds: string[];
}

/** `move-group-line`: a whole held line into another held group, or a new one at the end. */
export interface MoveGroupLineDetail {
  expectedEdits: BillEditExpected[] | null;
  lineId: string;
  quantity: string;
  target: { groupId: string } | "new";
}

/** `split-group-line`: a held line of `quantity` units, to be made one row per unit in its group. */
export interface SplitGroupLineDetail {
  lineId: string;
  groupId: string;
  quantity: string;
}

/** `serve-lines` and `unserve-lines`: how much of each of the party's rows this press marks served,
 * or takes back. */
export interface ServeLinesDetail {
  items: { lineId: string; quantity: string }[];
}

/** A recipient becomes the sale's customer tax number; the server refuses to reopen or wholly credit a
 * sale that has one (`sale.correction_unsupported`). */
function namesCustomer(bill: PartyBill): boolean {
  return (bill.recipient ?? null) !== null;
}

/** Print the bill's answer for one bill: printed, or refused for the dishes not yet served. */
export type MealEndShown =
  | { workingOrderId: string; printed: true }
  | { workingOrderId: string; unserved: MealEndUnservedDish[] };

/** `serve-group`: every row of a fired group, marked served. */
export interface ServeGroupDetail {
  groupId: string;
}

/** `snooze-group`: the waiting group's release reminder, put off by `minutes`. */
export interface SnoozeGroupDetail {
  groupId: string;
  minutes: number;
}

/** `unsnooze-group`: the waiting group's snooze cleared, so its reminder falls due at its own time. */
export interface UnsnoozeGroupDetail {
  groupId: string;
}

export interface AdjustDetail {
  kind: AdjustKind;
  target: AdjustTarget;
  /** Pressed in the counter's basket, on the stored order it holds, rather than on the table's
   * open bill. */
  counter?: true;
}

export interface BillPayDetail {
  way: PayWay;
  lines: PayLine[];
  amount?: string;
}

/** `change-line`: one sent line's edit, from the copy of the order read at `revision`. */
export interface ChangeLineDetail {
  expectedEdit: BillEditExpected | null;
  lineNo: number;
  /** The line's staff name, for a message about the change. */
  lineName: string;
  patch: OrderLinePatch;
  revision: number;
  /** The complete edited dish for a station check after a routing refusal. */
  saleLine?: SaleLine;
}

/**
 * The tab's total ({@link openBillTotal}) and line count, fed to the embedded `tender-pay`. A tab's
 * lines are never priced from the live menu, which is why they are not loaded into a normal store.
 */
class TabPayStore extends WorkingOrderStore {
  readonly #total: Decimal;
  readonly #count: number;
  constructor(total: Decimal, count: number) {
    super();
    this.#total = total;
    this.#count = count;
  }
  override get total(): Decimal {
    return this.#total;
  }
  override get lineCount(): number {
    return this.#count;
  }
}

type ActionStep =
  "closed" | "pick" | "move-dishes" | "move-dishes-table" | "split-table" | "split-table-pick";

/** What the foot says when a refusal's own sentence would claim the rows were read again and they
 * were not. */
const splitRowsUnreadSentence = (): string => t("table.split_updated_elsewhere");

/** What a Sent window's fields start from: the product and selection, and its dishes' stored facts. */
type SentChangeSeed<Pending> = {
  pending: Pending;
  /** Each member's count, note, answers and extras rows as stored, never through the live menu. */
  stored: string;
  product: TillProduct;
  selection: LineSelection;
};

interface LinesIndex {
  lines: readonly TabLine[];
  byNo: Map<number, TabLine>;
  children: Map<number, TabLine[]>;
  /** The dishes an extra's station keeps from changing. */
  extraForbidsChange: Set<number>;
}

function findSlice(
  slices: readonly SentSlice[],
  kind: SentSlice["kind"],
  workingOrderId: string,
  lineId: string,
): SentSlice | undefined {
  return slices.find(
    (slice) =>
      slice.kind === kind &&
      slice.row.lineId === lineId &&
      slice.row.workingOrderId === workingOrderId,
  );
}

function stationAllowsChange(row: TabLine): boolean {
  return (
    row.changesAfterSending === null ||
    allowsChangeAfterSending(row.changesAfterSending, row.firedAt !== null)
  );
}

@customElement("till-table-order-screen")
export class TillTableOrderScreen extends LitElement {
  @property({ attribute: false }) allergyView: PartyAllergyRead | null = null;

  #allergy(): PartyAllergyRead | null {
    return this.allergyView?.partyId === this.party?.id ? this.allergyView : null;
  }

  #allergyHeading(): TemplateResult | typeof nothing {
    const view = this.#allergy();
    if (!view || view.snapshot.answer === null) return nothing;
    const allergic = view.snapshot.answer === "allergies";
    return html`<section
      class="allergy-heading"
      data-allergy-heading
      ?data-has-allergies=${allergic}
      aria-label=${t("allergy.title")}
    >
      <span class="allergy-summary"
        >${t(allergic ? "allergy.banner" : "allergy.none")}${
          allergic
            ? view.snapshot.guests.map(
                (guest) =>
                  html` · ${guest.who}:
                  ${Object.entries(guest.allergens)
                    .map(([code, entry]) => allergenLabel(code, entry, currentLocale()))
                    .join(", ")}${guest.note ? html` — ${guest.note}` : nothing}`,
              )
            : nothing
        }</span
      >
      <wt-button
        data-allergy-change
        variant="secondary"
        ?disabled=${this.busy || this.groupCommandBusy}
        @click=${() => {
          if (!this.busy && !this.groupCommandBusy) this.#dispatch("edit-party-allergy", {});
        }}
        >${t("allergy.change")}</wt-button
      >
    </section>`;
  }

  #draftAllergyGuest(line: OrderLine): string | undefined {
    const id = line.draftLineId;
    return id === undefined
      ? undefined
      : allergyGuestWho(this.#allergy()?.snapshot ?? null, { kind: "draft", id });
  }

  #draftAllergyMark(line: OrderLine): TemplateResult | typeof nothing {
    const id = line.draftLineId;
    return id === undefined
      ? nothing
      : allergyMark(this.#allergy()?.snapshot ?? null, {
          kind: "draft",
          id,
        });
  }

  static override styles = [
    orderLayoutStyles,
    priceWasStyles,
    billControlStyles,
    tableSetMenuViewStyles,
    tablePartyMenuStyles,
    tableActionPanelStyles,
    billMoneyNoticeStyles,
    ...tableOrderLoadingStyles,
    guestsStepperStyles,
    formMessageStyles,
    floorChipStyles,
    draftSlotStyles,
    css`
      .split-lines {
        display: flex;
        flex-direction: column;
      }
      .split-lines {
        gap: var(--wt-space-2);
      }
      .split-summary,
      .split-note {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .split-summary {
        font-weight: var(--wt-font-weight-bold);
      }
      .split-note {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .error-part {
        display: block;
      }
      .error-action {
        display: block;
        margin-top: var(--wt-space-2);
      }
      .split-counts {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
      }
      .allergy-heading {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        min-width: 0;
      }
      .allergy-summary {
        flex: 1;
        overflow-wrap: anywhere;
        color: var(--wt-color-text-muted);
      }
      [data-has-allergies] .allergy-summary {
        color: var(--wt-color-danger);
      }
      .modifier-answer,
      .line-note {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
    `,
    baseStyles,
    nutritionIconStyles,
    allergyMarkStyles,
    servicePeriodStyles,
    tableMenuSheetStyles,
    tableTargetStyles,
    css`
      /* Isolated so nothing raised inside the screen, the draft bar included, paints over an overlay
         the shell lays over it. */
      :host {
        display: block;
        isolation: isolate;
      }

      .width-probe {
        height: 0;
      }

      .screen-head {
        display: contents;
      }

      .screen {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
        min-height: 100%;
        padding: var(--wt-space-4);
      }

      @media ${unsafeCSS(PHONE_WIDTH)} {
        .screen {
          padding-inline: 0;
        }
      }

      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
      }

      .title {
        margin: 0;
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
      }

      .head-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .head-bill-controls {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        max-width: 100%;
      }
      .head-bill-controls .bill-switcher {
        min-width: 0;
      }

      /* Words first, so the problem never rests on the warning colour. */
      .bill-gone {
        margin: 0;
        padding: var(--wt-space-2) var(--wt-space-3);
      }
      .print-problem {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
        padding: var(--wt-space-2) var(--wt-space-3);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-tab-warning-tint);
        color: var(--wt-color-text);
      }

      .print-problem-text {
        flex: 1 1 0;
        min-inline-size: 0;
        margin: 0;
        overflow-wrap: anywhere;
      }

      .print-problem wt-button {
        flex: none;
      }

      .print-problem-title,
      .print-problem-line {
        display: block;
      }

      .print-problem-title {
        font-weight: var(--wt-font-weight-bold);
      }

      .layout {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--wt-space-4);
      }

      /* Three buttons do not fit on one line of the dialog at phone width, so they wrap rather than
         squeeze their labels onto two lines each. */
      .cancel-actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--wt-space-2);
      }

      .line-total {
        font-variant-numeric: tabular-nums;
      }

      .pay-unsent {
        margin: var(--wt-space-2) 0 0;
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-danger);
        border-radius: var(--wt-radius-md);
      }

      .bill-choices {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        margin-top: var(--wt-space-2);
      }

      .bill-invoice {
        margin: var(--wt-space-1) 0 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .empty {
        margin: 0;
        color: var(--wt-color-text-muted);
      }

      .total-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--wt-space-3);
        padding-top: var(--wt-space-2);
        border-top: 1px solid var(--wt-color-border);
      }

      .total-row .label {
        color: var(--wt-color-text-muted);
        font-weight: var(--wt-font-weight-bold);
      }

      .total-row .amount {
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }

      .sent-fallback {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-3);
        margin-bottom: var(--wt-space-3);
      }

      .sent-fallback ul {
        list-style: none;
        padding: 0;
        margin: 0;
      }

      .sent-fallback li ul {
        padding-inline-start: var(--wt-space-3);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .sent-fallback-row {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: var(--wt-space-3);
        padding-block: var(--wt-space-2);
      }

      .sent-fallback-name {
        min-width: 0;
        overflow-wrap: anywhere;
      }

      .sent-fallback-price {
        flex: 0 0 auto;
        font-variant-numeric: tabular-nums;
      }

      .finish-refusal {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin: var(--wt-space-2) 0 0;
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-danger);
        border-radius: var(--wt-radius-md);
      }

      .meal-end-unserved ul {
        margin: 0;
        padding-inline-start: var(--wt-space-4);
      }

      .bill-printed {
        margin: var(--wt-space-2) 0 0;
      }

      .finish-refusal-actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--wt-space-2);
      }

      .action-options {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }

      .split-stepper {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: var(--wt-space-2);
      }

      .split-count {
        min-width: 3ch;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }

      .draft-sections {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
        padding-top: var(--wt-space-3);
        border-top: 1px solid var(--wt-color-border);
      }

      .draft-section {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }

      .draft-group {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }

      .draft-group-name {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin: 0;
        font-size: var(--wt-font-size-md);
      }

      .draft-row-select,
      [data-draft-drag-heading] {
        touch-action: none;
        user-select: none;
      }

      [data-draft-dragging] {
        outline: 2px solid var(--wt-color-primary);
        outline-offset: 2px;
      }

      .draft-drop-gap {
        min-height: var(--wt-space-3);
      }

      [data-draft-drag-active] .draft-drop-gap {
        border-block-end: 2px dashed var(--wt-color-primary);
      }

      .draft-group-select {
        flex: 1;
        min-width: 0;
        text-align: start;
        min-height: var(--wt-tap-min);
        overflow-wrap: anywhere;
      }

      .draft-section-name {
        margin: 0;
        padding: var(--wt-space-2);
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
      }

      [data-move-price-preview] p {
        margin: 0 0 var(--wt-space-2);
      }

      .draft-family-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        width: 100%;
        min-height: var(--wt-tap-min);
        text-align: start;
        overflow-wrap: anywhere;
      }

      .draft-bar {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        flex: 0 1 auto;
        min-width: 0;
        position: sticky;
        bottom: 0;
        z-index: 1;
        padding-block: var(--wt-space-2);
        border-block-start: 1px solid var(--wt-color-border);
        background: var(--wt-color-bg);
      }

      /* Out to the divider, like the sent part above it, so the column keeps one left edge. */
      .side-by-side .draft-bar {
        margin-inline-start: calc(-1 * var(--wt-space-4));
        padding-inline-start: var(--wt-space-4);
        background: var(--wt-color-surface);
      }

      .draft-actions,
      .draft-edits,
      .destination {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }

      span.help-anchor,
      .draft-actions.help-anchor {
        position: relative;
        width: fit-content;
      }

      .group-sent {
        margin-inline-end: auto;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      /* No boxes of their own, so the draft bar's sticky limit is the whole order pane: a bar inside
         a box that starts below the window cannot rise into it. The pane's gap spaces their parts. */
      [data-round-controls],
      .round-bar {
        display: contents;
      }

      .draft-routing-warning {
        display: flex;
        align-items: baseline;
        gap: var(--wt-space-2);
      }
      .draft-routing-warning > span {
        color: var(--wt-color-warning);
      }
      .draft-routing-warning till-dead-ends-section {
        flex: 1;
        min-width: 0;
      }
      .draft-line-tools {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: var(--wt-space-2);
        padding-bottom: var(--wt-space-2);
        min-width: 0;
        max-width: 100%;
      }

      [data-flag-warning] {
        color: var(--wt-color-warning);
      }

      .flag-choice {
        display: flex;
        gap: var(--wt-space-2);
      }

      .flag-kept {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .draft-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
      }

      .draft-title {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      .other-draft {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--wt-space-2);
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }

      .other-draft-title {
        margin: 0;
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }

      .other-draft-lines {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin: 0;
        padding: 0;
        list-style: none;
        overflow-wrap: anywhere;
      }

      .other-draft-name {
        font-weight: var(--wt-font-weight-bold);
      }

      .view-switch {
        display: flex;
        gap: var(--wt-space-2);
      }

      .view-switch .option {
        flex: 1 1 0;
      }

      /* A draft being sent takes no edit until the answer comes back; the status line says why.
         The order's wrapper draws no box, so its parts are faded one by one, and the bar's contents
         rather than the bar so the lines it covers do not show through it. */
      [data-round-controls][inert] .round-bar > :not(.draft-bar),
      [data-round-controls][inert] .draft-bar > * {
        opacity: var(--wt-opacity-disabled);
      }

      .round-sending {
        margin: 0;
        padding-top: var(--wt-space-3);
        color: var(--wt-color-text-muted);
        font-weight: var(--wt-font-weight-bold);
      }

      /* A child of the screen, not of the order pane: a sticky box cannot rise above the top of
         its parent, and on a short phone the pane starts too low for the bar and the foot to fit
         under it. */
      .order-dock {
        display: flex;
        flex-direction: column;
        position: sticky;
        bottom: 0;
        z-index: 1;
        background: var(--wt-color-bg);
      }

      .order-dock[hidden] {
        display: none;
      }

      .order-dock .draft-bar {
        position: static;
      }

      .order-dock .draft-bar[inert] > * {
        opacity: var(--wt-opacity-disabled);
      }

      .order-foot {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        padding-block: var(--wt-space-2);
        border-block-start: 1px solid var(--wt-color-border);
      }

      .order-foot > .total-row {
        border-top: none;
        padding-top: 0;
      }

      /* A line revealed at the scroll area's foot stops above the stuck bar rather than under it.
         The bar's height depends on how its buttons lay out, so the screen measures it. */
      .round-bar till-basket::part(entry) {
        scroll-margin-block-end: calc(var(--draft-bar-size, 0px) + var(--order-dock-size, 0px));
      }
      /* An opened row's box keeps a space clear above the bar. */
      .round-bar till-basket::part(opened-entry) {
        scroll-margin-block-end: calc(
          var(--draft-bar-size, 0px) + var(--order-dock-size, 0px) + var(--wt-space-2)
        );
      }

      till-sent-orders::part(opened-row) {
        scroll-margin-block-end: calc(
          var(--draft-bar-size, 0px) + var(--order-dock-size, 0px) + var(--wt-space-2)
        );
      }
      /* Less than the box's, so on a sideways phone the box's line sits lower under the top bar. */
      till-sent-orders::part(opened-serve) {
        scroll-margin-block-end: calc(
          var(--draft-bar-size, 0px) + var(--order-dock-size, 0px) + var(--wt-space-1)
        );
      }
    `,
    segmentedOptionStyles,
  ];

  /** The APP owns and reloads them. */
  @property({ attribute: false }) lines: TabLine[] = [];
  /** ALL sellable products across the zone's menus: a tab may span several menus, and every line must
   * still render its name whatever menu is shown. */
  @property({ attribute: false }) products: TillProduct[] = [];
  @property({ attribute: false }) menus: TillZoneMenu[] = [];
  @property({ attribute: false }) service: MenuState["service"] | null = {
    open: true,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    closedZoneName: null,
    keepOpen: null,
  };
  @property({ attribute: false }) api?: TillApi;
  @property() zoneId = "";
  @property({ type: Boolean }) orderingAllowed = true;
  /** Send, Fire, moving and changing New order lines; unset, they follow `orderingAllowed`. */
  @property({ attribute: false }) draftActionsAllowed?: boolean;
  @property({ attribute: false }) productSelectable?: (product: TillProduct) => boolean;
  @property() departmentName = "";
  @property({ attribute: false })
  receiptEquipment?: import("../api/device-session-api.js").RoleEquipment["resolved"];
  @property() zoneName = "";
  /** Owned by the app; a switcher pick bubbles up as `menu-selected`. */
  @property() selectedMenuId = "";
  @property({ type: Boolean }) menuSelectionRequired = false;
  /** The venue's ACTIVE kitchen courses, in `displayOrder`. */
  @property({ attribute: false }) courses: TillCourse[] = [];
  @property({ attribute: false }) stations: Station[] = [];
  /** The party's order groups, read with {@link lines}. */
  @property({ attribute: false }) groups: OrderGroup[] = [];
  @property({ attribute: false }) currentOrders: CurrentOrders | null = null;
  @property({ type: Boolean }) currentOrdersUnread = false;
  /** The party's kitchen tickets that have not printed; they never hold up ordering. */
  @property({ attribute: false }) printProblems: PrintProblem[] = [];
  /** The bills whose kitchen tickets were sent to print again since the table was opened: their
   * problems say so and offer no second Reprint. */
  @property({ attribute: false }) reprintSent: string[] = [];
  /** Injectable clock for a fired group's age; unset reads the ticking clock. */
  @property({ attribute: false }) now?: number;
  @property({ type: Number }) serviceVisit = 0;
  @property() orderId?: string;
  @property() kitchenNote: string | null = null;
  @property({ type: Number }) kitchenNoteRevision = 0;
  /** The visible half of the app's single-flight fiscal guard. */
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) sendingTender: "cash" | "card" | "pay" | null = null;
  @property({ type: Boolean }) loading = false;
  @property({ attribute: false }) openingTable?: TableState;
  @property({ attribute: false }) menuFirstRead?: FirstReadView;
  @property({ attribute: false }) retryMenuRead?: () => void;
  @property({ type: Boolean }) menuReadOnPhone = false;
  @state() private orderRead: FirstReadView = "quiet";
  /** The keypad that last said it is weighing, held only while it is still drawn. */
  @state() private weigher: Element | null = null;
  #stopOrderRead?: () => void;

  #watchOrderRead(): void {
    this.#stopOrderRead?.();
    this.orderRead = "quiet";
    this.#stopOrderRead = this.loading
      ? watchFirstRead((stage) => (this.orderRead = stage))
      : undefined;
  }
  @property({ attribute: false }) paymentConfirmation?: RetainedTender;
  /** A bill payment on the bill on screen is being sent or got no answer: a tap on a bill-payment
   * control reopens it rather than starting one. */
  @property({ type: Boolean }) billPaymentHeld = false;
  /** `false` hides the pay section. */
  @property({ type: Boolean }) canSettle = true;
  /** The signed-in person may take payment, which Print the bill needs; `false` hides it. */
  @property({ type: Boolean }) takesPayment = true;
  /** This device may print receipts; `false` hides what would need one. */
  @property({ type: Boolean }) canPrintReceipt = true;
  /** See the tender card's `takesCash`. */
  @property({ type: Boolean }) takesCash = true;
  /** Mounted inside a card host, which supplies the header. */
  @property({ type: Boolean }) embedded = false;
  /** The move and join target lists read this. Merge and Move dishes offer {@link bills}. */
  @property({ attribute: false }) tables: TableState[] = [];
  @property({ attribute: false }) activeTableId?: string;
  /** The floor's zones, whose service mode decides whether a free table there may take guests. */
  @property({ attribute: false }) zones: FloorZone[] = [];
  /** The area Move this bill's counter destination puts the bill in; empty when the till has none
   * or has not read it. */
  @property() counterZoneId = "";
  /** The party seated at this table, or null for a tab that belongs to none. */
  @property({ attribute: false }) party: TableParty | null = null;
  /** Every bill of {@link party}, merged parties' included. */
  @property({ attribute: false }) bills: PartyBill[] = [];
  /** The way the bill on screen sells, whatever its department now says. */
  @property({ attribute: false }) dining: Dining = "eat_in";
  /** Whether the server still lets the bill on screen switch its way; null while it is unsaved,
   * `"unread"` for a saved bill the party's bills do not list. */
  @property({ attribute: false }) diningChoice: DiningChoice | UnreadDiningChoice | null = null;
  /** How the table's zone sells; null where the region has no distinction. */
  @property({ attribute: false }) diningStart: ZoneDining | null = null;
  /** The receipt languages staff may choose for a bill; the choice shows only when there are several. */
  @property({ attribute: false }) receiptLanguages: string[] = [];
  @property({ type: Boolean }) fullInvoices = false;
  /** The payments of the bill on screen, when it holds any; a balance of another bill is ignored. */
  @property({ attribute: false }) billBalance: BillBalance | null = null;
  @property({ type: Boolean }) tipsEnabled = false;
  /** A Keep as tip of the bill on screen is unanswered. */
  @property({ type: Boolean }) overpaidBusy = false;
  /** Finish table was refused because a bill is unpaid. */
  @property({ type: Boolean }) finishRefused = false;
  @property({ attribute: false }) mealEnd: MealEndShown | null = null;
  /** This sign-in's Print the bill request has no answer yet, for any bill: it sends one at a time. */
  @property({ type: Boolean }) billPrintPending = false;
  /** This device's profile hands over orders, which marking a dish served needs. */
  @property({ type: Boolean }) canMarkServed = false;
  /** The app's answer to a name the server refused: the name sent, and why, shown beside the field. */
  @property({ attribute: false }) nameRefusal: { name: string; message: string } | null = null;
  /** The app's answer to a bill name the server refused: the bill, the name sent, and why. */
  @property({ attribute: false }) billNameRefusal: {
    billId: string;
    name: string;
    message: string;
  } | null = null;
  /** The app's answer to a guest count the server refused: the count sent, and why. */
  @property({ attribute: false }) guestsRefusal: { value: string; message: string } | null = null;
  @property({ attribute: false }) splitRefusal: SplitRefusal | null = null;
  /** The refusal whose sentence says the table was reloaded, when the panel's rows were not. */
  @property({ attribute: false }) splitRowsUnread: SplitRefusal | null = null;
  /** The party's bills for the panel: null until the read answers, "failed" when it could not. */
  @property({ attribute: false }) splitRead: SplitSources | "failed" | null = null;
  /** The last drafts read's drafts, of every bill of the party. */
  @property({ attribute: false }) partyDrafts: readonly PartyDraft[] = [];
  /** Who is signed in, which tells their own drafts from someone else's. */
  @property() personId = "";
  /** Handhelds open payment in a sheet. */
  @property({ type: Boolean }) handheld = false;
  /** The visible half of the app's guard against a second group command while one runs. */
  @property({ type: Boolean }) groupCommandBusy = false;

  @state() private sentLinePending: {
    info: SentLineInfo;
    api: TillApi | undefined;
    partyId: string | null;
    billId: string | undefined;
    visit: number;
  } | null = null;
  /** What the open Sent window's fields last reported, for the row it was opened on. */
  @state() private sentChange: {
    pending: NonNullable<TillTableOrderScreen["sentLinePending"]>;
    detail: ModifierChangeDetail;
  } | null = null;
  /** The app's answer to a Change dish the kitchen refused as started: the dish's line, and why. */
  @property({ attribute: false }) changeRefusal: { lineNo: number; message: string } | null = null;
  /** Each line's last Change dish sent, kept so a refusal of it can reopen its window as it was
   * left. By line, as changes to two dishes can be out at once and either may be refused. */
  readonly #sentChangeAttempts = new Map<
    number,
    {
      pending: NonNullable<TillTableOrderScreen["sentLinePending"]>;
      selection: ModifierConfirmDetail;
    }
  >();
  /** The refusal the reopened Sent window shows, and the change it puts back in the fields. */
  @state() private sentChangeRefused: {
    pending: NonNullable<TillTableOrderScreen["sentLinePending"]>;
    message: string;
    selection: ModifierConfirmDetail;
  } | null = null;
  /** The open Sent window whose staged change was thrown away because its dish's stored facts
   * changed, which its footer says until the fields change again. */
  @state() private sentChangeOvertaken: NonNullable<
    TillTableOrderScreen["sentLinePending"]
  > | null = null;
  /** The product and selection the open Sent window's fields started from, and its dishes' counts. */
  #sentChangeSeed?: SentChangeSeed<NonNullable<TillTableOrderScreen["sentLinePending"]>>;
  readonly #beforeSentLineClose = (reason: LeaveReason): Promise<boolean> =>
    this.renderRoot
      .querySelector<TillModifierPicker>("[data-sent-change-fields]")
      ?.requestLeave(reason) ?? Promise.resolve(true);
  /** The screen is at least {@link DRAFT_SIDE_BY_SIDE_MIN_WIDTH} wide. */
  @state() private wide = false;
  get orderPaneInset(): number {
    const pane = this.wide ? this.renderRoot.querySelector("[data-draft-pane]") : null;
    return Math.max(0, pane?.getBoundingClientRect().left ?? 0);
  }
  /** Below that width, which of browsing and the order is shown. */
  @state() private view: "menu" | "order" = "menu";
  #resizing?: ResizeObserver;
  #barSizing?: ResizeObserver;
  #sizedBar?: HTMLElement;
  #sizedBarHolder?: HTMLElement;
  #sizedBarShown = false;
  #dockSizing?: ResizeObserver;
  #sizedDock?: HTMLElement;
  #sizedDockHolder?: HTMLElement;
  #sizedDockShown = false;
  /** While Order shows, how far the menu's top sat above the top of what scrolled it. */
  #browsingAbove?: number;
  #orderBeforeWide = false;

  @property({ attribute: false }) selectedFilters: MenuFilters = EMPTY_MENU_FILTERS;

  /** The revision {@link lines} was read at. */
  @property({ attribute: false }) revision = 0;
  @property({ attribute: false }) billEdit: BillEditExpected | null = null;
  @property({ attribute: false }) routingRevision: number | null = null;
  @property({ attribute: false }) billEdits: readonly BillEditExpected[] = [];

  /** The held group whose Fire waits for confirmation. */
  @state() private fireGroupPending: OrderGroup | null = null;
  #fireAuthority?: {
    api: TillApi | undefined;
    partyId: string | null;
    billId: string | undefined;
    visit: number;
  };
  /** A grouped row's `members` are its portions by line number; `count` counts portions. */
  @state() private servePending: {
    row: CurrentOrderRow;
    undo: boolean;
    count: Decimal;
    members?: readonly CurrentOrderRow[];
    /** The portions its heading speaks for: the row's, as the dish window counts them. */
    shown: SentWindowCount;
  } | null = null;

  #serveAuthority?: {
    api: TillApi | undefined;
    partyId: string | null;
    billId: string | undefined;
    visit: number;
  };

  readonly #serveId = {};
  #serveScope?: DraftScope<Decimal>;
  #serveBaseline?: Decimal;
  #serveLeave?: LeaveCoordinator;
  #serveOpening = 0;
  readonly #beforeServeClose = async (reason: LeaveReason): Promise<boolean> => {
    const opening = this.#serveOpening;
    const outcome = await this.#serveLeave!.request({
      scopes: [this.#serveId],
      reason,
      proceed() {},
    });
    return outcome === "proceeded" && opening === this.#serveOpening;
  };

  #watchServe(): void {
    if (this.servePending === null) {
      this.#serveScope?.dispose();
      this.#serveScope = undefined;
      this.#serveBaseline = undefined;
      return;
    }
    if (this.#serveScope) return;
    this.#serveLeave = leaveCoordinatorFor(this);
    if (!this.#serveLeave) return;
    this.#serveBaseline ??= this.servePending.count;
    this.#serveScope = this.#serveLeave.register<Decimal>({
      id: this.#serveId,
      parent: this,
      current: () => this.servePending!.count,
      snapshot: (value) => value,
      equal: (a, b) => compareDecimal(a, b) === 0,
      restore: (count) => {
        if (this.servePending) this.servePending = { ...this.servePending, count };
      },
    });
    this.#serveScope.commit(this.#serveBaseline);
  }

  #closeServe(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.servePending) return;
    this.servePending = null;
    this.#watchServe();
  }

  #dismissServe(): void {
    if (!this.isConnected || !this.servePending) return;
    if (this.#serveScope) {
      void this.renderRoot
        .querySelector<WtDialog>("[data-serve-dialog]")!
        .requestClose("navigation");
    } else {
      this.servePending = null;
    }
  }

  @state() private actionStep: ActionStep = "closed";
  @state() private actionVerb: ActionVerb | null = null;
  /** The table Split a table takes away, once chosen. */
  @state() private splitTableId: string | null = null;
  #relocationPrompt: object | null = null;
  /** The party-name dialog, while open: the name it starts from and a refusal beside the field. */
  @state() private naming: { value: string; refusal: string } | null = null;
  /** The Name this bill window, while open: the bill, the name it starts from and a refusal. */
  @state() private billNaming: { billId: string; value: string; refusal: string } | null = null;
  @state() private counting: { value: string; refusal: string } | null = null;
  @state() private splitPicks: SplitPicks = NO_SPLIT_PICKS;
  @state() private splitStaying = "";
  @state() private splitLeaving = "";
  /** Split was pressed, so the panel's counts are checked from now on. */
  @state() private splitAttempted = false;
  /** A refusal naming one count, until that count changes or Split is pressed. */
  @state() private splitCountRefusal: { field: SplitSide; message: string } | null = null;
  /** A refusal naming no count, until Split is pressed. */
  @state() private splitMessage: string | TemplateResult | null = null;
  /** Its own field: a refused take-over leaves a bill held, and a held bill clears {@link splitMessage}. */
  @state() private splitTakeOverMessage: string | TemplateResult | null = null;
  /** Split was pressed with nothing left to stay, so the panel asks what to do. */
  @state() private splitAsking = false;
  #splitPrompt?: object;
  /** The rows last drawn, which a read's picks are carried over from. */
  #splitDrawn?: SplitSource[];
  /** The selected bills the app was last told of; null when it must be told whatever they are. */
  #splitObserved: string | null = "";
  /** The last read this panel saw answer: a later failed read keeps its rows. */
  #splitAnswered?: SplitSources;
  /** A refusal not yet weighed against what is open, which only a screen in the page can see. */
  #splitRefusalDue: SplitRefusal | null = null;
  /** A refusal the panel did not reopen for, until the app can be told. */
  #splitDeclined?: SplitRefusal;
  /** The count's control that held focus when the till went busy. */
  #busyFocus?: HTMLElement;
  /** Bills a read took away or changed, each stopping one press with its name as last drawn. */
  #splitGone = new Map<string, string>();
  #splitChanged = new Map<string, string>();
  /** The stop on screen: no press says it again, so a read that moves its bill re-words it. */
  #splitSaid?: { billId: string; name: string; text: string };
  /** Outlives the panel, so a bill gone from a refused selection is still named when it reopens. */
  #splitNames = new Map<string, string>();
  #splitRows?: { inputs: SplitInputs; sources: SplitSource[] };
  @state() private moveDishesPicks: Picks = new Set();
  @state() private moveDishesTo: DishDestination | undefined = undefined;
  /** The rows Move dishes last drew, which a re-read's picks are tidied from. */
  #moveDishesDrawn?: DishSources & { rows: readonly PickRow[] };
  #dishGroups?: { sources: DishSources; groups: PickGroups };
  /** {@link moveDishesTo} while it is offered, as unsaved work last counted it. */
  #moveDishesCounted: DishDestination | undefined;

  readonly #actionId = {};
  #actionScope?: DraftScope<ActionDraft>;
  #actionBaseline?: ActionDraft;
  #actionLeave?: LeaveCoordinator;
  #actionOpening = 0;

  #actionControlCurrent(event: Event): boolean {
    const control = event.currentTarget as HTMLElement;
    return (
      this.isConnected &&
      !this.busy &&
      control.isConnected &&
      control.getRootNode() === this.renderRoot
    );
  }

  #actionPayload(): ActionDraft {
    return {
      tableId: this.splitTableId,
      picks: new Set(this.moveDishesPicks),
      moveTo: this.#moveDishesChosen(),
      whole: new Set(this.splitPicks.whole),
      billPicks: new Map(this.splitPicks.picks),
      staying: this.splitStaying,
      leaving: this.splitLeaving,
    };
  }

  /** What the panel holds now is what its unsaved work is measured from. */
  #moveActionBaseline(): void {
    this.#actionBaseline = this.#actionPayload();
    this.#actionScope?.commit(this.#actionBaseline);
  }

  /** An untouched staying side follows the stored count; a typed one stays, measured against it. */
  #followStoredGuests(): void {
    if (this.actionStep !== "split-table-pick") return;
    const stored = this.#savedGuestCount();
    const baseline = this.#actionBaseline!;
    if (sameGuestCount(stored, baseline.staying)) return;
    if (sameGuestCount(this.splitStaying, baseline.staying)) this.splitStaying = stored;
    this.#actionBaseline = { ...baseline, staying: stored };
    this.#actionScope?.commit(this.#actionBaseline);
  }

  get dishActionOpen(): boolean {
    return (
      this.actionVerb === "move-dishes" ||
      this.actionStep === "split-table" ||
      this.actionStep === "split-table-pick"
    );
  }

  #watchActions(): void {
    if (!this.dishActionOpen) {
      this.#retireActions();
      return;
    }
    if (this.#actionScope) return;
    this.#actionLeave = leaveCoordinatorFor(this);
    if (!this.#actionLeave) return;
    this.#actionBaseline ??= this.#actionPayload();
    this.#actionScope = this.#actionLeave.register<ActionDraft>({
      id: this.#actionId,
      parent: this,
      current: () => this.#actionPayload(),
      snapshot: (value) => ({
        ...value,
        picks: new Set(value.picks),
        whole: new Set(value.whole),
        billPicks: new Map(value.billPicks),
      }),
      equal: sameActionDraft,
      restore: (value) => {
        this.splitTableId = value.tableId;
        this.moveDishesPicks = new Set(value.picks);
        this.moveDishesTo = value.moveTo;
        this.splitPicks = { whole: new Set(value.whole), picks: new Map(value.billPicks) };
        this.splitStaying = value.staying;
        this.splitLeaving = value.leaving;
      },
    });
    this.#actionScope.commit(this.#actionBaseline);
  }

  #retireActions(): void {
    this.#actionOpening++;
    this.#actionScope?.dispose();
    this.#actionScope = undefined;
    this.#actionBaseline = undefined;
    this.#actionLeave = undefined;
  }

  @property({ attribute: false }) draftStore?: WorkingOrderStore | null;

  readonly #ownDraft = new WorkingOrderStore();

  @property({ attribute: false }) otherDrafts: readonly OtherDraft[] = [];
  @property({ attribute: false }) retainedDraft: RetainedDraftCandidate | null = null;
  /** Says that the bill on screen left the party's bills and which one shows instead (D11). */
  @property({ attribute: false }) billGone: string | null = null;
  /** This till's + New bill for the party is out. */
  @property({ type: Boolean }) newBillBusy = false;
  @property({ type: Boolean }) candidateReviewAllowed = false;
  @property({ type: Boolean }) candidateReviewBusy = false;
  /** Moved on by the app each time it refuses a bill's name because someone else's unsent dishes
   * hold the bill (`draft.taken_over`): on a narrow screen Order is shown, and the Take over button is
   * scrolled into view. */
  @property({ attribute: false }) revealOtherDrafts = 0;
  /** Moved on by the app each time a take-over it was asked for has answered, or failed. */
  @property({ attribute: false }) takeOversAnswered = 0;
  /** The draft whose take-over has just answered, until its dialog has closed. */
  #takeOverAnswered?: TakeOverAsked;
  /** The draft whose take-over is being asked about. */
  @state() private takeOverPending: TakeOverAsked | null = null;
  /** {@link takeOversAnswered} when a take-over was sent; unset while none is out. */
  @state() private takeOverSent: number | null = null;
  /** Why the app refused a take-over the panel asked for, read when {@link takeOversAnswered} moves. */
  @property({ attribute: false }) splitTakeOverRefusal: string | TemplateResult | null = null;
  /** The bill a quiet Pay was tapped on, while it still has unsent dishes. */
  @state() private payUnsentFor: { billId: string | undefined } | null = null;

  @property({ attribute: false }) setMenuCopies: readonly OrderingCopy[] = [];
  @property({ attribute: false }) ownSetMenuOffer?: OwnSetMenuOffers;
  get #setMenus(): BillSetMenuState | undefined {
    return this.bills.find((bill) => bill.workingOrderId === this.orderId)?.setMenus;
  }

  #canSelect(product: TillProduct, setMenuId?: string): boolean {
    if (!this.orderingAllowed) return false;
    if (setMenuId !== undefined) {
      const row = this.setMenuCopies.find(
        ({ copy, versionId }) => copy.menuId === setMenuId && versionId === product.menuVersionId,
      );
      const offer = row?.copy.offers.find(({ id }) => id === product.menuItemId);
      return (
        offer?.available === true &&
        (product.variantId === undefined ||
          offer.variants.some(({ id, available }) => id === product.variantId && available))
      );
    }
    return (
      this.productSelectable?.(product) !== false &&
      this.menus.some((menu) => menu.id === product.menuId && menu.orderable)
    );
  }

  @state() private setMenuBillView = false;
  #setMenuDisplay?: TableSetMenuBill;
  #savedSetMenuBill?: { bill: PartyBill; lines: readonly TabLine[] };
  readonly #draftPreview = new TableDraftPreview(() => this.requestUpdate());

  get #menuCourseNames() {
    return Object.fromEntries(this.courses.map(({ id, name }) => [id, name]));
  }

  #updateSetMenuDisplay() {
    const bill = this.#shownBill;
    const draft = this.#billDraftLines(this.#draftStore);
    const kinds = setMenuOrder(this.menus);
    const possible =
      kinds.length > 0 ||
      this.setMenuCopies.length > 0 ||
      (bill?.setMenus?.copies.length ?? 0) > 0 ||
      draft.some(({ setMenuId }) => setMenuId !== undefined);
    this.#draftPreview.follow(
      possible && !this.loading
        ? draftPreviewAuthority({
            api: this.api,
            bill,
            linesRevision: this.revision,
            visit: this.serviceVisit,
            draftCount: draft.length,
            edit: this.billEdit,
            routingRevision: this.routingRevision,
            others: this.otherDrafts,
          })
        : undefined,
    );
    if (bill === undefined || this.loading) this.#savedSetMenuBill = undefined;
    else if (bill.revision === this.revision) this.#savedSetMenuBill = { bill, lines: this.lines };
    const saved = this.#savedSetMenuBill;
    const quote = this.#draftPreview.quote;
    this.#setMenuDisplay =
      saved !== undefined && (saved.bill.setMenus !== undefined || quote !== undefined)
        ? tableSetMenuBill(saved.bill, saved.lines, draft, quote, kinds, (line) =>
            this.#nameForLine(line),
          )
        : undefined;
  }

  get #showingSetMenuBill(): boolean {
    return this.setMenuBillView && !!this.#setMenuDisplay?.menus.length;
  }

  #setMenuViewSwitch() {
    return this.#setMenuDisplay?.menus.length
      ? tableSetMenuSwitch(this.setMenuBillView, (bill) => {
          this.setMenuBillView = bill;
        })
      : nothing;
  }

  #setMenuRows(store: WorkingOrderStore | null) {
    return tableSetMenuRows(
      this.#setMenuDisplay,
      this.#showingSetMenuBill,
      this.#menuCourseNames,
      this.#adjustable() ? this.#compMenu : undefined,
      !this.orderingAllowed ||
        this.#shownBill?.revision !== this.revision ||
        !!store?.editsLocked ||
        !!store?.sending ||
        this.busy ||
        this.groupCommandBusy,
    );
  }

  #compMenu = (lineId: string, name: string) => {
    const line = this.lines.find(({ id }) => id === lineId);
    if (line !== undefined && this.#shownBill?.revision === this.revision && this.#adjustable())
      this.#adjust("comp", lineAdjustTarget(line, this.lines, name));
  };

  get #draftStore(): WorkingOrderStore | null {
    const store = this.draftStore === undefined ? this.#ownDraft : this.draftStore;
    if (store !== null)
      store.canSelectProduct = (product, setMenuId) => this.#canSelect(product, setMenuId);
    return store;
  }

  /** The draft this screen re-renders on. */
  #watchedDraft?: { store: WorkingOrderStore | null; stop: () => void };

  #watchDraft(): void {
    const store = this.#draftStore;
    if (this.#watchedDraft !== undefined && this.#watchedDraft.store === store) return;
    this.#watchedDraft?.stop();
    this.#draftEpoch++;
    this.#endDraftDrag();
    this.#cancelAutomaticRouting();
    this.#routingChecked = undefined;
    this.#selected = new WeakSet();
    this.#kept.clear();
    this.#routingRows = new WeakMap();
    this.draftMoveStore = null;
    this.#draftMoveOpening = undefined;
    if (store === null) {
      this.#watchedDraft = { store, stop: () => {} };
      return;
    }
    this.#noteDraftStart(store);
    this.#watchedDraft = {
      store,
      stop: store.subscribe(() => {
        this.#draftEpoch++;
        this.#endDraftDrag();
        this.#cancelAutomaticRouting();
        if (store.sending) {
          this.draftMoveStore = null;
          this.#draftMoveOpening = undefined;
        }
        if (store.editsLocked) {
          this.draftMoveStore = null;
          this.#draftMoveOpening = undefined;
          this.#selected = new WeakSet();
        }
        this.#noteDraftStart(store);
        this.requestUpdate();
      }),
    };
  }

  readonly #drafts = new WeakMap<WorkingOrderStore, Draft>();

  #draftOf(store: WorkingOrderStore): Draft {
    let draft = this.#drafts.get(store);
    if (draft === undefined) {
      draft = { laterAddition: this.groups.length > 0, tally: { fired: 0, held: 0, joined: 0 } };
      this.#drafts.set(store, draft);
    }
    return draft;
  }

  #noteDraftStart(store: WorkingOrderStore): void {
    if (store.lineCount === 0) {
      this.#drafts.delete(store);
    } else {
      this.#draftOf(store);
    }
  }

  #stopCoveredReturns?: () => void;
  /** The order's pay keypad also says it is not weighing, which must not end the menu's entry. */
  #onWeighing = (event: Event) => {
    const sender = event.composedPath()[0] as Element;
    if ((event as CustomEvent<{ weighing: boolean }>).detail.weighing) this.weigher = sender;
    else if (sender === this.weigher) this.weigher = null;
  };

  /** A keypad removed mid-entry, with the menu or inside it, sends no end of weighing. The menu's
   * own removal of it comes in the menu's update, after this screen's. */
  async #dropRemovedWeigher(): Promise<void> {
    const weigher = this.weigher;
    if (weigher === null) return;
    await this.renderRoot.querySelector("till-menu-browser")?.updateComplete;
    if (this.weigher === weigher && this.isConnected && !weigher.isConnected) this.weigher = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#stopCoveredReturns = returnCoveredFocusToSheet(this.renderRoot as ShadowRoot);
    this.addEventListener("weighing-change", this.#onWeighing);
    this.addEventListener("pointerdown", this.#pressDraft, true);
    this.addEventListener("click", this.#draftClick, true);
    this.addEventListener("keydown", this.#draftKey, true);
    this.#draftGestures = new Gestures(this, {
      holdStart: () => {
        if (this.#draftPressCurrent()) {
          this.#suppressDraftClick = true;
          this.draftDragging = true;
        }
      },
      holdDrop: ({ x, y }) => this.#dropDraft(x, y),
      longPress: () => this.#openHeldDraftLine(),
      pan: ({ dy }) => this.#panDraft(dy),
      cancel: () => this.#endDraftDrag(),
    });
    this.requestUpdate();
    this.#watchDraft();
    this.#measure(this.getBoundingClientRect().width);
    if (this.hasUpdated) {
      this.#observeWidth();
      this.#watchOrderRead();
    }
  }

  override firstUpdated(): void {
    this.#observeWidth();
  }

  /** Watches a line of no height across the screen, not the screen itself: re-rendering for a new
   * width changes the screen's height, which a watch on the screen would report again in the same
   * frame. */
  #observeWidth(): void {
    this.#resizing = new ResizeObserver((entries) => {
      this.#measure(entries.at(-1)!.contentRect.width);
    });
    this.#resizing.observe(this.renderRoot.querySelector(".width-probe")!);
  }

  override disconnectedCallback(): void {
    this.#draftPreview.follow();
    this.#stopOrderRead?.();
    this.#stopOrderRead = undefined;
    this.#stopCoveredReturns?.();
    this.removeEventListener("weighing-change", this.#onWeighing);
    this.removeEventListener("pointerdown", this.#pressDraft, true);
    this.removeEventListener("click", this.#draftClick, true);
    this.removeEventListener("keydown", this.#draftKey, true);
    this.#draftGestures?.disconnect();
    this.#draftGestures = undefined;
    this.#endDraftDrag();
    this.draftMoveStore = null;
    this.#draftMoveOpening = undefined;
    super.disconnectedCallback();
    this.#serveScope?.dispose();
    this.#serveScope = undefined;
    this.#serveLeave = undefined;
    this.#actionOpening++;
    this.#actionScope?.dispose();
    this.#actionScope = undefined;
    this.#actionLeave = undefined;
    this.#cancelAutomaticRouting();
    this.#routingChecked = undefined;
    this.#watchedDraft?.stop();
    this.#watchedDraft = undefined;
    this.#resizing?.disconnect();
    this.#resizing = undefined;
    this.#barSizing?.disconnect();
    this.#barSizing = undefined;
    this.#sizedBar = undefined;
    this.#dockSizing?.disconnect();
    this.#dockSizing = undefined;
    this.#sizedDock = undefined;
  }

  #measure(width: number): void {
    const wide = width >= DRAFT_SIDE_BY_SIDE_MIN_WIDTH;
    const crossed = wide !== this.wide;
    const above = crossed ? this.#menuAbove(this.#sheetBody() ?? scrollAreaOf(this)) : undefined;
    const carried =
      crossed && this.view === "menu" ? { above, from: scrollAreaOf(this) } : undefined;
    this.wide = wide;
    const reopen = !this.wide && this.#orderBeforeWide;
    this.#orderBeforeWide = this.wide && (this.#orderBeforeWide || this.view === "order");
    void (this.wide ? this.#showMenu() : reopen && this.#showOrder(above));
    void this.updateComplete.then(() => {
      if (carried !== undefined && this.view === "menu") this.#carryBrowsingScroll(carried);
      this.#placeOrderPanels();
      this.#dispatch("order-pane-resized", {});
      void this.#revealOpenRowAgain();
    });
  }

  /** Brings an open row back above the bar after the screen's width changes. The bar and its dock
   * were measured when drawn, before the bar's buttons were; their watchers report a layout later. */
  async #revealOpenRowAgain(): Promise<void> {
    const bar = this.#sizedBar;
    await Promise.all(
      [...(bar?.querySelectorAll("*") ?? [])].flatMap((node) =>
        node instanceof LitElement ? [node.updateComplete] : [],
      ),
    );
    if (bar?.isConnected) barSize(bar, bar.getBoundingClientRect().height);
    const dock = this.#sizedDock;
    if (dock?.isConnected) dockSize(dock, dock.getBoundingClientRect().height);
    await this.#openRow.reveal();
    await this.renderRoot.querySelector("till-sent-orders")?.revealOpen();
  }
  /** The draft lines the waiter checked, by the line's object identity, which a store keeps until the
   * line leaves it. */
  #selected = new WeakSet<OrderLine>();
  #draftGestures?: Gestures;
  readonly #openRow = new OpenDraftRow(
    this,
    () => this.groupCommandBusy,
    () => this.#draftStore,
    () => scrollAreaOf(this),
  );
  #draftEpoch = 0;
  @state() private draftDragging = false;
  #suppressDraftClick = false;
  #draftPress?: {
    store: WorkingOrderStore;
    lines: readonly OrderLine[];
    chosen: readonly OrderLine[];
    generation: number;
    control: HTMLElement;
    group: LayoutGroup | undefined;
    api: TillApi | undefined;
    scope: string;
    groups: string;
  };

  #draftArrangementScope(): string {
    const edit = this.billEdit;
    return JSON.stringify([
      this.orderId,
      this.party?.id,
      this.serviceVisit,
      edit === null ? null : [edit.billId, edit.editorVersion, edit.draftId, edit.draftRevision],
    ]);
  }

  #draftDragGroups(): string {
    return JSON.stringify([
      this.currentOrders?.revision,
      this.groups.map(({ id, state, position }) => [id, state, position]),
    ]);
  }

  readonly #pressDraft = (event: PointerEvent): void => {
    this.#endDraftDrag();
    this.#suppressDraftClick = false;
    if (event.button !== 0) return;
    const store = this.#draftStore;
    if (store === null) return;
    const path = event.composedPath();
    if (path.some((node) => node instanceof HTMLElement && node.localName === "wt-row-actions"))
      return;
    const control = path.find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        (node.hasAttribute("data-draft-select") ||
          node.hasAttribute("data-draft-row") ||
          node.hasAttribute("data-draft-drag-heading")),
    );
    if (control === undefined) return;
    const group = this.#draftLayout(store).find(
      (group) => group.key === control.dataset.draftDragHeading,
    );
    const line = store.lines[Number(control.dataset.draftSelect ?? control.dataset.draftRow)];
    const chosen =
      group === undefined
        ? line === undefined
          ? []
          : this.#selected.has(line)
            ? store.lines.filter((candidate) => this.#selected.has(candidate))
            : [line]
        : group.sections.flatMap(({ indexes }) => indexes.map((index) => store.lines[index]!));
    if (chosen.length === 0) return;
    this.#draftPress = {
      store,
      lines: [...store.lines],
      chosen,
      generation: store.loadGeneration,
      control,
      group,
      api: this.api,
      scope: this.#draftArrangementScope(),
      groups: this.#draftDragGroups(),
    };
  };

  #canDragDraft(store: WorkingOrderStore): boolean {
    return (
      this.isConnected &&
      store === this.#draftStore &&
      !store.editsLocked &&
      !store.sending &&
      !this.busy &&
      !this.groupCommandBusy &&
      !this.currentOrdersUnread &&
      (this.draftActionsAllowed ?? this.orderingAllowed)
    );
  }

  #draftPressCurrent(): boolean {
    const press = this.#draftPress;
    return (
      press !== undefined &&
      this.#canDragDraft(press.store) &&
      press.api === this.api &&
      press.scope === this.#draftArrangementScope() &&
      press.groups === this.#draftDragGroups() &&
      press.generation === press.store.loadGeneration &&
      press.lines.length === press.store.lines.length &&
      press.lines.every((line, index) => line === press.store.lines[index])
    );
  }

  readonly #draftClick = (event: MouseEvent): void => {
    if (!this.#suppressDraftClick) return;
    if (
      event
        .composedPath()
        .some(
          (node) =>
            node instanceof HTMLElement &&
            (node.hasAttribute("data-draft-select") ||
              node.hasAttribute("data-draft-row") ||
              node.hasAttribute("data-draft-group-select")),
        )
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  readonly #draftKey = (event: KeyboardEvent): void => {
    this.#suppressDraftClick = false;
    if (event.key === "Escape") this.#endDraftDrag();
  };

  #endDraftDrag(): void {
    this.#draftPress = undefined;
    this.draftDragging = false;
  }

  #panDraft(dy: number): void {
    const press = this.#draftPress;
    if (press === undefined) return;
    this.#suppressDraftClick = true;
    for (const target of [...scrollAncestors(press.control).slice(1), document.scrollingElement]) {
      if (!(target instanceof HTMLElement)) continue;
      if (
        target !== document.scrollingElement &&
        !/auto|scroll/.test(getComputedStyle(target).overflowY)
      )
        continue;
      const before = target.scrollTop;
      target.scrollTop -= dy;
      if (target.scrollTop !== before) break;
    }
  }

  #openHeldDraftLine(): void {
    const press = this.#draftPress;
    if (press !== undefined && press.group === undefined && this.#draftPressCurrent()) {
      const index = Number(press.control.dataset.draftSelect ?? press.control.dataset.draftRow);
      [...this.renderRoot.querySelectorAll<TillBasket>("till-basket")]
        .find((basket) => basket.lineIndexes?.includes(index))
        ?.openLineDetails(press.store.lines[index]!);
      this.#openRow.close();
      this.#suppressDraftClick = true;
    }
    this.#endDraftDrag();
  }

  #dropDraft(x: number, y: number): void {
    const press = this.#draftPress;
    if (press === undefined || !this.draftDragging || !this.#draftPressCurrent()) {
      this.#endDraftDrag();
      return;
    }
    const path = pointerElementsAt(x, y);
    if (!path.includes(this)) {
      this.#endDraftDrag();
      return;
    }
    const gap = path.find((node) => node.hasAttribute("data-draft-gap")) as HTMLElement | undefined;
    const target = path.find((node) => node.hasAttribute("data-draft-group")) as
      HTMLElement | undefined;
    const held = path.find((node) => node.hasAttribute("data-held-group")) as
      HTMLElement | undefined;
    const layout = this.#draftLayout(press.store);
    const group = layout.find((group) => group.key === target?.dataset.draftGroup);
    const indexes = press.chosen.map((line) => press.store.lines.indexOf(line));
    if (press.group !== undefined) {
      const slots = layout.filter((group) => group.kind === "new");
      const from = slots.findIndex((group) => group.key === press.group!.key);
      let to = slots.findIndex((entry) => entry.key === group?.key);
      if (to >= 0 && target !== undefined) {
        const rect = target.querySelector("h3")!.getBoundingClientRect();
        if (y >= rect.y + rect.height / 2) to++;
      } else if (gap !== undefined) {
        to =
          gap.dataset.draftGap === "end"
            ? slots.length
            : slots.findIndex((entry) => entry.key === gap.dataset.draftGap);
      }
      if (to >= 0 && from >= 0) {
        to -= from < to ? 1 : 0;
        if (slots[to] !== undefined) press.store.moveSlot(press.group.slot!, slots[to]!.slot!);
      }
    } else if (gap !== undefined) {
      const next =
        gap.dataset.draftGap === "end"
          ? layout.length
          : layout.findIndex((group) => group.key === gap.dataset.draftGap);
      const previous = layout[next - 1];
      const first = layout[next];
      const sourcePlace =
        previous === undefined
          ? undefined
          : press.store.lines[previous.sections[0]!.indexes[0]!]!.place;
      const afterGroupId =
        previous?.kind === "join"
          ? previous.groupId!
          : sourcePlace?.kind === "new"
            ? sourcePlace.afterGroupId
            : undefined;
      const slot =
        previous?.kind === "new"
          ? previous.slot! + 1
          : previous?.kind === "join"
            ? Math.max(0, ...layout.map((group) => group.slot ?? 0)) + 1
            : first?.kind === "new"
              ? first.slot!
              : 1;
      if (next >= 0)
        press.store.setLinePlaces(
          indexes,
          {
            kind: "new",
            slot,
            ...(afterGroupId === undefined ? {} : { afterGroupId }),
          },
          { from: slot },
        );
    } else if (group !== undefined && !group.invalidTarget) {
      const place = press.store.lines[group.sections[0]!.indexes[0]!]!.place ?? { kind: "fire" };
      press.store.setLinePlaces(indexes, place);
    } else if (
      held !== undefined &&
      this.groups.some((group) => group.id === held.dataset.heldGroup && group.state === "held")
    ) {
      press.store.setLinePlaces(indexes, { kind: "join", groupId: held.dataset.heldGroup! });
    }
    this.#endDraftDrag();
  }
  #routingRows = new WeakMap<
    OrderLine,
    { row: DeadEndAnswer["deadEnds"][number]; stations: DeadEndAnswer["stations"] }
  >();
  @state() private draftMoveStore: WorkingOrderStore | null = null;
  #draftMoveOpening?: DraftMoveOpening;
  /** Saved ids survive rebuilds; a local line keeps its object key until its id is assigned. */
  #kept = new Map<OrderLine | string, string>();
  #keptScope?: string;

  #flagKey(line: OrderLine): string {
    return JSON.stringify([line.blocked ?? null, !!line.unavailableOnServer, !!line.notOffered]);
  }

  #refreshKept(): void {
    const store = this.#draftStore;
    const scope = JSON.stringify([
      this.orderId,
      this.party?.id,
      this.serviceVisit,
      store?.id,
      this.billEdit?.editorVersion,
    ]);
    if (scope !== this.#keptScope) this.#kept.clear();
    this.#keptScope = scope;
    const lines = new Map((store?.lines ?? []).map((line) => [line.draftLineId ?? line, line]));
    const kept = new Map<OrderLine | string, string>();
    for (const [previous, warning] of this.#kept) {
      const key = typeof previous === "string" ? previous : (previous.draftLineId ?? previous);
      const line = lines.get(key);
      if (line !== undefined && flagged(line) && this.#flagKey(line) === warning)
        kept.set(key, warning);
    }
    this.#kept = kept;
  }
  #routingTimer?: ReturnType<typeof setTimeout>;
  #routingChecked?: string;
  #automaticRouting?: {
    checkId: number;
    store: WorkingOrderStore;
    sent: readonly OrderLine[];
    key: string;
    api: TillApi | undefined;
  };

  #routingKey(): string | undefined {
    const edit = this.billEdit;
    if (
      this.routingRevision === null ||
      edit === null ||
      edit.billId !== this.orderId ||
      edit.draftId === null ||
      edit.draftRevision !== this.routingRevision
    )
      return undefined;
    return JSON.stringify([edit.billId, edit.editorVersion, edit.draftId, edit.draftRevision]);
  }

  #cancelAutomaticRouting(): void {
    clearTimeout(this.#routingTimer);
    this.#routingTimer = undefined;
    this.#automaticRouting = undefined;
  }

  #automaticRoutingCurrent(): boolean {
    const check = this.#automaticRouting;
    return (
      check !== undefined &&
      this.isConnected &&
      check.store === this.#draftStore &&
      check.key === this.#routingKey() &&
      check.api === this.api &&
      !check.store.sending &&
      !check.store.editsLocked &&
      !this.groupCommandBusy &&
      check.sent.length === check.store.lines.length &&
      check.sent.every((line, index) => line === check.store.lines[index])
    );
  }

  #watchAutomaticRouting(): void {
    const store = this.#draftStore;
    const key = this.#routingKey();
    if (
      !this.isConnected ||
      store === null ||
      store.lineCount === 0 ||
      key === undefined ||
      store.sending ||
      store.editsLocked ||
      this.groupCommandBusy
    ) {
      this.#cancelAutomaticRouting();
      return;
    }
    if (this.#routingChecked === key || this.#automaticRouting?.key === key) return;
    this.#cancelAutomaticRouting();
    const check = { checkId: ++this.#checkId, store, sent: [...store.lines], key, api: this.api };
    this.#automaticRouting = check;
    this.#routingTimer = setTimeout(() => {
      this.#routingTimer = undefined;
      if (!this.#automaticRoutingCurrent()) return;
      this.#routingChecked = key;
      this.dispatchEvent(
        new CustomEvent("check-dead-ends", {
          detail: { sent: check.sent, checkId: check.checkId, automatic: true },
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
    }, 400);
  }

  #checkId = 0;
  #payStore?: TabPayStore;
  /** Memoised so a render triggered by a draft change does not recompute every line's gross. */
  #lineGrossByLineNo = new Map<number, Decimal>();
  #heldGroupIds?: ReadonlySet<string>;
  /** The party's bill on screen, when {@link bills} lists it. */
  #shownBill: PartyBill | undefined;
  /** Built with {@link groups}: every group, and the held ones, in position order. */
  #groupsInOrder: OrderGroup[] = [];
  #heldInOrder: OrderGroup[] = [];

  constructor() {
    super();
    new ContentLanguageController(this);
  }

  #kitchenNoteVisit = 0;

  /** After `willUpdate`, which can close a step, and before the render removes it. */
  protected override update(changed: PropertyValues<this>): void {
    this.#noteStepFocus();
    super.update(changed);
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("loading") || changed.has("serviceVisit")) this.#watchOrderRead();
    if (changed.has("orderId") || changed.has("serviceVisit")) {
      this.setMenuBillView = false;
      this.#savedSetMenuBill = undefined;
    }
    if (changed.has("draftStore")) this.#kitchenNoteVisit++;
    if (changed.has("changeRefusal")) this.#reopenRefusedChange();
    if (this.sentLinePending !== null && this.#sentLine() === undefined)
      this.sentLinePending = null;
    if (this.sentChangeRefused !== null && this.sentChangeRefused.pending !== this.sentLinePending)
      this.sentChangeRefused = null;
    if (this.sentChangeOvertaken !== this.sentLinePending) this.sentChangeOvertaken = null;
    this.#watchDraft();
    this.#refreshKept();
    if (this.#draftPress !== undefined && !this.#draftPressCurrent()) this.#endDraftDrag();
    const move = this.#draftMoveOpening;
    if (
      move !== undefined &&
      (move.scope !== this.#draftArrangementScope() ||
        move.groups !== this.#draftDragGroups() ||
        move.api !== this.api ||
        move.epoch !== this.#draftEpoch)
    ) {
      this.draftMoveStore = null;
      this.#draftMoveOpening = undefined;
    }
    if (this.takeOverSent !== null && this.takeOversAnswered !== this.takeOverSent) {
      this.#takeOverAnswered = this.takeOverPending ?? undefined;
      if (this.#takeOverAnswered?.billId !== undefined)
        this.splitTakeOverMessage = this.splitTakeOverRefusal;
      this.takeOverSent = null;
      this.takeOverPending = null;
    }
    // The gross map is filled BEFORE the total is summed from it below.
    if (changed.has("lines") || this.#payStore === undefined)
      this.#lineGrossByLineNo = new Map(
        this.lines.map((line) => [line.lineNo, tabLineGross(line)]),
      );
    this.#shownBill = this.bills.find((bill) => bill.workingOrderId === this.orderId);
    if (
      (["lines", "bills", "revision", "orderId"] as const).some((key) => changed.has(key)) ||
      this.#payStore === undefined
    ) {
      const total = openBillTotal(
        billGross(this.lines, (line) => this.#lineGross(line)),
        this.#shownBill,
        this.revision,
      );
      // The tender starts its tip and guests again for a new store, so a bills read that leaves
      // the charge as it was keeps the one it has.
      if (
        this.#payStore === undefined ||
        changed.has("lines") ||
        changed.has("orderId") ||
        compareDecimal(total, this.#payStore.total) !== 0
      )
        this.#payStore = new TabPayStore(total, this.lines.length);
    }
    this.#tidyMovePicks();
    // A tab switch must not carry a half-open action flow across: its targets belong to the OLD tab.
    if (changed.has("orderId") && changed.get("orderId") !== undefined) {
      this.#closeActions();
      this.fireGroupPending = null;
      this.servePending = null;
      this.view = "menu";
      this.#browsingAbove = undefined;
      this.#orderBeforeWide = false;
    }
    // A bill switch is left on Menu: the app moves `orderId` before it reads the new bill's lines.
    const opened = this.hasUpdated ? changed.get("loading") === true : true;
    if (opened && !this.loading && !this.wide) {
      this.view = this.lines.length > 0 ? "order" : "menu";
      this.#clearTopDue = this.view === "order";
    }
    // The app re-points this screen at whichever party holds the table, so a window opened for the
    // old party would otherwise save to the new one. A screen drawn afresh counts its first party as
    // a switch, which keeps a refusal the app still holds from reopening its window.
    const partySwitched = changed.has("party") && changed.get("party")?.id !== this.party?.id;
    this.#followSplitPanel(changed.has("splitRefusal"), partySwitched);
    if (
      (changed as PropertyValues).get("actionStep") === "split-table-pick" &&
      this.actionStep !== "split-table-pick"
    )
      this.#dispatch("split-table-leave", {});
    this.#watchServe();
    this.#watchActions();
    this.#followStoredGuests();
    this.#countMoveDestination();
    if (changed.has("busy") && this.busy) this.#actionScope?.changed();
    if (changed.has("busy")) this.#followBusyFocus();
    this.#updateSetMenuDisplay();
    if (
      this.payUnsentFor !== null &&
      (this.payUnsentFor.billId !== this.orderId || !this.#billHasUnsent())
    )
      this.payUnsentFor = null;
    if (changed.has("groups") || this.#heldGroupIds === undefined) {
      this.#heldGroupIds = heldGroupIds(this.groups);
      this.#groupsInOrder = [...this.groups].sort((a, b) => a.position - b.position);
      this.#heldInOrder = this.#groupsInOrder.filter((group) => group.state === "held");
    }
    if (
      changed.get("revealOtherDrafts") !== undefined &&
      this.revealOtherDrafts !== changed.get("revealOtherDrafts")
    )
      void this.#revealTakeOver();
    if (changed.has("finishRefused") && this.finishRefused)
      void this.#revealFootNotice("[data-finish-refusal]");
    if (changed.has("mealEnd") && this.mealEnd !== null && "unserved" in this.mealEnd)
      void this.#revealFootNotice("[data-meal-end-unserved]");
    if (changed.has("nameRefusal") && this.nameRefusal !== null) {
      this.naming = { value: this.nameRefusal.name, refusal: this.nameRefusal.message };
    }
    const billRefusal = changed.has("billNameRefusal") ? this.billNameRefusal : null;
    if (
      billRefusal !== null &&
      (this.billNaming === null || this.billNaming.billId === billRefusal.billId)
    ) {
      this.billNaming = {
        billId: billRefusal.billId,
        value: billRefusal.name,
        refusal: billRefusal.message,
      };
    }
    if (changed.has("guestsRefusal") && this.guestsRefusal !== null) {
      this.counting = { value: this.guestsRefusal.value, refusal: this.guestsRefusal.message };
    }
    if (partySwitched) {
      this.naming = null;
      this.billNaming = null;
      this.counting = null;
    }
    this.#followSentChange();
  }

  /** Keeps the open Sent window's fields on the dish as it is stored. Once the dish can no longer be
   * changed, or its stored facts change, what the fields staged is thrown away and they start again
   * from the dish as it is then. Runs last in `willUpdate`, after everything the check reads is
   * current. */
  #followSentChange(): void {
    const seed = this.#sentChangeSeed;
    if (this.sentChange === null && seed === undefined) return;
    const pending = this.sentLinePending;
    const members = pending === null ? undefined : this.#sentLineMembers();
    const lines = members === undefined ? undefined : this.#sentChangeLines(members);
    if (lines !== undefined && seed?.pending === pending) {
      if (seed.stored === this.#storedSentFacts(lines)) return;
      if (this.#sentChangeHeld(pending!)) this.sentChangeOvertaken = pending;
      this.sentChangeRefused = null;
    }
    this.sentChange = null;
    this.#sentChangeSeed = undefined;
  }

  override updated(): void {
    this.#placeOrderPanels();
    this.#refocusMenu();
    this.#placeStepFocus();
    focusSheetOverCovered(this.renderRoot as ShadowRoot);
    this.#watchAutomaticRouting();
    this.#sizeDraftBar();
    this.#sizeOrderDock();
    if (this.#clearTopDue) {
      this.#clearTopDue = false;
      void this.#clearOrderTopOnceDrawn();
    }
    this.#observeSplit();
    this.#tellSplitDeclined();
    void this.#dropRemovedWeigher();
  }

  /** Return focus to the menu that opened the naming or guests window. */
  #refocusMenu(): void {
    const open =
      this.renderRoot.querySelector(
        "till-party-name-dialog, till-bill-name-dialog, till-party-guests-dialog",
      ) !== null;
    if (this.#menuWindowOpen && !open) this.#focusMenuOpener();
    this.#menuWindowOpen = open;
  }

  #menuWindowOpen = false;
  #menuOpener: "[data-party-menu]" | "[data-table-menu]" | null = null;

  #focusMenuOpener(): void {
    if (this.#menuOpener === null) return;
    const trigger =
      this.renderRoot.querySelector<HTMLElement>(this.#menuOpener) ??
      this.renderRoot.querySelector<HTMLElement>("[data-bill-switcher]") ??
      this.renderRoot.querySelector<HTMLElement>("[data-party-menu]");
    trigger?.focus();
  }

  #noteStepFocus(): void {
    if (this.actionStep === this.#drawnStep) return;
    const panel = this.renderRoot.querySelector("[data-action-panel]");
    const active = (this.renderRoot as ShadowRoot).activeElement;
    const inPanel = panel !== null && active !== null && panel.contains(active);
    if (this.actionStep === "closed") {
      if (inPanel) this.#stepFocus = "menu";
    } else if (inPanel) this.#stepFocus = "step";
    this.#drawnStep = this.actionStep;
  }

  get #tableActionCanOpen(): boolean {
    // A new panel waits behind an editor. An already open panel keeps its draft underneath it.
    const editing = this.naming !== null || this.billNaming !== null || this.counting !== null;
    return (
      !editing ||
      this.renderRoot.querySelector<WtDialog>("[data-table-action-dialog]")?.open === true
    );
  }

  #placeStepFocus(): void {
    const focus = this.#stepFocus;
    this.#stepFocus = undefined;
    if (focus === "menu") {
      this.#focusMenuOpener();
      return;
    }
    if (focus !== "step") return;
    const dialog = this.renderRoot.querySelector<WtDialog>("[data-action-panel]");
    if (dialog === null) return;
    if (!this.#tableActionCanOpen) {
      this.#stepFocus = "step";
      return;
    }
    void dialog.updateComplete.then(() => {
      if (dialog.open && dialog.isConnected)
        dialog.querySelector<HTMLElement>("[data-action-heading]")?.focus({ preventScroll: true });
    });
  }

  /** The step's buttons draw after the screen does, and only then does the panel have its height. */
  async #scrollIntoViewOnceDrawn(panel: HTMLElement): Promise<void> {
    const drawing = [...panel.querySelectorAll("*")].flatMap((node) =>
      node instanceof LitElement ? [node.updateComplete] : [],
    );
    await Promise.all(drawing);
    if (panel.isConnected) panel.scrollIntoView({ block: "nearest" });
  }

  /** Finish table's refusal and Print the bill's not-served list are asked for from the ⋮ at the
   * top or another notice, and are drawn above the foot, which can be below the window, and on a
   * narrow screen is on Order, hidden on Menu. */
  async #revealFootNotice(selector: string): Promise<void> {
    if (!this.wide && this.view !== "order" && this.#draftStore !== null) await this.#showOrder();
    await this.updateComplete;
    const notice = this.renderRoot.querySelector<HTMLElement>(selector);
    if (notice !== null) await this.#scrollIntoViewOnceDrawn(notice);
  }

  #drawnStep: ActionStep = "closed";
  #stepFocus?: "step" | "menu";

  /** Copies the draft bar's height to `--draft-bar-size` on the bar's `barHolder`, from which the
   * basket's lines and the sent rows inherit it. Measured at once when the bar is drawn or shown, because
   * the basket reveals a line in the next frame, before a ResizeObserver would report; the observer
   * follows later changes. */
  #sizeDraftBar(): void {
    const bar = this.renderRoot.querySelector<HTMLElement>(".draft-bar") ?? undefined;
    const shown = this.wide || this.view === "order";
    if (bar === this.#sizedBar && shown === this.#sizedBarShown) return;
    this.#sizedBarShown = shown;
    this.#barSizing ??= new ResizeObserver((entries) => {
      const entry = entries.at(-1)!;
      barSize(entry.target as HTMLElement, entry.borderBoxSize[0]!.blockSize);
    });
    if (bar !== this.#sizedBar) {
      if (this.#sizedBar !== undefined) this.#barSizing.unobserve(this.#sizedBar);
      this.#sizedBarHolder?.style.removeProperty("--draft-bar-size");
      this.#sizedBar = bar;
      this.#sizedBarHolder = bar === undefined ? undefined : barHolder(bar);
      if (bar !== undefined) this.#barSizing.observe(bar);
    }
    if (bar !== undefined) barSize(bar, bar.getBoundingClientRect().height);
  }

  /** Copies the dock's height to `--order-dock-size` on the screen, so the order's lines and the
   * action panel are scrolled clear of it; measured at once when drawn or shown, as
   * `#sizeDraftBar` does. */
  #sizeOrderDock(): void {
    const dock = this.renderRoot.querySelector<HTMLElement>("[data-order-dock]") ?? undefined;
    const shown = this.wide || this.view === "order";
    if (dock === this.#sizedDock && shown === this.#sizedDockShown) return;
    this.#sizedDockShown = shown;
    this.#dockSizing ??= new ResizeObserver((entries) => {
      const entry = entries.at(-1)!;
      dockSize(entry.target as HTMLElement, entry.borderBoxSize[0]!.blockSize);
    });
    if (dock !== this.#sizedDock) {
      if (this.#sizedDock !== undefined) this.#dockSizing.unobserve(this.#sizedDock);
      this.#sizedDockHolder?.style.removeProperty("--order-dock-size");
      this.#sizedDock = dock;
      this.#sizedDockHolder = dock?.parentElement ?? undefined;
      if (dock !== undefined) this.#dockSizing.observe(dock);
    }
    if (dock !== undefined) dockSize(dock, dock.getBoundingClientRect().height);
  }

  #lineGross(line: TabLine): Decimal {
    return this.#lineGrossByLineNo.get(line.lineNo)!;
  }

  /** The STAFF label the server froze onto the line, falling back to the live menu, then to the raw
   * id for a product deactivated since the line was added. */
  #nameForLine(line: TabLine): string {
    return line.name ?? this.#nameFor(line.productId);
  }

  /** `productId` cannot tell a child extras row from a dish, because a child carries the PICKED
   * product. */
  #isChild(line: TabLine): boolean {
    return (line.parentLineNo ?? null) !== null;
  }

  #nameFor(productId: string | null): string {
    if (productId === null) return "";
    const product = this.products.find((candidate) => candidate.id === productId);
    return product ? productName(product) : productId;
  }

  #displayQty(quantity: string): string {
    return trimQuantity(quantity);
  }

  #selectedIndexes(lines: readonly OrderLine[]): Set<number> {
    return new Set(lines.flatMap((line, index) => (this.#selected.has(line) ? [index] : [])));
  }

  /** `requestUpdate` because {@link #selected} is a `WeakSet`, not a reactive property. */
  #toggleSelected(line: OrderLine): void {
    if (this.#selected.has(line)) this.#selected.delete(line);
    else this.#selected.add(line);
    this.requestUpdate();
  }

  refreshDraftRouting(store: WorkingOrderStore, sent: readonly OrderLine[]): void {
    if (
      !this.isConnected ||
      store !== this.#draftStore ||
      sent.some((line) => !store.lines.includes(line))
    )
      return;
    this.#cancelAutomaticRouting();
    this.#routingChecked = undefined;
    this.requestUpdate();
  }

  currentDeadEndsCheck(checkId: number): boolean {
    return this.#automaticRouting?.checkId === checkId && this.#automaticRoutingCurrent();
  }

  answerDeadEnds(sent: readonly OrderLine[], answer?: DeadEndAnswer, checkId?: number): void {
    if (checkId !== undefined && !this.currentDeadEndsCheck(checkId)) return;
    const automatic = this.#automaticRouting;
    if (automatic !== undefined && automatic.checkId === checkId) {
      if (answer === undefined) return;
      const rows = answer.deadEnds.flatMap((row) => {
        const line = sent[Number(row.key)];
        return line === undefined ? [] : [[line, row] as const];
      });
      for (const line of sent) this.#routingRows.delete(line);
      for (const [line, row] of rows) {
        if (
          line.makeAt !== undefined &&
          !answer.stations.some((station) => station.id === line.makeAt)
        )
          automatic.store.setLineMakeAt(automatic.store.lines.indexOf(line), undefined);
        this.#routingRows.set(line, { row, stations: answer.stations });
      }
      this.requestUpdate();
      return;
    }
  }

  /** Built from {@link lines} as they are when read, not at the last redraw: a press can land
   * between a new `lines` and the redraw that shows it. */
  #linesIndexed?: LinesIndex;

  #linesIndex(): LinesIndex {
    if (this.#linesIndexed?.lines !== this.lines) {
      const extraForbidsChange = new Set<number>();
      const children = new Map<number, TabLine[]>();
      for (const row of this.lines) {
        if (row.parentLineNo == null) continue;
        if (!stationAllowsChange(row)) extraForbidsChange.add(row.parentLineNo);
        const kept = children.get(row.parentLineNo);
        if (kept === undefined) children.set(row.parentLineNo, [row]);
        else kept.push(row);
      }
      this.#linesIndexed = {
        lines: this.lines,
        byNo: new Map(this.lines.map((line) => [line.lineNo, line])),
        children,
        extraForbidsChange,
      };
    }
    return this.#linesIndexed;
  }

  #stationsAllowChange(line: TabLine): boolean {
    return stationAllowsChange(line) && !this.#linesIndex().extraForbidsChange.has(line.lineNo);
  }

  #productIndex?: {
    products: readonly TillProduct[];
    byOffer: Map<string, TillProduct>;
    byId: Map<string, TillProduct>;
  };

  #liveProduct(line: TabLine): TillProduct | undefined {
    if (this.#productIndex?.products !== this.products) {
      const byOffer = new Map<string, TillProduct>();
      const byId = new Map<string, TillProduct>();
      for (const product of this.products) {
        if (product.menuItemId !== undefined && !byOffer.has(product.menuItemId))
          byOffer.set(product.menuItemId, product);
        if (!byId.has(product.id)) byId.set(product.id, product);
      }
      this.#productIndex = { products: this.products, byOffer, byId };
    }
    const { byOffer, byId } = this.#productIndex;
    const productId = line.parentProductId ?? line.productId;
    return (
      (line.menuItemId === null ? undefined : byOffer.get(line.menuItemId)) ??
      (productId === null ? undefined : byId.get(productId))
    );
  }

  /** The dish line of each member a Sent window can change, or undefined when it is read-only. */
  #sentChangeLines(members: readonly SentSlice[]): TabLine[] | undefined {
    const zero = decimal("0");
    if (
      members.some(
        (member) =>
          (member.kind !== "held" && member.kind !== "fired") ||
          compareDecimal(decimal(member.row.servedQuantity), zero) > 0,
      )
    )
      return;
    const lines = members.map((member) => this.#sentOrderLine(member));
    if (lines.some((line) => line === undefined)) return;
    const editable = (line: TabLine) =>
      this.#liveProduct(line) !== undefined && this.#stationsAllowChange(line);
    return (lines as TabLine[]).every(editable) ? (lines as TabLine[]) : undefined;
  }

  /** The dish as its fields open on it: the live product's lists at the line's own name and price,
   * with the line's picks. A pick no list offers any more stays, as a stale pick, when the dish
   * offers extras, so the fields name it rather than drop it. */
  #sentChangeSeedFor(
    pending: NonNullable<typeof this.sentLinePending>,
    lines: readonly TabLine[],
  ): SentChangeSeed<NonNullable<typeof this.sentLinePending>> {
    if (this.#sentChangeSeed?.pending !== pending)
      this.#sentChangeSeed = this.#sentChangeSeedOf(pending, lines);
    return this.#sentChangeSeed;
  }

  #sentChangeSeedOf(
    pending: NonNullable<typeof this.sentLinePending>,
    lines: readonly TabLine[],
  ): SentChangeSeed<NonNullable<typeof this.sentLinePending>> {
    const line = lines[0]!;
    const live = this.#liveProduct(line)!;
    const offered = offeredListsOf(live);
    const sendsExtras = offered.some((entry) => entry.kind === "extras");
    const extras: SelectedExtra[] = [];
    for (const child of this.#linesIndex().children.get(line.lineNo) ?? []) {
      const held = {
        productId: child.productId,
        listId: child.listId,
        name: this.#nameForLine(child),
        price: child.unitPriceGross,
        quantity: perDishOptionQuantity(
          child.quantity,
          multiplyDecimal(decimal(line.quantity), decimal(child.priceQuantity ?? "1")),
        ),
      };
      const [kept] = deriveExtraSelections(offered, [held]).extras;
      if (kept !== undefined) extras.push(kept);
      else if (sendsExtras)
        extras.push({ ...held, listId: held.listId ?? "", productId: held.productId ?? "" });
    }
    return {
      pending,
      stored: this.#storedSentFacts(lines),
      product: {
        ...live,
        name: this.#nameForLine(line),
        unitPrice: line.unitPriceGross,
        variants: [],
      },
      selection: {
        extras,
        options: deriveOptionSelections(offered, line.optionSnapshots).options,
        note: line.note ?? "",
      },
    };
  }

  #storedSentFacts(lines: readonly TabLine[]): string {
    const children = this.#linesIndex().children;
    return JSON.stringify(
      lines.map((each) => [
        each.quantity,
        each.note ?? "",
        (each.optionSnapshots ?? []).map((answer) => JSON.stringify(answer)).sort(),
        (children.get(each.lineNo) ?? [])
          .map((row) => JSON.stringify([row.listId, row.productId, row.quantity]))
          .sort(),
      ]),
    );
  }

  /** A bill with no party is adjusted from the counter's basket, not from this screen. */
  #adjustable(): boolean {
    return (
      this.party !== null && (this.#shownBill === undefined || this.#shownBill.status === "open")
    );
  }

  /** A dish's name, and an extra's with its dish's, so two extras of one name can be told apart. */
  #adjustName(line: TabLine): string {
    const dish = this.#isChild(line) ? this.#linesIndex().byNo.get(line.parentLineNo!) : undefined;
    return dish === undefined
      ? this.#nameForLine(line)
      : fill(t("table.extra_of"), {
          extra: this.#nameForLine(line),
          dish: this.#nameForLine(dish),
        });
  }

  #adjust(kind: AdjustKind, target: AdjustTarget): void {
    const detail: AdjustDetail = { kind, target };
    this.dispatchEvent(new CustomEvent("adjust", { detail, bubbles: true, composed: true }));
  }

  /** Discount on the bill on screen, named as the bills list names it. */
  #compBill(): TemplateResult | typeof nothing {
    if (!this.#adjustable() || this.lines.length === 0) return nothing;
    const shown = this.#shownBills().find((bill) => bill.workingOrderId === this.orderId);
    const name = shown === undefined ? t("adjust.whole_bill") : this.#billName(shown);
    return billActionRow(
      "table.discount_bill_dialog",
      () =>
        this.#adjust("discount", {
          lineId: null,
          name,
          quantity: null,
          total: this.#payStore!.total,
          unitTotal: null,
        }),
      { hook: "discount" },
    );
  }

  #courseName(courseId: string | null, retainedCourse?: TillCourse): string {
    if (courseId === null) return t("table.course_none");
    return (
      this.courses.find((course) => course.id === courseId)?.name ??
      (retainedCourse?.id === courseId ? retainedCourse.name : courseId)
    );
  }

  #back(): void {
    this.#actionOpening++;
    this.dispatchEvent(new CustomEvent("back-to-floor", { bubbles: true, composed: true }));
  }

  #pickFilters(filters: MenuFilters): void {
    this.selectedFilters = filters;
  }

  /** The browser gets the products through the diet lens; a tab line's name still resolves against
   * the FULL set ({@link #nameFor}), so a filtered grid never blanks a line. */
  readonly #browserProducts = memoVisibleProducts();
  readonly #searchProducts = memoVisibleProducts();
  readonly #unfilteredProducts = memoVisibleProducts();
  readonly #unfilteredSearchProducts = memoVisibleProducts();
  readonly #inOrder = memoNewOrderByProduct();

  #menuBrowser(store: WorkingOrderStore): TemplateResult {
    const menu = this.menuSelectionRequired
      ? this.menus.find((menu) => menu.id === this.selectedMenuId && menu.orderable)
      : shownMenu(this.menus, this.selectedMenuId);
    const hasMenuPicker = this.menus.filter((each) => each.orderable).length > 1;
    if (menu === undefined && this.setMenuCopies.length === 0 && !hasMenuPicker) return html``;
    return html`<till-menu-browser
      .hasMenuPicker=${hasMenuPicker}
      .locked=${store.sending || store.editsLocked || !this.orderingAllowed}
      .menu=${menu}
      .setMenuBill=${this.#setMenus}
      .setMenuCopies=${this.setMenuCopies}
      .ownSetMenuOffer=${this.ownSetMenuOffer}
      .setMenuCourses=${this.#menuCourseNames}
      .filters=${this.selectedFilters}
      .products=${this.#browserProducts(this.products, menu?.id ?? "", this.selectedFilters)}
      .unfilteredProducts=${this.#unfilteredProducts(this.products, menu?.id ?? "", EMPTY_MENU_FILTERS)}
      .menus=${this.menus}
      .servedProducts=${this.#searchProducts(
        this.products.filter((product) =>
          this.menus.some((menu) => menu.id === product.menuId && menu.orderable),
        ),
        "",
        this.selectedFilters,
      )}
      .unfilteredServedProducts=${this.#unfilteredSearchProducts(
        this.products.filter((product) =>
          this.menus.some((menu) => menu.id === product.menuId && menu.orderable),
        ),
        "",
        EMPTY_MENU_FILTERS,
      )}
      .store=${store}
      .inOrder=${this.#inOrder(store.lines)}
      weighs
    >
      ${
        hasMenuPicker
          ? html`<till-menu-switcher
              slot="menu-picker"
              .menus=${this.menus}
              .selectedId=${menu?.id ?? ""}
            ></till-menu-switcher>`
          : nothing
      }
      ${
        menu === undefined
          ? nothing
          : html`<till-diet-filter
              slot="filters"
              .selected=${this.selectedFilters}
              @menu-filters-selected=${(e: CustomEvent<{ filters: MenuFilters }>) => this.#pickFilters(e.detail.filters)}
            ></till-diet-filter>`
      }
    </till-menu-browser>`;
  }

  /** `stopPropagation` keeps the inner `confirm-payment` from reaching the app's counter
   * `#onConfirmPayment`, which would save and pay the counter basket instead of the tab. */
  #onTenderConfirm(event: Event): void {
    event.stopPropagation();
    const detail = (event as CustomEvent<ConfirmPaymentDetail>).detail;
    this.dispatchEvent(new CustomEvent("pay-tab", { detail, bubbles: true, composed: true }));
  }

  /** One probe across both views, because {@link #observeWidth} watches the element it first finds. */
  override render() {
    return html`<div class="width-probe"></div>
      ${this.loading ? this.#loadingScreen() : this.#orderScreen()}`;
  }

  #orderScreen(): TemplateResult {
    const draft = this.#draftStore;
    const sheetUp = draft !== null && !this.wide && this.view === "menu";
    return html`
      <section
        class="screen"
        data-order-id=${this.orderId ?? nothing}
        aria-label=${t("table.title")}
      >
        <div class="screen-head" ?inert=${sheetUp}>
          ${
            this.embedded
              ? nothing
              : html`<header class="head">
                  <h1 class="title">${t("table.title")}</h1>
                </header>`
          }
          ${this.#partyMenu()}
          <div class="head-actions">
            <till-table-status .tables=${this.tables} .party=${this.party}></till-table-status>
            ${this.#billControls()}
            ${diningControl(diningShown(this.dining, this.diningChoice, this.diningStart), this)}
            ${this.#floorBackButton()}
          </div>
          ${sheetUp ? nothing : this.#notices()} ${this.#allergyHeading()}
          <till-order-kitchen-note
            .scopeKey=${this.party === null ? `order:${this.orderId ?? draft?.id ?? ""}` : `party:${this.party.id}`}
            .note=${this.party === null ? (draft?.kitchenNote ?? null) : this.kitchenNote}
            .revision=${this.party === null ? (draft?.kitchenNoteRevision ?? 0) : this.kitchenNoteRevision}
            .visit=${this.#kitchenNoteVisit}
            .busy=${this.busy}
            @save-kitchen-note=${(event: CustomEvent<SaveKitchenNoteDetail>) => {
              if (this.party !== null || draft === null) return;
              event.stopPropagation();
              draft.kitchenNote = event.detail.note;
            }}
          ></till-order-kitchen-note>
        </div>
        <div class="layout">
          ${
            draft === null
              ? html`<section class="draft-pane" data-draft-pane>
                  ${this.#setMenuViewSwitch()} ${this.#setMenuRows(null)}
                  ${this.#showingSetMenuBill ? nothing : this.#sentOrders()}
                  ${this.#orderSummary(null)}
                </section>`
              : this.#ordering(draft)
          }
          ${this.#actionPanel()}
        </div>
        ${this.#orderDock(draft)} ${this.#sentLineDialog()} ${this.#fireGroupDialog()}
        ${this.#serveDialog()} ${this.#takeOverDialog()} ${this.#nameDialog()}
        ${this.#billNameDialog()} ${this.#guestsDialog()}
      </section>
    `;
  }

  #loadingScreen(): TemplateResult {
    return tableOrderLoading({
      table: this.openingTable,
      menuRead: this.menuFirstRead,
      orderRead: this.orderRead,
      handheld: this.menuReadOnPhone,
      retry: this.retryMenuRead,
      embedded: this.embedded,
      orderId: this.orderId,
      backButton: this.#floorBackButton(),
      wide: this.wide,
    });
  }

  repositionMenus(): void {
    for (const menu of this.renderRoot.querySelectorAll("wt-row-actions")) menu.reposition();
  }

  #floorBackButton(): TemplateResult | typeof nothing {
    return this.embedded
      ? nothing
      : html`<wt-button class="back" data-back variant="secondary" @click=${() => this.#back()}>
          ${t("table.back")}
        </wt-button>`;
  }

  /** Browsing and the order: side by side when the screen is wide enough, otherwise one at a time
   * under a Menu / Order switch. Browsing is hidden, never removed, on Order, so the menu keeps its
   * open section. */
  #ordering(draft: WorkingOrderStore): TemplateResult {
    const separate = !this.wide;
    const onOrder = separate && this.view === "order";
    return html`<div class=${separate ? "ordering" : "ordering side-by-side"}>
      ${
        onOrder
          ? tableOrderViewSwitch(
              newOrderItems(draft.lines),
              onOrder,
              () => void this.#showMenu(),
              () => void this.#showOrder(),
            )
          : nothing
      }
      ${tableMenuSheet({
        wide: !separate,
        hidden: onOrder,
        embedded: this.embedded,
        header: separate
          ? html`${onOrder ? nothing : menuSheetNotices(this.#notices())}
              <div class="menu-sheet-service">
                ${serviceClosed(this.service, this.departmentName, this.zoneName)}
              </div>`
          : this.#servicePeriod(),
        body: this.#gridBody(draft),
        footer: separate ? html`${this.#lastAdded(draft)} ${this.#menuFoot(draft)}` : nothing,
        footerHidden: this.weigher !== null,
      })}
      <section
        class="draft-pane"
        data-draft-pane
        aria-labelledby="draft-title"
        ?hidden=${separate && !onOrder}
      >
        ${this.#setMenuViewSwitch()} ${keyed(this.#showingSetMenuBill, this.#setMenuRows(draft))}
        <div class="set-menu-courses" ?hidden=${this.#showingSetMenuBill}>
          ${this.#sentOrders()}
          <div class="draft-head">
            <h2 class="draft-title" id="draft-title" tabindex="-1">${t("table.draft_title")}</h2>
          </div>
          ${this.#roundControl(draft)} ${this.#otherDraftPanels(draft)}
          ${this.#retainedDraftPanel()}
        </div>
        ${this.#orderSummary(draft)}
      </section>
    </div>`;
  }

  /** On a handheld below 720 px whose pay section is one Pay, or absent: Total, Still to pay and
   * Pay are fixed at the order pane's foot. The whole tender, fixed there, would cover the order. */
  #footFixed(): boolean {
    if (!this.handheld || this.wide) return false;
    return !this.#payOffered() || this.#paysOnSheet(this.#shownBill);
  }

  #orderSummary(draft: WorkingOrderStore | null): TemplateResult {
    const notices = this.#billMoneyNotices();
    if (!this.#footFixed())
      return html`${this.#finishRefusal()} ${this.#mealEndOutcome()} ${notices}
        ${
          this.#showingSetMenuBill
            ? html`${this.#partyOutstanding()} ${this.#setMenuSend(draft)}`
            : this.#totals(draft)
        }
        <div data-bill-actions>${this.#payOffered() ? this.#paySection() : nothing}</div>`;
    const pays = this.#payOffered();
    return html`${this.#finishRefusal()} ${this.#mealEndOutcome()} ${notices}
      <div data-bill-actions>${pays ? this.#payHeadSection(this.#shownBill) : nothing}</div>`;
  }

  /** Where the foot is fixed: the draft bar, while the New order has a dish, over Total, Still to
   * pay and Pay, held together at the window's foot while Order shows. */
  #orderDock(draft: WorkingOrderStore | null): TemplateResult | typeof nothing {
    if (!this.#footFixed()) return nothing;
    const pays = this.#payOffered();
    return html`<div
      class="order-dock"
      data-order-dock
      ?hidden=${draft !== null && this.view !== "order"}
      ?inert=${draft !== null && this.view !== "order"}
    >
      ${draft === null || draft.lineCount === 0 ? nothing : this.#draftBar(draft)}
      <div class="order-foot" data-order-foot>
        ${this.#totals(draft)}
        ${
          pays
            ? html`<div class="pay foot-pay">
                ${this.#payUnsent()} ${this.#paySheetButton(this.#shownBill)}
              </div>`
            : nothing
        }
      </div>
    </div>`;
  }

  #setMenuSend(draft: WorkingOrderStore | null) {
    return draft === null
      ? nothing
      : setMenuSend(newOrderItems(draft.lines), this.#sendAllDisabled(draft), () =>
          this.#submitArrangement(draft, false),
        );
  }

  /** The pay section's parts kept in the flow above a handheld's fixed foot. */
  #payHeadSection(shown: PartyBill | undefined): TemplateResult {
    const partlyPaid =
      this.paymentConfirmation === undefined && shown !== undefined && paidInPart(shown)
        ? shown
        : undefined;
    const choices = this.paymentConfirmation === undefined ? this.#billChoices(shown) : nothing;
    if (partlyPaid === undefined)
      return html`<section class="pay">
        <h2>${t("table.pay_title")}</h2>
        ${choices}
      </section>`;
    const received = this.#balanceShown()?.received;
    return html`<section class="pay" data-bill-payments>
      <h2>${t("table.pay_title")}</h2>
      <p class="amount">
        ${t("table.bill_to_pay").replace("{amount}", () => this.#money(partlyPaid.outstanding))}
      </p>
      ${
        received === undefined
          ? nothing
          : html`<p data-bill-received>${t("bill_pay.received")}: ${this.#money(received)}</p>`
      }
      ${choices}
    </section>`;
  }

  #billDraftLines(draft: WorkingOrderStore | null): readonly OrderLine[] {
    return this.otherDrafts.length === 0
      ? (draft?.lines ?? [])
      : this.otherDrafts.flatMap((other) => other.lines);
  }

  #totals(draft: WorkingOrderStore | null): TemplateResult {
    const total =
      this.#setMenuDisplay?.total ?? panelTotal(this.#savedTotal(), this.#billDraftLines(draft));
    return html`<div class="total-row" data-order-summary>
        <span class="label">${t("label.total")}</span>
        <span class="amount" data-order-total>${this.#money(total)}</span>
      </div>
      ${this.#partyOutstanding()}`;
  }

  #partyOutstanding(): TemplateResult | typeof nothing {
    return this.party === null
      ? nothing
      : html`<div class="total-row" data-party-outstanding-row>
          <span class="label">${t("table.still_to_pay")}</span>
          <span class="amount" data-party-outstanding>${this.#money(this.party.outstanding)}</span>
        </div>`;
  }

  #savedTotal(): string {
    const shown = this.#shownBill;
    return shown === undefined || shown.status === "open" ? this.#payStore!.total : shown.total;
  }

  #sentOrders(): TemplateResult {
    const billId = this.orderId ?? "";
    const scope = JSON.stringify([this.serviceVisit, this.party?.id ?? null]);
    const api = this.api;
    const bills = shownBills(this.bills);
    return html`<div data-sent-orders>
      ${
        this.currentOrdersUnread
          ? html`<p role="status" data-sent-unread>${t("table.current_orders_unread")}</p>`
          : nothing
      }
      ${this.currentOrders === null ? this.#sentFallback() : nothing}
      <till-sent-orders
        .allergy=${this.#allergy()?.snapshot ?? null}
        .lines=${this.lines}
        .setMenus=${this.#dishSources().setMenus ?? null}
        .coursePrices=${this.#setMenuDisplay?.menus.length ? this.#setMenuDisplay.sent : undefined}
        .scope=${scope}
        .billId=${billId}
        .snapshot=${this.currentOrders === null ? null : { scope, billId, current: this.currentOrders }}
        .billLabels=${new Map(bills.map((bill) => [bill.workingOrderId, billLabel(bill)]))}
        .busy=${this.busy || this.groupCommandBusy || this.currentOrdersUnread}
        .now=${this.now}
        @reorder-held=${(event: CustomEvent<SentReorderDetail>) => {
          event.stopPropagation();
          const { expected, heldGroupIds } = event.detail;
          const held = this.groups
            .filter((group) => group.state === "held")
            .sort(byFiringOrder)
            .map((group) => group.id);
          if (
            !this.isConnected ||
            this.busy ||
            this.groupCommandBusy ||
            this.currentOrdersUnread ||
            this.api !== api ||
            this.orderId !== billId ||
            JSON.stringify([this.serviceVisit, this.party?.id ?? null]) !== expected.scope ||
            this.currentOrders?.revision !== expected.revision ||
            held.length !== expected.ids.length ||
            held.some((id, index) => id !== expected.ids[index])
          )
            return;
          this.#dispatch("reorder-groups", { heldGroupIds } satisfies ReorderGroupsDetail);
        }}
        @sent-line-info=${(event: CustomEvent<SentLineInfo>) => {
          event.stopPropagation();
          if (!this.isConnected || this.busy || this.groupCommandBusy) return;
          this.sentLinePending = {
            info: event.detail,
            api: this.api,
            partyId: this.party?.id ?? null,
            billId: this.orderId,
            visit: this.serviceVisit,
          };
        }}
        @fire-group=${(event: CustomEvent<FireGroupDetail>) => {
          event.stopPropagation();
          if (this.busy || this.groupCommandBusy) return;
          const group = this.#heldInOrder.find((group) => group.id === event.detail.groupId);
          if (group !== undefined) this.#requestFireGroup(group);
        }}
      ></till-sent-orders>
    </div>`;
  }

  #sentFallback(): TemplateResult | typeof nothing {
    const { groups } = this.#dishGroupsFor({ ...this.#dishSources(), setMenus: undefined });
    if (groups.length === 0) return nothing;
    // Bill lines lack partial serving quantities, so this fallback offers no actions.
    return html`<section class="sent-fallback" data-sent-fallback>
      <h2>${t("table.sent_title")}</h2>
      <ul>
        ${groups.map(
          ({ members: { 0: dish, length: count }, extras }) =>
            html`<li data-sent-fallback-line=${dish!.id}>
              ${this.#sentFallbackLine(dish!, count)}
              <ul>
                ${extras.map((extra) => html`<li data-sent-fallback-extra=${extra.id}>${this.#sentFallbackLine(extra, count)}</li>`)}
              </ul>
            </li>`,
        )}
      </ul>
    </section>`;
  }

  /** `count` identical portions' line, shown once with its price multiplied; a dish's quantity is
   * multiplied too, while an extra keeps its count per portion (A803 design §3.1). */
  #sentFallbackLine(line: TabLine, count = 1): TemplateResult {
    const times = (value: Decimal) => multiplyDecimal(value, decimal(String(count)));
    const quantity = decimal(line.quantity);
    return html`<div class="sent-fallback-row">
      <span class="sent-fallback-name"
        >${this.#nameForLine(line)}${this.#nutrition(line)}${this.#isChild(line) ? nothing : allergyMark(this.#allergy()?.snapshot ?? null, { kind: "working", id: line.id })}${` ×${quantityText(this.#isChild(line) ? quantity : times(quantity))}`}
        ${optionAnswers(line.optionSnapshots, { reads: "staff" }).map((answer) => html`<span class="modifier-answer">${answer}</span>`)}${this.#lineNote(line)}
        ${this.#isChild(line) ? nothing : this.#sentCourse(line.courseId, line.course)}
      </span>
      <span class="sent-fallback-price" data-sent-fallback-price
        >${lineTotal(times(listedGross(line)), times(this.#lineGross(line)))}</span
      >
    </div>`;
  }

  #sentCourse(
    courseId: string | null,
    retainedCourse?: TillCourse,
  ): TemplateResult | typeof nothing {
    if (
      this.courses.length === 0 &&
      (retainedCourse === undefined || retainedCourse.id !== courseId)
    )
      return nothing;
    return html`<span data-sent-course>${this.#courseName(courseId, retainedCourse)}</span>`;
  }

  #sentLine(): SentSlice | undefined {
    return this.#sentLineMembers()?.[0];
  }

  #sentSlicesRead?: { orders: CurrentOrders; billId: string; slices: SentSlice[] };

  /** Every row Sent lists now, as its own slice; worked out once per read and bill. */
  #sentSlices(orders: CurrentOrders): SentSlice[] {
    const billId = this.orderId ?? "";
    const read = this.#sentSlicesRead;
    if (read?.orders === orders && read.billId === billId) return read.slices;
    const model = sentPanel(orders, billId);
    const slices = [...model.served, ...model.fired, ...model.held.flatMap((group) => group.rows)];
    this.#sentSlicesRead = { orders, billId, slices };
    return slices;
  }

  /** The portions the open sheet speaks for, by line number: the row's one slice, or every member
   * of a grouped row while they all still show as that one row. */
  #sentLineMembers(): SentSlice[] | undefined {
    const info = this.#sentLineInfo();
    return info && this.#sentPortions(info);
  }

  /** What Not served takes back: the sheet's own portions when they are served, else the served
   * portions its row joins to them, while they are still the same dish. */
  #sentTakeBack(
    members: readonly SentSlice[] | undefined = this.#sentLineMembers(),
  ): readonly SentSlice[] | undefined {
    const info = this.#sentLineInfo();
    if (members === undefined || info === undefined) return;
    if (members[0]!.kind === "served") return members;
    const served = this.#sentPortions(info, true);
    if (served === undefined) return;
    if (members.length === 1 && served.length === 1 && members[0]!.row === served[0]!.row)
      return served;
    return formsOneSentRow(members, this.#sentPortionKey(), served) ? served : undefined;
  }

  /** The served portions the sheet's row joins to other lines, for Void and Comp to take alone;
   * `served` is {@link #sentTakeBack}'s answer for `members`. */
  #sentServedApart(
    members: readonly SentSlice[] | undefined,
    served: readonly SentSlice[] | undefined,
  ): readonly SentSlice[] | undefined {
    return served?.some((slice) => members!.some((member) => member.row === slice.row))
      ? undefined
      : served;
  }

  #sentLineInfo(): SentLineInfo | undefined {
    const pending = this.sentLinePending;
    if (
      pending === null ||
      this.currentOrders === null ||
      this.currentOrdersUnread ||
      pending.api !== this.api ||
      pending.partyId !== (this.party?.id ?? null) ||
      pending.billId !== this.orderId ||
      pending.visit !== this.serviceVisit
    )
      return;
    return pending.info;
  }

  #sentMenuDishes?: {
    setMenus: BillSetMenuState | undefined;
    dishes: ReturnType<typeof sentMenuDishes>;
  };

  /** {@link sentRowPortionKey} as the sent rows draw it, with each portion's allergy and set menu. */
  #sentPortionKey(): (slice: SentSlice) => SentRowPortionKey | null {
    const setMenus = this.#setMenus;
    let cached = this.#sentMenuDishes;
    if (cached === undefined || cached.setMenus !== setMenus)
      cached = this.#sentMenuDishes = { setMenus, dishes: sentMenuDishes(setMenus) };
    const shown = sentPortionsApart(this.#allergy()?.snapshot ?? null, cached.dishes);
    return (slice) => sentRowPortionKey(slice, this.lines, shown(slice));
  }

  /** The slices `info` names, or its served ones, by line number, while all are identical portions. */
  #sentPortions(info: SentLineInfo, served = false): SentSlice[] | undefined {
    const lineIds = served ? info.servedLineIds : (info.lineIds ?? [info.lineId]);
    if (lineIds === undefined) return;
    const slices = this.#sentSlices(this.currentOrders!);
    const members: SentSlice[] = [];
    for (const lineId of lineIds) {
      const member = findSlice(slices, served ? "served" : info.kind, info.workingOrderId, lineId);
      if (member === undefined) return;
      members.push(member);
    }
    members.sort((a, b) => a.row.lineNo - b.row.lineNo);
    return formsOneSentRow(members, this.#sentPortionKey()) ? members : undefined;
  }

  #serveFromSentLine(pending: typeof this.sentLinePending, undo: boolean, asked = false): void {
    if (
      pending === null ||
      pending !== this.sentLinePending ||
      !this.isConnected ||
      this.busy ||
      this.groupCommandBusy
    )
      return;
    if (!asked && this.#sentChangeHeld(pending)) {
      this.#askSentChangeLeave(() => this.#serveFromSentLine(pending, undo, true));
      return;
    }
    const own = this.#sentLineMembers();
    const joined = this.#sentTakeBack(own);
    const members = undo ? joined : own;
    if (
      members === undefined ||
      members.some(
        (slice) =>
          slice.kind !== (undo ? "served" : "fired") ||
          (!undo && !slice.row.released) ||
          (undo && !this.#sentBillOpen(slice.row)),
      )
    )
      return;
    this.sentLinePending = null;
    this.renderRoot.querySelector<WtDialog>("[data-sent-line-dialog]")!.closeAfter("saved");
    this.#requestServe(
      members[0]!.row,
      undo,
      sentWindowShare(own!, joined),
      members.length === 1 ? undefined : members.map((member) => member.row),
    );
  }

  /** Sends Change dish for the open row; false when nothing was sent. */
  #changeSentLine(
    pending: NonNullable<typeof this.sentLinePending>,
    detail: ModifierConfirmDetail,
  ): boolean {
    if (pending !== this.sentLinePending || !this.isConnected || this.busy || this.groupCommandBusy)
      return false;
    const members = this.#sentLineMembers();
    const lines = members === undefined ? undefined : this.#sentChangeLines(members);
    const seed = this.#sentChangeSeed;
    if (lines === undefined || seed?.pending !== pending) return false;
    const total = multiplyDecimal(
      decimal(members![0]!.row.quantity),
      decimal(String(members!.length)),
    );
    const [line, ...others] = [...lines].sort((a, b) => a.lineNo - b.lineNo) as [
      TabLine,
      ...TabLine[],
    ];
    const offered = offeredListsOf(seed.product);
    const patch: OrderLinePatch = {
      note: detail.note ?? null,
      portionLineNos: others.map((other) => other.lineNo),
    };
    // The server takes a row's total only as digits, so "3.0" goes as "3".
    const quantity = detail.quantity === undefined ? undefined : trimQuantity(detail.quantity);
    if (quantity !== undefined && compareDecimal(decimal(quantity), total) !== 0)
      patch.quantity = quantity;
    const options = detail.options ?? [];
    if (
      offered.some((entry) => entry.kind === "options") &&
      !sameOptionSelections(options, seed.selection.options ?? [])
    )
      patch.options = options;
    const extras = toWireModifiers({ extras: detail.extras }).extras ?? [];
    if (offered.some((entry) => entry.kind === "extras")) patch.extras = extras;
    const change: ChangeLineDetail = {
      lineNo: line.lineNo,
      lineName: this.#nameForLine(line),
      patch,
      revision: this.revision,
      expectedEdit: this.billEdit,
      saleLine: {
        menuItemId: line.menuItemId ?? undefined,
        ...(line.parentProductId === null || line.productId === null
          ? {}
          : { variantId: line.productId }),
        quantity: quantity ?? line.quantity,
        options,
        extras,
        ...(detail.note ? { note: detail.note } : {}),
      },
    };
    this.#sentChangeAttempts.set(line.lineNo, { pending, selection: detail });
    this.sentLinePending = null;
    this.renderRoot.querySelector<WtDialog>("[data-sent-line-dialog]")!.closeAfter("saved");
    this.#dispatch("change-line", change);
    return true;
  }

  /** Reopens the window of the Change dish the app says was refused, and tells the app whether it
   * did: while another window is open, the change was not sent from here, or Sent does not show the
   * dish, the app's banner says it instead. Either way the app then drops it, so a screen drawn
   * afresh never says it again. */
  #reopenRefusedChange(): void {
    const refusal = this.changeRefusal;
    if (refusal === null) return;
    const attempt = this.#sentChangeAttempts.get(refusal.lineNo);
    this.#sentChangeAttempts.delete(refusal.lineNo);
    let shown = false;
    if (attempt !== undefined && this.sentLinePending === null) {
      const pending = { ...attempt.pending };
      this.sentLinePending = pending;
      shown = this.#sentLine() !== undefined;
      if (shown)
        this.sentChangeRefused = {
          pending,
          message: refusal.message,
          selection: attempt.selection,
        };
      else this.sentLinePending = null;
    }
    this.#dispatch("change-refusal-taken", { refusal, shown });
  }

  /** The open window's fields hold a change that another of its actions would throw away. */
  #sentChangeHeld(pending: NonNullable<typeof this.sentLinePending>): boolean {
    return this.sentChange?.pending === pending && this.sentChange.detail.changed;
  }

  /** Asks the window's leave question, as Close does, and runs `act` only on Discard. */
  #askSentChangeLeave(act: () => void): void {
    const picker = this.renderRoot.querySelector<TillModifierPicker>("[data-sent-change-fields]");
    if (picker === null) return;
    void picker.requestLeave("navigation").then((leave) => {
      if (leave) act();
    });
  }

  #sentBillOpen(row: CurrentOrderRow): boolean {
    const bill = this.bills.find((bill) => bill.workingOrderId === row.workingOrderId);
    return row.billStatus === "open" && (bill === undefined || bill.status === "open");
  }

  #sentOrderLine(slice: SentSlice): TabLine | undefined {
    if (
      !this.#sentBillOpen(slice.row) ||
      this.#draftStore?.editsLocked ||
      this.#draftStore?.sending
    )
      return;
    const line = this.#linesIndex().byNo.get(slice.row.lineNo);
    return line?.id === slice.row.lineId && line.parentLineNo == null ? line : undefined;
  }

  #canMoveSent(slice: SentSlice): boolean {
    const store = this.#draftStore;
    const locked = store instanceof DraftStore ? store.compositionLocked : store?.editsLocked;
    const line = this.lines.find((line) => line.id === slice.row.lineId);
    const bill = this.bills.find((bill) => bill.workingOrderId === slice.row.workingOrderId);
    return (
      slice.kind !== "cancelled_charged" &&
      (slice.row.billStatus === "open" || slice.row.billStatus === "placed") &&
      (bill === undefined || bill.status === "open" || bill.status === "placed") &&
      !locked &&
      !store?.sending &&
      (line === undefined ||
        (line.lineNo === slice.row.lineNo &&
          line.parentLineNo == null &&
          line.movable &&
          !isStarted(line))) &&
      slice.row.kitchen?.movable === true &&
      slice.row.kitchen.state === "queued"
    );
  }

  #canFireSent(slice: SentSlice): boolean {
    if (slice.kind !== "held") return false;
    const group = this.currentOrders?.groups.find((group) =>
      group.rows.some((row) => row.lineId === slice.row.lineId),
    );
    return (
      group !== undefined && this.groups.find((known) => known.id === group.id)?.state !== "fired"
    );
  }

  #canVoidSent(slice: SentSlice): boolean {
    const store = this.#draftStore;
    const locked = store instanceof DraftStore ? store.compositionLocked : store?.editsLocked;
    const bill = this.bills.find((bill) => bill.workingOrderId === slice.row.workingOrderId);
    return (
      slice.kind !== "cancelled_charged" &&
      !(
        slice.kind === "served" &&
        (slice.row.billStatus === "settled" || bill?.status === "settled")
      ) &&
      slice.row.billStatus !== "abandoned" &&
      bill?.status !== "abandoned" &&
      !locked &&
      !this.#draftStore?.sending
    );
  }

  /** What Comp… takes off the window's dish and its priced extras; undefined when the window may
   * not comp it or nothing on it still costs anything. A count of the cancelled portions comps
   * exactly those: the server's split moves cancelled portions first (`splitLineServiceState`).
   * A grouped cancelled row comps whole only, as the server takes part of a row from its portions
   * not cancelled (`takenPortions`). */
  #sentCompTarget(members: readonly SentSlice[]): AdjustTarget | undefined {
    const lines = members.map((member) => this.#sentOrderLine(member));
    const line = lines[0];
    if (line === undefined || lines.some((one) => one === undefined)) return;
    const zero = decimal("0");
    const priced = (target: AdjustTarget) => compareDecimal(decimal(target.total), zero) > 0;
    const target =
      members.length > 1
        ? rowAdjustTarget(lines as TabLine[], this.lines, this.#adjustName(line), (extra) =>
            this.#adjustName(extra),
          )
        : lineAdjustTarget(line, this.lines, this.#adjustName(line));
    if (!priced(target)) return;
    target.extras =
      members.length > 1
        ? target.extras!.filter(priced)
        : this.lines
            .filter((row) => row.parentLineNo === line.lineNo)
            .map((row) => lineAdjustTarget(row, this.lines, this.#adjustName(row)))
            .filter(priced);
    const slice = members[0]!;
    if (slice.kind === "cancelled_charged") {
      if (members.length > 1) target.unitTotal = null;
      else if (
        target.unitTotal !== null &&
        compareDecimal(decimal(slice.quantity), decimal(target.quantity!)) < 0
      )
        target.startCount = slice.quantity;
    }
    return target;
  }

  #actOnSentLine(
    pending: typeof this.sentLinePending,
    action: "fire" | "station" | "void" | "comp" | "void-served" | "comp-served",
    asked = false,
  ): void {
    if (
      pending === null ||
      pending !== this.sentLinePending ||
      !this.isConnected ||
      this.busy ||
      this.groupCommandBusy
    )
      return;
    if (!asked && this.#sentChangeHeld(pending)) {
      this.#askSentChangeLeave(() => this.#actOnSentLine(pending, action, true));
      return;
    }
    const apart = action === "void-served" || action === "comp-served";
    const own = this.#sentLineMembers();
    const members = apart ? this.#sentServedApart(own, this.#sentTakeBack(own)) : own;
    const slice = members?.[0];
    if (apart) action = action === "void-served" ? "void" : "comp";
    if (
      members === undefined ||
      slice === undefined ||
      (action === "fire" && !members.every((member) => this.#canFireSent(member))) ||
      (action === "station" && !members.every((member) => this.#canMoveSent(member))) ||
      (action === "void" && !this.#canVoidSent(slice)) ||
      (action === "comp" && this.#sentCompTarget(members) === undefined)
    )
      return;
    this.sentLinePending = null;
    this.renderRoot.querySelector<WtDialog>("[data-sent-line-dialog]")!.closeAfter("saved");
    const lineIds =
      members.length > 1 ? { lineIds: members.map((member) => member.row.lineId) } : {};
    if (action === "fire")
      this.#dispatch("fire-held-line", { lineId: slice.row.lineId, ...lineIds });
    else if (action === "comp")
      this.#dispatch("adjust", { kind: "comp", target: this.#sentCompTarget(members)! });
    else if (action === "void")
      this.#dispatch("cancel-item", { lineId: slice.row.lineId, ...lineIds });
    else
      this.#dispatch("move-station", {
        workingOrderId: slice.row.workingOrderId,
        lineId: slice.row.lineId,
        ...lineIds,
        name: slice.row.name,
        stationId: slice.row.kitchen!.stationId,
      });
  }

  /** `comp` and `canVoid`: whether the menu offers Comp… and Void…, which the footer offers
   * instead beside a refusal. */
  #sentLineMore(
    members: readonly SentSlice[] | undefined,
    comp: boolean,
    canVoid: boolean,
  ): TemplateResult | typeof nothing {
    const slice = members?.[0];
    if (members === undefined || slice === undefined) return nothing;
    const fire = members.every((member) => this.#canFireSent(member));
    const station = members.every((member) => this.#canMoveSent(member));
    const takeBack = this.#sentTakeBack(members);
    const unserve =
      takeBack !== undefined && takeBack.every((member) => this.#sentBillOpen(member.row));
    const apart = this.#sentServedApart(members, takeBack);
    const voidServed = apart !== undefined && this.#canVoidSent(apart[0]!);
    const compServed = apart !== undefined && this.#sentCompTarget(apart) !== undefined;
    if (!fire && !station && !unserve && !canVoid && !comp && !voidServed && !compServed)
      return nothing;
    const pending = this.sentLinePending;
    const disabled = this.busy || this.groupCommandBusy;
    return html`<wt-row-actions label=${t("shell.more")}>
      ${fire ? html`<wt-button icon="menu-fire" variant=${disabled ? "secondary" : "primary"} data-sent-line-fire ?disabled=${disabled} @click=${() => this.#actOnSentLine(pending, "fire")}>${t("table.destination_fire_now")}</wt-button>` : nothing}
      ${station ? html`<wt-button icon="menu-move" data-sent-line-station ?disabled=${disabled} @click=${() => this.#actOnSentLine(pending, "station")}>${t("table.move_station")}</wt-button>` : nothing}
      ${comp ? html`<wt-button icon="menu-discount" data-sent-line-comp ?disabled=${disabled} @click=${() => this.#actOnSentLine(pending, "comp")}>${t("comp.title")}</wt-button>` : nothing}
      ${compServed ? html`<wt-button icon="menu-discount" data-sent-line-comp-served ?disabled=${disabled} @click=${() => this.#actOnSentLine(pending, "comp-served")}>${t("table.comp_served")}</wt-button>` : nothing}
      ${unserve ? html`<wt-button icon="menu-undo" data-sent-line-unserve aria-label=${`${t("table.unserve")} · ${slice.row.name}`} ?disabled=${disabled} @click=${() => this.#serveFromSentLine(pending, true)}>${t("table.unserve")}</wt-button>` : nothing}
      ${rowActionTail(fire || station || comp || compServed || unserve, [
        canVoid
          ? html`<wt-button
              icon="menu-remove"
              data-sent-line-void
              ?disabled=${disabled}
              @click=${() => this.#actOnSentLine(pending, "void")}
              >${t("table.void_line")}</wt-button
            >`
          : nothing,
        voidServed
          ? html`<wt-button
              icon="menu-remove"
              data-sent-line-void-served
              ?disabled=${disabled}
              @click=${() => this.#actOnSentLine(pending, "void-served")}
              >${t("table.void_served")}</wt-button
            >`
          : nothing,
      ])}
    </wt-row-actions>`;
  }

  #sentBillLine(
    row: CurrentOrderRow,
    extra?: CurrentOrderRow["extras"][number],
  ): TabLine | undefined {
    return row.workingOrderId === this.orderId
      ? this.lines.find(
          (line) =>
            line.id === (extra?.lineId ?? row.lineId) &&
            (extra === undefined
              ? line.lineNo === row.lineNo && line.parentLineNo == null
              : line.parentLineNo === row.lineNo),
        )
      : undefined;
  }

  #sentDetails(
    row: CurrentOrderRow,
    extra?: CurrentOrderRow["extras"][number],
  ): TemplateResult | typeof nothing {
    const line = this.#sentBillLine(row, extra);
    if (line === undefined) return nothing;
    return html`${extra === undefined ? nothing : this.#nutrition(line)}${optionAnswers(line.optionSnapshots, { reads: "staff" }).map((answer) => html`<span class="modifier-answer">${answer}</span>`)}${extra === undefined ? nothing : this.#lineNote(line)}`;
  }

  /** A price shown in a sent dish's window; `amount` is already its portions'. `part` takes their
   * part of a whole line's list price, struck through only when the whole line has a price cut. */
  #sentPrice(
    row: CurrentOrderRow,
    amount: Decimal,
    extra?: CurrentOrderRow["extras"][number],
    part: (value: Decimal) => Decimal = (value) => value,
  ): TemplateResult {
    const line = this.#sentBillLine(row, extra);
    if (line?.listUnitPriceGross === undefined) return lineTotal(amount, amount);
    const listed = listedGross({ ...line, quantity: extra?.quantity ?? row.quantity });
    const cut = compareDecimal(listed, sentLineNet(row, extra)) !== 0;
    return lineTotal(cut ? part(listed) : amount, amount);
  }

  /** Whether Change dish would move the bill: another count, or other extras. What the server
   * charges for what a change adds depends on the dish's kitchen state and adjustments
   * (`applyLineEdits`), which the window does not know, so it shows no count or Total then. */
  #sentChangeMovesPrice(
    selection: Pick<ModifierChangeDetail, "quantity" | "extras">,
    shown: Decimal,
    before: LineSelection,
  ): boolean {
    if (selection.quantity !== undefined) {
      try {
        if (compareDecimal(decimal(selection.quantity), shown) !== 0) return true;
      } catch {
        return true;
      }
    }
    return !sameExtraSelections(selection.extras ?? [], before.extras ?? []);
  }

  #sentLineDialog(): TemplateResult {
    const pending = this.sentLinePending;
    const members = this.#sentLineMembers();
    const slice = members?.[0];
    const row = slice?.row;
    const count = members?.length ?? 1;
    // The window speaks for its row's portions; its actions take only `members`.
    const share = members && sentWindowShare(members, this.#sentTakeBack(members));
    const shownQuantity =
      row === undefined ? "0" : multiplyDecimal(decimal(row.quantity), decimal(String(count)));
    const disabled = this.busy || this.groupCommandBusy;
    const group =
      row === undefined
        ? undefined
        : this.currentOrders?.groups.find((group) =>
            group.rows.some(
              (member) =>
                member.lineId === row.lineId && member.workingOrderId === row.workingOrderId,
            ),
          );
    const servedInPart = share !== undefined && partlyServed(share);
    const station = this.stations.find((station) => station.id === row?.kitchen?.stationId);
    const changeLines =
      pending === null || members === undefined ? undefined : this.#sentChangeLines(members);
    const seed =
      changeLines === undefined ? undefined : this.#sentChangeSeedFor(pending!, changeLines);
    const change = this.sentChange?.pending === pending ? this.sentChange.detail : undefined;
    const changeReady = change?.savable === true && !disabled;
    const priceMoves =
      change?.changed === true &&
      this.#sentChangeMovesPrice(change, decimal(shownQuantity), seed!.selection);
    const refused =
      this.sentChangeRefused?.pending === pending ? this.sentChangeRefused : undefined;
    const voidable = slice !== undefined && this.#canVoidSent(slice);
    const compable = members !== undefined && this.#sentCompTarget(members) !== undefined;
    const refusedVoid = refused !== undefined && voidable;
    const refusedComp = refused !== undefined && compable;
    // More of a weighed dish is weighed on its own, so it goes in the New order.
    const weighed = changeLines !== undefined && (changeLines[0]!.unitPrecision ?? 0) > 0;
    const status =
      slice?.kind === "cancelled_charged"
        ? t("table.cancelled_charged")
        : slice?.kind === "held"
          ? t("table.group_held")
          : row === undefined
            ? nothing
            : this.#rowState(row);
    return html`<wt-dialog
      ${trackDialog()}
      data-sent-line-dialog
      .open=${row !== undefined}
      .heading=${t("table.sent_info")}
      .beforeClose=${seed === undefined ? undefined : this.#beforeSentLineClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget && !(event.currentTarget as WtDialog).open)
          this.sentLinePending = null;
      }}
    >
      ${
        row === undefined
          ? nothing
          : html`
              <p class="move-dish">
                ${row.name}${this.#nutrition(row)}${priceMoves || share === undefined ? nothing : ` ×${quantityText(share.quantity)}`}
                ${seed === undefined ? this.#sentDetails(row) : nothing}
                ${allergyMark(this.#allergy()?.snapshot ?? null, { kind: "working", id: row.lineId })}
              </p>
              ${lineNutrition(row.nutrition, row.sentAt !== undefined)}
              ${
                seed === undefined
                  ? nothing
                  : keyed(
                      seed,
                      html`<till-modifier-picker
                        data-sent-change-fields
                        inline
                        withNote
                        lineDetails
                        ?quantityReadOnly=${weighed}
                        .minQuantity=${weighed ? undefined : this.#displayQty(shownQuantity)}
                        .minQuantityMessage=${t("table.change_dish_lower")}
                        .draftParent=${this}
                        .product=${seed.product}
                        .quantity=${this.#displayQty(shownQuantity)}
                        .initialSelections=${seed.selection}
                        .restoredSelection=${refused?.selection}
                        .disabled=${disabled}
                        @wt-modifier-change=${(event: CustomEvent<ModifierChangeDetail>) => {
                          event.stopPropagation();
                          if (pending !== this.sentLinePending) return;
                          this.sentChange = { pending: pending!, detail: event.detail };
                          if (event.detail.changed) this.sentChangeOvertaken = null;
                        }}
                        @wt-modifier-confirm=${(event: CustomEvent<ModifierConfirmDetail>) => {
                          event.stopPropagation();
                          if (!this.#changeSentLine(pending!, event.detail)) event.preventDefault();
                        }}
                        ><wt-button
                          slot="min-quantity-action"
                          variant="secondary"
                          data-sent-change-void
                          ?disabled=${disabled}
                          @click=${() => this.#actOnSentLine(pending, "void")}
                          >${t("table.void_line")}</wt-button
                        ></till-modifier-picker
                      >`,
                    )
              }
              <div class="total-row">
                <span>${row.name}</span
                ><span class="amount" data-sent-line-amount
                  >${this.#sentPrice(row, share!.dish(row.extras.map((extra) => decimal(extra.netAmount))), undefined, share!.of)}</span
                >
              </div>
              ${row.extras.map((extra) => html`<div class="total-row" data-sent-extra=${extra.lineId}><span>${extra.name} ×${quantityText(extra.quantity)}${this.#sentDetails(row, extra)}</span><span class="amount">${this.#sentPrice(row, share!.of(decimal(extra.netAmount)), extra, share!.of)}</span></div>`)}
              ${row.note === null || seed !== undefined ? nothing : html`<p>${t("line.note.label")}: ${row.note}</p>`}
              ${this.#sentCourse(row.courseId, this.currentOrders?.retainedCourses.find((course) => course.id === row.courseId) ?? this.lines.find((line) => line.id === row.lineId && line.lineNo === row.lineNo)?.course)}
              <p data-sent-line-status>
                ${station === undefined ? nothing : html`${station.name} · `}${status}
              </p>
              ${group === undefined ? nothing : html`<p data-sent-line-origin>${this.#sentOf(group)}</p>`}
              ${servedInPart ? html`<p data-sent-line-served>${this.#servedOf(share!)}</p>` : nothing}
              ${
                priceMoves
                  ? nothing
                  : html`<div class="total-row">
                      <span>${t("label.total")}</span
                      ><span class="amount">${this.#money(share!.amount)}</span>
                    </div>`
              }
            `
      }
      <wt-form-actions
        slot="footer"
        .error=${
          change?.fixFields
            ? t("form.fix_fields")
            : (refused?.message ??
              (pending !== null && this.sentChangeOvertaken === pending
                ? t("held.changed_elsewhere")
                : ""))
        }
      >
        <wt-button
          slot="cancel"
          variant="secondary"
          data-sent-line-close
          @click=${(event: Event) => {
            if (seed === undefined) this.sentLinePending = null;
            else
              void (event.currentTarget as HTMLElement)
                .closest<WtDialog>("wt-dialog")!
                .requestClose("navigation");
          }}
          >${t("table.submitted_close")}</wt-button
        >
        ${seed === undefined ? nothing : html`<wt-button data-sent-change variant=${changeReady ? "primary" : "secondary"} ?disabled=${!changeReady} @click=${() => this.renderRoot.querySelector<TillModifierPicker>("[data-sent-change-fields]")?.confirm()}>${t("table.change_dish")}</wt-button>`}
        ${slice?.kind === "fired" && slice.row.released ? html`<wt-button data-sent-line-serve aria-label=${`${t("table.serve")} · ${slice.row.name}`} variant=${disabled ? "secondary" : "primary"} ?disabled=${disabled} @click=${() => this.#serveFromSentLine(pending, false)}>${t("table.serve")}</wt-button>` : nothing}
        ${refusedVoid ? html`<wt-button variant="secondary" data-sent-change-refused-void ?disabled=${disabled} @click=${() => this.#actOnSentLine(pending, "void")}>${t("table.void_line")}</wt-button>` : nothing}
        ${refusedComp ? html`<wt-button variant="secondary" data-sent-change-refused-comp ?disabled=${disabled} @click=${() => this.#actOnSentLine(pending, "comp")}>${t("comp.title")}</wt-button>` : nothing}
        ${this.#sentLineMore(members, compable && !refusedComp, voidable && !refusedVoid)}
      </wt-form-actions>
    </wt-dialog>`;
  }

  #retainedDraftPanel(): TemplateResult | typeof nothing {
    const candidate = this.retainedDraft;
    if (candidate === null) return nothing;
    return html`<section
      class="other-draft"
      data-draft-candidate
      aria-labelledby="draft-candidate-title"
    >
      <h3 class="other-draft-title" id="draft-candidate-title">${t("unsaved.message")}</h3>
      <ul class="other-draft-lines">
        ${candidate.lines.map((line) => html`<li class="other-draft-line" data-candidate-line>${this.#lineSummary(line, "other-draft-name")}</li>`)}
      </ul>
      <wt-button
        variant="secondary"
        data-candidate-discard
        ?disabled=${this.candidateReviewBusy}
        @click=${() => this.#dispatch("resolve-draft-candidate", { candidate, apply: false })}
        >${t("unsaved.discard")}</wt-button
      >
      <wt-button
        variant=${this.candidateReviewAllowed ? "primary" : "secondary"}
        data-candidate-apply
        ?disabled=${!this.candidateReviewAllowed || this.candidateReviewBusy}
        @click=${() => this.#dispatch("resolve-draft-candidate", { candidate, apply: true })}
        >${t("basket_refresh.confirm")}</wt-button
      >
    </section>`;
  }

  /** Read-only: nothing in a panel changes or sends another person's lines but taking them over. */
  #otherDraftPanels(draft: WorkingOrderStore): TemplateResult[] {
    const busy = draft.sending || this.takeOverSent !== null;
    return this.otherDrafts.map((other, index) => {
      const title = other.takenFromYou
        ? named(other.ownerName, t("table.draft_taken_by"), t("table.draft_taken_by_unnamed"))
        : named(other.ownerName, t("table.others_draft"), t("table.others_draft_unnamed"));
      return html`<section
        class="other-draft"
        data-other-draft=${other.id}
        aria-labelledby=${`other-draft-${index}`}
      >
        <h3 class="other-draft-title" id=${`other-draft-${index}`}>${title}</h3>
        <ul class="other-draft-lines">
          ${other.lines.map(
            (line) =>
              html`<li class="other-draft-line" data-other-draft-line>
                ${this.#lineSummary(line, "other-draft-name")}
              </li>`,
          )}
        </ul>
        <wt-button
          variant="secondary"
          data-take-over=${other.id}
          aria-label=${`${t("table.take_over")} · ${title}`}
          ?disabled=${busy}
          @click=${() => (this.takeOverPending = other)}
        >
          ${t("table.take_over")}
        </wt-button>
      </section>`;
    });
  }

  #takeOverDialog(): TemplateResult {
    const other = this.takeOverPending;
    const name = other?.ownerName ?? "";
    return html`<wt-dialog
      ${trackDialog()}
      class="take-over-dialog"
      data-take-over-dialog
      .open=${other !== null}
      .dismissible=${this.takeOverSent === null}
      .heading=${named(name, t("table.take_over_title"), t("table.take_over_title_unnamed"))}
      @wt-close=${() => void this.#takeOverClosed()}
    >
      <p data-take-over-body>
        ${named(name, t("table.take_over_body"), t("table.take_over_body_unnamed"))}
      </p>
      <div slot="footer" class="cancel-actions">
        <wt-button
          variant="secondary"
          data-take-over-cancel
          ?disabled=${this.takeOverSent !== null}
          @click=${() => (this.takeOverPending = null)}
        >
          ${t("action.cancel")}
        </wt-button>
        <wt-button
          variant="primary"
          data-take-over-confirm
          ?disabled=${this.takeOverSent !== null}
          @click=${() => this.#confirmTakeOver()}
        >
          ${t("table.take_over_confirm")}
        </wt-button>
      </div>
    </wt-dialog>`;
  }

  /** Once answered, focus goes to the draft's Take over when the draft is still there, and
   * otherwise to the person's own order, which now holds it. */
  async #takeOverClosed(): Promise<void> {
    this.takeOverPending = null;
    const taken = this.#takeOverAnswered;
    this.#takeOverAnswered = undefined;
    if (taken === undefined) return;
    await this.updateComplete;
    if (taken.billId !== undefined) {
      await this.renderRoot
        .querySelector<TillSplitPicker>("till-split-picker")
        ?.focusBill(taken.billId);
      // The refused line is at the foot, which the bill's row can leave below the window.
      if (this.splitTakeOverMessage !== null)
        this.renderRoot
          .querySelector("[data-split-pick] wt-form-actions")
          ?.scrollIntoView({ block: "nearest" });
      return;
    }
    const still = this.otherDrafts.some((other) => other.id === taken.id);
    this.renderRoot
      .querySelector<HTMLElement>(still ? `[data-take-over="${taken.id}"]` : "#draft-title")
      ?.focus();
  }

  /** One request per press: Confirm stays off until the app says this one has answered. */
  #confirmTakeOver(): void {
    const other = this.takeOverPending;
    if (other === null || this.takeOverSent !== null) return;
    this.takeOverSent = this.takeOversAnswered;
    const detail: TakeOverDraftDetail = {
      draftId: other.id,
      revision: other.revision,
      ...(other.billId === undefined
        ? {}
        : {
            billId: other.billId,
            ...(this.#splitPrompt === undefined ? {} : { prompt: this.#splitPrompt }),
          }),
    };
    this.#dispatch("take-over-draft", detail);
  }

  #menuFoot(store: WorkingOrderStore): TemplateResult {
    const lines = store.lines;
    const amount = this.#money(panelTotal("0.00", lines, this.#setMenuPrices(lines)));
    return menuSheetFoot(newOrderItems(lines), amount, () => void this.#showOrder());
  }

  #lastAdded(store: WorkingOrderStore): TemplateResult | typeof nothing {
    return store.lastAdded === undefined
      ? nothing
      : html`<till-last-added
          .store=${store}
          @open-line-details=${(event: CustomEvent<{ line: OrderLine }>) => void this.#openLastAdded(store, event.detail.line)}
        ></till-last-added>`;
  }

  async #openLastAdded(store: WorkingOrderStore, line: OrderLine): Promise<void> {
    if (
      store !== this.#draftStore ||
      store.lastAdded !== line ||
      store.sending ||
      store.editsLocked
    )
      return;
    const generation = store.loadGeneration;
    if (this.view !== "order") await this.#showOrder();
    await this.updateComplete;
    if (
      store !== this.#draftStore ||
      generation !== store.loadGeneration ||
      store.lastAdded !== line ||
      store.sending ||
      store.editsLocked
    )
      return;
    const index = store.lines.indexOf(line);
    const basket = [...this.renderRoot.querySelectorAll<TillBasket>("till-basket")].find(
      (basket) =>
        basket.store === store &&
        (basket.lineIndexes === undefined || basket.lineIndexes.includes(index)),
    );
    if (basket === undefined) return;
    await basket.updateComplete;
    if (
      store === this.#draftStore &&
      generation === store.loadGeneration &&
      store.lastAdded === line
    )
      basket.openLineDetails(line);
  }

  /** A line's name and quantity, its staff answers, its extras and its note. A dish or pick the
   * table's offers no longer hold has no name to show, so it reads as not offered. */
  #lineSummary(line: OrderLine, nameClass: string): TemplateResult {
    const name = shownName(line.product);
    const quantity = formatDecimalInput(this.#displayQty(line.quantity), currentLocale());
    return html`<span class=${nameClass}
        >${name}${this.#nutrition(line)}${this.#draftAllergyMark(line)} ×${quantity}</span
      >
      ${optionAnswers(line.optionSnapshots, { reads: "staff" }).map(
        (answer) => html`<span class="modifier-answer">${answer}</span>`,
      )}
      ${(line.extras ?? []).map((extra) => {
        const extraName = extra.name || t("basket.not_offered");
        return html`<span class="modifier-answer"
          >${extra.quantity > 1 ? `${extraName} ×${extra.quantity}` : extraName}</span
        >`;
      })}
      ${
        line.note === undefined
          ? nothing
          : html`<span class="line-note">${t("line.note.label")}: ${line.note}</span>`
      }`;
  }

  async #revealTakeOver(): Promise<void> {
    if (!this.wide && this.view !== "order") await this.#showOrder();
    await this.updateComplete;
    this.renderRoot
      .querySelector<HTMLElement>("[data-take-over]")
      ?.scrollIntoView({ block: "nearest" });
  }

  async #showOrder(above?: number): Promise<void> {
    if (this.view === "order") return;
    const scroller = scrollAreaOf(this);
    this.#browsingAbove = above ?? this.#menuAbove(this.#sheetBody() ?? scroller);
    const focused = (this.renderRoot as ShadowRoot).activeElement;
    this.view = "order";
    scroller.scrollTop = 0;
    await this.updateComplete;
    this.#clearOrderTopOfDock();
    this.#revealLastNewRow();
    // The control that opened Order can be hidden with Menu; focus would then fall to the page.
    if (focused !== null && !focused.checkVisibility())
      this.renderRoot
        .querySelector<HTMLElement>("[data-view=order]")
        ?.focus({ preventScroll: true });
  }

  #clearTopDue = false;

  /** The sent rows draw after the screen does, and only then have their height. */
  async #clearOrderTopOnceDrawn(): Promise<void> {
    await this.renderRoot.querySelector<LitElement>("till-sent-orders")?.updateComplete;
    if (this.view === "order") this.#clearOrderTopOfDock();
  }

  /** Where the dock would cover the order's first row, Order opens with the switch at the top of
   * the scroll area rather than at the screen's top. */
  #clearOrderTopOfDock(): void {
    const dock = this.renderRoot.querySelector("[data-order-dock]");
    const first = this.renderRoot.querySelector("[data-draft-pane]")?.firstElementChild;
    const firstBox = first?.matches(".set-menu-courses") ? first.firstElementChild : first;
    const toggle = this.renderRoot.querySelector("[data-view-switch]");
    if (dock === null || firstBox == null || toggle === null) return;
    if (firstBox.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top) return;
    const scroller = scrollAreaOf(this);
    scroller.scrollTop += toggle.getBoundingClientRect().top - areaTop(scroller);
  }

  /** Order opens on the dishes just added: the New order's last row is scrolled clear of the bar
   * stuck at the foot (a handheld's dock, otherwise the draft bar), as far as the switch can rise to
   * the top of the scroll area and no further. */
  #revealLastNewRow(): void {
    const dock =
      this.renderRoot.querySelector("[data-order-dock]") ??
      this.renderRoot.querySelector("[data-draft-pane] .draft-bar");
    const toggle = this.renderRoot.querySelector("[data-view-switch]");
    const baskets = this.renderRoot.querySelectorAll("[data-draft-pane] till-basket");
    const entries = baskets[baskets.length - 1]?.shadowRoot?.querySelectorAll("[part~=entry]");
    const last = entries?.[entries.length - 1];
    if (dock === null || toggle === null || last === undefined) return;
    const scroller = scrollAreaOf(this);
    const below = last.getBoundingClientRect().bottom - dock.getBoundingClientRect().top;
    const room = toggle.getBoundingClientRect().top - areaTop(scroller);
    if (below > 0 && room > 0) scroller.scrollTop += Math.min(below, room);
  }

  async #showMenu(): Promise<void> {
    if (this.view === "menu") return;
    const above = this.#browsingAbove;
    this.#browsingAbove = undefined;
    const from = scrollAreaOf(this);
    this.view = "menu";
    await this.updateComplete;
    if (this.#carryBrowsingScroll({ above, from }))
      this.renderRoot
        .querySelector<HTMLElement>("[data-menu-sheet]")
        ?.focus({ preventScroll: true });
  }

  /** Narrow, the sheet's body scrolls the menu; side by side, the page does, with the screen's head
   * above the menu. Puts the menu's top `above` over the top of what now scrolls it, or the scroll
   * at its start when the menu's top was below it. Returns whether the sheet scrolls it. */
  #carryBrowsingScroll({ above, from }: { above?: number; from: Element }): boolean {
    const body = this.#sheetBody();
    if (body !== undefined) from.scrollTop = 0;
    const scroller = body ?? scrollAreaOf(this);
    const now = this.#menuAbove(scroller);
    if (above !== undefined && now !== undefined)
      scroller.scrollTop = above <= 0 ? 0 : Math.max(0, scroller.scrollTop + above - now);
    return body !== undefined;
  }

  /** How far the menu's top sits above the top of what `scroller` shows. */
  #menuAbove(scroller: Element): number | undefined {
    const menu = this.renderRoot.querySelector("till-menu-browser");
    return menu === null ? undefined : areaTop(scroller) - menu.getBoundingClientRect().top;
  }

  #sheetBody(): HTMLElement | undefined {
    const sheet = this.renderRoot.querySelector("[data-menu-sheet]:not([hidden])");
    return sheet?.shadowRoot?.querySelector<HTMLElement>(".body") ?? undefined;
  }

  #servicePeriod() {
    return servicePeriod(this.service, this.departmentName, this.zoneName, this.receiptEquipment);
  }

  #gridBody(draft: WorkingOrderStore): TemplateResult | typeof nothing {
    if (this.service === null || this.service?.open === false) return nothing;
    if (!this.menus.some((menu) => menu.orderable))
      return html`<p role="status" data-last-orders-ended>${t("menu.last_orders_ended")}</p>
        ${this.setMenuCopies.length === 0 ? nothing : keyed(this.orderId, this.#menuBrowser(draft))}`;
    return html`${keyed(this.orderId, this.#menuBrowser(draft))}`;
  }

  #roundControl(draft: WorkingOrderStore): TemplateResult {
    return html`${
        draft.sending
          ? html`<p class="round-sending" role="status" data-round-sending>
              ${
                this.takeOverSent !== null
                  ? t("table.taking_over")
                  : draft.busyAction === "split"
                    ? t("table.split_group_line")
                    : draft.busyAction === "cancel"
                      ? t("adjust.cancel_title")
                      : t("table.round_sending")
              }
            </p>`
          : nothing
      }
      <div data-round-controls ?inert=${draft.sending}>
        <div class="round-bar">
          ${keyed(
            this.orderId,
            draft.lineCount === 0
              ? html`<till-basket
                  .hideKitchenNote=${true}
                  .store=${draft}
                  .revealAdded=${this.wide || this.view === "order"}
                ></till-basket>`
              : this.#draftSections(draft),
          )}
          ${
            this.#footFixed() || (this.handheld && !this.wide && draft.lineCount === 0)
              ? nothing
              : this.#draftBar(draft)
          }
          ${this.#draftMoveDialog(draft)}
          <wt-button
            data-discard-draft
            variant="secondary"
            ?disabled=${draft.lineCount === 0 || draft.sending || draft.editsLocked || this.groupCommandBusy}
            @click=${() => this.dispatchEvent(new CustomEvent("discard-draft", { bubbles: true, composed: true }))}
            >${t("held.discard")}</wt-button
          >
        </div>
      </div>`;
  }

  /** Notices that can arrive while Menu is up: drawn in the menu sheet's header then, since the
   * sheet covers the screen's head. */
  #notices(): TemplateResult | typeof nothing {
    const problem = this.#printProblem();
    if (this.billGone === null && problem === nothing) return nothing;
    return html`${
      this.billGone === null
        ? nothing
        : html`<p class="bill-gone" role="status" data-bill-gone>${this.billGone}</p>`
    }
    ${problem}`;
  }

  #printProblem(): TemplateResult | typeof nothing {
    if (this.printProblems.length === 0) return nothing;
    const sent = this.printProblems.filter((problem) =>
      this.reprintSent.includes(problem.workingOrderId),
    );
    const waiting = this.printProblems.filter((problem) => !sent.includes(problem));
    const stations = (problems: PrintProblem[]) =>
      [...new Set(problems.map((problem) => problem.stationName))].join(", ");
    const bills = [...new Set(waiting.map((problem) => problem.workingOrderId))];
    return html`<div class="print-problem" role="status" data-print-problem>
      <p class="print-problem-text">
        <span class="print-problem-title">${t("table.print_problem")}</span>
        ${
          waiting.length === 0
            ? nothing
            : html`<span class="print-problem-line">
                ${t("table.print_problem_detail").replace("{stations}", () => stations(waiting))}
              </span>`
        }
        ${
          sent.length === 0
            ? nothing
            : html`<span class="print-problem-line" data-print-problem-sent>
                ${t("table.print_problem_sent").replace("{stations}", () => stations(sent))}
              </span>`
        }
      </p>
      ${
        waiting.length === 0
          ? nothing
          : html`<wt-button
              variant="secondary"
              data-print-problem-reprint
              @click=${() => this.#dispatch("reprint-kitchen-tickets", { workingOrderIds: bills })}
            >
              ${t("table.print_problem_reprint")}
            </wt-button>`
      }
    </div>`;
  }

  #draftLayout(store: WorkingOrderStore): LayoutGroup[] {
    return draftLayout({
      lines: store.lines,
      courses: this.courses,
      groups: this.groups,
      locale: currentLocale(),
      nextDisplayNumber: Math.max(0, ...this.groups.map((group) => group.displayNumber)) + 1,
    });
  }

  #draftGroupName(group: LayoutGroup): string {
    const target =
      group.kind === "join" ? this.groups.find((held) => held.id === group.groupId) : undefined;
    const number =
      target === undefined ? String(group.displayNumber ?? "?") : groupNumberText(target);
    const name =
      group.kind === "fire"
        ? t("table.destination_fire_now")
        : t(group.kind === "join" ? "table.draft_joins_group" : "table.group_n").replace(
            "{n}",
            () => number,
          );
    return [name, ...group.courseNames].join(" · ");
  }

  #draftGroupMenu(store: WorkingOrderStore, group: LayoutGroup) {
    const slots = this.#draftLayout(store).filter((group) => group.kind === "new");
    const index = slots.findIndex((slot) => slot.key === group.key);
    if (index < 0 || slots.length < 2 || store.editsLocked) return nothing;
    const epoch = this.#draftEpoch;
    const scope = this.#draftArrangementScope();
    const groups = this.#draftDragGroups();
    const api = this.api;
    const move = (by: number) => {
      if (
        !this.#canDragDraft(store) ||
        epoch !== this.#draftEpoch ||
        scope !== this.#draftArrangementScope() ||
        groups !== this.#draftDragGroups() ||
        api !== this.api
      )
        return;
      const target = slots[index + by];
      if (target !== undefined) store.moveSlot(group.slot!, target.slot!);
    };
    return keyed(
      JSON.stringify([epoch, scope, groups]),
      html`<wt-row-actions
        data-draft-group-more=${group.key}
        label=${`${t("shell.more")} · ${this.#draftGroupName(group)}`}
        align="end"
      >
        ${
          index === 0
            ? nothing
            : html`<wt-button
                icon="menu-up"
                data-draft-earlier
                ?disabled=${!this.#canDragDraft(store)}
                @click=${() => move(-1)}
                >${t("table.group_earlier")}</wt-button
              >`
        }
        ${
          index === slots.length - 1
            ? nothing
            : html`<wt-button
                icon="menu-down"
                data-draft-later
                ?disabled=${!this.#canDragDraft(store)}
                @click=${() => move(1)}
                >${t("table.group_later")}</wt-button
              >`
        }
      </wt-row-actions>`,
    );
  }

  #draftSections(store: WorkingOrderStore): TemplateResult {
    return html`<div
      class="draft-sections"
      data-draft-sections
      ?data-draft-drag-active=${this.draftDragging}
    >
      ${repeat(
        this.#draftLayout(store),
        (group) => group.key,
        (group) => {
          const indexes = group.sections.flatMap((section) => section.indexes);
          const selected = indexes.filter((index) =>
            this.#selected.has(store.lines[index]!),
          ).length;
          const checked = selected === 0 ? "false" : selected === indexes.length ? "true" : "mixed";
          const name = this.#draftGroupName(group);
          return html`${group.kind === "fire" ? nothing : html`<div class="draft-drop-gap" data-draft-gap=${group.key} aria-hidden="true"></div>`}
            <section class="draft-group" data-draft-group=${group.key} aria-label=${name}>
              <h3
                class="draft-group-name"
                data-draft-group-name
                data-draft-drag-heading=${group.kind === "new" ? group.key : nothing}
                @contextmenu=${group.kind === "new" ? preventTouchContextMenu : nothing}
                ?data-draft-dragging=${this.draftDragging && this.#draftPress?.group?.key === group.key}
              >
                ${
                  store.editsLocked
                    ? name
                    : html`<button
                        type="button"
                        class="option draft-group-select"
                        role="checkbox"
                        data-draft-group-select=${group.key}
                        aria-checked=${checked}
                        ?disabled=${store.sending || this.groupCommandBusy}
                        @click=${() => {
                          if (store.editsLocked || store.sending || this.groupCommandBusy) return;
                          for (const index of indexes) {
                            const line = store.lines[index]!;
                            if (checked === "true") this.#selected.delete(line);
                            else this.#selected.add(line);
                          }
                          this.requestUpdate();
                        }}
                      >
                        <span aria-hidden="true"
                          >${checked === "true" ? "☑" : checked === "mixed" ? "▣" : "☐"}</span
                        >
                        ${name}
                      </button>`
                }
                ${this.#draftGroupMenu(store, group)}
              </h3>
              ${repeat(
                group.sections,
                (section) => section.course?.id ?? "",
                (section) =>
                  html`<section
                    class="draft-section"
                    data-draft-section=${section.course?.id ?? ""}
                  >
                    ${
                      section.heading && section.course !== null
                        ? html`<h4 class="draft-section-name">${section.course.name}</h4>`
                        : nothing
                    }
                    <till-basket
                      .hideKitchenNote=${true}
                      .lineDetails=${true}
                      .compactRows=${true}
                      .draftParent=${this}
                      .courses=${this.courses}
                      .orderInFlight=${this.groupCommandBusy}
                      .openedLine=${this.#openRow.line(store)}
                      .draggedLines=${this.draftDragging && this.#draftPress?.group === undefined ? this.#draftPress?.chosen : undefined}
                      stacked
                      .store=${store}
                      .revealAdded=${this.wide || this.view === "order"}
                      .lineIndexes=${section.indexes}
                      .coursePrices=${this.#setMenuDisplay?.draft}
                    >
                      ${section.indexes.map((index) => this.#draftLine(store, store.lines[index]!, index))}
                    </till-basket>
                  </section>`,
              )}
            </section>`;
        },
      )}
      <div class="draft-drop-gap" data-draft-gap="end" aria-hidden="true"></div>
    </div>`;
  }

  #draftLine(
    store: WorkingOrderStore,
    line: OrderLine,
    index: number,
  ): TemplateResult | typeof nothing {
    const scope = this.#draftArrangementScope();
    const api = this.api;
    const current = () =>
      this.#canEditDraftLine(store, line) &&
      !this.busy &&
      scope === this.#draftArrangementScope() &&
      api === this.api;
    const selected = this.#selected.has(line);
    const isFlagged = flagged(line);
    const tools = [
      ...(isFlagged ? [this.#flagChoice(store, line, index)] : []),
      this.#draftRoutingWarning(store, line, index, true),
    ];
    const mark = this.#draftAllergyMark(line);
    const guest = this.#draftAllergyGuest(line);
    const marked = mark === nothing ? nothing : html`<span slot=${`mark-${index}`}>${mark}</span>`;
    if (store.editsLocked) return marked;
    return html`${draftFamilyHeader(store, line, index, current, () => this.#foldDraftFamily(store, line))}
      <button
        slot=${`lead-${index}`}
        type="button"
        class="draft-row-select"
        data-draft-select=${index}
        role="checkbox"
        aria-label=${draftSelectLabel(line, guest)}
        @contextmenu=${preventTouchContextMenu}
        aria-checked=${selected}
        ?disabled=${store.editsLocked || store.sending}
        @click=${() => {
          if (!store.editsLocked && !store.sending) this.#toggleSelected(line);
        }}
      >
        ${draftSelectBox(selected)}
      </button>
      ${marked} ${draftSplitArrow(line, index, current, () => this.#splitDraftLine(store, line))}
      ${this.#openRow.controls(store, line, index, {
        allowed: this.#canEditDraftLine(store, line),
        run: () => void this.#removeDraftLines(store, [line]),
      })}
      ${
        tools.length === 0
          ? nothing
          : html`<div slot=${`detail-${index}`} class="draft-line-tools" data-draft-line-details>
              ${tools}
            </div>`
      }
      ${isFlagged ? html`<span slot=${`after-${index}`} data-flag-warning aria-hidden="true">⚠</span>` : nothing}
      ${this.#draftRoutingWarning(store, line, index)}`;
  }

  #draftRoutingWarning(
    store: WorkingOrderStore,
    line: OrderLine,
    index: number,
    detail = false,
  ): TemplateResult | typeof nothing {
    const routing = this.#routingRows.get(line);
    if (routing === undefined || line.makeAt !== undefined) return nothing;
    if (!detail)
      return html`<div
        slot=${`after-${index}`}
        class="draft-routing-warning"
        data-draft-routing-warning
      >
        <span aria-hidden="true">⚠</span>
        ${t(routing.row.why === "closed" ? "dead_end.closed" : "dead_end.disabled").replace("{station}", () => routing.row.stationName)}
      </div>`;
    const current = () =>
      this.isConnected &&
      store === this.#draftStore &&
      this.#routingRows.get(line) === routing &&
      store.lines.includes(line) &&
      !store.editsLocked &&
      !store.sending &&
      !this.groupCommandBusy;
    return html`<div class="draft-routing-detail" data-draft-routing-detail>
      <span aria-hidden="true">⚠</span>
      <till-dead-ends-section
        .answer=${{ sends: true, deadEnds: [{ ...routing.row, key: String(index), quantity: line.quantity }], stations: routing.stations }}
        .allowRemove=${true}
        ?inert=${store.sending || store.editsLocked || this.groupCommandBusy}
        @make-at=${(event: CustomEvent<{ key: string; stationId: string }>) => {
          event.stopPropagation();
          if (
            !current() ||
            !routing.stations.some((station) => station.id === event.detail.stationId)
          )
            return;
          store.setLineMakeAt(store.lines.indexOf(line), event.detail.stationId);
          this.#routingRows.delete(line);
          this.requestUpdate();
        }}
        @remove=${(event: Event) => {
          event.stopPropagation();
          if (!current()) return;
          store.removeLine(store.lines.indexOf(line));
          this.requestUpdate();
        }}
      ></till-dead-ends-section>
    </div>`;
  }

  #draftActionable(store: WorkingOrderStore): boolean {
    return this.isConnected && store === this.#draftStore && !this.groupCommandBusy;
  }

  #splitDraftLine(store: WorkingOrderStore, line: OrderLine): void {
    if (this.#draftActionable(store)) splitDraftLine(store, line);
  }

  #foldDraftFamily(store: WorkingOrderStore, line: OrderLine): void {
    if (this.#draftActionable(store) && foldDraftFamily(store, line, this.#selected))
      this.requestUpdate();
  }

  #flagChoice(store: WorkingOrderStore, line: OrderLine, index: number): TemplateResult {
    if (this.#kept.has(line.draftLineId ?? line))
      return html`<span class="flag-kept" data-flag-kept tabindex="-1"
        >${t("table.flag_kept")}</span
      >`;
    const name = shownName(line.product);
    const busy = !this.#canEditDraftLine(store, line);
    return html`<span class="flag-choice" role="group" aria-label=${name}>
      <wt-button
        variant="secondary"
        data-flag-remove=${index}
        aria-label=${`${t("action.remove")} · ${name}`}
        ?disabled=${busy}
        @click=${() => void this.#removeFlagged(store, line)}
      >
        ${t("action.remove")}
      </wt-button>
      <wt-button
        variant="secondary"
        data-flag-keep=${index}
        aria-label=${`${t("table.flag_keep")} · ${name}`}
        ?disabled=${busy}
        @click=${() => void this.#keepFlagged(store, line)}
      >
        ${t("table.flag_keep")}
      </wt-button>
    </span>`;
  }

  #canEditDraftLine(store: WorkingOrderStore, line: OrderLine): boolean {
    return (
      this.isConnected &&
      store === this.#draftStore &&
      store.lines.includes(line) &&
      !store.sending &&
      !store.editsLocked &&
      !this.groupCommandBusy &&
      this.takeOverSent === null &&
      (this.draftActionsAllowed ?? this.orderingAllowed)
    );
  }

  /** The line's row goes with it, so focus goes to the order's heading. */
  async #removeFlagged(store: WorkingOrderStore, line: OrderLine): Promise<void> {
    if (!this.#canEditDraftLine(store, line)) return;
    store.removeLine(store.lines.indexOf(line));
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("#draft-title")?.focus();
  }

  /** The replaced choice keeps focus inside the line window. */
  async #keepFlagged(store: WorkingOrderStore, line: OrderLine): Promise<void> {
    if (!this.#canEditDraftLine(store, line)) return;
    this.#kept.set(line.draftLineId ?? line, this.#flagKey(line));
    this.requestUpdate();
    await this.updateComplete;
    this.renderRoot
      .querySelector<HTMLElement>(`[slot="detail-${store.lines.indexOf(line)}"] [data-flag-kept]`)
      ?.focus();
  }

  #draftSendable(line: OrderLine): boolean {
    return (
      !flagged(line) && (this.#routingRows.get(line) === undefined || line.makeAt !== undefined)
    );
  }

  /** Whether it dispatched `submit-draft`. */
  #submitArrangement(store: WorkingOrderStore, selectedOnly: boolean): boolean {
    if (
      !this.isConnected ||
      store !== this.#draftStore ||
      store.sending ||
      store.editsLocked ||
      this.groupCommandBusy ||
      !(this.draftActionsAllowed ?? this.orderingAllowed)
    )
      return false;
    const lines = this.#draftLayout(store).flatMap((group) =>
      group.sections.flatMap((section) => section.indexes.map((index) => store.lines[index]!)),
    );
    const sendable = (index: number) => this.#draftSendable(lines[index]!);
    const groups = selectedOnly
      ? fireGroups(lines, this.#selectedIndexes(lines), sendable)
      : sendAllGroups(lines, this.groups, sendable);
    const indexes = groups.flatMap((group) => group.indexes);
    if (indexes.length === 0) return false;
    const sent = indexes.map((index) => lines[index]!);
    const positions = new Map(indexes.map((index, position) => [index, position]));
    const detail: SubmitDraftDetail = {
      lines: sent.map((line) => ({
        ...toWireProductIdentity(line.product),
        quantity: line.quantity,
        ...toWireLineExtras(line),
        ...toWireModifiers(line),
        ...(line.courseId === undefined ? {} : { courseId: line.courseId }),
      })),
      groups: groups.map(({ indexes, ...group }) => ({
        ...group,
        lineIndexes: indexes.map((index) => positions.get(index)!),
      })),
      store,
      sent,
      draft: this.#draftOf(store),
    };
    this.#dispatch("submit-draft", detail);
    return true;
  }

  #draftActionsBusy(store: WorkingOrderStore): boolean {
    return (
      store.sending ||
      store.editsLocked ||
      this.groupCommandBusy ||
      !(this.draftActionsAllowed ?? this.orderingAllowed)
    );
  }

  #draftBar(store: WorkingOrderStore): TemplateResult {
    const busy = this.#draftActionsBusy(store);
    const sendable = store.lines.filter((line) => this.#draftSendable(line));
    const button = (selectedOnly: boolean, key: StringKey, name: string) => {
      const disabled = busy || !sendable.some((line) => !selectedOnly || this.#selected.has(line));
      return html`<wt-button
        class="draft-action"
        data-draft-action=${name}
        variant=${disabled ? "secondary" : "primary"}
        size="lg"
        ?disabled=${disabled}
        @click=${() => this.#submitArrangement(store, selectedOnly)}
        >${t(key)}</wt-button
      >`;
    };
    return html`<div class="draft-bar" ?inert=${store.sending}>
      <div class="draft-edits">
        ${this.#draftMoveButton(store)}${this.#draftRemoveButton(store)}
      </div>
      <div class="draft-actions help-anchor" role="group" aria-label=${t("table.draft_actions")}>
        ${button(true, "table.group_fire", "fire-selected")}
        ${button(false, "table.draft_send_all", "send-all")}
        ${helpBadge("help.order.send", t("table.draft_actions"), {
          guide: "kitchen-service.after-period",
        })}
      </div>
    </div>`;
  }

  #draftMoveButton(store: WorkingOrderStore): TemplateResult {
    const disabled =
      !this.#canDragDraft(store) || !store.lines.some((line) => this.#selected.has(line));
    return html`<wt-button
      data-draft-move
      variant=${disabled ? "secondary" : "primary"}
      ?disabled=${disabled}
      @click=${() => {
        if (disabled || !this.#canDragDraft(store)) return;
        this.#draftMoveOpening = {
          scope: this.#draftArrangementScope(),
          groups: this.#draftDragGroups(),
          api: this.api,
          epoch: this.#draftEpoch,
          selected: store.lines.filter((line) => this.#selected.has(line)),
        };
        this.draftMoveStore = store;
      }}
      >${t("table.move_line")}</wt-button
    >`;
  }

  #draftRemoveButton(store: WorkingOrderStore): TemplateResult {
    const removable = () =>
      store.lines.filter((line) => this.#selected.has(line) && this.#canEditDraftLine(store, line));
    const disabled = removable().length === 0;
    return html`<wt-button
      data-draft-remove
      variant=${disabled ? "secondary" : "primary"}
      ?disabled=${disabled}
      @click=${() => void this.#removeDraftLines(store, removable())}
      >${t("action.remove")}</wt-button
    >`;
  }

  /** The draft bar's Remove, and an opened row's bin. */
  async #removeDraftLines(store: WorkingOrderStore, chosen: readonly OrderLine[]): Promise<void> {
    const lines = chosen.filter((line) => this.#canEditDraftLine(store, line));
    if (lines.length === 0) return;
    for (const line of lines.reverse()) {
      store.removeLine(store.lines.indexOf(line));
      this.#selected.delete(line);
    }
    this.requestUpdate();
    // The pressed Remove turns disabled, or the pressed bin leaves with its row, so focus goes to the order's heading.
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("#draft-title")?.focus();
  }

  #moveDraftSelection(
    store: WorkingOrderStore,
    target: Place | "new",
    opening: DraftMoveOpening | undefined,
  ): void {
    if (
      opening === undefined ||
      opening !== this.#draftMoveOpening ||
      !this.#canDragDraft(store) ||
      store !== this.draftMoveStore ||
      opening.scope !== this.#draftArrangementScope() ||
      opening.groups !== this.#draftDragGroups() ||
      opening.api !== this.api ||
      opening.epoch !== this.#draftEpoch
    )
      return;
    const indexes = [...this.#selectedIndexes(store.lines)];
    if (
      indexes.length === 0 ||
      indexes.length !== opening.selected.length ||
      indexes.some((index, at) => store.lines[index] !== opening.selected[at])
    )
      return;
    if (target === "new") {
      const layout = this.#draftLayout(store);
      const newlyHeld = layout.filter((group) => group.kind === "new");
      const anchorOf = (group: LayoutGroup): string | undefined => {
        const index = group.sections[0]!.indexes[0]!;
        const place = store.lines[index]!.place;
        return place?.kind === "new" ? place.afterGroupId : undefined;
      };
      const heldIds = new Set(this.#heldInOrder.map((group) => group.id));
      const inFiringOrder = [
        ...layout.filter((group) => group.kind === "fire"),
        ...this.#heldInOrder.flatMap((held) => [
          ...layout.filter((group) => group.groupId === held.id),
          ...newlyHeld.filter((group) => anchorOf(group) === held.id),
        ]),
        ...newlyHeld.filter((group) => !heldIds.has(anchorOf(group) ?? "")),
        ...layout.filter((group) => group.kind === "join" && !heldIds.has(group.groupId!)),
      ];
      const chosen = new Set(indexes);
      const source = inFiringOrder
        .reverse()
        .find((group) =>
          group.sections.some((section) => section.indexes.some((index) => chosen.has(index))),
        );
      if (source === undefined) return;
      const afterGroupId = source.kind === "join" ? source.groupId! : anchorOf(source);
      const slot =
        source.kind === "new"
          ? source.slot! + 1
          : source.kind === "fire"
            ? 1
            : (newlyHeld.find((group) => anchorOf(group) === afterGroupId)?.slot ??
              Math.max(0, ...newlyHeld.map((group) => group.slot!)) + 1);
      store.setLinePlaces(
        indexes,
        {
          kind: "new",
          slot,
          ...(afterGroupId === undefined ? {} : { afterGroupId }),
        },
        { from: slot },
      );
    } else {
      if (target.kind === "join" && !this.#heldGroupIds?.has(target.groupId)) return;
      if (
        target.kind === "new" &&
        !store.lines.some(
          ({ place }) =>
            place?.kind === "new" &&
            place.slot === target.slot &&
            place.afterGroupId === target.afterGroupId,
        )
      )
        return;
      store.setLinePlaces(indexes, target);
    }
    this.draftMoveStore = null;
    this.#draftMoveOpening = undefined;
  }

  #draftMoveDialog(store: WorkingOrderStore): TemplateResult {
    const opening = this.#draftMoveOpening;
    const layout = this.#draftLayout(store);
    const option = (key: string, label: string, place: Place | "new") =>
      html`<wt-button
        variant="secondary"
        data-draft-move-to=${key}
        @click=${() => this.#moveDraftSelection(store, place, opening)}
        >${label}</wt-button
      >`;
    return html`<wt-dialog
      ${trackDialog()}
      data-draft-move-dialog
      .heading=${t("table.move_line")}
      .open=${this.draftMoveStore === store && !store.editsLocked && !store.sending}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) {
          this.draftMoveStore = null;
          this.#draftMoveOpening = undefined;
        }
      }}
    >
      <div class="action-options">
        ${option("fire", t("table.destination_fire_now"), { kind: "fire" })}
        ${layout
          .filter((group) => group.kind === "new")
          .map((group) => {
            const place = store.lines[group.sections[0]!.indexes[0]!]!.place!;
            return option(group.key, this.#draftGroupName(group), place);
          })}
        ${this.#heldInOrder.map((group) =>
          option(
            `join:${group.id}`,
            t("table.draft_joins_group").replace("{n}", groupNumberText(group)),
            { kind: "join", groupId: group.id },
          ),
        )}
        ${option("new", `+ ${t("table.move_new_group")}`, "new")}
      </div>
      <wt-button
        slot="footer"
        variant="secondary"
        @click=${() => {
          this.draftMoveStore = null;
          this.#draftMoveOpening = undefined;
        }}
        >${t("action.back")}</wt-button
      >
    </wt-dialog>`;
  }

  #chargeable(): boolean {
    const shown = this.#shownBill;
    return this.paymentConfirmation !== undefined || shown === undefined || owing(shown);
  }

  /** An overpaid bill offers its excess back, or as a tip, rather than Pay. */
  #payOffered(): boolean {
    return this.canSettle && this.#chargeable() && overpaidOf(this.#balanceShown()) === null;
  }

  #billMoneyNotices(): TemplateResult {
    const balance = this.#balanceShown();
    return html`${beingPaidNotice(balance)}
    ${overpaidNotice({
      balance,
      // The server's keep-as-tip route needs `payment.take` (bill-payments-api.ts).
      tipsEnabled: this.tipsEnabled && this.takesPayment,
      busy: this.overpaidBusy,
      onGiveBack: (excess) => this.#dispatch("refund-excess", { excess }),
      onKeepAsTip: (overpaid) => this.#dispatch("keep-as-tip", { overpaid }),
    })}`;
  }

  #billHasUnsent(): boolean {
    return billHasUnsent(this.#draftStore, this.otherDrafts);
  }

  /** Whether a tap on `control` reopens a payment already sent on the bill on screen. The tender's
   * confirmation view, drawn for an unanswered whole payment, has no Cash or Card and reads no
   * quiet; while one is unanswered the handheld's Pay is drawn only on a presented bill
   * (`#paysOnSheet`), whose locked sheet it reopens. */
  #recovers(control: PayControl): boolean {
    if (control === "tender") return false;
    return this.billPaymentHeld || (control === "sheet" && this.paymentConfirmation !== undefined);
  }

  #payQuiet(control: PayControl): boolean {
    return this.#billHasUnsent() && !this.#recovers(control);
  }

  /** True, after saying why, when `control` is quiet and the tap must start nothing; a tap that
   * goes ahead takes down the sentence an earlier quiet tap showed. */
  #payQuietTap(control: PayControl): boolean {
    if (!this.#payQuiet(control)) {
      this.payUnsentFor = null;
      return false;
    }
    this.payUnsentFor = { billId: this.orderId };
    void this.#revealPayUnsent();
    return true;
  }

  /** The sentence ends the pay section, below the window when the control tapped is at its edge. */
  async #revealPayUnsent(): Promise<void> {
    await this.updateComplete;
    this.renderRoot
      .querySelector<HTMLElement>("[data-pay-unsent]")
      ?.scrollIntoView({ block: "nearest" });
  }

  #payUnsent(): TemplateResult | typeof nothing {
    if (this.payUnsentFor === null) return nothing;
    const shown = this.#shownBill;
    return html`<p class="pay-unsent" role="alert" data-pay-unsent>
      ${billUnsentText(shown === undefined ? undefined : billLabel(shown))}
    </p>`;
  }

  #paySection(): TemplateResult {
    const shown = this.#shownBill;
    const partlyPaid =
      this.paymentConfirmation === undefined &&
      shown !== undefined &&
      paidInPart(shown) &&
      !canCloseRefundedZeroBill(shown, this.#balanceShown())
        ? shown
        : undefined;
    const sheet = this.#paysOnSheet(shown);
    if (partlyPaid === undefined && !sheet)
      return html`<section
        class="pay"
        @confirm-payment=${(event: Event) => this.#onTenderConfirm(event)}
        @pay-quiet-tap=${(event: Event) => {
          event.stopPropagation();
          this.#payQuietTap("tender");
        }}
      >
        <h2>${t("table.pay_title")}</h2>
        <till-tender-pay
          .store=${this.#payStore}
          .sendingTender=${this.sendingTender}
          .busy=${this.busy}
          .takesCash=${this.takesCash}
          .fullInvoices=${this.fullInvoices}
          .parks=${false}
          .invoices=${false}
          .payQuiet=${this.#payQuiet("tender")}
          .asksGuests=${shown?.invoiceType !== "F1"}
          .receiptGuests=${defaultReceiptGuestCount(this.party)}
          .confirmation=${this.paymentConfirmation}
        ></till-tender-pay>
        ${this.paymentConfirmation === undefined ? html`${this.#billChoices(shown)}` : nothing}
        ${this.#payUnsent()}
      </section>`;
    if (partlyPaid === undefined)
      return html`<section class="pay">
        <h2>${t("table.pay_title")}</h2>
        ${this.#paySheetButton(shown)}
        ${this.paymentConfirmation === undefined ? this.#billChoices(shown) : nothing}
        ${this.#payUnsent()}
      </section>`;
    const received = this.#balanceShown()?.received;
    return html`<section class="pay" data-bill-payments>
      <h2>${t("table.pay_title")}</h2>
      <p class="amount">
        ${t("table.bill_to_pay").replace("{amount}", () => this.#money(partlyPaid.outstanding))}
      </p>
      ${
        received === undefined
          ? nothing
          : html`<p data-bill-received>${t("bill_pay.received")}: ${this.#money(received)}</p>`
      }
      ${
        sheet
          ? html`${this.#paySheetButton(shown)} ${this.#billChoices(shown)}`
          : html`<wt-button
                variant=${this.#payQuiet("bill-pay") ? "secondary" : "primary"}
                data-pay-rest
                .disabled=${this.busy}
                @click=${() => {
                  if (!this.#payQuietTap("bill-pay"))
                    this.#payPart("contribution", partlyPaid.outstanding);
                }}
              >
                ${t("bill.pay_with_bill_payments")}
              </wt-button>
              ${this.#billChoices(shown)}`
      }
      ${this.#payUnsent()}
    </section>`;
  }

  /** A retained whole payment keeps its existing confirmation. Zero-total completion uses the
   * whole-sale path rather than creating a bill payment with no money, and only while the tender
   * would charge that zero too: its amount is the box's figure only for an open bill read at the
   * lines' revision ({@link openBillTotal}), and the lines' sum otherwise. */
  #paysOnSheet(shown: PartyBill | undefined): boolean {
    const zero = decimal("0");
    if (
      shown !== undefined &&
      ((!this.handheld &&
        compareDecimal(decimal(shown.total), zero) === 0 &&
        compareDecimal(this.#payStore!.total, zero) === 0) ||
        canCloseRefundedZeroBill(shown, this.#balanceShown()))
    )
      return false;
    if (this.paymentConfirmation !== undefined) return this.handheld && shown?.status === "placed";
    return shown === undefined || shown.status === "open" || shown.status === "placed";
  }

  #paySheetButton(shown: PartyBill | undefined): TemplateResult {
    return html`<wt-button
      variant=${
        this.#payQuiet("sheet") ||
        (!this.busy && this.#payStore!.lineCount === 0 && !this.#recovers("sheet"))
          ? "secondary"
          : "primary"
      }
      data-pay-sheet
      .disabled=${this.busy}
      @click=${() => {
        if (this.#payQuietTap("sheet")) return;
        // A printed bill takes part payments; the presented sheet takes the whole amount only.
        if (shown?.status === "placed" && shown.invoiceNumber === undefined)
          this.#dispatch("pay-presented", { workingOrderId: shown.workingOrderId });
        else this.#payPart("whole");
      }}
      >${t("action.pay")}</wt-button
    >`;
  }

  /** For a bill still owing: Full invoice while full invoices are on and no sale is filed, with the
   * saved full-invoice customer under it, and the receipt's language when several are offered. */
  #billChoices(bill: PartyBill | undefined): TemplateResult | typeof nothing {
    if (bill === undefined || !owing(bill)) return nothing;
    const invoice = this.fullInvoices && bill.invoiceNumber === undefined;
    if (!invoice && this.receiptLanguages.length < 2) return nothing;
    const target = { workingOrderId: bill.workingOrderId, revision: bill.revision };
    return html`<div class="bill-choices">
        ${
          invoice
            ? html`<wt-button
                variant="secondary"
                data-choose-bill-invoice
                .disabled=${this.busy}
                @click=${() => this.#dispatch("choose-bill-invoice", target)}
                >${t("invoice.full")}</wt-button
              >`
            : nothing
        }${
          this.receiptLanguages.length < 2
            ? nothing
            : html`<wt-button
                variant="secondary"
                data-choose-bill-language
                .disabled=${this.busy}
                @click=${() => this.#dispatch("choose-bill-receipt-language", target)}
                >${receiptLanguageLabel(
                  shownReceiptLanguage(bill.receiptLanguage, this.receiptLanguages),
                )}</wt-button
              >`
        }
      </div>
      ${
        invoice && bill.invoiceType === "F1" && bill.recipient !== null
          ? html`<p class="bill-invoice" data-invoice-choice>
              ${bill.recipient.legalName} · ${bill.recipient.taxId}
            </p>`
          : nothing
      }`;
  }

  /** The balance read, when it is the bill on screen's. */
  #balanceShown(): BillBalance | null {
    const balance = this.billBalance;
    return balance !== null && balance.workingOrderId === this.orderId ? balance : null;
  }

  #payPart(way: PayWay, amount?: string): void {
    const detail: BillPayDetail = {
      way,
      lines: payLines(this.lines, (line) => this.#nameForLine(line), this.#setMenus),
      ...(amount === undefined ? {} : { amount }),
    };
    this.#dispatch("bill-pay", detail);
  }

  #shownBills(): PartyBill[] {
    return shownBills(this.bills);
  }

  #billName(bill: PartyBill): string {
    return billName(this.party?.displayName ?? "", bill);
  }

  #money(amount: string): string {
    return formatMoney(decimal(amount), currentLocale());
  }

  /** Finish table's refusal while a bill is unpaid, naming the bill {@link finishBlocker} picks. */
  #finishRefusal(): TemplateResult | typeof nothing {
    if (this.party === null || !this.finishRefused) return nothing;
    const firstUnpaid = finishBlocker(this.#shownBills(), this.orderId);
    if (firstUnpaid !== undefined && overpaidOf(firstUnpaid) !== null) {
      const id = firstUnpaid.workingOrderId;
      return finishOverpaidRefusal(
        firstUnpaid,
        this.tipsEnabled && this.takesPayment,
        id === this.orderId
          ? undefined
          : () => this.#dispatch("take-payment", { workingOrderId: id }),
      );
    }
    return html`<div class="finish-refusal" role="alert" data-finish-refusal>
      <span>${codeMessage("party.bill_outstanding")}</span>
      <div class="finish-refusal-actions">
        ${
          firstUnpaid === undefined
            ? nothing
            : html`<wt-button
                  size="sm"
                  variant="primary"
                  data-take-payment
                  @click=${() =>
                    this.#dispatch("take-payment", { workingOrderId: firstUnpaid.workingOrderId })}
                >
                  ${t("table.take_payment")}
                </wt-button>
                ${
                  this.#printBillOffered(firstUnpaid)
                    ? html`<wt-button
                        size="sm"
                        data-print-bill
                        .disabled=${this.busy || this.billPrintPending}
                        @click=${() =>
                          this.#dispatch("end-meal", {
                            workingOrderId: firstUnpaid.workingOrderId,
                            showFirst: true,
                          })}
                      >
                        ${t("bill.print")}
                      </wt-button>`
                    : nothing
                }
                <span>${t("departure.finish_hint")}</span>`
        }
      </div>
    </div>`;
  }

  /** The till reads the dishes and the payments awaiting an answer of the bill on screen only. */
  #printBillOffered(bill: PartyBill): boolean {
    const onScreen = bill.workingOrderId === this.orderId;
    return printBillOffered(bill, {
      dishes: onScreen ? this.lines.length : undefined,
      paymentUnanswered:
        onScreen && (this.paymentConfirmation !== undefined || this.billPaymentHeld),
      printsReceipts: this.canPrintReceipt,
      takesPayment: this.takesPayment,
    });
  }

  /** Print the bill's answer: printed, or the dishes not yet served, with Mark served for those
   * the kitchen has, Cancel, which issues nothing, and Print anyway. */
  #mealEndOutcome(): TemplateResult | typeof nothing {
    const shown = this.mealEnd;
    if (shown === null) return nothing;
    if ("printed" in shown)
      return html`<p class="bill-printed" role="status" data-bill-printed>${t("bill.issued")}</p>`;
    const servable = servableDishes(shown.unserved, this.canMarkServed);
    const bill = this.bills.find((row) => row.workingOrderId === shown.workingOrderId);
    const notice =
      bill !== undefined && namesCustomer(bill)
        ? t("meal_end.unserved_full_invoice")
        : servable.length === 0
          ? t("meal_end.unserved_no_mark")
          : codeMessage("meal_end.unserved_dishes");
    return html`<div class="finish-refusal meal-end-unserved" role="alert" data-meal-end-unserved>
      <span>${notice}</span>
      <span>${t("meal_end.unserved_heading")}</span>
      <ul>
        ${shown.unserved.map((dish) => html`<li data-unserved-dish>${unservedDishText(dish)}</li>`)}
      </ul>
      <div class="finish-refusal-actions">
        ${
          servable.length === 0
            ? nothing
            : html`<wt-button
                size="sm"
                data-mark-served
                .disabled=${this.busy || this.groupCommandBusy || this.currentOrdersUnread}
                @click=${() => this.#markListedServed(servable)}
              >
                ${t("meal_end.mark_served")}
              </wt-button>`
        }
        <wt-button
          size="sm"
          variant="secondary"
          data-meal-end-cancel
          @click=${() => this.#dispatch("meal-end-declined", {})}
        >
          ${t("action.cancel")}
        </wt-button>
        <wt-button
          size="sm"
          variant="primary"
          data-print-anyway
          .disabled=${this.busy || this.billPrintPending}
          @click=${() =>
            this.#dispatch("end-meal", { workingOrderId: shown.workingOrderId, printAnyway: true })}
        >
          ${t("meal_end.print_anyway")}
        </wt-button>
      </div>
    </div>`;
  }

  #lineNote(line: TabLine): TemplateResult | typeof nothing {
    return line.note === null
      ? nothing
      : html`<span class="line-note">${t("line.note.label")}: ${line.note}</span>`;
  }

  #nutrition(line: OrderLine | { nutrition?: LineNutrition }) {
    if ("product" in line) {
      const served = asServedAllergens(line);
      return nutritionIcons(
        served.pending ? null : served.allergens,
        nutritionDietLabels(asServedDiet(line), line.product.dietaryDeclarations),
      );
    }
    return nutritionIcons(
      line.nutrition?.allergens,
      nutritionDietLabels(undefined, line.nutrition?.dietaryDeclarations),
    );
  }

  #sentOf(group: CurrentOrderGroup): TemplateResult {
    const time = clockTime(Date.parse(group.sentAt));
    const [withName, unnamed] =
      group.state === "held"
        ? (["table.group_held_since", "table.group_held_since_unnamed"] as const)
        : (["table.group_sent", "table.group_sent_unnamed"] as const);
    const at = (key: StringKey) => t(key).replace("{time}", () => time);
    return html`<span class="group-sent" data-group-sent
      >${named(group.sentBy ?? "", at(withName), at(unnamed))}</span
    >`;
  }

  /** What was recorded of a row, and nothing more: no kitchen item means no kitchen state. */
  #rowState(row: CurrentOrderRow): string | TemplateResult | typeof nothing {
    if (row.servedAt !== null) return t("table.row_served");
    if (!row.released) return t("table.group_held");
    if (row.firedAt === null && row.requestedAt !== null) return t("table.at_the_pass");
    const kitchen = row.kitchen;
    if (kitchen === null || kitchen.firedAt === null) return nothing;
    if (kitchen.state === "ready") return t("table.group_ready");
    if (kitchen.state === "preparing") return t("table.row_preparing");
    return html`<till-fired-ago .firedAt=${kitchen.firedAt} .now=${this.now}></till-fired-ago>`;
  }

  #servedOf({
    served,
    quantity,
  }: {
    served: Decimal | string;
    quantity: Decimal | string;
  }): string {
    return t("table.row_served_of")
      .replace("{served}", quantityText(served))
      .replace("{quantity}", quantityText(quantity));
  }

  /** The most a press can mark served (what is left), or take back (what is served). */
  #mostToServe(row: CurrentOrderRow, undo: boolean): Decimal {
    const served = decimal(row.servedQuantity);
    return decimal(
      trimQuantity(
        undo
          ? served
          : subtractDecimal(
              subtractDecimal(decimal(row.quantity), decimal(row.cancelledQuantity ?? "0")),
              served,
            ),
      ),
    );
  }

  /** The most a dialog can count: a grouped row's portions, or the row's own {@link #mostToServe}. */
  #serveMost(pending: NonNullable<typeof this.servePending>): Decimal {
    return pending.members === undefined
      ? this.#mostToServe(pending.row, pending.undo)
      : decimal(String(pending.members.length));
  }

  /** More than one whole unit, a grouped row's portions included, asks how many; anything else, a
   * weighed dish included, goes whole. */
  #requestServe(
    row: CurrentOrderRow,
    undo: boolean,
    shown: SentWindowCount,
    members?: readonly CurrentOrderRow[],
  ): void {
    if (this.#serveRefused()) return;
    if (undo && !this.#sentBillOpen(row)) return;
    this.#takeServeAuthority();
    const most =
      members === undefined ? this.#mostToServe(row, undo) : decimal(String(members.length));
    if (
      row.unitPrecision === 0 &&
      row.countsWholePortions !== false &&
      compareDecimal(most, decimal("1")) > 0
    ) {
      this.#openServeDialog({
        row,
        undo,
        count: most,
        shown,
        ...(members === undefined ? {} : { members }),
      });
      return;
    }
    this.#sendServe(row, undo, most);
  }

  /** No serve is sent while another command is out or the dishes on the table are unread. */
  #serveRefused(): boolean {
    return !this.isConnected || this.busy || this.groupCommandBusy || this.currentOrdersUnread;
  }

  /** Mark served in Print the bill's not-served list: the listed dishes the kitchen has, as listed. */
  #markListedServed(dishes: readonly MealEndUnservedDish[]): void {
    if (this.#serveRefused()) return;
    this.#dispatch("serve-lines", { items: serveListed(dishes) } satisfies ServeLinesDetail);
  }

  /** Remembers what the count dialog's answer may act on: this api, party, bill and visit. */
  #takeServeAuthority(): void {
    this.#serveAuthority = {
      api: this.api,
      partyId: this.party?.id ?? null,
      billId: this.orderId,
      visit: this.serviceVisit,
    };
  }

  /** Spends what {@link #takeServeAuthority} remembered: true when the screen may still act on it
   * now. */
  #spendServeAuthority(): boolean {
    const authority = this.#serveAuthority;
    this.#serveAuthority = undefined;
    return (
      authority !== undefined &&
      this.isConnected &&
      !this.busy &&
      !this.groupCommandBusy &&
      !this.currentOrdersUnread &&
      authority.api === this.api &&
      authority.partyId === (this.party?.id ?? null) &&
      authority.billId === this.orderId &&
      authority.visit === this.serviceVisit
    );
  }

  /** Opens the count dialog on `pending`, whose count is also what the dialog counts as unchanged. */
  #openServeDialog(pending: NonNullable<typeof this.servePending>): void {
    this.#serveOpening++;
    this.#serveScope?.dispose();
    this.#serveScope = undefined;
    this.#serveBaseline = pending.count;
    this.servePending = pending;
    this.#watchServe();
    const dialog = this.renderRoot.querySelector<WtDialog>("[data-serve-dialog]");
    if (dialog) dialog.open = true;
  }

  #sendServe(
    row: CurrentOrderRow,
    undo: boolean,
    quantity: Decimal,
    members?: readonly CurrentOrderRow[],
  ): void {
    if (!this.#spendServeAuthority()) return;
    const rows =
      this.currentOrders === null
        ? []
        : [
            ...this.currentOrders.ungrouped,
            ...this.currentOrders.groups.flatMap((group) => group.rows),
          ];
    const find = (wanted: CurrentOrderRow) =>
      rows.find(
        (candidate) =>
          candidate.lineId === wanted.lineId && candidate.workingOrderId === wanted.workingOrderId,
      );
    if (members !== undefined) {
      // Every portion of the group must still be there to serve or take back; the first
      // `quantity` of them go, each whole.
      const found = members.map(find);
      const picked = found.slice(0, Number.parseInt(trimQuantity(quantity), 10));
      // Any portion that changed since the dialog opened, picked or not, stops the send.
      if (
        found.some(
          (current) =>
            current === undefined ||
            (undo && !this.#sentBillOpen(current)) ||
            (!undo && !current.released) ||
            compareDecimal(this.#mostToServe(current, undo), decimal("0")) <= 0,
        ) ||
        picked.length === 0 ||
        compareDecimal(quantity, decimal(String(members.length))) > 0
      )
        return;
      const items = picked.map((current) => ({
        lineId: current!.lineId,
        quantity: trimQuantity(this.#mostToServe(current!, undo)),
      }));
      this.#dispatch(undo ? "unserve-lines" : "serve-lines", { items } satisfies ServeLinesDetail);
      return;
    }
    const current = find(row);
    if (
      current === undefined ||
      (undo && !this.#sentBillOpen(current)) ||
      (!undo && !current.released) ||
      compareDecimal(quantity, decimal("0")) <= 0 ||
      compareDecimal(quantity, this.#mostToServe(current, undo)) > 0
    )
      return;
    this.#dispatch(undo ? "unserve-lines" : "serve-lines", {
      items: [{ lineId: row.lineId, quantity: trimQuantity(quantity) }],
    } satisfies ServeLinesDetail);
  }

  #stepServe(delta: -1 | 1): void {
    const pending = this.servePending;
    if (!this.isConnected || pending === null) return;
    const count =
      delta === -1
        ? subtractDecimal(pending.count, decimal("1"))
        : addDecimal(pending.count, decimal("1"));
    this.servePending = { ...pending, count };
    this.#serveScope?.changed();
  }

  #confirmServe(): void {
    const pending = this.servePending;
    if (!this.isConnected || pending === null) return;
    this.servePending = null;
    this.#watchServe();
    this.renderRoot.querySelector<WtDialog>("[data-serve-dialog]")!.closeAfter("saved");
    this.#sendServe(pending.row, pending.undo, pending.count, pending.members);
  }

  /** Always present, driven by {@link servePending}, so an Escape close flows back through
   * `wt-close` into the state. */
  #serveDialog(): TemplateResult {
    const pending = this.servePending;
    const count = pending === null ? 0 : Number.parseInt(pending.count, 10);
    return html`<wt-dialog
      ${trackDialog()}
      class="serve-dialog"
      data-serve-dialog
      .open=${pending !== null}
      .heading=${t(pending?.undo === true ? "table.unserve" : "table.serve")}
      .beforeClose=${this.#serveScope ? this.#beforeServeClose : undefined}
      @wt-close=${(event: Event) => this.#closeServe(event)}
    >
      ${
        pending === null
          ? nothing
          : html`<p class="move-dish">
                ${pending.row.name} ×${quantityText(pending.shown.quantity)}
              </p>
              ${
                partlyServed(pending.shown)
                  ? html`<p class="serve-so-far">${this.#servedOf(pending.shown)}</p>`
                  : nothing
              }
              <div class="split-stepper">
                <span>${t("table.split_quantity")}</span>
                <wt-button
                  variant="ghost"
                  data-serve-dec
                  aria-label=${`${t("basket.decrease")} ${pending.row.name}`}
                  ?disabled=${count <= 1}
                  @click=${() => this.#stepServe(-1)}
                >
                  <span aria-hidden="true">−</span>
                </wt-button>
                <span class="split-count" data-serve-count>${count}</span>
                <wt-button
                  variant="ghost"
                  data-serve-inc
                  aria-label=${`${t("basket.increase")} ${pending.row.name}`}
                  ?disabled=${compareDecimal(pending.count, this.#serveMost(pending)) >= 0}
                  @click=${() => this.#stepServe(1)}
                >
                  <span aria-hidden="true">+</span>
                </wt-button>
              </div>`
      }
      <div slot="footer" class="cancel-actions">
        <wt-button variant="secondary" data-serve-dismiss @click=${() => this.#dismissServe()}>
          ${t("action.back")}
        </wt-button>
        <wt-button variant="primary" data-serve-confirm @click=${() => this.#confirmServe()}>
          ${
            pending?.undo === true
              ? t("table.unserve_n").replace("{n}", String(count))
              : countText(count, "table.serve_n", "table.serve_n_one")
          }
        </wt-button>
      </div>
    </wt-dialog>`;
  }

  #requestFireGroup(group: OrderGroup): void {
    if (!this.isConnected || this.busy || this.groupCommandBusy) return;
    this.#fireAuthority = {
      api: this.api,
      partyId: this.party?.id ?? null,
      billId: this.orderId,
      visit: this.serviceVisit,
    };
    this.fireGroupPending = group;
  }

  #confirmFireGroup(): void {
    const group = this.fireGroupPending;
    const authority = this.#fireAuthority;
    this.fireGroupPending = null;
    this.#fireAuthority = undefined;
    if (
      group === null ||
      authority === undefined ||
      !this.isConnected ||
      this.busy ||
      this.groupCommandBusy
    )
      return;
    if (
      authority.api !== this.api ||
      authority.partyId !== (this.party?.id ?? null) ||
      authority.billId !== this.orderId ||
      authority.visit !== this.serviceVisit
    )
      return;
    if (!this.groups.some((current) => current.id === group.id && current.state === "held")) return;
    this.#dispatch("fire-group", { groupId: group.id } satisfies FireGroupDetail);
  }

  #fireGroupSummary(group: OrderGroup): string {
    const rows = this.currentOrders?.groups.find((current) => current.id === group.id)?.rows;
    const byId = new Map(rows?.map((row) => [row.lineId, row]));
    if (group.lineIds.length === 0 || !group.lineIds.every((id) => byId.has(id)))
      return group.summary;
    const tally = (rows: readonly CurrentOrderRow[]) => {
      const counts = new Map<string, Decimal>();
      for (const row of rows) {
        const quantity = subtractDecimal(
          decimal(row.quantity),
          decimal(row.cancelledQuantity ?? "0"),
        );
        counts.set(row.name, addDecimal(counts.get(row.name) ?? decimal("0"), quantity));
      }
      return [...counts].map(([name, quantity]) => [name, trimQuantity(quantity)] as const);
    };
    const rowsOf = group.lineIds.map((id) => byId.get(id)!);
    // The two reads can arrive separately; a stale row must not change what Fire confirms.
    if (
      tally(rowsOf)
        .map(([name, quantity]) => `${quantity} × ${name}`)
        .join(", ") !== group.summary
    )
      return group.summary;
    // The server's summary also names the group's dishes already sent, which Fire does not send
    // again.
    const quantities = tally(rowsOf.filter(waitsForFire));
    if (quantities.length === 0) return group.summary;
    return quantities
      .map(([name, quantity]) => `${formatDecimalInput(quantity, currentLocale())} × ${name}`)
      .join(", ");
  }

  #fireGroupDialog(): TemplateResult {
    const group = this.fireGroupPending;
    return html`<wt-dialog
      ${trackDialog()}
      class="fire-group-dialog"
      data-fire-dialog
      .open=${group !== null}
      .heading=${t("table.fire_group_title")}
      @wt-close=${() => (this.fireGroupPending = null)}
    >
      ${
        group === null
          ? nothing
          : html`<p data-fire-summary>
              ${t("table.fire_group_body").replace("{summary}", () => this.#fireGroupSummary(group))}
            </p>`
      }
      <div slot="footer" class="cancel-actions">
        <wt-button
          variant="secondary"
          data-fire-dismiss
          @click=${() => (this.fireGroupPending = null)}
        >
          ${t("action.back")}
        </wt-button>
        <wt-button variant="primary" data-fire-confirm @click=${() => this.#confirmFireGroup()}>
          ${t("table.group_fire")}
        </wt-button>
      </div>
    </wt-dialog>`;
  }

  #partyScope(party: TableParty): string {
    return partyScope(party, this.tables);
  }

  #shownBillLabel(): string | undefined {
    const shown = this.#shownBills().find((bill) => bill.workingOrderId === this.orderId);
    return shown === undefined ? undefined : billLabel(shown);
  }

  #tableTargets(): TableState[] {
    const own = new Set(this.party?.tableIds ?? []);
    const keepOwn = this.actionVerb === "move" && own.size > 1;
    const zoneId = this.actionVerb === "join" ? this.#partyZoneId() : null;
    const tables = this.tables
      .filter((table) => zoneId === null || table.zoneId === zoneId)
      .filter(
        (table) =>
          table.party !== null || seatsGuests(this.zones.find((zone) => zone.id === table.zoneId)),
      )
      .sort((a, b) => inNumberOrder(tableShownName(a), tableShownName(b)));
    const owned = keepOwn ? tables.filter((table) => own.has(table.id)) : [];
    return [...owned, ...tables.filter((table) => !own.has(table.id))];
  }

  /** The zone of the first of the party's tables this screen knows with one; null when none. */
  #partyZoneId(): string | null {
    for (const id of this.party?.tableIds ?? []) {
      const zoneId = this.tables.find((table) => table.id === id)?.zoneId;
      if (zoneId != null) return zoneId;
    }
    return null;
  }

  /** The party's other open bills holding no payment, pending or received, which merge offers,
   * each with its name. The server decides whether it takes the chosen one. */
  #otherBills(): PartyBill[] {
    return this.#otherOpenBills().filter((bill) => !bill.hasPayments);
  }

  /** The party's other open bills, one holding a payment included, which Move dishes offers. */
  #otherOpenBills(): PartyBill[] {
    const party = this.party;
    if (party === null) return [];
    return this.#shownBills().filter(
      (bill) =>
        bill.workingOrderId !== this.orderId && bill.partyId === party.id && bill.status === "open",
    );
  }

  #closeActions(): void {
    this.#relocationPrompt = null;
    this.relocationRefusal = "";
    this.#retireActions();
    this.actionStep = "closed";
    this.actionVerb = null;
    this.splitTableId = null;
    this.#resetSplitPick();
    this.moveDishesPicks = new Set();
    this.moveDishesTo = undefined;
  }

  #dispatch(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #chooseVerb(verb: ActionVerb): void {
    this.#relocationPrompt = null;
    this.relocationRefusal = "";
    this.actionVerb = verb;
    if (verb === "move-dishes") {
      this.moveDishesPicks = new Set();
      this.moveDishesTo = undefined;
      const opening = ++this.#actionOpening;
      const ready = () => {
        if (!this.isConnected || opening !== this.#actionOpening || this.actionVerb !== verb)
          return;
        this.actionStep = "move-dishes";
        this.#stepFocus = "step";
        this.#watchActions();
      };
      const event = new CustomEvent("move-dishes-open", {
        detail: { ready },
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      if (this.dispatchEvent(event)) ready();
      return;
    }
    this.actionStep = "pick";
    this.#stepFocus = "step";
    this.#watchActions();
  }

  #prepareRelocation(
    verb: TableRelocationOpenDetail["verb"],
    table: TableState | null,
    proceed: (prompt: object) => void,
  ): void {
    const prompt = {};
    const step = this.actionStep;
    const action = this.actionVerb;
    this.#relocationPrompt = prompt;
    this.relocationRefusal = "";
    const current = () =>
      this.isConnected &&
      this.#relocationPrompt === prompt &&
      this.actionStep === step &&
      this.actionVerb === action;
    const ready = () => {
      if (current()) proceed(prompt);
    };
    const refused = (message: string) => {
      if (current()) this.relocationRefusal = message;
    };
    const opening = new CustomEvent<TableRelocationOpenDetail>("table-relocation-open", {
      detail: { verb, table, prompt, ready, refused },
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    if (this.dispatchEvent(opening)) ready();
  }

  #pickTable(table: TableState): void {
    if (this.actionStep === "move-dishes-table") {
      this.#prepareRelocation("move-dishes", table, (prompt) => {
        this.moveDishesTo = { toTableId: table.id, prompt };
        this.#backToDishes();
        this.#actionScope?.changed();
      });
      return;
    }
    const verb: TableVerb =
      this.actionVerb === "move" || this.actionVerb === "move-bill" ? this.actionVerb : "join";
    this.#prepareRelocation(verb, table, (prompt) => this.#sendTableAction(verb, table, prompt));
  }

  #sendTableAction(verb: TableVerb, table: TableState, prompt: object): void {
    const tableId = table.id;
    if (verb === "move") this.#dispatch("move-guests", { toTableId: tableId, prompt });
    else if (verb === "move-bill")
      this.#dispatch("move-bill", {
        to: { tableId, seated: seatedRead(table) },
        prompt,
      } satisfies MoveBillDetail);
    else this.#dispatch("join-tables", { tableId, prompt });
    this.#closeActions();
  }

  #moveBillToCounter(): void {
    this.#prepareRelocation("move-bill", null, (prompt) => {
      this.#dispatch("move-bill", { to: { counter: true }, prompt } satisfies MoveBillDetail);
      this.#closeActions();
    });
  }

  #openNaming(): void {
    this.#closeActions();
    this.naming = { value: this.party?.name ?? "", refusal: "" };
  }

  #nameDialog(): TemplateResult | typeof nothing {
    const naming = this.naming;
    const party = this.party;
    if (naming === null || party === null) return nothing;
    return html`<till-party-name-dialog
      data-order-panel
      .tables=${partyTablesLabel(party, this.tables)}
      .backLabel=${this.tableHeading}
      .value=${naming.value}
      .savedValue=${party.name ?? ""}
      .refusal=${naming.refusal}
      @party-name-confirm=${(event: Event) => {
        event.stopPropagation();
        this.naming = null;
        this.#dispatch("name-party", {
          name: (event as CustomEvent<PartyNameDetail>).detail.name,
        });
      }}
      @party-name-cancel=${(event: Event) => {
        event.stopPropagation();
        this.naming = null;
      }}
    ></till-party-name-dialog>`;
  }

  #openBillNaming(): void {
    this.#closeActions();
    const shown = this.#shownBills().find((bill) => bill.workingOrderId === this.orderId);
    if (shown === undefined) return;
    this.billNaming = { billId: shown.workingOrderId, value: shown.billName ?? "", refusal: "" };
  }

  #billNameDialog(): TemplateResult | typeof nothing {
    const naming = this.billNaming;
    const bill =
      naming === null || this.party === null
        ? undefined
        : this.#shownBills().find((each) => each.workingOrderId === naming.billId);
    if (naming === null || bill === undefined) return nothing;
    return html`<till-bill-name-dialog
      .bill=${this.#billName(bill)}
      .value=${naming.value}
      .savedValue=${bill.billName ?? ""}
      .refusal=${naming.refusal}
      @bill-name-confirm=${(event: Event) => {
        event.stopPropagation();
        this.billNaming = null;
        this.#dispatch("name-bill", {
          billId: bill.workingOrderId,
          name: (event as CustomEvent<BillNameDetail>).detail.name,
        });
      }}
      @bill-name-cancel=${(event: Event) => {
        event.stopPropagation();
        this.billNaming = null;
      }}
    ></till-bill-name-dialog>`;
  }

  #openCounting(): void {
    this.#closeActions();
    this.counting = { value: this.#savedGuestCount(), refusal: "" };
  }

  #savedGuestCount(): string {
    const count = this.party?.guestCount ?? null;
    return count === null ? "" : String(count);
  }

  #guestsDialog(): TemplateResult | typeof nothing {
    const counting = this.counting;
    const party = this.party;
    if (counting === null || party === null) return nothing;
    return html`<till-party-guests-dialog
      data-order-panel
      .tables=${partyTablesLabel(party, this.tables)}
      .backLabel=${this.tableHeading}
      .value=${counting.value}
      .savedValue=${this.#savedGuestCount()}
      .refusal=${counting.refusal}
      @party-guests-confirm=${(event: Event) => {
        event.stopPropagation();
        this.counting = null;
        this.#dispatch("guests-party", {
          guestCount: (event as CustomEvent<PartyGuestsDetail>).detail.guestCount,
        });
      }}
      @party-guests-cancel=${(event: Event) => {
        event.stopPropagation();
        this.counting = null;
      }}
    ></till-party-guests-dialog>`;
  }

  #splitTableStep(): TemplateResult {
    const party = this.party!;
    const targets = party.tableIds.flatMap((id) => {
      const row = this.tables.find((candidate) => candidate.id === id);
      if (row === undefined) return [];
      const seats = row.today?.seats;
      const hint =
        seats == null
          ? t("floor.seats_not_set")
          : countText(seats, "floor.seats", "floor.seats_one");
      return [
        tableChoice(row, hint, (event) => {
          if (!this.#actionControlCurrent(event)) return;
          this.splitTableId = id;
          this.#openSplitPick(id);
          this.#actionScope?.changed();
        }),
      ];
    });
    const context = this.#partyScope(party);
    return tableActionStep(
      "split-table",
      {
        title: t("table.action_split_table"),
        subtitle: context,
        label: fill(t("table.split_table_heading"), { party: context }),
      },
      html`<div class="action-options">${targets}</div>`,
      this.busy,
    );
  }

  #openSplitPick(tableId: string): void {
    this.#resetSplitPick();
    this.splitStaying = this.#savedGuestCount();
    this.#splitPrompt = {};
    this.actionStep = "split-table-pick";
    this.#moveActionBaseline();
    this.#dispatch("split-table-open", { tableId, prompt: this.#splitPrompt });
  }

  #resetSplitPick(): void {
    this.splitPicks = NO_SPLIT_PICKS;
    this.splitStaying = "";
    this.splitLeaving = "";
    this.splitAttempted = false;
    this.splitCountRefusal = null;
    this.splitMessage = null;
    this.splitTakeOverMessage = null;
    this.splitAsking = false;
    this.#splitPrompt = undefined;
    this.#splitAnswered = undefined;
    this.#splitRows = undefined;
    this.#splitDrawn = undefined;
    this.#splitObserved = "";
    this.#splitGone.clear();
    this.#splitChanged.clear();
    this.#splitSaid = undefined;
  }

  /** A party on one table is never offered Split a table, so it has no panel to stay on. */
  #splitPanelHolds(tableId: string | null): boolean {
    const held = this.party?.tableIds ?? [];
    return tableId !== null && held.length > 1 && held.includes(tableId);
  }

  #followSplitPanel(refusalChanged: boolean, partySwitched: boolean): void {
    const onList = this.actionStep === "split-table";
    const onTable = this.actionStep === "split-table-pick";
    if (
      ((onList || onTable) && partySwitched) ||
      (onList && (this.party?.tableIds.length ?? 0) < 2) ||
      (onTable && !this.#splitPanelHolds(this.splitTableId))
    )
      this.#closeActions();
    if (refusalChanged) this.#splitRefusalDue = this.splitRefusal;
    if (partySwitched) this.#splitRefusalDue = null;
    if (this.isConnected) {
      const refusal = this.#splitRefusalDue;
      this.#splitRefusalDue = null;
      if (refusal !== null && this.#splitPanelHolds(refusal.tableId)) {
        if (this.#actionsHoldWork()) this.#splitDeclined = refusal;
        else this.#reopenSplitPick(refusal);
      }
    }
    this.#tidySplit();
  }

  /** Read directly from the baseline, since a screen just put back has no scope to ask yet. A
   * question is checked anywhere in the till: replacing this step's scope would close one covering
   * it. */
  #actionsHoldWork(): boolean {
    const baseline = this.#actionBaseline;
    return (
      (baseline !== undefined && !sameActionDraft(baseline, this.#actionPayload())) ||
      leaveCoordinatorFor(this)?.isAsking() === true
    );
  }

  #tellSplitDeclined(): void {
    const refusal = this.#splitDeclined;
    if (refusal === undefined) return;
    this.#splitDeclined = undefined;
    this.#dispatch("split-refusal-declined", { refusal } satisfies SplitRefusalDeclinedDetail);
  }

  /** Unsaved work is measured from a panel opened afresh, so what comes back is protected. */
  #reopenSplitPick(refusal: SplitRefusal): void {
    this.#closeActions();
    this.actionStep = "split-table-pick";
    this.splitTableId = refusal.tableId;
    this.splitPicks = {
      whole: new Set(refusal.selection.wholeBillIds),
      picks: new Map(
        refusal.selection.loose.map(({ billId, lineIds }) => [billId, new Set(lineIds)]),
      ),
    };
    this.splitStaying = refusal.staying;
    this.splitLeaving = refusal.leaving;
    this.#splitPrompt = refusal.prompt;
    if (refusal.field === undefined) this.splitMessage = refusal.message;
    else this.splitCountRefusal = { field: refusal.field, message: refusal.message };
    this.#actionBaseline = {
      ...this.#actionPayload(),
      whole: new Set(),
      billPicks: new Map(),
      staying: this.#savedGuestCount(),
      leaving: "",
    };
    this.#splitObserved = null;
    this.#stepFocus = "step";
  }

  /** A panel with no rows drawn yet may be holding a refused selection, so it is compared with the
   * rows it is about to draw. */
  #tidySplit(): void {
    if (this.actionStep !== "split-table-pick") return;
    const sources = this.#splitSources();
    if (sources === undefined || sources === this.#splitDrawn) return;
    const picks = this.splitPicks;
    const before = new Map(
      (this.#splitDrawn ?? sources).map((source) => [
        source.bill.workingOrderId,
        rowsOf(source, picks),
      ]),
    );
    const { split, gone, changed } = tidySplit(before, sources, picks);
    const lastDrawn = (id: string) =>
      this.#splitNames.get(id) ?? billNumberLabel({ billNumber: null });
    for (const id of gone) {
      this.#splitGone.set(id, lastDrawn(id));
      this.#splitChanged.delete(id);
    }
    for (const id of changed) this.#splitChanged.set(id, lastDrawn(id));
    // A bill listed again has not left, yet it came back unticked, so it still stops one press. A
    // bill comes back under a new number, so a sentence names what its row says now.
    const listed = new Map(sources.map((source) => [source.bill.workingOrderId, source.bill]));
    for (const [id, bill] of listed)
      if (this.#splitGone.delete(id) || this.#splitChanged.has(id))
        this.#splitChanged.set(id, billLabel(bill));
    for (const [id, name] of this.#splitChanged)
      if (!listed.has(id)) {
        this.#splitChanged.delete(id);
        this.#splitGone.set(id, name);
      }
    this.#followSplitSaid(listed);
    const [held] = heldSelected(sources, split);
    if (held !== undefined) this.splitMessage = null;
    const active = (this.renderRoot as ShadowRoot).activeElement;
    const onQuestion = active?.matches("[data-split-move-guests], [data-split-anyway]") === true;
    const questionGoes = this.splitAsking && (held !== undefined || !nothingStays(sources, split));
    if (questionGoes) this.#leaveSplitQuestion();
    if (held !== undefined) {
      if ((onQuestion || active?.matches("[data-split-confirm]")) && this.#stepFocus === undefined)
        void this.#focusTakeOver(held.bill.workingOrderId);
    } else if (questionGoes && onQuestion) void this.#focusOnceDrawn("[data-split-confirm]");
    if (samePicks(split.whole, picks.whole) && sameBillPicks(split.picks, picks.picks)) return;
    this.splitPicks = split;
    this.#actionScope?.changed();
  }

  #splitHeld(sources = this.#splitSources()): SplitSource[] {
    return sources === undefined ? [] : heldSelected(sources, this.splitPicks);
  }

  #splitTakenSentence(held: readonly SplitSource[]): string {
    const names = held.map((source) => source.held!.ownerName);
    if (names.includes(null)) return t("table.split_taken_unnamed");
    return fill(t("table.split_taken"), {
      who: conjunctionList([...new Set(names as string[])], currentLocale()),
    });
  }

  /** Takes the next waiting stop, a gone bill before a changed one. */
  #takeSplitStop(): string | null {
    const [gone] = this.#splitGone;
    if (gone !== undefined) {
      this.#splitGone.delete(gone[0]);
      return this.#saySplitStop(gone[0], gone[1], false);
    }
    const [changed] = this.#splitChanged;
    if (changed === undefined) return null;
    this.#splitChanged.delete(changed[0]);
    if (this.#splitPrompt !== undefined)
      this.#dispatch("split-table-stopped", { prompt: this.#splitPrompt, billId: changed[0] });
    return this.#saySplitStop(changed[0], changed[1], true);
  }

  #saySplitStop(billId: string, name: string, listed: boolean): string {
    const text = fill(t(listed ? "table.split_changed" : "table.split_bill_gone"), { bill: name });
    this.#splitSaid = { billId, name, text };
    return text;
  }

  #followSplitSaid(listed: ReadonlyMap<string, PartyBill>): void {
    const said = this.#splitSaid;
    if (said === undefined || this.splitMessage !== said.text) return;
    const bill = listed.get(said.billId);
    this.splitMessage = this.#saySplitStop(
      said.billId,
      bill === undefined ? said.name : billLabel(bill),
      bill !== undefined,
    );
    // It says now what that stop would say, so no later press says it again.
    if (bill === undefined) this.#splitGone.delete(said.billId);
  }

  /** Dispatched only in the page, so a change made while taken out is told once it is put back. */
  #observeSplit(): void {
    if (this.actionStep !== "split-table-pick" || !this.isConnected) return;
    const billIds = [...this.splitPicks.whole, ...this.splitPicks.picks.keys()].sort();
    const observed = billIds.join(" ");
    if (observed === this.#splitObserved) return;
    this.#splitObserved = observed;
    if (this.#splitPrompt !== undefined)
      this.#dispatch("split-table-observe", { prompt: this.#splitPrompt, billIds });
  }

  #leaveSplitQuestion(): void {
    this.splitAsking = false;
    this.relocationRefusal = "";
    this.#relocationPrompt = null;
    this.actionVerb = null;
  }

  async #focusOnceDrawn(selector: string): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(selector)?.focus();
  }

  /** Split can no longer take focus once a bill is held, so it goes to what the sentence asks for. */
  async #focusTakeOver(billId: string): Promise<void> {
    await this.updateComplete;
    await this.renderRoot
      .querySelector<TillSplitPicker>("till-split-picker")
      ?.focusTakeOver(billId);
  }

  /** A disabled control drops focus to the page, where no key reaches the panel, and it stays there. */
  #followBusyFocus(): void {
    if (this.busy) {
      const active = (this.renderRoot as ShadowRoot).activeElement;
      this.#busyFocus = active?.matches("[data-split-pick] wt-number-stepper")
        ? ((active.shadowRoot?.activeElement as HTMLElement | null) ?? undefined)
        : undefined;
      return;
    }
    const control = this.#busyFocus;
    this.#busyFocus = undefined;
    if (control !== undefined) void this.#refocusCount(control);
  }

  async #refocusCount(control: HTMLElement): Promise<void> {
    await this.updateComplete;
    await ((control.getRootNode() as ShadowRoot).host as LitElement).updateComplete;
    if (document.activeElement === document.body) control.focus();
  }

  #anyBillPaid(): boolean {
    return this.bills.some((bill) => bill.status === "settled");
  }

  /** The word the order screen gives a held dish, and the course it waits for when it has one. */
  #waitingMark(line: TabLine): string {
    if (line.waitsInHeldGroup !== true) return "";
    const held = t("table.group_held");
    return line.course === undefined ? held : `${held} · ${line.course.name}`;
  }

  /** The panel's rows, or undefined until a read has answered and the person is known: with no person,
   * every draft would read as someone else's and hold its bill. */
  #splitSources(): SplitSource[] | undefined {
    if (this.splitRead !== null && this.splitRead !== "failed")
      this.#splitAnswered = this.splitRead;
    const read = this.#splitAnswered;
    if (read === undefined || this.personId === "") return undefined;
    const inputs: SplitInputs = {
      read,
      bills: this.bills,
      drafts: this.partyDrafts,
      personId: this.personId,
      allergy: this.#allergy()?.snapshot ?? null,
    };
    if (this.#splitRows !== undefined && sameSplitInputs(this.#splitRows.inputs, inputs))
      return this.#splitRows.sources;
    const sources = splitSourcesFrom(read, this.bills, this.partyDrafts, this.personId, (lines) =>
      fallbackPortionKeys({ lines, allergy: inputs.allergy }),
    );
    this.#splitRows = { inputs, sources };
    return sources;
  }

  #splitCountError(text: string): string {
    return this.splitAttempted && parseGuestCount(text) === undefined
      ? t("seat.guest_count_invalid")
      : "";
  }

  #splitGuestsField(side: SplitSide, table: string, text: string, set: (value: string) => void) {
    const refused = this.splitCountRefusal?.field === side ? this.splitCountRefusal.message : "";
    return guestsStepper({
      name: `${side}Guests`,
      label: fill(t("table.split_guests_at"), { table }),
      text,
      placeholder: "",
      disabled: this.busy,
      error: this.#splitCountError(text) || refused,
      onChange: (event) => {
        event.stopPropagation();
        if (!this.#actionControlCurrent(event)) return;
        set((event as CustomEvent<{ value: string }>).detail.value);
        if (refused !== "") this.splitCountRefusal = null;
        this.#actionScope?.changed();
      },
    });
  }

  /** The one line for each table, with its bills in number order. */
  #splitSummaryLines(sources: readonly SplitSource[], leaving: string, kept: string) {
    const { takes, keeps } = splitSummary(sources, this.splitPicks);
    const list = (parts: string[]) => conjunctionList(parts, currentLocale());
    const takesParts = [
      ...takes.whole.map(({ bill }) => billLabel(bill)),
      ...takes.loose.map(({ source: { bill }, count }) =>
        count === 1
          ? fill(t("table.split_dish_from"), { bill: billLabel(bill) })
          : fill(t("table.split_dishes_from"), { count: String(count), bill: billLabel(bill) }),
      ),
    ];
    const keepsParts = [
      ...keeps.whole.map(({ bill }) => billLabel(bill)),
      ...keeps.rest.map(({ bill }) => fill(t("table.split_rest_of"), { bill: billLabel(bill) })),
    ];
    const keepsLine =
      sources.length === 0 || leftWithNothingToPay(sources, this.splitPicks, this.#anyBillPaid())
        ? fill(t("table.split_nothing_to_pay"), { table: kept })
        : fill(t("table.split_keeps"), {
            table: kept,
            what: keepsParts.length > 0 ? list(keepsParts) : t("table.split_empty_bill"),
            amount: this.#money(keeps.amount),
          });
    return html`<div class="split-lines">
      <p class="split-summary" data-split-takes>
        ${fill(t("table.split_takes"), {
          table: leaving,
          what: takesParts.length > 0 ? list(takesParts) : t("table.split_empty_bill"),
          amount: this.#money(takes.amount),
        })}
      </p>
      <p class="split-summary" data-split-keeps>${keepsLine}</p>
      ${
        takes.loose.length > 0
          ? html`<p class="split-note" data-split-new-bill-note>
              ${fill(t("table.split_new_bill_note"), { table: leaving })}
            </p>`
          : nothing
      }
    </div>`;
  }

  #splitPickStep(): TemplateResult {
    const party = this.party!;
    const row = this.tables.find((candidate) => candidate.id === this.splitTableId);
    const leaving = row === undefined ? "" : tableShownName(row);
    const kept = tablesLabel(
      party.tableIds.filter((id) => id !== this.splitTableId),
      this.tables,
    );
    const sources = this.#splitSources();
    this.#splitDrawn = sources;
    const placed = this.bills.flatMap(({ setMenus }) => setMenus?.dishes ?? []);
    const lines = this.#splitAnswered?.bills.flatMap((bill) => bill.lines) ?? [];
    if (sources !== undefined)
      this.#splitNames = new Map(
        sources.map((source) => [source.bill.workingOrderId, billLabel(source.bill)]),
      );
    const held = this.#splitHeld(sources);
    const message =
      held.length > 0
        ? this.#splitTakenSentence(held)
        : this.splitRowsUnread !== null && this.splitMessage === this.splitRowsUnread.message
          ? splitRowsUnreadSentence()
          : this.splitMessage;
    // A take-over's answer reaches the drafts before its record is replaced; Split waits for both.
    const holding = held.length > 0 || this.takeOverSent !== null;
    const countsBad =
      parseGuestCount(this.splitStaying) === undefined ||
      parseGuestCount(this.splitLeaving) === undefined;
    const readFailed = sources === undefined && this.splitRead === "failed";
    const heading = {
      title: t("table.action_split_table"),
      subtitle: row === undefined ? "" : detailsHeading(row, null),
      label: fill(t("table.split_pick_heading"), {
        table: leaving,
        party: this.#partyScope(party),
      }),
    };
    const body = html` ${
        sources?.length === 0 || readFailed
          ? nothing
          : html`<p class="split-note" data-split-hint>
              ${fill(t("table.split_pick_hint"), { table: leaving, kept })}
            </p>`
      }
      ${
        sources === undefined
          ? nothing
          : html`<till-split-picker
                .sources=${sources}
                .split=${this.splitPicks}
                .nameOf=${(line: TabLine) => this.#nameForLine(line)}
                .markOf=${(line: TabLine) => this.#pickMark(line, placed, lines)}
                .money=${(amount: string) => this.#money(amount)}
                @split-picks=${(event: CustomEvent<{ split: SplitPicks }>) => {
                  event.stopPropagation();
                  if (!this.#actionControlCurrent(event)) return;
                  this.splitPicks = event.detail.split;
                  if (this.splitAsking) this.#leaveSplitQuestion();
                  this.#actionScope?.changed();
                }}
                @split-bills-gone=${(event: Event) => {
                  event.stopPropagation();
                  this.renderRoot
                    .querySelector<HTMLElement>("[data-split-pick] [data-action-heading]")
                    ?.focus();
                }}
                @split-take-over=${(event: CustomEvent<SplitTakeOverDetail>) => {
                  event.stopPropagation();
                  if (!this.#actionControlCurrent(event)) return;
                  const { billId, draftId, revision, ownerName } = event.detail;
                  this.splitTakeOverMessage = null;
                  this.takeOverPending = { id: draftId, revision, ownerName, billId };
                }}
              ></till-split-picker>
              ${this.#splitSummaryLines(sources, leaving, kept)}`
      }
      <div
        class="split-counts"
        @keydown=${(event: KeyboardEvent) => {
          if (!this.#actionControlCurrent(event)) return;
          submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-split-confirm]"));
        }}
      >
        ${this.#splitGuestsField("staying", kept, this.splitStaying, (value) => {
          this.splitStaying = value;
        })}
        ${this.#splitGuestsField("leaving", leaving, this.splitLeaving, (value) => {
          this.splitLeaving = value;
        })}
      </div>
      ${
        this.splitAsking && sources !== undefined
          ? this.#splitQuestion(sources, leaving, kept)
          : nothing
      }`;
    const messages = html`<div class="table-action-message">
      ${
        message === null
          ? nothing
          : html`<p
              class="form-message"
              role="alert"
              data-split-refusal
              @refund-excess=${(event: CustomEvent<{ billId?: string; bill?: string }>) =>
                this.#refundFromSplit(event)}
            >
              ${message}
            </p>`
      }
      ${
        this.splitTakeOverMessage === null
          ? nothing
          : html`<p class="form-message" role="alert" data-split-take-over-refusal>
              ${this.splitTakeOverMessage}
            </p>`
      }
      ${formMessage(this.relocationRefusal)}
      <wt-form-actions
        .error=${
          readFailed
            ? t("table.split_read_failed")
            : (this.splitAttempted && countsBad) || this.splitCountRefusal !== null
              ? t("form.fix_fields")
              : ""
        }
      ></wt-form-actions>
    </div>`;
    const actions = html`<wt-foot-button-bar>
      ${
        this.splitAsking
          ? html`<wt-button
                data-split-anyway
                variant="secondary"
                ?disabled=${countsBad}
                @click=${(event: Event) => void this.#confirmSplitPick(event, true)}
              >
                ${t("table.split_anyway")}
              </wt-button>
              <wt-button
                data-split-move-guests
                variant="primary"
                @click=${(event: Event) => this.#splitMoveGuests(event)}
              >
                ${t("table.action_move_guests")}
              </wt-button>`
          : html`<wt-button
              data-split-confirm
              variant=${sources === undefined || holding ? "secondary" : "primary"}
              ?disabled=${sources === undefined || holding || (this.splitAttempted && countsBad)}
              @click=${(event: Event) => void this.#confirmSplitPick(event)}
            >
              ${row === undefined ? heading.title : fill(t("table.split_confirm"), { table: heading.subtitle })}
            </wt-button>`
      }
    </wt-foot-button-bar>`;
    return tableActionStep("split-pick", heading, body, this.busy, html`${messages}${actions}`);
  }

  #splitQuestion(sources: readonly SplitSource[], leaving: string, kept: string): TemplateResult {
    const note =
      anywayNote(sources, this.splitPicks, this.#anyBillPaid()) === "paid"
        ? t("table.split_anyway_note_paid")
        : t("table.split_anyway_note");
    return html`<div class="split-lines" role="alert">
      <p class="split-summary" data-split-question>
        ${fill(t("table.split_nothing_stays"), { kept, table: leaving })}
      </p>
      <p class="split-note" data-split-anyway-note>${fill(note, { kept })}</p>
    </div>`;
  }

  /** Refund for another bill leaves the panel, so it asks first, as any bill switch does. */
  #refundFromSplit(event: CustomEvent<{ billId?: string; bill?: string }>): void {
    const { billId, bill } = event.detail;
    if (billId === undefined || billId === this.orderId) return;
    event.stopPropagation();
    if (!this.#actionControlCurrent(event)) return;
    const sources = this.#splitSources();
    if (sources?.some((source) => source.bill.workingOrderId === billId) === false) {
      const name = bill ?? billNumberLabel({ billNumber: null });
      this.#splitGone.delete(billId);
      this.splitMessage = this.#saySplitStop(billId, name, false);
      return;
    }
    this.#leavingActions(() => this.#dispatch("refund-excess", event.detail));
  }

  /** The party keeps its count and leaves all its tables, so the steppers play no part. */
  #splitMoveGuests(event: Event): void {
    if (!this.#actionControlCurrent(event)) return;
    const table = this.tables.find((row) => row.id === this.splitTableId);
    if (table === undefined) return;
    this.#prepareRelocation("move", table, (prompt) => {
      this.#retireActions();
      this.#sendTableAction("move", table, prompt);
    });
  }

  async #confirmSplitPick(event: Event, anyway = false): Promise<void> {
    if (!this.#actionControlCurrent(event)) return;
    const sources = this.#splitSources();
    const tableId = this.splitTableId;
    if (sources === undefined || tableId === null || this.#splitHeld(sources).length > 0) return;
    this.splitAttempted = true;
    this.splitCountRefusal = null;
    this.splitMessage = null;
    this.splitTakeOverMessage = null;
    const staying = parseGuestCount(this.splitStaying);
    const leaving = parseGuestCount(this.splitLeaving);
    if (staying === undefined || leaving === undefined) {
      await this.updateComplete;
      const section = this.renderRoot.querySelector("[data-split-pick]");
      if (section !== null) await focusFirstInvalid(section);
      return;
    }
    const stop = this.#takeSplitStop();
    if (stop !== null) {
      this.splitMessage = stop;
      return;
    }
    if (!anyway && nothingStays(sources, this.splitPicks)) {
      this.splitAsking = true;
      await this.#focusOnceDrawn("[data-split-move-guests]");
      return;
    }
    const prompt = this.#splitPrompt;
    const selection = toSelection(sources, this.splitPicks);
    this.#retireActions();
    this.#dispatch("split-table", {
      tableId,
      selection,
      guestCounts: { staying: staying.guestCount, leaving: leaving.guestCount },
      ...(prompt === undefined ? {} : { prompt }),
      partyRevision: this.#splitAnswered!.partyRevision,
    } satisfies SplitTableDetail);
    this.#closeActions();
  }

  #pickBill(bill: PartyBill): void {
    this.#dispatch("merge-bills", { fromBillId: bill.workingOrderId });
    this.#closeActions();
  }

  @state() private relocationRefusal = "";

  readonly #beforeTableActionClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy) return false;
    if (this.actionStep === "move-dishes-table") {
      this.#backToDishes();
      return false;
    }
    if (this.splitAsking) {
      this.#leaveSplitQuestion();
      void this.#focusOnceDrawn("[data-split-confirm]");
      return false;
    }
    const opening = this.#actionOpening;
    const step = this.actionStep;
    if (this.#actionScope) {
      const result = await this.#actionLeave!.request({
        scopes: [this.#actionId],
        reason,
        proceed() {},
      });
      if (result !== "proceeded") return false;
    }
    if (
      !this.isConnected ||
      this.busy ||
      opening !== this.#actionOpening ||
      step !== this.actionStep
    )
      return false;
    this.#relocationPrompt = null;
    this.relocationRefusal = "";
    if (step !== "split-table-pick") return true;
    this.splitTableId = null;
    this.#resetSplitPick();
    this.actionStep = "split-table";
    this.#moveActionBaseline();
    this.#actionScope?.changed();
    this.#watchActions();
    return false;
  };

  #actionPanel(): TemplateResult | typeof nothing {
    if (this.actionStep === "closed") return nothing;
    const bill = this.actionVerb === "merge" || this.actionVerb === "move-bill";
    const label =
      this.actionVerb === "move-dishes"
        ? t("table.action_move_dishes")
        : t(bill ? "table.bill_actions" : "table.actions_title");
    return tableActionPanel(
      this.#tableActionCanOpen,
      this.#beforeTableActionClose,
      (event) => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        this.#closeActions();
        this.#stepFocus = "menu";
      },
      this.#actionSection(),
      label,
    );
  }

  #actionSection(): TemplateResult | typeof nothing {
    switch (this.actionStep) {
      case "closed":
        return nothing;
      case "pick":
        return this.#targetPicker();
      case "move-dishes":
        return this.#moveDishesStep();
      case "move-dishes-table":
        return this.#tablePicker();
      case "split-table":
        return this.#splitTableStep();
      case "split-table-pick":
        return this.#splitPickStep();
    }
  }

  #fromMenu(event: Event, choose: () => void): void {
    if (!this.#actionControlCurrent(event)) return;
    const opener = (event.currentTarget as HTMLElement).closest("[data-party-menu]")
      ? "[data-party-menu]"
      : "[data-table-menu]";
    this.#leavingActions(() => {
      this.#menuOpener = opener;
      choose();
    });
  }

  /** A ⋮ item or switcher choice that leaves an open step asks first, as Back does, while the step
   * holds a choice. */
  #leavingActions(choose: () => void): void {
    if (!this.#actionScope) {
      choose();
      return;
    }
    const opening = this.#actionOpening;
    const step = this.actionStep;
    void this.#actionLeave!.request({
      scopes: [this.#actionId],
      reason: "navigation",
      proceed: () => {
        if (
          !this.isConnected ||
          this.busy ||
          opening !== this.#actionOpening ||
          step !== this.actionStep
        )
          return;
        this.#closeActions();
        choose();
      },
    });
  }

  #billControls(): TemplateResult | typeof nothing {
    if (this.party === null) return nothing;
    return html`<div class="head-bill-controls">
      ${billSwitcher({
        party: this.party,
        bottomSheet: !this.wide,
        bills: this.bills,
        billId: this.orderId,
        personId: this.personId,
        newBillBusy: this.newBillBusy,
        onSwitch: (workingOrderId) =>
          this.#leavingActions(() => this.#dispatch("switch-bill", { workingOrderId })),
        onNewBill: () => this.#leavingActions(() => this.#dispatch("new-bill", {})),
      })}
      ${this.#billActions()}
    </div>`;
  }

  #billActions(): TemplateResult | typeof nothing {
    const shown = this.#shownBills().find((bill) => bill.workingOrderId === this.orderId);
    if (this.party === null || shown === undefined) return nothing;
    const action = (name: string, key: StringKey, choose: () => void) =>
      billActionRow(key, (event) => this.#fromMenu(event, choose), { action: name });
    const verb = (name: ActionVerb, key: StringKey) =>
      action(name, key, () => this.#chooseVerb(name));
    const { invoice, receipt, cancelCredit, reopen } = this.#billDocumentItems(shown);
    const rows: (TemplateResult | typeof nothing)[] = [
      this.#printBillOffered(shown)
        ? billActionRow(
            "bill.print",
            (event) =>
              this.#fromMenu(event, () =>
                this.#dispatch("end-meal", { workingOrderId: shown.workingOrderId }),
              ),
            { action: "print-bill", direct: true, disabled: this.busy || this.billPrintPending },
          )
        : nothing,
      invoice,
      receipt,
      ...(shown.status !== "open"
        ? []
        : [
            verb("move-dishes", "table.action_move_dishes"),
            verb("merge", "table.action_merge_bills"),
          ]),
      this.#movable() ? verb("move-bill", "table.action_move_bill") : nothing,
      action("name-bill", "table.action_name_bill", () => this.#openBillNaming()),
      this.#compBill(),
      owing(shown) &&
      !shown.leftUnpaid &&
      compareDecimal(decimal(stillOwed(shown)), decimal("0")) > 0
        ? action("left-unpaid", "departure.record", () =>
            this.#dispatch("record-unpaid-departure", {
              workingOrderId: shown.workingOrderId,
            }),
          )
        : nothing,
      cancelCredit,
      reopen,
    ];
    return billActions(shown, rows, () => this.#placeOrderPanels());
  }

  #placeOrderPanels(): void {
    const sheet = this.renderRoot.querySelector<HTMLElement>(".table-action-sheet[data-open]");
    const panels = this.renderRoot.querySelectorAll<HTMLElement & { panelInset: number }>(
      "[data-order-panel]",
    );
    const actions = this.renderRoot.querySelector<WtDialog>("[data-table-action-dialog]");
    if (sheet === null && panels.length === 0 && actions === null) return;
    const inset = this.orderPaneInset;
    actions?.style.setProperty("--wt-dialog-inset-inline-start", `${inset}px`);
    sheet?.style.setProperty("--wt-table-action-sheet-left", `${inset}px`);
    for (const panel of panels) panel.panelInset = inset;
  }

  get tableHeading(): string {
    const table =
      this.tables.find((row) => row.id === this.activeTableId) ??
      this.tables.find((row) => row.id === this.party?.tableIds[0]);
    const joinedName =
      table?.today?.joinId == null ? null : groupName(mergeMembersOf(this.tables, table));
    return table
      ? detailsHeading(table, joinedName)
      : (this.party?.displayName ?? t("table.actions_title"));
  }

  #partyMenu(): TemplateResult {
    const party = this.party;
    return tablePartyMenu({
      heading: this.tableHeading,
      party,
      allergy: this.#allergy() ?? null,
      requested: party !== null && billRequestOf(this.tables, party.id) !== undefined,
      commandBusy: this.groupCommandBusy,
      choose: (event, action) => this.#fromMenu(event, () => this.#chooseTableAction(action)),
      place: () => this.#placeOrderPanels(),
      requestBill: (requested) => this.#dispatch("request-bill", { requested }),
      finish: () => this.#dispatch("finish-table", {}),
    });
  }

  #chooseTableAction(action: TablePartyAction): void {
    switch (action) {
      case "allergy":
        this.#closeActions();
        this.#dispatch("edit-party-allergy", {});
        break;
      case "name":
        this.#openNaming();
        break;
      case "guests":
        this.#openCounting();
        break;
      case "split-table":
        this.actionStep = "split-table";
        this.#stepFocus = "step";
        this.#watchActions();
        break;
      default:
        this.#chooseVerb(action);
    }
  }

  #billDocumentItems(
    bill: PartyBill,
  ): Record<"invoice" | "receipt" | "cancelCredit" | "reopen", TemplateResult | typeof nothing> {
    const target = { workingOrderId: bill.workingOrderId };
    const reopens = bill.status === "placed" && bill.receiptAvailable && !namesCustomer(bill);
    const credits = reopens && !bill.hasPayments;
    return {
      invoice:
        this.fullInvoices &&
        owing(bill) &&
        bill.invoiceNumber === undefined &&
        this.paymentConfirmation === undefined
          ? billActionRow(
              "invoice.full",
              () => this.#dispatch("choose-bill-invoice", { ...target, revision: bill.revision }),
              { hook: "invoice", disabled: this.busy },
            )
          : nothing,
      receipt:
        this.canPrintReceipt &&
        (bill.status === "settled" || bill.status === "placed") &&
        bill.receiptAvailable
          ? billActionRow("table.bill_receipt", () => this.#dispatch("reprint-bill", target), {
              hook: "receipt",
              direct: true,
            })
          : nothing,
      cancelCredit: credits
        ? billActionRow(
            "cancel_credit.action",
            () => this.#dispatch("cancel-credit-bill", target),
            { hook: "cancel-credit" },
          )
        : nothing,
      reopen:
        reopens && bill.leftUnpaid !== true
          ? billActionRow("split.action", () => this.#dispatch("split-after-print-bill", target), {
              hook: "reopen",
            })
          : nothing,
    };
  }

  /** A bill of the party moves whole unless it is paid or abandoned: the server refuses `bill.paid`
   * and `tab.not_open`. */
  #movable(): boolean {
    return this.party !== null && this.#chargeable();
  }

  #targetPicker(): TemplateResult {
    const forTables =
      this.actionVerb === "move" || this.actionVerb === "join" || this.actionVerb === "move-bill";
    if (forTables) return this.#tablePicker();
    const targets = this.#otherBills();
    const kept = this.#shownBillLabel();
    const body =
      targets.length === 0
        ? html`<p class="empty">${t("table.no_other_bills")}</p>`
        : html`<div class="action-options">
            ${targets.map(
              (bill) =>
                html`<wt-choice-tile
                  check-position="none"
                  data-target=${bill.workingOrderId}
                  .label=${billLabel(bill)}
                  .hint=${this.#money(bill.total)}
                  @click=${(event: Event) => {
                    if (this.#actionControlCurrent(event)) this.#pickBill(bill);
                  }}
                ></wt-choice-tile>`,
            )}
          </div>`;
    return tableActionStep(
      "target",
      {
        title: t("table.action_merge_bills"),
        subtitle: kept ?? "",
        label:
          kept === undefined
            ? t("table.actions_title")
            : fill(t("table.merge_into"), {
                bill: currentLocale() === "es-ES" ? billLabelInText(kept) : kept,
              }),
        showLabel: targets.length > 0,
      },
      body,
      this.busy,
    );
  }

  #tablePicker(): TemplateResult {
    const moveBill = this.actionVerb === "move-bill";
    const moveDishes = this.actionStep === "move-dishes-table";
    const closed = (zoneId: string | null) =>
      this.zones.some((zone) => zone.id === zoneId && zone.closed);
    const targets = this.#tableTargets();
    const heading = this.#tablePickerHeading();
    const body = html`${
      targets.length === 0 && !moveBill
        ? html`<p class="empty">${t("table.no_other_tables")}</p>`
        : html`<div class="action-options">
            ${
              moveBill
                ? html`<wt-choice-tile
                    check-position="none"
                    data-target="counter"
                    .label=${t("table.to_counter")}
                    .hint=${closed(this.counterZoneId) ? t("floor.closed") : ""}
                    @click=${() => this.#moveBillToCounter()}
                  ></wt-choice-tile>`
                : nothing
            }
            ${targets.map((table) => {
              const guests = table.party?.guestCount;
              const occupiedHint =
                guests == null
                  ? t("floor.status_seated")
                  : countText(guests, "table.menu_guests", "table.menu_guest");
              return tableTarget(
                table,
                this.party?.id,
                (picked) => this.#pickTable(picked),
                true,
                closed(table.zoneId),
                moveBill || moveDishes ? this.#targetTableName(table) : undefined,
                moveDishes ? occupiedHint : undefined,
              );
            })}
          </div>`
    }`;
    return tableActionStep(
      "target",
      {
        title: t(
          moveDishes
            ? "table.action_move_dishes"
            : moveBill
              ? "table.action_move_bill"
              : this.actionVerb === "move"
                ? "table.action_move_guests"
                : "table.action_join",
        ),
        subtitle: moveDishes
          ? this.#moveDishesSubtitle()
          : moveBill
            ? (this.#shownBillLabel() ?? "")
            : this.party === null
              ? ""
              : this.#partyScope(this.party),
        label: heading,
        showLabel: moveBill || moveDishes,
      },
      body,
      this.busy,
      this.relocationRefusal === ""
        ? nothing
        : html`<div class="table-action-message" ?data-move-bill-refusal=${moveBill}>
            ${formMessage(this.relocationRefusal)}
          </div>`,
    );
  }

  #targetTableName(table: TableState): string {
    const name = tableShownName(table);
    return /^\d+$/.test(name) ? fill(t("floor.table_title"), { table: name }) : name;
  }

  #moveDishesSubtitle(): string {
    const bill = this.#shownBillLabel();
    return bill === undefined
      ? ""
      : fill(t("table.move_dishes_heading"), {
          bill: currentLocale() === "es-ES" ? billLabelInText(bill) : bill,
        });
  }

  #tablePickerHeading(): string {
    if (this.actionStep === "move-dishes-table") return t("table.move_dishes_to");
    const party = this.party;
    if (party === null) return t("table.actions_title");
    if (this.actionVerb === "move-bill") {
      const bill = this.#shownBillLabel();
      return bill === undefined
        ? t("table.actions_title")
        : fill(t("table.move_bill_heading").replace(/:$/, ""), { bill });
    }
    const key = this.actionVerb === "move" ? "table.move_guests_heading" : "table.join_heading";
    return t(key).replace("{party}", () => this.#partyScope(party));
  }

  #dishSources(): DishSources {
    return {
      lines: this.lines,
      balance: this.#balanceShown(),
      allergy: this.#allergy()?.snapshot ?? null,
      setMenus: this.#setMenus,
    };
  }

  #dishGroupsFor(sources: DishSources): PickGroups {
    const grouped = this.#dishGroups;
    if (grouped !== undefined && sameSources(grouped.sources, sources)) return grouped.groups;
    const keyOf = apartInSetMenus(sources.setMenus, fallbackPortionKeys(sources));
    const groups = pickGroups(sources.lines, keyOf, sources.balance);
    this.#dishGroups = { sources, groups };
    return groups;
  }

  #moveDishesRows(
    picks: Picks = this.moveDishesPicks,
    sources: DishSources = this.#dishSources(),
  ): PickRow[] {
    return pickRows(this.#dishGroupsFor(sources), picks);
  }

  #tidyMovePicks(): void {
    const drawn = this.#moveDishesDrawn;
    if (this.actionStep !== "move-dishes" || drawn === undefined || this.moveDishesPicks.size === 0)
      return;
    const sources = this.#dishSources();
    if (sameSources(drawn, sources)) return;
    const next = tidyPicks(drawn.rows, this.#dishGroupsFor(sources), this.moveDishesPicks);
    if (samePicks(next, this.moveDishesPicks)) return;
    this.moveDishesPicks = next;
    this.#actionScope?.changed();
  }

  /** The chosen destination while it is still offered: a re-read can take a bill out of the party's
   * bills or present it after it was chosen. */
  #moveDishesChosen(): DishDestination | undefined {
    const to = this.moveDishesTo;
    if (to === null || to === undefined) return to;
    if (typeof to === "object")
      return this.#tableTargets().some((table) => table.id === to.toTableId) ? to : undefined;
    return this.#otherOpenBills().some((bill) => bill.workingOrderId === to) ? to : undefined;
  }

  /** A re-read that stops or starts offering the chosen destination changes what is unsaved. */
  #countMoveDestination(): void {
    const chosen = this.#moveDishesChosen();
    if (chosen === this.#moveDishesCounted) return;
    this.#moveDishesCounted = chosen;
    this.#actionScope?.changed();
  }

  #looseMenuDishes(source: BillSetMenuState | undefined, picks: Picks): PlacedDish[] {
    return (
      source?.dishes.filter(
        ({ lineId, setMenuLineId }) => picks.has(lineId) && !picks.has(setMenuLineId),
      ) ?? []
    );
  }

  #moveDishesBlocker(
    chosen: DishDestination | undefined,
    source: BillSetMenuState | undefined,
    lineIds: readonly string[],
  ): { message?: string; blocked: boolean } {
    const picks = new Set(lineIds);
    const loose = this.#looseMenuDishes(source, picks);
    if (source === undefined || chosen === undefined || loose.length === 0)
      return { blocked: false };
    const cancelled = this.lines.find(
      (line) =>
        compareDecimal(decimal(line.cancelledQuantity ?? "0"), decimal("0")) > 0 &&
        loose.some(({ lineId }) => lineId === line.id),
    );
    if (cancelled !== undefined)
      return {
        blocked: true,
        message: fill(t("table.move_dishes_cancelled"), { dish: this.#nameForLine(cancelled) }),
      };
    return { blocked: false };
  }

  /** A set menu's mark names its dishes on the bill; any other dish's says it is waiting. */
  #pickMark(line: TabLine, dishes: readonly PlacedDish[], lines: readonly TabLine[]): string {
    const names = dishes
      .filter(({ setMenuLineId }) => setMenuLineId === line.id)
      .flatMap(({ lineId }) => {
        const dish = lines.find(({ id }) => id === lineId);
        return dish === undefined ? [] : [this.#nameForLine(dish)];
      });
    return names.length > 0
      ? fill(t("table.move_dishes_includes"), { dishes: conjunctionList(names, currentLocale()) })
      : this.#waitingMark(line);
  }

  #moveDishesStep(): TemplateResult {
    const sources = this.#dishSources();
    const rows = this.#moveDishesRows(this.moveDishesPicks, sources);
    this.#moveDishesDrawn = { ...sources, rows };
    const lineIds = pickedLineIds(rows, this.moveDishesPicks);
    const chosen = this.#moveDishesChosen();
    const blocker = this.#moveDishesBlocker(chosen, sources.setMenus, lineIds);
    const canMove = lineIds.length > 0 && chosen !== undefined && !blocker.blocked;
    const bills = this.#otherOpenBills();
    const inText = (bill: string) => (currentLocale() === "es-ES" ? billLabelInText(bill) : bill);
    const toBill = bills.find((bill) => bill.workingOrderId === chosen);
    const table =
      chosen !== null && typeof chosen === "object"
        ? this.tables.find((table) => table.id === chosen.toTableId)
        : undefined;
    const to =
      table !== undefined
        ? fill(t("table.move_dishes_table_destination"), { table: this.#targetTableName(table) })
        : toBill === undefined
          ? t("table.move_dishes_new_destination")
          : fill(t("table.move_dishes_destination"), { bill: inText(billNumberLabel(toBill)) });
    const picksMenu = sources.setMenus?.setMenus.some(({ lineId }) =>
      this.moveDishesPicks.has(lineId),
    );
    const count = picksMenu
      ? countText(lineIds.length, "order_counts.items", "order_counts.items_one")
      : countText(lineIds.length, "table.move_dishes_count", "table.move_dishes_count_one");
    const heading = {
      title: t("table.action_move_dishes"),
      subtitle: this.#moveDishesSubtitle(),
      label: t("table.move_dishes_how_many"),
      showLabel: true,
    };
    const destination = (key: string, label: string, to: string | null) =>
      html`<wt-choice-tile
        variant="pill"
        data-move-dishes-to=${key}
        .label=${label}
        .selected=${chosen === to}
        ?disabled=${this.busy}
        @click=${(event: Event) => {
          if (!this.#actionControlCurrent(event)) return;
          this.moveDishesTo = to;
          this.#actionScope?.changed();
        }}
      ></wt-choice-tile>`;
    const body = html`<till-portion-picker
        mode="quantity"
        .rows=${rows}
        .picks=${this.moveDishesPicks}
        .nameOf=${(line: TabLine) => this.#nameForLine(line)}
        .markOf=${(line: TabLine) => this.#pickMark(line, sources.setMenus?.dishes ?? [], sources.lines)}
        .money=${(amount: string) => this.#money(amount)}
        @portion-picks=${(event: CustomEvent<{ picks: string[] }>) => {
          event.stopPropagation();
          if (!this.#actionControlCurrent(event)) return;
          this.moveDishesPicks = new Set(event.detail.picks);
          this.#actionScope?.changed();
        }}
      ></till-portion-picker>
      <h2 class="table-action-list-label" id="move-dishes-to-heading" data-move-dishes-to-heading>
        ${t("table.move_dishes_to")}
      </h2>
      <div class="move-dishes-destinations" role="group" aria-labelledby="move-dishes-to-heading">
        ${bills.map((bill) => destination(bill.workingOrderId, billLabel(bill), bill.workingOrderId))}
        ${destination("new", t("table.new_bill_menu"), null)}
        ${
          this.#tableTargets().length === 0
            ? nothing
            : html`<wt-choice-tile
                variant="pill"
                data-move-dishes-to="table"
                .label=${table === undefined ? t("table.move_dishes_another_table") : this.#targetTableName(table)}
                .selected=${table !== undefined}
                ?disabled=${this.busy}
                @click=${(event: Event) => {
                  if (!this.#actionControlCurrent(event)) return;
                  this.actionStep = "move-dishes-table";
                  this.#stepFocus = "step";
                }}
              ></wt-choice-tile>`
        }
      </div>`;
    const footer = html`<div class="table-action-message" role="status" data-move-price-preview>
        ${blocker.message === undefined ? nothing : html`<p>${blocker.message}</p>`}
      </div>
      <wt-foot-button-bar>
        <wt-button
          data-move-dishes-confirm
          variant=${canMove ? "primary" : "secondary"}
          ?disabled=${!canMove || this.busy}
          @click=${(event: Event) => this.#confirmMoveDishes(event)}
        >
          <span class="move-dishes-action-label">
            ${
              lineIds.length === 0 || chosen === undefined
                ? t("table.move_dishes_confirm")
                : fill(t("table.move_dishes_action"), { count, to })
            }
          </span>
        </wt-button>
      </wt-foot-button-bar>`;
    return tableActionStep("move-dishes", heading, body, this.busy, footer);
  }

  #backToDishes(): void {
    this.#relocationPrompt = null;
    this.relocationRefusal = "";
    this.actionStep = "move-dishes";
    this.#stepFocus = "step";
  }

  #confirmMoveDishes(event: Event): void {
    const button = event.currentTarget as HTMLElementTagNameMap["wt-button"];
    if (!this.#actionControlCurrent(event) || button.disabled) return;
    const lineIds = pickedLineIds(this.#moveDishesRows(), this.moveDishesPicks);
    const destination = this.#moveDishesChosen();
    if (lineIds.length === 0 || destination === undefined) return;
    const rows = this.#moveDishesRows();
    const picks = this.moveDishesPicks;
    const toTable = destination !== null && typeof destination === "object";
    this.#closeActions();
    const review = () => {
      if (!this.isConnected || this.actionStep !== "closed") return;
      this.actionVerb = "move-dishes";
      this.actionStep = "move-dishes";
      this.moveDishesPicks = tidyPicks(rows, this.#dishGroupsFor(this.#dishSources()), picks);
      this.moveDishesTo = toTable ? undefined : destination;
      this.moveDishesTo = this.#moveDishesChosen();
      this.#stepFocus = "step";
      this.#watchActions();
    };
    const detail: MoveDishesDetail = toTable
      ? { lineIds, toBillId: null, ...destination, review }
      : { lineIds, toBillId: destination, review };
    this.#dispatch("move-dishes", detail);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-table-order-screen": TillTableOrderScreen;
  }
}
