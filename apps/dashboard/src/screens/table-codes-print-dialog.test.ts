import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TableCodesProvider } from "@waitron/dashboard-kit";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  live,
  lostRight,
  NOT_PERMITTED,
  openPaper,
  phoneDefaults,
  paperWindow,
  readPrinters,
  tablesOf,
  words,
  zone,
} from "./table-codes-page.test-helpers.js";

type Print = TableCodesProvider["print"];
type ReadCodes = TableCodesProvider["readCodes"];
type ReadPrinters = TableCodesProvider["readPrinters"];
type PrintOn = TableCodesProvider["printOn"];

afterEach(cleanupWidgets);

async function openPrint(options: Parameters<typeof openPaper>[0] = {}) {
  await page.viewport(1280, 800);
  const opened = await openPaper(options);
  await userEvent.click(opened.pageButton("Print codes…"));
  const printing = paperWindow(opened);
  await expect.poll(() => printing.modal()?.heading).toBe("Print codes");
  return printing;
}

it("withdraws department Print and Replace until pay-first guests can pay again", async () => {
  let update!: Parameters<TableCodesProvider["watchAvailability"]>[0];
  const { el, pageButton } = await openPaper({
    ...live(zone("Bar", { paidBeforeSending: true, phonePayment: true })),
    departmentId: "restaurant",
    watchAvailability(publish) {
      update = publish;
      return () => {};
    },
  });
  el.phoneDraft = { phone: { ...phoneDefaults, phonePayment: true }, zones: [] };
  await el.updateComplete;
  expect.soft(el.shadowRoot!.querySelector('[data-test="loading"]')).toBeTruthy();
  update({ card: true, email: false });
  await el.updateComplete;
  expect(pageButton("Set up email").getAttribute("href")).toBe("/email");
  const actions = () => ["Print codes…", "Replace codes…"].filter((label) => pageButton(label));
  expect(actions()).toEqual([]);
  update({ card: true, email: true });
  await el.updateComplete;
  expect(actions()).toEqual(["Print codes…", "Replace codes…"]);
  expect(actions().map((label) => pageButton(label).variant)).toEqual(["secondary", "secondary"]);
  expect(pageButton("Set up email")).toBeUndefined();
  update({ card: false, email: true });
  await el.updateComplete;
  expect(actions()).toEqual([]);
  expect(pageButton("Connect SumUp")).toBeTruthy();
});

it.each([true, false])("retries availability (pay first %s)", async (payFirst) => {
  let offline = true;
  const { root, pageButton } = await openPaper({
    ...live(zone("Bar", { paidBeforeSending: payFirst, phonePayment: true })),
    departmentId: "restaurant",
    watchAvailability(publish) {
      if (offline) publish(null, { code: payFirst ? "connection.failed" : "unexpected" });
      else publish({ card: true, email: true });
      return () => {};
    },
  });
  expect(Boolean(pageButton("Print codes…"))).toBe(!payFirst);
  expect(root.querySelector(".read-failure")?.textContent).toContain(
    payFirst ? "Can't reach the box." : "These settings could not be loaded.",
  );
  offline = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => pageButton("Print codes…")).toBeTruthy();
  expect(root.querySelector(".read-failure, wt-data-table")).toBeNull();
});

it("prints only this department’s eligible zones, including pay-first where phones can pay", async () => {
  const print = vi.fn<Print>(async () => "printed");
  const { zones, press, buttons } = await openPrint({
    ...live(
      zone("Bar", { paidBeforeSending: true, phonePayment: true }),
      zone("Terrace", { paidBeforeSending: true, phonePayment: false }),
      zone("Garden"),
      zone("Deli", { departmentId: "shop" }),
    ),
    departmentId: "restaurant",
    codes: { bar: ["1"], terrace: ["2"], garden: ["3"] },
    print,
  });
  expect(zones().options.map(({ label }) => label)).toEqual(["All zones", "Bar", "Garden"]);
  await expect.poll(buttons).toContain("Print 2 codes");
  await press("Print 2 codes");
  await expect.poll(() => print.mock.calls).toEqual([[[{ zoneId: "bar" }, { zoneId: "garden" }]]]);
});

