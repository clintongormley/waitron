import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-disclosure.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import type { TransferSnapshot } from "../state/department-transfer-monitor.js";
import { t } from "../i18n/t.js";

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
