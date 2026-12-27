import "./components/wt-row-actions.js";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, mount } from "./test-helpers.js";
import { registerPhoneActions } from "./open-on-phone.js";
import { saveFile } from "./save-file.js";
import { printEquipmentLabel } from "./print-label.js";
import "./components/wt-dialog.js";
import "./components/wt-button.js";
import "./components/wt-form-actions.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("diverts browser downloads and printing into one phone window and returns focus", async ({
  onTestFinished,
}) => {
  onTestFinished(
    registerPhoneActions(() => ({
      heading: "Open on your phone",
      network: "Same network",
      noAddress: "No address",
      close: "Close",
      error: "Failed",
      readHost: async () => "192.168.3.8",
    })),
  );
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
