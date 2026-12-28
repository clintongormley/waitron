import { describe, expect, it } from "vitest";
import { optionAnswersKey, optionSnapshotNames } from "./index.js";

describe("optionAnswersKey", () => {
  const rare = { listName: { en: "Cooking" }, labelName: { en: "Rare", es: "Poco hecho" } };
  const chips = { listName: { en: "Side" }, labelName: { en: "Chips" } };

  it("reads two dishes' answers as the same whatever their order or key order", () => {
    const reordered = { labelName: { es: "Poco hecho", en: "Rare" }, listName: { en: "Cooking" } };
    expect(optionAnswersKey([chips, reordered])).toBe(optionAnswersKey([rare, chips]));
  });

  it("tells apart answers that differ in a value, however deep", () => {
    const medium = { ...rare, labelName: { en: "Rare", es: "Al punto" } };
    expect(optionAnswersKey([medium])).not.toBe(optionAnswersKey([rare]));
    expect(optionAnswersKey([rare, rare])).not.toBe(optionAnswersKey([rare]));
  });

  it("reads no answers, null and undefined alike", () => {
    expect(optionAnswersKey(null)).toBe("[]");
    expect(optionAnswersKey(undefined)).toBe("[]");
    expect(optionAnswersKey([])).toBe("[]");
  });

  it("keeps a null value and a plain value as they are", () => {
    expect(optionAnswersKey([{ a: null, b: 1 }])).toBe(JSON.stringify(['{"a":null,"b":1}']));
  });
});

it("gives an answer's six names without its list id, leaving the order's own copy alone", () => {
  const names = {
    listName: { en: "Cooking" },
    listCustomerName: { en: "How would you like it?" },
    listKitchenName: "COOK",
    labelName: { en: "Rare" },
    labelCustomerName: null,
    labelKitchenName: "R",
  };
  const answer = { listId: "list-1", ...names };
  expect(optionSnapshotNames(answer)).toStrictEqual(names);
  expect(answer).toStrictEqual({ listId: "list-1", ...names });
});
