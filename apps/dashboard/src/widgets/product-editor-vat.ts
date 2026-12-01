import { css, html, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import {
  addDay,
  type InheritedValues,
  type ProductTakeawayVatRates,
  type TakeawayVatChange,
} from "@waitron/shared";
import { formatCalendarDay } from "@waitron/dashboard-kit";
import type { SummaryField } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import type { DashboardApi } from "../api/client.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { GuideLink } from "../help-guide.js";
import { vatRateNumber, vatRateText } from "../i18n/domain.js";
import { inheritedOption } from "./product-editor-model.js";
import { saveFile } from "../save-file.js";
import type { TakeawayVatChangeDialog, TakeawayVatSave } from "./takeaway-vat-change-dialog.js";
import "./takeaway-vat-change-dialog.js";

/** What the product editor hands its VAT fields. */
export interface VatFieldContext {
  /** The parent's values, on a variant's own page; null on a product of its own. */
  inherited: InheritedValues | null;
  takeawayVat: boolean;
  vatRates: readonly string[];
  dineInVatRate: string;
  disabled: boolean;
  takeawayVatRate: string | null;
  error: string;
  help(part: string, key: StringKey, guide?: GuideLink): TemplateResult;
  change(rate: string | null): void;
  schedule: TakeawayVatSchedule;
  /** The menu-settings answer's `takeawayVatToday`; null while the venue's day is unknown. */
  today: string | null;
  productName: string;
}

/** On a variant the empty choice is its product's rate (`readTakeawayVatSchedules`,
 * packages/menu/src/takeaway-vat-rates.ts). */
export function renderTakeawayTax(field: VatFieldContext) {
  const parent = field.inherited;
  const rates = field.vatRates.map((rate) => ({ value: rate, label: vatRateText(rate) }));
  return html`<wt-combobox
    name="takeaway-tax"
    label=${t("editor.takeaway_vat")}
    ?required=${!parent}
    search="auto"
    searchPlaceholder=${t("categories.combobox_search")}
    noResultsLabel=${t("categories.combobox_no_results")}
    placeholder=${parent ? "" : t("editor.choose")}
    inherited-suffix=${t("inherit.suffix")}
    .options=${parent ? [inheritedOption(vatRateText(parent.takeawayVatRate)), ...rates] : rates}
    ?disabled=${field.disabled}
    .value=${field.takeawayVatRate ?? ""}
    error=${field.error}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      const value = event.detail.value;
      field.change(parent && value === "" ? null : value);
    }}
  ></wt-combobox>`;
}

export function renderTax(field: VatFieldContext) {
  return html`${
    field.dineInVatRate
      ? html`<p class="dine-in-vat">
          <span data-test="dine-in-vat"
            >${fill("editor.dine_in_vat", { rate: vatRateNumber(field.dineInVatRate) })}</span
          >${field.help(
            t("product.vat"),
            field.takeawayVat ? "help.products.dine_in_vat_takeaway" : "help.products.dine_in_vat",
            "products.vat",
          )}
        </p>`
      : nothing
  }${
    field.takeawayVat ? html`${renderTakeawayTax(field)}${field.schedule.render(field)}` : nothing
  }`;
}

interface ScheduleHost extends ReactiveControllerHost {
  readonly api?: DashboardApi;
  /** Whether the person holds `report.export`, which offers the recorded correction's report. */
  readonly canExport: boolean;
}

interface Recorded extends TakeawayVatChange {
  recordingId: string;
}

type ScheduleView = Pick<VatFieldContext, "disabled" | "vatRates" | "today" | "productName">;

const changeWords = (change: TakeawayVatChange) =>
  fill("editor.takeaway_vat_change", {
    rate: vatRateText(change.rate),
    day: formatCalendarDay(change.from, currentLocale()),
  });

/** Details' closed line: today's rate, then the next change. A variant with no rate of its own
 * folds its product's, as its open field offers it; an own rate no longer offered folds nothing,
 * since saving refuses it. */
export function takeawayVatSummary(
  field: Pick<VatFieldContext, "takeawayVat" | "inherited" | "takeawayVatRate" | "vatRates"> & {
    nextChange: TakeawayVatChange | undefined;
  },
): SummaryField[] {
  if (!field.takeawayVat) return [];
  const label = t("editor.takeaway_vat");
  const ownRate = field.takeawayVatRate;
  if (ownRate === null) {
    const parentRate = field.inherited?.takeawayVatRate;
    return parentRate ? [{ label, value: vatRateText(parentRate), placeholder: true }] : [];
  }
  if (!field.vatRates.includes(ownRate)) return [];
  const next = field.nextChange;
  const value = vatRateText(ownRate);
  return [{ label, value: next ? `${value} · ${changeWords(next)}` : value }];
}

/** Only the three rate fields, so a whole editor read handed in keeps nothing else. */
const ratesOf = (value: Partial<ProductTakeawayVatRates>): ProductTakeawayVatRates => ({
  takeawayVatRate: value.takeawayVatRate ?? null,
  takeawayVatRateWas: value.takeawayVatRateWas ?? null,
  takeawayVatChanges: value.takeawayVatChanges ?? [],
});

/** A product's takeaway VAT changes on later days, each saved at once and never part of the
 * editor's draft (plan D8). `applied` hands every answer back so the editor can move its field. */
export class TakeawayVatSchedule {
  #productId: string | null = null;
  #rates: ProductTakeawayVatRates | null = null;
  #generation = 0;
  #busy = false;
  #dialogOpen = false;
  #refusal: unknown = null;
  /** Worded at each render, so it follows a language change. */
  #message: (() => string) | null = null;
  /** The correction last recorded here, kept until the editor takes another read. */
  #recorded: Recorded | null = null;
  #downloading = false;
  #downloadRefusal: unknown = null;

  get dialogOpen(): boolean {
    return this.#dialogOpen;
  }

  get nextChange(): TakeawayVatChange | undefined {
    return this.#rates?.takeawayVatChanges[0];
  }

  constructor(
    private readonly host: ScheduleHost,
    private readonly applied: (rates: ProductTakeawayVatRates) => void,
  ) {}

  /** Takes the editor's read; a new product has nothing to schedule yet. */
  reset(value: (Partial<ProductTakeawayVatRates> & { id?: string }) | null): void {
    this.#generation++;
    this.#productId = value?.id ?? null;
    this.#rates = value?.id === undefined ? null : ratesOf(value);
    this.#busy = false;
    this.#dialogOpen = false;
    this.#refusal = null;
    this.#message = null;
    this.#recorded = null;
    this.#downloading = false;
    this.#downloadRefusal = null;
  }

  /** A change from `today` or earlier has started, so it leaves the list and its rate is today's,
   * as in an answer. */
  setToday(today: string | null): void {
    const rates = this.#rates;
    if (rates === null || today === null) return;
    const started = rates.takeawayVatChanges.filter(({ from }) => from <= today).at(-1);
    if (!started) return;
    this.#take({
      takeawayVatRate: started.rate,
      takeawayVatRateWas: started.rate,
      takeawayVatChanges: rates.takeawayVatChanges.filter(({ from }) => from > today),
    });
  }

  #take(rates: ProductTakeawayVatRates): void {
    this.#rates = ratesOf(rates);
    this.applied(this.#rates);
  }

  /** Words under the list; a gone refusal means the list is stale, so it is read again. */
  async #refusedUnderList(error: unknown, current: () => boolean): Promise<void> {
    const refused = () => codeMessage(codeOf(error), currentLocale(), paramsOf(error));
    this.#message = refused;
    if (codeOf(error) !== "product.takeaway_vat_change_gone") return;
    this.host.requestUpdate();
    let after: StringKey;
    try {
      const read = await this.host.api!.getProductEditor(this.#productId!);
      if (current()) this.#take(read);
      after = "editor.takeaway_vat_changes_shown_again";
    } catch {
      after = "editor.takeaway_vat_changes_stale";
    }
    if (current()) this.#message = () => `${refused()} ${t(after)}`;
  }

  async #run(
    failed: (error: unknown, current: () => boolean) => Promise<void>,
    write: (api: DashboardApi, productId: string) => Promise<ProductTakeawayVatRates>,
  ): Promise<boolean> {
    const api = this.host.api;
    if (this.#busy || !api || this.#productId === null) return false;
    const generation = this.#generation;
    const current = () => generation === this.#generation;
    this.#busy = true;
    this.#refusal = null;
    this.#message = null;
    this.host.requestUpdate();
    let ok = false;
    try {
      const rates = await write(api, this.#productId);
      if (current()) {
        this.#take(rates);
        ok = true;
      }
    } catch (error) {
      if (current()) await failed(error, current);
    } finally {
      if (current()) {
        this.#busy = false;
        this.host.requestUpdate();
      }
    }
    return ok;
  }

  #remove(change: TakeawayVatChange): void {
    void this.#run(
      (error, current) => this.#refusedUnderList(error, current),
      (api, id) => api.removeTakeawayVatChange(id, change.from, change.rate),
    );
  }

  async #schedule(event: CustomEvent<TakeawayVatSave>): Promise<void> {
    event.stopPropagation();
    const sent = event.detail;
    const dialog = event.currentTarget as TakeawayVatChangeDialog;
    const seen = this.#rates?.takeawayVatChanges.find(({ from }) => from === sent.from);
    const generation = this.#generation;
    // Set at once, not at the editor's next render, so a second press in the dialog sends nothing.
    dialog.busy = true;
    const saved = await this.#run(
      async (error, current) => {
        if (codeOf(error) === "product.takeaway_vat_change_gone") {
          // The day's change is shown in the list, outside the dialog, before anyone chooses again.
          this.#dialogOpen = false;
          await this.#refusedUnderList(error, current);
        } else this.#refusal = error;
      },
      async (api, id) => {
        if (!sent.correction)
          return api.scheduleTakeawayVatRate(id, sent.rate, sent.from, seen?.rate ?? null);
        const { recordingId, ...rates } = await api.correctTakeawayVatRate(
          id,
          sent.rate,
          sent.from,
        );
        if (generation === this.#generation) {
          this.#recorded = { rate: sent.rate, from: sent.from, recordingId };
          this.#downloadRefusal = null;
        }
        return rates;
      },
    );
    dialog.busy = this.#busy;
    if (saved) dialog.closeSaved(sent);
  }

  async #download(recorded: Recorded): Promise<void> {
    const api = this.host.api;
    if (this.#downloading || !api) return;
    const generation = this.#generation;
    this.#downloading = true;
    this.#downloadRefusal = null;
    this.host.requestUpdate();
    try {
      const file = await api.downloadWrongVatRates(recorded.recordingId);
      if (generation === this.#generation)
        saveFile(file.blob, file.fileName ?? `wrong-vat-rates-${recorded.from}.xlsx`);
    } catch (error) {
      if (generation === this.#generation) this.#downloadRefusal = error;
    } finally {
      if (generation === this.#generation) {
        this.#downloading = false;
        this.host.requestUpdate();
      }
    }
  }

  #renderRecorded() {
    const recorded = this.#recorded;
    if (!recorded) return nothing;
    const refusal = this.#downloadRefusal;
    return html`<div class="takeaway-vat-recorded" data-test="takeaway-vat-recorded">
      <p data-test="takeaway-vat-recorded-text">
        ${fill("editor.takeaway_vat_recorded", {
          rate: vatRateText(recorded.rate),
          day: formatCalendarDay(recorded.from, currentLocale()),
        })}
      </p>
      ${
        this.host.canExport
          ? html`<wt-button
              data-test="takeaway-vat-download-report"
              variant="secondary"
              size="sm"
              ?loading=${this.#downloading}
              @click=${() => void this.#download(recorded)}
              >${t("editor.takeaway_vat_download_report")}</wt-button
            >`
          : nothing
      }
      ${
        refusal === null
          ? nothing
          : html`<p class="error" role="alert" data-test="takeaway-vat-recorded-error">
              ${codeMessage(codeOf(refusal), currentLocale(), paramsOf(refusal))}
            </p>`
      }
    </div>`;
  }

  render(view: ScheduleView) {
    const rates = this.#rates;
    if (rates === null || rates.takeawayVatRate === null) return nothing;
    const disabled = view.disabled || this.#busy;
    return html`<div class="takeaway-vat-changes" data-test="takeaway-vat-changes">
      ${this.#renderRecorded()}
      ${
        rates.takeawayVatChanges.length
          ? html`<ul>
              ${rates.takeawayVatChanges.map((change) => {
                const words = changeWords(change);
                return html`<li data-test="takeaway-vat-change">
                  <span data-test="takeaway-vat-change-text">${words}</span>
                  <wt-button
                    data-test="takeaway-vat-remove"
                    variant="secondary"
                    size="sm"
                    aria-label=${fill("editor.takeaway_vat_change_remove", { change: words })}
                    ?disabled=${disabled}
                    @click=${() => this.#remove(change)}
                    >${t("editor.takeaway_vat_remove")}</wt-button
                  >
                </li>`;
              })}
            </ul>`
          : nothing
      }
      <wt-button
        data-test="takeaway-vat-change-from"
        variant="secondary"
        size="sm"
        ?disabled=${disabled}
        @click=${() => {
          this.#dialogOpen = true;
          this.#refusal = null;
          this.#message = null;
          this.host.requestUpdate();
        }}
        >${t("editor.takeaway_vat_change_from")}</wt-button
      >
      ${
        this.#message
          ? html`<p class="error" role="alert" data-test="takeaway-vat-changes-message">
              ${this.#message()}
            </p>`
          : nothing
      }
      <dashboard-takeaway-vat-change-dialog
        .open=${this.#dialogOpen}
        .busy=${this.#busy}
        .productName=${view.productName}
        .rates=${view.vatRates}
        .earliest=${view.today === null ? null : addDay(view.today, 1)}
        .today=${view.today}
        .until=${rates.takeawayVatChanges[0]?.from ?? null}
        .refusal=${this.#refusal}
        @takeaway-vat-save=${(event: CustomEvent<TakeawayVatSave>) => void this.#schedule(event)}
        @takeaway-vat-close=${(event: Event) => {
          event.stopPropagation();
          this.#dialogOpen = false;
          this.#refusal = null;
          this.host.requestUpdate();
        }}
      ></dashboard-takeaway-vat-change-dialog>
    </div>`;
  }
}

export const takeawayVatScheduleStyles = css`
  .takeaway-vat-changes {
    display: grid;
    justify-items: start;
    gap: var(--wt-space-2);
    margin-block-start: var(--wt-space-2);
  }
  .takeaway-vat-changes ul {
    display: grid;
    gap: var(--wt-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .takeaway-vat-changes li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-3);
  }
  .takeaway-vat-changes p {
    margin: 0;
  }
  .takeaway-vat-recorded {
    display: grid;
    justify-items: start;
    gap: var(--wt-space-2);
  }
`;
