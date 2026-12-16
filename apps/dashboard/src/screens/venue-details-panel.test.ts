import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setHelpMode, type WtInput, type WtButton, type WtFormActions } from "@waitron/ui";
import {
  cleanupWidgets,
  mountWidget,
  reattachAfterDetachedUpdate,
} from "../widgets/test-helpers.js";
import { venueDetailsFixture } from "../testing/venue-details-fixture.js";
import { fill, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { VenueDetailsModel, VenueDetailWrite } from "../api/venue-api.js";
import "./venue-details-panel.js";

type Panel = HTMLElementTagNameMap["dashboard-venue-details-panel"];
const q = <T extends HTMLElement = HTMLElement>(el: Panel, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const field = (el: Panel, name: string) => q<WtInput>(el, `[name="${name}"]`)!;
const actions = (el: Panel) => q<WtFormActions>(el, "wt-form-actions")!;
const save = (el: Panel) => q<WtButton>(el, "[data-test=save]")!;
const change = (el: Panel, name: string, value: string) =>
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
const flush = async (el: Panel) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
};
const click = async (el: Panel, selector: string) => {
  q(el, selector)!.click();
  await flush(el);
};
function rig(model = venueDetailsFixture()) {
  let current = model;
  const liveData = new LiveData();
  const api = {
    liveData,
    getVenueDetails: vi.fn(async () => structuredClone(current)),
    patchVenueDetails: vi.fn(async (body: VenueDetailWrite) => {
      current = { ...current, details: { ...current.details, ...body.changes } };
      return { changed: true, model: structuredClone(current) };
    }),
  } as unknown as DashboardApi;
  return {
    api,
    model,
    set(value: VenueDetailsModel) {
      current = value;
    },
    async notify(el: Panel, source = "settings.business_day") {
      liveData.invalidate([{ type: source }]);
      await vi.waitFor(() => expect(api.getVenueDetails).toHaveBeenCalledTimes(2));
      await flush(el);
    },
  };
}
async function mount(api: DashboardApi, readOnly = false, section: Panel["section"] = "venue") {
  const { el } = await mountWidget<Panel>("dashboard-venue-details-panel", {
    api,
    readOnly,
    section,
  });
  await flush(el);
  return el;
}
async function editing(api: DashboardApi) {
  const el = await mount(api);
  await click(el, "[data-test=edit]");
  return el;
}
afterEach(() => {
  cleanupWidgets();
  setHelpMode(false);
  vi.restoreAllMocks();
  setLocale("es-ES");
});

it("shows the saved issuer and venue values as text without a second page h1", async () => {
  setLocale("en-GB");
  const api = rig().api;
  const el = await mount(api);
  const business = await mount(api, false, "business");
  expect(rows(q(business, "[data-test=issuer]"))).toEqual([
    "Legal name: Issuer SL",
    "Tax ID: B12345678",
    "Country: Spain",
    "Registered business address: Calle Fiscal 8, 28013 Madrid",
    "Bank account: Not set",
  ]);
  expect(q(el, "[data-test=saved-name]")?.textContent?.trim()).toBe("Venue");
  const street = q(el, "[data-test=saved-addressLine1]")!;
  expect(street.nextElementSibling!.getBoundingClientRect().top).toBeGreaterThan(
    street.getBoundingClientRect().bottom,
  );
  expect(q(el, "h1")).toBeNull();
  expect(q(business, "h1")).toBeNull();
  expect(q(el, "[data-test=edit]")).not.toBeNull();
});
it("shows loading shapes until the venue details arrive", async () => {
  const { api, model } = rig();
  const pending = deferred<VenueDetailsModel>();
  vi.mocked(api.getVenueDetails).mockReturnValueOnce(pending.promise);
  const el = await mount(api);
  try {
    await expect.poll(() => q(el, "wt-placeholder")?.checkVisibility()).toBe(true);
    expect(q(el, "[data-test=edit]")).toBeNull();
  } finally {
    pending.resolve(model);
  }
  await expect.poll(() => q(el, "[data-test=saved-name]")).not.toBeNull();
  expect(q(el, "wt-placeholder")).toBeNull();
});
it("offers no edit to a read-only supervisor", async () => {
  const el = await mount(rig().api, true);
  expect(q(el, "[data-test=saved-name]")?.textContent?.trim()).toBe("Venue");
  expect(q(el, "[data-test=edit]")).toBeNull();
  expect(q(el, "wt-input")).toBeNull();
});
it("draws semantic shared fields and explicit unset text for a locked province", async () => {
  setLocale("en-GB");
  const el = await editing(rig(venueDetailsFixture({ province: null, addressLine2: null })).api);
  expect(
    [...el.shadowRoot!.querySelectorAll("wt-input, wt-address-lookup")].map((input) =>
      input.getAttribute("name"),
    ),
  ).toEqual(["venueName", "addressLine1", "addressLine2", "city"]);
  expect(q(el, "[data-test=locked-province]")?.textContent).toContain("Not set");
  expect(q(el, "[data-test=locked-postalCode]")?.textContent).toContain("28001");
  expect(q(el, "[data-test=reason-postalCode]")?.textContent?.trim()).toBe(
    "This geography cannot be changed here.",
  );
  expect(field(el, "venueName").required).toBe(true);
});

it.each([
  ["en-GB", "Time zone", "Central European Time"],
  ["es-ES", "Zona horaria", "hora de Europa central"],
  ["ca-ES", "Fus horari", "hora d’Europa central"],
  ["ca-ES-valencia", "Fus horari", "hora d’Europa central"],
])("shows the time zone as a read-only row while editing (%s)", async (locale, label, zone) => {
  setLocale(locale);
  const el = await editing(rig().api);
  expect(q(el, "[name=timeZone]")).toBeNull();
  expect(q(el, "wt-combobox")).toBeNull();
  const row = q(el, "[data-test=locked-timeZone]")!;
  expect(text(row)).toBe(zone);
  expect(text(row.previousElementSibling)).toBe(label);
  expect(q(el, "[data-test=reason-timeZone]")).toBeNull();
  expect(row.hasAttribute("aria-describedby")).toBe(false);
});

it("saves a changed postcode with one press and nothing else to press", async () => {
  const { api, model } = rig();
  const el = await editing(api);
  change(el, "postalCode", "28002");
  await flush(el);
  expect(
    [...q(el, "form")!.querySelectorAll("wt-button")].map((button) =>
      button.getAttribute("data-test"),
    ),
  ).toEqual(["cancel", "save"]);
  await click(el, "[data-test=save]");
  expect(api.patchVenueDetails).toHaveBeenCalledExactlyOnceWith({
    changes: { postalCode: "28002" },
    expected: model.details,
  });
  expect(q(el, "form")).toBeNull();
});

it.each([
  ["en-GB", "postcode_province", "That postcode is in another province."],
  ["es-ES", "postcode_province", "Ese código postal está en otra provincia."],
  ["ca-ES", "postcode_province", "Aquest codi postal és en una altra província."],
  ["ca-ES-valencia", "postcode_province", "Este codi postal és en una altra província."],
  ["en-GB", "postcode", "This postcode is not valid."],
  ["es-ES", "postcode", "Este código postal no es válido."],
  ["ca-ES", "postcode", "Aquest codi postal no és vàlid."],
  ["ca-ES-valencia", "postcode", "Este codi postal no és vàlid."],
])(
  "says on the field why the server refused a postcode, until it is corrected (%s, %s)",
  async (locale, reason, sentence) => {
    setLocale(locale);
    const { api } = rig();
    vi.mocked(api.patchVenueDetails).mockRejectedValueOnce({
      code: "venue.detail_invalid",
      params: { field: "postalCode", reason },
    });
    const el = await editing(api);
    change(el, "postalCode", "08001");
    await flush(el);
    await click(el, "[data-test=save]");
    expect(field(el, "postalCode").error).toBe(sentence);
    expect(save(el).disabled).toBe(false);
    change(el, "postalCode", "28003");
    await flush(el);
    expect(field(el, "postalCode").error).toBe("");
    await click(el, "[data-test=save]");
    expect(api.patchVenueDetails).toHaveBeenCalledTimes(2);
  },
);

it.each([
  ["en-GB", "Central European Time"],
  ["es-ES", "hora de Europa central"],
])("writes the saved time zone in words (%s)", async (locale, zone) => {
  setLocale(locale);
  const el = await mount(rig().api);
  expect(q(el, "[data-test=saved-timeZone]")!.textContent!.trim()).toBe(zone);
});

it("saves a normalized venue name without a hint", async () => {
  setLocale("en-GB");
  const { api, model } = rig();
  const el = await editing(api);
  change(el, "venueName", "  Cafe\u0301  ");
  await flush(el);
  const name = field(el, "venueName");
  expect(name.nextElementSibling).toBeNull();
  expect(name.shadowRoot!.querySelector("input")?.getAttribute("aria-describedby")).toBeNull();
  expect(q(el, "[data-test=address-notice]")).toBeNull();
  expect(save(el).disabled).toBe(false);
  await click(el, "[data-test=save]");
  expect(api.patchVenueDetails).toHaveBeenCalledExactlyOnceWith({
    changes: { name: "Café" },
    expected: model.details,
  });
  expect(q(el, "wt-input")).toBeNull();
  expect(q(el, "[data-test=saved-name]")?.textContent?.trim()).toBe("Café");
});

it("saves a name-only correction without adding or validating legacy-null address values", async () => {
  const { api, model } = rig(
    venueDetailsFixture({ addressLine1: null, postalCode: null, city: null, province: null }),
  );
  const el = await editing(api);
  change(el, "venueName", "Corrected");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(api.patchVenueDetails).toHaveBeenCalledExactlyOnceWith({
    changes: { name: "Corrected" },
    expected: model.details,
  });
});
it("marks every bad changed field, focuses the first and disables only until fixed", async () => {
  setLocale("en-GB");
  const { api } = rig();
  const el = await editing(api);
  change(el, "addressLine1", " ");
  change(el, "city", " ");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(field(el, "addressLine1").error).toBe("Enter a value.");
  expect(field(el, "city").error).toBe("Enter a value.");
  expect(el.shadowRoot!.activeElement).toBe(field(el, "addressLine1"));
  expect(field(el, "addressLine1").shadowRoot!.activeElement?.getAttribute("name")).toBe(
    "addressLine1",
  );
  expect(actions(el).error).toBe("2 fields are not valid.");
  expect(save(el).disabled).toBe(true);
  expect(api.patchVenueDetails).not.toHaveBeenCalled();
  change(el, "addressLine1", "New street");
  change(el, "city", "Madrid");
  await flush(el);
  expect(save(el).disabled).toBe(false);
  await click(el, "[data-test=save]");
  expect(api.patchVenueDetails).toHaveBeenCalledOnce();
});
it.each([
  ["ca-ES", "Aquest camp és obligatori."],
  ["ca-ES-valencia", "Este camp és obligatori."],
])("shows the required venue name beside its field in %s", async (locale, message) => {
  setLocale(locale);
  const el = await editing(rig().api);
  change(el, "venueName", " ");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(field(el, "venueName").error).toBe(message);
});

it("maps a server name refusal to venueName with a retryable Save", async () => {
  setLocale("en-GB");
  const { api } = rig();
  vi.mocked(api.patchVenueDetails).mockRejectedValue({
    code: "venue.detail_invalid",
    params: { field: "name", reason: "length" },
  });
  const el = await editing(api);
  change(el, "venueName", "New name");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(field(el, "venueName").error).not.toBe("");
  expect(field(el, "city").error).toBe("");
  expect(el.shadowRoot!.activeElement).toBe(field(el, "venueName"));
  expect(actions(el).error).toBe("1 field is not valid.");
  expect(save(el).disabled).toBe(false);
});
it("keeps the draft and opening expected values across an external edit; Cancel adopts latest", async () => {
  const r = rig();
  const el = await editing(r.api);
  change(el, "addressLine1", "My street");
  await flush(el);
  field(el, "addressLine1").focus();
  r.set(venueDetailsFixture({ name: "Other editor", city: "Toledo" }));
  await r.notify(el);
  expect(field(el, "addressLine1").value).toBe("My street");
  expect(field(el, "venueName").value).toBe("Venue");
  expect(el.shadowRoot!.activeElement).toBe(field(el, "addressLine1"));
  await click(el, "[data-test=save]");
  expect(r.api.patchVenueDetails).toHaveBeenCalledExactlyOnceWith({
    changes: { addressLine1: "My street" },
    expected: r.model.details,
  });
  await click(el, "[data-test=edit]");
  change(el, "addressLine1", "Discard");
  await flush(el);
  await click(el, "[data-test=cancel]");
  expect(q(el, "[data-test=saved-name]")?.textContent?.trim()).toBe("Other editor");
  expect(q(el, "[data-test=saved-addressLine1]")?.textContent?.trim()).toBe("My street");
});
it("a lock arriving while editing leaves the typed value in its field, with the reason beneath", async () => {
  setLocale("en-GB");
  const r = rig();
  const el = await editing(r.api);
  change(el, "city", "Toledo");
  await flush(el);
  const locked = venueDetailsFixture();
  locked.hasSales = true;
  locked.policy.city = { decision: "refuse", reasons: ["sales"] };
  locked.policy.dayCutover = { decision: "refuse", reasons: ["sales"] };
  r.set(locked);
  await r.notify(el, "sales");
  expect(field(el, "city").value).toBe("Toledo");
  expect(q(el, "[data-test=reason-city]")?.textContent).toContain("sales");
  await click(el, "[data-test=save]");
  expect(r.api.patchVenueDetails).toHaveBeenCalledWith({
    changes: { city: "Toledo" },
    expected: r.model.details,
  });
});
it("a successful write closes the editor before a failed refresh and never resends", async () => {
  setLocale("en-GB");
  const { api } = rig();
  vi.mocked(api.getVenueDetails)
    .mockResolvedValueOnce(venueDetailsFixture())
    .mockRejectedValue({ code: "connection.failed" });
  const el = await editing(api);
  change(el, "addressLine1", "New street");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(q(el, "wt-input")).toBeNull();
  expect(q(el, "[data-test=saved-addressLine1]")?.textContent?.trim()).toBe("New street");
  expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent).toContain("reach the box");
  expect(api.patchVenueDetails).toHaveBeenCalledOnce();
});
it("read failures and recovery cannot erase an action refusal", async () => {
  setLocale("en-GB");
  const r = rig();
  vi.mocked(r.api.patchVenueDetails).mockRejectedValue({
    code: "venue.detail_changed",
    params: { field: "addressLine1" },
  });
  const el = await editing(r.api);
  change(el, "addressLine1", "Mine");
  await flush(el);
  await click(el, "[data-test=save]");
  const refusal = field(el, "addressLine1").error;
  expect(refusal).toContain("changed");
  vi.mocked(r.api.getVenueDetails).mockRejectedValueOnce({ code: "connection.failed" });
  await r.notify(el);
  expect(field(el, "addressLine1").error).toBe(refusal);
  vi.mocked(r.api.getVenueDetails).mockResolvedValue(venueDetailsFixture({ name: "Newest" }));
  r.api.liveData!.invalidate([{ type: "settings.business_day" }]);
  await flush(el);
  await flush(el);
  expect(field(el, "addressLine1").error).toBe(refusal);
  expect(actions(el).error).toBe("1 field is not valid.");
});
it("does not PATCH or prompt when all values are unchanged, and keeps the quiet form open", async () => {
  const { api } = rig();
  const el = await editing(api);
  expect([save(el).variant, save(el).disabled]).toEqual(["secondary", true]);
  await click(el, "[data-test=save]");
  expect(api.patchVenueDetails).not.toHaveBeenCalled();
  expect(q(el, "wt-input")).not.toBeNull();
  expect([save(el).variant, save(el).disabled]).toEqual(["secondary", true]);
});

