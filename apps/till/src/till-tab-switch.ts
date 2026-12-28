import type { TillTableDraft } from "./state/till-table-draft.js";
import type { ItemCancellation } from "./screens/item-cancellation.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { LitElement } from "lit";
import { navigationGuardFor, type NavigationLeave } from "@waitron/ui";
import type { BuiltInScreen } from "./built-in-screens.js";
import { isTillDestination } from "./navigation.js";
import { foundDocumentKey, printAgainKey, windowKey } from "./till-history-steps.js";
import type { TillNavigation, TillNavigationScreen } from "./till-navigation.js";

// A room and All zones can share an address. The guard copies state to new entries.
function floorPosition() {
  const position = navigationGuardFor(window)?.position;
  return position && position.epoch + ":" + position.index;
}

export function rememberAllZones(all: boolean): void {
  const state = history.state as { tillAllZones?: string } | null;
  const tillAllZones = all ? floorPosition() : undefined;
  if (state?.tillAllZones === tillAllZones) return;
  history.replaceState({ ...state, tillAllZones }, "");
}

export function allZonesEntry(): boolean {
  const state = history.state as { tillAllZones?: string } | null;
  return state?.tillAllZones !== undefined && state.tillAllZones === floorPosition();
}

export function orderOnFloor(navigation: TillNavigation): boolean {
  return navigation.read("till-tab") === "floor" && navigation.hasTableAddress();
}

export function openAllZones(
  host: LitElement,
  zoneChosen: () => void,
  setAllZones: (all: boolean) => void,
): void {
  const floor = host.shadowRoot?.querySelector("till-floor-screen");
  if (floor) return floor.openAllZones();
  zoneChosen();
  setAllZones(true);
}

export interface ScreenSelection {
  screen: BuiltInScreen;
  counterFloor?: boolean;
  allZones?: boolean;
}

/** Shows tab `key` on `screen` and says which tab and zone its address takes: an undefined zone
 * leaves the address's zone as it is. `leave` runs once the tab shown before is known. */
export function switchTab(
  screen: TillNavigationScreen,
  read: (key: string) => string | null,
  key: string | undefined,
  replace: boolean,
  retainDestination: boolean,
  leave: () => void,
): { tab: BuiltInScreen | undefined; zone: string | null | undefined } {
  const from = screen.activeTab();
  const tab = screen.resolveScreen(key ?? null);
  leave();
  screen.setActiveTab(tab);
  const handheld = screen.handheld();
  if (from === "floor" && tab === "counter" && !retainDestination) {
    screen.rememberFloorZone(read("till-zone"));
  }
  if (from === "floor" && tab !== "floor" && !(handheld && tab === "counter"))
    screen.stopFirstFloorRead();
  let zone: string | null | undefined;
  const changeCounterZone = !retainDestination && (!replace || read("till-zone") !== null);
  if (tab === "counter" && (handheld || changeCounterZone)) {
    zone = screen.counterZone();
  } else if (tab === "floor") {
    if (read("till-tab") === "counter") {
      zone = screen.floorReturnZone() ?? null;
    } else if (
      from !== "floor" &&
      !screen.floorAllZones() &&
      !(from === "counter" && retainDestination)
    ) {
      zone = screen.floorReturnZone();
    }
  }
  return { tab, zone };
}

/** Shows the tab, and the Counter's zone, that a history entry's address names; on a phone, the
 * floor when that zone cannot open. */
