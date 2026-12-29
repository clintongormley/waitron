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

it("limits Replace to the selected department", async () => {
  const opened = await openReplace({
    ...live(zone("Bar"), zone("Deli", { departmentId: "shop" }), zone("Terrace")),
    departmentId: "restaurant",
  });
  expect(opened.zones().options.map(({ label }) => label)).toEqual(["All zones", "Bar", "Terrace"]);
  opened.el.departmentId = "shop";
  await opened.el.updateComplete;
  expect(opened.modal()).toBeFalsy();
  await userEvent.click(opened.pageButton("Replace codes…"));
  await expect.poll(opened.chosen).toBe("Deli");
});

it("opens with no zone and no table chosen, and on the only zone when there is one", async () => {
  const opened = await openReplace({ lastSavedZoneId: "bar" });
  const { zones, chosen, pills, modal, button, choose } = opened;
  const every = ["All zones", "Bar", "Terrace", "Garden", "Kiosk"];
  expect(zones().options.map(({ label }) => label)).toEqual(every);
  expect(chosen()).toBeUndefined();
  expect(pills()).toEqual([]);
  expect(button("Replace codes")!.disabled).toBe(true);
  expect(modal()!.querySelectorAll("p")).toHaveLength(0);
  await choose("Kiosk");
  await expect.poll(() => [...modal()!.querySelectorAll("p")].map(words)).toEqual(["No tables"]);
  expect(button("Replace codes")!.disabled).toBe(true);
  cleanupWidgets();

  const only = await openReplace(live(zone("Bar")));
  await expect.poll(only.pills).toEqual(["All", "1", "2", "3"]);
  expect(only.button("Replace codes")!.disabled).toBe(true);
});

