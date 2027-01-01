import type { Database } from "@waitron/db";
import { stringToThousandths } from "@waitron/shared";
import type { DeviceBinding } from "./device-session.js";
import { VENUE_SERVICE } from "./modules.js";
import { passScopeOf, readScopedPassBoard } from "./pass-board.js";
import { readCookingQuantities } from "./working-order-station-queue.js";

function dishCount(
  quantity: number,
  item: { unitName: unknown; soldInEach: boolean | null },
): number {
  return item.unitName != null && !item.soldInEach ? 1000 : quantity;
}

export async function readKitchenEntryCounts(db: Database, device: DeviceBinding) {
  const [screen] = await VENUE_SERVICE.readDeviceKitchenScreens(db, device.deviceId);
  if (!screen?.available) return {};
  if (screen.kind === "station") {
    if (!device.capabilities.includes("show-station")) return {};
    const stationIds = screen.stations.map(({ id }) => id);
    const counts = new Map(stationIds.map((id) => [id, 0]));
    const rows = await readCookingQuantities(db, stationIds);
    for (const row of rows) {
      counts.set(row.stationId, counts.get(row.stationId)! + dishCount(row.quantity, row));
    }
    return Object.fromEntries(counts);
  }
  if (!device.capabilities.includes("show-expo")) return {};
  const board = await readScopedPassBoard(db, passScopeOf(screen), {
    release: false,
    showNonPassStations: screen.showNonPassStations,
  });
  const ready = board.ready
    .flatMap(({ items }) => items)
    .reduce(
      (sum, item) =>
        item.visible && !item.informational
          ? sum + dishCount(stringToThousandths(item.qty), item)
          : sum,
      0,
    );
  return { [screen.kind]: ready };
}
