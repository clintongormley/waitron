import { VENUE_SERVICE_STRINGS } from "./strings.js";
import { setHelpMode } from "@waitron/ui/src/help-mode.js";
import { CALENDAR_COLOURS } from "../hours-types.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtColourChooser } from "@waitron/ui/src/components/wt-colour-chooser.js";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host, mount as mountHtml } from "@waitron/ui/src/test-helpers.js";
import {
  refusalOf,
  type StationEditor,
  type StationEditorSave,
  type StationEditorStation,
} from "./station-editor.js";

afterEach(() => {
  setHelpMode(false);
  cleanup();
  setLocale("en");
});

const GRILL: StationEditorStation = {
  id: "grill",
  name: "Grill",
  colour: "orange",
  active: true,
  showsRestOfOrder: false,
  printMovedSlips: true,
  ticketGrouping: "combined",
  printHeldWork: false,
  waitsForPass: false,
  bumpMode: "line",
  changesAfterSending: "held-or-waiting",
  printerIds: ["epson"],
  warmAfterMinutes: 5,
  overdueAfterMinutes: 12,
  forgottenAfterMinutes: 15,
  readyWarningAfterMinutes: 3,
  isDefault: false,
  whenClosedSendsTo: null,
};

const STATIONS = [
  { id: "grill", name: "Grill", colour: "orange" as const },
  { id: "bar", name: "Bar", colour: "blue" as const },
  { id: "pizza", name: "Pizza oven", colour: "orange" as const },
];

async function mount(
  station: StationEditorStation = GRILL,
  { canManagePrinters = true, locale = "en" as string } = {},
) {
  setLocale(locale);
  const el = (await mountHtml("<prep-station-editor></prep-station-editor>")) as StationEditor;
  el.station = station;
  el.printers = [
    { id: "epson", name: "Epson", paperWidth: "80mm" },
    { id: "star", name: "Star", paperWidth: "58mm" },
    { id: "old", name: "Old printer", active: false, paperWidth: "58mm" },
    { id: "pass", name: "Pass printer", paperWidth: "80mm" },
  ];
  el.stations = STATIONS;
  el.canManagePrinters = canManagePrinters;
  el.open = true;
  await el.updateComplete;
  return el;
}

const $ = <T extends Element = HTMLElement>(el: StationEditor, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const nameField = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-input"]>(el, "wt-input[name=stationName]")!;
const printersField = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-combobox"]>(el, "wt-combobox[name=printerIds]");
const restSwitch = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-switch"]>(el, "wt-switch[name=showsRestOfOrder]")!;
const movedField = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-switch"]>(el, "wt-switch[name=printMovedSlips]")!;
const groupingField = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-segmented-control"]>(
    el,
    "wt-segmented-control[name=ticketGrouping]",
  )!;
const bumpField = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-segmented-control"]>(el, "wt-segmented-control[name=bumpMode]")!;
const changesField = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-segmented-control"]>(
    el,
    "wt-segmented-control[name=changesAfterSending]",
  )!;
const heldSwitch = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-switch"]>(el, "wt-switch[name=printHeldWork]")!;
const waitsSwitch = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-switch"]>(el, "wt-switch[name=waitsForPass]")!;
const waitsHint = (el: StationEditor) => $(el, "[data-test=waits-for-pass-hint]")!;
async function flipWaits(el: StationEditor, checked: boolean) {
  waitsSwitch(el).dispatchEvent(new CustomEvent("wt-change", { detail: { checked } }));
  await el.updateComplete;
}
const saveButton = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=save-station-edit]")!;
const timingField = (el: StationEditor, name: string) =>
  $<HTMLElementTagNameMap["wt-number-stepper"]>(el, `wt-number-stepper[name=${name}]`)!;
const formMessage = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-form-actions"]>(el, "wt-form-actions")!.error;
const fold = (el: StationEditor, name: string) =>
  $<HTMLElementTagNameMap["wt-disclosure"]>(el, `wt-disclosure[data-test=${name}]`)!;
async function openFold(el: StationEditor, name: string) {
  const section = fold(el, name);
  await userEvent.click(section.shadowRoot!.querySelector("button")!);
  await section.whenSettled();
}

async function rename(el: StationEditor, value: string) {
  nameField(el).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await el.updateComplete;
}
async function setTiming(el: StationEditor, name: string, value: string) {
  timingField(el, name).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await el.updateComplete;
}
async function pickPrinters(el: StationEditor, values: string[]) {
  printersField(el)!.dispatchEvent(new CustomEvent("wt-change", { detail: { values } }));
  await el.updateComplete;
}
async function flipRest(el: StationEditor, checked: boolean) {
  restSwitch(el).dispatchEvent(new CustomEvent("wt-change", { detail: { checked } }));
  await el.updateComplete;
}
async function flipMoved(el: StationEditor, checked: boolean) {
  movedField(el).dispatchEvent(new CustomEvent("wt-change", { detail: { checked } }));
  await el.updateComplete;
}
function saves(el: StationEditor) {
  const seen: StationEditorSave[] = [];
  el.addEventListener("station-save", (event) =>
    seen.push((event as CustomEvent<StationEditorSave>).detail),
  );
  return seen;
}
const picker = (el: StationEditor) => $<WtColourChooser>(el, "wt-colour-chooser[name=colour]")!;
const tile = (el: StationEditor, colour: string) =>
  picker(el).shadowRoot!.querySelector<HTMLButtonElement>(`[role=radio][data-value="${colour}"]`)!;
async function pickColour(el: StationEditor, colour: string) {
  picker(el).show();
  await userEvent.click(tile(el, colour));
  await el.updateComplete;
}
async function save(el: StationEditor) {
  $(el, "[data-test=save-station-edit]")!.click();
  await el.updateComplete;
}

it("opens with the station's name, printers and rest-of-order choice, the name required", async () => {
  const el = await mount({ ...GRILL, showsRestOfOrder: true });
  expect($(el, "wt-modal")!.getAttribute("heading")).toBe("Edit station");
  expect(nameField(el).value).toBe("Grill");
  expect(nameField(el).required).toBe(true);
  expect(printersField(el)!.multiple).toBe(true);
  expect(printersField(el)!.values).toEqual(["epson"]);
  expect(restSwitch(el).checked).toBe(true);
  expect(restSwitch(el).label).toBe("Also list the order's dishes from other stations");
  expect(fold(el, "station-screen").summary).toContain("also list dishes from other stations");
});

it("sends the name, printers and rest-of-order choice in one save", async () => {
  const el = await mount();
  const seen = saves(el);
  await rename(el, "  Hot grill ");
  await pickPrinters(el, ["epson", "star"]);
  await flipRest(el, true);
  await save(el);
  expect(seen).toEqual([
    { name: "Hot grill", printerIds: ["epson", "star"], showsRestOfOrder: true },
  ]);
});

it("sends only what changed, so a name change carries no printers", async () => {
  const el = await mount();
  const seen = saves(el);
  await rename(el, "Hot grill");
  await save(el);
  await pickPrinters(el, ["star"]);
  await save(el);
  expect(seen).toEqual([{ name: "Hot grill" }, { name: "Hot grill", printerIds: ["star"] }]);
});

it("offers every active printer, and keeps a chosen disabled one", async () => {
  const el = await mount({ ...GRILL, printerIds: ["epson", "old"] });
  const options = printersField(el)!.options;
  expect(options.map(({ value, disabled }) => [value, !!disabled])).toEqual([
    ["epson", false],
    ["star", false],
    ["old", false],
    ["pass", false],
  ]);
  expect(options.map(({ label, trailing, description }) => [label, trailing, description])).toEqual(
    [
      ["Epson", "80 mm", undefined],
      ["Star", "58 mm", undefined],
      ["Old printer", "58 mm · switched off", undefined],
      ["Pass printer", "80 mm", undefined],
    ],
  );
});

