import { StationScreenSettings, stationIds } from "../state/station-screen-settings.js";
import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { readSetting, writeSetting } from "../state/local-storage.js";
import type { BoardSize } from "../widgets/kitchen-device-header.js";
import { createRef, ref } from "lit/directives/ref.js";
import { keyed } from "lit/directives/keyed.js";
import { followVenueTheme, TickingClock } from "@waitron/ui";
import type { TillApi } from "../api/client.js";
import type { DevicePassBoard, DeviceStationScreen } from "../api/kitchen-api.js";
import type {
  DeviceIdentity,
  ScreenSlot,
  KitchenScreenKind,
  ResolvedKitchenScreen,
} from "../api/device-session-api.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { CapabilityFlag } from "../layout.js";
import { MenuStatePoll } from "../state/menu-state-poll.js";
import {
  type KitchenScreenNotice,
  kitchenDisplayScreen,
  kitchenSwitchText,
} from "../kitchen-screen-notice.js";

function boardKey(identity: DeviceIdentity) {
  const screen = identity.kitchenScreens[0];
  const slots = (rows: ScreenSlot[] | null) =>
    rows
      ?.map(({ id, name, available }) => [id, name, available] as const)
      .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([
    identity.formFactor,
    identity.profileId,
    screen?.kind,
    screen?.available,
    screen?.showNonPassStations,
    screen && slots(screen.stations),
    screen && slots(screen.zones),
  ]);
}

interface KitchenHost {
  app: import("lit").ReactiveControllerHost;
  changed(): void;
  revoked(): void;
  api(): TillApi;
  live(): TillLiveConnection | undefined;
  deviceId(): string | undefined;
  deviceMode(): boolean;
  deviceName(): string | undefined;
  capabilities(): readonly CapabilityFlag[];
  serverOrigin(): string;
  clockingAvailable(): boolean;
  sayDone(words: string): void;
  followSetup(signal: AbortSignal): Promise<void>;
  themeHash(): string | undefined;
  canChooseKitchenDevice(): boolean;
  loadLocales(): Promise<Awaited<ReturnType<TillApi["getLocales"]>>["locales"]>;
  kitchenBackKey<K extends "station.back" | "expo.back">(
    key: K,
  ): K | "action.back_to_floor" | "action.back";
  requestUpdate(): void;
}
/** The first `tag` in `host`'s shadow tree, once each Lit host on the way has drawn. */
async function drawnDeep(host: Element, tag: string): Promise<Element | undefined> {
  if ("updateComplete" in host) await (host as LitElement).updateComplete;
  const root = host.shadowRoot;
  const found = root?.querySelector(tag);
  if (!root || found) return found ?? undefined;
  for (const child of root.querySelectorAll("*")) {
    const deep = child.shadowRoot ? await drawnDeep(child, tag) : undefined;
    if (deep) return deep;
  }
  return undefined;
}

export class TillKitchenScreens {
  readonly #clock: TickingClock;
  #checks?: AbortController;

