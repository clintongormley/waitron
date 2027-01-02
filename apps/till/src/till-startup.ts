import { eventElement } from "./event-element.js";
import { FoundBillOpening } from "./screens/found-bill-opening.js";
import { TillDocumentDelivery } from "./screens/till-document-delivery.js";
import { PageSignInRestore, type SignInRead } from "./page-sign-in-restore.js";
import { TillTableOpening } from "./state/till-table-opening.js";
import { KitchenEntryCountRead } from "./state/kitchen-entry-counts.js";
import type { CounterError } from "./state/counter-error.js";
import { zoneLoadError } from "./state/refusal-errors.js";
import { TillMenuOffers } from "./state/till-menu-offers.js";
import { startFirstRead, type FirstReadView } from "./state/first-read.js";
import { FloorRead } from "./state/floor-read.js";
import type { DeviceZoneSelection } from "@waitron/venue-service";
import * as deviceZones from "./state/device-zones.js";
import { emptyCounterOffers } from "./state/empty-counter-offers.js";
import { TillDeviceEquipment } from "./screens/till-device-equipment.js";
import { TillLeaveController } from "./till-leave.js";
import { EMPTY_MENU_FILTERS, type MenuFilters } from "./menu-filter.js";
import { TillNavigation } from "./till-navigation.js";
import { LitElement } from "lit";
import { property, state } from "lit/decorators.js";
import { followVenueTheme } from "@waitron/ui";
import { DEFAULT_TIP_RATES } from "@waitron/shared";
import { TillLanguages } from "./state/till-languages.js";
import { t } from "./i18n/t.js";
import { TillBoxConnection } from "./till-box-connection.js";
import { TillDepartmentTransferFlow } from "./screens/till-department-transfer-flow.js";
import { MakeNowController } from "./state/make-now-controller.js";
import { TillApi, type SessionPerson } from "./api/client.js";
import { type ServerRouter } from "./api/server-router.js";
import { startBatteryReport, type BatteryLike } from "./api/battery-report.js";
import { WorkingOrderStore } from "./state/working-order.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./state/draft-sync.js";
import { TillTableDraft } from "./state/till-table-draft.js";
import { setVenueMode } from "./state/venue-mode.js";
import { TillOwnTime } from "./screens/till-own-time.js";
import { StationChoices } from "./screens/station-choices.js";
import { DeviceSettings } from "./screens/till-device-settings.js";
import { TillCounterPlacement } from "./screens/till-counter-placement.js";

import { CounterListRefresh } from "./screens/counter-list-refresh.js";

import type { OrderFlow } from "./api/orders-api.js";
import type { TableState } from "./api/floor-api.js";
import type { ServiceZoneSummary, MenuStateAnswer, TillZoneMenu } from "./api/menu-api.js";

import { kindOfFormFactor, presentationOf, isSmallScreen } from "./layout.js";
import { TillKitchenScreens } from "./screens/till-kitchen-screens.js";
import { type BuiltInScreen } from "./built-in-screens.js";
import type { FormFactor, CapabilityFlag, DeviceKind, NavigationScreen } from "./layout.js";
import { type SignOutOptions } from "./screens/park-counter-basket.js";
import { MenuStatePoll } from "./state/menu-state-poll.js";

import type { ShellAffordance } from "./widgets/till-shell.js";
import type { LoggedInDetail } from "./screens/till-lock-screen.js";
import type {
  StaffMember,
  TillActiveReader,
  TillCourse,
  TillInfo,
  DevDeviceList,
  DeviceIdentity,
  ProfileChoice,
  ResolvedKitchenScreen,
} from "./api/device-session-api.js";
import { readDevDeviceId, clearDevDeviceId } from "./api/dev-device.js";
import type { TicketIssuer } from "./screens/till-ticket-view.js";
import type { Drill, Screen } from "./state/till-app-types.js";

