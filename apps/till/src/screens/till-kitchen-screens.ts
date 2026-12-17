import { html, nothing, type TemplateResult } from "lit";
import { readSetting, writeSetting } from "../state/local-storage.js";
import type { BoardSize } from "../widgets/kitchen-device-header.js";
import { keyed } from "lit/directives/keyed.js";
import { followVenueTheme } from "@waitron/ui";
import type { TillApi } from "../api/client.js";
import type { DevicePassBoard, DeviceStationScreen } from "../api/kitchen-api.js";
import type { KitchenScreenKind, ResolvedKitchenScreen } from "../api/device-session-api.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { CapabilityFlag } from "../layout.js";
import { MenuStatePoll } from "../state/menu-state-poll.js";
import {
  type KitchenScreenNotice,
  kitchenDisplayScreen,
  kitchenScreenSwitchedText,
} from "../kitchen-screen-notice.js";

interface KitchenHost {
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
export class TillKitchenScreens {
  constructor(private readonly host: KitchenHost) {}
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
  #kitchenScreenSwitched?: KitchenScreenKind;
  private get kitchenScreenSwitched() {
    return this.#kitchenScreenSwitched;
  }
  private set kitchenScreenSwitched(value: KitchenScreenKind | undefined) {
    if (this.#kitchenScreenSwitched === value) return;
    this.#kitchenScreenSwitched = value;
    this.host.requestUpdate();
  }
  #switchedTimer?: ReturnType<typeof setTimeout>;
  clearTimer() {
    clearTimeout(this.#switchedTimer);
  }
  reset() {
    this.initialDeviceStation = undefined;
    this.initialDevicePass = undefined;
    this.initialDevicePassMonitor = undefined;
    this.kitchenScreenNotice = undefined;
    this.kitchenScreenSwitched = undefined;
    this.clearTimer();
  }
  /** A kitchen screen in device mode reads no zone; only its tick runs, to follow the setup. */
  readonly poll = new MenuStatePoll({
    live: () => this.host.live(),
    onTick: async (signal) => {
      const hash = this.host.themeHash();
      if (hash !== undefined) followVenueTheme(hash);
      await this.host.followSetup(signal).catch((error: unknown) => {
        if (
          !signal.aborted &&
          (error as { code?: string } | undefined)?.code === "device.unauthorized"
        )
          this.poll.stop();
      });
    },
    read: (zoneId, signal) => this.host.api().menuState(zoneId, { signal }),
    zones: () => [],
    onState: () => undefined,
  });
  sayIfSwitched(from: KitchenScreenKind | undefined): void {
    const now = this.initialDeviceStation
      ? "station"
      : this.initialDevicePass
        ? "pass"
        : this.initialDevicePassMonitor
          ? "pass_monitor"
          : undefined;
    if (from === undefined || now === undefined || now === from) return;
    this.kitchenScreenSwitched = now;
    this.#switchedTimer = setTimeout(() => (this.kitchenScreenSwitched = undefined), 10_000);
  }

  async readKitchenScreen(screens: readonly ResolvedKitchenScreen[]): Promise<() => void> {
    const screen = kitchenDisplayScreen(screens);
    if (screen.kind === "station") {
      const board = await this.host.api().getDeviceStationScreen();
      return () => (this.initialDeviceStation = board);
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
    return html`
      ${this.kitchenScreenSwitched === undefined ? nothing : html`<p class="switched" role="status" data-screen-switched>${kitchenScreenSwitchedText(this.kitchenScreenSwitched)}</p>`}
      ${this.#kitchenBoard()}
    `;
  }
  #sizeKey: string | null = null;
  #size: BoardSize = "normal";
  #kitchenBoard(): TemplateResult {
    if (this.kitchenScreenNotice !== undefined)
      return html`<till-kitchen-screen-notice
        class="kitchen-screen"
        role="status"
        .api=${this.host.api()}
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
          size: this.#size,
          pickSize: (size: BoardSize) => {
            this.#size = size;
            writeSetting(key, size);
            this.host.requestUpdate();
          },
          loadLocales: this.host.loadLocales,
          canChooseDevice: this.host.canChooseKitchenDevice(),
          account: {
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
      embedded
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
