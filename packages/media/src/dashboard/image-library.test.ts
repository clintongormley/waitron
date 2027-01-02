import { html } from "lit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { mediaTestReference, useMediaPresentations } from "@waitron/ui/src/test-helpers.js";
import { invalidateMediaImages } from "@waitron/ui/src/live-media-image.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens, NavigationGuard, setContentLanguages } from "@waitron/ui";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import {
  codeMessage,
  currentLocale,
  setLocale,
  LiveData,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import "./image-library.js";
import type { ImageLibrary } from "./image-library.js";
import { ImageApi, type ImageUsage, type LibraryImage } from "./client.js";
import { MEDIA_STRINGS } from "./strings.js";

const image: LibraryImage = {
  id: "one",
  filename: mediaTestReference("one.jpg"),
  names: { es: "Pan", en: "Bread" },
  createdAt: "2026-09-12T12:00:00Z",
  updatedAt: "2026-09-12T12:00:00Z",
  framing: { x: 5000, y: 5000, zoom: 100 },
  revision: 1,
  sourceFilename: mediaTestReference("one.jpg"),
  originalFilename: null,
  width: 1200,
  height: 900,
  usageCount: 0,
};
let el: ImageLibrary;
function api() {
  return {
    listImages: vi.fn().mockResolvedValue({ images: [image], total: 1 }),
    uploadImage: vi.fn().mockResolvedValue({ image, created: true }),
    updateImage: vi.fn().mockResolvedValue({ image }),
    deleteImage: vi.fn().mockResolvedValue({ deleted: true, uses: [] }),
    getImage: vi.fn().mockResolvedValue({ image, uses: [] }),
  };
}
let stage: (language: string, value: string) => void;
async function mount(client = api(), picker = false) {
  el = document.createElement("dashboard-image-library");
  el.api = client as unknown as ImageApi;
  el.picker = picker;
  el.nameTranslations = () => ({
    review: () => ({}),
    render(languages, _name, names, _busy, change, error) {
      stage = (language, value) => change({ ...names, [language]: value });
      return html`${languages.slice(1).map((code) => html`<span data-language=${code}>${names[code]}${error(code)}</span>`)}`;
    },
  });
  document.body.append(el);
  await el.updateComplete;
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-image=one]")).not.toBeNull());
  return client;
}
function click(selector: string) {
  (el.shadowRoot!.querySelector(selector) as HTMLElement).click();
}
const deleteDialog = () => el.shadowRoot!.querySelector("wt-delete-dialog");
const deleteRoot = () => deleteDialog()?.shadowRoot;
const deleteConfirm = () =>
  deleteRoot()?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=delete-confirm]") ??
  null;
const deleteCancel = () => deleteRoot()!.querySelector<HTMLElement>("[data-test=delete-cancel]")!;
const deleteModal = () => deleteRoot()!.querySelector("wt-modal")!;
const deleteName = () => deleteRoot()!.querySelector("[data-target]")?.textContent;
async function bottomOf(): Promise<string> {
  const actions = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
    "wt-modal wt-form-actions",
  )!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}
function field(name: string, value: string) {
  el.shadowRoot!.querySelector(`[name="${name}"]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}
beforeEach(() => {
  setLocale("en-GB");
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "fr"] });
});

it.each([
  ["ca-ES", "Cerca imatges", "Biblioteca d’imatges", "Puja fotos"],
  ["ca-ES-valencia", "Busca imatges", "Biblioteca d’imatges", "Puja fotos"],
  ["gl-ES", "Busca imaxes", "Biblioteca de imaxes", "Sobe fotos"],
  ["eu-ES", "Bilatu irudiak", "Irudi-liburutegia", "Igo argazkiak"],
])("shows the staged image library in %s", async (locale, search, title, upload) => {
  setLocale(locale);
  await mount();
  expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe(title);
  expect(el.shadowRoot!.querySelector("h1 + p")).toBeNull();
  expect(getComputedStyle(el.shadowRoot!.querySelector("h1")!).marginBlockEnd).toBe("0px");
  expect(el.shadowRoot!.querySelector('[data-test="upload"]')?.textContent?.trim()).toBe(upload);
  expect(el.shadowRoot!.querySelector('[name="image-search"]')?.getAttribute("placeholder")).toBe(
    search,
  );
  expect(el.shadowRoot!.querySelector("[data-image=one] h2")?.textContent).toBe("Pan");
});

it.each([
  ["en-GB", "en"],
  ["es-ES", "es"],
])("links upload and the Show filter to the image guide in %s", async (locale, guideLanguage) => {
  setLocale(locale);
  await mount();
  const upload = el.shadowRoot!.querySelector(".upload-actions wt-help-tooltip")!;
  const show = el.shadowRoot!.querySelector('[name="image-show"] wt-help-tooltip')!;
  expect(upload.getAttribute("guide-href")).toBe(
    `/help/${guideLanguage}/content-and-images#upload`,
  );
  expect(show.getAttribute("guide-href")).toBe(`/help/${guideLanguage}/content-and-images#find`);
});

it("gives each thumbnail the photo's name in the viewer's language as its alt text", async () => {
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
  await mount();
  expect(el.shadowRoot!.querySelector<HTMLImageElement>("[data-image=one] img")!.alt).toBe("Bread");
});

it("falls back to the default-language name for a thumbnail's alt text when the viewer's language is disabled for content", async () => {
  await mount();
  expect(el.shadowRoot!.querySelector("[data-image=one] h2")!.textContent).toBe("Pan");
  expect(el.shadowRoot!.querySelector<HTMLImageElement>("[data-image=one] img")!.alt).toBe("Pan");
});

it("offers no label filter, no labels field and no alt-text field", async () => {
  await mount();
  expect(el.shadowRoot!.querySelector("[name=image-label]")).toBeNull();
  expect(
    [...el.shadowRoot!.querySelectorAll(".filters wt-combobox, .filters select")].map((field) =>
      field.getAttribute("name"),
    ),
  ).toEqual(["image-show", "image-sort"]);
  click("[data-test=edit-one]");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-input[name=name-es]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[name=image-labels]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[name^=alt-]")).toBeNull();
});

for (const { locale, edit, remove, use } of [
  { locale: "en-GB", edit: "Edit", remove: "Delete…", use: "Use image" },
  {
    locale: "es-ES",
    edit: MEDIA_STRINGS.es["action.edit"],
    remove: MEDIA_STRINGS.es["image.delete_dialog"],
    use: MEDIA_STRINGS.es["image.select"],
  },
]) {
  it(`labels each card's actions briefly and names the image in each one's accessible name (${locale})`, async () => {
    setLocale(locale);
    const client = api();
    const toast = { ...image, id: "two", names: { es: "Tostada", en: "Toast" } };
    client.listImages.mockResolvedValue({ images: [image, toast], total: 2 });
    await mount(client, true);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("article")).toHaveLength(2));
    for (const [id, name] of [
      ["one", "Pan"],
      ["two", "Tostada"],
    ]) {
      const menu = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        `[data-image=${id}] wt-row-actions`,
      )!;
      await menu.updateComplete;
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      for (const [test, label] of [
        [`edit-${id}`, edit],
        [`delete-${id}`, remove],
        [`select-${id}`, use],
      ]) {
        const button = el.shadowRoot!.querySelector(`[data-test=${test}]`)!;
        expect(button.textContent!.trim()).toBe(label);
        expect(
          page
            .getByRole(test.startsWith("edit-") ? "link" : "button", {
              name: `${label}: ${name}`,
              exact: true,
            })
            .query(),
          `an action named "${label}: ${name}"`,
        ).not.toBeNull();
      }
      await userEvent.keyboard("{Escape}");
      expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
    }
  });
}

it("asks the server to sort names in the displayed content language", async () => {
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
  const zebra = { ...image, names: { es: "Cebra", en: "Zebra" } };
  const apple = { ...image, id: "two", names: { es: "Manzana", en: "Apple" } };
  const request = vi.fn().mockImplementation(async (path: string) => {
    const language = new URL(path, location.origin).searchParams.get("language") ?? "es";
    return { images: language.startsWith("en") ? [apple, zebra] : [zebra, apple], total: 2 };
  });
  el = document.createElement("dashboard-image-library");
  el.api = new ImageApi(request as DashboardRequest);
  document.body.append(el);
  await el.updateComplete;
  await chooseOption(el.shadowRoot!.querySelector("wt-combobox[name=image-sort]")!, "name-asc");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("article")).toHaveLength(2));
  expect(
    [...el.shadowRoot!.querySelectorAll("article h2")].map((heading) => heading.textContent),
  ).toEqual(["Apple", "Zebra"]);
  const query = new URL(request.mock.calls.at(-1)![0], location.origin);
  expect(query.searchParams.get("language")).toBe("en-GB");
});

it("shows use and resolution per photo and resets paging for the Show filter", async () => {
  const client = api();
  const small = { ...image, id: "small", names: { es: "Toast" }, width: 799, usageCount: 2 };
  client.listImages.mockImplementation(async ({ show }: { show?: string }) =>
    show === "low_resolution"
      ? { images: [small], total: 1, unusedTotal: 6 }
      : { images: [image, small], total: 59, unusedTotal: 6 },
  );
  await mount(client);
  expect(el.shadowRoot!.querySelector("[data-image=one]")!.textContent).toContain("Not used");
  expect(el.shadowRoot!.querySelector("[data-image=small]")!.textContent).toContain("Used in 2");
  expect(el.shadowRoot!.querySelector("[data-image=small]")!.textContent).toContain(
    "Low resolution",
  );
  expect(el.shadowRoot!.textContent).toMatch(/59 photos\s*·\s*6 not used/);
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav wt-button")].at(-1)!.click();
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 24 })),
  );
  await chooseOption(
    el.shadowRoot!.querySelector("wt-combobox[name=image-show]")!,
    "low_resolution",
  );
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(
      expect.objectContaining({ show: "low_resolution", offset: 0 }),
    ),
  );
  await expect.poll(() => el.shadowRoot!.querySelector("[data-image=one]")).toBeNull();
  expect(el.shadowRoot!.textContent).toContain("1 photo with low resolution");
  expect(el.shadowRoot!.querySelector("nav")).toBeNull();
});

it("reloads a mounted library's first page passively on an interface-language change", async () => {
  const background = api();
  const client = Object.assign(api(), { background });
  client.listImages.mockResolvedValue({ images: [image], total: 25 });
  await mount(client);
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav wt-button")].at(-1)!.click();
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 24 })),
  );
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  setLocale("es-ES");
  await vi.waitFor(() =>
    expect(background.listImages).toHaveBeenCalledWith(
      expect.objectContaining({ language: "es-ES", offset: 0 }),
    ),
  );
  expect(
    (el.shadowRoot!.querySelector("wt-input[name=name-es]") as HTMLElement & { value: string })
      .value,
  ).toBe("Edited bread");
});

it("refreshes image ordering passively after content-language settings change", async () => {
  const liveData = new LiveData();
  const background = api();
  const client = Object.assign(api(), { background, liveData });
  await mount(client);
  click("[data-test=edit-one]");
  await el.updateComplete;
  stage("fr", "Draft");
  background.listImages.mockResolvedValue({
    images: [{ ...image, id: "two", names: { es: "First" } }, image],
    total: 2,
  });
  liveData.invalidate([{ type: "settings.venue" }]);
  await vi.waitFor(() => expect(background.listImages).toHaveBeenCalledOnce());
  expect(
    [...el.shadowRoot!.querySelectorAll("article")].map((article) =>
      article.getAttribute("data-image"),
    ),
  ).toEqual(["two", "one"]);
  expect(el.shadowRoot!.querySelector("[data-language=fr]")!.textContent).toBe("Draft");
});

