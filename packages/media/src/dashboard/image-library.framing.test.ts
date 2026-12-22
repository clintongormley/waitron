import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens, NavigationGuard, setContentLanguages } from "@waitron/ui";
import { codeMessage, currentLocale, setLocale, LiveData } from "@waitron/dashboard-kit";
import type { ImageApi, LibraryImage } from "./client.js";
import type { ImageLibrary } from "./image-library.js";
import "./image-library.js";
import { MEDIA_STRINGS, t } from "./strings.js";

const image: LibraryImage = {
  id: "photo",
  filename: "photo.png",
  sourceFilename: "photo.png",
  originalFilename: "spicy-potatoes.jpg",
  width: 1200,
  height: 900,
  names: { en: "Spicy potatoes", es: "Patatas" },
  framing: { x: 2500, y: 7500, zoom: 200 },
  revision: 3,
  usageCount: 2,
  createdAt: "2026-10-08T10:00:00Z",
  updatedAt: "2026-10-08T10:00:00Z",
};
let el: ImageLibrary;
let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
});
afterEach(() => {
  el?.remove();
  setLocale(locale);
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  vi.restoreAllMocks();
});
async function mount(value = image, edit = true) {
  const api = {
    liveData: new LiveData(),
    listImages: vi.fn().mockResolvedValue({ images: [value], total: 1 }),
    getImage: vi.fn().mockResolvedValue({ image: value, uses: [] }),
    updateImage: vi.fn().mockResolvedValue({ image: { ...value, revision: 4 } }),
    uploadImage: vi.fn(),
  };
  el = document.createElement("dashboard-image-library");
  el.api = api as unknown as ImageApi;
  applyTokens(el);
  document.body.append(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=edit-photo]")).not.toBeNull(),
  );
  if (!edit) return api;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-photo]")!.click();
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return api;
}
function save() {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
}
async function adjust() {
  const button = el.shadowRoot!.querySelector<HTMLElement>("[data-test=adjust-framing]");
  expect(button).not.toBeNull();
  await userEvent.click(page.elementLocator(button!));
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("media-photo-framing-dialog")!;
  await dialog.updateComplete;
  await dialog.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return dialog;
}
async function done(dialog: HTMLElement) {
  await userEvent.click(page.elementLocator(dialog.shadowRoot!.querySelector("[data-test=done]")!));
  await expect.poll(() => el.shadowRoot!.querySelector("media-photo-framing-dialog")).toBeNull();
}
async function replace() {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 400;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "red";
  ctx.fillRect(0, 0, 400, 400);
  ctx.fillStyle = "blue";
  ctx.fillRect(400, 0, 400, 400);
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((v) => resolve(v!), "image/png"));
  const file = new File([blob], "new-plate.png", { type: "image/png" });
  const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
    "wt-file-input[name=image-file]",
  );
  expect(field).not.toBeNull();
  await field!.updateComplete;
  const input = field!.shadowRoot!.querySelector<HTMLInputElement>("input[type=file]")!;
  const data = new DataTransfer();
  data.items.add(file);
  input.files = data.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await el.updateComplete;
  return file;
}

it("Edit photo gives the original size and file name, and hides the stored file code", async () => {
  const api = await mount();
  expect(el.shadowRoot!.textContent).toContain("1200 × 900 px · from spicy-potatoes.jpg");
  const chooser = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
    "wt-file-input[name=image-file]",
  )!;
  await chooser.updateComplete;
  expect(chooser.querySelector("[slot=trigger]")?.textContent?.trim()).toBe("Replace photo");
  expect(chooser.shadowRoot!.querySelector("input")?.hidden).toBe(true);
  expect(save().disabled).toBe(true);
  expect(api.updateImage).not.toHaveBeenCalled();
  el.remove();
  await mount({ ...image, originalFilename: null });
  expect(el.shadowRoot!.textContent).toContain("1200 × 900 px");
  expect(el.shadowRoot!.textContent).not.toContain("photo.png");
});

it("a passive library snapshot does not replace an open file, names, framing or expected revision", async () => {
  const api = await mount();
  const selected = await replace();
  el.shadowRoot!.querySelector("[name=name-en]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "My draft" } }),
  );
  await el.updateComplete;
  api.listImages.mockResolvedValue({
    images: [{ ...image, names: { en: "Other tab" }, revision: 9 }],
    total: 1,
  });
  api.liveData.invalidate([{ type: "media_images" }]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("article h2")!.textContent).toContain("Other tab"),
  );
  expect(el.shadowRoot!.querySelector("[data-test=photo-filename]")!.textContent).toBe(
    selected.name,
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-en]")!.value,
  ).toBe("My draft");
  save().click();
  await vi.waitFor(() => expect(api.updateImage).toHaveBeenCalledTimes(1));
  expect(api.updateImage).toHaveBeenCalledWith(
    "photo",
    {
      names: { en: "My draft", es: "Patatas" },
      framing: { x: 5000, y: 5000, zoom: 100 },
      expectedRevision: 3,
    },
    selected,
  );
});

