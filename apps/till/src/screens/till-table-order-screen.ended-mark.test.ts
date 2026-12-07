import { afterEach, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { es } from "../i18n/strings.js";
import { currentLocale, fill, setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { beer, mount, resized, showView, store } from "./till-table-order-screen.test-helpers.js";

afterEach(cleanupWidgets);

it("keeps the Spanish stopped-station mark on one line beside a short or long name on a phone", async () => {
  const { innerWidth, innerHeight } = window;
  const previousLocale = currentLocale();
  onTestFinished(async () => {
    setLocale(previousLocale);
    await page.viewport(innerWidth, innerHeight);
  });
  setLocale("es-ES");
  /* A 390-wide phone draws an order group's rows 358 px wide; alone, the screen's rows are 374. */
  await page.viewport(374, 844);
  const { el } = await mount({
    courses: [{ id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] }],
  });
  const draft = store(el);
  for (const [name, unitPrice] of [
    ["Cod", "19.00"],
    ["Iberian ham croquettes", "7.80"],
    ["Galician octopus with boiled potatoes", "119.00"],
  ])
    draft.addProduct(
      {
        ...beer,
        id: name,
        menuItemId: `offer-${name}`,
        name,
        unitPrice,
        courseId: "mains",
      },
      "1",
    );
  const kitchen = { menuId: "menu-table", periodName: "Lunch", station: "Kitchen" };
  draft.setEndedPeriods([kitchen, kitchen, kitchen]);
  await el.updateComplete;
  await resized(el);
  await showView(el, "order", { ifShown: true, scripted: true });

  const basket = el.shadowRoot!.querySelector("till-basket")!;
  const marks = [...basket.shadowRoot!.querySelectorAll<HTMLElement>("[data-period-ended]")];
  expect(marks.map((mark) => mark.textContent!.replace(/\s+/g, " ").trim())).toEqual(
    Array(3).fill(`⚠ ${fill(es["last_orders.closed"], { station: "Kitchen" })}`),
  );
  for (const mark of marks) {
    const row = mark.closest<HTMLElement>("[data-draft-row]")!;
    const price = row.querySelector(".row-price")!.getBoundingClientRect();
    const wrapped = mark.getBoundingClientRect();
    mark.style.whiteSpace = "nowrap";
    const oneLine = mark.getBoundingClientRect();
    mark.style.whiteSpace = "";
    expect(wrapped.height).toBe(oneLine.height);
    expect(wrapped.right <= price.left || wrapped.top >= price.bottom).toBe(true);
    expect(wrapped.right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
  }
});
