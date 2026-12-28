import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  CollectionProvider,
  CollectionView,
  TableCodesProvider,
  TableCodesView,
} from "@waitron/dashboard-kit";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { settings, zone } from "./table-codes-page.test-helpers.js";
import { type CollectionDialog } from "./ways-to-order-dialog.js";
import "./ways-to-order.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("en-GB"));

const saveButton = (dialog: ParentNode) =>
  dialog.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[data-test=save]")!;
const mountDialog = (props: Partial<CollectionDialog>) =>
  mountWidget<CollectionDialog>("dashboard-collection-dialog", props);
const mountList = (view: CollectionView | null = null) =>
  mountWidget<HTMLElementTagNameMap["dashboard-ways-to-order"]>("dashboard-ways-to-order", {
    view,
  });
const view: CollectionView = {
  revision: 3,
  doc: { enabled: false, zoneId: null, preparationMinutes: 20, intervalMinutes: 15, limit: 6 },
  counters: [
    { id: "bar", name: "Bar", departmentName: "Deli" },
    { id: "front", name: "Front", departmentName: "Deli" },
  ],
  periods: [],
};

it.each([15, 17])(
  "offers standard intervals and keeps a saved %i minutes selectable",
  async (intervalMinutes) => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { el, host } = await mountDialog({ save });
    el.show({ ...view, doc: { ...view.doc, intervalMinutes } }, host);
    await el.updateComplete;
    const interval = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=intervalMinutes]",
    );
    expect(interval?.value).toBe(String(intervalMinutes));
    expect(interval!.options.map((o) => o.label)).toEqual(
      intervalMinutes === 15
        ? ["5 min", "10 min", "15 min", "20 min", "30 min", "45 min", "60 min"]
        : ["5 min", "10 min", "15 min", "17 min", "20 min", "30 min", "45 min", "60 min"],
    );
    await chooseOption(interval!, "30");
    await userEvent.click(saveButton(el.shadowRoot!));
    expect(save).toHaveBeenCalledWith({ ...view.doc, intervalMinutes: 30 }, 3);
  },
);

it("enables collection at the sole counter and keeps the department address", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const { el, host } = await mountDialog({ save });
  const doc = { ...view.doc, address: "deli" };
  el.show({ ...view, counters: [view.counters[0]!], doc }, host);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  await userEvent.click(dialog.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!);
  expect(dialog.querySelector("wt-combobox[name=zoneId]")).toBeNull();
  expect(dialog.querySelector("a[href='/opening-hours']")?.textContent).toBe(
    "Collection times on the Calendar",
  );
  expect(dialog.textContent).toContain("Orders go to");
  expect(dialog.textContent).toContain("Bar");
  await userEvent.click(saveButton(dialog));
  expect(save).toHaveBeenCalledWith({ ...doc, enabled: true, zoneId: "bar" }, 3);
});

it("suggests the department address and keeps a duplicate refusal beside the editable word", async () => {
  const save = vi
    .fn()
    .mockRejectedValueOnce({ code: "settings.invalid", params: { field: "address" } })
    .mockResolvedValue(undefined);
  const { el, host } = await mountDialog({ save });
  el.show(
    { ...view, counters: [{ ...view.counters[0]!, departmentName: " Caf\u00e9 & Bar! " }] },
    host,
  );
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  expect(dialog.querySelector("wt-input")).toBeNull();
  await userEvent.click(dialog.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!);
  const word = dialog.querySelector("wt-input")!;
  expect(word?.value).toBe("cafe-bar");
  const input = word.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "bad/path");
  await userEvent.click(saveButton(dialog));
  expect(word.error).toContain("hyphens");
  expect(save).not.toHaveBeenCalled();
  await userEvent.fill(input, "DELI");
  await userEvent.click(saveButton(dialog));
  await expect.poll(() => word.error).toBe("Another department already uses this address.");
  expect(dialog.querySelector("wt-form-actions")!.error).toBe("");
  expect(word.value).toBe("DELI");
  await userEvent.fill(input, "Bar-2");
  expect(word.error).toBe("");
  await userEvent.click(saveButton(dialog));
  expect(save).toHaveBeenLastCalledWith(
    { ...view.doc, enabled: true, zoneId: "bar", address: "bar-2" },
    3,
  );
});