it("prints every zone that is on, asking for each once, and stays open", async () => {
  const print = vi.fn<Print>(async () => "printed");
  const { modal, zones, chosen, choose, pills, buttons, button, press, pageButton } =
    await openPrint({ print });
  await expect.poll(buttons).toEqual(["Cancel", "Print 5 codes"]);
  expect(chosen()).toBe("All zones");
  expect(zones().options.map(({ label }) => label)).toEqual(["All zones", "Bar", "Terrace"]);
  expect(pills()).toEqual([]);
  await press("Print 5 codes");
  await expect.poll(() => button("Print 5 codes")!.disabled).toBe(false);
  expect(print.mock.calls).toEqual([[[{ zoneId: "bar" }, { zoneId: "terrace" }]]]);
  expect(modal()).toBeTruthy();
  expect(buttons()).toEqual(["Close", "Print 5 codes"]);
  await choose("Bar");
  await expect.poll(buttons).toEqual(["Close", "Print 3 codes"]);
  await press("Close");
  await expect.poll(modal).toBeFalsy();
  await userEvent.click(pageButton("Print codes…"));
  await expect.poll(buttons).toEqual(["Cancel", "Print 5 codes"]);
});

it.each([
  ["the zone saved last", "terrace", "Terrace"],
  ["All zones when the zone saved last is off", "garden", "All zones"],
])("opens on %s", async (_, lastSavedZoneId, label) => {
  const { chosen } = await openPrint({ lastSavedZoneId });
  expect(chosen()).toBe(label);
});

it("opens on the only zone that is on, which can still be changed to All zones", async () => {
  const { chosen, choose, pills, buttons } = await openPrint(
    live(zone("Bar"), zone("Garden", { mode: "off" })),
  );
  expect(chosen()).toBe("Bar");
  await expect.poll(pills).toEqual(["All*", "1+", "2+", "3+"]);
  await choose("All zones");
  await expect.poll(pills).toEqual([]);
  expect(chosen()).toBe("All zones");
  expect(buttons()).toContain("Print 3 codes");
});

it("draws loading shapes for one zone's tables, and none for All zones", async () => {
  const { modal, choose, button } = await openPrint({
    readCodes: () => new Promise(() => {}),
    lastSavedZoneId: "bar",
  });
  const shapes = () => modal()!.querySelectorAll("wt-placeholder").length;
  await expect.poll(shapes).toBeGreaterThan(0);
  await choose("All zones");
  await expect.poll(shapes).toBe(0);
  expect(button("Print codes")!.disabled).toBe(true);
});

it("says it is still waiting when All zones takes long to load, without shapes", async () => {
  let answer!: (codes: ReturnType<typeof tablesOf>[]) => void;
  const { modal, buttons } = await openPrint({
    readCodes: () => new Promise((resolve) => (answer = resolve)),
  });
  const status = () => modal()!.querySelector("[role=status]")?.textContent;
  await expect.poll(status, { timeout: 9_000 }).toBe("Still waiting for the box…");
  expect(modal()!.querySelector("wt-placeholder")).toBeNull();
  answer([tablesOf("bar", ["1"])]);
  await expect.poll(buttons).toContain("Print 1 code");
  expect(status()).toBeUndefined();
}, 15_000);

