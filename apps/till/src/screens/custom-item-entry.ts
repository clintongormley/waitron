import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { Station } from "../api/kitchen-api.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import { leavingSheet } from "../widgets/leaving-sheet.js";
import { editRefusal } from "../state/held-refusal.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import "../widgets/custom-item-dialog.js";
import type { CustomItemDetail } from "../widgets/custom-item-dialog.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "../widgets/supervisor-override-dialog.js";
import type { CustomItemApproval } from "../api/order-types.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";

interface TableAttempt {
  request?: Omit<Parameters<TillApi["addDraftCustomItem"]>[1], "customItemApproval">;
}

export interface TableEntry {
  asks: boolean;
  rates: readonly string[];
  add: (
    attempt: TableAttempt,
    item: CustomItemDetail,
    pin?: CustomItemApproval["override"],
  ) => Promise<string>;
}

export class CustomItemEntry {
  constructor(
    private readonly host: LitElement & { api?: TillApi },
    private readonly options: {
      store(): WorkingOrderStore;
      stations(): Station[];
      rates(): readonly string[];
      takeaway(): boolean;
      asks(): boolean;
      enabled(): boolean;
      table?: () => TableEntry | undefined;
    },
  ) {
    host.addEventListener("custom-item-open", () => {
      if (!options.enabled()) return;
      this.#onCustomItemTap();
      host.requestUpdate();
    });
    host.addController({ hostDisconnected: () => this.close() });
  }

  close() {
    if (!this.customItemOpen && !this.customItemApprovers && !this.#basketAsk) {
      this.#customItemAsk++;
      return;
    }
    this.#closeCustomItem();
    this.#closeCustomItemPin();
  }

  render() {
    return html`${this.#customItemWindow()} ${this.#customItemPinDialog()}`;
  }

  #attempt: TableAttempt = {};
  #adding = false;
  private customItemApprovers?: StaffMember[] | FailedReadView;
  private customItemApproverError: ApproverRefusal | null = null;
  #customItemAsk = 0;
  #customItemPin?: CustomItemApproval["override"];
  #basketAsk?: { prompt: StringKey; answer: (approved: boolean) => void };
  private customItemOpen = false;
  private customItemRefusal = "";
  /** Close immediately to prevent a second Add. Cancelling a refused Add preserves the input. */
  #addCustomItem(event: CustomEvent<CustomItemDetail>): void {
    if (!this.customItemOpen) return event.preventDefault();
    if (this.options.table) {
      event.preventDefault();
      const entry = this.options.table();
      if (!entry || this.#adding) return;
      this.customItemRefusal = "";
      this.#adding = true;
      this.host.requestUpdate();
      const ask = this.#customItemAsk;
      void entry.add(this.#attempt, event.detail, this.#customItemPin).then((error) => {
        if (ask !== this.#customItemAsk) return;
        this.#adding = false;
        if (!error) this.#closeCustomItem();
        else this.customItemRefusal = error;
        this.host.requestUpdate();
      });
      return;
    }
    const { name, unitPriceGross, takeawayRateBp, makeAt } = event.detail;
    const added = this.options
      .store()
      .addCustomItem({ name, unitPriceGross, takeawayRateBp }, makeAt);
    if (added) {
      if (this.#customItemPin !== undefined)
        this.options.store().customItemApproval = this.#customItemPin;
      this.#closeCustomItem();
      return;
    }
    event.preventDefault();
    this.host.requestUpdate();
    const { editsHeld, editsLocked, sending } = this.options.store();
    this.customItemRefusal =
      sending && !editsHeld
        ? t("custom_item.order_sending")
        : editsLocked
          ? t(editRefusal(this.options.store()))
          : "";
  }

  #closeCustomItem(): void {
    this.#adding = false;
    this.#customItemAsk++;
    this.#attempt = {};
    this.customItemOpen = false;
    this.host.requestUpdate();
    this.customItemRefusal = "";
    this.#customItemPin = undefined;
  }