it("ignores a hidden address edit and allows collection with no address word", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const { el, host } = await mountDialog({ save });
  el.show({ ...view, counters: [{ ...view.counters[0]!, departmentName: "***" }] }, host);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  const options = dialog.querySelector("wt-switch")!.shadowRoot!;
  const input = () => dialog.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
  await userEvent.click(options.querySelector("label")!);
  expect(input().value).toBe("");
  await userEvent.fill(input(), "bar");
  await userEvent.click(options.querySelector("label")!);
  expect(saveButton(dialog).disabled).toBe(true);
  await userEvent.click(options.querySelector("label")!);
  await userEvent.fill(input(), "");
  await userEvent.click(saveButton(dialog));
  expect(save).toHaveBeenCalledWith({ ...view.doc, enabled: true, zoneId: "bar" }, 3);
});

it("requires a counter and whole minutes, merges untouched fields on conflict, and reopens saved values", async () => {
  const save = vi
    .fn()
    .mockRejectedValueOnce({ code: "settings.out_of_date" })
    .mockResolvedValue(undefined);
  const { el, host } = await mountDialog({
    save,
    read: async () => ({ ...view, revision: 4, doc: { ...view.doc, limit: 9 } }),
  });
  el.show(view, host);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  const submit = saveButton(dialog);
  expect(submit.disabled).toBe(true);
  await userEvent.click(dialog.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!);
  const counter = dialog.querySelector("wt-combobox")!;
  expect(counter.invalid).toBe(false);
  expect(submit.disabled).toBe(false);
  await userEvent.click(submit);
  expect(submit.disabled).toBe(true);
  await expect.poll(() => counter.invalid).toBe(true);
  expect(counter.error).toBe(EMPTY_REQUIRED);
  counter.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  const minutes = dialog.querySelector("wt-number-stepper")!;
  const input = minutes.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "");
  await expect.poll(() => minutes.error).toBe(EMPTY_REQUIRED);
  const limit = dialog.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper[name=limit]",
  )!;
  await userEvent.fill(limit.shadowRoot!.querySelector("input")!, "");
  await expect.poll(() => limit.error).toBe(EMPTY_REQUIRED);
  await userEvent.fill(limit.shadowRoot!.querySelector("input")!, "6");
  await userEvent.fill(input, "1441");
  await expect.poll(() => minutes.error).toBe(t("collection.minutes_error"));
  await expect.poll(() => minutes.invalid).toBe(true);
  expect(save).not.toHaveBeenCalled();
  await userEvent.fill(input, "25");
  await userEvent.click(submit);
  await expect
    .poll(() => dialog.querySelector("wt-form-actions")!.error)
    .toBe(t("printers.venue_stale"));
  const doc = {
    ...view.doc,
    enabled: true,
    zoneId: "bar",
    address: "deli",
    preparationMinutes: 25,
  };
  expect(save).toHaveBeenCalledWith(doc, 3);
  expect(dialog.querySelectorAll("wt-number-stepper")[1]!.value).toBe("9");
  const closed = dialogClosed(dialog);
  await userEvent.click(submit);
  await closed;
  const merged = { ...doc, limit: 9 };
  expect(save).toHaveBeenLastCalledWith(merged, 4);
  el.show({ ...view, doc: merged, revision: 5 }, host);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-number-stepper")!.value).toBe("25");
  expect(el.shadowRoot!.querySelector("wt-combobox")!.value).toBe("bar");
});

it.each(["bar", "new"])(
  "explains a refused counter when the refreshed choice is %s",
  async (id) => {
    const { el, host } = await mountDialog({
      save: vi.fn().mockRejectedValue({ code: "settings.invalid", params: { field: "zoneId" } }),
      read: async () => ({ ...view, counters: [{ ...view.counters[0]!, id }, view.counters[1]!] }),
    });
    el.show({ ...view, doc: { ...view.doc, zoneId: "bar" } }, host);
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    await userEvent.click(dialog.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!);
    await userEvent.click(saveButton(dialog));
    const counter = dialog.querySelector("wt-combobox")!;
    await expect
      .poll(() => dialog.querySelector("wt-form-actions")!.error)
      .toBe("The counter could not be saved.");
    if (id === "bar") return;
    await expect.poll(() => counter.invalid).toBe(true);
    expect(counter.options.map((o) => o.value)).toEqual(["new", "front"]);
  },
);

