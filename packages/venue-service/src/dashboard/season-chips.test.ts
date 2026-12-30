import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens, captureAppLinks, setHelpMode } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { SeasonChips, SeasonChip } from "./season-chips.js";
import { SEASON_TINT_TOKENS } from "./season-tint.js";
import "./season-chips.js";

const winter: SeasonChip = {
  id: "w",
  name: "Winter",
  startsOn: "12-01",
  lastDay: "02-29",
  colour: "blue",
};
const spring: SeasonChip = {
  id: "sp",
  name: "Spring",
  startsOn: "03-01",
  lastDay: "05-31",
  colour: "green",
};
const summer: SeasonChip = {
  id: "su",
  name: "Summer",
  startsOn: "06-01",
  lastDay: "08-31",
  colour: "amber",
};
const autumn: SeasonChip = {
  id: "a",
  name: "Autumn",
  startsOn: "09-01",
  lastDay: "11-30",
  colour: "orange",
};
const four: SeasonChip[] = [spring, summer, autumn, winter];

let el: SeasonChips;
beforeEach(() => setLocale("en"));
afterEach(() => {
  el?.remove();
  setLocale("en");
});

function createChips() {
  el = document.createElement("season-chips");
  el.editHref = (id: string) => "/edit/" + id;
  el.weekHref = (id: string) => "/weeks/" + id;
}

async function mount(seasons: SeasonChip[] = four) {
  createChips();
  el.seasons = seasons;
  applyTokens(el);
  document.body.append(el);
  await el.updateComplete;
}
const chips = () => [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-season]")];

it("keeps a 44-pixel target for the season menu, read-only week and Add season", async () => {
  await mount();
  const menu = chips()[0]!.querySelector("wt-row-actions")!;
  await menu.updateComplete;
  const checkTarget = (button: HTMLElement) => {
    const { width, height } = button.getBoundingClientRect();
    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);
  };
  const managed = menu.shadowRoot!.querySelector("button")!;
  checkTarget(managed);
  const managedRadius = getComputedStyle(managed).borderTopLeftRadius;
  const managedChipHeight = chips()[0]!.getBoundingClientRect().height;
  checkTarget(el.shadowRoot!.querySelector<HTMLButtonElement>(".add")!);
  el.readOnly = true;
  await el.updateComplete;
  const viewer = chips()[0]!.querySelector<HTMLAnchorElement>("a[href]")!;
  checkTarget(viewer);
  expect(chips()[0]!.getBoundingClientRect().height).toBe(managedChipHeight);
  expect(getComputedStyle(viewer).borderTopLeftRadius).toBe(managedRadius);
});

it("labels each chip from the server's last day and tints it by its season's stored colour", async () => {
  const fifth: SeasonChip = {
    id: "x",
    name: "Late summer",
    startsOn: "08-01",
    lastDay: "08-31",
    colour: "teal",
  };
  await mount([spring, summer, { ...fifth }, autumn, winter]);
  expect(
    chips().map((chip) => (chip.querySelector('[slot="trigger"]') ?? chip).textContent!.trim()),
  ).toEqual([
    "Spring · 1 Mar – 31 May",
    "Summer · 1 Jun – 31 Aug",
    "Late summer · 1 Aug – 31 Aug",
    "Autumn · 1 Sep – 30 Nov",
    "Winter · 1 Dec – 29 Feb",
  ]);
  expect(chips().map((chip) => chip.dataset.tint)).toEqual([
    "green",
    "amber",
    "teal",
    "orange",
    "blue",
  ]);
  expect(el.shadowRoot!.querySelector("[data-test=season-edit]")!.checkVisibility()).toBe(false);
});

it("paints each chip with its season's stored colour", async () => {
  await mount();
  const probe = (value: string) => {
    const span = document.createElement("span");
    span.style.color = value;
    el.shadowRoot!.append(span);
    const read = getComputedStyle(span).color;
    span.remove();
    return read;
  };
  for (const [chip, season] of chips().map((chip, index) => [chip, four[index]!] as const)) {
    const { tint, onTint, line } = SEASON_TINT_TOKENS[season.colour];
    const painted = getComputedStyle(chip);
    expect([painted.backgroundColor, painted.color, painted.borderTopColor], season.name).toEqual([
      probe(tint),
      probe(onTint),
      probe(line),
    ]);
  }
  expect(new Set(chips().map((chip) => getComputedStyle(chip).backgroundColor)).size).toBe(
    new Set(four.map(({ colour }) => colour)).size,
  );
});

