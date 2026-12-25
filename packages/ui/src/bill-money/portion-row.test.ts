import { expect, it, onTestFinished, vi } from "vitest";
import { render } from "lit";
import { portionRow } from "./portion-row.js";

async function draw(options: Partial<Parameters<typeof portionRow>[0]> = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  const setCount = vi.fn();
  const leaked = vi.fn();
  host.addEventListener("wt-change", leaked);
  const template = portionRow({
    name: "Water",
    label: "Water × 6",
    amount: "€18.00",
    details: ["Cold", "Large"],
    units: 0,
    remaining: 6,
    busy: false,
    wholeFirst: false,
    portionLabel: "Paying for",
    formatCount: (value, max) => `${value} of ${max}`,
    decreaseLabel: (name) => "Fewer " + name,
    increaseLabel: (name) => "More " + name,
    setCount,
    ...options,
  });
  render(template, host);
  const drawn = host.querySelector("wt-dish-pick-row")!;
  const stepper = drawn.querySelector("wt-stepper");
  await drawn.updateComplete;
  await stepper?.updateComplete;
  return { row: drawn, stepper, setCount, leaked };
}

it.each([
  { units: 0, wholeFirst: false, next: 1 },
  { units: 0, wholeFirst: true, next: 6 },
  { units: 2, wholeFirst: true, next: 0 },
  { units: 6, wholeFirst: false, next: 0 },
])("a tick takes $units portions to $next", async ({ next, ...options }) => {
  const { row, setCount, leaked } = await draw(options);
  expect([row.checked, row.indeterminate]).toEqual([options.units > 0, options.units === 2]);
  row.shadowRoot!.querySelector("input")!.click();
  expect(setCount.mock.calls).toEqual([[next]]);
  expect(leaked).not.toHaveBeenCalled();
});

it("reduces a pick by one portion without clearing it", async () => {
  const { row, stepper, setCount, leaked } = await draw({ units: 2, portionAmount: "€6.00" });
  expect([row.portionLabel, row.portionAmount]).toEqual(["Paying for", "€6.00"]);
  expect(stepper).toMatchObject({ label: "Water · Cold · Large", value: 2, min: 1, max: 6 });
  expect(stepper!.shadowRoot!.textContent).toContain("2 of 6");
  const steps = [...stepper!.shadowRoot!.querySelectorAll("button")];
  const labels = steps.map((step) => step.getAttribute("aria-label")!.split(" · ")[0]);
  expect(labels).toEqual(["Fewer Water", "More Water"]);
  steps[0]!.click();
  expect(setCount.mock.calls).toEqual([[1]]);
  expect(leaked).not.toHaveBeenCalled();
});

const unstepped = [{ units: 0 }, { units: 1, remaining: 1 }, { units: 2, displayOnly: true }];
it.each(unstepped)("has no stepper for %o", async (options) => {
  const { row, stepper } = await draw({ portionAmount: "€3.00", ...options });
  expect([stepper, row.portionLabel, row.portionAmount]).toEqual([null, "", ""]);
  expect(row.displayOnly).toBe(!!options.displayOnly);
});

it("marks set-menu rows, locks a busy one and shows its details", async () => {
  const { row, stepper } = await draw({ lineNo: 4, menuHeading: true, units: 2, busy: true });
  expect({ ...row.dataset }).toEqual({ payLine: "4", setMenu: "" });
  expect([row.disabled, stepper!.disabled]).toEqual([true, true]);
  expect(row.querySelector('[slot="details"]')!.textContent).toMatch(/Cold.*Large/s);
  const { row: dish } = await draw({ inMenu: true, details: [] });
  expect({ ...dish.dataset }).toEqual({ setMenuDish: "" });
  expect(dish.querySelector('[slot="details"]')).toBeNull();
});
