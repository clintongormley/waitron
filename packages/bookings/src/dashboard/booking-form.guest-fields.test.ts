import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import type { AllergenCode } from "@waitron/shared";
import { currentContentLanguages, EMPTY_REQUIRED, setContentLanguages } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import type { BookingForm } from "./booking-form.js";
import "./booking-form.js";
import type { Booking } from "./client.js";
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

const booking = (over: Partial<Booking> = {}): Booking => ({
  id: "bk-1",
  bookingDate: "2026-10-09",
  bookingTime: "20:30:00",
  partySize: 4,
  contactName: "Ines",
  contactPhone: null,
  notes: null,
  tables: [],
  tabId: null,
  status: "booked",
  payments: [],
  ...over,
});
const GUEST = { email: "ines@example.com", language: "ca", allergens: ["nuts", "milk"] } as const;
const guest = () => booking({ ...GUEST, allergens: [...GUEST.allergens] });

async function open(value: Booking | null, props: Partial<BookingForm> = {}) {
  const { el } = await mountWidget<BookingForm>("dashboard-booking-form", {
    open: true,
    booking: value,
    defaultDate: "2026-10-09",
    ...props,
  });
  const fields = el.shadowRoot!.querySelector("booking-guest-fields")!;
  const root = fields.shadowRoot!;
  const sent = vi.fn();
  el.addEventListener("create-booking", (e) => sent((e as CustomEvent).detail));
  el.addEventListener("update-booking", (e) => sent((e as CustomEvent).detail.patch));
  const settle = async () => {
    await el.updateComplete;
    await fields.updateComplete;
  };
  const save =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm]")!;
  const email = root.querySelector("wt-input")!;
  const language = root.querySelector("wt-combobox")!;
  return {
    el,
    fields,
    sent,
    save,
    email,
    language,
    type: async (value: string) => {
      await page.elementLocator(email.shadowRoot!.querySelector("input")!).fill(value);
      await settle();
    },
    speak: async (value: string) => {
      await chooseOption(language, value);
      await settle();
    },
    press: async (code: string) => {
      root.querySelector<HTMLElement>(`[data-code="${code}"]`)!.click();
      await settle();
    },
    askAllergies: async () => {
      root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
      await settle();
    },
    /** What a new booking needs besides the guest's own fields. */
    fill: async () => {
      const values = { "booking-time": "20:30", "party-size": "4", "contact-name": "Ines" };
      for (const [test, value] of Object.entries(values))
        el.shadowRoot!.querySelector(`[data-test="${test}"]`)!.dispatchEvent(
          new CustomEvent("wt-change", { detail: { value } }),
        );
      await settle();
    },
    submit: async () => {
      save.click();
      await settle();
    },
  };
}

it("stands between the guest's name and phone and the notes, and starts empty on a new booking", async () => {
  const { fields } = await open(null);
  expect(fields.previousElementSibling!.lastElementChild!.getAttribute("name")).toBe(
    "contact-phone",
  );
  expect(fields.nextElementSibling!.getAttribute("name")).toBe("notes");
  expect(fields.value).toEqual({ email: "", language: "", allergens: null });
});

it("opens on what the booking holds and sends only what changes, quiet until something does", async () => {
  const { fields, save, sent, press, submit } = await open(guest());
  expect(fields.value).toEqual(GUEST);
  expect(save.disabled).toBe(true);
  await press("fish");
  expect(save.disabled).toBe(false);
  await press("fish");
  expect(save.disabled).toBe(true);
  await press("nuts");
  await submit();
  const patch = sent.mock.lastCall![0];
  expect(patch).toMatchObject({ allergens: ["milk"] });
  expect(patch).not.toHaveProperty("email");
  expect(patch).not.toHaveProperty("language");
});

it("sends none of the three when an edit changes only the guests, and each alone when it changes", async () => {
  const { el, sent, type, speak, submit } = await open(guest());
  el.shadowRoot!.querySelector('[data-test="party-size"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "5" } }),
  );
  await submit();
  expect(sent.mock.lastCall![0]).toStrictEqual({ partySize: 5 });
  const write = el.writeCompletion();
  await speak("en");
  expect(write.succeeded()).toBe(false);
  await submit();
  expect(sent.mock.lastCall![0]).toStrictEqual({ language: "en" });
  const spoken = el.writeCompletion();
  await type("ana@example.com");
  expect(spoken.succeeded()).toBe(false);
  await submit();
  expect(sent.mock.lastCall![0]).toStrictEqual({ email: "ana@example.com" });
});

it("saves the email without the spaces round it, its language and the allergens chosen", async () => {
  const { el, fields, sent, speak, askAllergies, press, submit } = await open(booking());
  // An email input drops the spaces itself, so the piece's own event carries them.
  const detail = { ...fields.value, email: " ines@example.com " };
  fields.dispatchEvent(new CustomEvent("guest-fields-change", { detail }));
  await el.updateComplete;
  await speak("en");
  await askAllergies();
  await press("milk");
  await submit();
  expect(sent.mock.calls).toHaveLength(1);
  expect(sent.mock.lastCall![0]).toMatchObject({
    email: "ines@example.com",
    language: "en",
    allergens: ["milk"],
  });
});

