import { afterEach, expect, it } from "vitest";
import { render } from "lit";
import { setLocale } from "@waitron/dashboard-kit";
import type { StationDeleteImpact } from "../station-delete-settings.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
import { stationDeleteCopy, stationDeleteError } from "./station-delete-copy.js";

afterEach(() => setLocale("en"));

it.each([
  ["en", "Delete Bar?", "Delete Bar", "no preparation", "the till will ask"],
  [
    "es",
    VENUE_SERVICE_STRINGS.es["prep.delete_heading"].replace("{station}", "Bar"),
    VENUE_SERVICE_STRINGS.es["prep.delete_named"].replace("{station}", "Bar"),
    VENUE_SERVICE_STRINGS.es["prep.delete_routes_no_prep"].split("{dishes}")[1],
    VENUE_SERVICE_STRINGS.es["prep.delete_routes_ask"].split("{dishes}")[1],
  ],
] as const)(
  "distinguishes No preparation from asking for a station in %s",
  (locale, heading, confirm, noPrep, ask) => {
    setLocale(locale);
    const shared = { zones: ["Terrace"], periods: ["Lunch"], fromOtherStation: true, source: null };
    const impact: StationDeleteImpact = {
      target: { id: "bar", name: "Bar" },
      refusals: [],
      ends: [],
      removes: [],
      routes: [
        { ...shared, names: ["Coffee"], destination: { kind: "no_preparation" } },
        { ...shared, names: ["Tea"], destination: null },
        {
          ...shared,
          names: ["Soup"],
          destination: { kind: "station", name: "Kitchen" },
          source: { kind: "disabled", name: "Offline" },
        },
      ],
    };
    const copy = stationDeleteCopy("Bar", impact, () => {});
    expect(copy.heading).toBe(heading);
    expect(copy.confirm).toBe(confirm);
    const summary = copy.summary(impact);
    const host = document.createElement("div");
    render([summary.sentence, ...(summary.paragraphs ?? [])], host);
    expect(host.textContent).toContain(noPrep!);
    expect(host.textContent).toContain(ask!);
    expect(host.textContent).toContain("Lunch");
    expect(host.textContent).toContain("Terrace");
    expect(host.textContent).toContain(
      VENUE_SERVICE_STRINGS[locale]["routing.editor_reason_disabled"].replace(
        "{station}",
        "Offline",
      ),
    );
  },
);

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
