import { afterEach, expect, it, vi } from "vitest";
import {
  countryNameFor,
  type CloudAddressOperation,
  type CloudAddressReply,
} from "@waitron/country-packs";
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
