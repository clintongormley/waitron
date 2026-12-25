import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import {
  countryNameFor,
  type CloudAddressOperation,
  type CloudAddressReply,
} from "@waitron/country-packs";
import { createLeaveCoordinator } from "@waitron/ui-core/unsaved-changes";
import { cleanup, mount as mountHost } from "../test-helpers.js";
import { englishRecipientLabels as labels } from "../../test/invoice-recipient-labels.js";
import "./wt-invoice-recipient-fields.js";
import type { WtInvoiceRecipientFields } from "./wt-invoice-recipient-fields.js";
import type {
  AddressLookupProvider,
  AddressLookupResult,
  WtAddressLookup,
} from "./wt-address-lookup.js";

afterEach(cleanup);

const MADRID: AddressLookupResult = {
  lines: ["Calle Mayor 1"],
  locality: "Madrid",
  administrativeAreaCode: "28",
  postalCode: "28013",
  countryCode: "ES",
};

const provider: AddressLookupProvider = {
  suggest: async () => [{ id: "s1", label: "Calle Mayor 1", secondaryLabel: "28013 Madrid" }],
  resolve: async () => MADRID,
};

type Lookup = (operation: CloudAddressOperation, signal: AbortSignal) => Promise<CloudAddressReply>;

async function mount(props: Partial<WtInvoiceRecipientFields> = {}) {
  const host = await mountHost("<div></div>");
  const el = document.createElement("wt-invoice-recipient-fields");
  Object.assign(el, { labels, locale: "en", addressProvider: provider, ...props });
  host.appendChild(el);
  await el.updateComplete;
  return el;
}

const lookup = (el: WtInvoiceRecipientFields) =>
  el.querySelector<WtAddressLookup>("wt-address-lookup")!;
const value = (el: WtInvoiceRecipientFields, name: string) =>
  el.querySelector<HTMLElement & { value: string }>(`[name=${name}]`)!.value;

