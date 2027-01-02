import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens, setContentLanguages } from "@waitron/ui";
import { LiveData, setLocale } from "@waitron/dashboard-kit";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { ImageApi, LibraryImage } from "./client.js";
import type { ImageLibrary } from "./image-library.js";
import "./image-library.js";
const image = (id: string, name: string): LibraryImage => ({
  id,
  filename: `${id}.png`,
  names: { es: name, en: name },
  createdAt: "2026-10-17T00:00:00Z",
  updatedAt: "2026-10-17T00:00:00Z",
  framing: { x: 5000, y: 5000, zoom: 100 },
  revision: 1,
  sourceFilename: `${id}.png`,
  originalFilename: null,
  width: 1200,
  height: 900,
  usageCount: 0,
});
const file = (name: string) => new File(["photo"], name, { type: "image/png" });
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (v: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
let el: ImageLibrary;
beforeEach(() => {
  setLocale("en-GB");
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
});
afterEach(() => {
  el?.remove();
  setLocale("en");
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
});
async function mount(picker = false, images: LibraryImage[] = []) {
  const api = {
    listImages: vi.fn().mockResolvedValue({ images, total: images.length }),
    uploadImage:
      vi.fn<
        (
          f: File,
          m: { names: Record<string, string> },
        ) => Promise<{ image: LibraryImage; created: boolean }>
      >(),
    updateImage: vi.fn(),
    liveData: new LiveData(),
  };
  el = document.createElement("dashboard-image-library");
  el.api = api as unknown as ImageApi;
  el.picker = picker;
  applyTokens(el);
  document.body.append(el);
  await el.updateComplete;
  await vi.waitFor(() => expect(api.listImages).toHaveBeenCalledOnce());
  await expect
    .poll(() => el.shadowRoot!.querySelectorAll("[data-image]").length)
    .toBe(images.length);
  return api;
}
function drag(type: string, files: File[], target: Element = el) {
  const d = new DataTransfer();
  files.forEach((f) => d.items.add(f));
  const e = new DragEvent(type, {
    bubbles: true,
    composed: true,
    cancelable: true,
    dataTransfer: d,
  });
  target.dispatchEvent(e);
  return e;
}
const text = () => el.shadowRoot!.textContent!;
it("uploads a mixed batch sequentially, preserves default-language names and keeps duplicate metadata", async () => {
  const viewport = { width: innerWidth, height: innerHeight };
  onTestFinished(() => page.viewport(viewport.width, viewport.height));
  await page.viewport(1440, 900);
  const api = await mount();
  const one = deferred<{ image: LibraryImage; created: boolean }>();
  const two = deferred<{ image: LibraryImage; created: boolean }>();
  const three = deferred<{ image: LibraryImage; created: boolean }>();
  api.uploadImage
    .mockReturnValueOnce(one.promise)
    .mockReturnValueOnce(two.promise)
    .mockReturnValueOnce(three.promise);
  const files = [file("spicy-potatoes.jpg"), file("damaged.png"), file("same.webp")];
  expect(drag("drop", files).defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(api.uploadImage).toHaveBeenCalledTimes(1));
  expect(api.uploadImage).toHaveBeenLastCalledWith(files[0], { names: { es: "Spicy potatoes" } });
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(text()).toContain("0 of 3 photos uploaded…");
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=upload]")!.click();
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  one.resolve({ image: image("new", "Spicy potatoes"), created: true });
  await vi.waitFor(() => expect(api.uploadImage).toHaveBeenCalledTimes(2));
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
  two.reject({ code: "image.invalid_file" });
  await vi.waitFor(() => expect(api.uploadImage).toHaveBeenCalledTimes(3));
  expect(api.uploadImage).toHaveBeenLastCalledWith(files[2], { names: { es: "Same" } });
  three.resolve({ image: image("old", "Original name"), created: false });
  await vi.waitFor(() => expect(text()).toContain("2 of 3 photos uploaded."));
  expect(text()).toContain("damaged.png");
  expect(text()).toContain("This file couldn't be read as a photo.");
  expect(text()).toContain("Original name");
  expect(text()).not.toContain("No images found.");
  expect(text()).toContain("Already in the library, so the existing photo was used.");
  const results = el.shadowRoot!.querySelector("[data-test=upload-results]")!;
  const progress = results.querySelector(".batch-progress")!.getBoundingClientRect();
  const summary = [...results.querySelectorAll(".upload-result-note")]
    .find((note) => note.textContent === "1 not uploaded")!
    .getBoundingClientRect();
  expect(summary.left - progress.right).toBeGreaterThanOrEqual(12);
  expect(summary.top).toBeLessThan(progress.bottom);
  expect(results.querySelectorAll("li")).toHaveLength(2);
  expect(results.querySelector("[role=alert]")).toBeNull();
  const announcement = el.shadowRoot!.querySelector("[data-test=upload-status]")!.textContent;
  expect(announcement).toContain("1 not uploaded");
  expect(announcement).toContain("damaged.png. This file couldn't be read as a photo.");
  expect(api.updateImage).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelectorAll("[data-new]")).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("[data-image=new] [data-new]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-image=old] [data-new]")).toBeNull();
});
it("shows a counted drag overlay across nested enters, ignores text drags and clears on the final leave", async () => {
  await mount();
  const files = [file("a.png"), file("b.png"), file("c.png")];
  drag("dragenter", files);
  drag("dragenter", files);
  drag("dragleave", files);
  await el.updateComplete;
  expect(text()).toContain("Drop 3 photos to upload them");
  drag("dragleave", files);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=drop-overlay]")).toBeNull();
  const d = new DataTransfer();
  d.setData("text/plain", "bread");
  const e = new DragEvent("drop", { cancelable: true, bubbles: true, dataTransfer: d });
  el.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(false);
});
it("file dragover prevents navigation while an open editor suppresses the page overlay", async () => {
  const api = await mount(false, [image("one", "Pan")]);
  const files = [file("bread.png")];
  const ready = drag("dragover", files);
  expect(ready.defaultPrevented).toBe(true);
  expect(api.uploadImage).not.toHaveBeenCalled();

  el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-one]")!.click();
  await el.updateComplete;
  const blocked = drag("dragover", files);
  expect(blocked.defaultPrevented).toBe(true);
  drag("dragenter", files);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=drop-overlay]")).toBeNull();
  expect(api.uploadImage).not.toHaveBeenCalled();

  const textTransfer = new DataTransfer();
  textTransfer.setData("text/plain", "bread");
  const textDrag = new DragEvent("dragover", {
    bubbles: true,
    cancelable: true,
    dataTransfer: textTransfer,
  });
  el.dispatchEvent(textDrag);
  expect(textDrag.defaultPrevented).toBe(false);
});
it.each(["dragenter", "dragover", "drop"])("ignores %s without transfer data", async (type) => {
  const api = await mount();
  const event = new DragEvent(type, { bubbles: true, cancelable: true });
  el.dispatchEvent(event);
  await el.updateComplete;
  expect(event.defaultPrevented).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-test=drop-overlay]")).toBeNull();
  expect(api.uploadImage).not.toHaveBeenCalled();
});
it.each(["picker", "editor", "viewer", "delete"])(
  "prevents file navigation without a batch through %s",
  async (mode) => {
    const api = await mount(mode === "picker", [image("one", "Pan")]);
    if (mode === "editor") {
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-one]")!.click();
      await el.updateComplete;
    }
    if (mode === "viewer" || mode === "delete") {
      api.listImages.mockResolvedValue({ images: [image("one", "Pan")], total: 1 });
      Object.assign(api, {
        getImage: vi.fn().mockResolvedValue({ image: image("one", "Pan"), uses: [] }),
      });
      api.liveData.invalidate([{ type: "media_images" }]);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-image=one]")).not.toBeNull(),
      );
      el.shadowRoot!.querySelector<HTMLElement>(
        `[data-test=${mode === "viewer" ? "preview" : "delete"}-one]`,
      )!.click();
      const dialog = mode === "viewer" ? "wt-modal" : "wt-delete-dialog";
      await vi.waitFor(() => expect(el.shadowRoot!.querySelector(dialog)).not.toBeNull());
    }
    expect(drag("drop", [file("a.png")]).defaultPrevented).toBe(true);
    expect(api.uploadImage).not.toHaveBeenCalled();
  },
);
it("the multiple chooser uploads, accepts another batch after completion, and deduplicates repeated returned IDs", async () => {
  const api = await mount();
  api.uploadImage.mockResolvedValue({ image: image("same", "Pan"), created: true });
  const chooser =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>("wt-file-input[multiple]");
  expect(chooser).not.toBeNull();
  await chooser!.updateComplete;
  const native = chooser!.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  expect(native.multiple).toBe(true);
  const d = new DataTransfer();
  d.items.add(file("same.png"));
  d.items.add(file("same.png"));
  native.files = d.files;
  native.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(text()).toContain("2 of 2 photos uploaded."));
  expect(api.uploadImage).toHaveBeenCalledTimes(2);
  expect(el.shadowRoot!.querySelectorAll("[data-image=same]")).toHaveLength(1);
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=upload]")!
        .disabled,
    ).toBe(false),
  );
  drag("drop", [file("again.png")]);
  await vi.waitFor(() => expect(api.uploadImage).toHaveBeenCalledTimes(3));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelectorAll("[data-image=same]")).toHaveLength(1),
  );
});
it("continues all failed uploads and keeps their filenames and errors when a live read recovers", async () => {
  const api = await mount();
  api.uploadImage.mockRejectedValueOnce({ code: "image.too_large" });
  api.uploadImage.mockRejectedValueOnce({ code: "image.invalid_file" });
  const tooLarge = new File([new Uint8Array(20 * 1024 * 1024 + 1)], "large.png");
  drag("drop", [tooLarge, file("b.png")]);
  await vi.waitFor(() => expect(api.uploadImage).toHaveBeenCalledTimes(2));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelectorAll("[data-upload-error]")).toHaveLength(2),
  );
  expect(text()).toContain("0 of 2 photos uploaded.");
  expect(text()).toContain("Too large (21 MB). The limit is 20 MB.");
  api.liveData.invalidate([{ type: "media_images" }]);
  await vi.waitFor(() => expect(api.listImages).toHaveBeenCalledTimes(2));
  expect(el.shadowRoot!.querySelectorAll("[data-upload-error]")).toHaveLength(2);
});
it("a failed refresh leaves the saved image visible with a load failure and never resends it", async () => {
  const api = await mount();
  api.uploadImage.mockResolvedValue({ image: image("new", "Pan"), created: true });
  api.listImages.mockRejectedValueOnce(new Error("offline"));
  drag("drop", [file("bread.png")]);
  await vi.waitFor(() => expect(text()).toContain("The image library could not be loaded."));
  expect(el.shadowRoot!.querySelector("[data-image=new]")).not.toBeNull();
  expect(api.uploadImage).toHaveBeenCalledOnce();
});
it("disconnect ignores an old response and stops the remaining queue after reconnect", async () => {
  const api = await mount();
  const pending = deferred<{ image: LibraryImage; created: boolean }>();
  api.uploadImage.mockReturnValueOnce(pending.promise);
  drag("drop", [file("a.png"), file("b.png")]);
  expect(api.uploadImage).toHaveBeenCalledOnce();
  el.remove();
  document.body.append(el);
  await el.updateComplete;
  pending.resolve({ image: image("late", "Old"), created: true });
  await pending.promise;
  await el.updateComplete;
  expect(api.uploadImage).toHaveBeenCalledOnce();
  expect(el.shadowRoot!.querySelector("[data-image=late]")).toBeNull();
});

