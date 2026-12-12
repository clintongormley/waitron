import { html, nothing, type TemplateResult } from "lit";
import type { PartyBill } from "../api/floor-api.js";
import { billName } from "../state/bill-state.js";
import "../widgets/bill-name-dialog.js";
import type { BillNameDetail } from "../widgets/bill-name-dialog.js";
import "../widgets/party-guests-dialog.js";
import type { PartyGuestsDetail } from "../widgets/party-guests-dialog.js";
import "../widgets/party-name-dialog.js";
import type { PartyNameDetail } from "../widgets/party-name-dialog.js";
import { partyTablesLabel } from "../widgets/table-targets.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

type EditorInput = { value: string; refusal: string };

interface TableOrderNamingOptions {
  naming: EditorInput | null;
  billNaming: (EditorInput & { billId: string }) | null;
  counting: EditorInput | null;
  closeActions(): void;
  shownBills(): PartyBill[];
  dispatch(type: string, detail: unknown): void;
}

export class TableOrderNaming {
  constructor(
    private readonly screen: TillTableOrderScreen,
    private readonly options: TableOrderNamingOptions,
  ) {}

  openNaming(): void {
    this.options.closeActions();
    this.options.naming = { value: this.screen.party?.name ?? "", refusal: "" };
  }

  nameDialog(): TemplateResult | typeof nothing {
    const naming = this.options.naming;
    const party = this.screen.party;
    if (naming === null || party === null) return nothing;
    return html`<till-party-name-dialog
      data-order-panel
      .tables=${partyTablesLabel(party, this.screen.tables)}
      .backLabel=${this.screen.tableHeading}
      .value=${naming.value}
      .savedValue=${party.name ?? ""}
      .refusal=${naming.refusal}
      @party-name-confirm=${(event: Event) => {
        event.stopPropagation();
        this.options.naming = null;
        this.options.dispatch("name-party", {
          name: (event as CustomEvent<PartyNameDetail>).detail.name,
        });
      }}
      @party-name-cancel=${(event: Event) => {
        event.stopPropagation();
        this.options.naming = null;
      }}
    ></till-party-name-dialog>`;
  }

  openBillNaming(): void {
    this.options.closeActions();
    const shown = this.options
      .shownBills()
      .find((bill) => bill.workingOrderId === this.screen.orderId);
    if (shown === undefined) return;
    this.options.billNaming = {
      billId: shown.workingOrderId,
      value: shown.billName ?? "",
      refusal: "",
    };
  }

  billNameDialog(): TemplateResult | typeof nothing {
    const naming = this.options.billNaming;
    const bill =
      naming === null || this.screen.party === null
        ? undefined
        : this.options.shownBills().find((each) => each.workingOrderId === naming.billId);
    if (naming === null || bill === undefined) return nothing;
    return html`<till-bill-name-dialog
      data-order-panel
      .bill=${billName(this.screen.billPanelPartyName, bill)}
      .value=${naming.value}
      .savedValue=${bill.billName ?? ""}
      .refusal=${naming.refusal}
      @bill-name-confirm=${(event: Event) => {
        event.stopPropagation();
        this.options.billNaming = null;
        this.options.dispatch("name-bill", {
          billId: bill.workingOrderId,
          name: (event as CustomEvent<BillNameDetail>).detail.name,
        });
      }}
      @bill-name-cancel=${(event: Event) => {
        event.stopPropagation();
        this.options.billNaming = null;
      }}
    ></till-bill-name-dialog>`;
  }

  openCounting(): void {
    this.options.closeActions();
    this.options.counting = { value: this.savedGuestCount(), refusal: "" };
  }

  savedGuestCount(): string {
    const count = this.screen.party?.guestCount ?? null;
    return count === null ? "" : String(count);
  }

  guestsDialog(): TemplateResult | typeof nothing {
    const counting = this.options.counting;
    const party = this.screen.party;
    if (counting === null || party === null) return nothing;
    return html`<till-party-guests-dialog
      data-order-panel
      .tables=${partyTablesLabel(party, this.screen.tables)}
      .backLabel=${this.screen.tableHeading}
      .value=${counting.value}
      .savedValue=${this.savedGuestCount()}
      .refusal=${counting.refusal}
      @party-guests-confirm=${(event: Event) => {
        event.stopPropagation();
        this.options.counting = null;
        this.options.dispatch("guests-party", {
          guestCount: (event as CustomEvent<PartyGuestsDetail>).detail.guestCount,
        });
      }}
      @party-guests-cancel=${(event: Event) => {
        event.stopPropagation();
        this.options.counting = null;
      }}
    ></till-party-guests-dialog>`;
  }
}
