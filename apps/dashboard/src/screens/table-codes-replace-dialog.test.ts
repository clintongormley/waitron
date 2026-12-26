import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TableCodesProvider } from "@waitron/dashboard-kit";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  live,
  lostRight,
  NOT_PERMITTED,
  openPaper,
  paperWindow,
  tablesOf,
  words,
  zone,
} from "./table-codes-page.test-helpers.js";

type Replace = TableCodesProvider["replace"];

afterEach(cleanupWidgets);

const garden = zone("Garden", { mode: "off" });
const withGarden = { bar: ["1", "2", "3"], terrace: ["20", "21"], garden: ["30"] };

async function openReplace(options: Parameters<typeof openPaper>[0] = {}) {
  await page.viewport(1280, 800);
  const opened = paperWindow(await openPaper(options));
  await userEvent.click(opened.pageButton("Replace codes…"));
  await expect.poll(opened.heading).toBe("Replace codes");
  return opened;
}

/** The window with tables 2 and 3 of Bar picked. */
async function openPicked(options: Parameters<typeof openPaper>[0] = {}) {
  const opened = await openReplace(options);
  await opened.choose("Bar");
  await expect.poll(opened.pills).toEqual(["All", "1", "2", "3"]);
  await opened.pick("2");
  await opened.pick("3");
  await expect.poll(opened.buttons).toEqual(["Cancel", "Replace 2 codes"]);
  return opened;
}

const PICKED = ["All", "1", "2*", "3*"];

it("opens with no zone and no table chosen, and on the only zone when there is one", async () => {
  const several = await openReplace({ lastSavedZoneId: "bar" });
  const { zones, chosen, pills, modal, button, choose } = several;
  expect(chosen()).toBeUndefined();
  expect(zones().options.map(({ label }) => label)).toEqual([
    "All zones",
    "Bar",
    "Terrace",
    "Garden",
    "Kiosk",
  ]);
  expect(pills()).toEqual([]);
  expect(button("Replace codes")!.disabled).toBe(true);
  expect(modal()!.querySelectorAll("p")).toHaveLength(0);
  await choose("Kiosk");
  await expect.poll(() => [...modal()!.querySelectorAll("p")].map(words)).toEqual(["No tables"]);
  expect(button("Replace codes")!.disabled).toBe(true);
  cleanupWidgets();

  const only = await openReplace(live(zone("Bar")));
  expect(only.chosen()).toBe("Bar");
  await expect.poll(only.pills).toEqual(["All", "1", "2", "3"]);
  expect(only.button("Replace codes")!.disabled).toBe(true);
});

it("letting go of the last table leaves none picked, and so does another zone", async () => {
  const { pick, pills, button, choose } = await openPicked();
  await pick("2");
  await pick("3");
  await expect.poll(pills).toEqual(["All", "1", "2", "3"]);
  expect(button("Replace codes")!.disabled).toBe(true);
  await pick("All");
  await expect.poll(pills).toEqual(["All*", "1+", "2+", "3+"]);
  await choose("Terrace");
  await expect.poll(pills).toEqual(["All", "20", "21"]);
});

it("says what stops working, and Cancel sends nothing", async () => {
  const replace = vi.fn<Replace>();
  const opened = await openPicked({ replace });
  const { root, modal, button, press, pageButton } = opened;
  expect([...modal()!.querySelectorAll("p")].map(words)).toEqual([
    "The printed codes for these tables will stop working.",
    "This can't be undone.",
  ]);
  expect(button("Replace 2 codes")!.variant).toBe("danger");
  await press("Cancel");
  await expect.poll(modal).toBeFalsy();
  await expect.poll(() => root.activeElement).toBe(pageButton("Replace codes…"));
  expect(replace).not.toHaveBeenCalled();
});

