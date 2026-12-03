import { html, nothing } from "lit";
import type { ReactiveControllerHost } from "lit";
import { formatCalendarDay } from "@waitron/dashboard-kit";
import type { TakeawayVatChange } from "@waitron/shared";
import type { DashboardApi, Product } from "../api/client.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { vatRateText } from "../i18n/domain.js";
import { conjunctionList } from "../i18n/list.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { saveFile } from "../save-file.js";
import type {
  ProductAvailabilityActions,
  ProductBatchNotice,
  SelectedProducts,
} from "./product-availability-actions.js";
import type { TakeawayVatChangeDialog, TakeawayVatSave } from "./takeaway-vat-change-dialog.js";
import "./takeaway-vat-change-dialog.js";

type TakeawayVatHost = HTMLElement &
  ReactiveControllerHost & {
    api: DashboardApi;
    products: Product[];
    /** Whether the person holds `report.export`, which offers a recorded correction's report. */
    canExport: boolean;
  };

interface Recorded {
  recordingId: string;
  downloading: boolean;
  refusal: unknown;
}

function sameProducts(a: readonly string[], b: readonly string[]): boolean {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((id) => set.has(id));
}

export interface TakeawayVatView {
  vatRates: readonly string[];
  today: string | null;
}

/** Change takeaway VAT on the selection bar: the products Mark available would change, from a day
 * the dialog chooses. The request names no `seen`, so a change already set on that day is replaced;
 * a variant with a rate of its own keeps it, and the dialog names those before Save. */
export class ProductTakeawayVatActions {
  #chosen: SelectedProducts | null = null;
  #busy = false;
  #refusal: unknown = null;
  #selectionChanged = false;
  #recorded: Recorded | null = null;

  constructor(
    private readonly host: TakeawayVatHost,
    private readonly availability: ProductAvailabilityActions,
    private readonly focusSelectionExit: () => void,
  ) {}

  open(): void {
    const chosen = this.availability.selected();
    if (!chosen || this.#chosen) return;
    this.availability.dismissBatchNotice(true);
    this.#chosen = chosen;
    this.#refusal = null;
    this.#selectionChanged = false;
    this.host.requestUpdate();
  }

  #note(ids: readonly string[]): string {
    const chosen = new Set(ids);
    const keeping = this.host.products
      .filter(({ id }) => chosen.has(id))
      .flatMap(({ variants }) => variants.filter(({ ownTakeawayVatRate }) => ownTakeawayVatRate))
      .map(({ name }) => name);
    const later = t("takeaway_vat_change.later_days_kept");
    if (!keeping.length) return later;
    const names = conjunctionList(keeping);
    return `${later} ${fill(
      keeping.length === 1 ? "takeaway_vat_change.keeps_own_one" : "takeaway_vat_change.keeps_own",
      { names },
    )}`;
  }

