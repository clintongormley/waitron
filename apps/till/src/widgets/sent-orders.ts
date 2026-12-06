import type { PartyAllergySnapshot } from "@waitron/module";
import type { BillDiscountsView } from "./bill-discount-row.js";
import { allergyMark } from "./party-allergy-mark.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { keyed } from "lit/directives/keyed.js";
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
import {
  sentPortionsApart,
  sentRowPortionKey,
  sentSliceNotPrinted,
} from "../state/portion-groups.js";
import {
  type SentRow,
  type SentSection,
  rowAwaitsPayment,
  sentPortionId,
  sentSections,
} from "../state/sent-sections.js";
import { sentMenuDishes } from "../state/set-menus.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { setMenuTag } from "./set-menu-presentation.js";
import { delayUntil, nextFireWarningChange, reminderDueAt } from "../state/release-reminder.js";
import { optionNames } from "./option-snapshot.js";
import { groupName } from "./group-name.js";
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
import { revealOpenBox, scrollAreaOf } from "./row-text.js";
import { sentOrderReminder } from "./sent-order-reminder.js";
import { HeldHeadingDrag } from "./sent-heading-drag.js";
import { sentOrdersStyles } from "./sent-orders-styles.js";
import { sentPortionPrices, sentRowPrice } from "./sent-row-prices.js";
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
interface HeldOrder {
  scope: string;
  billId: string;
  revision: number;
  ids: string[];
}
export interface SentReorderDetail {
  expected: HeldOrder;
  heldGroupIds: string[];
}
interface SentModel {
  sections: SentSection[];
  reminder: ReleaseReminder | null;
  unprintedLineIds: ReadonlySet<string>;
  courseNames: ReadonlyMap<string, string>;
  linesById: ReadonlyMap<string, TabLine>;
  /** Each slice the sections list, by line id and kind; the first one listed. */
  slices: ReadonlyMap<string, SentSlice>;
}
const sliceId = (slice: SentSlice) => JSON.stringify([slice.row.lineId, slice.kind]);
const isHeld = (section: SentSection) => section.title.state === "held";

