import { html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { applyTokens, tickList, tickListRows, tickListStyles } from "./index.js";

const rows = [
  { id: "ginger", label: "Fresh Ginger" },
  { id: "tonic", label: "Gin & T\u00f3nic", mark: "On the menu" },
  { id: "pink", label: "Pink Gin" },
  { id: "barrel", label: "Barrel Gin", disabled: true },
  { id: "dry", label: "Dry Gin", disabled: true },
  { id: "seasonal", label: "Seasonal Gin", hidden: true },
];
let host: HTMLDivElement;

afterEach(() => host?.remove());

function mount(initial: string[] = [], items = rows, disabled = false) {
  host = document.createElement("div");
  document.body.append(host);
  let selected: ReadonlySet<string> = new Set(initial);
  let query = "";
  function update() {
    const list = tickList({
      rows: items,
      disabled,
      getSelected: () => selected,
      name: "drink",
      label: "Drinks",
      search: {
        value: query,
        placeholder: "Search drinks",
        clearLabel: "Clear search",
        change(value: string) {
          query = value;
          update();
        },
      },
      empty: html`<p>No drinks offered</p>`,
      noMatches: "No drinks found",
      selectListed: { label: "Select listed", accessibleLabel: "Select all listed drinks" },
      countLabel: (count: number) => `${count} selected`,
      change(value: ReadonlySet<string>) {
        selected = value;
        queueMicrotask(update);
      },
    });
    render(
      html`<style>
          ${tickListStyles.cssText}</style
        >${list.filters}${list.choices}${list.count}`,
      host,
    );
  }
  update();
  return {
    bulk: () => host.querySelector<HTMLInputElement>('input[name="select-listed"]')!,
    shown: () => [...host.querySelectorAll<HTMLInputElement>('input[name="drink"]')],
    picked: () => [...selected].sort(),
    count: () => host.querySelector(".tick-list-count")!.textContent!.trim(),
    search: (value: string) => page.getByRole("searchbox").fill(value),
  };
}

it("selects and clears eligible results while preserving hidden or disabled picks", async () => {
  const list = mount(["ginger", "pink", "barrel", "seasonal"]);
  await list.search("gin ");
  expect(
    list
      .shown()
      .map((row) => row.value)
      .sort(),
  ).toEqual(["barrel", "dry", "pink", "tonic"]);
  expect(list.bulk().indeterminate).toBe(true);
  expect(list.bulk().getAttribute("aria-label")).toBe("Select all listed drinks");
  expect(list.bulk().closest("label")!.textContent!.trim()).toBe("Select listed");
  expect(list.count()).toBe("4 selected");
  list.bulk().click();
  await Promise.resolve();
  expect(list.picked()).toEqual(["barrel", "ginger", "pink", "seasonal", "tonic"]);
  expect(list.bulk().checked).toBe(true);
  expect(list.bulk().indeterminate).toBe(false);
  expect(list.count()).toBe("5 selected");
  list.bulk().click();
  await Promise.resolve();
  expect(list.picked()).toEqual(["barrel", "ginger", "seasonal"]);
  expect(list.bulk().checked).toBe(false);
  expect(list.count()).toBe("3 selected");
});

it("searches words in any order and disables bulk selection when no result can be ticked", async () => {
  const list = mount(["barrel"]);
  await list.search("tonic gin");
  expect(list.shown().map((row) => row.value)).toEqual(["tonic"]);
  expect(list.bulk().checked).toBe(false);
  expect(list.shown()[0]!.closest("label")!.textContent).toContain("On the menu");
  list.shown()[0]!.click();
  expect(list.picked()).toEqual(["barrel", "tonic"]);
  await list.search("barrel");
  expect(list.shown()[0]!.disabled).toBe(true);
  expect(list.bulk().disabled).toBe(true);
  expect(list.bulk().checked).toBe(false);
  await list.search("&");
  expect(list.shown()).toEqual([]);
  expect(list.bulk().disabled).toBe(true);
  const notice = host.querySelector<HTMLElement>('fieldset [role="status"]');
  expect(notice?.textContent?.trim()).toBe("No drinks found");
  expect(getComputedStyle(notice!).textAlign).toBe("center");
});

it("uses the search ranking and lets a second tick clear a row", async () => {
  const list = mount([], rows.slice(0, 3));
  await list.search("gin");
  expect(list.shown().map((row) => row.value)).toEqual(["tonic", "pink", "ginger"]);
  expect(list.bulk().getBoundingClientRect().left).toBe(
    list.shown()[0]!.getBoundingClientRect().left,
  );
  expect(list.bulk().getBoundingClientRect().bottom).toBeLessThan(
    list.shown()[0]!.getBoundingClientRect().top,
  );
  list.shown()[0]!.click();
  list.shown()[0]!.click();
  expect(list.picked()).toEqual([]);
});

it("keeps both choices made before the list redraws", () => {
  const list = mount();
  const [first, second] = list.shown();
  first!.click();
  second!.click();
  expect(list.picked()).toEqual(["ginger", "tonic"]);
});

it("leaves selection controls disabled while the caller is busy", () => {
  const list = mount(["ginger"], rows, true);
  applyTokens(host);
  expect(list.bulk().disabled).toBe(true);
  expect(list.shown().every((box) => box.disabled)).toBe(true);
  expect(getComputedStyle(list.shown()[0]!.closest("label")!).opacity).toBe("1");
});

it("shows the supplied message without a bulk control when there are no rows", () => {
  const list = mount([], []);
  expect(list.bulk()).toBeNull();
  expect(host.querySelector("fieldset")!.textContent).toContain("No drinks offered");
});

it("keeps an unavailable row's reason separate from its name", async () => {
  host = document.createElement("div");
  document.body.append(host);
  render(
    tickListRows({
      name: "drink",
      inputIdPrefix: "house-drink-",
      rows: [{ id: "barrel", label: "Barrel Gin", disabled: true, description: "Sold out" }],
      getSelected: () => new Set(),
      change: () => {},
    }),
    host,
  );
  const box = page.getByRole("checkbox", { name: "Barrel Gin", exact: true });
  await expect.element(box).toBeDisabled();
  await expect.element(box).toHaveAccessibleDescription("Sold out");
});

it("dims unavailable choices and aligns their reason under the name", async () => {
  host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  render(
    html`<style>
        ${tickListStyles.cssText}
      </style>
      ${tickListRows({
        name: "drink",
        rows: [
          { id: "tonic", label: "Tonic" },
          { id: "barrel", label: "Barrel Gin", disabled: true, description: "Sold out" },
        ],
        getSelected: () => new Set(),
        change: () => {},
      })}`,
    host,
  );
  const [available, unavailable] = host.querySelectorAll("label");
  const name = unavailable!.querySelector(".name")!;
  const reason = host.querySelector("small")!;
  expect.soft(getComputedStyle(available!).opacity).toBe("1");
  expect.soft(getComputedStyle(unavailable!).opacity).toBe("0.5");
  expect.soft(reason.getBoundingClientRect().left).toBe(name.getBoundingClientRect().left);
  expect(getComputedStyle(reason).paddingBottom).toBe("8px");
});
