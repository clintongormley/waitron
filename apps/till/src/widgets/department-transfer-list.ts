import { codeMessage } from "../i18n/codes.js";
import { orderLabel } from "./order-label.js";
import { formatRecentMinute } from "@waitron/shared";
import { orderCounts } from "./order-counts.js";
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
import "@waitron/ui/src/components/wt-answer-row.js";
import { countText, currentLocale, fill, t } from "../i18n/t.js";
import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-disclosure.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import type { TransferSnapshot } from "../state/department-transfer-monitor.js";

export const REMINDER_MS = 3 * 60_000;

function pendingRow(
  row: DepartmentTransfer,
  incoming: boolean,
  open: () => void,
  disabled = false,
) {
  const { summary, counts } = row;
  const direction =
    summary &&
    fill(t(incoming ? "department_transfer.from_short" : "department_transfer.to_short"), {
      department: incoming ? summary.sourceDepartmentName : summary.destinationDepartmentName,
    });
  const items = counts && countText(counts.ordered, "order_counts.items", "order_counts.items_one");
  return html`<wt-answer-row
    chevron
    ?data-view=${incoming}
    ?data-review=${!incoming}
    .label=${transferOrderName(summary) ?? row.localOrderLabel ?? t(incoming ? "department_transfer.incoming_notice" : "department_transfer.pending")}
    description=${[direction, items, orderAge(row.createdAt, Date.now())].filter(Boolean).join(" · ")}
    ?disabled=${disabled}
    @click=${open}
  ></wt-answer-row>`;
}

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
    earlier: boolean;
    view(id: string): void;
    withdraw(row: DepartmentTransfer): void;
    disabled: boolean;
  },
) {
  if (snapshot.receivingAllowed === undefined && snapshot.error === undefined && !sent.length)
    return html`<div role="status" aria-label=${t("login.loading")}>
      <wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder>
    </div>`;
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
              ${incoming.map((row) => html`<li data-incoming=${row.id}>${pendingRow(row, true, () => actions.view(row.id))}</li>`)}
            </ul>`
    }
    ${
      pending.length === 0
        ? nothing
        : html`<h3>${t("department_transfer.waiting_answer")}</h3>
            <ul>
              ${pending.map((row) => html`<li data-sent=${row.id}>${pendingRow(row, false, () => actions.withdraw(row), actions.disabled)}</li>`)}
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
        : html`<wt-disclosure .open=${actions.earlier} .heading=${t("department_transfer.earlier")}>
            <ul>
              ${history.map((row) =>
                received.has(row)
                  ? html`<li data-received=${row.id}>${answer(row)}</li>`
                  : html`<li data-sent=${row.id}>${answer(row)}</li>`,
              )}
            </ul>
          </wt-disclosure>`
    }
  `;
}

function answer(row: DepartmentTransfer) {
  const { summary, status, resolvedAt, createdAt } = row;
  if (!summary || status === "pending") return transferSummary(row, false);
  const more = status === "accepted" ? summary.tableLabel : row.reason;
  const outcome =
    status === "withdrawn"
      ? fill(t("department_transfer.withdrawn_by"), { source: summary.sourceDepartmentName })
      : fill(
          t(more ? `department_transfer.${status}_by_more` : `department_transfer.${status}_by`),
          {
            department: summary.destinationDepartmentName,
            more: more ?? "",
          },
        );
  const time = resolvedAt ?? createdAt;
  return html`<div class="description">
      ${transferOrderName(status === "accepted" ? { ...summary, tableLabel: undefined } : summary)}
      <div>${outcome}</div>
    </div>
    <time datetime=${time}>${orderAge(time, Date.now())}</time>`;
}

export function guardPress(element?: Element) {
  if (!(element instanceof HTMLElement)) return;
  let until = performance.now() + FOOT_PRESS_GUARD_MS;
  holdPressesWhileBusy(element, () => performance.now() < until);
  return () => {
    until = performance.now() + FOOT_PRESS_GUARD_MS;
  };
}

export function askSheet(
  order: string,
  insets: OrderSheetInsets,
  destinations: { id: string; name: string }[],
  saving: string,
  message: string,
  notice: TemplateResult | typeof nothing,
  ask: (id: string) => void,
  close: () => void,
) {
  const title = t("department_transfer.move");
  return html`<wt-step-sheet
    ${trackDialog()}
    class="bill-menu"
    open
    focus-sheet
    style=${styleMap(orderSheetPlacement(insets))}
    .ariaLabel=${title}
    close-label=${t("department_transfer.close")}
    ?busy=${!!saving}
    @wt-step-sheet-dismiss=${close}
  >
    <div slot="heading">
      ${headingBack(t("action.back"), !!saving, close)}
      <div>
        <h2>${title}</h2>
        <small>${order}</small>
      </div>
    </div>
    ${
      notice !== nothing
        ? notice
        : destinations.length === 0
          ? emptyReadMessage(t("department_transfer.no_departments"))
          : destinations.map(
              ({ id, name }) =>
                html`<wt-menu-row
                  ${ref(guardPress)}
                  action
                  data-ask=${id}
                  .label=${fill(t("department_transfer.ask"), { department: name })}
                  ?disabled=${!!saving}
                  ?busy=${saving === id}
                  @click=${(event: Event) => {
                    if ((event.currentTarget as HTMLElement).isConnected) ask(id);
                  }}
                  ><wt-icon slot="leading" name="menu-open" aria-hidden="true"></wt-icon
                ></wt-menu-row>`,
            )
    }
    ${formMessage(message)}
  </wt-step-sheet>`;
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
  const department = row.summary?.destinationDepartmentName ?? row.localDestination;
  const insets = entry.orderInsets?.();
  const title = department
    ? fill(
        t(
          !entry.overdue && (insets || !entry.reminder)
            ? "department_transfer.waiting_for"
            : "department_transfer.unanswered",
        ),
        { department },
      )
    : t("department_transfer.title");
  const order = transferOrderName(row.summary) ?? row.localOrderLabel;
  return html`<wt-step-sheet
    ${trackDialog()}
    class="bill-menu"
    open
    ?modal=${!insets}
    ?form-layout=${!insets}
    focus-sheet
    style=${styleMap(insets ? orderSheetPlacement(insets) : {})}
    .ariaLabel=${title}
    close-label=${entry.reminder && !insets ? t("department_transfer.close") : ""}
    ?busy=${busy}
    @wt-step-sheet-dismiss=${close}
  >
    <div slot="heading">
      ${insets || !entry.reminder ? headingBack(t("action.back"), busy, close) : nothing}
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

