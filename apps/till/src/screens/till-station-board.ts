import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import { localStorageOrNull } from "../state/local-storage.js";
import type { StationChoice } from "../state/station-screen-settings.js";
import {
  stationChoiceSummary,
  watchedStationHeading,
} from "../widgets/kitchen-station-settings.js";
import "./till-pass-screen.js";
import type { StationColour } from "@waitron/shared";
import type {
  KitchenNotice,
  StationPrinterDown,
  StationQueueGroup,
  TillApi,
} from "../api/client.js";
import type { DeviceStationScreen, Station } from "../api/kitchen-api.js";
import { codeMessage } from "../i18n/codes.js";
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
  relatedStations?: ReadonlyMap<string, StationColour | undefined>;
}

interface DeviceBoardHost extends StationBoardHost {
  api: TillApi;
  reload(): Promise<void>;
}

export function renderStationPicker(view: {
  stations: Station[];
  allStations: Station[];
  active: Station | undefined;
  host: DeviceBoardHost;
  queue: StationQueueGroup[];
  notices: KitchenNotice[];
  printersDown: StationPrinterDown[];
  choose(id: string): void;
}): TemplateResult {
  return html` <wt-segmented-control
      class="picker"
      name="station"
      hide-label
      scroll-overflow
      manual-activation
      reselect
      .label=${t("station.pick")}
      .value=${view.active?.id ?? ""}
      .options=${view.stations.map((station) => ({
        value: station.id,
        label: station.open
          ? station.name
          : t("station_today.picker_closed").replace("{station}", () => station.name),
      }))}
      @wt-change=${(event: CustomEvent<{ value: string }>) => view.choose(event.detail.value)}
    ></wt-segmented-control>
    ${renderStationQueue(
      view.host,
      false,
      {
        id: view.active?.id,
        queue: view.queue,
        notices: view.notices,
        printersDown: view.printersDown,
      },
      html`<till-station-today
        slot="lead"
        .api=${view.host.api}
        .station=${view.active}
        .stations=${view.allStations}
        @station-today-changed=${(event: Event) => {
          event.stopPropagation();
          void view.host.reload();
        }}
      ></till-station-today>`,
      view.active?.name ?? "",
    )}`;
}

export const worked = (station: DeviceStation): station is WorkedStation =>
  station.available || station.switchedOff;

const drawsQueue = (station: DeviceStation): station is WorkedStation =>
  station.available ||
  (worked(station) && (station.queue.length > 0 || station.notices.length > 0));

function relatedGroups(groups: StationQueueGroup[], host: StationBoardHost): StationQueueGroup[] {
  const watched = host.relatedStations;
  if (watched === undefined) return groups;
  return groups.map((group) =>
    group.elsewhere === undefined
      ? group
      : {
          ...group,
          elsewhere: group.elsewhere.filter(
            (dish) => dish.stationId !== undefined && watched.has(dish.stationId),
          ),
        },
  );
}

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

export function renderStationDevice(view: {
  choices?: StationChoice[];
  controlled: DeviceStation[];
  watched: string[];
  header?: KitchenHeaderControls;
  merged: boolean;
  live?: TillLiveConnection;
  host: DeviceBoardHost;
  status(showMerge: boolean): TemplateResult;
  watchFailed: boolean;
  failWatch(): void;
  open(opener: HTMLElement): void;
}): { watch: boolean; body: TemplateResult } {
  const { choices, controlled, watched, merged, host } = view;
  const header =
    view.header && choices?.length
      ? {
          ...view.header,
          stations: { summary: stationChoiceSummary(choices), open: view.open },
        }
      : view.header;
  if (controlled.length === 0 && watched.length > 0 && !view.watchFailed) {
    return {
      watch: true,
      body: html`${keyed(
        JSON.stringify(watched),
        html`<till-pass-screen
          monitor
          .deviceMode=${true}
          .api=${host.api}
          .live=${view.live}
          .deviceHeader=${header}
          .deviceName=${watchedStationHeading(choices!)}
          .watchedStationIds=${watched}
          @station-watch-read-failed=${view.failWatch}
        ></till-pass-screen>`,
      )}`,
    };
  }
  const relatedStations =
    choices &&
    new Map(
      choices.flatMap(({ station, role }) =>
        role === "watch" && worked(station) ? [[station.id, station.colour]] : [],
      ),
    );
  return {
    watch: false,
    body: renderDeviceStationBoards(
      controlled,
      merged,
      { ...host, relatedStations },
      view.status,
      header,
    ),
  };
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

const viewKey = (deviceId: string): string => `waitron.stationScreenView.${deviceId}`;

export function rememberedMerged(deviceId: string | undefined): boolean {
  if (deviceId === undefined) return false;
  try {
    return localStorageOrNull()?.getItem(viewKey(deviceId)) === "merged";
  } catch {
    return false;
  }
}

export function rememberMerged(deviceId: string | undefined, merged: boolean): void {
  if (deviceId === undefined) return;
  try {
    localStorageOrNull()?.setItem(viewKey(deviceId), merged ? "merged" : "stacked");
  } catch {
    // The current screen still holds the layout.
  }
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
    .flatMap((station) =>
      relatedGroups(station.queue, host).map((group) => ({ ...group, stationId: station.id })),
    )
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
      .relatedStationColours=${host.relatedStations}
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
    .groups=${relatedGroups(station.queue, host)}
    .notices=${station.notices}
    .relatedStationColours=${host.relatedStations}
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

export function renderStationStatus(view: {
  toggleMerged?: () => void;
  merged: boolean;
  stale: boolean;
  lastGoodAt: Date;
  watchFailed: boolean;
  retryWatch(): void;
  bumpErrorCode?: string;
  reprintErrorCode?: string;
  moveErrorCode?: string;
  acknowledgeError?: { code: string };
}): TemplateResult {
  return html`<div class="actions">
      ${
        view.watchFailed
          ? html`<p class="error" role="alert">${codeMessage("device.unauthorized")}</p>
              <wt-button variant="secondary" @click=${view.retryWatch}
                >${t("server.try_again")}</wt-button
              >`
          : nothing
      }
      ${view.toggleMerged ? renderMergeToggle(view.merged, view.toggleMerged) : nothing}
      <p class="stale" role="status" ?data-stale=${view.stale}>
        ${
          view.stale
            ? html`<till-stale-since .since=${view.lastGoodAt}></till-stale-since>`
            : nothing
        }
      </p>
    </div>
    ${
      view.bumpErrorCode
        ? html`<p class="error" role="alert">${codeMessage(view.bumpErrorCode)}</p>`
        : nothing
    }
    ${
      view.reprintErrorCode
        ? html`<p class="error" role="alert">${codeMessage(view.reprintErrorCode)}</p>`
        : nothing
    }
    ${
      view.moveErrorCode
        ? html`<p class="error" role="alert" data-move-error>${codeMessage(view.moveErrorCode)}</p>`
        : nothing
    }
    ${
      view.acknowledgeError
        ? html`<p class="error" role="alert">
            ${view.acknowledgeError.code === "storage.disk_full" ? codeMessage(view.acknowledgeError.code) : t("station.acknowledge_error")}
          </p>`
        : nothing
    } `;
}
