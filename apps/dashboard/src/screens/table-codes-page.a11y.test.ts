import type { TableCodesAddress, TableCodesZone } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations } from "../widgets/test-helpers.js";
import {
  openPaper,
  phoneDefaults,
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
const states: Record<string, [Options, ...((opened: Opened) => unknown)[]]> = {
  "while the zones load": [
    { watch: () => () => {} },
    (opened) => expect.poll(() => opened.root.querySelector("[data-test=loading]")).toBeTruthy(),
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
        .poll(() => opened.root.querySelector(".read-failure")?.textContent)
        .toContain("could not be loaded"),
  ],
  "with no zones": [
    zones([]),
    (opened) => expect(opened.root.querySelector("wt-disclosure")).toBeNull(),
  ],
  "with every kind of zone": [
    zones([
      zone("Bar"),
      zone("Terrace", { mode: "off" }),
      zone("Garden", { mode: "off", tableCount: 0 }),
      zone("Kiosk", { paidBeforeSending: true }),
    ]),
    async ({ el, root }) => {
      el.phoneDraft = {
        phone: phoneDefaults,
        zones: ["Bar", "Terrace", "Garden", "Kiosk"].map((name) => ({
          id: name.toLowerCase(),
          name,
          tablePayFirst: name === "Kiosk",
          tableOrdering: name === "Bar" ? "on" : "off",
        })),
      };
      await el.updateComplete;
      expect(root.querySelectorAll("wt-disclosure")).toHaveLength(4);
    },
  ],
  "without Cloud": [
    zones([zone("Bar"), zone("Terrace", { mode: "off" })], "disconnected"),
    (opened) => expect(opened.pageButton("Connect to Cloud")).toBeTruthy(),
  ],
  "without Cloud on a wide screen": [
    zones([zone("Bar")], "disconnected"),
    async (opened) => {
      await page.viewport(1280, 800);
      expect(opened.pageButton("Connect to Cloud")).toBeTruthy();
    },
  ],
  "with SumUp and email missing": [
    {
      watchAvailability(publish) {
        publish({ card: false, email: false });
        return () => {};
      },
    },
    ({ pageButton }) => {
      expect(pageButton("Connect SumUp")).toBeTruthy();
      expect(pageButton("Set up email")).toBeTruthy();
    },
  ],
  "with both limits missing": [
    {},
    async ({ el, root }) => {
      el.phoneDraft = {
        phone: { ...phoneDefaults, approvalDishes: 0, approvalCents: 0 },
        zones: [],
        attempted: true,
      };
      await el.updateComplete;
      expect(root.querySelector("wt-number-stepper")?.error).toBeTruthy();
      expect(root.querySelector("wt-price-input")?.error).toBeTruthy();
    },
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
};

describe.each(["light", "dark"] as const)("Table QR codes a11y (%s theme)", (theme) => {
  it.each(Object.entries(states))("is accessible %s", async (_, [options, ...steps]) => {
    await page.viewport(390, 844);
    const opened = await openPaper({ ...options, theme });
    for (const step of steps) await step(opened);
    await expectNoA11yViolations(opened.host);
  });
});
