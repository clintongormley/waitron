import type { PartyAllergySnapshot } from "@waitron/module";
import type { BillDiscountsView } from "./bill-discount-row.js";
import { allergyMark } from "./party-allergy-mark.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { Gestures, preventTouchContextMenu, type WtRowActions } from "@waitron/ui";
import { scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import { decimal, formatMoney, type BillSetMenuState } from "@waitron/shared";
import type {
  CurrentOrderRow,
  CurrentOrders,
  ReleaseReminder,
  TabLine,
} from "../api/kitchen-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { type SentSlice, byFiringOrder } from "../state/sent-panel.js";
import { sentSliceNotPrinted } from "../state/portion-groups.js";
import {
  type SentRow,
  type SentSection,
  rowAwaitsPayment,
  sentPortionId,
} from "../state/sent-sections.js";
import { sentMenuDishes } from "../state/set-menus.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { setMenuTag } from "./set-menu-presentation.js";
import { delayUntil, nextFireWarningChange, reminderDueAt } from "../state/release-reminder.js";
import { optionNames } from "./option-snapshot.js";
import { courseNamesText, groupName, headingName } from "./group-name.js";
import { nutritionIcons } from "./nutrition-icons.js";
import { nutritionDietLabels } from "../diet-labels.js";
import { sentCompanion, sentRow, sentRowDiscounts, sentStateWords } from "./sent-row.js";
import {
  OpenSentRow,
  type RowPortions,
  type SentServe,
  followRow,
  rowPortions,
  sentRowControls,
  sentRowDrawn,
  openRowMore,
} from "./sent-row-open.js";
import { sentPortions, unfolds } from "../state/sent-portions.js";
import { boxState, portionsBelow, unfoldArrow } from "./sent-row-unfold.js";
import { RowQuantities } from "./row-quantities.js";
import { revealOpenBox, scrollAreaOf } from "./row-text.js";
import { sentOrderReminder } from "./sent-order-reminder.js";
import { type HeldOrder, sentHeldActions } from "./sent-held-actions.js";
import { HeldHeadingDrag } from "./sent-heading-drag.js";
import { buildSentModel, type SentModel, sliceId } from "./sent-orders-model.js";
import { sentOrdersStyles } from "./sent-orders-styles.js";
import { sentPortionPrices, sentRowPrice } from "./sent-row-prices.js";
import { courseDishCount, courseKey, courseSections, doneCourses } from "./sent-course-sections.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-course-heading.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "./fired-ago.js";

export interface SentOrdersSnapshot {
  scope: string;
  billId: string;
  current: CurrentOrders;
}
export interface SentLineInfo {
  lineId: string;
  workingOrderId: string;
  kind: SentSlice["kind"];
  /** Present when the row shows several identical portions: every member, by line number. */
  lineIds?: string[];
  /** Present when the row joins served portions to what is left: the served ones, by line number. */
  servedLineIds?: string[];
}
export interface SentReorderDetail {
  expected: HeldOrder;
  heldGroupIds: string[];
}
const isHeld = (section: SentSection) => section.title.state === "held";

/** The slices a row's information names: what is left of it, or else all of it. */
const infoMembers = (row: SentRow) => (row.left.length > 0 ? row.left : row.slices);
const firedLeft = (rows: readonly SentRow[]) =>
  rows.flatMap((row) => row.left).filter((slice) => slice.kind === "fired");
const servable = (rows: readonly SentRow[]) =>
  firedLeft(rows).filter((slice) => slice.row.released);

@customElement("till-sent-orders")
export class TillSentOrders extends LitElement {
  @property({ attribute: false }) allergy: PartyAllergySnapshot | null = null;
  /** The bill's lines, which say which rows are identical portions; none known groups none. */
  @property({ attribute: false }) lines: readonly TabLine[] = [];
  @property({ attribute: false }) unprintedLineIds: ReadonlySet<string> = new Set();
  @property({ attribute: false }) setMenus: BillSetMenuState | null = null;
  @property({ attribute: false }) coursePrices?: ReadonlyMap<string, CoursePrice>;
  #setMenuDishes = new Map<string, { setMenuId: string; price: string }>();

  static override styles = sentOrdersStyles;
  @property() scope = "";
  @property() billId = "";
  @property({ attribute: false }) snapshot: SentOrdersSnapshot | null = null;
  /** Each held group's heading, by its id; one not given is headed by its courses. */
  @property({ attribute: false }) heldNames: ReadonlyMap<string, string> = new Map();
  @property({ attribute: false }) billLabels: ReadonlyMap<string, string> = new Map();
  /** The bill's pending discounts; one on a dish is drawn under its row. */
  @property({ attribute: false }) discounts: BillDiscountsView | null = null;
  @property({ type: Boolean }) busy = false;
  /** As `wt-step-sheet`'s. */
  @property({ attribute: false }) floor: Element | null = null;
  /** The dish whose Change… step is open, whose open row's More sheet stays open while busy. */
  @property({ attribute: false }) holdOpenLineId: string | undefined;
  @property({ type: Boolean }) tablePayFirst = false;
  @property({ type: Boolean }) hasDraft = false;
  @property({ attribute: false }) now?: number;
  /** What an open row's More sheet holds, given the row and its drawn price. */
  @property({ attribute: false }) sheetFor?: (
    row: SentRow,
    price: string,
  ) => TemplateResult | typeof nothing;
  #opening = "";
  #doneOpen = false;
  readonly #courseOpen = new Map<string, boolean>();
  readonly #open = new OpenSentRow();
  /** The unfolded row, by its portions as it stood when unfolded, for the bill and party shown: a
   * serve can move a row's first portion to another row. */
  #unfolded?: RowPortions;
  readonly #portionsByRow = new WeakMap<SentRow, SentRow[]>();
  #pressedModel: SentModel | null = null;
  #pressedNow?: number;
  #gestures?: Gestures;
  #pressed?: {
    row: SentRow;
    portion: boolean;
    scope: string;
    billId: string;
    target: EventTarget;
  };
  #suppressClick = false;
  /** A serve sent from the keyboard on the open row's focused button: focus stays in that row, on
   * a Serve of the same kind where there is one, until the row draws other than as it was pressed,
   * a pointer presses anywhere, or the person moves focus. If the box closes on the same bill and
   * party with focus fallen to the page, focus goes to the first row now holding one of the row's
   * `portions`. */
  #focusAfterServe?: {
    opening: string;
    kind: SentServe["kind"];
    drawn: string;
    portions: string[];
  };
  readonly #headingDrag = new HeldHeadingDrag();
  #headingPress?: { id: string; heading: HTMLElement; target: EventTarget; expected: HeldOrder };
  /** By pointer, the Serve button its primary button or finger went down on and what that offered
   * then: a redraw keeps the button and rebinds its click to the new draw, so the release is
   * checked against this. A record ends when its press is cancelled, is let go with the button
   * outside the release's event path, or opens a context menu with the button in its path; when
   * another press goes down on the same button; and when that button's click reads it. */
  readonly #servePresses = new Map<number, { target: EventTarget; shown: string }>();
  readonly #startPointer = () => this.#releaseHeading();
  readonly #endServePress = (event: PointerEvent) => {
    const press = this.#servePresses.get(event.pointerId);
    if (press && (event.type === "pointercancel" || !event.composedPath().includes(press.target)))
      this.#servePresses.delete(event.pointerId);
  };
  readonly #dropServePresses = (event: Event) => {
    const path = event.composedPath();
    for (const [id, press] of this.#servePresses)
      if (path.includes(press.target)) this.#servePresses.delete(id);
  };
  readonly #endFocusHold = () => {
    this.#focusAfterServe = undefined;
  };
  #focusing = false;
  readonly #focusMoved = () => {
    if (!this.#focusing) this.#focusAfterServe = undefined;
  };
  /** A move to an element outside the open row ends the hold; focus dropped to the page, with no
   * element to go to, is what the hold mends. */
  readonly #focusLeft = (event: Event) => {
    const to = (event as FocusEvent).relatedTarget;
    if (to instanceof Node && this.renderRoot.querySelector("li[data-open]")?.contains(to) !== true)
      this.#focusAfterServe = undefined;
  };
  #reminderTimer?: ReturnType<typeof setTimeout>;
  #ageTimer?: ReturnType<typeof setTimeout>;
  #built?: { inputs: readonly unknown[]; model: SentModel | null };

  constructor() {
    super();
    new LocaleChangeController(this);
    new RowQuantities(this);
  }
  override connectedCallback(): void {
    this.#opening = "";
    super.connectedCallback();
    this.addEventListener("pointerdown", this.#startPointer, true);
    document.addEventListener("pointerdown", this.#endFocusHold, true);
    document.addEventListener("pointerup", this.#endServePress, true);
    document.addEventListener("pointercancel", this.#endServePress, true);
    document.addEventListener("contextmenu", this.#dropServePresses, true);
    // On the shadow root: a move between two of its controls does not reach the host.
    this.renderRoot.addEventListener("focusin", this.#focusMoved);
    this.renderRoot.addEventListener("focusout", this.#focusLeft);
    this.#gestures = new Gestures(this, {
      holdStart: ({ target }) => {
        if (target === this.#pressed?.target) this.#suppressClick = true;
      },
      holdDrag: ({ target, x, y }) => {
        const press = this.#headingPress;
        if (press?.target === target && this.#canReorder(press.expected))
          this.#headingDrag.move(this.shadowRoot!, press, x, y);
      },
      longPress: ({ target }) => {
        const press = this.#pressed;
        if (
          press &&
          target === press.target &&
          press.scope === this.scope &&
          press.billId === this.billId
        )
          this.#tapRow(press.row, press.portion);
        this.#releaseHeading();
      },
      pan: ({ dy }) => {
        if (this.#headingPress) this.#scrollHeading(dy);
        this.#suppressClick = true;
        this.#releasePointer();
      },
      holdDrop: ({ x, y }) => {
        this.#dropHeading(x, y);
        this.#releasePointer();
      },
      cancel: () => {
        this.#suppressClick = true;
        this.#releaseHeading();
        this.#releasePointer();
      },
    });
    this.requestUpdate();
  }
  override disconnectedCallback(): void {
    this.removeEventListener("pointerdown", this.#startPointer, true);
    document.removeEventListener("pointerdown", this.#endFocusHold, true);
    document.removeEventListener("pointerup", this.#endServePress, true);
    document.removeEventListener("pointercancel", this.#endServePress, true);
    document.removeEventListener("contextmenu", this.#dropServePresses, true);
    this.#servePresses.clear();
    this.renderRoot.removeEventListener("focusin", this.#focusMoved);
    this.renderRoot.removeEventListener("focusout", this.#focusLeft);
    this.#focusAfterServe = undefined;
    this.#gestures?.disconnect();
    this.#gestures = undefined;
    this.#pressed = undefined;
    this.#pressedModel = null;
    this.#pressedNow = undefined;
    this.#releaseHeading();
    clearTimeout(this.#reminderTimer);
    clearTimeout(this.#ageTimer);
    super.disconnectedCallback();
  }
  protected override willUpdate(changed: ReadonlyMap<PropertyKey, unknown>): void {
    if (changed.has("setMenus")) this.#setMenuDishes = sentMenuDishes(this.setMenus);
    const opening = JSON.stringify([this.scope, this.billId]);
    const changedOrder = opening !== this.#opening;
    if (changedOrder) {
      this.#opening = opening;
      this.#doneOpen = false;
      this.#courseOpen.clear();
      this.#pressedModel = null;
      this.#pressedNow = undefined;
      this.#pressed = undefined;
      this.#unfolded = undefined;
      this.#releaseHeading();
    }
    if (changed.has("hasDraft")) this.#courseOpen.clear();
    if (this.#headingPress && !this.#canReorder(this.#headingPress.expected))
      this.#releaseHeading();
    const rows = this.#rowsOfModel();
    const unfolded = this.#unfoldedRows();
    const oldBox = this.renderRoot.querySelector("li[data-open]");
    const oldFocus = (this.renderRoot as ShadowRoot).activeElement;
    if (!changedOrder && oldBox !== null) this.#closeFoldedRow(oldBox, oldFocus);
    if (
      this.#focusAfterServe === undefined &&
      this.#open.portion() &&
      oldFocus?.matches("[data-sent-serve], [data-sent-more]") &&
      oldBox?.contains(oldFocus)
    )
      this.#focusAfterServe = { opening, kind: "one", drawn: "", portions: [] };
    this.#open.keep(opening, rows, this.#visiblePortions(rows, unfolded));
    // A row of several dishes stays open only if its portions are visible.
    const open = rows.find((row) => this.#open.is(opening, row.id));
    if (open !== undefined && unfolds(open) && !unfolded.includes(open)) this.#open.close();
  }
  #closeFoldedRow(row: Element, focused: Element | null): void {
    const id = row.closest<HTMLElement>("[data-sent-section]")?.dataset.sentSection;
    if (id === undefined) return;
    const { done } = courseSections(this.#model()?.sections ?? [], this.#displayNow());
    const completed = done.some(({ section }) => courseKey(section) === id);
    if (completed ? this.#doneOpen : (this.#courseOpen.get(id) ?? !this.hasDraft)) return;
    this.#open.close();
    this.#unfolded = undefined;
    if (!row.contains(focused)) return;
    this.#focusAfterServe = undefined;
    const selector = completed
      ? "[data-done]"
      : `[data-sent-section="${CSS.escape(id)}"] wt-course-heading`;
    void this.updateComplete.then(async () => {
      const heading = this.renderRoot.querySelector<LitElement>(selector);
      await heading?.updateComplete;
      if (
        document.activeElement === document.body ||
        (this.renderRoot as ShadowRoot).activeElement === focused
      )
        heading?.focus({ preventScroll: true });
    });
  }
  #drawn = false;
  protected override updated(): void {
    this.toggleAttribute("data-empty", !this.#drawn);
    this.#holdFocus();
    clearTimeout(this.#reminderTimer);
    clearTimeout(this.#ageTimer);
    if (this.now !== undefined) return;
    const sections = this.#model()?.sections ?? [];
    const nextDone = courseSections(sections, Date.now()).next;
    const ready = sections.some((section) => section.rows.some((row) => row.state === "ready"));
    const delay = Math.min(nextDone - Date.now(), ready ? 20_000 : Infinity);
    if (Number.isFinite(delay)) this.#ageTimer = setTimeout(() => this.requestUpdate(), delay);
    const dueAt = reminderDueAt(this.#current()?.reminder);
    if (Number.isFinite(dueAt)) {
      const next = nextFireWarningChange(dueAt, Date.now());
      this.#reminderTimer = setTimeout(() => this.requestUpdate(), delayUntil(next));
    }
  }
  #current(): CurrentOrders | null {
    return this.snapshot?.scope === this.scope && this.snapshot.billId === this.billId
      ? this.snapshot.current
      : null;
  }
  /** Keyed on the snapshot's fields, not the snapshot itself: the order screen wraps the same
   * read in a new snapshot on every draw. */
  #model(): SentModel | null {
    const inputs = [
      this.snapshot?.current,
      this.snapshot?.scope,
      this.snapshot?.billId,
      this.scope,
      this.billId,
      this.lines,
      this.unprintedLineIds,
      this.allergy,
      this.#setMenuDishes,
      this.discounts,
    ];
    const built = this.#built;
    if (built?.inputs.every((input, index) => input === inputs[index])) return built.model;
    const current = this.#current();
    const model =
      current === null
        ? null
        : buildSentModel(
            current,
            this.billId,
            this.lines,
            this.unprintedLineIds,
            this.allergy,
            this.#setMenuDishes,
            this.discounts,
          );
    this.#built = { inputs, model };
    return model;
  }
  #dispatch(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  #heldOrder(): HeldOrder | undefined {
    const current = this.#current();
    if (current === null) return;
    return {
      scope: this.scope,
      billId: this.billId,
      revision: current.revision,
      ids: current.groups
        .filter((group) => group.state === "held")
        .sort(byFiringOrder)
        .map((group) => group.id),
    };
  }
  #canReorder(expected: HeldOrder): boolean {
    if (!this.isConnected || this.busy) return false;
    const current = this.#heldOrder();
    return !(
      current === undefined ||
      current.scope !== expected.scope ||
      current.billId !== expected.billId ||
      current.revision !== expected.revision ||
      current.ids.length !== expected.ids.length ||
      current.ids.some((id, index) => id !== expected.ids[index])
    );
  }
  #reorder(expected: HeldOrder, groupId: string, to: number): void {
    if (!this.#canReorder(expected)) return;
    const from = expected.ids.indexOf(groupId);
    if (from < 0 || to < 0 || to >= expected.ids.length || from === to) return;
    const heldGroupIds = [...expected.ids];
    heldGroupIds.splice(from, 1);
    heldGroupIds.splice(to, 0, groupId);
    this.#dispatch("reorder-held", { expected, heldGroupIds } satisfies SentReorderDetail);
  }
  #pressHeading(id: string, event: PointerEvent): void {
    const expected = this.#heldOrder();
    const target = event.composedPath()[0];
    this.#pressed = undefined;
    this.#releaseHeading();
    if (expected !== undefined && target !== undefined)
      this.#headingPress = { id, heading: event.currentTarget as HTMLElement, target, expected };
  }
  #scrollHeading(dy: number): void {
    const parents = scrollAncestors(this).slice(1);
    for (const target of [...parents, document.scrollingElement]) {
      if (!(target instanceof HTMLElement)) continue;
      if (
        target !== document.scrollingElement &&
        !/auto|scroll/.test(getComputedStyle(target).overflowY)
      )
        continue;
      const before = target.scrollTop;
      target.scrollTop -= dy;
      if (target.scrollTop !== before) return;
    }
  }
  #releaseHeading(): void {
    this.#headingDrag.clear();
    this.#headingPress = undefined;
  }
  #dropHeading(x: number, y: number): void {
    const press = this.#headingPress;
    const drop = press && this.#headingDrag.destination(this.shadowRoot!, press, x, y);
    if (press && drop) this.#reorder(press.expected, press.id, drop.to);
    this.#releaseHeading();
  }
  /** `groupId` names the section a heading's Serve all belongs to (null: the ungrouped one), whose
   * live rows must still hold everything it showed. */
  #serve(displayed: readonly { lineId: string; quantity: string }[], groupId: string | null): void {
    if (!this.isConnected || this.busy || displayed.length === 0) return;
    const sections = (this.#model()?.sections ?? []).filter(
      (section) => (section.group?.id ?? null) === groupId,
    );
    const current = new Map(
      servable(sections.flatMap((section) => section.rows)).map((slice) => [
        slice.row.lineId,
        slice.quantity,
      ]),
    );
    if (displayed.some((item) => current.get(item.lineId) !== item.quantity)) return;
    this.#dispatch("serve-lines", { items: displayed.map((item) => ({ ...item })) });
    this.#releasePointer();
  }
  /** Whether `event` came from the open row's box as it stands, for the bill and party now shown,
   * `row` having been drawn open under `opening`. */
  #fromOpenRow(row: SentRow, opening: string, event: Event): boolean {
    const now = JSON.stringify([this.scope, this.billId]);
    const button = event.currentTarget;
    return (
      opening === now &&
      this.#open.is(now, row.id) &&
      button instanceof Element &&
      this.renderRoot.querySelector("li[data-open]")?.contains(button) === true
    );
  }
  /** Sends `serve` only while the live list holds `row` in the section of `groupId` (null: the
   * ungrouped one) with every portion as `drawn`, and, for a click from a pointer that went down on
   * the button, only when it offered the same, `shown`, as the pointer went down. A click with no
   * press recorded is checked at the click alone, as a key's is. */
  #serveRow(
    row: SentRow,
    serve: SentServe,
    drawn: string,
    groupId: string | null,
    shown: string,
    opening: string,
    event: Event,
  ): void {
    const pointer = (event as MouseEvent).detail !== 0;
    const pressed = [...this.#servePresses].find(
      ([, press]) => press.target === event.currentTarget,
    );
    if (pressed !== undefined) this.#servePresses.delete(pressed[0]);
    if (!this.isConnected || this.busy || !this.#fromOpenRow(row, opening, event)) return;
    if (pointer && pressed !== undefined && pressed[1].shown !== shown) return;
    const rows =
      this.#model()
        ?.sections.filter((section) => (section.group?.id ?? null) === groupId)
        .flatMap((section) => section.rows) ?? [];
    const portions = this.#unfoldedRows()
      .filter((each) => rows.includes(each))
      .flatMap((each) => this.#portionsOf(each));
    const live = [...rows, ...portions].find((each) => each.id === row.id);
    if (live === undefined || sentRowDrawn(live, this.lines) !== drawn) return;
    const line = sentPortionId(live.lead);
    this.#open.serving(
      opening,
      live,
      () =>
        [...portions, ...this.#portionsOf(live)].find(
          (each) => sentPortionId(each.lead) === line && each.state !== "served",
        )?.id,
    );
    this.#dispatch("serve-lines", { items: serve.items.map((item) => ({ ...item })) });
    if (!pointer && (this.renderRoot as ShadowRoot).activeElement === event.currentTarget)
      this.#focusAfterServe = {
        opening,
        kind: serve.kind,
        drawn,
        portions: row.slices.map(sentPortionId),
      };
    this.#releasePointer();
  }
  /** While the box's buttons are disabled, focus waits on the row's own button; Chromium would
   * otherwise drop it to the page. */
  #holdFocus(): void {
    const hold = this.#focusAfterServe;
    if (hold === undefined) return;
    const box = this.renderRoot.querySelector("li[data-open]");
    const at = (this.renderRoot as ShadowRoot).activeElement;
    const page = document.activeElement;
    const lost = at === null && (page === null || page === document.body);
    if (box === null || hold.opening !== this.#opening || (!lost && !box.contains(at))) {
      if (box === null && hold.opening === this.#opening && lost)
        this.#focusRowHolding(hold.portions);
      this.#focusAfterServe = undefined;
      return;
    }
    const usable = (selector: string) =>
      [...box.querySelectorAll<HTMLElement & { disabled: boolean }>(selector)].filter(
        (control) => !control.disabled,
      );
    const serves = usable("[data-sent-serve]");
    const target =
      serves.find((control) => control.dataset.sentServe === hold.kind) ??
      serves[0] ??
      usable("[data-sent-more]")[0] ??
      box.querySelector<HTMLElement>("[data-sent-row]");
    if (at === null || (at as HTMLButtonElement).disabled || at.matches("[data-sent-row]")) {
      const focus = () => {
        this.#focusing = true;
        if (target?.isConnected) target.focus();
        this.#focusing = false;
      };
      // A control drawn by its own element enables its inner button only once it has drawn too.
      if (target instanceof LitElement && target.isUpdatePending)
        void target.updateComplete.then(focus);
      else focus();
    }
    const live = this.#rows().find((row) => this.#open.is(this.#opening, row.id));
    if (!this.busy && (live === undefined || sentRowDrawn(live, this.lines) !== hold.drawn))
      this.#focusAfterServe = undefined;
  }
  /** Each `[data-sent-row]` button is one drawn row, in the order the drawn sections list them. */
  #focusRowHolding(portions: readonly string[]): void {
    const live = this.#model();
    const rows = (live === null ? null : (this.#pressedModel ?? live))?.sections.flatMap(
      (section) => section.rows,
    );
    const index = (rows ?? []).findIndex((row) =>
      row.slices.some((slice) => portions.includes(sentPortionId(slice))),
    );
    const button = this.renderRoot.querySelectorAll<HTMLElement>(
      "li:not([data-sent-portion]) > [data-sent-row]",
    )[index];
    this.#focusing = true;
    button?.focus();
    this.#focusing = false;
  }
  #info(row: SentRow): void {
    if (!this.isConnected || this.busy) return;
    const members = infoMembers(row);
    const served = row.servedBeside ?? [];
    const slices = this.#model()?.slices;
    const found = [...members, ...served].map((member) => slices?.get(sliceId(member)));
    const slice = found[0];
    if (slice && found.every((each) => each !== undefined))
      this.#dispatch("sent-line-info", {
        lineId: slice.row.lineId,
        workingOrderId: slice.row.workingOrderId,
        kind: slice.kind,
        ...(members.length > 1 ? { lineIds: members.map((member) => member.row.lineId) } : {}),
        ...(served.length > 0 ? { servedLineIds: served.map((member) => member.row.lineId) } : {}),
      } satisfies SentLineInfo);
    this.#releasePointer();
  }
  #groupCommand(name: string, groupId: string): void {
    if (!this.isConnected || this.busy) return;
    if (
      !this.#model()?.sections.some((section) => isHeld(section) && section.group?.id === groupId)
    )
      return;
    if (name !== "fire-group" && this.#current()?.reminder?.groupId !== groupId) return;
    this.#dispatch(name, { groupId, ...(name === "snooze-group" ? { minutes: 5 } : {}) });
  }
  #releasePointer(): void {
    this.#pressedModel = null;
    this.#pressedNow = undefined;
    this.requestUpdate();
  }
  #pressLine(row: SentRow, event: PointerEvent, portion = false): void {
    const slice = row.lead;
    this.#releaseHeading();
    this.#suppressClick = false;
    const target = event.composedPath()[0];
    if (target === undefined) return;
    this.#pressed = { row, portion, scope: this.scope, billId: this.billId, target };
    if (!this.busy && slice.kind === "fired") {
      this.#pressedModel = this.#model();
      this.#pressedNow = this.now ?? Date.now();
    }
  }
  #rowsOfModel(): SentRow[] {
    return (this.#model()?.sections ?? []).flatMap((section) => section.rows);
  }
  /** Every drawn row, and the portions of the one unfolded. */
  #rows(): SentRow[] {
    return [
      ...this.#rowsOfModel(),
      ...this.#unfoldedRows().flatMap((row) => this.#portionsOf(row)),
    ];
  }
  #unfoldedRows(): SentRow[] {
    const stood = this.#unfolded;
    if (stood === undefined) return [];
    const rows = this.#rowsOfModel();
    const primary = followRow(rows, stood);
    const chosen = this.#open.portion();
    return rows.filter(
      (row) =>
        unfolds(row) &&
        ((row === primary &&
          row.slices.every((slice) => stood.portions.includes(sentPortionId(slice)))) ||
          (row.state === "served" &&
            chosen !== undefined &&
            this.#portionsOf(row).some(
              (part) => part.id === chosen.id || part.id === chosen.lands,
            ))),
    );
  }
  #visiblePortions(rows: readonly SentRow[], unfolded: readonly SentRow[]): Map<string, SentRow> {
    const visible = new Map(
      unfolded.flatMap((row) => this.#portionsOf(row).map((part) => [part.id, part] as const)),
    );
    if (this.#open.portion())
      for (const row of rows)
        if (row.quantity === "1" && row.state !== "cancelled_charged")
          visible.set(this.#portionsOf(row)[0]!.id, row);
    return visible;
  }
  #portionsOf(row: SentRow): SentRow[] {
    let portions = this.#portionsByRow.get(row);
    if (portions === undefined) this.#portionsByRow.set(row, (portions = sentPortions(row)));
    return portions;
  }
  #clickRow(row: SentRow, event: MouseEvent, portion = false): void {
    if (event.detail !== 0 && this.#suppressClick) this.#releasePointer();
    else this.#tapRow(row, portion);
  }
  /** A row's tap: an unfolded row with one of its dishes open opens, staying unfolded; another
   * unfolded or open row closes and folds; any other opens, unfolding when it holds several
   * dishes, and every other row folds. A portion's tap opens or closes it alone. */
  #tapRow(row: SentRow, portion: boolean): void {
    const opening = this.#opening;
    const open = this.#open.is(opening, row.id);
    const unfolded = this.#unfoldedRows().some((each) => each.id === row.id);
    if (portion) this.#open.toggle(opening, row, true);
    else if (unfolded && this.#portionsOf(row).some((each) => this.#open.is(opening, each.id)))
      this.#open.toggle(opening, row);
    else if (open || unfolded) {
      if (open) this.#open.close();
      this.#unfolded = undefined;
    } else {
      this.#open.toggle(opening, row);
      this.#unfolded = unfolds(row) ? rowPortions(row) : undefined;
    }
    this.requestUpdate();
    this.#releasePointer();
    if (!this.#open.is(this.#opening, row.id)) return;
    this.#dispatch("sent-row-opened", null);
    void this.revealOpen();
  }
  /** Closes the open row and folds the unfolded one, as opening another sent row does. */
  closeOpen(): void {
    this.#open.close();
    this.#unfolded = undefined;
    this.requestUpdate();
  }
  /** The open row's More while the open row is `lineId`'s. */
  openMore(lineId: string): WtRowActions | null {
    return openRowMore(this.renderRoot, lineId);
  }
  /** The opened row's box, once drawn, above the bar at the foot of the area the list scrolls in,
   * by its last Serve button's clearance when it has one; a box too tall for that brings its last
   * Serve button there instead, though never its line above the area's top. A box with More alone
   * that is too tall to fit scrolls no further than the top of More, which stands taller than the
   * name's first line it sits on, at the area's top, scrolling back to it when it starts above. An
   * unfolded row's box that fits brings its rows of one up after it, as far as the box's top
   * allows. The screen
   * sets the clearances on its `opened-row` and `opened-serve` parts, and calls this again once it
   * has measured a new bar. */
  async revealOpen(): Promise<void> {
    await this.updateComplete;
    const box = this.renderRoot.querySelector("li[data-open]");
    if (box === null) return;
    const serves = box.querySelectorAll("[data-sent-serve]");
    revealOpenBox(
      box,
      scrollAreaOf(this),
      serves[serves.length - 1],
      box.querySelector("[data-more-only] > [data-sent-more]") ??
        box.querySelector("[data-sent-row] .row-text") ??
        undefined,
      portionsBelow(box),
    );
  }
  #displayNow(): number {
    return this.#heldNow() ?? Date.now();
  }
  /** The time while a press or the page holds it still; otherwise each fired age keeps its own. */
  #heldNow(): number | undefined {
    return this.#pressedNow ?? this.now;
  }
  #money(value: string): string {
    return formatMoney(decimal(value), currentLocale());
  }
  #marks(row: CurrentOrderRow): TemplateResult {
    return html`${nutritionIcons(row.nutrition?.allergens, nutritionDietLabels(undefined, row.nutrition?.dietaryDeclarations))}${this.coursePrices === undefined ? setMenuTag(this.#setMenuDishes.get(row.lineId)?.price) : nothing}${allergyMark(this.allergy, { kind: "working", id: row.lineId })}`;
  }
  #courseNames(section: SentSection): string {
    const names = this.#model()?.courseNames;
    return courseNamesText(section.title.courseIds.map((id) => names?.get(id)));
  }
  #sectionName(section: SentSection): string {
    const held = isHeld(section) ? this.heldNames.get(section.group!.id) : undefined;
    return held ?? this.#courseNames(section);
  }
  #title(section: SentSection): TemplateResult {
    const names = headingName(this.#sectionName(section));
    const { state, firedAt } = section.title;
    const waiting = this.#waitingForPayment(section);
    return html`${names === "" ? nothing : html`<span class="course-name">${names}</span>&nbsp;· `}${waiting ? t("table.awaiting_payment") : sentStateWords(state, firedAt, this.#heldNow())}`;
  }
  #waitingForPayment(section: SentSection): boolean {
    return this.tablePayFirst && section.group === null && section.rows.some(rowAwaitsPayment);
  }
  #serveAll(section: SentSection, released: readonly SentSlice[]): TemplateResult {
    const off = this.busy || released.length === 0;
    const groupId = section.group?.id ?? null;
    return html`<wt-button
      slot="end"
      data-serve-all
      variant="ghost"
      ?disabled=${off}
      aria-label=${section.group === null ? nothing : `${t("table.serve_group")} · ${groupName(section.group)}`}
      @click=${() =>
        this.#serve(
          released.map((slice) => ({ lineId: slice.row.lineId, quantity: slice.quantity })),
          groupId,
        )}
      >${t("table.serve_group")}</wt-button
    >`;
  }
  #section(
    section: SentSection,
    expected: HeldOrder,
    linesById: SentModel["linesById"],
    fireInReminder: boolean,
    completed?: string,
  ): TemplateResult {
    const id = section.group?.id ?? "";
    const held = isHeld(section);
    const label = held && fireInReminder ? t("table.group_held_badge") : undefined;
    const released = servable(section.rows);
    const now = this.#displayNow();
    const opening = this.#opening;
    const unfoldedRows = this.#unfoldedRows();
    const expanded =
      completed === undefined ? (this.#courseOpen.get(id) ?? !this.hasDraft) : undefined;
    const title =
      completed === undefined
        ? this.#title(section)
        : html`${this.#sectionName(section) ? `${this.#sectionName(section)} · ` : ""}${completed}`;
    return html`<section
      class="group"
      data-sent-section=${id}
      data-held-group=${held ? id : nothing}
    >
      <wt-course-heading
        level="3"
        mark=${label ? "held" : nothing}
        mark-label=${label ?? nothing}
        .expanded=${expanded}
        @wt-toggle=${(event: CustomEvent<{ open: boolean }>) => {
          this.#courseOpen.set(id, event.detail.open);
          if (
            !event.detail.open &&
            this.renderRoot
              .querySelector("li[data-open]")
              ?.closest("[data-sent-section]")
              ?.getAttribute("data-sent-section") === id
          )
            this.closeOpen();
          this.requestUpdate();
        }}
      >
        ${
          held
            ? html`<span
                class="section-title"
                data-section-title
                data-group-drag=${id}
                @contextmenu=${preventTouchContextMenu}
                @pointerdown=${(event: PointerEvent) => this.#pressHeading(id, event)}
                >${fireInReminder ? headingName(this.#sectionName(section) || groupName(section.group!)) : this.#title(section)}</span
              >`
            : html`<span class="section-title" data-section-title>${title}</span>`
        }
        ${
          held && expanded
            ? sentHeldActions(
                section.group!,
                expected,
                fireInReminder,
                this.busy,
                (groupId) => this.#groupCommand("fire-group", groupId),
                (order, groupId, to) => this.#reorder(order, groupId, to),
              )
            : nothing
        }
        ${expanded && (released.length > 0 || (!held && !this.#waitingForPayment(section))) ? this.#serveAll(section, released) : nothing}
        ${expanded === false ? html`<span slot="end" class="course-count">${courseDishCount([section])}</span>` : nothing}
      </wt-course-heading>
      <ul
        ?hidden=${expanded === false}
        @pointercancel=${() => this.#releasePointer()}
        @pointerleave=${() => this.#releasePointer()}
      >
        ${repeat(
          section.rows,
          (row) => row.id,
          (row) => {
            const unfolded = unfoldedRows.some((each) => each.id === row.id);
            return html`${this.#row(section, linesById, row, opening, now, {
              ...sentRowPrice(row, this.coursePrices, (value) => this.#money(value)),
              end: unfoldArrow(
                row,
                unfolded,
                (event) => this.#pressLine(row, event),
                (event) => this.#clickRow(row, event),
              ),
              expanded: unfolds(row) ? unfolded : undefined,
              under: sentRowDiscounts(this.discounts, row),
            })}${unfolded ? this.#portions(section, linesById, row, opening, now) : nothing}`;
          },
        )}
        ${section.companions.map((row) =>
          sentCompanion(
            row,
            this.billLabels.get(row.workingOrderId) ?? t("table.sent_other_bill"),
            this.#marks(row),
          ),
        )}
      </ul>
    </section>`;
  }
  #portions(
    section: SentSection,
    linesById: SentModel["linesById"],
    row: SentRow,
    opening: string,
    now: number,
  ): TemplateResult[] {
    const portions = this.#portionsOf(row);
    const prices = sentPortionPrices(row, portions, this.coursePrices, (value) =>
      this.#money(value),
    );
    return portions.map((portion) =>
      this.#row(section, linesById, portion, opening, now, {
        portion: portion.id,
        ...prices.get(portion.id)!,
      }),
    );
  }
  #row(
    section: SentSection,
    linesById: SentModel["linesById"],
    row: SentRow,
    opening: string,
    now: number,
    view: {
      end?: TemplateResult | typeof nothing;
      under?: TemplateResult | typeof nothing;
      portion?: string;
      expanded?: boolean;
      price: string;
      inMenu: boolean;
    },
  ): TemplateResult {
    const open = this.#open.is(this.#opening, row.id);
    const waiting = this.tablePayFirst && section.group === null && rowAwaitsPayment(row);
    const state = open && !waiting ? boxState(row, now, this.#heldNow()) : undefined;
    const { lineId, lineNo } = row.lead.row;
    const line = linesById.get(lineId);
    const groupId = section.group?.id ?? null;
    const drawn = open ? sentRowDrawn(row, this.lines) : "";
    return sentRow({
      row,
      heading: section.title.state,
      now,
      heldNow: this.#heldNow(),
      options:
        this.coursePrices !== undefined && line?.lineNo === lineNo
          ? optionNames(line.optionSnapshots)
          : [],
      marks: this.#marks(row.lead.row),
      press: (event) => this.#pressLine(row, event, view.portion !== undefined),
      open: (event) => this.#clickRow(row, event, view.portion !== undefined),
      opened: open
        ? sentRowControls({
            row,
            state,
            groupId,
            drawn,
            busy: this.busy,
            floor: this.floor,
            holdOpen: row.slices.some((slice) => slice.row.lineId === this.holdOpenLineId),
            presses: this.#servePresses,
            serve: (serve, shown, event) =>
              this.#serveRow(row, serve, drawn, groupId, shown, opening, event),
            toggle: (open, event) => {
              if (!open) this.#dispatch("sent-line-closed", null);
              else if (this.#fromOpenRow(row, opening, event)) this.#info(row);
            },
            sheet: this.sheetFor?.(row, view.price) ?? nothing,
          })
        : nothing,
      hideState: waiting || state !== undefined,
      notPrinted: sentSliceNotPrinted(
        row.lead,
        this.#pressedModel?.unprintedLineIds ?? this.unprintedLineIds,
      ),
      ...view,
    });
  }
  #reminder(section: SentSection, reminder: ReleaseReminder | null, now: number) {
    if (reminder === null || section.group?.id !== reminder.groupId || !isHeld(section))
      return nothing;
    return sentOrderReminder(
      section.group,
      reminder,
      now,
      this.#sectionName(section),
      this.busy,
      (name, groupId) => this.#groupCommand(name, groupId),
    );
  }
  protected override render(): TemplateResult | typeof nothing {
    const live = this.#model();
    const model = live === null ? null : (this.#pressedModel ?? live);
    this.#drawn = model !== null && model.sections.length !== 0;
    if (!model || !this.#drawn) return nothing;
    const expected = this.#heldOrder()!;
    const now = this.#displayNow();
    const courses = courseSections(model.sections, now);
    const saved =
      this.tablePayFirst &&
      model.sections.some(({ group, rows }) => group === null && rows.some(rowAwaitsPayment));
    return html`<section data-sent-panel ?data-course-prices=${this.coursePrices !== undefined}>
      <h2 class="visually-hidden">${t(saved ? "table.saved_dishes" : "table.sent_title")}</h2>
      ${doneCourses(
        courses.done,
        this.#doneOpen,
        (event) => {
          this.#doneOpen = event.detail.open;
          this.requestUpdate();
        },
        (section, state) => this.#section(section, expected, model.linesById, false, state),
      )}
      ${repeat(courses.active, courseKey, (section) => {
        const fireInReminder =
          isHeld(section) &&
          section.group?.id === model.reminder?.groupId &&
          reminderDueAt(model.reminder) <= now;
        return html`${this.#reminder(section, model.reminder, now)}${this.#section(section, expected, model.linesById, fireInReminder)}`;
      })}
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-sent-orders": TillSentOrders;
  }
}