  #onCustomItemTap(): void {
    if (this.options.asks()) void this.#askCustomItemPin();
    else this.customItemOpen = true;
  }

  /** Asks for the PIN of someone who holds `order.custom_item` for the basket's unsaved custom
   * lines; true once a right PIN is the store's approval. Closed or cancelled, false. */
  askCustomItemApproval(prompt: StringKey): Promise<boolean> {
    this.#closeCustomItemPin();
    return new Promise((answer) => {
      this.#basketAsk = { prompt, answer };
      void this.#askCustomItemPin();
    });
  }

  async #askCustomItemPin(): Promise<void> {
    const ask = ++this.#customItemAsk;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const approvers = await this.host.api!.listApprovers("order.custom_item", {
        signal: limit.signal,
      });
      if (ask !== this.#customItemAsk) return;
      if (!this.options.enabled()) return this.#closeCustomItemPin();
      this.customItemApproverError = null;
      this.customItemApprovers = approvers;
    } catch (error) {
      if (ask !== this.#customItemAsk) return;
      if (!this.options.enabled()) return this.#closeCustomItemPin();
      this.customItemApprovers = failedTillRead(error, "custom_item.approvers_failed");
    } finally {
      limit.done();
      this.host.requestUpdate();
    }
  }

  async #onCustomItemPin(event: CustomEvent<OverrideConfirmDetail>): Promise<void> {
    event.stopPropagation();
    const ask = this.#customItemAsk;
    const { personId, pin } = event.detail;
    this.customItemApproverError = null;
    this.host.requestUpdate();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      await this.host.api!.approveCustomItem(personId, pin, { signal: limit.signal });
      if (ask !== this.#customItemAsk) return;
      const basketAsk = this.#basketAsk;
      this.#basketAsk = undefined;
      this.#closeCustomItemPin();
      if (basketAsk === undefined) {
        this.#customItemPin = { personId, pin };
        this.customItemOpen = true;
        return;
      }
      this.options.store().customItemApproval = { personId, pin };
      basketAsk.answer(this.options.store().customItemApproval !== undefined);
    } catch (error) {
      if (ask === this.#customItemAsk)
        this.customItemApproverError = approverRefusal(error, personId);
    } finally {
      limit.done();
      this.host.requestUpdate();
    }
  }

  #closeCustomItemPin(): void {
    this.#basketAsk?.answer(false);
    this.#basketAsk = undefined;
    this.#customItemAsk++;
    this.customItemApprovers = undefined;
    this.customItemApproverError = null;
  }

  #customItemPinDialog() {
    const list = this.customItemApprovers;
    if (list === undefined) return leavingSheet(nothing);
    return leavingSheet(
      html`<till-supervisor-override-dialog
        data-order-panel
        .authorizers=${Array.isArray(list) ? list : []}
        .error=${this.customItemApproverError}
        .sheet=${{
          heading: t("override.title"),
          failure: Array.isArray(list)
            ? undefined
            : { view: list, retry: () => this.#askCustomItemPin() },
          prompt: t(this.#basketAsk?.prompt ?? "custom_item.approval_prompt"),
        }}
        @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) =>
          void this.#onCustomItemPin(event)}
        @override-cancel=${(event: Event) => {
          event.stopPropagation();
          this.#closeCustomItemPin();
          this.host.requestUpdate();
        }}
      ></till-supervisor-override-dialog>`,
    );
  }

  #customItemWindow(): TemplateResult | typeof nothing {
    if (!this.customItemOpen) return nothing;
    // The order's own way decides, never its department's: a saved bill keeps its way.
    return html`<till-custom-item-dialog
      data-order-panel
      .takeaway=${this.options.takeaway()}
      .stations=${this.options.stations().filter((station) => station.active)}
      .rates=${this.options.rates()}
      .busy=${this.#adding}
      .unanswered=${this.#attempt.request !== undefined}
      .refusal=${this.customItemRefusal}
      @custom-item-add=${(event: CustomEvent<CustomItemDetail>) => this.#addCustomItem(event)}
      @custom-item-edit=${() => {
        if (this.#attempt.request) return;
        this.customItemRefusal = "";
        this.host.requestUpdate();
      }}
      @custom-item-cancel=${() => this.#closeCustomItem()}
    ></till-custom-item-dialog>`;
  }
}