it("a drop on the page outside the library's content uploads once and removes its listeners on disconnect", async () => {
  const api = await mount();
  api.uploadImage.mockResolvedValue({ image: image("body", "Pan"), created: true });
  expect(drag("drop", [file("bread.png")], document.body).defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(api.uploadImage).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-image=body]")).not.toBeNull());
  el.remove();
  expect(drag("drop", [file("second.png")], document.body).defaultPrevented).toBe(false);
  expect(api.uploadImage).toHaveBeenCalledOnce();
});

it("an old batch response cannot overwrite a newly mounted batch", async () => {
  const api = await mount();
  const old = deferred<{ image: LibraryImage; created: boolean }>();
  const current = deferred<{ image: LibraryImage; created: boolean }>();
  api.uploadImage.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  drag("drop", [file("old.png")]);
  expect(api.uploadImage).toHaveBeenCalledOnce();
  el.remove();
  document.body.append(el);
  await el.updateComplete;
  await vi.waitFor(() => expect(api.listImages).toHaveBeenCalledTimes(2));
  drag("drop", [file("current.png")]);
  expect(api.uploadImage).toHaveBeenCalledTimes(2);
  old.resolve({ image: image("stale", "Old batch"), created: true });
  await old.promise;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-image=stale]")).toBeNull();
  expect(text()).toContain("0 of 1 photo uploaded…");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=upload]")!
      .disabled,
  ).toBe(false);
  current.resolve({ image: image("current", "Current batch"), created: true });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-image=current]")).not.toBeNull(),
  );
  expect(api.uploadImage).toHaveBeenCalledTimes(2);
});