it.each<[string, string, string | undefined, string[], string, string[]]>([
  ["some tables", "Bar", "2", ["bar-2"], "Print 1 code", ["All", "1", "2*", "3"]],
  [
    "all of a zone",
    "Bar",
    "All",
    ["bar-1", "bar-2", "bar-3"],
    "Print 3 codes",
    ["All*", "1+", "2+", "3+"],
  ],
  [
    "All zones, also the one that is off",
    "All zones",
    undefined,
    ["bar-1", "bar-2", "bar-3", "terrace-20", "terrace-21", "garden-30"],
    "Print 5 codes",
    [],
  ],
])("replaces what was chosen, then Print opens on it: %s", async (_, at, table, ids, ...print) => {
  const replace = vi.fn<Replace>(async () => {});
  const opened = await openReplace({ replace, codes: withGarden });
  const { choose, pick, pills, press, buttons, heading, chosen } = opened;
  await choose(at);
  if (table) {
    await expect.poll(pills).toContain(table);
    await pick(table);
  }
  const action = ids.length === 1 ? "Replace 1 code" : `Replace ${ids.length} codes`;
  await expect.poll(buttons).toContain(action);
  await press(action);
  await expect.poll(heading).toBe("Print codes");
  await expect.poll(buttons).toEqual(["Cancel", print[0]]);
  expect(chosen()).toBe(at);
  expect(pills()).toEqual(print[1]);
  expect(replace.mock.calls).toEqual([[ids]]);
});

it("opens Print on all of the only zone that is on, after All zones", async () => {
  const { choose, press, heading, buttons, pills } = await openReplace({
    ...live(zone("Bar"), garden),
    codes: withGarden,
  });
  await choose("All zones");
  await expect.poll(buttons).toContain("Replace 4 codes");
  await press("Replace 4 codes");
  await expect.poll(heading).toBe("Print codes");
  await expect.poll(pills).toEqual(["All*", "1+", "2+", "3+"]);
});

it("replaces the codes of a zone that is off, and does not open Print on it", async () => {
  const replace = vi.fn<Replace>(async () => {});
  const opened = await openReplace({ replace, codes: withGarden });
  const { root, choose, pick, pills, press, modal, pageButton } = opened;
  await choose("Garden");
  await expect.poll(pills).toEqual(["All", "30"]);
  await pick("30");
  await press("Replace 1 code");
  await expect.poll(modal).toBeFalsy();
  await expect.poll(() => root.activeElement).toBe(pageButton("Replace codes…"));
  expect(replace.mock.calls).toEqual([[["garden-30"]]]);
});

it("replaces once however often it is pressed, then opens Print codes", async () => {
  let finish!: () => void;
  const replace = vi.fn<Replace>(() => new Promise((resolve) => (finish = resolve)));
  const { el, root, modal, heading, button, buttons, press, pageButton } = await openPicked({
    replace,
    lastSavedZoneId: "terrace",
  });
  button("Replace 2 codes")!.click();
  button("Replace 2 codes")!.click();
  await expect.poll(() => button("Replace 2 codes")!.loading).toBe(true);
  expect(replace).toHaveBeenCalledOnce();
  expect(heading()).toBe("Replace codes");
  // The page is drawn again while the box answers, as on any fresh read.
  el.requestUpdate();
  await el.updateComplete;
  finish();
  await expect.poll(heading).toBe("Print codes");
  await expect.poll(buttons).toEqual(["Cancel", "Print 2 codes"]);
  await press("Cancel");
  await expect.poll(modal).toBeFalsy();
  await expect.poll(() => root.activeElement).toBe(pageButton("Replace codes…"));
});

it("stays open with a red line and its choices when it fails, and can be pressed again", async () => {
  const replace = vi
    .fn<Replace>(async () => {})
    .mockRejectedValueOnce({ code: "connection.failed" });
  const { heading, chosen, pills, press, refusal } = await openPicked({ replace });
  await press("Replace 2 codes");
  await expect.poll(refusal).toBe("This browser could not connect to Waitron.");
  expect(heading()).toBe("Replace codes");
  expect(chosen()).toBe("Bar");
  expect(pills()).toEqual(PICKED);
  await press("Replace 2 codes");
  await expect.poll(heading).toBe("Print codes");
  expect(replace.mock.calls).toEqual([[["bar-2", "bar-3"]], [["bar-2", "bar-3"]]]);
});

