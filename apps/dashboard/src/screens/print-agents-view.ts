import { tableNoMatches } from "@waitron/dashboard-kit";
import "@waitron/ui/src/components/wt-lozenge.js";
import type { DataTableColumn } from "@waitron/ui";
import { css, html, nothing, type TemplateResult } from "lit";
import type {
  DiscoveredPrinter,
  PagePrinterRow,
  PrintAgentRow,
  Printer,
} from "../api/printing-api.js";
import { transportName } from "../i18n/domain.js";
import { t } from "../i18n/t.js";
import { BLUETOOTH_UNAVAILABLE_TEXT } from "./printer-bluetooth-commands.js";
import { printerLastPrinted } from "./printer-list-presentation.js";

export const printAgentsStyles = css`
  .print-agents-intro {
    background: var(--wt-color-surface);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    padding: var(--wt-space-3) var(--wt-space-4);
    margin-block-end: var(--wt-space-3);
  }
  .print-agents-intro p {
    margin: 0;
    line-height: var(--wt-space-5);
  }
  .print-agents-intro p + p {
    margin-block-start: var(--wt-space-2);
    color: var(--wt-color-text-muted);
  }
  #agents-table::part(agent-bluetooth-reason) {
    display: block;
    max-inline-size: calc(7 * var(--wt-space-6));
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  #agents-table::part(agent-name),
  #agents-table::part(agent-location),
  #agents-table::part(agent-printers) {
    display: inline-block;
    overflow-wrap: break-word;
    max-inline-size: calc(8 * var(--wt-space-6));
  }
  #agents-table::part(agent-name) {
    color: var(--wt-color-primary-text);
    font-weight: var(--wt-font-weight-bold);
  }
  #agents-table::part(agent-printers) {
    max-inline-size: calc(12 * var(--wt-space-6));
  }
  @container (max-width: 440px) {
    #agents-table {
      --wt-table-cell-padding-inline: var(--wt-space-2);
      --agent-text-width: calc(
        100cqi - var(--wt-tap-min) - 6 * var(--wt-space-2) - 2 * var(--wt-field-line-width)
      );
      --agent-name-width: calc(0.42 * var(--agent-text-width));
      --agent-location-width: calc(var(--agent-text-width) - var(--agent-name-width));
    }
    #agents-table::part(column-name) {
      min-inline-size: calc(var(--agent-name-width) + 2 * var(--wt-space-2));
    }
    #agents-table::part(column-host) {
      min-inline-size: calc(var(--agent-location-width) + 2 * var(--wt-space-2));
    }
    #agents-table::part(agent-name) {
      max-inline-size: var(--agent-name-width);
    }
    #agents-table::part(agent-location) {
      max-inline-size: var(--agent-location-width);
    }
  }
`;

export function printAgentsIntro(): TemplateResult {
  return html`<div class="print-agents-intro">
    <p><strong>${t("printers.agents_intro")}</strong> ${t("printers.agents_when_to_add")}</p>
    <p>${t("printers.agents_printer_connections")}</p>
  </div>`;
}

export function agentLocation(agent: PrintAgentRow): string | null {
  if (agent.onThisBox) return t("printers.agent_this_box");
  if (agent.spare === null) return agent.host;
  const label = t("printers.agent_spare_box");
  return agent.spare.address === null ? label : `${label} · ${agent.spare.address}`;
}

export type PrintAgentTableRow = PrintAgentRow & { printerNames: string[] };

export function printAgentRows(
  agents: PrintAgentRow[],
  printers: Printer[],
  offices: PagePrinterRow[],
  discovered: DiscoveredPrinter[],
): PrintAgentTableRow[] {
  const rows = agents
    .filter((agent) => agent.active)
    .map((agent): PrintAgentTableRow => ({
      ...agent,
      printerNames: [],
    }));
  const byId = new Map(rows.map((agent) => [agent.id, agent]));
  for (const printer of printers) {
    if (!printer.active || printer.transport === "cloud_poll") continue;
    if (printer.transport === "network_tcp") {
      if (printer.lastPrintAgentId !== null) {
        byId.get(printer.lastPrintAgentId)?.printerNames.push(printer.name);
      }
      continue;
    }
    const name = `${printer.name} (${transportName(printer.transport)})`;
    const reportingAgents = new Set(
      discovered
        .filter((report) => report.printerId === printer.id && report.seenNow)
        .map((report) => report.agentId),
    );
    for (const agentId of reportingAgents) byId.get(agentId)?.printerNames.push(name);
  }
  for (const printer of offices) {
    if (printer.active && printer.agentId !== null) {
      byId.get(printer.agentId)?.printerNames.push(printer.name);
    }
  }
  return rows;
}