it("leaves the language as it is when the email is emptied, and keeps an answer of no allergies", async () => {
  const { sent, type, submit } = await open(booking({ ...GUEST, allergens: [] }));
  await type("");
  await submit();
  expect(sent.mock.lastCall![0]).toMatchObject({ email: null });
  expect(sent.mock.lastCall![0]).not.toHaveProperty("language");
  expect(sent.mock.lastCall![0]).not.toHaveProperty("allergens");
});

it("saves a language chosen without an email, on a new booking and on a saved one", async () => {
  const added = await open(null);
  await added.fill();
  await added.speak("en");
  await added.submit();
  expect(added.sent.mock.lastCall![0]).toMatchObject({ email: null, language: "en" });
  cleanupWidgets();
  const edited = await open(booking());
  await edited.speak("en");
  await edited.submit();
  expect(edited.sent.mock.lastCall![0]).toMatchObject({ language: "en" });
  expect(edited.sent.mock.lastCall![0]).not.toHaveProperty("email");
});

it("marks a wrong email and a missing language on Save, goes to the first, and saves once both are right", async () => {
  const { save, sent, email, language, type, speak, submit } = await open(booking());
  await type("ines@");
  expect([email.error, language.error]).toEqual(["", ""]);
  await submit();
  expect(sent).not.toHaveBeenCalled();
  expect([email.error, language.error]).toEqual([
    "Enter an email address such as name@example.com.",
    EMPTY_REQUIRED,
  ]);
  expect(save.disabled).toBe(true);
  await expect.poll(deepActiveElement).toBe(email.shadowRoot!.querySelector("input"));
  await type("ines@example.com");
  expect([email.error, language.error]).toEqual(["", EMPTY_REQUIRED]);
  await speak("ca");
  expect(save.disabled).toBe(false);
  await submit();
  expect(sent).toHaveBeenCalledOnce();
});

it.each<[AllergenCode[] | null]>([[null], [[]]])(
  "asks for an allergen while Allergies is on, and has nothing to save once it is off again (%j)",
  async (allergens) => {
    const { fields, save, sent, askAllergies, press, submit } = await open(booking({ allergens }));
    await askAllergies();
    expect(save.disabled).toBe(false);
    await submit();
    expect(sent).not.toHaveBeenCalled();
    expect(fields.errors.allergens).toBe(EMPTY_REQUIRED);
    expect(save.disabled).toBe(true);
    await expect.poll(deepActiveElement).toBe(fields.shadowRoot!.querySelector("fieldset"));
    await press("milk");
    expect(save.disabled).toBe(false);
    await press("milk");
    expect(save.disabled).toBe(true);
    await askAllergies();
    expect([fields.value.allergens, save.disabled]).toEqual([allergens, true]);
  },
);

it("adds a booking with nothing said of allergies once the switch is off again", async () => {
  const { sent, fill, askAllergies, submit } = await open(null);
  await fill();
  await askAllergies();
  await submit();
  expect(sent).not.toHaveBeenCalled();
  await askAllergies();
  await submit();
  expect(sent.mock.lastCall![0]).toMatchObject({ allergens: null });
  expect(sent.mock.lastCall![0]).not.toHaveProperty("noneChosen");
});

it("takes a booking's allergies away when they are switched off, not when the last is unpressed", async () => {
  const { sent, askAllergies, press, submit } = await open(guest());
  await press("nuts");
  await press("milk");
  await submit();
  expect(sent).not.toHaveBeenCalled();
  await askAllergies();
  await submit();
  expect(sent.mock.lastCall![0]).toMatchObject({ allergens: null });
});

it("cannot be changed while the booking is being saved", async () => {
  const { el, fields } = await open(guest(), { busy: true });
  expect(fields.disabled).toBe(true);
  el.busy = false;
  await el.updateComplete;
  expect(fields.disabled).toBe(false);
});

it("saves on Enter in the email", async () => {
  const { sent, type } = await open(guest());
  await type("ana@example.com");
  await userEvent.keyboard("{Enter}");
  expect(sent.mock.lastCall![0]).toMatchObject({ email: "ana@example.com" });
});

it("lines the email, language and allergens up with the fields round them", async () => {
  await page.viewport(1280, 900);
  const { el, fields, email, language } = await open(guest());
  const box = (node: Element) => {
    const { left, right } = node.getBoundingClientRect();
    return { left, right };
  };
  const named = (name: string) => box(el.shadowRoot!.querySelector(`[name=${name}]`)!);
  expect(box(email)).toEqual(named("contact-name"));
  expect(box(language)).toEqual(named("contact-phone"));
  expect(box(fields.shadowRoot!.querySelector("fieldset")!)).toEqual(named("notes"));
});