export interface StartupHost {
  activeTab(): BuiltInScreen | undefined;
  affordances(): ShellAffordance[];
  readonly basketOwner: object;
  readonly box: TillBoxConnection;
  canOpenCounterFloor(): boolean;
  configureSessionActivity(): void;
  readonly counterHasItems: boolean;
  readonly counterListRefresh: CounterListRefresh;
  counterOrderInFlight(): boolean;
  readonly counterPlacement: TillCounterPlacement;
  deviceNavigation(): ReturnType<typeof deviceZones.navigationFor>;
  readonly deviceSettings: DeviceSettings;
  readonly documentDelivery: TillDocumentDelivery;
  endOperatorSession(): void;
  readonly equipmentFlow: TillDeviceEquipment;
  readonly zoneChoices: number;
  readonly floorRead: FloorRead;
  handheld(): boolean;
  homeScreen(): BuiltInScreen | undefined;
  inShell(): boolean;
  readonly kitchenEntryCounts: KitchenEntryCountRead;
  readonly languages: TillLanguages;
  readonly makeNow: MakeNowController;
  readonly menuOffers: TillMenuOffers;
  readonly menuPoll: MenuStatePoll;
  readonly navigation: TillNavigation;
  onLogout(options: SignOutOptions): Promise<void>;
  openStartingScreen(): void;
  readonly opening: FoundBillOpening;
  readonly operatorSession: number;
  orderScreenShown(): boolean;
  orderVisit: number;
  readonly ownTime: TillOwnTime;
  readonly partylessDraft: WorkingOrderStore;
  refreshMakeNow(): Promise<void>;
  readonly restore: PageSignInRestore;
  selectFilters(filters: MenuFilters): void;
  setScreen(screen: Screen): void;
  readonly stationChoices: StationChoices;
  readonly store: WorkingOrderStore;
  readonly tableDraftFlow: TillTableDraft;
  readonly tableOpener: TillTableOpening;
  readonly transfers: TillDepartmentTransferFlow;
}
export abstract class TillStartup extends LitElement {
  protected abstract readonly startup: StartupHost;
  protected abstract readonly kitchenScreens: TillKitchenScreens;
  protected abstract readonly leave: TillLeaveController;
  protected abstract get errorKey(): CounterError | undefined;
  protected abstract set errorKey(value: CounterError | undefined);
  abstract startNewOrder(counter?: string): void;

  #initialMenu?: () => void;

  protected readonly cancelInitialMenu = (event?: Event) => {
    if (event && eventElement(event, "wt-button")?.hasAttribute("data-first-read-retry")) return;
    this.#initialMenu = undefined;
  };

