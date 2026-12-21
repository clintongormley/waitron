import { codeMessage } from "../i18n/codes.js";
import { localRefusals, refusalBox } from "../widgets/refusal-box.js";
import { ref } from "lit/directives/ref.js";
import { markOverflow } from "../widgets/edge-fade.js";
import { repeat } from "lit/directives/repeat.js";
import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { StationChoice, StationLayout } from "../state/station-screen-settings.js";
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
import type { DevicePassBoard, DeviceStationScreen, Station } from "../api/kitchen-api.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { emptiedScreenGuidance, lostSlotLine } from "../kitchen-screen-notice.js";
import type { ColumnState } from "../state/kitchen-columns.js";
import {
  kitchenDeviceHeader,
  type KitchenHeaderBoard,
  type KitchenHeaderControls,
} from "../widgets/kitchen-device-header.js";
import type { MergedQueueGroup } from "../widgets/station-queue.js";
import { kitchenCards, thousandthsToMake } from "../state/kitchen-cards.js";
import { stationWorkLabel } from "../widgets/dish-format.js";
import {
  stationSummary,
  stationTabs,
  type StationTab,
  type TabStation,
} from "../widgets/station-tabs.js";

type DeviceStation = DeviceStationScreen["stations"][number];
type WorkedStation = TabStation;

export interface StationBoardHost {
  textScale?: number;
  canMove(): boolean;
  columnsFor(stationId?: string): ColumnState;
  onToggleColumn(event: Event, stationId?: string): void;
  onOpenColumns(event: Event, stationId: string | undefined, boardName: string): void;
  relatedStations?: ReadonlyMap<string, StationColour | undefined>;
}

export function stationChipFade() {
  let observer: ResizeObserver | undefined;
  return (content?: Element) => {
    observer?.disconnect();
    if (!content) return;
    const row = content.parentElement!;
    observer = new ResizeObserver(() => markOverflow(row));
    observer.observe(row);
    observer.observe(content);
  };
}

export type ChipError = string | { id: string; open: boolean; panel: TemplateResult };

export function currentChipError(error: ChipError | undefined, stations: DeviceStation[]) {
  if (!error || typeof error === "string") return error;
  return stations.some(
    (station) => station.id === error.id && worked(station) && station.today.open === error.open,
  )
    ? error
    : undefined;
}

interface DeviceBoardHost extends StationBoardHost {
  chipFade: ReturnType<typeof stationChipFade>;
  chipError?: ChipError;
  reportChipError?(notice?: ChipError): void;
  api: TillApi;
  reload(): Promise<void>;
}