it("read-only chips offer their weeks and nothing else", async () => {
  await mount();
  el.readOnly = true;
  await el.updateComplete;
  expect(chips().map((chip) => chip.tagName)).toEqual(["SPAN", "SPAN", "SPAN", "SPAN"]);
  expect(
    [...el.shadowRoot!.querySelectorAll("button, wt-button, a")].map(
      (button) => (button as HTMLElement).dataset.test,
    ),
  ).toEqual(["season-week", "season-week", "season-week", "season-week"]);
  expect(el.shadowRoot!.textContent).not.toContain("✎");
});

async function openMenu(index: number) {
  const menu = chips()[index]!.querySelector("wt-row-actions")!;
  expect(menu, "a manager's chip opens its menu").not.toBeNull();
  await menu.updateComplete;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  await userEvent.click(trigger);
  return { menu, trigger };
}

it("offers the season actions in order and closes on Escape", async () => {
  await mount();
  const { menu, trigger } = await openMenu(3);
  expect(trigger.getAttribute("aria-label")).toBe("Winter · 1 Dec – 29 Feb, options");
  expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
  const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(chips()[3]!);
  expect(outlineStyle).toBe("solid");
  expect(parseFloat(outlineWidth) + parseFloat(outlineOffset)).toBeLessThanOrEqual(0);
  expect(
    [...menu.querySelectorAll("a, button")].map((button) => button.textContent!.trim()),
  ).toEqual(["Set hours", "Edit name, colour and dates", "Delete Winter…"]);
  await userEvent.keyboard("{Escape}");
  expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  expect(menu.shadowRoot!.activeElement).toBe(trigger);
});

it("links Edit to the chosen season and restores focus on activation", async () => {
  await mount();
  const { menu, trigger } = await openMenu(3);
  const link = menu.querySelector<HTMLAnchorElement>("a[data-test=season-edit]");
  expect(link?.getAttribute("href")).toBe("/edit/w");
  const asked: Event[] = [];
  el.addEventListener("season-edit", (event) => asked.push(event));
  await userEvent.click(link!);
  expect(asked).toHaveLength(1);
  expect(menu.shadowRoot!.activeElement).toBe(trigger);
});

it.each([false, true])(
  "leaves Ctrl-click to the browser and opens once on Enter (read-only %s)",
  async (readOnly) => {
    await mount();
    el.readOnly = readOnly;
    await el.updateComplete;
    const actions = readOnly ? undefined : await openMenu(3);
    const link = chips()[3]!.querySelector<HTMLAnchorElement>("a[data-test=season-week][href]")!;
    expect(link.getAttribute("href")).toBe("/weeks/w");
    const release = captureAppLinks(el, () => true);
    const asked: Event[] = [];
    el.addEventListener("season-week-open", (event) => asked.push(event));
    let native = false;
    link.addEventListener(
      "click",
      (event) => {
        native = !event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    link.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey: true }),
    );
    expect(native).toBe(true);
    expect(asked).toHaveLength(0);
    if (actions) {
      await expect.poll(() => actions.menu.shadowRoot!.activeElement).toBe(actions.trigger);
      await openMenu(3);
    }
    link.focus();
    await userEvent.keyboard("{Enter}");
    release();
    expect(asked).toHaveLength(1);
    if (actions)
      await expect.poll(() => actions.menu.shadowRoot!.activeElement).toBe(actions.trigger);
  },
);

it("asks for the season's week when Set hours is chosen", async () => {
  await mount();
  const asked: unknown[] = [];
  el.addEventListener("season-week-open", (event) => asked.push((event as CustomEvent).detail));
  const { menu } = await openMenu(3);
  await userEvent.click(menu.querySelector<HTMLElement>("[data-test=season-week]")!);
  expect(asked).toEqual([{ seasonId: "w" }]);
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
});

