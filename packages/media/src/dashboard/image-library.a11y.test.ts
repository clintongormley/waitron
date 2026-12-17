import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { setContentLanguages } from "@waitron/ui";
import { chooseOption, cleanup, formMessageOf, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { ImageApi, LibraryImage } from "./client.js";
import type { ImageLibrary } from "./image-library.js";
import { t } from "./strings.js";
import "./image-library.js";

const image: LibraryImage = {
  id: "bread",
  filename: "bread.png",
  names: { es: "Pan", en: "Bread" },
  createdAt: "2026-09-12T10:00:00Z",
  updatedAt: "2026-09-12T10:00:00Z",
  framing: { x: 5000, y: 5000, zoom: 100 },
  revision: 1,
  sourceFilename: "bread.png",
  originalFilename: null,
  width: 1200,
  height: 900,
  usageCount: 1,
};
beforeEach(() => {
  setLocale("en-GB");
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
});
afterEach(cleanup);

async function mount(theme: "light" | "dark"): Promise<ImageLibrary> {
  await mountThemed("<div></div>", theme);
  const library = document.createElement("dashboard-image-library");
  library.api = {
    listImages: vi.fn().mockResolvedValue({ images: [image], total: 1 }),
    getImage: vi.fn().mockResolvedValue({
      image,
      uses: [
        {
          kind: "product",
          id: "toast",
          menuId: "breakfast",
          name: "Toast",
          active: true,
        },
      ],
    }),
  } as unknown as ImageApi;
  host.append(library);
  await library.updateComplete;
  await vi.waitFor(() =>
    expect(library.shadowRoot!.querySelector("[data-image=bread]")).not.toBeNull(),
  );
  return library;
}

async function openDialog(library: ImageLibrary, action: string): Promise<HTMLElement> {
  library.shadowRoot!.querySelector<HTMLElement>(`[data-test=${action}]`)!.click();
  await vi.waitFor(() => expect(library.shadowRoot!.querySelector("wt-modal")).not.toBeNull());
  const modal = library.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  await vi.waitFor(() =>
    expect(modal.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!.open).toBe(true),
  );
  return modal;
}

async function openDelete(library: ImageLibrary) {
  library.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-bread]")!.click();
  const shared = () => library.shadowRoot!.querySelector("wt-delete-dialog");
  await vi.waitFor(() =>
    expect(
      shared()?.shadowRoot?.querySelector("wt-modal")?.shadowRoot?.querySelector("dialog")?.open,
    ).toBe(true),
  );
  return shared()!;
}

