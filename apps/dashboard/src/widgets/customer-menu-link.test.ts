import { registerIcons, type WtIcon } from "@waitron/ui";
import { render } from "lit";
import { expect, it, vi } from "vitest";
import { DASHBOARD_ICONS } from "../icons.js";
import {
  CustomerMenuSharing,
  customerMenuLink,
  customerMenuPublicUrl,
} from "./customer-menu-link.js";

it("combines the ready Cloud origin with the saved menu address", () => {
  const cloud = { status: "ready", origin: "https://menu.example.test" } as const;
  expect(customerMenuPublicUrl(cloud, "lunch")).toBe("https://menu.example.test/lunch");
  expect(customerMenuPublicUrl(cloud, null)).toBeUndefined();
  expect(customerMenuPublicUrl({ status: "remote_off" }, "lunch")).toBeUndefined();
});

it("draws the new-tab mark on a public menu link", async () => {
  registerIcons(DASHBOARD_ICONS);
  const host = document.createElement("div");
  document.body.append(host);
  try {
    render(customerMenuLink("https://menu.example.test/lunch"), host);
    const icon = host.querySelector<WtIcon>("a wt-icon")!;
    await icon.updateComplete;
    expect(icon.shadowRoot?.querySelector("path")?.getAttribute("d")).toBeTruthy();
  } finally {
    host.remove();
  }
});

it("shows the venue host and opens its secure root in a new tab", () => {
  const host = document.createElement("div");
  render(customerMenuLink("https://deli.example.test/"), host);
  const link = host.querySelector("a")!;
  expect(link.textContent?.trim()).toBe("deli.example.test");
  expect(link.href).toBe("https://deli.example.test/");
  expect(link.target).toBe("_blank");
});

it("names a venue root QR download after the venue", async () => {
  const host = document.createElement("wt-button");
  const sharing = new CustomerMenuSharing(host);
  const url = "https://deli.example.test/";
  sharing.setPublicUrl(url);
  const controls = document.createElement("div");
  await expect
    .poll(() => {
      render(sharing.qrControls(url, "North Deli"), controls);
      return controls.querySelector("img")?.src;
    })
    .toMatch(/^data:image\/png/);
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    controls.querySelector<HTMLElement>('[icon="download"]')!.click();
    const file = download.mock.contexts[0] as HTMLAnchorElement;
    expect(file.download).toBe("North Deli-qr.png");
    expect(file.href).toBe(controls.querySelector("img")!.src);
  } finally {
    download.mockRestore();
  }
});