it("explains why the last season cannot be deleted and blocks keyboard activation", async () => {
  await mount([winter]);
  const deleted: Event[] = [];
  el.addEventListener("season-delete", (event) => deleted.push(event));
  const { menu } = await openMenu(0);
  const button = menu.querySelector<HTMLButtonElement>("[data-test=season-delete]")!;
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(
    el.shadowRoot!.getElementById(button.getAttribute("aria-describedby")!)!.textContent?.trim(),
  ).toBe("A venue needs at least one season.");
  button.focus();
  expect(el.shadowRoot!.activeElement).toBe(button);
  await userEvent.keyboard("{Enter}");
  expect(deleted).toEqual([]);
  expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
});

it("names the chip's options in Spanish, starting with what it shows", async () => {
  setLocale("es");
  await mount();
  const { trigger } = await openMenu(3);
  const shown = chips()[3]!.querySelector('[slot="trigger"]')!.textContent!.trim();
  expect(shown).toMatch(/^Winter · /);
  expect(trigger.getAttribute("aria-label")).toBe(`${shown}, opciones`);
});

it("read-only, a chip's name still asks for its week, named as showing it", async () => {
  await mount();
  el.readOnly = true;
  await el.updateComplete;
  const asked: CustomEvent<{ seasonId: string }>[] = [];
  document.body.addEventListener("season-week-open", (event) =>
    asked.push(event as CustomEvent<{ seasonId: string }>),
  );
  const week = chips()[3]!.querySelector<HTMLElement>("[data-test=season-week]")!;
  expect(week.textContent!.trim()).toBe("Winter · 1 Dec – 29 Feb");
  expect(week.getAttribute("aria-label")).toBe("Winter · 1 Dec – 29 Feb, show the standard week");
  expect(chips()[3]!.querySelector("[data-test=season-edit]")).toBeNull();
  week.click();
  await el.updateComplete;
  expect(asked.map((event) => event.detail)).toEqual([{ seasonId: "w" }]);
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
});

it("links managers to the seasons guide beside the chips", async () => {
  await mount();
  const tip = el.shadowRoot!.querySelector("wt-help-tooltip");
  expect(tip?.getAttribute("mode")).toBe("help-mode");
  expect(tip?.getAttribute("guide-href")).toBe("/help/en/opening-hours#seasons");
  el.readOnly = true;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-help-tooltip")).toBeNull();
});

it("as a key only, draws each chip's name and dates with no button to press", async () => {
  createChips();
  el.seasons = four;
  el.keyOnly = true;
  document.body.append(el);
  await el.updateComplete;
  const asked: Event[] = [];
  document.body.addEventListener("season-week-open", (event) => asked.push(event));
  expect(chips().map((chip) => chip.textContent!.trim())).toEqual([
    "Spring · 1 Mar – 31 May",
    "Summer · 1 Jun – 31 Aug",
    "Autumn · 1 Sep – 30 Nov",
    "Winter · 1 Dec – 29 Feb",
  ]);
  expect(chips()[3]!.dataset.tint).toBeTruthy();
  expect(el.shadowRoot!.querySelectorAll("button, wt-button, a")).toHaveLength(0);
  chips()[3]!.click();
  await el.updateComplete;
  expect(asked).toEqual([]);
});

it("lays out Add season and the slotted control after the chips when there is room", async () => {
  createChips();
  el.seasons = [spring, winter];
  const extra = document.createElement("button");
  extra.textContent = "Periods…";
  el.style.inlineSize = "max-content";
  el.append(extra);
  applyTokens(el);
  document.body.append(el);
  await el.updateComplete;
  for (const chip of chips()) await chip.querySelector("wt-row-actions")!.updateComplete;
  const add = el.shadowRoot!.querySelector("[data-test=add-season]")!;
  expect(add.textContent!.trim()).toBe("+ Add season");
  el.style.setProperty("--wt-color-field-line", "rgb(90, 100, 110)");
  expect(getComputedStyle(add).borderTopColor).toBe("rgb(90, 100, 110)");
  const last = chips()[1]!.getBoundingClientRect();
  const addBox = add.getBoundingClientRect();
  expect(addBox.left).toBeGreaterThanOrEqual(last.right);
  const box = extra.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.left).toBeGreaterThanOrEqual(addBox.right);
  expect(box.top).toBeLessThan(last.bottom);
  expect(box.bottom).toBeGreaterThan(last.top);
});

