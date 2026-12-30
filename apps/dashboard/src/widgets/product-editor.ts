import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import {
  ProductVariantSelection,
  type ProductVariantAddress,
} from "../screens/product-variant-address.js";
import { takesExtras } from "@waitron/menu/src/unit-extras.js";
import { staffUnitPresentation } from "@waitron/menu/src/unit-presentation.js";
import {
  itemEditLink,
  rowActionTail,
  EMPTY_REQUIRED,
  FormFeedback,
  ReorderController,
  ContentLanguageController,
  currentContentLanguages,
  draftScopeFor,
  reorder,
  saveActionState,
  type ReorderModel,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  fieldFeedbackStyles,
  rowActivate,
  rowActivateStyles,
  submitOnEnter,
  type ComboboxOption,
  type SummaryField,
} from "@waitron/ui";
import { isProductPrice } from "@waitron/menu/src/price-limits.js";
import { PRODUCT_ORDERINGS, categoryColor, type CalendarColour } from "@waitron/shared";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-price-input.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "./product-nutrition-picker.js";
import {
  applyNutritionChange,
  dietaryPresentation,
  nutritionAllergensForComparison,
  nutritionErrors,
  type NutritionChange,
} from "./product-nutrition.js";
import "./image-upload.js";
import "./product-appearance.js";
import "./variant-form.js";
import "./variant-table.js";
import {
  categoryPathField,
  classificationFieldStyles,
  variantCategoryPath,
} from "./classification-fields.js";
import { menuColourField, menuColourUsers } from "./menu-colour-choices.js";
import {
  defaultLanguageHint,
  languageText,
  inheritedValue,
  namesLine,
  nonBlankNames,
  optionalTextFields,
  priceLabel,
  switchField,
  textField,
  type FieldContext,
} from "./form-fields.js";
import type { DashboardApi, ExtraList } from "../api/client.js";
import { stagedVariantDeleteWarning } from "./delete-extra-lists.js";
import type { CategorySummary } from "../api/catalog-api.js";
import type { Product, ProductModifierRef, ProductTakeawayVatRates } from "@waitron/shared";
import type { ExtraOfferUsage } from "@waitron/menu/src/extra-usage.js";
import type {
  EditorVariant,
  ModifierListChoice,
  UnitChoice,
  LocalizedText,
  ProductEditorDraft,
  ProductRoutingChoice,
} from "./product-editor-model.js";
import {
  comparablePrice,
  inheritedOption,
  productEditorSaveBody,
  modifierKey,
  modifierListName,
  modifierListNames,
  sameValue,
} from "./product-editor-model.js";
import type { ProductChildKind } from "../state/product-child-create.js";
import { fill, t, currentLocale } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { guideHref, type GuideLink } from "../help-guide.js";
import { modifierListPath } from "../navigation.js";
import { allergenWords } from "../i18n/domain.js";
import {
  renderTax,
  TakeawayVatSchedule,
  takeawayVatScheduleStyles,
  takeawayVatSummary,
} from "./product-editor-vat.js";

const SUMMARY_SEPARATOR = " · ";

/** The unit dropdown's value for Each, which a product stores as no unit: the shared dropdown
 * draws an empty value as the grey prompt for nothing chosen. Translated back to `null` before it
 * leaves. */
export const EACH_CHOICE = "__each__";

/** The two combobox rows that open a nested form instead of attaching a list that exists. Neither
 * can be mistaken for an attachment, whose value always carries a colon. */
const CREATE_EXTRA_LIST = "create-extras";
const CREATE_OPTION_LIST = "create-options";

const EDIT_COURSES = "edit-courses";

/** Keep the kind labels consistent with the Extras and Options pages so a list is called the
 * same thing wherever it is named. */
const KIND_TITLE = { extras: "extras.title", options: "options.title" } as const;

function kindLabel(name: string, kind: ProductModifierRef["kind"]): string {
  return `${name}${SUMMARY_SEPARATOR}${t(KIND_TITLE[kind])}`;
}

/** Which field names the folding section holds, as PREFIXES. A section holding a validation
 * error cannot stay collapsed, and this is what its `has-error` is computed from. */
const SECTION_FIELDS = {
  details: [
    "kitchen-name",
    "product-course",
    "allergens",
    "customer-name-",
    "description-",
    "takeaway-tax",
    "ordering",
  ],
} as const;
type SectionName = keyof typeof SECTION_FIELDS;

/**
 * The field names the SERVER uses when it rejects a product body
 * (`packages/menu/src/product-editor-input.ts`), mapped onto this editor's field names, or a
 * key only the message above Save shows. A value ending in "-" names a translated field: the server
 * names such a field once for all of its languages, so there is no single language to point at and
 * the default content language's input is used.
 */
const SERVER_FIELDS: Record<string, string> = {
  name: "name",
  customerName: "customer-name-",
  description: "description-",
  kitchenName: "kitchen-name",
  image: "image",
  unitId: "unit",
  unitPrice: "unit-price",
  takeawayVatRate: "takeaway-tax",
  categoryId: "primary",
  color: "product-color",
  active: "active",
  ordering: "ordering",
  courseId: "product-course",
};

/**
 * The editor field a rejected product write's `field` belongs to, or null when this editor cannot
 * show it. A key with no input of its own (`active`) is shown in the message above Save alone.
 */
export function productEditorField(field: string, defaultLanguage: string): string | null {
  const variant = /^variants\.(\d+)\.(name|unitPrice|active)$/.exec(field);
  if (variant) return `variant-${variant[1]}-${variant[2] === "unitPrice" ? "price" : variant[2]}`;
  // A refused attachment (`modifiers.<n>.id`, thrown by packages/menu/src/product-modifiers.ts
  // when a list was deleted or is named twice) points at the Extras and options group's one control,
  // whatever position it names: the attached rows are a table with no input of their own.
  if (/^modifiers\.\d+\.id$/.test(field)) return "modifier";
  const mapped = SERVER_FIELDS[field];
  if (mapped === undefined) return null;
  return mapped.endsWith("-") ? `${mapped}${defaultLanguage}` : mapped;
}

const VARIANT_KEY = /^variant-(\d+)-(?:name|price|active)$/;

/** The error key a change to each draft field answers, so a refusal of that field goes once the
 * operator has changed it. A translated field's key is its prefix, completed per language. */
const DRAFT_ERROR_KEYS: Partial<Record<keyof ProductEditorDraft, string>> = {
  name: "name",
  customerName: "customer-name-",
  description: "description-",
  kitchenName: "kitchen-name",
  image: "image",
  unitId: "unit",
  unitPrice: "unit-price",
  takeawayVatRate: "takeaway-tax",
  categoryId: "primary",
  color: "product-color",
  modifiers: "modifier",
  ordering: "ordering",
  courseId: "product-course",
};

function emptyDraft(defaultTakeawayVatRate = ""): ProductEditorDraft {
  return {
    name: "",
    customerName: null,
    description: null,
    kitchenName: null,
    image: null,
    unitId: null,
    unitPrice: "0.00",
    active: true,
    available: true,
    ordering: "public",
    takeawayVatRate: defaultTakeawayVatRate,
    variants: [],
    categoryId: null,
    color: null,
    modifiers: [],
    allergens: null,
    dietaryDeclarations: [],
    courseId: null,
  };
}

@customElement("dashboard-product-editor")
export class ProductEditor extends LitElement {
  constructor() {
    super();
    new ContentLanguageController(this);
  }

