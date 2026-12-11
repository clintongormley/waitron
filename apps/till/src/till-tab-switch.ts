import type { BuiltInScreen } from "./built-in-screens.js";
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
