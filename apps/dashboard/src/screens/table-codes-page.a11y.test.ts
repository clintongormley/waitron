import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { TableCodesAddress, TableCodesZone } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations } from "../widgets/test-helpers.js";
import {
  holding,
  lostRight,
  NOT_PERMITTED,
  openPaper,
  paperWindow,
  readPrinters,
  words,
  zone,
} from "./table-codes-page.test-helpers.js";

afterEach(async () => {
  cleanupWidgets();
  await page.viewport(1280, 800);
});

type Options = NonNullable<Parameters<typeof openPaper>[0]>;
type Opened = Awaited<ReturnType<typeof openPaper>>;

const ZONE = "dashboard-table-codes-zone-dialog";
const PAPER = "dashboard-table-codes-paper-dialog";

const FAILED = { code: "server.internal" };
const refuse = async () => {
  throw FAILED;
};
const never = () => new Promise<never>(() => {});
const zones = (list: TableCodesZone[], address: TableCodesAddress = "ready"): Options => ({
  watch(publish) {
    publish({ address, zones: list });
    return () => {};
  },
});
const table = ({ root }: Opened) => root.querySelector("wt-data-table")!.shadowRoot!;

const shows = (tag: string, text: string) => (opened: Opened) =>
  expect
    .poll(() => {
      const modal = opened.paper(tag).modal();
      return modal && `${modal.heading} ${words(modal)} ${opened.paper(tag).refusal() ?? ""}`;
    })
    .toContain(text);
const press = (tag: string, label: string) => async (opened: Opened) => {
  await expect.poll(() => opened.paper(tag).button(label)?.disabled).toBe(false);
  await opened.paper(tag).press(label);
};
const choose = (label: string) => async (opened: Opened) => {
  const control = opened.paper(ZONE).modal()!.querySelector("wt-segmented-control")!;
  const options = [...control.shadowRoot!.querySelectorAll("button")];
  await userEvent.click(options.find((option) => words(option) === label)!);
};
const devices = (opened: Opened) =>
  opened.paper(ZONE).modal()!.querySelector("wt-combobox")!.shadowRoot!;
const pickCounter = async (opened: Opened) => {
  const list = () => opened.paper(ZONE).modal()!.querySelector("wt-combobox");
  await expect.poll(list).toBeTruthy();
  await chooseOption(list()!, "counter");
};
const open = (label: string) => (opened: Opened) => userEvent.click(opened.pageButton(label));
const print = open("Print codes…");
const replace = open("Replace codes…");
const pickBar2 = async (opened: Opened) => {
  const { choose, pick, pills } = paperWindow(opened);
  await choose("Bar");
  await expect.poll(pills).toContain("2");
  await pick("2");
};
const printers = async (opened: Opened) => {
  await expect.poll(opened.paper(PAPER).menu).toBeTruthy();
  await userEvent.click(opened.paper(PAPER).modal()!.querySelector("wt-row-actions")!);
};
const field = (name: string) => page.getByRole("textbox", { name });
const type = (name: string, value: string) => () => field(name).fill(value);
const reads = (text: string) => () => expect.element(page.getByText(text)).toBeVisible();

