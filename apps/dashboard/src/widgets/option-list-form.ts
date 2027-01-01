import {
  NameTranslations,
  translationActionStyles,
  type TranslationApi,
} from "./form-translations.js";
import type { TranslationBatch } from "@waitron/menu";
import { fieldStyles } from "@waitron/ui-core/field-styles";
import { sameValue } from "./product-editor-model.js";
import {
  itemEditLink,
  rowActionTail,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  ListRefusalActions,
  saveActionState,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import {
  ReorderController,
  reorder,
  rowActivate,
  rowActivateStyles,
  type ReorderModel,
} from "@waitron/ui";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, belongsToComposition, submitOnEnter } from "@waitron/ui";
import { newRowId, type ContentLanguages } from "@waitron/shared";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { optionEditorPath } from "../navigation.js";
import type { ChildEditorAddress } from "../screens/child-editor-address.js";
import { textField, translations, type FieldContext } from "./form-fields.js";
import "./option-label-form.js";
import type { DraftLabel } from "./option-label-form.js";
import type { OptionList, OptionListInput, OptionListSaveBody } from "../api/client.js";
import { t } from "../i18n/t.js";

type OptionListDraft = OptionListInput & { newOption: string; reviewedNames?: TranslationBatch };

@customElement("dashboard-option-list-form")
export class OptionListForm extends LitElement {
  static override styles = [
    baseStyles,
    translationActionStyles,
    fieldStyles,
    ReorderController.styles,
    ReorderController.tableStyles,
    ListRefusalActions.styles,
    rowActivateStyles,
    css`
      :host {
        display: block;
      }
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      .names {
        display: grid;
        gap: var(--wt-space-3);
      }
      fieldset.names {
        min-width: 0;
        margin: 0;
        padding: 0;
        border: 0;
      }
      legend {
        margin-bottom: var(--wt-space-2);
        padding: 0;
      }
      .group-label {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        text-transform: uppercase;
      }
      .option-name {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: var(--wt-space-2);
      }
      /* The grip and the kebab are each a tap-target-wide button that already centres its icon. */
      th:first-child,
      td:first-child,
      td:last-child {
        padding-inline: 0;
      }
      th:first-child,
      td:first-child,
      th:nth-child(3),
      td:nth-child(3),
      th:last-child,
      td:last-child {
        width: 1%;
        white-space: nowrap;
      }
      th:nth-child(3) {
        position: relative;
      }
      .default-heading {
        position: absolute;
        inset-inline-end: var(--wt-space-1);
        inset-block-start: var(--wt-space-2);
        white-space: nowrap;
      }
      td:last-child {
        text-align: end;
      }
      /* Not the shared baseline, under which CI's Linux Chromium drew the radio 1.5px off the name's
         centre. The cells start at their top and the name pads its first line to the centre
         of a tap target, where the grip, radio and menu have their middles. Guards: the
         one-line and wrapping-name row tests in option-list-form.test.ts. */
      tbody td {
        vertical-align: top;
      }
      /* The preselect control is a native radio, which is far smaller than a finger. The tap target
         is the LABEL that contains it, never the radio stretched past its own box
         (design-system.md → "Hit targets must not overflow their container"). */
      .pick {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
      }
      input[type="radio"] {
        accent-color: var(--wt-color-primary);
        /* The user agent's own margin is lopsided (none below), which sets the dot off-centre. */
        margin: 0;
      }
      /* Native disabled radios can hide the saved choice. Keep the system mark in forced colours. */
      @media (forced-colors: none) {
        input[type="radio"]:disabled:checked {
          appearance: none;
          box-sizing: border-box;
          inline-size: calc(var(--wt-space-3) + var(--wt-field-line-width));
          block-size: calc(var(--wt-space-3) + var(--wt-field-line-width));
          border: var(--wt-field-line-width-active) solid var(--wt-color-text-muted);
          border-radius: var(--wt-radius-full);
          padding: var(--wt-field-line-width-active);
          background: var(--wt-color-text-muted) content-box;
        }
      }
      .option-label {
        padding: calc((var(--wt-tap-min) - 1lh) / 2) 0;
        overflow-wrap: anywhere;
      }
      .new-option-row {
        display: grid;
        max-inline-size: var(--wt-field-max-width);
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--wt-space-2);
      }
    `,
  ];