it("prints one table alone, takes more, and returns to All when the last is let go", async () => {
  const print = vi.fn<Print>(async () => "printed");
  const { choose, pills, pick, buttons, button, press } = await openPrint({ print });
  await choose("Bar");
  await expect.poll(pills).toEqual(["All*", "1+", "2+", "3+"]);
  expect(buttons()).toContain("Print 3 codes");
  await pick("2");
  await expect.poll(pills).toEqual(["All", "1", "2*", "3"]);
  await press("Print 1 code");
  await expect.poll(() => button("Print 1 code")!.disabled).toBe(false);
  await pick("3");
  await expect.poll(buttons).toContain("Print 2 codes");
  await press("Print 2 codes");
  await expect.poll(() => button("Print 2 codes")!.disabled).toBe(false);
  expect(print.mock.calls).toEqual([
    [[{ zoneId: "bar", tables: ["2"] }]],
    [[{ zoneId: "bar", tables: ["2", "3"] }]],
  ]);
  await pick("2");
  await pick("3");
  await expect.poll(pills).toEqual(["All*", "1+", "2+", "3+"]);
  await pick("1");
  await pick("All");
  await expect.poll(pills).toEqual(["All*", "1+", "2+", "3+"]);
  await pick("1");
  await choose("Terrace");
  await expect.poll(pills).toEqual(["All*", "20+", "21+"]);
});

it("says there is no address when it opens, with a grey button", async () => {
  const { refusal, button } = await openPrint({ readCodes: async () => null });
  await expect.poll(refusal).toBe("The public address is not ready.");
  expect(button("Print codes")!.disabled).toBe(true);
});

it("says No tables, with a grey button, when there is nothing to print", async () => {
  const { modal, choose, button, buttons } = await openPrint({ codes: { terrace: ["20"] } });
  await expect.poll(buttons).toContain("Print 1 code");
  await choose("Bar");
  await expect.poll(() => words(modal()!)).toContain("No tables");
  expect(button("Print codes")!.disabled).toBe(true);
});

it("names a failed first read, and Try again reads the codes", async () => {
  const readCodes = vi
    .fn<ReadCodes>(async () => [tablesOf("bar", ["1"])])
    .mockRejectedValueOnce({ code: "server.internal" });
  const { modal, button, buttons } = await openPrint({ readCodes });
  const failure = () => modal()!.querySelector("[data-first-read-failed]");
  await expect.poll(failure).toBeTruthy();
  expect(failure()!.textContent).toContain("Table QR codes could not be loaded.");
  expect(button("Print codes")!.disabled).toBe(true);
  await userEvent.click(failure()!.querySelector("wt-button")!);
  await expect.poll(buttons).toContain("Print 1 code");
  expect(failure()).toBeNull();
  expect(readCodes.mock.calls).toEqual([[["bar", "terrace"]], [["bar", "terrace"]]]);
});

it.each<[string, Print, string]>([
  ["the box has no address", async () => "no_address", "The public address is not ready."],
  ["there was nothing to print", async () => "no_tables", "No tables"],
  [
    "the box cannot be reached",
    () => Promise.reject({ code: "connection.failed" }),
    "This browser could not connect to Waitron.",
  ],
])("says in red that %s and keeps the choices", async (_, print, sentence) => {
  const opened = await openPrint({ print, lastSavedZoneId: "bar" });
  const { pick, press, refusal, chosen, pills, buttons, button } = opened;
  await expect.poll(pills).toHaveLength(4);
  await pick("2");
  await press("Print 1 code");
  await expect.poll(refusal).toBe(sentence);
  expect(chosen()).toBe("Bar");
  expect(pills()).toEqual(["All", "1", "2*", "3"]);
  expect(buttons()).toEqual(["Cancel", "Print 1 code"]);
  expect(button("Print 1 code")!.disabled).toBe(false);
  await pick("3");
  await expect.poll(refusal).toBeUndefined();
});