it("an unreadable replacement remains retryable, and choosing another never renames the photo", async () => {
  const api = await mount();
  const first = await replace();
  api.updateImage.mockRejectedValueOnce({ code: "image.invalid_file" });
  save().click();
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector("wt-file-input[name=image-file]")!.getAttribute("error"),
    ).not.toBe(""),
  );
  expect(save().disabled).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-test=photo-filename]")!.textContent).toBe(first.name);
  const next = await replace();
  expect(
    el.shadowRoot!.querySelector("wt-file-input[name=image-file]")!.getAttribute("error"),
  ).toBe("");
  save().click();
  await vi.waitFor(() => expect(api.updateImage).toHaveBeenCalledTimes(2));
  expect(api.updateImage.mock.calls[1]).toEqual([
    "photo",
    {
      names: { en: "Spicy potatoes", es: "Patatas" },
      framing: { x: 5000, y: 5000, zoom: 100 },
      expectedRevision: 3,
    },
    next,
  ]);
});

it("unchanged Done stays quiet, Escape discards subdraft, and Reset only stages the outer draft", async () => {
  const api = await mount();
  let dialog = await adjust();
  await done(dialog);
  expect(save().disabled).toBe(true);
  dialog = await adjust();
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=reset]")!.click();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => el.shadowRoot!.querySelector("media-photo-framing-dialog")).toBeNull();
  expect(save().disabled).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(
    el.shadowRoot!.querySelector("[data-test=adjust-framing]"),
  );
  dialog = await adjust();
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=reset]")!.click();
  await done(dialog);
  expect(save().disabled).toBe(false);
  expect(save().variant).toBe("primary");
  expect(api.updateImage).not.toHaveBeenCalled();
  save().click();
  await vi.waitFor(() =>
    expect(api.updateImage).toHaveBeenCalledWith("photo", {
      names: { en: "Spicy potatoes", es: "Patatas" },
      framing: { x: 5000, y: 5000, zoom: 100 },
      expectedRevision: 3,
    }),
  );
});

it("replacement resets framing, retains every name and submits the accepted frame with one file PATCH", async () => {
  const api = await mount();
  const file = await replace();
  expect(el.shadowRoot!.querySelector("[data-test=photo-filename]")?.textContent).toContain(
    file.name,
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-en]")!.value,
  ).toBe("Spicy potatoes");
  const dialog = await adjust();
  expect(dialog.framing).toEqual({ x: 5000, y: 5000, zoom: 100 });
  await vi.waitFor(() =>
    expect(
      dialog
        .shadowRoot!.querySelector("[data-test=frame-image]")!
        .shadowRoot!.querySelector("canvas")!
        .getAttribute("data-loaded"),
    ).toBe("true"),
  );
  const frame = dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=frame]")!;
  frame.focus();
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  await done(dialog);
  expect(api.updateImage).not.toHaveBeenCalled();
  save().click();
  await vi.waitFor(() => expect(api.updateImage).toHaveBeenCalledTimes(1));
  expect(api.updateImage).toHaveBeenCalledWith(
    "photo",
    {
      names: { en: "Spicy potatoes", es: "Patatas" },
      framing: { x: 6000, y: 5000, zoom: 100 },
      expectedRevision: 3,
    },
    file,
  );
});

it("replacing a photo preserves a deliberately cleared name instead of suggesting a filename", async () => {
  await mount();
  el.shadowRoot!.querySelector("[name=name-en]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "" } }),
  );
  await el.updateComplete;
  await replace();
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-en]")!.value,
  ).toBe("");
});

it("nested Enter cannot submit the outer editor while framing is open", async () => {
  const api = await mount();
  await replace();
  const dialog = await adjust();
  expect(save().disabled).toBe(true);
  const slider = dialog.shadowRoot!.querySelector("wt-slider")!;
  await slider.updateComplete;
  slider.shadowRoot!.querySelector<HTMLInputElement>("input")!.focus();
  await userEvent.keyboard("{Enter}");
  expect(api.updateImage).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("media-photo-framing-dialog")).toBe(dialog);
  await done(dialog);
  expect(save().disabled).toBe(false);
});