it.each([
  ["ca-ES", "Desa", VENUE_SERVICE_STRINGS["ca-ES"]["prep.new_station"]],
  ["ca-ES-valencia", "Guarda", VENUE_SERVICE_STRINGS["ca-ES-valencia"]["prep.new_station"]],
] as const)("words the station editor in %s", async (locale, save, addHeading) => {
  const el = await mount(GRILL, { locale });
  const words = () => ({
    heading: $<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!.heading,
    name: nameField(el).label,
    colour: $<HTMLElementTagNameMap["wt-colour-chooser"]>(el, "wt-colour-chooser")!.label,
    printers: printersField(el)!.label,
    search: printersField(el)!.searchPlaceholder,
    cancel: $(el, "[data-test=cancel-station-edit]")!.textContent!.trim(),
    save: $(el, "[data-test=save-station-edit]")!.textContent!.trim(),
  });
  const ca: Partial<Record<string, string>> = VENUE_SERVICE_STRINGS["ca-ES"];
  expect(words()).toEqual({
    heading: ca["prep.edit_station"],
    name: ca["prep.name"],
    colour: ca["prep.colour"],
    printers: ca["prep.printers"],
    search: ca["prep.printers"],
    cancel: ca["prep.cancel"],
    save,
  });
  el.adding = true;
  await el.updateComplete;
  expect(words().heading).toBe(addHeading);
});

it("leaves out a switched-off printer the station does not print on", async () => {
  const el = await mount();
  expect(printersField(el)!.options.map(({ value, disabled }) => [value, !!disabled])).toEqual([
    ["epson", false],
    ["star", false],
    ["pass", false],
  ]);
});

it("leaves out a switched-off printer once it is unticked", async () => {
  const el = await mount({ ...GRILL, printerIds: ["epson", "old"] });
  await pickPrinters(el, ["epson"]);
  expect(printersField(el)!.options.map(({ value, disabled }) => [value, !!disabled])).toEqual([
    ["epson", false],
    ["star", false],
    ["pass", false],
  ]);
});

it.each([
  ["en", "80 mm", "58 mm · switched off"],
  ["es", "80 mm", "58 mm · desactivada"],
] as const)(
  "lists each printer by its name with its paper and state in grey, in %s",
  async (locale, epson, old) => {
    const el = await mount({ ...GRILL, printerIds: ["epson", "old"] }, { locale });
    const root = printersField(el)!.shadowRoot!;
    await userEvent.click(root.querySelector("button.trigger")!);
    await vi.waitFor(() => expect(root.querySelectorAll('[role="option"]').length).toBe(4));
    const rows = [...root.querySelectorAll<HTMLElement>('[role="option"]')].map((row) => [
      row.querySelector(".option-label")!.textContent!.trim(),
      row.querySelector(".option-trailing")?.textContent!.trim(),
    ]);
    expect(rows).toContainEqual(["Epson", epson]);
    expect(rows).toContainEqual(["Old printer", old]);
    expect(rows.every(([label]) => !label!.includes("·"))).toBe(true);
    expect(root.querySelector("button.trigger")!.textContent).not.toContain("mm");
  },
);

it.each([
  ["without hardware.manage", GRILL, false],
  ["for a switched-off station", { ...GRILL, active: false }, true],
] as const)("shows printers as a read-out %s and never sends them", async (_, station, can) => {
  const el = await mount({ ...station, printerIds: ["epson", "star"] }, { canManagePrinters: can });
  const seen = saves(el);
  expect(printersField(el)).toBeNull();
  const readout = $(el, "[data-test=station-printers]")!;
  expect(readout.textContent).toContain("Ticket printers");
  expect(readout.textContent).toContain("Epson, Star");
  await rename(el, "Hot grill");
  await flipRest(el, true);
  await save(el);
  expect(seen).toEqual([{ name: "Hot grill", showsRestOfOrder: true }]);
});

it("reads None for a station that prints nowhere", async () => {
  const el = await mount({ ...GRILL, printerIds: [] }, { canManagePrinters: false });
  expect($(el, "[data-test=station-printers]")!.textContent).toContain("None");
});

it("explains a blank name beside the field without sending anything", async () => {
  const el = await mount();
  const seen = saves(el);
  await rename(el, "  ");
  await save(el);
  expect(seen).toEqual([]);
  expect(nameField(el).error).toBe("Enter a name.");
  expect(formMessage(el)).toBe("");
  expect($<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=save-station-edit]")!.disabled).toBe(
    true,
  );
  await rename(el, "Grill two");
  expect(nameField(el).error).toBe("");
  expect(formMessage(el)).toBe("");
});

it.each([
  ["printer.not_found", { printerId: "star" }],
  ["management.request_invalid", { field: "printerIds" }],
] as const)("puts a %s refusal under Printers", async (code, params) => {
  const el = await mount();
  await pickPrinters(el, ["star"]);
  el.refusal = { code, params };
  await el.updateComplete;
  expect(printersField(el)!.error).toBe("One or more selected printers cannot be assigned.");
  expect(nameField(el).error).toBe("");
  expect(formMessage(el)).toBe("");
  await pickPrinters(el, ["epson", "star"]);
  expect(printersField(el)!.error).toBe("");
  expect(formMessage(el)).toBe("");
});

it("puts a hardware.manage refusal under Printers", async () => {
  const el = await mount();
  await pickPrinters(el, ["star"]);
  el.refusal = { code: "authorization.not_permitted", params: { permission: "hardware.manage" } };
  await el.updateComplete;
  expect(printersField(el)!.error).toBe("You can't change printers.");
  expect(formMessage(el)).toBe("");
});

it("puts a taken name under the name and anything else above the buttons", async () => {
  const el = await mount();
  await rename(el, "Bar");
  el.refusal = { code: "station.name_taken" };
  await el.updateComplete;
  expect(nameField(el).error).toBe("This name is already in use.");
  expect(printersField(el)!.error).toBe("");
  el.refusal = { code: "connection.failed" };
  await el.updateComplete;
  expect(nameField(el).error).toBe("");
  expect(formMessage(el)).toBe("The change could not be saved.");
  el.refusal = { code: "station.not_found", params: { stationId: "grill" } };
  await el.updateComplete;
  expect(formMessage(el)).toBe("The change could not be saved. This station could not be found.");
});

it("closes once saved, or stays open on an edit made while saving", async () => {
  const el = await mount();
  await rename(el, "Hot grill");
  await save(el);
  await rename(el, "Hotter grill");
  expect(el.saved()).toBe(false);
  await el.updateComplete;
  expect($<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!.open).toBe(true);
  expect(el.dirty).toBe(true);
  await save(el);
  expect(el.saved()).toBe(true);
  expect(el.dirty).toBe(false);
});

it("reads in Spanish", async () => {
  const el = await mount(GRILL, { locale: "es" });
  expect($(el, "wt-modal")!.getAttribute("heading")).toBe(
    VENUE_SERVICE_STRINGS.es["prep.edit_station"],
  );
  expect(printersField(el)!.label).toBe(VENUE_SERVICE_STRINGS.es["prep.printers"]);
  expect(restSwitch(el).label).toBe(VENUE_SERVICE_STRINGS.es["prep.shows_rest_of_order"]);
});

it("ignores a cancel and a save while busy", async () => {
  const el = await mount();
  const seen = saves(el);
  await rename(el, "Hot grill");
  el.busy = true;
  await el.updateComplete;
  await save(el);
  expect(seen).toEqual([]);
  expect(await $<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!.requestClose("cancel")).toBe(
    false,
  );
});

it("tells its host when it is cancelled", async () => {
  const el = await mount();
  let cancelled = 0;
  el.addEventListener("station-close", () => cancelled++);
  const modal = $<HTMLElementTagNameMap["wt-modal"]>(el, "wt-modal")!;
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  $(el, "[data-test=cancel-station-edit]")!.click();
  await closed;
  await expect.poll(() => cancelled).toBe(1);
  expect(el.open).toBe(false);
});