it("marks Zone and Tables as required, which Print does not", async () => {
  const opened = await openReplace({ lastSavedZoneId: "bar" });
  const { modal, zones, choose, pills, press, pageButton } = opened;
  const stars = () =>
    [zones().shadowRoot!, modal()!].map((root) => root.querySelectorAll("[data-required]").length);
  await choose("Bar");
  await expect.poll(pills).toHaveLength(4);
  expect(stars()).toEqual([1, 1]);
  await press("Cancel");
  await expect.poll(modal).toBeFalsy();
  await userEvent.click(pageButton("Print codes…"));
  await expect.poll(pills).toHaveLength(4);
  expect(stars()).toEqual([0, 0]);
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
  const { root, modal, button, press, pageButton } = await openPicked({ replace });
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

it.each<[string, string | undefined, string[], string?, string[]?]>([
  ["Bar", "2", ["bar-2"], "Print 1 code", ["All", "1", "2*"]],
  ["Bar", "All", ["bar-1", "bar-2"], "Print 2 codes", ["All*", "1+", "2+"]],
  ["All zones", undefined, ["bar-1", "bar-2", "terrace-20", "garden-30"], "Print 3 codes", []],
  ["Garden", "30", ["garden-30"]],
])("replaces what was chosen, then Print opens on it if it is on: %s %s", async (...row) => {
  const [at, table, ids, print, shown] = row;
  const codes = { bar: ["1", "2"], terrace: ["20"], garden: ["30"] };
  const replace = vi.fn<Replace>(async () => {});
  const opened = await openReplace({ replace, codes });
  const { root, modal, heading, chosen, choose, pills, pick, buttons, press, pageButton } = opened;
  await choose(at);
  if (table) {
    await expect.poll(pills).toContain(table);
    await pick(table);
  }
  const action = ids.length === 1 ? "Replace 1 code" : `Replace ${ids.length} codes`;
  await expect.poll(buttons).toContain(action);
  await press(action);
  if (print) {
    await expect.poll(heading).toBe("Print codes");
    await expect.poll(buttons).toEqual(["Cancel", print]);
    expect(chosen()).toBe(at);
    expect(pills()).toEqual(shown);
  } else {
    await expect.poll(modal).toBeFalsy();
    await expect.poll(() => root.activeElement).toBe(pageButton("Replace codes…"));
  }
  expect(replace.mock.calls).toEqual([[ids]]);
});

it("opens Print on all of the only zone that is on, after All zones", async () => {
  const { choose, press, heading, buttons, pills } = await openReplace({
    ...live(zone("Bar"), zone("Garden", { mode: "off" })),
    codes: { bar: ["1", "2"], garden: ["30"] },
  });
  await choose("All zones");
  await expect.poll(buttons).toContain("Replace 3 codes");
  await press("Replace 3 codes");
  await expect.poll(heading).toBe("Print codes");
  await expect.poll(pills).toEqual(["All*", "1+", "2+"]);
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
  const { heading, pills, press, refusal } = await openPicked({ replace });
  await press("Replace 2 codes");
  await expect.poll(refusal).toBe("This browser could not connect to Waitron.");
  expect(heading()).toBe("Replace codes");
  expect(pills()).toEqual(["All", "1", "2*", "3*"]);
  await press("Replace 2 codes");
  await expect.poll(heading).toBe("Print codes");
  expect(replace.mock.calls).toEqual([[["bar-2", "bar-3"]], [["bar-2", "bar-3"]]]);
});

it("names a table that is gone and keeps the other picks, not a table that took its name", async () => {
  let { tables } = tablesOf("bar", ["1", "2", "3"]);
  const replace = vi.fn<Replace>(async () => {});
  replace.mockImplementationOnce(async () => {
    tables = tables.map((table) => (table.label === "2" ? { id: "new-table", label: "2" } : table));
    throw { code: "table.not_found", params: { tableId: "bar-2" } };
  });
  const { heading, pills, press, refusal } = await openPicked({
    replace,
    readCodes: async () => [{ zoneId: "bar", tables }],
  });
  await press("Replace 2 codes");
  await expect.poll(pills).toEqual(["All", "1", "2", "3*"]);
  expect(refusal()).toBe("That table no longer exists");
  await press("Replace 1 code");
  await expect.poll(heading).toBe("Print codes");
  expect(replace.mock.calls).toEqual([[["bar-2", "bar-3"]], [["bar-3"]]]);
});

it("offers the sign-in when the right to replace is lost, and replaces only when pressed again", async () => {
  const right = lostRight(false);
  const { continuation, signIn } = right;
  const replace = vi.fn<Replace>(async () => {}).mockRejectedValueOnce(NOT_PERMITTED);
  const { press, refusal, button, heading, pills } = await openPicked({
    replace,
    permissionContinuation: continuation,
  });
  await press("Replace 2 codes");
  await expect.poll(refusal).toBe("You don't have permission to do that.");
  expect(button("Sign in for this action")!.variant).toBe("primary");
  right.let();
  await press("Sign in for this action");
  await expect.poll(() => button("Replace 2 codes")?.disabled).toBe(false);
  const request = { title: "permission_sign_in.replace", permission: "venue.configure" };
  expect(signIn).toHaveBeenCalledWith(expect.objectContaining(request));
  expect(refusal()).toBeUndefined();
  expect(pills()).toEqual(["All", "1", "2*", "3*"]);
  expect(replace).toHaveBeenCalledOnce();
  expect(continuation.takeHandOver("table-codes.paper")).toBeUndefined();
  await press("Replace 2 codes");
  await expect.poll(heading).toBe("Print codes");
  expect(replace).toHaveBeenCalledTimes(2);
});

it.each([
  ["comes back on a zone that is off with its tables", "garden", "garden-30", ["All", "30*", "31"]],
  ["never picks a table by its name", "garden", "30", ["All", "30", "31"]],
  ["opens nothing when the zone was deleted", "patio", "garden-30", undefined],
])("after a sign-in, Replace %s", async (_, zoneId, table, shown) => {
  const opened = await openPaper({
    codes: { garden: ["30", "31"] },
    permissionContinuation: {
      ...lostRight(false).continuation,
      takeHandOver: (key) =>
        key === "table-codes.paper" ? { use: "replace", zoneId, tables: [table] } : undefined,
    },
  });
  const { modal, heading, pills } = paperWindow(opened);
  if (!shown) return expect(modal()).toBeFalsy();
  await expect.poll(pills).toEqual(shown);
  expect(heading()).toBe("Replace codes");
});
