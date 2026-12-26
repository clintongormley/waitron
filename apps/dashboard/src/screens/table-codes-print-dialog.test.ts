import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TableCodesProvider } from "@waitron/dashboard-kit";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  lostRight,
  NOT_PERMITTED,
  openPaper,
  signsIn,
  words,
  zone,
} from "./table-codes-page.test-helpers.js";

type Print = TableCodesProvider["print"];
type ReadCodes = TableCodesProvider["readCodes"];

afterEach(cleanupWidgets);

async function openPrint(options: Parameters<typeof openPaper>[0] = {}) {
  await page.viewport(1280, 800);
  const opened = await openPaper(options);
  await userEvent.click(opened.pageButton("Print codes…"));
  const printing = printWindow(opened);
  await expect.poll(() => printing.modal()?.heading).toBe("Print codes");
  return printing;
}

function printWindow(opened: Awaited<ReturnType<typeof openPaper>>) {
  const dialog = opened.paper("dashboard-table-codes-print-dialog");
  const zones = () => dialog.modal()!.querySelector("wt-combobox")!;
  const pills = () => [...dialog.modal()!.querySelectorAll<HTMLElement>(".toggle-pill")];
  return {
    ...opened,
    ...dialog,
    zones,
    chosen: () => zones().options.find(({ value }) => value === zones().value)?.label,
    choose: async (label: string) => {
      await userEvent.click(zones().shadowRoot!.querySelector("[role=combobox]")!);
      const options = [...zones().shadowRoot!.querySelectorAll("[role=option]")];
      await userEvent.click(options.find((option) => words(option) === label)!);
    },
    /** `*` marks a table picked by hand or All, `+` one that is on because All is. */
    pills: () =>
      pills().map((pill) => {
        if (pill.getAttribute("aria-pressed") !== "true") return words(pill);
        return words(pill) + (pill.classList.contains("derived") ? "+" : "*");
      }),
    pick: (label: string) => userEvent.click(pills().find((pill) => words(pill) === label)!),
  };
}

it("prints every zone that is on, asking for each once, and stays open", async () => {
  const print = vi.fn<Print>(async () => "printed");
  const { modal, zones, chosen, pills, buttons, button, press } = await openPrint({ print });
  await expect.poll(buttons).toEqual(["Cancel", "Print 5 codes"]);
  expect(chosen()).toBe("All zones");
  expect(zones().options.map(({ label }) => label)).toEqual(["All zones", "Bar", "Terrace"]);
  expect(pills()).toEqual([]);
  await press("Print 5 codes");
  await expect.poll(() => button("Print 5 codes")!.disabled).toBe(false);
  expect(print.mock.calls).toEqual([[[{ zoneId: "bar" }, { zoneId: "terrace" }]]]);
  expect(modal()).toBeTruthy();
  expect(buttons()).toEqual(["Close", "Print 5 codes"]);
});

it.each([
  ["the zone saved last", "terrace", "Terrace"],
  ["All zones when the zone saved last is off", "garden", "All zones"],
])("opens on %s", async (_, lastSavedZoneId, label) => {
  const { chosen } = await openPrint({ lastSavedZoneId });
  expect(chosen()).toBe(label);
});

it("opens on the only zone that is on, which can still be changed to All zones", async () => {
  const { chosen, choose, pills, buttons } = await openPrint({
    watch(publish) {
      publish({ address: "ready", zones: [zone("Bar"), zone("Garden", { mode: "off" })] });
      return () => {};
    },
  });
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
  let answer!: (codes: { zoneId: string; tables: string[] }[]) => void;
  const { modal, buttons } = await openPrint({
    readCodes: () => new Promise((resolve) => (answer = resolve)),
  });
  const status = () => modal()!.querySelector("[role=status]")?.textContent;
  await expect.poll(status, { timeout: 9_000 }).toBe("Still waiting for the box…");
  expect(modal()!.querySelector("wt-placeholder")).toBeNull();
  answer([{ zoneId: "bar", tables: ["1"] }]);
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
    .fn<ReadCodes>(async () => [{ zoneId: "bar", tables: ["1"] }])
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
  const { pick, press, refusal, chosen, pills, button } = opened;
  await expect.poll(pills).toHaveLength(4);
  await pick("2");
  await press("Print 1 code");
  await expect.poll(refusal).toBe(sentence);
  expect(chosen()).toBe("Bar");
  expect(pills()).toEqual(["All", "1", "2*", "3"]);
  expect(button("Print 1 code")!.disabled).toBe(false);
  await pick("3");
  await expect.poll(refusal).toBeUndefined();
});