describe.each(["light", "dark"] as const)("image library accessibility (%s)", (theme) => {
  it("keeps quiet and changed Save accessible", async () => {
    const library = await mount(theme);
    await openDialog(library, "edit-bread");
    const save =
      library.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
    expect(save.disabled).toBe(true);
    expect(save.variant).toBe("secondary");
    await expectNoA11yViolations(host);
    library
      .shadowRoot!.querySelector("[name=name-es]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Pan editado" } }));
    await library.updateComplete;
    expect(save.disabled).toBe(false);
    expect(save.variant).toBe("primary");
    await expectNoA11yViolations(host);
  });
  it("labels search, filters, direction and image actions in the populated library", async () => {
    const library = await mount(theme);
    await chooseOption(
      library.shadowRoot!.querySelector("wt-combobox[name=image-sort]")!,
      "date-desc",
    );
    await library.updateComplete;
    await expectNoA11yViolations(host);
  });
  it("focuses the missing photo name and describes its error on the field", async () => {
    const library = await mount(theme);
    await openDialog(library, "edit-bread");
    library
      .shadowRoot!.querySelector("[name=name-es]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: " " } }));
    await library.updateComplete;
    const save =
      library.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
    await save.updateComplete;
    save.shadowRoot!.querySelector("button")!.focus();
    expect(library.shadowRoot!.activeElement).toBe(save);
    save.click();
    await library.updateComplete;
    const actions = library.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
      "wt-modal wt-form-actions",
    )!;
    const name =
      library.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-es]")!;
    await name.updateComplete;
    const input = name.shadowRoot!.querySelector("input")!;
    await expect.poll(() => name.shadowRoot!.activeElement).toBe(input);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const description = name.shadowRoot!.getElementById(input.getAttribute("aria-describedby")!);
    expect(description?.textContent?.trim()).toBe(t("image.required"));
    expect(await formMessageOf(actions)).toBeNull();
    await expectNoA11yViolations(host);
  });
  it("labels translated metadata fields in the edit dialog", async () => {
    const library = await mount(theme);
    await openDialog(library, "edit-bread");
    await expectNoA11yViolations(host);
  });
  it("exposes the blocking reason and product link in the used-image dialog", async () => {
    const library = await mount(theme);
    const modal = await openDelete(library);
    expect(modal.querySelector("a")!.textContent).toBe("Toast");
    expect(
      modal.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=delete-confirm]",
      )?.disabled,
    ).toBe(true);
    await expectNoA11yViolations(host);
  });
  it("exposes the unused photo confirmation", async () => {
    const library = await mount(theme);
    vi.mocked(library.api.getImage).mockResolvedValue({ image, uses: [] });
    const dialog = await openDelete(library);
    expect(dialog.shadowRoot!.querySelector("[data-test=delete-confirm]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
  it("names the preview, its photo and its list of uses, opened from the thumbnail", async () => {
    const library = await mount(theme);
    const modal = await openDialog(library, "preview-bread");
    await vi.waitFor(() => expect(modal.querySelector(".uses li a")?.textContent).toBe("Toast"));
    await expectNoA11yViolations(host);
  });
  it("says the image is not used anywhere in the preview", async () => {
    const library = await mount(theme);
    vi.mocked(library.api.getImage).mockResolvedValue({ image, uses: [] });
    const modal = await openDialog(library, "preview-bread");
    await vi.waitFor(() => expect(modal.querySelector(".uses .empty-read-message")).not.toBeNull());
    await expectNoA11yViolations(host);
  });
  it("announces a failed lookup of the image's uses, with Try again, in the preview", async () => {
    const library = await mount(theme);
    vi.mocked(library.api.getImage).mockRejectedValue({ code: "connection.failed" });
    const modal = await openDialog(library, "preview-bread");
    await vi.waitFor(() => expect(modal.querySelector(".uses [role=alert]")).not.toBeNull());
    expect(modal.querySelector(".uses [data-first-read-retry]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});

it.each([
  ["en-GB", "light"],
  ["en-GB", "dark"],
  ["es-ES", "light"],
  ["es-ES", "dark"],
] as const)("keeps department logo uses accessible in %s/%s", async (locale, theme) => {
  setLocale(locale);
  const library = await mount(theme);
  vi.mocked(library.api.getImage).mockResolvedValue({
    image: { ...image, usageCount: 2 },
    uses: [
      { kind: "department_receipt", id: "bar", name: "Bar", active: false },
      { kind: "department_receipt", id: "dining", name: "Dining", active: true },
    ],
  });
  const modal = await openDelete(library);
  await vi.waitFor(() => expect(modal.querySelectorAll("li")).toHaveLength(2));
  const uses = [...modal.querySelectorAll("li")];
  expect(uses.map((use) => use.firstElementChild?.textContent)).toEqual(
    locale === "en-GB"
      ? ["Bar receipt logo (Deleted department)", "Dining receipt logo"]
      : ["Logotipo del recibo de Bar (Departamento eliminado)", "Logotipo del recibo de Dining"],
  );
  expect(uses[0]!.querySelector("a")).toBeNull();
  expect([...modal.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual([
    "/venue-operations/department/dining/view/receipt",
  ]);
  expect(
    modal.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=delete-confirm]",
    )?.disabled,
  ).toBe(true);
  await expectNoA11yViolations(host);
});
