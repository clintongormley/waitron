import { html, nothing, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { tickList, tickListStyles } from "./index.js";

const rows = [
  { id: "ginger", label: "Fresh Ginger" },
  { id: "tonic", label: "Gin & Tónic" },
  { id: "pink", label: "Pink Gin" },
  { id: "barrel", label: "Barrel Gin", disabled: true },
  { id: "dry", label: "Dry Gin", disabled: true },
];
let host: HTMLDivElement;

afterEach(() => host?.remove());

function mount(initial: string[] = [], items = rows) {
  host = document.createElement("div");
  document.body.append(host);
  let selected: ReadonlySet<string> = new Set(initial);
  let query = "";
  function update() {
    const list = tickList({
      rows: items,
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
      empty: nothing,
      noMatches: "No drinks found",
      selectListed: { label: "Select listed", accessibleLabel: "Select all listed drinks" },
      countLabel: (count: number) => `${count} selected`,
      change(value: ReadonlySet<string>) {
        selected = value;
        update();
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
    search: (value: string) => page.elementLocator(host).getByRole("searchbox").fill(value),
  };
}

it("selects and clears eligible results while preserving hidden or disabled picks", async () => {
  const list = mount(["ginger", "pink", "barrel"]);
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
  expect(list.count()).toBe("3 selected");
  list.bulk().click();
  expect(list.picked()).toEqual(["barrel", "ginger", "pink", "tonic"]);
  expect(list.bulk().checked).toBe(true);
  expect(list.bulk().indeterminate).toBe(false);
  expect(list.count()).toBe("4 selected");
  list.bulk().click();
  expect(list.picked()).toEqual(["barrel", "ginger"]);
  expect(list.bulk().checked).toBe(false);
  expect(list.count()).toBe("2 selected");
});

it("searches words in any order and disables bulk selection when no result can be ticked", async () => {
  const list = mount(["barrel"]);
  await list.search("tonic gin");
  expect(list.shown().map((row) => row.value)).toEqual(["tonic"]);
  expect(list.bulk().checked).toBe(false);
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