it("clears a failed background read when a later update refreshes the library", async () => {
  const liveData = new LiveData();
  const background = api();
  await mount(Object.assign(api(), { background, liveData }));
  const alert = () => el.shadowRoot!.querySelector("[role=alert]");
  background.listImages.mockRejectedValueOnce(new Error("offline"));
  liveData.invalidate([{ type: "media_images" }]);
  await vi.waitFor(() =>
    expect(alert()?.textContent).toContain("The image library could not be loaded."),
  );
  expect(el.shadowRoot!.querySelector("[data-image=one]")).not.toBeNull();

  const recovered = { ...image, id: "two", names: { en: "Toast", es: "Toast" } };
  background.listImages.mockResolvedValue({ images: [recovered], total: 1 });
  liveData.invalidate([{ type: "media_images" }]);
  await vi.waitFor(() => {
    expect(el.shadowRoot!.querySelector("[data-image=two] h2")?.textContent).toBe("Toast");
    expect(alert()).toBeNull();
  });
});

// `countUsages` (packages/media/src/images.ts) counts a live or queued version's photos, and an
// include folder's, from these.
it.each(["menu_releases", "menu_version_images", "section_members"])(
  "refreshes the library passively when %s changes",
  async (type) => {
    const liveData = new LiveData();
    const background = api();
    const client = Object.assign(api(), { background, liveData });
    await mount(client);
    liveData.invalidate([{ type }]);
    await vi.waitFor(() => expect(background.listImages).toHaveBeenCalledOnce());
  },
);

// The library's live read (listImages) names neither; only the delete dialog's one-off
// getImage does, and it is not refreshed live.
it.each(["menu_versions", "menus"])(
  "does not refresh the library when %s changes",
  async (type) => {
    const liveData = new LiveData();
    const background = api();
    const client = Object.assign(api(), { background, liveData });
    await mount(client);
    liveData.invalidate([{ type }]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(background.listImages).not.toHaveBeenCalled();
  },
);
afterEach(() => {
  el?.remove();
});

it("previews the stored image when editing", async () => {
  await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  const editing =
    el.shadowRoot!.querySelector<HTMLImageElement>("[data-test=preview]") ??
    el
      .shadowRoot!.querySelector("wt-file-input[name=image-file]")
      ?.shadowRoot!.querySelector<HTMLImageElement>("img");
  expect(editing).not.toBeNull();
  await vi.waitFor(() =>
    expect(editing!.src).toContain(
      `/media/renditions/v1/${mediaTestReference("one.jpg")}/square/7500-2500-200.webp`,
    ),
  );
});

it("opens Edit from the viewer and links to the photo's uses", async () => {
  const address = location.href;
  const state: unknown = history.state;
  history.replaceState(null, "", "/images");
  onTestFinished(() => history.replaceState(state, "", address));
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => {
    push.mockRestore();
  });
  const client = api();
  client.getImage.mockResolvedValue({
    image,
    uses: [{ kind: "product", id: "toast", name: "Toast", active: true }],
  });
  await mount(client);
  thumbnail().click();
  const viewer = await openedViewer();
  const edit = viewer.querySelector<HTMLElement>("[data-test=edit-preview]");
  expect(location.pathname).toBe("/images/photo/one");
  expect(edit?.shadowRoot?.querySelector("a")?.getAttribute("href")).toBe(
    "/images/photo/one/view/edit",
  );
  edit!.click();
  expect(location.pathname).toBe("/images/photo/one/view/edit");
  expect(push).toHaveBeenCalledTimes(1);
  await expect.poll(() => el.shadowRoot!.querySelector("[data-test=save]")).toBeTruthy();
  expect(el.shadowRoot!.querySelector("[data-test=image-preview]")).toBeNull();
  await expect
    .poll(() => el.shadowRoot!.querySelector("wt-modal a")?.getAttribute("href"))
    .toBe("/products/product/toast");
});

type SortField = HTMLElement & {
  label: string;
  value: string;
  search: string;
  options: { value: string; label: string }[];
};

const ES = MEDIA_STRINGS.es;
it.each([
  { locale: "en-GB", label: "Sort by", options: ["Newest", "Oldest", "A–Z", "Z–A", "Relevance"] },
  {
    locale: "es",
    label: ES["image.sort"],
    options: [
      ES["image.newest_first"],
      ES["image.oldest_first"],
      ES["image.name_ascending"],
      ES["image.name_descending"],
      ES["image.relevance"],
    ],
  },
])(
  "offers all five orders in one shared dropdown ($locale)",
  async ({ locale, label, options }) => {
    setLocale(locale);
    await mount();
    const sort = el.shadowRoot!.querySelector<SortField>("wt-combobox[name=image-sort]")!;
    expect(sort.label).toBe(label);
    expect(sort.search).toBe("auto");
    expect(sort.options).toEqual(
      ["date-desc", "date-asc", "name-asc", "name-desc", "relevance"].map((value, at) => ({
        value,
        label: options[at],
      })),
    );
    expect(sort.value).toBe("relevance");
    const heard = vi.fn();
    document.addEventListener("wt-change", heard);
    try {
      await chooseOption(sort, "date-asc");
      expect(sort.value).toBe("date-asc");
      expect(el.shadowRoot!.querySelector("[name=image-direction]")).toBeNull();
      expect(heard).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("wt-change", heard);
    }
  },
);

/** Opens a dropdown's list and clicks the row it already shows, as a person can, and returns
 * how many `wt-change` events the dropdown sent. */
async function clickChosenRow(box: HTMLElement): Promise<number> {
  const sent = vi.fn();
  box.addEventListener("wt-change", sent);
  // The field's label lies over the trigger's centre and hands its click on to the trigger.
  await userEvent.click(box.shadowRoot!.querySelector<HTMLElement>(".trigger")!, { force: true });
  const row = box.shadowRoot!.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
  expect(row).not.toBeNull();
  await userEvent.click(row!);
  box.removeEventListener("wt-change", sent);
  return sent.mock.calls.length;
}

it("asks the server nothing when the sort already shown is chosen again", async () => {
  const client = await mount();
  const sort = el.shadowRoot!.querySelector<SortField>("wt-combobox[name=image-sort]")!;
  await chooseOption(sort, "date-asc");
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: "date", direction: "asc" }),
    ),
  );
  const before = client.listImages.mock.calls.length;
  expect(await clickChosenRow(sort)).toBe(1);
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(client.listImages).toHaveBeenCalledTimes(before);
  expect(sort.value).toBe("date-asc");
});

it("shows loading shapes before an empty image picker has an answer", async () => {
  const client = api();
  const answer = deferred<{ images: LibraryImage[]; total: number }>();
  client.listImages.mockReturnValue(answer.promise);
  el = document.createElement("dashboard-image-library");
  el.api = client as unknown as ImageApi;
  el.picker = true;
  document.body.append(el);
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector(".read-list-shapes")).not.toBeNull();
  expect(root.textContent).not.toContain("No images found.");
  answer.resolve({ images: [], total: 0 });
  await expect
    .poll(() => root.querySelector("wt-card .empty-read-message")?.textContent)
    .toBe("No images found.");
  expect(root.querySelector(".read-list-shapes")).toBeNull();
});

it.each([
  ["search", 'No photos match "octopus $&".', "Clear search"],
  ["unused", "No photos are unused.", "Clear filter"],
  ["low_resolution", "No photos have low resolution.", "Clear filter"],
] as const)(
  "explains an empty %s result and clears the restriction",
  async (filter, message, action) => {
    const client = await mount();
    client.listImages.mockResolvedValueOnce({ images: [], total: 0, unusedTotal: 0 });
    const root = el.shadowRoot!;
    if (filter === "search") field("image-search", "octopus $&");
    else await chooseOption(root.querySelector("wt-combobox[name=image-show]")!, filter);
    await expect
      .poll(() => root.querySelector(".empty-results .empty-read-message")?.textContent)
      .toBe(message);
    const clear = root.querySelector<HTMLElement>("[data-test=clear-image-filters]")!;
    expect(clear.textContent?.trim()).toBe(action);
    clear.click();
    await expect.poll(() => root.querySelector("[data-image=one]")).not.toBeNull();
    expect(client.listImages).toHaveBeenLastCalledWith({
      search: "",
      language: "en-GB",
      sort: "relevance",
      offset: 0,
      limit: 24,
    });
  },
);

it("sends search and sort to the server", async () => {
  const client = await mount();
  field("image-search", "summer bread");
  await el.updateComplete;
  await chooseOption(el.shadowRoot!.querySelector("wt-combobox[name=image-sort]")!, "name-asc");
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith({
      search: "summer bread",
      language: "en-GB",
      sort: "name",
      direction: "asc",
      offset: 0,
      limit: 24,
    }),
  );
});

it("clears the visible search and reads page one again", async () => {
  const client = await mount();
  const search = page.getByRole("searchbox", { name: "Search images" });
  await expect.element(search, { timeout: 1000 }).toBeVisible();
  await search.fill("bread");
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "bread" }),
    ),
  );
  await page.getByRole("button", { name: "Clear search", exact: true }).click({ timeout: 1000 });
  await expect.element(search).toHaveValue("");
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "", offset: 0 }),
    ),
  );
});

it("searches once typing has paused for 250 ms, so a burst of keystrokes sends one request", async () => {
  const client = await mount();
  const before = client.listImages.mock.calls.length;
  vi.useFakeTimers();
  try {
    // A wait timed from the first keystroke would fire at 250 ms, before the 449 ms check.
    field("image-search", "c");
    await vi.advanceTimersByTimeAsync(100);
    field("image-search", "ch");
    await vi.advanceTimersByTimeAsync(100);
    field("image-search", "chi");
    await vi.advanceTimersByTimeAsync(249);
    expect(client.listImages).toHaveBeenCalledTimes(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(client.listImages).toHaveBeenCalledTimes(before + 1);
    expect(client.listImages).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "chi", offset: 0 }),
    );
  } finally {
    vi.useRealTimers();
  }
});

it("changes the sort at once, with text typed but not yet searched, and does not search it again", async () => {
  const client = await mount();
  const before = client.listImages.mock.calls.length;
  vi.useFakeTimers();
  try {
    field("image-search", "chi");
    await chooseOption(el.shadowRoot!.querySelector("wt-combobox[name=image-sort]")!, "name-asc");
    await vi.advanceTimersByTimeAsync(0);
    expect(client.listImages).toHaveBeenCalledTimes(before + 1);
    expect(client.listImages).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "chi", sort: "name" }),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.listImages).toHaveBeenCalledTimes(before + 1);
  } finally {
    vi.useRealTimers();
  }
});

it("starts a search still waiting from the first page when another load sends it early", async () => {
  const client = api();
  client.listImages.mockResolvedValue({ images: [image], total: 100 });
  await mount(client);
  const next = [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav wt-button")].at(-1)!;
  next.click();
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 24 })),
  );
  await el.updateComplete;
  const before = client.listImages.mock.calls.length;
  vi.useFakeTimers();
  try {
    field("image-search", "chi");
    await vi.advanceTimersByTimeAsync(100);
    next.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(client.listImages).toHaveBeenCalledTimes(before + 1);
    expect(client.listImages).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "chi", offset: 0 }),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.listImages).toHaveBeenCalledTimes(before + 1);
  } finally {
    vi.useRealTimers();
  }
});

it("drops a search still waiting when the library is removed", async () => {
  const client = await mount();
  const before = client.listImages.mock.calls.length;
  vi.useFakeTimers();
  try {
    field("image-search", "chi");
    el.remove();
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.listImages).toHaveBeenCalledTimes(before);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  { sort: "date", initial: "desc", reverse: "asc", picker: false },
  { sort: "name", initial: "asc", reverse: "desc", picker: true },
])(
  "offers both $sort directions and keeps relevance ranked in the picker=$picker library",
  async ({ sort, initial, reverse, picker }) => {
    const client = await mount(api(), picker);
    expect(el.shadowRoot!.querySelector("[name=image-direction]")).toBeNull();
    const sorting = el.shadowRoot!.querySelector<HTMLElement>("wt-combobox[name=image-sort]")!;
    for (const direction of [initial, reverse]) {
      await chooseOption(sorting, `${sort}-${direction}`);
      await vi.waitFor(() =>
        expect(client.listImages).toHaveBeenLastCalledWith(
          expect.objectContaining({ sort, direction, offset: 0 }),
        ),
      );
    }
    await chooseOption(sorting, "relevance");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[name=image-direction]")).toBeNull();
    await vi.waitFor(() =>
      expect(client.listImages).toHaveBeenLastCalledWith({
        search: "",
        language: "en-GB",
        sort: "relevance",
        offset: 0,
        limit: 24,
      }),
    );
  },
);