it("an unrelated edit keeps the server's field refusal until that field is edited", async () => {
  setLocale("en-GB");
  const { api } = rig();
  vi.mocked(api.patchVenueDetails).mockRejectedValue({
    code: "venue.detail_changed",
    params: { field: "addressLine1" },
  });
  const el = await editing(api);
  change(el, "addressLine1", "Mine");
  await flush(el);
  await click(el, "[data-test=save]");
  const refusal = field(el, "addressLine1").error;
  expect(refusal).toContain("changed");
  change(el, "addressLine2", "Upstairs");
  await flush(el);
  expect(field(el, "addressLine1").error).toBe(refusal);
  change(el, "addressLine1", "Corrected");
  await flush(el);
  expect(field(el, "addressLine1").error).toBe("");
});
it("keeps the opening read generation separate from a reopened panel", async () => {
  const { api } = rig();
  let complete!: (value: VenueDetailsModel) => void;
  vi.mocked(api.getVenueDetails)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    )
    .mockResolvedValue(venueDetailsFixture({ name: "Reopened" }));
  const el = await mount(api);
  expect(q(el, "[role=status]")).not.toBeNull();
  const host = el.parentElement!;
  el.remove();
  host.append(el);
  await flush(el);
  expect(q(el, "[data-test=saved-name]")?.textContent?.trim()).toBe("Reopened");
  complete(venueDetailsFixture({ name: "Old generation" }));
  await flush(el);
  expect(q(el, "[data-test=saved-name]")?.textContent?.trim()).toBe("Reopened");
  expect(api.liveData!.interests).toHaveLength(6);
  el.remove();
  expect(api.liveData!.interests).toEqual([]);
});
it("a detached save cannot replace a reopened panel's new saved values", async () => {
  const r = rig();
  let complete!: (value: { changed: boolean; model: VenueDetailsModel }) => void;
  vi.mocked(r.api.patchVenueDetails).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const el = await editing(r.api);
  change(el, "addressLine1", "Old request");
  await flush(el);
  q(el, "[data-test=save]")!.click();
  await flush(el);
  const host = el.parentElement!;
  el.remove();
  r.set(venueDetailsFixture({ name: "Reopened" }));
  host.append(el);
  await flush(el);
  const reread = deferred<VenueDetailsModel>();
  vi.mocked(r.api.getVenueDetails).mockImplementationOnce(() => reread.promise);
  complete({ changed: true, model: venueDetailsFixture({ name: "Old reply" }) });
  await flush(el);
  await flush(el);
  expect(q(el, "[data-test=saved-name]")?.textContent?.trim()).toBe("Reopened");
  reread.resolve(venueDetailsFixture({ name: "Reopened" }));
});
it("shows a refusal without a visible field at the bottom without disabling retry", async () => {
  setLocale("en-GB");
  const { api } = rig();
  vi.mocked(api.patchVenueDetails).mockRejectedValue({
    code: "authorization.not_permitted",
    params: { field: "body" },
  });
  const el = await editing(api);
  change(el, "addressLine1", "New street");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(actions(el).error).toBe("You don't have permission to do that.");
  expect(save(el).disabled).toBe(false);
  expect(
    [...el.shadowRoot!.querySelectorAll<WtInput>("wt-input, wt-address-lookup")].every(
      (field) => field.error === "",
    ),
  ).toBe(true);
});

