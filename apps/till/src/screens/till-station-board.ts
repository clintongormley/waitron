import { html, nothing, type TemplateResult } from "lit";
import type {
  KitchenNotice,
  StationPrinterDown,
  StationQueueGroup,
  TillApi,
} from "../api/client.js";
import type { DeviceStationScreen } from "../api/kitchen-api.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { emptiedScreenGuidance, lostSlotLine } from "../kitchen-screen-notice.js";
import type { ColumnState } from "../state/kitchen-columns.js";
import { helpBadge } from "../widgets/help-badge.js";
import {
  kitchenDeviceHeader,
  type KitchenHeaderBoard,
  type KitchenHeaderControls,
} from "../widgets/kitchen-device-header.js";
import type { MergedQueueGroup } from "../widgets/station-queue.js";

type DeviceStation = DeviceStationScreen["stations"][number];
type WorkedStation = Extract<DeviceStation, { queue: StationQueueGroup[] }>;

export interface StationBoardHost {
  canMove(): boolean;
  columnsFor(stationId?: string): ColumnState;
  onToggleColumn(event: Event, stationId?: string): void;
  onOpenColumns(event: Event, stationId: string | undefined, boardName: string): void;
}

interface DeviceBoardHost extends StationBoardHost {
  api: TillApi;
  reload(): Promise<void>;
}

export const worked = (station: DeviceStation): station is WorkedStation =>
  station.available || station.switchedOff;

const drawsQueue = (station: DeviceStation): station is WorkedStation =>
  station.available ||
  (worked(station) && (station.queue.length > 0 || station.notices.length > 0));

export function drawnDeviceStationBoards(
  stations: DeviceStation[],
  merged: boolean,
): (string | undefined)[] {
  const [only] = stations;
  if (!stations.some(drawsQueue)) return [];
  if (stations.length === 1 && only?.available === true) return [only.id];
  if (stations.length > 1 && merged) return [undefined];
  return stations.filter(drawsQueue).map((station) => station.id);
}

export function renderDeviceStationBoards(
  stations: DeviceStation[],
  merged: boolean,
  host: DeviceBoardHost,
  status: (showMerge: boolean) => TemplateResult,
  controls?: KitchenHeaderControls,
): TemplateResult {
  const [only] = stations;
  const several = stations.length > 1;
  const heading = stations.length === 1 && only ? only.name : t("station.title");
  const header = controls && { controls, heading };
  if (stations.length > 0 && !stations.some(drawsQueue))
    return html`${header ? kitchenDeviceHeader(header) : nothing}${status(false)}
    ${stations.map((station) => renderStationUnavailable(station.name))}${emptiedScreenGuidance(false)}`;

  const boardHeader = header && {
    ...header,
    columnsGuide: "kitchen-service.kitchen-screen" as const,
  };
  const boardStatus = status(several);
  if (stations.length === 1 && only?.available === true) {
    return boardHeader
      ? renderStationQueue(
          host,
          true,
          only,
          stationToday(host, only, "station-action"),
          only.name,
          boardHeader,
          boardStatus,
        )
      : html`${boardStatus}${renderStationQueue(host, true, only, named(host, only), only.name)}`;
  }
  if (several && merged) return mergedBody(stations, host, boardStatus, boardHeader);
  return html`${header ? kitchenDeviceHeader(header) : nothing}${boardStatus}
  ${stations.map((station) => deviceSection(host, station))}`;
}

export function renderMergeToggle(merged: boolean, onToggle: () => void): TemplateResult {
  const label = merged ? t("station.view_stacked") : t("station.view_merged");
  return html`<span class="help-anchor"
    ><wt-button class="merge-toggle" data-merge-toggle variant="secondary" @click=${onToggle}
      >${label}</wt-button
    >${helpBadge("help.kitchen.merge", label)}</span
  >`;
}