it("closes a successfully saved editor even when refreshing the list fails", async () => {
  const client = await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "New loaf");
  client.listImages.mockRejectedValueOnce(new Error("refresh"));
  click("[data-test=save]");
  await vi.waitFor(() => expect(client.updateImage).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-test=save]")).toBeNull());
  expect(el.shadowRoot!.textContent).toContain("could not be loaded");
});

it("shows usage links and blocks a delete when the server reports uses", async () => {
  const client = api();
  client.getImage.mockResolvedValue({
    image: { ...image, usageCount: 1 },
    uses: [
      {
        kind: "product",
        id: "product-1",
        name: "Breakfast",
        active: true,
      },
    ],
  });
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Breakfast"));
  expect(deleteDialog()!.querySelector("li a")!.getAttribute("href")).toBe(
    "/products/product/product-1",
  );
  expect(deleteConfirm()?.disabled).toBe(true);
  expect(client.deleteImage).not.toHaveBeenCalled();
});

it("links a blocking variant use to the variant's own product page, not its parent's", async () => {
  const client = api();
  client.getImage.mockResolvedValue({
    image: { ...image, usageCount: 1 },
    uses: [
      {
        kind: "variant",
        id: "variant-1",
        productId: "product-1",
        name: "Large",
        active: true,
      },
    ],
  });
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Large"));
  expect(deleteDialog()!.querySelector("li a")!.getAttribute("href")).toBe(
    "/products/product/variant-1",
  );
  expect(deleteConfirm()?.disabled).toBe(true);
});

it("handles a new use between confirmation and deletion", async () => {
  const client = api();
  client.deleteImage.mockResolvedValue({
    deleted: false,
    uses: [{ kind: "product", id: "p", name: "Toast", active: true }],
  });
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
  deleteConfirm()!.click();
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Toast"));
  expect(deleteModal().heading).toBe("This photo can't be deleted yet");
  expect(deleteCancel().textContent?.trim()).toBe("Close");
  await vi.waitFor(() => expect(deleteCancel().shadowRoot!.activeElement?.tagName).toBe("BUTTON"));
  expect(deleteConfirm()?.disabled).toBe(true);
});

it("selects metadata from the picker without editing the image", async () => {
  const client = await mount(api(), true);
  const selected = vi.fn();
  el.addEventListener("select-image", selected);
  click("[data-test=select-one]");
  expect(selected.mock.calls[0]![0].detail).toEqual(image);
  expect(client.updateImage).not.toHaveBeenCalled();
});

it("retains every translation while editing enabled languages and keeps a draft through configuration updates", async () => {
  const client = await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "New bread");
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "fr", "de"] });
  await el.updateComplete;
  expect(
    (el.shadowRoot!.querySelector("wt-input[name=name-es]") as HTMLElement & { value: string })
      .value,
  ).toBe("New bread");
  expect(el.shadowRoot!.querySelector("[data-language=de]")).not.toBeNull();
  click("[data-test=save]");
  await vi.waitFor(() =>
    expect(client.updateImage).toHaveBeenCalledWith("one", {
      names: { es: "New bread", en: "Bread" },
      framing: { x: 5000, y: 5000, zoom: 100 },
      expectedRevision: 1,
    }),
  );
});

it("keeps a failed save open, ignores repeated saves while pending and allows retry", async () => {
  const client = await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  let reject!: (error: unknown) => void;
  client.updateImage.mockImplementationOnce(
    () =>
      new Promise((_resolve, rejectPromise) => {
        reject = rejectPromise;
      }),
  );
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");
  click("[data-test=save]");
  expect(client.updateImage).toHaveBeenCalledOnce();
  reject({ code: "image.invalid_metadata" });
  await vi.waitFor(async () => expect(await bottomOf()).toContain("could not be saved"));
  expect(el.shadowRoot!.querySelector("[data-test=save]")).not.toBeNull();
  click("[data-test=save]");
  await vi.waitFor(() => expect(client.updateImage).toHaveBeenCalledTimes(2));
});

it.each([
  ["image.too_large", "The photo file is too large", "El archivo de la foto es demasiado grande"],
  ["image.invalid_file", "The photo could not be read", "No se pudo leer la foto"],
  ["image.too_many_pixels", "The photo has too many pixels", "La foto tiene demasiados píxeles"],
])("names %s in English and Spanish", (code, en, es) => {
  expect(codeMessage(code, "en")).toContain(en);
  expect(codeMessage(code, "es")).toContain(es);
});

it("deletes unused images only after confirmation", async () => {
  const client = await mount();
  const status = el.shadowRoot!.querySelector("[data-test=photo-status]");
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
  expect(deleteModal().heading).toBe("Delete this photo?");
  expect(deleteRoot()!.querySelector("[data-target-detail]")?.textContent).toBe(
    "Not used anywhere",
  );
  expect(deleteCancel().textContent?.trim()).toBe("Cancel");
  await vi.waitFor(() => expect(deleteCancel().shadowRoot!.activeElement?.tagName).toBe("BUTTON"));
  expect(el.shadowRoot!.querySelector("img[slot=media]")).toMatchObject({ alt: "" });
  expect(deleteConfirm()).toMatchObject({ variant: "danger", disabled: false });
  expect(deleteConfirm()!.textContent?.trim()).toBe("Delete photo");
  expect(client.deleteImage).not.toHaveBeenCalled();
  let statusWhenRefreshed: string | undefined;
  client.listImages.mockImplementationOnce(async () => {
    statusWhenRefreshed = status?.textContent?.trim();
    return { images: [], total: 0 };
  });
  deleteConfirm()!.click();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-image=one]")).toBeNull());
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=empty-library]")).not.toBeNull(),
  );
  expect(status?.getAttribute("role")).toBe("status");
  expect(statusWhenRefreshed).toBe("Photo deleted");
  const notice = status!.querySelector("wt-notice")!;
  notice.reducedMotion = true;
  notice.duration = 1;
  await vi.waitFor(() => expect(status!.textContent?.trim()).toBe(""));
});

it("retains deletion confirmation after a failure and allows it to be dismissed", async () => {
  const client = await mount();
  client.deleteImage.mockRejectedValueOnce(new Error("delete"));
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
  deleteConfirm()!.click();
  const dialog = deleteModal();
  const actions = dialog.querySelector("wt-form-actions")!;
  await vi.waitFor(async () =>
    expect((await formMessageOf(actions))?.textContent).toBe("The image could not be deleted."),
  );
  const message = await formMessageOf(actions);
  expect(dialog.shadowRoot!.querySelector(".footer")!.contains(message)).toBe(true);
  expect(actions.shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect(dialog.textContent).not.toContain("could not be deleted");
  const closed = dialogClosed(deleteDialog()!);
  deleteCancel().click();
  await closed;
  expect(deleteConfirm()).toBeNull();
});

it("keeps the latest search results when an older search resolves later", async () => {
  const client = await mount();
  let finish!: (value: unknown) => void;
  client.listImages.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  field("image-search", "old");
  await vi.waitFor(() => expect(client.listImages).toHaveBeenCalledTimes(2));
  client.listImages.mockResolvedValue({
    images: [{ ...image, id: "new", names: { es: "Latest" } }],
    total: 1,
  });
  field("image-search", "new");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-image=new]")).not.toBeNull());
  finish({ images: [image], total: 1 });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(el.shadowRoot!.querySelector("[data-image=one]")).toBeNull();
});

it("returns to the previous page after its final image is deleted", async () => {
  const client = api();
  client.listImages.mockResolvedValue({ images: [image], total: 25 });
  await mount(client);
  const next = [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav wt-button")].at(-1)!;
  next.click();
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 24 })),
  );
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
  client.listImages
    .mockResolvedValueOnce({ images: [], total: 24 })
    .mockResolvedValue({ images: [image], total: 24 });
  deleteConfirm()!.click();
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 })),
  );
});

it("updates interface language without discarding an image draft", async () => {
  await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  setLocale("es-ES");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=save]")!.textContent).toContain(ES["image.save"]);
  expect(
    (el.shadowRoot!.querySelector("wt-input[name=name-es]") as HTMLElement & { value: string })
      .value,
  ).toBe("Edited bread");
});

it("keeps an enclosing picker open when its metadata editor is cancelled", async () => {
  await mount(api(), true);
  const enclosingClose = vi.fn();
  el.addEventListener("wt-close", enclosingClose);
  click("[data-test=edit-one]");
  await el.updateComplete;
  el.shadowRoot!.querySelector("wt-modal")!.dispatchEvent(
    new CustomEvent("wt-close", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=save]")).toBeNull();
  expect(enclosingClose).not.toHaveBeenCalled();
});

it("keeps draft translations under their languages when the default changes live", async () => {
  const client = await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  setContentLanguages({ defaultLanguage: "fr", languages: ["fr", "es"] });
  await el.updateComplete;
  const french = el.shadowRoot!.querySelector("wt-input[name=name-fr]") as HTMLElement & {
    value: string;
  };
  const spanish = el.shadowRoot!.querySelector("[data-language=es]")!;
  expect(french.value).toBe("");
  expect(french.hasAttribute("required")).toBe(true);
  expect(spanish.textContent).toBe("Edited bread");
  expect(nameInput("es")).toBeNull();
  click("[data-test=save]");
  await el.updateComplete;
  expect(client.updateImage).not.toHaveBeenCalled();
  field("name-fr", "Pain");
  await el.updateComplete;
  click("[data-test=save]");
  await vi.waitFor(() =>
    expect(client.updateImage).toHaveBeenCalledWith("one", {
      names: { es: "Edited bread", en: "Bread", fr: "Pain" },
      framing: { x: 5000, y: 5000, zoom: 100 },
      expectedRevision: 1,
    }),
  );
});

it("links a section using the image by its internal name to its editor, and blocks the delete", async () => {
  const client = api();
  client.getImage.mockResolvedValue({
    image,
    uses: [
      {
        kind: "section",
        id: "drinks",
        internalName: "Drinks (internal)",
        ownerMenuId: "drinks-menu",
      },
    ],
  });
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() =>
    expect(deleteDialog()?.querySelector("li > :first-child")?.textContent).toBe(
      "Drinks (internal)",
    ),
  );
  expect(deleteDialog()!.querySelector("li a")!.getAttribute("href")).toBe(
    "/menus/menu/drinks-menu/view/structure",
  );
  expect(deleteConfirm()?.disabled).toBe(true);
});

it("links a live menu version using the image to its menu, and blocks the delete", async () => {
  const client = api();
  client.getImage.mockResolvedValue({
    image,
    uses: [
      { kind: "menu_version", id: "version-1", menuId: "lunch", menuName: "Lunch Menu", number: 3 },
    ],
  });
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() =>
    expect([...deleteDialog()!.querySelectorAll("li > *")].map((part) => part.textContent)).toEqual(
      ["Lunch Menu", "Published menu"],
    ),
  );
  expect(deleteDialog()!.querySelector("li a")!.getAttribute("href")).toBe("/menus/menu/lunch");
  expect(deleteConfirm()?.disabled).toBe(true);
});

for (const [locale, label] of [
  ["en-GB", "Scheduled menu"],
  ["es-ES", ES["image.use_kind_scheduled_menu_version"]],
]) {
  it(`links a queued menu edition using the image to its menu, and blocks the delete (${locale})`, async () => {
    setLocale(locale);
    const client = api();
    client.getImage.mockResolvedValue({
      image,
      uses: [
        {
          kind: "scheduled_menu_version",
          id: "version-2",
          menuId: "lunch",
          menuName: "Lunch Menu",
          number: 2,
          activatesAt: "2026-10-08T07:00:00.000Z",
        },
      ],
    });
    await mount(client);
    click("[data-test=delete-one]");
    await vi.waitFor(() =>
      expect(
        [...deleteDialog()!.querySelectorAll("li > *")].map((part) => part.textContent),
      ).toEqual(["Lunch Menu", label]),
    );
    expect(deleteDialog()!.querySelector("li a")!.getAttribute("href")).toBe("/menus/menu/lunch");
    expect(deleteConfirm()?.disabled).toBe(true);
  });
}