const statusKeys = {
  pending: "department_transfer.pending",
  accepted: "department_transfer.accepted",
  declined: "department_transfer.declined",
  withdrawn: "department_transfer.withdrawn",
} as const;

export function transferSummary(row: DepartmentTransfer, incoming: boolean) {
  const time = row.resolvedAt ?? row.createdAt;
  const label =
    row.summary === undefined
      ? null
      : orderLabel({
          label: row.summary.tabLabel,
          tableLabel: row.summary.tableLabel,
          counter: row.summary.counter,
        });
  return html`<div class="description">
    <p>${incoming ? t("department_transfer.incoming_notice") : t(statusKeys[row.status])}</p>
    ${
      row.summary === undefined
        ? nothing
        : html`<p>
              ${t("department_transfer.tab").replace("{number}", String(row.summary.orderNumber))}${label === null ? "" : ` — ${label}`}
            </p>
            ${row.counts === undefined ? nothing : orderCounts(row.counts)}
            <p>${row.summary.sourceDepartmentName} → ${row.summary.destinationDepartmentName}</p>`
    }
    <time datetime=${time}>${formatRecentMinute(time, currentLocale())}</time>
    ${row.reason === null ? nothing : html`<p>${row.reason}</p>`}
  </div>`;
}

export function transferMessage(error: unknown, destinations: { id: string; name: string }[]) {
  if (!error || typeof error !== "object" || !("code" in error) || typeof error.code !== "string")
    return codeMessage("server.internal");
  if (error.code === "department_transfer.desk_unavailable" && "departmentId" in error) {
    const department = destinations.find(({ id }) => id === error.departmentId)?.name;
    if (department) return fill(t("department_transfer.cannot_receive"), { department });
  }
  return codeMessage(error.code, undefined, { field: "field" in error ? error.field : undefined });
}