it("names a printer it cannot find by its id", async () => {
  const el = await mount({ ...GRILL, printerIds: ["gone"] }, { canManagePrinters: false });
  expect($(el, "[data-test=station-printers]")!.textContent).toContain("gone");
});

it("does not close on a saved() with no save sent", async () => {
  const el = await mount();
  expect(el.saved()).toBe(false);
  expect(el.open).toBe(true);
});

it("reads a refusal's code and params, and a bare rejection as a server failure", () => {
  expect(refusalOf({ code: "printer.not_found", params: { id: "x" } })).toEqual({
    code: "printer.not_found",
    params: { id: "x" },
  });
  expect(refusalOf("boom")).toEqual({ code: "server.internal" });
  expect(refusalOf({ code: "station.name_taken", params: "odd" })).toEqual({
    code: "station.name_taken",
  });
});

it("keeps a printer choice it can no longer send out of the save when the station is switched off meanwhile", async () => {
  const el = await mount();
  const seen = saves(el);
  await pickPrinters(el, ["star"]);
  el.station = { ...GRILL, active: false };
  await el.updateComplete;
  expect(printersField(el)).toBeNull();
  expect($(el, "[data-test=station-printers]")!.textContent).toContain("Epson");
  expect($(el, "[data-test=station-printers]")!.textContent).not.toContain("Star");
  expect(el.shadowRoot!.textContent).toContain("Enable the station to change its printers.");
  const button = $<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=save-station-edit]")!;
  expect(button.disabled).toBe(true);
  expect(button.variant).toBe("secondary");
  await save(el);
  expect(seen).toEqual([]);
  expect(el.open).toBe(true);
  await rename(el, "Hot grill");
  expect(button.disabled).toBe(false);
  expect(button.variant).toBe("primary");
  await save(el);
  expect(seen).toEqual([{ name: "Hot grill" }]);
  expect(el.saved()).toBe(false);
  expect(el.dirty).toBe(true);
});

const LATE_FLAGS = ["warmAfterMinutes", "overdueAfterMinutes", "forgottenAfterMinutes"] as const;
const STATION_MINUTES = [...LATE_FLAGS, "readyWarningAfterMinutes"] as const;
it("marks Overdue as it is typed below Late and holds Save until corrected", async () => {
  const el = await mount();
  const seen = saves(el);
  const overdue = timingField(el, "overdueAfterMinutes");
  await openFold(el, "station-screen");
  const modal = $(el, "wt-modal")!;
  const title = modal.shadowRoot!.querySelector("h2")!;
  const top = title.getBoundingClientRect().top;
  const body = modal.shadowRoot!.querySelector(".body")!;
  body.scrollTop = body.scrollHeight;
  expect(body.scrollTop).toBeGreaterThan(0);
  expect(title.getBoundingClientRect().top).toBe(top);
  const input = overdue.shadowRoot!.querySelector("input")!;
  expect(input.type).toBe("text");
  expect(input.inputMode).toBe("numeric");
  await userEvent.fill(input, "4");
  expect(overdue.error).toBe("Make it longer than Late (5).");
  expect(formMessage(el)).toBe("");
  expect(saveButton(el).variant).toBe("secondary");
  expect(saveButton(el).disabled).toBe(true);
  expect(fold(el, "station-screen").open).toBe(true);
  await save(el);
  expect(seen).toEqual([]);
  await userEvent.fill(input, "6");
  expect(overdue.error).toBe("");
  expect(formMessage(el)).toBe("");
  expect(saveButton(el).disabled).toBe(false);
  await save(el);
  expect(seen).toEqual([{ overdueAfterMinutes: 6 }]);
});

it("folds advanced fields and opens a closed section for its server refusal", async () => {
  const el = await mount();
  const folds = [...el.shadowRoot!.querySelectorAll("wt-disclosure")];
  expect(folds.map(({ heading, open }) => [heading, open])).toEqual([
    ["Tickets", false],
    ["When it is closed", false],
    ["Station screen", false],
  ]);
  const closed = fold(el, "when-closed");
  expect(closed.summary).toBe("Ask each time");
  expect(fold(el, "tickets").summary).toBe(
    "Slip when dishes move table · identical dishes on one line · changes while held or waiting",
  );
  expect(fold(el, "station-screen").summary).toBe(
    "Late after 5 min · overdue 12 · forgotten 15 · ready warning 3 · done one item at a time",
  );
  await openFold(el, "when-closed");
  expect(closed.querySelector("[data-test=expanded-summary]")?.textContent).toBe("Ask each time");
  await pickClosed(el, "bar");
  await userEvent.click(closed.shadowRoot!.querySelector("button")!);
  await closed.whenSettled();
  expect(closed.summary).toBe("Bar");
  expect(closed.open).toBe(false);
  el.refusal = { code: "station.destination_invalid", params: { reason: "inactive" } };
  await el.updateComplete;
  await closed.updateComplete;
  expect(closed.open).toBe(true);
  expect(fold(el, "tickets").open).toBe(false);
  expect(fold(el, "station-screen").open).toBe(false);
  expect(closedField(el)!.error).toBe("Choose another active station.");
  expect(formMessage(el)).toBe("");
  expect(nameField(el).error).toBe("");
  expect(saveButton(el).disabled).toBe(false);
  await pickClosed(el, "pizza");
  expect(closedField(el)!.error).toBe("");
  expect(formMessage(el)).toBe("");
  expect(closed.open).toBe(true);
});

it("opens on the station's own minutes, each required, with no placeholder and no venue note", async () => {
  const el = await mount();
  expect(STATION_MINUTES.map((name) => timingField(el, name).value)).toEqual([
    "5",
    "12",
    "15",
    "3",
  ]);
  expect(STATION_MINUTES.map((name) => timingField(el, name).placeholder)).toEqual([
    "",
    "",
    "",
    "",
  ]);
  expect(STATION_MINUTES.map((name) => timingField(el, name).label)).toEqual([
    "Late after",
    "Overdue after",
    "Forgotten after",
    "Ready warning after",
  ]);
  for (const name of STATION_MINUTES) {
    expect(timingField(el, name).required).toBe(true);
    expect(timingField(el, name).unit).toBe("min");
    expect(timingField(el, name).shadowRoot!.querySelector("input")!.type).toBe("text");
    expect(timingField(el, name).hint).toBe("");
  }
  expect($(el, "#timing-inheritance")).toBeNull();
});

it("a cleared minutes field shows an inline error and sends nothing", async () => {
  const el = await mount();
  const seen = saves(el);
  await setTiming(el, "warmAfterMinutes", "");
  await save(el);
  expect(seen).toEqual([]);
  expect(timingField(el, "warmAfterMinutes").error).toBe(
    "Use whole minutes with Late < Overdue < Forgotten.",
  );
  expect(formMessage(el)).toBe("");
  expect(saveButton(el).disabled).toBe(true);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(timingField(el, "warmAfterMinutes"));
  await setTiming(el, "warmAfterMinutes", "4");
  await save(el);
  expect(seen).toEqual([{ warmAfterMinutes: 4 }]);
});

it("sends a typed minute, and nothing for a minute typed back as its stored value", async () => {
  const el = await mount();
  const seen = saves(el);
  await setTiming(el, "warmAfterMinutes", "3");
  await save(el);
  expect(seen).toEqual([{ warmAfterMinutes: 3 }]);
  expect(el.saved()).toBe(true);
  const again = await mount();
  const seenAgain = saves(again);
  await setTiming(again, "warmAfterMinutes", "05");
  expect(saveButton(again).disabled).toBe(true);
  await save(again);
  expect(seenAgain).toEqual([]);
});

it("sends a rename and a timing in one save", async () => {
  const el = await mount();
  const seen = saves(el);
  await rename(el, "Pass");
  await setTiming(el, "forgottenAfterMinutes", "20");
  await save(el);
  expect(seen).toEqual([{ name: "Pass", forgottenAfterMinutes: 20 }]);
});