const states: Record<string, [Options, ...((opened: Opened) => unknown)[]]> = {
  "while the zones load": [
    { watch: () => () => {} },
    (opened) => expect.poll(() => table(opened).querySelector("wt-placeholder")).toBeTruthy(),
  ],
  "after a failed read": [
    {
      watch(publish) {
        publish(null, FAILED);
        return () => {};
      },
    },
    (opened) =>
      expect
        .poll(() =>
          words(
            opened.root.querySelector("wt-data-table")!.shadowRoot!.querySelector("[role=alert]")!,
          ),
        )
        .toContain("could not be loaded"),
  ],
  "with no zones": [
    zones([]),
    (opened) => expect(opened.root.querySelector("[slot=empty-action]")).toBeTruthy(),
  ],
  "with every kind of zone": [
    zones([
      zone("Bar"),
      zone("Terrace", { mode: "off" }),
      zone("Garden", { mode: "off", tableCount: 0 }),
      zone("Kiosk", { paidBeforeSending: true }),
    ]),
    (opened) => expect.poll(() => table(opened).querySelectorAll("tbody tr").length).toBe(4),
  ],
  "without Cloud": [
    zones([zone("Bar"), zone("Terrace", { mode: "off" })], "disconnected"),
    (opened) => expect(opened.pageButton("Connect to Cloud")).toBeTruthy(),
  ],
  "without Cloud on a wide screen": [
    zones([zone("Bar")], "disconnected"),
    async (opened) => {
      await page.viewport(1280, 800);
      await expect
        .poll(() => words(table(opened).querySelectorAll("tbody td")[1]!))
        .toBe("Needs Cloud");
    },
  ],
  "in the window of a zone that is off": [
    { zoneId: "garden" },
    shows(ZONE, "Codes on these tables only open the menu."),
  ],
  "with a refused save": [
    { zoneId: "garden", save: refuse },
    choose("On"),
    pickCounter,
    press(ZONE, "Save"),
    (opened) => expect.poll(() => opened.paper(ZONE).refusal()).toBeTruthy(),
  ],
  "with the right to save lost": [
    {
      zoneId: "garden",
      save: async () => {
        throw NOT_PERMITTED;
      },
      permissionContinuation: lostRight(false).continuation,
    },
    choose("On"),
    pickCounter,
    press(ZONE, "Save"),
    shows(ZONE, "Sign in for this action"),
  ],
  "with the list of devices open": [
    { zoneId: "garden" },
    choose("On"),
    async (opened) => {
      await expect
        .poll(() => opened.paper(ZONE).modal()!.querySelector("wt-combobox"))
        .toBeTruthy();
      await userEvent.click(devices(opened).querySelector(".field")!);
      await expect.poll(() => devices(opened).querySelectorAll("[role=option]").length).toBe(3);
    },
  ],
  "with no device chosen": [
    { zoneId: "garden" },
    choose("On"),
    press(ZONE, "Save"),
    async (opened) => {
      const trigger = () => devices(opened).querySelector(".trigger")!;
      await expect.poll(() => trigger().getAttribute("aria-invalid")).toBe("true");
      expect(trigger().getAttribute("aria-required")).toBe("true");
      expect(devices(opened).querySelector("[data-error]")).toBeNull();
    },
  ],
  "in the window of a zone paid first": [
    { zoneId: "kiosk" },
    ({ root }) =>
      expect
        .poll(() => words(root.querySelector(ZONE)!.shadowRoot!.querySelector("wt-modal")!))
        .toContain("Kiosk is paid before the order is sent."),
  ],
  "while the Print window loads": [
    { readCodes: never, lastSavedZoneId: "bar" },
    print,
    (opened) =>
      expect.poll(() => opened.paper(PAPER).modal()?.querySelector("wt-placeholder")).toBeTruthy(),
  ],
  "printing all zones": [{}, print, shows(PAPER, "Print 5 codes")],
  "printing one zone": [{ lastSavedZoneId: "bar" }, print, shows(PAPER, "Print 3 codes")],
  "printing one table": [
    { lastSavedZoneId: "bar" },
    print,
    shows(PAPER, "Print 3 codes"),
    (opened) => userEvent.click(opened.paper(PAPER).modal()!.querySelectorAll(".toggle-pill")[2]!),
    shows(PAPER, "Print 1 code"),
  ],
  "with nothing to print": [{ codes: {} }, print, shows(PAPER, "No tables")],
  "when the codes could not be read": [
    { readCodes: refuse },
    print,
    shows(PAPER, "Table QR codes could not be loaded."),
  ],
  "when nothing was printed": [
    { print: async () => "no_address" },
    print,
    press(PAPER, "Print 5 codes"),
    shows(PAPER, "The public address is not ready."),
  ],
  "with the list of printers open": [{ readPrinters }, print, printers],
  "with codes queued on a printer": [
    { readPrinters },
    print,
    printers,
    press(PAPER, "Bar 80 mm"),
    shows(PAPER, "5 codes queued for printing."),
  ],
  "when the printers could not be read": [
    { readPrinters: refuse },
    print,
    shows(PAPER, "The printers could not be loaded."),
  ],
  "replacing with nothing chosen": [{}, replace, shows(PAPER, "Replace codes")],
  "replacing one table": [{}, replace, pickBar2, shows(PAPER, "Replace 1 code")],
  "when the codes could not be replaced": [
    { replace: refuse },
    replace,
    pickBar2,
    press(PAPER, "Replace 1 code"),
    (opened) => expect.poll(() => opened.paper(PAPER).refusal()).toBeTruthy(),
  ],
  "with the card for every zone": [
    holding({ phonePayment: true }),
    reads("Guests can pay from their phones"),
  ],
  "with SumUp and email missing": [
    holding({ card: false, email: false }),
    reads("Connect SumUp"),
    reads("Set up email"),
  ],
  "with both limits refused": [
    holding(),
    type("Dishes and drinks", "0"),
    type("Amount", "0"),
    () => userEvent.tab(),
    reads("Enter a whole number of at least 1."),
    reads("Enter an amount above 0 with up to two decimals."),
  ],
  "with the limits not saved": [
    { ...holding(), saveLimits: refuse },
    type("Dishes and drinks", "30"),
    () => userEvent.keyboard("{Enter}"),
    reads("Request unsuccessful, please try again."),
  ],
  "with the card's settings not read": [
    {
      watchSettings(publish) {
        publish(null, FAILED);
        return () => {};
      },
    },
    reads("These settings could not be loaded."),
  ],
};

describe.each(["light", "dark"] as const)("Table QR codes a11y (%s theme)", (theme) => {
  it.each(Object.entries(states))("is accessible %s", async (_, [options, ...steps]) => {
    await page.viewport(390, 844);
    const opened = await openPaper({ ...options, theme });
    for (const step of steps) await step(opened);
    await expectNoA11yViolations(opened.host);
  });
});
