import { registerIcons, type WtIcon } from "@waitron/ui";
import { render } from "lit";
import { expect, it } from "vitest";
import { DASHBOARD_ICONS } from "../icons.js";
import { customerMenuLink, customerMenuPublicUrl } from "./customer-menu-link.js";

it("combines the ready Cloud origin with the saved menu address", () => {
  const cloud = { status: "ready", origin: "https://menu.example.test" } as const;
  expect(customerMenuPublicUrl(cloud, "lunch")).toBe("https://menu.example.test/menu/lunch");
  expect(customerMenuPublicUrl(cloud, "en", "es")).toBe("https://menu.example.test/carta/en");
  expect(customerMenuPublicUrl(cloud, null)).toBeUndefined();
  expect(customerMenuPublicUrl({ status: "remote_off" }, "lunch")).toBeUndefined();
});

it("draws the new-tab mark on a public menu link", async () => {
  registerIcons(DASHBOARD_ICONS);
  const host = document.createElement("div");
  document.body.append(host);
  try {
    render(customerMenuLink("https://menu.example.test/menu/lunch"), host);
    const icon = host.querySelector<WtIcon>("a wt-icon")!;
    await icon.updateComplete;
    expect(icon.shadowRoot?.querySelector("path")?.getAttribute("d")).toBeTruthy();
  } finally {
    host.remove();
  }
});