it.each(["0", "1.5", "abc", "2147483648"])(
  "marks and focuses Late for %s without sending anything",
  async (value) => {
    const el = await mount();
    const seen = saves(el);
    await setTiming(el, "warmAfterMinutes", value);
    await save(el);
    expect(seen).toEqual([]);
    expect(timingField(el, "warmAfterMinutes").error).toBe(
      "Use whole minutes with Late < Overdue < Forgotten.",
    );
    expect(timingField(el, "overdueAfterMinutes").error).toBe("");
    expect(formMessage(el)).toBe("");
    const button = $<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=save-station-edit]")!;
    expect(button.disabled).toBe(true);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(timingField(el, "warmAfterMinutes"));
    await setTiming(el, "warmAfterMinutes", "4");
    expect(timingField(el, "warmAfterMinutes").error).toBe("");
    expect(formMessage(el)).toBe("");
    expect(button.disabled).toBe(false);
    await save(el);
    expect(seen).toEqual([{ warmAfterMinutes: 4 }]);
  },
);

it("holds the timings in order against the station's own minutes", async () => {
  const warm = await mount();
  const seen = saves(warm);
  await setTiming(warm, "warmAfterMinutes", "012");
  await save(warm);
  expect(seen).toEqual([]);
  expect(timingField(warm, "warmAfterMinutes").error).toBe("");
  expect(timingField(warm, "overdueAfterMinutes").error).toBe("Make it longer than Late (012).");

  const forgotten = await mount();
  await setTiming(forgotten, "overdueAfterMinutes", "016");
  await save(forgotten);
  expect(timingField(forgotten, "overdueAfterMinutes").error).toBe("");
  expect(timingField(forgotten, "forgottenAfterMinutes").error).toBe(
    "Make it longer than Overdue (016).",
  );
});

it.each([
  ["station.thresholds_invalid", "overdueAfterMinutes"],
  ["management.request_invalid", "forgottenAfterMinutes"],
] as const)("puts a %s refusal naming %s under that field", async (code, field) => {
  const el = await mount();
  await setTiming(el, "warmAfterMinutes", "3");
  const section = fold(el, "station-screen");
  expect(section.open).toBe(false);
  el.refusal = { code, params: { field } };
  await el.updateComplete;
  await section.updateComplete;
  expect(section.open).toBe(true);
  expect(timingField(el, field).error).toBe("Use whole minutes with Late < Overdue < Forgotten.");
  expect(nameField(el).error).toBe("");
  expect(formMessage(el)).toBe("");
  expect($<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=save-station-edit]")!.disabled).toBe(
    false,
  );
});

it("keeps the folded Station screen summary readable while a minute is blank", async () => {
  const el = await mount();
  await openFold(el, "station-screen");
  await setTiming(el, "warmAfterMinutes", "");
  await setTiming(el, "readyWarningAfterMinutes", "");
  const section = fold(el, "station-screen");
  await userEvent.click(section.shadowRoot!.querySelector("button")!);
  await section.whenSettled();
  expect(section.open).toBe(false);
  expect(section.shadowRoot!.querySelector('[part="summary"]')?.textContent).toBe(
    "Late — · overdue 12 · forgotten 15 · ready warning — · done one item at a time",
  );
});

it("puts a connection failure at the bottom only, marking no timing", async () => {
  const el = await mount();
  await setTiming(el, "warmAfterMinutes", "3");
  el.refusal = { code: "connection.failed" };
  await el.updateComplete;
  expect(STATION_MINUTES.map((name) => timingField(el, name).error)).toEqual(["", "", "", ""]);
  expect(formMessage(el)).toBe("The change could not be saved.");
});

it("reads the timings in Spanish", async () => {
  const el = await mount(GRILL, { locale: "es" });
  const labels = VENUE_SERVICE_STRINGS.es;
  expect(["En espera", labels["prep.health.overdue"]]).not.toContain(labels["prep.health.warm"]);
  expect(LATE_FLAGS.map((name) => timingField(el, name).label)).toEqual([
    VENUE_SERVICE_STRINGS.es["prep.warm"],
    VENUE_SERVICE_STRINGS.es["prep.overdue"],
    VENUE_SERVICE_STRINGS.es["prep.forgotten"],
  ]);
  await setTiming(el, "warmAfterMinutes", "0");
  await save(el);
  expect(timingField(el, "warmAfterMinutes").error).toBe(
    VENUE_SERVICE_STRINGS.es["prep.threshold_invalid"],
  );
  expect(timingField(el, "warmAfterMinutes").hint).toBe("");
});

it("explains timings out of order beside the field in Spanish without sending anything", async () => {
  const el = await mount(
    { ...GRILL, warmAfterMinutes: 5, overdueAfterMinutes: 10, forgottenAfterMinutes: 15 },
    { locale: "es" },
  );
  const seen = saves(el);
  await setTiming(el, "warmAfterMinutes", "10");
  await save(el);
  expect(seen).toEqual([]);
  expect(timingField(el, "warmAfterMinutes").error).toBe("");
  expect(timingField(el, "overdueAfterMinutes").error).toBe(
    VENUE_SERVICE_STRINGS.es["prep.threshold_after"]
      .replace("{flag}", VENUE_SERVICE_STRINGS.es["prep.health.warm"])
      .replace("{minutes}", "10"),
  );
  expect(formMessage(el)).toBe("");
  const button = $<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=save-station-edit]")!;
  expect(button.disabled).toBe(true);
  expect(fold(el, "station-screen").open).toBe(true);
  await setTiming(el, "warmAfterMinutes", "9");
  expect(timingField(el, "overdueAfterMinutes").error).toBe("");
  expect(formMessage(el)).toBe("");
  expect(button.disabled).toBe(false);
});

it("saves and reloads a colour", async () => {
  const el = await mount();
  const seen = saves(el);
  expect(tile(el, "orange").getAttribute("aria-checked")).toBe("true");
  await pickColour(el, "teal");
  await save(el);
  expect(seen).toEqual([{ colour: "teal" }]);
  expect(el.saved()).toBe(true);
  await el.updateComplete;
  el.station = { ...GRILL, colour: "teal" };
  el.open = true;
  await el.updateComplete;
  await picker(el).updateComplete;
  expect(tile(el, "teal").getAttribute("aria-checked")).toBe("true");
  expect(tile(el, "orange").getAttribute("aria-checked")).toBe("false");
  const button = $<HTMLElementTagNameMap["wt-button"]>(el, "[data-test=save-station-edit]")!;
  expect([button.variant, button.disabled]).toEqual(["secondary", true]);
});

it("offers another station's colour with its name, and never names the station being edited", async () => {
  const el = await mount();
  await picker(el).updateComplete;
  expect(tile(el, "orange").getAttribute("aria-label")).toBe("Orange, used by Pizza oven");
  expect(tile(el, "blue").getAttribute("aria-label")).toBe("Blue, used by Bar");
  expect(picker(el).shadowRoot!.textContent).not.toContain("Grill");
  expect($(el, ".form > wt-input[name=stationName] + wt-colour-chooser")).not.toBeNull();
});

it("puts a colour refusal under Colour", async () => {
  const el = await mount();
  await pickColour(el, "teal");
  el.refusal = { code: "management.request_invalid", params: { field: "colour" } };
  await el.updateComplete;
  expect(picker(el).error).toBe("Choose one of these colours.");
  expect(nameField(el).error).toBe("");
  expect(formMessage(el)).toBe("");
  await pickColour(el, "cyan");
  expect(picker(el).error).toBe("");
  expect(formMessage(el)).toBe("");
});

it("offers Print a slip when sent dishes move table as a switch, in Tickets", async () => {
  const on = await mount();
  expect(movedField(on).label).toBe("Print a slip when sent dishes move table");
  expect(movedField(on).checked).toBe(true);
  expect(movedField(on).closest("wt-disclosure")).toBe(fold(on, "tickets"));
});