  static override styles = [
    firstReadNoticeStyles,
    baseStyles,
    fieldFeedbackStyles,
    ReorderController.styles,
    ReorderController.tableStyles,
    ProductVariantSelection.styles,
    rowActivateStyles,
    takeawayVatScheduleStyles,
    classificationFieldStyles,
    css`
      :host {
        display: block;
      }
      .form,
      .group {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }
      .form {
        gap: var(--wt-space-4);
      }
      /* Narrow enough that the unit link sits just after the amount rather than across the card. */
      wt-price-input[name="unit-price"] {
        max-inline-size: calc(var(--wt-tap-min) * 6);
      }
      wt-modal {
        --wt-dialog-surface: var(--wt-color-bg);
      }
      /* The variant identity and Details cards start with a row a tap target tall around one line of text;
         lifting it by half the difference puts that text as near the card's edge as the price
         card's field. */
      .form > wt-card[data-section="identity"] > .variant-category,
      wt-disclosure[data-section="details"]::part(header) {
        margin-block-start: calc((1lh - var(--wt-tap-min)) / 2);
      }
      .form > wt-card[data-section="identity"] > * + * {
        margin-block-start: var(--wt-space-3);
      }
      .details {
        gap: calc(var(--wt-space-6) + var(--wt-space-2));
      }
      .form > wt-card[data-section="price"] {
        container-type: inline-size;
      }
      /* On a narrow card the variant table runs into the card's padding, so its narrow layout
         still fits a 320px phone with the text sizes raised. Guard: the phone-width cases in
         product-editor.test.ts. */
      @container (max-width: 30rem) {
        dashboard-variant-table {
          margin-inline: calc(-1 * var(--wt-space-4));
        }
      }
      .form > wt-card[data-section="price"] > * + * {
        margin-block-start: calc(var(--wt-space-6) + var(--wt-space-2));
      }
      dashboard-product-appearance dashboard-image-upload::part(preview) {
        display: none;
      }
      .group-label {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        text-transform: uppercase;
      }
      label {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }
      fieldset.group {
        min-inline-size: 0;
        margin: 0;
        padding: 0;
        border: 0;
      }
      fieldset.group > legend {
        padding: 0;
        margin-block-end: var(--wt-space-3);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .variant-delete-status {
        overflow-wrap: anywhere;
      }
      .variant-delete-status:empty {
        position: absolute;
      }
      wt-dialog[data-test="unit-chooser"] {
        --wt-dialog-max-width: min(90vw, var(--wt-modal-compact-width));
      }
      /* A wt-dialog is as wide as its content: asking for the form width grows the dialog to its
         compact cap, and the chooser then fills the dialog's body. */
      .unit-chooser {
        inline-size: var(--wt-form-max-width);
        max-inline-size: 100%;
      }
      /* The help badge hangs over the corner of the nearest positioned box, here the line's own
         text; the padding keeps the half of it inside the box clear of that text. */
      .dine-in-vat,
      legend.has-help {
        position: relative;
        inline-size: fit-content;
        padding-inline-end: calc(var(--wt-help-badge-target) / 2);
      }
      th {
        font-weight: var(--wt-font-weight-bold);
      }
      /* The grip and the row menu are a tap target tall and the name and type are text, so the cells
         start at their top and each text cell is padded by half the difference: a one-line row
         reads as one line, and a wrapping name keeps the grip, type and menu on its first line.
         The --wt-space-2 term repeats the cell padding of ReorderController.tableStyles and must
         change with it. Guard: the one-line and wrapping-name row tests in product-editor.test.ts. */
      th {
        vertical-align: middle;
      }
      tbody td {
        vertical-align: top;
      }
      tbody td:is(:nth-child(2), :nth-child(3)) {
        padding-block-start: calc(var(--wt-space-2) + (var(--wt-tap-min) - 1lh) / 2);
      }
      /* The name column is the one that grows; capping it, and breaking inside a word so that a
         name with no space breaks too, keep the actions on screen at phone width. */
      td:nth-child(2) {
        max-width: var(--wt-cell-name-max-width);
        overflow-wrap: anywhere;
      }
      /* Not the raised surface: that is the dialog panel's own colour, so the tint would not show. */
      :host {
        --wt-row-activate-surface: var(--wt-color-bg);
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) draftParent?: object;
  @property({ type: Boolean }) canReadCourses = true;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) childOpen = false;
  @property({ attribute: false }) locales: string[] = [];
  /** Whether the venue's region charges takeaway VAT. Off, the field is not drawn and a save sends
   * the stored rate as it was read. */
  @property({ attribute: false }) takeawayVat = false;
  /** The takeaway rates a person may pick: the menu-settings answer's `vatRates`. */
  @property({ attribute: false }) vatRates: readonly string[] = [];
  /** The rate a new product's takeaway VAT starts at: the answer's `defaultTakeawayVatRate`. */
  @property({ attribute: false }) defaultTakeawayVatRate = "";
  /** The menu-settings answer's `dineInVatRate`, the one rate everything eaten here is charged. */
  @property({ attribute: false }) dineInVatRate = "";
  /** The menu-settings answer's `takeawayVatToday`: the venue's day, never the browser's. */
  @property({ attribute: false }) takeawayVatToday: string | null = null;
  readonly #vatSchedule = new TakeawayVatSchedule(this, (rates) => this.#takeRates(rates));
  @property({ attribute: false }) newCategoryId: string | null = null;
  @property({ attribute: false }) value: ProductEditorDraft | null = null;
  @property({ attribute: false }) units: UnitChoice[] = [];
  @property({ attribute: false }) categories: CategorySummary[] = [];
  @property({ attribute: false }) colourPeers: readonly Product[] = [];
  @property({ attribute: false }) defaultColor: CalendarColour | null = null;
  @property({ attribute: false }) extraLists: Pick<ExtraList, "id" | "name" | "items">[] = [];
  @property({ attribute: false }) optionLists: ModifierListChoice[] = [];
  @property({ attribute: false }) courses: ProductRoutingChoice[] = [];
  @property({ attribute: false }) readWarning = "";
  @property({ attribute: false }) fieldErrors: Record<string, string> = {};
  @property({ attribute: false }) api?: DashboardApi;
  @property({ attribute: false }) canExport = false;
  @state() private draft: ProductEditorDraft = emptyDraft();
  private readonly feedback = new FormFeedback(this);
  @property() initialField = "";
  @state() private imageOpen = false;
  @state() private unitPickerOpen = false;
  /** Which button opened the unit chooser, where focus goes back once it shuts. */
  #unitOpener: "price" | "heading" = "price";
  /** The attached row, and which of its controls, that asked for the list editor now open. */
  #relatedOpener: { key: string; via: "row" | "menu" } | null = null;
  @state() private unitUsage: ExtraOfferUsage[] = [];
  @state() private unitUsageUnavailable: false | "failed" | "unreachable" = false;
  #unitUsageGeneration = 0;
  #variantReturn: { index: number | null; row: boolean; scrollTop: number } | null = null;
  @property({ attribute: false }) variantAddress?: ProductVariantAddress;
  @property({ attribute: false }) variantLink?: (
    parent: string,
    id: string,
    action: "edit" | "open",
  ) => string | null;
  @property({ attribute: false }) variantId: string | null = null;
  readonly #variantSelection = new ProductVariantSelection(this);
  @state() private variantOpen = false;
  /** Which variant the variant window is editing, or null while it is adding a new one. */
  @state() private variantIndex: number | null = null;
  #detailsStartOpen = false;
  private submitted = false;
  private generation = 0;
  /** The field to put focus in once the update that reported an error has rendered. */
  #focusField: string | null = null;
  /** The standing messages, keyed by field, as of this render; what `error` reads. */
  #errorsNow: Record<string, string> = {};
  /** The keys of `#errorsNow` shown under a field, as of this render. */
  #fieldKeysNow: readonly string[] = [];
  /** The variant rows marked as of this render. */
  #rowsNow: Record<number, string> = {};
  #listNames: ReadonlyMap<string, string> = new Map();
  #categoryNodes: ReadonlyMap<string, CategorySummary> = new Map();

  #draftScope?: DraftScope<ProductEditorDraft>;
  #baseline?: ProductEditorDraft;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.suspended) return false;
    return (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#draftScope?.dispose();
    this.#draftScope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  readonly #reorder = new ReorderController(
    this,
    {
      order: () => this.draft.modifiers.map(modifierKey),
      move: (key, to) => {
        const from = this.draft.modifiers.findIndex((ref) => modifierKey(ref) === key);
        if (from < 0 || from === to) return;
        this.change("modifiers", reorder(this.draft.modifiers, from, to));
      },
      label: (key) => {
        const ref = this.draft.modifiers.find((entry) => modifierKey(entry) === key);
        return ref ? this.modifierLabel(ref) : t("editor.missing_choice");
      },
      busy: () => this.suspended,
      get reorderLabel(): string {
        return t("editor.reorder_modifier");
      },
    } satisfies ReorderModel,
    { announce: () => t("action.reordered") },
  );

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("extraLists") || changed.has("optionLists"))
      this.#listNames = modifierListNames(this.extraLists, this.optionLists);
    if (changed.has("categories"))
      this.#categoryNodes = new Map(this.categories.map((category) => [category.id, category]));
    if (changed.has("value") || (changed.has("open") && this.open)) {
      this.#unitUsageGeneration++;
      this.unitUsage = [];
      this.unitUsageUnavailable = false;
      this.draft = this.value
        ? structuredClone(this.value)
        : {
            ...emptyDraft(this.defaultTakeawayVatRate),
            categoryId: this.newCategoryId,
          };
      this.generation++;
      this.#vatSchedule.reset(this.value);
      this.imageOpen = false;
      this.feedback.reset();
      this.submitted = false;
      this.unitPickerOpen = false;
      this.variantOpen = false;
      this.variantIndex = null;
      this.#detailsStartOpen = this.value === null;
      this.#variantProblems = new Map();
      this.#variantSelection.reset();
      if (this.open && this.initialField === "image" && this.variantId === null)
        this.#focusField = this.initialField;
      this.#draftScope?.dispose();
      this.#draftScope = undefined;
      this.#baseline = undefined;
    }
    if (this.open && (changed.has("variantId") || changed.has("value") || changed.has("open")))
      this.restoreVariant(changed.get("variantId") != null);
    if (!this.open) {
      this.#draftScope?.dispose();
      this.#draftScope = undefined;
      this.#leave = undefined;
    } else if (this.isConnected && !this.#draftScope) {
      this.#baseline ??= structuredClone(this.currentValue);
      const { coordinator, scope } = draftScopeFor(this, {
        id: this,
        parent: this.draftParent,
        current: () => this.currentValue,
        snapshot: (value) => structuredClone(value),
        equal: (a, b) => sameValue(this.comparisonValue(a), this.comparisonValue(b)),
        restore: (value) => {
          this.draft = value;
        },
      });
      this.#leave = coordinator;
      this.#draftScope = scope;
      scope.commit(this.#baseline);
    }
    this.#vatSchedule.setToday(this.takeawayVatToday);
    if ((changed.has("busy") && !this.busy) || changed.has("fieldErrors")) this.submitted = false;
    // A field error the SERVER reported is surfaced the same way a local one is: its section opens
    // and focus goes to it, so a rejected save never hides its reason behind a folded header.
    if (changed.has("fieldErrors")) {
      this.feedback.newRefusal();
      // A refused unit opens the chooser once, so its message is on screen beside the dropdown.
      if (this.inherited === null && this.fieldErrors.unit) {
        this.#unitOpener = "price";
        this.unitPickerOpen = true;
      }
      this.recordVariantProblems();
      const shown = this.shownFields();
      this.#focusField =
        Object.keys(this.fieldErrors).find(
          (key) => shown.has(key) || this.#variantRefusalKeys.has(key),
        ) ?? null;
    }
  }

