import { keptRead } from "@waitron/ui/src/first-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { isValidVenueTelephone } from "@waitron/country-packs";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { customElement, property, state } from "lit/decorators.js";
import { untranslatedLanguages, type DepartmentReceiptWrite } from "@waitron/shared";
import { invalidFieldsMessage, QueryController } from "@waitron/dashboard-kit";
import {
  baseStyles,
  fieldFeedbackStyles,
  FormFeedback,
  bottomMessage,
  draftScopeFor,
  saveActionState,
  submitOnEnter,
  focusFirstInvalid,
  type DraftScope,
} from "@waitron/ui";
import type { ReceiptPreview } from "../api/venue-api.js";
import type { PrintPaperWidth } from "../api/printing-api.js";
import { QUERY_DEPENDENCIES } from "../api/live-queries.js";
import { sameValue } from "../widgets/product-editor-model.js";
import { PrintPaper, paperStrut, paperStyles } from "../widgets/print-paper.js";
import { columnsFor } from "@waitron/printing/src/layout.js";
import {
  MAX_RECEIPT_EMAIL_LENGTH,
  MAX_RECEIPT_PHONE_LENGTH,
} from "@waitron/layouts/src/receipt-limits.js";
import { departmentReceiptPrinter } from "../widgets/department-receipt-printer.js";
import { receiptLanguageName } from "../widgets/receipt-language.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import "../widgets/image-upload.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-textarea.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";

import type {
  DepartmentReceiptModel,
  DepartmentReceiptClient,
} from "../api/department-receipts.js";
export const departmentReceiptSettingFields = [
  { name: "receiptPrinterId", labelKey: "printers.venue_receipt", tab: "receipt" },
  { name: "printTradingName", labelKey: "receipts.print_trading_name", tab: "receipt" },
  { name: "printAddress", labelKey: "receipts.print_address", tab: "receipt" },
  { name: "logo", labelKey: "appearance.logo", tab: "receipt" },
  { name: "phone", labelKey: "receipts.phone", tab: "receipt" },
  { name: "email", labelKey: "receipts.email", tab: "receipt" },
  { name: "headerSubtitle", labelKey: "receipts.subtitle", tab: "receipt" },
  { name: "footerMessage", labelKey: "receipt.footer_message", tab: "receipt" },
] as const;
/** How long the preview waits after the last change before it asks the server. */
export const PREVIEW_DELAY_MS = 300;

type Draft = DepartmentReceiptWrite & { receiptPrinterId: string | null };

const draftOf = ({ receipt, policy, receiptPrinter }: DepartmentReceiptModel): Draft =>
  structuredClone({ receipt, policy, receiptPrinterId: receiptPrinter.id });