it("draws yes/no settings as switches, a few named choices as joined buttons, and only lists as dropdowns", async () => {
  const el = await mount();
  const names = (selector: string) =>
    [...el.shadowRoot!.querySelectorAll(selector)].map((field) => field.getAttribute("name"));
  expect(names("wt-switch")).toEqual([
    "waitsForPass",
    "printMovedSlips",
    "printHeldWork",
    "showsRestOfOrder",
  ]);
  expect(names("wt-segmented-control")).toEqual([
    "ticketGrouping",
    "changesAfterSending",
    "bumpMode",
  ]);
  expect(names("wt-combobox")).toEqual(["printerIds", "whenClosedSendsTo"]);
});

it("opens on the station's ticket grouping and held printing, after MOVED slips", async () => {
  const el = await mount({ ...GRILL, ticketGrouping: "separate", printHeldWork: true });
  expect(groupingField(el).label).toBe("Identical dishes on a station ticket");
  expect(groupingField(el).value).toBe("separate");
  expect(groupingField(el).options.map(({ value, label }) => [value, label])).toEqual([
    ["combined", "One line: 3 × Burger"],
    ["separate", "A line each: 1 × Burger, three times"],
  ]);
  expect(groupingField(el).hint).toBe(
    "Applies to new station tickets, reprints and Finish table cancellation slips.",
  );
  expect(heldSwitch(el).label).toBe("Print held groups in advance");
  expect(heldSwitch(el).checked).toBe(true);
  expect($(el, "[data-test=held-work-hint]")!.textContent).toBe(
    "Prints a held group at once, marked HOLD, and again marked FIRE when it is fired.",
  );
  const fields = [
    ...el.shadowRoot!.querySelectorAll("wt-switch, wt-combobox, wt-segmented-control"),
  ];
  expect(fields.indexOf(groupingField(el))).toBe(fields.indexOf(movedField(el)) + 1);
  expect(fields.indexOf(heldSwitch(el))).toBe(fields.indexOf(groupingField(el)) + 1);
  cleanup();
  const plain = await mount();
  expect(groupingField(plain).value).toBe("combined");
  expect(heldSwitch(plain).checked).toBe(false);
});

it("sends only a changed ticket grouping or held printing, and nothing for a choice put back", async () => {
  const el = await mount();
  const seen = saves(el);
  const pickGrouping = async (value: string) => {
    groupingField(el).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await el.updateComplete;
  };
  const flipHeld = async (checked: boolean) => {
    heldSwitch(el).dispatchEvent(new CustomEvent("wt-change", { detail: { checked } }));
    await el.updateComplete;
  };
  await pickGrouping("separate");
  expect(saveButton(el).disabled).toBe(false);
  await pickGrouping("combined");
  expect(saveButton(el).disabled).toBe(true);
  await flipHeld(true);
  expect(saveButton(el).disabled).toBe(false);
  await flipHeld(false);
  expect(saveButton(el).disabled).toBe(true);
  await pickGrouping("separate");
  await save(el);
  expect(seen).toEqual([{ ticketGrouping: "separate" }]);
  cleanup();
  const held = await mount();
  const heldSeen = saves(held);
  heldSwitch(held).dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await held.updateComplete;
  await save(held);
  expect(heldSeen).toEqual([{ printHeldWork: true }]);
});

it("reads the ticket grouping and held printing in Spanish", async () => {
  const el = await mount(GRILL, { locale: "es" });
  expect(groupingField(el).label).toBe(VENUE_SERVICE_STRINGS.es["prep.ticket_grouping"]);
  expect(groupingField(el).options.map(({ label }) => label)).toEqual([
    VENUE_SERVICE_STRINGS.es["prep.ticket_grouping.combined"],
    VENUE_SERVICE_STRINGS.es["prep.ticket_grouping.separate"],
  ]);
  expect(groupingField(el).hint).toBe(VENUE_SERVICE_STRINGS.es["prep.ticket_grouping_hint"]);
  expect(heldSwitch(el).label).toBe(VENUE_SERVICE_STRINGS.es["prep.print_held_work"]);
  expect($(el, "[data-test=held-work-hint]")!.textContent).toBe(
    VENUE_SERVICE_STRINGS.es["prep.print_held_work_hint"],
  );
});

it("keeps Name, Colour, Ticket printers and Held at the pass visible before the folds", async () => {
  const el = await mount({ ...GRILL, waitsForPass: true });
  expect(
    [...el.shadowRoot!.querySelector(".form")!.children]
      .slice(0, 4)
      .map((child) =>
        (child.matches(".switch-setting") ? child.firstElementChild! : child).getAttribute("name"),
      ),
  ).toEqual(["stationName", "colour", "printerIds", "waitsForPass"]);
  expect(waitsSwitch(el).label).toBe("Held at the pass");
  expect(waitsSwitch(el).checked).toBe(true);
  expect(waitsHint(el).textContent).toBe(
    "Its dishes wait on the station’s screen until the pass fires them.",
  );
});

it("A773 station policy: sends only a changed pass waiting, and nothing once put back", async () => {
  const el = await mount();
  const seen = saves(el);
  await flipWaits(el, true);
  expect(saveButton(el).disabled).toBe(false);
  await flipWaits(el, false);
  expect(saveButton(el).disabled).toBe(true);
  await flipWaits(el, true);
  await save(el);
  expect(seen).toEqual([{ waitsForPass: true }]);
});

it("A773 station policy: reads the switch in Spanish", async () => {
  const el = await mount(GRILL, { locale: "es" });
  expect(waitsSwitch(el).label).toBe(VENUE_SERVICE_STRINGS.es["prep.waits_for_pass"]);
  expect(waitsHint(el).textContent).toBe(VENUE_SERVICE_STRINGS.es["prep.waits_for_pass_hint"]);
});

it("A773 station policy: a refusal naming waitsForPass keeps the draft and shows above the buttons", async () => {
  const el = await mount();
  await flipWaits(el, true);
  el.refusal = { code: "management.request_invalid", params: { field: "waitsForPass" } };
  await el.updateComplete;
  expect(waitsSwitch(el).checked).toBe(true);
  expect(formMessage(el)).toBe("The change could not be saved.");
  expect(nameField(el).error).toBe("");
  expect(printersField(el)!.error).toBe("");
  expect(picker(el).error).toBe("");
  for (const name of [
    "warmAfterMinutes",
    "overdueAfterMinutes",
    "forgottenAfterMinutes",
    "readyWarningAfterMinutes",
  ])
    expect(timingField(el, name).error).toBe("");
  expect(saveButton(el).disabled).toBe(false);
});

it("opens on the station's bump mode, right after the late flags", async () => {
  const el = await mount({ ...GRILL, bumpMode: "ticket" });
  expect(bumpField(el).label).toBe("Done on the screen");
  expect(bumpField(el).value).toBe("ticket");
  expect(bumpField(el).options.map(({ value, label }) => [value, label])).toEqual([
    ["line", "One item at a time"],
    ["ticket", "Whole ticket at once"],
  ]);
  expect(bumpField(el).previousElementSibling!.tagName).toBe("FIELDSET");
  expect(bumpField(el).previousElementSibling!.querySelector("legend")!.textContent).toBe(
    "Late flags (minutes)",
  );
  expect(bumpField(el).nextElementSibling!.firstElementChild).toBe(restSwitch(el));
});

it("sends only a changed bump mode, and nothing for a choice put back", async () => {
  const el = await mount({ ...GRILL, bumpMode: "ticket" });
  const seen = saves(el);
  const pickBump = async (value: string) => {
    bumpField(el).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await el.updateComplete;
  };
  await pickBump("line");
  expect(saveButton(el).disabled).toBe(false);
  await pickBump("ticket");
  expect(saveButton(el).disabled).toBe(true);
  await pickBump("line");
  await save(el);
  expect(seen).toEqual([{ bumpMode: "line" }]);
});

