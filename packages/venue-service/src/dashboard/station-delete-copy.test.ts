import { afterEach, expect, it } from "vitest";
import { render } from "lit";
import { setLocale } from "@waitron/dashboard-kit";
import type { StationDeleteImpact } from "../station-delete-settings.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
import { routingMoveList } from "./routing-preview.js";
import { stationDeleteCopy, stationDeleteError } from "./station-delete-copy.js";

afterEach(() => setLocale("en"));

it.each(["en", "es", "eu-ES"] as const)("labels both destinations in %s", (locale) => {
  setLocale(locale);
  const words = VENUE_SERVICE_STRINGS[locale];
  const impact: StationDeleteImpact = {
    target: { id: "bar", name: "Bar" },
    refusals: [],
    ends: [],
    removes: [],
    routes: {
      zoneCount: 1,
      stations: [{ id: "bar", name: "Bar" }],
      moves: [
        {
          productId: "coffee",
          productName: "Coffee",
          zoneId: "t",
          zoneName: "Terrace",
          from: { kind: "station", stationId: "bar" },
          to: { kind: "no_preparation" },
        },
      ],
    },
  };
  const copy = stationDeleteCopy("Bar", impact, () => {});
  expect(copy.heading).toBe(words["prep.delete_heading"].replace("{station}", "Bar"));
  expect(copy.confirm).toBe(words["prep.delete_named"].replace("{station}", "Bar"));
  const host = document.createElement("div");
  render(routingMoveList(impact.routes!), host);
  expect(host.textContent).toContain(words["prep.preview_change_one"]);
  expect(host.querySelector("wt-disclosure")?.heading).toBe(
    "Bar → " + words["prep.no_preparation"],
  );
  const preview = impact.routes!;
  render(routingMoveList({ ...preview, moves: [{ ...preview.moves[0]!, to: null }] }), host);
  expect(host.querySelector("wt-disclosure")?.heading).toBe("Bar → " + words["routing.no_station"]);
});

it.each([
  ["en", "Kitchen, Bar and Terrace"],
  ["es", "Kitchen, Bar y Terrace"],
  ["ca-ES", "Kitchen, Bar i Terrace"],
  ["ca-ES-valencia", "Kitchen, Bar i Terrace"],
  ["gl-ES", "Kitchen, Bar e Terrace"],
  ["eu-ES", "Kitchen, Bar eta Terrace"],
])("joins the linked screen names in the delete refusal in %s", (locale, names) => {
  setLocale(locale);
  const refusal = {
    code: "station.screen_in_use",
    params: { count: 3 },
    targets: [
      { id: "kitchen", name: "Kitchen", profileId: "profile-kitchen" },
      { id: "bar", name: "Bar", profileId: "profile-bar" },
      { id: "terrace", name: "Terrace", profileId: "profile-terrace" },
    ],
  };
  const impact: StationDeleteImpact = {
    target: { id: "bar", name: "Bar" },
    refusals: [refusal],
    ends: [],
    removes: [],
  };
  const host = document.createElement("div");
  render(stationDeleteCopy("Bar", impact, () => {}).refusal(refusal), host);
  expect(host.textContent).toContain(names);
  expect(Array.from(host.querySelectorAll("a"), (link) => link.textContent)).toEqual([
    "Kitchen",
    "Bar",
    "Terrace",
  ]);
});

it.each([
  [
    "en",
    "Choose another default station on Routes first.",
    "Move the bound screens first.",
    "Move the bound screen first.",
    "3 dishes are still waiting or being prepared.",
    "The change could not be saved.",
  ],
  [
    "es",
    VENUE_SERVICE_STRINGS.es["prep.delete_default"],
    VENUE_SERVICE_STRINGS.es["prep.delete_screen_error"],
    VENUE_SERVICE_STRINGS.es["prep.delete_screen_error_one"],
    VENUE_SERVICE_STRINGS.es["prep.delete_work"].replace("{count}", "3"),
    VENUE_SERVICE_STRINGS.es["prep.save_error"],
  ],
] as const)(
  "explains delete action refusals and unexpected failures in %s",
  (locale, defaultLine, screens, screen, work, fallback) => {
    setLocale(locale);
    expect(stationDeleteError({ code: "station.is_default" })).toBe(defaultLine);
    expect(stationDeleteError({ code: "station.screen_in_use", params: { count: 2 } })).toBe(
      screens,
    );
    expect(stationDeleteError({ code: "station.screen_in_use", params: { count: 1 } })).toBe(
      screen,
    );
    expect(stationDeleteError({ code: "station.work_in_progress", params: { count: 3 } })).toBe(
      work,
    );
    expect(stationDeleteError(new Error("private diagnostic"))).toBe(fallback);
  },
);

it.each([
  ["station_printers", "Bar and Grill will stop printing tickets for this station."],
  ["station_profile_screens", "Devices with the Bar and Grill profiles will stop showing it."],
])("explains only the affected %s", (key, sentence) => {
  const targets = [
    { id: "b", name: "Bar" },
    { id: "g", name: "Grill" },
  ];
  const impact = {
    target: { id: "s", name: "Station" },
    refusals: [],
    ends: [],
    removes: [{ key, count: 2, targets }],
  };
  const copy = stationDeleteCopy("Station", impact, () => {});
  expect(copy.summary(impact)).toMatchObject({ sentence, paragraphs: [] });
});