it("deleting an uploaded photo removes its cached tile and New badge after a confirmed refreshed row", async () => {
  const api = await mount();
  const uploaded = { ...image("x", "Uploaded"), width: 120, height: 90 };
  api.uploadImage.mockResolvedValue({ image: uploaded, created: true });
  api.listImages.mockResolvedValue({ images: [uploaded, image("y", "Other")], total: 2 });
  Object.assign(api, {
    getImage: vi.fn().mockResolvedValue({ image: uploaded, uses: [] }),
    deleteImage: vi.fn().mockImplementation(async () => {
      api.listImages.mockResolvedValue({ images: [image("y", "Renamed other")], total: 1 });
      return { deleted: true, uses: [] };
    }),
  });
  drag("drop", [file("x.png")]);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-image=x]")).not.toBeNull());
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=upload]")!
        .disabled,
    ).toBe(false),
  );
  const status = el.shadowRoot!.querySelector("[data-test=upload-status]")!;
  const announcement = status.textContent;
  expect(announcement).toContain("1 to check");
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-x]")!.click();
  const confirm = () =>
    el
      .shadowRoot!.querySelector("wt-delete-dialog")
      ?.shadowRoot?.querySelector<HTMLElement>("[data-test=delete-confirm]");
  await vi.waitFor(() => expect(confirm()).toBeDefined());
  confirm()!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-image=y] h2")!.textContent).toBe("Renamed other"),
  );
  expect(el.shadowRoot!.querySelector("[data-image=x]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-new]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=upload-results] li")).toBeNull();
  expect(status.textContent).toBe(announcement);
});
it("renaming a batch photo outside the query displays the saved name without losing its badge", async () => {
  const api = await mount();
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
  const uploaded = image("outside", "Before");
  api.uploadImage.mockResolvedValue({ image: uploaded, created: true });
  api.updateImage.mockResolvedValue({
    image: { ...uploaded, names: { en: "Saved name", es: "Before" } },
  });
  drag("drop", [file("outside.png")]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-image=outside]")).not.toBeNull(),
  );
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=upload]")!
        .disabled,
    ).toBe(false),
  );
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-outside]")!.click();
  await el.updateComplete;
  el.shadowRoot!.querySelector("[name=name-en]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Saved name" } }),
  );
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-test=save]")).toBeNull());
  expect(el.shadowRoot!.querySelector("[data-image=outside] h2")!.textContent).toBe("Saved name");
  expect(el.shadowRoot!.querySelector("[data-image=outside] [data-new]")).not.toBeNull();
});
it.each([false, true])(
  "holds photo actions during an upload only in the picker (%s)",
  async (picker) => {
    const api = await mount(picker);
    const existing = image("existing", "Existing");
    api.listImages.mockResolvedValue({ images: [existing], total: 1 });
    api.liveData.invalidate([{ type: "media_images" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-image=existing]")).not.toBeNull(),
    );
    const pending = deferred<{ image: LibraryImage; created: boolean }>();
    Object.assign(api, { getImage: vi.fn().mockResolvedValue({ image: existing, uses: [] }) });
    api.uploadImage
      .mockResolvedValueOnce({ image: existing, created: false })
      .mockReturnValueOnce(pending.promise);
    const chooser = el.shadowRoot!.querySelector("wt-file-input[multiple]")!;
    const input = chooser.shadowRoot!.querySelector("input")!;
    const transfer = new DataTransfer();
    transfer.items.add(file("same.png"));
    transfer.items.add(file("new.png"));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(api.uploadImage).toHaveBeenCalledTimes(2));
    await el.updateComplete;
    const resultEdit = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "div.upload-results li wt-button",
    )!;
    expect(resultEdit.disabled).toBe(picker);
    await resultEdit.updateComplete;
    const link = resultEdit.shadowRoot!.querySelector("a")!;
    expect(link.getAttribute("aria-disabled")).toBe(picker ? "true" : null);
    expect(link.hasAttribute("href")).toBe(!picker);
    const edit = () =>
      el.shadowRoot!.querySelector<HTMLAnchorElement>("a[data-test=edit-existing]")!;
    expect(edit().getAttribute("aria-disabled")).toBe(picker ? "true" : null);
    if (picker) {
      edit().click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector(".photo-editor")).toBeNull();
    }
    const button = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=delete-existing]",
    )!;
    await button.updateComplete;
    expect(button.disabled).toBe(picker);
    expect(button.shadowRoot!.querySelector("button")!.disabled).toBe(picker);
    if (!picker) {
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-existing]")!.click();
      await vi.waitFor(() => expect(el.shadowRoot!.querySelector(".photo-editor")).not.toBeNull());
      await el.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
      await vi.waitFor(() => expect(el.shadowRoot!.querySelector(".photo-editor")).toBeNull());
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-existing]")!.click();
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("wt-delete-dialog")).not.toBeNull(),
      );
    }
    pending.resolve({ image: image("new", "New"), created: true });
    await expect.poll(() => edit().getAttribute("aria-disabled")).toBeNull();
    expect(edit().getAttribute("href")).toBe("/images/photo/existing/view/edit");
  },
);
it.each([
  ["en", "1 of 1 photo uploaded"],
  ["es", "1 de 1 foto subida"],
])("uses singular progress for one photo (%s)", async (locale, wanted) => {
  setLocale(locale);
  const api = await mount();
  setLocale(locale);
  api.uploadImage.mockResolvedValue({ image: image("one", "Pan"), created: true });
  drag("drop", [file("one.png")]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector(".batch-progress")!.textContent!.trim()).toBe(wanted),
  );
});

