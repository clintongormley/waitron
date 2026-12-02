import { UrlStateController, type NavigationLeave } from "@waitron/ui";
import type { ReactiveControllerHost } from "lit";
import type { BuiltInScreen } from "./built-in-screens.js";
import { diag } from "./diagnostics.js";
import { isTillDestination, tillPath, type TillDestination } from "./navigation.js";
import type { Drill } from "./state/till-app-types.js";

interface TillNavigationScreen {
  inShell(): boolean;
  handheld(): boolean;
  resolveScreen(requested: string | null): BuiltInScreen | undefined;
  activeTab(): BuiltInScreen | undefined;
  setActiveTab(value: BuiltInScreen | undefined): void;
  drill(): Drill | undefined;
  setDrill(value: Drill | undefined): void;
  counterZone(): string;
  floorAllZones(): boolean;
  rememberFloorZone(zone: string | null): void;
  floorReturnZone(): string | undefined;
  stopFirstFloorRead(): void;
  allowsDestination(destination: TillDestination): boolean;
  dismissStationChoices(): void;
  canOpenCounterZone(zone: string): boolean;
  restoreCounterZone(zone: string): void;
  restoreTab(tab: BuiltInScreen, counterFloor: boolean): void;
}

export class TillNavigation {
  #writingUrl = false;
  readonly #url: UrlStateController;

  constructor(
    host: ReactiveControllerHost & HTMLElement,
    private readonly screen: TillNavigationScreen,
    leave: NavigationLeave,
  ) {
    this.#url = new UrlStateController(host, () => this.onHistory(), { ...tillPath, leave });
  }

  read(key: string): string | null {
    return this.#url.read(key);
  }

  // Programmatic writes already apply their destination; only traversal restores it.
  writeUrl(changes: Record<string, string | null>, replace = false): void {
    this.#writingUrl = true;
    try {
      void this.#url.write(changes, replace);
    } finally {
      this.#writingUrl = false;
    }
  }

  requestedTab(): BuiltInScreen | undefined {
    return this.screen.resolveScreen(this.read("till-tab"));
  }

  setActiveTab(key: string | undefined, replace = false, retainDestination = false): void {
    const screen = this.screen;
    const from = screen.activeTab();
    const activeTab = screen.resolveScreen(key ?? null);
    screen.setActiveTab(activeTab);
    const handheld = screen.handheld();
    if (handheld && from === "floor" && activeTab === "counter" && !retainDestination) {
      screen.rememberFloorZone(this.read("till-zone"));
    }
    if (from === "floor" && activeTab !== "floor" && !(handheld && activeTab === "counter"))
      screen.stopFirstFloorRead();
    let zone: string | null | undefined;
    if (handheld && activeTab === "counter") {
      zone = screen.counterZone();
    } else if (activeTab === "floor") {
      if (handheld && this.read("till-tab") === "counter") {
        zone = screen.floorReturnZone() ?? null;
      } else if (
        from !== "floor" &&
        !screen.floorAllZones() &&
        !(from === "counter" && retainDestination)
      ) {
        zone = screen.floorReturnZone();
      }
    }
    if (key !== undefined)
      this.writeUrl(
        {
          "till-tab": activeTab ?? null,
          ...(zone === undefined ? {} : { "till-zone": zone }),
          ...(retainDestination ? {} : { "till-view": null, "till-station": null }),
        },
        replace,
      );
  }

  restoreDestination(): void {
    const requested = this.read("till-view");
    const destination =
      isTillDestination(requested) && this.screen.allowsDestination(requested) ? requested : null;
    this.screen.setDrill(destination === null ? undefined : { kind: destination });
    this.writeUrl(
      {
        "till-view": destination,
        "till-station": destination === "station" ? this.read("till-station") : null,
      },
      true,
    );
  }

  onHistory(): void {
    if (this.#writingUrl || !this.screen.inShell()) return;
    if (this.screen.handheld() && this.read("till-tab") === "counter") {
      const zone = this.read("till-zone");
      if (zone !== null && this.screen.canOpenCounterZone(zone)) {
        this.screen.restoreCounterZone(zone);
        return;
      }
      this.screen.restoreTab("floor", false);
      return;
    }
    const key = this.requestedTab();
    if (key !== undefined) this.screen.restoreTab(key, key === "counter");
  }

  pushDrill(drill: Drill, replace = false): void {
    if (isTillDestination(drill.kind)) {
      if (!this.screen.allowsDestination(drill.kind)) return;
      this.writeUrl({ "till-view": drill.kind, "till-station": null }, replace);
    }
    this.screen.dismissStationChoices();
    diag.record("info", "nav", { screen: drill.kind });
    this.screen.setDrill(drill);
  }

  popDrill(): void {
    this.screen.dismissStationChoices();
    if (isTillDestination(this.screen.drill()?.kind))
      this.writeUrl({ "till-view": null, "till-station": null });
    diag.record("info", "nav", { screen: this.screen.activeTab() });
    this.screen.setDrill(undefined);
  }
}