for (const [locale, label] of [
  ["en-GB", "Drinks folder in Lunch Menu"],
  [
    "es-ES",
    ES["image.included_menu_folder"]
      .replace("{included}", "Drinks")
      .replace("{menu}", "Lunch Menu"),
  ],
]) {
  it(`links an include's folder using the image to its menu's structure, and blocks the delete (${locale})`, async () => {
    setLocale(locale);
    const client = api();
    client.getImage.mockResolvedValue({
      image,
      uses: [
        {
          kind: "menu_include",
          id: "member-1",
          menuId: "lunch",
          menuName: "Lunch Menu",
          includedMenuName: "Drinks",
        },
      ],
    });
    await mount(client);
    click("[data-test=delete-one]");
    await vi.waitFor(() =>
      expect(deleteDialog()?.querySelector("li > :first-child")?.textContent).toBe(label),
    );
    expect(deleteDialog()!.querySelector("li a")!.getAttribute("href")).toBe(
      "/menus/menu/lunch/view/structure",
    );
    expect(deleteConfirm()?.disabled).toBe(true);
  });
}

it("names an include's folder exactly as typed when its name spells the menu's slot", async () => {
  setLocale("en-GB");
  const client = api();
  client.getImage.mockResolvedValue({
    image,
    uses: [
      {
        kind: "menu_include",
        id: "member-1",
        menuId: "lunch",
        menuName: "Lunch Menu",
        includedMenuName: "Drinks {menu} $&",
      },
    ],
  });
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() =>
    expect(deleteDialog()?.querySelector("li > :first-child")?.textContent).toBe(
      "Drinks {menu} $& folder in Lunch Menu",
    ),
  );
});

function openDialog(): HTMLDialogElement {
  return el.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!;
}
function dialogClosed(dialog: Element): Promise<unknown> {
  return new Promise((resolve) => dialog.addEventListener("wt-close", resolve, { once: true }));
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}
function chooseFile(files: File[]) {
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  const input = el
    .shadowRoot!.querySelector("wt-file-input[name=image-file]")!
    .shadowRoot!.querySelector<HTMLInputElement>("input[name=image-file]")!;
  input.files = transfer.files;
  input.dispatchEvent(new Event("change"));
}

it("cancelling the editor discards the draft without saving it", async () => {
  const client = await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Discarded bread");
  await el.updateComplete;
  click("wt-modal wt-button[slot=cancel]");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=save]")).toBeNull();
  expect(client.updateImage).not.toHaveBeenCalled();
  click("[data-test=edit-one]");
  await el.updateComplete;
  expect(
    (el.shadowRoot!.querySelector("wt-input[name=name-es]") as HTMLElement & { value: string })
      .value,
  ).toBe("Pan");
});

it("keeps the editor open through a close requested mid-save, so a refusal is still shown", async () => {
  const client = await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  const save = deferred<never>();
  client.updateImage.mockReturnValueOnce(save.promise);
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");
  click("wt-modal wt-button[slot=cancel]");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=save]")).not.toBeNull();
  save.reject({ code: "image.invalid_metadata" });
  await vi.waitFor(async () => expect(await bottomOf()).toContain("could not be saved"));
});

it("ignores Escape while a save is in flight and honours it once the save has settled", async () => {
  const client = await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  const save = deferred<never>();
  client.updateImage.mockReturnValueOnce(save.promise);
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");
  await el.updateComplete;
  (el.shadowRoot!.querySelector("wt-input[name=name-es]") as HTMLElement).focus();
  await userEvent.keyboard("{Escape}");
  await el.updateComplete;
  expect(openDialog().open).toBe(true);
  save.reject({ code: "image.invalid_metadata" });
  await vi.waitFor(async () => expect(await bottomOf()).toContain("could not be saved"));
  (el.shadowRoot!.querySelector("wt-input[name=name-es]") as HTMLElement).focus();
  const closed = dialogClosed(el.shadowRoot!.querySelector("wt-modal")!);
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-test=save]")).toBeNull());
  expect(client.updateImage).toHaveBeenCalledOnce();
});

it("saves the image when Enter is pressed in a name field", async () => {
  const client = await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  const name = el.shadowRoot!.querySelector("wt-input[name=name-es]") as HTMLElement;
  name.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(client.updateImage).toHaveBeenCalledWith("one", {
      names: { es: "Edited bread", en: "Bread" },
      framing: { x: 5000, y: 5000, zoom: 100 },
      expectedRevision: 1,
    }),
  );
});

it("offers a retry after the library fails to load, and shows the images it then gets", async () => {
  const client = api();
  client.listImages.mockRejectedValueOnce(new Error("offline"));
  el = document.createElement("dashboard-image-library");
  el.api = client as unknown as ImageApi;
  document.body.append(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=alert]")!.textContent).toContain(
      "The image library could not be loaded.",
    ),
  );
  expect(el.shadowRoot!.querySelector("[data-image=one]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[role=alert] wt-button")).toBeNull();
  click("[data-first-read-retry]");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-image=one]")).not.toBeNull());
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

it("steps back to the previous page of results", async () => {
  const client = api();
  client.listImages.mockResolvedValue({ images: [image], total: 25 });
  await mount(client);
  const [previous, next] = [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav wt-button")];
  next!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("nav span")!.textContent!.replace(/\s+/g, " ")).toBe(
      "25–25 of 25",
    ),
  );
  previous!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("nav span")!.textContent!.replace(/\s+/g, " ")).toBe(
      "1–24 of 25",
    ),
  );
  expect(client.listImages).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
});

it("dismisses the delete confirmation without deleting when Cancel is pressed", async () => {
  const client = await mount();
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
  const closed = dialogClosed(deleteDialog()!);
  deleteCancel().click();
  await closed;
  expect(deleteDialog()).toBeNull();
  expect(client.deleteImage).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("[data-image=one]")).not.toBeNull();
});

it("sends one delete however often confirm is pressed while it is in flight", async () => {
  const client = await mount();
  const deletion = deferred<{ deleted: boolean; uses: [] }>();
  client.deleteImage.mockReturnValueOnce(deletion.promise);
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
  deleteConfirm()!.click();
  deleteConfirm()!.click();
  expect(client.deleteImage).toHaveBeenCalledOnce();
  deletion.resolve({ deleted: true, uses: [] });
  await vi.waitFor(() => expect(deleteDialog()).toBeNull());
});

it.each(["saved", "thrown", "used"] as const)(
  "keeps image delete open through two delivered Escapes, then %s",
  async (outcome) => {
    const client = await mount();
    const deletion = deferred<{ deleted: boolean; uses: ImageUsage[] }>();
    client.deleteImage.mockReturnValueOnce(deletion.promise);
    click("[data-test=delete-one]");
    await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
    const sharedDialog = deleteDialog()!;
    const modal = deleteModal();
    const native = modal.shadowRoot!.querySelector("dialog")!;
    const closed = vi.fn();
    sharedDialog.addEventListener("wt-close", closed);
    await userEvent.click(deleteConfirm()!);
    await el.updateComplete;
    expect(client.deleteImage).toHaveBeenCalledExactlyOnceWith("one");
    expect(document.activeElement).toBe(document.body);
    for (let press = 0; press < 2; press++) {
      await userEvent.keyboard("{Escape}");
      await closeReportsDelivered();
      expect(native.open).toBe(true);
      expect(deleteName()).toBe("Pan");
      expect(closed).not.toHaveBeenCalled();
    }
    if (outcome === "saved") {
      deletion.resolve({ deleted: true, uses: [] });
      await vi.waitFor(() => expect(deleteDialog()).toBeNull());
      expect(client.listImages).toHaveBeenCalledTimes(2);
    } else {
      if (outcome === "thrown") {
        deletion.reject({ code: "server.internal" });
        await vi.waitFor(async () =>
          expect(
            (await formMessageOf(modal.querySelector("wt-form-actions")!))?.textContent,
          ).toContain("could not be deleted"),
        );
        expect(deleteConfirm()!.disabled).toBe(false);
      } else {
        deletion.resolve({
          deleted: false,
          uses: [{ kind: "product", id: "p", name: "Toast", active: true }],
        });
        await vi.waitFor(() => expect(sharedDialog.textContent).toContain("Toast"));
        expect(deleteConfirm()?.disabled).toBe(true);
      }
      expect(native.open).toBe(true);
      expect(deleteName()).toBe("Pan");
      const delivered = dialogClosed(sharedDialog);
      await userEvent.keyboard("{Escape}");
      await delivered;
      expect(deleteDialog()).toBeNull();
      expect(client.deleteImage).toHaveBeenCalledOnce();
    }
  },
);

it("reports a failed usage lookup instead of opening the delete confirmation", async () => {
  const client = api();
  client.getImage.mockRejectedValueOnce(new Error("offline"));
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        '.page-tools + .list-refusal wt-banner[variant="floating-dismissible"]',
      )?.message,
    ).toBe("The image could not be deleted."),
  );
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(client.deleteImage).not.toHaveBeenCalled();
});

it("confirms the image asked about last when an earlier usage lookup fails late", async () => {
  const client = api();
  const two = { ...image, id: "two", names: { es: "Tostada" } };
  client.listImages.mockResolvedValue({ images: [image, two], total: 2 });
  const first = deferred<never>();
  client.getImage
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ image: two, uses: [] });
  await mount(client);
  click("[data-test=delete-one]");
  click("[data-test=delete-two]");
  await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
  first.reject(new Error("slow failure"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  await el.updateComplete;
  expect(deleteName()).toBe("Tostada");
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  expect(deleteConfirm()).not.toBeNull();
});

it.each([
  ["en-GB", "Old toast (Deleted product)"],
  ["es-ES", `Old toast (${ES["image.deleted_product"]})`],
])("in %s, marks a deleted product among an image's blocking uses", async (locale, marked) => {
  setLocale(locale);
  const client = api();
  client.getImage.mockResolvedValue({
    image: { ...image, usageCount: 2 },
    uses: [
      { kind: "product", id: "toast", name: "Toast", active: true },
      { kind: "product", id: "old", name: "Old toast", active: false },
    ],
  });
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelectorAll("wt-delete-dialog li")).toHaveLength(2),
  );
  expect(
    [...el.shadowRoot!.querySelectorAll("wt-delete-dialog li a")].map((link) => link.textContent),
  ).toEqual(["Toast", marked]);
});

it.each([
  ["en-GB", "Toast · Large (Deleted variant)", "Old toast · Small (Deleted product)"],
  ["es-ES", "Toast · Large (Variante eliminada)", "Old toast · Small (Producto eliminado)"],
])(
  "in %s, marks an archived variant of an active product apart from a variant whose product is archived",
  async (locale, archivedVariant, archivedProduct) => {
    setLocale(locale);
    const client = api();
    client.getImage.mockResolvedValue({
      image: { ...image, usageCount: 2 },
      uses: [
        {
          kind: "variant",
          id: "large",
          productId: "toast",
          name: "Toast · Large",
          active: false,
          productActive: true,
        },
        {
          kind: "variant",
          id: "small",
          productId: "old",
          name: "Old toast · Small",
          active: false,
          productActive: false,
        },
      ],
    });
    await mount(client);
    click("[data-test=delete-one]");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelectorAll("wt-delete-dialog li")).toHaveLength(2),
    );
    expect(
      [...el.shadowRoot!.querySelectorAll("wt-delete-dialog li a")].map((link) => link.textContent),
    ).toEqual([archivedVariant, archivedProduct]);
  },
);