export function renderStationPicker(view: {
  stations: Station[];
  allStations: Station[];
  active: Station | undefined;
  host: Omit<DeviceBoardHost, "chipFade">;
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

function selectedStation(stations: WorkedStation[], selected?: string): WorkedStation | undefined {
  return stations.find(({ id }) => id === selected) ?? stations[0];
}

export function drawnDeviceStationBoards(
  stations: DeviceStation[],
  layout: StationLayout,
  selected?: string,
): (string | undefined)[] {
  const drawn = stations.filter(drawsQueue);
  if (drawn.length === 0) return [];
  if (stations.length > 1 && layout === "merged") return [undefined];
  return [selectedStation(drawn, selected)!.id];
}

export function renderStationDevice(view: {
  initialWatch?: DevicePassBoard;
  choices?: StationChoice[];
  controlled: DeviceStation[];
  watched: string[];
  header?: KitchenHeaderControls;
  layout: StationLayout;
  selected?: string;
  now: number;
  select(id: string): void;
  live?: TillLiveConnection;
  host: DeviceBoardHost;
  status: TemplateResult;
  open(opener: HTMLElement): void;
}): { watch: boolean; body: TemplateResult } {
  const { choices, controlled, watched, layout, host } = view;
  const header =
    view.header && choices?.length
      ? {
          ...view.header,
          stations: { summary: stationChoiceSummary(choices), open: view.open },
        }
      : view.header;
  if (controlled.length === 0 && watched.length > 0) {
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
          .initialBoard=${view.initialWatch}
          .watchedStationIds=${watched}
        ></till-pass-screen>`,
      )}`,
    };
  }
  const acrossTabs = layout === "tabs" && controlled.filter(drawsQueue).length > 1;
  const relatedStations =
    choices &&
    new Map(
      choices.flatMap(({ station, role }) =>
        worked(station) && (role === "watch" || (acrossTabs && role === "control"))
          ? [[station.id, station.colour]]
          : [],
      ),
    );
  return {
    watch: false,
    body: renderDeviceStationBoards(
      controlled,
      { ...host, relatedStations },
      {
        layout,
        header,
        status: view.status,
        selected: view.selected,
        now: view.now,
        select: view.select,
      },
    ),
  };
}

function renderDeviceStationBoards(
  stations: DeviceStation[],
  host: DeviceBoardHost,
  view: {
    layout: StationLayout;
    header?: KitchenHeaderControls;
    status: TemplateResult;
    selected?: string;
    now: number;
    select(id: string): void;
  },
): TemplateResult {
  const [only] = stations;
  const { status, select, now } = view;
  const heading = stations.length === 1 && only ? only.name : t("station.title");
  const header = view.header && { controls: view.header, heading };
  const drawn = stations.filter(drawsQueue);
  const selected = selectedStation(drawn, view.selected);
  if (!selected)
    return html`${header ? kitchenDeviceHeader(header) : nothing}${status}
    ${stations.map((station) => renderStationUnavailable(station.name))}${stations.length > 0 ? emptiedScreenGuidance(false) : nothing}`;

  const boardHeader = header && {
    ...header,
    columnsGuide: "kitchen-service.kitchen-screen" as const,
  };
  if (stations.length === 1 && only?.available === true) {
    return boardHeader
      ? renderStationQueue(
          host,
          true,
          only,
          stationToday(host, only, "station-action"),
          only.name,
          {
            header: boardHeader,
            status: html`${typeof host.chipError === "object" ? host.chipError.panel : nothing}${status}`,
          },
        )
      : html`${status}${renderStationQueue(host, true, only, named(host, only), only.name)}`;
  }

  const merged = stations.length > 1 && view.layout === "merged";
  const externalHeader = boardHeader !== undefined;
  const headingForColumns = merged ? mergedName(drawn) : selected.name;
  const counted = merged || drawn.length === 1 ? drawn : [];
  const cards = counted.flatMap(({ queue }) => kitchenCards(queue));
  const count = thousandthsToMake(cards);
  return html`${
    boardHeader
      ? html`<div
          @open-columns=${(event: Event) => host.onOpenColumns(event, merged ? undefined : selected.id, headingForColumns)}
        >
          ${kitchenDeviceHeader(
            boardHeader,
            count > 0 ? stationWorkLabel(count) : "",
            merged ? nothing : stationToday(host, selected, "station-action", true),
          )}
        </div>`
      : nothing
  }${
    merged
      ? mergedBody(stations, host, status, externalHeader)
      : tabbedBody(
          stations,
          drawn,
          host,
          status,
          { station: selected, now, externalHeader },
          select,
        )
  }`;
}

function tabbedBody(
  stations: DeviceStation[],
  drawn: WorkedStation[],
  host: DeviceBoardHost,
  status: TemplateResult,
  tab: StationTab,
  select: (id: string) => void,
): TemplateResult {
  const { station } = tab;
  const showTabs = drawn.length > 1;
  const queue = renderStationQueue(
    host,
    true,
    { ...station, notices: drawn.flatMap((entry) => entry.notices), printersDown: [] },
    station.available ? named(host, station) : stationToday(host, station, "lead"),
    station.name,
    {
      status: html`${status}${stationWarnings(stations)}`,
      externalHeader: tab.externalHeader,
      now: showTabs ? tab.now : undefined,
      stationNames: stationNames(drawn),
    },
  );
  return showTabs ? stationTabs(drawn, tab, queue, select) : queue;
}

const mergedName = (stations: WorkedStation[]) =>
  new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(
    stations.map((station) => station.name),
  );

const stationNames = (stations: WorkedStation[]) =>
  new Map(stations.map((station) => [station.id, station.name]));

function stationWarnings(stations: DeviceStation[]): TemplateResult[] {
  return stations.map(
    (station) =>
      html`${station.available ? nothing : renderStationUnavailable(station.name)}${
        drawsQueue(station) ? printersDown(station.printersDown, station.name) : nothing
      }`,
  );
}

function mergedBody(
  stations: DeviceStation[],
  host: DeviceBoardHost,
  status: TemplateResult,
  externalHeader: boolean,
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
  const notices = html`<div
      class="station-controls edge-fade"
      @scroll=${(event: Event) => markOverflow(event.currentTarget as HTMLElement)}
    >
      <div ${ref(host.chipFade)}>
        ${repeat(
          available,
          (station) => station.id,
          (station) => stationToday(host, station, "chip"),
        )}
      </div>
    </div>
    ${typeof host.chipError === "string" ? nothing : host.chipError?.panel}
    ${stationWarnings(stations)}`;
  return html`${externalHeader ? nothing : html`${status}${notices}`}
    <till-station-queue
      .textScale=${host.textScale ?? 1}
      .groups=${queue}
      .notices=${drawn.flatMap((station) => station.notices)}
      .relatedStationColours=${host.relatedStations}
      .stationNames=${stationNames(drawn)}
      .stationColours=${new Map(drawn.map((station) => [station.id, station.colour]))}
      .advanceOnly=${true}
      .canMove=${host.canMove()}
      .columns=${host.columnsFor()}
      .boardHeaderHidden=${externalHeader}
      @toggle-column=${(event: Event) => host.onToggleColumn(event)}
      @open-columns=${(event: Event) => host.onOpenColumns(event, undefined, mergedName(drawn))}
      >${externalHeader ? html`<div slot="status">${status}${notices}</div>` : nothing}</till-station-queue
    >`;
}

/** The station's state today, and closing or reopening it for today. */
function stationToday(
  host: DeviceBoardHost,
  station: WorkedStation,
  slot?: "lead" | "station-action" | "chip",
  nameAction = false,
): TemplateResult {
  const { today } = station;
  return html`<till-station-today
    slot=${nameAction || slot === "chip" ? nothing : (slot ?? nothing)}
    .reportChipError=${slot === "chip" || (slot === "station-action" && !nameAction && today.open) ? (notice?: TemplateResult | string) => host.reportChipError?.(typeof notice === "object" ? { id: station.id, open: today.open, panel: notice } : notice) : undefined}
    .chip=${slot === "chip" ? stationSummary(station) : undefined}
    ?quiet=${slot === "station-action"}
    .nameAction=${nameAction}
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
  options: {
    header?: KitchenHeaderBoard;
    status?: TemplateResult;
    externalHeader?: boolean;
    now?: number;
    stationNames?: ReadonlyMap<string, string>;
  } = {},
): TemplateResult {
  return html`<till-station-queue
    .textScale=${host.textScale ?? 1}
    .groups=${relatedGroups(station.queue, host)}
    .notices=${station.notices}
    .relatedStationColours=${host.relatedStations}
    .stationId=${station.id}
    .advanceOnly=${advanceOnly}
    .showReprint=${!advanceOnly}
    .canMove=${host.canMove()}
    .columns=${host.columnsFor(station.id)}
    .deviceHeader=${options.header}
    .boardHeaderHidden=${options.externalHeader ?? false}
    .now=${options.now}
    .stationNames=${options.stationNames}
    @toggle-column=${(event: Event) => host.onToggleColumn(event, station.id)}
    @open-columns=${(event: Event) => host.onOpenColumns(event, station.id, boardName)}
    >${options.externalHeader ? nothing : lead}${options.status ? html`<div slot="status">${options.status}</div>` : nothing}${printersDown(station.printersDown, undefined, "status")}</till-station-queue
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

type StationError =
  "chipError" | "bumpErrorCode" | "reprintErrorCode" | "moveErrorCode" | "acknowledgeError";
export function renderStationStatus(view: {
  stale: boolean;
  lastGoodAt: Date;
  chipError?: string;
  bumpErrorCode?: string;
  reprintErrorCode?: string;
  moveErrorCode?: string;
  acknowledgeError?: { code: string };
  resting: () => HTMLElement;
  clear: (key: StationError) => void;
}): TemplateResult {
  const box = (key: StationError, said: string) =>
    refusalBox({ action: key, said, close: () => view.clear(key) }, view);
  return html`<div class="actions">
      <p class="stale" role="status" ?data-stale=${view.stale}>
        ${
          view.stale
            ? html`<till-stale-since .since=${view.lastGoodAt}></till-stale-since>`
            : nothing
        }
      </p>
    </div>
    ${localRefusals(
      view.chipError ? box("chipError", codeMessage(view.chipError)) : nothing,
      view.bumpErrorCode
        ? box(
            "bumpErrorCode",
            view.bumpErrorCode === "storage.disk_full"
              ? codeMessage(view.bumpErrorCode)
              : [
                    "ticket.invalid_transition",
                    "ticket_item.not_found",
                    "device.forbidden_station",
                  ].includes(view.bumpErrorCode)
                ? t("station.order_changed")
                : t("first_read.failed"),
          )
        : nothing,
      view.reprintErrorCode ? box("reprintErrorCode", codeMessage(view.reprintErrorCode)) : nothing,
      view.moveErrorCode ? box("moveErrorCode", codeMessage(view.moveErrorCode)) : nothing,
      view.acknowledgeError
        ? box(
            "acknowledgeError",
            view.acknowledgeError.code === "storage.disk_full"
              ? codeMessage(view.acknowledgeError.code)
              : t("station.acknowledge_error"),
          )
        : nothing,
    )}`;
}
