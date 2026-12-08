import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import "../index.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
type Field = HTMLElement & {
  updateComplete: Promise<unknown>;
  files: File[];
  multiple: boolean;
  disabled: boolean;
  error: string;
};
const photo = (name = "patatas-bravas.png") => new File(["photo"], name, { type: "image/png" });
async function setup() {
  const el = (await mount(
    '<wt-file-input name="photo" label="Photo" required hint="JPEG, PNG or WebP"></wt-file-input>',
  )) as Field;
  expect(el.shadowRoot?.querySelector("input[type=file]")).toBeInstanceOf(HTMLInputElement);
  return el;
}
const input = (el: Field) => el.shadowRoot!.querySelector<HTMLInputElement>("input")!;
function data(files: File[]) {
  const d = new DataTransfer();
  files.forEach((f) => d.items.add(f));
  return d;
}
function choose(el: Field, files: File[]) {
  input(el).files = data(files).files;
  input(el).dispatchEvent(new Event("change", { bubbles: true, composed: true }));
}
function drag(el: Field, type: string, files: File[]) {
  const e = new DragEvent(type, {
    bubbles: true,
    composed: true,
    cancelable: true,
    dataTransfer: data(files),
  });
  input(el).dispatchEvent(e);
  return e;
}
const fontCopy = {
  drop: "Drop a file here or",
  choose: "Choose file",
  replace: "Choose another file",
  previewAlt: "",
};
const font = () => new File(["wOF2"], "house-serif.woff2", { type: "font/woff2" });
async function fontField() {
  const el = (await mount(
    '<wt-file-input compact name="headingFontFile" label="Upload a heading font" accept=".woff2,font/woff2"></wt-file-input>',
  )) as Field;
  Object.assign(el, { copy: fontCopy, hint: "WOFF2, up to 262 kB" });
  await el.updateComplete;
  return el;
}
const prompt = (el: Field) =>
  el.shadowRoot!.querySelector(".content")!.textContent!.replace(/\s+/g, " ").trim();

test("chooser emits one composed file change, consumes the native event, and permits reselection", async () => {
  const el = await setup();
  const f = photo();
  const changes = vi.fn();
  const native = vi.fn();
  host.addEventListener("wt-change", changes);
  host.addEventListener("change", native);
  choose(el, [f]);
  await el.updateComplete;
  expect(changes).toHaveBeenCalledTimes(1);
  const e = changes.mock.calls[0]![0];
  expect(e.detail).toEqual({ files: [f] });
  expect(e.bubbles).toBe(true);
  expect(e.composed).toBe(true);
  expect(native).not.toHaveBeenCalled();
  const nativeInput = vi.fn();
  host.addEventListener("input", nativeInput);
  input(el).dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  expect(nativeInput).not.toHaveBeenCalled();
  expect(input(el).value).toBe("");
  choose(el, [f]);
  expect(changes).toHaveBeenCalledTimes(2);
  input(el).dispatchEvent(new Event("cancel", { bubbles: true }));
  expect(changes).toHaveBeenCalledTimes(2);
});
test("the trigger opens the hidden multiple chooser and receives its selections", async () => {
  const el = (await mount(`
    <wt-file-input name="photos" trigger multiple accept="image/png">
      <wt-button slot="trigger" variant="primary">Upload photos</wt-button>
    </wt-file-input>
  `)) as Field;
  const native = input(el);
  expect(native.hidden).toBe(true);
  host.style.setProperty("--wt-color-primary", "rgb(10, 20, 30)");
  const button = el.querySelector("wt-button")!.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(button).backgroundColor).toBe("rgb(10, 20, 30)");
  expect(native.multiple).toBe(true);
  expect(native.accept).toBe("image/png");
  const click = vi.spyOn(native, "click").mockImplementation(() => {});
  const changes = vi.fn();
  el.addEventListener("wt-change", changes);
  const trigger = page.getByRole("button", { name: "Upload photos" });
  await trigger.click();
  expect(click).toHaveBeenCalledOnce();
  await userEvent.keyboard("{Enter}");
  expect(click).toHaveBeenCalledTimes(2);
  const files = [photo(), photo("second.png")];
  choose(el, files);
  expect(changes).toHaveBeenCalledOnce();
  expect(changes.mock.calls[0]![0].detail.files).toEqual(files);
  el.disabled = true;
  await el.updateComplete;
  el.querySelector<HTMLElement>("[slot=trigger]")!.click();
  expect(click).toHaveBeenCalledTimes(2);
  expect(native.disabled).toBe(true);
});