it("can switch collection off when its only counter has become table service", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const { el, host } = await mountDialog({ save });
  el.show({ ...view, doc: { ...view.doc, zoneId: "bar", enabled: true }, counters: [] }, host);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  await userEvent.click(dialog.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!);
  const submit = saveButton(dialog);
  expect(submit.disabled).toBe(false);
  await userEvent.click(submit);
  expect(save).toHaveBeenCalledWith(view.doc, 3);
});

it("remembers a hidden Payment column and keeps the way visible", async () => {
  await page.viewport(1280, 800);
  const key = "waitron.ways-to-order.table:columns";
  const { el } = await mountList(view);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const list = table.shadowRoot!;
  expect(list.querySelector(".columns-trigger")?.getAttribute("aria-label")).toBe(
    t("table.customise_columns"),
  );
  const choices = [...list.querySelectorAll<HTMLInputElement>("input[data-column]")];
  expect(choices.map((box) => box.dataset.column)).toEqual(["menu", "hours", "payment", "state"]);
  try {
    choices.find((box) => box.dataset.column === "payment")!.click();
    await table.updateComplete;
    expect(list.querySelector("tbody")?.textContent).not.toContain(t("collection.prepaid"));
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ payment: false });
  } finally {
    localStorage.removeItem(key);
  }
});

it("shows today's counter and published menu hours to readers and links the row only for editors", async () => {
  await page.viewport(1280, 800);
  const current = {
    ...view,
    doc: { ...view.doc, enabled: true, zoneId: "bar" },
    periods: [
      { period: "Noon", menu: "Lunch", startsAt: "12:00", endsAt: "15:00" },
      { period: "Evening", menu: "Dinner", startsAt: "19:00", endsAt: "23:00" },
    ],
  };
  const { el } = await mountList(current);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const list = table.shadowRoot!;
  expect(table.ariaLabel).toBe(t("nav.ways"));
  expect.soft(el.shadowRoot!.querySelector("h1")?.textContent).toBe(t("nav.ways"));
  expect.soft(list.textContent).toContain("6 every 15 min");
  expect.soft(list.textContent).toContain("When ordering");
  expect(list.querySelector("[part=row-link-chevron]")).toBeNull();
  for (const word of ["Bar", "Lunch", "Dinner", "12:00–15:00", "19:00–23:00", "On"])
    expect(list.textContent).toContain(word);
  expect(list.querySelector("a")).toBeNull();
  const open = vi.fn();
  el.edit = { href: "/ways-to-order?way=collection", open };
  await el.updateComplete;
  await table.updateComplete;
  expect.soft(list.querySelector("[part=row-link-chevron]")).not.toBeNull();
  const link = list.querySelector<HTMLAnchorElement>("a")!;
  expect(link.getAttribute("href")).toBe("/ways-to-order?way=collection");
  link.click();
  expect(open).toHaveBeenCalledOnce();
  setLocale("es-ES");
  el.requestUpdate();
  await page.viewport(390, 844);
  await expect.poll(() => list.textContent).toContain(t("collection.active"));
  await expect.poll(() => list.textContent).toContain("Lunch 12:00–15:00");
  expect(list.textContent).toContain("Dinner 19:00–23:00");
  await page.viewport(1280, 800);
});

it("keeps the last row under a failed refresh and clears the notice on recovery", async () => {
  const { el } = await mountList();
  let publish!: Parameters<NonNullable<typeof el.provider>["watch"]>[0];
  el.provider = {
    read: async () => view,
    save: vi.fn(),
    watch: (send) => {
      publish = send;
      return vi.fn();
    },
  };
  await el.updateComplete;
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  publish(view);
  await el.updateComplete;
  publish(null, { code: "server.internal" });
  await el.updateComplete;
  await table.updateComplete;
  expect.soft(table.shadowRoot!.querySelector("tbody")?.textContent).toContain("6 every 15 min");
  expect.soft(table.readError?.message).toContain("Ways to order could not be loaded.");
  publish(null, { code: "connection.failed" });
  await el.updateComplete;
  expect.soft(table.readError?.unreachable).toBe(true);
  publish({ ...view, revision: 4, doc: { ...view.doc, limit: 9 } });
  await el.updateComplete;
  await table.updateComplete;
  expect(table.readError).toBeUndefined();
  expect(table.shadowRoot!.querySelector("tbody")?.textContent).toContain("9 every 15 min");
});

