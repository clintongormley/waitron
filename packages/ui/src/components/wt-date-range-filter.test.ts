import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, mount } from "../test-helpers.js";
import "./wt-date-range-filter.js";

afterEach(cleanup);

test("a preset select and a native date edit each reach the caller once", async () => {
  const el = (await mount(
    '<wt-date-range-filter heading="Issued" chosen="this-month"></wt-date-range-filter>',
  )) as HTMLElementTagNameMap["wt-date-range-filter"];
  el.choices = [
    { key: "this-month", label: "This month" },
    { key: "custom", label: "From / To" },
  ];
  el.from = { name: "from", label: "From", value: "2027-12-29", required: true };
  el.to = { name: "to", label: "To", value: "2028-01-03", required: true };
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
  await userEvent.click(trigger);
  await expect
    .element(page.getByRole("menuitemradio", { name: "This month", checked: true }))
    .toBeVisible();
  await userEvent.click(page.getByRole("menuitemradio", { name: "From / To" }));
  expect(picked).toHaveBeenCalledTimes(1);
  await expect
    .element(page.getByRole("button", { name: "Issued: 29 Dec 2027 – 3 Jan 2028" }))
    .toBeVisible();
  const date = el
    .shadowRoot!.querySelector('wt-input[name="from"]')!
    .shadowRoot!.querySelector("input")!;
  date.value = "2027-12-30";
  date.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  expect(edited).toHaveBeenCalledTimes(1);
  expect(edited.mock.calls[0]![0].detail).toEqual({ field: "from", value: "2027-12-30" });
  expect(rawChange).not.toHaveBeenCalled();
});