it("as a key only, still draws slotted content after the chips", async () => {
  createChips();
  el.seasons = [spring, winter];
  el.keyOnly = true;
  const extra = document.createElement("span");
  extra.textContent = "after";
  el.append(extra);
  document.body.append(el);
  await el.updateComplete;
  const last = chips()[1]!.getBoundingClientRect();
  const box = extra.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.left).toBeGreaterThanOrEqual(last.right);
  expect(box.top).toBeLessThan(last.bottom);
});

it("A702 wraps a season name that is one long word inside a narrow space, as a button and as a key", async () => {
  const longWord: SeasonChip = { ...winter, name: "Supercalifragilisticexpialidocious".repeat(2) };
  for (const keyOnly of [false, true]) {
    const box = document.createElement("div");
    box.style.width = "160px";
    document.body.append(box);
    createChips();
    el.seasons = [longWord];
    el.keyOnly = keyOnly;
    applyTokens(el);
    box.append(el);
    await el.updateComplete;
    const chip = chips()[0]!;
    expect(chip.getBoundingClientRect().right, `keyOnly=${keyOnly}`).toBeLessThanOrEqual(
      box.getBoundingClientRect().right + 1,
    );
    expect(chip.scrollWidth, `keyOnly=${keyOnly}`).toBeLessThanOrEqual(chip.clientWidth);
    if (!keyOnly) {
      await chip.querySelector("wt-row-actions")!.updateComplete;
      const button = chip.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!;
      expect(button!.scrollWidth).toBeLessThanOrEqual(button!.clientWidth);
    }
    box.remove();
  }
});

it("keeps every season and Add on one scrolling phone row starting at the current season", async () => {
  const size = [innerWidth, innerHeight] as const;
  await page.viewport(390, 844);
  try {
    createChips();
    el.seasons = four;
    el.currentSeason = summer.id;
    el.style.width = "360px";
    applyTokens(el);
    document.body.append(el);
    await el.updateComplete;
    const row = el.shadowRoot!.querySelector<HTMLElement>(".row")!;
    const add = row.querySelector<HTMLElement>("[data-test=add-season]")!;
    expect(chips().map((chip) => chip.dataset.season)).toEqual(["su", "a", "w", "sp"]);
    const current = chips()[0]!.getBoundingClientRect();
    expect(current.left).toBeCloseTo(el.getBoundingClientRect().left, 0);
    expect(row.querySelector(".spoken")!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    await expect.poll(() => row.dataset.overflow).toBe("end");
    expect(current.right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
    for (const item of [...chips(), add]) {
      const rect = item.getBoundingClientRect();
      expect(rect.top + rect.height / 2).toBe(current.top + current.height / 2);
    }
    expect(row.scrollWidth).toBeGreaterThan(row.clientWidth);
    row.scrollLeft = row.scrollWidth;
    await expect.poll(() => row.dataset.overflow).toBe("start");
    expect(add.getBoundingClientRect().right).toBeLessThanOrEqual(
      el.getBoundingClientRect().right + 1,
    );
    el.requestUpdate();
    await el.updateComplete;
    expect(add.getBoundingClientRect().right).toBeLessThanOrEqual(
      el.getBoundingClientRect().right + 1,
    );
    row.scrollLeft = 0;
    setHelpMode(true);
    const tip = row.querySelector("wt-help-tooltip")!;
    await tip.updateComplete;
    expect(tip.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(tip.getBoundingClientRect().right).toBeLessThanOrEqual(
      chips()[0]!.getBoundingClientRect().left,
    );
  } finally {
    setHelpMode(false);
    await page.viewport(...size);
  }
});