/** The slices a row's information and hold name: what is left of it, or else all of it. */
const infoMembers = (row: SentRow) => (row.left.length > 0 ? row.left : row.slices);
/** The served slices a row joins to what is left of it, which its information names apart. */
const servedBeside = (row: SentRow) =>
  row.left.length > 0 ? row.slices.filter((slice) => slice.kind === "served") : [];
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
  @property({ attribute: false }) billLabels: ReadonlyMap<string, string> = new Map();
  /** The bill's pending discounts; one on a dish is drawn under its row. */
  @property({ attribute: false }) discounts: BillDiscountsView | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) floor: Element | null = null;
  /** The dish whose Change… step is open, whose open row's More sheet stays open while busy. */
  @property({ attribute: false }) holdOpenLineId: string | undefined;
  @property({ type: Boolean }) tablePayFirst = false;
  @property({ attribute: false }) now?: number;
  /** What an open row's More sheet holds, given the row and its drawn price. */
  @property({ attribute: false }) sheetFor?: (
    row: SentRow,
    price: string,
  ) => TemplateResult | typeof nothing;
  #opening = "";
  readonly #open = new OpenSentRow();
  /** The unfolded row, by its portions as it stood when unfolded, for the bill and party shown: a
   * serve can move a row's first portion to another row. */
  #unfolded?: RowPortions;
  #unfoldedFor?: { model: SentModel | null; stood?: RowPortions; row?: SentRow };
  readonly #portionsByRow = new WeakMap<SentRow, SentRow[]>();
  #pressedModel: SentModel | null = null;
  #pressedNow?: number;
  #gestures?: Gestures;
  #pressed?: {
    row: SentRow;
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
          this.#info(press.row);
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
    if (opening !== this.#opening) {
      this.#opening = opening;
      this.#pressedModel = null;
      this.#pressedNow = undefined;
      this.#pressed = undefined;
      this.#unfolded = undefined;
      this.#releaseHeading();
    }
    if (this.#headingPress && !this.#canReorder(this.#headingPress.expected))
      this.#releaseHeading();
    const rows = this.#rowsOfModel();
    const unfolded = this.#unfoldedRow();
    this.#open.keep(opening, rows, unfolded && this.#portionsOf(unfolded));
    // An open row of several dishes is drawn unfolded: one followed into a row it did not unfold,
    // as when a serve or the kitchen joins its dish to another row, closes.
    const open = rows.find((row) => this.#open.is(opening, row.id));
    if (open !== undefined && unfolds(open) && open.id !== unfolded?.id) this.#open.close();
  }
  /** Whether the last render drew anything; `data-empty` says so to the screen's layout. */
  #drawn = false;
  protected override updated(): void {
    this.toggleAttribute("data-empty", !this.#drawn);
    this.#holdFocus();
    clearTimeout(this.#reminderTimer);
    clearTimeout(this.#ageTimer);
    if (this.now !== undefined) return;
    if (
      this.#model()?.sections.some((section) => section.rows.some((row) => row.state === "ready"))
    )
      this.#ageTimer = setTimeout(() => this.requestUpdate(), 20_000);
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
    ];
    const built = this.#built;
    if (built?.inputs.every((input, index) => input === inputs[index])) return built.model;
    const model = this.#build();
    this.#built = { inputs, model };
    return model;
  }
  #build(): SentModel | null {
    const current = this.#current();
    if (current === null) return null;
    const apart = sentPortionsApart(this.allergy, this.#setMenuDishes);
    const lines = this.#groupingLines(current);
    const sections = sentSections(current, this.billId, (slice) =>
      sentRowPortionKey(
        slice,
        lines,
        apart(slice),
        sentSliceNotPrinted(slice, this.unprintedLineIds),
      ),
    );
    const courseNames = new Map<string, string>();
    for (const course of current.retainedCourses)
      if (!courseNames.has(course.id)) courseNames.set(course.id, course.name);
    const slices = new Map<string, SentSlice>();
    for (const section of sections)
      for (const row of section.rows)
        for (const slice of row.slices)
          if (!slices.has(sliceId(slice))) slices.set(sliceId(slice), slice);
    const linesById = new Map(this.lines.map((line) => [line.id, line]));
    return {
      sections,
      reminder: current.reminder,
      unprintedLineIds: this.unprintedLineIds,
      courseNames,
      linesById,
      slices,
    };
  }
  /** The bill's lines rows are grouped by: a line the bill reads served while the current orders
   * have it waiting takes its waiting facts from the current orders, whose kitchen record is the
   * ticket item the bill line's state and movability are read from. After a serve or an Undo the
   * two arrive in either order, and the served line's facts would part it from its row for that
   * draw. A line read the other way round needs nothing: a served portion's grouping reads none
   * of what serving changes. */
  #groupingLines(current: CurrentOrders): TabLine[] {
    const waiting = new Map(
      [...current.ungrouped, ...current.groups.flatMap((group) => group.rows)]
        .filter((row) => row.servedAt === null)
        .map((row) => [row.lineId, row.kitchen]),
    );
    return this.lines.map((line) => {
      const kitchen = waiting.get(line.id);
      return line.servedAt === null || kitchen === undefined
        ? line
        : {
            ...line,
            servedAt: null,
            state: kitchen?.state ?? null,
            movable: kitchen?.movable ?? false,
          };
    });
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
    const unfolded = this.#unfoldedRow();
    const portions = unfolded && rows.includes(unfolded) ? this.#portionsOf(unfolded) : [];
    const live = [...rows, ...portions].find((each) => each.id === row.id);
    if (live === undefined || sentRowDrawn(live, this.lines) !== drawn) return;
    const line = sentPortionId(live.lead);
    this.#open.serving(
      opening,
      live,
      () =>
        portions.find((each) => sentPortionId(each.lead) === line && each.state !== "served")?.id,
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
    const served = servedBeside(row);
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
  #pressLine(row: SentRow, event: PointerEvent): void {
    const slice = row.lead;
    this.#releaseHeading();
    this.#suppressClick = false;
    if (this.busy) return;
    const target = event.composedPath()[0];
    if (target === undefined) return;
    this.#pressed = { row, scope: this.scope, billId: this.billId, target };
    if (slice.kind === "fired") {
      this.#pressedModel = this.#model();
      this.#pressedNow = this.now ?? Date.now();
    }
  }
  #rowsOfModel(): SentRow[] {
    return (this.#model()?.sections ?? []).flatMap((section) => section.rows);
  }
  /** Every drawn row, and the portions of the one unfolded. */
  #rows(): SentRow[] {
    const unfolded = this.#unfoldedRow();
    return [...this.#rowsOfModel(), ...(unfolded ? this.#portionsOf(unfolded) : [])];
  }
  /** The live row drawn unfolded: a row that holds a dish its unfolded
   * row did not, as when a serve or the kitchen moves one into a row nobody unfolded, stays
   * folded. */
  #unfoldedRow(): SentRow | undefined {
    const model = this.#model();
    const stood = this.#unfolded;
    const known = this.#unfoldedFor;
    if (known?.model === model && known.stood === stood) return known.row;
    const row = stood && followRow(this.#rowsOfModel(), stood);
    const shown =
      row !== undefined &&
      unfolds(row) &&
      row.slices.every((slice) => stood!.portions.includes(sentPortionId(slice)));
    this.#unfoldedFor = { model, stood, row: shown ? row : undefined };
    return this.#unfoldedFor.row;
  }
  #portionsOf(row: SentRow): SentRow[] {
    let portions = this.#portionsByRow.get(row);
    if (portions === undefined) this.#portionsByRow.set(row, (portions = sentPortions(row)));
    return portions;
  }
  /** A row's tap: an unfolded row with one of its dishes open opens, staying unfolded; another
   * unfolded or open row closes and folds; any other opens, unfolding when it holds several
   * dishes, and every other row folds. A portion's tap opens or closes it alone. */
  #clickRow(row: SentRow, event: MouseEvent, portion = false): void {
    if (event.detail === 0 || !this.#suppressClick) {
      const opening = this.#opening;
      const open = this.#open.is(opening, row.id);
      const unfolded = row.id === this.#unfoldedRow()?.id;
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
    }
    this.#releasePointer();
    if (this.#open.is(this.#opening, row.id)) void this.revealOpen();
  }
  /** The open row's More while the open row is `lineId`'s: a step from its sheet opens beside it,
   * and Back opens its sheet again. */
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
    return section.title.courseIds.map((id) => names?.get(id) ?? t("table.course_none")).join(", ");
  }
  #title(section: SentSection): TemplateResult {
    const names = this.#courseNames(section);
    const { state, firedAt } = section.title;
    const waiting = this.#waitingForPayment(section);
    return html`${names === "" ? nothing : `${names}\u00a0· `}${waiting ? t("table.awaiting_payment") : sentStateWords(state, firedAt, this.#heldNow())}`;
  }
  #waitingForPayment(section: SentSection): boolean {
    return this.tablePayFirst && section.group === null && section.rows.some(rowAwaitsPayment);
  }
  #heldActions(section: SentSection, expected: HeldOrder, fireInReminder: boolean): TemplateResult {
    const group = section.group!;
    const index = expected.ids.indexOf(group.id);
    const fireAction = fireInReminder
      ? nothing
      : html`<wt-button
          slot="end"
          variant="secondary"
          data-group-fire=${group.id}
          ?disabled=${this.busy}
          aria-label=${`${t("table.group_fire")} · ${groupName(group)}`}
          @click=${() => this.#groupCommand("fire-group", group.id)}
          >${t("table.group_fire")}</wt-button
        >`;
    return html`${
      expected.ids.length < 2
        ? nothing
        : keyed(
            JSON.stringify(expected),
            html`<wt-row-actions
              slot="end"
              data-group-more=${group.id}
              label=${`${t("shell.more")} · ${groupName(group)}`}
              align="end"
            >
              ${
                index > 0
                  ? html`<wt-button
                      icon="menu-up"
                      data-group-earlier
                      ?disabled=${this.busy}
                      @click=${() => this.#reorder(expected, group.id, index - 1)}
                      >${t("table.group_earlier")}</wt-button
                    >`
                  : nothing
              }
              ${
                index < expected.ids.length - 1
                  ? html`<wt-button
                      icon="menu-down"
                      data-group-later
                      ?disabled=${this.busy}
                      @click=${() => this.#reorder(expected, group.id, index + 1)}
                      >${t("table.group_later")}</wt-button
                    >`
                  : nothing
              }
            </wt-row-actions>`,
          )
    }
    ${fireAction}`;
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
  ): TemplateResult {
    const id = section.group?.id ?? "";
    const held = isHeld(section);
    const label = held && fireInReminder ? t("table.group_held_later") : undefined;
    const released = servable(section.rows);
    const now = this.#displayNow();
    const opening = this.#opening;
    const unfoldedId = this.#unfoldedRow()?.id;
    return html`<section
      class="group"
      data-sent-section=${id}
      data-held-group=${held ? id : nothing}
    >
      <wt-course-heading level="3" mark=${label ? "held" : nothing} mark-label=${label ?? nothing}>
        ${
          held
            ? html`<span
                class="section-title"
                data-section-title
                data-group-drag=${id}
                @contextmenu=${preventTouchContextMenu}
                @pointerdown=${(event: PointerEvent) => this.#pressHeading(id, event)}
                >${fireInReminder ? this.#courseNames(section) || groupName(section.group!) : this.#title(section)}</span
              >`
            : html`<span class="section-title" data-section-title>${this.#title(section)}</span>`
        }
        ${held ? this.#heldActions(section, expected, fireInReminder) : nothing}
        ${released.length > 0 || (!held && !this.#waitingForPayment(section)) ? this.#serveAll(section, released) : nothing}
      </wt-course-heading>
      <ul
        @pointercancel=${() => this.#releasePointer()}
        @pointerleave=${() => this.#releasePointer()}
      >
        ${repeat(
          section.rows,
          (row) => row.id,
          (row) => {
            const unfolded = row.id === unfoldedId;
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
      press: (event) => this.#pressLine(row, event),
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
      () => this.#courseNames(section),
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
    const saved =
      this.tablePayFirst &&
      model.sections.some(({ group, rows }) => group === null && rows.some(rowAwaitsPayment));
    return html`<section data-sent-panel ?data-course-prices=${this.coursePrices !== undefined}>
      <h2 class="visually-hidden">${t(saved ? "table.saved_dishes" : "table.sent_title")}</h2>
      ${repeat(
        model.sections,
        (section) => section.group?.id ?? null,
        (section) => {
          const fireInReminder =
            isHeld(section) &&
            section.group?.id === model.reminder?.groupId &&
            reminderDueAt(model.reminder) <= now;
          return html`${this.#reminder(section, model.reminder, now)}${this.#section(section, expected, model.linesById, fireInReminder)}`;
        },
      )}
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-sent-orders": TillSentOrders;
  }
}