function bluetoothStatus(state: PrintAgentRow["bluetooth"]): TemplateResult | string {
  if (state == null) return "—";
  if (state === "available") return t("printers.agent_bluetooth_on");
  return html`${t("printers.agent_bluetooth_off")}<span part="agent-bluetooth-reason"
      >${t(BLUETOOTH_UNAVAILABLE_TEXT[state])}</span
    >`;
}

export function printAgentColumns(
  actions: (row: PrintAgentRow) => TemplateResult,
): DataTableColumn<PrintAgentTableRow>[] {
  return [
    {
      key: "name",
      label: t("printers.name"),
      sortValue: (a) => a.name,
      searchValue: (a) => a.name,
      cell: (a) =>
        html`<span data-test=${`agent-row-${a.id}`}>
          <span part="agent-name" data-test=${`agent-name-${a.id}`}>${a.name}</span>
        </span>`,
    },
    {
      key: "host",
      choosable: "shown",
      label: t("printers.agent_runs_on"),
      searchValue: (a) => [...new Set([agentLocation(a), a.host])].join(" ").trim(),
      cell: (a) =>
        html`<span part="agent-location" data-test=${`agent-location-${a.id}`}>
          ${agentLocation(a) ?? t("printers.not_reported")}
          ${
            a.onThisBox
              ? html`<wt-lozenge tone="current" data-test=${`agent-main-${a.id}`}
                  >${t("printers.agent_main")}</wt-lozenge
                >`
              : nothing
          }
        </span>`,
    },
    {
      key: "printers",
      choosable: "shown",
      label: t("printers.agent_printers"),
      searchValue: (a) => a.printerNames.join(" "),
      cell: (a) =>
        html`<span part="agent-printers" data-test=${`agent-printers-${a.id}`}>
          ${a.printerNames.join(", ") || "—"}
        </span>`,
    },
    {
      key: "bluetooth",
      choosable: "shown",
      label: "Bluetooth",
      cell: (a) =>
        html`<span data-test=${`agent-bluetooth-${a.id}`}>${bluetoothStatus(a.bluetooth)}</span>`,
    },
    {
      key: "lastSeen",
      choosable: "shown",
      label: t("printers.agent_last_heard_from"),
      sortValue: (a) => a.lastSeenAt,
      cell: (a) =>
        html`<span data-test=${`agent-last-seen-${a.id}`}>
          ${printerLastPrinted(a.lastSeenAt)}
        </span>`,
    },
    { key: "actions", label: t("printers.actions"), pinned: "end", cell: actions },
  ];
}

export function printAgentsTable(
  rows: PrintAgentTableRow[],
  columns: DataTableColumn<PrintAgentTableRow>[],
  loading: boolean,
  errorMessage: string,
  add: TemplateResult | typeof nothing,
  openAgent: (agent: PrintAgentRow, opener: HTMLElement) => void,
): TemplateResult {
  return html`<wt-data-table
    id="agents-table"
    noMatchesMessage=${tableNoMatches()}
    filterSearchPlaceholder=${t("categories.combobox_search")}
    filterNoResultsLabel=${t("categories.combobox_no_results")}
    data-test="agents-table"
    searchable
    searchLabel=${t("printers.agents_search")}
    viewKey="waitron.printers.agents.table"
    customiseColumnsLabel=${t("table.customise_columns")}
    customiseLabel=${t("table.customise")}
    restoreColumnsLabel=${t("table.restore_columns")}
    doneLabel=${t("table.done")}
    moveColumnLabel=${t("table.move_column")}
    showColumnLabel=${t("table.show_column")}
    hideColumnLabel=${t("table.hide_column")}
    alwaysShownColumnLabel=${t("table.column_always_shown")}
    lastShownColumnLabel=${t("table.column_last_shown")}
    columnPositionLabel=${t("table.column_position")}
    filtersLabel=${t("table.filters")}
    filteredColumnLabel=${t("table.filtered_column")}
    filtersClearAllLabel=${t("table.filters_clear_all")}
    filtersCloseLabel=${t("table.filters_close")}
    aria-label=${t("printers.agents_title")}
    .rows=${rows}
    .columns=${columns}
    .rowKey=${(a: PrintAgentRow) => a.id}
    .rowClick=${openAgent}
    .rowClickLabel=${(a: PrintAgentRow) => `${t("action.edit")}: ${a.name}`}
    .loading=${loading}
    .loadingMessage=${t("printers.table_loading")}
    .emptyMessage=${t("printers.no_agents")}
    .errorMessage=${errorMessage}
    >${add}</wt-data-table
  >`;
}