it("leaves the address notice out of the edit form", async () => {
  setLocale("en-GB");
  const { api } = rig();
  const el = await editing(api);
  const business = await mount(api, false, "business");
  expect(q(el, "[data-test=address-notice]")).toBeNull();
  change(el, "addressLine1", "Corrected address");
  await flush(el);
  expect(q(el, "[data-test=address-notice]")).toBeNull();
  expect(q(business, "[data-test=issuer]")?.textContent).toContain("Issuer SL");
});

it("keeps field messages quiet until Save is pressed, and marks only the field at fault", async () => {
  setLocale("en-GB");
  const el = await editing(rig().api);
  change(el, "venueName", "Renamed");
  change(el, "city", "Toledo");
  await flush(el);
  expect(field(el, "city").nextElementSibling).toBeNull();
  change(el, "postalCode", "4");
  await flush(el);
  expect(field(el, "postalCode").error).toBe("");
  change(el, "venueName", "");
  await flush(el);
  expect(field(el, "venueName").shadowRoot!.querySelector("input")?.placeholder).toBe("");
  change(el, "venueName", "Renamed");
  change(el, "postalCode", "28001");
  change(el, "addressLine1", " ");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(field(el, "addressLine1").error).toBe("Enter a value.");
  for (const name of ["venueName", "city"]) {
    expect(field(el, name).nextElementSibling).toBeNull();
    expect(field(el, name).shadowRoot!.querySelector("[data-hint]")).toBeNull();
  }
  expect(q(el, "[data-test=address-notice]")).toBeNull();
  expect(save(el).disabled).toBe(true);
  change(el, "addressLine1", "New street");
  await flush(el);
  expect(save(el).disabled).toBe(false);
});