async function edit(el: WtInvoiceRecipientFields, name: string, text: string) {
  el.querySelector(`[name=${name}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: text }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function choose(el: WtInvoiceRecipientFields, address: AddressLookupResult) {
  lookup(el).dispatchEvent(
    new CustomEvent("wt-address-chosen", { detail: { address }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

const flush = async (el: WtInvoiceRecipientFields) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
};

it("fills the street, postcode, city and province from a chosen address", async () => {
  const el = await mount();
  await choose(el, { ...MADRID, lines: ["Calle Mayor 1", "3º B"] });
  expect(["address", "postalCode", "locality", "province"].map((name) => value(el, name))).toEqual([
    "Calle Mayor 1, 3º B",
    "28013",
    "Madrid",
    "Madrid",
  ]);
  expect(el.changed).toBe(true);
});

it("fills a province whose official name has a comma by its name without one", async () => {
  const el = await mount();
  await choose(el, { ...MADRID, administrativeAreaCode: "07", postalCode: "07001" });
  expect(value(el, "province")).toBe("Illes Balears");
});

it("takes the province from the postcode when the address has no area code", async () => {
  const el = await mount();
  await choose(el, {
    lines: ["Carrer de Pelai 1"],
    locality: "Barcelona",
    postalCode: "08001",
    countryCode: "ES",
  });
  expect(value(el, "province")).toBe("Barcelona");
});

it("empties the province for an address in a country Waitron knows no areas of", async () => {
  const el = await mount();
  await edit(el, "province", "Madrid");
  await edit(el, "countryCode", "FR");
  await choose(el, {
    lines: ["2 Rue de Rivoli"],
    locality: "Paris",
    administrativeAreaCode: "IDF",
    postalCode: "75001",
    countryCode: "FR",
  });
  expect(value(el, "postalCode")).toBe("75001");
  expect(value(el, "province")).toBe("");
});

it("fills nothing from an address in another country, says why, and drops the line on a new country", async () => {
  const el = await mount();
  await edit(el, "address", "12 Main Street");
  await choose(el, { ...MADRID, countryCode: "PT" });
  expect(value(el, "address")).toBe("12 Main Street");
  expect(value(el, "postalCode")).toBe("");
  expect(lookup(el).message).toBe("That address is not in Spain.");
  await edit(el, "countryCode", "PT");
  expect(lookup(el).message).toBe("");
});

it("drops the other-country line once a matching address is chosen", async () => {
  const el = await mount();
  await choose(el, { ...MADRID, countryCode: "PT" });
  await choose(el, MADRID);
  expect(lookup(el).message).toBe("");
});

it("names the other country in the host's language", async () => {
  const el = await mount({
    locale: "es-ES",
    labels: { ...labels, addressLookupOtherCountry: "Not in {country}." },
  });
  await choose(el, { ...MADRID, countryCode: "PT" });
  expect(lookup(el).message).toBe(`Not in ${countryNameFor("ES", "es-ES")}.`);
  expect(lookup(el).message).not.toBe(`Not in ${countryNameFor("ES", "en")}.`);
});

it.each(["postalCode", "locality", "province", "countryCode"])(
  "shows the chosen address's credit until %s is edited",
  async (field) => {
    const el = await mount();
    await choose(el, { ...MADRID, attribution: "Google Maps" });
    expect(lookup(el).appliedAttribution).toBe("Google Maps");
    await edit(el, field, field === "countryCode" ? "PT" : "Other");
    expect(lookup(el).appliedAttribution).toBeUndefined();
  },
);

it("tells the opener a chosen address edits a refused address, and not a refused name", async () => {
  const el = await mount({ refusal: "Refused", refusalField: "address" });
  const edits: string[] = [];
  el.addEventListener("wt-invoice-recipient-edit", (event) =>
    edits.push((event as CustomEvent<{ field: string }>).detail.field),
  );
  await choose(el, MADRID);
  el.refusalField = "legalName";
  await choose(el, MADRID);
  expect(edits).toEqual(["address"]);
});

it("ignores a chosen address and edits once closed", async () => {
  const el = await mount();
  el.close();
  await choose(el, MADRID);
  await edit(el, "legalName", "Customer");
  expect(value(el, "address")).toBe("");
  expect(value(el, "legalName")).toBe("");
  expect(el.check()).toBeUndefined();
});

it("searches through the box's address lookup in Spain when it says the search is available", async () => {
  const lookupAddress = vi.fn<Lookup>(async (operation) =>
    operation.kind === "available"
      ? { available: true }
      : { candidates: [{ text: "Calle Mayor 1, Madrid", placeId: "p1" }] },
  );
  const el = await mount({ addressProvider: undefined, lookupAddress, locale: "es-ES" });
  await vi.waitFor(() => expect(lookup(el).provider).toBeDefined());
  const found = await lookup(el).provider!.suggest({
    query: "Calle Mayor",
    countryCode: "ES",
    sessionToken: "t1",
  });
  expect(found.map((suggestion) => suggestion.label)).toEqual(["Calle Mayor 1, Madrid"]);
  expect(lookupAddress.mock.calls[1]?.[0]).toMatchObject({
    kind: "suggest",
    query: "Calle Mayor",
    language: "es",
  });
});

it("frees the earlier suggestion request when a newer one starts", async () => {
  const signals: AbortSignal[] = [];
  const lookupAddress = vi.fn<Lookup>((operation, signal) => {
    if (operation.kind === "available") return Promise.resolve({ available: true });
    signals.push(signal);
    return new Promise(() => {});
  });
  const el = await mount({ addressProvider: undefined, lookupAddress });
  await vi.waitFor(() => expect(lookup(el).provider).toBeDefined());
  const search = (query: string, signal?: AbortSignal) =>
    void lookup(el).provider!.suggest({ query, countryCode: "ES", sessionToken: "t1" }, signal);
  search("Calle");
  const caller = new AbortController();
  search("Calle Mayor", caller.signal);
  expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
  caller.abort();
  expect(signals[1]!.aborted).toBe(true);
  search("Calle Mayor 1");
  el.forgetCheck();
  expect(signals[2]!.aborted).toBe(true);
});

it("offers no search when the box says the search is unavailable", async () => {
  const lookupAddress = vi.fn<Lookup>(async () => ({ available: false }));
  const el = await mount({ addressProvider: undefined, lookupAddress });
  await vi.waitFor(() => expect(lookupAddress).toHaveBeenCalled());
  await flush(el);
  expect(lookup(el).provider).toBeUndefined();
});

it("keeps suggestions off when Spain's availability answer arrives after another country is chosen", async () => {
  let answer!: (reply: CloudAddressReply) => void;
  const lookupAddress = vi.fn<Lookup>(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const el = await mount({ addressProvider: undefined, lookupAddress });
  await vi.waitFor(() => expect(lookupAddress).toHaveBeenCalledOnce());
  await edit(el, "countryCode", "FR");
  expect(lookupAddress.mock.calls[0]![1].aborted).toBe(true);
  answer({ available: true });
  await flush(el);
  expect(lookup(el).provider).toBeUndefined();
});

it("uses the address provider it is handed over the box's lookup", async () => {
  const lookupAddress = vi.fn<Lookup>(async () => ({ available: true }));
  const el = await mount({ lookupAddress });
  expect(lookup(el).provider).toBe(provider);
  expect(lookupAddress).not.toHaveBeenCalled();
});

it("asks the box again when handed a new lookup", async () => {
  const el = await mount({ addressProvider: undefined });
  expect(lookup(el).provider).toBeUndefined();
  const lookupAddress = vi.fn<Lookup>(async () => ({ available: true }));
  el.lookupAddress = lookupAddress;
  await el.updateComplete;
  await vi.waitFor(() => expect(lookup(el).provider).toBeDefined());
  expect(lookupAddress).toHaveBeenCalledWith({ kind: "available" }, expect.any(AbortSignal));
});

it("offers no search for an address with no country", async () => {
  const el = await mount();
  await edit(el, "countryCode", "");
  expect(lookup(el).provider).toBeUndefined();
});

const CUSTOMER = {
  taxId: "B12345674",
  legalName: "Customer",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

/** A form with a suggestion request the box has not answered yet, and that request's signal. */
async function searching(props: Partial<WtInvoiceRecipientFields> = {}) {
  let pending!: AbortSignal;
  const el = await mount({
    addressProvider: undefined,
    recipient: CUSTOMER,
    lookupAddress: (operation, signal) => {
      if (operation.kind === "available") return Promise.resolve({ available: true });
      pending = signal;
      return new Promise(() => {});
    },
    ...props,
  });
  await vi.waitFor(() => expect(lookup(el).provider).toBeDefined());
  void lookup(el).provider!.suggest({ query: "Calle", countryCode: "ES", sessionToken: "t1" });
  expect(pending.aborted).toBe(false);
  return { el, pending };
}

it.each<[string, (el: WtInvoiceRecipientFields) => unknown]>([
  ["the form passes its check", (el) => el.check()],
  ["the form closes", (el) => el.close()],
  ["the form leaves the page", (el) => el.remove()],
  ["the postcode is typed by hand", (el) => edit(el, "postalCode", "28014")],
])("frees an unanswered address search when %s", async (_, act) => {
  const { el, pending } = await searching();
  await act(el);
  expect(pending.aborted).toBe(true);
});

it("leaves an address search running while the street is typed", async () => {
  const { el, pending } = await searching();
  await edit(el, "address", "Calle Mayor");
  expect(pending.aborted).toBe(false);
});

it("frees an unanswered address search when the changes are discarded", async () => {
  const coordinator = createLeaveCoordinator(async () => "discard", window);
  const accept = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.addEventListener("wt-leave-coordinator", accept);
  onTestFinished(() => {
    document.removeEventListener("wt-leave-coordinator", accept);
    coordinator.dispose();
  });
  const { el, pending } = await searching();
  await edit(el, "legalName", "Other");
  expect(pending.aborted).toBe(false);
  expect(await el.beforeLeave!("escape")).toBe(true);
  expect(pending.aborted).toBe(true);
});

it("still offers the search when a postcode is typed before the box says it is available", async () => {
  let answer!: (reply: CloudAddressReply) => void;
  const el = await mount({
    addressProvider: undefined,
    lookupAddress: (_operation, signal) =>
      new Promise((resolve, reject) => {
        answer = resolve;
        signal.addEventListener("abort", () => reject(signal.reason as Error));
      }),
  });
  await edit(el, "postalCode", "28013");
  answer({ available: true });
  await vi.waitFor(() => expect(lookup(el).provider).toBeDefined());
});

it("stops asking the box about its search once handed an address provider", async () => {
  const lookupAddress = vi.fn<Lookup>(() => new Promise(() => {}));
  const el = await mount({ addressProvider: undefined, lookupAddress });
  await vi.waitFor(() => expect(lookupAddress).toHaveBeenCalledOnce());
  el.addressProvider = provider;
  await el.updateComplete;
  expect(lookupAddress.mock.calls[0]![1].aborted).toBe(true);
  expect(lookup(el).provider).toBe(provider);
});

it.each(["en", "ca-ES"])("searches in English on a screen in %s", async (locale) => {
  const lookupAddress = vi.fn<Lookup>(async (operation) =>
    operation.kind === "available" ? { available: true } : { candidates: [] },
  );
  const el = await mount({ locale, addressProvider: undefined, lookupAddress });
  await vi.waitFor(() => expect(lookup(el).provider).toBeDefined());
  await lookup(el).provider!.suggest({ query: "Calle", countryCode: "ES", sessionToken: "t1" });
  expect(lookupAddress.mock.lastCall![0]).toMatchObject({ kind: "suggest", language: "en" });
});

it("drops the chosen address's credit when the street is typed over, and not for another field", async () => {
  const el = await mount();
  await choose(el, { ...MADRID, attribution: "Google Maps" });
  await edit(el, "legalName", "Customer");
  expect(lookup(el).appliedAttribution).toBe("Google Maps");
  await edit(el, "address", "Calle Mayor 2");
  expect(lookup(el).appliedAttribution).toBeUndefined();
});

it("keeps saying a chosen address was in another country while other fields are typed", async () => {
  const el = await mount();
  await choose(el, { ...MADRID, countryCode: "PT" });
  await edit(el, "legalName", "Customer");
  expect(lookup(el).message).toBe("That address is not in Spain.");
});

it("tells the opener of a chosen address, and keeps the search's own event", async () => {
  const el = await mount();
  const changes = vi.fn();
  const leaked = vi.fn();
  el.addEventListener("wt-invoice-recipient-change", changes);
  el.addEventListener("wt-address-chosen", leaked);
  await choose(el, MADRID);
  expect(changes).toHaveBeenCalledOnce();
  expect(leaked).not.toHaveBeenCalled();
});

it("drops the saved address's credit after a save, even when another field changed meanwhile", async () => {
  const el = await mount({ recipient: CUSTOMER });
  await choose(el, { ...MADRID, attribution: "Google Maps" });
  expect(el.check()).toBeDefined();
  const complete = el.commit();
  await edit(el, "legalName", "Other");
  expect(lookup(el).appliedAttribution).toBe("Google Maps");
  expect(complete()).toBe(false);
  await el.updateComplete;
  expect(lookup(el).appliedAttribution).toBeUndefined();
});

it("keeps the credit of an address chosen while the save was running", async () => {
  const el = await mount({ recipient: CUSTOMER });
  await choose(el, { ...MADRID, attribution: "Google Maps" });
  expect(el.check()).toBeDefined();
  const complete = el.commit();
  await choose(el, { ...MADRID, lines: ["Calle Mayor 2"], attribution: "Other Maps" });
  expect(complete()).toBe(false);
  await el.updateComplete;
  expect(lookup(el).appliedAttribution).toBe("Other Maps");
});
