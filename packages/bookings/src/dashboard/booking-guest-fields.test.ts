import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { ALLERGEN_CODES, contentLanguageDisplayName, type AllergenCode } from "@waitron/shared";
import {
  currentContentLanguages,
  EMPTY_REQUIRED,
  focusFirstInvalid,
  setContentLanguages,
} from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import {
  guestFieldErrors,
  type BookingGuestFields,
  type GuestFieldsValue,
} from "./booking-guest-fields.js";
import "./booking-guest-fields.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

const locale = currentLocale();
const languages = currentContentLanguages();
beforeEach(() => {
  setLocale("en");
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en", "ca"] });
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
  setContentLanguages(languages);
});

const BLANK: GuestFieldsValue = { email: "", language: "", allergens: null };

/** Draws the piece as a window does: each change it tells of becomes its value. */
async function draw(
  value: Partial<GuestFieldsValue> = {},
  props: Partial<BookingGuestFields> = {},
) {
  const { el } = await mountWidget<BookingGuestFields>("booking-guest-fields", {
    value: { ...BLANK, ...value },
    ...props,
  });
  const changes: GuestFieldsValue[] = [];
  el.addEventListener("guest-fields-change", (event) => {
    changes.push(event.detail);
    el.value = { ...event.detail };
  });
  const root = el.shadowRoot!;
  const press = async (target: string) => {
    if (target === "switch")
      root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
    else root.querySelector<HTMLElement>(`[data-code="${target}"]`)!.click();
    await el.updateComplete;
  };
  const last = () => changes.at(-1)?.allergens;
  const on = () => root.querySelector("wt-switch")!.checked;
  const pressed = () =>
    [...root.querySelectorAll('[data-code][aria-pressed="true"]')].map((b) =>
      b.getAttribute("data-code"),
    );
  return { el, root, changes, press, last, on, pressed };
}

describe("email and language", () => {
  it("tells of an email and a language, each with the rest of the value", async () => {
    const { el, root, changes } = await draw({ allergens: ["milk"] });
    let inner = 0;
    el.addEventListener("wt-change", () => inner++);
    const email = root.querySelector("wt-input")!;
    expect(email.shadowRoot!.querySelector("input")!.type).toBe("email");
    await page.elementLocator(email.shadowRoot!.querySelector("input")!).fill("ines@example.com");
    expect(changes.at(-1)).toEqual({
      email: "ines@example.com",
      language: "",
      allergens: ["milk"],
    });
    await chooseOption(root.querySelector("wt-combobox")!, "ca");
    expect(changes.at(-1)).toEqual({
      email: "ines@example.com",
      language: "ca",
      allergens: ["milk"],
    });
    expect(inner).toBe(0);
  });

  it("offers the languages guests can read the menu in, each by its own name", async () => {
    const { el, root } = await draw();
    const labels = () => root.querySelector("wt-combobox")!.options.map(({ label }) => label);
    const own = (...codes: string[]) => codes.map((code) => contentLanguageDisplayName(code, code));
    expect(labels()).toEqual(own("es", "en", "ca"));
    setContentLanguages({ defaultLanguage: "es", languages: ["es", "fr"] });
    await el.updateComplete;
    expect(labels()).toEqual(own("es", "fr"));
    // A booking keeps the language it was made in after the venue stops offering it.
    el.value = { ...BLANK, language: "en" };
    await el.updateComplete;
    expect(labels()).toEqual(own("es", "fr", "en"));
  });

  it("keeps the empty language's name whole and small at the top in a narrow window", async () => {
    setLocale("es");
    const { el, root } = await draw();
    el.style.inlineSize = "240px";
    const field = root.querySelector("wt-combobox")!.shadowRoot!;
    await expect
      .poll(() => {
        const label = field.querySelector(".field-label-text")!;
        return label.scrollWidth - label.clientWidth;
      })
      .toBe(0);
    const top = (selector: string) => field.querySelector(selector)!.getBoundingClientRect().top;
    expect(top(".field-label-text") - top(".field")).toBeLessThan(12);
  });

  it("marks the language as required only once there is an email", async () => {
    const { el, root } = await draw();
    const required = () => root.querySelector("wt-combobox")!.required;
    expect(required()).toBe(false);
    el.value = { ...BLANK, email: "i" };
    await el.updateComplete;
    expect(required()).toBe(true);
    el.value = { ...BLANK, email: "  " };
    await el.updateComplete;
    expect(required()).toBe(false);
    expect(root.querySelector("wt-input")!.required).toBe(false);
  });

  it.each<[Partial<GuestFieldsValue>, object]>([
    [{}, {}],
    [{ email: " " }, {}],
    [{ language: "es" }, {}],
    [{ noneChosen: true }, { allergens: EMPTY_REQUIRED }],
    [
      { email: "ines@example.com", noneChosen: true },
      { language: EMPTY_REQUIRED, allergens: EMPTY_REQUIRED },
    ],
    [{ email: " ines@example.com ", language: "es" }, {}],
    [{ email: "ines@example.com" }, { language: EMPTY_REQUIRED }],
    [
      { email: "ines@example", language: "es" },
      { email: "Enter an email address such as name@example.com." },
    ],
    [
      { email: "ines" },
      { email: "Enter an email address such as name@example.com.", language: EMPTY_REQUIRED },
    ],
  ])("checks %j", (value, errors) => {
    expect(guestFieldErrors({ ...BLANK, ...value })).toEqual(errors);
  });
});