it.each([
  ["en-GB", "Dining receipt logo"],
  ["es-ES", ES["image.department_receipt_logo"].replace("{department}", "Dining")],
])(
  "in %s, links the department using the image as its logo to its receipt editor, and blocks the delete",
  async (locale, label) => {
    setLocale(locale);
    const client = api();
    client.getImage.mockResolvedValue({
      image: { ...image, usageCount: 1 },
      uses: [{ kind: "department_receipt", id: "dining", name: "Dining", active: true }],
    });
    await mount(client);
    click("[data-test=delete-one]");
    await vi.waitFor(() =>
      expect(deleteDialog()?.querySelector("li > :first-child")?.textContent).toBe(label),
    );
    expect(deleteDialog()!.querySelector("li a")!.getAttribute("href")).toBe(
      "/venue-operations/department/dining/view/receipt",
    );
    expect(deleteConfirm()?.disabled).toBe(true);
  },
);

it("refreshes the library passively when departments changes", async () => {
  const liveData = new LiveData();
  const background = api();
  const client = Object.assign(api(), { background, liveData });
  await mount(client);
  liveData.invalidate([{ type: "departments" }]);
  await vi.waitFor(() => expect(background.listImages).toHaveBeenCalledOnce());
});

it("confirms the image asked about last when an earlier usage lookup answers late", async () => {
  const client = api();
  const two = { ...image, id: "two", names: { es: "Tostada" } };
  client.listImages.mockResolvedValue({ images: [image, two], total: 2 });
  const first = deferred<{ image: LibraryImage; uses: [] }>();
  client.getImage
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ image: two, uses: [] });
  await mount(client);
  click("[data-test=delete-one]");
  click("[data-test=delete-two]");
  await vi.waitFor(() => expect(deleteName()).toBe("Tostada"));
  first.resolve({ image, uses: [] });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await el.updateComplete;
  expect(deleteName()).toBe("Tostada");
  client.listImages.mockResolvedValue({ images: [image], total: 1 });
  deleteConfirm()!.click();
  await vi.waitFor(() => expect(client.deleteImage).toHaveBeenCalledOnce());
  expect(client.deleteImage).toHaveBeenCalledWith("two");
});

it("dismisses an idle delete confirmation with Escape, without deleting", async () => {
  const client = await mount();
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
  deleteCancel().focus();
  const closed = dialogClosed(deleteDialog()!);
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(deleteDialog()).toBeNull());
  expect(client.deleteImage).not.toHaveBeenCalled();
});

const saveButton = () => el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!;
const nameInput = (language: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `wt-input[name=name-${language}]`,
  )!;
const replaceButton = () =>
  el.shadowRoot!.querySelector("wt-file-input[name=image-file] wt-button")!;
const fileError = () =>
  el.shadowRoot!.querySelector("[data-replacement-error]")?.textContent?.trim() ?? "";
const photo = () => new File(["photo"], "bread.jpg", { type: "image/jpeg" });

it("focuses the default-language name when an edit is saved without one", async () => {
  await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", " ");
  await el.updateComplete;
  click("[data-test=save]");

  await vi.waitFor(() =>
    expect(nameInput("es").shadowRoot!.activeElement).toBe(
      nameInput("es").shadowRoot!.querySelector("input"),
    ),
  );
  expect(nameInput("es").error).toBe(EMPTY_REQUIRED);
});

it("re-checks every change after a failed submission, and Save works again once fixed", async () => {
  await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", " ");
  await el.updateComplete;
  click("[data-test=save]");
  await el.updateComplete;

  field("name-es", "");
  await el.updateComplete;
  expect(fileError()).toBe("");
  expect(await bottomOf()).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(true);

  field("name-es", "Toasted bread");
  await el.updateComplete;
  expect(nameInput("es").error).toBe("");
  expect(await bottomOf()).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(false);

  field("name-es", " ");
  await el.updateComplete;
  expect(nameInput("es").error).toBe(EMPTY_REQUIRED);
  expect(await bottomOf()).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(true);
});

it.each([
  "image.too_large",
  "image.invalid_file",
  "image.too_many_pixels",
  "media.unsupported_type",
])(
  "puts a refused %s under the photo until another photo is chosen, and leaves Save working",
  async (code) => {
    const client = api();
    client.updateImage.mockRejectedValueOnce({ code, params: {}, status: 400 });
    await mount(client);
    click("[data-test=edit-one]");
    await el.updateComplete;
    chooseFile([photo()]);
    field("name-es", "Pan");
    await el.updateComplete;
    click("[data-test=save]");

    await vi.waitFor(() => expect(fileError()).toBe(codeMessage(code)));
    expect(replaceButton().getAttribute("aria-invalid")).toBe("true");
    expect(await bottomOf()).toBe("");
    expect(saveButton().hasAttribute("disabled")).toBe(false);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(replaceButton()));

    field("name-es", "White bread");
    await el.updateComplete;
    expect(fileError()).toBe(codeMessage(code));
    expect(saveButton().hasAttribute("disabled")).toBe(false);

    chooseFile([new File(["smaller"], "small.jpg", { type: "image/jpeg" })]);
    await el.updateComplete;
    expect(fileError()).toBe("");
    expect(await bottomOf()).toBe("");
    expect(saveButton().hasAttribute("disabled")).toBe(false);
    click("[data-test=save]");
    await vi.waitFor(() => expect(client.updateImage).toHaveBeenCalledTimes(2));
  },
);

it("puts a refused translation under that language's name until the name changes", async () => {
  const client = api();
  client.updateImage.mockRejectedValueOnce({
    code: "image.translation_required",
    params: { field: "names", language: "es" },
    status: 400,
  });
  await mount(client);
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");

  const message = codeMessage("image.translation_required");
  await vi.waitFor(() => expect(nameInput("es").error).toBe(message));
  expect(await bottomOf()).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(false);
  await vi.waitFor(() =>
    expect(nameInput("es").shadowRoot!.activeElement).toBe(
      nameInput("es").shadowRoot!.querySelector("input"),
    ),
  );

  stage("fr", "Pain");
  await el.updateComplete;
  expect(nameInput("es").error).toBe(message);
  expect(saveButton().hasAttribute("disabled")).toBe(false);

  field("name-es", "White bread");
  await el.updateComplete;
  expect(nameInput("es").error).toBe("");
  expect(await bottomOf()).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(false);
});

it("sends again when Save is pressed with a refused field unchanged, and drops the refusal", async () => {
  const client = api();
  client.updateImage.mockRejectedValueOnce({
    code: "image.translation_required",
    params: { field: "names", language: "es" },
    status: 400,
  });
  await mount(client);
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");
  await vi.waitFor(() =>
    expect(nameInput("es").error).toBe(codeMessage("image.translation_required")),
  );

  const retry = deferred<never>();
  client.updateImage.mockReturnValueOnce(retry.promise);
  click("[data-test=save]");
  await el.updateComplete;
  expect(client.updateImage).toHaveBeenCalledTimes(2);
  expect(nameInput("es").error).toBe("");
  expect(await bottomOf()).toBe("");
});

it("says a refused translation in a language the form does not show above Save, and leaves Save working", async () => {
  const client = api();
  client.updateImage.mockRejectedValueOnce({
    code: "image.translation_required",
    params: { field: "names", language: "de" },
    status: 400,
  });
  await mount(client);
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");

  await vi.waitFor(async () =>
    expect(await bottomOf()).toBe(
      `The image could not be saved. ${codeMessage("image.translation_required")}`,
    ),
  );
  expect(nameInput("es").error).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(false);
});

it("says a photo refusal beside the replacement field and leaves retry working", async () => {
  const client = api();
  client.updateImage.mockRejectedValueOnce({ code: "image.too_large", params: {}, status: 400 });
  await mount(client);
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");

  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-replacement-error]")?.textContent).toBe(
      codeMessage("image.too_large"),
    ),
  );
  expect(await bottomOf()).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(false);
});

it("leaves Save working on a refusal that names no field, and drops it on the next submission", async () => {
  const client = api();
  client.updateImage.mockRejectedValueOnce(new Error("offline"));
  await mount(client);
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");

  await vi.waitFor(async () =>
    expect(await bottomOf()).toBe(
      `The image could not be saved. ${codeMessage("server.internal")}`,
    ),
  );
  expect(saveButton().hasAttribute("disabled")).toBe(false);
  expect(el.shadowRoot!.querySelector("wt-modal p[role=alert]")).toBeNull();

  const retry = deferred<never>();
  client.updateImage.mockReturnValueOnce(retry.promise);
  click("[data-test=save]");
  await el.updateComplete;
  expect(client.updateImage).toHaveBeenCalledTimes(2);
  expect(await bottomOf()).toBe("");
});

it("keeps the request refusal visible alongside an inline name error", async () => {
  const client = api();
  client.updateImage.mockRejectedValueOnce({ code: "image.invalid_metadata" });
  await mount(client);
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");
  const refused = `The image could not be saved. ${codeMessage("image.invalid_metadata")}`;
  await vi.waitFor(async () => expect(await bottomOf()).toBe(refused));

  field("name-es", "");
  await el.updateComplete;
  expect(await bottomOf()).toBe(refused);
  expect(nameInput("es").error).toBe(EMPTY_REQUIRED);
  expect(saveButton().hasAttribute("disabled")).toBe(true);
});

it("starts again when reopened: no messages and Save quiet", async () => {
  const client = api();
  client.updateImage.mockRejectedValueOnce({ code: "image.invalid_metadata" });
  await mount(client);
  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", " ");
  await el.updateComplete;
  click("[data-test=save]");
  await el.updateComplete;
  expect(await bottomOf()).toBe("");
  click("wt-modal wt-button[slot=cancel]");
  await el.updateComplete;

  click("[data-test=edit-one]");
  await el.updateComplete;
  expect(fileError()).toBe("");
  expect(nameInput("es").error).toBe("");
  expect(await bottomOf()).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(true);
  click("wt-modal wt-button[slot=cancel]");
  await el.updateComplete;

  click("[data-test=edit-one]");
  await el.updateComplete;
  field("name-es", "Edited bread");
  await el.updateComplete;
  click("[data-test=save]");
  await vi.waitFor(async () => expect(await bottomOf()).toContain("could not be saved"));
  click("wt-modal wt-button[slot=cancel]");
  await el.updateComplete;
  click("[data-test=edit-one]");
  await el.updateComplete;
  expect(await bottomOf()).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(true);
});

it("enables Save when a suggestion is rejected without changing the name", async () => {
  await mount();
  let reject!: () => void;
  let reviewed = false;
  el.nameTranslations = () => ({
    review: () => (reviewed ? { reviewedNames: { edits: [] } } : {}),
    render(_languages, _name, names, _busy, change) {
      reject = () => {
        reviewed = true;
        change(names);
      };
      return html``;
    },
  });
  click("[data-test=edit-one]");
  await el.updateComplete;
  expect(saveButton().hasAttribute("disabled")).toBe(true);
  reject();
  await el.updateComplete;
  expect(saveButton().hasAttribute("disabled")).toBe(false);
});

it("labels the name fields by language, with the main language required", async () => {
  setLocale("es-ES");
  await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  expect(new Intl.DisplayNames(["es-ES"], { type: "language" }).of("fr")).toBe("francés");
  expect(nameInput("es").label).toBe(`${ES["image.name"]} · Español`);
  expect(nameInput("es").required).toBe(true);
  expect(el.shadowRoot!.querySelector("[data-language=fr]")).not.toBeNull();
  expect(el.shadowRoot!.querySelectorAll(".fields > wt-input")).toHaveLength(1);
});

it("clears a failed load's message once the server answers again", async () => {
  const liveData = new LiveData();
  const client = Object.assign(api(), { liveData });
  client.listImages.mockRejectedValue({ code: "connection.failed" });
  el = document.createElement("dashboard-image-library");
  el.api = client as unknown as ImageApi;
  document.body.append(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
      "Can't reach the box.",
    ),
  );
  client.listImages.mockResolvedValue({ images: [image], total: 1 });
  liveData.refresh();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-image=one]")).not.toBeNull());
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

