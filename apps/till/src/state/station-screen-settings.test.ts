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
  first.choose("kitchen", "control");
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

it("applies the current permission to a station with no saved choice", () => {
  const key = kitchenDeviceStorageKey("stationSettings", scope)!;
  localStorage.removeItem(key);
  onTestFinished(() => localStorage.removeItem(key));
  const choices = new StationScreenSettings();
  expect(choices.resolve(scope, [station], false)[0]?.role).toBe("watch");
  expect(choices.resolve(scope, [station], true)[0]?.role).toBe("control");
});

it("keeps a visible station when all remaining stations were switched off", () => {
  const settings = new StationScreenSettings();
  settings.resolve(null, [station, prep], true);
  settings.choose("prep", "off");
  expect(settings.resolve(null, [prep], false)).toEqual([{ station: prep, role: "watch" }]);
  expect(settings.resolve(null, [station, prep], true).map(({ role }) => role)).toEqual([
    "control",
    "off",
  ]);
});

it("falls back to station permissions when saved choices are not a list", () => {
  const key = kitchenDeviceStorageKey("stationSettings", scope)!;
  onTestFinished(() => localStorage.removeItem(key));
  localStorage.setItem(key, "{}");
  expect(new StationScreenSettings().resolve(scope, [station], false)).toEqual([
    { station, role: "watch" },
  ]);
});