  #savedWords(count: number, { rate, from }: TakeawayVatChange): string {
    return fill(count === 1 ? "takeaway_vat_change.saved_one" : "takeaway_vat_change.saved", {
      count: String(count),
      rate: vatRateText(rate),
      day: formatCalendarDay(from, currentLocale()),
    });
  }

  #refusedWords(error: unknown, names: ReadonlyMap<string, string>): string {
    const productId = (error as { params?: { productId?: string } } | null)?.params?.productId;
    const name = productId === undefined ? undefined : names.get(productId);
    return codeOf(error) === "product.deleted" && name !== undefined
      ? fill("takeaway_vat_change.deleted", { name })
      : fill("takeaway_vat_change.refused", {
          reason: codeMessage(codeOf(error), currentLocale(), paramsOf(error)),
        });
  }

  #recordedWords({ rate, from }: TakeawayVatChange, recorded: Recorded): string {
    const words = fill("editor.takeaway_vat_recorded", {
      rate: vatRateText(rate),
      day: formatCalendarDay(from, currentLocale()),
    });
    const { refusal } = recorded;
    return refusal === null
      ? words
      : `${words} ${codeMessage(codeOf(refusal), currentLocale(), paramsOf(refusal))}`;
  }

  async #record(ids: string[], sent: TakeawayVatChange): Promise<ProductBatchNotice> {
    const { recordingId } = await this.host.api.correctTakeawayVatRates(ids, sent.rate, sent.from);
    const recorded: Recorded = { recordingId, downloading: false, refusal: null };
    this.#recorded = recorded;
    return {
      words: () => this.#recordedWords(sent, recorded),
      // A refused download turns the notice into an alert, keeping its words and button.
      get refused() {
        return recorded.refusal !== null;
      },
      recordingId,
    };
  }

  async #download(recorded: Recorded): Promise<void> {
    if (recorded.downloading) return;
    recorded.downloading = true;
    recorded.refusal = null;
    this.host.requestUpdate();
    try {
      const file = await this.host.api.downloadWrongVatRates(recorded.recordingId);
      saveFile(file.blob, file.fileName ?? "wrong-vat-rates.xlsx");
    } catch (error) {
      recorded.refusal = error;
    } finally {
      recorded.downloading = false;
      this.host.requestUpdate();
    }
  }

  /** The notice's Download the report button, for a recorded correction and `report.export`. */
  noticeAction(notice: ProductBatchNotice | null) {
    const recorded = this.#recorded;
    if (
      !this.host.canExport ||
      recorded === null ||
      notice === null ||
      !("recordingId" in notice) ||
      notice.recordingId !== recorded.recordingId
    )
      return nothing;
    return html`<wt-button
      slot="action"
      data-test="takeaway-vat-download-report"
      variant="secondary"
      size="sm"
      ?loading=${recorded.downloading}
      @click=${(event: Event) => {
        event.stopPropagation();
        void this.#download(recorded);
      }}
      >${t("editor.takeaway_vat_download_report")}</wt-button
    >`;
  }

  async #save(event: CustomEvent<TakeawayVatSave>): Promise<void> {
    event.stopPropagation();
    const opened = this.#chosen;
    if (!opened || this.#busy) return;
    const chosen = this.availability.selected();
    this.#refusal = null;
    this.#selectionChanged = false;
    if (!chosen) {
      this.#chosen = null;
      this.availability.notify(
        { words: () => t("takeaway_vat_change.selection_empty"), refused: true },
        opened.version,
      );
      return;
    }
    // A live update can move a product into or out of a selected category while the dialog is open.
    if (!sameProducts(chosen.ids, opened.ids)) {
      this.#chosen = chosen;
      this.#selectionChanged = true;
      this.host.requestUpdate();
      return;
    }
    const sent = event.detail;
    const dialog = event.currentTarget as TakeawayVatChangeDialog;
    const ids = new Set(chosen.ids);
    // Taken now: a refresh while the request runs can drop a deleted product before its refusal.
    const names = new Map(
      this.host.products.filter(({ id }) => ids.has(id)).map(({ id, name }) => [id, name]),
    );
    // Set at once, not at the host's next render, so a second press in the dialog sends nothing.
    dialog.busy = this.#busy = true;
    this.host.requestUpdate();
    try {
      let notice: ProductBatchNotice;
      if (sent.correction) notice = await this.#record(chosen.ids, sent);
      else {
        await this.host.api.scheduleTakeawayVatRates(chosen.ids, sent.rate, sent.from);
        notice = { words: () => this.#savedWords(chosen.ids.length, sent), refused: false };
      }
      if (!this.host.isConnected) return;
      dialog.closeSaved(sent);
      this.availability.notify(notice, chosen.version);
      chosen.clear();
    } catch (error) {
      if (!this.host.isConnected) return;
      const code = codeOf(error);
      if (code !== "product.deleted" && code !== "product.not_found") {
        this.#refusal = error;
        return;
      }
      // The selection, not the dialog's choices, has to change before anything can be saved.
      this.host.api.liveData?.invalidate([{ type: "products" }]);
      this.#chosen = null;
      this.availability.notify(
        { words: () => this.#refusedWords(error, names), refused: true },
        chosen.version,
      );
    } finally {
      this.#busy = false;
      this.host.requestUpdate();
    }
  }

  render(view: TakeawayVatView) {
    const chosen = this.#chosen;
    return html`<dashboard-takeaway-vat-change-dialog
      .open=${chosen !== null}
      .busy=${this.#busy}
      .count=${chosen?.ids.length ?? 0}
      .rates=${view.vatRates}
      .earliest=${view.today}
      .today=${view.today}
      .sameDayNote=${t("takeaway_vat_change.replaces_same_day")}
      .note=${chosen ? this.#note(chosen.ids) : ""}
      .refusal=${this.#refusal}
      .message=${this.#selectionChanged ? t("takeaway_vat_change.selection_changed") : ""}
      @takeaway-vat-save=${(event: CustomEvent<TakeawayVatSave>) => void this.#save(event)}
      @takeaway-vat-close=${async (event: Event) => {
        event.stopPropagation();
        this.#chosen = null;
        this.#refusal = null;
        this.#selectionChanged = false;
        this.host.requestUpdate();
        await this.host.updateComplete;
        // The dialog's return target is unavailable once the selection has no eligible products.
        if (this.host.isConnected && this.availability.ids().length === 0)
          this.focusSelectionExit();
      }}
    ></dashboard-takeaway-vat-change-dialog>`;
  }
}