it("prints the new codes when they change between opening and printing", async () => {
  const codes = { bar: ["1", "2"], terrace: [] as string[] };
  const print = vi.fn<Print>(async () => "printed");
  const { pills, pick, press, buttons } = await openPrint({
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
});

it("offers the sign-in when the right to print is lost, keeping the choices", async () => {
  const { asked, permissionContinuation } = signsIn();
  const print = vi.fn<Print>(async () => "printed").mockRejectedValueOnce(NOT_PERMITTED);
  const { press, refusal, button, chosen } = await openPrint({
    print,
    permissionContinuation,
    lastSavedZoneId: "terrace",
  });
  await expect.poll(() => button("Print 2 codes")).toBeTruthy();
  await press("Print 2 codes");
  await expect.poll(refusal).toBe("You don't have permission to do that.");
  await press("Sign in for this action");
  await expect.poll(() => button("Print 2 codes")).toBeTruthy();
  expect(asked).toEqual(["venue.configure"]);
  expect(refusal()).toBeUndefined();
  expect(chosen()).toBe("Terrace");
  expect(print).toHaveBeenCalledOnce();
});

async function losesTheRightToPrint(replaced: boolean) {
  const right = lostRight(replaced);
  const print = vi.fn<Print>(async () => "printed").mockRejectedValueOnce(NOT_PERMITTED);
  const more = { print, permissionContinuation: right.continuation };
  const first = await openPrint({ ...more, lastSavedZoneId: "bar" });
  await expect.poll(first.pills).toHaveLength(4);
  await first.pick("2");
  await first.press("Print 1 code");
  await expect.poll(first.refusal).toBe("You don't have permission to do that.");
  right.let();
  await first.press("Sign in for this action");
  return { first, print, more };
}

it("keeps the zone and tables when the sign-in redraws the page", async () => {
  const { print, more } = await losesTheRightToPrint(true);
  const readCodes = vi.fn<ReadCodes>(async () => [
    { zoneId: "bar", tables: ["1", "2", "3"] },
    { zoneId: "terrace", tables: ["20", "21"] },
  ]);
  const opened = await openPaper({ ...more, readCodes, zonesLater: true });
  const second = printWindow(opened);
  expect(second.modal()).toBeFalsy();
  opened.sendZones();
  await expect.poll(second.modal).toBeTruthy();
  await expect.poll(second.pills).toEqual(["All", "1", "2*", "3"]);
  expect(second.chosen()).toBe("Bar");
  expect(second.refusal()).toBeUndefined();
  expect(readCodes.mock.calls).toEqual([[["bar", "terrace"]]]);
  expect(print).toHaveBeenCalledOnce();
  await second.press("Print 1 code");
  await expect.poll(() => print.mock.calls.length).toBe(2);
  expect(print).toHaveBeenLastCalledWith([{ zoneId: "bar", tables: ["2"] }]);
});

it("keeps them when the page is not redrawn, and leaves nothing for later", async () => {
  const { first, print, more } = await losesTheRightToPrint(false);
  await expect.poll(() => first.button("Print 1 code")?.disabled).toBe(false);
  expect(first.chosen()).toBe("Bar");
  expect(first.pills()).toEqual(["All", "1", "2*", "3"]);
  expect(first.refusal()).toBeUndefined();
  expect(print).toHaveBeenCalledOnce();
  expect(more.permissionContinuation.takeHandOver("table-codes.print")).toBeUndefined();
});

it("says Close once something has printed", async () => {
  const print = vi.fn<Print>(async () => "printed").mockResolvedValueOnce("no_tables");
  const { modal, choose, press, buttons, refusal, pageButton } = await openPrint({ print });
  await expect.poll(buttons).toEqual(["Cancel", "Print 5 codes"]);
  await press("Print 5 codes");
  await expect.poll(refusal).toBe("No tables");
  expect(buttons()).toEqual(["Cancel", "Print 5 codes"]);
  await press("Print 5 codes");
  await expect.poll(buttons).toEqual(["Close", "Print 5 codes"]);
  await choose("Bar");
  await expect.poll(buttons).toEqual(["Close", "Print 3 codes"]);
  await press("Close");
  await expect.poll(modal).toBeFalsy();
  await userEvent.click(pageButton("Print codes…"));
  await expect.poll(buttons).toEqual(["Cancel", "Print 5 codes"]);
});

it("Cancel prints nothing and returns the keyboard to Print codes…", async () => {
  const print = vi.fn<Print>();
  const { root, press, modal, pageButton } = await openPrint({ print });
  await press("Cancel");
  await expect.poll(modal).toBeFalsy();
  await expect.poll(() => root.activeElement).toBe(pageButton("Print codes…"));
  expect(print).not.toHaveBeenCalled();
});
