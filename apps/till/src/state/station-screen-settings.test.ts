import { expect, it, onTestFinished } from "vitest";
import { kitchenDeviceStorageKey, type ColumnScope } from "./kitchen-columns.js";
import { StationScreenSettings } from "./station-screen-settings.js";

const scope: ColumnScope = { venueId: "venue", deviceId: "kitchen", screen: "station" };
const station = {
  id: "kitchen",
  name: "Kitchen",
  available: true as const,
  today: { open: true, isDefault: true, byHand: null, sendsTo: null, why: "default" as const },
  queue: [],
  notices: [],
  printersDown: [],
};
const prep = { ...station, id: "prep", name: "Prep" };

it("keeps saved Control and Off through a permission or availability change", () => {
  localStorage.removeItem(kitchenDeviceStorageKey("stationSettings", scope)!);
  onTestFinished(() => localStorage.removeItem(kitchenDeviceStorageKey("stationSettings", scope)!));
  const first = new StationScreenSettings();
  first.resolve(scope, [station, prep], true);
  first.choose("prep", "off");
  const reload = (canControl: boolean, available = true) =>
    new StationScreenSettings()
      .resolve(
        scope,
        [station, available ? prep : { ...prep, available: false, switchedOff: true }],
        canControl,
      )
      .map(({ role }) => role);

  expect(reload(false)).toEqual(["watch", "off"]);
  expect(reload(true)).toEqual(["control", "off"]);
  expect(reload(true, false)).toEqual(["control"]);
  expect(reload(true)).toEqual(["control", "off"]);
});