const hours = [
  { startsAt: "13:00", endsAt: "16:00" },
  { startsAt: "20:00", endsAt: "23:30" },
];
const seated: TableCodesView = {
  address: "ready",
  zones: [
    zone("Dining room", { hours }),
    zone("Terrace", { hours }),
    zone("Garden", { mode: "off" }),
    zone("Kiosk", { paidBeforeSending: true }),
  ],
};

/** Each provider is a read that answers only when the test sends its answer. */
async function openWays(...ways: ("collection" | "tables" | "offline")[]) {
  await page.viewport(1280, 800);
  let sendCollection!: Parameters<CollectionProvider["watch"]>[0];
  let sendSettings: Parameters<TableCodesProvider["watchSettings"]>[0] = () => {};
  let sendTables: Parameters<TableCodesProvider["watch"]>[0] = () => {};
  const watchCollection = vi.fn((publish: typeof sendCollection) => {
    sendCollection = publish;
    return vi.fn();
  });
  const watchTables = vi.fn((publish: typeof sendTables) => {
    sendTables = publish;
    return vi.fn();
  });
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-ways-to-order"]>(
    "dashboard-ways-to-order",
    {
      ...(ways.includes("collection") && {
        provider: { read: async () => view, save: vi.fn(), watch: watchCollection },
      }),
      ...(ways.includes("tables") && {
        tableCodes: {
          watch: watchTables,
          save: vi.fn(),
          readCodes: vi.fn(),
          print: vi.fn(),
          readPrinters: vi.fn(),
          printOn: vi.fn(),
          replace: vi.fn(),
          watchSettings: (publish: typeof sendSettings) => {
            sendSettings = publish;
            if (ways.includes("offline")) publish(null, { code: "connection.failed" });
            else publish(settings());
            return () => {};
          },
          readSettings: vi.fn(),
          saveLimits: vi.fn(),
          savePayment: vi.fn(),
        },
      }),
    },
  );
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  const drawn = async () => {
    await el.updateComplete;
    await table.updateComplete;
  };
  const text = (at?: Element | null) => at?.textContent?.replace(/\s+/g, " ").trim();
  return {
    el,
    table,
    watchCollection,
    watchTables,
    drawn,
    collection: async (...args: Parameters<typeof sendCollection>) => {
      sendCollection(...args);
      await drawn();
    },
    payment: async (card: boolean | null) => {
      if (card === null) sendSettings(null, { code: "connection.failed" });
      else sendSettings(settings({ card, phonePayment: true }));
      await drawn();
    },
    tables: async (...args: Parameters<typeof sendTables>) => {
      sendTables(...args);
      await drawn();
    },
    rows: () => [...table.shadowRoot!.querySelectorAll("tbody tr")],
    cells: (row = 0) =>
      [...(table.shadowRoot!.querySelectorAll("tbody tr")[row]?.querySelectorAll("td") ?? [])].map(
        text,
      ),
    tone: () => table.shadowRoot!.querySelector("dashboard-status-dot")?.getAttribute("tone"),
    /** The panel under the heading, not the table's own. */
    panel: () => text(el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")),
    tablePanel: () =>
      text(table.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")),
    retry: () =>
      (el.shadowRoot!.querySelector("[data-first-read-retry]") ??
        table.shadowRoot!.querySelector("[data-first-read-retry]"))!,
  };
}

it("lists table codes above collection", async () => {
  const ways = await openWays("collection", "tables");
  await ways.collection(view);
  await ways.tables(seated);
  expect(ways.rows()).toHaveLength(2);
  expect(ways.cells(0).slice(0, 5)).toEqual([
    "Table QR codes Dining room, Terrace",
    "The table's menu",
    "13:00–16:0020:00–23:30",
    "At the end",
    "On",
  ]);
  expect(ways.cells(1)[0]).toContain("Collection");
  await page.viewport(390, 844);
  await expect
    .poll(() => ways.rows()[0]?.textContent?.replace(/\s+/g, " "))
    .toContain("Dining room, Terrace · The table's menu · 13:00–16:00, 20:00–23:30 · At the end");
});

it.each<["collection" | "tables", boolean]>([
  ["collection", false],
  ["tables", false],
  ["collection", true],
  ["tables", true],
])("waits for both reads when %s answers first (failed: %s)", async (first, failed) => {
  const ways = await openWays("collection", "tables");
  const answer = {
    collection: () => ways.collection(view),
    tables: () => ways.tables(seated),
  };
  const second = first === "tables" ? "collection" : "tables";
  await (failed ? ways[first](null, { code: "server.internal" }) : answer[first]());
  expect(ways.table.loading).toBe(true);
  expect(ways.rows()).toHaveLength(0);
  await answer[second]();
  expect(ways.table.loading).toBe(false);
  expect(ways.rows()).toHaveLength(failed ? 1 : 2);
});

it("still lists ordinary zones if the first payment read fails", async () => {
  const ways = await openWays("tables", "offline");
  await ways.tables(seated);
  expect(ways.cells()[0]).toBe("Table QR codes Dining room, Terrace");
  expect(ways.tablePanel()).toContain("Can't reach");
});

it("lists both payment times in order on wide and phone rows", async () => {
  const ways = await openWays("tables");
  const zones = [zone("Bar", { paidBeforeSending: true }), zone("Patio")];
  await ways.tables({ address: "ready", zones });
  await ways.payment(true);
  expect(ways.cells()[3]).toBe("At the endWhen ordering");
  await page.viewport(390, 844);
  await expect.poll(() => ways.rows()[0]?.textContent).toContain("At the end, When ordering");
});

it("lists a pay-first zone only while phone payment works", async () => {
  const ways = await openWays("tables");
  await ways.tables({ address: "ready", zones: [zone("Bar", { paidBeforeSending: true })] });
  await ways.payment(true);
  expect(ways.cells().slice(0, 5)).toEqual([
    "Table QR codes Bar",
    "The table's menu",
    "—",
    "When ordering",
    "On",
  ]);
  await ways.payment(null);
  expect(ways.cells()[4]).toBe("On");
  expect(ways.tablePanel()).toContain("Can't reach");
  await ways.payment(false);
  expect(ways.cells()[0]).toBe("Table QR codes");
  expect(ways.cells()[4]).toBe("Off");
});

it.each<[string, TableCodesView, string[], string]>([
  [
    "zones with different hours",
    { address: "ready", zones: [zone("Bar", { hours }), zone("Patio")] },
    ["Table QR codes Bar, Patio", "The table's menu", "Opening hours", "At the end", "On"],
    "success",
  ],
  [
    "every zone off",
    { address: "disconnected", zones: seated.zones.slice(2) },
    ["Table QR codes", "The table's menu", "—", "At the end", "Off"],
    "muted",
  ],
  [
    "no online address",
    { address: "disconnected", zones: [zone("Bar")] },
    ["Table QR codes Bar", "The table's menu", "—", "At the end", "Needs Cloud"],
    "hollow",
  ],
])("describes %s", async (_, tables, cells, tone) => {
  const ways = await openWays("tables");
  await ways.tables(tables);
  expect(ways.cells().slice(0, 5)).toEqual(cells);
  expect(ways.tone()).toBe(tone);
});

it.each(["collection", "tables"] as const)(
  "keeps the row that loaded and names the read that failed: %s",
  async (failed) => {
    const ways = await openWays("collection", "tables");
    if (failed === "tables") await ways.collection(view);
    else await ways.tables(seated);
    await ways[failed](null, { code: "server.internal" });
    expect(ways.rows()).toHaveLength(1);
    expect(ways.cells()[0]).toContain(failed === "tables" ? "Collection" : "Table QR codes");
    expect(ways.panel()).toContain(
      failed === "tables"
        ? "Table QR codes could not be loaded."
        : "Collection could not be loaded.",
    );
    expect(ways.table.readError).toBeUndefined();
    await userEvent.click(ways.retry());
    expect(ways.watchTables).toHaveBeenCalledTimes(failed === "tables" ? 2 : 1);
    expect(ways.watchCollection).toHaveBeenCalledTimes(failed === "tables" ? 1 : 2);
    if (failed === "tables") await ways.tables(seated);
    else await ways.collection(view);
    expect(ways.rows()).toHaveLength(2);
    expect(ways.panel()).toBeUndefined();
  },
);

it("shows one panel when both fail, and Try again repeats both", async () => {
  const ways = await openWays("collection", "tables");
  await ways.collection(null, { code: "server.internal" });
  await ways.tables(null, { code: "server.internal" });
  expect(ways.panel()).toBeUndefined();
  expect(ways.tablePanel()).toContain("Ways to order could not be loaded.");
  await ways.tables(null, { code: "connection.failed" });
  expect(ways.tablePanel()).toContain("Can't reach the box.");
  await userEvent.click(ways.retry());
  expect(ways.watchCollection).toHaveBeenCalledTimes(2);
  expect(ways.watchTables).toHaveBeenCalledTimes(2);
  await ways.collection(view);
  await ways.tables(seated);
  expect(ways.rows()).toHaveLength(2);
  expect(ways.tablePanel()).toBeUndefined();
});

it("explains wrong minutes on leaving the field but waits for Save on a blank", async () => {
  const { el, host } = await mountDialog({});
  el.show(view, host);
  await el.updateComplete;
  const minutes = el.shadowRoot!.querySelector("wt-number-stepper")!;
  const input = minutes.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "1441");
  expect(minutes.error).toBe("");
  input.blur();
  await el.updateComplete;
  expect(minutes.error).toBe(t("collection.minutes_error"));
  await userEvent.fill(input, "");
  input.blur();
  await el.updateComplete;
  expect(minutes.error).toBe("");
  expect(saveButton(el.shadowRoot!.querySelector("wt-dialog")!).disabled).toBe(false);
});

