import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import type { DeleteImpactRefusal } from "@waitron/shared";
import { reasonDeleteCopy } from "./reason-delete-copy.js";
import { ADJUSTMENTS_CODE_MESSAGES, ADJUSTMENTS_STRINGS } from "./strings.js";

const before = currentLocale();
afterEach(() => setLocale(before));

const voidRequired = (params: DeleteImpactRefusal["params"]): DeleteImpactRefusal => ({
  code: "adjustment_reason.void_required",
  params,
  targets: [],
});

it.each(["en", "es"] as const)("writes every fixed line of the question in %s", (locale) => {
  setLocale(locale);
  const strings = ADJUSTMENTS_STRINGS[locale];
  const copy = reasonDeleteCopy("Other");
  expect({
    heading: copy.heading,
    refusals: copy.refusals,
    ends: copy.ends,
    removes: copy.removes,
    note: copy.note,
    irreversible: copy.irreversible,
    cancel: copy.cancel,
    confirm: copy.confirm,
    retry: copy.retry,
    loading: copy.loading,
  }).toEqual({
    heading: strings["adjustments.delete_heading"].replace("{name}", "Other"),
    refusals: strings["adjustments.delete_refusals"],
    ends: strings["adjustments.delete_ends"],
    removes: strings["adjustments.delete_removes"],
    note: strings["adjustments.delete_kept"],
    irreversible: strings["adjustments.delete_irreversible"],
    cancel: strings["adjustments.cancel"],
    confirm: strings["adjustments.delete"],
    retry: strings["adjustments.delete_retry"],
    loading: strings["adjustments.delete_loading"],
  });
});

it("writes the English question in the agreed words", () => {
  setLocale("en");
  const copy = reasonDeleteCopy("Other");
  expect(copy.nameInHeading).toBe(true);
  expect([copy.heading, copy.confirm, copy.note, copy.irreversible, copy.loading]).toEqual([
    "Delete Other?",
    "Delete",
    "Past cancellations and discounts keep its name.",
    "This can't be undone.",
    "Checking what changes…",
  ]);
});

it.each([
  ["en", "Delete Other?", "Cancel", "Add cancel reason"],
  [
    "es",
    ADJUSTMENTS_STRINGS.es["adjustments.delete_heading"].replace("{name}", "Other"),
    ADJUSTMENTS_STRINGS.es["adjustments.cancel"],
    ADJUSTMENTS_STRINGS.es["adjustments.add.void"],
  ],
])(
  "asks the refused question with Cancel and Add cancel reason in %s",
  (locale, heading, cancel, add) => {
    setLocale(locale!);
    const copy = reasonDeleteCopy("Other", true);
    expect([copy.heading, copy.cancel, copy.secondary]).toEqual([heading, cancel, add]);
    expect(copy.nameInHeading).toBe(true);
    expect([copy.blockedSecondary, copy.blockedPrimary, copy.note, copy.irreversible]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  },
);

it("heads the refusal list the way Units does, in English", () => {
  setLocale("en");
  expect(reasonDeleteCopy("Other", true).refusals).toBe("Can't be deleted yet");
});

it("says only what failed, in English", () => {
  setLocale("en");
  const { refusal } = reasonDeleteCopy("Other", true);
  expect([refusal(voidRequired({ withNote: 0 })), refusal(voidRequired({ withNote: 1 }))]).toEqual([
    "This is the venue's only cancel reason.",
    "This is the venue's only cancel reason that asks for a note.",
  ]);
});

it.each(["en", "es"] as const)(
  "says the venue needs a cancel reason when the last one would go, in %s",
  (locale) => {
    setLocale(locale);
    const strings = ADJUSTMENTS_STRINGS[locale];
    const { refusal } = reasonDeleteCopy("Other");
    for (const withNote of [0, false, undefined]) {
      const params: DeleteImpactRefusal["params"] =
        withNote === undefined ? {} : { withNote: withNote as number };
      expect(refusal(voidRequired(params))).toBe(strings["adjustments.delete_only_void"]);
    }
  },
);

it.each(["en", "es"] as const)(
  "says the venue needs a cancel reason asking for a note, whether the read says 1 or the refused delete says true, in %s",
  (locale) => {
    setLocale(locale);
    const strings = ADJUSTMENTS_STRINGS[locale];
    const { refusal } = reasonDeleteCopy("Other");
    for (const withNote of [1, true]) {
      expect(refusal(voidRequired({ withNote: withNote as number }))).toBe(
        strings["adjustments.delete_only_void_note"],
      );
    }
  },
);

it.each(["en", "es"] as const)("words any other refusal by its code in %s", (locale) => {
  setLocale(locale);
  const { refusal } = reasonDeleteCopy("Other");
  expect(
    refusal({ code: "adjustment_reason.not_found", params: { withNote: 1 }, targets: [] }),
  ).toBe(ADJUSTMENTS_CODE_MESSAGES["adjustment_reason.not_found"]![locale]);
});

it.each(["en", "es"] as const)("names an item's targets with its count in %s", (locale) => {
  setLocale(locale);
  const { item } = reasonDeleteCopy("Other");
  expect(
    item({
      key: "anything",
      count: 2,
      targets: [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ],
    }),
  ).toBe("A, B (2)");
});
