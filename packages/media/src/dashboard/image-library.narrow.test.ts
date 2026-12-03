import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { setContentLanguages } from "@waitron/ui";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { ImageApi } from "./client.js";
import "./image-library.js";

const viewport = { width: window.innerWidth, height: window.innerHeight };

beforeEach(() => {
  setLocale("en-GB");
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
});
afterEach(async () => {
  cleanup();
  await page.viewport(viewport.width, viewport.height);
});

function measured(element: Element): DOMRect {
  const box = element.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  return box;
}

async function openEditor(library: HTMLElementTagNameMap["dashboard-image-library"]) {
  library.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-image-1]")!.click();
  await library.updateComplete;
  const modal = library.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  const dialog = modal.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  return { modal, dialog };
}

it("puts the phone camera beside Upload photos below the Image library heading", async () => {
  await page.viewport(390, 844);
  const library = await mountLibrary(false, "light");
  const title = measured(library.shadowRoot!.querySelector("h1")!);
  const upload = measured(library.shadowRoot!.querySelector("[data-test=upload]")!);
  expect(upload.top).toBeGreaterThanOrEqual(title.bottom);
  const camera = measured(library.shadowRoot!.querySelector("[data-test=take-photo]")!);
  expect(camera.left).toBeCloseTo(title.left, 0);
  expect(camera.top).toBeCloseTo(upload.top, 0);
  expect(camera.width).toBeCloseTo(upload.width, 0);
  const chooser = library.shadowRoot!.querySelector("wt-file-input[name=camera-photo]")!;
  const input = chooser.shadowRoot!.querySelector("input")!;
  expect(input.accept).toBe("image/jpeg,image/png,image/webp");
  expect(input.multiple).toBe(false);
  expect(input.getAttribute("capture")).toBe("environment");
  const uploadImage = vi.fn().mockResolvedValue({ image: { ...card, id: "taken" }, created: true });
  library.api.uploadImage = uploadImage;
  const photo = new File(["photo"], "IMG_1.jpg", { type: "image/jpeg" });
  const files = new DataTransfer();
  files.items.add(photo);
  vi.setSystemTime(new Date(2026, 10, 28, 21, 14));
  try {
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    expect(uploadImage).toHaveBeenCalledWith(photo, { names: { es: "Foto 28 nov 2026 21:14" } });
  } finally {
    vi.useRealTimers();
  }
});

it("keeps Spanish upload results and their actions readable on a phone", async () => {
  await page.viewport(390, 844);
  setLocale("es-ES");
  const library = await mountLibrary(false, "dark");
  library.style.maxWidth = "358px";
  library.api.uploadImage = vi
    .fn()
    .mockResolvedValueOnce({
      image: { ...card, id: "small", width: 120, height: 90 },
      created: true,
    })
    .mockRejectedValueOnce({ code: "image.invalid_file" });
  const transfer = new DataTransfer();
  transfer.items.add(new File(["photo"], "small.png", { type: "image/png" }));
  transfer.items.add(new File(["broken"], "broken.png", { type: "image/png" }));
  library.dispatchEvent(
    new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }),
  );
  const row = await vi.waitFor(() => {
    const found = library.shadowRoot!.querySelector("[data-test=upload-results] li");
    expect(found).not.toBeNull();
    return found!;
  });
  const text = measured(row.querySelector(".upload-result-note")!);
  const action = measured(row.querySelector("wt-button")!);
  expect(text.width).toBeGreaterThan(action.width);
  expect(action.top).toBeGreaterThanOrEqual(text.bottom);
  await vi.waitFor(() => {
    const dismiss = library.shadowRoot!.querySelector("[data-test=dismiss-upload]")!;
    expect(dismiss.textContent?.trim()).toBe("Descartar");
    const label = document.createRange();
    label.selectNodeContents(dismiss);
    expect(label.getClientRects()).toHaveLength(1);
  });
});

