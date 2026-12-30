import { html, nothing, type PropertyValues } from "lit";
import { leaveCoordinatorFor } from "@waitron/ui";
import type { TillApp } from "./till-app.js";
import type { TillApi } from "./api/client.js";
import { LIVE_STREAM_KINDS, type DeviceKind } from "./layout.js";
import { resendUnanswered } from "./state/draft-sync.js";
import { mainServerStripFor } from "./widgets/main-server-notice.js";
import { watchMakeNow } from "./state/make-now-controller.js";
import { updateBanner } from "./widgets/page-notices.js";
import { TillLiveConnection, TILL_LIVE_TYPES } from "./api/live-connection.js";
import { queuedLiveRefresh } from "./state/live-gate.js";
import { diag } from "./diagnostics.js";
import { MAIN_SILENT_MS, type ServerRouter } from "./api/server-router.js";
import type { HoldReloadDetail } from "./screens/till-station-screen.js";

type Host = Pick<
  TillApp,
  "api" | "router" | "reload" | "navigate" | "isConnected" | "requestUpdate" | "cloudEmergency"
> &
  HTMLElement;

interface Options {
  resetSession(): void;
  reconcile(): void;
  updateAvailable(): boolean;
  setUpdateAvailable(value: boolean): void;
  spareSwitchBusy(): boolean;
  setSpareSwitchBusy(value: boolean): void;
  cloudEmergencyBusy(): boolean;
  setCloudEmergencyBusy(value: boolean): void;
  cloudEmergencyOpen(): boolean;
  setCloudEmergencyOpen(value: boolean): void;
  setMainServerRefused(value: boolean): void;
  setCloudEmergencyRefused(value: boolean): void;
  onSalesWait(): void;
  lostConnection(): void;
  atFrontDoor(): boolean;
  busyForReload(): boolean;
  paymentRunning(): boolean;
  onDeviceUnauthorized(): Promise<void>;
  refreshMakeNow(): Promise<void>;
  draftReadDone(): Promise<void> | undefined;
  refreshDraft(): Promise<void>;
  rereadBills(): Promise<void>;
  rereadOrder(): Promise<void>;
  watchPrint(live: TillLiveConnection): void;
  stopPrint(): void;
  refreshDelivery(live: TillLiveConnection): Promise<void>;
}

export class TillBoxConnection {
  constructor(
    private readonly host: Host,
    private readonly options: Options,
  ) {}

  /** A newer build was seen and the box's state read after it; what to do waits until the box
   * serves this till again. */
  #newBuild = false;

  readonly onBuildChanged = (): void => void this.#confirmNewBuild();