  protected openInitialMenuWhenReady(): void {
    if (!this.#initialMenu || !this.deviceId || this.router?.noBoxAnswering) return;
    if (this.router?.statuses().every((server) => server.state === "unknown")) return;
    const counters = this.startup.deviceNavigation()?.counterZoneIds;
    const onlyParks = this.startup.handheld() && !counters?.length;
    const lists = this.startup.counterListRefresh;
    if (lists.ordersReadFailed || !(onlyParks ? lists.parksRead : lists.ordersRead)) return;
    const open = this.#initialMenu;
    this.cancelInitialMenu();
    open();
  }

  @property({ attribute: false }) api: TillApi = new TillApi();
  @property({ attribute: false }) router?: ServerRouter;
  smallScreen: boolean | undefined;
  protected deviceKind: DeviceKind = "pos";
  /** The device profile's idle logout in seconds; `null` disables it. */
  protected inactivityTimeoutSeconds: number | null = null;
  protected startingScreen: NavigationScreen | null = null;
  protected battery?: { stop(): void };
  protected bootGeneration = 0;
  protected identityBoot = 0;
  #pendingBoot?: Promise<void>;
  #setupRevision?: string;
  @state() protected venueDisplayName = "";
  protected themeHash?: string;
  #setupRead?: Promise<void>;
  /** Each read of the setup is numbered when it is sent; an answer applies its venue values only
   * when no read sent after it has applied its own. */
  protected setupAsked = 0;
  #setupApplied = 0;
  #profileSetupApplied = 0;
  protected pendingProfileSetup?: { till: TillInfo; asked: number };
  protected loginPending = false;
  @state() protected signInReadView?: FirstReadView;
  protected signInRead?: SignInRead;

  protected stopSignInRead(): void {
    this.signInRead?.cancel();
    this.signInRead = undefined;
    this.signInReadView = undefined;
  }

  protected tableToResume?: { personId: string; tableId: string; partyId: string };
  @state() protected screen: Screen = "lock";
  @state() protected activeTabKey?: BuiltInScreen;
  @state() protected drill?: Drill;
  @state() protected floorAllZones = false;
  /** An enrolled KDS display: no login, boots straight into its queue. Set only by {@link boot}. */
  @state() protected deviceMode = false;
  @state() protected handheldMode = false;
  @state() protected frontDoor?: "chooser" | "enrol";
  @state() protected devDevices?: DevDeviceList;
  /** This tab sends the chooser header instead of using the paired browser's device. */
  @state() protected devTab = false;
  /** From the boot probe: the lock screen's heading, and the key for the remembered-operator default. */
  @state() protected deviceName?: string;
  @state() protected deviceId?: string;
  @state() protected issuer?: TicketIssuer;
  @state() cloudEmergency?: TillInfo["cloudEmergency"];
  @state() protected menus: TillZoneMenu[] = [];
  @state() protected counterService: MenuStateAnswer["service"] | null = null;
  /** Moved on by each sign-in, so a sign-out still saving its draft, or an older sign-in still
   * loading, leaves a later session alone. */
  protected signIns = 0;
  protected clockingAvailable = false;
  @state() protected ownPinChangedFor?: string;
  @state() protected pinHandover?: "manager_pin.saved" | "";
  /** One identity per sign-in distinguishes old refusals, even for the same person. Sign-out
   * keeps it so its own request names who is leaving. */
  protected tabPerson: SessionPerson | null = null;
  /** Kept until boot. Another sign-in or server switch moves {@link tabPerson} away from it. */
  protected refusedPerson: SessionPerson | undefined;
  @state() protected deviceZoneSelection: DeviceZoneSelection | null = null;
  @state() protected deviceZonesNotice = "";
  /** Set where the sign-in read of the device's zones failed, so the no-zones section does not
   * blame the profile. */
  @state() protected deviceZonesUnread = false;
  @state() protected profileServiceZones: ServiceZoneSummary[] = [];
  @state() protected counterServiceZoneId = "";
  @state() protected operatorName = "";
  @state() protected dashboardEnrolled?: true;
  /** The schedule screen leaves the operator out of the colleague picker. */
  @state() protected operatorPersonId = "";
  @state() protected staff: StaffMember[] = [];
  @state() protected showCounterFloor = false;
  @state() protected tables: TableState[] = [];
  /**
   * The operator's permissions from sign-in, never derived from a role here. Display only: the
   * server checks each permission itself. Reset at logout.
   */
  @state() protected permissions: string[] = [];
  @state() protected activeTableId?: string;
  @state() protected orderFlow: OrderFlow = "prepay";
  @state() protected onboardingIntent?: TillInfo["onboardingIntent"];
  /** Defaults to `"none"`, so an unresolved boot never shows the integrated-card controls. */
  @state() protected cardProvider: TillInfo["cardProvider"] = "none";
  @state() protected tipsEnabled = false;
  @state() protected showTipsImmediately = false;
  @state() protected tipRates: readonly string[] = DEFAULT_TIP_RATES;
  @state() protected takeawayVatRates: string[] = [];
  @state() protected sumUpConnected = false;
  @state() protected otherCardMachines: NonNullable<TillInfo["otherCardMachines"]> = [];
  @state() protected activeReaders: TillActiveReader[] = [];
  @state() protected defaultReaderId?: string;
  @state() protected stage: "order" | "collect" = "order";
  @state() protected courses: TillCourse[] = [];
  /** The venue's receipt language, never the operator-UI `currentLocale()`. */
  @state() protected invoiceLocale = "es-ES";
  @state() protected receiptLanguages: string[] = [];
  @state() protected fullInvoices = false;
  protected simplifiedInvoiceLimit: string | null = null;
  @state() protected formFactor?: FormFactor;
  @state() protected capabilities: CapabilityFlag[] = [];
  /** The profiles the device may be switched to, the active one first, as the server last said. */
  @state() protected approvedProfiles: ProfileChoice[] = [];
  @state() protected activeProfileId = "";
  @state() protected profileKitchenScreen: ResolvedKitchenScreen | undefined;
  @state() protected booting = true;

  protected async boot(keepBoard = false, chooseDevice = false): Promise<void> {
    keepBoard &&= this.deviceMode && this.kitchenScreens.hasBoard;
    this.kitchenScreens.keepBoard(keepBoard);
    this.booting = true;
    // `#startBoot` advances `bootGeneration` before its first await.
    const started = this.#startBoot(keepBoard, chooseDevice);
    this.#pendingBoot = started;
    const generation = this.bootGeneration;
    const restore = this.startup.restore.decide(this.operatorName === "" && !this.loginPending);
    try {
      await started;
    } finally {
      if (generation === this.bootGeneration) {
        this.kitchenScreens.keepBoard(false);
        this.#pendingBoot = undefined;
        this.booting = false;
      }
    }
    if (restore) await this.startup.restore.finish(restore);
  }

  async #startBoot(keepBoard: boolean, chooseDevice: boolean): Promise<void> {
    this.startup.menuOffers.forgetZoneOffers();
    this.startup.ownTime.stopClocking();
    this.startup.transfers.stop();
    this.battery?.stop();
    this.startup.equipmentFlow.stopPinScreenPoll();
    this.kitchenScreens.stop();
    const bootGeneration = ++this.bootGeneration;
    this.refusedPerson = undefined;
    this.#setupRead = undefined;
    this.pendingProfileSetup = undefined;
    // A stale boot could reset the global locale or start the battery reporter after disconnect.
    const overtaken = () => !this.isConnected || bootGeneration !== this.bootGeneration;
    if (!keepBoard) this.startup.languages.readLocales(overtaken);
    this.startup.counterListRefresh.abandonListRefreshes();
    const contentGeneration = this.startup.languages.resetContent();
    try {
      const asked = ++this.setupAsked;
      const [till] = await Promise.all([
        this.api.getTill(),
        this.startup.languages.refreshContentLanguages(contentGeneration, (servers) =>
          this.router?.setServers(servers),
        ),
      ]);
      if (overtaken()) return;
      this.router?.setServers(till.servers);
      this.router?.offerChart(till.membership);
      this.startup.languages.setVenue(till.locale);
      this.orderFlow = "prepay";
      this.applyVenueSetup(till, asked);
      this.applyProfileSetup(till, asked);
      // Validated and retained, but not written to the URL: the front-door surfaces are not `/app/tabs/*`
      // destinations, so the tab is published only when the shell opens.
      this.activeTabKey = this.startup.navigation.requestedTab();
    } catch {
      // Return before the device probe: a till that could not read its own setup is not a display to
      // route into device mode.
      if (!overtaken() && !(this.screen === "lock" && this.formFactor === "kds"))
        this.errorKey = "boot.error";
      return;
    }
    const previousDeviceId = this.deviceId;
    if (!keepBoard) this.#leaveBoard();
    this.frontDoor = undefined;
    this.devDevices = undefined;
    try {
      this.devTab = readDevDeviceId() !== null;
    } catch {
      this.errorKey = "boot.error";
      return;
    }
    // Staff can sell while the first identity read is still pending.
    if (!chooseDevice && this.startup.makeNow.source === undefined)
      this.startup.makeNow.selectDevice(Symbol());
    if (chooseDevice && (await this.#openDevChooser(overtaken))) return;
    if (this.formFactor !== "kds") this.startup.restore.ask();
    try {
      const identity = await this.api.getDeviceIdentity();
      if (overtaken()) return;
      if (!this.devTab && (await this.#openDevChooser(overtaken, false))) return;
      const kind = kindOfFormFactor(identity.formFactor);
      if (keepBoard && kind !== "kds_station") this.#leaveBoard();
      this.deviceName = identity.name;
      this.deviceId = identity.deviceId;
      const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryLike> };
      this.battery = startBatteryReport(
        (r, signal) => this.api.reportBattery(r, { signal }),
        nav.getBattery === undefined ? undefined : () => nav.getBattery!(),
      );
      if (previousDeviceId !== identity.deviceId) this.startup.kitchenEntryCounts.close();
      this.#holdIdentity(identity);
      this.startup.makeNow.selectDevice(identity.deviceId);
      void this.startup.refreshMakeNow();
      this.deviceKind = kind ?? "pos";
      this.startup.languages.restoreDevice(kind);
      this.startup.box.startLive(kind, previousDeviceId, identity.deviceId);
      const presentation = presentationOf(identity.formFactor, this.smallScreen ?? false);
      this.handheldMode = presentation === "phone-portrait";
      if (kind === "kds_station") {
        await this.kitchenScreens.readKitchenScreen(identity, overtaken);
        if (overtaken()) return;
        this.deviceMode = true;
        if (this.startup.languages.preLoginChoice === undefined)
          this.startup.languages.showPreLogin();
        this.startup.setScreen("station");
        this.startup.navigation.onHistory();
      }
      this.startup.equipmentFlow.startPinScreenPoll();
      this.identityBoot = bootGeneration;
    } catch (error) {
      // A transient failure must leave a sellable till at sign-in.
      if (overtaken()) return;
      if (keepBoard) this.#leaveBoard();
      if ((error as { code?: string }).code === "device.unauthorized") {
        if (this.devTab) {
          try {
            clearDevDeviceId();
          } catch {
            this.errorKey = "boot.error";
            return;
          }
          this.devTab = false;
        }
        this.startup.makeNow.selectDevice(undefined);
        if (await this.#openDevChooser(overtaken)) return;
        this.frontDoor = "enrol";
      }
    }
    this.startup.configureSessionActivity();
  }

  #leaveBoard() {
    this.handheldMode = this.deviceMode = false;
    this.kitchenScreens.reset();
    this.deviceKind = "pos";
    this.deviceName = this.deviceId = undefined;
    this.startup.setScreen("lock");
  }

  async #openDevChooser(overtaken: () => boolean, show = true): Promise<boolean> {
    try {
      const devices = await this.api.getDevDevices();
      if (overtaken()) return true;
      this.devDevices = devices;
      if (show) this.frontDoor = "chooser";
      return show;
    } catch (error) {
      if (overtaken()) return true;
      if (!show || (error as { status?: number })?.status === 404) return false;
      this.errorKey = "boot.error";
      return true;
    }
  }

  protected loadFloorAfterClockPrompt(): Promise<boolean> | undefined {
    const tab = this.startup.activeTab();
    if (this.startup.inShell() && !this.startup.floorRead.loaded && tab === "floor") {
      const signIn = this.signIns;
      const session = this.startup.operatorSession;
      const api = this.api;
      return this.startup.floorRead.load(
        () =>
          !this.isConnected ||
          signIn !== this.signIns ||
          session !== this.startup.operatorSession ||
          api !== this.api,
      );
    }
  }

  protected async onLoggedIn(event: Event): Promise<void> {
    this.ownPinChangedFor = undefined;
    const { locale, ...signedIn } = (event as CustomEvent<LoggedInDetail>).detail;
    this.tabPerson = { personId: signedIn.personId };
    // A restart ends nobody's session, so that the same person can carry on.
    if (this.operatorName !== "" && this.operatorPersonId !== signedIn.personId) {
      void this.startup.documentDelivery.askForOwedReceipt();
      this.startup.endOperatorSession();
    }
    this.startup.languages.signIn(locale);
    this.dashboardEnrolled = signedIn.dashboardEnrolled;
    this.startup.restore.save(signedIn);
    await this.enterSignedIn(signedIn);
  }

  /** The device's session belongs to someone else now, so this person has none to end. */
  protected onPersonRefused(person: SessionPerson): void {
    if (person !== this.tabPerson) return;
    if (this.operatorName === "" && !this.loginPending) return;
    this.refusedPerson = person;
    void this.startup.onLogout({ endServerSession: false });
  }

  /** `switched`: a profile switch, which leaves the screen the old profile was on. */
  protected async enterSignedIn(
    { personId, displayName, permissions, tillUseDeferred }: Omit<LoggedInDetail, "locale">,
    switched = false,
  ): Promise<void> {
    this.pinHandover = undefined;
    this.stopSignInRead();
    this.startup.opening.signIn(personId, this.deviceId);
    this.startup.transfers.stop();
    this.startup.ownTime.stopClocking();
    this.startup.ownTime.clearClockAccessLost();
    this.startup.ownTime.clearClockedOut();
    this.loginPending = true;
    this.startup.tableDraftFlow.dropOthers(personId);
    const signIn = ++this.signIns;
    const session = this.startup.operatorSession;
    const api = this.api;
    const tableToResume =
      !switched && this.tableToResume?.personId === personId ? this.tableToResume : undefined;
    this.tableToResume = undefined;
    const landingVisit = this.startup.orderVisit;
    // While this loads, the lock screen can start a newer sign-in, and a logout (idle, or from the
    // shell once it shows) or a server move can end this one.
    const replaced = () =>
      signIn !== this.signIns ||
      session !== this.startup.operatorSession ||
      api !== this.api ||
      !this.isConnected;
    const clocking = this.#clockingAllowed() && !this.startup.ownTime.clockAccessLost;
    if (clocking) {
      this.operatorName = displayName;
      this.operatorPersonId = personId;
      this.permissions = permissions;
      this.startup.configureSessionActivity();
      this.startup.ownTime.startAttendance(personId, signIn, session);
      this.startup.ownTime.startClocking(personId, signIn, session, !switched, tillUseDeferred);
    } else if (tillUseDeferred === true) this.startup.ownTime.signInTillUse.record();
    this.startup.menuOffers.resetPolledMenus();
    // Refresh restores regular destinations only after login; sale context remains local.
    this.drill = undefined;
    this.startup.floorRead.beginOperator();
    this.deviceZoneSelection = null;
    this.deviceZonesUnread = false;
    let offerLoadFailed: CounterError | false = false;
    const handheld = this.startup.handheld();
    let startingCounter: string | undefined;
    const retainedZone = this.startup.counterHasItems ? this.counterServiceZoneId : undefined;
    const opening = this.screen === "lock";
    const readStartingOffers = async (signal: AbortSignal) => {
      if (this.startup.deviceSettings.choosesZones()) {
        const selection = await api.getDeviceZones({ signal }).catch((error: unknown) => {
          if (!signal.aborted && !replaced()) this.deviceZonesUnread = true;
          if (this.formFactor === "till") throw error;
          return null;
        });
        if (signal.aborted || replaced()) return;
        this.deviceZoneSelection = selection;
        if (selection !== null) this.deviceZonesUnread = false;
        if (this.formFactor === "till" && selection !== null)
          this.profileServiceZones = [...selection.zones];
        else this.deviceZonesNotice = selection === null ? t("device_zones.read_failed") : "";
      }
      const navigation = this.startup.deviceNavigation();
      if (handheld) {
        const restoringCounter =
          !switched && this.startup.navigation.read("till-tab") === "counter";
        const start = restoringCounter
          ? this.startup.navigation.read("till-zone")
          : navigation?.startingZoneId;
        startingCounter =
          start != null && navigation?.counterZoneIds.includes(start) ? start : undefined;
      }
      const requestedZone = retainedZone ?? startingCounter;
      if (
        retainedZone === undefined &&
        navigation !== null &&
        navigation.counterZoneIds.length === 0
      ) {
        this.startup.menuOffers.loadCounterOffers(emptyCounterOffers(false));
        if (handheld) this.profileServiceZones = [];
        this.counterServiceZoneId = "";
      } else {
        const zoneOffers =
          requestedZone === undefined
            ? await this.startup.menuOffers.keepZoneRead(
                api,
                (sent) => sent.listDefaultZoneOffers({ signal }),
                undefined,
                signal,
              )
            : await this.startup.menuOffers.readZoneOffers(requestedZone, { signal }, api);
        if (signal.aborted || replaced()) return;
        const { zones, context } = zoneOffers;
        this.startup.menuOffers.loadCounterOffers(zoneOffers);
        if (this.formFactor !== "till") this.profileServiceZones = zones ?? [];
        this.counterServiceZoneId = context.zoneId;
        this.api.setServiceZone(context.zoneId);
        if (context.serviceMode !== "table_tab") this.orderFlow = context.serviceMode;
      }
    };
    const readWithRetry = (): Promise<void> => {
      let retry = false;
      const attempt = startFirstRead(readStartingOffers, (stage) => {
        if (opening && !replaced()) this.signInReadView = stage;
      });
      this.signInRead = {
        cancel: attempt.cancel,
        displayName,
        retry: () => {
          if (replaced() || this.signInReadView !== "unreachable") return;
          retry = true;
          attempt.cancel();
        },
      };
      if (opening) this.signInReadView = "quiet";
      return attempt.result.catch((error: unknown) => {
        if (retry && !replaced()) return readWithRetry();
        throw error;
      });
    };
    try {
      await readWithRetry();
      if (replaced()) return;
    } catch (error) {
      if (replaced()) return;
      offerLoadFailed = zoneLoadError(error);
      if (
        ["device_profile.no_service_zone", "service_zone.default_missing"].includes(
          (error as { code?: string })?.code ?? "",
        )
      )
        this.deviceZoneSelection = null;
      this.startup.menuOffers.loadCounterOffers(emptyCounterOffers(true), false);
      if (this.deviceZoneSelection === null) this.profileServiceZones = [];
      this.counterServiceZoneId = retainedZone ?? "";
    }
    this.signInRead = undefined;
    this.signInReadView = undefined;
    const menuId = this.startup.menuOffers.resolveZoneMenu(
      this.counterServiceZoneId,
      this.counterService?.periodOccurrenceKey ?? null,
      this.menus,
      this.startup.menuOffers.counterDefaultMenuId,
    );
    if (retainedZone === undefined) this.startup.menuOffers.selectMenu(menuId);
    this.startup.selectFilters(EMPTY_MENU_FILTERS);
    this.operatorName = displayName;
    this.loginPending = false;
    this.operatorPersonId = personId;
    this.startup.documentDelivery.retryOwedReceipts();
    if (tableToResume === undefined) this.startup.tableDraftFlow.resume();
    if (switched) this.startup.deviceSettings.endProfileSwitch();
    this.permissions = permissions;
    this.startup.transfers.sync();
    this.errorKey =
      offerLoadFailed === false || (this.formFactor === "till" && this.deviceZonesUnread)
        ? !this.startup.counterPlacement.hasPlaceEditLock()
          ? undefined
          : "place.unconfirmed"
        : offerLoadFailed;
    if (!clocking) this.startup.configureSessionActivity();
    if (!offerLoadFailed && !this.startup.store.editsHeld)
      this.startup.menuOffers.reconcileBasket();
    this.startup.menuPoll.start();
    void this.readIdentity();
    this.startup.equipmentFlow.stopPinScreenPoll();
    this.kitchenScreens.stop();
    this.startup.equipmentFlow.startPoll();
    const equipment = this.startup.equipmentFlow;
    if (switched) equipment.pickUpPendingSticker();
    else
      void equipment.readEquipment().then(() => {
        if (replaced()) return;
        equipment.pickUpPendingSticker();
      });
    const landsOnFloor = this.startup.homeScreen() === "floor";
    const addressedTable = switched ? undefined : this.startup.navigation.tableAddress();
    const invalidTable =
      !switched && addressedTable === undefined && this.startup.navigation.hasTableAddress();
    const requestedTab = handheld
      ? startingCounter !== undefined &&
        !offerLoadFailed &&
        this.counterServiceZoneId === startingCounter
        ? "counter"
        : "floor"
      : this.startup.navigation.requestedTab();
    if (addressedTable !== undefined) this.activeTabKey = this.startup.navigation.requestedTab();
    else if (invalidTable) this.startup.tableOpener.replaceInvalidTable();
    else
      this.startup.navigation.setActiveTab(
        !handheld && switched ? this.startup.homeScreen() : requestedTab,
        true,
        !switched,
      );
    this.showCounterFloor =
      this.activeTabKey === "counter" && !offerLoadFailed && this.startup.canOpenCounterFloor();
    const counterFloorReadsLists =
      this.showCounterFloor &&
      this.stage === "order" &&
      !this.startup.counterHasItems &&
      !this.startup.store.persisted &&
      !this.startup.counterOrderInFlight();
    this.startup.setScreen(landsOnFloor ? "floor" : "counter");
    void this.startup.refreshMakeNow();
    if (!switched && addressedTable === undefined) this.startup.navigation.restoreDestination();
    const initialTab = this.activeTabKey;
    const initialDrill = this.drill;
    this.cancelInitialMenu();
    if (tableToResume === undefined && addressedTable === undefined && this.drill === undefined) {
      const menu = !offerLoadFailed && !invalidTable && !this.startingScreen;
      const { start } = this.startup.deviceSettings.orderStart();
      if (menu && (start === "menu" || (!this.deviceId && this.#pendingBoot))) {
        const address = location.href;
        const choices = this.startup.zoneChoices;
        const generation = this.bootGeneration;
        this.#initialMenu = () => {
          if (
            replaced() ||
            generation !== this.bootGeneration ||
            this.deviceMode ||
            location.href !== address ||
            this.startup.zoneChoices !== choices ||
            this.activeTabKey !== initialTab ||
            this.drill !== initialDrill ||
            this.startup.orderVisit !== landingVisit ||
            this.startup.counterHasItems ||
            this.startup.counterOrderInFlight()
          )
            return;
          const saved = this.startup.deviceSettings.orderStart();
          if (saved.start === "menu") this.startNewOrder(saved.counter);
        };
      } else this.startup.openStartingScreen();
    }
    const needsFloor =
      landsOnFloor || (this.startup.inShell() && this.startup.activeTab() === "floor");
    const floorRead = needsFloor ? this.startup.floorRead.load(replaced) : undefined;
    if (addressedTable !== undefined) {
      await this.startup.tableOpener.restoreAddressedTable(addressedTable);
      if (replaced()) return;
    } else if (tableToResume !== undefined) {
      const left = () =>
        replaced() ||
        this.startup.orderVisit !== landingVisit ||
        this.activeTabKey !== initialTab ||
        this.drill !== initialDrill;
      if (!this.startup.floorRead.loaded)
        await (floorRead ?? this.startup.floorRead.load(replaced));
      if (replaced()) return;
      const table = this.tables.find((candidate) => candidate.id === tableToResume.tableId);
      if (!left() && this.startup.floorRead.loaded && table?.party?.id === tableToResume.partyId) {
        const visit = ++this.startup.orderVisit;
        const offerRequest = this.startup.tableOpener.nextOfferRequest();
        const shownEarly = this.startup.inShell();
        if (shownEarly) this.startup.tableOpener.showOrderScreen();
        await this.startup.tableOpener.openTable(
          table.id,
          undefined,
          offerRequest,
          undefined,
          () => replaced() || this.startup.orderVisit !== visit,
          undefined,
          shownEarly,
          undefined,
          undefined,
          null,
        );
        if (replaced()) return;
      }
      if (!left() && this.drill === undefined) this.startup.openStartingScreen();
    }
    const showsCounterLists = this.formFactor === "till";
    const reads: Promise<void>[] = [];
    if (showsCounterLists && !counterFloorReadsLists) {
      reads.push(this.startup.counterListRefresh.refreshInitialOrders());
    } else if (handheld && needsFloor) {
      const counters = this.startup.deviceNavigation()?.counterZoneIds;
      reads.push(this.startup.counterListRefresh.forFloor(counters)());
    }
    if (showsCounterLists || this.activeTabKey === "counter")
      reads.push(this.startup.stationChoices.loadStations());
    if (showsCounterLists || this.startup.affordances().includes("schedule")) {
      reads.push(
        (async () => {
          try {
            const staff = await this.api.listStaff({ everyone: true });
            if (replaced()) return;
            this.staff = staff;
          } catch {
            // A failed read keeps the roster it had.
          }
        })(),
      );
    }
    await floorRead;
    await Promise.all(reads);
  }

  #identityRequest = 0;

  protected async readIdentity(signal?: AbortSignal): Promise<void> {
    const request = ++this.#identityRequest;
    let identity: DeviceIdentity;
    try {
      identity =
        signal === undefined
          ? await this.api.getDeviceIdentity()
          : await this.api.getDeviceIdentity({ signal });
    } catch {
      return;
    }
    if (!signal?.aborted && request === this.#identityRequest) this.#holdIdentity(identity);
  }

  #holdIdentity(identity: DeviceIdentity): void {
    this.approvedProfiles = identity.approvedProfiles ?? [];
    this.activeProfileId = identity.profileId ?? "";
    this.profileKitchenScreen = identity.kitchenScreens?.[0];
  }

  protected recordProfileSwitch(session: number): void {
    if (session === this.startup.operatorSession) {
      this.startup.ownTime.stopClocking();
      this.startup.transfers.stop();
    }
    this.startup.equipmentFlow.invalidateReads();
  }

  protected applyVenueSetup(till: TillInfo, asked: number): void {
    if (asked < this.#setupApplied) return;
    this.#setupApplied = asked;
    // A separate field: the UI default drops UI-unsupported codes, which must never change the
    // printed ticket's language.
    this.invoiceLocale = till.invoiceLocale;
    this.receiptLanguages = till.receiptLanguages ?? [];
    this.onboardingIntent = till.onboardingIntent;
    setVenueMode(till.onboardingIntent);
    this.issuer = { venueName: till.venueName, nif: till.nif };
    this.venueDisplayName = till.venueDisplayName;
    this.courses = till.courses;
    this.cloudEmergency = till.cloudEmergency;
    this.cardProvider = till.cardProvider;
    this.sumUpConnected = till.sumUpConnected === true;
    this.otherCardMachines = till.otherCardMachines ?? [];
    this.tipsEnabled = till.tipsEnabled;
    this.showTipsImmediately = till.showTipsImmediately;
    this.tipRates = till.tipRates;
    this.takeawayVatRates = till.takeawayVatRates ?? [];
    this.simplifiedInvoiceLimit = till.simplifiedInvoiceLimit ?? null;
    this.fullInvoices = till.fullInvoices === true;
    this.activeReaders = till.activeReaders ?? [];
    this.defaultReaderId = till.defaultReaderId;
    this.#setupRevision = till.setupRevision;
    if (typeof till.themeHash === "string") {
      this.themeHash = till.themeHash;
      followVenueTheme(till.themeHash);
    }
  }

  protected noteSetupRevision(revision: string | undefined, refresh = false): void {
    if (
      (!refresh && (revision === undefined || revision === this.#setupRevision)) ||
      this.#setupRead
    )
      return;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    const read = this.followSetup(limit.signal, refresh)
      .catch(() => undefined)
      .finally(() => {
        limit.done();
        if (this.#setupRead === read) this.#setupRead = undefined;
      });
    this.#setupRead = read;
  }

  protected async followSetup(signal: AbortSignal, refresh = false): Promise<void> {
    const generation = this.bootGeneration;
    const asked = ++this.setupAsked;
    const till = await this.api.getTill({ signal });
    if (signal.aborted || generation !== this.bootGeneration || asked < this.#setupApplied) return;
    if (!refresh && till.setupRevision === this.#setupRevision) this.#setupApplied = asked;
    else {
      this.applyVenueSetup(till, asked);
      if (!this.deviceMode) this.queueProfileSetup(till, asked);
    }
  }

  protected queueProfileSetup(till: TillInfo, asked: number): void {
    if (
      !this.isConnected ||
      this.deviceMode ||
      asked < (this.pendingProfileSetup?.asked ?? this.#profileSetupApplied)
    )
      return;
    if (this.operatorName === "" && !this.loginPending) return this.applyProfileSetup(till, asked);
    this.pendingProfileSetup = { till, asked };
    this.reconcileProfileSetup();
  }

  #clockingAllowed(): boolean {
    return this.clockingAvailable && this.capabilities.includes("clock-in");
  }

  protected reconcileProfileSetup(): void {
    const pending = this.pendingProfileSetup;
    if (
      !this.isConnected ||
      pending === undefined ||
      this.operatorName === "" ||
      this.loginPending ||
      this.startup.deviceSettings.profileBusy ||
      this.startup.box.requestsOut() ||
      this.startup.counterHasItems ||
      this.startup.store.persisted ||
      this.startup.partylessDraft.lines.length > 0 ||
      (this.startup.orderScreenShown() && this.activeTableId !== undefined) ||
      this.leave.coordinator.isDirty(undefined, [this.startup.basketOwner])
    )
      return;
    const clocking = this.#clockingAllowed();
    const timeout = this.inactivityTimeoutSeconds;
    const formFactor = this.formFactor;
    this.applyProfileSetup(pending.till, pending.asked);
    if (formFactor !== this.formFactor) {
      const tab =
        formFactor === "till" && this.startup.handheld() && this.activeTabKey === "counter"
          ? this.startup.homeScreen()
          : this.activeTabKey;
      this.startup.navigation.setActiveTab(tab, true, true);
      if (this.activeTabKey === "floor" && !this.startup.floorRead.loaded)
        void this.startup.floorRead.load();
    }
    if (timeout !== this.inactivityTimeoutSeconds) this.startup.configureSessionActivity();
    if (clocking === this.#clockingAllowed()) return;
    this.startup.ownTime.clearClockAccessLost();
    if (this.#clockingAllowed()) {
      this.startup.ownTime.startAttendance(
        this.operatorPersonId,
        this.signIns,
        this.startup.operatorSession,
      );
      this.startup.ownTime.startClocking(
        this.operatorPersonId,
        this.signIns,
        this.startup.operatorSession,
        false,
      );
    } else {
      this.startup.ownTime.signInTillUse.release();
      this.startup.ownTime.stopClocking();
      if (this.drill?.kind === "hours") this.startup.navigation.popDrill();
    }
  }

  protected applyProfileSetup(till: TillInfo, asked: number): void {
    this.#profileSetupApplied = asked;
    if ((this.pendingProfileSetup?.asked ?? 0) <= asked) this.pendingProfileSetup = undefined;
    this.clockingAvailable = till.clockingAvailable === true;
    this.smallScreen ??= isSmallScreen(screen);
    this.formFactor = presentationOf(till.formFactor, this.smallScreen);
    this.capabilities = till.capabilities;
    this.inactivityTimeoutSeconds = till.inactivityTimeoutSeconds ?? null;
    this.startingScreen = till.startingScreen ?? null;
  }

  protected async enterSwitchedProfile(session: number): Promise<void> {
    this.floorAllZones = false;
    try {
      const asked = ++this.setupAsked;
      const till = await this.api.getTill();
      if (session !== this.startup.operatorSession) return;
      this.applyVenueSetup(till, asked);
      this.applyProfileSetup(till, asked);
    } catch {
      if (session === this.startup.operatorSession) this.errorKey = "boot.error";
      return;
    }
    await this.readIdentity();
    await this.startup.equipmentFlow.readEquipment();
    if (session !== this.startup.operatorSession) return;
    await this.enterSignedIn(
      {
        personId: this.operatorPersonId,
        displayName: this.operatorName,
        permissions: this.permissions,
      },
      true,
    );
  }
}
