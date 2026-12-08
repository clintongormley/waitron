import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fieldLabelState } from "@waitron/ui-core/field-styles";
import { fontSizes } from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { cleanup, host, mount, textLines } from "../test-helpers.js";
import { focusFirstInvalid } from "../interactive.js";
import "./wt-colour-chooser.js";
import "./wt-input.js";
import "./wt-modal.js";
import type { ColourChoice, WtColourChooser } from "./wt-colour-chooser.js";

afterEach(cleanup);

const CHOICES: readonly ColourChoice[] = [
  { value: "red", label: "Red", fill: "var(--wt-color-palette-red)", usedBy: ["Waiter"] },
  { value: "amber", label: "Amber", fill: "var(--wt-color-palette-amber)" },
  { value: "grey", label: "Grey", fill: "var(--wt-color-palette-grey)" },
  {
    value: "blue",
    label: "Blue",
    fill: "var(--wt-color-palette-blue)",
    usedBy: ["Runner", "Cook"],
  },
  { value: "green", label: "Green", fill: "var(--wt-color-palette-green)" },
  { value: "purple", label: "Purple", fill: "var(--wt-color-palette-purple)" },
];

/** A usage list wider than a row can show. */
const CHOICES_USED_BY_MANY: readonly ColourChoice[] = CHOICES.map((choice) => ({
  ...choice,
  usedBy: Array.from(
    { length: 10 },
    (_, i) => `Restaurant department number ${i} with a long name`,
  ),
}));

const SIXTEEN_NAMES: readonly [string, string, string][] = [
  ["red", "Red", "Rojo"],
  ["orange", "Orange", "Naranja"],
  ["amber", "Amber", "Ámbar"],
  ["yellow", "Yellow", "Amarillo"],
  ["lime", "Lime", "Lima"],
  ["green", "Green", "Verde"],
  ["teal", "Teal", "Turquesa"],
  ["cyan", "Cyan", "Cian"],
  ["sky", "Sky", "Celeste"],
  ["blue", "Blue", "Azul"],
  ["indigo", "Indigo", "Índigo"],
  ["purple", "Purple", "Morado"],
  ["magenta", "Magenta", "Magenta"],
  ["pink", "Pink", "Rosa"],
  ["brown", "Brown", "Marrón"],
  ["grey", "Grey", "Gris"],
];

const SIXTEEN_USED_BY = {
  en: { amber: ["Lunch", "Bar"], red: ["Dinner"] },
  es: { amber: ["Comida", "Bar"], red: ["Cena"] },
} as const;

function sixteen(language: "en" | "es"): ColourChoice[] {
  const usedBy: Partial<Record<string, readonly string[]>> = SIXTEEN_USED_BY[language];
  return SIXTEEN_NAMES.map(([value, en, es]) => ({
    value,
    label: language === "en" ? en : es,
    fill: `var(--wt-color-palette-${value})`,
    ...(usedBy[value] ? { usedBy: usedBy[value] } : {}),
  }));
}

/** The sixteen, in the mock-up's 398px dialog field, at most the window's width. */
async function mountSixteen(choices: readonly ColourChoice[] = sixteen("en"), value = "blue") {
  const mounted = await mountChooser(`name="colour" label="Colour" value="${value}"`);
  mounted.el.style.cssText = "width: 398px; max-width: 100%";
  mounted.el.choices = choices;
  await mounted.el.updateComplete;
  return mounted;
}

function columns(el: WtColourChooser): number {
  const group = el.shadowRoot!.querySelector<HTMLElement>('[role="radiogroup"]')!;
  return getComputedStyle(group).gridTemplateColumns.split(" ").length;
}

function nameLines(tile: HTMLElement): number {
  return textLines(tile.querySelector(".colour-name")!).length;
}

function expectNamesOnOneLine(tiles: HTMLElement[]): void {
  for (const tile of tiles) expect(nameLines(tile), tile.dataset.value).toBe(1);
}

async function atViewport(width: number, height: number, body: () => Promise<void>) {
  const [oldWidth, oldHeight] = [innerWidth, innerHeight];
  await page.viewport(width, height);
  try {
    expect(window.innerWidth).toBe(width);
    await body();
  } finally {
    await page.viewport(oldWidth, oldHeight);
  }
}

async function mountChooser(attributes = 'name="colour" label="Colour" value="blue"') {
  host?.remove();
  const el = (await mount(
    `<wt-colour-chooser ${attributes}></wt-colour-chooser>`,
  )) as WtColourChooser;
  host.classList.add("colour-chooser-fixture");
  host.insertAdjacentHTML(
    "beforeend",
    "<style>@media (max-width: 48rem) { .colour-chooser-fixture { --wt-colour-chooser-single-column: 1; } }</style>",
  );
  el.choices = CHOICES;
  await el.updateComplete;
  return { el, ...parts(el) };
}

function parts(el: WtColourChooser) {
  const root = el.shadowRoot!;
  return {
    root,
    field: root.querySelector<HTMLElement>(".field")!,
    label: root.querySelector<HTMLLabelElement>("label.field-label")!,
    trigger: root.querySelector<HTMLButtonElement>("button.trigger")!,
    panel: root.querySelector<HTMLElement>("[popover]")!,
    tiles: () => [...root.querySelectorAll<HTMLButtonElement>('[popover] [role="radio"]')],
    tile: (value: string) =>
      root.querySelector<HTMLButtonElement>(`[popover] [role="radio"][data-value="${value}"]`)!,
  };
}

async function openByClick(el: WtColourChooser) {
  const { trigger, panel } = parts(el);
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
}

