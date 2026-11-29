import { expect, it, vi } from "vitest";
import {
  DashboardApi,
  type ExtraListDependants,
  type ExtraListInput,
  type ExtraListRow,
  type OptionListDependants,
  type OptionListInput,
  type OptionListRow,
} from "./client.js";

it("unwraps the option- and extras-list envelopes and sends the authoring bodies", async () => {
  const optionInput: OptionListInput = {
    name: "Cooking temperature",
    customerName: { en: "How would you like it?" },
    kitchenName: "TEMP",
    defaultLabelId: null,
    active: true,
    labels: [{ name: "Rare", customerName: null, kitchenName: null, available: true }],
  };
  const optionList: OptionListRow = {
    id: "o1",
    ...optionInput,
    labels: [{ id: "l1", ...optionInput.labels[0]! }],
    usage: { products: 1 },
  };
  const optionDependants: OptionListDependants = { products: [{ id: "p1", name: "Steak" }] };

  const extraInput: ExtraListInput = {
    name: "Toppings",
    customerName: null,
    kitchenName: null,
    minPicks: 0,
    maxPicks: 2,
    active: true,
    items: [{ productId: "p1", maxQuantity: 1, preselected: false, price: "1.50" }],
  };
  const extraList: ExtraListRow = {
    id: "e1",
    ...extraInput,
    items: [{ id: "i1", ...extraInput.items[0]! }],
    usage: { products: 0 },
  };
  const extraDependants: ExtraListDependants = {
    products: [],
  };

  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ optionLists: [optionList] })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ optionList })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ optionList }), { status: 201 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ optionList })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ dependants: optionDependants })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ extraLists: [extraList] })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ extraList })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ extraList }), { status: 201 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ extraList })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ dependants: extraDependants })));
  const api = new DashboardApi("", fetchImpl);

  expect(await api.listOptionLists()).toEqual([optionList]);
  expect(await api.getOptionList("o1")).toEqual(optionList);
  expect(await api.createOptionList(optionInput)).toEqual(optionList);
  expect(await api.updateOptionList("o1", optionInput)).toEqual(optionList);
  expect(await api.deleteOptionList("o1")).toBeUndefined();
  expect(await api.getOptionListDependants("o1")).toEqual(optionDependants);

  expect(await api.listExtraLists()).toEqual([extraList]);
  expect(await api.getExtraList("e1")).toEqual(extraList);
  expect(await api.createExtraList(extraInput)).toEqual(extraList);
  expect(await api.updateExtraList("e1", extraInput)).toEqual(extraList);
  expect(await api.deleteExtraList("e1")).toBeUndefined();
  expect(await api.getExtraListDependants("e1")).toEqual(extraDependants);

  expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    ["/management-api/modifiers/options", "GET", undefined],
    ["/management-api/modifiers/options/o1", "GET", undefined],
    ["/management-api/modifiers/options", "POST", JSON.stringify(optionInput)],
    ["/management-api/modifiers/options/o1", "PATCH", JSON.stringify(optionInput)],
    ["/management-api/modifiers/options/o1", "DELETE", undefined],
    ["/management-api/modifiers/options/o1/dependants", "GET", undefined],
    ["/management-api/modifiers/extras", "GET", undefined],
    ["/management-api/modifiers/extras/e1", "GET", undefined],
    ["/management-api/modifiers/extras", "POST", JSON.stringify(extraInput)],
    ["/management-api/modifiers/extras/e1", "PATCH", JSON.stringify(extraInput)],
    ["/management-api/modifiers/extras/e1", "DELETE", undefined],
    ["/management-api/modifiers/extras/e1/dependants", "GET", undefined],
  ]);
});

it("sends only the active flag when disabling either kind of list", async () => {
  const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(new Response("{}")));
  const api = new DashboardApi("", fetchImpl);
  await api.disableModifierList("extras", "e1");
  await api.disableModifierList("options", "o1");
  expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    ["/management-api/modifiers/extras/e1", "PATCH", '{"active":false}'],
    ["/management-api/modifiers/options/o1", "PATCH", '{"active":false}'],
  ]);
});