it("offers one Upload photos button in the empty drop area and in the header once photos exist", async () => {
  const api = await mount();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector('[data-test="empty-library"]')).not.toBeNull(),
  );
  const area = el.shadowRoot!.querySelector('[data-test="empty-library"]')!;
  expect(area.querySelector("h2")?.textContent?.trim()).toBe("No photos yet");
  expect(area.querySelectorAll("p")).toHaveLength(1);
  expect(area.querySelector("p")?.textContent).toContain("JPEG, PNG or WebP, up to 20 MB.");
  const chooser = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
    '[data-test="empty-library"] wt-file-input[multiple]',
  );
  expect(chooser).not.toBeNull();
  await chooser!.updateComplete;
  expect(chooser!.querySelector("wt-button[slot=trigger]")?.textContent?.trim()).toBe(
    "Upload photos",
  );
  expect(chooser!.shadowRoot!.querySelector("input")?.hidden).toBe(true);
  expect(el.shadowRoot!.querySelectorAll("wt-file-input[multiple]")).toHaveLength(1);
  api.listImages.mockResolvedValue({ images: [image("one", "Bread")], total: 1 });
  api.liveData.invalidate([{ type: "media_images" }]);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector('[data-image="one"]')).not.toBeNull());
  expect(el.shadowRoot!.querySelector('[data-test="empty-library"]')).toBeNull();
  expect(el.shadowRoot!.querySelector("header wt-file-input[multiple]")).not.toBeNull();
  expect(el.shadowRoot!.querySelectorAll("wt-file-input[multiple]")).toHaveLength(1);
});
it("keeps the filters for a searched and filtered miss, and clears both together", async () => {
  const api = await mount();
  api.listImages.mockResolvedValue({ images: [image("bread", "Bread")], total: 1, unusedTotal: 1 });
  api.liveData.invalidate([{ type: "media_images" }]);
  await expect.poll(() => el.shadowRoot!.querySelector("[data-image=bread]")).toBeTruthy();
  const show = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "wt-combobox[name=image-show]",
  )!;
  await chooseOption(show, "unused");
  const miss = deferred<{ images: LibraryImage[]; total: number; unusedTotal: number }>();
  api.listImages.mockReturnValueOnce(miss.promise);
  el.shadowRoot!.querySelector('[name="image-search"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "octopus" }, bubbles: true, composed: true }),
  );
  await expect
    .poll(() => api.listImages.mock.lastCall?.[0])
    .toMatchObject({ search: "octopus", show: "unused" });
  expect(text()).not.toContain('No unused photos match "octopus".');
  miss.resolve({ images: [], total: 0, unusedTotal: 0 });
  await expect.poll(text).toContain('No unused photos match "octopus".');
  expect(el.shadowRoot!.querySelector('[data-test="empty-library"]')).toBeNull();
  const clear = el.shadowRoot!.querySelector<HTMLElement>("[data-test=clear-image-filters]")!;
  expect(clear.textContent?.trim()).toBe("Clear search and filter");
  clear.click();
  await expect
    .poll(() => api.listImages.mock.lastCall?.[0])
    .toMatchObject({ search: "", offset: 0 });
  expect(show.value).toBe("all");
  await expect.poll(() => el.shadowRoot!.querySelector("[data-image=bread]")).toBeTruthy();
});