function comparableReceipt(value: Draft): Draft {
  return {
    ...value,
    receipt: { ...value.receipt, printAddress: value.receipt.printAddress === true },
  };
}
@customElement("dashboard-department-receipt-editor")
export class DepartmentReceiptEditor extends LitElement {
  static override styles = [
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    baseStyles,
    fieldFeedbackStyles,
    paperStyles,
    css`
      :host {
        display: grid;
        gap: var(--wt-space-4);
      }
      .layout {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-6);
        align-items: flex-start;
      }
      .fields {
        display: grid;
        gap: var(--wt-space-4);
        flex: 1 1 calc(var(--wt-tap-min) * 7);
        min-width: 0;
      }
      .preview {
        display: grid;
        gap: var(--wt-space-3);
        flex: 0 1 auto;
        max-width: 100%;
        overflow: auto;
      }
      .preview .read-kept {
        contain: inline-size;
      }
      h3,
      p {
        margin: 0;
      }
      h3 {
        font-size: var(--wt-font-size-md);
      }
      .language-heading {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .note {
        color: var(--wt-color-text-muted);
      }
      .printer-help {
        margin-block-start: var(--wt-space-1);
        font-size: var(--wt-font-size-sm);
        text-wrap: balance;
      }
    `,
  ];
  @property({ attribute: false }) api!: DepartmentReceiptClient;
  @property({ attribute: false }) venueCountry?: string;
  @property({ attribute: false }) subject?: { id: string; name: string };
  /** The host builds a fresh subject on every render; the open department's again changes nothing. */
  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    return !(
      changed.size === 1 &&
      changed.has("subject") &&
      this.department !== null &&
      this.subject?.id === this.department.id
    );
  }
  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("subject")) return;
    if (!this.subject) {
      this.#close();
      return;
    }
    if (this.department?.id === this.subject.id) return;
    this.#close();
    this.#open(this.subject.id);
  }
  @property({ type: Boolean }) requiresDescription = true;
  @state() private department: { id: string } | null = null;
  @state() private model?: DepartmentReceiptModel;
  @state() private draft: Draft = {
    receipt: {},
    policy: { printTradingName: true },
    receiptPrinterId: null,
  };
  @property({ attribute: false }) externalActions = false;
  private readonly saveRef = createRef<HTMLElementTagNameMap["wt-button"]>();
  get saveButton() {
    return this.saveRef.value ?? null;
  }
  @state() private busy = false;
  readonly #feedback = new FormFeedback(this);
  @state() private errors: Record<string, string> = {};
  @state() private actionError = "";
  @state() private readError: { error: unknown } | null = null;
  @state() private previewError: { error: unknown } | null = null;
  @state() private preview?: ReceiptPreview;
  @state() private previewLanguage = "";
  @state() private previewWidth: PrintPaperWidth | undefined;
  @state() private focusedField = "";
  #scope?: DraftScope<Draft>;
  /** What the draft is compared with: a field edited here keeps the value it was edited from. */
  #baseline?: Draft;
  /** The record as last read or written, which a description save sends. */
  #saved?: DepartmentReceiptWrite;
  #opening = 0;
  #previewGeneration = 0;
  #explicitPreviewLanguage = false;
  #previewTimer?: ReturnType<typeof setTimeout>;
  #previewFlight?: object;
  #previewDue = false;
  #previewSource?: unknown;
  /** The paper widths last answered, by the widths read or by a preview drawn. */
  #knownWidths?: readonly PrintPaperWidth[];
  #paper = new PrintPaper();
  #marked = false;
  #announcedMarked = false;
  #announcedDescription?: string;
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      if (codeOf(error) === "department.not_found") this.#close(true);
      else this.readError = { error };
    },
    () => {
      this.readError = null;
    },
  );

  get leaveScope(): object | undefined {
    return this.#scope?.id;
  }
  get hasUnsavedChanges(): boolean {
    return this.#scope?.isDirty() ?? false;
  }
  get saving(): boolean {
    return this.busy;
  }
  /** Whether a field shows a mark, as of the last render. */
  get invalid(): boolean {
    return this.#marked;
  }
  /** The saved description the department's Details tab edits; this editor draws no field for it. */
  get savedOperationDescription(): string | undefined {
    return this.department && this.model && this.#saved && this.requiresDescription
      ? (this.#saved.receipt.operationDescription ?? "")
      : undefined;
  }
  descriptionProblem(value: string): string {
    if (!value.trim()) return t("venue_settings.required");
    return value.length > 500 ||
      Array.from(value).some(
        (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
      ? t("venue_settings.invalid")
      : "";
  }
  /** Writes the last saved record with only the description replaced, so the Receipts tab's
   * unsaved edits are never sent; answers the refusal's sentence, or undefined once written. */
  async saveOperationDescription(value: string): Promise<string | undefined> {
    const scope = this.#scope;
    if (this.busy || !this.department || !this.#baseline || !this.#saved || !scope)
      return codeMessage("server.internal_error");
    const submitted = structuredClone(this.#saved);
    submitted.receipt.operationDescription = value;
    const opening = this.#opening;
    this.busy = true;
    try {
      await this.api.putDepartmentReceipt(this.department.id, submitted);
    } catch (error) {
      if (opening === this.#opening) this.busy = false;
      return refusal(error).sentence;
    }
    if (opening !== this.#opening || scope !== this.#scope) return undefined;
    this.#saved = submitted;
    const baseline = structuredClone(this.#baseline);
    baseline.receipt.operationDescription = value;
    this.#baseline = baseline;
    this.draft = {
      ...this.draft,
      receipt: { ...this.draft.receipt, operationDescription: value },
    };
    scope.commit(baseline);
    this.busy = false;
    this.#queuePreview();
    return undefined;
  }
  protected override updated(): void {
    const description = this.savedOperationDescription;
    if (description !== this.#announcedDescription) {
      this.#announcedDescription = description;
      this.#notify("department-receipt-description");
    }
    if (this.externalActions)
      this.dispatchEvent(
        new CustomEvent("footer-change", { detail: {}, bubbles: true, composed: true }),
      );
    if (this.#marked === this.#announcedMarked) return;
    this.#announcedMarked = this.#marked;
    this.#notify("department-receipt-invalid", this.department?.id, { invalid: this.#marked });
  }
  #open(id: string): void {
    this.#opening++;
    this.department = { id };
    this.model = undefined;
    this.#baseline = this.#saved = undefined;
    this.busy = false;
    this.#feedback.reset();
    this.errors = {};
    this.actionError = "";
    this.previewError = null;
    this.readError = null;
    this.preview = this.#knownWidths = undefined;
    this.previewLanguage = "";
    this.#explicitPreviewLanguage = false;
    this.previewWidth = undefined;
    this.focusedField = "";
    void this.#load();
  }
  override connectedCallback(): void {
    super.connectedCallback();
    if (this.department) {
      this.requestUpdate();
      this.#registerDraft();
      // Detaching dropped the failed reads, so a recovery would never clear their line.
      this.readError = null;
      void this.#load();
    }
  }
  override disconnectedCallback(): void {
    this.requestUpdate();
    this.#opening++;
    this.#release();
    this.busy = false;
    super.disconnectedCallback();
  }
  #close(notifyHost = false): void {
    const departmentId = this.department?.id;
    this.#opening++;
    this.#release();
    this.#baseline = this.#saved = undefined;
    this.department = null;
    this.busy = false;
    if (notifyHost && departmentId && this.isConnected)
      this.#notify("department-receipt-closed", departmentId);
  }
  #notify(
    type:
      | "department-receipt-saved"
      | "department-receipt-cancel"
      | "department-receipt-closed"
      | "department-receipt-invalid"
      | "department-receipt-refused"
      | "department-receipt-description",
    departmentId = this.department?.id,
    detail: { invalid?: boolean } = {},
  ): void {
    if (!departmentId) return;
    this.dispatchEvent(
      new CustomEvent(type, { detail: { departmentId, ...detail }, bubbles: true, composed: true }),
    );
  }
  #release(): void {
    this.#previewGeneration++;
    clearTimeout(this.#previewTimer);
    this.#previewFlight = undefined;
    this.#previewDue = false;
    this.#previewSource = undefined;
    this.#queries.release("receipt");
    this.#queries.release("theme");
    this.#queries.release("paperWidths");
    this.#scope?.dispose();
    this.#scope = undefined;
  }
  #registerDraft(): void {
    if (this.#scope || !this.#baseline) return;
    const { scope } = draftScopeFor<Draft>(this, {
      id: {},
      current: () => this.#body(),
      snapshot: (value) => structuredClone(value),
      equal: (a, b) => sameValue(comparableReceipt(a), comparableReceipt(b)),
      restore: (value) => {
        this.draft = structuredClone(value);
        this.errors = {};
        this.actionError = "";
        this.#feedback.reset();
        this.#queuePreview();
      },
    });
    this.#scope = scope;
    scope.commit(this.#baseline);
  }
  async #load(): Promise<void> {
    const department = this.department;
    if (!department) return;
    const opening = this.#opening;
    // The receipt read does not carry the venue logo, which comes from the theme in use, nor the
    // offered paper widths. The theme watch's first answer is the opening read. Started before the
    // await below, so a close while the receipt read is pending releases them.
    let themeReads = 0;
    void this.#queries.watch(
      "theme",
      {
        key: `department-receipt-editor-theme:${department.id}:${opening}`,
        dependencies: QUERY_DEPENDENCIES.listThemes.map((type) => ({ type })),
        read: async () => ++themeReads,
      },
      (read) => {
        if (opening !== this.#opening || read === 1) return;
        this.#previewSource = undefined;
        this.#queuePreview();
      },
    );
    // Every print-job write and every device's last-seen stamp reports a change to these tables, far
    // more often than the widths change, so only a change in the widths themselves redraws the
    // preview.
    void this.#queries
      .watch(
        "paperWidths",
        {
          key: `department-receipt-editor-paper-widths:${department.id}:${opening}`,
          dependencies: QUERY_DEPENDENCIES.getReceiptPaperWidths.map((type) => ({ type })),
          read: () => (this.api.background ?? this.api).getReceiptPaperWidths(),
        },
        ({ paperWidths }) => {
          if (opening !== this.#opening) return;
          const known = this.#knownWidths;
          this.#knownWidths = paperWidths;
          if (known === undefined || sameValue(paperWidths, known)) return;
          this.#previewSource = undefined;
          this.#queuePreview();
        },
      )
      .catch(() => {});
    let initialRead = true;
    await this.#queries
      .watch(
        "receipt",
        {
          key: `department-receipt-editor:${department.id}:${opening}`,
          dependencies: QUERY_DEPENDENCIES.getDepartmentReceipt.map((type) => ({ type })),
          read: () => {
            const client = initialRead ? this.api : (this.api.background ?? this.api);
            initialRead = false;
            return client.getDepartmentReceipt(department.id);
          },
        },
        (model) => {
          if (opening !== this.#opening) return;
          this.#saved = structuredClone({ receipt: model.receipt, policy: model.policy });
          const first = this.model === undefined;
          if (!first && !this.busy && this.#scope?.isDirty()) this.#adoptUntouched(model);
          this.model = model;
          this.requiresDescription = model.operationDescriptionRequired;
          if (first || (!this.busy && !this.#scope?.isDirty())) {
            const previous = this.#baseline;
            const registered = this.#scope !== undefined;
            this.draft = draftOf(model);
            this.#baseline = this.#body();
            this.#registerDraft();
            if (
              registered &&
              (!previous ||
                !sameValue(comparableReceipt(previous), comparableReceipt(this.#baseline)))
            )
              this.#scope!.commit(this.#baseline);
          }
          if (!this.#explicitPreviewLanguage || !model.languages.includes(this.previewLanguage)) {
            this.previewLanguage = model.receiptLanguage;
            this.#explicitPreviewLanguage = false;
          }
          this.#queuePreview();
        },
      )
      .catch(() => {});
  }
  #adoptUntouched(model: DepartmentReceiptModel): void {
    const current = comparableReceipt(this.#body());
    const baseline = comparableReceipt(this.#baseline!);
    const next = comparableReceipt(draftOf(model));
    const draft = structuredClone(this.draft);
    const saved = structuredClone(this.#baseline!);
    for (const field of [
      "logo",
      "phone",
      "email",
      "operationDescription",
      "printAddress",
    ] as const) {
      if (!sameValue(current.receipt[field], baseline.receipt[field])) continue;
      Object.assign(draft.receipt, { [field]: model.receipt[field] });
      Object.assign(saved.receipt, { [field]: model.receipt[field] });
      if (model.receipt[field] === undefined) {
        delete draft.receipt[field];
        delete saved.receipt[field];
      }
    }
    for (const field of ["headerSubtitle", "footerMessage"] as const) {
      const values = { ...draft.receipt[field] };
      const clean = { ...saved.receipt[field] };
      const languages = new Set([
        ...Object.keys(current.receipt[field] ?? {}),
        ...Object.keys(baseline.receipt[field] ?? {}),
        ...Object.keys(next.receipt[field] ?? {}),
      ]);
      for (const language of languages) {
        if (!sameValue(current.receipt[field]?.[language], baseline.receipt[field]?.[language]))
          continue;
        const value = next.receipt[field]?.[language];
        if (value === undefined) {
          delete values[language];
          delete clean[language];
        } else values[language] = clean[language] = value;
      }
      if (Object.keys(values).length) draft.receipt[field] = values;
      else delete draft.receipt[field];
      if (Object.keys(clean).length) saved.receipt[field] = clean;
      else delete saved.receipt[field];
    }
    for (const field of ["printTradingName"] as const) {
      if (!sameValue(current.policy[field], baseline.policy[field])) continue;
      Object.assign(draft.policy, { [field]: model.policy[field] });
      Object.assign(saved.policy, { [field]: model.policy[field] });
    }
    if (current.receiptPrinterId === baseline.receiptPrinterId)
      draft.receiptPrinterId = saved.receiptPrinterId = next.receiptPrinterId;
    this.draft = draft;
    if (!sameValue(comparableReceipt(saved), baseline)) {
      this.#baseline = saved;
      this.#scope!.commit(saved);
    }
  }
  #body(): Draft {
    const body = structuredClone(this.draft);
    for (const field of ["phone", "email"] as const) {
      const value = body.receipt[field]?.trim() ?? "";
      if (value) body.receipt[field] = value;
      else delete body.receipt[field];
    }
    for (const field of ["headerSubtitle", "footerMessage"] as const) {
      if (!body.receipt[field]) continue;
      const map = { ...body.receipt[field] };
      for (const language of this.model?.languages ?? []) {
        if (map[language] === undefined) continue;
        const value = map[language].trim();
        if (value || this.model?.receipt[field]?.[language] !== undefined) map[language] = value;
        else delete map[language];
      }
      if (Object.keys(map).length) body.receipt[field] = map;
      else delete body.receipt[field];
    }
    return body;
  }
  #edit(
    field: "phone" | "email" | "logo" | "headerSubtitle" | "footerMessage",
    value: string | null,
    language?: string,
  ): void {
    if (this.busy) return;
    const receipt = structuredClone(this.draft.receipt);
    if (field === "headerSubtitle" || field === "footerMessage") {
      const map = { ...receipt[field], [language!]: value ?? "" };
      if (!value && this.model?.receipt[field]?.[language!] === undefined) delete map[language!];
      if (Object.keys(map).length) receipt[field] = map;
      else delete receipt[field];
    } else if (value) receipt[field] = value;
    else delete receipt[field];
    this.draft = { ...this.draft, receipt };
    const key = language ? `${field}-${language}` : field;
    const errors = { ...this.errors };
    delete errors[key];
    this.errors = errors;
    this.#scope?.changed();
    this.#queuePreview();
  }
  #policy(field: "printTradingName", checked: boolean): void {
    if (this.busy) return;
    this.draft = {
      ...this.draft,
      policy: {
        ...this.draft.policy,
        [field]: checked,
      },
    };
    const errors = { ...this.errors };
    delete errors[field];
    this.errors = errors;
    this.#scope?.changed();
    if (saveActionState(this.#scope).unchanged) this.actionError = "";
    this.#queuePreview();
  }
  #pickPrinter(receiptPrinterId: string | null): void {
    if (this.busy) return;
    this.draft = { ...this.draft, receiptPrinterId };
    const errors = { ...this.errors };
    delete errors.receiptPrinterId;
    this.errors = errors;
    this.#scope?.changed();
  }
  #problems(): Record<string, string> {
    const problems: Record<string, string> = {};
    const receipt = this.#body().receipt;
    for (const field of ["phone", "email"] as const) {
      const value = receipt[field] ?? "";
      if (field === "phone" && value === (this.#baseline?.receipt.phone?.trim() ?? "")) continue;
      const max = field === "phone" ? MAX_RECEIPT_PHONE_LENGTH : MAX_RECEIPT_EMAIL_LENGTH;
      if (value.length > max)
        problems[field] = t("receipts.trim_too_long").replace("{max}", String(max));
      else if (
        value &&
        !(field === "phone"
          ? isValidVenueTelephone(value, this.venueCountry)
          : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
      )
        problems[field] = t(
          field === "phone" ? "receipts.invalid_phone" : "receipts.invalid_email",
        );
    }
    return problems;
  }
  #previewBody() {
    const { receiptPrinterId, ...body } = this.#body();
    void receiptPrinterId;
    const problems = this.#problems();
    for (const field of ["phone", "email"] as const) {
      if (problems[field]) delete body.receipt[field];
    }
    return {
      ...body,
      departmentId: this.department!.id,
      language: this.previewLanguage,
      ...(this.previewWidth ? { paperWidth: this.previewWidth } : {}),
    };
  }
  #queuePreview(immediate = false): void {
    if (!this.department || !this.model) return;
    const source = { body: this.#previewBody(), venueAddress: this.model.venueAddress };
    if (sameValue(source, this.#previewSource)) return;
    this.#previewSource = source;
    clearTimeout(this.#previewTimer);
    this.#previewDue = false;
    const generation = ++this.#previewGeneration;
    if (immediate) {
      this.#previewDue = true;
      void this.#drawPreview(generation);
      return;
    }
    this.#previewTimer = setTimeout(() => {
      this.#previewDue = true;
      void this.#drawPreview(generation);
    }, PREVIEW_DELAY_MS);
  }
  async #drawPreview(generation: number): Promise<void> {
    if (
      !this.department ||
      !this.model ||
      generation !== this.#previewGeneration ||
      this.#previewFlight
    )
      return;
    this.#previewDue = false;
    const flight = {};
    this.#previewFlight = flight;
    try {
      const answer = await this.api.previewReceiptDraft(this.#previewBody(), { passive: true });
      if (generation !== this.#previewGeneration) return;
      this.preview = answer;
      this.#knownWidths = answer.paperWidths;
      this.previewError = null;
    } catch (error) {
      if (generation === this.#previewGeneration) this.previewError = { error };
    } finally {
      if (this.#previewFlight === flight) {
        this.#previewFlight = undefined;
        if (this.#previewDue) void this.#drawPreview(this.#previewGeneration);
      }
    }
  }
  async #save(): Promise<void> {
    if (this.busy || !this.department || !this.#scope || saveActionState(this.#scope).unchanged)
      return;
    this.#feedback.press();
    this.errors = {};
    this.actionError = "";
    if (Object.keys(this.#problems()).length) {
      await this.#feedback.focus(this.shadowRoot!);
      return;
    }
    const submitted = this.#body();
    const { receiptPrinterId, ...written } = submitted;
    const opening = this.#opening;
    const scope = this.#scope;
    const id = this.department.id;
    this.busy = true;
    try {
      await this.api.putDepartmentReceipt(id, {
        ...written,
        ...(receiptPrinterId !== this.#baseline?.receiptPrinterId && { receiptPrinterId }),
      });
    } catch (error) {
      if (opening !== this.#opening) return;
      this.busy = false;
      const { key, sentence } = refusal(error, "venue_settings.fix_on_details");
      if (
        Array.from(this.shadowRoot!.querySelectorAll("[name]")).some(
          (element) => element.getAttribute("name") === key,
        )
      )
        this.errors = { [key]: sentence };
      else this.actionError = sentence;
      await this.updateComplete;
      if (this.actionError) this.#notify("department-receipt-refused");
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    if (opening !== this.#opening || scope !== this.#scope) return;
    scope.commit(submitted);
    this.#baseline = submitted;
    this.#saved = written;
    this.draft = structuredClone(submitted);
    this.#feedback.reset();
    this.busy = false;
    this.#queuePreview();
    this.#notify("department-receipt-saved", id);
  }
  #text(field: "headerSubtitle" | "footerMessage", language: string) {
    const name = `${field}-${language}`;
    const label = t(field === "headerSubtitle" ? "receipts.subtitle" : "receipt.footer_message");
    const value = this.draft.receipt[field]?.[language] ?? "";
    const change = (event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      this.#edit(field, event.detail.value, language);
    };
    return field === "headerSubtitle"
      ? html`<wt-input
          name=${name}
          label=${label}
          .value=${value}
          hint=${t("receipts.header_subtitle_hint")}
          error=${this.errors[name] ?? ""}
          ?disabled=${this.busy}
          @wt-change=${change}
        ></wt-input>`
      : html`<wt-textarea
          name=${name}
          label=${label}
          .value=${value}
          hint=${t("receipts.footer_message_hint")}
          error=${this.errors[name] ?? ""}
          ?disabled=${this.busy}
          @wt-change=${change}
        ></wt-textarea>`;
  }
  renderFooter(slot?: "footer"): unknown {
    if (!this.department) return nothing;
    const action = saveActionState(this.#scope);
    const problems = this.#feedback.attempted ? this.#problems() : {};
    const count = Object.keys({ ...problems, ...this.errors }).length;
    return html` <wt-form-actions
      slot=${slot ?? nothing}
      .showError=${slot !== "footer"}
      .error=${bottomMessage(slot === "footer" ? "" : invalidFieldsMessage(count), this.actionError)}
    >
      <wt-button
        slot="cancel"
        variant="secondary"
        data-test="cancel-receipt"
        ?disabled=${this.busy}
        @click=${() => this.#notify("department-receipt-cancel")}
        >${t("action.cancel")}</wt-button
      >
      <wt-button
        ${ref(this.saveRef)}
        data-test="save-receipt"
        variant=${action.variant}
        ?loading=${this.busy}
        ?disabled=${action.unchanged || this.busy || Object.keys(problems).length > 0}
        @click=${() => void this.#save()}
        >${t("action.save")}</wt-button
      >
    </wt-form-actions>`;
  }
  readonly #firstRead = new FirstListRead(
    this,
    () => !!this.department && !this.model && !this.readError,
  );
  override render() {
    this.#marked = false;
    if (!this.department) return nothing;
    const problems = this.#feedback.attempted ? this.#problems() : {};
    const errors = { ...problems, ...this.errors };
    const hasErrors = Object.keys(errors).length > 0;
    this.#marked = hasErrors;
    const warnings = this.model
      ? untranslatedLanguages(
          [this.draft.receipt.headerSubtitle, this.draft.receipt.footerMessage],
          this.model.languages,
        )
      : [];
    const marks = this.preview
      ? Object.entries(this.preview.marks).flatMap(([name, range]) =>
          range
            ? [
                {
                  name,
                  range,
                  active:
                    name ===
                    (this.focusedField === "printAddress"
                      ? "address"
                      : this.focusedField.split("-")[0]),
                },
              ]
            : [],
        )
      : [];
    return html` ${
      this.readError ? dashboardReadNotice(this.readError.error, () => this.#load()) : nothing
    }
    ${
      this.model && this.department
        ? html`<div class="layout">
            <div
              class="fields"
              @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.saveButton)}
              @focusin=${(event: FocusEvent) => {
                const focused = event.composedPath()[0];
                // The preview's mark answers the control's focus ring, so it shows only with it.
                this.focusedField = !(
                  focused instanceof Element && focused.matches(":focus-visible")
                )
                  ? ""
                  : ((
                      event
                        .composedPath()
                        .find(
                          (node) => node instanceof HTMLElement && node.hasAttribute("name"),
                        ) as HTMLElement | undefined
                    )?.getAttribute("name") ?? "");
              }}
              @focusout=${() => {
                this.focusedField = "";
              }}
            >
              ${departmentReceiptPrinter({
                printers: this.model.receiptPrinter,
                value: this.draft.receiptPrinterId,
                disabled: this.busy,
                error: errors.receiptPrinterId ?? "",
                change: (id) => this.#pickPrinter(id),
              })}
              <div>
                <wt-switch
                  name="printTradingName"
                  label=${t("receipts.print_trading_name")}
                  .description=${errors.printTradingName ?? ""}
                  .checked=${this.draft.policy.printTradingName}
                  ?disabled=${this.busy}
                  @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                    event.stopPropagation();
                    this.#policy("printTradingName", event.detail.checked);
                  }}
                ></wt-switch
                >${errors.printTradingName ? html`<p class="error" data-field-error="printTradingName">${errors.printTradingName}</p>` : nothing}
              </div>
              <div>
                <wt-switch
                  name="printAddress"
                  label=${t("receipts.print_address")}
                  .description=${errors.printAddress ?? ""}
                  .checked=${this.draft.receipt.printAddress === true}
                  ?disabled=${this.busy}
                  @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                    event.stopPropagation();
                    if (this.busy) return;
                    this.draft = {
                      ...this.draft,
                      receipt: { ...this.draft.receipt, printAddress: event.detail.checked },
                    };
                    const remaining = { ...this.errors };
                    delete remaining.printAddress;
                    this.errors = remaining;
                    this.#scope?.changed();
                    this.#queuePreview();
                  }}
                ></wt-switch
                >${errors.printAddress ? html`<p class="error" data-field-error="printAddress">${errors.printAddress}</p>` : nothing}
              </div>
              ${this.model.venueAddress.length ? nothing : html`<p class="note" data-test="venue-address">${t("receipts.no_address")}</p>`}
              <dashboard-image-upload
                name="logo"
                logo
                .api=${this.api}
                .image=${this.draft.receipt.logo ?? null}
                .draftParent=${this.#scope?.id}
                .disabled=${this.busy}
                .invalid=${!!errors.logo}
                @image-changed=${(event: CustomEvent<{ image: string | null }>) => {
                  event.stopPropagation();
                  this.#edit("logo", event.detail.image);
                }}
              ></dashboard-image-upload>
              ${errors.logo ? html`<p class="error">${errors.logo}</p>` : nothing}
              ${this.preview?.venueLogo && !this.draft.receipt.logo ? html`<p class="note" data-test="venue-logo">${t("receipts.venue_logo")}</p>` : nothing}
              ${(["phone", "email"] as const).map(
                (field) =>
                  html`<wt-input
                    name=${field}
                    type=${field === "phone" ? "tel" : "email"}
                    label=${t(field === "phone" ? "receipts.phone" : "receipts.email")}
                    .value=${this.draft.receipt[field] ?? ""}
                    hint=${t(field === "phone" ? "receipts.phone_hint" : "receipts.email_hint")}
                    error=${errors[field] ?? ""}
                    ?disabled=${this.busy}
                    @wt-change=${(event: CustomEvent<{ value: string }>) => {
                      event.stopPropagation();
                      this.#edit(field, event.detail.value);
                    }}
                  ></wt-input>`,
              )}
              ${warnings.length ? html`<p class="note" data-test="translation-warning" role="note">${t("receipts.translation_warning")}</p>` : nothing}
              ${this.model.languages.map(
                (language) =>
                  html`<div class="language-heading">
                      <h3 lang=${language}>${receiptLanguageName(language)}</h3>
                      ${warnings.includes(language) ? html`<span aria-label=${t("receipts.translation_warning")}>⚠</span>` : nothing}
                    </div>
                    ${this.#text("headerSubtitle", language)}${this.#text("footerMessage", language)}`,
              )}
            </div>
            <section class="preview" aria-label=${t("receipts.preview")}>
              <h3>${t("receipts.preview")}</h3>
              <wt-combobox
                name="previewLanguage"
                label=${t("receipts.preview_language")}
                .options=${this.model.languages.map((language) => ({ value: language, label: receiptLanguageName(language) }))}
                .value=${this.previewLanguage}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  this.#explicitPreviewLanguage = true;
                  this.previewLanguage = event.detail.value;
                  this.#queuePreview(true);
                }}
              ></wt-combobox>
              ${
                this.preview && this.preview.paperWidths.length > 1
                  ? html`<wt-combobox
                      name="previewWidth"
                      label=${t("printers.paper_width")}
                      .options=${this.preview.paperWidths.map((width) => ({ value: width, label: t(width === "58mm" ? "printers.paper_width_58" : "printers.paper_width_80") }))}
                      .value=${this.previewWidth ?? this.preview.paperWidth}
                      @wt-change=${(event: CustomEvent<{ value: string }>) => {
                        event.stopPropagation();
                        this.previewWidth = event.detail.value as PrintPaperWidth;
                        this.#queuePreview(true);
                      }}
                    ></wt-combobox>`
                  : nothing
              }
              ${keptRead(
                this.previewError
                  ? dashboardReadNotice(
                      this.previewError.error,
                      () => this.#drawPreview(this.#previewGeneration),
                      t("home.preview_error"),
                      false,
                      !this.preview,
                    )
                  : nothing,
                this.preview ? this.#paper.render(this.preview.preview, marks) : nothing,
              )}
              ${paperStrut(columnsFor("80mm"))}
            </section>
          </div>`
        : this.readError
          ? nothing
          : this.#firstRead.render()
    }
    ${this.externalActions ? nothing : this.renderFooter()}`;
  }
}
/** `description` words a description refusal; the Receipts tab's own save points to Details. */
function refusal(
  error: unknown,
  description:
    "venue_settings.invalid" | "venue_settings.fix_on_details" = "venue_settings.invalid",
): { key: string; sentence: string } {
  const params = (error as { params?: Record<string, unknown> } | null)?.params;
  const field =
    codeOf(error) === "image.invalid_file"
      ? "logo"
      : typeof params?.field === "string"
        ? params.field
        : "";
  const key = typeof params?.language === "string" ? `${field}-${params.language}` : field;
  const sentence =
    typeof params?.maxLength === "number"
      ? t("receipts.trim_too_long").replace("{max}", String(params.maxLength))
      : params?.reason === "invalid_phone"
        ? t("receipts.invalid_phone")
        : params?.reason === "invalid_email"
          ? t("receipts.invalid_email")
          : params?.reason === "image_not_found"
            ? t("receipts.logo_not_found")
            : params?.reason === "invalid_logo"
              ? t("receipts.invalid_logo")
              : field === "operationDescription"
                ? t(description)
                : field === "receiptPrinterId"
                  ? t("printers.venue_switched_off")
                  : codeMessage(codeOf(error));
  return { key, sentence };
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-department-receipt-editor": DepartmentReceiptEditor;
  }
}
