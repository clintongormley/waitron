import jsQR from "jsqr";
import "./components/wt-row-actions.js";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, mount } from "./test-helpers.js";
import {
  capturePhoneLink,
  closePhoneWindow,
  openOnPhone,
  registerPhoneActions,
} from "./open-on-phone.js";
import { saveFile } from "./save-file.js";
import { printEquipmentLabel } from "./print-label.js";
import "./components/wt-dialog.js";
import "./components/wt-button.js";
import "./components/wt-form-actions.js";

const phone = {
  heading: "Open on your phone",
  network: "Same network",
  noAddress: "No address",
  close: "Close",
  error: "Failed",
  readHost: async () => "192.168.3.8",
};

afterEach(() => {
  closePhoneWindow();
  cleanup();
  vi.restoreAllMocks();
});

it("diverts browser downloads and printing into one phone window and returns focus", async ({
  onTestFinished,
}) => {
  onTestFinished(registerPhoneActions(() => phone));
  const action = await mount("<wt-button>Print label</wt-button>");
  action.shadowRoot!.querySelector("button")!.focus();
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const frames = document.querySelectorAll("iframe").length;
  printEquipmentLabel({ qr: "", code: "A", name: "Bar" }, vi.fn());
  expect(document.querySelectorAll("iframe")).toHaveLength(frames);
  saveFile(new Blob(), "file.txt");
  expect(click).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(document.querySelector("[data-phone-dialog] p")).toBeTruthy());
  const dialogs = document.querySelectorAll("[data-phone-dialog]");
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0]!.querySelector("p")!.textContent).toContain("192.168.3.8");
  expect(dialogs[0]!.querySelector('[role="img"]')!.getAttribute("aria-label")).toBe("Print label");
  await vi.waitFor(() => expect(document.activeElement).not.toBe(action));
  dialogs[0]!.querySelector("wt-button")!.click();
  await vi.waitFor(() => expect(dialogs[0]!.isConnected).toBe(false));
  await vi.waitFor(() => expect(document.activeElement).toBe(action));
  const menu = await mount('<wt-row-actions label="Actions for Ada"></wt-row-actions>');
  menu.shadowRoot!.querySelector<HTMLButtonElement>('[part="trigger"]')!.focus();
  saveFile(new Blob(), "file.txt");
  await vi.waitFor(() =>
    expect(
      document.querySelector('[data-phone-dialog] [role="img"]')?.getAttribute("aria-label"),
    ).toBe("Open on your phone"),
  );
  document.querySelector<HTMLElement>("[data-phone-dialog] wt-button")!.click();
});

function capture(target: Element, button = 0) {
  const type = button ? "auxclick" : "click";
  let diverted = false;
  target.addEventListener(
    type,
    (event) => {
      capturePhoneLink(event, phone);
      diverted = event.defaultPrevented;
      event.preventDefault();
    },
    { once: true },
  );
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button }));
  return diverted;
}

it.each([
  ['<a href="https://example.org/help" target="_blank"><b>Help</b></a>', 0],
  ['<a href="http://example.org/help" target="_blank"><b>Help</b></a>', 1],
] as const)("opens the linked page on the phone for %s", async (markup, button) => {
  const link = await mount(markup);
  expect(capture(link.querySelector("b")!, button)).toBe(true);
  const dialog = document.querySelector("[data-phone-dialog]")!;
  expect(dialog.querySelector("p")!.textContent).toBe(link.getAttribute("href"));
  expect(dialog.textContent).not.toContain(phone.network);
  expect(dialog.querySelector('[role="img"]')!.getAttribute("aria-label")).toBe("Help");
});

it.each([
  ['<a href="https://example.org/">Here</a>', 0],
  ['<a href="mailto:help@example.org" target="_blank">Email</a>', 0],
  ['<a href="https://example.org/" target="_blank">Menu</a>', 2],
  ['<input type="text">', 0],
] as const)("leaves %s to the browser", async (markup, button) => {
  expect(capture(await mount(markup), button)).toBe(false);
  expect(document.querySelector("[data-phone-dialog]")).toBeNull();
});

it.each(['<a href="/export" download>Export</a>', '<input type="file">'])(
  "offers the current page for %s",
  async (markup) => {
    expect(capture(await mount(markup))).toBe(true);
    const address = new URL(location.href);
    address.hostname = "192.168.3.8";
    address.hash = "";
    await vi.waitFor(() =>
      expect(document.querySelector("[data-phone-dialog] p")?.textContent).toBe(address.href),
    );
  },
);

it("keeps the page and filter but omits sign-in details and the fragment from the box address", async () => {
  const link = await mount(
    '<a href="/orders?day=1&login=a&purpose=b&token=c&recovery-pack=d#private" target="_blank" aria-label="Today">Orders</a>',
  );
  expect(capture(link)).toBe(true);
  const dialog = document.querySelector("[data-phone-dialog]")!;
  expect(dialog.querySelector("wt-spinner")).toBeTruthy();
  const address = new URL("/orders?day=1", location.href);
  address.hostname = "192.168.3.8";
  await vi.waitFor(() => expect(dialog.querySelector("p")?.textContent).toBe(address.href));
  expect(dialog.textContent).toContain(phone.network);
  expect(dialog.querySelector('[role="img"]')!.getAttribute("aria-label")).toBe("Today");
});

it("shows only the box origin beside the code when a short address is requested", async () => {
  const opener = await mount("<button data-box-address>Join</button>");
  const onClose = vi.fn();
  openOnPhone(
    { ...phone, shortAddress: true, onClose },
    opener,
    new URL("https://box.example.org/join?code=123"),
  );
  const dialog = document.querySelector("[data-phone-dialog]")!;
  expect(dialog.querySelector("p")!.textContent).toBe("https://box.example.org");
  expect(dialog.textContent).toContain(phone.network);
  const image = new Image();
  const svg = dialog.querySelector('[role="img"] svg')!;
  image.src = "data:image/svg+xml," + encodeURIComponent(svg.outerHTML);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 320;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, 320, 320);
  const pixels = context.getImageData(0, 0, 320, 320);
  expect(jsQR(pixels.data, pixels.width, pixels.height)?.data).toBe(
    "https://box.example.org/join?code=123",
  );
  await dialog.querySelector("wt-dialog")!.updateComplete;
  dialog.querySelector("wt-button")!.click();
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it.each([phone.noAddress, phone.error])(
  "reports %s instead of offering a broken address",
  async (error) => {
    const readHost = async () => {
      if (error === phone.error) throw new Error("offline");
      return null;
    };
    openOnPhone({ ...phone, readHost }, document.body, new URL(location.href));
    const dialog = document.querySelector("[data-phone-dialog]")!;
    await vi.waitFor(() => expect(dialog.querySelector("wt-form-actions")!.error).toBe(error));
    expect(dialog.querySelector('[role="img"], wt-spinner')).toBeNull();
  },
);