it("conflict keeps the exact draft until explicit reload, which reads the new revision", async () => {
  const api = await mount();
  const file = await replace();
  api.updateImage.mockRejectedValueOnce({ code: "image.changed" });
  save().click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=reload-photo]")).not.toBeNull(),
  );
  expect(el.shadowRoot!.querySelector("[data-test=photo-filename]")?.textContent).toContain(
    file.name,
  );
  expect(save().disabled).toBe(false);
  api.getImage.mockResolvedValue({
    image: { ...image, names: { en: "Newer" }, revision: 7 },
    uses: [],
  });
  await userEvent.click(
    page.elementLocator(el.shadowRoot!.querySelector("[data-test=reload-photo]")!),
  );
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-en]")!.value,
    ).toBe("Newer"),
  );
  expect(save().disabled).toBe(true);
  expect(api.updateImage).toHaveBeenCalledTimes(1);
});

async function conflictedDraft() {
  const api = await mount();
  const file = await replace();
  api.updateImage.mockRejectedValueOnce({ code: "image.changed" });
  save().click();
  await vi.waitFor(() => expect(reloadButton()).not.toBeNull());
  return { api, file };
}
function reloadButton() {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=reload-photo]",
  );
}
function reloadError() {
  return el
    .shadowRoot!.querySelector("wt-modal [data-first-read-failed] [role=alert]")
    ?.textContent?.trim();
}
function formError() {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
    "wt-modal wt-form-actions",
  )!.error;
}
const conflict = "The image could not be saved. This photo has changed.";
const reloadBusy = "The photo could not be reloaded. The photo service is busy.";
const photoDeleted = "This photo is no longer available.";
function nameField() {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-en]")!;
}
function filename() {
  return el.shadowRoot!.querySelector("[data-test=photo-filename]")?.textContent;
}
async function pressReload() {
  await userEvent.click(page.elementLocator(reloadButton()!));
}
async function reloadFails(api: Awaited<ReturnType<typeof mount>>) {
  api.getImage.mockRejectedValueOnce({ code: "image.busy" });
  await pressReload();
  await vi.waitFor(() => expect(reloadError()).toBe(reloadBusy));
  expect(formError()).toBe(conflict);
}
async function cancel() {
  el.shadowRoot!.querySelector<HTMLElement>("wt-modal wt-button[slot=cancel]")!.click();
  await expect.poll(() => el.shadowRoot!.querySelector("wt-modal")).toBeNull();
}

it("a reload that fails keeps the conflict and the draft, says why, and can be tried again", async () => {
  const { api, file } = await conflictedDraft();
  await reloadFails(api);
  expect(reloadButton()).not.toBeNull();
  expect(reloadButton()!.disabled).toBe(false);
  expect(
    el.shadowRoot!.querySelector("[data-first-read-failed]")!.getBoundingClientRect().top -
      reloadButton()!.getBoundingClientRect().bottom,
  ).toBeCloseTo(12, 0);
  expect(filename()).toContain(file.name);
  expect(nameField().value).toBe("Spicy potatoes");
  expect(save().disabled).toBe(false);
  api.getImage.mockResolvedValueOnce({
    image: { ...image, names: { en: "Newer" }, revision: 7 },
    uses: [],
  });
  await userEvent.click(
    page.elementLocator(el.shadowRoot!.querySelector("wt-modal [data-first-read-retry]")!),
  );
  await vi.waitFor(() => expect(nameField().value).toBe("Newer"));
  expect(filename()).not.toContain(file.name);
  expect(reloadError()).toBeUndefined();
  expect(formError()).toBe("");
  expect(reloadButton()).toBeNull();
});

it("a failed reload is worded in Spanish too", async () => {
  const { api } = await conflictedDraft();
  setLocale("es");
  api.getImage.mockRejectedValueOnce({ code: "image.busy" });
  await pressReload();
  await vi.waitFor(() =>
    expect(reloadError()).toBe(
      [MEDIA_STRINGS.es["image.reload_error"], codeMessage("image.busy", "es")].join(" "),
    ),
  );
  expect(formError()).toBe(
    [MEDIA_STRINGS.es["image.save_error"], codeMessage("image.changed", "es")].join(" "),
  );
  expect(reloadError()).not.toContain(MEDIA_STRINGS.en["image.reload_error"]);
});