it("fits the desktop photo editor to its contents with the photo and fields side by side", async () => {
  await page.viewport(1440, 900);
  const library = await mountLibrary(false, "light");
  expect(library.shadowRoot!.querySelector("[data-test=take-photo]")).toBeNull();
  const { dialog } = await openEditor(library);
  const box = measured(dialog);
  const photo = measured(library.shadowRoot!.querySelector("[data-test=preview]")!);
  const names = measured(library.shadowRoot!.querySelector("wt-input[name=name-es]")!);
  expect(box.width).toBeCloseTo(760, 0);
  expect(box.height).toBeLessThan(650);
  expect(photo.right).toBeLessThan(names.left);
});

it("fits the Spanish framing action on one line in the desktop editor", async () => {
  setLocale("es-ES");
  await page.viewport(1440, 900);
  const library = await mountLibrary(false, "light");
  const { modal } = await openEditor(library);
  const adjust = modal.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=adjust-framing]",
  )!;
  adjust.style.fontFamily = "monospace";
  adjust.style.fontSize = "16px";
  const button = measured(adjust.shadowRoot!.querySelector("button")!);
  const label = document.createRange();
  label.selectNodeContents(adjust);
  const lines = [...label.getClientRects()].filter((rect) => rect.width > 0);
  expect(new Set(lines.map((line) => line.top)).size).toBe(1);
  for (const line of lines) {
    expect(line.left).toBeGreaterThan(button.left);
    expect(line.right).toBeLessThan(button.right);
  }
});

it("shows the upload date in the Dashboard language in Edit photo", async () => {
  vi.setSystemTime(new Date(2026, 8, 13, 12));
  try {
    const library = await mountLibrary(false, "light");
    const { modal } = await openEditor(library);
    const details = modal.querySelector(".photo-details")!;
    expect(details.textContent).toContain("Uploaded Yesterday");
    setLocale("es-ES");
    await library.updateComplete;
    expect(details.textContent).toContain("Subida: Ayer");
  } finally {
    vi.useRealTimers();
  }
});

for (const theme of ["light", "dark"] as const) {
  it(`fits the photo editor's fields inside it on a 320px-wide phone, with nothing to scroll sideways (${theme})`, async () => {
    await page.viewport(320, 700);
    expect(window.innerWidth).toBe(320);
    const library = await mountLibrary(false, theme);
    const { modal, dialog: dialogElement } = await openEditor(library);
    const dialog = measured(dialogElement);
    expect(dialog.left).toBe(0);
    expect(dialog.top).toBe(0);
    expect(dialog.right).toBe(320);
    expect(dialog.bottom).toBe(700);
    const photo = measured(library.shadowRoot!.querySelector("[data-test=preview]")!);
    expect(photo.left).toBeGreaterThanOrEqual(dialog.left + token(library, "--wt-space-4"));
    expect(photo.right).toBeLessThanOrEqual(dialog.right - token(library, "--wt-space-4"));

    const file = library.shadowRoot!.querySelector("wt-file-input[name=image-file]")!;
    const fileBox = measured(file);
    expect(fileBox.left).toBeGreaterThanOrEqual(dialog.left);
    expect(fileBox.right).toBeLessThanOrEqual(dialog.right);

    const names = [...library.shadowRoot!.querySelectorAll('wt-input[name^="name-"]')];
    expect(names).toHaveLength(2);
    for (const name of names) {
      const box = measured(name);
      expect(box.left).toBeGreaterThanOrEqual(dialog.left);
      expect(box.right).toBeLessThanOrEqual(dialog.right);
    }

    const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
    expect(body.clientWidth).toBeGreaterThan(0);
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    body.scrollTop = body.scrollHeight;
    expect(body.scrollTop).toBeGreaterThan(0);
    const save = measured(modal.querySelector("[data-test=save]")!);
    expect(save.top).toBeGreaterThanOrEqual(measured(body).bottom);
    expect(save.bottom).toBeLessThanOrEqual(dialog.bottom);
  });
}

const card = {
  filename: "one.jpg",
  sourceFilename: "one.jpg",
  originalFilename: null,
  names: { es: "Pan de pueblo con semillas", en: "Country bread with seeds" },
  createdAt: "2026-09-12T12:00:00Z",
  updatedAt: "2026-09-12T12:00:00Z",
  framing: { x: 5000, y: 5000, zoom: 100 },
  width: 1200,
  height: 900,
  usageCount: 0,
};

