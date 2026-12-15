import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";

import "./wt-dish-pick-row.js";

afterEach(cleanup);

const rowHtml =
  '<wt-dish-pick-row label="Croquetas" name="dish" quantity="3" amount="€12.00" ' +
  'description="With garlic mayonnaise"></wt-dish-pick-row>';

test("a partly selected row can be selected in full from the keyboard", async () => {
  const row = (await mount(rowHtml)) as HTMLElementTagNameMap["wt-dish-pick-row"];
  row.checked = true;
  row.indeterminate = true;
  row.style.setProperty("--wt-color-primary", "rgb(45, 55, 65)");
  await row.updateComplete;
  const checkbox = page.getByRole("checkbox", { name: "3 Croquetas", exact: true });
  const input = checkbox.element() as HTMLInputElement;
  expect(input.checked).toBe(false);
  expect(input.indeterminate).toBe(true);
  const mark = row.shadowRoot!.querySelector('[part="mark"]')!;
  expect(getComputedStyle(mark).gridTemplateRows.split(" ")).toHaveLength(1);
  expect(getComputedStyle(mark, "::before").borderBlockStartColor).toBe("rgb(45, 55, 65)");
  expect(input.name).toBe("dish");
  const seen: boolean[] = [];
  host.addEventListener("wt-change", (event) =>
    seen.push((event as CustomEvent<{ checked: boolean }>).detail.checked),
  );

  input.focus();
  await userEvent.keyboard(" ");
  expect(input.checked).toBe(true);
  expect(input.indeterminate).toBe(false);
  expect(seen).toEqual([true]);

  await checkbox.click();
  expect(input.checked).toBe(false);
  expect(seen).toEqual([true, false]);
});

test("a selected row paints its surfaces and text from tokens", async () => {
  const row = (await mount(rowHtml)) as HTMLElementTagNameMap["wt-dish-pick-row"];
  row.checked = true;
  row.style.setProperty("--wt-color-surface-lifted", "rgb(15, 25, 35)");
  row.style.setProperty("--wt-color-primary", "rgb(45, 55, 65)");
  row.style.setProperty("--wt-color-on-primary", "rgb(75, 85, 95)");
  row.style.setProperty("--wt-color-text-muted", "rgb(105, 115, 125)");
  await row.updateComplete;

  const label = row.shadowRoot!.querySelector("label")!;
  const mark = row.shadowRoot!.querySelector('[part="mark"]')!;
  const description = row.shadowRoot!.querySelector('[part="description"]')!;
  expect(getComputedStyle(label).backgroundColor).toBe("rgb(15, 25, 35)");
  expect(getComputedStyle(mark).backgroundColor).toBe("rgb(45, 55, 65)");
  expect(getComputedStyle(mark.querySelector("wt-icon")!).color).toBe("rgb(75, 85, 95)");
  expect(getComputedStyle(description).color).toBe("rgb(105, 115, 125)");
  const name = row.shadowRoot!.querySelector("#dish-label")!;
  expect(description.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    name.getBoundingClientRect().bottom,
  );
});

test("the empty checkbox uses the field edge and a row with a note has breathing room", async () => {
  const row = (await mount(rowHtml)) as HTMLElementTagNameMap["wt-dish-pick-row"];
  row.style.setProperty("--wt-color-field-line", "rgb(80, 95, 110)");
  const mark = row.shadowRoot!.querySelector('[part="mark"]')!;
  expect(getComputedStyle(mark).borderTopColor).toBe("rgb(80, 95, 110)");
  const label = row.shadowRoot!.querySelector("label")!;
  expect(getComputedStyle(label).paddingBlockStart).toBe("10px");
  expect(getComputedStyle(label).paddingBlockEnd).toBe("10px");
});

test("a row given nothing shows no words, no quantity and no portion strip", async () => {
  const row = await mount("<wt-dish-pick-row></wt-dish-pick-row>");
  expect(row.shadowRoot!.textContent!.trim()).toBe("");
  expect(row.shadowRoot!.querySelector("input")!.getAttribute("name")).toBe("");
  expect(row.shadowRoot!.querySelector<HTMLElement>("#dish-quantity")!.hidden).toBe(true);
  expect(row.shadowRoot!.querySelector('[part="portion"]')).toBeNull();
});

test("a row shows its quantity only when it has one", async () => {
  const row = (await mount(rowHtml)) as HTMLElementTagNameMap["wt-dish-pick-row"];
  const quantity = row.shadowRoot!.querySelector<HTMLElement>("#dish-quantity")!;
  expect(quantity.hidden).toBe(false);
  expect(quantity.textContent).toBe("3");
  row.quantity = "";
  await row.updateComplete;
  expect(quantity.hidden).toBe(true);
});