  constructor(private readonly host: KitchenHost) {
    this.#clock = new TickingClock(host.app, 3000, undefined, {
      startOnConnect: false,
      onTick: () => void this.#check(),
    });
  }

  #key = "";
  #request = 0;
  #applied = 0;
  #start(identity: DeviceIdentity) {
    this.#key = boardKey(identity);
    this.#checks = new AbortController();
    this.#clock.start();
    this.#poll.start();
  }

  stop() {
    this.#checks?.abort();
    this.#clock.stop();
    this.#poll.stop();
  }

  async #check() {
    const signal = AbortSignal.any([this.#checks!.signal, AbortSignal.timeout(5000)]);
    const request = ++this.#request;
    let identity: DeviceIdentity;
    try {
      identity = await this.host.api().getDeviceIdentity({ signal, passive: true });
    } catch (error) {
      if (
        !signal.aborted &&
        request > this.#applied &&
        (error as { code?: string } | null)?.code === "device.unauthorized"
      )
        this.host.revoked();
      return;
    }
    if (signal.aborted || request < this.#applied) return;
    this.#applied = request;
    if (boardKey(identity) !== this.#key) this.host.changed();
  }
  /** Kitchen startup's Try again on the lock screen. When it held focus and the board replaces the
   * lock screen, focus that fell to the page goes to the board's heading. */
  async retryFromLock(app: LitElement, boot: () => Promise<void>): Promise<void> {
    const lock = app.renderRoot.querySelector("till-lock-screen");
    const focused = lock !== null && composedContains(lock, deepActiveElement());
    await boot();
    if (!focused) return;
    await app.updateComplete;
    if (lock.isConnected) return;
    const heading = (await drawnDeep(app, "till-kitchen-device-header"))?.shadowRoot?.querySelector(
      "h1",
    );
    const active = deepActiveElement();
    if (heading && (active === null || active === document.body)) focusAsHeading(heading);
  }
  #initialDeviceStation?: DeviceStationScreen;
  get initialDeviceStation() {
    return this.#initialDeviceStation;
  }
  set initialDeviceStation(value: DeviceStationScreen | undefined) {
    if (this.#initialDeviceStation === value) return;
    this.#initialDeviceStation = value;
    this.host.requestUpdate();
  }
  #initialDevicePass?: DevicePassBoard;
  get initialDevicePass() {
    return this.#initialDevicePass;
  }
  set initialDevicePass(value: DevicePassBoard | undefined) {
    if (this.#initialDevicePass === value) return;
    this.#initialDevicePass = value;
    this.host.requestUpdate();
  }
  #initialDevicePassMonitor?: DevicePassBoard;
  private get initialDevicePassMonitor() {
    return this.#initialDevicePassMonitor;
  }
  private set initialDevicePassMonitor(value: DevicePassBoard | undefined) {
    if (this.#initialDevicePassMonitor === value) return;
    this.#initialDevicePassMonitor = value;
    this.host.requestUpdate();
  }
  #kitchenScreenNotice?: KitchenScreenNotice;
  get kitchenScreenNotice() {
    return this.#kitchenScreenNotice;
  }
  set kitchenScreenNotice(value: KitchenScreenNotice | undefined) {
    if (this.#kitchenScreenNotice === value) return;
    this.#kitchenScreenNotice = value;
    this.host.requestUpdate();
  }
  #keeping = false;
  #target?: KitchenScreenKind;
  #watch?: DevicePassBoard;
  #generation = 0;
  get hasBoard() {
    return !!(this.initialDeviceStation || this.initialDevicePass || this.initialDevicePassMonitor);
  }
  keepBoard(keep: boolean) {
    if (!keep && !this.#keeping) return;
    this.#keeping = keep;
    this.#target = undefined;
    this.host.requestUpdate();
  }
  reset() {
    this.initialDeviceStation = undefined;
    this.initialDevicePass = undefined;
    this.initialDevicePassMonitor = undefined;
    this.kitchenScreenNotice = undefined;
    this.#watch = undefined;
    this.#generation++;
    this.keepBoard(false);
  }
  /** A kitchen screen in device mode reads no zone; only its tick runs, to follow the setup. */
  readonly #poll = new MenuStatePoll({
    live: () => this.host.live(),
    onTick: async (signal) => {
      const hash = this.host.themeHash();
      if (hash !== undefined) followVenueTheme(hash);
      await this.host.followSetup(signal).catch((error: unknown) => {
        if (
          !signal.aborted &&
          (error as { code?: string } | undefined)?.code === "device.unauthorized"
        )
          this.#poll.stop();
      });
    },
    read: (zoneId, signal) => this.host.api().menuState(zoneId, { signal }),
    zones: () => [],
    onState: () => undefined,
  });
  readonly #station = createRef<HTMLElement>();
  #switchTo(kind: KitchenScreenKind) {
    if (!this.#keeping) return;
    const watch = this.#station.value?.shadowRoot?.querySelector("till-pass-screen");
    const monitor = this.initialDevicePassMonitor || watch;
    const current = this.initialDevicePass ? "pass" : monitor ? "pass_monitor" : "station";
    const gainedControl =
      !this.initialDeviceStation?.canControl && this.host.capabilities().includes("prepare-orders");
    const sameWatch = monitor && kind === "station" && !gainedControl;
    this.#target = kind === current || sameWatch ? undefined : kind;
    this.host.requestUpdate();
  }

  async readKitchenScreen(identity: DeviceIdentity, overtaken: () => boolean) {
    let show: () => void;
    try {
      show = await this.#readBoard(identity.kitchenScreens, overtaken);
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== "device.unauthorized") throw error;
      identity = await this.host.api().getDeviceIdentity();
      if (overtaken()) return;
      show = await this.#readBoard(identity.kitchenScreens, overtaken);
    }
    if (overtaken()) return;
    this.reset();
    show();
    this.#start(identity);
  }

  async #readBoard(
    screens: readonly ResolvedKitchenScreen[],
    overtaken: () => boolean,
  ): Promise<() => void> {
    const screen = kitchenDisplayScreen(screens);
    if (screen.kind !== "notice") this.#switchTo(screen.kind);
    if (screen.kind === "station") {
      const board = await this.host.api().getDeviceStationScreen();
      const deviceId = this.host.deviceId();
      const venueId = this.host.serverOrigin();
      let watch: DevicePassBoard | undefined;
      if (!overtaken() && this.#keeping && board.canControl !== undefined) {
        const choices = new StationScreenSettings().resolve(
          deviceId && venueId ? { deviceId, venueId, screen: "station" } : null,
          board.stations,
          board.canControl,
        );
        const ids = stationIds(choices, "watch");
        if (ids.length && !stationIds(choices, "control").length) {
          this.#switchTo("pass_monitor");
          try {
            watch = await this.host.api().getDeviceStationWatchBoard(ids);
          } catch (error) {
            // Without a snapshot the watch board owns the first read and its stale warning.
            if ((error as { code?: string } | null)?.code === "device.unauthorized") throw error;
          }
        }
      }
      return () => {
        this.#watch = watch;
        this.initialDeviceStation = board;
      };
    }
    if (screen.kind === "pass") {
      const board = await this.host.api().getDevicePassBoard();
      return () => (this.initialDevicePass = board);
    }
    if (screen.kind === "pass_monitor") {
      const board = await this.host.api().getDevicePassMonitorBoard();
      return () => (this.initialDevicePassMonitor = board);
    }
    return () => (this.kitchenScreenNotice = screen.notice);
  }

  embedded(): TemplateResult {
    const switching = this.#target && kitchenSwitchText(this.#target);
    return html`
      ${switching ? html`<span data-switch-status role="status">${switching}</span>` : nothing}
      ${keyed(this.#generation, this.#kitchenBoard(switching))}
    `;
  }
  #sizeKey: string | null = null;
  #size: BoardSize = "normal";
  #kitchenBoard(switching?: string): TemplateResult {
    if (this.kitchenScreenNotice !== undefined)
      return html`<till-kitchen-screen-notice
        class="kitchen-screen"
        role="status"
        .notice=${this.kitchenScreenNotice}
      ></till-kitchen-screen-notice>`;
    const id = this.host.deviceId();
    const key = id ? `waitron.kitchenTextSize.${id}` : null;
    if (key !== this.#sizeKey) {
      this.#sizeKey = key;
      const saved = readSetting(key);
      this.#size = saved === "large" || saved === "extra" ? saved : "normal";
    }
    const header = this.host.deviceMode()
      ? {
          switching,
          size: this.#size,
          pickSize: (size: BoardSize) => {
            this.#size = size;
            writeSetting(key, size);
            this.host.requestUpdate();
          },
          loadLocales: this.host.loadLocales,
          canChooseDevice: this.host.canChooseKitchenDevice(),
          account: {
            live: this.host.live(),
            api: this.host.api(),
            clockingAvailable: this.host.clockingAvailable(),
            sayDone: (words: string) => this.host.sayDone(words),
          },
        }
      : undefined;
    const monitor = this.initialDevicePassMonitor !== undefined;
    const passBoard = this.initialDevicePassMonitor ?? this.initialDevicePass;
    if (passBoard)
      return html`${keyed(
        monitor,
        html`<till-pass-screen
          embedded
          ?inert=${this.#keeping}
          .monitor=${monitor}
          .deviceHeader=${header}
          .live=${this.host.live()}
          .api=${this.host.api()}
          .runsPass=${!monitor && this.host.capabilities().includes("run-the-pass") && this.host.capabilities().includes("prepare-orders")}
          .deviceMode=${this.host.deviceMode()}
          .deviceName=${this.host.deviceName()}
          .deviceId=${this.host.deviceId()}
          .serverOrigin=${this.host.serverOrigin()}
          .initialBoard=${passBoard}
          @pass-board-snapshot=${(event: CustomEvent<DevicePassBoard>) => {
            if (monitor) this.initialDevicePassMonitor = event.detail;
            else this.initialDevicePass = event.detail;
          }}
        ></till-pass-screen>`,
      )}`;
    return html`<till-station-screen
      ${ref(this.#station)}
      embedded
      ?inert=${this.#keeping}
      .initialWatch=${this.#watch}
      .deviceHeader=${header}
      .live=${this.host.live()}
      .api=${this.host.api()}
      .deviceMode=${this.host.deviceMode()}
      .initialDeviceStation=${this.initialDeviceStation}
      .deviceId=${this.host.deviceId()}
      .serverOrigin=${this.host.serverOrigin()}
      .canMoveStation=${this.host.capabilities().includes("take-orders")}
    ></till-station-screen>`;
  }
  station(): TemplateResult {
    return html`<till-station-screen
      slot="drill"
      .live=${this.host.live()}
      .api=${this.host.api()}
      .backKey=${this.host.kitchenBackKey("station.back")}
      .canMoveStation=${this.host.capabilities().includes("take-orders")}
      .canEditKitchenNote=${this.host.capabilities().includes("take-orders")}
      .deviceMode=${this.host.deviceMode()}
      .initialDeviceStation=${this.initialDeviceStation}
      .deviceId=${this.host.deviceId()}
      .serverOrigin=${this.host.serverOrigin()}
    ></till-station-screen>`;
  }
  expo(): TemplateResult {
    return html`<till-pass-screen
      slot="drill"
      .live=${this.host.live()}
      .api=${this.host.api()}
      .backKey=${this.host.kitchenBackKey("expo.back")}
      .runsPass=${this.host.capabilities().includes("run-the-pass")}
      .deviceId=${this.host.deviceId()}
      .serverOrigin=${this.host.serverOrigin()}
    ></till-pass-screen>`;
  }
}
