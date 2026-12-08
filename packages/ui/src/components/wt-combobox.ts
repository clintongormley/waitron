import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { guard } from "lit/directives/guard.js";
import { belongsToComposition } from "@waitron/ui-core/submit-on-enter";
import { boxedFieldStyles, fieldLabelState, fieldStyles } from "@waitron/ui-core/field-styles";
import { baseStyles, popupSurfaceStyles } from "../base-styles.js";
import { createLabelComparator, foldCache, foldForSearch, searchFor } from "@waitron/shared";
import { ChangeObserver } from "../change-observer.js";
import { subscribePageLanguage } from "../page-language.js";
import { delegatesFocusShadowRootOptions, dispatchWtChange, uniqueId } from "../interactive.js";
import { CHEVRON_DOWN_PATH, CHECK_ICON_PATH } from "./wt-icon.js";
import { PickedValues, pickedValuesStyles } from "./wt-combobox-picked-values.js";
import { searchOptions } from "./wt-combobox-search.js";
import { keepWordsWhole, tick, trailingStyles, widthOption } from "./wt-combobox-trailing.js";
import {
  cutThroughRow,
  dismissPickerPopup,
  popupIndex,
  popupPlacement,
  scrollForThreeRows,
  scrollingBox,
  watchPopupAnchor,
} from "../popup-helpers.js";

export interface ComboboxOption {
  value: string;
  label: string;
  /** Keep this row in place while sorting the options on either side. */
  fixed?: boolean;
  /** A registered wt-icon name; iconPosition places it after the label when set. */
  icon?: string;
  iconPosition?: "end";
  /** Spoken identity for an icon that distinguishes otherwise identical labels. */
  iconLabel?: string;
  /** Consecutive options with the same group render under one heading. */
  group?: string;
  /** A row that sends `wt-combobox-action` and never becomes the value. */
  action?: true;
  /** Keeps an action above the matches and names it from the trimmed search. */
  actionLabelForSearch?: (text: string) => string;
  /** Draws the row's label and icon in `--wt-color-primary-text` unless the row is disabled, so a
   * row that makes or opens something, rather than choosing a value, does not read as one more
   * item of the list. */
  primary?: true;
  /** Drawn in `--wt-color-text-muted` in the open list and on the closed field when chosen;
   * `primary` wins on a row that sets both. */
  muted?: true;
  /** A second, muted line under the label in the open list; the row's name holds both lines.
   * Never shown on the closed trigger. */
  description?: string;
  /** Short text at the end of the option and its closed trigger. A search matches it too, listing
   * an option after every option in its group whose own text matches. */
  trailing?: string;
  /** Shown, matched by the search and reachable by the arrows, but never chosen or run. */
  disabled?: boolean;
  /** How many levels the row is indented in the open list while nothing is searched for. */
  depth?: number;
  /** The closed trigger's text when this option is chosen, and the row's text and what it is
   * matched on while something is searched for; `label` otherwise. */
  valueLabel?: string;
  /** The single-choice row with value "" that restores inheritance. */
  inherited?: true;
}

export type WtComboboxVariant = "filled" | "boxed";

/** What the closed trigger shows for an option, and the text a search matches first. */
function closedText(option: ComboboxOption): string {
  return option.valueLabel ?? option.label;
}

/** With `search="auto"`, the search box shows only when there are more options than this. */
export const SEARCH_THRESHOLD = 7;

/** The icon paths for the combobox. */
export const DROPDOWN_ICONS: Record<string, string> = {
  "chevron-down": CHEVRON_DOWN_PATH,
  check: CHECK_ICON_PATH,
};

const TYPE_AHEAD_RESET_MS = 500;

interface TriggerParts {
  id: string;
  invalid: boolean;
  describedBy: string[];
  selectedText: string;
  shownText: string;
  names: string[];
  muted: boolean;
}

const NAVIGATION_KEYS = ["ArrowDown", "ArrowUp", "Home", "End"] as const;
type NavigationKey = (typeof NAVIGATION_KEYS)[number];

function isNavigationKey(key: string): key is NavigationKey {
  return (NAVIGATION_KEYS as readonly string[]).includes(key);
}

