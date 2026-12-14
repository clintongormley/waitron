import { kitchenStations } from "@waitron/db";
import { profileAllows } from "@waitron/layouts";
import { AppError } from "@waitron/shared";
import { inArray } from "drizzle-orm";
import type { Hono } from "hono";
import type { DeviceApiDeps } from "./device-api.js";
import { run } from "./device-api-errors.js";
import { passBoardAnswer, stationScreenOf, stationScreenSlots } from "./device-kitchen-screen.js";
import { reportStationControl, requireDevice } from "./device-session.js";
import type { Logger } from "./logger.js";
import { readScopedPassBoard } from "./pass-board.js";
import { stationPrintersDown } from "./station-outputs-down.js";
import { VENUE_SERVICE } from "./modules.js";
import "./errors.js";

export function mountDeviceStationReads(app: Hono, deps: DeviceApiDeps, log: Logger): void {
  app.get("/api/device/station-screen", (c) =>
    run(c, log, async () => {
      const device = await requireDevice(deps, c);
      const canControl = profileAllows(device, "prepare-orders");
      const control = c.req.queries("control");
      const stations = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        const screen = await stationScreenOf(tx, c, device);
        const { slots, queues } = await stationScreenSlots(tx, screen, c.req.queries("watch"));
        const live = [...queues.keys()];
        const now = new Date();
        // An Every screen can still hold ready dishes at a deleted station.
        const states = await (await VENUE_SERVICE.routingAt(tx, now)).stations();
        const down = await stationPrintersDown(tx, now, live, {
          withSwitchedOff: true,
        });
        const notices = await VENUE_SERVICE.listStationsNotices(tx, live);
        const colours = new Map(
          (live.length === 0
            ? []
            : await tx
                .select({ id: kitchenStations.id, colour: kitchenStations.colour })
                .from(kitchenStations)
                .where(inArray(kitchenStations.id, live))
          ).map(({ id, colour }) => [id, colour]),
        );
        const shown = [];
        for (const { id, name, available, switchedOff } of slots) {
          if (!available && !switchedOff) {
            shown.push({ id, name, available, switchedOff });
            continue;
          }
          const state = states.get(id);
          if (state === undefined) throw new AppError("station.not_found", { stationId: id });
          const destination = state.sendsTo === null ? undefined : states.get(state.sendsTo);
          shown.push({
            id,
            name,
            colour: colours.get(id)!,
            available,
            ...(available ? {} : { switchedOff }),
            today: {
              open: state.open,
              isDefault: state.isDefault,
              byHand: state.byHand,
              sendsTo:
                destination === undefined ? null : { id: state.sendsTo!, name: destination.name },
              why: state.why,
            },
            queue: queues.get(id)!,
            notices: notices.get(id)!,
            printersDown: down
              .filter((printer) => printer.stationId === id)
              .map(({ printerId, printerName, since }) => ({ printerId, printerName, since })),
          });
        }
        if (control !== undefined) {
          reportStationControl(
            tx,
            device,
            canControl ? live.filter((id) => control.includes(id)) : [],
          );
        }
        return shown;
      });
      return c.json({ stations, canControl });
    }),
  );

  app.get("/api/device/station-watch-board", (c) =>
    run(c, log, async () => {
      const device = await requireDevice(deps, c);
      const requested = new Set(c.req.queries("stationId"));
      return c.json(
        await deps.db.withWriteLock(async () => {
          const screen = await stationScreenOf(deps.db, c, device);
          const stations = screen.stations.filter(
            ({ id, available, switchedOff }) => (available || switchedOff) && requested.has(id),
          );
          const board = await readScopedPassBoard(
            deps.db,
            { stationIds: stations.map(({ id }) => id), zoneIds: null },
            { release: false, visibleStationsOnly: true },
          );
          return passBoardAnswer(board, { ...screen, stations });
        }),
      );
    }),
  );
}