it("shows placeholders during a slow first collection read", async () => {
  let publish!: Parameters<CollectionProvider["watch"]>[0];
  const { el } = await mountDialog({
    provider: {
      read: async () => view,
      watch(update) {
        publish = update;
        return () => {};
      },
      save: vi.fn(),
    },
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("wt-placeholder"), { timeout: 1500 }).not.toBeNull();
  publish(view);
  await expect.poll(() => root.querySelector("wt-switch")).not.toBeNull();
  expect(root.querySelector("wt-placeholder")).toBeNull();
});

it("edits collection inline and accepts another change after saving", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const provider: CollectionProvider = {
    read: async () => view,
    watch(publish) {
      publish({ ...view, counters: [view.counters[0]!] });
      return () => {};
    },
    save,
  };
  const { el } = await mountDialog({ provider });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("wt-switch")).not.toBeNull();
  expect(root.querySelector("wt-dialog")).toBeNull();
  const counter = root.querySelector("strong")!;
  expect(
    parseFloat(getComputedStyle(counter.previousElementSibling ?? counter.parentElement!).fontSize),
  ).toBeLessThan(parseFloat(getComputedStyle(counter).fontSize));
  const options = root.querySelector("wt-switch")!.shadowRoot!;
  await userEvent.click(options.querySelector("label")!);
  await userEvent.click(saveButton(root));
  await expect.poll(() => save.mock.calls.length).toBe(1);
  expect(save).toHaveBeenCalledWith(
    { ...view.doc, enabled: true, zoneId: "bar", address: "deli" },
    3,
  );
  await userEvent.click(options.querySelector("label")!);
  expect(saveButton(root).disabled).toBe(false);
  await userEvent.click(root.querySelector('[slot="cancel"]')!);
  await expect.poll(() => root.querySelector("wt-input")?.value).toBe("deli");
});