async function mountLibrary(picker: boolean, theme: "light" | "dark") {
  await mountThemed("<div></div>", theme);
  const library = document.createElement("dashboard-image-library");
  library.picker = picker;
  library.api = {
    listImages: vi.fn().mockResolvedValue({
      images: [1, 2, 3, 4, 5, 6].map((n) => ({ ...card, id: `image-${n}` })),
      total: 6,
    }),
  } as unknown as ImageApi;
  host.append(library);
  await library.updateComplete;
  await vi.waitFor(() => expect(library.shadowRoot!.querySelectorAll("article")).toHaveLength(6));
  return library;
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

function token(element: Element, name: string): number {
  const value = parseFloat(getComputedStyle(element).getPropertyValue(name));
  expect(value, name).toBeGreaterThan(0);
  return value;
}

for (const locale of ["en-GB", "es-ES"] as const) {
  for (const picker of [false, true]) {
    for (const theme of ["light", "dark"] as const) {
      it(`keeps each image's name and menu inside its card from 300 to 1240px and at each column count's narrowest card, with full-width Use image below them in the picker (${locale}, ${picker ? "picker" : "library"}, ${theme})`, async () => {
        setLocale(locale);
        await page.viewport(1280, 800);
        const library = await mountLibrary(picker, theme);
        const grid = library.shadowRoot!.querySelector(".grid")!;
        const narrowestCard = token(library, "--wt-tap-min") * 6;
        const gap = token(library, "--wt-space-4");
        host.style.width = "1000px";
        await frame();
        const hostBeyondGrid = 1000 - measured(grid).width;

        // A sweep in 20px steps; then, for one to four columns, the host width at which the grid
        // is exactly that many narrowest cards and their gaps wide, and (from two columns) 1px
        // less, where the grid must hold one column fewer.
        const widths: { width: number; columns?: number; narrowest?: boolean }[] = [];
        for (let width = 300; width <= 1240; width += 20) widths.push({ width });
        for (let columns = 1; picker && columns <= 4; columns++) {
          const width = columns * narrowestCard + (columns - 1) * gap + hostBeyondGrid;
          widths.push({ width, columns, narrowest: true });
          if (columns > 1) widths.push({ width: width - 1, columns: columns - 1 });
        }
        for (const { width, columns, narrowest } of widths) {
          host.style.width = `${width}px`;
          await frame();
          const articles = [...library.shadowRoot!.querySelectorAll("article")];
          if (columns !== undefined) {
            const lefts = new Set(articles.map((article) => Math.round(measured(article).left)));
            expect(lefts.size, `${width}px: columns`).toBe(columns);
          }
          for (const article of articles) {
            const box = measured(article);
            if (narrowest) {
              expect(
                Math.abs(box.width - narrowestCard),
                `${width}px: card ${box.width}px is not the narrowest`,
              ).toBeLessThan(1);
            }
            const id = article.getAttribute("data-image")!;
            const menu = article.querySelector("wt-row-actions")!;
            await menu.updateComplete;
            const trigger = measured(menu.shadowRoot!.querySelector("button")!);
            const title = measured(article.querySelector("h2")!);
            expect(title.left, `${width}px: name outside card`).toBeGreaterThanOrEqual(box.left);
            expect(title.right, `${width}px: name beyond menu`).toBeLessThanOrEqual(trigger.left);
            expect(trigger.right, `${width}px: menu outside card`).toBeLessThanOrEqual(box.right);
            expect(trigger.width, `${width}px: menu tap target`).toBeGreaterThanOrEqual(
              token(library, "--wt-tap-min"),
            );
            expect(article.querySelector(".chip")).toBeNull();
            if (picker) {
              const use = measured(article.querySelector(`[data-test=select-${id}]`)!);
              expect(use.top, `${width}px: Use image not below menu`).toBeGreaterThanOrEqual(
                trigger.bottom,
              );
              expect(use.width, `${width}px: Use image not full width`).toBeCloseTo(
                measured(article.querySelector(".thumb")!).width,
                0,
              );
              expect(use.left, `${width}px: Use image outside its card`).toBeGreaterThanOrEqual(
                box.left,
              );
              expect(use.right, `${width}px: Use image outside its card`).toBeLessThanOrEqual(
                box.right,
              );
            }
          }
        }
      });
    }
  }
}

for (const locale of ["en-GB", "es-ES"] as const) {
  for (const picker of [false, true]) {
    for (const theme of ["light", "dark"] as const) {
      it(`keeps Edit and Delete reachable inside the tile menu (${locale}, ${picker ? "picker" : "library"}, ${theme})`, async () => {
        setLocale(locale);
        await page.viewport(1280, 800);
        const library = await mountLibrary(picker, theme);
        for (let width = 300; width <= 1240; width += 20) {
          host.style.width = `${width}px`;
          await frame();
          for (const article of library.shadowRoot!.querySelectorAll("article")) {
            const menu = article.querySelector("wt-row-actions")!;
            await menu.updateComplete;
            menu.show();
            const popup = measured(menu.shadowRoot!.querySelector("[popover]")!);
            const id = article.getAttribute("data-image")!;
            const edit = measured(menu.querySelector(`[data-test=edit-${id}]`)!);
            const remove = measured(menu.querySelector(`[data-test=delete-${id}]`)!);
            expect(remove.top).toBeGreaterThanOrEqual(edit.bottom);
            for (const action of [edit, remove]) {
              expect(action.left).toBeGreaterThanOrEqual(popup.left);
              expect(action.right).toBeLessThanOrEqual(popup.right);
              expect(action.height).toBeGreaterThanOrEqual(token(library, "--wt-tap-min"));
            }
            expect(popup.left).toBeGreaterThanOrEqual(0);
            expect(popup.right).toBeLessThanOrEqual(window.innerWidth);
            menu.hide();
          }
        }
      });
    }
  }
}

for (const theme of ["light", "dark"] as const) {
  it(`gives the search box the free width of the filter row beside the dropdowns on a wide screen (${theme})`, async () => {
    await page.viewport(1280, 800);
    const library = await mountLibrary(false, theme);
    host.style.width = "1000px";
    await frame();
    const row = measured(library.shadowRoot!.querySelector(".filters")!);
    const search = measured(library.shadowRoot!.querySelector("wt-input[name=image-search]")!);
    const selects = [...library.shadowRoot!.querySelectorAll(".filters wt-combobox")].map(measured);
    for (const select of selects) expect(Math.abs(select.bottom - search.bottom)).toBeLessThan(1);
    expect(search.width).toBeGreaterThanOrEqual(token(library, "--wt-tap-min") * 8);
    const last = selects.at(-1)!;
    expect(row.right - last.right).toBeLessThan(1);
  });

  it(`gives the search box a line of its own, full width, on a phone (${theme})`, async () => {
    await page.viewport(390, 800);
    const library = await mountLibrary(false, theme);
    await frame();
    const row = measured(library.shadowRoot!.querySelector(".filters")!);
    const search = measured(library.shadowRoot!.querySelector("wt-input[name=image-search]")!);
    expect(search.width).toBeCloseTo(row.width, 0);
    expect(row.right).toBeLessThanOrEqual(window.innerWidth);
    const show = measured(library.shadowRoot!.querySelector("wt-combobox[name=image-show]")!);
    const sort = measured(library.shadowRoot!.querySelector("wt-combobox[name=image-sort]")!);
    expect(show.top).toBeGreaterThanOrEqual(search.bottom);
    expect(show.top).toBeCloseTo(sort.top, 0);
    expect(show.width).toBeCloseTo(sort.width, 0);
    expect(show.right).toBeLessThan(sort.left);
    expect(sort.right).toBeLessThanOrEqual(row.right);
    const columns = new Set(
      [...library.shadowRoot!.querySelectorAll("article")].map((card) => measured(card).left),
    );
    expect(columns.size).toBe(2);
  });

  it(`never draws a card wider than a library narrower than the usual card (${theme})`, async () => {
    await page.viewport(320, 700);
    const library = await mountLibrary(false, theme);
    host.style.width = "200px";
    await frame();
    const grid = measured(library.shadowRoot!.querySelector(".grid")!);
    for (const article of library.shadowRoot!.querySelectorAll("article")) {
      expect(measured(article).right).toBeLessThanOrEqual(grid.right);
    }
  });
}

const uses = [
  { kind: "product", id: "toast", menuId: "menu", name: "Toast", active: true },
  {
    kind: "product",
    id: "old",
    menuId: "menu",
    name: "Old country toast with seeds",
    active: false,
  },
  {
    kind: "variant",
    id: "large",
    menuId: "menu",
    name: "Large",
    active: true,
  },
  { kind: "section", id: "breads", internalName: "Breads (internal)", ownerMenuId: "lunch" },
  { kind: "menu_version", id: "v1", menuId: "lunch", menuName: "Weekday lunch", number: 3 },
];

/** A PNG of the given size, so the preview is measured with a photo that has loaded. */
function photo(width: number, height: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "rgb(200 120 40)";
  context.fillRect(0, 0, width, height);
  return canvas.toDataURL("image/png");
}

async function openPreview(
  theme: "light" | "dark",
  shown: typeof uses = uses,
  size = { width: 900, height: 400 },
) {
  const library = await mountLibrary(false, theme);
  Object.assign(library.api, {
    getImage: vi.fn().mockResolvedValue({ image: { ...card, id: "image-1" }, uses: shown }),
  });
  library.shadowRoot!.querySelector<HTMLElement>("[data-test=preview-image-1]")!.click();
  await vi.waitFor(() =>
    expect(library.shadowRoot!.querySelectorAll("wt-modal .uses li a")).toHaveLength(shown.length),
  );
  const modal = library.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  const dialog = modal.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  const image = modal.querySelector<HTMLImageElement>(".viewer img")!;
  image.src = photo(size.width, size.height);
  await image.decode();
  expect(image.naturalWidth).toBe(size.width);
  expect(image.naturalHeight).toBe(size.height);
  await frame();
  return {
    library,
    dialog: measured(dialog),
    body: modal.shadowRoot!.querySelector<HTMLElement>(".body")!,
    photo: measured(image),
    list: measured(modal.querySelector(".uses")!),
    links: [...modal.querySelectorAll(".uses li a")].map(measured),
  };
}

for (const theme of ["light", "dark"] as const) {
  it(`shows the preview's photo beside its list of uses on a laptop screen (${theme})`, async () => {
    await page.viewport(1280, 800);
    const { dialog, photo, list } = await openPreview(theme);
    expect(photo.right).toBeLessThanOrEqual(list.left);
    expect(photo.top).toBeLessThan(list.bottom);
    expect(list.top).toBeLessThan(photo.bottom);
    expect(photo.left).toBeGreaterThanOrEqual(dialog.left);
    expect(list.right).toBeLessThanOrEqual(dialog.right);
  });

  it(`stacks the preview's photo above its list of uses on a phone, both whole and easy to tap (${theme})`, async () => {
    await page.viewport(390, 800);
    const { library, dialog, body, photo, list, links } = await openPreview(theme);
    expect(photo.bottom).toBeLessThanOrEqual(list.top);
    for (const box of [photo, list]) {
      expect(box.left).toBeGreaterThanOrEqual(dialog.left);
      expect(box.right).toBeLessThanOrEqual(dialog.right);
    }
    expect(body.clientWidth).toBeGreaterThan(0);
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    const tapMin = token(library, "--wt-tap-min");
    for (const link of links) {
      expect(link.height).toBeGreaterThanOrEqual(tapMin);
      expect(link.right).toBeLessThanOrEqual(dialog.right);
    }
  });
}

/** A product name with no space or hyphen anywhere, so nothing in it offers a line break. */
const unbroken = {
  kind: "product",
  id: "long",
  menuId: "menu",
  name: "Tostadadepanrusticoconsemillasyaceitedeoliva",
  active: true,
};

for (const theme of ["light", "dark"] as const) {
  it(`wraps a use whose name has no break in it inside the preview on a 320px-wide phone, with nothing to scroll sideways (${theme})`, async () => {
    await page.viewport(320, 700);
    const { library, dialog, body, list, links } = await openPreview(theme, [unbroken, ...uses]);
    expect(body.clientWidth).toBeGreaterThan(0);
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    const tapMin = token(library, "--wt-tap-min");
    for (const link of links) {
      expect(link.height).toBeGreaterThanOrEqual(tapMin);
      expect(link.left).toBeGreaterThanOrEqual(list.left);
      expect(link.right).toBeLessThanOrEqual(list.right);
      expect(link.right).toBeLessThanOrEqual(dialog.right);
    }
  });

  it(`wraps a use whose name has no break in it inside the delete dialog on a 320px-wide phone, with nothing to scroll sideways (${theme})`, async () => {
    await page.viewport(320, 700);
    const library = await mountLibrary(false, theme);
    Object.assign(library.api, {
      getImage: vi.fn().mockResolvedValue({ image: { ...card, id: "image-1" }, uses: [unbroken] }),
    });
    library.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-image-1]")!.click();
    const sharedDialog = () => library.shadowRoot!.querySelector("wt-delete-dialog");
    await expect.poll(() => sharedDialog()?.querySelector("li a")).toBeTruthy();
    const modal = sharedDialog()!.shadowRoot!.querySelector("wt-modal")!;
    await modal.updateComplete;
    const dialogElement = modal.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
    await vi.waitFor(() => expect(dialogElement.open).toBe(true));
    await frame();
    const dialog = measured(dialogElement);
    const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
    expect(body.clientWidth).toBeGreaterThan(0);
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    const list = measured(sharedDialog()!.querySelector("ul")!);
    const link = measured(sharedDialog()!.querySelector("li a")!);
    expect(link.right).toBeLessThanOrEqual(list.right);
    expect(link.right).toBeLessThanOrEqual(dialog.right);
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const [viewport, shape, size, capped] of [
    [{ width: 1280, height: 800 }, "landscape", { width: 900, height: 400 }, false],
    [{ width: 1280, height: 800 }, "portrait", { width: 600, height: 800 }, true],
    [{ width: 390, height: 800 }, "landscape", { width: 900, height: 400 }, false],
    [{ width: 390, height: 800 }, "portrait", { width: 600, height: 800 }, false],
  ] as const) {
    it(`draws a ${shape} photo whole in the preview at its own proportions, inside the dialog, at ${viewport.width}px (${theme})`, async () => {
      await page.viewport(viewport.width, viewport.height);
      const { library, dialog, photo } = await openPreview(theme, uses, size);
      const image = library.shadowRoot!.querySelector(".viewer img")!;
      expect(getComputedStyle(image).objectFit).toBe("contain");
      const ratio = size.width / size.height;
      if (capped) expect(photo.height).toBeCloseTo(viewport.height * 0.6, 0);
      expect(photo.width / photo.height).toBeCloseTo(ratio, 2);
      expect(photo.left).toBeGreaterThanOrEqual(dialog.left);
      expect(photo.right).toBeLessThanOrEqual(dialog.right);
      expect(photo.top).toBeGreaterThanOrEqual(dialog.top);
      expect(photo.bottom).toBeLessThanOrEqual(dialog.bottom);
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  it(`draws a portrait photo at the preview's height cap with no band beside it, the list of uses taking the rest of the row, at 1280px (${theme})`, async () => {
    await page.viewport(1280, 800);
    const size = { width: 600, height: 800 };
    const { library, photo, list } = await openPreview(theme, uses, size);
    expect(photo.height).toBeCloseTo(800 * 0.6, 0);
    const drawnWidth = photo.height * (size.width / size.height);
    expect(Math.abs(photo.width - drawnWidth)).toBeLessThan(1);
    const gap = token(library, "--wt-space-4");
    expect(Math.abs(list.left - (photo.right + gap))).toBeLessThan(1);
    const viewer = measured(library.shadowRoot!.querySelector(".viewer")!);
    expect(Math.abs(viewer.right - list.right)).toBeLessThan(1);
  });
}

it("drops the previous photo's proportions when the preview's next photo fails to load, and takes the next photo's when it loads", async () => {
  await page.viewport(1280, 800);
  const { library } = await openPreview("light", uses, { width: 200, height: 1600 });
  const image = library.shadowRoot!.querySelector<HTMLImageElement>(".viewer img")!;
  const list = library.shadowRoot!.querySelector(".viewer .uses")!;
  const tapMin = token(library, "--wt-tap-min");
  expect(getComputedStyle(image).maxWidth).toBe("60px");
  expect(getComputedStyle(list).flexBasis).toBe(`${tapMin * 12 - 60}px`);
  const failed = new Promise((resolve) => image.addEventListener("error", resolve, { once: true }));
  image.src = "data:image/png;base64,bm90IGEgcGhvdG8=";
  await failed;
  expect(getComputedStyle(image).maxWidth).toBe("none");
  expect(getComputedStyle(list).flex).toBe(`2 1 ${tapMin * 5}px`);
  image.src = photo(900, 400);
  await image.decode();
  await frame();
  expect(getComputedStyle(image).maxWidth).toBe("1080px");
  expect(getComputedStyle(list).flexBasis).toBe(`${tapMin * 5}px`);
});

for (const theme of ["light", "dark"] as const) {
  it(`stacks a very tall portrait photo above its list of uses on a phone (${theme})`, async () => {
    await page.viewport(390, 800);
    const { photo, list } = await openPreview(theme, uses, { width: 200, height: 1600 });
    expect(photo.bottom).toBeLessThanOrEqual(list.top);
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const [shape, size] of [
    ["very tall portrait", { width: 200, height: 1600 }],
    ["portrait", { width: 600, height: 800 }],
    ["landscape", { width: 900, height: 400 }],
  ] as const) {
    it(`puts a ${shape} photo beside its list of uses exactly where the preview is 12 tap widths plus the gap wide, at two window heights (${theme})`, async () => {
      await page.viewport(1280, 800);
      const { library } = await openPreview(theme, uses, size);
      const viewer = library.shadowRoot!.querySelector<HTMLElement>(".viewer")!;
      const image = viewer.querySelector("img")!;
      const usesList = viewer.querySelector(".uses")!;
      const tapMin = token(library, "--wt-tap-min");
      const gap = token(library, "--wt-space-4");
      const threshold = tapMin * 7 + tapMin * 5 + gap;
      for (const height of [800, 500]) {
        await page.viewport(1280, height);
        viewer.style.width = `${threshold}px`;
        await frame();
        let photo = measured(image);
        let list = measured(usesList);
        expect(photo.right, `${height}px high: beside`).toBeLessThanOrEqual(list.left);
        expect(list.top, `${height}px high: beside`).toBeLessThan(photo.bottom);
        const ratio = size.width / size.height;
        const expectedWidth = Math.min(height * 0.6 * ratio, tapMin * 7);
        expect(Math.abs(photo.width - expectedWidth), `${height}px high: photo width`).toBeLessThan(
          1,
        );
        expect(
          Math.abs(photo.height - expectedWidth / ratio),
          `${height}px high: photo height`,
        ).toBeLessThan(1);
        expect(Math.abs(photo.width / photo.height - size.width / size.height)).toBeLessThan(0.01);
        expect(Math.abs(list.left - (photo.right + gap)), `${height}px high: band`).toBeLessThan(1);
        expect(Math.abs(measured(viewer).right - list.right)).toBeLessThan(1);

        viewer.style.width = `${threshold - 1}px`;
        await frame();
        photo = measured(image);
        list = measured(usesList);
        expect(photo.bottom, `${height}px high: stacked`).toBeLessThanOrEqual(list.top);
      }
    });
  }
}

const tall = { width: 200, height: 1600 };

for (const theme of ["light", "dark"] as const) {
  for (const [shape, size] of [
    ["very tall portrait", tall],
    ["portrait", { width: 600, height: 800 }],
  ] as const) {
    it(`draws a ${shape} photo at most 40% of the window high, at its own proportions and centred, above its list of uses at 390px (${theme})`, async () => {
      await page.viewport(390, 800);
      const { library, photo, list } = await openPreview(theme, uses, size);
      expect(photo.bottom).toBeLessThanOrEqual(list.top);
      expect(photo.height).toBeLessThanOrEqual(window.innerHeight * 0.4 + 0.5);
      expect(photo.width / photo.height).toBeCloseTo(size.width / size.height, 2);
      const viewer = measured(library.shadowRoot!.querySelector(".viewer")!);
      expect(
        Math.abs(photo.left + photo.width / 2 - (viewer.left + viewer.width / 2)),
      ).toBeLessThan(1);
    });
  }

  it(`draws a landscape photo across the whole row above its list of uses at 390px (${theme})`, async () => {
    await page.viewport(390, 800);
    const size = { width: 900, height: 400 };
    const { library, photo, list } = await openPreview(theme, uses, size);
    expect(photo.bottom).toBeLessThanOrEqual(list.top);
    const viewer = measured(library.shadowRoot!.querySelector(".viewer")!);
    expect(Math.abs(photo.width - viewer.width)).toBeLessThan(1);
    expect(photo.width / photo.height).toBeCloseTo(size.width / size.height, 2);
  });

  for (const [width, height] of [
    [360, 560],
    [390, 800],
  ] as const) {
    it(`on a phone the photo takes at most 40% of the window's height, so the list's heading and its first use show below a very tall photo without scrolling, at ${width}×${height} (${theme})`, async () => {
      await page.viewport(width, height);
      const { library, body, photo } = await openPreview(theme, uses, tall);
      const modal = library.shadowRoot!.querySelector("wt-modal")!;
      const visible = body.getBoundingClientRect();
      expect(body.scrollTop).toBe(0);
      expect(photo.height).toBeLessThanOrEqual(height * 0.4 + 0.5);
      for (const element of [
        modal.querySelector("#uses-heading")!,
        modal.querySelector(".uses li a")!,
      ]) {
        const box = measured(element);
        expect(box.top, element.tagName).toBeGreaterThanOrEqual(visible.top);
        expect(box.bottom, element.tagName).toBeLessThanOrEqual(visible.bottom);
        expect(box.left, element.tagName).toBeGreaterThanOrEqual(visible.left);
        expect(box.right, element.tagName).toBeLessThanOrEqual(visible.right);
      }
    });
  }

  it(`lowers a very tall photo's height cap from 60% to 40% of the window exactly where it moves from beside its list of uses to above it, at two window heights (${theme})`, async () => {
    await page.viewport(1280, 800);
    const { library } = await openPreview(theme, uses, tall);
    const viewer = library.shadowRoot!.querySelector<HTMLElement>(".viewer")!;
    const image = viewer.querySelector("img")!;
    const usesList = viewer.querySelector(".uses")!;
    const tapMin = token(library, "--wt-tap-min");
    const gap = token(library, "--wt-space-4");
    const threshold = tapMin * 12 + gap;
    for (const height of [800, 500]) {
      await page.viewport(1280, height);
      viewer.style.width = `${threshold}px`;
      await frame();
      let photo = measured(image);
      expect(photo.right, `${height}px high: beside`).toBeLessThanOrEqual(measured(usesList).left);
      expect(Math.abs(photo.height - height * 0.6), `${height}px high: 60% cap`).toBeLessThan(1);

      viewer.style.width = `${threshold - 1}px`;
      await frame();
      photo = measured(image);
      expect(photo.bottom, `${height}px high: stacked`).toBeLessThanOrEqual(measured(usesList).top);
      expect(photo.height, `${height}px high: 40% cap`).toBeLessThanOrEqual(height * 0.4 + 0.5);
      expect(photo.width / photo.height).toBeCloseTo(tall.width / tall.height, 2);
    }
  });
}
