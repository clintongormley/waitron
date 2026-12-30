import { headingBack } from "@waitron/ui/src/components/dialog-heading-back.js";
import { styleMap } from "lit/directives/style-map.js";
import {
  orderSheetPlacement,
  type OrderSheetInsets,
} from "../screens/table-action-panel-placement.js";
import { trackDialog } from "./track-dialog.js";
import { ref } from "lit/directives/ref.js";
import { formMessage } from "@waitron/ui";
import { FOOT_PRESS_GUARD_MS, holdPressesWhileBusy } from "@waitron/ui/src/busy-press.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { transferOrderName } from "../screens/counter-transfer-menu.js";
import { orderAge } from "./fired-ago.js";
import { fill, t } from "../i18n/t.js";
import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-disclosure.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import type { TransferSnapshot } from "../state/department-transfer-monitor.js";

export interface TransferEntry {
  requestId: string;
  reminder?: boolean;
  orderInsets?: () => OrderSheetInsets;
  overdue?: boolean;
  zoneId?: string;
}

export function departmentTransferList(
  snapshot: TransferSnapshot,
  sent: DepartmentTransfer[],
  actions: {
    summary(row: DepartmentTransfer, incoming: boolean): TemplateResult;
    view(id: string): void;
    withdraw(row: DepartmentTransfer): void;
    disabled: boolean;
  },
) {
  const incoming = snapshot.receivingAllowed ? snapshot.incoming : [];
  const pending = sent.filter((row) => row.status === "pending");
  const history = sent.filter((row) => row.status !== "pending");
  const received = new Set(snapshot.receivingAllowed ? snapshot.receivedHistory : []);
  history.push(...received);
  history.sort((a, b) => (b.resolvedAt ?? b.createdAt).localeCompare(a.resolvedAt ?? a.createdAt));
  return html`
    ${
      incoming.length === 0
        ? nothing
        : html`<h3>${t("department_transfer.to_answer")}</h3>
            <ul>
              ${incoming.map((row) => html`<li data-incoming=${row.id}>${actions.summary(row, true)}<wt-button data-view variant="secondary" @click=${() => actions.view(row.id)}>${t("department_transfer.view")}</wt-button></li>`)}
            </ul>`
    }
    ${
      pending.length === 0
        ? nothing
        : html`<h3>${t("department_transfer.waiting_answer")}</h3>
            <ul>
              ${pending.map((row) => html`<li data-sent=${row.id}>${actions.summary(row, false)}<wt-button data-withdraw-transfer variant="secondary" ?disabled=${actions.disabled} @click=${() => actions.withdraw(row)}>${t("department_transfer.withdraw")}</wt-button></li>`)}
            </ul>`
    }
    ${
      incoming.length + pending.length === 0 &&
      snapshot.error === undefined &&
      snapshot.receivingAllowed !== undefined
        ? emptyReadMessage(t("department_transfer.none_waiting"))
        : nothing
    }
    ${
      history.length === 0
        ? nothing
        : html`<wt-disclosure .heading=${t("department_transfer.earlier")}>
            <ul>
              ${history.map((row) =>
                received.has(row)
                  ? html`<li data-received=${row.id}>${actions.summary(row, false)}</li>`
                  : html`<li data-sent=${row.id}>${actions.summary(row, false)}</li>`,
              )}
            </ul>
          </wt-disclosure>`
    }
  `;
}

function guardPress(element?: Element) {
  if (!(element instanceof HTMLElement)) return;
  const until = performance.now() + FOOT_PRESS_GUARD_MS;
  holdPressesWhileBusy(element, () => performance.now() < until);
}

export function withdrawalSheet(
  entry: TransferEntry,
  row: DepartmentTransfer | undefined,
  busy: boolean,
  error: string,
  withdraw: (row: DepartmentTransfer) => void,
  close: () => void,
) {
  if (!row) return nothing;
  const department = row.summary?.destinationDepartmentName;
  const insets = entry.orderInsets?.();
  const title = department
    ? fill(
        t(
          insets && !entry.overdue
            ? "department_transfer.waiting_for"
            : "department_transfer.unanswered",
        ),
        { department },
      )
    : t("department_transfer.title");
  const order = transferOrderName(row.summary);
  return html`<wt-step-sheet
    ${trackDialog()}
    class="bill-menu"
    open
    ?modal=${!insets}
    ?form-layout=${!insets}
    focus-sheet
    style=${styleMap(insets ? orderSheetPlacement(insets) : {})}
    .ariaLabel=${title}
    close-label=${t("department_transfer.close")}
    ?busy=${busy}
    @wt-step-sheet-dismiss=${close}
  >
    <div slot="heading">
      ${insets ? headingBack(t("action.back"), busy, close) : nothing}
      <div>
        <h2>${title}</h2>
        ${order ? html`<small>${fill(t("department_transfer.sent_ago"), { order, ago: orderAge(row.createdAt, Date.now()) })}</small>` : nothing}
      </div>
    </div>
    <wt-menu-row
      ${ref(guardPress)}
      action
      data-withdraw-transfer
      .label=${t("department_transfer.withdraw")}
      ?disabled=${busy}
      ?busy=${busy}
      @click=${() => withdraw(row)}
    >
      <wt-icon slot="leading" name="menu-undo" aria-hidden="true"></wt-icon>
    </wt-menu-row>
    ${formMessage(error)}
  </wt-step-sheet>`;
}