test("a blank quantity keeps its column when asked, so the label lines up with a row counting 1", async () => {
  await mount(
    '<div style="inline-size: 360px">' +
      '<wt-dish-pick-row label="Paella" quantity="1" amount="€12.00"></wt-dish-pick-row>' +
      '<wt-dish-pick-row keep-quantity-column label="Daily menu" amount="€15.00"></wt-dish-pick-row>' +
      '<wt-dish-pick-row label="Tarta" amount="€4.00"></wt-dish-pick-row>' +
      "</div>",
  );
  const rows = [...host.querySelectorAll("wt-dish-pick-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  const [counted, kept, blank] = rows.map((row) => row.shadowRoot!);
  const left = (root: ShadowRoot) =>
    root.querySelector("#dish-label")!.getBoundingClientRect().left;
  expect(kept!.querySelector<HTMLElement>("#dish-quantity")!.hidden).toBe(false);
  expect(left(kept!)).toBe(left(counted!));
  expect(blank!.querySelector<HTMLElement>("#dish-quantity")!.hidden).toBe(true);
  expect(left(blank!)).toBeLessThan(left(counted!));
});

test("a portion strip with no amount shows only its label", async () => {
  const row = await mount('<wt-dish-pick-row portion-label="Half"></wt-dish-pick-row>');
  const portion = row.shadowRoot!.querySelector('[part="portion"]')!;
  expect(portion.textContent!.trim()).toBe("Half");
  expect(portion.querySelector(".portion-amount")!.textContent).toBe("");
});

test("a partly selected row chosen in full stays whole when it is next drawn", async () => {
  const row = (await mount(rowHtml)) as HTMLElementTagNameMap["wt-dish-pick-row"];
  row.checked = true;
  row.indeterminate = true;
  await row.updateComplete;
  const input = row.shadowRoot!.querySelector("input")!;
  await userEvent.click(input);
  expect(row.indeterminate).toBe(false);
  row.amount = "€13.00";
  await row.updateComplete;
  expect(input.indeterminate).toBe(false);
  expect(input.checked).toBe(true);
});

test("a display-only row shows the dish with nothing to choose", async () => {
  const row = await mount(
    '<wt-dish-pick-row display-only label="Croquetas" quantity="3" amount="€12.00"></wt-dish-pick-row>',
  );
  expect(row.shadowRoot!.querySelector("input")).toBeNull();
  expect(row.shadowRoot!.querySelector("label")).toBeNull();
  const shown = row.shadowRoot!.querySelector(".row")!;
  expect(shown.querySelector("#dish-label")!.textContent).toBe("Croquetas");
  expect(shown.querySelector("#dish-amount")!.textContent).toBe("€12.00");
  row.style.setProperty("--wt-color-surface", "rgb(95, 105, 115)");
  row.style.setProperty("--wt-color-surface-lifted", "rgb(15, 25, 35)");
  expect(getComputedStyle(shown).backgroundColor).toBe("rgb(95, 105, 115)");
  row.style.setProperty("--wt-dish-pick-row-surface", "rgb(5, 6, 7)");
  expect(getComputedStyle(shown).backgroundColor).toBe("rgb(5, 6, 7)");
  row.setAttribute("highlighted", "");
  expect(getComputedStyle(shown).backgroundColor).toBe("rgb(15, 25, 35)");
});

test("--wt-dish-pick-row-indent steps the row's start in by its length and leaves the end where it was", async () => {
  const row = await mount(rowHtml);
  const shown = row.shadowRoot!.querySelector(".row")!;
  const before = getComputedStyle(shown);
  const [start, end] = [parseFloat(before.paddingInlineStart), parseFloat(before.paddingInlineEnd)];
  expect(start).toBeGreaterThan(0);
  row.style.setProperty("--wt-dish-pick-row-indent", "17px");
  const after = getComputedStyle(shown);
  expect(parseFloat(after.paddingInlineStart)).toBeCloseTo(start + 17, 1);
  expect(parseFloat(after.paddingInlineEnd)).toBeCloseTo(end, 1);
});

test("--wt-dish-pick-row-surface paints an unticked and a partly ticked row and leaves a fully ticked row lifted", async () => {
  const row = (await mount(rowHtml)) as HTMLElementTagNameMap["wt-dish-pick-row"];
  row.style.setProperty("--wt-color-surface", "rgb(95, 105, 115)");
  row.style.setProperty("--wt-color-surface-lifted", "rgb(15, 25, 35)");
  row.style.setProperty("--wt-dish-pick-row-surface", "rgb(5, 6, 7)");
  await row.updateComplete;
  const label = row.shadowRoot!.querySelector("label")!;
  expect(getComputedStyle(label).backgroundColor).toBe("rgb(5, 6, 7)");
  row.indeterminate = true;
  row.checked = true;
  await row.updateComplete;
  expect(getComputedStyle(label).backgroundColor).toBe("rgb(5, 6, 7)");
  row.indeterminate = false;
  await row.updateComplete;
  expect(getComputedStyle(label).backgroundColor).toBe("rgb(15, 25, 35)");
});
