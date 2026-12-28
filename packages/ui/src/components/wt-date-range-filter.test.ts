import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption, cleanup, mount } from "../test-helpers.js";
import { formatDateRange } from "@waitron/shared";
import "./wt-date-range-filter.js";

afterEach(cleanup);

test("sliding filters fade the hidden end and bring the date into view on focus", async () => {
  const el = (await mount(
    `<wt-date-range-filter sliding bottom-sheet heading="Dates" chosen="any">
      <span slot="before" style="width: 200px">Full invoices</span>
    </wt-date-range-filter>`,
  )) as HTMLElementTagNameMap["wt-date-range-filter"];
  el.style.width = "180px";
  el.choices = [{ key: "any", label: "Any date" }];
  await el.updateComplete;
  const strip = el.shadowRoot!.querySelector<HTMLElement>(".edge-fade")!;
  await expect.poll(() => strip.dataset.overflow).toBe("end");
  const chip = el.shadowRoot!.querySelector("wt-row-actions")!;
  await chip.updateComplete;
  chip.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!.focus({ preventScroll: true });
  await expect.poll(() => strip.dataset.overflow).toBe("start");
  expect(chip.getBoundingClientRect().right).toBeLessThanOrEqual(
    strip.getBoundingClientRect().right,
  );
  el.style.width = "600px";
  await expect.poll(() => getComputedStyle(strip).maskImage).toBe("none");
});

test.each([false, true])(
  "a preset select and a native date edit each reach the caller once (sheet=%s)",
  async (sheet) => {
    const el = (await mount(
      `<wt-date-range-filter heading="Issued" chosen="this-month" ${sheet ? "bottom-sheet" : ""}></wt-date-range-filter>`,
    )) as HTMLElementTagNameMap["wt-date-range-filter"];
    el.choices = [
      { key: "this-month", label: "This month" },
      { key: "custom", label: "From / To" },
    ];
    el.from = { name: "from", label: "From", value: "2027-12-29", required: true };
    el.to = { name: "to", label: "To", value: "2028-01-03", required: true };
    el.style.inlineSize = "600px";
    el.style.setProperty("--wt-date-field-max-width", "180px");
    const picked = vi.fn((event: Event) => {
      el.chosen = (event as CustomEvent<{ key: string }>).detail.key;
    });
    const edited = vi.fn();
    const rawChange = vi.fn();
    el.parentElement!.addEventListener("wt-date-preset", picked);
    el.parentElement!.addEventListener("wt-date-edit", edited);
    el.parentElement!.addEventListener("wt-change", rawChange);
    await el.updateComplete;

    const trigger = page.getByRole("button", { name: "Issued: This month" });
    await expect.element(trigger).toBeVisible();
    const visibleLabel = el.shadowRoot!.querySelector('span[slot="trigger"]')!;
    expect.soft(visibleLabel.textContent?.trim()).toBe("This month");
    await userEvent.click(trigger);
    if (sheet) await expect.element(page.getByRole("dialog", { name: "Issued" })).toBeVisible();
    await expect
      .element(page.getByRole("menuitemradio", { name: "This month", checked: true }))
      .toBeVisible();
    await userEvent.click(page.getByRole("menuitemradio", { name: "From / To" }));
    expect(picked).toHaveBeenCalledTimes(1);
    await expect
      .element(page.getByRole("button", { name: "Issued: 29 Dec 2027 – 3 Jan 2028" }))
      .toBeVisible();
    const from = el.shadowRoot!.querySelector('wt-input[name="from"]')!;
    const to = el.shadowRoot!.querySelector('wt-input[name="to"]')!;
    expect(from.getBoundingClientRect().top).toBe(to.getBoundingClientRect().top);
    expect(from.getBoundingClientRect().right).toBeLessThan(to.getBoundingClientRect().left);
    expect.soft(from.getBoundingClientRect().width).toBeLessThanOrEqual(180);
    const mark = from.shadowRoot!.querySelector<HTMLElement>("[data-required]")!;
    expect(from.shadowRoot!.querySelector("input")!.required).toBe(true);
    expect(getComputedStyle(mark).display === "none").toBe(!sheet);
    const date = el
      .shadowRoot!.querySelector('wt-input[name="from"]')!
      .shadowRoot!.querySelector("input")!;
    date.value = "2027-12-30";
    date.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    expect(edited).toHaveBeenCalledTimes(1);
    expect(edited.mock.calls[0]![0].detail).toEqual({ field: "from", value: "2027-12-30" });
    expect(rawChange).not.toHaveBeenCalled();
  },
);