describe("allergies", () => {
  it("shows the buttons once switched on, and gives the chosen ones in the usual order", async () => {
    const { root, changes, press, last, on, pressed } = await draw();
    const required = () => root.querySelector("wt-switch")!.required;
    expect([on(), required()]).toEqual([false, false]);
    expect(root.querySelector("[data-code]")).toBeNull();
    await press("switch");
    expect([on(), required()]).toEqual([true, true]);
    expect(root.querySelectorAll("[data-code]").length).toBe(ALLERGEN_CODES.length);
    expect(changes).toEqual([{ ...BLANK, noneChosen: true }]);
    await press("nuts");
    await press("gluten");
    expect(last()).toEqual(["gluten", "nuts"]);
    expect(pressed()).toEqual(["gluten", "nuts"]);
    await press("gluten");
    expect(last()).toEqual(["nuts"]);
    expect(root.querySelector(".allergen-kinds")).toBeNull();
  });

  it.each<[AllergenCode[] | null, string]>([
    [null, "nobody was asked"],
    [[], "the guest answered none"],
  ])("keeps %j (%s) when the switch goes on and off", async (allergens) => {
    const { changes, press, last, on } = await draw({ allergens });
    expect(on()).toBe(false);
    await press("switch");
    await press("switch");
    expect(on()).toBe(false);
    expect(changes.at(-1)).toEqual({ ...BLANK, allergens });
    await press("switch");
    await press("milk");
    await press("milk");
    expect(last()).toEqual(allergens);
    expect(on()).toBe(true);
    await press("milk");
    await press("switch");
    expect(last()).toEqual(allergens);
    expect(on()).toBe(false);
  });

  it("starts on for a booking with allergies, and without them nobody has answered", async () => {
    const { press, last, on, pressed } = await draw({ allergens: ["fish", "milk"] });
    expect(on()).toBe(true);
    expect(pressed()).toEqual(["fish", "milk"]);
    await press("switch");
    expect(last()).toBeNull();
  });

  it("follows a value from outside, and a change of another field leaves the switch alone", async () => {
    const { el, press, last, on } = await draw({ allergens: [] });
    await press("switch");
    el.value = { ...el.value, email: "ines@example.com" };
    await el.updateComplete;
    expect(on()).toBe(true);
    el.value = { ...BLANK, allergens: ["eggs"] };
    await el.updateComplete;
    expect(on()).toBe(true);
    el.value = { ...BLANK, allergens: null };
    await el.updateComplete;
    expect(on()).toBe(false);
    await press("switch");
    await press("milk");
    await press("switch");
    expect(last()).toBeNull();
  });
});

describe("refusals", () => {
  it.each(["email", "language", "allergens"] as const)(
    "shows a refused %s beside its field, where the window can move the focus",
    async (field) => {
      const { el, root } = await draw({ allergens: ["milk"] }, { errors: { [field]: "Refused." } });
      const invalid = await focusFirstInvalid(el.parentElement!);
      expect(invalid).not.toBeNull();
      const target = { email: "wt-input", language: "wt-combobox", allergens: "fieldset" }[field];
      const drawn = root.querySelector(target)!;
      expect(drawn === invalid || drawn.shadowRoot!.contains(invalid)).toBe(true);
      await expect.element(page.elementLocator(drawn).getByText("Refused.")).toBeVisible();
    },
  );
});

it("turns the name red and takes the focus to the buttons, with no sentence, when none is chosen", async () => {
  const { el, root } = await draw({ noneChosen: true }, { errors: { allergens: EMPTY_REQUIRED } });
  const name = root.querySelector("wt-switch")!.shadowRoot!.querySelector("label")!;
  const red = getComputedStyle(name).color;
  const group = root.querySelector("fieldset")!;
  expect(await focusFirstInvalid(el.parentElement!)).toBe(group);
  expect(group.ariaInvalid).toBe("true");
  expect(root.querySelector(".error")).toBeNull();
  el.errors = { allergens: "Refused." };
  await el.updateComplete;
  expect(red).toBe(getComputedStyle(root.querySelector(".error")!).color);
  el.errors = {};
  await el.updateComplete;
  expect(getComputedStyle(name).color).not.toBe(red);
});

it("can be turned off as a whole", async () => {
  const { root } = await draw({ allergens: ["milk"] }, { disabled: true });
  for (const tag of ["wt-input", "wt-combobox", "wt-switch"] as const)
    expect(root.querySelector(tag)!.disabled, tag).toBe(true);
  expect(root.querySelector('[data-code="milk"]')!.matches(":disabled")).toBe(true);
});
