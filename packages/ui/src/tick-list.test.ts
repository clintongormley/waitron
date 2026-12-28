import { html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import {
  applyTokens,
  EMPTY_REQUIRED,
  tickGroup,
  tickList,
  tickListRows,
  tickListStyles,
} from "./index.js";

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

function mountRows(row: Parameters<typeof tickListRows>[0]["rows"][number], fullSize = false) {
  host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  render(
    html`<style>
        ${tickListStyles.cssText}
      </style>
      <fieldset class=${fullSize ? "tick-list tick-list-full-size" : "tick-list"}>
        <legend>Old box</legend>
        ${tickListRows({
          name: "old-server-gone",
          inputIdPrefix: "old-box-",
          rows: [row],
          getSelected: () => new Set(),
          change: () => {},
        })}
      </fieldset>`,
    host,
  );
  return host.querySelector<HTMLInputElement>("input")!;
}

it("marks a required row and joins its error to the box", async () => {
  const box = mountRows({
    id: "a",
    label: "Gone",
    required: true,
    description: "Why",
    error: "Confirm it.",
  });
  const star = host.querySelector("label .required")!;
  expect(star.textContent).toBe("*");
  expect(star.getAttribute("aria-hidden")).toBe("true");
  expect(box.required).toBe(true);
  expect(box.name).toBe("old-server-gone");
  expect(box.dataset.test).toBe("old-box-a");
  expect(box.getAttribute("aria-invalid")).toBe("true");
  expect(box.getAttribute("aria-describedby")).toBe("old-box-a-description old-box-a-error");
  const error = host.querySelector<HTMLElement>("small.error")!;
  expect(error.id).toBe("old-box-a-error");
  expect(error.textContent).toBe("Confirm it.");
  await expect
    .element(page.getByRole("checkbox", { name: "Gone" }))
    .toHaveAccessibleDescription("Why Confirm it.");
});

it("marks a missing tick on its name and keeps only the reason linked", () => {
  const box = mountRows({
    id: "a",
    label: "Gone",
    required: true,
    description: "Why",
    error: EMPTY_REQUIRED,
  });
  host.style.setProperty("--wt-color-danger", "rgb(21, 22, 23)");
  expect(box.getAttribute("aria-invalid")).toBe("true");
  expect(box.getAttribute("aria-describedby")).toBe("old-box-a-description");
  expect(host.querySelector(".error")).toBeNull();
  expect(getComputedStyle(host.querySelector(".name")!).color).toBe("rgb(21, 22, 23)");
  expect(getComputedStyle(host.querySelector("small")!).color).not.toBe("rgb(21, 22, 23)");
});

it("a row without an error is not marked invalid", () => {
  const box = mountRows({ id: "a", label: "Gone", required: true, description: "Why" });
  expect(box.hasAttribute("aria-invalid")).toBe(false);
  expect(box.getAttribute("aria-describedby")).toBe("old-box-a-description");
  expect(host.querySelector(".error")).toBeNull();
});

it("a row that is neither required nor wrong carries no mark", () => {
  const box = mountRows({ id: "a", label: "Gone" });
  expect(box.required).toBe(false);
  expect(box.hasAttribute("aria-describedby")).toBe(false);
  expect(host.querySelector(".required")).toBeNull();
});

it("paints the error in the danger colour", () => {
  mountRows({ id: "a", label: "Gone", required: true, error: "Confirm it." });
  host.style.setProperty("--wt-color-danger", "rgb(21, 22, 23)");
  host.style.setProperty("--wt-font-size-sm", "11px");
  const error = host.querySelector<HTMLElement>("small.error")!;
  expect(getComputedStyle(error).color).toBe("rgb(21, 22, 23)");
  expect(getComputedStyle(error).fontSize).toBe("11px");
  expect(getComputedStyle(host.querySelector(".required")!).color).toBe("rgb(21, 22, 23)");
});

it.each([false, true])(
  "lays an error out under the name, below the reason when there is one (full size %s)",
  (fullSize) => {
    const box = mountRows(
      { id: "a", label: "Gone", required: true, description: "Why", error: "Confirm it." },
      fullSize,
    );
    const name = host.querySelector(".name")!.getBoundingClientRect();
    if (fullSize)
      expect(box.closest("label")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const reason = host.querySelector("small:not(.error)")!.getBoundingClientRect();
    const error = host.querySelector("small.error")!.getBoundingClientRect();
    expect(reason.left).toBe(name.left);
    expect(error.left).toBe(name.left);
    expect(reason.top).toBeGreaterThanOrEqual(name.bottom);
    expect(error.top).toBeGreaterThanOrEqual(reason.bottom);
    expect(box.getBoundingClientRect().right).toBeLessThan(name.left);
    host.remove();
    mountRows({ id: "a", label: "Gone", error: "Confirm it." }, fullSize);
    const alone = host.querySelector(".name")!.getBoundingClientRect();
    const errorAlone = host.querySelector("small.error")!.getBoundingClientRect();
    expect(errorAlone.left).toBe(alone.left);
    expect(errorAlone.top).toBeGreaterThanOrEqual(alone.bottom);
  },
);

it("names a row's reason and error after the list when it has no id prefix", () => {
  host = document.createElement("div");
  document.body.append(host);
  render(
    tickListRows({
      name: "drink",
      rows: [{ id: "barrel", label: "Barrel Gin", description: "Sold out", error: "Pick one." }],
      getSelected: () => new Set(),
      change: () => {},
    }),
    host,
  );
  expect(host.querySelector("input")!.getAttribute("aria-describedby")).toBe(
    "drink-barrel-description drink-barrel-error",
  );
  expect(host.querySelector("small.error")!.id).toBe("drink-barrel-error");
});

it("leaves a caller's own error line outside the rows alone", () => {
  mountRows({ id: "a", label: "Gone", error: "Confirm it." });
  host.style.setProperty("--wt-color-danger", "rgb(21, 22, 23)");
  const outside = document.createElement("p");
  outside.className = "error";
  outside.textContent = "Request unsuccessful, please try again.";
  host.append(outside);
  expect(getComputedStyle(host.querySelector("small.error")!).color).toBe("rgb(21, 22, 23)");
  expect(getComputedStyle(outside).color).not.toBe("rgb(21, 22, 23)");
  expect(getComputedStyle(outside).marginTop).not.toBe(
    getComputedStyle(host.querySelector("small.error")!).marginTop,
  );
});

it("an empty id prefix names the box by its row id alone", () => {
  host = document.createElement("div");
  document.body.append(host);
  render(
    html`<fieldset class="tick-list">
      <legend>Confirm</legend>
      ${tickListRows({
        name: "acknowledge",
        inputIdPrefix: "",
        rows: [{ id: "acknowledge", label: "I confirm", description: "Why", error: "Tick it." }],
        getSelected: () => new Set(),
        change: () => {},
      })}
    </fieldset>`,
    host,
  );
  const box = host.querySelector<HTMLInputElement>("input")!;
  expect(box.id).toBe("acknowledge");
  expect(box.dataset.test).toBe("acknowledge");
  expect(box.getAttribute("aria-describedby")).toBe("acknowledge-description acknowledge-error");
  expect(host.querySelector("small.error")!.id).toBe("acknowledge-error");
  expect(host.querySelector("small:not(.error)")!.id).toBe("acknowledge-description");
});

it("a tick group names no group, so its one tick's sentence is read once", () => {
  host = document.createElement("div");
  document.body.append(host);
  render(
    tickGroup({
      name: "acknowledge",
      inputIdPrefix: "",
      rows: [{ id: "acknowledge", label: "I confirm", required: true }],
      getSelected: () => new Set(),
      change: () => {},
    }),
    host,
  );
  const group = host.querySelector(".tick-list.tick-list-full-size")!;
  expect(group).not.toBeNull();
  expect(host.querySelector("fieldset, legend, [aria-label], [aria-labelledby]")).toBeNull();
  expect(group.textContent!.match(/I confirm/g)).toHaveLength(1);
  expect(group.querySelector<HTMLInputElement>("input")!.id).toBe("acknowledge");
});

it("a tick group draws its row where a full-size fieldset with a hidden legend does", () => {
  const tick = { id: "gone", label: "Gone", description: "Why", required: true, error: "Tick it." };
  const fieldsetBox = mountRows(tick, true).closest("li")!.getBoundingClientRect();
  host.remove();
  host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  render(
    html`<style>
        ${tickListStyles.cssText}
      </style>
      ${tickGroup({
        name: "old-server-gone",
        inputIdPrefix: "old-box-",
        rows: [tick],
        getSelected: () => new Set(),
        change: () => {},
      })}`,
    host,
  );
  const groupBox = host.querySelector("li")!.getBoundingClientRect();
  expect(groupBox.toJSON()).toEqual(fieldsetBox.toJSON());
});

function mountFullSizeRows(rows: Parameters<typeof tickListRows>[0]["rows"]) {
  host = document.createElement("div");
  host.style.inlineSize = "390px";
  document.body.append(host);
  applyTokens(host);
  render(
    html`<style>
        ${tickListStyles.cssText}
      </style>
      <fieldset class="tick-list tick-list-full-size">
        <legend>Before you restore</legend>
        ${tickListRows({
          name: "before",
          inputIdPrefix: "before-",
          rows,
          getSelected: () => new Set(),
          change: () => {},
        })}
      </fieldset>`,
    host,
  );
  const gap = Number.parseFloat(getComputedStyle(host).getPropertyValue("--wt-space-4"));
  const items = [...host.querySelectorAll("li")].map((li) => li.getBoundingClientRect());
  return { gap, items };
}

it("sets a full-size row with a reason or an error apart from the next row", () => {
  const { gap, items } = mountFullSizeRows([
    { id: "newer", label: "No other box has newer sales.", description: "A spare may have them." },
    { id: "off", label: "The old box is off.", required: true, error: "Confirm it is off." },
    { id: "alone", label: "Nobody else is restoring.", description: "Two invoices could clash." },
  ]);
  expect(gap).toBe(16);
  expect(items[1]!.top - items[0]!.bottom).toBeCloseTo(gap, 0);
  expect(items[2]!.top - items[1]!.bottom).toBeCloseTo(gap, 0);
});

it("keeps one-line full-size rows touching, as before", () => {
  const { items } = mountFullSizeRows([
    { id: "a", label: "Print a copy" },
    { id: "b", label: "Email a copy" },
  ]);
  expect(items[1]!.top).toBe(items[0]!.bottom);
});
