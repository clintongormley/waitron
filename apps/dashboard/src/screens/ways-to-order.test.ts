import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { CollectionView } from "@waitron/dashboard-kit";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { type CollectionDialog } from "./ways-to-order-dialog.js";
import "./ways-to-order.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("en-GB"));

const saveButton = (dialog: Element) =>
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
  counters: [{ id: "bar", name: "Bar", departmentName: "Deli" }],
  periods: [],
};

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
  await userEvent.click(
    dialog.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button")!,
  );
  const counter = dialog.querySelector("wt-combobox")!;
  expect(counter.invalid).toBe(false);
  expect(submit.disabled).toBe(false);
  await userEvent.click(submit);
  expect(submit.disabled).toBe(true);
  await expect.poll(() => counter.invalid).toBe(true);
  counter.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
  const minutes = dialog.querySelector("wt-number-stepper")!;
  const input = minutes.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "1441");
  await expect.poll(() => minutes.invalid).toBe(true);
  expect(save).not.toHaveBeenCalled();
  await userEvent.fill(input, "25");
  await userEvent.click(submit);
  await expect
    .poll(() => dialog.querySelector("wt-form-actions")!.error)
    .toBe(t("printers.venue_stale"));
  const doc = { ...view.doc, enabled: true, zoneId: "bar", preparationMinutes: 25 };
  expect(save).toHaveBeenCalledWith(doc, 3);
  expect(dialog.querySelectorAll("wt-number-stepper")[2]!.value).toBe("9");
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
      read: async () => ({ ...view, counters: [{ ...view.counters[0]!, id }] }),
    });
    el.show({ ...view, doc: { ...view.doc, zoneId: "bar" } }, host);
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    await userEvent.click(
      dialog.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button")!,
    );
    await userEvent.click(saveButton(dialog));
    const counter = dialog.querySelector("wt-combobox")!;
    await expect
      .poll(() => dialog.querySelector("wt-form-actions")!.error)
      .toBe("The counter could not be saved.");
    if (id === "bar") return;
    await expect.poll(() => counter.invalid).toBe(true);
    expect(counter.options.map((o) => o.value)).toEqual(["new"]);
  },
);

it("can switch collection off when its only counter has become table service", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const { el, host } = await mountDialog({ save });
  el.show({ ...view, doc: { ...view.doc, zoneId: "bar", enabled: true }, counters: [] }, host);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  await userEvent.click(
    dialog.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button[value=off]")!,
  );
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
      { menu: "Lunch", startsAt: "12:00", endsAt: "15:00" },
      { menu: "Dinner", startsAt: "19:00", endsAt: "23:00" },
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
  expect.soft(table.rows).toEqual([view]);
  expect.soft(table.readError?.message).toContain("Ways to order could not be loaded.");
  publish(null, { code: "connection.failed" });
  await el.updateComplete;
  expect.soft(table.readError?.unreachable).toBe(true);
  publish({ ...view, revision: 4 });
  await el.updateComplete;
  expect(table.readError).toBeUndefined();
  expect(table.rows).toMatchObject([{ revision: 4 }]);
});