it("draws no empty-library prompt until a successful All photos response", async () => {
  const api = await mount();
  const empty = () => el.shadowRoot!.querySelector('[data-test="empty-library"]');
  await expect.poll(empty).not.toBeNull();
  const request = deferred<{ images: LibraryImage[]; total: number; unusedTotal: number }>();
  api.listImages.mockReturnValueOnce(request.promise);
  api.liveData.invalidate([{ type: "media_images" }]);
  await expect.poll(() => api.listImages).toHaveBeenCalledTimes(2);
  request.reject(new Error("offline"));
  await expect.poll(text).toContain("The image library could not be loaded.");
  expect(empty()).toBeNull();
});

it("keeps the empty library layout while reloading in a new language", async () => {
  const api = await mount();
  const empty = () => el.shadowRoot!.querySelector('[data-test="empty-library"]');
  await expect.poll(empty).not.toBeNull();
  const request = deferred<{ images: LibraryImage[]; total: number; unusedTotal: number }>();
  api.listImages.mockReturnValueOnce(request.promise);
  setLocale("es-ES");
  await expect.poll(() => api.listImages.mock.lastCall?.[0].language).toBe("es-ES");
  await el.updateComplete;
  expect(empty()).not.toBeNull();
  request.resolve({ images: [image("bread", "Pan")], total: 1, unusedTotal: 1 });
  await expect.poll(() => el.shadowRoot!.querySelector('[data-image="bread"]')).not.toBeNull();
  expect(empty()).toBeNull();
});