it("ignores a bump mode the field does not offer", async () => {
  const el = await mount({ ...GRILL, bumpMode: "ticket" });
  const seen = saves(el);
  bumpField(el).dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Ticket" } }));
  await el.updateComplete;
  expect([saveButton(el).variant, saveButton(el).disabled]).toEqual(["secondary", true]);
  await rename(el, "Hot grill");
  await save(el);
  expect(seen).toEqual([{ name: "Hot grill" }]);
});

it("reads the bump mode in Spanish", async () => {
  const el = await mount(GRILL, { locale: "es" });
  expect(bumpField(el).label).toBe(VENUE_SERVICE_STRINGS.es["prep.bump_mode"]);
  expect(bumpField(el).options.map(({ label }) => label)).toEqual([
    VENUE_SERVICE_STRINGS.es["prep.bump_mode.line"],
    VENUE_SERVICE_STRINGS.es["prep.bump_mode.ticket"],
  ]);
});

const closedField = (el: StationEditor) =>
  $<HTMLElementTagNameMap["wt-combobox"]>(el, "wt-combobox[name=whenClosedSendsTo]");
async function pickClosed(el: StationEditor, value: string) {
  closedField(el)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await el.updateComplete;
}

it("offers other active stations when closed, with a normal empty choice and contextual help", async () => {
  const el = await mount({ ...GRILL, whenClosedSendsTo: "bar" });
  const field = closedField(el)!;
  expect(field.label).toBe("When closed for the day, send its dishes to");
  expect(field.required).toBe(false);
  expect(field.hint).toBe("");
  expect(field.showEmptyOption).toBe(true);
  expect(field.querySelector('wt-help-tooltip[slot="help"]')!.textContent).toContain(
    "offered first",
  );
  expect(field.value).toBe("bar");
  expect(field.options.map(({ value, label }) => [value, label])).toEqual([
    ["", "Ask each time"],
    ["bar", "Bar"],
    ["pizza", "Pizza oven"],
  ]);
  expect(field.closest("wt-disclosure")).toBe(fold(el, "when-closed"));
  cleanup();
  const unset = await mount();
  expect(closedField(unset)!.value).toBe("");
});

it("A1510: the default station has no when-closed choice", async () => {
  const el = await mount({ ...GRILL, isDefault: true, whenClosedSendsTo: "bar" });
  expect(closedField(el)).toBeNull();
  expect(fold(el, "when-closed")).toBeNull();
});

it("A1510: a chosen station that has since been disabled stays chosen, named as disabled", async () => {
  const el = await mount({ ...GRILL, whenClosedSendsTo: "old-station" });
  expect(closedField(el)!.value).toBe("old-station");
  expect(closedField(el)!.options.map(({ value, label }) => [value, label])).toEqual([
    ["", "Ask each time"],
    ["bar", "Bar"],
    ["pizza", "Pizza oven"],
    ["old-station", "A disabled station"],
  ]);
  expect(closedField(el)!.options.at(-1)).toEqual({
    value: "old-station",
    label: "A disabled station",
    disabled: true,
    fixed: true,
  });
});

it("A1510: sends only a changed when-closed choice, null once cleared, and nothing for a choice put back", async () => {
  const el = await mount({ ...GRILL, whenClosedSendsTo: "bar" });
  const seen = saves(el);
  await pickClosed(el, "pizza");
  expect(saveButton(el).disabled).toBe(false);
  await pickClosed(el, "bar");
  expect(saveButton(el).disabled).toBe(true);
  await pickClosed(el, "pizza");
  await save(el);
  expect(seen).toEqual([{ whenClosedSendsTo: "pizza" }]);
  cleanup();
  const cleared = await mount({ ...GRILL, whenClosedSendsTo: "bar" });
  const clearedSeen = saves(cleared);
  await pickClosed(cleared, "");
  await save(cleared);
  expect(clearedSeen).toEqual([{ whenClosedSendsTo: null }]);
});

it("A1510: reads the when-closed choice in Spanish", async () => {
  const el = await mount(GRILL, { locale: "es" });
  const field = closedField(el)!;
  expect(field.label).toBe(VENUE_SERVICE_STRINGS.es["prep.when_closed_sends_to"]);
  expect(field.hint).toBe("");
  expect(field.options[0]!.label).toBe(VENUE_SERVICE_STRINGS.es["prep.when_closed_not_set"]);
  await pickClosed(el, "bar");
  el.refusal = { code: "station.destination_invalid", params: { reason: "self" } };
  await el.updateComplete;
  expect(field.error).toBe(VENUE_SERVICE_STRINGS.es["prep.when_closed_invalid"]);
});

it("opens on the station's changes after sending, last before the buttons", async () => {
  const el = await mount({ ...GRILL, changesAfterSending: "held" });
  expect(changesField(el).label).toBe("Changes after sending");
  expect(changesField(el).value).toBe("held");
  expect(changesField(el).options.map(({ value, label }) => [value, label])).toEqual([
    ["never", "Not allowed"],
    ["held", "While held"],
    ["held-or-waiting", "While held or waiting"],
  ]);
  expect(changesField(el).previousElementSibling).toBe(heldSwitch(el).parentElement);
  expect(changesField(el).nextElementSibling).toBeNull();
});

it("sends only a changed changes after sending, and nothing for a choice put back", async () => {
  const el = await mount({ ...GRILL, changesAfterSending: "held" });
  const seen = saves(el);
  const pick = async (value: string) => {
    changesField(el).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await el.updateComplete;
  };
  await pick("never");
  expect(saveButton(el).disabled).toBe(false);
  await pick("held");
  expect(saveButton(el).disabled).toBe(true);
  await pick("Held");
  expect(saveButton(el).disabled).toBe(true);
  await pick("never");
  await save(el);
  expect(seen).toEqual([{ changesAfterSending: "never" }]);
});

it("reads changes after sending in Spanish", async () => {
  const el = await mount(GRILL, { locale: "es" });
  expect(changesField(el).label).toBe(VENUE_SERVICE_STRINGS.es["prep.changes_after_sending"]);
  expect(changesField(el).options.map(({ label }) => label)).toEqual([
    VENUE_SERVICE_STRINGS.es["prep.changes_after_sending.never"],
    VENUE_SERVICE_STRINGS.es["prep.changes_after_sending.held"],
    VENUE_SERVICE_STRINGS.es["prep.changes_after_sending.held_or_waiting"],
  ]);
});

it("opens on the station's own Print a slip when sent dishes move table choice", async () => {
  expect(movedField(await mount({ ...GRILL, printMovedSlips: true })).checked).toBe(true);
  cleanup();
  expect(movedField(await mount({ ...GRILL, printMovedSlips: false })).checked).toBe(false);
});

it("enables Save when the moved-slip switch is turned off and sends it, and disables Save again when turned back on", async () => {
  const el = await mount(GRILL);
  const seen = saves(el);
  expect(saveButton(el).disabled).toBe(true);
  await flipMoved(el, false);
  expect(saveButton(el).disabled).toBe(false);
  await flipMoved(el, true);
  expect(saveButton(el).disabled).toBe(true);
  await flipMoved(el, false);
  await save(el);
  expect(seen).toEqual([{ printMovedSlips: false }]);
});

it("reads Print a slip when sent dishes move table in Spanish", async () => {
  const el = await mount(GRILL, { locale: "es" });
  expect(movedField(el).label).toBe(VENUE_SERVICE_STRINGS.es["prep.moved_slips"]);
});