const thumbnail = (id = "one") =>
  el.shadowRoot!.querySelector<HTMLAnchorElement>(`[data-test=preview-${id}]`)!;
const viewer = () => el.shadowRoot!.querySelector<HTMLElement>("wt-modal[data-test=image-preview]");
async function openedViewer(): Promise<HTMLElement> {
  await vi.waitFor(() => expect(viewer()?.shadowRoot?.querySelector("dialog")?.open).toBe(true));
  return viewer()!;
}
const usesShown = () =>
  [...viewer()!.querySelectorAll(".uses li a")].map((link) => [
    link.textContent,
    link.getAttribute("href"),
  ]);
const everyKindOfUse: ImageUsage[] = [
  { kind: "product", id: "toast", name: "Toast", active: true },
  { kind: "product", id: "old", name: "Old toast", active: false },
  {
    kind: "variant",
    id: "large",
    productId: "toast",
    name: "Large toast",
    active: true,
    productActive: true,
  },
  { kind: "section", id: "drinks", internalName: "Drinks (internal)", ownerMenuId: "drinks-menu" },
  { kind: "menu_version", id: "v1", menuId: "lunch", menuName: "Lunch Menu", number: 3 },
];

for (const picker of [false, true]) {
  it(`opens a preview when the thumbnail is clicked, without editing, deleting or choosing the image (${picker ? "picker" : "library"})`, async () => {
    const client = await mount(api(), picker);
    const selected = vi.fn();
    el.addEventListener("select-image", selected);
    await userEvent.click(el.shadowRoot!.querySelector("[data-image=one] img")!);
    const modal = await openedViewer();
    expect((modal as HTMLElement & { heading: string }).heading).toBe("Pan");
    const shown = modal.querySelector<HTMLImageElement>("img")!;
    expect(shown.alt).toBe("Pan");
    await vi.waitFor(() =>
      expect(shown.getAttribute("src")).toBe(`/media/${mediaTestReference("one.jpg")}`),
    );
    expect(client.getImage).toHaveBeenCalledWith("one");
    expect(el.shadowRoot!.querySelectorAll("wt-modal")).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("wt-input[name=name-es]")).toBeNull();
    expect(deleteConfirm()).toBeNull();
    expect(client.updateImage).not.toHaveBeenCalled();
    expect(client.deleteImage).not.toHaveBeenCalled();
    expect(selected).not.toHaveBeenCalled();
  });
}

for (const [locale, label] of [
  ["en-GB", "Preview"],
  ["es-ES", ES["image.preview_open"]],
]) {
  it(`names the thumbnail's link as a preview of the image, and shows that it opens one (${locale})`, async () => {
    setLocale(locale);
    await mount();
    expect(thumbnail().getAttribute("aria-label")).toBe(`${label}: Pan`);
    expect(thumbnail().querySelector(".chip")).toBeNull();
    expect(thumbnail().getAttribute("href")).toBe("/images/photo/one");
    expect(
      el.shadowRoot!.querySelector("[data-test=edit-one]")?.closest("a")?.getAttribute("href"),
    ).toBe("/images/photo/one/view/edit");
  });
}

it.each([
  ["Enter", "{Enter}"],
  ["Space", " "],
])("opens the preview from the keyboard with %s on the thumbnail", async (_key, keys) => {
  const client = await mount();
  thumbnail().focus();
  await userEvent.keyboard(keys);
  await openedViewer();
  expect(client.getImage).toHaveBeenCalledWith("one");
  expect(client.updateImage).not.toHaveBeenCalled();
});

it("lists every place the image is used under a heading, each linked to the place itself", async () => {
  const client = api();
  client.getImage.mockResolvedValue({ image, uses: everyKindOfUse });
  await mount(client);
  thumbnail().click();
  const modal = await openedViewer();
  await vi.waitFor(() => expect(usesShown()).toHaveLength(5));
  expect(usesShown()).toEqual([
    ["Toast", "/products/product/toast"],
    ["Old toast (Deleted product)", "/products/product/old"],
    ["Large toast", "/products/product/large"],
    ["Drinks (internal)", "/menus/menu/drinks-menu/view/structure"],
    ["Lunch Menu (Published menu)", "/menus/menu/lunch"],
  ]);
  const list = modal.querySelector(".uses ul")!;
  expect(el.shadowRoot!.getElementById(list.getAttribute("aria-labelledby")!)!.textContent).toBe(
    "Where it is used",
  );
});

it("keeps the library's search, sort, filter and page when following an image use", async () => {
  const address = location.href;
  const state: unknown = history.state;
  history.replaceState(null, "", "/images");
  const guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async (proceed) => {
      await proceed();
      return "proceeded";
    },
  });
  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => {
    replace.mockRestore();
    guard.dispose();
    history.replaceState(state, "", address);
  });

  const client = api();
  client.listImages.mockResolvedValue({ images: [image], total: 25 });
  client.getImage.mockResolvedValue({ image, uses: everyKindOfUse.slice(0, 1) });
  await mount(client);
  await chooseOption(
    el.shadowRoot!.querySelector("wt-combobox[name=image-show]")!,
    "low_resolution",
  );
  await chooseOption(el.shadowRoot!.querySelector("wt-combobox[name=image-sort]")!, "date-asc");
  field("image-search", "bread & toast");
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "bread & toast" }),
    ),
  );
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav wt-button")].at(-1)!.click();
  await vi.waitFor(() =>
    expect(client.listImages).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 24 })),
  );
  thumbnail().click();
  const modal = await openedViewer();
  await expect.poll(usesShown).toEqual([["Toast", "/products/product/toast"]]);
  expect(location.search).toBe("");
  const link = modal.querySelector<HTMLAnchorElement>(".uses a")!;
  const nativeClick = new MouseEvent("click", {
    bubbles: true,
    composed: true,
    cancelable: true,
    metaKey: true,
  });
  let handled = true;
  el.addEventListener(
    "click",
    (event) => {
      handled = event.defaultPrevented;
      event.preventDefault();
    },
    { once: true },
  );
  link.dispatchEvent(nativeClick);
  expect(handled).toBe(false);
  expect(location.pathname).toBe("/images/photo/one");
  expect(replace).not.toHaveBeenCalled();
  link.addEventListener("click", (event) => event.preventDefault(), { capture: true, once: true });
  link.click();
  expect(location.pathname).toBe("/images/photo/one");
  expect(replace).not.toHaveBeenCalled();
  await userEvent.click(link);
  expect(location.pathname).toBe("/products/product/toast");
  const savedView =
    "/images?image-search=bread+%26+toast&image-show=low_resolution&image-sort=date-asc&image-page=2";
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    "",
    new URL(savedView, address).href,
  );

  el.remove();
  history.back();
  await expect
    .poll(() => new URL(guard.href).pathname + new URL(guard.href).search)
    .toBe(savedView);
  client.listImages.mockClear();
  await mount(client);
  expect(client.listImages).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      search: "bread & toast",
      sort: "date",
      direction: "asc",
      show: "low_resolution",
      offset: 24,
    }),
  );
});

it.each([
  [501, "1.5", ""],
  [500, "1", "x".repeat(500)],
  [1, "1e20", "x"],
])(
  "restores a saved view with %i search characters and page %s",
  async (length, pageNumber, search) => {
    const address = location.href;
    const state: unknown = history.state;
    const query = new URLSearchParams({
      "image-search": "x".repeat(length),
      "image-show": "unknown",
      "image-sort": "constructor",
      "image-page": pageNumber,
    });
    history.replaceState(null, "", `/images?${query}`);
    onTestFinished(() => history.replaceState(state, "", address));
    const client = await mount();
    expect(client.listImages).toHaveBeenCalledExactlyOnceWith({
      language: "en-GB",
      search,
      sort: "relevance",
      offset: 0,
      limit: 24,
    });
  },
);

async function openFrameItem(): Promise<HTMLElement> {
  const menu = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    "[data-image=one] wt-row-actions",
  )!;
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  return menu.querySelector<HTMLElement>("[data-test=frame-one]")!;
}

it("opens framing directly from the photo's tile menu", async () => {
  await mount();
  await userEvent.click(await openFrameItem());
  const framing = el.shadowRoot!.querySelector("media-photo-framing-dialog");
  expect(framing?.framing).toEqual({ x: 5000, y: 5000, zoom: 100 });
  expect(framing?.source).toBe(`/media/${image.sourceFilename}`);
});

it("Space on Adjust framing in the photo's menu opens it", async () => {
  await mount();
  (await openFrameItem()).focus();
  await userEvent.keyboard(" ");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("media-photo-framing-dialog")).not.toBeNull(),
  );
});

it("Adjust framing in the photo's menu links to its own address; Ctrl-click leaves it to the browser; a plain click opens it", async () => {
  await mount();
  const item = await openFrameItem();
  expect(item.getAttribute("href")).toBe("/images/photo/one/view/framing");
  expect(item.textContent?.trim()).toBe("Adjust framing");
  expect(item).toHaveAccessibleName("Adjust framing: Pan");
  let handled = true;
  el.addEventListener(
    "click",
    (event) => {
      handled = event.defaultPrevented;
      event.preventDefault();
    },
    { once: true },
  );
  item.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey: true }),
  );
  expect(handled).toBe(false);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".photo-editor")).toBeNull();
  await userEvent.click(await openFrameItem());
  expect(el.shadowRoot!.querySelector("media-photo-framing-dialog")).not.toBeNull();
});