test("forwards the camera setting to the native chooser only when requested", async () => {
  const el = (await mount(
    '<wt-file-input trigger capture="environment"></wt-file-input>',
  )) as Field;
  expect(input(el).getAttribute("capture")).toBe("environment");
  expect(input(el).multiple).toBe(false);
  el.removeAttribute("capture");
  await el.updateComplete;
  expect(input(el).hasAttribute("capture")).toBe(false);
});

test.each([false, true])(
  "drop keeps the permitted number of files (multiple=%s) and prevents navigation",
  async (multiple) => {
    const el = await setup();
    el.multiple = multiple;
    await el.updateComplete;
    const files = [photo(), photo("second.png")];
    const changed = vi.fn();
    const escaped = vi.fn();
    host.addEventListener("wt-change", changed);
    host.addEventListener("drop", escaped);
    const e = drag(el, "drop", files);
    await el.updateComplete;
    expect(e.defaultPrevented).toBe(true);
    expect(escaped).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledOnce();
    expect(changed.mock.calls[0]![0].detail.files).toEqual(multiple ? files : files.slice(0, 1));
    expect(input(el).multiple).toBe(multiple);
  },
);
test("multiple chooser keeps every selected file and empty selection clears without inventing a file", async () => {
  const el = await setup();
  el.multiple = true;
  await el.updateComplete;
  const files = [photo(), photo("second.png")];
  choose(el, files);
  await el.updateComplete;
  expect(el.files).toEqual(files);
  expect(el.shadowRoot!.textContent).toContain("second.png");
  choose(el, []);
  await el.updateComplete;
  expect(el.files).toEqual([]);
});
test("disabled fields ignore both chooser and drop without a file change", async () => {
  const el = await setup();
  const changes = vi.fn();
  el.addEventListener("wt-change", changes);
  el.disabled = true;
  await el.updateComplete;
  choose(el, [photo()]);
  drag(el, "drop", [photo()]);
  expect(input(el).disabled).toBe(true);
  expect(el.files).toEqual([]);
  expect(changes).not.toHaveBeenCalled();
});
test("nested file drags stay marked until the last leave; text drags do not mark or select", async () => {
  const el = await setup();
  const f = photo();
  drag(el, "dragenter", [f]);
  drag(el, "dragenter", [f]);
  drag(el, "dragleave", [f]);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-dragging]")).not.toBeNull();
  expect(drag(el, "dragover", [f]).defaultPrevented).toBe(true);
  drag(el, "dragleave", [f]);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-dragging]")).toBeNull();
  const text = new DataTransfer();
  text.setData("text/plain", "bread");
  input(el).dispatchEvent(new DragEvent("dragenter", { bubbles: true, dataTransfer: text }));
  input(el).dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: text }));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-dragging]")).toBeNull();
  expect(el.files).toEqual([]);
});
test("controlled replacement and disconnect release preview URLs, reconnect recreates them without events", async () => {
  const el = await setup();
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const changes = vi.fn();
  el.addEventListener("wt-change", changes);
  el.files = [photo()];
  await el.updateComplete;
  const first = el.shadowRoot!.querySelector("img")!.src;
  expect(first.startsWith("blob:")).toBe(true);
  expect(el.shadowRoot!.textContent).toContain("patatas-bravas.png");
  el.files = [photo("other.png")];
  await el.updateComplete;
  expect(revoke).toHaveBeenCalledWith(first);
  const second = el.shadowRoot!.querySelector("img")!.src;
  el.remove();
  expect(revoke).toHaveBeenCalledWith(second);
  host.append(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("img")!.src).not.toBe(second);
  el.files = [];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("img")).toBeNull();
  expect(changes).not.toHaveBeenCalled();
});
test("required, error, size, focus and field width paint from the field tokens", async () => {
  const el = await setup();
  host.style.setProperty("--wt-color-danger", "rgb(120, 20, 30)");
  host.style.setProperty("--wt-field-max-width", "260px");
  expect(getComputedStyle(el.shadowRoot!.querySelector("[data-required]")!).color).toBe(
    "rgb(120, 20, 30)",
  );
  expect(el.getBoundingClientRect().width).toBe(260);
  expect(input(el).getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(input(el).name).toBe("photo");
  expect(input(el).required).toBe(true);
  el.error = "Choose a photo.";
  await el.updateComplete;
  expect(input(el).getAttribute("aria-invalid")).toBe("true");
  expect(
    el.shadowRoot!.getElementById(input(el).getAttribute("aria-describedby")!.split(" ").at(-1)!)!
      .textContent,
  ).toBe("Choose a photo.");
  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(input(el));
  host.style.setProperty("--wt-color-field-fill", "rgb(10, 20, 30)");
  expect(getComputedStyle(el.shadowRoot!.querySelector("[part=field]")!).backgroundColor).toBe(
    "rgb(10, 20, 30)",
  );
});
test("drag highlighting reads the lifted-surface token", async () => {
  const el = await setup();
  host.style.setProperty("--wt-color-surface-lifted", "rgb(12, 34, 56)");
  drag(el, "dragenter", [photo()]);
  await el.updateComplete;
  expect(getComputedStyle(el.shadowRoot!.querySelector("[part=field]")!).backgroundColor).toBe(
    "rgb(12, 34, 56)",
  );
});

test("a queued file update after disconnect allocates no preview URL", async () => {
  const el = await setup();
  const create = vi.spyOn(URL, "createObjectURL");
  el.files = [photo()];
  el.remove();
  await el.updateComplete;
  expect(create).not.toHaveBeenCalled();
});
test("file sizes are written by the shared size format in the selected locale", async () => {
  const el = await setup();
  el.files = [photo()];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".size")!.textContent).toBe("1 kB");
  Object.assign(el, {
    locale: "es",
    files: [new File([new Uint8Array(3_100_000)], "large.png", { type: "image/png" })],
  });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".size")!.textContent).toBe("3 MB");
  const huge = new File([], "huge.mp4", { type: "video/mp4" });
  Object.defineProperty(huge, "size", { value: 1_800_000_000 });
  el.files = [huge];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".size")!.textContent).toBe("1,8 GB");
});