it("prints the new codes when they change between opening and printing", async () => {
  const codes = { bar: ["1", "2"], terrace: [] as string[] };
  const print = vi.fn<Print>(async () => "printed");
  const { pills, pick, press, buttons, button } = await openPrint({
    codes,
    print,
    lastSavedZoneId: "bar",
  });
  await expect.poll(pills).toEqual(["All*", "1+", "2+"]);
  codes.bar = ["2", "3", "4"];
  await press("Print 2 codes");
  await expect.poll(buttons).toContain("Print 3 codes");
  expect(print).toHaveBeenLastCalledWith([{ zoneId: "bar" }]);
  await pick("2");
  await pick("3");
  codes.bar = ["3", "4"];
  await press("Print 2 codes");
  await expect.poll(pills).toEqual(["All", "3*", "4"]);
  expect(buttons()).toContain("Print 1 code");
  codes.bar = ["4"];
  await press("Print 1 code");
  await expect.poll(pills).toEqual(["All", "4"]);
  expect(button("Print codes")!.disabled).toBe(true);
  await pick("All");
  await expect.poll(buttons).toContain("Print 1 code");
});

it("restores Print after sign-in when payment settings arrive after the pay-first zone", async () => {
  let answer!: Parameters<TableCodesProvider["watchAvailability"]>[0];
  const opened = await openPaper({
    ...live(zone("Bar", { paidBeforeSending: true, phonePayment: true })),
    watchAvailability(publish) {
      answer ??= publish;
      return () => {};
    },
    permissionContinuation: {
      ...lostRight(false).continuation,
      takeHandOver: (key) =>
        key === "table-codes.paper"
          ? { use: "print", zoneId: "bar", tables: ["bar-2"] }
          : undefined,
    },
  });
  answer(null, { code: "connection.failed" });
  await opened.el.updateComplete;
  answer({ card: true, email: true });
  await expect.poll(paperWindow(opened).pills).toEqual(["All", "1", "2*", "3"]);
});

it.each([
  ["opens nothing when its zone is now off", "garden", "on", undefined],
  ["opens nothing on All zones when none is on", null, "off", undefined],
  ["has nothing chosen when its tables are gone", "bar", "on", ["All", "1", "2", "3"]],
] as const)("after a sign-in, Print %s", async (_, zoneId, mode, shown) => {
  const opened = await openPaper({
    ...live(zone("Bar", { mode }), zone("Garden", { mode: "off" })),
    permissionContinuation: {
      ...lostRight(false).continuation,
      takeHandOver: (key) =>
        key === "table-codes.paper" ? { use: "print", zoneId, tables: ["bar-9"] } : undefined,
    },
  });
  const { modal, pills, button } = paperWindow(opened);
  if (!shown) return expect(modal()).toBeFalsy();
  await expect.poll(pills).toEqual(shown);
  expect(button("Print codes")!.disabled).toBe(true);
});

it.each([
  ["opens again on All zones", "All zones", "Print 5 codes", []],
  ["opens again on all of one zone", "Bar", "Print 3 codes", ["All*", "1+", "2+", "3+"]],
  ["opens nothing when its zone went off after the refusal", "Bar", "Print 3 codes", undefined],
])("on the page drawn after a sign-in, Print %s", async (_, label, action, pills) => {
  const right = lostRight(true);
  const print = vi.fn<Print>().mockRejectedValueOnce(NOT_PERMITTED);
  const shown = live(zone("Bar"), zone("Terrace"));
  const more = { ...shown, print, permissionContinuation: right.continuation };
  const first = await openPrint({ ...more, lastSavedZoneId: "terrace" });
  const { choose, chosen, press, button } = first;
  await choose(label);
  await expect.poll(() => button(action)).toBeTruthy();
  await press(action);
  await expect.poll(() => button("Sign in for this action")?.disabled).toBe(false);
  if (!pills) shown.send(zone("Terrace"));
  await expect.poll(chosen).toBe(pills && label);
  right.let();
  await press("Sign in for this action");
  expect(right.signIn).toHaveBeenCalledOnce();
  const second = paperWindow(await openPaper(more));
  if (!pills) return expect(second.modal()).toBeFalsy();
  await expect.poll(second.pills).toEqual(pills);
  expect(second.chosen()).toBe(label);
});