it("a retry keeps the failed panel in place until the answer", async () => {
  const { api } = await conflictedDraft();
  await reloadFails(api);
  let fail!: (reason: unknown) => void;
  api.getImage.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = reject;
    }),
  );
  await pressReload();
  await vi.waitFor(() => expect(reloadButton()!.disabled).toBe(true));
  expect(formError()).toBe(conflict);
  expect(reloadError()).toBe(reloadBusy);
  fail({ code: "image.busy" });
  await vi.waitFor(() => expect(reloadButton()!.disabled).toBe(false));
  expect(reloadError()).toBe(reloadBusy);
  expect(formError()).toBe(conflict);
  expect(reloadButton()!.disabled).toBe(false);
});

it("pressing Save takes a reload's failure away", async () => {
  const { api } = await conflictedDraft();
  await reloadFails(api);
  api.updateImage.mockRejectedValueOnce({ code: "image.changed" });
  save().click();
  await vi.waitFor(() => expect(api.updateImage).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(formError()).toBe(conflict));
  expect(reloadError()).toBeUndefined();
  expect(reloadButton()).not.toBeNull();
});

it("a deleted photo replaces the conflict, prevents Save and retry, and keeps Cancel", async () => {
  const { api, file } = await conflictedDraft();
  api.getImage.mockRejectedValueOnce({ code: "image.not_found" });
  await pressReload();
  await vi.waitFor(() => expect(formError()).toBe(photoDeleted));
  expect(reloadError()).toBeUndefined();
  expect(reloadButton()).toBeNull();
  expect(save().disabled).toBe(true);
  expect(filename()).toContain(file.name);
  expect(nameField().value).toBe("Spicy potatoes");
  await cancel();
});

it("the unavailable photo message omits instructions in each language", () => {
  for (const locale of Object.keys(MEDIA_STRINGS)) {
    setLocale(locale);
    expect(t("image.unavailable")).not.toContain(t("image.cancel"));
  }
});

it("Save refused with image.not_found does not claim the photo was deleted", async () => {
  const api = await mount();
  await replace();
  api.updateImage.mockRejectedValueOnce({ code: "image.not_found" });
  save().click();
  await vi.waitFor(() =>
    expect(formError()).toBe(
      "The image could not be saved. Request unsuccessful, please try again.",
    ),
  );
});

it("closing the editor takes a reload's failure away", async () => {
  const { api } = await conflictedDraft();
  await reloadFails(api);
  await cancel();
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-photo]")!.click();
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  expect(reloadError()).toBeUndefined();
  expect(formError()).toBe("");
  expect(reloadButton()).toBeNull();
});

it("a reload that fails after the editor moved on leaves the editor's message alone", async () => {
  const { api } = await conflictedDraft();
  const conflictMessage = formError();
  let fail!: (reason: unknown) => void;
  api.getImage.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = reject;
    }),
  );
  await userEvent.click(page.elementLocator(reloadButton()!));
  await vi.waitFor(() => expect(reloadButton()!.disabled).toBe(true));
  el.remove();
  document.body.append(el);
  await el.updateComplete;
  fail({ code: "image.busy" });
  await vi.waitFor(() => expect(reloadButton()?.disabled).not.toBe(true));
  await el.updateComplete;
  expect(formError()).toBe(conflictMessage);
  expect(reloadButton()).not.toBeNull();
});

it("a reload that answers after the editor moved on does not replace the draft", async () => {
  const { api, file } = await conflictedDraft();
  let answer!: (value: unknown) => void;
  api.getImage.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  await userEvent.click(page.elementLocator(reloadButton()!));
  await vi.waitFor(() => expect(reloadButton()!.disabled).toBe(true));
  el.remove();
  document.body.append(el);
  await el.updateComplete;
  answer({ image: { ...image, names: { en: "Newer" }, revision: 7 }, uses: [] });
  await vi.waitFor(() => expect(reloadButton()?.disabled).not.toBe(true));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=photo-filename]")?.textContent).toContain(
    file.name,
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-en]")!.value,
  ).toBe("Spicy potatoes");
});

it("replacement URLs are revoked on replacement and disconnect, and reconnect makes a fresh URL", async () => {
  const create = vi.spyOn(URL, "createObjectURL");
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const api = await mount();
  await replace();
  const first = await adjust();
  expect(first.source).toMatch(/^blob:/);
  const old = first.source;
  await done(first);
  await replace();
  expect(revoke).toHaveBeenCalledWith(old);
  const second = await adjust();
  const recent = second.source;
  expect(recent).not.toBe(old);
  await done(second);
  el.remove();
  expect(revoke).toHaveBeenCalledWith(recent);
  document.body.append(el);
  await el.updateComplete;
  const third = await adjust();
  expect(third.source).toMatch(/^blob:/);
  expect(third.source).not.toBe(recent);
  expect(create).toHaveBeenCalled();
  expect(api.updateImage).not.toHaveBeenCalled();
});