function isPrintable(event: KeyboardEvent): boolean {
  return event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** The box of the innermost element laid out before `start` inside `box` that a line at viewport `y`
 * passes through, even with only a sliver below it. Only preceding siblings are candidates, level by
 * level up to `box`, so `start`'s own containers never count as cut. */
function cutAbove(start: Element, box: HTMLElement, y: number): DOMRect | null {
  let node = start;
  while (node !== box) {
    for (
      let sibling = node.previousElementSibling;
      sibling;
      sibling = sibling.previousElementSibling
    ) {
      if (sibling.assignedSlot !== node.assignedSlot) continue;
      const rect = sibling.getBoundingClientRect();
      if (rect.top < y && rect.bottom > y) return rect;
    }
    // `box` came from the same walk (`scrollingBox`), so the walk reaches it before running out.
    const parent = (node.assignedSlot ?? node.parentNode)!;
    node = parent instanceof ShadowRoot ? parent.host : (parent as Element);
  }
  return null;
}

@customElement("wt-combobox")
export class WtCombobox extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;

  static override styles = [
    baseStyles,
    fieldStyles,
    pickedValuesStyles,
    css`
      /* min-width: 0 lets a grid or flex parent narrow the field below its unwrapped text, which
         the value then cuts with an ellipsis. */
      :host {
        display: block;
        min-width: 0;
        max-width: var(--wt-field-max-width);
      }

      /* As wide as its text, not the box, so the trigger under the rest of the box takes the
         pointer; and stopped short of the chevron. */
      .field-label {
        inset-inline-end: auto;
        max-width: calc(100% - 2 * var(--wt-space-3) - var(--wt-font-size-lg) - var(--wt-space-2));
      }

      /* The search box marks focus for an open searchable list; the trigger marks it when no search
         box exists, even while the list holds keyboard focus. */
      .field[data-open][data-search]:not([data-invalid], [data-disabled], [data-boxed]) {
        box-shadow: inset 0 calc(-1 * var(--wt-field-line-width)) 0 var(--wt-color-field-underline);
      }
      .field[data-open][data-search]:not([data-invalid], [data-disabled]) .field-label {
        color: var(--wt-color-text-muted);
      }
      .field[data-open]:not([data-search], [data-invalid], [data-disabled], [data-boxed]) {
        box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-primary);
      }
      .field[data-open]:not([data-search], [data-invalid], [data-disabled]) .field-label {
        color: var(--wt-color-field-label-focus);
      }

      .trigger {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        text-align: start;
        cursor: pointer;
      }

      :host([stable-width]) .trigger {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
      }

      :host([stable-width]) .value,
      :host([stable-width]) .width-option {
        grid-row: 1;
        grid-column: 1;
      }

      .width-option {
        height: 0;
        overflow: hidden;
        visibility: hidden;
        text-wrap: nowrap;
      }

      /* nowrap comes from text-wrap here because no-hardcoded-chrome.test.ts's keyword-colour scan
         rejects the older shorthand, whose property name begins with a colour keyword. */
      .value {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        text-wrap: nowrap;
      }

      .value.muted {
        color: var(--wt-color-text-muted);
      }

      .value.placeholder {
        color: var(--wt-color-text-muted);
      }

      .chevron {
        color: var(--wt-color-text-muted);
        flex: none;
        width: var(--wt-font-size-lg);
        height: var(--wt-font-size-lg);
      }

      [popover] {
        position: fixed;
        margin: 0;
        padding: 0;
        ${popupSurfaceStyles}
      }

      /* The panel is as wide as its content, and a text input's own default width would count. */
      .search-area {
        contain: inline-size;
        padding: var(--wt-space-2);
        box-shadow: var(--wt-shadow-1);
      }

      /* Outside contrast themes, the search's primary border and the list's active row mark focus. */
      .search:focus-visible,
      .list:focus-visible {
        outline: none;
      }

      @media (forced-colors: active) {
        .field[data-open]:not([data-search], [data-invalid], [data-disabled]) {
          outline: var(--wt-field-line-width-active) solid Highlight;
          outline-offset: calc(-1 * var(--wt-field-line-width-active));
        }

        .search:focus-visible {
          outline: var(--wt-field-line-width-active) solid Highlight;
          outline-offset: var(--wt-focus-offset);
        }

        .list:focus-visible {
          outline: var(--wt-focus-ring);
          outline-offset: calc(-1 * var(--wt-focus-offset));
        }
      }

      .search {
        width: 100%;
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-3);
        border: var(--wt-field-line-width) solid var(--wt-color-primary);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        font-size: var(--wt-text-control-font-size);
      }

      .list,
      .group-rows {
        list-style: none;
        margin: 0;
        padding: 0;
      }

      .list {
        padding: var(--wt-space-1);
        scroll-padding-block: var(--wt-space-1);
        max-height: min(60vh, calc(var(--wt-dropdown-row-height) * 6));
        overflow-y: auto;
      }

      .group-heading {
        padding: var(--wt-space-2) var(--wt-space-3) var(--wt-space-1);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }

      .option {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-height: var(--wt-dropdown-row-height);
        padding: var(--wt-space-2) var(--wt-space-3);
        padding-inline-start: calc(var(--wt-space-3) + var(--option-depth, 0) * var(--wt-space-4));
        border-radius: var(--wt-radius-md);
        cursor: pointer;
      }

      .group-rows .option {
        padding-inline-start: calc(
          var(--wt-space-3) + (1 + var(--option-depth, 0)) * var(--wt-space-4)
        );
      }

      .option-label,
      .option-text {
        flex: 1;
        min-width: 0;
      }

      .option-text {
        display: flex;
        flex-direction: column;
      }

      /* Contained so a description wraps inside the width the labels and the trigger give the
         panel instead of widening it. */
      .option-description {
        contain: inline-size;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .option[aria-selected="true"] .option-label {
        font-weight: var(--wt-font-weight-bold);
      }

      .option[aria-disabled="true"],
      .option[aria-disabled="true"] .icon {
        color: var(--wt-color-text-muted);
        cursor: not-allowed;
      }

      .inherit-icon {
        flex: none;
        color: var(--wt-color-text-muted);
      }

      .icon,
      .tick {
        flex: none;
      }

      /* --wt-color-bg, not --wt-color-surface-raised: raised equals the panel's own surface in the
         light theme, so it would be invisible. Hover adds background; .active adds an outline — the
         two compose. */
      .option:not([aria-disabled="true"]):hover {
        background: var(--wt-color-bg);
      }

      .option.active {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }

      .option.muted,
      .option.muted .icon {
        color: var(--wt-color-text-muted);
      }

      /* The icon names its own colour, so it is painted here too rather than inheriting. */
      .option.primary:not([aria-disabled="true"]),
      .option.primary:not([aria-disabled="true"]) .icon {
        color: var(--wt-color-primary-text);
      }

      /* A picture of the row's own aria-selected, never a control: an interactive checkbox inside
         role="option" is an axe nested-interactive violation, which aria-hidden does not neutralise. */
      .check {
        flex: none;
        width: var(--wt-font-size-md);
        height: var(--wt-font-size-md);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-surface);
      }

      .check.checked {
        border-color: var(--wt-color-primary);
        background: var(--wt-color-primary);
      }

      .check.checked::after {
        content: "";
        display: block;
        width: 30%;
        height: 55%;
        margin: 8% auto;
        border-inline-end: 1px solid var(--wt-color-on-primary);
        border-block-end: 1px solid var(--wt-color-on-primary);
        transform: rotate(45deg);
      }

      .option:is([aria-disabled="true"], .muted) .check.checked {
        border-color: var(--wt-color-border);
        background: var(--wt-color-surface);
      }

      .option:is([aria-disabled="true"], .muted) .check.checked::after {
        border-color: var(--wt-color-text-muted);
      }

      .empty {
        padding: var(--wt-space-2) var(--wt-space-3);
        color: var(--wt-color-text-muted);
      }

      .add {
        font-weight: var(--wt-font-weight-bold);
      }

      .field[data-boxed] {
        --wt-field-box-fill: var(--wt-color-surface);
        --wt-field-box-line-invalid: var(--wt-field-line-width-active);
      }

      .field-label.above {
        position: static;
        inline-size: fit-content;
        max-inline-size: 100%;
        margin-block-end: var(--wt-space-1);
      }

      .field[data-label-above],
      .field[data-label-above] > .field-control {
        min-block-size: var(--wt-dropdown-row-height);
      }
      /* The control and the label measure from the outer edge, so a thicker border moves neither. */
      .field[data-boxed] > .field-control {
        width: calc(100% + 2 * var(--wt-field-box-line));
        margin: calc(-1 * var(--wt-field-box-line));
      }
      .field[data-boxed] > .field-label {
        inset-inline-start: calc(
          var(--wt-space-3) + var(--wt-field-line-width) - var(--wt-field-box-line)
        );
        top: calc(var(--wt-space-2) + var(--wt-field-line-width) - var(--wt-field-box-line));
      }
      /* The control's padding leaves room above for the floated label; the box's chevron rises by
         half that difference to sit in the box's middle. */
      .field[data-boxed]:not([data-compact]):is(:not([data-label="rest"]), :focus-within) .chevron {
        translate: 0 calc((var(--wt-space-2) - var(--wt-space-3) - var(--wt-font-size-sm)) / 2);
      }
      .field[data-boxed] .value,
      .field[data-boxed] .picked-widths {
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-medium);
      }
      /* Ahead of boxedFieldStyles, whose equally specific invalid colour must win over a highlight. */
      .field[data-boxed][data-highlight] {
        --wt-field-box-line: var(--wt-field-line-width-active);
        --wt-field-box-fill: var(--wt-color-surface-lifted);
        border-color: var(--wt-color-primary);
      }
      .field[data-boxed][data-open]:not([data-search], [data-invalid], [data-disabled]) {
        --wt-field-box-line: var(--wt-field-line-width-active);
        border-color: var(--wt-color-primary);
      }
    `,
    trailingStyles,
    boxedFieldStyles,
  ];

  @property() label = "";
  /** The trigger's DOM `id` and `name`, exactly as `wt-input` uses theirs, so a named field gets a
      stable semantic id instead of a generated one. It is NOT a native form association — no
      primitive in this design system has one (design-system.md → Forms). */
  @property() name = "";
  // The host's aria-label names the field only when `label` is empty; with `hide-label` and a
  // `label`, the `label` stands first in the trigger's name.
  @property({ attribute: "aria-label" }) override ariaLabel: string | null = null;
  @property() error = "";
  @property({ type: Boolean, reflect: true }) required = false;
  @property({ type: Boolean, reflect: true }) invalid = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ attribute: false }) options: ComboboxOption[] = [];
  /** Retain a configured, chronological or lifecycle sequence instead of label order. */
  @property({ type: Boolean, attribute: "preserve-order" }) preserveOrder = false;
  @property() noResultsLabel = "No results";
  @property() searchPlaceholder = "Search";
  @property({ type: Boolean, reflect: true }) multiple = false;
  @property() value = "";
  /** Treat an offered empty-string option as a selection, while its value remains empty. In a
   * multiple choice it is the chosen row while `values` is empty, and choosing it empties them. */
  @property({ type: Boolean, attribute: "show-empty-option" }) showEmptyOption = false;
  /** Reserve each option's closed text so the field's width stays independent of the choice. */
  @property({ type: Boolean, reflect: true, attribute: "stable-width" }) stableWidth = false;
  @property({ attribute: false }) values: string[] = [];
  /** The closed field’s wording for the current set of choices. */
  @property({ attribute: "selected-values-label" }) selectedValuesLabel = "";
  @property() placeholder = "";
  @property({ attribute: "inherited-suffix" }) inheritedSuffix = "";
  @property({ type: Boolean, attribute: "in-table" }) inTable = false;
  @property({ type: Boolean, reflect: true, attribute: "allow-add" }) allowAdd = false;
  @property({ attribute: false }) addLabel: (text: string) => string = (text) => `Add '${text}'`;
  /** Whether the open list has a search box: always, only above `SEARCH_THRESHOLD` options, or
   * never. `allow-add` shows it whatever this says, because the new option is typed into it. */
  @property() search: "always" | "auto" | "never" = "always";
  /** Shown as the placeholder unless one is given, and kept as the trigger's description because a
   * placeholder disappears once something is chosen. */
  @property() hint = "";
  /** Puts `label` first in the trigger's name without drawing it, and makes the field compact. */
  @property({ type: Boolean, attribute: "hide-label" }) hideLabel = false;
  @property({ type: Boolean, attribute: "label-above" }) labelAbove = false;
  /** Always opens the list below the field, scrolling the nearest ancestor whose `overflow-y` is
   * `auto` or `scroll` (never the page) to make room, and ending the list inside both that box and
   * the window, whichever ends higher. */
  @property({ type: Boolean, attribute: "open-below" }) openBelow = false;
  /** Reserves room below the field for the open list so the next control stays clear. */
  @property({ type: Boolean, attribute: "reserve-popup-space" }) reservePopupSpace = false;
  /** Opens the list below the field, or above it when the room below is short and there is more
   * above, measuring that room inside the nearest scrolling box (and the window) rather than the
   * window alone. It adds no room to that box, and scrolls it only when neither side has room for
   * three rows. */
  @property({ type: Boolean, attribute: "stay-in-box" }) stayInBox = false;
  /** "boxed" draws a bordered box on the surface instead of the filled field (design-system.md →
   * Forms). */
  @property({ reflect: true }) variant: WtComboboxVariant = "filled";
  /** Marks a boxed field with a thicker primary border on the lifted surface. */
  @property({ type: Boolean, reflect: true }) highlight = false;
  @state() private expanded = false;
  @state() private searchText = "";
  @state() private activeIndex = -1;

  @query(".trigger") private trigger!: HTMLButtonElement;
  @query("[popover]") private popup!: HTMLElement;
  @query(".search") private searchInput!: HTMLInputElement | null;
  @query(".list") private listbox!: HTMLElement;

  // An unnamed combobox has no semantic id to give its trigger, so the label's `for` points at a
  // generated one instead.
  private readonly generatedTriggerId = uniqueId("wt-combobox-trigger");
  private readonly labelId = uniqueId("wt-combobox-label");
  private readonly listboxId = uniqueId("wt-combobox-listbox");
  private readonly valueId = uniqueId("wt-combobox-value");
  private readonly errorId = uniqueId("wt-combobox-error");
  private readonly hintId = uniqueId("wt-combobox-hint");
  private readonly inheritedId = uniqueId("wt-combobox-inherited");
  private readonly pickedValues = new PickedValues(this);
  constructor() {
    super();
    new ChangeObserver(this, subscribePageLanguage);
  }
  private order?: {
    options: ComboboxOption[];
    language: string;
    preserve: boolean;
    multiple: boolean;
    rows: ComboboxOption[];
  };

  private get orderedOptions(): ComboboxOption[] {
    const language = document.documentElement.lang;
    if (
      this.order?.options === this.options &&
      this.order.language === language &&
      this.order.preserve === this.preserveOrder &&
      this.order.multiple === this.multiple
    )
      return this.order.rows;
    const rows = [...this.options];
    const inherited = rows.findIndex((option) => this.isInheritedOption(option));
    if (inherited > 0) rows.unshift(...rows.splice(inherited, 1));
    if (!this.preserveOrder) {
      const compare = createLabelComparator(language);
      const fixed = (option: ComboboxOption) =>
        option.value === "" || option.action || option.fixed;
      for (let start = 0; start < rows.length;) {
        if (fixed(rows[start]!)) {
          start++;
          continue;
        }
        let end = start + 1;
        while (end < rows.length && !fixed(rows[end]!) && rows[end]!.group === rows[start]!.group)
          end++;
        rows.splice(
          start,
          end - start,
          ...rows.slice(start, end).sort((a, b) => compare(a.label, b.label)),
        );
        start = end;
      }
    }
    this.order = {
      options: this.options,
      language,
      preserve: this.preserveOrder,
      multiple: this.multiple,
      rows,
    };
    return rows;
  }

  private get hasSearchBox(): boolean {
    if (this.allowAdd || this.search === "always") return true;
    return this.search === "auto" && this.options.length > SEARCH_THRESHOLD;
  }

  private get filteredOptions(): ComboboxOption[] {
    return this.filter(this.orderedOptions);
  }

  private readonly foldCache = foldCache<ComboboxOption>();

  private foldedText(option: ComboboxOption): string {
    return this.foldCache(option, closedText(option));
  }

  private filter(options: ComboboxOption[]): ComboboxOption[] {
    const inherited = this.isInheritedOption(options[0]) ? options[0] : undefined;
    const search = searchFor(this.searchText);
    const actions: ComboboxOption[] = [];
    // Ranked inside each run of one group, so a group's heading is still drawn once.
    const runs: ComboboxOption[][] = [];
    for (const option of options) {
      if (option === inherited) continue;
      if (option.actionLabelForSearch) {
        actions.push(option);
        continue;
      }
      const run = runs.at(-1);
      if (run !== undefined && run[0]!.group === option.group) run.push(option);
      else runs.push([option]);
    }
    const matches = runs.flatMap((run) =>
      searchOptions(search, run, (option) => this.foldedText(option)),
    );
    return [...actions, ...(inherited ? [inherited] : []), ...matches];
  }

  private get trimmedSearch(): string {
    return this.searchText.trim();
  }

  /** The add row offers only what no existing option already is, matched on the whole label. */
  private get showAddRow(): boolean {
    if (!this.allowAdd || !this.trimmedSearch) return false;
    const query = foldForSearch(this.trimmedSearch);
    return !this.options.some((option) => this.foldedText(option) === query);
  }

  /** Keyboard navigation counts the add row as the last row, after the filtered options. */
  private get rowCount(): number {
    return this.filteredOptions.length + (this.showAddRow ? 1 : 0);
  }

  private get firstRowIndex(): number {
    const options = this.filteredOptions;
    const first = options.findIndex(
      (option) =>
        !option.actionLabelForSearch && !(this.trimmedSearch && this.isInheritedOption(option)),
    );
    if (first >= 0) return first;
    if (this.showAddRow) return options.length;
    return options.findIndex((option) => option.actionLabelForSearch);
  }

  private isInheritedOption(option: ComboboxOption | undefined): boolean {
    return !this.multiple && option?.value === "" && option.inherited === true && !option.action;
  }

  private isSelected(option: ComboboxOption): boolean {
    if (option.action) return false;
    if (this.multiple && this.showEmptyOption && option.value === "")
      return this.values.length === 0;
    return this.multiple ? this.values.includes(option.value) : this.value === option.value;
  }

  private indexOfChosen(options: ComboboxOption[]): number {
    return options.findIndex((option) => this.isSelected(option));
  }

  private get chosenOption(): ComboboxOption | undefined {
    const find = (value: string) => this.options.find((o) => !o.action && o.value === value);
    if (this.multiple) {
      const [value, second] = this.values.filter(Boolean);
      if (value === undefined) return this.showEmptyOption ? find("") : undefined;
      return second === undefined ? find(value) : undefined;
    }
    if (this.value === "") {
      const inherited = this.options.find((option) => this.isInheritedOption(option));
      return inherited ?? (this.showEmptyOption ? find("") : undefined);
    }
    return find(this.value);
  }

  // Refused while disabled because closing the panel on disable is not enough: a keystroke pressed
  // just after it closes can still reach its search box.
  private commitSelection(optionValue: string, sourceEvent: Event): void {
    if (this.disabled) return;
    if (this.multiple && this.showEmptyOption && optionValue === "") {
      if (this.values.length === 0) return;
      this.values = [];
      dispatchWtChange(this, sourceEvent, { values: this.values });
    } else if (this.multiple) {
      this.values = this.values.includes(optionValue)
        ? this.values.filter((v) => v !== optionValue)
        : [...this.values, optionValue];
      dispatchWtChange(this, sourceEvent, { values: this.values });
    } else {
      this.value = optionValue;
      dispatchWtChange(this, sourceEvent, { value: this.value });
      this.closeAndReturnFocus();
    }
  }

  /** Announces the typed text; creating the option is the consumer's, never this component's. */
  // Guarded for the same reason as commitSelection.
  private addNew(sourceEvent: Event): void {
    if (this.disabled) return;
    sourceEvent.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-combobox-add", {
        detail: { text: this.trimmedSearch },
        bubbles: true,
        composed: true,
      }),
    );
    if (!this.multiple) this.closeAndReturnFocus();
  }

  /** An action row is a command, not a choice: it announces itself and leaves the value alone. */
  // Guarded for the same reason as commitSelection.
  private runAction(option: ComboboxOption, sourceEvent: Event): void {
    if (this.disabled) return;
    sourceEvent.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-combobox-action", {
        detail: {
          value: option.value,
          ...(option.actionLabelForSearch ? { text: this.trimmedSearch } : {}),
        },
        bubbles: true,
        composed: true,
      }),
    );
    this.closeAndReturnFocus();
  }

  private activateOption(option: ComboboxOption, sourceEvent: Event): void {
    if (option.disabled) return;
    if (option.action) this.runAction(option, sourceEvent);
    else this.commitSelection(option.value, sourceEvent);
  }

  private closeAndReturnFocus(): void {
    if (this.popup.matches(":popover-open")) this.popup.hidePopover();
    this.trigger.focus();
  }

  /** A filtered panel stays on its opening side of the field. */
  private async onSearchInput(event: Event): Promise<void> {
    this.searchText = (event.target as HTMLInputElement).value;
    this.activeIndex = this.firstRowIndex;
    await this.updateComplete;
    this.positionPopup(true);
  }

  /** The list scrolls, so a moved active row has to be brought back into view once Lit has drawn it. */
  private async scrollActiveIntoView(): Promise<void> {
    await this.updateComplete;
    this.scrollRowIntoView(this.activeIndex);
  }

  private scrollRowIntoView(index: number): void {
    if (index < 0) return;
    this.shadowRoot
      ?.getElementById(`${this.listboxId}-${index}`)
      ?.scrollIntoView({ block: "nearest" });
  }

  /** The arrows wrap at both ends; ArrowUp with no row active goes to the last row. An index left
   * past the end of the rows counts as the last row. */
  private async moveActive(key: NavigationKey): Promise<void> {
    this.activeIndex = popupIndex(key, this.activeIndex, this.rowCount)!;
    await this.scrollActiveIntoView();
  }

  private activateActive(sourceEvent: Event): void {
    const options = this.filteredOptions;
    const option = options[this.activeIndex];
    if (option) this.activateOption(option, sourceEvent);
    else if (this.activeIndex === options.length && this.showAddRow) this.addNew(sourceEvent);
  }

  private async onSearchKeydown(event: KeyboardEvent): Promise<void> {
    if (belongsToComposition(event)) return;
    if (event.key === "Enter") {
      // Whether or not a row is active, so a form's submit-on-Enter never sees it.
      event.preventDefault();
      this.activateActive(event);
      return;
    }
    if (isNavigationKey(event.key)) {
      event.preventDefault();
      await this.moveActive(event.key);
    }
  }

  /** The list's own keys, used when the panel has no search box and the list holds focus. */
  private async onListKeydown(event: KeyboardEvent): Promise<void> {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      this.activateActive(event);
      return;
    }
    if (isNavigationKey(event.key)) {
      event.preventDefault();
      await this.moveActive(event.key);
      return;
    }
    if (isPrintable(event)) {
      event.preventDefault();
      const index = this.typeAhead(event.key, this.filteredOptions, this.activeIndex);
      if (index >= 0) {
        this.activeIndex = index;
        await this.scrollActiveIntoView();
      }
    }
  }

  private typed = "";
  private typedReset: ReturnType<typeof setTimeout> | undefined;

  /** The index of the option the typed text picks: the next one after `from` when the text is one
   * repeated letter, so pressing it again steps on, otherwise the first from `from` on. Action rows
   * are never picked, nor disabled ones with `skipDisabled`, which the closed trigger sets because
   * there the pick is chosen at once. -1 when nothing matches. */
  private typeAhead(
    key: string,
    options: ComboboxOption[],
    from: number,
    skipDisabled = false,
  ): number {
    clearTimeout(this.typedReset);
    this.typedReset = setTimeout(() => (this.typed = ""), TYPE_AHEAD_RESET_MS);
    this.typed += key.toLowerCase();
    const repeated = [...this.typed].every((letter) => letter === this.typed[0]);
    const text = repeated ? this.typed[0]! : this.typed;
    const start = repeated ? from + 1 : Math.max(from, 0);
    for (let step = 0; step < options.length; step += 1) {
      const index = (start + step) % options.length;
      const option = options[index]!;
      if (option.action || (skipDisabled && option.disabled)) continue;
      if (option.label.toLowerCase().startsWith(text)) return index;
    }
    return -1;
  }

  /** The chosen row, else the first. */
  private get chosenIndex(): number {
    const chosen = this.indexOfChosen(this.filteredOptions);
    return chosen >= 0 ? chosen : this.firstRowIndex;
  }

  /** The panel's control that takes the keys: the search box, or the list when there is none. */
  private focusPanelControl(): void {
    (this.searchInput ?? this.listbox).focus();
  }

  private onTriggerKeydown(event: KeyboardEvent): void {
    const open = this.popup.matches(":popover-open");
    if (open && isNavigationKey(event.key)) {
      // Focus can be back on the trigger while the list is open (onPanelFocusout allows it); the
      // panel's control is where the rest of the keys are handled.
      event.preventDefault();
      this.focusPanelControl();
      void this.moveActive(event.key);
      return;
    }
    if (this.disabled || open) {
      this.onKeydown(event);
      return;
    }
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      // Prevented, or Space also types into the search box this opens.
      event.preventDefault();
      void this.openList("chosen", "");
      return;
    }
    if (!isPrintable(event)) return;
    if (this.hasSearchBox) {
      // Prevented, or the character would also be typed into the search box once it has focus.
      event.preventDefault();
      void this.openList("first", event.key);
      return;
    }
    if (this.multiple) return;
    event.preventDefault();
    // All options, not the filtered ones: the search text left from the last opening is not shown.
    const options = this.orderedOptions;
    const current = this.indexOfChosen(options);
    const index = this.typeAhead(event.key, options, current, true);
    if (index >= 0 && index !== current) this.commitSelection(options[index]!.value, event);
  }

  /** `active` is which row starts active: none (a click), the chosen one, or the first. */
  private async openList(active: "none" | "chosen" | "first", text: string): Promise<void> {
    if (active !== "none") this.trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.searchText = text;
    // A click makes no row active, so a reopened panel neither announces a stale row through
    // aria-activedescendant nor makes the first arrow press skip the first option.
    if (active === "none") this.activeIndex = -1;
    else if (active === "chosen") this.activeIndex = this.chosenIndex;
    else this.activeIndex = this.firstRowIndex;
    // Opening synchronously makes its dimensions available before the first paint.
    this.popup.showPopover();
    window.addEventListener("resize", this.onWindowResize);
    this.stopWatchingAnchor?.();
    this.stopWatchingAnchor = watchPopupAnchor(
      this.trigger,
      () => this.positionPopup(false, false),
      () => dismissPickerPopup(this.popup, this.trigger),
    );
    this.focusPanelControl();
    // The search text changes the rows, so measure the re-rendered list. The await resolves on a
    // microtask, still ahead of the frame this paints.
    await this.updateComplete;
    this.positionPopup();
    // A click shows the chosen row, as a select does, without making it active.
    if (active === "none") this.scrollRowIntoView(this.indexOfChosen(this.filteredOptions));
    else await this.scrollActiveIntoView();
  }

  private async onTriggerClick(event: MouseEvent): Promise<void> {
    event.preventDefault();
    if (this.disabled) return;
    if (this.popup.matches(":popover-open")) {
      this.popup.hidePopover();
    } else {
      await this.openList("none", "");
    }
  }

  private panelAbove = false;
  private stopWatchingAnchor?: () => void;

  private readonly onWindowResize = (): void => {
    this.positionPopup();
    this.scrollRowIntoView(this.activeIndex);
  };

  private positionPopup(keepTop = false, makeRoom = true): void {
    if (!this.popup.matches(":popover-open")) return;
    let anchor = this.trigger.getBoundingClientRect();
    const scrollTop = this.listbox.scrollTop;
    const previousTop = this.popup.getBoundingClientRect().top;
    // Measure at the final width so wrapped rows contribute their drawn height.
    this.popup.style.width = "max-content";
    this.popup.style.minWidth = `${anchor.width}px`;
    // Rows with trailing text share their line rather than widen the list past its field.
    this.popup.style.maxWidth = `${this.hasTrailing ? anchor.width : innerWidth - 16}px`;
    keepWordsWhole(this.listbox);
    this.listbox.style.maxHeight = "";
    const natural = this.popup.getBoundingClientRect();
    const bounds = this.stayInBox ? this.boxBounds() : { top: 0, bottom: innerHeight };
    let maxHeight: number;
    if (this.openBelow) {
      maxHeight = makeRoom
        ? this.makeRoomBelow(natural.height)
        : this.boxBounds().bottom - anchor.bottom - 8;
      anchor = this.trigger.getBoundingClientRect();
    } else {
      if (this.stayInBox && !keepTop && makeRoom) {
        scrollForThreeRows(scrollingBox(this), this.listbox, anchor, bounds, natural);
        anchor = this.trigger.getBoundingClientRect();
      }
      const local = { top: anchor.top - bounds.top, bottom: anchor.bottom - bounds.top };
      const span = bounds.bottom - bounds.top;
      const placement = popupPlacement(local, natural.height, span, "above");
      if (!keepTop) this.panelAbove = placement.top < local.top;
      maxHeight = this.panelAbove
        ? Math.max(0, local.top - 8)
        : popupPlacement(local, natural.height, span, "below").maxHeight;
    }
    const extra = natural.height - this.listbox.getBoundingClientRect().height;
    const listHeight = this.listbox.getBoundingClientRect().height;
    const room = Math.max(0, Math.min(listHeight, maxHeight - extra));
    this.listbox.style.maxHeight = `${this.stayInBox && room < listHeight ? cutThroughRow(this.listbox, room) : room}px`;
    const popup = this.popup.getBoundingClientRect();
    if (this.openBelow && this.reservePopupSpace) {
      this.ownMargin ??= this.style.marginBlockEnd;
      this.style.marginBlockEnd = `${popup.height}px`;
    }
    const { left } = popupPlacement(anchor, popup.height, innerHeight, "below", {
      inline: { anchor, width: popup.width, viewportWidth: innerWidth, leftMargin: 0 },
    });
    this.popup.style.left = `${left}px`;
    this.popup.style.top = `${
      this.panelAbove
        ? Math.max(
            bounds.top + 8,
            keepTop ? Math.min(previousTop, anchor.top - popup.height) : anchor.top - popup.height,
          )
        : keepTop && !this.openBelow
          ? Math.min(previousTop, bounds.bottom - popup.height - 8)
          : anchor.bottom
    }px`;
    this.listbox.scrollTop = scrollTop;
  }

  /** Scrolls the field up inside its scrolling box until a list `height` tall fits below it, never
   * past the box's top, and on past any field above that the box's top edge would cut, never past the
   * host's top; returns the height left below the field. A margin on the host gives the
   * box room to scroll when the field sits near the end of its content. */
  private makeRoomBelow(height: number): number {
    const box = scrollingBox(this);
    const top = box ? box.getBoundingClientRect().top + box.clientTop : 0;
    const bottom = Math.min(innerHeight, box ? top + box.clientHeight : innerHeight);
    const field = this.trigger.getBoundingClientRect();
    let scroll = Math.min(field.bottom + height + 8 - bottom, field.top - top);
    if (box && scroll > 0) {
      const cut = cutAbove(this, box, top + scroll);
      if (cut)
        scroll = Math.max(
          scroll,
          Math.min(cut.bottom - top, this.getBoundingClientRect().top - top),
        );
      const room = () => box.scrollHeight - box.clientHeight - box.scrollTop;
      if (scroll > room()) {
        // Margin first fills any empty space below the content, which is less than the box is
        // tall, so a margin that much larger overflows; then trim what it overshoots.
        this.ownMargin ??= this.style.marginBlockEnd;
        const generous = (parseFloat(this.ownMargin) || 0) + scroll + box.clientHeight;
        this.style.marginBlockEnd = `${generous}px`;
        this.style.marginBlockEnd = `${Math.max(0, generous - (room() - scroll))}px`;
      }
      box.scrollTop += scroll;
    }
    return bottom - this.trigger.getBoundingClientRect().bottom - 8;
  }

  /** The part of the window the nearest scrolling box shows, inside its borders; the window when
   * there is no such box. */
  private boxBounds(): { top: number; bottom: number } {
    const box = scrollingBox(this);
    if (!box) return { top: 0, bottom: innerHeight };
    const top = box.getBoundingClientRect().top + box.clientTop;
    return { top: Math.max(0, top), bottom: Math.min(innerHeight, top + box.clientHeight) };
  }

  /** The host's own inline `margin-block-end`, held while `makeRoomBelow` has replaced it. */
  private ownMargin: string | null = null;

  private restoreOwnMargin(): void {
    if (this.ownMargin === null) return;
    this.style.marginBlockEnd = this.ownMargin;
    this.ownMargin = null;
  }

  /** Set while a render runs with focus in the panel. A render can swap the panel's control
   * (`search="auto"` crossing the threshold), and the focus lost with the old one must neither close
   * the list nor stay on a list that no longer handles keys. */
  private keepingPanelFocus = false;

  private reservedTexts: { text: string; trailing?: string }[] = [];

  private hasTrailing = false;

  private widthTexts() {
    return this.options
      .filter((option) => !option.action)
      .map((option) => ({ text: closedText(option), trailing: option.trailing }));
  }

  override willUpdate(changed: PropertyValues<this>): void {
    this.keepingPanelFocus = Boolean(this.popup?.contains(this.shadowRoot!.activeElement));
    if (changed.has("stableWidth") || changed.has("options")) {
      this.reservedTexts = this.stableWidth ? this.widthTexts() : [];
    }
    if (changed.has("options")) {
      this.hasTrailing = this.options.some((option) => !option.action && option.trailing);
    }
    const previousOrder = this.order?.rows;
    const nextOrder = this.orderedOptions;
    if (previousOrder !== undefined && previousOrder !== nextOrder && this.activeIndex >= 0) {
      // Keep the active option or add action across a refresh. During a search the inherit row
      // stays available, but becomes active only when someone navigates to it.
      const previous = this.filter(previousOrder)[this.activeIndex];
      const options = this.filteredOptions;
      const kept = previous
        ? options.findIndex((option) => option.value === previous.value)
        : this.showAddRow
          ? options.length
          : -1;
      const searchingWithInheritance = this.trimmedSearch && this.isInheritedOption(options[0]);
      this.activeIndex =
        kept >= 0 ? kept : searchingWithInheritance ? this.firstRowIndex : this.chosenIndex;
    }
  }

  override updated(changed: PropertyValues<this>): void {
    if (changed.has("options") && this.popup?.matches(":popover-open")) this.positionPopup(true);
    if (this.keepingPanelFocus) {
      this.keepingPanelFocus = false;
      this.focusPanelControl();
    }
    // Disabling only stops the trigger, so a panel already open stays on screen and usable. Closing
    // it here takes the whole interaction away at once; commitSelection and addNew refuse
    // separately, for the reason stated at commitSelection.
    if (changed.has("disabled") && this.disabled && this.popup?.matches(":popover-open")) {
      this.popup.hidePopover();
    }
  }

  /** Focus taken on mousedown floats a resting label out from under the pointer, so the mouseup
   * lands on the trigger and the browser sends no click at all. The click on the label opens the
   * list, and that moves focus. */
  private onLabelMousedown(event: MouseEvent): void {
    event.preventDefault();
  }

  /** The pointer whose press on the label began while the list was open. One left by a press that
   * never became a click matches nothing later: a real click on the label follows its own press,
   * which replaces it, and a scripted click's pointerId is -1. */
  private labelPressOnOpenList: number | null = null;

  private onLabelPointerdown(event: PointerEvent): void {
    this.labelPressOnOpenList = this.popup.matches(":popover-open") ? event.pointerId : null;
  }

  /** A press on the label while the list is open closes it (the popover's own light dismiss);
   * forwarding the click to the trigger would open it again straight away. The click is matched to
   * its press by pointerId because a touch tap's click can arrive a task after its release. The
   * dismissal leaves focus on the hidden search box or list, which the browser then drops to the
   * page, so focus goes back to the trigger, as a select keeps it. */
  private onLabelClick(event: PointerEvent): void {
    if (event.pointerId !== this.labelPressOnOpenList) return;
    event.preventDefault();
    this.trigger.focus();
  }

  override disconnectedCallback(): void {
    this.expanded = false;
    this.restoreOwnMargin();
    window.removeEventListener("resize", this.onWindowResize);
    this.stopWatchingAnchor?.();
    this.stopWatchingAnchor = undefined;
    super.disconnectedCallback();
  }

  private onToggle(event: ToggleEvent): void {
    this.expanded = event.newState === "open";
    if (this.expanded) return;
    this.restoreOwnMargin();
    window.removeEventListener("resize", this.onWindowResize);
    this.stopWatchingAnchor?.();
    this.stopWatchingAnchor = undefined;
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || !this.popup.matches(":popover-open")) return;
    if (event.key === "Tab") {
      // Not prevented: with the list closed and focus back on the trigger, the browser's own Tab
      // moves on from there.
      this.closeAndReturnFocus();
      return;
    }
    if (event.key !== "Escape" || belongsToComposition(event)) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeAndReturnFocus();
  }

  /** Focus that leaves both the panel and the trigger closes the list, as it would a select. */
  private onPanelFocusout(event: FocusEvent): void {
    if (this.keepingPanelFocus) return;
    const next = event.relatedTarget as Node | null;
    if (next !== null && (this.popup.contains(next) || next === this.trigger)) return;
    if (this.popup.matches(":popover-open")) this.popup.hidePopover();
  }

  private renderOptionText(option: ComboboxOption) {
    const text =
      option.actionLabelForSearch?.(this.trimmedSearch) ??
      (this.trimmedSearch && !this.isInheritedOption(option) ? closedText(option) : option.label);
    if (!option.description) {
      return html`<span class="option-label">${text}</span>`;
    }
    return html`<span class="option-text"
      ><span class="option-label">${text}</span
      ><span class="option-description">${option.description}</span></span
    >`;
  }

  private renderOption(option: ComboboxOption, index: number) {
    const selected = this.isSelected(option);
    const rowId = `${this.listboxId}-${index}`;
    const depth = this.trimmedSearch ? 0 : (option.depth ?? 0);
    return html`
      <li
        id=${rowId}
        part=${option.action ? "action-option" : selected ? "selected-option" : nothing}
        style=${depth > 0 ? `--option-depth: ${depth}` : nothing}
        class=${classMap({ option: true, active: index === this.activeIndex, primary: Boolean(option.primary), muted: Boolean(option.muted) || this.isInheritedOption(option) })}
        role="option"
        aria-selected=${selected}
        aria-disabled=${option.disabled ? "true" : nothing}
        @click=${(event: MouseEvent) => {
          this.activeIndex = index;
          this.activateOption(option, event);
        }}
      >
        ${
          this.multiple && !option.action
            ? html`<span class=${selected ? "check checked" : "check"} aria-hidden="true"></span>`
            : nothing
        }
        ${this.renderIcon(option, false)}
        ${option.trailing ? html`<span class="option-line">${this.renderOptionText(option)}<span class="option-trailing">${option.trailing}</span></span>` : this.renderOptionText(option)}
        ${this.renderIcon(option, true)}
        ${this.multiple ? nothing : tick(selected, this.hasTrailing)}
      </li>
    `;
  }

  /** Consecutive options sharing a `group` go inside one `role="group"` named by its heading. Row
   * ids and `activeIndex` count options only, so a heading is never a row. */
  private renderRows() {
    const options = this.filteredOptions;
    const rows = [];
    let index = 0;
    while (index < options.length) {
      const group = options[index]!.group;
      if (!group || this.isInheritedOption(options[index])) {
        rows.push(this.renderOption(options[index]!, index));
        index += 1;
        continue;
      }
      const first = index;
      while (index < options.length && options[index]!.group === group) index += 1;
      const headingId = `${this.listboxId}-group-${first}`;
      rows.push(html`
        <li role="presentation">
          <div role="group" aria-labelledby=${headingId}>
            <div id=${headingId} class="group-heading" part="group-label">${group}</div>
            <ul class="group-rows" role="none">
              ${options.slice(first, index).map((option, offset) => this.renderOption(option, first + offset))}
            </ul>
          </div>
        </li>
      `);
    }
    return rows;
  }

  private renderLabel(triggerId: string, above: boolean) {
    return html`<label
      class=${above ? "field-label above" : "field-label"}
      id=${this.labelId}
      for=${triggerId}
      @pointerdown=${this.onLabelPointerdown}
      @mousedown=${this.onLabelMousedown}
      @click=${this.onLabelClick}
      ><span class="field-label-text">${this.label}</span>${
        this.required
          ? html`<span class="required" part="required-mark" data-required aria-hidden="true"
              >*</span
            >`
          : nothing
      }</label
    >`;
  }

  private renderField(
    { id: triggerId, invalid, describedBy, selectedText, shownText, muted, names }: TriggerParts,
    above: boolean,
  ) {
    const showLabel = this.label !== "" && !this.hideLabel;
    const triggerName = this.hideLabel && this.label ? this.label : !this.label && this.ariaLabel;
    const namesId = `${this.valueId}-names`;
    const trailing = this.chosenOption?.trailing;
    const picked = names.length > 1 ? this.pickedValues.render(names, namesId) : undefined;
    const value = html`<span
      id=${this.valueId}
      part="value"
      class=${classMap({ value: true, placeholder: !selectedText, muted })}
      ><slot name="value-prefix"></slot>${picked?.shown ?? shownText}</span
    >`;
    return html`
      <div
        class="field"
        part="field"
        data-label=${fieldLabelState({
          value: selectedText,
          hint: this.hint,
          placeholder: this.placeholder,
        })}
        ?data-invalid=${invalid}
        ?data-disabled=${this.disabled}
        ?data-compact=${!showLabel || above}
        ?data-label-above=${above}
        ?data-open=${this.expanded}
        ?data-boxed=${this.variant === "boxed"}
        ?data-highlight=${this.variant === "boxed" && this.highlight}
        ?data-search=${this.hasSearchBox}
      >
        ${showLabel && !above ? this.renderLabel(triggerId, false) : nothing}
        <button
          type="button"
          id=${triggerId}
          name=${this.name || nothing}
          class="field-control trigger"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded=${this.expanded}
          aria-controls=${this.listboxId}
          aria-required=${this.required ? "true" : nothing}
          aria-labelledby=${this.triggerLabelledBy(
            showLabel ? this.labelId : triggerName ? `${this.labelId}-name` : "",
            picked ? namesId : this.valueId,
          )}
          aria-invalid=${invalid}
          aria-describedby=${describedBy.length ? describedBy.join(" ") : nothing}
          popovertarget="panel"
          ?disabled=${this.disabled}
          @click=${this.onTriggerClick}
          @keydown=${this.onTriggerKeydown}
        >
          ${
            !showLabel && triggerName
              ? html`<span id=${`${this.labelId}-name`} hidden>${triggerName}</span>`
              : nothing
          }
          ${this.renderIcon(this.chosenOption, false, `${this.valueId}-icon`)}
          ${trailing ? html`<span class="value-line">${value}<span id=${`${this.valueId}-trailing`} class="option-trailing">${trailing}</span></span>` : value}
          ${picked?.widths ?? nothing}
          ${guard([this.reservedTexts], () =>
            this.reservedTexts.map(({ text, trailing: detail }) => widthOption(text, detail)),
          )}
          ${this.renderIcon(this.chosenOption, true, `${this.valueId}-icon`)}
          <wt-icon class="chevron" part="chevron" name="chevron-down"></wt-icon>
        </button>
      </div>
    `;
  }

  /** A combobox takes no name from its content; its labelled parts follow the visual order. */
  private triggerLabelledBy(labelId: string, valueId: string): string {
    const iconId =
      !this.isInheritedOption(this.chosenOption) &&
      this.chosenOption?.icon &&
      this.chosenOption.iconLabel
        ? `${this.valueId}-icon`
        : "";
    return [
      labelId,
      ...(this.chosenOption?.iconPosition === "end" ? [valueId, iconId] : [iconId, valueId]),
      this.chosenOption?.trailing ? `${this.valueId}-trailing` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }

  private renderIcon(option: ComboboxOption | undefined, end: boolean, id?: string) {
    if (this.isInheritedOption(option)) {
      return end || (id && this.inTable)
        ? nothing
        : html`<wt-icon
            class="inherit-icon"
            name="inherit"
            size="sm"
            aria-hidden="true"
          ></wt-icon>`;
    }
    return option?.icon && (option.iconPosition === "end") === end
      ? html`<wt-icon
          id=${id ?? nothing}
          class="icon"
          name=${option.icon}
          role=${option.iconLabel ? "img" : nothing}
          aria-label=${option.iconLabel || nothing}
          aria-hidden=${option.iconLabel ? nothing : "true"}
        ></wt-icon>`
      : nothing;
  }

  override render() {
    const hasError = this.error !== "";
    const hasHint = this.hint !== "";
    const chosen = this.chosenOption;
    const summary = this.multiple ? this.selectedValuesLabel : "";
    const names =
      this.multiple && !chosen && !summary
        ? this.orderedOptions
            .filter((option) => option.value !== "" && this.isSelected(option))
            .map(closedText)
        : [];
    const selectedText = chosen ? closedText(chosen) : summary || (names[0] ?? "");
    const describeInheritance = this.isInheritedOption(chosen) && this.inheritedSuffix !== "";
    const trigger: TriggerParts = {
      id: this.name || this.generatedTriggerId,
      invalid: this.invalid || hasError,
      describedBy: [
        ...(hasHint ? [this.hintId] : []),
        ...(describeInheritance ? [this.inheritedId] : []),
        ...(hasError ? [this.errorId] : []),
      ],
      selectedText,
      shownText: selectedText || this.placeholder || this.hint,
      muted: Boolean(chosen?.muted) || this.isInheritedOption(chosen),
      names,
    };
    const above =
      Boolean(this.label) && !this.hideLabel && this.variant === "boxed" && this.labelAbove;
    return html`
      ${above ? this.renderLabel(trigger.id, true) : nothing}
      <div class="row">
        ${this.renderField(trigger, above)}
        <slot name="help"></slot>
      </div>
      <div
        id="panel"
        popover
        @toggle=${this.onToggle}
        @keydown=${this.onKeydown}
        @focusout=${this.onPanelFocusout}
      >
        ${
          this.hasSearchBox
            ? html`<div class="search-area">
                <input
                  class="search"
                  type="text"
                  autocomplete="off"
                  role="combobox"
                  aria-expanded="true"
                  aria-required=${this.required}
                  placeholder=${this.searchPlaceholder}
                  aria-label=${this.label || this.ariaLabel || this.searchPlaceholder}
                  aria-controls=${this.listboxId}
                  aria-activedescendant=${
                    this.activeIndex >= 0 ? `${this.listboxId}-${this.activeIndex}` : nothing
                  }
                  .value=${this.searchText}
                  @input=${this.onSearchInput}
                  @keydown=${this.onSearchKeydown}
                />
              </div>`
            : nothing
        }
        <ul
          id=${this.listboxId}
          class="list"
          part="option-list"
          role="listbox"
          aria-label=${this.label || this.ariaLabel || nothing}
          aria-multiselectable=${this.multiple}
          aria-required=${this.hasSearchBox ? nothing : this.required}
          tabindex=${this.hasSearchBox ? nothing : "-1"}
          aria-activedescendant=${
            !this.hasSearchBox && this.activeIndex >= 0
              ? `${this.listboxId}-${this.activeIndex}`
              : nothing
          }
          @keydown=${this.hasSearchBox ? nothing : this.onListKeydown}
        >
          ${this.renderRows()}
          ${
            this.showAddRow
              ? html`
                  <li
                    id=${`${this.listboxId}-${this.filteredOptions.length}`}
                    class=${
                      this.filteredOptions.length === this.activeIndex
                        ? "option add active"
                        : "option add"
                    }
                    role="option"
                    aria-selected="false"
                    @click=${(event: MouseEvent) => {
                      this.activeIndex = this.filteredOptions.length;
                      this.addNew(event);
                    }}
                  >
                    ${this.addLabel(this.trimmedSearch)}
                  </li>
                `
              : nothing
          }
        </ul>
        ${
          // Outside the listbox, not a row inside it: a role="presentation" child is not one of the
          // children role="listbox" requires, which axe reports as aria-required-children.
          this.firstRowIndex < 0 ? html`<div class="empty">${this.noResultsLabel}</div>` : nothing
        }
      </div>
      ${hasHint ? html`<p id=${this.hintId} class="hint" data-hint>${this.hint}</p>` : nothing}
      ${describeInheritance ? html`<span id=${this.inheritedId} class="hint">${this.inheritedSuffix}</span>` : nothing}
      ${hasError ? html`<p id=${this.errorId} class="error" part="error" data-error>${this.error}</p>` : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-combobox": WtCombobox;
  }
}