it("has nothing to print once its zone goes off, until another choice is made", async () => {
  const shown = live(zone("Bar"), zone("Terrace"));
  const opened = await openPrint({ ...shown, lastSavedZoneId: "bar" });
  const { modal, pick, pills, chosen, choose, button } = opened;
  await expect.poll(pills).toHaveLength(4);
  await pick("2");
  shown.send(zone("Terrace"));
  await expect.poll(pills).toEqual([]);
  expect(chosen()).toBeUndefined();
  expect(words(modal()!)).not.toContain("No tables");
  expect(button("Print codes")!.disabled).toBe(true);
  await choose("All zones");
  await expect.poll(() => button("Print 2 codes")?.disabled).toBe(false);
});

it("offers the sign-in when the right to print is lost, keeping the choices", async () => {
  const right = lostRight(false);
  const { continuation, signIn } = right;
  const print = vi.fn<Print>().mockRejectedValueOnce(NOT_PERMITTED);
  const { pick, press, refusal, button, chosen, pills } = await openPrint({
    print,
    permissionContinuation: continuation,
    lastSavedZoneId: "bar",
  });
  await expect.poll(pills).toHaveLength(4);
  await pick("2");
  await press("Print 1 code");
  await expect.poll(refusal).toBe("You don't have permission to do that.");
  right.let();
  await press("Sign in for this action");
  await expect.poll(() => button("Print 1 code")?.disabled).toBe(false);
  const request = { title: "permission_sign_in.print", permission: "venue.configure" };
  expect(signIn).toHaveBeenCalledWith(expect.objectContaining(request));
  expect(refusal()).toBeUndefined();
  expect(chosen()).toBe("Bar");
  expect(pills()).toEqual(["All", "1", "2*", "3"]);
  expect(print).toHaveBeenCalledOnce();
  expect(continuation.takeHandOver("table-codes.paper")).toBeUndefined();
});

it("Cancel prints nothing and returns the keyboard to Print codes…", async () => {
  const print = vi.fn<Print>();
  const { root, press, modal, pageButton } = await openPrint({ print });
  await press("Cancel");
  await expect.poll(modal).toBeFalsy();
  await expect.poll(() => root.activeElement).toBe(pageButton("Print codes…"));
  expect(print).not.toHaveBeenCalled();
});

/** Opens the list of printers and presses the row that reads `row`. */
async function printFrom(printing: Awaited<ReturnType<typeof openPrint>>, row: string) {
  await expect.poll(printing.menu).toBeTruthy();
  await userEvent.click(printing.modal()!.querySelector("wt-row-actions")!);
  await printing.press(row);
}
const status = ({ modal }: Awaited<ReturnType<typeof openPrint>>) =>
  modal()!.querySelector("[role=status]")?.textContent?.trim();

it("offers each receipt printer and the A4 sheet", async () => {
  const print = vi.fn<Print>(async () => "printed");
  const printOn = vi.fn<PrintOn>();
  const printing = await openPrint({ readPrinters, print, printOn });
  await expect.poll(printing.menu).toBe("Print 5 codes ▾");
  expect(printing.buttons()).toEqual(["Cancel", "Bar 80 mm", "Counter 58 mm", "A4 sheet…"]);
  await printFrom(printing, "A4 sheet…");
  await expect.poll(printing.buttons).toContain("Close");
  expect(print.mock.calls).toEqual([[[{ zoneId: "bar" }, { zoneId: "terrace" }]]]);
  expect(printOn).not.toHaveBeenCalled();
  expect(status(printing)).toBeUndefined();
});

