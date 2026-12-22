import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, draftScopeFor, saveActionState, type DraftScope } from "@waitron/ui";
import type { ComboboxOption } from "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import { createLabelComparator } from "@waitron/shared";
import type { DashboardApi } from "../api/client.js";
import type { PagePrinterRow, Printer, VenuePrinters } from "../api/printing-api.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import { pagePrinterChoices, printerChoiceDetail, type ChoicePrinter } from "../i18n/domain.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { settingsCard, settingsCardStyles } from "../widgets/settings-card.js";

type Choice = ChoicePrinter & { id: string; name: string };
type Draft = Omit<VenuePrinters, "revision">;
type Field = keyof Draft;

const same = (a: Draft, b: Draft) =>
  a.receiptPrinterId === b.receiptPrinterId && a.invoicePrinterId === b.invoicePrinterId;

/**
 * The venue's receipt printer and invoice printer, chosen on the Printers tab by a person holding
 * `hardware.manage`. `saved` is the screen's live read; a draft left unchanged follows it.
 */
@customElement("dashboard-venue-printers")
export class VenuePrintersBox extends LitElement {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    dashboardReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      .settings-card {
        margin-block-end: var(--wt-space-4);
      }
      .body {
        display: grid;
        gap: var(--wt-space-3);
      }
      .pickers {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--wt-space-3) var(--wt-space-4);
      }
      @media (max-width: 48rem) {
        .pickers {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) saved?: VenuePrinters;
  @property({ attribute: false }) printers: readonly Printer[] = [];
  @property({ attribute: false }) pagePrinters: readonly PagePrinterRow[] = [];
  @state() private draft?: Draft;
  @state() private refreshFailure?: { error: unknown };
  @state() private error?: string;
  /** The picker a refused save named: the box offers only printers whose kind fits, so the
   * server's `management.request_invalid` about one means its printer was switched off. */
  @state() private refused?: Field;
  @state() private saving = false;
  #revision = 0;
  #base?: Draft;
  #latest?: VenuePrinters;
  #scope?: DraftScope<Draft>;
  #generation = 0;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override disconnectedCallback(): void {
    ++this.#generation;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.refreshFailure = undefined;
    this.draft = undefined;
    this.saving = false;
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    const saved = this.saved;
    if (!changed.has("saved") || saved === undefined) return;
    const latest = this.#take(saved);
    if (this.#scope === undefined) {
      this.#reset(latest);
      this.#scope = draftScopeFor(this, {
        id: this,
        current: () => this.draft!,
        snapshot: (value) => value,
        equal: same,
        restore: (value) => {
          this.draft = value;
          this.error = undefined;
        },
      }).scope;
    } else if (latest === saved && !this.saving && saveActionState(this.#scope).unchanged) {
      this.#reset(latest);
    }
  }

  /** The newest settings seen, by revision, from the live read, a save's answer or a re-read. */
  #take(view: VenuePrinters): VenuePrinters {
    if (this.#latest === undefined || view.revision >= this.#latest.revision) this.#latest = view;
    return this.#latest;
  }

  #reset(view: VenuePrinters): Draft {
    const doc = {
      receiptPrinterId: view.receiptPrinterId,
      invoicePrinterId: view.invoicePrinterId,
    };
    this.#revision = view.revision;
    this.#base = doc;
    this.draft = doc;
    this.#scope?.commit(doc);
    return doc;
  }

  #edit(change: Partial<Draft>): void {
    if (!this.draft || this.saving) return;
    this.draft = { ...this.draft, ...change };
    this.#scope?.changed();
    this.error = undefined;
    if (this.refused !== undefined && this.refused in change) this.refused = undefined;
  }

  async #save(): Promise<void> {
    const draft = this.draft;
    if (!draft || this.saving || saveActionState(this.#scope).unchanged) return;
    const generation = this.#generation;
    this.saving = true;
    this.error = undefined;
    this.refused = undefined;
    this.refreshFailure = undefined;
    try {
      const saved = await this.api.saveVenuePrinters({ ...draft, revision: this.#revision });
      if (generation !== this.#generation) return;
      this.#reset(this.#take(saved));
    } catch (error) {
      if (generation !== this.#generation) return;
      const code = codeOf(error);
      const field = fieldOf(error);
      if (
        code === "management.request_invalid" &&
        (field === "receiptPrinterId" || field === "invoicePrinterId")
      ) {
        this.refused = field;
        return;
      }
      this.error = code;
      if (this.error === "settings.out_of_date") await this.#reread(draft, generation);
    } finally {
      if (generation === this.#generation) this.saving = false;
    }
  }

  /** Takes the newer settings as the base, keeping the choices `draft` changed from the old. */
  async #reread(draft: Draft, generation: number): Promise<void> {
    const before = this.#base!;
    try {
      const fresh = await this.api.getVenuePrinters();
      if (generation !== this.#generation) return;
      this.refreshFailure = undefined;
      const doc = this.#reset(this.#take(fresh));
      this.draft = {
        receiptPrinterId:
          draft.receiptPrinterId === before.receiptPrinterId
            ? doc.receiptPrinterId
            : draft.receiptPrinterId,
        invoicePrinterId:
          draft.invoicePrinterId === before.invoicePrinterId
            ? doc.invoicePrinterId
            : draft.invoicePrinterId,
      };
      this.#scope!.changed();
    } catch (error) {
      if (generation === this.#generation) this.refreshFailure = { error };
    }
  }

  async #retry(): Promise<void> {
    if (!this.draft || this.saving) return;
    const generation = this.#generation;
    this.saving = true;
    try {
      await this.#reread(this.draft, generation);
    } finally {
      if (generation === this.#generation) this.saving = false;
    }
  }

  /** None, then the switched-on printers, keeping the saved and the picked one when switched off. */
  #options(pool: readonly Choice[], kept: readonly (string | null)[]): ComboboxOption[] {
    const compare = createLabelComparator(currentLocale());
    const shown = pool
      .filter(({ id, active }) => active || kept.includes(id))
      .sort((a, b) => compare(a.name, b.name));
    return [
      { value: "", label: t("equipment.none_printer") },
      ...shown.map((p) => ({ value: p.id, label: p.name, trailing: printerChoiceDetail(p) })),
    ];
  }

  #picker(which: "receipt" | "invoice", pool: readonly Choice[]) {
    const field = which === "receipt" ? "receiptPrinterId" : "invoicePrinterId";
    return html`<wt-combobox
      data-test=${`venue-${which}-printer`}
      name=${`venue-${which}-printer`}
      label=${t(which === "receipt" ? "printers.venue_receipt" : "printers.venue_invoice")}
      label-above
      preserve-order
      show-empty-option
      search="auto"
      searchPlaceholder=${t("categories.combobox_search")}
      noResultsLabel=${t("categories.combobox_no_results")}
      .options=${this.#options(pool, [this.saved?.[field] ?? null, this.draft?.[field] ?? null])}
      .value=${this.draft?.[field] ?? ""}
      .error=${this.refused === field ? t("printers.venue_switched_off") : ""}
      ?disabled=${this.saving}
      @wt-change=${(event: CustomEvent<{ value: string }>) =>
        this.#edit({ [field]: event.detail.value === "" ? null : event.detail.value })}
    ></wt-combobox>`;
  }

  override render() {
    if (!this.draft) return nothing;
    const receipts: Choice[] = [...this.printers];
    const invoices: Choice[] = [...receipts, ...pagePrinterChoices(this.pagePrinters)];
    const save = saveActionState(this.#scope);
    const message =
      this.error === "settings.out_of_date"
        ? t("printers.venue_stale")
        : this.error
          ? codeMessage(this.error)
          : "";
    return settingsCard({
      id: "venue-printers-heading",
      heading: t("printers.venue_heading"),
      action: nothing,
      editing: !save.unchanged,
      dataTest: "venue-printers",
      body: html`<div class="body">
        <div class="pickers">
          ${this.#picker("receipt", receipts)} ${this.#picker("invoice", invoices)}
        </div>
        ${
          this.refreshFailure
            ? dashboardReadNotice(
                this.refreshFailure.error,
                () => this.#retry(),
                t("equipment.printers_load_failed"),
                this.saving,
              )
            : nothing
        }
        <wt-form-actions .error=${message}>
          <wt-button
            data-test="venue-printers-save"
            variant=${save.variant}
            .disabled=${save.unchanged || this.saving}
            @click=${() => void this.#save()}
            >${t("action.save")}</wt-button
          >
        </wt-form-actions>
      </div>`,
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-printers": VenuePrintersBox;
  }
}