it("explains an unavailable country beside the changed city and leaves retry available", async () => {
  setLocale("en-GB");
  const { api } = rig();
  vi.mocked(api.patchVenueDetails).mockRejectedValue({
    code: "venue.detail_invalid",
    params: { field: "city", reason: "country_unavailable" },
  });
  const el = await editing(api);
  change(el, "city", "New town");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(field(el, "city").error).toBe("This geography cannot be changed here.");
  expect(save(el).disabled).toBe(false);
});

const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const lines = (el: Panel) =>
  [...(q(el, "[data-test=address]")?.children ?? [])].map((line) => text(line));
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const cards = (el: Panel) => [...el.shadowRoot!.querySelectorAll("section.settings-card")];
function rows(card: Element | null | undefined): string[] {
  return [...(card?.querySelectorAll("dt") ?? [])].map(
    (label) => `${text(label)}: ${text(label.nextElementSibling)}`,
  );
}

it("shows the legal name, tax ID and country name as labelled rows outside the form, in view and edit mode", async () => {
  setLocale("en-GB");
  const api = rig().api;
  const el = await mount(api);
  const business = await mount(api, false, "business");
  const expected = [
    "Legal name: Issuer SL",
    "Tax ID: B12345678",
    "Country: Spain",
    "Registered business address: Calle Fiscal 8, 28013 Madrid",
    "Bank account: Not set",
  ];
  expect(rows(q(business, "[data-test=issuer]"))).toEqual(expected);
  await click(el, "[data-test=edit]");
  expect(rows(q(business, "[data-test=issuer]"))).toEqual(expected);
  expect(q(el, "[data-test=issuer]")).toBeNull();
  expect(q(el, "form")).not.toBeNull();
});

it("names the country in the screen's language", async () => {
  setLocale("es");
  const el = await mount(rig().api, false, "business");
  expect(rows(q(el, "[data-test=issuer]"))).toEqual([
    "Razón social: Issuer SL",
    "NIF: B12345678",
    "País: España",
    "Domicilio fiscal del negocio: Calle Fiscal 8, 28013 Madrid",
    `${t("venue_details.bank_account")}: ${t("venue_details.unset")}`,
  ]);
});

it("shows the bank account's IBAN in groups of four and its bank, and only the IBAN when there is no bank name", async () => {
  setLocale("en-GB");
  const model = venueDetailsFixture();
  model.bankAccount = { iban: "ES9121000418450200051332", bankName: "CaixaBank" };
  const el = await mount(rig(model).api, false, "business");
  expect(text(q(el, "[data-test=saved-bankAccount]"))).toBe(
    "ES91 2100 0418 4502 0005 1332 CaixaBank",
  );
  const unnamed = venueDetailsFixture();
  unnamed.bankAccount = { iban: "GB82WEST12345698765432", bankName: null };
  cleanupWidgets();
  const other = await mount(rig(unnamed).api, false, "business");
  expect(text(q(other, "[data-test=saved-bankAccount]"))).toBe("GB82 WEST 1234 5698 7654 32");
});

it("shows an unknown country code as the code itself in this browser", async () => {
  setLocale("en-GB");
  const model = venueDetailsFixture();
  model.issuer.country = "XQ";
  const el = await mount(rig(model).api, false, "business");
  expect(text(q(el, "[data-test=saved-country]"))).toBe("XQ");
});

it("shows a stored country that is not a code as stored, rather than failing to draw", async () => {
  setLocale("en-GB");
  const model = venueDetailsFixture();
  model.issuer.country = "Not a code";
  const el = await mount(rig(model).api, false, "business");
  expect(text(q(el, "[data-test=saved-country]"))).toBe("Not a code");
});

