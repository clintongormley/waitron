import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { profileList } from "./profile-list.js";

const host = document.createElement("div");
afterEach(() => {
  render(null, host);
  host.remove();
});

function show(readOnly: boolean) {
  setLocale("en");
  document.body.append(host);
  render(
    profileList(
      "d1",
      [
        {
          id: "busy",
          name: "Busy",
          colour: "orange",
          arrivals: { kind: "sittings", times: ["12:00"] },
        },
        {
          id: "quiet",
          name: "Quiet",
          colour: "teal",
          arrivals: { kind: "any", everyMinutes: 15, keptMinutes: 90, guestsPerTime: null },
        },
      ],
      readOnly,
      "/calendar?season=winter",
      false,
    ),
    host,
  );
}

const tab = "/venue-operations/department/d1/view/online-booking";

it("links each arrival summary and its edit menu to the same department profile", () => {
  show(false);
  const links = host.querySelectorAll("li > a");
  expect(links[0]?.textContent).toContain("Sittings");
  expect(links[1]?.textContent).toContain("Every 15 min");
  for (const [index, id] of ["busy", "quiet"].entries()) {
    const href = tab + "/profile/" + id;
    expect(links[index]?.getAttribute("href")).toBe(href);
    expect(host.querySelectorAll("wt-row-actions a")[index]?.getAttribute("href")).toBe(href);
  }
  expect([...host.querySelectorAll("wt-button")].map((button) => button.href)).toEqual([
    tab + "/new",
    "/calendar?season=winter",
  ]);
  expect(host.textContent).toContain("No booking hours are painted yet.");
});

it("keeps profiles readable without offering creation or edit menus", () => {
  show(true);
  expect(host.querySelector("li > a")?.getAttribute("href")).toBe(tab + "/profile/busy");
  expect(host.querySelector("wt-row-actions, wt-button")).toBeNull();
});
