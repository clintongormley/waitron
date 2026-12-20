import type { FirstReadView } from "@waitron/ui/src/first-read.js";
import { renderPairNumbersLoading } from "../widgets/device-pairing-fields.js";
import { bottomMessage } from "../i18n/form-message.js";
import { tableNoMatches } from "@waitron/dashboard-kit";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import {
  encodePathSegment,
  submitOnEnter,
  type DataTableColumn,
  type LeaveReason,
  type saveActionState,
} from "@waitron/ui";
import {
  phoneRowJoined,
  phoneRowLabelled,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import type { TableReadError } from "@waitron/ui/src/components/wt-data-table-message.js";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import type {
  DiscoveredPrinter,
  PagePrinterRow,
  PrintAgentRow,
  Printer,
} from "../api/printing-api.js";
import { guideHref } from "../help-guide.js";
import { transportName } from "../i18n/domain.js";
import { fill, t } from "../i18n/t.js";
import { BLUETOOTH_UNAVAILABLE_TEXT } from "./printer-bluetooth-commands.js";
import { printerTime } from "./printer-list-presentation.js";

export const printAgentsStyles = css`
  .print-agents-intro {
    background: var(--wt-color-surface);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    padding: var(--wt-space-3) var(--wt-space-4);
    margin-block-end: var(--wt-space-3);
  }
  [data-test="open-add-agent"]:not([slot]) {
    margin-block-end: var(--wt-space-3);
  }
  .print-agents-intro p {
    display: flex;
    align-items: flex-end;
    gap: var(--wt-space-2);
    margin: 0;
    line-height: var(--wt-space-5);
  }
  #agents-table[phone-rows]::part(agent-host) {
    display: inline-block;
    max-inline-size: 100%;
    overflow-wrap: anywhere;
  }
  #agents-table[phone-rows]::part(agent-main) {
    --wt-color-surface-lifted: var(--wt-color-badge-neutral-tint);
  }
  #agents-table:not([phone-rows])::part(agent-bluetooth-reason) {
    display: block;
    max-inline-size: calc(7 * var(--wt-space-6));
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  #agents-table:not([phone-rows])::part(agent-name),
  #agents-table:not([phone-rows])::part(agent-location),
  #agents-table:not([phone-rows])::part(agent-printers) {
    display: inline-block;
    overflow-wrap: break-word;
    max-inline-size: calc(8 * var(--wt-space-6));
  }
  #agents-table:not([phone-rows])::part(agent-name) {
    color: var(--wt-color-primary-text);
    font-weight: var(--wt-font-weight-bold);
  }
  #agents-table:not([phone-rows])::part(agent-printers) {
    max-inline-size: calc(12 * var(--wt-space-6));
  }
`;

export function printAgentsIntro(): TemplateResult {
  return html`<div class="print-agents-intro">
    <p>
      <span class="print-agents-intro-label">${t("printers.agents_intro")}</span>
      <wt-help-tooltip
        mode="help-mode"
        placement="inline"
        aria-label=${fill("help.badge_label", { part: t("printers.agents_title") })}
        guide-href=${guideHref("printers.print-agents")}
        guide-label=${t("help.guide_link")}
        >${t("printers.agents_help")}</wt-help-tooltip
      >
    </p>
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
    const name = fill("printers.name_with_transport", {
      name: printer.name,
      transport: transportName(printer.transport),
    });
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

function bluetoothStatus(
  state: PrintAgentRow["bluetooth"],
  phone: boolean,
): TemplateResult | string {
  if (state == null) return "—";
  if (state === "available") return t("printers.agent_bluetooth_on");
  const reason = t(BLUETOOTH_UNAVAILABLE_TEXT[state]);
  return html`${t("printers.agent_bluetooth_off")}
    <span part="agent-bluetooth-reason"
      >${phone ? "(" : ""}${phone ? reason.replace(/\.$/, "") : reason}${phone ? ")" : ""}</span
    >`;
}

function agentNameCell(a: PrintAgentTableRow) {
  return html`<span data-test=${`agent-row-${a.id}`}>
    <span part="agent-name" data-test=${`agent-name-${a.id}`}>${a.name}</span>
  </span>`;
}

function agentLocationCell(a: PrintAgentTableRow, phone = false) {
  const location =
    phone && !a.onThisBox && a.spare?.address
      ? html`${t("printers.agent_spare_box")} · <span part="agent-host">${a.spare.address}</span>`
      : (agentLocation(a) ?? t("printers.not_reported"));
  return html`<span part="agent-location" data-test=${`agent-location-${a.id}`}
    >${location}${
      a.onThisBox
        ? html` <wt-lozenge part="agent-main" tone="current" data-test=${`agent-main-${a.id}`}
            >${t("printers.agent_main")}</wt-lozenge
          >`
        : nothing
    }</span
  >`;
}

function agentPrintersCell(a: PrintAgentTableRow) {
  return html`<span part="agent-printers" data-test=${`agent-printers-${a.id}`}
    >${a.printerNames.join(", ") || "—"}</span
  >`;
}

function agentLastSeenCell(a: PrintAgentTableRow) {
  return html`<span data-test=${`agent-last-seen-${a.id}`}
    >${printerTime(a.lastSeenAt, { dayOnly: true })}</span
  >`;
}

function printAgentPhoneRow(agent: PrintAgentTableRow) {
  return {
    title: agentNameCell(agent),
    detail: phoneRowJoined(
      [
        phoneRowLabelled(t("printers.agent_runs_on"), agentLocationCell(agent, true)),
        agent.printerNames.length
          ? phoneRowLabelled(t("printers.agent_printers"), agentPrintersCell(agent))
          : nothing,
        agent.bluetooth
          ? phoneRowLabelled("Bluetooth", bluetoothStatus(agent.bluetooth, true))
          : nothing,
        phoneRowLabelled(t("printers.agent_last_heard_from"), agentLastSeenCell(agent)),
      ],
      " · ",
    ),
  };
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
      cell: agentNameCell,
    },
    {
      key: "host",
      choosable: "shown",
      label: t("printers.agent_runs_on"),
      searchValue: (a) => [...new Set([agentLocation(a), a.host])].join(" ").trim(),
      cell: (a) => agentLocationCell(a),
    },
    {
      key: "printers",
      choosable: "shown",
      label: t("printers.agent_printers"),
      searchValue: (a) => a.printerNames.join(" "),
      cell: agentPrintersCell,
    },
    {
      key: "bluetooth",
      choosable: "shown",
      label: "Bluetooth",
      cell: (a) =>
        html`<span data-test=${`agent-bluetooth-${a.id}`}
          >${bluetoothStatus(a.bluetooth, false)}</span
        >`,
    },
    {
      key: "lastSeen",
      choosable: "shown",
      label: t("printers.agent_last_heard_from"),
      sortValue: (a) => a.lastSeenAt,
      cell: agentLastSeenCell,
    },
    { key: "actions", label: t("printers.actions"), pinned: "end", cell: actions },
  ];
}

export function printAgentAddButton(open: () => void, slot?: "empty-action" | "toolbar-end") {
  return html`<wt-button
    slot=${ifDefined(slot)}
    variant="secondary"
    data-test="open-add-agent"
    @click=${open}
    >${t("printers.add_agent")}</wt-button
  >`;
}

export function printAgentsTable(
  rows: PrintAgentTableRow[],
  columns: DataTableColumn<PrintAgentTableRow>[],
  loading: boolean,
  readError: TableReadError | undefined,
  add: TemplateResult | typeof nothing,
  openAgent: (agent: PrintAgentRow, opener: HTMLElement) => void,
  refusal: TemplateResult | typeof nothing,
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
    .phoneRow=${printAgentPhoneRow}
    .rowKey=${(a: PrintAgentRow) => a.id}
    .rowHref=${(agent: PrintAgentRow) => printAgentHref(agent.id)}
    .rowClick=${openAgent}
    .rowClickLabel=${(a: PrintAgentRow) => `${t("action.edit")}: ${a.name}`}
    .loading=${loading}
    .loadingMessage=${t("printers.table_loading")}
    .emptyMessage=${t("printers.no_agents")}
    .readError=${readError}
    >${add}${refusal}</wt-data-table
  >`;
}

export const printAgentHref = (id: string) =>
  `/printers/view/agents/agent/${encodePathSegment(id)}`;

export function printAgentEditLink(agent: PrintAgentRow, open: (link: HTMLAnchorElement) => void) {
  return itemEditLink({
    test: `edit-agent-${agent.id}`,
    href: printAgentHref(agent.id),
    disabled: false,
    content: t("action.edit_dialog"),
    open,
  });
}

export function printAgentForm(
  agent: PrintAgentRow,
  options: {
    submitting: boolean;
    beforeClose?: (reason: LeaveReason) => Promise<boolean>;
    close(): void;
    refreshError: TemplateResult | typeof nothing;
    nameError: string;
    changeName(name: string): void;
    error: string;
    cancel(): void;
    saveState: ReturnType<typeof saveActionState>;
    save(): void;
  },
): TemplateResult {
  return html`<wt-modal
    size="compact"
    heading=${t("printers.edit_agent")}
    data-test="edit-agent-modal"
    .open=${true}
    .dismissible=${!options.submitting}
    .beforeClose=${options.beforeClose}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      options.close();
    }}
    @keydown=${(e: KeyboardEvent) => submitOnEnter(e, (e.currentTarget as HTMLElement).querySelector("[data-test=save-agent]"))}
  >
    ${options.refreshError}
    <wt-input
      name="agent-name"
      required
      label=${t("printers.name")}
      .value=${agent.name}
      .invalid=${options.nameError !== ""}
      .error=${options.nameError}
      .disabled=${options.submitting}
      data-test="edit-agent-name"
      @wt-change=${(e: CustomEvent<{ value: string }>) => {
        e.stopPropagation();
        options.changeName(e.detail.value);
      }}
    ></wt-input>
    <p>${t("printers.agent_host")}: ${agent.host ?? t("printers.not_reported")}</p>
    <p>
      ${t("printers.agent_last_heard_from")}: ${printerTime(agent.lastSeenAt, { dayOnly: true })}
    </p>
    <wt-form-actions slot="footer" .error=${options.error}>
      <wt-button
        slot="cancel"
        .disabled=${options.submitting}
        data-test="cancel-edit-agent"
        @click=${options.cancel}
        >${t("action.cancel")}</wt-button
      >
      <wt-button
        variant=${options.saveState.variant}
        data-test="save-agent"
        ?loading=${options.submitting}
        ?disabled=${options.saveState.unchanged || options.submitting || options.nameError !== ""}
        @click=${options.save}
        >${t("action.save")}</wt-button
      >
    </wt-form-actions>
  </wt-modal>`;
}

interface NumbersView {
  label: string;
  choices: string[] | undefined;
  loading: FirstReadView;
  submitting: boolean;
  acceptingChoice: string | null;
  refusal: string | null;
  notice: TemplateResult | typeof nothing;
  accept: (number: string) => void;
  close: () => void;
}

function renderNumbers(view: NumbersView, choices: string[]) {
  return html`<div class="choices" role="group" aria-labelledby="join-match-prompt">
    ${choices.map(
      // `size="lg"`: the number has to be legible across the room, against the agent's setup
      // page — that is the whole job of a two-digit code.
      (number) =>
        html`<wt-button
          variant="secondary"
          size="lg"
          data-choice=${number}
          ?disabled=${view.submitting}
          ?loading=${view.acceptingChoice === number}
          aria-label=${fill("printers.join_choice_label", { number })}
          @click=${() => void view.accept(number)}
          >${number}</wt-button
        >`,
    )}
  </div>`;
}

export function printAgentNumbers(view: NumbersView) {
  const { choices } = view;
  return html`<wt-modal
    class="pairing-dialog"
    size="standard"
    data-test="join-dialog"
    heading=${t("printers.join_dialog_title")}
    .open=${true}
    @wt-close=${view.close}
  >
    <p class="label" data-test="join-dialog-label">${view.label}</p>
    ${
      choices === undefined && view.notice !== nothing
        ? view.notice
        : choices === undefined && view.refusal !== null
          ? nothing
          : html`<p id="join-match-prompt">${t("printers.join_match_prompt")}</p>
              ${choices === undefined ? renderPairNumbersLoading(view.loading) : renderNumbers(view, choices)}`
    }
    <wt-form-actions slot="footer" .error=${bottomMessage(view.refusal)}
      ><wt-button slot="cancel" data-test="join-cancel" @click=${view.close}
        >${t("action.cancel")}</wt-button
      ></wt-form-actions
    >
  </wt-modal>`;
}