it("paints Stop and Dismiss with the primary text colour", async () => {
  const api = await mount();
  el.style.setProperty("--wt-color-primary-text", "rgb(7, 81, 104)");
  const upload = deferred<{ image: LibraryImage; created: boolean }>();
  api.uploadImage.mockReturnValueOnce(upload.promise);
  drag("drop", [file("photo.png")]);
  const buttonColour = (action: string) => {
    const button = el.shadowRoot!.querySelector(action)?.shadowRoot?.querySelector("button");
    return button && getComputedStyle(button).color;
  };
  await expect.poll(() => buttonColour("[data-test=stop-upload]")).toBe("rgb(7, 81, 104)");
  upload.resolve({ image: image("photo", "Photo"), created: true });
  await expect.poll(() => buttonColour("[data-test=dismiss-upload]")).toBe("rgb(7, 81, 104)");
});

it("appends files to the running batch and Stop lets only the current upload finish", async () => {
  const api = await mount();
  const first = deferred<{ image: LibraryImage; created: boolean }>();
  const second = deferred<{ image: LibraryImage; created: boolean }>();
  api.uploadImage.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const files = [file("first.png"), file("second.png"), file("third.png")];
  drag("drop", [files[0]!]);
  drag("drop", files.slice(1));
  expect(api.uploadImage).toHaveBeenCalledTimes(1);
  first.resolve({ image: image("first", "First"), created: true });
  await vi.waitFor(() => expect(api.uploadImage).toHaveBeenCalledTimes(2));
  expect(api.uploadImage).toHaveBeenLastCalledWith(files[1], { names: { es: "Second" } });
  expect(el.shadowRoot!.querySelector("[data-test=upload-status]")!.textContent?.trim()).toBe("");
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=stop-upload]")!.click();
  second.resolve({ image: image("second", "Second"), created: true });
  await vi.waitFor(() => expect(text()).toContain("1 not sent"));
  expect(api.uploadImage).toHaveBeenCalledTimes(2);
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=dismiss-upload]")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=upload-results]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-image=second] [data-new]")).not.toBeNull();
});