it("A725 editor uses the station popup and saves the chosen colour", async () => {
  const el = await mount();
  el.stations = [...STATIONS, { id: "coffee", name: "Coffee", colour: "blue" }];
  await el.updateComplete;
  const chooser = $<WtColourChooser>(el, "wt-colour-chooser[name=colour]");
  expect(chooser).not.toBeNull();
  await chooser!.updateComplete;
  const root = chooser!.shadowRoot!;
  expect(root.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  expect(root.querySelector(".value")!.textContent).toContain("Orange");
  expect(chooser!.required).toBe(true);
  expect(chooser!.choices.map(({ value }) => value)).toEqual([...CALENDAR_COLOURS]);
  const seen = saves(el);
  await userEvent.click(root.querySelector("button.trigger")!);
  expect(root.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
  expect(root.querySelector("[data-value=blue]")!.getAttribute("aria-label")).toBe(
    "Blue, used by Bar, Coffee",
  );
  expect(root.textContent).not.toContain("Grill");
  await userEvent.click(root.querySelector("[data-value=teal]")!);
  await el.updateComplete;
  expect(chooser!.value).toBe("teal");
  expect(root.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  await save(el);
  expect(seen).toEqual([{ colour: "teal" }]);
});

it("A725 ignores a colour value outside the offered station palette", async () => {
  const el = await mount();
  const seen = saves(el);
  const chooser = $<WtColourChooser>(el, "wt-colour-chooser[name=colour]")!;
  chooser.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "invalid-colour" } }));
  await el.updateComplete;
  await save(el);
  expect(seen).toEqual([]);
  expect(chooser.value).toBe("orange");
  expect(saveButton(el).disabled).toBe(true);
});

it("A725 popup Escape preserves the open editor and its changed colour", async () => {
  const el = await mount();
  await pickColour(el, "teal");
  const chooser = $<WtColourChooser>(el, "wt-colour-chooser[name=colour]")!;
  await userEvent.click(chooser.shadowRoot!.querySelector("button.trigger")!);
  expect(chooser.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(chooser.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  expect(el.open).toBe(true);
  expect(chooser.value).toBe("teal");
  expect(el.dirty).toBe(true);
  expect(saveButton(el).disabled).toBe(false);
});

it("A725 paints the station dot token and translates a retained chooser", async () => {
  const el = await mount();
  const chooser = $<WtColourChooser>(el, "wt-colour-chooser[name=colour]")!;
  await chooser.updateComplete;
  host.style.setProperty("--wt-color-station-orange-dot", "rgb(1, 2, 3)");
  const square = chooser.shadowRoot!.querySelector(".trigger [part=swatch]")!;
  expect(getComputedStyle(square).backgroundColor).toBe("rgb(1, 2, 3)");
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  await chooser.updateComplete;
  expect(chooser.shadowRoot!.querySelector(".value")!.textContent).toContain("Naranja");
  expect(chooser.shadowRoot!.querySelector("[data-value=blue]")!.getAttribute("aria-label")).toBe(
    "Azul, en uso por Bar",
  );
  expect($(el, ".timing-fields")!.closest("fieldset")!.querySelector("legend")!.textContent).toBe(
    VENUE_SERVICE_STRINGS.es["prep.late_flags"],
  );
  expect(restSwitch(el).label).toBe(VENUE_SERVICE_STRINGS.es["prep.shows_rest_of_order"]);
  expect($(el, "[data-test=rest-of-order-hint]")!.textContent).toBe(
    VENUE_SERVICE_STRINGS.es["prep.shows_rest_of_order_hint"],
  );
});

it("A725 ignores an event from the departed station chooser", async () => {
  const el = await mount();
  await setTiming(el, "warmAfterMinutes", "0");
  await save(el);
  expect(timingField(el, "warmAfterMinutes").error).not.toBe("");
  const previous = $<WtColourChooser>(el, "wt-colour-chooser[name=colour]")!;
  el.open = false;
  await el.updateComplete;
  el.station = { ...GRILL, id: "bar", name: "Bar", colour: "blue" };
  el.open = true;
  await el.updateComplete;
  previous.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "teal" } }));
  await el.updateComplete;
  expect($<WtColourChooser>(el, "wt-colour-chooser[name=colour]")!.value).toBe("blue");
  expect(el.dirty).toBe(false);
  expect(saveButton(el).disabled).toBe(true);
  await rename(el, "");
  expect(nameField(el).error).toBe("");
});

it("sends a typed ready warning, and nothing for 03 over a stored 3", async () => {
  const el = await mount();
  const seen = saves(el);
  await setTiming(el, "readyWarningAfterMinutes", "7");
  await save(el);
  expect(seen).toEqual([{ readyWarningAfterMinutes: 7 }]);
  expect(el.saved()).toBe(true);
  const again = await mount();
  const seenAgain = saves(again);
  await setTiming(again, "readyWarningAfterMinutes", "03");
  expect(saveButton(again).disabled).toBe(true);
  await save(again);
  expect(seenAgain).toEqual([]);
});

it.each(["", "0", "1.5", "abc", "2147483648"])(
  "marks Ready warning for %j with its own message, sends nothing and focuses it",
  async (value) => {
    const el = await mount();
    const seen = saves(el);
    await setTiming(el, "readyWarningAfterMinutes", value);
    await save(el);
    expect(seen).toEqual([]);
    expect(timingField(el, "readyWarningAfterMinutes").error).toBe(
      "Use whole minutes, at least 1.",
    );
    expect(LATE_FLAGS.map((name) => timingField(el, name).error)).toEqual(["", "", ""]);
    expect(nameField(el).error).toBe("");
    expect(formMessage(el)).toBe("");
    expect(saveButton(el).disabled).toBe(true);
    await expect
      .poll(() => el.shadowRoot!.activeElement)
      .toBe(timingField(el, "readyWarningAfterMinutes"));
    await setTiming(el, "readyWarningAfterMinutes", "4");
    expect(timingField(el, "readyWarningAfterMinutes").error).toBe("");
    expect(formMessage(el)).toBe("");
    expect(saveButton(el).disabled).toBe(false);
    await save(el);
    expect(seen).toEqual([{ readyWarningAfterMinutes: 4 }]);
  },
);

it("a ready warning above Forgotten after is saved", async () => {
  const el = await mount();
  const seen = saves(el);
  await setTiming(el, "readyWarningAfterMinutes", "20");
  await save(el);
  expect(seen).toEqual([{ readyWarningAfterMinutes: 20 }]);
  expect(STATION_MINUTES.map((name) => timingField(el, name).error)).toEqual(["", "", "", ""]);
});

it.each(["management.request_invalid", "station.thresholds_invalid"] as const)(
  "puts a %s refusal naming readyWarningAfterMinutes under that field with its own message",
  async (code) => {
    const el = await mount();
    await setTiming(el, "readyWarningAfterMinutes", "4");
    el.refusal = { code, params: { field: "readyWarningAfterMinutes" } };
    await el.updateComplete;
    expect(timingField(el, "readyWarningAfterMinutes").error).toBe(
      "Use whole minutes, at least 1.",
    );
    expect(LATE_FLAGS.map((name) => timingField(el, name).error)).toEqual(["", "", ""]);
    expect(nameField(el).error).toBe("");
    expect(formMessage(el)).toBe("");
    expect(saveButton(el).disabled).toBe(false);
  },
);

it("reads Ready warning in Spanish", async () => {
  const el = await mount(GRILL, { locale: "es" });
  expect(timingField(el, "readyWarningAfterMinutes").label).toBe(
    VENUE_SERVICE_STRINGS.es["prep.ready_warning"],
  );
  await setTiming(el, "readyWarningAfterMinutes", "0");
  await save(el);
  expect(timingField(el, "readyWarningAfterMinutes").error).toBe(
    VENUE_SERVICE_STRINGS.es["prep.ready_warning_invalid"],
  );
});

