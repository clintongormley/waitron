import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import type { TillStationTodayDialog } from "./station-today-dialog.js";
import "./station-today-dialog.js";
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
const destinations = [
  { id: "pass", name: "Pass", isDefault: true, preferred: false },
  { id: "bar", name: "Bar", isDefault: false, preferred: false },
];
async function mount(props: Partial<TillStationTodayDialog> = {}) {
  const { el } = await mountWidget<TillStationTodayDialog>("till-station-today-dialog", {
    stationName: "Grill",
    destinations,
    ...props,
  });
  expect(el.shadowRoot, "the destination dialog renders").not.toBeNull();
  return el;
}
it("offers the default first, shows retained-dishes guidance and sends the chosen destination once", async () => {
  const el = await mount();
  const field = el.shadowRoot!.querySelector("wt-combobox")!;
  expect(field.required).toBe(true);
  expect(field.value).toBe("pass");
  expect(field.options).toEqual([
    { value: "pass", label: "Pass (default)" },
    { value: "bar", label: "Bar" },
  ]);
  expect(el.shadowRoot!.textContent).toContain(
    "Dishes already sent stay on this screen. Dishes placed here by hand stay here too.",
  );
  const heard: unknown[] = [];
  el.addEventListener("station-today-confirm", (e) => heard.push((e as CustomEvent).detail));
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "bar" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
  expect(heard).toEqual([{ sendsToStationId: "bar" }]);
});
it("opens on the station's preferred destination, and still sends another the person picks", async () => {
  const el = await mount({
    destinations: [
      { id: "pass", name: "Pass", isDefault: true, preferred: false },
      { id: "bar", name: "Bar", isDefault: false, preferred: true },
      { id: "pizza", name: "Pizza", isDefault: false, preferred: false },
    ],
  });
  const field = el.shadowRoot!.querySelector("wt-combobox")!;
  expect(field.value).toBe("bar");
  const heard: unknown[] = [];
  el.addEventListener("station-today-confirm", (e) => heard.push((e as CustomEvent).detail));
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "pizza" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(field.value).toBe("pizza");
  el.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
  expect(heard).toEqual([{ sendsToStationId: "pizza" }]);
});
it("opens on the default when no destination is preferred", async () => {
  const el = await mount({
    destinations: [
      { id: "bar", name: "Bar", isDefault: false, preferred: false },
      { id: "pass", name: "Pass", isDefault: true, preferred: false },
    ],
  });
  expect(el.shadowRoot!.querySelector("wt-combobox")!.value).toBe("pass");
});
it("replaces a vanished selection with the default and focuses the refused field with no footer error", async () => {
  const el = await mount({ selected: "bar" });
  el.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.focus();
  el.refusal = "station.destination_invalid";
  el.destinations = [destinations[0]!];
  await el.updateComplete;
  const field = el.shadowRoot!.querySelector("wt-combobox")!;
  expect(field.value).toBe("pass");
  expect(field.error).toBe("That station cannot take the work now.");
  expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(field));
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!.disabled,
  ).toBe(false);
});
it("an empty destination list blocks a host press without emitting a request", async () => {
  const el = await mount({ destinations: [] });
  const heard: unknown[] = [];
  el.addEventListener("station-today-confirm", (e) => heard.push(e));
  const submit = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!;
  expect([submit.variant, submit.disabled]).toEqual(["primary", false]);
  submit.click();
  expect(heard).toEqual([]);
  const missing = el.shadowRoot!.querySelector("wt-combobox")!;
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(missing);
  expect(
    missing.shadowRoot!.querySelector('[aria-invalid="true"][aria-required="true"]'),
  ).not.toBeNull();
  expect(missing.error).toBe("");
  expect([submit.variant, submit.disabled]).toEqual(["secondary", true]);
});
it("a busy dialog keeps its action colour and refuses a duplicate host press", async () => {
  const el = await mount({ busy: true });
  const heard: unknown[] = [];
  el.addEventListener("station-today-confirm", (e) => heard.push(e));
  const submit = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!;
  expect([submit.variant, submit.disabled]).toEqual(["primary", true]);
  submit.click();
  expect(heard).toEqual([]);
});

it("clears a rejected destination's field on a different choice", async () => {
  const el = await mount({ refusal: "station.destination_invalid" });
  const field = el.shadowRoot!.querySelector("wt-combobox")!;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "bar" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(field.error).toBe("");
  expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
});

it("asks about newly arrived dishes before marking the choice", async () => {
  const el = await mount();
  const submit = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!;
  submit.click();
  el.openDishCount = 3;
  await el.updateComplete;
  expect(submit.disabled).toBe(false);
});
it("warns about unfinished dishes and blocks closing until their disposition is chosen", async () => {
  const el = await mount({ openDishCount: 3 });
  expect(el.shadowRoot!.textContent).toContain("3 unfinished dishes");
  const choice = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    'wt-combobox[name="openDishes"]',
  );
  expect(choice).not.toBeNull();
  expect(choice!.required).toBe(true);
  expect(choice!.value).toBe("");
  expect(choice!.options).toEqual([
    { value: "send", label: "Send waiting dishes there" },
    { value: "leave", label: "Leave them here to finish" },
  ]);
  expect(el.shadowRoot!.textContent).toContain("Started dishes stay here.");
  const heard: unknown[] = [];
  el.addEventListener("station-today-confirm", (e) => heard.push((e as CustomEvent).detail));
  const submit = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!;
  expect([submit.variant, submit.disabled]).toEqual(["primary", false]);
  submit.click();
  expect(heard).toEqual([]);
  const missing = choice!;
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(missing);
  expect(
    missing.shadowRoot!.querySelector('[aria-invalid="true"][aria-required="true"]'),
  ).not.toBeNull();
  expect(missing.error).toBe("");
  expect([submit.variant, submit.disabled]).toEqual(["secondary", true]);
  choice!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "leave" } }));
  await el.updateComplete;
  expect(missing.invalid).toBe(false);
  expect([submit.variant, submit.disabled]).toEqual(["primary", false]);
  submit.click();
  expect(heard).toEqual([{ sendsToStationId: "pass", openDishes: "leave" }]);
});
it.each(["en", "es"] as const)(
  "one %s dialog sends waiting dishes to the chosen destination",
  async (locale) => {
    setLocale(locale);
    try {
      const el = await mount({ openDishCount: 1 });
      expect(el.shadowRoot!.querySelectorAll("wt-dialog").length).toBe(1);
      expect(el.shadowRoot!.textContent).toContain(
        locale === "en" ? "1 unfinished dish" : "1 plato pendiente",
      );
      const dest = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        'wt-combobox[name="sendsToStationId"]',
      )!;
      const choice = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        'wt-combobox[name="openDishes"]',
      );
      expect(choice).not.toBeNull();
      dest.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
      choice!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "send" } }));
      await el.updateComplete;
      const heard: unknown[] = [];
      el.addEventListener("station-today-confirm", (e) => heard.push((e as CustomEvent).detail));
      el.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
      expect(heard).toEqual([{ sendsToStationId: "bar", openDishes: "send" }]);
    } finally {
      setLocale("en");
    }
  },
);

it.each([390, 1024])(
  "puts Cancelar at the window's left and its main action at the right on the shared row, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    onTestFinished(() => setLocale("en"));
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, 844);
    const el = await mount();
    sizeActionsAsTheTill(el);
    const row = el.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(
      () => expectActionsSideBySide(row, [es["action.cancel"], es["station_today.close"]]),
      5_000,
    );
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("[data-cancel]"));
  },
);