it("shares only the saved collection address and drops it when Cloud is unavailable or collection stops", async () => {
  const liveData = new LiveData();
  await page.viewport(390, 844);
  const origin = "https://bar.example.test";
  const url = origin + "/";
  const cloud = vi
    .fn()
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockResolvedValue({ status: "ready", origin });
  const { el, host } = await mountDialog({
    venueName: "Bar",
    sharingApi: { liveData, getCustomerMenuCloudStatus: cloud } as unknown as DashboardApi,
  });
  el.show(view, host);
  const root = el.shadowRoot!;
  await el.updateComplete;
  await userEvent.click(
    root.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button")!,
  );
  expect(cloud).not.toHaveBeenCalled();
  el.savedOn = true;
  await expect.poll(() => cloud.mock.calls.length).toBe(1);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  const link = () => root.querySelector("a");
  await expect.poll(() => link()?.href).toBe(url);
  expect.soft(root.querySelector("wt-dialog")?.shadowRoot?.activeElement?.localName).toBe("h2");
  const limit = root.querySelector('wt-number-stepper[name="limit"]')!;
  expect(root.querySelector(".share")!.getBoundingClientRect().top).toBeGreaterThan(
    limit.getBoundingClientRect().bottom + 8,
  );
  expect(link()?.textContent?.trim()).toBe("bar.example.test");
  expect(root.querySelector("wt-disclosure")).toBeNull();
  const original = root.querySelector("wt-dialog");
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error());
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    await page.getByRole("button", { name: "Copy link" }).click();
    expect(copy).toHaveBeenCalledWith(url);
    await expect.element(page.getByText(t("customer_menu.copy_failed"))).toBeVisible();
    const warning = root.querySelector(".form-message [data-danger-icon]")!;
    expect(warning.getBoundingClientRect().height).toBeLessThanOrEqual(
      warning.nextElementSibling!.getBoundingClientRect().height,
    );
    const buttons = root.querySelectorAll(".share wt-button");
    const rect = () => buttons[0]!.getBoundingClientRect();
    expect.soft(rect().top).toBe(buttons[1]!.getBoundingClientRect().top);
    const width = rect().width;
    copy.mockResolvedValueOnce();
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect.element(page.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
    expect.soft(rect().width).toBe(width);
    await page.getByRole("button", { name: "QR code…", exact: true }).click();
    expect.soft(root.querySelector("wt-modal")?.heading).toBe("QR code: Bar");
    expect(root.querySelector("wt-dialog")).toBe(original);
    const png = await qrPngDataUrl(url, 512);
    await expect.poll(() => root.querySelector("wt-modal img")?.getAttribute("src")).toBe(png);
    await page.getByRole("button", { name: "Download QR code" }).click();
    expect(download.mock.contexts[0]).toMatchObject({ download: "Bar-qr.png", href: png });
    cloud.mockResolvedValueOnce({ status: "unavailable" });
    liveData.refresh();
    await expect.poll(() => root.querySelector("wt-modal")).toBeNull();
    expect.soft(root.textContent).toContain("Customers cannot order online yet.");
    expect(link()).toBeNull();
    expect(root.querySelector("wt-modal")).toBeNull();
    liveData.refresh();
    await expect.poll(() => link()?.href).toBe(url);
    el.savedOn = false;
    await el.updateComplete;
    expect(link()).toBeNull();
  } finally {
    copy.mockRestore();
    download.mockRestore();
  }
});

it("reserves the sharing row while checking Cloud and explains the plan needed for ordering", async () => {
  const liveData = new LiveData();
  const read = deferred<unknown>();
  const cloud = vi
    .fn()
    .mockReturnValueOnce(read.promise)
    .mockResolvedValue({ status: "plan_required" });
  const { el, host } = await mountDialog({
    savedOn: true,
    canOpenCloud: true,
    sharingApi: { liveData, getCustomerMenuCloudStatus: cloud } as unknown as DashboardApi,
  });
  el.show(view, host);
  const root = el.shadowRoot!;
  await el.updateComplete;
  expect(root.querySelector("wt-placeholder")).toBeNull();
  await expect.poll(() => root.querySelector("wt-placeholder")).not.toBeNull();
  expect(root.querySelector("wt-placeholder")!.getBoundingClientRect().height).toBe(44);
  read.reject({ code: "server.internal" });
  await expect
    .element(page.getByText("Could not check whether customers can order online."))
    .toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => root.querySelector("a")?.pathname).toBe("/cloud");
  expect(root.querySelector(".online-availability")?.textContent).toContain(
    "Online orders need a Cloud plan with remote access",
  );
  for (const [status, message] of [
    ["disconnected", "This box is not connected to Cloud"],
    ["remote_off", "Remote access is off"],
  ]) {
    cloud.mockResolvedValueOnce({ status });
    liveData.refresh();
    await expect
      .poll(() => root.querySelector(".online-availability p")?.textContent?.trim())
      .toBe(message + " (" + t("nav.cloud") + ").");
  }
});
