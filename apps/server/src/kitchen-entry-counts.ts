import type { Database } from "@waitron/db";
import { stringToThousandths } from "@waitron/shared";
import type { DeviceBinding } from "./device-session.js";
import { VENUE_SERVICE } from "./modules.js";
import { passScopeOf, readScopedPassBoard } from "./pass-board.js";
import { listStationQueues } from "./working-order-station-queue.js";

function dishCount(quantity: string, item: { unitName: unknown; soldInEach: boolean }): number {
  return item.unitName != null && !item.soldInEach ? 1000 : stringToThousandths(quantity);
}

export async function readKitchenEntryCounts(db: Database, device: DeviceBinding) {
  const [screen] = await VENUE_SERVICE.readDeviceKitchenScreens(db, device.deviceId);
  if (!screen?.available) return {};
  if (screen.kind === "station") {
    if (!device.capabilities.includes("show-station")) return {};
    const queues = await listStationQueues(
      db,
      screen.stations.filter(({ available }) => available).map(({ id }) => id),
    );
    return Object.fromEntries(
      Array.from(queues, ([id, groups]) => [
        id,
        groups
          .flatMap(({ items }) => items)
          .reduce(
            (sum, item) =>
              item.firedAt !== null && item.state !== "ready"
                ? sum + dishCount(item.quantity, item)
                : sum,
            0,
          ),
      ]),
    );
  }
  if (!device.capabilities.includes("show-expo")) return {};
  const board = await readScopedPassBoard(db, passScopeOf(screen), {
    release: false,
    showNonPassStations: screen.showNonPassStations,
  });
  const ready = board.ready
    .flatMap(({ items }) => items)
    .reduce(
      (sum, item) => (item.visible && !item.informational ? sum + dishCount(item.qty, item) : sum),
      0,
    );
  return { [screen.kind]: ready };
}
