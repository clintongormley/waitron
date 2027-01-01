import { formLanguageName } from "./form-fields.js";
import { editName, editSecondName } from "./form-translations.test-fixture.js";
import { mediaTestReference, useMediaPresentations } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, vi } from "vitest";
import { LitElement, html } from "lit";
import { page, userEvent } from "vitest/browser";
import { LeaveController, currentContentLanguages, setContentLanguages } from "@waitron/ui";
import "@waitron/dashboard-modules";
import "./image-upload.js";
import { cleanupWidgets, mountWidget, closeReportsDelivered } from "./test-helpers.js";
import { t, setLocale } from "../i18n/t.js";

useMediaPresentations();
const image = {
  id: "one",
  filename: mediaTestReference("one.jpg"),
  names: { es: "Pan", en: "Bread" },
  createdAt: "2026-09-12T12:00:00Z",
  updatedAt: "2026-09-12T12:00:00Z",
  usageCount: 0,
  framing: { x: 5000, y: 5000, zoom: 100 },
  revision: 1,
  sourceFilename: mediaTestReference("one.jpg"),
  originalFilename: null,
};
class ImagePickerLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  parentValue = "Product draft";
  readonly parentScope = () =>
    this.leave.coordinator.register({
      id: this,
      current: () => this.parentValue,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        this.parentValue = value;
      },
    });
  request = vi.fn().mockImplementation(async (path: string, method: string) => {
    if (path.startsWith("/management-api/content-translations?")) {
      const config = currentContentLanguages();
      const target = { kind: "image", id: image.id, name: image.names.es };
      const cells = config.languages.map((language) => ({
        ...target,
        language,
        text: image.names[language as keyof typeof image.names] ?? null,
        field: "name",
        eligible: true,
        expected: "saved",
      }));
      return { config, rows: [{ ...target, cells }] };
    }
    if (method !== "GET") return { image, created: true };
    return path.endsWith("/one") ? { image, uses: [] } : { images: [image], total: 1 };
  });
  override render() {
    return html`<dashboard-image-upload
        .draftParent=${this}
        .api=${{ imageLibraryRequest: this.request }}
      ></dashboard-image-upload>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("image-picker-leave-test-app", ImagePickerLeaveApp);
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
async function mount(editing = true) {
  setLocale("en-GB");
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
  const { el: app } = await mountWidget<ImagePickerLeaveApp>("image-picker-leave-test-app", {});
  app.parentScope();
  const upload = app.shadowRoot!.querySelector("dashboard-image-upload")!;
  await upload.updateComplete;
  upload.shadowRoot!.querySelector<HTMLElement>("[data-test=choose-image]")!.click();
  await upload.updateComplete;
  const picker = upload.shadowRoot!.querySelector("media-image-picker")!;
  await (picker as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const library = picker.shadowRoot!.querySelector("dashboard-image-library")!;
  await vi.waitFor(() =>
    expect(library.shadowRoot!.querySelector("[data-test=edit-one]")).not.toBeNull(),
  );
  if (!editing) return { app, upload, library };
  library.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-one]")!.click();
  await library.updateComplete;
  await library.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  const field =
    library.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-es]")!;
  await field.updateComplete;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector("input")!),
    "Pan editado",
  );
  await library.updateComplete;
  return { app, upload, library };
}
async function question(app: ImagePickerLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
it("enclosing picker Escape keeps an edited image child until Discard, preserving the Product draft", async () => {
  const { app, upload, library } = await mount();
  app.parentValue = "Edited product";
  void upload.shadowRoot!.querySelector("wt-modal")!.requestClose("escape");
  const q = await question(app);
  expect(q.open).toBe(true);
  expect(upload.shadowRoot!.querySelector("media-image-picker")).not.toBeNull();
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  await closeReportsDelivered();
  expect(
    library.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-es]")!.value,
  ).toBe("Pan editado");
  void upload.shadowRoot!.querySelector("wt-modal")!.requestClose("escape");
  await question(app);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => upload.shadowRoot!.querySelector("media-image-picker")).toBeNull();
  expect(app.parentValue).toBe("Edited product");
  expect(app.leave.coordinator.isDirty([app])).toBe(true);
  expect(app.request.mock.calls.filter(([, method]) => method !== "GET")).toEqual([]);
});
it("closing a parent scope sees an edited nested image through picker ancestry", async () => {
  const { app, upload } = await mount();
  let left = false;
  const pending = app.leave.coordinator.request({
    scopes: [app],
    reason: "navigation",
    proceed() {
      left = true;
    },
  });
  expect((await question(app)).open).toBe(true);
  expect(left).toBe(false);
  app
    .shadowRoot!.querySelector("wt-unsaved-changes")!
    .shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!
    .click();
  expect(await pending).toBe("kept");
  expect(upload.shadowRoot!.querySelector("media-image-picker")).not.toBeNull();
});
it("saving the image child leaves the containing Product dirty and picker Cancel direct", async () => {
  const { app, upload, library } = await mount();
  app.parentValue = "Edited product";
  library.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await expect.poll(() => library.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(app.request).toHaveBeenCalledWith("/management-api/images/one", "PATCH", {
    names: { es: "Pan editado", en: "Bread" },
    framing: { x: 5000, y: 5000, zoom: 100 },
    expectedRevision: 1,
  });
  expect(app.leave.coordinator.isDirty([app])).toBe(true);
  upload.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
  await expect.poll(() => upload.shadowRoot!.querySelector("media-image-picker")).toBeNull();
  expect((await question(app)).open).toBe(false);
  expect(app.parentValue).toBe("Edited product");
});

it("picker Cancel cannot interrupt a nested image write in progress", async () => {
  const { app, upload, library } = await mount();
  let finish!: (value: unknown) => void;
  app.request.mockImplementation(async (_path: string, method: string) =>
    method === "GET"
      ? { images: [image], total: 1 }
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  library.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await library.updateComplete;
  upload.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
  expect((await question(app)).open).toBe(false);
  expect(upload.shadowRoot!.querySelector("media-image-picker")).not.toBeNull();
  finish({ image });
  await expect.poll(() => library.shadowRoot!.querySelector("wt-modal")).toBeNull();
  upload.shadowRoot!.querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
  await expect.poll(() => upload.shadowRoot!.querySelector("media-image-picker")).toBeNull();
});

it("keeps the picker mounted until its batch settles when the host is disabled", async () => {
  const { app, upload, library } = await mount(false);
  let finish!: (value: unknown) => void;
  app.request.mockImplementation(async (_path: string, method: string) =>
    method === "GET"
      ? { images: [image], total: 1 }
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  const chooser =
    library.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
      "wt-file-input[multiple]",
    );
  expect(chooser).not.toBeNull();
  await chooser!.updateComplete;
  const input = chooser!.shadowRoot!.querySelector("input")!;
  const files = new DataTransfer();
  files.items.add(new File(["photo"], "bread.png", { type: "image/png" }));
  input.files = files.files;
  input.dispatchEvent(new Event("change"));
  await expect.poll(() => finish).toBeTypeOf("function");
  await library.updateComplete;
  expect(
    library.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=select-one]")!
      .disabled,
  ).toBe(true);
  const modal = upload.shadowRoot!.querySelector("wt-modal")!;
  await modal.requestClose("escape");
  expect(modal.open).toBe(true);
  upload.disabled = true;
  await upload.updateComplete;
  expect(library.isConnected).toBe(true);
  finish({ image, created: true });
  await expect.poll(() => library.isConnected).toBe(false);
});

it("keeps image delete and its chooser open through two delivered Escapes", async () => {
  const { app, upload, library } = await mount(false);
  let finish!: (value: { deleted: boolean; uses: [] }) => void;
  app.request.mockImplementation(async (path: string, method: string) => {
    if (method === "GET")
      return path.endsWith("/one") ? { image, uses: [] } : { images: [image], total: 1 };
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  library.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-one]")!.click();
  const deletion = () => library.shadowRoot!.querySelector("wt-delete-dialog");
  await vi.waitFor(() =>
    expect(deletion()?.shadowRoot?.querySelector("[data-test=delete-confirm]")).toBeTruthy(),
  );
  const inner = deletion()!.shadowRoot!.querySelector("wt-modal")!;
  const outer = upload.shadowRoot!.querySelector("wt-modal")!;
  const outerClosed = vi.fn();
  outer.addEventListener("wt-close", outerClosed);
  await userEvent.click(
    deletion()!.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!,
  );
  await library.updateComplete;
  expect(app.request.mock.calls.filter(([, method]) => method === "DELETE")).toEqual([
    ["/management-api/images/one", "DELETE"],
  ]);
  expect(document.activeElement).toBe(document.body);
  for (let press = 0; press < 2; press++) {
    await userEvent.keyboard("{Escape}");
    await closeReportsDelivered();
    expect(inner.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    expect(outer.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    expect(outerClosed).not.toHaveBeenCalled();
    expect(upload.shadowRoot!.querySelector("media-image-picker")).not.toBeNull();
  }
  finish({ deleted: true, uses: [] });
  await vi.waitFor(() => expect(deletion()).toBeNull());
  expect(upload.shadowRoot!.querySelector("media-image-picker")).not.toBeNull();
  expect(outer.shadowRoot!.querySelector("dialog")!.open).toBe(true);
  expect(outerClosed).not.toHaveBeenCalled();
});

it("stages a picker translation with the main photo name until Save", async () => {
  const { app, library } = await mount();
  const root = library.shadowRoot!;
  expect(root.querySelector("[name=name-en]")).toBeNull();
  expect(root.querySelector("dl.details")?.textContent).toContain("Bread");
  await editSecondName(library, "Loaf");
  expect(root.querySelector("dl.details")?.textContent).toContain("Loaf");
  expect(app.request.mock.calls.some(([, method]) => method === "PATCH")).toBe(false);
  root.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() =>
    expect(app.request).toHaveBeenCalledWith(
      "/management-api/images/one",
      "PATCH",
      expect.objectContaining({
        names: { es: "Pan editado", en: "Loaf" },
        reviewedNames: {
          edits: [
            expect.objectContaining({ kind: "image", id: "one", language: "en", text: "Loaf" }),
          ],
        },
      }),
    ),
  );
});

it("shows the regional photo name inherited from English, then marks both missing when English is cleared", async () => {
  const { library, app } = await mount();
  const root = library.shadowRoot!;
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en", "en-GB"] });
  await vi.waitFor(() =>
    expect(app.request).toHaveBeenCalledWith(
      expect.stringContaining("language=en-GB&target=image%3Aone"),
      "GET",
    ),
  );
  const inherited = () => root.querySelector("dl.details dashboard-inherited-mark")?.textContent;
  expect(root.querySelector("dl.details")?.textContent).toContain(formLanguageName("en-GB"));
  expect(inherited()).toBe("Bread");
  await editSecondName(library, "");
  expect(root.querySelectorAll("dl.details .translation-missing")).toHaveLength(2);
  await editName(library, 2, "Bun");
  expect(root.querySelector("dl.details")?.textContent).toContain("Bun");
  await editName(library, 2, "");
  expect(root.querySelectorAll("dl.details .translation-missing")).toHaveLength(2);
});

it("does not offer the old photo name as an inherited value when the main name is cleared", async () => {
  const { library } = await mount();
  await page
    .elementLocator(library.shadowRoot!.querySelector(".translation-action")!)
    .getByRole("button", { name: t("content_languages.edit_translations") })
    .click();
  const dialog = library.shadowRoot!.querySelector("dashboard-form-translations")!;
  const fields = dialog.shadowRoot!.querySelector(
    "dashboard-content-translation-window",
  )!.shadowRoot!;
  const main = fields.querySelector("wt-input")!;
  expect.soft(main.label).toBe(t("units.name"));
  await userEvent.fill(main.shadowRoot!.querySelector("input")!, "");
  expect(main.value).toBe("");
  expect(main.inherited).toBeFalsy();
  expect(main.placeholder).toBe(t("translations.enter_image_name"));
  const other = fields.querySelectorAll("wt-input")[1]!;
  await userEvent.fill(other.shadowRoot!.querySelector("input")!, "");
  expect(other.inherited).toBeFalsy();
  expect(other.placeholder).toBe(t("translations.add_main_image_name"));
  await userEvent.fill(main.shadowRoot!.querySelector("input")!, "New photo");
  expect(other.inherited?.value).toBe("New photo");
});