function mergedBody(
  stations: DeviceStation[],
  host: DeviceBoardHost,
  status: TemplateResult,
  header?: KitchenHeaderBoard,
): TemplateResult {
  const available = stations.filter(
    (station): station is WorkedStation & { available: true } => station.available,
  );
  const drawn = stations.filter(drawsQueue);
  // A stable sort, so two orders queued at the same moment keep their stations' order.
  const queue: MergedQueueGroup[] = drawn
    .flatMap((station) => station.queue.map((group) => ({ ...group, stationId: station.id })))
    .sort((a, b) => Date.parse(a.queuedAt) - Date.parse(b.queuedAt));
  const notices = html`${available.map(
    (station) =>
      html`<section
        class="station-controls"
        data-station-controls=${station.id}
        aria-label=${station.name}
      >
        <h2 class="station-name">${station.name}</h2>
        ${stationToday(host, station)}
      </section>`,
  )}
  ${stations.map((station) =>
    station.available
      ? printersDown(station.printersDown, station.name)
      : html`${renderStationUnavailable(station.name)}${
          drawsQueue(station) ? printersDown(station.printersDown, station.name) : nothing
        }`,
  )}`;
  return html`${header ? nothing : html`${status}${notices}`}
    <till-station-queue
      .groups=${queue}
      .notices=${drawn.flatMap((station) => station.notices)}
      .stationNames=${new Map(drawn.map((station) => [station.id, station.name]))}
      .advanceOnly=${true}
      .canMove=${host.canMove()}
      .columns=${host.columnsFor()}
      .deviceHeader=${header}
      @toggle-column=${(event: Event) => host.onToggleColumn(event)}
      @open-columns=${(event: Event) =>
        host.onOpenColumns(
          event,
          undefined,
          new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(
            drawn.map((station) => station.name),
          ),
        )}
      >${header ? html`<div slot="status">${status}${notices}</div>` : nothing}</till-station-queue
    >`;
}

/** The station's state today, and closing or reopening it for today. */
function stationToday(
  host: DeviceBoardHost,
  station: WorkedStation,
  slot?: "lead" | "station-action",
): TemplateResult {
  const { today } = station;
  return html`<till-station-today
    slot=${slot ?? nothing}
    ?quiet=${slot === "station-action"}
    .api=${host.api}
    .deviceMode=${true}
    .station=${{
      id: station.id,
      name: station.name,
      active: today.why !== "switched_off",
      isDefault: today.isDefault,
      open: today.open,
      byHand: today.byHand,
      sendsTo: today.sendsTo?.id ?? null,
      why: today.why,
    }}
    .stations=${today.sendsTo ? [today.sendsTo] : []}
    @station-today-changed=${(event: Event) => {
      event.stopPropagation();
      void host.reload();
    }}
  ></till-station-today>`;
}

export function renderStationUnavailable(name: string): TemplateResult {
  return html`<p class="unavailable" role="status" data-station-unavailable>
    ${lostSlotLine("station", name)}
  </p>`;
}

function deviceSection(host: DeviceBoardHost, station: DeviceStation): TemplateResult {
  return html`<section
    class="device-station"
    data-device-station=${station.id}
    aria-label=${station.name}
  >
    ${
      station.available
        ? renderStationQueue(host, true, station, named(host, station), station.name)
        : drawsQueue(station)
          ? html`${renderStationUnavailable(station.name)}
            ${renderStationQueue(host, true, station, stationToday(host, station, "lead"), station.name)}`
          : renderStationUnavailable(station.name)
    }
  </section>`;
}

/** Reprint shows in OPERATOR mode only: the reprint route is session-guarded and a device holds no
 * session. */
export function renderStationQueue(
  host: StationBoardHost,
  advanceOnly: boolean,
  station: {
    id: string | undefined;
    queue: StationQueueGroup[];
    notices: KitchenNotice[];
    printersDown: StationPrinterDown[];
  },
  lead: TemplateResult,
  boardName: string,
  header?: KitchenHeaderBoard,
  status?: TemplateResult,
): TemplateResult {
  return html`<till-station-queue
    .groups=${station.queue}
    .notices=${station.notices}
    .stationId=${station.id}
    .advanceOnly=${advanceOnly}
    .showReprint=${!advanceOnly}
    .canMove=${host.canMove()}
    .columns=${host.columnsFor(station.id)}
    .deviceHeader=${header}
    @toggle-column=${(event: Event) => host.onToggleColumn(event, station.id)}
    @open-columns=${(event: Event) => host.onOpenColumns(event, station.id, boardName)}
    >${lead}${status ? html`<div slot="status">${status}</div>` : nothing}${printersDown(station.printersDown, undefined, "status")}</till-station-queue
  >`;
}

/** A station's name and today's control, for its board's header row. */
function named(host: DeviceBoardHost, station: WorkedStation): TemplateResult {
  return html`<h2 class="station-name" slot="lead">${station.name}</h2>
    ${stationToday(host, station, "lead")}`;
}

/** In the merged view each line names its station, since the queue below mixes them. */
function printersDown(
  printers: StationPrinterDown[],
  station?: string,
  slot?: "status",
): TemplateResult[] {
  return printers.map((printer) => {
    const line = fill(t("station.printer_down"), {
      name: printer.printerName,
      time: clockTime(Date.parse(printer.since)),
    });
    return html`<p class="printer-down" role="status" data-printer-down slot=${slot ?? nothing}>
      ${station === undefined ? line : `${station}: ${line}`}
    </p>`;
  });
}
