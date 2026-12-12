import type { BuiltInScreen } from "./built-in-screens.js";
import { isTillDestination } from "./navigation.js";
import { windowKey } from "./till-history-steps.js";
import type { TillNavigationScreen } from "./till-navigation.js";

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
export function restoreTabPage(
  screen: TillNavigationScreen,
  read: (key: string) => string | null,
): void {
  if (read("till-tab") === "counter") {
    const zone = read("till-zone");
    if (zone !== null && screen.canOpenCounterZone(zone)) return screen.restoreCounterZone(zone);
    if (screen.handheld()) return screen.restoreTab("floor", false);
  }
  const key = screen.resolveScreen(read("till-tab"));
  if (key !== undefined) screen.restoreTab(key, key === "counter");
}

/** Whether the floor or the Counter is the page shown, with no table, destination, document,
 * opening order, collection or paid pane over it. */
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
    read("till-collect") === null &&
    screen.drill() === undefined &&
    !screen.tableOpening() &&
    !screen.counterPaidOpen()
  );
}

/** Whether the page shown takes a step for each window open over it: Pay, `pay`, unless it opened
 * from a destination such as Find a bill or is the Counter's paid pane; a table's order once drawn;
 * the floor or the Counter. */
export function pageTakesWindowSteps(
  screen: TillNavigationScreen,
  address: { read(key: string): string | null; tableAddress(): unknown },
  pay: boolean,
  tableShown: () => boolean,
): boolean {
  if (pay) return !isTillDestination(screen.drill()?.kind) && !screen.counterPaidOpen();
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
