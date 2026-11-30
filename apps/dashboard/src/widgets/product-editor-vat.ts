import { css, html, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import type { InheritedValues } from "@waitron/shared";
import { dateTimeFormat } from "@waitron/dashboard-kit";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import type { DashboardApi } from "../api/client.js";
import type { ProductTakeawayVatRates } from "../api/catalog-api.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { GuideLink } from "../help-guide.js";
import { vatRateNumber, vatRateText } from "../i18n/domain.js";
import { inheritedOption } from "./product-editor-model.js";
import type { TakeawayVatChange, TakeawayVatChangeDialog } from "./takeaway-vat-change-dialog.js";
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
  schedule?: { controller: TakeawayVatSchedule; view: ScheduleView };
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
    field.takeawayVat
      ? html`${renderTakeawayTax(field)}${field.schedule?.controller.render(field.schedule.view) ?? nothing}`
      : nothing
  }`;
}

interface ScheduleHost extends ReactiveControllerHost {
  readonly api?: DashboardApi;
}

/** What the editor hands the scheduled-changes area on each render. */
export interface ScheduleView {
  disabled: boolean;
  rates: readonly string[];
  /** The menu-settings answer's `takeawayVatToday`; null while the venue's day is unknown. */
  today: string | null;
  productName: string;
}

const dayAfter = (day: string) => {
  const next = new Date(`${day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
};

const shownDay = (day: string) =>
  dateTimeFormat(currentLocale(), { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );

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

  constructor(
    private readonly host: ScheduleHost,
    private readonly applied: (rates: ProductTakeawayVatRates) => void,
  ) {}

  /** Takes the editor's read; a new product has nothing to schedule yet. */
  reset(value: (Partial<ProductTakeawayVatRates> & { id?: string }) | null): void {
    this.#generation++;
    this.#productId = value?.id ?? null;
    this.#rates =
      value?.id === undefined
        ? null
        : {
            takeawayVatRate: value.takeawayVatRate ?? null,
            takeawayVatRateWas: value.takeawayVatRateWas ?? null,
            takeawayVatChanges: value.takeawayVatChanges ?? [],
          };
    this.#busy = false;
    this.#dialogOpen = false;
    this.#refusal = null;
    this.#message = null;
  }

  #take(rates: ProductTakeawayVatRates): void {
    this.#rates = {
      takeawayVatRate: rates.takeawayVatRate,
      takeawayVatRateWas: rates.takeawayVatRateWas,
      takeawayVatChanges: rates.takeawayVatChanges,
    };
    this.applied(this.#rates);
  }

  /** Words under the list; a gone refusal means the list is stale, so it is read again. */
  async #refusedUnderList(error: unknown, current: () => boolean): Promise<void> {
    this.#message = () => codeMessage(codeOf(error), currentLocale(), paramsOf(error));
    if (codeOf(error) !== "product.takeaway_vat_change_gone") return;
    try {
      const read = await this.host.api!.getProductEditor(this.#productId!);
      if (current()) this.#take(read);
    } catch {
      // The refusal's words already stand; a failed read leaves the list as it was shown.
    }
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

  #remove(change: { from: string; rate: string }): void {
    void this.#run(
      (error, current) => this.#refusedUnderList(error, current),
      (api, id) => api.removeTakeawayVatChange(id, change.from, change.rate),
    );
  }

  async #schedule(event: CustomEvent<TakeawayVatChange>): Promise<void> {
    event.stopPropagation();
    const sent = event.detail;
    const dialog = event.currentTarget as TakeawayVatChangeDialog;
    const seen = this.#rates?.takeawayVatChanges.find(({ from }) => from === sent.from);
    let written = false;
    // Set at once, not at the editor's next render, so a second press in the dialog sends nothing.
    dialog.busy = true;
    // The schedule route answers nothing, so the editor's read gives the rates it now holds.
    const read = await this.#run(
      async (error, current) => {
        if (written) {
          // A load failure, not a failed save: the change is stored and the dialog closes.
          this.#message = () => t("editor.takeaway_vat_changes_reload_failed");
        } else if (codeOf(error) === "product.takeaway_vat_change_gone") {
          // The day's change is shown in the list, outside the dialog, before anyone chooses again.
          this.#dialogOpen = false;
          await this.#refusedUnderList(error, current);
        } else this.#refusal = error;
      },
      async (api, id) => {
        await api.scheduleTakeawayVatRate([id], sent.rate, sent.from, seen?.rate ?? null);
        written = true;
        return api.getProductEditor(id);
      },
    );
    dialog.busy = this.#busy;
    if (read || written) dialog.closeSaved(sent);
  }

  render(view: ScheduleView) {
    const rates = this.#rates;
    if (rates === null || rates.takeawayVatRate === null) return nothing;
    const disabled = view.disabled || this.#busy;
    return html`<div class="takeaway-vat-changes" data-test="takeaway-vat-changes">
      ${
        rates.takeawayVatChanges.length
          ? html`<ul>
              ${rates.takeawayVatChanges.map((change) => {
                const words = fill("editor.takeaway_vat_change", {
                  rate: vatRateText(change.rate),
                  day: shownDay(change.from),
                });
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
        .rates=${view.rates}
        .earliest=${view.today === null ? null : dayAfter(view.today)}
        .refusal=${this.#refusal}
        @save=${(event: CustomEvent<TakeawayVatChange>) => void this.#schedule(event)}
        @close=${(event: Event) => {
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
`;
