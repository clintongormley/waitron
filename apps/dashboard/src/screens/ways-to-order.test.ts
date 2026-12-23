import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { CollectionView } from "@waitron/dashboard-kit";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import { t } from "../i18n/t.js";
import "./ways-to-order-dialog.js";

afterEach(cleanupWidgets);

const view: CollectionView = {
  revision: 3,
  doc: { enabled: false, zoneId: null, preparationMinutes: 20, intervalMinutes: 15, limit: 6 },
  counters: [{ id: "bar", name: "Bar", departmentName: "Deli" }],
  periods: [],
};

it("requires a counter and whole minutes, keeps the opened revision on conflict, and reopens saved values", async () => {
  const save = vi
    .fn()
    .mockRejectedValueOnce({ code: "settings.out_of_date" })
    .mockResolvedValue(undefined);
  const { el, host } = await mountWidget<HTMLElementTagNameMap["dashboard-collection-dialog"]>(
    "dashboard-collection-dialog",
    { save },
  );
  el.show(view, host);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  const submit = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-button[data-test=save]",
  )!;
  expect(submit.disabled).toBe(true);
  await userEvent.click(
    dialog.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button")!,
  );
  expect(submit.disabled).toBe(true);
  const counter = dialog.querySelector("wt-combobox")!;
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
  const closed = dialogClosed(dialog);
  await userEvent.click(submit);
  await closed;
  el.show({ ...view, doc, revision: 4 }, host);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-number-stepper")!.value).toBe("25");
  expect(el.shadowRoot!.querySelector("wt-combobox")!.value).toBe("bar");
});

it("can switch collection off when its only counter has become table service", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const { el, host } = await mountWidget<HTMLElementTagNameMap["dashboard-collection-dialog"]>(
    "dashboard-collection-dialog",
    { save },
  );
  el.show({ ...view, doc: { ...view.doc, zoneId: "bar", enabled: true }, counters: [] }, host);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  await userEvent.click(
    dialog.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button[value=off]")!,
  );
  const submit = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-button[data-test=save]",
  )!;
  expect(submit.disabled).toBe(false);
  await userEvent.click(submit);
  expect(save).toHaveBeenCalledWith(view.doc, 3);
});