it("waits for the new counter's hours after saving a switch", async () => {
  let publish!: Parameters<CollectionProvider["watch"]>[0];
  const current = {
    ...view,
    doc: { ...view.doc, enabled: true, zoneId: "bar" },
    periods: [{ period: "Lunch", menu: "Main menu", startsAt: "12:00", endsAt: "15:00" }],
  };
  const { el } = await mountDialog({
    provider: {
      read: async () => current,
      watch(update) {
        publish = update;
        publish(current);
        return () => {};
      },
      save: async () => {},
    },
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.textContent).toContain("12:00–15:00");
  await chooseOption(root.querySelector("wt-combobox")!, "front");
  await userEvent.click(saveButton(root));
  await expect.poll(() => saveButton(root).disabled).toBe(true);
  expect(root.textContent).toContain("Collection times on the Calendar");
  publish({ ...current, revision: 4, doc: { ...current.doc, zoneId: "front" }, periods: [] });
  await expect.poll(() => root.textContent).toContain("No times today");
});

it("says there are no times today for a saved counter without hours", async () => {
  const { el, host } = await mountDialog({});
  el.show({ ...view, doc: { ...view.doc, enabled: true, zoneId: "bar" } }, host);
  await el.updateComplete;
  expect(el.shadowRoot!.textContent?.replace(/\s+/g, " ")).toContain(
    "Paid when ordering. No times today, as set on the Calendar.",
  );
});

it("shows today's collection times and preserves the pending address through a retry", async () => {
  let publish!: Parameters<CollectionProvider["watch"]>[0];
  const current = {
    ...view,
    doc: { ...view.doc, enabled: true, zoneId: "bar", address: "deli" },
    periods: [{ period: "Lunch", menu: "Main menu", startsAt: "12:00", endsAt: "15:00" }],
  };
  const { el } = await mountDialog({
    provider: {
      watch(update) {
        publish = update;
        publish(current);
        return () => {};
      },
      read: async () => current,
      save: vi.fn(),
    },
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("wt-input")).not.toBeNull();
  expect.soft(root.querySelector("a[href='/opening-hours']")?.textContent).toBe("Calendar");
  expect.soft(root.textContent).toContain("Paid when ordering.");
  expect.soft(root.textContent).toContain("Link and QR code");
  expect(root.textContent?.replace(/\s+/g, " ")).toContain(
    "Today: Lunch 12:00–15:00, as set on the Calendar.",
  );
  const input = () => root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input(), "terrace");
  publish(null, new Error("offline"));
  await el.updateComplete;
  await userEvent.click(root.querySelector("[data-first-read-retry]")!);
  await expect.poll(() => root.querySelector("[data-first-read-retry]")).toBeNull();
  expect(input().value).toBe("terrace");
  await userEvent.click(root.querySelector('[slot="cancel"]')!);
  await expect.poll(() => input().value).toBe("deli");
});

it.each(["rename", "disable", "clear"])(
  "lets staff stop a collection link change before saving (%s)",
  async (change) => {
    const save = vi.fn().mockResolvedValue(undefined);
    const doc = { ...view.doc, enabled: true, zoneId: "bar", address: "deli" };
    const current = { ...view, doc };
    const { el } = await mountDialog({
      provider: {
        watch(update) {
          update(current);
          return () => {};
        },
        read: async () => current,
        save,
      },
    });
    const root = el.shadowRoot!;
    await expect.poll(() => root.querySelector("wt-input")).not.toBeNull();
    if (change !== "disable")
      await userEvent.fill(
        root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
        change === "clear" ? "" : "terrace",
      );
    else
      await userEvent.click(root.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!);
    await userEvent.click(saveButton(root));
    expect(save).not.toHaveBeenCalled();
    const confirm = page.getByRole("dialog", {
      name: change !== "disable" ? "Change the collection link?" : "Turn off online collection?",
    });
    await expect.element(confirm).toBeVisible();
    await page
      .getByRole("button", { name: change === "disable" ? "Cancel" : "Stop", exact: true })
      .last()
      .click({ timeout: 2000 });
    await expect.element(confirm).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    await userEvent.click(saveButton(root));
    await expect.element(confirm).toBeVisible();
    await page
      .getByRole("button", { name: change === "disable" ? "Turn off" : "Save", exact: true })
      .last()
      .click();
    if (change === "clear") {
      expect(save).toHaveBeenCalledExactlyOnceWith(
        { ...view.doc, enabled: true, zoneId: "bar" },
        3,
      );
      await expect.poll(() => root.querySelector("wt-input")?.value).toBe("");
      return;
    }
    expect(save).toHaveBeenCalledExactlyOnceWith(
      { ...doc, ...(change === "rename" ? { address: "terrace" } : { enabled: false }) },
      3,
    );
  },
);

it("shares only the saved collection link in the venue language without Embed", async () => {
  const current = { ...view, doc: { ...view.doc, enabled: true, zoneId: "bar", address: "deli" } };
  const request = vi
    .fn()
    .mockImplementation(async (url: string) =>
      url === "/api/content-languages"
        ? { defaultLanguage: "es", languages: ["es"] }
        : { status: "ready", origin: "https://cafe.example" },
    );
  const { el } = await mountDialog({
    request,
    provider: {
      watch(update) {
        update(current);
        return () => {};
      },
      read: async () => current,
      save: vi.fn(),
    },
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("a[href='/opening-hours']")?.textContent).toBe("Calendar");
  const link = "https://cafe.example/pedir/deli";
  await expect
    .poll(() => root.querySelector<HTMLAnchorElement>("a:not([href='/opening-hours'])")?.href)
    .toBe(link);
  await expect.poll(() => root.querySelector("img")?.alt).toContain(link);
  expect.soft(root.querySelector("h2")?.textContent).toBe("Link and QR code");
  expect.soft(root.querySelector("wt-input")?.placeholder).toBe("e.g. terrace");
  expect.soft(getComputedStyle(root.querySelector(".online-address p")!).marginBlock).toBe("0px");
  el.style.display = "block";
  el.style.width = "576px";
  const [prep, interval, limit] = Array.from(root.querySelectorAll(".pair > *"), (field) =>
    field.getBoundingClientRect(),
  );
  expect.soft(interval!.top).toBe(prep!.top);
  expect.soft(limit!.top).toBeGreaterThan(prep!.top);
  expect
    .soft(root.querySelector(".online-share-actions")!.getBoundingClientRect().width)
    .toBeLessThanOrEqual(200);
  expect(root.querySelector(".online-address p")?.textContent).toBe("cafe.example/pedir/");
  expect(root.querySelector("wt-disclosure")).toBeNull();
  expect(root.textContent).toContain(t("customer_menu.copy_link"));
  await userEvent.fill(
    root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
    "terrace",
  );
  expect(root.querySelector<HTMLAnchorElement>("a:not([href='/opening-hours'])")?.href).toBe(link);
  expect(root.textContent).toContain(t("customer_menu.share_on_save"));
  expect(request).toHaveBeenCalledWith(
    "/management-api/cloud/customer-menu?purpose=collection",
    "GET",
    undefined,
    { passive: true },
  );
  expect(request).toHaveBeenCalledWith("/api/content-languages", "GET", undefined, {
    passive: true,
  });
});

it.each([
  ["disconnected", "Not connected to Waitron Cloud"],
  ["remote_off", "Remote access is off."],
  ["waiting", "The public address is not ready."],
  ["plan_required", "Online collection needs a Cloud plan with remote access."],
])("explains why the collection link is unavailable for %s", async (reason, message) => {
  const { el, host } = await mountDialog({
    request: vi.fn().mockResolvedValue({ status: reason }),
  });
  el.show({ ...view, doc: { ...view.doc, enabled: true, zoneId: "bar", address: "deli" } }, host);
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector(".online-availability p")?.textContent).toBeTruthy();
  expect(root.textContent).toContain(message);
  expect(root.querySelector("a:not([href='/opening-hours']), img")).toBeNull();
});

it("explains an unavailable page and saves without a live-link warning", async () => {
  const current = { ...view, doc: { ...view.doc, enabled: true, zoneId: "bar", address: "deli" } };
  const save = vi.fn().mockResolvedValue(undefined);
  const { el } = await mountDialog({
    request: vi.fn().mockResolvedValue({ status: "unavailable" }),
    provider: {
      watch(update) {
        update(current);
        return () => {};
      },
      read: async () => current,
      save,
    },
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.textContent).toContain(t("customer_menu.not_public"));
  expect(root.querySelector<HTMLAnchorElement>("a:not([href='/opening-hours'])")).toBeNull();
  await userEvent.click(root.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!);
  await userEvent.click(saveButton(root));
  expect(save).toHaveBeenCalledWith({ ...current.doc, enabled: false }, 3);
});

it("retries the public address without losing the edited word", async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockImplementation(async (url: string) =>
      url === "/api/content-languages"
        ? { defaultLanguage: "en" }
        : { status: "ready", origin: "https://cafe.example" },
    );
  const { el, host } = await mountDialog({ request });
  el.show({ ...view, doc: { ...view.doc, enabled: true, zoneId: "bar", address: "deli" } }, host);
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-first-read-retry]")).not.toBeNull();
  await userEvent.fill(
    root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
    "terrace",
  );
  await userEvent.click(root.querySelector("[data-first-read-retry]")!);
  await expect
    .poll(() => root.querySelector<HTMLAnchorElement>("a:not([href='/opening-hours'])")?.href)
    .toBe("https://cafe.example/order/deli");
  expect(root.querySelector("wt-input")!.value).toBe("terrace");
});