it("draws Business and Venue cards headed by h2s, with Business actions beside their values", async () => {
  setLocale("en-GB");
  const api = rig().api;
  const el = await mount(api);
  const identity = await mount(api, false, "business");
  const [business] = cards(identity);
  const [venue] = cards(el);
  expect([business, venue].map((card) => text(card!.querySelector("h2")))).toEqual([
    "Business",
    "Venue",
  ]);
  expect(business!.getAttribute("aria-labelledby")).toBe(business!.querySelector("h2")!.id);
  expect(venue!.getAttribute("aria-labelledby")).toBe(venue!.querySelector("h2")!.id);
  expect(q(identity, "[data-test=issuer]")).toBe(business);
  expect(rows(venue).map((row) => row.split(":")[0])).toEqual([
    "Venue name",
    "Address",
    "Time zone",
  ]);
  expect(business!.querySelector("header wt-button")).toBeNull();
  expect(business!.textContent).toContain("Invoices and tax records carry these details.");
  expect(
    [...business!.querySelectorAll("dt")].map((label) => {
      const action = label.parentElement!.querySelector("wt-button");
      return [
        text(label),
        text(action),
        action?.shadowRoot?.querySelector("button")?.getAttribute("aria-label"),
      ];
    }),
  ).toEqual([
    ["Legal name", "Change", "Change legal name"],
    ["Tax ID", "", undefined],
    ["Country", "", undefined],
    ["Registered business address", "Change", "Change registered address"],
    ["Bank account", "Change", "Change bank account"],
  ]);
  expect(q(el, "[data-test=edit]")!.closest("header")?.parentElement).toBe(venue);
});

it.each([
  ["business", "Business"],
  ["venue", "Venue"],
] as const)("shows the %s card with no action when read-only", async (section, heading) => {
  setLocale("en-GB");
  const el = await mount(rig().api, true, section);
  expect(cards(el).map((card) => text(card.querySelector("h2")))).toEqual([heading]);
  expect(el.shadowRoot!.querySelectorAll("section.settings-card wt-button")).toHaveLength(0);
});

it("reads Venue before the business-day editor", async () => {
  const el = await mount(rig().api);
  const order = [
    ...el.shadowRoot!.querySelectorAll(
      "section.settings-card, dashboard-business-day-start-editor",
    ),
  ].map((node) => (node.localName === "section" ? node.querySelector("h2")!.id : node.localName));
  expect(order).toEqual([
    cards(el)[0]!.querySelector("h2")!.id,
    "dashboard-business-day-start-editor",
  ]);
});

it.each([
  [{}, ["Calle Mayor 1", "28001 Madrid"]],
  [{ addressLine2: "Piso 2" }, ["Calle Mayor 1", "Piso 2", "28001 Madrid"]],
  [{ postalCode: "28901", city: "Getafe" }, ["Calle Mayor 1", "28901 Getafe", "Madrid"]],
  [
    { postalCode: "03001", city: "Alicante", province: "Alicante/Alacant" },
    ["Calle Mayor 1", "03001 Alicante"],
  ],
])(
  "shows the saved address as one unlabelled block, its province on a line of its own unless it names the city (%o)",
  async (details, expected) => {
    setLocale("en-GB");
    const el = await mount(rig(venueDetailsFixture(details)).api);
    expect(lines(el)).toEqual(expected);
    const labels = [...el.shadowRoot!.querySelectorAll("dt")].map((label) => text(label));
    for (const perLine of ["Street address", "Address line 2", "Postcode", "City", "Province"])
      expect(labels).not.toContain(perLine);
    expect(labels).toEqual(expect.arrayContaining(["Venue name", "Time zone"]));
    expect(labels).not.toContain("Business day starts at");
  },
);

it.each([
  ["en-GB", "Locked: the venue has recorded sales.", "recorded sales"],
  ["es", "Bloqueado: el local tiene ventas registradas.", "ventas registradas"],
])("says the sales lock once beneath the affected field (%s)", async (locale, sentence, stem) => {
  setLocale(locale);
  const r = rig();
  const el = await editing(r.api);
  const locked = venueDetailsFixture();
  locked.hasSales = true;
  for (const key of ["city", "dayCutover"] as const)
    locked.policy[key] = { decision: "refuse", reasons: ["sales"] };
  r.set(locked);
  await r.notify(el, "sales");
  const note = q(el, "[data-test=reason-city]")!;
  expect(count(text(note), stem)).toBe(1);
  expect(text(note)).toBe(sentence);
  expect(q(el, "[data-test=reason-dayCutover]")).toBeNull();
});

it("puts a sales-lock refusal from the server beside its field in words that read on their own", async () => {
  setLocale("en-GB");
  const { api } = rig();
  vi.mocked(api.patchVenueDetails).mockRejectedValue({
    code: "venue.detail_locked",
    params: { field: "addressLine1", reason: "sales" },
  });
  const el = await editing(api);
  change(el, "addressLine1", "Different street");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(field(el, "addressLine1").error).toBe("Locked: the venue has recorded sales.");
  expect(actions(el).error).toBe("1 field is not valid.");
});

it.each(["en-GB", "es-ES"])(
  "explains the locked province only through Help in %s",
  async (locale) => {
    setLocale(locale);
    setHelpMode(false);
    const el = await editing(rig().api);
    expect(q(el, "[data-test=reason-province]")).toBeNull();
    const row = q(el, "[data-test=locked-province]")!;
    const help = row.previousElementSibling?.querySelector("wt-help-tooltip");
    expect(help).toBeInstanceOf(HTMLElement);
    expect(getComputedStyle(help!).display).toBe("none");

    setHelpMode(true);
    await expect.poll(() => getComputedStyle(help!).display).not.toBe("none");
    const labelText = new Range();
    labelText.selectNodeContents(help!.parentElement!);
    labelText.setEndBefore(help!);
    const trigger = help!.shadowRoot!.querySelector("button")!;
    expect(trigger.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      labelText.getBoundingClientRect().right,
    );
    expect(trigger.getAttribute("aria-label")).toBe(
      fill("help.badge_label", { part: t("venue_details.province") }),
    );
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true");
    expect(help!.textContent?.trim()).toBe(t("venue_details.province_help"));
    expect(save(el).disabled).toBe(true);
  },
);

it("lets the browser fill the venue's postal address", async () => {
  const el = await editing(rig().api);
  const autocomplete: Record<string, string | null> = {};
  for (const name of ["addressLine1", "addressLine2", "postalCode", "city"]) {
    await field(el, name).updateComplete;
    autocomplete[name] = field(el, name)
      .shadowRoot!.querySelector("input")!
      .getAttribute("autocomplete");
  }
  expect(autocomplete).toEqual({
    addressLine1: "section-venue address-line1",
    addressLine2: "section-venue address-line2",
    postalCode: "section-venue postal-code",
    city: "section-venue address-level2",
  });
});

