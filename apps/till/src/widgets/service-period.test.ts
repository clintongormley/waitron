import { render } from "lit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MenuState } from "../api/client.js";
import { es } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
import { menuReason, serviceClosed, servicePeriod } from "./service-period.js";

const open: MenuState["service"] = {
  open: true,
  zoneOpen: true,
  periodName: "Lunch",
  periodOccurrenceKey: '["department","2026-10-12","Lunch","12:00"]',
  keepOpen: null,
  closedZoneName: null,
};

let host: HTMLElement;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  host.remove();
  setLocale("en");
});

function line(service: MenuState["service"], zoneName: string) {
  render(servicePeriod(service, "Kitchen", zoneName, { available: true } as never), host);
  return {
    text: host.textContent!.replace(/\s+/g, " ").trim(),
    zone: host.querySelector("[data-service-zone]")?.textContent ?? null,
  };
}

it("names a closed department beside its menu, and says nothing while it is open", () => {
  render(serviceClosed({ ...open, open: false }, "Kitchen"), host);
  expect(host.querySelector("[data-service-closed]")?.textContent.trim()).toBe(
    t("menu.department_closed").replace("{department}", "Kitchen"),
  );
  render(serviceClosed(open, "Kitchen"), host);
  expect(host.querySelector("[data-service-closed]")).toBeNull();
});

describe("servicePeriod's zone name", () => {
  it("shows the zone beside an open zone's line", () => {
    expect(line(open, "Dining room")).toEqual({ text: "Open Dining room", zone: "Dining room" });
  });

  it("names a closed zone once when the closed line already names it", () => {
    const closed = { ...open, zoneOpen: false, closedZoneName: "Dining room" };
    expect(line(closed, "Dining room")).toEqual({ text: "Dining room is closed.", zone: null });
    expect(line({ ...closed, closedZoneName: null }, "Dining room")).toEqual({
      text: "Dining room is closed.",
      zone: null,
    });
  });

  it("names a closed zone once in Spanish too", () => {
    setLocale("es");
    const closed = { ...open, zoneOpen: false, closedZoneName: null };
    expect(line(closed, "Dining room")).toEqual({
      text: es["menu.zone_closed"].replace("{zone}", "Dining room"),
      zone: null,
    });
  });

  it("keeps the zone's own name when the closed line names an enclosing zone", () => {
    const closed = { ...open, zoneOpen: false, closedZoneName: "Terrace" };
    expect(line(closed, "Dining room")).toEqual({
      text: "Terrace is closed. Dining room",
      zone: "Dining room",
    });
  });
});

it("offers one order only in a closed department with an eligible service and an order action", () => {
  const closed = {
    ...open,
    open: false,
    periodName: null,
    periodOccurrenceKey: null,
    closedOrder: { occurrenceKey: "today", mainMenuId: "breakfast", menuIds: ["breakfast"] },
  };
  let presses = 0;
  const proceed = () => presses++;
  const button = () => host.querySelector<HTMLElement>("wt-button:not([href])");
  render(menuReason(closed, "Kitchen", "Bar"), host);
  expect(button()).toBeNull();
  for (const service of [
    { ...closed, open: true },
    { ...closed, zoneOpen: false },
    { ...closed, hasPublishedMenu: false },
    { ...closed, closedOrder: { ...closed.closedOrder, menuIds: [] } },
    { ...open, open: false },
  ]) {
    render(menuReason(service, "Kitchen", "Bar", undefined, proceed), host);
    expect(button()).toBeNull();
  }
  const editor = { origin: "https://example.test", permissions: ["venue.configure"] };
  render(menuReason(closed, "Kitchen", "Bar", editor, proceed), host);
  expect(host.querySelector("wt-button[href]")).not.toBeNull();
  expect(button()?.textContent?.trim()).toBe("Continue anyway");
  button()!.click();
  expect(presses).toBe(1);
});
