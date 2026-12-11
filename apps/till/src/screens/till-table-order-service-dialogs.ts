import { html, nothing, type TemplateResult } from "lit";
import { formatDecimalInput, leaveCoordinatorFor } from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import {
  addDecimal,
  compareDecimal,
  decimal,
  subtractDecimal,
  type Decimal,
} from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { CurrentOrderRow, OrderGroup } from "../api/kitchen-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { waitsForFire } from "../state/sent-panel.js";
import { partlyServed, type SentWindowCount } from "../state/sent-window.js";
import { quantityText, servedOfText, trimQuantity } from "../widgets/dish-format.js";
import { trackDialog } from "../widgets/track-dialog.js";
import type { FireGroupDetail, ServeLinesDetail } from "./table-service-details.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

export interface ServePending {
  row: CurrentOrderRow;
  count: Decimal;
  members?: readonly CurrentOrderRow[];
  /** The row's portions, for its heading. */
  shown: SentWindowCount;
}

interface ServiceDialogsOptions {
  host: HTMLElement &
    Pick<
      TillTableOrderScreen,
      | "api"
      | "busy"
      | "currentOrders"
      | "groupCommandBusy"
      | "groups"
      | "orderId"
      | "party"
      | "renderRoot"
      | "serviceVisit"
    >;
  fireGroupPending: OrderGroup | null;
  servePending: ServePending | null;
  serveRefused(): boolean;
  billOpen(row: CurrentOrderRow): boolean;
  dispatch(...event: ["unserve-lines", ServeLinesDetail] | ["fire-group", FireGroupDetail]): void;
}

export class TableOrderServiceDialogs {
  readonly #host: ServiceDialogsOptions["host"];

  constructor(private readonly options: ServiceDialogsOptions) {
    this.#host = options.host;
  }