it("sends the shown tables, sorted by name across zones, to the printer picked and says how many are queued", async () => {
  const printOn = vi.fn<PrintOn>(async (_, tables) => tables.length);
  const codes = { bar: ["2", "10"], terrace: ["1", "3"] };
  const printing = await openPrint({ readPrinters, printOn, codes });
  await printFrom(printing, "Counter 58 mm");
  await expect.poll(() => status(printing)).toBe("4 codes queued for printing.");
  expect(printOn.mock.calls).toEqual([
    ["p-counter", ["terrace-1", "bar-2", "terrace-3", "bar-10"]],
  ]);
  expect(printing.buttons()[0]).toBe("Close");
  const trigger = printing.modal()!.querySelector("wt-row-actions");
  await expect
    .poll(() => trigger!.getRootNode() as ShadowRoot)
    .toHaveProperty("activeElement", trigger);
  await printing.choose("Bar");
  expect(status(printing)).toBeUndefined();
  await printing.pick("2");
  await printFrom(printing, "Bar 80 mm");
  await expect.poll(() => status(printing)).toBe("1 code queued for printing.");
  await printing.pick("10");
  expect(status(printing)).toBeUndefined();
});

it("sends once when pressed twice", async () => {
  let answer!: (queued: number) => void;
  const printOn = vi.fn<PrintOn>(() => new Promise((resolve) => (answer = resolve)));
  const printing = await openPrint({ readPrinters, printOn });
  await expect.poll(printing.menu).toBeTruthy();
  const row = printing.button("Bar 80 mm")!;
  row.click();
  row.click();
  await expect.poll(() => printing.button("Print 5 codes")?.loading).toBe(true);
  answer(5);
  await expect.poll(() => status(printing)).toBe("5 codes queued for printing.");
  expect(printOn).toHaveBeenCalledOnce();
});

it("can be closed once the print is answered, while the codes are still being read again", async () => {
  const readCodes = vi
    .fn<ReadCodes>(() => new Promise(() => {}))
    .mockResolvedValueOnce([tablesOf("bar", ["1", "2"])]);
  const printing = await openPrint({ readPrinters, readCodes });
  await printFrom(printing, "Bar 80 mm");
  await expect.poll(() => status(printing)).toBe("2 codes queued for printing.");
  expect(readCodes).toHaveBeenCalledTimes(2);
  await printing.press("Close");
  await expect.poll(printing.modal).toBeFalsy();
});

it("keeps the newest codes and the pick made on them when an older read answers last", async () => {
  const answers: ((codes: Awaited<ReturnType<ReadCodes>>) => void)[] = [];
  const readCodes = vi
    .fn<ReadCodes>(() => new Promise((resolve) => answers.push(resolve)))
    .mockResolvedValueOnce([tablesOf("bar", ["1", "2"])]);
  const { pills, pick, press, buttons, button } = await openPrint({
    readCodes,
    print: async () => "printed",
    lastSavedZoneId: "bar",
  });
  for (const open of [1, 2]) {
    await expect.poll(() => button("Print 2 codes")?.disabled).toBe(false);
    await press("Print 2 codes");
    await expect.poll(() => answers.length).toBe(open);
  }
  answers[1]!([tablesOf("bar", ["1", "2", "3"])]);
  await expect.poll(pills).toEqual(["All*", "1+", "2+", "3+"]);
  await pick("3");
  await expect.poll(pills).toEqual(["All", "1", "2", "3*"]);
  answers[0]!([tablesOf("bar", ["1", "2"])]);
  await new Promise(requestAnimationFrame);
  expect(pills()).toEqual(["All", "1", "2", "3*"]);
  expect(buttons()).toContain("Print 1 code");
});

it("keeps the refusal and the keyboard's place while a gone printer's list is read again", async () => {
  let answer!: (printers: Awaited<ReturnType<typeof readPrinters>>) => void;
  const both = await readPrinters();
  const read = vi
    .fn<ReadPrinters>(() => new Promise((resolve) => (answer = resolve)))
    .mockResolvedValueOnce(both);
  const printOn = () => Promise.reject({ code: "printer.not_found" });
  const printing = await openPrint({ readPrinters: read, printOn });
  await printFrom(printing, "Bar 80 mm");
  await expect.poll(() => read.mock.calls.length).toBe(2);
  await expect.poll(() => printing.button("Cancel")?.disabled).toBe(false);
  answer(both.slice(1));
  await expect.poll(printing.buttons).toEqual(["Cancel", "Counter 58 mm", "A4 sheet…"]);
  expect(printing.refusal()).toBe("That printer no longer exists.");
  const trigger = printing.modal()!.querySelector("wt-row-actions")!;
  await expect
    .poll(() => trigger.getRootNode() as ShadowRoot)
    .toHaveProperty("activeElement", trigger);
});