it.each([
  [{ code: "connection.failed" }, "the connection dropped"],
  [{ code: "connection.timed_out" }, "the connection dropped"],
  [{ code: "server.internal", status: 502 }, "Not uploaded:"],
])("retries the same file after %j and clears the row after success", async (refusal, reason) => {
  const api = await mount();
  api.uploadImage.mockRejectedValueOnce(refusal);
  api.uploadImage.mockResolvedValueOnce({ image: image("saved", "Bread"), created: true });
  const bread = file("bread.png");
  drag("drop", [bread]);
  await vi.waitFor(() => expect(text()).toContain(reason));
  const results = el.shadowRoot!.querySelector("[data-test=upload-results]")!;
  results.querySelector<HTMLElement>("li wt-button")!.click();
  await vi.waitFor(() => expect(text()).toContain("1 of 1 photo uploaded."));
  expect(api.uploadImage).toHaveBeenLastCalledWith(bread, { names: { es: "Bread" } });
  expect(results.querySelector("li")).toBeNull();
});

it("puts a retry behind the photo already uploading", async () => {
  const api = await mount();
  const pending = deferred<{ image: LibraryImage; created: boolean }>();
  const files = [file("bread.png"), file("toast.png")];
  api.uploadImage
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ image: image("bread", "Bread"), created: true });
  drag("drop", files);
  await vi.waitFor(() => expect(api.uploadImage).toHaveBeenCalledTimes(2));
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=upload-results] li wt-button")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-upload-error]")).toBeNull();
  expect(api.uploadImage).toHaveBeenCalledTimes(2);

  pending.resolve({ image: image("toast", "Toast"), created: true });
  await vi.waitFor(() => expect(text()).toContain("2 of 2 photos uploaded."));
  expect(api.uploadImage.mock.calls.map(([selected]) => selected)).toEqual([...files, files[0]]);
});