test("the chip paints its outline and background from the surface tokens", async () => {
  const el = (await mount(
    '<wt-date-range-filter heading="Dates" chosen="today"></wt-date-range-filter>',
  )) as HTMLElementTagNameMap["wt-date-range-filter"];
  el.choices = [{ key: "today", label: "Today" }];
  el.style.setProperty("--wt-color-surface", "rgb(44, 49, 56)");
  el.style.setProperty("--wt-color-border", "rgb(93, 102, 122)");
  el.style.setProperty("--wt-radius-full", "24px");
  const trigger = page.getByRole("button", { name: "Dates: Today" });
  await expect.element(trigger).toBeVisible();
  const style = getComputedStyle(trigger.element());
  expect(style.backgroundColor).toBe("rgb(44, 49, 56)");
  expect(style.borderTopColor).toBe("rgb(93, 102, 122)");
  expect(style.borderTopLeftRadius).toBe("24px");
});

test.each([
  ["2028-01-04", "", "Operation: From 4 Jan 2028"],
  ["", "2028-01-04", "Operation: Until 4 Jan 2028"],
])("names the one-sided range with From %s and To %s", async (from, to, label) => {
  const el = (await mount(
    '<wt-date-range-filter heading="Operation" chosen="custom"></wt-date-range-filter>',
  )) as HTMLElementTagNameMap["wt-date-range-filter"];
  el.choices = [{ key: "custom", label: "From / To" }];
  el.from = { name: "from", label: "Operation from", boundLabel: "From", value: from };
  el.to = { name: "to", label: "Operation to", boundLabel: "Until", value: to };
  await expect.element(page.getByRole("button", { name: label })).toBeVisible();
});

test.each([
  ["2026-12-13", "Operation: 7–13\u00a0dic\u00a02026"],
  ["2026-12-07", "Operation: 7\u00a0dic\u00a02026"],
])("shows the approved closed-range label when the end is %s", async (to, label) => {
  const el = (await mount(
    '<wt-date-range-filter heading="Operation" chosen="custom" locale="es"></wt-date-range-filter>',
  )) as HTMLElementTagNameMap["wt-date-range-filter"];
  el.choices = [{ key: "custom", label: "From / To" }];
  el.from = { name: "from", label: "Operation from", value: "2026-12-07" };
  el.to = { name: "to", label: "Operation to", value: to };
  await el.updateComplete;
  const trigger = page.getByRole("button", { name: /Operation:/ });
  await expect.element(trigger).toHaveAccessibleName(label);
});

test("as a preset field, lists the choices with the chosen one as its range and reports a pick", async () => {
  const el = (await mount(
    `<wt-date-range-filter heading="Issued" chosen="custom" preset-field></wt-date-range-filter>`,
  )) as HTMLElementTagNameMap["wt-date-range-filter"];
  el.choices = [
    { key: "this-month", label: "This month" },
    { key: "custom", label: "From / To" },
  ];
  el.from = { name: "from", label: "From", value: "2027-12-29", required: true };
  el.to = { name: "to", label: "To", value: "2028-01-03", required: true };
  await el.updateComplete;
  const field = el.shadowRoot!.querySelector("wt-combobox")!;
  expect(field.options.map(({ label }) => label)).toEqual([
    "This month",
    formatDateRange("2027-12-29", "2028-01-03", "en-GB"),
  ]);
  const picked = vi.fn();
  const rawChange = vi.fn();
  el.parentElement!.addEventListener("wt-date-preset", picked);
  el.parentElement!.addEventListener("wt-change", rawChange);
  await chooseOption(field, "this-month");
  expect(picked.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
    { key: "this-month" },
  ]);
  expect(rawChange).not.toHaveBeenCalled();
});