it("draws a photo's menu links in the menu's text colour and its use links in the link colour", async () => {
  const client = api();
  client.getImage.mockResolvedValue({
    image,
    uses: [{ kind: "product", id: "toast", name: "Toast", active: true }],
  });
  await mountWithTokens(client);
  const resolved = (token: string) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${token})`;
    el.parentElement!.append(probe);
    return getComputedStyle(probe).color;
  };
  const text = resolved("--wt-color-text");
  const link = resolved("--wt-color-primary-text");
  expect(text).not.toBe(link);
  const frame = await openFrameItem();
  const edit = el.shadowRoot!.querySelector("[data-test=edit-one]")!;
  expect([getComputedStyle(edit).color, getComputedStyle(frame).color]).toEqual([text, text]);
  thumbnail().click();
  const modal = await openedViewer();
  await vi.waitFor(() => expect(modal.querySelector(".uses li a")).not.toBeNull());
  expect(getComputedStyle(modal.querySelector(".uses li a")!).color).toBe(link);
});

it("says plainly when the image is not used anywhere", async () => {
  await mount();
  thumbnail().click();
  const modal = await openedViewer();
  await vi.waitFor(() =>
    expect(modal.querySelector(".uses wt-card .empty-read-message")?.textContent).toBe(
      "Nothing uses this photo yet.",
    ),
  );
  expect(modal.querySelector(".uses li")).toBeNull();
});

it("shows that the uses are being looked up until the answer arrives", async () => {
  const client = api();
  const lookup = deferred<{ image: LibraryImage; uses: ImageUsage[] }>();
  client.getImage.mockReturnValueOnce(lookup.promise);
  await mount(client);
  thumbnail().click();
  const modal = await openedViewer();
  await vi.waitFor(() => expect(modal.querySelector(".uses .read-list-shapes")).not.toBeNull());
  expect(modal.querySelector(".uses wt-card .empty-read-message")).toBeNull();
  lookup.resolve({ image, uses: everyKindOfUse.slice(0, 1) });
  await vi.waitFor(() => expect(usesShown()).toEqual([["Toast", "/products/product/toast"]]));
  expect(modal.querySelector(".uses .read-list-shapes")).toBeNull();
});

it("reports a failed lookup in the preview and shows the uses after Try again", async () => {
  const client = api();
  client.getImage
    .mockRejectedValueOnce({ code: "server.internal", status: 500 })
    .mockResolvedValueOnce({ image, uses: everyKindOfUse.slice(0, 1) });
  await mount(client);
  thumbnail().click();
  const modal = await openedViewer();
  await vi.waitFor(() =>
    expect(modal.querySelector(".uses [role=alert]")?.textContent).toContain(
      "The places that use this photo could not be loaded.",
    ),
  );
  expect(usesShown()).toEqual([]);
  modal.querySelector<HTMLElement>(".uses [data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(deepActiveElement()).toBe(modal.shadowRoot!.querySelector("h2")));
  await vi.waitFor(() => expect(usesShown()).toEqual([["Toast", "/products/product/toast"]]));
  expect(client.listImages).toHaveBeenCalledOnce();
  expect(client.getImage).toHaveBeenCalledTimes(2);
  expect(client.getImage).toHaveBeenLastCalledWith("one");
  expect(modal.querySelector(".uses [role=alert]")).toBeNull();
});

/** The focused element, followed down through every open shadow root. */
function deepActiveElement(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}
/** Mounts inside a theme root, so the preview's dialog has its real size and a backdrop around it. */
async function mountWithTokens(client = api()) {
  const root = document.createElement("div");
  document.body.append(root);
  applyTokens(root);
  onTestFinished(() => root.remove());
  el = document.createElement("dashboard-image-library");
  el.api = client as unknown as ImageApi;
  root.append(el);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-image=one]")).not.toBeNull());
  return client;
}
const closePreview = () =>
  viewer()!.querySelector<HTMLElement>("[data-test=close-preview]")!.click();
async function previewClosed() {
  await vi.waitFor(() => expect(viewer()).toBeNull());
}

it("shows the uses of the image opened last when an earlier image's lookup answers late", async () => {
  const client = api();
  const two = {
    ...image,
    id: "two",
    filename: mediaTestReference("two.jpg"),
    names: { es: "Tostada" },
  };
  client.listImages.mockResolvedValue({ images: [image, two], total: 2 });
  const first = deferred<{ image: LibraryImage; uses: ImageUsage[] }>();
  client.getImage
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ image: two, uses: everyKindOfUse.slice(0, 1) });
  await mount(client);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("article")).toHaveLength(2));
  thumbnail("one").click();
  await openedViewer();
  closePreview();
  await previewClosed();
  thumbnail("two").click();
  await openedViewer();
  await vi.waitFor(() => expect(usesShown()).toEqual([["Toast", "/products/product/toast"]]));
  first.resolve({ image, uses: everyKindOfUse.slice(3, 4) });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await el.updateComplete;
  expect((viewer() as HTMLElement & { heading: string }).heading).toBe("Tostada");
  expect(viewer()!.querySelector<HTMLImageElement>("img")!.getAttribute("src")).toBe(
    `/media/${mediaTestReference("two.jpg")}`,
  );
  expect(usesShown()).toEqual([["Toast", "/products/product/toast"]]);
});

it("does not reopen a closed preview when its lookup answers late, or fails late", async () => {
  const client = api();
  const answer = deferred<{ image: LibraryImage; uses: ImageUsage[] }>();
  const failure = deferred<never>();
  client.getImage.mockReturnValueOnce(answer.promise).mockReturnValueOnce(failure.promise);
  await mount(client);
  for (const settle of [
    () => answer.resolve({ image, uses: everyKindOfUse }),
    () => failure.reject(new Error("late")),
  ]) {
    thumbnail().click();
    await openedViewer();
    closePreview();
    await previewClosed();
    settle();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await el.updateComplete;
    expect(viewer()).toBeNull();
  }
});

it("drops a lookup that answers after the library is removed", async () => {
  const client = api();
  const answer = deferred<{ image: LibraryImage; uses: ImageUsage[] }>();
  client.getImage.mockReturnValueOnce(answer.promise);
  await mount(client);
  thumbnail().click();
  await openedViewer();
  el.remove();
  answer.resolve({ image, uses: everyKindOfUse });
  await new Promise((resolve) => setTimeout(resolve, 20));
  document.body.append(el);
  await el.updateComplete;
  expect(viewer()).toBeNull();
});

it.each([
  ["the Close button", async () => closePreview()],
  [
    "Escape",
    async () => {
      viewer()!.querySelector<HTMLElement>("[data-test=close-preview]")!.focus();
      const closed = dialogClosed(viewer()!);
      await userEvent.keyboard("{Escape}");
      await closed;
    },
  ],
  [
    "a click on the backdrop outside the dialog",
    async () => {
      await userEvent.click(page.elementLocator(document.documentElement), {
        position: { x: 2, y: 2 },
        force: true,
      });
    },
  ],
])(
  "closes the preview with %s and puts focus back on the image's thumbnail",
  async (_how, close) => {
    const client = api();
    client.getImage.mockResolvedValue({ image, uses: everyKindOfUse.slice(0, 1) });
    await mountWithTokens(client);
    thumbnail().click();
    await openedViewer();
    await vi.waitFor(() => expect(usesShown()).toHaveLength(1));
    await close();
    await previewClosed();
    await vi.waitFor(() => expect(deepActiveElement()).toBe(thumbnail()));
    expect(client.updateImage).not.toHaveBeenCalled();
    expect(client.deleteImage).not.toHaveBeenCalled();
  },
);

it("keeps the preview open on a click inside the dialog, its own edge included", async () => {
  await mountWithTokens();
  thumbnail().click();
  const modal = await openedViewer();
  await vi.waitFor(() =>
    expect(modal.querySelector(".uses wt-card .empty-read-message")).not.toBeNull(),
  );
  await userEvent.click(modal.querySelector("img")!);
  await userEvent.click(modal.querySelector("h3")!);
  const dialog = modal.shadowRoot!.querySelector("dialog")!;
  const box = dialog.getBoundingClientRect();
  // A click on the dialog's own border reaches the <dialog> itself, as a backdrop click does, but
  // inside its box. A real click half a pixel inside the dialog's left edge landed on its body
  // instead, so this one is sent straight to the dialog.
  dialog.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      composed: true,
      clientX: box.left + 0.5,
      clientY: box.top + box.height / 2,
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(viewer()?.shadowRoot!.querySelector("dialog")!.open).toBe(true);
});

it("keeps an enclosing picker open when the preview is closed with Escape", async () => {
  await mount(api(), true);
  const enclosingClose = vi.fn();
  el.addEventListener("wt-close", enclosingClose);
  thumbnail().click();
  await openedViewer();
  viewer()!.querySelector<HTMLElement>("[data-test=close-preview]")!.focus();
  const closed = dialogClosed(viewer()!);
  await userEvent.keyboard("{Escape}");
  await closed;
  await previewClosed();
  expect(enclosingClose).not.toHaveBeenCalled();
});

it("leaves Edit and Delete working as before once a preview has been opened and closed", async () => {
  const client = await mount();
  thumbnail().click();
  await openedViewer();
  closePreview();
  await previewClosed();
  click("[data-test=edit-one]");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-input[name=name-es]")).not.toBeNull();
  expect(viewer()).toBeNull();
  click("wt-modal wt-button[slot=cancel]");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull());
  click("[data-test=delete-one]");
  await vi.waitFor(() => expect(deleteConfirm()).not.toBeNull());
  expect(viewer()).toBeNull();
  deleteConfirm()!.click();
  await vi.waitFor(() => expect(client.deleteImage).toHaveBeenCalledWith("one"));
});

it.each([
  ["en-GB", "Bar receipt logo (Deleted department)", "Dining receipt logo"],
  [
    "es-ES",
    `${ES["image.department_receipt_logo"].replace("{department}", "Bar")} (${ES["image.deleted_department"]})`,
    ES["image.department_receipt_logo"].replace("{department}", "Dining"),
  ],
])(
  "in %s, names retained department logos and links only live Receipt tabs",
  async (locale, deleted, active) => {
    setLocale(locale);
    const client = api();
    client.getImage.mockResolvedValue({
      image: { ...image, usageCount: 2 },
      uses: [
        { kind: "department_receipt", id: "bar/a&b", name: "Bar", active: false },
        { kind: "department_receipt", id: "dining", name: "Dining", active: true },
      ] as ImageUsage[],
    });
    await mount(client);
    click("[data-test=delete-one]");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelectorAll("wt-delete-dialog li")).toHaveLength(2),
    );
    const uses = [...el.shadowRoot!.querySelectorAll("wt-delete-dialog li")];
    const links = [...el.shadowRoot!.querySelectorAll("wt-delete-dialog li a")];
    expect(uses.map((use) => use.firstElementChild?.textContent)).toEqual([deleted, active]);
    expect(uses[0]!.querySelector("a")).toBeNull();
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/venue-operations/department/dining/view/receipt",
    ]);
    expect(deleteConfirm()?.disabled).toBe(true);
  },
);

it("keeps a live department receipt usage linked to its editor", async () => {
  const client = api();
  client.getImage.mockResolvedValue({
    image: { ...image, usageCount: 1 },
    uses: [
      { kind: "department_receipt", id: "bar/a&b", name: "Bar", active: true },
    ] as ImageUsage[],
  });
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelectorAll("wt-delete-dialog li a")).toHaveLength(1),
  );
  const link = deleteDialog()!.querySelector("li a")!;
  expect(link.textContent?.trim()).toBe("Bar receipt logo");
  expect(link.getAttribute("href")).toBe("/venue-operations/department/bar%2Fa%26b/view/receipt");
  expect(deleteConfirm()?.disabled).toBe(true);
});

it("shows a theme's logo use as 'Logo of theme {name}', linking to the Appearance page, and blocks the delete", async () => {
  onTestFinished(() => setLocale("en-GB"));
  const client = api();
  client.getImage.mockResolvedValue({
    image: { ...image, usageCount: 2 },
    uses: [
      { kind: "theme_logo", id: "t1", name: "River Inn" },
      { kind: "theme_logo", id: "t2", name: "a&b/<c>" },
    ] as ImageUsage[],
  });
  await mount(client);
  click("[data-test=delete-one]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelectorAll("wt-delete-dialog li")).toHaveLength(2),
  );
  const entries = () => [...el.shadowRoot!.querySelectorAll("wt-delete-dialog li")];
  expect(entries().map((li) => li.querySelector("a")?.textContent)).toEqual([
    "Logo of theme River Inn",
    "Logo of theme a&b/<c>",
  ]);
  for (const li of entries()) {
    expect(li.querySelector("a")!.getAttribute("href")).toBe("/appearance");
    expect(li.querySelector("a")).toBe(li.firstElementChild);
  }
  expect(entries()[1]!.querySelector("c")).toBeNull();
  setLocale("es-ES");
  await vi.waitFor(() =>
    expect(entries()[0]!.querySelector("a")?.textContent).toBe(
      ES["image.theme_logo"].replace("{name}", "River Inn"),
    ),
  );
  expect(entries()[0]!.querySelector("a")?.textContent).toBe(
    ES["image.theme_logo"].replace("{name}", "River Inn"),
  );
  expect(deleteConfirm()?.disabled).toBe(true);
  expect(client.deleteImage).not.toHaveBeenCalled();
});

it("links a customer menu logo use to Menus before the image can be deleted", async () => {
  const client = api();
  client.getImage.mockResolvedValue({
    image: { ...image, usageCount: 1 },
    uses: [{ kind: "customer_menu_style", id: "s1", name: "Lunch" }],
  });
  await mount(client);
  click("[data-test=delete-one]");
  const link = page.getByRole("link", { name: "Customer menu style Lunch logo", exact: true });
  await expect.element(link).toHaveAttribute("href", "/menus");
  expect(deleteConfirm()?.disabled).toBe(true);
});

it.each(["departments", "custom_themes", "customer_menu_styles"])(
  "refreshes image counts passively when %s changes",
  async (type) => {
    const liveData = new LiveData();
    const background = api();
    await mount(Object.assign(api(), { background, liveData }));
    liveData.invalidate([{ type }]);
    await vi.waitFor(() => expect(background.listImages).toHaveBeenCalledOnce());
  },
);

it("A651 draws a primary plural upload action and places edit/delete in a named tile menu", async () => {
  await mount();
  const upload =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=upload]")!;
  expect(upload.textContent!.trim()).toBe("Upload photos");
  expect(upload.variant).toBe("primary");
  expect(el.shadowRoot!.querySelector(".chip")).toBeNull();
  const menu = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    "[data-image=one] wt-row-actions",
  );
  expect(menu).not.toBeNull();
  await menu!.updateComplete;
  await userEvent.click(menu!.shadowRoot!.querySelector("button")!);
  expect(menu!.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
  await userEvent.click(menu!.querySelector("[data-test=edit-one]")!);
  await el.updateComplete;
  expect(menu!.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  expect(el.shadowRoot!.querySelector("[name=name-es]")).not.toBeNull();
});
it("A651 picker hides its inner title, keeps white tile selection and selects from the full photo once", async () => {
  const client = await mount(api(), true);
  const selected = vi.fn();
  el.addEventListener("select-image", selected);
  expect(el.shadowRoot!.querySelector("h1")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=upload]")).not.toBeNull();
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=upload]")!.variant,
  ).toBe("secondary");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=select-one]")!
      .variant,
  ).toBe("secondary");
  thumbnail().click();
  const modal = await openedViewer();
  const choose = modal.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=select-preview]",
  );
  expect(choose).not.toBeNull();
  expect(choose!.variant).toBe("primary");
  expect(modal.querySelector("[data-test=close-preview]")!.textContent!.trim()).toBe("Back");
  choose!.click();
  await el.updateComplete;
  expect(selected).toHaveBeenCalledOnce();
  expect(selected.mock.calls[0]![0].detail).toEqual(image);
  expect(client.uploadImage).not.toHaveBeenCalled();
  expect(client.updateImage).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("[data-test=image-preview]")).toBeNull();
});

const mediaReplacements = useMediaPresentations();

it("uses square framed cards and editor previews, with the complete current source in the full viewer", async () => {
  await mount();
  const reference = image.filename;
  const replacement = mediaTestReference("replacement.webp");
  const card = el.shadowRoot!.querySelector<HTMLImageElement>("[data-image=one] img")!;
  await vi.waitFor(() =>
    expect(card.getAttribute("src")).toBe(
      `/media/renditions/v1/${reference}/square/7500-2500-200.webp`,
    ),
  );
  const box = card.getBoundingClientRect();
  expect(box.width / box.height).toBeCloseTo(1, 2);
  expect(getComputedStyle(card).objectFit).toBe("cover");
  thumbnail("one").click();
  const modal = await openedViewer();
  const full = modal.querySelector("img")!;
  await vi.waitFor(() => expect(full.getAttribute("src")).toBe(`/media/${reference}`));
  mediaReplacements.set(reference, replacement);
  invalidateMediaImages();
  await vi.waitFor(() => expect(full.getAttribute("src")).toBe(`/media/${replacement}`));
  expect(card.getAttribute("src")).toBe(
    `/media/renditions/v1/${replacement}/square/7500-2500-200.webp`,
  );
  expect(image.filename).toBe(reference);
});

it.each([
  ["en-GB", "Valencian"],
  ["es-ES", "Valenciano"],
])("names the standalone Valencian field in %s", async (locale, name) => {
  setLocale(locale!);
  setContentLanguages({ defaultLanguage: "ca-ES-valencia", languages: ["ca-ES-valencia"] });
  await mount();
  click("[data-test=edit-one]");
  await el.updateComplete;
  expect(nameInput("ca-ES-valencia").label).toContain(name);
});

const receivedLocale = currentLocale();
afterEach(() => setLocale(receivedLocale));

it("saves and clears a regional photo name from Edit photo", async () => {
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en", "en-GB"] });
  const client = api();
  const original = { ...image, names: { ...image.names, fr: "Pain" } };
  client.listImages.mockResolvedValue({ images: [original], total: 1 });
  await mount(client);
  click("[data-test=edit-one]");
  await el.updateComplete;
  const uk = () => el.shadowRoot!.querySelector("[data-language=en-GB]")!.textContent;

  const tooLong = " ".repeat(200) + "Bun";
  client.updateImage.mockRejectedValueOnce({
    code: "image.invalid_metadata",
    params: { language: "en-GB" },
    status: 400,
  });
  stage("en-GB", tooLong);
  await el.updateComplete;
  click("[data-test=save]");
  await vi.waitFor(() => expect(uk()).toContain(codeMessage("image.invalid_metadata")));
  expect(client.updateImage.mock.calls[0]?.[1].names["en-GB"]).toBe(tooLong);
  expect(await bottomOf()).toBe("");
  expect(saveButton().hasAttribute("disabled")).toBe(false);

  const names = { es: "Pan", en: "Bread", "en-GB": "Bun", fr: "Pain" };
  const saved = { ...original, names, revision: 2 };
  client.updateImage.mockResolvedValueOnce({ image: saved });
  client.listImages.mockResolvedValue({ images: [saved], total: 1 });
  stage("en-GB", "Bun");
  await el.updateComplete;
  expect(uk()).toBe("Bun");
  click("[data-test=save]");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-image=one] h2")!.textContent).toBe("Bun"),
  );
  expect(client.updateImage).toHaveBeenNthCalledWith(2, "one", {
    names,
    framing: image.framing,
    expectedRevision: 1,
  });

  click("[data-test=edit-one]");
  await el.updateComplete;
  expect(uk()).toBe("Bun");
  stage("en-GB", "");
  await el.updateComplete;
  expect(uk()).toBe("");
  click("[data-test=save]");
  await vi.waitFor(() =>
    expect(client.updateImage).toHaveBeenNthCalledWith(3, "one", {
      names: { es: "Pan", en: "Bread", fr: "Pain" },
      framing: image.framing,
      expectedRevision: 2,
    }),
  );
});

async function closeReportsDelivered(): Promise<void> {
  const probe = document.createElement("dialog");
  document.body.append(probe);
  probe.show();
  const reported = new Promise((resolve) =>
    probe.addEventListener("close", resolve, { once: true }),
  );
  probe.close();
  await reported;
  probe.remove();
}

it("retries only the editor's uses, keeping the draft and returning focus to the heading", async () => {
  const client = await mount();
  client.getImage.mockRejectedValueOnce({ code: "connection.failed" });
  click("[data-test=edit-one]");
  const root = el.shadowRoot!;
  await vi.waitFor(() =>
    expect(root.querySelector("wt-modal [role=alert]")?.textContent).toContain(
      "Can't reach the box.",
    ),
  );
  field("name-es", "New name");
  await el.updateComplete;
  const modal = root.querySelector("wt-modal")!;
  modal.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(modal.querySelector("wt-card .empty-read-message")?.textContent).toBe(
      "Nothing uses this photo yet.",
    ),
  );
  expect(deepActiveElement()).toBe(modal.shadowRoot!.querySelector("h2"));
  expect(modal.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-es]")!.value).toBe(
    "New name",
  );
  expect(client.getImage).toHaveBeenCalledTimes(2);
  expect(client.listImages).toHaveBeenCalledOnce();
  expect(client.updateImage).not.toHaveBeenCalled();
});

it.each(["viewer", "editor"])(
  "offers one retry in the %s when the library and Uses both lose the connection",
  async (windowName) => {
    const liveData = new LiveData();
    const background = api();
    const client = Object.assign(api(), { background, liveData });
    await mount(client);
    const offline = { code: "connection.failed" };
    background.listImages.mockRejectedValueOnce(offline);
    liveData.invalidate([{ type: "media_images" }]);
    const retries = () => el.shadowRoot!.querySelectorAll("[data-first-read-retry]");
    await vi.waitFor(() => expect(retries()).toHaveLength(1));
    client.getImage.mockRejectedValueOnce(offline);
    if (windowName === "viewer") thumbnail().click();
    else click("[data-test=edit-one]");
    await el.updateComplete;
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    await vi.waitFor(() => expect(modal.querySelector("[data-first-read-retry]")).not.toBeNull());
    expect(retries()).toHaveLength(1);
    click("wt-modal [data-first-read-retry]");
    await vi.waitFor(() =>
      expect(modal.querySelector("wt-card .empty-read-message")).not.toBeNull(),
    );
    expect(client.listImages).toHaveBeenCalledTimes(2);
    expect(client.getImage).toHaveBeenCalledTimes(2);
    expect(retries()).toHaveLength(0);
  },
);

it.each(["", "/view/edit"])("opens a photo outside the page by address %s", async (suffix) => {
  const address = location.href;
  const state: unknown = history.state;
  history.replaceState(null, "", "/images/photo/other" + suffix + "?image-search=bread");
  onTestFinished(() => history.replaceState(state, "", address));
  const client = api();
  client.getImage.mockResolvedValue({
    image: { ...image, id: "other", names: { es: "Toast" } },
    uses: [],
  });
  await mount(client);
  if (suffix) {
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name-es]")
            ?.value,
      )
      .toBe("Toast");
    click(".photo-editor wt-button[slot=cancel]");
  } else {
    const modal = await openedViewer();
    expect((modal as HTMLElement & { heading: string }).heading).toBe("Toast");
    click("[data-test=close-preview]");
  }
  expect(client.getImage).toHaveBeenCalledWith("other");
  await expect.poll(() => location.pathname + location.search).toBe("/images?image-search=bread");
});

it.each([
  ["image.not_found", "edit", "This photo is no longer available."],
  ["image.not_found", "framing", "This photo is no longer available."],
  ["authorization.not_permitted", "edit", codeMessage("authorization.not_permitted")],
])("clears a refused photo link but keeps the search for %s at %s", async (code, view, message) => {
  const address = location.href;
  const state: unknown = history.state;
  history.replaceState(null, "", `/images/photo/other/view/${view}?image-search=bread`);
  onTestFinished(() => history.replaceState(state, "", address));
  const client = api();
  client.getImage.mockRejectedValueOnce({ code });
  await mount(client);
  expect(location.pathname + location.search).toBe("/images?image-search=bread");
  const notice =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(".list-refusal wt-banner");
  expect(notice?.message).toBe(message);
  const count = el.shadowRoot!.querySelector(".photo-count")!;
  expect(notice!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    count.getBoundingClientRect().bottom,
  );
  notice!.dispatchEvent(new CustomEvent("wt-close"));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".list-refusal")).toBeNull();
});

it("retries a temporary photo read and ignores its late refusal after another photo opens", async () => {
  const address = location.href;
  const state: unknown = history.state;
  history.replaceState(null, "", "/images/photo/other");
  onTestFinished(() => history.replaceState(state, "", address));
  const pending = deferred<never>();
  const client = api();
  client.getImage
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockReturnValueOnce(pending.promise);
  await mount(client);
  click("[data-first-read-retry]");
  expect(client.getImage).toHaveBeenNthCalledWith(2, "other");
  thumbnail().click();
  await openedViewer();
  pending.reject({ code: "image.not_found" });
  await pending.promise.catch(() => undefined);
  await el.updateComplete;
  expect(location.pathname).toBe("/images/photo/one");
  expect(el.shadowRoot!.querySelector(".list-refusal")).toBeNull();
});

it.each(["/images/photo/other/view/edit", "/images/photo/one/view/framing"])(
  "keeps the picker's preview and editor independent of the parent address %s",
  async (parent) => {
    const address = location.href;
    const state: unknown = history.state;
    history.replaceState(null, "", parent);
    onTestFinished(() => history.replaceState(state, "", address));
    const client = await mount(api(), true);
    expect(client.getImage).not.toHaveBeenCalled();
    thumbnail().click();
    await openedViewer();
    expect(location.pathname).toBe(parent);
    click("[data-test=close-preview]");
    await el.updateComplete;
    expect(location.pathname).toBe(parent);
    click("[data-test=edit-one]");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".photo-editor")).not.toBeNull();
    expect(location.pathname).toBe(parent);
    click("[data-test=adjust-framing]");
    await el.updateComplete;
    const framing = el.shadowRoot!.querySelector("media-photo-framing-dialog")!;
    framing.dispatchEvent(new CustomEvent("close"));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("media-photo-framing-dialog")).toBeNull();
    expect(location.pathname).toBe(parent);
  },
);