export async function restoreTabPage(
  screen: TillNavigationScreen,
  host: LitElement,
  navigation: TillNavigation,
): Promise<void> {
  const read = (key: string) => navigation.read(key);
  const tab = read("till-tab");
  const zone = read("till-zone");
  if (tab === "counter" && zone !== null && screen.canOpenCounterZone(zone))
    await screen.restoreCounterZone(zone);
  else {
    if (tab === "counter" && screen.handheld()) {
      if (read("till-pane")) navigation.writeUrl({ "till-pane": null }, true);
      return screen.restoreTab("floor", false);
    }
    const key = screen.resolveScreen(tab);
    if (key === undefined) return;
    screen.restoreTab(key, key === "counter");
  }
  if (tab !== "counter") return;
  await host.updateComplete;
  if (read("till-tab") !== tab || read("till-zone") !== zone || read("till-table")) return;
  const counter = host.renderRoot.querySelector("till-counter-screen");
  if (counter?.wide && read("till-pane") === "menu")
    navigation.writeUrl({ "till-pane": counter.counterFloor ? "basket" : null }, true);
  // Skip the empty basket step too, so browser Back cannot reopen it.
  if (counter?.afterMenu) {
    if (read("till-pane") === "basket") return counter.returnToOverview();
    const leave = counter.afterMenu;
    counter.afterMenu = undefined;
    leave();
  }
  if (counter?.restorePane(read("till-pane")) === false)
    navigation.writeUrl({ "till-pane": null }, true);
}

/** Whether the floor or the Counter, an order being collected there included, is the page shown,
 * with no table, destination, document, opening order or paid pane over it. */
export function onTabPage(
  screen: TillNavigationScreen,
  address: { read(key: string): string | null },
): boolean {
  const read = (key: string) => address.read(key);
  const tab = read("till-tab");
  return (
    (tab === "floor" || tab === "counter") &&
    screen.activeTab() === tab &&
    read("till-table") === null &&
    screen.drill() === undefined &&
    !screen.tableOpening() &&
    !screen.counterPaidOpen()
  );
}

export function pageTakesWindowSteps(
  screen: TillNavigationScreen,
  address: { read(key: string): string | null; tableAddress(): unknown },
  pay: boolean,
  tableShown: () => boolean,
): boolean {
  if (pay || (screen.counterPaidOpen() && address.read("till-payment") === "receipt")) return true;
  const kind = screen.drill()?.kind;
  if (isTillDestination(kind)) return true;
  if (kind === "ticket")
    return address.read(foundDocumentKey) !== null && address.read(printAgainKey) === null;
  return address.tableAddress() ? tableShown() : onTabPage(screen, address);
}

/** Writes the room chosen, in place of a window's step when the address is on one. A choice the
 * address already holds writes nothing, so closing the window removes its step as any other close
 * does. */
export function writeRoom(
  address: { read(key: string): string | null },
  changes: Record<string, string | null>,
  write: (changes: Record<string, string | null>, replace: boolean) => void,
): void {
  if (Object.entries(changes).every(([key, value]) => address.read(key) === value)) return;
  write({ ...changes, [windowKey]: null }, !!address.read(windowKey));
}

/** A docked receipt has no phase dialog beneath the windows it opens. */
export function dockedPaid(host: HTMLElement): boolean {
  const receipt = host.shadowRoot?.querySelector("till-settlement-document-dialog");
  return receipt?.counterPaid !== undefined && (receipt.panelInset ?? 0) > 0;
}

export function parksOnLeave(counter: TillCounterScreen): boolean {
  return (
    counter.stage === "order" &&
    counter.store.lineCount > 0 &&
    (counter.payRest === null || counter.store.dirty) &&
    counter.roundNumber === undefined
  );
}

export function beforeFloor(
  host: LitElement,
  cancellation: ItemCancellation,
  open: () => void,
): () => void {
  return () => {
    const counter = host.shadowRoot?.querySelector("till-counter-screen");
    // Cancel retries and refreshes only while the same basket visit is loaded.
    if (
      !counter ||
      counter.paidPane ||
      (!parksOnLeave(counter) && !(counter.counterFloor && counter.stage === "collect")) ||
      cancellation.waitingForCounterCancel
    )
      return open();
    if (!counter.orderInFlight) leaveCounterBasket(counter, open);
  };
}

export interface CounterReturn {
  counter: TillCounterScreen;
  placed: boolean;
  menu: boolean;
}

