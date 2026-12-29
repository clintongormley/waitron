import { render } from "lit";
import { userEvent } from "vitest/browser";
import { setLocale, currentLocale } from "@waitron/dashboard-kit";
import { expect, it } from "vitest";
import { certificateDetails, detailFields } from "./certificate-details.js";

const saved = { legalName: "Example", taxId: "B12345674" };
const company = { kind: "company", legalName: "Example SL", taxId: saved.taxId } as const;
const person = { kind: "person", legalName: "Sample Alex", taxId: "12345678Z" } as const;

it("suggests the company's name only for a meaningful difference and keeps edits through Back", () => {
  const read = { holder: company, nameDiffers: true };
  expect(certificateDetails(saved, {}, read)).toEqual({
    legalName: "Example SL",
    taxId: saved.taxId,
  });
  expect(certificateDetails(saved, {}, { ...read, nameDiffers: false })).toEqual(saved);
  expect(certificateDetails(saved, { legalName: "" }, read).legalName).toBe("");
});

it("keeps the business details for an adviser or a different company until explicitly chosen", () => {
  for (const holder of [person, { ...company, taxId: "B00000000" }]) {
    const read = { holder, nameDiffers: true };
    expect(certificateDetails(saved, {}, read)).toEqual(saved);
    expect(certificateDetails(saved, { legalName: "Typed" }, read)).toEqual({
      ...saved,
      legalName: "Typed",
    });
    expect(certificateDetails({ legalName: "", taxId: "" }, {}, read)).toEqual({
      legalName: holder.legalName,
      taxId: holder.taxId,
    });
  }
});

it("a holder without a tax ID never replaces a saved business", () => {
  const read = { holder: { ...company, taxId: null }, nameDiffers: true };
  expect(certificateDetails(saved, {}, read)).toEqual(saved);
});

it("Use this name and tax ID replaces even typed details, but absent facts never erase them", () => {
  const edits = { legalName: "Typed", taxId: "B00000000" };
  expect(certificateDetails(saved, edits, { holder: person, nameDiffers: true }, true)).toEqual({
    legalName: person.legalName,
    taxId: person.taxId,
  });
  const unnamed = { ...person, legalName: null };
  expect(certificateDetails(saved, edits, { holder: unnamed, nameDiffers: false }, true)).toEqual({
    legalName: "Typed",
    taxId: person.taxId,
  });
});

it("keeps typed details until the person chooses the other company, then locks its ID", async () => {
  const host = document.createElement("div");
  const locale = currentLocale();
  setLocale("en");
  document.body.append(host);
  try {
    const read = { holder: { ...company, taxId: "B00000000" }, nameDiffers: true };
    const draw = (details: typeof saved) =>
      render(
        detailFields({
          saved,
          details,
          read,
          mode: "preparation",
          busy: false,
          labels: { name: "Legal name", live: "Live", note: "Note" },
          change: (edit) => draw({ ...details, ...edit }),
        }),
        host,
      );
    draw(saved);
    const name = host.querySelector("wt-input")!;
    await name.updateComplete;
    await userEvent.fill(name.shadowRoot!.querySelector("input")!, "Typed");
    expect(name.value).toBe("Typed");
    expect(name.helpText).toBe("");
    const id = host.querySelectorAll("wt-input")[1]!;
    expect(id.value).toBe(saved.taxId);
    expect(id.disabled).toBe(false);
    expect(id.required).toBe(true);
    expect(id.helpText).toBe("");
    expect(host.textContent).toContain("This certificate is for another tax ID.");
    await userEvent.click(host.querySelector("wt-button")!);
    expect(name.value).toBe(company.legalName);
    expect(id.value).toBe(read.holder.taxId);
    expect(id.disabled).toBe(true);
    expect(id.required).toBe(false);
    expect(id.helpText).toBe("");
    expect(host.textContent).toContain("The tax ID changes from B12345674 to B00000000.");
    expect(host.querySelector("wt-button")).toBeNull();
    expect(host.textContent).not.toContain("another tax ID");
  } finally {
    host.remove();
    setLocale(locale);
  }
});

it.each(["live", "demo", "preparation"] as const)("limits the adviser's details in %s", (mode) => {
  const host = document.createElement("div");
  render(
    detailFields({
      saved,
      details: { ...saved, legalName: "Edited" },
      read: { holder: person, nameDiffers: true },
      mode,
      busy: false,
      labels: { name: "Legal name", live: "Live", note: "Old records keep the name." },
      change: () => {},
    }),
    host,
  );
  const id = host.querySelectorAll("wt-input")[1]!;
  expect(id.disabled).toBe(mode !== "preparation");
  expect(id.required).toBe(mode === "preparation");
  expect(!!host.querySelector("wt-button")).toBe(mode === "preparation");
  expect(host.textContent!.includes("Old records")).toBe(mode === "live");
});