function startAt(path: string) {
  const address = location.href;
  const state: unknown = history.state;
  history.replaceState(null, "", path);
  onTestFinished(() => history.replaceState(state, "", address));
}
function guardNavigation(isDirty: boolean) {
  const request = vi.fn().mockResolvedValue("stayed");
  const guard = new NavigationGuard(window, { isDirty: () => isDirty, request });
  onTestFinished(() => guard.dispose());
  return request;
}
const framingAddress = "/images/photo/photo/view/framing";
const editor = () => el.shadowRoot!.querySelector(".photo-editor");
const framingDialog = () => el.shadowRoot!.querySelector("media-photo-framing-dialog");
async function openedFraming() {
  await expect.poll(framingDialog).not.toBeNull();
  const dialog = framingDialog()!;
  await dialog.updateComplete;
  await dialog.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return dialog;
}
function openFromMenu() {
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=frame-photo]")!.click();
  return openedFraming();
}

it("a fresh framing address opens Edit photo with Adjust framing over it", async () => {
  startAt(framingAddress);
  const api = await mount(image, false);
  const dialog = await openedFraming();
  expect(api.getImage).toHaveBeenCalledExactlyOnceWith("photo");
  expect(editor()!.contains(dialog)).toBe(true);
  expect(dialog.framing).toEqual(image.framing);
  expect(location.pathname).toBe(framingAddress);
});

it("a click adds one history step at the framing address, and Back closes both windows", async () => {
  startAt("/images");
  await mount(image, false);
  const push = vi.spyOn(history, "pushState");
  await openFromMenu();
  expect(location.pathname).toBe(framingAddress);
  expect(push).toHaveBeenCalledOnce();
  history.back();
  await expect.poll(editor).toBeNull();
  expect(framingDialog()).toBeNull();
  expect(location.pathname).toBe("/images");
});

it.each([
  ["slot=cancel", false],
  ["data-test=done", false],
  ["data-test=done", true],
])(
  "Cancel and Done move the address to Edit photo, and closing Edit photo returns to the list (%s, guarded %s)",
  async (button, guarded) => {
    startAt("/images");
    if (guarded) guardNavigation(false);
    await mount(image, false);
    const dialog = await openFromMenu();
    expect(location.pathname).toBe(framingAddress);
    const push = vi.spyOn(history, "pushState");
    const back = vi.spyOn(history, "back");
    dialog.shadowRoot!.querySelector<HTMLElement>(`[${button}]`)!.click();
    await expect.poll(framingDialog).toBeNull();
    expect(location.pathname).toBe("/images/photo/photo/view/edit");
    expect(editor()).not.toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>(".photo-editor wt-button[slot=cancel]")!.click();
    await expect.poll(() => location.pathname).toBe("/images");
    expect(editor()).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(back).toHaveBeenCalledOnce();
  },
);

it("framing opened inside Edit photo leaves the address alone", async () => {
  startAt("/images/photo/photo/view/edit");
  await mount(image, false);
  await expect.poll(editor).not.toBeNull();
  const replaceState = vi.spyOn(history, "replaceState");
  const dialog = await adjust();
  expect(location.pathname).toBe("/images/photo/photo/view/edit");
  await done(dialog);
  expect(location.pathname).toBe("/images/photo/photo/view/edit");
  expect(replaceState).not.toHaveBeenCalled();
});

it("Done with a changed framing, opened from its address, asks nothing and keeps the change", async () => {
  startAt(framingAddress);
  const asked = guardNavigation(true);
  await mount(image, false);
  const dialog = await openedFraming();
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=reset]")!.click();
  await done(dialog);
  expect(location.pathname).toBe("/images/photo/photo/view/edit");
  expect(asked).not.toHaveBeenCalled();
  expect(save().disabled).toBe(false);
  expect((await adjust()).framing).toEqual({ x: 5000, y: 5000, zoom: 100 });
});

it("Cancel at a framing address with a trailing slash moves to Edit photo and keeps the query and hash", async () => {
  startAt(`${framingAddress}/?image-search=bread#mark`);
  const asked = guardNavigation(true);
  await mount(image, false);
  const dialog = await openedFraming();
  dialog.shadowRoot!.querySelector<HTMLElement>("[slot=cancel]")!.click();
  await expect.poll(framingDialog).toBeNull();
  expect(location.pathname).toBe("/images/photo/photo/view/edit");
  expect(new URLSearchParams(location.search).get("image-search")).toBe("bread");
  expect(location.hash).toBe("#mark");
  expect(asked).not.toHaveBeenCalled();
});