  /** The response naming the new build may be a reset box's setup page, which the router has not
   * read yet: its round, or a new one, reads the box's state before anything is decided. */
  async #confirmNewBuild(): Promise<void> {
    await this.host.router?.probeNow();
    if (!this.host.isConnected) return;
    this.#newBuild = true;
    this.#decideReload();
  }

  #decideReload(): void {
    if (!this.#newBuild || this.options.updateAvailable() || !this.#boxServesTill()) return;
    if (this.options.busyForReload()) {
      this.options.setUpdateAvailable(true);
      return;
    }
    this.#newBuild = false;
    this.host.reload();
  }

  #venueChanged = false;

  /** This page was filled in for another venue: it goes at once, asking and awaiting nothing. */
  readonly #onVenueChanged = (): void => {
    if (this.#venueChanged) return;
    this.#venueChanged = true;
    leaveCoordinatorFor(this.host)?.forceReset();
    this.host.reload();
  };

  /** A box in setup mode, or one refusing this device, has its own screen, which a reload would
   * leave and the bar would cover. */
  #boxServesTill(): boolean {
    return !(this.host.router?.waiting ?? false) && !this.options.atFrontDoor();
  }
  /** Even a reload the operator asked for waits for these; their screens may already be gone. */
  requestsOut(): boolean {
    return this.options.paymentRunning() || this.#reloadHolds > 0;
  }

  #reloadAsked = false;

  #onReloadPressed(): void {
    this.#reloadAsked = true;
    this.#reloadWhenSettled();
  }

  /** A press waiting for requests is dropped once the box stops serving this till or the till is
   * used again: either changes what the operator agreed to lose. The bar stays to be pressed again.
   * Taking the till off the page drops it too (`disconnectedCallback`). */
  #reloadWhenSettled(): void {
    if (!this.#reloadAsked) return;
    if (!this.#boxServesTill()) {
      this.#reloadAsked = false;
      return;
    }
    if (this.requestsOut()) return;
    this.#reloadAsked = false;
    this.host.reload();
  }

  /** An in-flight write keeps its reload hold until its request settles. */
  #reloadHolds = 0;

  async holdingReload<T>(work: () => Promise<T>): Promise<T> {
    this.#reloadHolds++;
    try {
      return await work();
    } finally {
      this.#reloadHolds--;
      this.options.reconcile();
      this.#reloadWhenSettled();
    }
  }

  readonly onHoldReload = (event: Event): void => {
    const { until } = (event as CustomEvent<HoldReloadDetail>).detail;
    void this.holdingReload(() => until.catch(() => undefined));
  };

  resend<T>(
    send: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
    onUnanswered?: () => void,
  ): Promise<T> {
    return this.holdingReload(() => resendUnanswered(send, signal, live, onUnanswered));
  }
  live?: TillLiveConnection;
  #liveApi?: TillApi;
  #liveKind?: DeviceKind;
  #billDraftLive?: { stop(): void };
  #tableOrderLive?: { stop(): void };
  #deliveryLive?: { stop(): void };
  #makeNowLive?: { stop(): void };
  readonly #routerLive = () => this.host.router?.setLive(this.live?.up ?? false);
  readonly #pauseLive = () => {
    this.live?.stop();
    this.#routerLive();
  };
  readonly resumeLive = () => this.live?.start();
  readonly onPageHide = () => {
    this.#invalidateSpareSwitch();
    this.#closeCloudEmergency();
    this.#pauseLive();
  };
  /** `router` can be set after `connectedCallback`, so both it and `willUpdate` subscribe; a doubled
   * `server-changed` would boot twice. */
  #subscribedRouter?: ServerRouter;

  /**
   * The login session belonged to the server just left, so the operator is dropped locally and boot
   * re-runs against the new one. The working order stays in memory.
   */
  readonly #onServerChanged = (event: Event): void => {
    const { from, to } = (event as CustomEvent<{ from: string; to: string }>).detail;
    diag.record("info", "server-switch", { from, to });
    this.#invalidateSpareSwitch();
    this.host.cloudEmergency = undefined;
    this.#closeCloudEmergency();
    this.options.resetSession();
  };

  #refused = false;
  readonly #onServerState = (): void => {
    const refused = this.host.router?.refusesNewRequests ?? false;
    if (this.#refused && !refused && this.#liveKind === "kds_station") {
      this.live?.dispatchEvent(
        new CustomEvent("change", { detail: { types: TILL_LIVE_TYPES.station } }),
      );
    }
    this.#refused = refused;
    if (this.host.router?.noBoxAnswering) this.options.lostConnection();
    this.#watchMainSilence();
    if (this.mainServerStrip() === undefined) {
      this.options.setMainServerRefused(false);
      if (this.options.spareSwitchBusy()) this.#invalidateSpareSwitch();
      this.#closeCloudEmergency();
    }
    this.host.requestUpdate();
    this.#decideReload();
  };
  #mainSilentTimer: ReturnType<typeof setTimeout> | undefined;
  /** A switch attempt belongs to this page, router and outage. */
  #switchGeneration = 0;

  #invalidateSpareSwitch(): void {
    this.#switchGeneration++;
    this.options.setSpareSwitchBusy(false);
  }

  mainServerStrip(): ReturnType<typeof mainServerStripFor> {
    return mainServerStripFor(this.host.router, this.host.cloudEmergency !== undefined);
  }

  #watchMainSilence(): void {
    clearTimeout(this.#mainSilentTimer);
    this.#mainSilentTimer = undefined;
    const since = this.host.router?.mainSilentSince ?? null;
    if (
      since === null ||
      (this.host.router?.spare === undefined && this.host.cloudEmergency === undefined)
    )
      return;
    const left = MAIN_SILENT_MS - (Date.now() - since);
    if (left > 0)
      this.#mainSilentTimer = setTimeout(() => {
        this.#mainSilentTimer = undefined;
        this.host.requestUpdate();
      }, left);
  }

  /** The spare's page takes over only while the main server stays silent to one more probe. */
  async onSwitchToSpare(): Promise<void> {
    const router = this.host.router;
    if (router === undefined || this.options.spareSwitchBusy()) return;
    const generation = this.#switchGeneration;
    this.options.setSpareSwitchBusy(true);
    const mainAnswered = await router.probeMain();
    if (generation !== this.#switchGeneration) return;
    this.options.setSpareSwitchBusy(false);
    const spare = router.spare;
    if (mainAnswered || spare?.answering !== true) {
      this.options.setMainServerRefused(mainAnswered);
      return;
    }
    const url = new URL("/handover/emergency", spare.url);
    url.searchParams.set("back", location.href);
    this.host.navigate(url.href);
  }

  #closeCloudEmergency(): void {
    this.options.setCloudEmergencyOpen(false);
    this.options.setCloudEmergencyBusy(false);
    this.options.setCloudEmergencyRefused(false);
  }

  async onStartInCloud(): Promise<void> {
    const router = this.host.router;
    const entrance = this.host.cloudEmergency;
    if (
      !router ||
      !entrance ||
      this.options.cloudEmergencyBusy() ||
      this.mainServerStrip() === undefined
    )
      return;
    const generation = this.#switchGeneration;
    const current = () =>
      generation === this.#switchGeneration && entrance === this.host.cloudEmergency;
    this.options.setCloudEmergencyBusy(true);
    this.options.setCloudEmergencyRefused(false);
    try {
      const answered = await router.probeEmergencyMain();
      if (!current()) return;
      if (answered) this.options.setCloudEmergencyRefused(true);
      else if (this.mainServerStrip() !== undefined) this.options.setCloudEmergencyOpen(true);
    } finally {
      if (current()) this.options.setCloudEmergencyBusy(false);
    }
  }

  subscribeRouter(): void {
    if (this.#subscribedRouter === this.host.router) return;
    this.detach();
    this.host.router?.addEventListener("server-changed", this.#onServerChanged);
    this.host.router?.addEventListener("state-changed", this.#onServerState);
    this.host.router?.addEventListener("sales-wait-changed", this.options.onSalesWait);
    this.#subscribedRouter = this.host.router;
    this.#refused = this.host.router?.refusesNewRequests ?? false;
    if (this.host.router) this.host.router.kitchenDisplay = this.#liveKind === "kds_station";
    this.#watchMainSilence();
  }

  detach(): void {
    this.#invalidateSpareSwitch();
    this.#closeCloudEmergency();
    clearTimeout(this.#mainSilentTimer);
    this.#mainSilentTimer = undefined;
    this.#subscribedRouter?.removeEventListener("server-changed", this.#onServerChanged);
    this.#subscribedRouter?.removeEventListener("state-changed", this.#onServerState);
    this.#subscribedRouter?.removeEventListener("sales-wait-changed", this.options.onSalesWait);
    if (this.#subscribedRouter) this.#subscribedRouter.kitchenDisplay = false;
    this.#subscribedRouter = undefined;
  }

  cancelReload(): void {
    this.#reloadAsked = false;
  }

  willUpdate(changed: PropertyValues): void {
    // `router` may be assigned after `connectedCallback`.
    if (changed.has("router")) this.subscribeRouter();
    if (changed.has("api")) this.host.api.onVenueChanged?.(this.#onVenueChanged);
    if (changed.has("cloudEmergency")) {
      this.#watchMainSilence();
      this.#closeCloudEmergency();
    }
    if (changed.has("frontDoor")) this.#decideReload();
    // `submitting`, `parking`, `placing` and `cardAttemptsOver` are state, so a request that settles
    // comes through here.
    this.#reloadWhenSettled();
  }

  startLive(
    kind: DeviceKind | undefined,
    previousDeviceId: string | undefined,
    deviceId: string,
  ): void {
    if (this.host.router) this.host.router.kitchenDisplay = kind === "kds_station";
    if (kind !== undefined && LIVE_STREAM_KINDS.includes(kind)) {
      if (
        this.live === undefined ||
        this.#liveKind !== kind ||
        previousDeviceId !== deviceId ||
        this.#liveApi !== this.host.api
      ) {
        this.#pauseLive();
        const api = this.host.api;
        this.#liveKind = kind;
        this.#liveApi = api;
        this.live = new TillLiveConnection({
          read: (types, onEvent, signal) => api.readLiveEvents(types, onEvent, { signal }),
        });
        this.live.addEventListener("up", this.#routerLive);
        this.live.addEventListener("down", this.#routerLive);
        this.live.addEventListener("unauthorized", () => void this.options.onDeviceUnauthorized());
        this.#billDraftLive?.stop();
        this.#tableOrderLive?.stop();
        this.#deliveryLive?.stop();
        this.#makeNowLive?.stop();
        const live = this.live;
        if (kind === "kds_station") {
          live.addInterests("device", [...TILL_LIVE_TYPES.station!, ...TILL_LIVE_TYPES.menu!]);
          live.start();
          return;
        }
        // Share non-transfer interests across navigation so opening a screen does not reopen the stream.
        // Transfer interests follow the signed-in person instead of the device lifetime.
        this.live.addInterests(
          "device",
          Object.entries(TILL_LIVE_TYPES)
            .filter(([name]) => name !== "transfers" && name !== "clocking")
            .flatMap(([, types]) => types),
        );
        this.#makeNowLive = watchMakeNow(live, () => this.options.refreshMakeNow());
        this.#billDraftLive = queuedLiveRefresh(live, {
          types: TILL_LIVE_TYPES.billDraft!,
          beforeRun: () => this.options.draftReadDone(),
          run: async () => {
            if (this.host.isConnected && this.live === live)
              await Promise.all([this.options.refreshDraft(), this.options.rereadBills()]);
          },
        });
        this.#tableOrderLive = queuedLiveRefresh(live, {
          types: TILL_LIVE_TYPES.tableOrder!,
          run: async () => {
            if (this.live === live) await this.options.rereadOrder();
          },
        });
        this.options.watchPrint(live);
        this.#deliveryLive = queuedLiveRefresh(live, {
          types: TILL_LIVE_TYPES.deliveries!,
          run: () => this.options.refreshDelivery(live),
        });
        this.live.start();
      }
    } else {
      this.#pauseLive();
      this.live = undefined;
    }
  }

  clearLive(): void {
    if (this.host.router) this.host.router.kitchenDisplay = false;
    this.#liveKind = undefined;
    this.#pauseLive();
    this.live = undefined;
  }

  disconnectLive(): void {
    this.clearLive();
    this.#billDraftLive?.stop();
    this.#tableOrderLive?.stop();
    this.options.stopPrint();
    this.#deliveryLive?.stop();
    this.#makeNowLive?.stop();
  }
  renderCloud() {
    return this.options.cloudEmergencyOpen() && this.host.cloudEmergency !== undefined
      ? html`<till-cloud-emergency-dialog
          .entrance=${this.host.cloudEmergency}
          @close-cloud-emergency=${() => this.#closeCloudEmergency()}
          @open-cloud-emergency=${() => {
            if (this.host.cloudEmergency) this.host.navigate(this.host.cloudEmergency.address);
          }}
        ></till-cloud-emergency-dialog>`
      : nothing;
  }
  renderUpdate() {
    return this.options.updateAvailable() && this.#boxServesTill()
      ? updateBanner(() => this.#onReloadPressed())
      : nothing;
  }
}