it.each([
  [1280, true],
  [390, false],
])("puts postcode and city on one row only on a wide window (%i px)", async (width, sideBySide) => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, 800);
  try {
    const el = await editing(rig().api);
    const postcode = field(el, "postalCode").getBoundingClientRect();
    const city = field(el, "city").getBoundingClientRect();
    if (sideBySide) {
      expect(city.top).toBe(postcode.top);
      expect(city.left).toBeGreaterThan(postcode.right);
    } else expect(city.top).toBeGreaterThan(postcode.bottom);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("keeps every field within the form width token on a wide window", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 800);
  try {
    const el = await editing(rig().api);
    const probe = document.createElement("div");
    probe.style.width = "var(--wt-form-max-width)";
    el.shadowRoot!.appendChild(probe);
    const form = probe.getBoundingClientRect().width;
    expect(form).toBeGreaterThan(0);
    expect(
      q(el, "section.settings-card[data-editing]")!.getBoundingClientRect().width,
    ).toBeGreaterThan(form);
    const fields = [...el.shadowRoot!.querySelectorAll("wt-input, wt-combobox, wt-address-lookup")];
    expect(fields.length).toBeGreaterThan(0);
    for (const input of fields)
      expect(input.getBoundingClientRect().width).toBeLessThanOrEqual(form);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("lines a locked row's value up with the Business card's values on a wide window", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 800);
  try {
    const api = rig().api;
    const el = await editing(api);
    const business = await mount(api, false, "business");
    const lockedLeft = q(el, "[data-test=locked-timeZone]")!.getBoundingClientRect().left;
    const viewLeft = q(business, "[data-test=saved-legalName]")!.getBoundingClientRect().left;
    expect(Math.abs(lockedLeft - viewLeft)).toBeLessThanOrEqual(1);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("puts city below a locked postcode on a wide window", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 800);
  try {
    const locked = venueDetailsFixture();
    locked.policy.postalCode = { decision: "refuse", reasons: ["sales"] };
    const el = await editing(rig(locked).api);
    const postcode = q(el, "[data-test=locked-postalCode]")!.getBoundingClientRect();
    const city = field(el, "city").getBoundingClientRect();
    expect(city.top).toBeGreaterThan(postcode.bottom);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("draws the open Venue card's border in the primary colour", async () => {
  const api = rig().api;
  const el = await editing(api);
  const business = await mount(api, false, "business");
  const probe = document.createElement("div");
  probe.style.color = "var(--wt-color-primary)";
  el.shadowRoot!.appendChild(probe);
  const primary = getComputedStyle(probe).color;
  probe.remove();
  const card = q(el, "section.settings-card[data-editing]")!;
  expect(getComputedStyle(card).borderTopColor).toBe(primary);
  expect(
    getComputedStyle(q(business, "section.settings-card:not([data-editing])")!).borderTopColor,
  ).not.toBe(primary);
});

it("paints the open Venue card's action row in the card's colour inside the page column", async () => {
  const el = await editing(rig().api);
  // As the dashboard's main column does.
  el.parentElement!.style.setProperty("--wt-form-actions-surface", "var(--wt-color-bg)");
  const card = q(el, "section.settings-card[data-editing]")!;
  expect(card.contains(actions(el))).toBe(true);
  expect(getComputedStyle(card).backgroundColor).not.toBe(
    getComputedStyle(el.parentElement!).backgroundColor,
  );
  expect(getComputedStyle(actions(el)).backgroundColor).toBe(
    getComputedStyle(card).backgroundColor,
  );
});

it("describes a locked postcode beneath its row, and a locked province not at all", async () => {
  setLocale("en-GB");
  const locked = venueDetailsFixture();
  locked.hasSales = true;
  locked.policy.province = { decision: "refuse", reasons: ["sales"] };
  locked.policy.postalCode = { decision: "refuse", reasons: ["sales"] };
  const el = await editing(rig(locked).api);
  const province = q(el, "[data-test=locked-province]")!;
  const postcode = q(el, "[data-test=locked-postalCode]")!;
  const note = q(el, "[data-test=reason-postalCode]")!;
  expect(postcode.textContent?.trim()).toBe("28001");
  expect(note.textContent?.trim()).toBe("Locked: the venue has recorded sales.");
  expect(postcode.getAttribute("aria-describedby")).toBe(note.id);
  expect(province.hasAttribute("aria-describedby")).toBe(false);
  expect(note.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    postcode.getBoundingClientRect().bottom,
  );
  expect(q(el, "[data-test=reason-province]")).toBeNull();
  expect(save(el).disabled).toBe(true);
});

it("does not draw the business-day start in the form", async () => {
  const el = await editing(rig().api);
  expect(q(el, "[data-test=locked-dayCutover]")).toBeNull();
});

it("leaves the Business card in view mode while the Venue card is open", async () => {
  setLocale("en-GB");
  const api = rig().api;
  const el = await editing(api);
  const identity = await mount(api, false, "business");
  const [business] = cards(identity);
  const [venue] = cards(el);
  expect(venue!.hasAttribute("data-editing")).toBe(true);
  expect(business!.hasAttribute("data-editing")).toBe(false);
  expect(business!.querySelector("form, wt-input")).toBeNull();
  expect(rows(business)[0]).toBe("Legal name: Issuer SL");
  expect(business!.querySelector("dl [data-test=change-legal-name]")).not.toBeNull();
});

const deepText = (root: ShadowRoot | Element): string =>
  [...root.querySelectorAll("*")]
    .map((node) => (node.shadowRoot ? deepText(node.shadowRoot) : ""))
    .join(" ") + (root.textContent ?? "");
const deepHeadings = (root: ShadowRoot): string[] =>
  [...root.querySelectorAll("*")].flatMap((node) =>
    node.matches("section.settings-card > header > h2")
      ? [text(node)]
      : node.shadowRoot
        ? deepHeadings(node.shadowRoot)
        : [],
  );
it("shows the business-day start once, in its own card after Venue", async () => {
  setLocale("en-GB");
  const el = await mount(rig(venueDetailsFixture({ dayCutover: "05:00" })).api);
  const all = deepText(el.shadowRoot!);
  expect(count(all, "05:00")).toBe(1);
  expect(all).not.toContain("Business day starts at");
  expect(deepHeadings(el.shadowRoot!)).toEqual(["Venue", "Business day"]);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function savingThroughReconnect(r: ReturnType<typeof rig>) {
  const pending = deferred<{ changed: boolean; model: VenueDetailsModel }>();
  vi.mocked(r.api.patchVenueDetails).mockImplementationOnce(() => pending.promise);
  const el = await editing(r.api);
  change(el, "addressLine1", "New street");
  await flush(el);
  await click(el, "[data-test=save]");
  await reattachAfterDetachedUpdate(el);
  await flush(el);
  return { el, pending };
}

it("reconnecting while a save is in flight keeps Save disabled, and its answer closes the editor and re-reads", async () => {
  const r = rig();
  const { el, pending } = await savingThroughReconnect(r);
  expect(save(el).disabled).toBe(true);
  expect(q<WtButton>(el, "[data-test=cancel]")!.disabled).toBe(true);
  expect(field(el, "addressLine1").disabled).toBe(true);
  save(el).click();
  q(el, "form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await flush(el);
  expect(r.api.patchVenueDetails).toHaveBeenCalledOnce();
  const saved = venueDetailsFixture({ addressLine1: "New street" });
  r.set(saved);
  const reads = vi.mocked(r.api.getVenueDetails).mock.calls.length;
  pending.resolve({ changed: true, model: structuredClone(saved) });
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  expect(q(el, "wt-input")).toBeNull();
  expect(text(q(el, "[data-test=saved-addressLine1]"))).toBe("New street");
  expect(vi.mocked(r.api.getVenueDetails).mock.calls.length).toBeGreaterThan(reads);
  expect(r.api.patchVenueDetails).toHaveBeenCalledOnce();
});

it.each([
  [
    "under its field",
    { code: "venue.detail_locked", params: { field: "addressLine1", reason: "sales" } },
    "Locked: the venue has recorded sales.",
    "1 field is not valid.",
  ],
  [
    "at the bottom",
    { code: "authorization.not_permitted" },
    "",
    "You don't have permission to do that.",
  ],
])(
  "a refusal that arrives after reconnecting during the save goes %s in the resumed draft",
  async (_where, refusal, fieldError, bottom) => {
    setLocale("en-GB");
    const r = rig();
    const { el, pending } = await savingThroughReconnect(r);
    pending.reject(refusal);
    await pending.promise.catch(() => {});
    await flush(el);
    await flush(el);
    expect(field(el, "addressLine1").value).toBe("New street");
    expect(field(el, "addressLine1").error).toBe(fieldError);
    expect(actions(el).error).toBe(bottom);
    expect(save(el).disabled).toBe(false);
  },
);

it("a read begun after the save was sent and already shown wins over the save's answer", async () => {
  const r = rig();
  r.set(venueDetailsFixture({ name: "Reopened" }));
  const { el, pending } = await savingThroughReconnect(r);
  const reread = deferred<VenueDetailsModel>();
  vi.mocked(r.api.getVenueDetails).mockImplementationOnce(() => reread.promise);
  pending.resolve({ changed: true, model: venueDetailsFixture({ name: "Old reply" }) });
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  expect(text(q(el, "[data-test=saved-name]"))).toBe("Reopened");
  reread.resolve(venueDetailsFixture({ name: "Reopened" }));
});

it("a save's answer is shown when the read begun after it was sent failed", async () => {
  const r = rig();
  const pending = deferred<{ changed: boolean; model: VenueDetailsModel }>();
  vi.mocked(r.api.patchVenueDetails).mockImplementationOnce(() => pending.promise);
  const el = await editing(r.api);
  change(el, "addressLine1", "Confirmed street");
  await flush(el);
  await click(el, "[data-test=save]");
  vi.mocked(r.api.getVenueDetails).mockRejectedValue({ code: "connection.failed" });
  await reattachAfterDetachedUpdate(el);
  await flush(el);
  pending.resolve({
    changed: true,
    model: venueDetailsFixture({ addressLine1: "Confirmed street" }),
  });
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  await flush(el);
  expect(text(q(el, "[data-test=saved-addressLine1]"))).toBe("Confirmed street");
});

it("after the legal-name dialog's answer the card reads again, so a change in a read it overtook still shows", async () => {
  const r = rig();
  const el = await mount(r.api, false, "business");
  const held = deferred<VenueDetailsModel>();
  vi.mocked(r.api.getVenueDetails).mockImplementationOnce(() => held.promise);
  await r.notify(el);
  const fixture = venueDetailsFixture();
  const renamed = { ...fixture, issuer: { ...fixture.issuer, legalName: "New SL" } };
  const later = {
    ...venueDetailsFixture({ addressLine1: "Other manager’s street" }),
    issuer: renamed.issuer,
  };
  r.set(later);
  q(el, "dashboard-legal-name-dialog")!.dispatchEvent(
    new CustomEvent("venue-identity-changed", { detail: { model: renamed } }),
  );
  await flush(el);
  held.resolve(structuredClone(later));
  await expect
    .poll(
      () =>
        el.shadowRoot!.querySelector("dashboard-registered-address-dialog")?.venueAddress
          ?.addressLine1,
    )
    .toBe("Other manager’s street");
  expect(text(q(el, "[data-test=issuer]"))).toContain("New SL");
});

async function savedBehindReconnectReadThenFollowUpFails(r: ReturnType<typeof rig>) {
  const { el, pending } = await savingThroughReconnect(r);
  const saved = venueDetailsFixture({ addressLine1: "New street" });
  r.set(saved);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.mocked(r.api.getVenueDetails).mockRejectedValueOnce({ code: "connection.failed" });
  pending.resolve({ changed: true, model: structuredClone(saved) });
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
  expect(text(q(el, "[data-test=saved-addressLine1]"))).toBe("Calle Mayor 1");
  return el;
}

it("a failed read after a save whose answer a reconnect read overtook is tried again and ends on the saved values", async () => {
  const r = rig();
  try {
    const el = await savedBehindReconnectReadThenFollowUpFails(r);
    await vi.advanceTimersByTimeAsync(2000);
    await expect.poll(() => text(q(el, "[data-test=saved-addressLine1]"))).toBe("New street");
    expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("a card removed after its failed follow-up read after a save reads nothing more", async () => {
  const r = rig();
  try {
    const el = await savedBehindReconnectReadThenFollowUpFails(r);
    const reads = vi.mocked(r.api.getVenueDetails).mock.calls.length;
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(vi.mocked(r.api.getVenueDetails).mock.calls.length).toBe(reads);
  } finally {
    vi.useRealTimers();
  }
});

it("a failed read after the legal-name dialog's answer is tried again and ends on the stored values", async () => {
  const r = rig();
  const el = await mount(r.api, false, "business");
  const fixture = venueDetailsFixture();
  const renamed = { ...fixture, issuer: { ...fixture.issuer, legalName: "New SL" } };
  r.set({
    ...venueDetailsFixture({ addressLine1: "Other manager’s street" }),
    issuer: renamed.issuer,
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    vi.mocked(r.api.getVenueDetails).mockRejectedValueOnce({ code: "connection.failed" });
    q(el, "dashboard-legal-name-dialog")!.dispatchEvent(
      new CustomEvent("venue-identity-changed", { detail: { model: renamed } }),
    );
    await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
    expect(
      el.shadowRoot!.querySelector("dashboard-registered-address-dialog")?.venueAddress
        ?.addressLine1,
    ).toBe("Calle Mayor 1");
    await vi.advanceTimersByTimeAsync(2000);
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector("dashboard-registered-address-dialog")?.venueAddress
            ?.addressLine1,
      )
      .toBe("Other manager’s street");
    expect(text(q(el, "[data-test=issuer]"))).toContain("New SL");
    expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("a failed read after the business-day editor's answer is tried again and ends on the stored values", async () => {
  const r = rig();
  const el = await mount(r.api);
  const fixture = venueDetailsFixture();
  const answer = { ...fixture, businessDayClock: { ...fixture.businessDayClock, revision: 1 } };
  r.set({
    ...venueDetailsFixture({ name: "Other manager" }),
    businessDayClock: answer.businessDayClock,
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    vi.mocked(r.api.getVenueDetails).mockRejectedValueOnce({ code: "connection.failed" });
    q(el, "dashboard-business-day-start-editor")!.dispatchEvent(
      new CustomEvent("saved", { detail: answer, bubbles: true, composed: true }),
    );
    await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
    expect(text(q(el, "[data-test=saved-name]"))).toBe("Venue");
    await vi.advanceTimersByTimeAsync(2000);
    await expect.poll(() => text(q(el, "[data-test=saved-name]"))).toBe("Other manager");
    expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("a failed first read offers Retry, and Retry draws the cards and clears the message", async () => {
  setLocale("en-GB");
  const r = rig();
  vi.mocked(r.api.getVenueDetails).mockRejectedValueOnce({ code: "connection.failed" });
  const el = await mount(r.api);
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
  expect(q(el, "[data-test=saved-name]")).toBeNull();
  expect(q(el, "[data-test=loading]")).toBeNull();
  const retry = q(el, "[data-first-read-retry]")!;
  expect(text(retry)).toBe("Try again");
  expect(retry.getBoundingClientRect().width).toBeLessThan(el.getBoundingClientRect().width / 2);
  retry.click();
  await expect.poll(() => text(q(el, "[data-test=saved-name]"))).toBe("Venue");
  expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  expect(q(el, "[data-first-read-retry]")).toBeNull();
});

it("a failed later read keeps the cards with Retry, and Retry shows the newest values", async () => {
  const r = rig();
  const el = await mount(r.api);
  expect(q(el, "[data-first-read-retry]")).toBeNull();
  vi.mocked(r.api.getVenueDetails).mockRejectedValueOnce({ code: "connection.failed" });
  await r.notify(el);
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
  expect(text(q(el, "[data-test=saved-name]"))).toBe("Venue");
  r.set(venueDetailsFixture({ name: "Other manager" }));
  await click(el, "[data-first-read-retry]");
  await expect.poll(() => text(q(el, "[data-test=saved-name]"))).toBe("Other manager");
  expect(q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  expect(q(el, "[data-first-read-retry]")).toBeNull();
});

it("a save's answer arriving after a newer Retry read never replaces what Retry showed", async () => {
  const r = rig();
  const pending = deferred<{ changed: boolean; model: VenueDetailsModel }>();
  vi.mocked(r.api.patchVenueDetails).mockImplementationOnce(() => pending.promise);
  const el = await editing(r.api);
  change(el, "addressLine1", "New street");
  await flush(el);
  await click(el, "[data-test=save]");
  vi.mocked(r.api.getVenueDetails).mockRejectedValueOnce({ code: "connection.failed" });
  await r.notify(el);
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeTruthy();
  r.set(venueDetailsFixture({ addressLine1: "Newer street" }));
  await click(el, "[data-first-read-retry]");
  await expect.poll(() => q(el, "[data-first-read-failed] [role=alert]")).toBeNull();
  const followUp = deferred<VenueDetailsModel>();
  vi.mocked(r.api.getVenueDetails).mockImplementationOnce(() => followUp.promise);
  pending.resolve({ changed: true, model: venueDetailsFixture({ addressLine1: "New street" }) });
  await expect.poll(() => q(el, "[data-test=edit]")).toBeTruthy();
  await flush(el);
  expect(text(q(el, "[data-test=saved-addressLine1]"))).toBe("Newer street");
  followUp.resolve(venueDetailsFixture({ addressLine1: "Newer street" }));
});

it.each([
  ["en-GB", "geography_context"],
  ["es", "geography_context"],
  ["en-GB", "sales"],
] as const)("explains the %s %s lock beneath its own row", async (locale, reason) => {
  setLocale(locale);
  const locked = venueDetailsFixture();
  locked.policy.postalCode = { decision: "refuse", reasons: [reason] };
  const el = await editing(rig(locked).api);
  const row = q(el, "[data-test=locked-postalCode]")!;
  const note = row.parentElement!.nextElementSibling!;
  expect(note?.textContent?.trim()).toBe(t(`venue_details.${reason}`));
  expect(note?.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    row.getBoundingClientRect().bottom,
  );
});

it("keeps one bottom correction message when the language changes, then clears it after correction", async () => {
  setLocale("en-GB");
  const el = await editing(rig().api);
  change(el, "addressLine1", "");
  await flush(el);
  await click(el, "[data-test=save]");
  expect(actions(el).error).toBe("1 field is not valid.");
  setLocale("es");
  el.requestUpdate();
  await el.updateComplete;
  expect(actions(el).error).toBe("1 campo no es válido.");
  change(el, "addressLine1", "Corrected street");
  await flush(el);
  expect(actions(el).error).toBe("");
  expect(save(el).disabled).toBe(false);
});