it.each([390, 1280])(
  "draws four readable minutes rows with one sample mark each at %ipx",
  async (width) => {
    const previous = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(width, 1100);
      const el = await mount();
      const group = [...el.shadowRoot!.querySelectorAll("fieldset")].find(
        (fieldset) => fieldset.querySelector("legend")?.textContent === "Late flags (minutes)",
      );
      expect(group).toBeDefined();
      await openFold(el, "station-screen");
      const fields = STATION_MINUTES.map((name) => timingField(el, name));
      expect(fields.every((field) => group!.contains(field))).toBe(true);
      let bottom = 0;
      for (const field of fields) {
        const box = field.shadowRoot!.querySelector("[part=field]")!.getBoundingClientRect();
        const mark = field.nextElementSibling!.querySelector(".mark")!.getBoundingClientRect();
        expect(Math.round(box.top)).toBeGreaterThanOrEqual(Math.round(bottom));
        expect(box.width).toBeGreaterThan(0);
        if (width === 390) {
          expect(mark.top).toBeGreaterThanOrEqual(box.bottom);
        } else {
          expect(mark.left).toBeGreaterThanOrEqual(box.right);
        }
        expect(mark.right).toBeLessThanOrEqual(window.innerWidth);
        bottom = Math.max(box.bottom, mark.bottom);
      }
      expect(fields.map((field) => field.value)).toEqual(["5", "12", "15", "3"]);
      expect(fields.map((field) => field.hint)).toEqual(["", "", "", ""]);
      expect(restSwitch(el).label).toBe("Also list the order's dishes from other stations");
      expect($(el, "[data-test=rest-of-order-hint]")!.textContent).toBe(
        "On tickets and the till’s Station screen",
      );
      expect(movedField(el).label).toBe("Print a slip when sent dishes move table");
    } finally {
      await page.viewport(previous[0]!, previous[1]!);
    }
  },
);

it("keeps the open disclosure button tall enough to tap", async () => {
  const el = await mount();
  await openFold(el, "station-screen");
  const button = fold(el, "station-screen").shadowRoot!.querySelector("button")!;
  expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
});

it("shows two lines of the timing summary on a phone", async () => {
  const previous = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(390, 1100);
    const el = await mount({ ...GRILL, showsRestOfOrder: true }, { locale: "es" });
    const section = fold(el, "station-screen");
    const destination = fold(el, "when-closed");
    await Promise.all([section.updateComplete, destination.updateComplete]);
    const summary = section.shadowRoot!.querySelector<HTMLElement>("[part=summary]")!;
    const singleLine = destination.shadowRoot!.querySelector<HTMLElement>("[part=summary]")!;
    const lineHeight = singleLine.getBoundingClientRect().height;
    expect(lineHeight).toBeGreaterThan(0);
    expect(summary.getBoundingClientRect().height).toBeCloseTo(2 * lineHeight, 0);
    await openFold(el, "station-screen");
    const openSummary = section.querySelector<HTMLElement>("[data-test=expanded-summary]")!;
    expect(openSummary.getBoundingClientRect().height).toBeCloseTo(2 * lineHeight, 0);
  } finally {
    await page.viewport(previous[0]!, previous[1]!);
  }
});

it.each([
  [390, true],
  [1280, true],
  [1280, false],
])(
  "at %ipx (printers managed: %s) the closed sections, notes and printer read-out align with the fields",
  async (width, canManagePrinters) => {
    const previous = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(width, 1100);
      const el = await mount({ ...GRILL, active: false }, { canManagePrinters });
      const blocks = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".form > *")];
      expect(blocks.filter((block) => block.matches(".note"))).toHaveLength(
        canManagePrinters ? 1 : 0,
      );
      expect(blocks.some((block) => block.matches(".readout"))).toBe(true);
      const name = nameField(el).getBoundingClientRect();
      const dialog = $(el, "wt-modal")!
        .shadowRoot!.querySelector("dialog")!
        .getBoundingClientRect();
      expect(Math.abs(name.left - dialog.left - (dialog.right - name.right))).toBeLessThan(2);
      for (const block of blocks) {
        const box = block.getBoundingClientRect();
        expect(Math.round(box.left), block.className || block.localName).toBe(
          Math.round(name.left),
        );
        expect(Math.round(box.right), block.className || block.localName).toBeLessThanOrEqual(
          Math.round(name.right),
        );
      }
    } finally {
      await page.viewport(previous[0]!, previous[1]!);
    }
  },
);

it.each([
  ["en", 390],
  ["es", 390],
  ["es", 1440],
] as const)("station editor labels remain fully readable in %s at %ipx", async (locale, width) => {
  const previous = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(width, 1100);
    const el = await mount(GRILL, { locale });
    if (width === 1440) el.style.setProperty("--wt-font-size-sm", "13px");
    await openFold(el, "station-screen");
    const fields = STATION_MINUTES.map((name) => timingField(el, name));
    await Promise.all(fields.map((field) => field.updateComplete));
    for (const field of fields) {
      const text = field.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
      expect(text.scrollWidth, field.label).toBeLessThanOrEqual(text.clientWidth + 1);
    }
    expect(fields.map((field) => field.label)).toEqual(
      locale === "en"
        ? ["Late after", "Overdue after", "Forgotten after", "Ready warning after"]
        : [
            VENUE_SERVICE_STRINGS.es["prep.warm"],
            VENUE_SERVICE_STRINGS.es["prep.overdue"],
            VENUE_SERVICE_STRINGS.es["prep.forgotten"],
            VENUE_SERVICE_STRINGS.es["prep.ready_warning"],
          ],
    );
    await openFold(el, "tickets");
    const moved = movedField(el);
    const label = moved.shadowRoot!.querySelector<HTMLElement>("[part=label]")!;
    expect(fold(el, "tickets").contains(moved)).toBe(true);
    expect(label.textContent?.trim()).toBe(moved.label);
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
    expect(moved.hideLabel).toBe(false);
    for (const choice of [groupingField(el), changesField(el), bumpField(el)]) {
      await choice.updateComplete;
      await vi.waitFor(() => {
        const edge = choice.getBoundingClientRect().right;
        for (const button of choice.shadowRoot!.querySelectorAll<HTMLElement>("button")) {
          expect(button.scrollWidth, button.textContent!).toBeLessThanOrEqual(
            button.clientWidth + 1,
          );
          expect(button.getBoundingClientRect().right, button.textContent!).toBeLessThanOrEqual(
            edge + 1,
          );
        }
      });
    }
  } finally {
    await page.viewport(previous[0]!, previous[1]!);
  }
});

it.each(["en", "es"] as const)(
  "shared palette grey is labelled and saved in %s",
  async (locale) => {
    setLocale(locale);
    const el = await mount(GRILL, { locale });
    const seen = saves(el);
    const chooser = $<WtColourChooser>(el, "wt-colour-chooser[name=colour]")!;
    await chooser.updateComplete;
    expect(chooser.choices.find(({ value }) => value === "grey")?.label).toBe(
      locale === "en" ? "Grey" : "Gris",
    );
    await userEvent.click(chooser.shadowRoot!.querySelector("button.trigger")!);
    await userEvent.click(chooser.shadowRoot!.querySelector('[data-value="grey"]')!);
    await save(el);
    expect(seen).toEqual([{ colour: "grey" }]);
  },
);

it("A1319 reads each switch's visible hint to screen readers as its description", async () => {
  const el = await mount();
  const pairs = [
    [restSwitch(el), "rest-of-order-hint"],
    [heldSwitch(el), "held-work-hint"],
    [waitsSwitch(el), "waits-for-pass-hint"],
  ] as const;
  for (const [toggle, hint] of pairs) {
    await toggle.updateComplete;
    const input = toggle.shadowRoot!.querySelector("input")!;
    const describedBy = input.getAttribute("aria-describedby");
    expect(describedBy, hint).toBeTruthy();
    expect(toggle.shadowRoot!.getElementById(describedBy!)!.textContent!.trim()).toBe(
      $(el, `[data-test=${hint}]`)!.textContent!.trim(),
    );
    expect($(el, `[data-test=${hint}]`)!.getAttribute("aria-hidden"), hint).toBe("true");
  }
});

it("preserves malformed minutes and marks the field after leaving it", async () => {
  const el = await mount();
  await openFold(el, "station-screen");
  const field = timingField(el, "warmAfterMinutes");
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "1e0");
  input.blur();
  await el.updateComplete;
  expect(field.error).toBe(VENUE_SERVICE_STRINGS.en["prep.threshold_invalid"]);
  expect(input.value).toBe("1e0");
});