  #fireAuthority?: {
    api: TillApi | undefined;
    partyId: string | null;
    billId: string | undefined;
    visit: number;
  };
  #serveAuthority?: {
    api: TillApi | undefined;
    partyId: string | null;
    billId: string | undefined;
    visit: number;
  };

  readonly #serveId = {};
  #serveScope?: DraftScope<Decimal>;
  #serveBaseline?: Decimal;
  #serveLeave?: LeaveCoordinator;
  #serveOpening = 0;
  readonly #beforeServeClose = async (reason: LeaveReason): Promise<boolean> => {
    const opening = this.#serveOpening;
    const outcome = await this.#serveLeave!.request({
      scopes: [this.#serveId],
      reason,
      proceed() {},
    });
    return outcome === "proceeded" && opening === this.#serveOpening;
  };

  watchServe(): void {
    if (this.options.servePending === null) {
      this.#serveScope?.dispose();
      this.#serveScope = undefined;
      this.#serveBaseline = undefined;
      return;
    }
    if (this.#serveScope) return;
    this.#serveLeave = leaveCoordinatorFor(this.#host);
    if (!this.#serveLeave) return;
    this.#serveBaseline ??= this.options.servePending.count;
    this.#serveScope = this.#serveLeave.register<Decimal>({
      id: this.#serveId,
      parent: this.#host,
      current: () => this.options.servePending!.count,
      snapshot: (value) => value,
      equal: (a, b) => compareDecimal(a, b) === 0,
      restore: (count) => {
        if (this.options.servePending)
          this.options.servePending = { ...this.options.servePending, count };
      },
    });
    this.#serveScope.commit(this.#serveBaseline);
  }

  #closeServe(event: Event): void {
    event.stopPropagation();
    if (
      event.target !== event.currentTarget ||
      !this.#host.isConnected ||
      !this.options.servePending
    )
      return;
    this.options.servePending = null;
    this.watchServe();
  }

  #dismissServe(): void {
    if (!this.#host.isConnected || !this.options.servePending) return;
    if (this.#serveScope) {
      void this.#host.renderRoot
        .querySelector<WtDialog>("[data-serve-dialog]")!
        .requestClose("navigation");
    } else {
      this.options.servePending = null;
    }
  }

  disconnect(): void {
    this.#serveScope?.dispose();
    this.#serveScope = undefined;
    this.#serveLeave = undefined;
  }

  /** The most Undo served can take back: what is served. */
  #mostToUnserve(row: CurrentOrderRow): Decimal {
    return decimal(trimQuantity(decimal(row.servedQuantity)));
  }

  /** The most a dialog can count: a grouped row's portions, or the row's own {@link #mostToUnserve}. */
  #serveMost(pending: ServePending): Decimal {
    return pending.members === undefined
      ? this.#mostToUnserve(pending.row)
      : decimal(String(pending.members.length));
  }

  /** Undo served of more than one whole unit, a grouped row's portions included, asks how many;
   * anything else, a weighed dish included, goes whole. */
  requestUnserve(
    row: CurrentOrderRow,
    shown: SentWindowCount,
    members?: readonly CurrentOrderRow[],
  ): void {
    if (this.options.serveRefused() || !this.options.billOpen(row)) return;
    this.#takeServeAuthority();
    const most = members === undefined ? this.#mostToUnserve(row) : decimal(String(members.length));
    if (
      row.unitPrecision === 0 &&
      row.countsWholePortions !== false &&
      compareDecimal(most, decimal("1")) > 0
    ) {
      this.#openServeDialog({
        row,
        count: most,
        shown,
        ...(members === undefined ? {} : { members }),
      });
      return;
    }
    this.#sendUnserve(row, most);
  }

  /** Remembers what the count dialog's answer may act on: this api, party, bill and visit. */
  #takeServeAuthority(): void {
    this.#serveAuthority = {
      api: this.#host.api,
      partyId: this.#host.party?.id ?? null,
      billId: this.#host.orderId,
      visit: this.#host.serviceVisit,
    };
  }

  /** Spends what {@link #takeServeAuthority} remembered: true when the screen may still act on it
   * now. */
  #spendServeAuthority(): boolean {
    const authority = this.#serveAuthority;
    this.#serveAuthority = undefined;
    return (
      authority !== undefined &&
      !this.options.serveRefused() &&
      authority.api === this.#host.api &&
      authority.partyId === (this.#host.party?.id ?? null) &&
      authority.billId === this.#host.orderId &&
      authority.visit === this.#host.serviceVisit
    );
  }

  /** Opens the count dialog on `pending`, whose count is also what the dialog counts as unchanged. */
  #openServeDialog(pending: ServePending): void {
    this.#serveOpening++;
    this.#serveScope?.dispose();
    this.#serveScope = undefined;
    this.#serveBaseline = pending.count;
    this.options.servePending = pending;
    this.watchServe();
    const dialog = this.#host.renderRoot.querySelector<WtDialog>("[data-serve-dialog]");
    if (dialog) dialog.open = true;
  }

  #sendUnserve(
    row: CurrentOrderRow,
    quantity: Decimal,
    members?: readonly CurrentOrderRow[],
  ): void {
    if (!this.#spendServeAuthority()) return;
    const rows =
      this.#host.currentOrders === null
        ? []
        : [
            ...this.#host.currentOrders.ungrouped,
            ...this.#host.currentOrders.groups.flatMap((group) => group.rows),
          ];
    const find = (wanted: CurrentOrderRow) =>
      rows.find(
        (candidate) =>
          candidate.lineId === wanted.lineId && candidate.workingOrderId === wanted.workingOrderId,
      );
    if (members !== undefined) {
      // Every portion of the group must still be there to take back; the first
      // `quantity` of them go, each whole.
      const found = members.map(find);
      const picked = found.slice(0, Number.parseInt(trimQuantity(quantity), 10));
      // Any portion that changed since the dialog opened, picked or not, stops the send.
      if (
        found.some(
          (current) =>
            current === undefined ||
            !this.options.billOpen(current) ||
            compareDecimal(this.#mostToUnserve(current), decimal("0")) <= 0,
        ) ||
        picked.length === 0 ||
        compareDecimal(quantity, decimal(String(members.length))) > 0
      )
        return;
      const items = picked.map((current) => ({
        lineId: current!.lineId,
        quantity: trimQuantity(this.#mostToUnserve(current!)),
      }));
      this.options.dispatch("unserve-lines", { items });
      return;
    }
    const current = find(row);
    if (
      current === undefined ||
      !this.options.billOpen(current) ||
      compareDecimal(quantity, decimal("0")) <= 0 ||
      compareDecimal(quantity, this.#mostToUnserve(current)) > 0
    )
      return;
    this.options.dispatch("unserve-lines", {
      items: [{ lineId: row.lineId, quantity: trimQuantity(quantity) }],
    });
  }

  #stepServe(delta: -1 | 1): void {
    const pending = this.options.servePending;
    if (!this.#host.isConnected || pending === null) return;
    const count =
      delta === -1
        ? subtractDecimal(pending.count, decimal("1"))
        : addDecimal(pending.count, decimal("1"));
    this.options.servePending = { ...pending, count };
    this.#serveScope?.changed();
  }

  #confirmServe(): void {
    const pending = this.options.servePending;
    if (!this.#host.isConnected || pending === null) return;
    this.options.servePending = null;
    this.watchServe();
    this.#host.renderRoot.querySelector<WtDialog>("[data-serve-dialog]")!.closeAfter("saved");
    this.#sendUnserve(pending.row, pending.count, pending.members);
  }

  /** Always present, driven by the pending choice, so an Escape close flows back through
   * `wt-close` into the state. */
  serveDialog(): TemplateResult {
    const pending = this.options.servePending;
    const count = pending === null ? 0 : Number.parseInt(pending.count, 10);
    return html`<wt-dialog
      ${trackDialog()}
      class="serve-dialog"
      data-serve-dialog
      .open=${pending !== null}
      .heading=${t("table.unserve")}
      .beforeClose=${this.#serveScope ? this.#beforeServeClose : undefined}
      @wt-close=${(event: Event) => this.#closeServe(event)}
    >
      ${
        pending === null
          ? nothing
          : html`<p class="move-dish">
                ${pending.row.name} ×${quantityText(pending.shown.quantity)}
              </p>
              ${
                partlyServed(pending.shown)
                  ? html`<p class="serve-so-far">${servedOfText(pending.shown, pending.row)}</p>`
                  : nothing
              }
              <div class="split-stepper">
                <span>${t("table.split_quantity")}</span>
                <wt-button
                  variant="ghost"
                  data-serve-dec
                  aria-label=${`${t("basket.decrease")} ${pending.row.name}`}
                  ?disabled=${count <= 1}
                  @click=${() => this.#stepServe(-1)}
                >
                  <span aria-hidden="true">−</span>
                </wt-button>
                <span class="split-count" data-serve-count>${count}</span>
                <wt-button
                  variant="ghost"
                  data-serve-inc
                  aria-label=${`${t("basket.increase")} ${pending.row.name}`}
                  ?disabled=${compareDecimal(pending.count, this.#serveMost(pending)) >= 0}
                  @click=${() => this.#stepServe(1)}
                >
                  <span aria-hidden="true">+</span>
                </wt-button>
              </div>`
      }
      <div slot="footer" class="cancel-actions">
        <wt-button variant="secondary" data-serve-dismiss @click=${() => this.#dismissServe()}>
          ${t("action.back")}
        </wt-button>
        <wt-button variant="primary" data-serve-confirm @click=${() => this.#confirmServe()}>
          ${t("table.unserve_n").replace("{n}", String(count))}
        </wt-button>
      </div>
    </wt-dialog>`;
  }

  requestFireGroup(group: OrderGroup): void {
    if (!this.#host.isConnected || this.#host.busy || this.#host.groupCommandBusy) return;
    this.#fireAuthority = {
      api: this.#host.api,
      partyId: this.#host.party?.id ?? null,
      billId: this.#host.orderId,
      visit: this.#host.serviceVisit,
    };
    this.options.fireGroupPending = group;
  }

  #confirmFireGroup(): void {
    const group = this.options.fireGroupPending;
    const authority = this.#fireAuthority;
    this.options.fireGroupPending = null;
    this.#fireAuthority = undefined;
    if (
      group === null ||
      authority === undefined ||
      !this.#host.isConnected ||
      this.#host.busy ||
      this.#host.groupCommandBusy
    )
      return;
    if (
      authority.api !== this.#host.api ||
      authority.partyId !== (this.#host.party?.id ?? null) ||
      authority.billId !== this.#host.orderId ||
      authority.visit !== this.#host.serviceVisit
    )
      return;
    if (!this.#host.groups.some((current) => current.id === group.id && current.state === "held"))
      return;
    this.options.dispatch("fire-group", { groupId: group.id });
  }

  #fireGroupSummary(group: OrderGroup): string {
    const rows = this.#host.currentOrders?.groups.find((current) => current.id === group.id)?.rows;
    const byId = new Map(rows?.map((row) => [row.lineId, row]));
    if (group.lineIds.length === 0 || !group.lineIds.every((id) => byId.has(id)))
      return group.summary;
    const tally = (rows: readonly CurrentOrderRow[]) => {
      const counts = new Map<string, Decimal>();
      for (const row of rows) {
        const quantity = subtractDecimal(
          decimal(row.quantity),
          decimal(row.cancelledQuantity ?? "0"),
        );
        counts.set(row.name, addDecimal(counts.get(row.name) ?? decimal("0"), quantity));
      }
      return [...counts].map(([name, quantity]) => [name, trimQuantity(quantity)] as const);
    };
    const rowsOf = group.lineIds.map((id) => byId.get(id)!);
    // The two reads can arrive separately; a stale row must not change what Fire confirms.
    if (
      tally(rowsOf)
        .map(([name, quantity]) => `${quantity} × ${name}`)
        .join(", ") !== group.summary
    )
      return group.summary;
    // The server's summary also names the group's dishes already sent, which Fire does not send
    // again.
    const quantities = tally(rowsOf.filter(waitsForFire));
    if (quantities.length === 0) return group.summary;
    return quantities
      .map(([name, quantity]) => `${formatDecimalInput(quantity, currentLocale())} × ${name}`)
      .join(", ");
  }

  fireGroupDialog(): TemplateResult {
    const group = this.options.fireGroupPending;
    return html`<wt-dialog
      ${trackDialog()}
      class="fire-group-dialog"
      data-fire-dialog
      .open=${group !== null}
      .heading=${t("table.fire_group_title")}
      @wt-close=${() => (this.options.fireGroupPending = null)}
    >
      ${
        group === null
          ? nothing
          : html`<p data-fire-summary>
              ${t("table.fire_group_body").replace("{summary}", () => this.#fireGroupSummary(group))}
            </p>`
      }
      <div slot="footer" class="cancel-actions">
        <wt-button
          variant="secondary"
          data-fire-dismiss
          @click=${() => (this.options.fireGroupPending = null)}
        >
          ${t("action.back")}
        </wt-button>
        <wt-button variant="primary" data-fire-confirm @click=${() => this.#confirmFireGroup()}>
          ${t("table.group_fire")}
        </wt-button>
      </div>
    </wt-dialog>`;
  }
}