it("names a table that is gone and keeps the other picks", async () => {
  const codes = { bar: ["1", "2", "3"] };
  const replace = vi.fn<Replace>(async () => {});
  replace.mockImplementationOnce(async () => {
    codes.bar = ["1", "3"];
    throw { code: "table.not_found", params: { tableId: "bar-2" } };
  });
  const { heading, pills, press, refusal, buttons } = await openPicked({ replace, codes });
  await press("Replace 2 codes");
  await expect.poll(pills).toEqual(["All", "1", "3*"]);
  expect(refusal()).toBe("That table no longer exists");
  expect(buttons()).toEqual(["Cancel", "Replace 1 code"]);
  expect(replace).toHaveBeenCalledOnce();
  await press("Replace 1 code");
  await expect.poll(heading).toBe("Print codes");
  expect(replace).toHaveBeenLastCalledWith(["bar-3"]);
});

it("offers the sign-in when the right to replace is lost, and replaces only when pressed again", async () => {
  const right = lostRight(false);
  const { continuation, signIn } = right;
  const replace = vi.fn<Replace>(async () => {}).mockRejectedValueOnce(NOT_PERMITTED);
  const { press, refusal, button, heading, chosen, pills } = await openPicked({
    replace,
    permissionContinuation: continuation,
  });
  await press("Replace 2 codes");
  await expect.poll(refusal).toBe("You don't have permission to do that.");
  expect(button("Sign in for this action")!.variant).toBe("primary");
  right.let();
  await press("Sign in for this action");
  await expect.poll(() => button("Replace 2 codes")?.disabled).toBe(false);
  expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "venue.configure" }));
  expect(refusal()).toBeUndefined();
  expect(chosen()).toBe("Bar");
  expect(pills()).toEqual(PICKED);
  expect(replace).toHaveBeenCalledOnce();
  expect(continuation.takeHandOver("table-codes.paper")).toBeUndefined();
  await press("Replace 2 codes");
  await expect.poll(heading).toBe("Print codes");
  expect(replace).toHaveBeenCalledTimes(2);
});

it.each([
  ["comes back on a zone that is off with its tables", [zone("Bar"), garden]],
  ["opens nothing when the zone was deleted", [zone("Bar")]],
])("after a sign-in, %s", async (_, zones) => {
  const right = lostRight(true);
  const replace = vi.fn<Replace>().mockRejectedValueOnce(NOT_PERMITTED);
  const readCodes: TableCodesProvider["readCodes"] = async (ids) =>
    ids.map((id) => tablesOf(id, ["30", "31"]));
  const more = { replace, readCodes, permissionContinuation: right.continuation };
  const first = await openReplace({ ...more, ...live(zone("Bar"), garden) });
  await first.choose("Garden");
  await expect.poll(first.pills).toEqual(["All", "30", "31"]);
  await first.pick("31");
  await first.press("Replace 1 code");
  await expect.poll(() => first.button("Sign in for this action")?.disabled).toBe(false);
  right.let();
  await first.press("Sign in for this action");
  expect(right.signIn).toHaveBeenCalledOnce();
  const second = paperWindow(await openPaper({ ...more, ...live(...zones) }));
  if (!zones.includes(garden)) return expect(second.modal()).toBeFalsy();
  expect(second.heading()).toBe("Replace codes");
  await expect.poll(second.pills).toEqual(["All", "30", "31*"]);
  expect(second.chosen()).toBe("Garden");
  expect(second.buttons()).toEqual(["Cancel", "Replace 1 code"]);
  expect(replace).toHaveBeenCalledOnce();
});