it("keeps the two warnings and actions in upload order", async () => {
  const api = await mount();
  const small = { ...image("small", "Small"), width: 120, height: 90 };
  const wide = { ...image("wide", "Wide"), width: 2000, height: 900 };
  api.uploadImage.mockResolvedValueOnce({ image: small, created: true });
  api.uploadImage.mockResolvedValueOnce({ image: wide, created: true });
  drag("drop", [file("small.png"), file("wide.png")]);
  await vi.waitFor(() => expect(text()).toContain("2 to check"));
  const rows = el.shadowRoot!.querySelectorAll("[data-test=upload-results] li");
  expect(rows[0]!.textContent).toContain("Low resolution (120 × 90 px)");
  expect(rows[0]!.querySelector("wt-button")!.textContent).toContain("Replace photo");
  expect(rows[1]!.textContent).toContain("Very wide photo.");
  expect(rows[1]!.querySelector("wt-button")!.textContent).toContain("Adjust framing");
});

it("offers to frame a very tall portrait", async () => {
  const api = await mount();
  const uploaded = { ...image("uploaded", "Dish"), width: 900, height: 2000 };
  api.uploadImage.mockResolvedValueOnce({ image: uploaded, created: true });
  drag("drop", [file("dish.png")]);
  await vi.waitFor(() => expect(text()).toContain("1 to check"));
  const row = el.shadowRoot!.querySelector("[data-test=upload-results] li")!;
  expect(row.textContent).toContain("Very tall photo.");
  expect(row.querySelector("wt-button")!.textContent).toContain("Adjust framing");
});

it.each([
  { created: false, width: 1200, action: "Edit photo", framing: false },
  { created: true, width: 120, action: "Replace photo", framing: false },
  { created: true, width: 2400, action: "Adjust framing", framing: true },
])("opens the right photo from the upload result's $action action", async (result) => {
  const api = await mount(false, [image("other", "Other photo")]);
  const address = location.href;
  const state: unknown = history.state;
  history.replaceState(null, "", "/images");
  onTestFinished(() => history.replaceState(state, "", address));
  const uploaded = { ...image("bread", "Bread"), width: result.width };
  Object.assign(api, { getImage: vi.fn().mockResolvedValue({ image: uploaded, uses: [] }) });
  api.uploadImage.mockResolvedValue({ image: uploaded, created: result.created });
  drag("drop", [file("bread.png")]);
  const action = await vi.waitFor(() => {
    const button = el.shadowRoot!.querySelector<HTMLElement>(
      "[data-test=upload-results] li wt-button",
    );
    expect(button?.getAttribute("aria-label")).toBe(`${result.action} Bread`);
    return button!;
  });
  expect(action.shadowRoot?.querySelector("a")?.getAttribute("href")).toBe(
    `/images/photo/bread/view/${result.framing ? "framing" : "edit"}`,
  );
  expect(action.dispatchEvent(new MouseEvent("click", { ctrlKey: true, cancelable: true }))).toBe(
    true,
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".photo-editor")).toBeNull();
  expect(location.pathname).toBe("/images");
  await userEvent.click(action);
  await el.updateComplete;
  const editor = el.shadowRoot!.querySelector(".photo-editor");
  expect(editor?.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-es]")?.value).toBe(
    "Bread",
  );
  expect(Boolean(editor?.querySelector("media-photo-framing-dialog"))).toBe(result.framing);
  const name = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      ".photo-editor [name=name-es]",
    )!;
  name().dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Rye" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  el.remove();
  document.body.append(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".photo-editor")).not.toBeNull();
  expect(name().value).toBe("Rye");
});

it.each([
  [{ code: "image.translation_required", status: 400 }, "Enter a name in the main language."],
  [{ code: "server.internal", status: 413 }, "Not uploaded:"],
  [{ code: "media.unsupported_type", status: 415 }, "Use a JPEG, PNG or WebP photo."],
  [{ code: "image.too_many_pixels", status: 413 }, "The photo has too many pixels"],
  [new Error("Unknown upload error"), "Not uploaded:"],
])("offers no retry for %j", async (refusal, reason) => {
  const api = await mount();
  api.uploadImage.mockRejectedValueOnce(refusal);
  drag("drop", [file("bread.png")]);
  await vi.waitFor(() => expect(text()).toContain(reason));
  const result = el.shadowRoot!.querySelector("[data-test=upload-results] li")!;
  expect(result.querySelector("wt-button")).toBeNull();
});