it.each<[string, PrintOn, string, string[]]>([
  [
    "the printer is gone, and lists the printers again",
    () => Promise.reject({ code: "printer.not_found" }),
    "That printer no longer exists.",
    ["Cancel", "Counter 58 mm", "A4 sheet…"],
  ],
  [
    "there is no address",
    async () => 0,
    "The public address is not ready.",
    ["Cancel", "Bar 80 mm", "Counter 58 mm", "A4 sheet…"],
  ],
])("keeps the choices after a refusal: %s", async (_, printOn, sentence, rows) => {
  const both = await readPrinters();
  const read = vi.fn<ReadPrinters>(async () => both.slice(1)).mockResolvedValueOnce(both);
  const printing = await openPrint({ readPrinters: read, printOn, lastSavedZoneId: "bar" });
  await expect.poll(printing.pills).toHaveLength(4);
  await printing.pick("2");
  await printFrom(printing, "Bar 80 mm");
  await expect.poll(printing.refusal).toBe(sentence);
  await expect.poll(printing.buttons).toEqual(rows);
  expect(printing.pills()).toEqual(["All", "1", "2*", "3"]);
  expect(status(printing)).toBeUndefined();
});

it("offers a plain sign-in, without the printers, when the right to print is lost", async () => {
  const printing = await openPrint({
    readPrinters,
    printOn: () => Promise.reject(NOT_PERMITTED),
    permissionContinuation: lostRight(false).continuation,
  });
  await printFrom(printing, "Bar 80 mm");
  await expect.poll(printing.buttons).toEqual(["Cancel", "Sign in for this action"]);
  expect(printing.menu()).toBeUndefined();
});

it("still prints the A4 sheet when the printers cannot be read", async () => {
  const print = vi.fn<Print>(async () => "printed");
  const read = vi.fn(readPrinters).mockRejectedValueOnce({ code: "server.internal" });
  const printing = await openPrint({ readPrinters: read, print });
  const failure = () => printing.modal()!.querySelector("[data-first-read-failed]");
  await expect.poll(() => failure()?.textContent).toContain("The printers could not be loaded.");
  await printFrom(printing, "A4 sheet…");
  await expect.poll(printing.buttons).toEqual(["Close", "A4 sheet…"]);
  expect(print).toHaveBeenCalledOnce();
  await userEvent.click(failure()!.querySelector("wt-button")!);
  await expect.poll(printing.buttons).toContain("Bar 80 mm");
  expect(failure()).toBeNull();
});

it("on the box only the A4 choice goes to the phone and leaves the sheet unprinted", async () => {
  const print = vi.fn<Print>(async () => "printed");
  const printOn = vi.fn<PrintOn>(async (_, tables) => tables.length);
  const printing = await openPrint({ readPrinters, print, printOn });
  const phone = vi.fn((event: Event) => event.preventDefault());
  document.addEventListener("wt-open-on-phone", phone);
  try {
    await printFrom(printing, "A4 sheet…");
    expect(print).not.toHaveBeenCalled();
    expect(printing.buttons()[0]).toBe("Cancel");
    await printFrom(printing, "Counter 58 mm");
    await expect.poll(() => status(printing)).toBe("5 codes queued for printing.");
    expect(phone).toHaveBeenCalledOnce();
  } finally {
    document.removeEventListener("wt-open-on-phone", phone);
  }
});
