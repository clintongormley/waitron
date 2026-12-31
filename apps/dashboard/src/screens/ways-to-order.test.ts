import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { CollectionProvider, CollectionView } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import { type CollectionDialog } from "./ways-to-order-dialog.js";
import "./ways-to-order-dialog.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("en-GB"));

const saveButton = (dialog: ParentNode) =>
  dialog.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[data-test=save]")!;
const mountDialog = (props: Partial<CollectionDialog>) =>
  mountWidget<CollectionDialog>("dashboard-collection-dialog", props);
async function mountEditor({
  save = vi.fn(),
  read = async () => view,
  request,
}: Partial<CollectionProvider> & Pick<Partial<CollectionDialog>, "request">) {
  let publish!: Parameters<CollectionProvider["watch"]>[0];
  const { el } = await mountDialog({
    request,
    provider: {
      save,
      read,
      watch(update) {
        publish = update;
        return () => {};
      },
    },
  });
  return { el, publish };
}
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
    const { el, publish } = await mountEditor({ save });
    publish({ ...view, doc: { ...view.doc, intervalMinutes } });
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
  const { el, publish } = await mountEditor({ save });
  const doc = { ...view.doc, address: "deli" };
  publish({ ...view, counters: [view.counters[0]!], doc });
  await el.updateComplete;
  const dialog = el.shadowRoot!;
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
  const { el, publish } = await mountEditor({ save });
  publish({ ...view, counters: [{ ...view.counters[0]!, departmentName: " Caf\u00e9 & Bar! " }] });
  await el.updateComplete;
  const dialog = el.shadowRoot!;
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
  const { el, publish } = await mountEditor({ save });
  publish({ ...view, counters: [{ ...view.counters[0]!, departmentName: "***" }] });
  await el.updateComplete;
  const dialog = el.shadowRoot!;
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

it("requires a counter and whole minutes, merges untouched fields on conflict, and shows the refreshed saved values", async () => {
  const save = vi
    .fn()
    .mockRejectedValueOnce({ code: "settings.out_of_date" })
    .mockResolvedValue(undefined);
  const { el, publish } = await mountEditor({
    save,
    read: async () => ({ ...view, revision: 4, doc: { ...view.doc, limit: 9 } }),
  });
  publish(view);
  await el.updateComplete;
  const dialog = el.shadowRoot!;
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
  await userEvent.click(submit);
  await expect.poll(() => submit.disabled).toBe(true);
  const merged = { ...doc, limit: 9 };
  expect(save).toHaveBeenLastCalledWith(merged, 4);
  publish({ ...view, doc: { ...merged, preparationMinutes: 35, zoneId: "front" }, revision: 5 });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-number-stepper")!.value).toBe("35");
  expect(el.shadowRoot!.querySelector("wt-combobox")!.value).toBe("front");
});

it.each(["bar", "new"])(
  "explains a refused counter when the refreshed choice is %s",
  async (id) => {
    const { el, publish } = await mountEditor({
      save: vi.fn().mockRejectedValue({ code: "settings.invalid", params: { field: "zoneId" } }),
      read: async () => ({ ...view, counters: [{ ...view.counters[0]!, id }, view.counters[1]!] }),
    });
    publish({ ...view, doc: { ...view.doc, zoneId: "bar" } });
    await el.updateComplete;
    const dialog = el.shadowRoot!;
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
  const { el, publish } = await mountEditor({ save });
  publish({ ...view, doc: { ...view.doc, zoneId: "bar", enabled: true }, counters: [] });
  await el.updateComplete;
  const dialog = el.shadowRoot!;
  await userEvent.click(dialog.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!);
  const submit = saveButton(dialog);
  expect(submit.disabled).toBe(false);
  await userEvent.click(submit);
  expect(save).toHaveBeenCalledWith(view.doc, 3);
});

it("explains wrong minutes on leaving the field but waits for Save on a blank", async () => {
  const { el, publish } = await mountEditor({});
  publish(view);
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
  expect(saveButton(el.shadowRoot!).disabled).toBe(false);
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
  const { el, publish } = await mountEditor({});
  publish({ ...view, doc: { ...view.doc, enabled: true, zoneId: "bar" } });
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
  const { el, publish } = await mountEditor({
    request: vi.fn().mockResolvedValue({ status: reason }),
  });
  publish({ ...view, doc: { ...view.doc, enabled: true, zoneId: "bar", address: "deli" } });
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
  const { el, publish } = await mountEditor({ request });
  publish({ ...view, doc: { ...view.doc, enabled: true, zoneId: "bar", address: "deli" } });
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

it.each([
  ["the save itself", "server.unavailable", 0],
  ["the read after a newer change", "settings.out_of_date", 1],
])("keeps the edit and says why when %s fails", async (_, code, reads) => {
  const save = vi.fn().mockRejectedValue({ code });
  const read = vi.fn().mockRejectedValue({ code: "server.unavailable" });
  const { el, publish } = await mountEditor({ save, read });
  publish({ ...view, counters: [view.counters[0]!] });
  await el.updateComplete;
  const dialog = el.shadowRoot!;
  const enabled = dialog.querySelector("wt-switch")!;
  const actions = dialog.querySelector("wt-form-actions")!;
  await userEvent.click(enabled.shadowRoot!.querySelector("label")!);
  await userEvent.click(saveButton(dialog));
  await expect.poll(() => actions.error).toBe(codeMessage("server.unavailable"));
  expect(read).toHaveBeenCalledTimes(reads);
  expect(enabled.checked).toBe(true);
  expect(saveButton(dialog).disabled).toBe(false);
});