  override updated(): void {
    const name = this.#focusField;
    if (name === null) return;
    this.#focusField = null;
    void this.focusField(name);
  }
  /** Puts focus in the field an error names. A field inside a collapsed section is still HIDDEN
   * when this update finishes — the section opens itself on `has-error` during its own update —
   * and focusing a hidden element silently does nothing, so wait for that section first. */
  private async focusField(name: string): Promise<void> {
    await this.updateComplete;
    if (name === "product-color") {
      await this.shadowRoot?.querySelector("dashboard-product-appearance")?.focusColor();
      return;
    }
    if (name === "image") {
      await this.focusImage();
      return;
    }
    if (name.startsWith("allergens")) {
      const section = this.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
        '[data-section="details"]',
      );
      await section?.updateComplete;
      const picker = this.shadowRoot?.querySelector("dashboard-product-nutrition-picker");
      await picker?.updateComplete;
      picker?.focusField(name);
      return;
    }
    const field = this.shadowRoot?.querySelector<HTMLElement>(`[name="${name}"]`);
    if (!field) {
      await this.focusVariantRow(name);
      return;
    }
    const section = field.closest<HTMLElement & { updateComplete?: Promise<unknown> }>(
      "wt-disclosure",
    );
    await section?.updateComplete;
    field.focus();
  }

  /** The photo control has no input of its own; its button is where a refused photo puts focus. */
  private async focusImage(): Promise<void> {
    const appearance = this.shadowRoot?.querySelector("dashboard-product-appearance");
    await appearance?.focusImage();
  }

  /** A variant has no input of its own in this form — its fields live in the window the row's Edit
   * action opens — so that action is where a problem reported against a variant puts focus. */
  private async focusVariantRow(name: string): Promise<void> {
    const row = /^variant-(\d+)-/.exec(name);
    const table = this.shadowRoot?.querySelector("dashboard-variant-table");
    if (!row || !table) return;
    await table.updateComplete;
    await table.focusRow(Number(row[1]));
  }

  get currentValue(): ProductEditorDraft {
    return structuredClone(this.draft);
  }
  private get suspended() {
    return this.busy || this.windowOpen;
  }
  private get windowOpen() {
    return this.childOpen || this.imageOpen || this.variantOpen || this.#vatSchedule.dialogOpen;
  }
  private error(name: string) {
    return this.#errorsNow[name] ?? "";
  }
  private sectionHasError(section: SectionName): boolean {
    return this.#fieldKeysNow.some((key) =>
      SECTION_FIELDS[section].some((field) => key.startsWith(field)),
    );
  }
  /** The keys this form shows a message under a field for. A variant's problems are shown on its
   * row, which `variantRows` covers. */
  private shownFields(): ReadonlySet<string> {
    const keys = [
      "name",
      "kitchen-name",
      "unit-price",
      "product-course",
      "allergens",
      "allergens-gluten",
      "allergens-nuts",
      ...this.locales.flatMap((locale) => [`customer-name-${locale}`, `description-${locale}`]),
    ];
    if (this.api) keys.push("image");
    if (this.takeawayVat) keys.push("takeaway-tax");
    if (this.inherited === null)
      keys.push("primary", "product-color", "unit", "ordering", "modifier");
    return new Set(keys);
  }
  /** Refusals not yet dismissed, over the form's own checks for everything but a variant row. A
   * refusal wins where both name one field. */
  private standingErrors(local: Record<string, string>): Record<string, string> {
    const own = Object.fromEntries(Object.entries(local).filter(([key]) => !VARIANT_KEY.test(key)));
    const refused = Object.fromEntries(
      Object.entries(this.feedback.remaining(this.fieldErrors)).filter(
        ([key, message]) => Boolean(message) && !this.#variantRefusalKeys.has(key),
      ),
    );
    return { ...own, ...refused };
  }
  /** What the form says now: the messages under fields, the rows marked, and the one sentence
   * above Save. */
  private assess(local: Record<string, string>) {
    const errors = this.standingErrors(local);
    const rows = this.variantRows(local);
    const shown = this.shownFields();
    const fieldKeys = Object.keys(errors).filter((key) => shown.has(key));
    const bottom = this.feedback.message(errors, shown);
    return { errors, fieldKeys, rows, bottom };
  }
  /**
   * The reported problems that belong to a variant ROW, against the variant OBJECT rather than its
   * position: a reorder rewrites the array without revalidating, so a problem held against an index
   * would move onto whichever variant landed there and leave the offending one unmarked.
   *
   * Editing or toggling a variant replaces its object and so drops its mark, which is right: that
   * verdict was about the value the row no longer holds.
   */
  #variantProblems = new Map<EditorVariant, string>();
  /** The refusal keys held against a variant row; a key naming no variant stays a form message. */
  #variantRefusalKeys: ReadonlySet<string> = new Set();
  private recordVariantProblems(): void {
    const problems = new Map<EditorVariant, string>();
    const keys = new Set<string>();
    for (const [key, message] of Object.entries(this.fieldErrors)) {
      const match = VARIANT_KEY.exec(key);
      const variant = match ? this.draft.variants[Number(match[1])] : undefined;
      if (!variant || !message) continue;
      keys.add(key);
      if (!problems.has(variant)) problems.set(variant, message);
    }
    this.#variantProblems = problems;
    this.#variantRefusalKeys = keys;
  }
  /** The form's own checks run on the variants as they now stand, so they follow a reorder. */
  private variantRows(local: Record<string, string>): Record<number, string> {
    const rows: Record<number, string> = {};
    this.draft.variants.forEach((variant, index) => {
      const message =
        this.#variantProblems.get(variant) ??
        local[`variant-${index}-name`] ??
        local[`variant-${index}-price`];
      if (message !== undefined) rows[index] = message;
    });
    return rows;
  }
  private get language() {
    return this.locales[0] ?? "en";
  }
  /** The parent's values, on a variant's own page; null on a product of its own. */
  private get inherited() {
    return this.value?.inherited ?? null;
  }
  private unitText(unit: UnitChoice) {
    return staffUnitPresentation(unit, currentLocale(), currentContentLanguages());
  }
  private unitLabel(unit: UnitChoice) {
    const { name, abbreviation: abbr } = this.unitText(unit);
    return abbr ? `${name} (${abbr})` : name;
  }
  /** Empty for a product with no unit; callers choose the no-unit wording from the empty string. */
  private get unitShortLabel(): string {
    const unitId = this.inherited ? this.inherited.unitId : this.draft.unitId;
    if (!unitId) return "";
    const unit = this.units.find((unit) => unit.id === unitId);
    if (!unit) return t("editor.missing_choice");
    return this.unitText(unit).abbreviation;
  }
  /** Only while the editor itself is open, and on a product's own page: a variant's unit is its
   * product's. */
  private get unitsShown(): boolean {
    return this.open && this.inherited === null && this.unitPickerOpen;
  }
  private openUnits(opener: "price" | "heading"): void {
    if (this.suspended) return;
    this.#unitOpener = opener;
    this.unitPickerOpen = true;
  }
  private closeUnits(): void {
    this.unitPickerOpen = false;
    void this.returnUnitFocus();
  }
  /** The dialog's own return goes to whatever had focus when it opened, which need not be the
   * opener: a refused unit opens it with no button pressed. */
  private async returnUnitFocus(): Promise<void> {
    await this.updateComplete;
    await this.shadowRoot!.querySelector<LitElement>("wt-dialog[data-test=unit-chooser]")
      ?.updateComplete;
    if (this.#unitOpener === "heading") {
      await this.shadowRoot!.querySelector("dashboard-variant-table")?.focusUnit();
      return;
    }
    const price = this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
      "wt-price-input[name=unit-price]",
    );
    await price?.updateComplete;
    price?.focusUnit();
  }
  private fields(): FieldContext {
    return {
      busy: this.busy,
      fallbackAsInherited: true,
      locales: this.locales,
      error: (key) => this.error(key),
    };
  }
  private change<K extends keyof ProductEditorDraft>(key: K, value: ProductEditorDraft[K]) {
    const errorKey = DRAFT_ERROR_KEYS[key];
    if (errorKey?.endsWith("-")) {
      const before = (this.draft[key] ?? {}) as LocalizedText;
      const after = (value ?? {}) as LocalizedText;
      this.feedback.dismiss(
        ...[...new Set([...Object.keys(before), ...Object.keys(after)])]
          .filter((locale) => before[locale] !== after[locale])
          .map((locale) => `${errorKey}${locale}`),
      );
    } else if (errorKey !== undefined) this.feedback.dismiss(errorKey);
    this.draft = { ...this.draft, [key]: value };
    this.#draftScope?.changed();
    if (key === "unitId") void this.readUnitUsage();
  }

  private async readUnitUsage(): Promise<void> {
    const generation = ++this.#unitUsageGeneration;
    this.unitUsage = [];
    this.unitUsageUnavailable = false;
    const id = this.value?.id;
    if (!id || !this.api || this.draft.unitId === this.value?.unitId) return;
    try {
      const usage = await this.api.getProductExtraUsage(id);
      if (generation === this.#unitUsageGeneration && this.open && this.value?.id === id)
        this.unitUsage = usage;
    } catch (error) {
      if (generation === this.#unitUsageGeneration && this.open && this.value?.id === id)
        this.unitUsageUnavailable = isUnreachableReadError(error) ? "unreachable" : "failed";
    }
  }
  private changeVariant(index: number, next: (variant: EditorVariant) => EditorVariant): void {
    this.change(
      "variants",
      this.draft.variants.map((variant, i) => (i === index ? next(variant) : variant)),
    );
  }
  private related(event: Event, kind: ProductChildKind) {
    event.stopPropagation();
    if (this.suspended) return;
    this.#relatedOpener = null;
    this.dispatchEvent(
      new CustomEvent("wt-create-related", { detail: { kind }, bubbles: true, composed: true }),
    );
  }
  /** A nested create returns through the composing screen, without reseeding the product. */
  selectRelated(kind: ProductChildKind, id: string): void {
    if (kind === "unit") {
      this.change("unitId", id);
      this.unitPickerOpen = false;
    }
    if (kind === "courses") this.change("courseId", id);
    if (kind === "categories") this.change("categoryId", id);
    if (kind === "extras" || kind === "options") {
      if (this.draft.modifiers.some((ref) => ref.kind === kind && ref.id === id)) return;
      this.change("modifiers", [...this.draft.modifiers, { kind, id }]);
    }
  }
  clearCourse(): void {
    this.change("courseId", null);
  }
  /** A modifier list edited from an attached row returns focus to that row: to its link, or to
   * its menu when the menu's Edit opened the list. A new list, or one whose row is gone, returns
   * it to the combobox both kinds are added from. A unit goes back to Add unit while the chooser is
   * still open, and to the chooser's opener once a new unit has been chosen and the chooser shut. */
  returnRelatedFocus(kind: ProductChildKind): void {
    if (kind === "unit" && !this.unitPickerOpen) {
      void this.returnUnitFocus();
      return;
    }
    if (kind === "categories" || kind === "courses") {
      void this.focusOnceEnabled(() =>
        this.shadowRoot!.querySelector<HTMLElement>(
          kind === "categories" ? "[name=primary]" : "[name=product-course]",
        ),
      );
      return;
    }
    if (kind === "extras" || kind === "options") {
      const opener = this.#relatedOpener;
      this.#relatedOpener = null;
      const attached = () =>
        [...this.shadowRoot!.querySelectorAll<HTMLElement>("tr[data-test=attached-modifier]")]
          .find((tr) => tr.dataset.modifier === opener?.key)
          ?.querySelector<HTMLElement>(opener?.via === "row" ? ".row-activate" : "wt-row-actions");
      if (attached()) {
        void this.focusOnceEnabled(attached);
        return;
      }
    }
    const control = kind === "extras" || kind === "options" ? "modifier" : kind;
    void this.focusOnceEnabled(() =>
      this.shadowRoot!.querySelector<HTMLElement>(`[data-test=add-${control}]`),
    );
  }
  /** If the opener cannot take focus yet, try again after the update only while focus stays put. */
  private async focusOnceEnabled(find: () => HTMLElement | null | undefined): Promise<void> {
    const target = find();
    target?.focus();
    if (!target || this.shadowRoot!.activeElement === target) return;
    const before = deepActiveElement();
    await this.updateComplete;
    const now = deepActiveElement();
    if (now === before) find()?.focus();
  }
  private save(event: Event) {
    event.stopPropagation();
    if (this.suspended || this.submitted) return;
    if (saveActionState(this.#draftScope).unchanged) return;
    const errors = this.validate();
    if (Object.keys(this.feedback.validation(errors)).length) return;
    this.feedback.press(...Object.keys(this.fieldErrors));
    this.#variantProblems = new Map();
    if (Object.keys(errors).length) {
      this.#focusField = Object.keys(errors)[0]!;
      return;
    }
    this.submitted = true;
    const value = this.submissionValue(this.currentValue);
    this.dispatchEvent(
      new CustomEvent("wt-submit", {
        detail: { value, body: productEditorSaveBody(value, this.#baseline) },
        bubbles: true,
        composed: true,
      }),
    );
  }
  private submissionValue(draft: ProductEditorDraft): ProductEditorDraft {
    const value = structuredClone(draft);
    delete value.inherited;
    delete value.takeawayVatChanges;
    if (draft.inherited != null) {
      if (!(value.unitPrice ?? "").trim()) value.unitPrice = null;
      // A variant always has its product's category, unit and colour; the server refuses its own.
      value.categoryId = null;
      value.unitId = null;
      value.color = null;
    }
    value.name = value.name.trim();
    value.kitchenName = value.kitchenName?.trim() || null;
    value.customerName = blankToNull(value.customerName);
    value.description = blankToNull(value.description);
    return value;
  }

  private comparisonValue(draft: ProductEditorDraft): ProductEditorDraft {
    const value = this.submissionValue(draft);
    delete value.takeawayVatRateWas;
    value.allergens = nutritionAllergensForComparison(value.allergens);
    value.unitPrice = comparablePrice(value.unitPrice);
    value.variants = value.variants.map((variant) => ({
      ...variant,
      unitPrice: comparablePrice(variant.unitPrice),
    }));
    value.dietaryDeclarations =
      value.dietaryDeclarations === null ? null : [...value.dietaryDeclarations].sort();
    return value;
  }

  commitSaved(submitted: ProductEditorDraft): void {
    this.#baseline = structuredClone(submitted);
    this.#draftScope?.commit(submitted);
  }

  /** A refusal's `rate` (`product.takeaway_vat_changed`) is the rate the server holds, so the field
   * counts as changed against it and Save again applies the person's choice. */
  takeRateInForce(rate: string | null): void {
    this.draft = { ...this.draft, takeawayVatRateWas: rate };
    if (!this.#baseline) return;
    this.#baseline = { ...this.#baseline, takeawayVatRate: rate, takeawayVatRateWas: rate };
    this.#draftScope?.commit(this.#baseline);
  }

  /** An answer about scheduled changes moves the field only while the person has not changed it. */
  #takeRates({ takeawayVatRate, takeawayVatRateWas }: ProductTakeawayVatRates): void {
    if (!this.#baseline || takeawayVatRateWas === this.draft.takeawayVatRateWas) return;
    if (this.draft.takeawayVatRate !== this.#baseline.takeawayVatRate) return;
    this.draft = { ...this.draft, takeawayVatRate, takeawayVatRateWas };
    this.#baseline = { ...this.#baseline, takeawayVatRate, takeawayVatRateWas };
    this.#draftScope?.commit(this.#baseline);
  }

  closeSaved(submitted: ProductEditorDraft): void {
    this.commitSaved(submitted);
    this.open = false;
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
  }

  // Keep errors in field order because Save focuses the first key.
  private validate(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!this.draft.name.trim()) errors.name = EMPTY_REQUIRED;
    const variantPage = this.inherited !== null;
    // On a variant a blank price reads the parent's; set, it must be valid.
    const blankPrice = !(this.draft.unitPrice ?? "").trim();
    const takeaway = this.draft.takeawayVatRate;
    // On a variant a blank takeaway rate reads the parent's; set, it must be one on offer.
    if (
      this.takeawayVat &&
      !(variantPage && takeaway === null) &&
      !this.vatRates.includes(takeaway ?? "")
    )
      errors["takeaway-tax"] = takeaway ? t("editor.takeaway_vat_required") : EMPTY_REQUIRED;
    if (!(variantPage && blankPrice) && !isProductPrice(this.draft.unitPrice ?? ""))
      errors["unit-price"] = blankPrice ? EMPTY_REQUIRED : t("editor.price_invalid");
    for (const [index, variant] of this.draft.variants.entries()) {
      if (!variant.name.trim()) errors[`variant-${index}-name`] = EMPTY_REQUIRED;
      // A variant with no price of its own sells at the product's.
      if (variant.unitPrice !== null && !isProductPrice(variant.unitPrice))
        errors[`variant-${index}-price`] = t("editor.price_invalid");
    }
    return { ...errors, ...nutritionErrors(this.draft.allergens) };
  }
  private cancel(event: Event) {
    event.stopPropagation();
    if (this.suspended) return;
    if (this.#leave) void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    else this.reportCancel();
  }

  private reportCancel(): void {
    this.dispatchEvent(new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }));
  }

  private addVariant(event: Event) {
    event.stopPropagation();
    if (this.suspended) return;
    this.openVariant(null, "menu");
  }

  private variantHref(id: string, action: "edit" | "open" = "edit"): string | null {
    const parent = this.value?.id;
    if (parent === undefined) return null;
    return (
      this.variantLink?.(parent, id, action) ??
      (action === "edit" ? (this.variantAddress?.href(parent, id) ?? null) : null)
    );
  }

  private restoreVariant(wasLinked: boolean): void {
    const id = this.variantId;
    if (id === null) {
      if (wasLinked && this.variantOpen) this.closeVariant();
      return;
    }
    const index = this.#variantSelection.resolve(
      id,
      this.value?.variants ?? [],
      this.draft.variants,
    );
    if (index < 0) {
      if (this.variantOpen) this.closeVariant();
      this.variantAddress?.reject(id);
    } else if (!this.variantOpen || this.variantIndex !== index) {
      this.openVariant(index, "row");
    }
  }

  private openVariant(index: number | null, via: "row" | "menu"): void {
    this.#variantSelection.reset();
    const body = this.shadowRoot?.querySelector("wt-modal")?.shadowRoot?.querySelector(".body");
    this.#variantReturn = {
      index,
      row: via === "row",
      scrollTop: body?.scrollTop ?? 0,
    };
    this.variantIndex = index;
    this.variantOpen = true;
  }

  private async returnVariantFocus(): Promise<void> {
    const opener = this.#variantReturn;
    this.#variantReturn = null;
    if (!opener) return;
    await this.updateComplete;
    const form = this.shadowRoot!.querySelector("dashboard-variant-form")!;
    await form.updateComplete;
    await form.shadowRoot!.querySelector("wt-modal")!.updateComplete;
    const table = this.shadowRoot!.querySelector("dashboard-variant-table");
    const target =
      opener.index === null
        ? this.shadowRoot!.querySelector<HTMLElement>("[data-test=add-variant]")
        : table?.shadowRoot!.querySelector<HTMLElement>(
            `[data-test=${opener.row ? "edit-row" : "actions"}-${opener.index}]`,
          );
    if (target instanceof LitElement) await target.updateComplete;
    if (!this.isConnected || !this.open || this.variantOpen) return;
    // Suspension disables the opener before the child opens; an edited row is replaced on Save.
    target?.focus({ preventScroll: true });
    this.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector(".body")!.scrollTop =
      opener.scrollTop;
  }

  private async focusAfterRemove(): Promise<void> {
    if (
      this.draft.variants.some(
        (variant) =>
          variant.id === undefined ||
          !(this.value?.variants ?? []).some((saved) => saved.id === variant.id && !saved.active),
      )
    )
      return;
    await this.updateComplete;
    this.shadowRoot!.querySelector<HTMLElement>("[data-test=add-variant]")?.focus();
  }

  private closeVariant(): void {
    const id = this.variantIndex === null ? undefined : this.draft.variants[this.variantIndex]?.id;
    if (id !== undefined) this.variantAddress?.close(id);
    this.variantOpen = false;
    this.variantIndex = null;
    void this.returnVariantFocus();
  }

  private submitVariant(event: CustomEvent<{ value: EditorVariant }>): void {
    event.stopPropagation();
    const index = this.variantIndex;
    const variants =
      index === null
        ? [...this.draft.variants, event.detail.value]
        : this.draft.variants.map((variant, i) => (i === index ? event.detail.value : variant));
    this.change("variants", variants);
    this.shadowRoot!.querySelector("dashboard-variant-form")!.closeSaved(event.detail.value);
    this.closeVariant();
  }

  private kitchenSummary(): SummaryField[] {
    const { courseId } = this.draft;
    const kitchenName = this.draft.kitchenName?.trim();
    const course =
      courseId === null
        ? ""
        : (this.courses.find(({ id }) => id === courseId)?.name ?? t("editor.missing_choice"));
    return [
      ...(kitchenName ? [{ label: t("editor.kitchen_name"), value: kitchenName }] : []),
      ...(course ? [{ label: t("editor.summary_course"), value: course }] : []),
    ];
  }

  private renderKitchen() {
    return html`<fieldset class="group" data-group="kitchen">
      <legend class="group-label">${t("editor.section_kitchen")}</legend>
      ${textField(
        this.fields(),
        "kitchen-name",
        t("editor.kitchen_name"),
        this.draft.kitchenName ?? "",
        (value) => this.change("kitchenName", value),
        false,
        this.draft.name,
      )}
      ${this.canReadCourses ? this.renderCourse() : nothing}
    </fieldset>`;
  }

  private help(part: string, key: StringKey, guide?: GuideLink) {
    return html`<wt-help-tooltip
      slot="help"
      mode="help-mode"
      aria-label=${fill("help.badge_label", { part })}
      guide-href=${guide ? guideHref(guide) : nothing}
      guide-label=${guide ? t("help.guide_link") : nothing}
      >${t(key)}</wt-help-tooltip
    >`;
  }

  private renderCourse() {
    const noneLabel = t("modifiers.none_specified");
    const parentCourse = this.inherited?.courseId;
    const emptyOption = this.inherited
      ? inheritedOption(
          parentCourse
            ? (this.courses.find(({ id }) => id === parentCourse)?.name ??
                t("editor.missing_choice"))
            : t("inherit.none"),
        )
      : { value: "", label: noneLabel };
    return html`<wt-combobox
      ?preserve-order=${true /* Preserve configured course position. */}
      name="product-course"
      label=${t("product.course")}
      search="auto"
      searchPlaceholder=${t("categories.combobox_search")}
      noResultsLabel=${t("categories.combobox_no_results")}
      placeholder=${this.inherited ? "" : noneLabel}
      inherited-suffix=${t("inherit.suffix")}
      ?show-empty-option=${this.inherited === null}
      .options=${[
        emptyOption,
        ...this.courses.map((choice) => ({ value: choice.id, label: choice.name })),
        { value: EDIT_COURSES, label: t("editor.edit_courses"), action: true, primary: true },
      ]}
      ?disabled=${this.suspended}
      .value=${this.draft.courseId ?? ""}
      error=${this.error("product-course")}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.change("courseId", event.detail.value || null);
      }}
      @wt-combobox-action=${(event: Event) => this.related(event, "courses")}
      >${this.help(t("product.course"), "help.products.course", "products.course")}</wt-combobox
    >`;
  }

  private renderName(fields: FieldContext) {
    const name = textField(
      fields,
      "name",
      t("editor.name"),
      this.draft.name,
      (value) => this.change("name", value),
      true,
    );
    const fromCategory = categoryColor(this.draft.categoryId, this.#categoryNodes, null);
    return html`<div class="group" data-section="name">
      <dashboard-product-appearance
        .image=${this.draft.image}
        .inheritedImage=${this.inherited?.image ?? null}
        .color=${this.draft.color ?? fromCategory ?? this.defaultColor}
        .disabled=${this.busy || this.childOpen || this.variantOpen}
        .invalid=${!!this.error("image") || !!this.error("product-color")}
        .error=${[this.error("image"), this.error("product-color")].filter(Boolean).join(" ")}
      >
        ${name}
        <div slot="controls" class="group">
          ${
            this.api
              ? html`<dashboard-image-upload
                  .draftParent=${this}
                  .api=${this.api}
                  .image=${this.draft.image}
                  .inheritedImage=${this.inherited?.image ?? null}
                  .disabled=${this.busy || this.childOpen || this.variantOpen}
                  .invalid=${!!this.error("image")}
                  .error=${this.error("image")}
                  @image-changed=${(event: CustomEvent<{ image: string | null }>) => {
                    event.stopPropagation();
                    this.change("image", event.detail.image);
                  }}
                  @image-picker-state=${(event: CustomEvent<{ open: boolean }>) => {
                    event.stopPropagation();
                    this.imageOpen = event.detail.open;
                    if (!event.detail.open) {
                      const generation = this.generation;
                      void this.updateComplete.then(async () => {
                        if (this.open && generation === this.generation && !this.imageOpen)
                          await this.shadowRoot
                            ?.querySelector("dashboard-product-appearance")
                            ?.focusImage();
                      });
                    }
                  }}
                ></dashboard-image-upload>`
              : nothing
          }
          ${this.inherited ? nothing : this.renderColor()}
        </div>
      </dashboard-product-appearance>
      ${this.error("image") ? html`<p class="error" data-test="image-error">${this.error("image")}</p>` : nothing}
    </div>`;
  }

  private renderColor() {
    const fromCategory = categoryColor(this.draft.categoryId, this.#categoryNodes, null);
    return html`<div class="group" data-section="color">
      ${menuColourField({
        color: this.draft.color,
        name: "product-color",
        inheritedColor: fromCategory ?? this.defaultColor,
        users: menuColourUsers(this.colourPeers, this.value?.id ?? undefined),
        error: this.error("product-color"),
        busy: this.suspended,
        change: (color) => this.change("color", color),
      })}
    </div>`;
  }

  private descriptorsSummary(): SummaryField[] {
    return [
      ...this.translatedSummary(t("editor.customer_name"), this.draft.customerName),
      ...this.translatedSummary(t("editor.description"), this.draft.description),
    ];
  }

  private translatedSummary(field: string, text: LocalizedText | null): SummaryField[] {
    return namesLine(this.locales, text ?? {}).map(({ label: language, value }, index) => ({
      label: index === 0 ? `${field} · ${language}` : language,
      value,
    }));
  }

  private renderDescriptors() {
    const described = Object.keys(nonBlankNames(this.draft.description ?? {}));
    // Storage inherits a variant's description as one value across every language, so a parent's
    // text is a hint only while the variant describes itself in none of them.
    const hintSource =
      this.inherited === null || described.length
        ? this.draft.description
        : this.inherited.description;
    const descriptionHint = (locale: string) => {
      if (!hintSource || languageText(this.draft.description ?? {}, locale).trim()) return "";
      return languageText(hintSource, locale).trim()
        ? languageText(hintSource, locale)
        : defaultLanguageHint(hintSource, locale, this.language);
    };
    return html`<fieldset class="group" data-group="menu">
      <legend class="group-label">${t("editor.group_menu")}</legend>
      ${optionalTextFields(
        this.fields(),
        "customer-name",
        t("editor.customer_name"),
        this.draft.customerName ?? {},
        (value) => this.change("customerName", value),
        this.draft.name,
        this.language,
      )}
      ${optionalTextFields(
        this.fields(),
        "description",
        t("editor.description"),
        this.draft.description ?? {},
        (value) => this.change("description", value),
        descriptionHint,
        undefined,
        { textarea: { readValue: () => this.draft.description ?? {} } },
      )}
    </fieldset>`;
  }

  private nutritionSummary(): SummaryField[] {
    const parent = this.inherited;
    const inheritedAllergens = parent !== null && this.draft.allergens === null;
    const allergens = inheritedAllergens ? parent.allergens : this.draft.allergens;
    const diet = dietaryPresentation(
      parent ? this.draft.dietaryDeclarations : (this.draft.dietaryDeclarations ?? []),
      parent?.dietaryDeclarations ?? [],
    );
    const labels = [...diet.chosen, ...diet.implied.map(({ label }) => label)];
    return [
      {
        label: t("modifiers.allergens"),
        value: allergenWords(allergens),
        ...(inheritedAllergens ? { placeholder: true } : {}),
        ...(allergens === null ? { warning: true } : {}),
      },
      ...(labels.length
        ? [
            {
              label: t("editor.nutrition.dietary"),
              value: labels.map((label) => t(`editor.diet.${label}`)).join(", "),
              ...(diet.inherited ? { placeholder: true } : {}),
            },
          ]
        : []),
    ];
  }

  private renderNutrition() {
    const parent = this.inherited;
    const nutritionErrors = Object.fromEntries(
      Object.entries(this.#errorsNow).filter(([key]) => key.startsWith("allergens")),
    );
    return html`<fieldset class="group" data-group="nutrition">
      <legend class="group-label">${t("editor.group_nutrition")}</legend>
      <dashboard-product-nutrition-picker
        name="allergens"
        .value=${{ allergens: this.draft.allergens, dietaryDeclarations: this.draft.dietaryDeclarations }}
        .inherited=${parent}
        .busy=${this.suspended}
        .errors=${nutritionErrors}
        @wt-nutrition-change=${(event: CustomEvent<NutritionChange>) => {
          event.stopPropagation();
          if (this.suspended) return;
          if (event.detail.field === "allergens")
            this.feedback.dismiss(
              ...Object.keys(this.fieldErrors).filter((key) => key.startsWith("allergens")),
            );
          this.draft = { ...this.draft, ...applyNutritionChange(this.draft, event.detail) };
          this.#draftScope?.changed();
        }}
      ></dashboard-product-nutrition-picker>
    </fieldset>`;
  }

  /** A variant is ordered as its product is, so it has no ordering of its own. */
  private orderingSummary(): SummaryField[] {
    if (this.inherited || this.draft.ordering === "public") return [];
    return [
      { label: t("editor.ordered_on_own"), value: t(`product.ordering_${this.draft.ordering}`) },
    ];
  }

  /** One row per Details group with something set, each cut after two lines. */
  private detailsSummaryRows(): { fields: SummaryField[]; lines: number }[] {
    return [
      this.kitchenSummary(),
      this.descriptorsSummary(),
      this.nutritionSummary(),
      takeawayVatSummary({
        takeawayVat: this.takeawayVat,
        inherited: this.inherited,
        takeawayVatRate: this.draft.takeawayVatRate,
        vatRates: this.vatRates,
        nextChange: this.#vatSchedule.nextChange,
      }),
      this.orderingSummary(),
    ]
      .filter((fields) => fields.length > 0)
      .map((fields) => ({ fields, lines: 2 }));
  }

  private renderAvailable() {
    return html`<div class="group" data-section="available">
      ${switchField(this.fields(), "available", t("editor.available"), this.draft.available, (value) => this.change("available", value))}
    </div>`;
  }

  private renderDetails() {
    return keyed(
      this.generation,
      html`<wt-disclosure
        card
        data-section="details"
        heading=${t("editor.section_details")}
        .summaryRows=${this.detailsSummaryRows()}
        ?open=${this.#detailsStartOpen}
        ?has-error=${this.sectionHasError("details")}
      >
        <div class="group details">
          ${this.renderKitchen()} ${this.renderDescriptors()} ${this.renderNutrition()}
          ${
            this.dineInVatRate || this.takeawayVat
              ? html`<fieldset class="group" data-group="vat">
                  <legend class="group-label">${t("product.vat")}</legend>
                  ${renderTax({
                    inherited: this.inherited,
                    takeawayVat: this.takeawayVat,
                    vatRates: this.vatRates,
                    dineInVatRate: this.dineInVatRate,
                    disabled: this.suspended,
                    takeawayVatRate: this.draft.takeawayVatRate,
                    error: this.error("takeaway-tax"),
                    help: (part, key, guide) => this.help(part, key, guide),
                    change: (rate) => this.change("takeawayVatRate", rate),
                    schedule: this.#vatSchedule,
                    today: this.takeawayVatToday,
                    productName: this.value?.name ?? "",
                  })}
                </fieldset>`
              : nothing
          }
          ${
            this.inherited
              ? nothing
              : html`<fieldset class="group" data-group="ordering">
                  <legend class="group-label">${t("editor.ordered_on_own_group")}</legend>
                  ${this.renderOrdering()}
                </fieldset>`
          }
        </div>
      </wt-disclosure>`,
    );
  }

  private renderOrdering() {
    return html`<wt-segmented-control
      name="ordering"
      label=${t("editor.ordered_on_own")}
      ?disabled=${this.suspended}
      .options=${PRODUCT_ORDERINGS.map((value) => ({ value, label: t(`product.ordering_${value}`) }))}
      .value=${this.draft.ordering}
      hint=${t(`product.ordering_${this.draft.ordering}_hint`)}
      error=${this.error("ordering")}
      @wt-change=${(event: CustomEvent<{ value: ProductEditorDraft["ordering"] }>) => {
        event.stopPropagation();
        this.change("ordering", event.detail.value);
      }}
    ></wt-segmented-control>`;
  }

  /** The unit dropdown and Add unit, drawn only while the chooser is open. */
  private renderUnit() {
    const each = t("editor.unit_chooser_each");
    return html`<wt-combobox
        name="unit"
        label=${t("product.unit")}
        search="auto"
        searchPlaceholder=${t("categories.combobox_search")}
        noResultsLabel=${t("categories.combobox_no_results")}
        placeholder=${each}
        .options=${[
          { value: EACH_CHOICE, fixed: true, label: each },
          ...[...this.units]
            .sort(
              (a, b) =>
                new Intl.Collator(currentLocale()).compare(
                  this.unitText(a).name,
                  this.unitText(b).name,
                ) || a.id.localeCompare(b.id),
            )
            .map((unit) => ({ value: unit.id, label: this.unitLabel(unit) })),
        ]}
        ?disabled=${this.suspended}
        .value=${this.draft.unitId ?? EACH_CHOICE}
        error=${this.error("unit")}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          if (this.suspended) return;
          const value = event.detail.value;
          this.change("unitId", value === EACH_CHOICE ? null : value);
          this.closeUnits();
        }}
      ></wt-combobox>
      <div class="row">
        <wt-button
          variant="secondary"
          data-test="add-unit"
          ?disabled=${this.suspended}
          @click=${(event: Event) => this.related(event, "unit")}
          >${t("editor.add_unit")}</wt-button
        >
      </div>`;
  }

  private renderUnitChooser() {
    return html`<wt-dialog
      data-test="unit-chooser"
      heading=${t("editor.pricing_unit")}
      .open=${this.unitsShown}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget && this.unitsShown) this.closeUnits();
      }}
    >
      ${this.unitsShown ? html`<div class="group unit-chooser">${this.renderUnit()}</div>` : nothing}
      <wt-form-actions slot="footer"
        ><wt-button
          slot="cancel"
          variant="secondary"
          data-test="close-unit-chooser"
          @click=${(event: Event) => {
            event.stopPropagation();
            this.closeUnits();
          }}
          >${t("action.close")}</wt-button
        ></wt-form-actions
      >
    </wt-dialog>`;
  }

  private get hasActiveVariant(): boolean {
    return this.draft.variants.some((variant) => variant.active);
  }

  private renderPrice() {
    const unitLabel = this.unitShortLabel;
    const parent = this.inherited;
    const base = this.hasActiveVariant;
    const amount = this.draft.unitPrice ?? "";
    const label = !base
      ? priceLabel(unitLabel)
      : unitLabel
        ? fill("editor.base_price_unit", { unit: unitLabel })
        : t("editor.base_price");
    const priceError = this.error("unit-price");
    const unitError = parent === null ? this.error("unit") : "";
    const fields = html`<wt-price-input
        name="unit-price"
        label=${label}
        unit=${unitLabel ? fill("editor.per_unit", { unit: unitLabel }) : t("editor.unit_each")}
        ?fixed-unit=${parent !== null}
        unit-haspopup="dialog"
        locale=${currentLocale()}
        .inherited=${inheritedValue(parent?.unitPrice ?? "")}
        ?required=${parent === null}
        ?disabled=${this.suspended}
        .value=${amount}
        .error=${priceError === EMPTY_REQUIRED && unitError ? unitError : [priceError, unitError].filter(Boolean).join(" ")}
        @focusout=${() => this.feedback.leaveNumber("unit-price")}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          this.feedback.editNumber("unit-price");
          this.change("unitPrice", event.detail.value);
        }}
        @wt-unit-click=${(event: Event) => {
          event.stopPropagation();
          this.openUnits("price");
        }}
        >${this.help(label, "help.products.price", "products.selling-unit")}</wt-price-input
      >
      ${
        this.unitUsage.length
          ? html`<p data-test="unit-usage-warning">
              ${t("editor.unit_usage_warning")}
              ${this.unitUsage.map((product) =>
                product.lists.map(
                  (list) =>
                    html`${product.productName}:
                    ${list.name}${
                      list.menus.length
                        ? html` (${list.menus.map((menu) => menu.name).join(", ")})`
                        : nothing
                    } `,
                ),
              )}
            </p>`
          : nothing
      }
      ${
        this.unitUsageUnavailable
          ? firstReadNotice(
              this.unitUsageUnavailable === "unreachable"
                ? "unreachable"
                : { failed: t("editor.unit_usage_unavailable") },
              readStateCopy(currentLocale()),
              () => this.readUnitUsage(),
              true,
            )
          : nothing
      }`;
    return keyed(this.generation, html`<div class="group" data-group="price">${fields}</div>`);
  }

  private renderVariants() {
    // Opening a variant's page replaces this form, so it waits until nothing here is unsaved.
    const unsaved =
      this.value !== null &&
      !sameValue(
        { ...this.draft, allergens: nutritionAllergensForComparison(this.draft.allergens) },
        { ...this.value, allergens: nutritionAllergensForComparison(this.value.allergens) },
      );
    const { variants } = this.draft;
    return keyed(
      this.generation,
      html`<fieldset class="group" data-group="variants">
        <legend class="group-label has-help">
          ${t("editor.variants")}${this.help(t("editor.variants"), "help.products.variants", "products.variants")}
        </legend>
        ${
          variants.length
            ? html`<dashboard-variant-table
                .variants=${this.draft.variants}
                .editHref=${(id: string) => this.variantHref(id)}
                .openHref=${(id: string) => this.variantHref(id, "open")}
                basePrice=${this.draft.unitPrice ?? ""}
                unitLabel=${this.unitShortLabel || t("editor.unit_each")}
                .busy=${this.suspended}
                .openBlocked=${unsaved}
                .errors=${this.#rowsNow}
                .deletedIds=${new Set((this.value?.variants ?? []).filter((v) => !v.active).map((v) => v.id))}
                @wt-unit-click=${(event: Event) => {
                  event.stopPropagation();
                  this.openUnits("heading");
                }}
                @wt-reorder=${(event: CustomEvent<{ from: number; to: number }>) => {
                  event.stopPropagation();
                  // The table has ALREADY moved the row on screen, so a host that does not apply the
                  // same move leaves the draft silently out of step with what is displayed.
                  this.change(
                    "variants",
                    reorder(this.draft.variants, event.detail.from, event.detail.to),
                  );
                }}
                @wt-toggle-available=${(
                  event: CustomEvent<{ index: number; available: boolean }>,
                ) => {
                  event.stopPropagation();
                  this.changeVariant(event.detail.index, (variant) => ({
                    ...variant,
                    available: event.detail.available,
                  }));
                }}
                @wt-edit=${(event: CustomEvent<{ index: number; via: "row" | "menu" }>) => {
                  event.stopPropagation();
                  const variant = this.draft.variants[event.detail.index];
                  if (variant?.active && variant.id !== undefined && this.variantHref(variant.id))
                    this.variantAddress?.open(variant.id);
                  this.openVariant(event.detail.index, event.detail.via);
                }}
                @wt-open=${(event: CustomEvent<{ index: number }>) => {
                  event.stopPropagation();
                  const id = this.draft.variants[event.detail.index]?.id;
                  if (this.suspended || unsaved || id === undefined) return;
                  this.dispatchEvent(
                    new CustomEvent("wt-open-product", {
                      detail: { productId: id },
                      bubbles: true,
                      composed: true,
                    }),
                  );
                }}
                @wt-remove=${(event: CustomEvent<{ index: number }>) => {
                  event.stopPropagation();
                  const { index } = event.detail;
                  if (this.draft.variants[index]?.id === undefined)
                    this.change(
                      "variants",
                      this.draft.variants.filter((_, i) => i !== index),
                    );
                  else this.changeVariant(index, (variant) => ({ ...variant, active: false }));
                  void this.focusAfterRemove();
                }}
                @wt-restore=${(event: CustomEvent<{ index: number }>) => {
                  event.stopPropagation();
                  this.changeVariant(event.detail.index, (variant) => ({
                    ...variant,
                    active: true,
                  }));
                }}
              ></dashboard-variant-table>`
            : nothing
        }
        <div class="row">
          <wt-button
            variant="secondary"
            data-test="add-variant"
            ?disabled=${this.suspended}
            @click=${this.addVariant}
            >${t("editor.add_variant")}</wt-button
          >
        </div>
        ${stagedVariantDeleteWarning(this.value?.variants ?? [], variants, this.extraLists)}
      </fieldset>`,
    );
  }

  /** The list's own STAFF name. This surface shows exactly one of a list's three names and it is
   * the staff one (docs/developers/products.md). */
  private modifierListName(ref: ProductModifierRef): string {
    return modifierListName(ref, this.#listNames);
  }
  /** Name and kind together — what a control that has room for only one string says, so two lists
   * of different kinds sharing a name are still told apart. */
  private modifierLabel(ref: ProductModifierRef): string {
    return kindLabel(this.modifierListName(ref), ref.kind);
  }

  private editRelated(ref: ProductModifierRef, via: "row" | "menu"): void {
    if (this.suspended) return;
    this.#relatedOpener = { key: modifierKey(ref), via };
    this.dispatchEvent(
      new CustomEvent("wt-edit-related", {
        detail: { kind: ref.kind, id: ref.id },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private renderModifierRow(ref: ProductModifierRef) {
    const key = modifierKey(ref);
    const name = this.modifierListName(ref);
    const kind = t(KIND_TITLE[ref.kind]);
    const href = modifierListPath(ref.kind, ref.id);
    const edit = `edit-modifier-${key}`;
    return html`<tr data-test="attached-modifier" data-modifier=${key}>
      <td>${this.#reorder.handle(key, name)}</td>
      <td data-test="modifier-name">
        ${rowActivate({
          label: `${t("action.edit")}: ${name}${SUMMARY_SEPARATOR}${kind}`,
          href,
          draggable: false,
          onClick: () => this.editRelated(ref, "row"),
          disabled: this.suspended,
          test: `open-modifier-${key}`,
        })}${name}
      </td>
      <td data-test="modifier-kind">${kind}</td>
      <td>
        <wt-row-actions
          label=${`${t("editor.modifier_actions")}: ${name}${SUMMARY_SEPARATOR}${kind}`}
          >${
            this.suspended
              ? html`<wt-button icon="menu-edit" data-test=${edit} disabled
                  >${t("action.edit")}</wt-button
                >`
              : itemEditLink({
                  test: edit,
                  href,
                  disabled: false,
                  draggable: false,
                  content: t("action.edit"),
                  open: () => this.editRelated(ref, "menu"),
                })
          }${rowActionTail(true, [
            html`<wt-button
              icon="menu-remove"
              data-test=${`remove-modifier-${key}`}
              .disabled=${this.suspended}
              @click=${(event: Event) => {
                event.stopPropagation();
                if (this.suspended) return;
                this.change(
                  "modifiers",
                  this.draft.modifiers.filter((entry) => modifierKey(entry) !== key),
                );
              }}
              >${t("action.remove")}</wt-button
            >`,
          ])}</wt-row-actions
        >
      </td>
    </tr>`;
  }

  private renderModifiers() {
    const unit = this.units.find((candidate) => candidate.id === this.draft.unitId);
    const noExtras =
      unit !== undefined &&
      !takesExtras({
        hardwareUnit: unit.hardwareUnit ?? null,
        precision: unit.precision ?? 0,
        measure: unit.measure,
      });
    const attached = this.draft.modifiers;
    const held = new Set(attached.map(modifierKey));
    const offered = (kind: ProductModifierRef["kind"]): ComboboxOption[] => {
      const group = t(KIND_TITLE[kind]);
      const create =
        kind === "extras"
          ? { value: CREATE_EXTRA_LIST, fixed: true, label: t("editor.create_extra_list") }
          : { value: CREATE_OPTION_LIST, fixed: true, label: t("editor.create_option_list") };
      return [
        { ...create, group, icon: "plus", primary: true },
        ...(kind === "extras" ? this.extraLists : this.optionLists)
          .filter((list) => !held.has(modifierKey({ kind, id: list.id })))
          .map((list) => ({
            value: modifierKey({ kind, id: list.id }),
            label: list.name,
            group,
          })),
      ];
    };
    const options = [...offered("extras"), ...offered("options")];
    return keyed(
      this.generation,
      html`<fieldset class="group" data-group="modifiers">
        <legend class="group-label">${t("editor.modifiers")}</legend>
        ${
          attached.length
            ? html`<div
                class="table-wrap"
                tabindex="0"
                role="region"
                aria-label=${t("editor.modifiers")}
              >
                <table>
                  <caption class="visually-hidden">
                    ${t("editor.modifiers")}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">
                        <span class="visually-hidden">${t("editor.reorder_modifier")}</span>
                      </th>
                      <th scope="col">${t("editor.name")}</th>
                      <th scope="col">${t("editor.modifier_kind")}</th>
                      <th scope="col">
                        <span class="visually-hidden">${t("editor.modifier_actions")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    ${repeat(attached, modifierKey, (ref) => this.renderModifierRow(ref))}
                  </tbody>
                </table>
              </div>`
            : nothing
        }
        ${this.#reorder.liveRegion()}
        ${noExtras ? html`<p>${t("editor.extras_unit_notice")}</p>` : nothing}
        <wt-combobox
          name="modifier"
          data-test="add-modifier"
          label=${t("editor.add_modifier")}
          placeholder=${t("editor.choose_modifiers")}
          searchPlaceholder=${t("editor.search_choices")}
          noResultsLabel=${t("editor.no_modifiers")}
          .disabled=${this.suspended}
          .options=${options}
          .value=${""}
          .error=${this.error("modifier")}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            const chosen = event.detail.value;
            // A chosen row is a command, spent where it is chosen: one opens a nested form, the rest
            // attach a list to the table above. So the control returns to its placeholder — and it
            // has to be told to ON the element, because `wt-combobox` sets its own `value` when a row
            // is picked and Lit never re-commits the unchanged constant bound above
            // (docs/developers/conventions-ui.md measured that). Assigning rather than replacing the
            // element keeps the focus the pick just returned to the trigger.
            (event.currentTarget as HTMLElement & { value: string }).value = "";
            if (chosen === "") return;
            if (chosen === CREATE_EXTRA_LIST) this.related(event, "extras");
            else if (chosen === CREATE_OPTION_LIST) this.related(event, "options");
            else {
              const [kind, ...rest] = chosen.split(":");
              if (kind === "extras" || kind === "options") this.selectRelated(kind, rest.join(":"));
            }
          }}
        ></wt-combobox>
      </fieldset>`,
    );
  }

  override render() {
    const local = this.feedback.validation(this.validate());
    const { errors, fieldKeys, rows, bottom } = this.assess(local);
    const invalid = Object.keys(local).length > 0;
    const saveAction = saveActionState(this.#draftScope);
    this.#errorsNow = errors;
    this.#fieldKeysNow = fieldKeys;
    this.#rowsNow = rows;
    const fields = this.fields();
    return html`<wt-modal
        size="standard"
        .open=${this.open}
        .dismissible=${!this.suspended}
        .beforeClose=${this.#leave ? this.#beforeClose : undefined}
        heading=${
          this.inherited
            ? t("editor.edit_variant_of").replace("{name}", () => this.inherited!.name)
            : t(this.value?.id ? "product.edit" : "product.new")
        }
        @keydown=${(event: KeyboardEvent) =>
          submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
        @wt-close=${(event: Event) => {
          if (event.target === event.currentTarget && this.open) {
            event.stopPropagation();
            this.reportCancel();
          }
        }}
      >
        ${this.#variantSelection.notice()}
        <div class="form">
          <wt-card raised data-section="identity">
            ${
              this.inherited
                ? variantCategoryPath(this.inherited.categoryId, this.categories)
                : nothing
            }${keyed(this.generation, this.renderName(fields))}${
              this.inherited
                ? nothing
                : categoryPathField({
                    name: "primary",
                    label: t("editor.classification"),
                    categories: this.categories,
                    value: this.draft.categoryId,
                    color: this.draft.categoryId
                      ? categoryColor(this.draft.categoryId, this.#categoryNodes, this.defaultColor)
                      : null,
                    noneLabel: t("categories.none"),
                    missingLabel: t("editor.missing_choice"),
                    error: this.error("primary"),
                    disabled: this.suspended,
                    change: (id) => this.change("categoryId", id),
                    add: (text) =>
                      this.dispatchEvent(
                        new CustomEvent("wt-create-related", {
                          detail: { kind: "categories", text },
                          bubbles: true,
                          composed: true,
                        }),
                      ),
                  })
            }${keyed(this.generation, this.renderAvailable())}</wt-card
          >
          ${this.renderDetails()}
          <wt-card raised data-section="price"
            >${this.renderPrice()}${this.inherited ? nothing : html`${this.renderVariants()}${this.renderModifiers()}`}</wt-card
          >
        </div>
        <wt-form-actions slot="footer" .error=${bottom || this.readWarning}
          ><wt-button
            slot="cancel"
            variant="secondary"
            ?disabled=${this.suspended}
            @click=${this.cancel}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            data-test="save"
            variant=${saveAction.variant}
            .loading=${this.busy}
            ?disabled=${saveAction.unchanged || this.suspended || invalid}
            @click=${this.save}
            >${t("action.save")}</wt-button
          ></wt-form-actions
        >
      </wt-modal>
      ${this.inherited === null ? this.renderUnitChooser() : nothing}
      <dashboard-variant-form
        .draftParent=${this}
        .open=${this.variantOpen}
        .locales=${this.locales}
        .value=${
          this.variantIndex === null ? null : (this.draft.variants[this.variantIndex] ?? null)
        }
        unitLabel=${this.unitShortLabel}
        basePrice=${this.draft.unitPrice ?? ""}
        .inheritedImage=${this.draft.image}
        .productName=${this.draft.name}
        .api=${this.api}
        @wt-submit=${this.submitVariant}
        @wt-cancel=${(event: Event) => {
          event.stopPropagation();
          this.closeVariant();
        }}
      ></dashboard-variant-form>`;
  }
}

/** A translated field with nothing but blanks in it is absent, not empty text. */
function blankToNull(value: LocalizedText | null): LocalizedText | null {
  const kept = nonBlankNames(value ?? {});
  return Object.keys(kept).length ? kept : null;
}

function deepActiveElement(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}