test("unnamed file controls retain an accessible chooser and show non-image sizes without a preview", async () => {
  const el = (await mount('<wt-file-input hint="Choose files"></wt-file-input>')) as Field;
  expect(input(el).getAttribute("aria-label")).toBe("Choose a file");
  expect(input(el).hasAttribute("name")).toBe(false);
  el.files = [new File([new Uint8Array(1500)], "invoice.pdf", { type: "application/pdf" })];
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain("invoice.pdf");
  expect(el.shadowRoot!.querySelector(".size")!.textContent).toBe("2 kB");
  expect(el.shadowRoot!.querySelector("img")).toBeNull();
  expect(input(el).getAttribute("aria-invalid")).toBe("false");
});

test.each([
  [999999, "1 MB"],
  [999949, "1 MB"],
  [499999, "500 kB"],
])("rounds %s bytes without a thousand-unit label", async (bytes, wanted) => {
  const el = await setup();
  el.files = [new File([new Uint8Array(bytes)], "photo.png", { type: "image/png" })];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".size")!.textContent).toBe(wanted);
});

test("the configuration export field prompts for any file and is described only by its error", async () => {
  const el = (await mount(
    '<wt-file-input name="configuration-export" label="Configuration export" required></wt-file-input>',
  )) as Field;
  Object.assign(el, {
    copy: {
      drop: "Drop a file here",
      choose: "Choose file",
      replace: "Choose another file",
      previewAlt: "Selected file preview",
    },
  });
  await el.updateComplete;
  expect(prompt(el)).toBe("Drop a file here Choose file");
  expect(input(el).hasAttribute("accept")).toBe(false);
  expect(input(el).hasAttribute("aria-describedby")).toBe(false);
  Object.assign(el, { error: "Choose a configuration export.", invalid: true });
  await el.updateComplete;
  expect(
    el.shadowRoot!.getElementById(input(el).getAttribute("aria-describedby")!)?.textContent,
  ).toBe("Choose a configuration export.");
});
test("an optional font upload is described by its format, then by its format and its refusal", async () => {
  const el = await fontField();
  expect(input(el).required).toBe(false);
  const described = () =>
    input(el)
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => el.shadowRoot!.getElementById(id)?.textContent);
  expect(described()).toEqual(["WOFF2, up to 262 kB"]);
  el.error = "This file must contain a single WOFF2 font. Your current font stays in use.";
  await el.updateComplete;
  expect(described()).toEqual([
    "WOFF2, up to 262 kB",
    "This file must contain a single WOFF2 font. Your current font stays in use.",
  ]);
});
test("a refused font paints the field label in the danger colour until the refusal is cleared", async () => {
  const el = await fontField();
  host.style.setProperty("--wt-color-danger", "rgb(120, 20, 30)");
  const label = () => getComputedStyle(el.shadowRoot!.querySelector(".field-label")!).color;
  expect(label()).not.toBe("rgb(120, 20, 30)");
  el.error = "This file must contain a single WOFF2 font. Your current font stays in use.";
  await el.updateComplete;
  expect(label()).toBe("rgb(120, 20, 30)");
  el.error = "";
  await el.updateComplete;
  expect(label()).not.toBe("rgb(120, 20, 30)");
});
test("a font upload keeps its prompt once a font is chosen, without naming the file", async () => {
  const el = await fontField();
  Object.assign(el, { copy: { ...fontCopy, choose: "Choose another file" }, files: [font()] });
  await el.updateComplete;
  expect(prompt(el)).toBe("Drop a file here or Choose another file WOFF2, up to 262 kB");
  expect(el.shadowRoot!.textContent).not.toContain("house-serif.woff2");
});
test("a font dragged over the field is taken by the field alone; dragged text is left to the page", async () => {
  const el = await fontField();
  const escaped = vi.fn();
  const changes = vi.fn();
  for (const type of ["dragenter", "dragover", "dragleave", "drop"])
    host.addEventListener(type, escaped);
  host.addEventListener("wt-change", changes);
  expect(drag(el, "dragenter", [font()]).defaultPrevented).toBe(true);
  expect(drag(el, "dragover", [font()]).defaultPrevented).toBe(true);
  drag(el, "dragleave", [font()]);
  expect(escaped).not.toHaveBeenCalled();
  const text = (type: string) => {
    const data = new DataTransfer();
    data.setData("text/plain", "House Serif");
    const e = new DragEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      dataTransfer: data,
    });
    input(el).dispatchEvent(e);
    return e;
  };
  expect(text("dragenter").defaultPrevented).toBe(false);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-dragging]")).toBeNull();
  expect(text("dragover").defaultPrevented).toBe(false);
  expect(text("drop").defaultPrevented).toBe(false);
  expect(escaped.mock.calls.map(([e]) => (e as Event).type)).toEqual([
    "dragenter",
    "dragover",
    "drop",
  ]);
  expect(changes).not.toHaveBeenCalled();
});