describe("the field", () => {
  test("shows the label, and a trigger named by the label and then the chosen colour", async () => {
    const { label, trigger } = await mountChooser();
    expect(label.querySelector(".field-label-text")!.textContent).toBe("Colour");
    expect(label.id).not.toBe("");
    expect(trigger.id).not.toBe("");
    expect(trigger.getAttribute("name")).toBe("colour");
    expect(trigger.getAttribute("type")).toBe("button");
    expect(trigger.textContent).toContain("Blue");
    const swatch = trigger.querySelector<HTMLElement>('[part="swatch"]')!;
    expect(swatch).not.toBeNull();
    expect(swatch.style.getPropertyValue("--swatch-fill")).toBe("var(--wt-color-palette-blue)");
    const value = trigger.querySelector<HTMLElement>(".value")!;
    expect(trigger.getAttribute("aria-labelledby")).toBe(`${label.id} ${value.id}`);
    expect(trigger.hasAttribute("for")).toBe(false);
    expect(label.hasAttribute("for")).toBe(false);
    const named = page.getByRole("combobox", { name: "Colour Blue", exact: true });
    await expect.element(named).toBeInTheDocument();
    expect(named.element()).toBe(trigger);
  });

  test("shows the followed colour and offers an empty square for No colour", async () => {
    const { el, trigger, tile } = await mountChooser('label="Colour" value="follow"');
    el.style.setProperty("--wt-color-palette-teal", "rgb(3, 92, 83)");
    el.choices = [
      {
        value: "follow",
        label: "Follow",
        selectedLabel: "Teal inherited",
        inherited: true,
        fill: "var(--wt-color-palette-teal)",
      },
      { value: "", label: "No colour" },
    ];
    await el.updateComplete;
    expect(trigger.querySelector(".value")!.textContent).toBe("Teal inherited");
    expect(trigger.querySelector('wt-icon[name="inherit"]')).not.toBeNull();
    expect(getComputedStyle(trigger.querySelector('[part="swatch"]')!).backgroundColor).toBe(
      "rgb(3, 92, 83)",
    );

    await openByClick(el);
    expect(tile("follow").querySelector('wt-icon[name="inherit"]')).not.toBeNull();
    expect(tile("follow").getAttribute("aria-checked")).toBe("true");
    const labelLeft = (value: string) =>
      tile(value).querySelector(".colour-name")!.getBoundingClientRect().left;
    expect(labelLeft("follow")).toBeCloseTo(labelLeft(""), 0);
    const noColour = tile("").querySelector('[part="swatch"]')!;
    expect(getComputedStyle(noColour).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(tile("").getAttribute("aria-label")).toBe("No colour");
  });

  test("a named chooser uses its name as the trigger's id; an unnamed one gets a generated id", async () => {
    const named = await mountChooser('name="colour" label="Colour" value="blue"');
    expect(named.trigger.id).toBe("colour");
    expect(named.trigger.getAttribute("aria-labelledby")).toBe(
      `${named.label.id} ${named.trigger.querySelector(".value")!.id}`,
    );
    const unnamed = await mountChooser('label="Colour" value="blue"');
    expect(unnamed.trigger.id).toMatch(/^wt-colour-chooser-trigger-\d+$/);
    expect(unnamed.trigger.hasAttribute("name")).toBe(false);
    expect(unnamed.trigger.getAttribute("aria-labelledby")).toBe(
      `${unnamed.label.id} ${unnamed.trigger.querySelector(".value")!.id}`,
    );
  });

  test("required draws the star; without it there is none", async () => {
    const required = await mountChooser('label="Colour" value="blue" required');
    const star = required.label.querySelector("[data-required]")!;
    expect(star.textContent).toBe("*");
    expect(star.getAttribute("aria-hidden")).toBe("true");
    const plain = await mountChooser('label="Colour" value="blue"');
    expect(plain.label.querySelector("[data-required]")).toBeNull();
  });

  test("the trigger is a combobox that says it is required only when it is, and opens a dialog", async () => {
    const required = await mountChooser('label="Colour" value="blue" required');
    expect(required.trigger.getAttribute("role")).toBe("combobox");
    expect(required.trigger.getAttribute("aria-required")).toBe("true");
    expect(required.trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(required.panel.getAttribute("role")).toBe("dialog");
    expect(required.panel.getAttribute("aria-labelledby")).toBe(required.label.id);
    required.el.required = false;
    await required.el.updateComplete;
    expect(required.trigger.hasAttribute("aria-required")).toBe(false);
  });

  test("hide-label draws no label and no asterisk, keeps the trigger named by its label and colour, and makes the field compact", async () => {
    const shown = await mountChooser('label="Colour" required value="blue"');
    const shownHeight = shown.field.getBoundingClientRect().height;
    const { el, root, field, label, trigger, panel, tile } = await mountChooser(
      'label="Colour" hide-label required value="blue"',
    );
    expect(el.hideLabel).toBe(true);
    const box = label.getBoundingClientRect();
    expect(box.width).toBeLessThanOrEqual(1);
    expect(box.height).toBeLessThanOrEqual(1);
    expect(root.querySelector("[data-required]")).toBeNull();
    expect(field.textContent).not.toContain("*");
    const names = trigger
      .getAttribute("aria-labelledby")!
      .split(" ")
      .map((id) => root.getElementById(id)!.textContent!.trim());
    expect(names).toEqual(["Colour", "Blue"]);
    const named = page.getByRole("combobox", { name: "Colour Blue", exact: true });
    expect(named.element()).toBe(trigger);
    expect(field.getBoundingClientRect().height).toBeLessThan(shownHeight);
    const changes: unknown[] = [];
    el.addEventListener("wt-change", (event) => changes.push((event as CustomEvent).detail));
    await openByClick(el);
    await userEvent.click(tile("green"));
    expect(changes).toEqual([{ value: "green" }]);
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
  });

  test("the label floats while a choice matches value", async () => {
    const { field } = await mountChooser();
    expect(field.dataset.label).toBe(fieldLabelState({ value: "Blue", hint: "", placeholder: "" }));
    expect(field.dataset.label).toBe("float");
  });

  test("draws its labels and chosen colour at a text field's sizes for each", async () => {
    const chosen = await mountChooser();
    host.insertAdjacentHTML(
      "beforeend",
      '<wt-colour-chooser label="Colour"></wt-colour-chooser>' +
        '<wt-input label="Name"></wt-input><wt-input label="Name" value="Ana"></wt-input>',
    );
    const empty = host.querySelector<WtColourChooser>("wt-colour-chooser:not([value])")!;
    empty.choices = CHOICES;
    type Input = HTMLElement & { updateComplete: Promise<unknown> };
    const [emptyInput, filledInput] = [...host.querySelectorAll<Input>("wt-input")];
    await Promise.all([
      empty.updateComplete,
      emptyInput!.updateComplete,
      filledInput!.updateComplete,
    ]);
    expect(emptyInput!.shadowRoot!.querySelector(".field")!.getAttribute("data-label")).toBe(
      "rest",
    );
    expect(parts(empty).field.dataset.label).toBe("rest");
    const size = (el: Element) => getComputedStyle(el).fontSize;
    const sizes = () => ({
      restingLabel: size(parts(empty).label),
      floatedLabel: size(chosen.label),
      value: size(chosen.trigger.querySelector(".value")!),
    });
    const expected = () => ({
      restingLabel: size(emptyInput!.shadowRoot!.querySelector(".field-label")!),
      floatedLabel: size(filledInput!.shadowRoot!.querySelector(".field-label")!),
      value: size(filledInput!.shadowRoot!.querySelector("input")!),
    });
    expect(expected()).toMatchObject({ restingLabel: "14px", value: "14px" });
    expect(sizes()).toEqual(expected());
    host.style.setProperty("--wt-font-size-md", "17px");
    for (const field of [filledInput!, chosen.el]) {
      field.style.setProperty("--wt-text-control-font-size", "19px");
    }
    expect(expected()).toMatchObject({ restingLabel: "17px", value: "19px" });
    expect(sizes()).toEqual(expected());
  });

  const middle = (part: Element) => {
    const box = part.getBoundingClientRect();
    return box.top + box.height / 2;
  };

  test("an empty chooser's chevron is centred on the box with its resting label, and a filled one's on its colour", async () => {
    const empty = await mountChooser('label="Colour"');
    host.insertAdjacentHTML(
      "beforeend",
      '<wt-colour-chooser label="Colour" value="blue"></wt-colour-chooser>',
    );
    const filled = host.querySelector<WtColourChooser>("wt-colour-chooser[value]")!;
    filled.choices = CHOICES;
    await filled.updateComplete;
    const chevron = (el: WtColourChooser) => el.shadowRoot!.querySelector(".chevron")!;
    expect(empty.field.dataset.label).toBe("rest");
    expect(Math.abs(middle(chevron(empty.el)) - middle(empty.field))).toBeLessThanOrEqual(1);
    expect(Math.abs(middle(chevron(empty.el)) - middle(empty.label))).toBeLessThanOrEqual(1);
    const f = parts(filled);
    const value = f.trigger.querySelector(".value")!;
    expect(Math.abs(middle(chevron(filled)) - middle(value))).toBeLessThanOrEqual(1);
    expect(middle(chevron(filled))).toBeGreaterThan(middle(f.field) + 4);
  });

  for (const scale of [100, 130] as const) {
    test(`at ${scale}% text it keeps one height at rest, focused and chosen, with its resting chevron centred`, async () => {
      const { el, field, label, trigger } = await mountChooser('label="Colour"');
      for (const [name, size] of Object.entries(fontSizes(scale, WAITRON_DEFAULTS)))
        host.style.setProperty(name, size);
      const chevron = el.shadowRoot!.querySelector(".chevron")!;
      expect(getComputedStyle(trigger.querySelector(".value")!).fontSize).toBe(
        scale === 100 ? "14px" : "18px",
      );
      expect(field.dataset.label).toBe("rest");
      const resting = field.getBoundingClientRect().height;
      expect(Math.abs(middle(chevron) - middle(field))).toBeLessThanOrEqual(1);
      expect(Math.abs(middle(chevron) - middle(label))).toBeLessThanOrEqual(1);
      trigger.focus();
      expect(field.matches(":focus-within")).toBe(true);
      const focused = field.getBoundingClientRect().height;
      trigger.blur();
      el.value = "blue";
      await el.updateComplete;
      expect(field.dataset.label).toBe("float");
      expect({ focused, chosen: field.getBoundingClientRect().height }).toEqual({
        focused: resting,
        chosen: resting,
      });
    });
  }
});

describe("a value that is in no choice", () => {
  test("shows no name and no square, rests the label, and the first tile is the tab stop", async () => {
    const { el, field, trigger, tiles } = await mountChooser(
      'name="colour" label="Colour" value="pink"',
    );
    expect(trigger.querySelector('[part="swatch"]')).toBeNull();
    for (const choice of CHOICES) expect(trigger.textContent).not.toContain(choice.label);
    expect(field.dataset.label).toBe(fieldLabelState({ value: "", hint: "", placeholder: "" }));
    expect(field.dataset.label).toBe("rest");
    await openByClick(el);
    const zero = tiles().filter((tile) => tile.getAttribute("tabindex") === "0");
    expect(zero).toEqual([tiles()[0]]);
    expect(tiles().filter((tile) => tile.getAttribute("aria-checked") === "true")).toEqual([]);
  });
});

describe("opening", () => {
  test("a click opens the panel, expands the trigger and focuses the checked tile", async () => {
    const { el, root, trigger, panel, tiles, tile } = await mountChooser();
    expect(panel.matches(":popover-open")).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-controls")).toBe(panel.id);
    await openByClick(el);
    await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
    expect(root.activeElement).toBe(tile("blue"));
    expect(tile("blue").getAttribute("aria-checked")).toBe("true");
    expect(tile("blue").getAttribute("tabindex")).toBe("0");
    expect(tiles().filter((t) => t.getAttribute("tabindex") === "0")).toHaveLength(1);
    expect(tiles().map((t) => t.dataset.value)).toEqual(CHOICES.map((choice) => choice.value));
    expect(tiles().every((t) => t.getAttribute("type") === "button")).toBe(true);
    await expect
      .element(page.getByRole("radiogroup", { name: "Colour", exact: true }))
      .toBeVisible();
  });

  test("the radio group is required when the field is", async () => {
    const plain = await mountChooser();
    expect(plain.panel.querySelector('[role="radiogroup"]')!.getAttribute("aria-required")).toBe(
      "false",
    );
    const required = await mountChooser('label="Colour" value="blue" required');
    expect(required.panel.querySelector('[role="radiogroup"]')!.getAttribute("aria-required")).toBe(
      "true",
    );
  });

  test("show() opens and hide() closes", async () => {
    const { el, panel } = await mountChooser();
    el.show();
    expect(panel.matches(":popover-open")).toBe(true);
    el.show();
    expect(panel.matches(":popover-open")).toBe(true);
    el.hide();
    expect(panel.matches(":popover-open")).toBe(false);
    el.hide();
    expect(panel.matches(":popover-open")).toBe(false);
  });

  test("a click on the trigger while open closes the panel", async () => {
    const { el, trigger, panel } = await mountChooser();
    await openByClick(el);
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
    await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
  });
});

describe("marks", () => {
  test("a used colour shows its users and is named after them; an unused one is named alone", async () => {
    const { el, tile } = await mountChooser();
    await openByClick(el);
    expect(tile("blue").querySelector(".used-by")!.textContent).toBe("Runner, Cook");
    expect(tile("blue").getAttribute("aria-label")).toBe("Blue, Runner, Cook");
    expect(tile("red").getAttribute("aria-label")).toBe("Red, Waiter");
    expect(tile("grey").querySelector(".used-by")).toBeNull();
    expect(tile("grey").getAttribute("aria-label")).toBe("Grey");
    expect(tile("blue").querySelector(".colour-name")!.textContent).toBe("Blue");
    expect(tile("blue").querySelector('[part="swatch"], .swatch')).not.toBeNull();
    el.usedByLabel = (colour, names) => `${colour}, used by ${names}`;
    await el.updateComplete;
    expect(tile("blue").getAttribute("aria-label")).toBe("Blue, used by Runner, Cook");
    expect(tile("grey").getAttribute("aria-label")).toBe("Grey");
  });

  test("an empty usedBy list is no mark", async () => {
    const { el, tile } = await mountChooser();
    el.choices = [
      { value: "grey", label: "Grey", fill: "var(--wt-color-palette-grey)", usedBy: [] },
    ];
    await el.updateComplete;
    expect(tile("grey").querySelector(".used-by")).toBeNull();
    expect(tile("grey").getAttribute("aria-label")).toBe("Grey");
  });

  test("a used colour's users end as far from its row's end whether it is chosen or not", async () => {
    const { el, tile } = await mountChooser();
    await openByClick(el);
    const gap = (value: string) =>
      tile(value).getBoundingClientRect().right -
      tile(value).querySelector(".used-by")!.getBoundingClientRect().right;
    expect(tile("blue").getAttribute("aria-checked")).toBe("true");
    expect(gap("red")).toBeCloseTo(gap("blue"), 0);
  });
});

describe("choosing", () => {
  test("a click on another tile sends one wt-change, closes and returns focus", async () => {
    const { el, root, trigger, panel, tile } = await mountChooser();
    const changes: unknown[] = [];
    el.addEventListener("wt-change", (event) => changes.push((event as CustomEvent).detail));
    const parentClicks = vi.fn();
    host.addEventListener("click", parentClicks);
    const documentChanges = vi.fn();
    document.addEventListener("wt-change", documentChanges);
    try {
      await openByClick(el);
      parentClicks.mockClear();
      await userEvent.click(tile("green"));
      expect(changes).toEqual([{ value: "green" }]);
      expect(documentChanges).toHaveBeenCalledTimes(1);
      expect(parentClicks).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
      expect(root.activeElement).toBe(trigger);
      expect(el.value).toBe("blue");
    } finally {
      document.removeEventListener("wt-change", documentChanges);
    }
  });

  test("a click on the checked tile sends nothing and closes", async () => {
    const { el, root, trigger, panel, tile } = await mountChooser();
    const changes = vi.fn();
    el.addEventListener("wt-change", changes);
    await openByClick(el);
    await userEvent.click(tile("blue"));
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
    expect(changes).not.toHaveBeenCalled();
    expect(root.activeElement).toBe(trigger);
  });

  for (const key of ["{Enter}", " "]) {
    test(`${key === " " ? "Space" : "Enter"} on a tile does what a click does`, async () => {
      const { el, root, trigger, panel, tile } = await mountChooser();
      const changes: unknown[] = [];
      el.addEventListener("wt-change", (event) => changes.push((event as CustomEvent).detail));
      await openByClick(el);
      tile("purple").focus();
      await userEvent.keyboard(key);
      await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
      expect(changes).toEqual([{ value: "purple" }]);
      expect(root.activeElement).toBe(trigger);
    });
  }
});

describe("disabled", () => {
  test("the trigger is disabled and a click opens nothing", async () => {
    const { el, trigger, panel, field } = await mountChooser(
      'name="colour" label="Colour" value="blue" disabled',
    );
    expect(trigger.disabled).toBe(true);
    expect(field.hasAttribute("data-disabled")).toBe(true);
    await userEvent.click(trigger, { force: true });
    trigger.click();
    el.show();
    expect(panel.matches(":popover-open")).toBe(false);
  });

  test("disabling an open chooser closes its panel", async () => {
    const { el, panel, field } = await mountChooser();
    expect(field.hasAttribute("data-disabled")).toBe(false);
    await openByClick(el);
    el.disabled = true;
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(false);
  });

  test("show() before the first render and after removal does nothing", async () => {
    const detached = document.createElement("wt-colour-chooser");
    expect(() => detached.show()).not.toThrow();
    const { el, panel } = await mountChooser();
    host.remove();
    el.show();
    expect(panel.matches(":popover-open")).toBe(false);
  });
});

describe("the error", () => {
  test("shows under the box, marks the trigger invalid and is focused by focusFirstInvalid", async () => {
    const { el, root, trigger, field } = await mountChooser(
      'name="colour" label="Colour" value="pink" error="Choose a colour."',
    );
    const error = root.querySelector<HTMLElement>("p.error[data-error]")!;
    expect(error.textContent).toBe("Choose a colour.");
    expect(error.id).not.toBe("");
    expect(trigger.getAttribute("aria-invalid")).toBe("true");
    expect(trigger.getAttribute("aria-describedby")).toBe(error.id);
    expect(field.hasAttribute("data-invalid")).toBe(true);
    const focused = await focusFirstInvalid(host);
    expect(focused).toBe(trigger);
    expect(root.activeElement).toBe(trigger);
    expect(el.matches(":focus")).toBe(true);
  });

  test("no error, no invalid mark and no paragraph", async () => {
    const { root, trigger, field } = await mountChooser();
    expect(root.querySelector("p.error")).toBeNull();
    expect(trigger.getAttribute("aria-invalid")).not.toBe("true");
    expect(trigger.hasAttribute("aria-describedby")).toBe(false);
    expect(field.hasAttribute("data-invalid")).toBe(false);
  });
});

describe("changing choices", () => {
  test("re-renders the open panel's tiles, and the checked tile follows value", async () => {
    const { el, tiles, tile } = await mountChooser();
    await openByClick(el);
    el.choices = [CHOICES[5]!, CHOICES[3]!, CHOICES[0]!];
    await el.updateComplete;
    expect(tiles().map((t) => t.dataset.value)).toEqual(["purple", "blue", "red"]);
    expect(tile("blue").getAttribute("aria-checked")).toBe("true");
    expect(tile("blue").getAttribute("tabindex")).toBe("0");
    el.value = "red";
    await el.updateComplete;
    expect(tile("red").getAttribute("aria-checked")).toBe("true");
    expect(tile("blue").getAttribute("aria-checked")).toBe("false");
    expect(tiles().filter((t) => t.getAttribute("tabindex") === "0")).toEqual([tile("red")]);
  });
});

function hostSetsValue(el: WtColourChooser) {
  const events: CustomEvent[] = [];
  el.addEventListener("wt-change", (event) => {
    events.push(event as CustomEvent);
    el.value = (event as CustomEvent<{ value: string }>).detail.value;
  });
  return events;
}

describe("keys in the open panel", () => {
  test("arrows, Home and End choose as they move, wrapping, one event each, and the panel stays open", async () => {
    const { el, root, panel, tile } = await mountChooser();
    const events = hostSetsValue(el);
    await openByClick(el);
    expect(root.activeElement).toBe(tile("blue"));
    const steps: [string, string][] = [
      ["{ArrowRight}", "green"],
      ["{ArrowDown}", "purple"],
      ["{ArrowDown}", "red"],
      ["{ArrowUp}", "purple"],
      ["{ArrowRight}", "red"],
      ["{ArrowLeft}", "purple"],
      ["{ArrowLeft}", "green"],
      ["{Home}", "red"],
      ["{End}", "purple"],
    ];
    for (const [key, value] of steps) {
      events.length = 0;
      await userEvent.keyboard(key);
      expect(events.map((event) => event.detail)).toEqual([{ value }]);
      expect(events[0]!.bubbles).toBe(true);
      expect(events[0]!.composed).toBe(true);
      await vi.waitFor(() => expect(root.activeElement).toBe(tile(value)));
      expect(tile(value).getAttribute("aria-checked")).toBe("true");
      expect(panel.matches(":popover-open")).toBe(true);
    }
  });

  test("Home on the first tile, already chosen, sends nothing and keeps focus there", async () => {
    const { el, root, panel, tile } = await mountChooser(
      'name="colour" label="Colour" value="red"',
    );
    const changes = vi.fn();
    el.addEventListener("wt-change", changes);
    const outside = vi.fn();
    host.addEventListener("keydown", outside);
    await openByClick(el);
    expect(root.activeElement).toBe(tile("red"));
    await userEvent.keyboard("{Home}");
    expect(changes).not.toHaveBeenCalled();
    expect(outside).not.toHaveBeenCalled();
    expect(root.activeElement).toBe(tile("red"));
    expect(panel.matches(":popover-open")).toBe(true);
  });

  test("an arrow press bubbles no keydown above the chooser", async () => {
    const { el } = await mountChooser();
    hostSetsValue(el);
    const outside = vi.fn();
    host.addEventListener("keydown", outside);
    await openByClick(el);
    await userEvent.keyboard("{ArrowRight}");
    expect(outside).not.toHaveBeenCalled();
  });

  test("controlled: when the host does not set value, the field keeps the old colour", async () => {
    const { el, trigger, tile } = await mountChooser();
    const changes: unknown[] = [];
    el.addEventListener("wt-change", (event) => changes.push((event as CustomEvent).detail));
    await openByClick(el);
    await userEvent.keyboard("{ArrowRight}");
    await el.updateComplete;
    expect(changes).toEqual([{ value: "green" }]);
    expect(trigger.textContent).toContain("Blue");
    expect(trigger.textContent).not.toContain("Green");
    expect(tile("blue").getAttribute("aria-checked")).toBe("true");
    expect(tile("green").getAttribute("aria-checked")).toBe("false");
  });

  test("the focused checked tile shows the focus ring after a keyboard move", async () => {
    const { el, root, tile } = await mountChooser();
    hostSetsValue(el);
    await openByClick(el);
    await userEvent.keyboard("{ArrowRight}");
    await vi.waitFor(() => expect(root.activeElement).toBe(tile("green")));
    expect(tile("green").getAttribute("aria-checked")).toBe("true");
    expect(tile("green").matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(tile("green")).outlineStyle).not.toBe("none");
    // The selection stays marked after focus leaves it.
    tile("amber").focus();
    expect(tile("green").matches(":focus")).toBe(false);
    expect(getComputedStyle(tile("green")).outlineStyle).toBe("none");
    expect(tile("green").querySelector('wt-icon[name="check"]')).not.toBeNull();
    expect(tile("amber").querySelector('wt-icon[name="check"]')).toBeNull();
  });
});

describe("Escape", () => {
  test("closes the panel, returns focus to the trigger, and goes no further", async () => {
    const { el, root, trigger, panel } = await mountChooser();
    const outside: KeyboardEvent[] = [];
    host.addEventListener("keydown", (event) => outside.push(event));
    let seen: KeyboardEvent | undefined;
    panel.addEventListener("keydown", (event) => (seen = event), { capture: true });
    await openByClick(el);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
    expect(root.activeElement).toBe(trigger);
    expect(outside).toEqual([]);
    expect(seen?.key).toBe("Escape");
    expect(seen?.defaultPrevented).toBe(true);
  });

  test("inside a guarded modal, the first Escape closes only the panel and the second reaches the modal", async () => {
    host?.remove();
    const modal = (await mount(
      `<wt-modal open size="compact"><wt-colour-chooser name="colour" label="Colour" value="blue"></wt-colour-chooser></wt-modal>`,
    )) as HTMLElement & { open: boolean; beforeClose?: () => Promise<boolean> };
    const guard = vi.fn(() => Promise.resolve(true));
    modal.beforeClose = guard;
    const el = modal.querySelector("wt-colour-chooser")!;
    el.choices = CHOICES;
    await el.updateComplete;
    const { root, trigger, panel } = parts(el);
    await openByClick(el);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
    expect(root.activeElement).toBe(trigger);
    expect(guard).not.toHaveBeenCalled();
    expect(modal.open).toBe(true);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(modal.open).toBe(false));
    expect(guard).toHaveBeenCalledTimes(1);
  });
});

describe("leaving the panel", () => {
  test("a real click outside closes the panel and leaves focus where it was clicked", async () => {
    host?.remove();
    // The input sits above the chooser, where the panel that opens below it cannot cover it.
    await mount(
      `<div><input name="other" /><wt-colour-chooser style="margin-top: 80px" name="colour" label="Colour" value="blue"></wt-colour-chooser></div>`,
    );
    const el = host.querySelector("wt-colour-chooser")!;
    el.choices = CHOICES;
    await el.updateComplete;
    const other = host.querySelector("input")!;
    const { panel } = parts(el);
    await openByClick(el);
    await userEvent.click(other);
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
    expect(document.activeElement).toBe(other);
  });

  test("Tab from the checked tile moves focus out of the chooser and closes the panel", async () => {
    host?.remove();
    const el = (await mount(
      `<wt-colour-chooser name="colour" label="Colour" value="blue"></wt-colour-chooser><input name="other" />`,
    )) as WtColourChooser;
    el.choices = CHOICES;
    await el.updateComplete;
    const other = host.querySelector("input")!;
    const { root, panel, tile } = parts(el);
    await openByClick(el);
    expect(root.activeElement).toBe(tile("blue"));
    await userEvent.keyboard("{Tab}");
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
    expect(document.activeElement).toBe(other);
  });
});

describe("keys on the closed trigger", () => {
  for (const key of ["{ArrowDown}", "{ArrowUp}", "{Enter}", " "]) {
    test(`${key === " " ? "Space" : key} opens the panel on the checked tile`, async () => {
      const { root, trigger, panel, tile } = await mountChooser();
      trigger.focus();
      await userEvent.keyboard(key);
      await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
      await vi.waitFor(() => expect(root.activeElement).toBe(tile("blue")));
      // The keyup of the key that opened it must not choose and close.
      expect(panel.matches(":popover-open")).toBe(true);
    });
  }

  test("opening from the keyboard leaves a page that already shows the field where it is", async () => {
    const { trigger, panel } = await mountChooser();
    host.style.padding = "1000px 0";
    window.scrollTo(0, 700);
    expect(scrollY).toBe(700);
    trigger.focus({ preventScroll: true });
    await userEvent.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
    expect(scrollY).toBe(700);
  });
});

describe("position", () => {
  test("a nested phone palette stays within the modal without growing its parent pop-up", async () => {
    await atViewport(390, 844, async () => {
      const { el, panel } = await mountSixteen();
      const modal = document.createElement("wt-modal");
      modal.heading = "Edit product";
      const parentPopup = document.createElement("div");
      parentPopup.setAttribute("popover", "auto");
      parentPopup.style.cssText =
        "position: fixed; inset: 140px auto auto 16px; margin: 0; overflow: auto; width: 340px";
      el.replaceWith(modal);
      modal.append(parentPopup);
      parentPopup.append(el);
      modal.open = true;
      await modal.updateComplete;
      parentPopup.showPopover();
      const parentHeight = parentPopup.getBoundingClientRect().height;

      await openByClick(el);
      const body = modal.shadowRoot!.querySelector('[part="body"]')!.getBoundingClientRect();
      const bounds = panel.getBoundingClientRect();
      expect(bounds.top).toBeGreaterThanOrEqual(body.top);
      expect(bounds.bottom).toBeLessThanOrEqual(body.bottom);
      expect(parentPopup.getBoundingClientRect().height).toBe(parentHeight);
    });
  });

  test("the open palette follows its field, then returns focus when the field scrolls out of sight", async () => {
    const { el, trigger, panel, root, tile } = await mountChooser();
    const form = document.createElement("div");
    form.style.cssText = "height: 360px; overflow: auto; width: 350px;";
    el.style.cssText = "margin: 100px 16px 400px;";
    host.append(form);
    form.append(el);
    await openByClick(el);
    const before = trigger.getBoundingClientRect().bottom;
    form.scrollTop = 48;
    expect(trigger.getBoundingClientRect().bottom).toBeCloseTo(before - 48, 0);
    await expect.poll(() => panel.getBoundingClientRect().top).toBeCloseTo(before - 48, 0);
    expect(root.activeElement).toBe(tile("blue"));
    form.scrollTop = 180;
    await expect.poll(() => panel.matches(":popover-open")).toBe(false);
    expect(root.activeElement).toBe(trigger);
    expect(form.scrollTop).toBe(180);
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => panel.matches(":popover-open")).toBe(true);
    expect(trigger.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      form.getBoundingClientRect().top,
    );
  });

  test("before the first painted frame the panel's top is at the trigger's bottom and its left at the trigger's left", async () => {
    const { el, trigger, panel } = await mountChooser();
    el.style.marginTop = "120px";
    el.style.marginLeft = "16px";
    el.style.width = "200px";
    const firstFrame = new Promise<DOMRect>((resolve) => {
      trigger.addEventListener(
        "click",
        () => requestAnimationFrame(() => resolve(panel.getBoundingClientRect())),
        { once: true },
      );
    });
    await userEvent.click(trigger);
    const bounds = await firstFrame;
    const anchor = trigger.getBoundingClientRect();
    // Room on the right, so the left edge is seen aligned rather than pulled in by the gutter.
    expect(anchor.left + bounds.width).toBeLessThanOrEqual(innerWidth - 8);
    expect(bounds.top).toBeCloseTo(anchor.bottom, 0);
    expect(bounds.left).toBeCloseTo(anchor.left, 0);
    expect(bounds.width).toBeGreaterThanOrEqual(anchor.width - 0.5);
  });

  test("near the bottom right of a 390px window the open panel stays inside it with an 8px margin", async () => {
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(390, 700);
    try {
      expect(window.innerWidth).toBe(390);
      const { el, panel } = await mountChooser();
      el.style.cssText = "position: fixed; right: 8px; bottom: 8px; width: 160px";
      await openByClick(el);
      const box = panel.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(8 - 0.5);
      expect(box.top).toBeGreaterThanOrEqual(8 - 0.5);
      expect(box.right).toBeLessThanOrEqual(innerWidth - 8 + 0.5);
      expect(box.bottom).toBeLessThanOrEqual(innerHeight - 8 + 0.5);
    } finally {
      await page.viewport(width, height);
    }
  });

  test("in a 390x700 window, with too little room below the field for the sixteen, the open panel sits above the trigger without covering it", async () => {
    await atViewport(390, 700, async () => {
      const { el, panel, trigger } = await mountSixteen();
      el.style.cssText = "position: fixed; left: 16px; top: 420px; width: 358px";
      await openByClick(el);
      expect(columns(el)).toBe(1);
      const anchor = trigger.getBoundingClientRect();
      // The sixteen really need more room than there is below the trigger.
      expect(panel.scrollHeight).toBeGreaterThan(innerHeight - anchor.bottom - 8);
      const box = panel.getBoundingClientRect();
      expect(box.bottom).toBeLessThanOrEqual(anchor.top);
      expect(box.top).toBeGreaterThanOrEqual(8 - 0.5);
      expect(box.bottom).toBeLessThanOrEqual(innerHeight - 8 + 0.5);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(innerWidth - 8 + 0.5);
    });
  });

  test("a window made shorter while the sixteen sit above the field keeps them above the moved trigger and inside the window", async () => {
    await atViewport(390, 700, async () => {
      const { el, panel, trigger } = await mountSixteen();
      el.style.cssText = "position: fixed; left: 16px; bottom: 224px; width: 358px";
      await openByClick(el);
      expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        trigger.getBoundingClientRect().top,
      );
      const before = trigger.getBoundingClientRect().top;
      await page.viewport(390, 600);
      expect(window.innerHeight).toBe(600);
      // The trigger moves up with the window's bottom edge, so a panel left where it was covers it.
      expect(trigger.getBoundingClientRect().top).toBeLessThan(before - 50);
      await vi.waitFor(() => {
        const anchor = trigger.getBoundingClientRect();
        expect(panel.scrollHeight).toBeGreaterThan(innerHeight - anchor.bottom - 8);
        const box = panel.getBoundingClientRect();
        expect(box.bottom).toBeLessThanOrEqual(anchor.top);
        expect(box.top).toBeGreaterThanOrEqual(8 - 0.5);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(innerWidth - 8 + 0.5);
      });
    });
  });

  test("in a 390x700 window, more colours than fit keep the panel inside it, scrolling, and End brings the last tile into view", async () => {
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(390, 700);
    try {
      expect(window.innerWidth).toBe(390);
      expect(window.innerHeight).toBe(700);
      const { el, root, panel, tile } = await mountSixteen();
      el.style.cssText = "position: fixed; right: 8px; bottom: 8px; width: 160px";
      hostSetsValue(el);
      await openByClick(el);
      const box = panel.getBoundingClientRect();
      // The rows really need more room than the window has, so a panel that fits is one that scrolls.
      expect(panel.scrollHeight).toBeGreaterThan(innerHeight);
      expect(box.top).toBeGreaterThanOrEqual(8 - 0.5);
      expect(box.bottom).toBeLessThanOrEqual(innerHeight - 8 + 0.5);
      await userEvent.keyboard("{End}");
      await vi.waitFor(() => expect(root.activeElement).toBe(tile("grey")));
      const last = tile("grey").getBoundingClientRect();
      expect(last.top).toBeGreaterThanOrEqual(box.top - 0.5);
      expect(last.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
    } finally {
      await page.viewport(width, height);
    }
  });

  test("names arriving while the panel is open at the right of a 390px window keep it inside the window", async () => {
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(390, 700);
    try {
      expect(window.innerWidth).toBe(390);
      const { el, panel } = await mountChooser();
      el.style.cssText = "position: fixed; right: 8px; bottom: 8px; width: 160px";
      await openByClick(el);
      const before = panel.getBoundingClientRect();
      el.choices = CHOICES_USED_BY_MANY;
      await vi.waitFor(() => {
        expect(panel.querySelector(".used-by")!.textContent).toContain("Restaurant department");
        const box = panel.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(before.width);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(innerWidth - 8 + 0.5);
        expect(box.top).toBeGreaterThanOrEqual(8 - 0.5);
        expect(box.bottom).toBeLessThanOrEqual(innerHeight - 8 + 0.5);
      });
    } finally {
      await page.viewport(width, height);
    }
  });

  test("shrinking the window while the panel is open moves the panel inside the new width", async () => {
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(1280, 800);
    try {
      expect(window.innerWidth).toBe(1280);
      const { el, panel } = await mountChooser();
      el.style.cssText = "position: fixed; right: 8px; top: 80px; width: 160px";
      await openByClick(el);
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).not.toBeNull());
      expect(panel.getBoundingClientRect().left).toBeGreaterThan(390);
      await page.viewport(390, 700);
      expect(window.innerWidth).toBe(390);
      await vi.waitFor(() => {
        const box = panel.getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(innerWidth - 8 + 0.5);
      });
    } finally {
      await page.viewport(width, height);
    }
  });

  test("once closed or removed, the panel is not placed again by a resize or a re-render", async () => {
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(1280, 800);
    try {
      expect(window.innerWidth).toBe(1280);
      const closed = await mountChooser();
      closed.el.style.cssText = "position: fixed; right: 8px; top: 80px; width: 160px";
      await openByClick(closed.el);
      await vi.waitFor(() => expect(closed.trigger.getAttribute("aria-expanded")).toBe("true"));
      // Pulled left of the trigger to fit its width, so a placement made while closed, which
      // measures no width, would write another left.
      expect(parseFloat(closed.panel.style.left)).toBeLessThan(
        closed.trigger.getBoundingClientRect().left - 1,
      );
      const placed = { left: closed.panel.style.left, top: closed.panel.style.top };
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(closed.trigger.getAttribute("aria-expanded")).toBe("false"));
      closed.el.value = "red";
      await closed.el.updateComplete;
      expect({ left: closed.panel.style.left, top: closed.panel.style.top }).toEqual(placed);
      await page.viewport(1000, 800);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect({ left: closed.panel.style.left, top: closed.panel.style.top }).toEqual(placed);

      await page.viewport(1280, 800);
      const removed = await mountChooser();
      removed.el.style.cssText = "position: fixed; right: 8px; top: 80px; width: 160px";
      await openByClick(removed.el);
      await vi.waitFor(() => expect(removed.trigger.getAttribute("aria-expanded")).toBe("true"));
      const at = { left: removed.panel.style.left, top: removed.panel.style.top };
      removed.el.remove();
      await page.viewport(1000, 800);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect({ left: removed.panel.style.left, top: removed.panel.style.top }).toEqual(at);
    } finally {
      await page.viewport(width, height);
    }
  });

  test("removed in the task that opened it, the chooser is not left expanded or placed by a resize", async () => {
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(1280, 800);
    try {
      const { el, trigger, panel } = await mountChooser();
      el.style.cssText = "position: fixed; right: 8px; top: 80px; width: 160px";
      el.show();
      el.remove();
      const placed = {
        left: panel.style.left,
        top: panel.style.top,
        maxWidth: panel.style.maxWidth,
      };
      // The open toggle event was queued by show() and arrives after the removal.
      await new Promise((resolve) => setTimeout(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await el.updateComplete;
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      await page.viewport(1000, 800);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect({
        left: panel.style.left,
        top: panel.style.top,
        maxWidth: panel.style.maxWidth,
      }).toEqual(placed);
    } finally {
      await page.viewport(width, height);
    }
  });
});

