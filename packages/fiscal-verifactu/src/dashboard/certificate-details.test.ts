import { render } from "lit";
import { userEvent } from "vitest/browser";
import { setLocale, currentLocale } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import { certificateDetails, checkedDetails, detailFields } from "./certificate-details.js";

const saved = { legalName: "Example", taxId: "B12345674" };
const company = { kind: "company", legalName: "Example SL", taxId: saved.taxId } as const;
type Holder = Parameters<typeof certificateDetails>[2]["holder"];
const person = { kind: "person", legalName: "Sample Alex", taxId: "12345678Z" } as const;

let locale = "";
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => setLocale(locale));

it("suggests the company's name only for a meaningful difference and keeps edits through Back", () => {
  const read = { holder: company, nameDiffers: true };
  expect(certificateDetails(saved, {}, read)).toEqual({
    legalName: "Example SL",
    taxId: saved.taxId,
  });
  expect(certificateDetails(saved, {}, { ...read, nameDiffers: false })).toEqual(saved);
  expect(certificateDetails(saved, { legalName: "" }, read).legalName).toBe("");
});

it("keeps the business details for an adviser or a different company, under what is typed", () => {
  for (const holder of [person, { ...company, taxId: "B00000000" }]) {
    const read = { holder, nameDiffers: true };
    expect(certificateDetails(saved, {}, read)).toEqual(saved);
    expect(certificateDetails(saved, { legalName: "Typed" }, read)).toEqual({
      ...saved,
      legalName: "Typed",
    });
    const typed = { legalName: "Typed", taxId: "B87654323" };
    expect(certificateDetails(saved, typed, read)).toEqual(typed);
    expect(certificateDetails({ legalName: "", taxId: "" }, {}, read)).toEqual({
      legalName: holder.legalName,
      taxId: holder.taxId,
    });
  }
  const typed = { taxId: "B87654323" };
  expect(certificateDetails(saved, typed, { holder: company, nameDiffers: false })).toEqual({
    ...saved,
    ...typed,
  });
});

it("a holder without a tax ID never replaces a saved business", () => {
  const read = { holder: { ...company, taxId: null }, nameDiffers: true };
  expect(certificateDetails(saved, {}, read)).toEqual(saved);
});

it("the saved tax ID typed another way is no change", () => {
  const read = { holder: company, nameDiffers: false };
  for (const taxId of ["b-12345674", " B12345674 "])
    expect(checkedDetails(saved, certificateDetails(saved, { taxId }, read))).toEqual(saved);
  expect(checkedDetails(saved, { legalName: " Typed ", taxId: "b87654323" })).toEqual({
    legalName: "Typed",
    taxId: "b87654323",
  });
});

const drawn = (mode: "live" | "demo" | "preparation", holder: Holder, unknownCard = false) => {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  const draw = (details: typeof saved) =>
    render(
      detailFields({
        saved,
        details,
        read: { holder, nameDiffers: true },
        mode,
        unknownCard,
        busy: false,
        labels: { name: "Legal name", live: "Live", note: "Old records keep the name." },
        change: (edit) => draw({ ...details, ...edit }),
      }),
      host,
    );
  draw(saved);
  const [name, id] = host.querySelectorAll("wt-input");
  /** The number of elements and the text outside the fields. */
  const around = () => [host.childElementCount, host.textContent!.replace(/\s+/g, " ").trim()];
  return { host, name: name!, id: id!, around };
};

it.each([
  ["the restaurant's own company", company, ""],
  ["another company", { ...company, taxId: "B00000000" }, "Issued to Example SL · B00000000"],
  ["an adviser", person, "Issued to Sample Alex · 12345678Z"],
])(
  "the tax ID can be typed with %s, and nothing comes or goes meanwhile",
  async (_, holder, line) => {
    const { host, name, id, around } = drawn("preparation", holder);
    await id.updateComplete;
    expect([id.value, id.disabled, id.required, id.helpText]).toEqual([
      saved.taxId,
      false,
      true,
      "",
    ]);
    const before = around();
    expect(before[1]).toBe(line);
    const input = id.shadowRoot!.querySelector("input")!;
    for (const typed of ["B", "B00000000", "12345678Z", saved.taxId]) {
      await userEvent.fill(input, typed);
      expect(id.value).toBe(typed);
      expect(around()).toEqual(before);
    }
    await userEvent.fill(name.shadowRoot!.querySelector("input")!, "Typed");
    expect(name.value).toBe("Typed");
    expect(host.querySelector("wt-button")).toBeNull();
  },
);

it.each([
  ["live", false],
  ["demo", false],
  ["preparation", true],
] as const)("keeps the ID locked in %s, card unknown: %s", (mode, unknownCard) => {
  const { host, id } = drawn(mode, person, unknownCard);
  expect([id.disabled, id.required]).toEqual([true, false]);
  expect(host.querySelector("wt-button")).toBeNull();
  expect(host.textContent!.includes("This certificate is for another tax ID.")).toBe(
    mode !== "preparation",
  );
});

it("says on a live box alone that old records keep the name", async () => {
  for (const mode of ["live", "demo", "preparation"] as const) {
    const { host, name } = drawn(mode, person);
    await name.updateComplete;
    await userEvent.fill(name.shadowRoot!.querySelector("input")!, "Edited");
    expect(host.textContent!.includes("Old records")).toBe(mode === "live");
  }
});
