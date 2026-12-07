import { css } from "lit";
import type { DiscoveredPrinter, PagePrinterEntry, PrintAgentRow } from "../api/printing-api.js";
import type { StringKey } from "../i18n/strings.js";

/** What an office printer's discovery row offers, judged against the venue's page printers. */
export type OfficeRow =
  | { kind: "add"; entry: PagePrinterEntry }
  | { kind: "repoint"; entry: PagePrinterEntry; agentGone: boolean }
  | { kind: "added" }
  | { kind: "refused"; reason: StringKey };

/** One printer found: `device` is the report its row shows, of all the `reports` of it. */
export interface FoundPrinter {
  key: string;
  device: DiscoveredPrinter;
  office: OfficeRow | undefined;
  reports: readonly DiscoveredPrinter[];
}

type Queue = { port: number; resourcePath: string };

const hostOf = (device: DiscoveredPrinter) => device.host?.toLowerCase();
const addressOf = (device: DiscoveredPrinter) => `${hostOf(device)}:${device.port ?? 9100}`;
const queueOf = (device: DiscoveredPrinter) => device.office ?? device.ipp;
const queueKey = (device: DiscoveredPrinter, queue: Queue) =>
  `ipp:${encodeURIComponent(JSON.stringify([hostOf(device), queue.port, queue.resourcePath]))}`;

export function deviceKey(device: DiscoveredPrinter): string {
  const queue = queueOf(device);
  if (device.ippOnly && queue) return queueKey(device, queue);
  return device.localKey ?? addressOf(device);
}

/** One agent's report of one device, where `FoundPrinter.key` spans the agents. */
export function reportKey(device: DiscoveredPrinter): string {
  return `${device.agentId}:${deviceKey(device)}`;
}

const OTHER_AGENT = 2;
const agentRank = ({ active, onThisBox }: PrintAgentRow) =>
  active ? (onThisBox ? 0 : 1) : OTHER_AGENT;

const SHOWN_FIRST: Record<OfficeRow["kind"], number> = { repoint: 0, added: 1, add: 2, refused: 3 };

/**
 * One entry per printer: an A4 printer's queue, any other network printer's address, or one agent's
 * USB or Bluetooth device.
 */
export function foundPrinters(
  devices: readonly DiscoveredPrinter[],
  officeRow: (device: DiscoveredPrinter) => OfficeRow | undefined,
  agents: readonly PrintAgentRow[],
): FoundPrinter[] {
  const ranks = new Map(agents.map((agent) => [agent.id, agentRank(agent)]));
  const reports = devices.map((device) => {
    const office = officeRow(device);
    const queue = office && queueOf(device);
    return {
      device,
      office,
      queue: queue && queueKey(device, queue),
      order: SHOWN_FIRST[office?.kind ?? "add"],
      agent: ranks.get(device.agentId) ?? OTHER_AGENT,
    };
  });
  const heard = reports.filter(({ device }) => device.ipp || device.ippOnly);
  const announced = new Set(heard.map(({ queue }) => queue));
  const queuesAt = (list: typeof reports) =>
    new Map(list.flatMap(({ device, queue }) => (queue ? [[addressOf(device), queue]] : [])));
  const queueAt = queuesAt(reports);
  const announcedAt = queuesAt(heard.filter(({ device }) => !device.ippOnly));
  // An agent that heard no announcement guesses `/ipp/print` (`endpointOf`, apps/print-agent/src/ipp-probe.ts).
  const printerQueue = ({ device, office, queue }: (typeof reports)[number]) => {
    if (!office || (queue && announced.has(queue))) return queue;
    const at = addressOf(device);
    return announcedAt.get(at) ?? queue ?? queueAt.get(at);
  };
  const groups = new Map<string, typeof reports>();
  for (const report of reports) {
    const { device } = report;
    const key =
      device.transport === "network_tcp"
        ? `network:${printerQueue(report) ?? addressOf(device)}`
        : reportKey(device);
    groups.set(key, [...(groups.get(key) ?? []), report]);
  }
  return [...groups].map(([key, group]) => {
    const [shown] = [...group].sort(
      (a, b) =>
        a.order - b.order || a.agent - b.agent || a.device.agentId.localeCompare(b.device.agentId),
    );
    const { device, office } = shown!;
    return { key, device, office, reports: group.map((report) => report.device) };
  });
}

export const discoveryStyles = css`
  wt-modal[data-test="new-printer-modal"]::part(dialog),
  wt-modal[data-test="name-printer-modal"]::part(dialog) {
    height: fit-content;
  }
  wt-data-table[data-test="discovered-table"]::part(table-head) {
    display: none;
  }
  wt-data-table::part(found-printer-cell) {
    vertical-align: middle;
  }
  wt-data-table[data-test="discovered-table"]::part(printer-meta) {
    margin-block-start: var(--wt-space-1);
    font-size: var(--wt-font-size-sm);
  }
  .scan-actions [role="status"] {
    font-size: var(--wt-font-size-sm);
    --wt-spinner-arc: var(--wt-color-primary);
  }
  wt-data-table::part(discovered-details) {
    max-inline-size: min(35vw, 16rem);
    overflow-wrap: anywhere;
  }
  wt-data-table::part(found-printer-name) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
  wt-data-table::part(bluetooth-address) {
    display: inline-block;
    max-inline-size: 100%;
    overflow-wrap: normal;
  }
  wt-data-table::part(discovered-page-printer),
  wt-data-table::part(page-printer-hint) {
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(page-printer-error) {
    display: block;
    max-inline-size: min(28vw, 17rem);
    color: var(--wt-color-danger);
    font-size: var(--wt-font-size-sm);
  }
  wt-data-table::part(page-printer-hint) {
    display: block;
    max-inline-size: min(28vw, 17rem);
    font-size: var(--wt-font-size-sm);
  }
  /* Capped like the name beside it, so a button's label wraps instead of widening a phone's
     list past its screen in a wider font. */
  wt-data-table::part(page-printer-action) {
    display: block;
    max-inline-size: min(40vw, 17rem);
  }

  /* wt-data-table is at least max-content wide, so without a cap these would never wrap, and a
     failure's worded reason would widen the whole list. */
  wt-data-table::part(bluetooth-actions) {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--wt-space-2);
    align-items: center;
    max-inline-size: min(40vw, 17rem);
    /* A button's label stays on one line: the cap gives way to the widest one instead. */
    min-width: min-content;
    white-space: nowrap;
  }
  wt-data-table::part(bluetooth-status) {
    text-align: start;
    white-space: normal;
    overflow-wrap: anywhere;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  wt-data-table::part(bluetooth-problem) {
    color: var(--wt-color-danger);
  }
  wt-data-table::part(bluetooth-progress) {
    display: flex;
    gap: var(--wt-space-2);
    align-items: center;
  }

  .probe-panel {
    margin-block: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
  }
  .probe-panel:not([open])::part(section) {
    padding-block: var(--wt-field-line-width);
  }
  .scan-actions {
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--wt-space-3);
  }
`;
