import type { PartyAllergySnapshot } from "@waitron/module";
import { allergyMark, allergyMarkStyles } from "./party-allergy-mark.js";
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { keyed } from "lit/directives/keyed.js";
import { baseStyles, Gestures, preventTouchContextMenu, visuallyHiddenStyles } from "@waitron/ui";
import { scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import {
  decimal,
  formatMoney,
  shareByWeight,
  subtractDecimal,
  sumDecimals,
  type BillSetMenuState,
} from "@waitron/shared";
import type {
  CurrentOrderRow,
  CurrentOrders,
  ReleaseReminder,
  TabLine,
} from "../api/kitchen-api.js";
import { clockTime, currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { type SentSlice, byFiringOrder } from "../state/sent-panel.js";
import { sentPortionsApart, sentRowPortionKey } from "../state/portion-groups.js";
import {
  type SentRow,
  type SentSection,
  sentPortionId,
  sentSections,
} from "../state/sent-sections.js";
import { sentMenuDishes } from "../state/set-menus.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { coursePriceText, setMenuTag, setMenuTagStyles } from "./set-menu-presentation.js";
import {
  delayUntil,
  fireWarningAge,
  fireWarningWords,
  nextFireWarningChange,
  reminderDueAt,
} from "../state/release-reminder.js";
import { optionNames } from "./option-snapshot.js";
import { groupName } from "./group-name.js";
import { nutritionIcons, nutritionIconStyles } from "./nutrition-icons.js";
import { nutritionDietLabels } from "../diet-labels.js";
import { sentCompanion, sentRow, sentRowStyles, sentStateWords } from "./sent-row.js";
import {
  OpenSentRow,
  type RowPortions,
  type SentServe,
  followRow,
  rowPortions,
  sentOpenControls,
  sentOpenStyles,
  sentRowDrawn,
} from "./sent-row-open.js";
import {
  boxState,
  portionsBelow,
  sentPortions,
  sentUnfoldStyles,
  unfoldArrow,
  unfolds,
} from "./sent-row-unfold.js";
import { revealOpenBox, scrollAreaOf } from "./row-text.js";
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
  @property({ attribute: false }) setMenus: BillSetMenuState | null = null;
  @property({ attribute: false }) coursePrices?: ReadonlyMap<string, CoursePrice>;
  #setMenuDishes = new Map<string, { setMenuId: string; price: string }>();

  static override styles = [
    baseStyles,
    nutritionIconStyles,
    setMenuTagStyles,
    allergyMarkStyles,
    sentRowStyles,
    sentOpenStyles,
    sentUnfoldStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      section {
        min-width: 0;
      }
      [data-sent-panel] {
        padding-block-end: var(--wt-space-3);
      }
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .group[data-dragging] {
        outline: var(--wt-focus-ring);
      }
      .section-title[data-group-drag] {
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
        touch-action: none;
        user-select: none;
      }
      [data-serve-all]:not([disabled]) {
        --wt-action-text: var(--wt-color-primary-text);
      }
      /* A word, not a block: its tap area spills into the heading's own padding (or, on a line of
         its own, the equal gap above it), so the heading stays as tall as its words. Padding equal
         to each spill keeps the word where it would sit without the tap area. */
      [data-serve-all] {
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-action-weight: var(--wt-font-weight-bold);
        --wt-action-border-color: transparent;
        --wt-action-padding: var(--wt-space-3) var(--wt-space-2)
          var(--wt-course-heading-padding-bottom);
        margin-block: calc(-1 * var(--wt-space-3))
          calc(-1 * var(--wt-course-heading-padding-bottom));
      }
      .reminder {
        display: grid;
        gap: var(--wt-space-2);
        padding: var(--wt-space-3);
        background: var(--wt-color-surface-raised);
        overflow-wrap: anywhere;
      }
      .reminder-actions:not([hidden]) {
        display: flex;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
    `,
  ];
  @property() scope = "";
  @property() billId = "";
  @property({ attribute: false }) snapshot: SentOrdersSnapshot | null = null;
  @property({ attribute: false }) billLabels: ReadonlyMap<string, string> = new Map();
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) now?: number;
  #opening = "";
  readonly #open = new OpenSentRow();
  /** The unfolded rows, each by its portions as it stood when unfolded, for the bill and party
   * shown: a serve can move a row's first portion to another row. */
  #unfolded: RowPortions[] = [];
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
  @state() private dragging: string | null = null;
  #headingPress?: { id: string; target: EventTarget; expected: HeldOrder };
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
      holdDrag: ({ target }) => {
        if (target === this.#headingPress?.target && !this.busy)
          this.dragging = this.#headingPress.id;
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
      this.#unfolded = [];
      this.#releaseHeading();
    }
    const rows = this.#rowsOfModel();
    this.#open.keep(opening, rows, this.#portionsOf(rows));
    // An open row of several dishes is drawn unfolded: one followed into a row it did not unfold,
    // as when a serve or the kitchen joins its dish to another row, closes.
    const open = rows.find((row) => this.#open.is(opening, row.id));
    if (open !== undefined && unfolds(open) && !this.#unfoldedIn(rows).has(open.id))
      this.#open.toggle(opening, open);
  }
  protected override updated(): void {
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
      sentRowPortionKey(slice, lines, apart(slice)),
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
    return { sections, reminder: current.reminder, courseNames, linesById, slices };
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
  #reorder(expected: HeldOrder, groupId: string, to: number): void {
    if (!this.isConnected || this.busy) return;
    const current = this.#heldOrder();
    if (
      current === undefined ||
      current.scope !== expected.scope ||
      current.billId !== expected.billId ||
      current.revision !== expected.revision ||
      current.ids.length !== expected.ids.length ||
      current.ids.some((id, index) => id !== expected.ids[index])
    )
      return;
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
      this.#headingPress = { id, target, expected };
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
    this.dragging = null;
    this.#headingPress = undefined;
  }
  #dropHeading(x: number, y: number): void {
    const press = this.#headingPress;
    const hit = this.shadowRoot?.elementFromPoint(x, y);
    const target =
      hit?.closest<HTMLElement>("[data-group-drag]") ??
      hit?.closest("wt-course-heading")?.querySelector<HTMLElement>("[data-group-drag]");
    if (press && this.dragging === press.id && target) {
      const id = target.dataset.groupDrag!;
      const from = press.expected.ids.indexOf(press.id);
      const index = press.expected.ids.indexOf(id);
      const rect = target.getBoundingClientRect();
      const gap = index + (y >= rect.y + rect.height / 2 ? 1 : 0);
      if (index >= 0) this.#reorder(press.expected, press.id, gap - (from < gap ? 1 : 0));
    }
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
    const live = [...rows, ...this.#portionsOf(rows)].find((each) => each.id === row.id);
    if (live === undefined || sentRowDrawn(live, this.lines) !== drawn) return;
    const line = sentPortionId(live.lead);
    const lands = this.#portionsOf(this.#rowsOfModel()).find(
      (each) => sentPortionId(each.lead) === line && each.state !== "served",
    );
    this.#open.serving(opening, live, lands?.id);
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
  /** Every drawn row, and the portions of those unfolded. */
  #rows(): SentRow[] {
    const rows = this.#rowsOfModel();
    return [...rows, ...this.#portionsOf(rows)];
  }
  /** The ids of the rows of `rows` drawn unfolded: a row that holds a dish its unfolded row did
   * not, as when a serve or the kitchen moves one into a row nobody unfolded, stays folded. */
  #unfoldedIn(rows: readonly SentRow[]): Set<string> {
    return new Set(
      this.#unfolded.flatMap((stood) => {
        const row = followRow(rows, stood);
        return row !== undefined &&
          unfolds(row) &&
          row.slices.every((slice) => stood.portions.includes(sentPortionId(slice)))
          ? [row.id]
          : [];
      }),
    );
  }
  #portionsOf(rows: readonly SentRow[]): SentRow[] {
    const unfolded = this.#unfoldedIn(rows);
    return rows.filter((row) => unfolded.has(row.id)).flatMap(sentPortions);
  }
  /** A row's tap: an unfolded row with one of its dishes open opens, staying unfolded; another
   * unfolded or open row closes and folds; any other opens, unfolding when it holds several
   * dishes, and every other row folds. A portion's tap opens or closes it alone. */
  #clickRow(row: SentRow, event: MouseEvent, portion = false): void {
    if (event.detail === 0 || !this.#suppressClick) {
      const opening = this.#opening;
      const unfolded = this.#unfoldedIn(this.#rowsOfModel()).has(row.id);
      if (portion) this.#open.toggle(opening, row, true);
      else if (unfolded && sentPortions(row).some((each) => this.#open.is(opening, each.id)))
        this.#open.toggle(opening, row);
      else if (this.#open.is(opening, row.id) || unfolded) {
        if (this.#open.is(opening, row.id)) this.#open.toggle(opening, row);
        this.#unfolded = [];
      } else {
        this.#open.toggle(opening, row);
        this.#unfolded = unfolds(row) ? [rowPortions(row)] : [];
      }
      this.requestUpdate();
    }
    this.#releasePointer();
    if (this.#open.is(this.#opening, row.id)) void this.revealOpen();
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
    return html`${names === "" ? nothing : `${names}\u00a0· `}${sentStateWords(state, firedAt, this.#heldNow())}`;
  }
  #heldActions(section: SentSection, expected: HeldOrder): TemplateResult {
    const group = section.group!;
    const index = expected.ids.indexOf(group.id);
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
      <wt-button
        slot="end"
        variant="secondary"
        data-group-fire=${group.id}
        ?disabled=${this.busy}
        aria-label=${`${t("table.group_fire")} · ${groupName(group)}`}
        @click=${() => this.#groupCommand("fire-group", group.id)}
        >${t("table.group_fire")}</wt-button
      >`;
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
  ): TemplateResult {
    const id = section.group?.id ?? "";
    const held = isHeld(section);
    const released = servable(section.rows);
    const now = this.#displayNow();
    const opening = this.#opening;
    const unfoldedIds = this.#unfoldedIn(this.#rowsOfModel());
    return html`<section
      class="group"
      data-sent-section=${id}
      data-held-group=${held ? id : nothing}
      ?data-dragging=${held && this.dragging === id}
    >
      <wt-course-heading level="3">
        ${
          held
            ? html`<span
                class="section-title"
                data-section-title
                data-group-drag=${id}
                @contextmenu=${preventTouchContextMenu}
                @pointerdown=${(event: PointerEvent) => this.#pressHeading(id, event)}
                >${this.#title(section)}</span
              >`
            : html`<span class="section-title" data-section-title>${this.#title(section)}</span>`
        }
        ${held ? this.#heldActions(section, expected) : nothing}
        ${!held || released.length > 0 ? this.#serveAll(section, released) : nothing}
      </wt-course-heading>
      <ul
        @pointercancel=${() => this.#releasePointer()}
        @pointerleave=${() => this.#releasePointer()}
      >
        ${repeat(
          section.rows,
          (row) => row.id,
          (row) => {
            const unfolded = unfoldedIds.has(row.id);
            return html`${this.#row(section, linesById, row, opening, now, {
              end: unfoldArrow(row, unfolded, (event) => this.#clickRow(row, event)),
              expanded: unfolds(row) ? unfolded : undefined,
            })}${unfolded ? sentPortions(row).map((portion) => this.#row(section, linesById, portion, opening, now, { portion: portion.id })) : nothing}`;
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
  #row(
    section: SentSection,
    linesById: SentModel["linesById"],
    row: SentRow,
    opening: string,
    now: number,
    view: { end?: TemplateResult | typeof nothing; portion?: string; expanded?: boolean },
  ): TemplateResult {
    const open = this.#open.is(this.#opening, row.id);
    const state = open ? boxState(row, now, this.#heldNow()) : undefined;
    const { lineId, lineNo } = row.lead.row;
    const line = linesById.get(lineId);
    return sentRow({
      row,
      heading: section.title.state,
      now,
      heldNow: this.#heldNow(),
      ...this.#rowPrice(row, view.portion !== undefined),
      options:
        this.coursePrices !== undefined && line?.lineNo === lineNo
          ? optionNames(line.optionSnapshots)
          : [],
      marks: this.#marks(row.lead.row),
      press: (event) => this.#pressLine(row, event),
      open: (event) => this.#clickRow(row, event, view.portion !== undefined),
      opened: open ? this.#openControls(row, opening, section.group?.id ?? null, state) : nothing,
      stateInBox: state !== undefined,
      ...view,
    });
  }
  #openControls(
    row: SentRow,
    opening: string,
    groupId: string | null,
    state?: TemplateResult | string,
  ): TemplateResult {
    const drawn = sentRowDrawn(row, this.lines);
    const shown = (serve: SentServe) => JSON.stringify([serve, drawn, groupId]);
    return sentOpenControls({
      row,
      state,
      busy: this.busy,
      press: (serve, event) => {
        if (event.button !== 0) return;
        for (const [id, press] of this.#servePresses)
          if (press.target === event.currentTarget) this.#servePresses.delete(id);
        this.#servePresses.set(event.pointerId, {
          target: event.currentTarget!,
          shown: shown(serve),
        });
      },
      serve: (serve, event) =>
        this.#serveRow(row, serve, drawn, groupId, shown(serve), opening, event),
      details: (event) => {
        if (this.#fromOpenRow(row, opening, event)) this.#info(row);
      },
    });
  }
  #rowPrice(row: SentRow, portion: boolean) {
    const total = { price: this.#money(row.amount), inMenu: false };
    const lines = new Map(row.slices.map(({ row: line }) => [line.lineId, line]));
    const prices = [...lines.values()].map((line) => {
      const price = this.coursePrices?.get(line.lineId);
      const cancelled = decimal(line.cancelledQuantity ?? "0");
      if (price === undefined || (Number(cancelled) === 0 && !portion)) return price;
      const active = subtractDecimal(decimal(line.quantity), cancelled);
      const [cancelledAmount, activeAmount] = shareByWeight(price.amount, [cancelled, active]);
      if (row.state === "cancelled_charged") return { ...price, amount: cancelledAmount! };
      // A row of one dish unfolded from a line takes one dish's share of the line's price.
      const one = decimal("1");
      const amount = portion
        ? shareByWeight(activeAmount!, [one, subtractDecimal(active, one)])[0]!
        : activeAmount!;
      return { ...price, amount };
    });
    if (prices.some((price) => price === undefined)) return total;
    const covered = prices.every((price) => price!.covered);
    const amount = sumDecimals(prices.map((price) => price!.amount));
    return { price: coursePriceText({ amount, covered }), inMenu: covered && Number(amount) === 0 };
  }
  #reminder(model: SentModel): TemplateResult | typeof nothing {
    const reminder = model.reminder;
    const section = model.sections.find(
      (section) => isHeld(section) && section.group?.id === reminder?.groupId,
    );
    const dueAt = reminderDueAt(reminder);
    if (!section || dueAt === Number.POSITIVE_INFINITY) return nothing;
    const now = this.#displayNow();
    const due = dueAt <= now;
    const group = section.group!;
    const names = due ? "" : this.#courseNames(section);
    const label = groupName(group);
    const warning = due
      ? `${fireWarningWords(reminder, "table.reminder_due")} · ${fireWarningAge(dueAt, now)}`
      : t("table.reminder_at").replace("{time}", clockTime(dueAt));
    return html`<div class="reminder" data-group-reminder=${due ? "due" : "waiting"}>
      <span>${[label, ...(names === "" ? [] : [names]), warning].join(" · ")}</span>
      <div class="reminder-actions" ?hidden=${!due && group.remindAt === null}>
        ${
          group.remindAt === null
            ? nothing
            : html`<wt-button
                variant="secondary"
                data-reminder-unsnooze
                aria-label=${`${t("table.reminder_clear_snooze")} · ${label}`}
                ?disabled=${this.busy}
                @click=${() => this.#groupCommand("unsnooze-group", group.id)}
                >${t("table.reminder_clear_snooze")}</wt-button
              >`
        }
        ${
          !due
            ? nothing
            : html`<wt-button
                  variant="secondary"
                  data-reminder-snooze
                  ?disabled=${this.busy}
                  @click=${() => this.#groupCommand("snooze-group", group.id)}
                  >${t("table.reminder_snooze").replace("{n}", "5")}</wt-button
                >
                <wt-button
                  variant=${this.busy ? "secondary" : "primary"}
                  data-reminder-fire
                  aria-label=${`${t("table.group_fire")} · ${label}`}
                  ?disabled=${this.busy}
                  @click=${() => this.#groupCommand("fire-group", group.id)}
                  >${t("table.group_fire")}</wt-button
                >`
        }
      </div>
    </div>`;
  }
  protected override render(): TemplateResult | typeof nothing {
    const live = this.#model();
    const model = live === null ? null : (this.#pressedModel ?? live);
    if (!model || model.sections.length === 0) return nothing;
    const expected = this.#heldOrder()!;
    return html`<section data-sent-panel ?data-course-prices=${this.coursePrices !== undefined}>
      <h2 class="visually-hidden">${t("table.sent_title")}</h2>
      ${this.#reminder(model)}
      ${repeat(
        model.sections,
        (section) => section.group?.id ?? null,
        (section) => this.#section(section, expected, model.linesById),
      )}
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-sent-orders": TillSentOrders;
  }
}