export function returnFromCounter(
  { counter, placed, menu }: CounterReturn,
  list: () => void,
  all: () => void,
) {
  const leave = () =>
    leaveCounterBasket(
      counter,
      placed
        ? () => {
            counter.returnToOverview();
            list();
          }
        : all,
      placed ? "counter" : "floor",
    );
  if (menu) {
    counter.afterMenu = leave;
    counter.returnToOverview();
  } else leave();
}

export function leaveCounterBasket(
  counter: TillCounterScreen,
  after?: () => void,
  destination: "floor" | "counter" = after ? "floor" : "counter",
): void {
  const name = parksOnLeave(counter) ? "park-order" : "new-sale";
  counter.dispatchEvent(
    new CustomEvent(name, {
      bubbles: true,
      composed: true,
      detail: {
        returnToCounter: after ?? (() => counter.returnToOverview()),
        toFloor: destination === "floor",
      },
    }),
  );
}

export function counterPanes(
  host: HTMLElement,
  navigation: TillNavigation,
  change: (pane: string | null) => void,
): void {
  host.addEventListener("counter-pane", (event) => {
    if (
      navigation.read("till-tab") === "counter" &&
      navigation.read("till-view") === null &&
      !navigation.hasTableAddress()
    )
      change((event as CustomEvent<{ pane: string | null }>).detail.pane);
  });
}

export function hasTableAddress(navigation: TillNavigation): boolean {
  return (
    navigation.read("till-tab") === "order" ||
    ["till-table", "till-bill"].some((key) => navigation.read(key) !== null) ||
    (navigation.read("till-tab") !== "counter" && navigation.read("till-pane") !== null)
  );
}

export function basketBack(
  host: HTMLElement,
  destination: string,
  saveRound: () => Promise<boolean>,
): NavigationLeave | null {
  const counter = host.shadowRoot?.querySelector("till-counter-screen");
  const from = navigationGuardFor(window)?.href;
  const source = from && new URL(from).pathname;
  const target = new URL(destination).pathname;
  if (
    counter?.roundNumber !== undefined &&
    counter.store.dirty &&
    source &&
    (source.endsWith("/collect/" + counter.store.id) ||
      (/\/tabs\/counter(?:\/zone\/[^/]+)?$/.test(source) && !target.startsWith(source + "/"))) &&
    target !== source &&
    !target.includes("/collect/" + counter.store.id)
  ) {
    return {
      isDirty: () => true,
      request: async (proceed, signal) => {
        if (!(await saveRound()) || signal.aborted) return "kept";
        await proceed();
        return "proceeded";
      },
    };
  }
  if (!counter?.store.lineCount || source !== target + "/pane/basket") return null;
  return {
    isDirty: () => true,
    request: async () => {
      counter.backToCounter();
      return "kept";
    },
  };
}

export interface RoomReturn {
  zone?: string;
  blocked(): boolean;
  screen: { savingForRoom: boolean };
}

// Pay waits for the same draft save before its window opens.
export async function saveBeforeRoom(
  host: HTMLElement,
  draft: TillTableDraft,
  { screen }: RoomReturn,
) {
  screen.savingForRoom = true;
  let paying = false;
  const pay = () => {
    paying = true;
  };
  host.addEventListener("bill-pay", pay);
  try {
    return (await draft.flushForFloor()) && !paying;
  } finally {
    screen.savingForRoom = false;
    host.removeEventListener("bill-pay", pay);
  }
}

export function showRoom(host: LitElement, navigation: TillNavigation, zone: string): void {
  navigation.writeUrl({ "till-zone": zone }, true);
  // A wide till keeps its floor mounted behind the order. Replacing the URL does not notify it.
  const floor = host.renderRoot.querySelector("till-floor-screen");
  if (floor)
    void host.updateComplete.then(() => {
      if (floor.isConnected) floor.selectedZoneId = zone;
    });
}

export function showsQueue(screen: TillCounterScreen, floorBasket: boolean): boolean {
  return (
    !screen.paidPane &&
    screen.counterFloor &&
    !floorBasket &&
    !screen.orderInFlight &&
    screen.stage === "order" &&
    !screen.store.persisted &&
    screen.store.lineCount === 0
  );
}
