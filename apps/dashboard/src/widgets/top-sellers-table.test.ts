import { afterEach, beforeEach, expect, it } from "vitest";
import { render } from "lit";
import { page, userEvent } from "vitest/browser";
import { setContentLanguages } from "@waitron/ui";
import { currentLocale, setLocale } from "../i18n/t.js";
import { renderTopSellers } from "./top-sellers-table.js";

const host = document.createElement("div");
let previousLocale: string;
beforeEach(() => {
  document.body.append(host);
  previousLocale = currentLocale();
  setLocale("es-ES");
});
afterEach(() => {
  render(undefined, host);
  host.remove();
  setLocale(previousLocale);
});

it("renders a row's plain staff name verbatim, regardless of the active locale or content languages", async () => {
  const previousLocale = currentLocale();
  setLocale("en-GB");
  setContentLanguages({ defaultLanguage: "ca", languages: ["ca"] });
  try {
    render(
      renderTopSellers(
        [{ name: "Oven bread", quantity: "2", total: "4.00", variants: [] }],
        labels,
      ),
      host,
    );
    // A sales report shows the staff name (see `docs/developers/products.md`); there is no
    // translation map to resolve here, so a locale/content-language setting that would defeat one
    // must not change what renders.
    expect((await tableRoot()).querySelector('[data-test="seller-name"]')!.textContent).toBe(
      "Oven bread",
    );
  } finally {
    setLocale(previousLocale);
    setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
  }
});

const labels = {
  heading: "Top sellers",
  viewKey: "test.top-sellers",
  product: "Product",
  quantity: "Quantity",
  total: "Total",
  empty: "No sales",
};

async function tableRoot(): Promise<ShadowRoot> {
  const table = host.querySelector("wt-data-table")!;
  await table.updateComplete;
  return table.shadowRoot!;
}

it("draws each product's variants as rows beneath it, in the order the server sent them", async () => {
  render(
    renderTopSellers(
      [
        {
          name: "Wine by the glass",
          quantity: "5.500",
          total: "24.50",
          variants: [
            { name: "175 ml", quantity: "3.250", total: "16.50" },
            { name: "125 ml", quantity: "2.000", total: "8.00" },
          ],
        },
        { name: "Tea", quantity: "2.000", total: "4.00", variants: [] },
      ],
      labels,
    ),
    host,
  );
  const root = await tableRoot();
  expect([...root.querySelectorAll("thead th")].map((th) => th.textContent!.trim())).toEqual([
    "Product",
    "Quantity",
    "Total",
  ]);
  const rows = [...root.querySelectorAll("tbody tr")].map((tr) => tr.getAttribute("data-row-key"));
  expect(rows).toEqual([
    "seller-row-0",
    "seller-row-0-variant-0",
    "seller-row-0-variant-1",
    "seller-row-1",
  ]);
  const cells = (test: string) =>
    [...root.querySelectorAll(`[data-row-key="${test}"] td`)].map((td) => td.textContent?.trim());
  expect(cells("seller-row-0")).toEqual(["5,5", "24,50\u00a0€"]);
  expect(cells("seller-row-0-variant-0")).toEqual(["3,25", "16,50\u00a0€"]);
  expect(cells("seller-row-0-variant-1")).toEqual(["2", "8,00\u00a0€"]);
  // The visible label is the variant's own name alone; the parent's rides in visually hidden text,
  // so the row header's text is "Wine by the glass, 175 ml".
  const variantHeader = root.querySelector(
    '[data-row-key="seller-row-0-variant-0"] th[scope="row"]',
  )!;
  expect(variantHeader.querySelector('[data-test="variant-name"]')!.textContent).toBe("175 ml");
  expect(variantHeader.querySelector('[part="seller-context"]')!.textContent).toBe(
    "Wine by the glass, ",
  );
  // Variant rows do not count as products: only the two parents carry the product-name hook.
  expect([...root.querySelectorAll('[data-test="seller-name"]')].map((n) => n.textContent)).toEqual(
    ["Wine by the glass", "Tea"],
  );
});

it("sorts signed totals and quantities numerically, keeping variants below their product in the original order", async () => {
  render(
    renderTopSellers(
      [
        {
          name: "Wine",
          quantity: "3",
          total: "1100.00",
          variants: [
            { name: "Glass", quantity: "2", total: "600.00" },
            { name: "Bottle", quantity: "1", total: "500.00" },
          ],
        },
        { name: "Tea", quantity: "1", total: "90.00", variants: [] },
        { name: "Cake", quantity: "-3", total: "-3.00", variants: [] },
        { name: "Juice", quantity: "-10", total: "-10.00", variants: [] },
      ],
      labels,
    ),
    host,
  );
  const table = host.querySelector("wt-data-table");
  expect(table).not.toBeNull();
  await table!.updateComplete;
  const root = table!.shadowRoot!;
  for (const column of ["total", "quantity"]) {
    await userEvent.click(page.elementLocator(root.querySelector(`[data-sort="${column}"]`)!));
    expect(
      [...root.querySelectorAll("tbody [role=rowheader]")].map((cell) => cell.textContent!.trim()),
      column,
    ).toEqual(["Juice", "Cake", "Tea", "Wine", "Wine, Glass", "Wine, Bottle"]);
  }
});