  @property({ attribute: false }) api?: TranslationApi;
  #translations = new NameTranslations(this, "option_list");
  readonly #load = () =>
    this.#translations.load(this.api, this.languages.languages, this.value?.id);
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) draftParent?: object;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) languages: ContentLanguages = {
    defaultLanguage: "en",
    languages: ["en"],
  };
  @property({ attribute: false }) value: OptionList | null = null;
  @property({ attribute: false }) optionAddress?: ChildEditorAddress;
  @property({ attribute: false }) optionId: string | null = null;
  /** The server's refusal, keyed by the field path `parseOptionListInput` reports. */
  @property({ attribute: false }) fieldErrors: Record<string, string> = {};
  @state() private name = "";
  @state() private customerName: Record<string, string> = {};
  @state() private kitchenName = "";
  @state() private active = true;
  @state() private labels: DraftLabel[] = [];
  @state() private defaultLabelId: string | null = null;
  @state() private editingLabel: DraftLabel | null = null;
  @state() private unavailableOption = false;
  readonly #optionRefusals = new ListRefusalActions(this, ".table-wrap", () => {
    this.unavailableOption = false;
  });
  @state() private newOption = "";
  readonly #feedback = new FormFeedback(this);
  /** `fieldErrors` with each path turned into one of this form's own keys. A label's message is
   * held against the label's ID rather than the position the server named, so moving a label
   * carries its message with it. */
  @state() private serverErrors: Record<string, string> = {};

  #scope?: DraftScope<OptionListDraft>;
  #baseline?: OptionListInput;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #registerDraft(): void {
    if (!this.open) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
    } else if (this.isConnected && !this.#scope) {
      const { coordinator, scope } = draftScopeFor<OptionListDraft>(this, {
        id: this,
        parent: this.draftParent,
        current: () => ({ ...this.#comparisonValue(), newOption: this.#pendingOptionName }),
        snapshot: (value) => structuredClone(value),
        equal: sameValue,
        restore: (value) => this.#restoreDraft(value),
      });
      this.#leave = coordinator;
      this.#scope = scope;
      this.#baseline ??= structuredClone(this.#comparisonValue());
      scope.commit({ ...this.#baseline, newOption: "" });
    }
  }

  readonly #reorder = new ReorderController(
    this,
    {
      order: () => this.labels.map((label) => label.id),
      move: (id, to) => this.#move(id, to),
      label: (id) => this.labels.find((label) => label.id === id)!.name,
      busy: () => this.busy,
      get reorderLabel(): string {
        return t("options.reorder");
      },
    } satisfies ReorderModel,
    { announce: () => t("action.reordered") },
  );

  protected override willUpdate(changes: PropertyValues<this>): void {
    const reseed =
      (changes.has("open") && this.open) ||
      (changes.has("value") &&
        this.value?.id !== (changes.get("value") as OptionList | null | undefined)?.id);
    if (reseed) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#reseed();
      this.unavailableOption = false;
    }
    if (changes.has("open") && !this.open) this.editingLabel = null;
    if (this.open && (reseed || changes.has("optionId")))
      this.#restoreOption(changes.get("optionId") != null);
    // After the reseed, so a label path resolves against the labels now on screen.
    if (changes.has("fieldErrors")) {
      this.serverErrors = this.#mapFieldErrors();
      this.#feedback.newRefusal();
    }
    this.#registerDraft();
  }

  protected override updated(changes: PropertyValues<this>): void {
    if (changes.has("fieldErrors") && this.#messages().fieldKeys.size > 0)
      void this.#focusFirstInvalid();
  }

  /** A message under the options table or a row has no control of its own, so focus goes to the
   * table when no control is invalid. */
  async #focusFirstInvalid(): Promise<void> {
    if ((await this.#feedback.focus(this.shadowRoot!)) === null)
      this.shadowRoot!.querySelector<HTMLElement>(".table-wrap")?.focus();
  }

  #reseed(): void {
    this.#baseline = undefined;
    const value = this.value;
    this.#translations = new NameTranslations(this, "option_list", value?.customerName);
    if (this.open) void this.#load();
    this.name = value?.name ?? "";
    this.customerName = { ...value?.customerName };
    this.kitchenName = value?.kitchenName ?? "";
    this.active = value?.active ?? true;
    this.newOption = "";
    this.labels = (value?.labels ?? []).map((label) => ({
      id: label.id,
      name: label.name,
      customerName: { ...label.customerName },
      kitchenName: label.kitchenName ?? "",
      available: label.available,
    }));
    this.defaultLabelId = value?.defaultLabelId ?? null;
    this.editingLabel = null;
    this.#feedback.reset();
  }

  /** The language a refusal naming a whole translated map is shown against: the first input on
   * screen. `parseOptionListInput` names the map, never the language inside it. */
  #primaryLanguage(): string {
    return this.languages.languages[0] ?? this.languages.defaultLanguage;
  }

  #mapFieldErrors(): Record<string, string> {
    const mapped: Record<string, string> = {};
    for (const [field, message] of Object.entries(this.fieldErrors))
      mapped[this.#formKey(field)] = message;
    return mapped;
  }

  /** A path naming the list as a whole, an option's id or an option's availability (`wt-switch`
   * draws no error text) is shown under the options table with the rest of the list-level
   * refusals. `_form` names no field, and is shown above Save alone. */
  #formKey(field: string): string {
    if (field === "_form") return field;
    const label = /^labels\.(\d+)(?:\.(.+))?$/.exec(field);
    if (label) {
      const id = this.labels[Number(label[1])]?.id;
      const key = this.#nameKey(label[2] ?? "");
      return id === undefined || key === null ? "labels" : `label:${id}:${key}`;
    }
    return this.#nameKey(field) ?? "labels";
  }

  #nameKey(field: string): string | null {
    if (field === "name") return "name";
    if (field === "customerName") return `customer-name-${this.#primaryLanguage()}`;
    if (field === "kitchenName") return "kitchen-name";
    if (field === "active") return "active";
    return null;
  }

  #validate(): Record<string, string> {
    const validation: Record<string, string> = {};
    if (!this.name.trim()) validation.name = EMPTY_REQUIRED;
    if (this.active && !this.labels.some((label) => label.available))
      validation.labels = EMPTY_REQUIRED;
    return validation;
  }

  /**
   * Every message on screen, keyed as the form shows it, and the keys among them that are a field's.
   * A refusal held for an option the operator has since removed is shown under the options table but
   * marks no field: removing the option was the change to it.
   * `active` and `_form` name nothing this form shows a message under.
   */
  #messages(): { errors: Record<string, string>; fieldKeys: Set<string> } {
    const errors: Record<string, string> = {};
    const fieldKeys = new Set<string>();
    const shown = new Set([
      "name",
      "kitchen-name",
      "labels",
      ...this.languages.languages.map((locale) => `customer-name-${locale}`),
    ]);
    const live = Object.entries(this.#feedback.remaining(this.serverErrors));
    const removed = ([key]: [string, string]) => {
      const held = /^label:([^:]+):/.exec(key);
      return held !== null && !this.labels.some((label) => label.id === held[1]);
    };
    for (const [, message] of live.filter(removed)) errors.labels = message;
    for (const [key, message] of live.filter((entry) => !removed(entry))) {
      errors[key] = message;
      if (key.startsWith("label:") || shown.has(key)) fieldKeys.add(key);
    }
    if (this.#feedback.attempted)
      for (const [key, message] of Object.entries(this.#validate())) {
        errors[key] = message;
        fieldKeys.add(key);
      }
    return { errors, fieldKeys };
  }

  /** Each option's messages, keyed as the option editor names its inputs (`label-name`). */
  #errorsByLabel(errors: Record<string, string>): Map<string, Record<string, string>> {
    const byLabel = new Map<string, Record<string, string>>();
    for (const [key, message] of Object.entries(errors)) {
      const held = /^label:([^:]+):(.+)$/.exec(key);
      if (held === null) continue;
      const row = byLabel.get(held[1]!) ?? {};
      row[`label-${held[2]}`] = message;
      byLabel.set(held[1]!, row);
    }
    return byLabel;
  }

  #edit(change: () => void, ...keys: string[]): void {
    change();
    this.#scope?.changed();
    this.#feedback.dismiss(...keys);
  }

  /** A change to the options answers a refusal about them as a whole. */
  #editLabels(change: () => void): void {
    this.#edit(change, "labels");
  }

  #saveLabel(event: CustomEvent<{ value: DraftLabel }>): void {
    event.stopPropagation();
    const saved = event.detail.value;
    this.shadowRoot!.querySelector("dashboard-option-label-form")!.closeSaved(saved);
    this.#editLabels(() => {
      this.labels = this.labels.map((label) => (label.id === saved.id ? saved : label));
      this.serverErrors = Object.fromEntries(
        Object.entries(this.serverErrors).filter(([key]) => !key.startsWith(`label:${saved.id}:`)),
      );
    });
    this.#closeEditor();
  }

  get #pendingOptionName(): string {
    return this.newOption.trim();
  }

  #addOption(): void {
    const name = this.#pendingOptionName;
    if (this.busy || name === "") return;
    this.#optionRefusals.clear();
    this.#editLabels(() => {
      this.labels = [
        ...this.labels,
        { id: newRowId(), name, customerName: {}, kitchenName: "", available: true },
      ];
      this.newOption = "";
    });
    void this.#returnFocus(null);
  }

  #openedFrom: "menu" | "row" = "menu";
  #openingFrom: "menu" | "row" | undefined;

  #optionHref(id: string): string | undefined {
    const list = this.value;
    if (list?.labels.some((label) => label.id === id)) return optionEditorPath(list.id, id);
  }

  #openEditor(label: DraftLabel, from: "menu" | "row" = "menu"): void {
    this.unavailableOption = false;
    if (this.optionAddress && this.#optionHref(label.id)) {
      this.#openingFrom = from;
      this.optionAddress.open(label.id);
    } else {
      this.editingLabel = label;
      this.#openedFrom = from;
    }
  }

  #restoreOption(wasLinked: boolean): void {
    const id = this.optionId;
    if (id === null) {
      if (wasLinked && this.editingLabel) this.#closeEditor();
      return;
    }
    if (this.editingLabel?.id === id) return;
    this.unavailableOption = !this.#optionHref(id);
    const label = this.labels.find((row) => row.id === id);
    if (!label || this.unavailableOption) {
      this.editingLabel = null;
      this.optionAddress?.reject(id);
      return;
    }
    this.editingLabel = label;
    this.#openedFrom = this.#openingFrom ?? "row";
    this.#openingFrom = undefined;
  }

  #closeEditor(): void {
    const id = this.editingLabel?.id ?? null;
    this.editingLabel = null;
    if (id !== null) this.optionAddress?.close(id);
    void this.#returnFocus(id, this.#openedFrom);
  }

  async #returnFocus(id: string | null, to: "menu" | "row" = "menu"): Promise<void> {
    await this.updateComplete;
    await this.shadowRoot!.querySelector("dashboard-option-label-form")!.updateComplete;
    const target =
      id === null
        ? this.shadowRoot!.querySelector('wt-input[name="new-option"]')?.shadowRoot?.querySelector(
            "input",
          )
        : this.shadowRoot!.querySelector<HTMLElement>(
            `tr[data-label="${id}"] ${to === "row" ? ".row-activate" : "wt-row-actions"}`,
          );
    target?.focus();
  }

  #removeLabel(id: string): void {
    const index = this.labels.findIndex((label) => label.id === id);
    if (index < 0) return;
    const focusId = this.labels[index + 1]?.id ?? this.labels[index - 1]?.id ?? null;
    this.#editLabels(() => {
      this.labels = this.labels.filter((label) => label.id !== id);
      if (this.defaultLabelId === id) this.defaultLabelId = null;
    });
    void this.#returnFocus(focusId);
  }

  /** The labels array order IS the saved order, so a move rewrites the array rather than a rank. */
  #move(id: string, to: number): void {
    const from = this.labels.findIndex((label) => label.id === id);
    if (from < 0) return;
    this.#editLabels(() => {
      this.labels = reorder(this.labels, from, to);
    });
  }

  #emit(
    event: Event,
    type: "wt-submit" | "wt-cancel",
    detail: { value: OptionListInput; body: OptionListSaveBody } | Record<string, never>,
  ): void {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #submit(event: Event): void {
    event.stopPropagation();
    if (this.busy || this.#pendingOptionName !== "") return;
    if (saveActionState(this.#scope).unchanged) return;
    this.#feedback.press(...Object.keys(this.serverErrors));
    if (Object.keys(this.#validate()).length) {
      void this.#focusFirstInvalid();
      return;
    }
    const value = this.#comparisonValue();
    const baseline = new Map(this.#baseline?.labels.map((label) => [label.id, label.available]));
    const body: OptionListSaveBody = {
      ...value,
      labels: value.labels.map(({ available, ...label }) =>
        baseline.get(label.id) === available ? label : { ...label, available },
      ),
    };
    this.#emit(event, "wt-submit", { value, body });
  }

  #comparisonValue(): Omit<OptionListDraft, "newOption"> {
    const edits = [
      ...(this.#translations.review(this.customerName).reviewedNames?.edits ?? []),
      ...this.labels.flatMap((label) => label.reviewedNames?.edits ?? []),
    ];
    return {
      ...(edits.length ? { reviewedNames: { edits } } : {}),
      name: this.name.trim(),
      customerName: translations(this.customerName),
      kitchenName: this.kitchenName.trim() || null,
      active: this.active,
      defaultLabelId: this.defaultLabelId,
      labels: this.labels.map((label) => ({
        id: label.id,
        name: label.name.trim(),
        customerName: translations(label.customerName),
        kitchenName: label.kitchenName.trim() || null,
        available: label.available,
      })),
    };
  }

  #restoreDraft(value: OptionListDraft): void {
    const reviews = (id?: string) => {
      const edits = value.reviewedNames?.edits.filter((edit) => edit.id === id);
      return edits?.length ? { edits } : undefined;
    };
    this.#translations.reviewedNames = reviews(this.value?.id);
    this.newOption = value.newOption;
    this.name = value.name;
    this.customerName = { ...value.customerName };
    this.kitchenName = value.kitchenName ?? "";
    this.active = value.active;
    this.defaultLabelId = value.defaultLabelId;
    this.labels = value.labels.map((label) => ({
      ...label,
      id: label.id!,
      reviewedNames: reviews(label.id),
      customerName: { ...label.customerName },
      kitchenName: label.kitchenName ?? "",
    }));
  }

  commitSaved(submitted: OptionListInput): void {
    this.#baseline = structuredClone(submitted);
    this.#scope?.commit({ ...submitted, newOption: "" });
  }
  closeSaved(submitted: OptionListInput): void {
    this.commitSaved(submitted);
    this.open = false;
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
  }

  #cancel(event: Event): void {
    event.stopPropagation();
    if (this.busy || !this.open) return;
    if (this.#leave) void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    else this.#reportCancel();
  }

  #reportCancel(): void {
    if (this.busy || !this.open) return;
    this.dispatchEvent(new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }));
  }

  #fields(errors: Record<string, string>): FieldContext {
    return {
      fallbackAsInherited: true,
      busy: this.busy,
      locales: this.languages.languages,
      error: (key) => errors[key] ?? "",
    };
  }

  #namesSection(errors: Record<string, string>) {
    return html`<fieldset class="names" data-test="names-section">
      <legend class="group-label" data-test="customer-names-heading">
        ${t("options.customer_names")}
      </legend>
      ${this.#translations.customerField(
        this.#fields(errors),
        "customer-name",
        t("options.customer_name"),
        this.name,
        this.customerName,
        (names, ...keys) => this.#edit(() => (this.customerName = names), ...keys),
        this.#load,
      )}
    </fieldset>`;
  }

  #labelEditAction(label: DraftLabel, index: number, href: string | undefined) {
    const test = `edit-label-${index}`;
    return href === undefined || this.busy
      ? html`<wt-button
          icon="menu-edit"
          data-test=${test}
          .disabled=${this.busy}
          @click=${(event: Event) => {
            event.stopPropagation();
            this.#openEditor(label);
          }}
          >${t("action.edit")}</wt-button
        >`
      : itemEditLink({
          test,
          href,
          disabled: false,
          draggable: false,
          content: t("action.edit"),
          open: () => this.#openEditor(label),
        });
  }

  #labelRow(label: DraftLabel, index: number, rowErrors: Record<string, string>) {
    const href = this.#optionHref(label.id);
    return html`<tr data-label=${label.id}>
      <td class="handle-cell">${this.#reorder.handle(label.id)}</td>
      <td>
        ${rowActivate({
          label: `${t("options.edit_option")}: ${label.name}`,
          ...(href === undefined ? {} : { href, draggable: false }),
          onClick: () => this.#openEditor(label, "row"),
          disabled: this.busy,
          test: `open-label-${index}`,
        })}
        <div class="option-name">
          <span class="option-label" data-test=${`label-${index}-name`}>${label.name}</span>${
            label.available
              ? nothing
              : html`<wt-lozenge data-test=${`label-${index}-unavailable`}
                  >${t("product.unavailable_badge")}</wt-lozenge
                >`
          }
        </div>
        ${Object.values(rowErrors).map(
          (message) => html`<p class="error" data-test=${`label-${index}-error`}>${message}</p>`,
        )}
      </td>
      <td>
        <label class="pick" data-test=${`label-${index}-pick`}
          ><input
            type="radio"
            name="default-label"
            data-test=${`label-${index}-default`}
            aria-label=${`${t("options.default")}: ${label.name}`}
            .checked=${this.defaultLabelId === label.id}
            ?disabled=${!label.available || this.busy}
            @change=${() => this.#editLabels(() => (this.defaultLabelId = label.id))}
        /></label>
      </td>
      <td>
        <wt-row-actions label=${`${t("options.option_actions")}: ${label.name}`}
          >${this.#labelEditAction(label, index, href)}${rowActionTail(true, [
            html`<wt-button
              icon="menu-delete"
              variant="danger"
              data-test=${`remove-label-${index}`}
              .disabled=${this.busy}
              @click=${(event: Event) => {
                event.stopPropagation();
                this.#removeLabel(label.id);
              }}
              >${t("action.delete")}</wt-button
            >`,
          ])}</wt-row-actions
        >
      </td>
    </tr>`;
  }

  #labelsSection(errors: Record<string, string>, byLabel: Map<string, Record<string, string>>) {
    const pendingName = this.#pendingOptionName;
    return html`${this.#reorder.liveRegion()}
      <div class="table-wrap" tabindex="0" role="region" aria-label=${t("options.list_options")}>
        <table>
          <thead>
            <tr>
              <th scope="col"><span class="visually-hidden">${t("options.reorder")}</span></th>
              <th scope="col">${t("options.name")}</th>
              <th scope="col"><span class="default-heading">${t("options.default")}</span></th>
              <th scope="col">
                <span class="visually-hidden">${t("options.option_actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            ${repeat(
              this.labels,
              (label) => label.id,
              (label, index) => this.#labelRow(label, index, byLabel.get(label.id) ?? {}),
            )}
          </tbody>
        </table>
      </div>
      ${
        errors.labels && errors.labels !== EMPTY_REQUIRED
          ? html`<p class="error" data-test="labels-error">${errors.labels}</p>`
          : nothing
      }
      <div class="new-option-row">
        <wt-input
          name="new-option"
          .required=${this.active && !this.labels.some((label) => label.available)}
          .error=${errors.labels === EMPTY_REQUIRED && !pendingName ? EMPTY_REQUIRED : ""}
          label=${t("options.new_option")}
          hint=${t("options.new_option_hint")}
          .value=${this.newOption}
          .disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.#edit(() => (this.newOption = event.detail.value));
          }}
          @keydown=${(event: KeyboardEvent) => {
            if (event.key !== "Enter" || !(event.composedPath()[0] instanceof HTMLInputElement))
              return;
            event.stopPropagation();
            if (belongsToComposition(event)) return;
            submitOnEnter(event, this.shadowRoot!.querySelector('[data-test="add-option"]'));
            event.preventDefault();
          }}
        ></wt-input>
        <wt-button
          variant="secondary"
          data-test="add-option"
          .disabled=${this.busy || pendingName === ""}
          @click=${(event: Event) => {
            event.stopPropagation();
            this.#addOption();
          }}
          >${t("action.add")}</wt-button
        >
      </div>`;
  }

  #labelEditor(byLabel: Map<string, Record<string, string>>) {
    const editing = this.editingLabel;
    return html`<dashboard-option-label-form
      .api=${this.value?.labels.some((label) => label.id === editing?.id) ? this.api : undefined}
      .open=${editing !== null}
      .draftParent=${this}
      .busy=${this.busy}
      .languages=${this.languages}
      .value=${editing}
      .errors=${editing === null ? {} : (byLabel.get(editing.id) ?? {})}
      @wt-submit=${(event: CustomEvent<{ value: DraftLabel }>) => this.#saveLabel(event)}
      @wt-cancel=${(event: Event) => {
        event.stopPropagation();
        this.#closeEditor();
      }}
    ></dashboard-option-label-form>`;
  }

  override render() {
    const { errors, fieldKeys } = this.#messages();
    const fields = this.#fields(errors);
    const byLabel = this.#errorsByLabel(errors);
    const validation = this.#feedback.attempted ? this.#validate() : {};
    const bottom = this.#feedback.message({ ...errors, labels: undefined }, fieldKeys);
    const invalid = Object.keys(validation).length > 0 || this.#pendingOptionName !== "";
    const saveAction = saveActionState(this.#scope);
    return html`<wt-modal
        size="standard"
        .open=${this.open}
        .dismissible=${!this.busy}
        .beforeClose=${this.#leave ? this.#beforeClose : undefined}
        heading=${t(this.value ? "options.edit" : "options.create")}
        @keydown=${(event: KeyboardEvent) => {
          if (this.busy && event.key === "Escape") event.preventDefault();
        }}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          this.#reportCancel();
        }}
      >
        ${this.#optionRefusals.render(
          this.unavailableOption ? t("options.edit_unavailable") : null,
          t("action.close"),
        )}
        <div
          ?inert=${this.busy}
          class="fields"
          @keydown=${(event: KeyboardEvent) =>
            submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]'))}
        >
          <div class="names">
            ${textField(
              fields,
              "name",
              t("options.name"),
              this.name,
              (name) => this.#edit(() => (this.name = name), "name"),
              true,
            )}
            ${textField(
              fields,
              "kitchen-name",
              t("options.kitchen_name"),
              this.kitchenName,
              (kitchenName) => this.#edit(() => (this.kitchenName = kitchenName), "kitchen-name"),
              false,
              this.name,
            )}
            ${this.#namesSection(errors)}
            <wt-switch
              name="active"
              data-test="active"
              label=${t("options.active")}
              .checked=${this.active}
              .disabled=${this.busy}
              @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                event.stopPropagation();
                this.#edit(() => (this.active = event.detail.checked));
              }}
            ></wt-switch>
          </div>
          ${this.#labelsSection(errors, byLabel)}
        </div>
        <wt-form-actions slot="footer" .error=${bottom}
          ><wt-button
            slot="cancel"
            data-test="cancel"
            variant="secondary"
            .disabled=${this.busy}
            @click=${(event: Event) => this.#cancel(event)}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            data-test="save"
            variant=${saveAction.variant}
            .disabled=${saveAction.unchanged || this.busy || invalid}
            @click=${(event: Event) => this.#submit(event)}
            >${t("action.save")}</wt-button
          ></wt-form-actions
        >
      </wt-modal>
      ${this.#labelEditor(byLabel)}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-option-list-form": OptionListForm;
  }
}