describe("columns", () => {
  test("the host can ask for one column at any window width", async () => {
    await atViewport(1280, 800, async () => {
      const { el } = await mountSixteen();
      el.style.setProperty("--wt-colour-chooser-single-column", "1");
      await openByClick(el);
      expect(columns(el)).toBe(1);
    });
  });

  for (const language of ["en", "es"] as const) {
    test(`at 1280px, the sixteen in ${language} read down each of two columns`, async () => {
      await atViewport(1280, 800, async () => {
        const { el, tiles } = await mountSixteen(sixteen(language));
        await openByClick(el);
        expect(columns(el)).toBe(2);
        const [left, right] = [tiles().slice(0, 8), tiles().slice(8)];
        for (const column of [left, right]) {
          expect(new Set(column.map((row) => row.getBoundingClientRect().left)).size).toBe(1);
          for (let i = 1; i < column.length; i++) {
            expect(column[i]!.getBoundingClientRect().top).toBeGreaterThan(
              column[i - 1]!.getBoundingClientRect().top,
            );
          }
        }
        expect(right[0]!.getBoundingClientRect().left).toBeGreaterThan(
          left[0]!.getBoundingClientRect().left,
        );
        expectNamesOnOneLine(tiles());
      });
    });

    test(`at 390px, the sixteen in ${language} sit in one column, each name on one line`, async () => {
      await atViewport(390, 844, async () => {
        const { el, tiles } = await mountSixteen(sixteen(language));
        await openByClick(el);
        expect(columns(el)).toBe(1);
        expectNamesOnOneLine(tiles());
      });
    });
  }

  test.each([
    [390, 1, false],
    [1280, 2, false],
    [1280, 2, true],
  ])("%ipx, %i columns above actions, reserve space %s", async (width, count, grow) => {
    await atViewport(width, 700, async () => {
      const choices = sixteen("es").map((choice) =>
        choice.value === "amber" ? { ...choice, usedBy: ["Workshop coordinator"] } : choice,
      );
      const { el, panel, tile, tiles, root } = await mountSixteen(choices, "red");
      if (grow) el.style.setProperty("--wt-colour-chooser-reserve-room", "1");
      const modal = document.createElement("wt-modal");
      modal.size = "compact";
      modal.heading = "Edit staff role";
      const save = document.createElement("button");
      save.slot = "footer";
      save.textContent = "Save";
      const name = document.createElement("wt-input");
      name.label = "Name";
      name.value = "Bar staff";
      el.replaceWith(modal);
      modal.append(name, el, save);
      modal.open = true;
      await modal.updateComplete;
      const dialog = modal.shadowRoot!.querySelector("dialog")!;
      const closedHeight = dialog.getBoundingClientRect().height;
      hostSetsValue(el);
      await openByClick(el);
      if (count === 1 || grow)
        expect(dialog.getBoundingClientRect().height).toBeGreaterThan(closedHeight);
      else expect(dialog.getBoundingClientRect().height).toBeCloseTo(closedHeight, 0);
      expect(columns(el)).toBe(count);
      expectNamesOnOneLine(tiles());
      expect(parts(el).trigger.getBoundingClientRect().width).toBeCloseTo(
        panel.getBoundingClientRect().width,
        0,
      );
      const body = modal.shadowRoot!.querySelector('[part="body"]')!.getBoundingClientRect();
      const bounds = panel.getBoundingClientRect();
      expect(bounds.top).toBeGreaterThanOrEqual(body.top - 0.5);
      expect(bounds.bottom).toBeLessThanOrEqual(body.bottom + 0.5);
      expect(bounds.bottom).toBeLessThan(save.getBoundingClientRect().top);
      const fade = () => getComputedStyle(panel, "::after").backgroundImage;
      if (count === 1) {
        expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
        expect(tile("lime").getBoundingClientRect().bottom).toBeLessThan(bounds.bottom);
        expect(fade()).toContain("linear-gradient");
      }
      await userEvent.keyboard("{End}");
      await vi.waitFor(() => expect(root.activeElement).toBe(tile("grey")));
      expect(tile("grey").getBoundingClientRect().bottom).toBeLessThanOrEqual(bounds.bottom);
      if (count === 1) await vi.waitFor(() => expect(fade()).toBe("none"));
      await userEvent.keyboard("{Enter}");
      expect(el.value).toBe("grey");
      expect(modal.open).toBe(true);
      await vi.waitFor(() =>
        expect(dialog.getBoundingClientRect().height).toBeCloseTo(closedHeight, 0),
      );
    });
  });

  test("a phone list above its field adds no empty space to the dialog", async () => {
    await atViewport(390, 700, async () => {
      const { el, trigger, panel } = await mountSixteen(sixteen("en"), "red");
      const modal = document.createElement("wt-modal");
      modal.size = "compact";
      modal.heading = "Edit staff role";
      const otherFields = document.createElement("div");
      otherFields.style.height = "300px";
      el.replaceWith(modal);
      modal.append(otherFields, el);
      modal.open = true;
      await modal.updateComplete;
      const body = modal.shadowRoot!.querySelector<HTMLElement>('[part="body"]')!;
      const closedScrollHeight = body.scrollHeight;
      await openByClick(el);
      expect(columns(el)).toBe(1);
      expect(panel.getBoundingClientRect().bottom).toBeLessThan(
        trigger.getBoundingClientRect().top,
      );
      expect(body.scrollHeight).toBe(closedScrollHeight);
    });
  });

  test("a compact dialog reserves the list and its gap below the field", async () => {
    await atViewport(1280, 800, async () => {
      const { el, trigger, panel, root } = await mountSixteen(sixteen("en"), "red");
      el.style.setProperty("--wt-colour-chooser-reserve-room", "1");
      const modal = document.createElement("wt-modal");
      modal.size = "compact";
      modal.heading = "Edit category";
      el.replaceWith(modal);
      modal.append(el);
      modal.open = true;
      await modal.updateComplete;
      await openByClick(el);
      const room = root.querySelector<HTMLElement>(".popup-room")!;
      const box = panel.getBoundingClientRect();
      expect(box.top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 4, 0);
      expect(room.getBoundingClientRect().height).toBeCloseTo(box.height + 4, 0);
    });
  });

  test("a compact dialog gives back the phone list's room when the window widens past the phone width", async () => {
    await atViewport(390, 700, async () => {
      const { el, panel, root } = await mountSixteen(sixteen("en"), "red");
      const modal = document.createElement("wt-modal");
      modal.size = "compact";
      modal.heading = "Edit staff role";
      el.replaceWith(modal);
      modal.append(el);
      modal.open = true;
      await modal.updateComplete;
      await openByClick(el);
      const room = root.querySelector<HTMLElement>(".popup-room")!;
      expect(columns(el)).toBe(1);
      expect(room.getBoundingClientRect().height).toBeCloseTo(
        panel.getBoundingClientRect().height + 4,
        0,
      );

      await page.viewport(1280, 800);
      expect(window.innerWidth).toBe(1280);
      await vi.waitFor(() => expect(room.getBoundingClientRect().height).toBe(0));
      expect(columns(el)).toBe(2);
      expect(panel.matches(":popover-open")).toBe(true);
    });
  });

  test("opened at 1280px, closed, and reopened at 390px, the panel has one column", async () => {
    await atViewport(1280, 800, async () => {
      const { el, panel, tiles } = await mountSixteen();
      await openByClick(el);
      expect(columns(el)).toBe(2);
      el.hide();
      await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
      await page.viewport(390, 844);
      expect(window.innerWidth).toBe(390);
      await openByClick(el);
      expect(columns(el)).toBe(1);
      expectNamesOnOneLine(tiles());
    });
  });

  test("crossing the Dashboard phone breakpoint while open changes the columns and keeps the panel inside the window", async () => {
    await atViewport(1280, 800, async () => {
      const { el, panel, tiles } = await mountSixteen();
      el.style.cssText = "position: fixed; right: 8px; top: 80px; width: 160px";
      await openByClick(el);
      expect(columns(el)).toBe(2);
      await page.viewport(700, 844);
      expect(window.innerWidth).toBe(700);
      await vi.waitFor(() => {
        expect(columns(el)).toBe(1);
        const box = panel.getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(innerWidth - 8 + 0.5);
      });
      expectNamesOnOneLine(tiles());
      await page.viewport(1280, 800);
      expect(window.innerWidth).toBe(1280);
      await vi.waitFor(() => expect(columns(el)).toBe(2));
      expectNamesOnOneLine(tiles());
    });
  });

  test("a long usage list is clipped with an ellipsis and still named in full", async () => {
    await atViewport(1280, 800, async () => {
      const names = ["Morning preparation", "Afternoon preparation", "Evening preparation"];
      const choices = sixteen("en").map((choice) =>
        choice.value === "blue" ? { ...choice, usedBy: names } : choice,
      );
      const { el, tile } = await mountSixteen(choices);
      await openByClick(el);
      const blue = tile("blue");
      const users = blue.querySelector<HTMLElement>(".used-by")!;
      expect(columns(el)).toBe(2);
      expect(users.scrollWidth).toBeGreaterThan(users.clientWidth);
      expect(getComputedStyle(users).textOverflow).toBe("ellipsis");
      expect(getComputedStyle(users).textAlign).toBe("end");
      expect(getComputedStyle(blue).borderTopWidth).toBe("0px");
      expect(blue.querySelector('wt-icon[name="check"]')).not.toBeNull();
      await expect
        .element(page.getByRole("radio", { name: `Blue, ${names.join(", ")}` }))
        .toBeVisible();
    });
  });

  test("at 1280px, arrows follow palette order across the column break", async () => {
    await atViewport(1280, 800, async () => {
      const { el, root, tile } = await mountSixteen(sixteen("en"), "yellow");
      const events = hostSetsValue(el);
      await openByClick(el);
      expect(columns(el)).toBe(2);
      const steps: [string, string, string][] = [
        ["yellow", "{ArrowRight}", "lime"],
        ["red", "{ArrowDown}", "orange"],
        ["lime", "{ArrowUp}", "yellow"],
      ];
      for (const [from, key, to] of steps) {
        if (el.value !== from) {
          el.value = from;
          await el.updateComplete;
          tile(from).focus();
        }
        await vi.waitFor(() => expect(root.activeElement).toBe(tile(from)));
        events.length = 0;
        await userEvent.keyboard(key);
        expect(events.map((event) => event.detail)).toEqual([{ value: to }]);
        await vi.waitFor(() => expect(root.activeElement).toBe(tile(to)));
      }
    });
  });

  test("in a 390x400 window, a re-render of the open panel keeps where it was scrolled to", async () => {
    await atViewport(390, 400, async () => {
      const { el, panel } = await mountSixteen();
      await openByClick(el);
      expect(columns(el)).toBe(1);
      panel.scrollTop = panel.scrollHeight;
      const scrolled = panel.scrollTop;
      expect(scrolled).toBeGreaterThan(0);
      el.label = "Choose colour";
      await el.updateComplete;
      expect(columns(el)).toBe(1);
      expect(panel.scrollTop).toBe(scrolled);
    });
  });

  test("narrowing a short window from two columns to one keeps the chosen last colour in view", async () => {
    await atViewport(1280, 460, async () => {
      const { el, panel, tile } = await mountSixteen(sixteen("en"), "grey");
      await openByClick(el);
      expect(columns(el)).toBe(2);
      expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
      await page.viewport(450, 460);
      await vi.waitFor(() => expect(columns(el)).toBe(1));
      expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
      const box = panel.getBoundingClientRect();
      const last = tile("grey").getBoundingClientRect();
      const shown = `panel ${box.top}-${box.bottom}, tile ${last.top}-${last.bottom}`;
      expect(last.top, shown).toBeGreaterThanOrEqual(box.top - 0.5);
      expect(last.bottom, shown).toBeLessThanOrEqual(box.bottom + 0.5);
    });
  });

  test("widening a very short window from one column to two brings the chosen first colour back into view", async () => {
    await atViewport(450, 200, async () => {
      const { el, panel, tile } = await mountSixteen(sixteen("en"), "red");
      await openByClick(el);
      expect(columns(el)).toBe(1);
      panel.scrollTop = panel.scrollHeight;
      await page.viewport(1280, 200);
      await vi.waitFor(() => expect(columns(el)).toBe(2));
      expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
      const box = panel.getBoundingClientRect();
      const first = tile("red").getBoundingClientRect();
      const shown = `panel ${box.top}-${box.bottom}, tile ${first.top}-${first.bottom}`;
      expect(first.top, shown).toBeGreaterThanOrEqual(box.top - 0.5);
      expect(first.bottom, shown).toBeLessThanOrEqual(box.bottom + 0.5);
    });
  });

  test("a resize that keeps one column leaves the chosen first colour scrolled out of view", async () => {
    await atViewport(390, 400, async () => {
      const { el, panel, tile } = await mountSixteen(sixteen("en"), "red");
      await openByClick(el);
      expect(columns(el)).toBe(1);
      panel.scrollTop = panel.scrollHeight;
      const scrolled = panel.scrollTop;
      expect(tile("red").getBoundingClientRect().bottom).toBeLessThan(
        panel.getBoundingClientRect().top,
      );
      await page.viewport(380, 400);
      await vi.waitFor(() => expect(innerWidth).toBe(380));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(columns(el)).toBe(1);
      expect(panel.scrollTop).toBe(scrolled);
    });
  });

  test("bringing the chosen colour into view on a change of columns moves neither the page nor a scrolling box around the chooser", async () => {
    await atViewport(1280, 300, async () => {
      const { el, panel, tile } = await mountSixteen(sixteen("en"), "grey");
      const scroller = document.createElement("div");
      scroller.style.cssText = "height: 200px; overflow: auto";
      const above = document.createElement("div");
      above.style.height = "400px";
      const below = document.createElement("div");
      below.style.height = "400px";
      host.style.padding = "600px 0";
      el.replaceWith(scroller);
      scroller.append(above, el, below);
      await el.updateComplete;
      scroller.scrollTop = 300;
      window.scrollTo(0, 500);
      await openByClick(el);
      expect(columns(el)).toBe(2);
      const [pageAt, scrollerAt] = [scrollY, scroller.scrollTop];
      expect([pageAt, scrollerAt]).toEqual([500, 300]);
      await page.viewport(450, 300);
      await vi.waitFor(() => expect(columns(el)).toBe(1));
      expect(panel.scrollTop).toBeGreaterThan(0);
      const box = panel.getBoundingClientRect();
      const last = tile("grey").getBoundingClientRect();
      const shown = `panel ${box.top}-${box.bottom}, tile ${last.top}-${last.bottom}`;
      expect(last.top, shown).toBeGreaterThanOrEqual(box.top - 0.5);
      expect(last.bottom, shown).toBeLessThanOrEqual(box.bottom + 0.5);
      expect({ page: scrollY, scroller: scroller.scrollTop }).toEqual({
        page: pageAt,
        scroller: scrollerAt,
      });
    });
  });

  test("in a 390x400 window, opened on the last colour, its tile is focused and inside the panel", async () => {
    await atViewport(390, 400, async () => {
      const { el, root, panel, trigger, tile } = await mountSixteen(sixteen("en"), "grey");
      await openByClick(el);
      await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
      await el.updateComplete;
      expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
      expect(root.activeElement).toBe(tile("grey"));
      const box = panel.getBoundingClientRect();
      const last = tile("grey").getBoundingClientRect();
      expect(last.top).toBeGreaterThanOrEqual(box.top - 0.5);
      expect(last.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
    });
  });
});

describe("keys that the chooser prevents", () => {
  test("arrow, Home and End presses in the panel are prevented, including a move onto the chosen colour", async () => {
    const { el, panel } = await mountChooser();
    hostSetsValue(el);
    const seen: KeyboardEvent[] = [];
    panel.addEventListener("keydown", (event) => seen.push(event), { capture: true });
    await openByClick(el);
    for (const key of [
      "{ArrowRight}",
      "{ArrowDown}",
      "{ArrowLeft}",
      "{ArrowUp}",
      "{End}",
      "{Home}",
    ])
      await userEvent.keyboard(key);
    // The loop's Home chose red, so this second Home is a move onto the chosen colour.
    await userEvent.keyboard("{Home}");
    expect(seen.map((event) => event.key)).toEqual([
      "ArrowRight",
      "ArrowDown",
      "ArrowLeft",
      "ArrowUp",
      "End",
      "Home",
      "Home",
    ]);
    expect(el.value).toBe("red");
    for (const event of seen) expect(event.defaultPrevented, event.key).toBe(true);
  });

  for (const key of ["{ArrowDown}", "{ArrowUp}", "{Enter}", " "]) {
    test(`${key === " " ? "Space" : key} that opens the closed field is prevented`, async () => {
      const { trigger, panel } = await mountChooser();
      const seen: KeyboardEvent[] = [];
      trigger.addEventListener("keydown", (event) => seen.push(event), { capture: true });
      trigger.focus();
      await userEvent.keyboard(key);
      await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
      expect(seen).toHaveLength(1);
      expect(seen[0]!.defaultPrevented).toBe(true);
    });
  }
});

describe("a key something above the chooser has already handled", () => {
  function preventAbove() {
    host.addEventListener("keydown", (event) => event.preventDefault(), { capture: true });
  }

  test("on the closed field opens nothing", async () => {
    const { trigger, panel } = await mountChooser();
    preventAbove();
    trigger.focus();
    await userEvent.keyboard("{ArrowDown}");
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(panel.matches(":popover-open")).toBe(false);
  });

  test("in the open panel chooses nothing and leaves focus", async () => {
    const { el, root, panel, tile } = await mountChooser();
    const changes = vi.fn();
    el.addEventListener("wt-change", changes);
    await openByClick(el);
    preventAbove();
    await userEvent.keyboard("{ArrowRight}");
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(changes).not.toHaveBeenCalled();
    expect(root.activeElement).toBe(tile("blue"));
    expect(panel.matches(":popover-open")).toBe(true);
  });
});

describe("more ways out of the panel", () => {
  test("Shift+Tab from the checked tile moves focus back out of the chooser and closes the panel", async () => {
    host?.remove();
    await mount(
      `<div><input name="other" /><wt-colour-chooser name="colour" label="Colour" value="blue"></wt-colour-chooser></div>`,
    );
    const el = host.querySelector("wt-colour-chooser")!;
    el.choices = CHOICES;
    await el.updateComplete;
    const other = host.querySelector("input")!;
    const { root, panel, tile } = parts(el);
    await openByClick(el);
    expect(root.activeElement).toBe(tile("blue"));
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
    expect(document.activeElement).toBe(other);
  });

  test("Escape inside an unguarded modal closes only the panel", async () => {
    host?.remove();
    const modal = (await mount(
      `<wt-modal open size="compact"><wt-colour-chooser name="colour" label="Colour" value="blue"></wt-colour-chooser></wt-modal>`,
    )) as HTMLElement & { open: boolean };
    const el = modal.querySelector("wt-colour-chooser")!;
    el.choices = CHOICES;
    await el.updateComplete;
    const { root, trigger, panel } = parts(el);
    await openByClick(el);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(modal.open).toBe(true);
    expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    expect(root.activeElement).toBe(trigger);
  });
});

describe("the page around it", () => {
  test("removed while open and put back, the trigger is no longer expanded", async () => {
    const { el, trigger, panel } = await mountChooser();
    await openByClick(el);
    await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
    el.remove();
    host.append(el);
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  test("show() on the page but before the first render does nothing, and the panel is closed after it", async () => {
    await mount("<div></div>");
    const el = document.createElement("wt-colour-chooser");
    el.choices = CHOICES;
    el.value = "blue";
    host.append(el);
    expect(el.shadowRoot!.querySelector("[popover]")).toBeNull();
    expect(() => el.show()).not.toThrow();
    await el.updateComplete;
    const { trigger, panel } = parts(el);
    expect(panel.matches(":popover-open")).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("tokens", () => {
  test("a palette token repaints the field's square and the tile's square", async () => {
    const { el, trigger, tile } = await mountChooser();
    host.style.setProperty("--wt-color-palette-blue", "rgb(1, 2, 3)");
    await openByClick(el);
    const squares = [
      trigger.querySelector<HTMLElement>('[part="swatch"]')!,
      tile("blue").querySelector<HTMLElement>('[part="swatch"]')!,
    ];
    for (const square of squares)
      expect(getComputedStyle(square).backgroundColor).toBe("rgb(1, 2, 3)");
    expect(
      getComputedStyle(tile("red").querySelector<HTMLElement>('[part="swatch"]')!).backgroundColor,
    ).not.toBe("rgb(1, 2, 3)");
  });

  test("--wt-color-field-fill repaints the field box", async () => {
    const { field } = await mountChooser();
    host.style.setProperty("--wt-color-field-fill", "rgb(4, 5, 6)");
    expect(getComputedStyle(field).backgroundColor).toBe("rgb(4, 5, 6)");
  });

  test("the selected row and its tick use their theme tokens", async () => {
    const { el, tile } = await mountChooser();
    host.style.setProperty("--wt-color-primary", "rgb(7, 8, 9)");
    await openByClick(el);
    const selected = tile("blue");
    const other = tile("grey");
    const tint = () => getComputedStyle(selected).backgroundColor;
    const otherFill = getComputedStyle(other).backgroundColor;
    const tick = selected.querySelector('wt-icon[name="check"]')!;
    expect(getComputedStyle(tick).color).toBe("rgb(7, 8, 9)");
    host.style.setProperty("--wt-color-row-selected", "rgb(70, 80, 90)");
    expect(tint()).toBe("rgb(70, 80, 90)");
    expect(getComputedStyle(other).backgroundColor).toBe(otherFill);
  });

  test("--wt-field-max-width caps the field's width", async () => {
    const { el, field } = await mountChooser();
    host.style.width = "600px";
    expect(el.getBoundingClientRect().width).toBe(600);
    host.style.setProperty("--wt-field-max-width", "200px");
    expect(el.getBoundingClientRect().width).toBe(200);
    expect(field.getBoundingClientRect().width).toBeLessThanOrEqual(200);
  });

  test("every tile is at least --wt-tap-min tall, and the trigger, whose floor is --wt-field-height, is too", async () => {
    const { el, trigger, tiles } = await mountChooser();
    // 52px, as wt-combobox's case uses: the trigger's own floor is --wt-field-height (56px).
    host.style.setProperty("--wt-tap-min", "52px");
    await openByClick(el);
    expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
    expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      parseFloat(getComputedStyle(trigger).getPropertyValue("--wt-field-height")),
    );
    expect(tiles()).toHaveLength(CHOICES.length);
    for (const tile of tiles())
      expect(tile.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  });
});

describe("tokens, in two columns", () => {
  test("--wt-space-2 separates the two columns", async () => {
    await atViewport(1280, 800, async () => {
      const { el } = await mountSixteen();
      host.style.setProperty("--wt-space-2", "11px");
      await openByClick(el);
      expect(columns(el)).toBe(2);
      const group = el.shadowRoot!.querySelector<HTMLElement>('[role="radiogroup"]')!;
      expect(getComputedStyle(group).columnGap).toBe("11px");
    });
  });
});

describe("edges", () => {
  test("with no attributes: no name, an empty label, no value and no tiles", async () => {
    const { el, label, trigger, tiles } = await mountChooser("");
    el.choices = [];
    await el.updateComplete;
    const bare = document.createElement("wt-colour-chooser");
    expect(bare.value).toBe("");
    expect(bare.choices).toEqual([]);
    expect(trigger.hasAttribute("name")).toBe(false);
    expect(label.querySelector(".field-label-text")!.textContent).toBe("");
    expect(tiles()).toEqual([]);
  });

  test("hide() before the first render does nothing", () => {
    const bare = document.createElement("wt-colour-chooser");
    expect(() => bare.hide()).not.toThrow();
  });

  test("with no choices, show() does not throw", async () => {
    const { el, panel } = await mountChooser();
    el.choices = [];
    await el.updateComplete;
    expect(() => el.show()).not.toThrow();
    expect(panel.matches(":popover-open")).toBe(true);
  });

  test("a value set while the panel is open but focus is elsewhere leaves focus where it is", async () => {
    host?.remove();
    await mount(
      `<div><input name="other" /><wt-colour-chooser name="colour" label="Colour" value="blue"></wt-colour-chooser></div>`,
    );
    const el = host.querySelector("wt-colour-chooser")!;
    el.choices = CHOICES;
    await el.updateComplete;
    const other = host.querySelector("input")!;
    const { panel } = parts(el);
    await openByClick(el);
    other.focus();
    el.value = "green";
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(true);
    expect(document.activeElement).toBe(other);
    el.choices = [...CHOICES];
    await el.updateComplete;
    expect(document.activeElement).toBe(other);
  });

  test("an arrow onto the chosen colour from another tile moves focus there and sends nothing", async () => {
    const { el, root, tile } = await mountChooser();
    const changes = vi.fn();
    el.addEventListener("wt-change", changes);
    await openByClick(el);
    tile("grey").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(changes).not.toHaveBeenCalled();
    expect(root.activeElement).toBe(tile("blue"));
  });

  test("every tile but the tab stop is out of the tab order", async () => {
    const { tiles, tile } = await mountChooser();
    for (const t of tiles())
      expect(t.getAttribute("tabindex"), t.dataset.value).toBe(t === tile("blue") ? "0" : "-1");
  });

  test("a value in no choice shows no text in the trigger", async () => {
    const { trigger } = await mountChooser('name="colour" label="Colour" value="pink"');
    expect(trigger.querySelector(".value")!.textContent).toBe("");
  });

  test("the open panel is at least as wide as a wide trigger", async () => {
    const { el, trigger, panel } = await mountChooser();
    el.style.width = `${innerWidth - 16}px`;
    await openByClick(el);
    expect(panel.getBoundingClientRect().width).toBeGreaterThanOrEqual(
      trigger.getBoundingClientRect().width - 0.5,
    );
  });

  test("in a 390px window, long names keep the panel no wider than the window less 16px and 8px in from its right", async () => {
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(390, 700);
    try {
      expect(window.innerWidth).toBe(390);
      const { el, panel } = await mountChooser();
      el.style.width = "160px";
      el.choices = CHOICES.map((choice) => ({
        ...choice,
        label: `${choice.label} with a name long enough to need more room than the window has`,
      }));
      await el.updateComplete;
      await openByClick(el);
      const box = panel.getBoundingClientRect();
      expect(box.width).toBeLessThanOrEqual(innerWidth - 16 + 0.5);
      expect(box.right).toBeLessThanOrEqual(innerWidth - 8 + 0.5);
    } finally {
      await page.viewport(width, height);
    }
  });

  test("reopened with longer names, the panel widens to them and still fits the 390px window", async () => {
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(390, 700);
    try {
      expect(window.innerWidth).toBe(390);
      const { el, trigger, panel } = await mountChooser();
      el.style.marginLeft = "200px";
      el.style.width = "160px";
      await openByClick(el);
      await userEvent.click(trigger);
      await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
      el.choices = CHOICES.map((choice) => ({
        ...choice,
        label: `${choice.label} with a name long enough to need more room than the window has`,
      }));
      await el.updateComplete;
      await openByClick(el);
      const box = panel.getBoundingClientRect();
      expect(box.right).toBeLessThanOrEqual(innerWidth - 8 + 0.5);
      expect(box.width).toBeCloseTo(innerWidth - 16, 0);
    } finally {
      await page.viewport(width, height);
    }
  });
});
