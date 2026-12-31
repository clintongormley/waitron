// Folder Rename checks address encoding.
// itemEditLink tests cover Ctrl-, Cmd- and middle-click.
import { afterEach, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { UrlStateController } from "@waitron/ui";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "./icons.js";
import {
  dashboardPath,
  productsPath,
  menuPatchPath,
  customerStylePath,
  setMenuVariantsPath,
  dishVariantsEditor,
  hoursTimesEditor,
  ownDayAddress,
  ownQuestionAddress,
} from "./navigation.js";

class NavigationHost extends LitElement {}
customElements.define("test-dashboard-navigation-host", NavigationHost);

const hosts: LitElement[] = [];
const before = location.href;
afterEach(() => {
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
  history.replaceState(null, "", before);
});

it("reads a theme's Rename address over the theme being edited", () => {
  const address = "/appearance/theme/a/rename/b";
  history.replaceState(null, "", address);
  const host = new NavigationHost();
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("theme-rename")).toBe("b");
  url.write({ dashboard: "appearance" }, true);
  expect(location.pathname).toBe(address);
});

it("round-trips the folder Rename target separately from the open category", () => {
  const address = "/products/rename-folder/a%2Fb/category/c%2Fd";
  history.replaceState(null, "", address);
  const host = new NavigationHost();
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("rename-folder")).toBe("a/b");
  expect(url.read("category")).toBe("c/d");
  url.write({ dashboard: "products" }, true);
  expect(location.pathname).toBe(address);
});

it.each([
  ["/products/folder-color/a%2Fb/category/c%2Fd", "c/d"],
  ["/products/folder-color/a%2Fb", null],
])("a category colour address survives a round trip: %s", (address, category) => {
  expect(productsPath("folder-color", "a/b", category)).toBe(address);
  history.replaceState(null, "", address);
  const host = new NavigationHost();
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("folder-color")).toBe("a/b");
  expect(url.read("category")).toBe(category);
  url.write({ dashboard: "products" }, true);
  expect(location.pathname).toBe(address);
});

it.each([
  {
    path: "/venue-operations/department/bar/view/floor-plans/rename/bar-standard",
    department: "bar",
    view: "floor-plans",
    zone: null,
  },
  {
    path: "/venue-operations/department/deli/view/periods/period/lunch",
    department: "deli",
    view: "periods",
    zone: null,
  },
  { path: "/venue-operations/department/deli", department: "deli", view: null, zone: null },
  {
    path: "/venue-operations/department/deli/view/zones",
    department: "deli",
    view: "zones",
    zone: null,
  },
  {
    path: "/venue-operations/department/deli/view/zones/zone/patio",
    department: "deli",
    view: "zones",
    zone: "patio",
  },
  {
    path: "/venue-operations/department/deli%2Fbar/view/zones/zone/patio%2Froof",
    department: "deli/bar",
    view: "zones",
    zone: "patio/roof",
  },
])(
  "preserves department navigation through a dashboard rewrite: $path",
  ({ path, department, view, zone }) => {
    history.replaceState(null, "", `${path}?dev=1&source=saved%20link#settings`);
    const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
    hosts.push(host);
    const url = new UrlStateController(host, () => {}, dashboardPath);
    document.body.append(host);
    expect(url.read("department")).toBe(department);
    expect(url.read("view")).toBe(view);
    expect(url.read("zone")).toBe(zone);
    const push = vi.spyOn(history, "pushState");
    url.write({ dashboard: "venue-operations" }, true);
    expect(location.pathname).toBe(path);
    expect(location.search).toBe("?dev=1&source=saved%20link");
    expect(location.hash).toBe("#settings");
    expect(push).not.toHaveBeenCalled();
  },
);

it("pushes a department tab, replaces its zone, and clears both when returning to Departments", () => {
  history.replaceState(null, "", "/venue-operations/department/deli?dev=1");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  url.write({ view: "zones" });
  expect(location.pathname).toBe("/venue-operations/department/deli/view/zones");
  expect(push).toHaveBeenCalledTimes(1);
  expect(replace).not.toHaveBeenCalled();
  url.write({ zone: "patio" }, true);
  expect(location.pathname).toBe("/venue-operations/department/deli/view/zones/zone/patio");
  expect(push).toHaveBeenCalledTimes(1);
  expect(replace).toHaveBeenCalledTimes(1);
  url.write({ department: null, view: null, zone: null });
  expect(location.pathname).toBe("/venue-operations");
  expect(location.search).toBe("?dev=1");
  expect(push).toHaveBeenCalledTimes(2);
});

it("preserves the Prep stations tab when the dashboard rewrites its destination, and drops an old tester's product", () => {
  history.replaceState(null, "", "/prep-stations/view/tickets/test/bread");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("view")).toBe("tickets");
  expect(url.read("test")).toBeNull();
  url.write({ dashboard: "prep-stations" }, true);
  expect(location.pathname).toBe("/prep-stations/view/tickets");
});

it("A725 drops a retired Prep station child when the dashboard rewrites its destination", () => {
  history.replaceState(null, "", "/prep-stations/view/times/station/grill");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("view")).toBe("times");
  expect(url.read("station")).toBeNull();
  url.write({ dashboard: "prep-stations" }, true);
  expect(location.pathname).toBe("/prep-stations/view/times");
});

it("preserves the Opening hours tab and department a link names when the dashboard rewrites its destination", () => {
  history.replaceState(null, "", "/opening-hours/view/week/department/deli");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("department")).toBe("deli");
  expect(url.read("view")).toBe("week");
  url.write({ dashboard: "opening-hours" }, true);
  expect(location.pathname).toBe("/opening-hours/view/week/department/deli");
});

it("keeps the Opening hours year a link names when the dashboard rewrites its destination", () => {
  history.replaceState(null, "", "/opening-hours/view/year/year/2027");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("view")).toBe("year");
  expect(url.read("year")).toBe("2027");
  url.write({ dashboard: "opening-hours" }, true);
  expect(location.pathname).toBe("/opening-hours/view/year/year/2027");
});

it("keeps the Totals tab and month when reopening Hours and returns to Days in that month", async () => {
  const address = "/hours/tab/totals/month/2026-12";
  history.replaceState(null, "", address);
  const host = new NavigationHost();
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("tab")).toBe("totals");
  expect(url.read("month")).toBe("2026-12");
  await url.write({ dashboard: "hours" }, true);
  expect(location.pathname).toBe(address);
  await url.write({ tab: null });
  expect(location.pathname).toBe("/hours/month/2026-12");
});

it("ignores a retired Station hours station child when rewriting its destination", () => {
  history.replaceState(null, "", "/hours/view/week/station/bar");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("department")).toBeNull();
  expect(url.read("station")).toBeNull();
  url.write({ dashboard: "hours" }, true);
  expect(location.pathname).toBe("/hours/view/week");
  url.write({ station: null, department: "deli" }, true);
  expect(location.pathname).toBe("/hours/view/week");
  expect(url.read("department")).toBeNull();
});

it("drops station and department children from a retired Station hours destination", () => {
  history.replaceState(null, "", "/hours/view/calendar/department/deli/station/bar");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("department")).toBeNull();
  expect(url.read("station")).toBeNull();
  url.write({ dashboard: "hours" }, true);
  expect(location.pathname).toBe("/hours/view/calendar");
});

it("preserves the explicit menu price filter when the dashboard rewrites its destination", () => {
  history.replaceState(null, "", "/menus/menu/drinks/view/structure/filter/clashes");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  url.write({ dashboard: "menus" }, true);
  expect(location.pathname).toBe("/menus/menu/drinks/view/structure/filter/clashes");
  expect(url.read("price-filter")).toBe("clashes");
});

it("reads a set-menu address without carrying an editor ID between the two pages", async () => {
  history.replaceState(null, "", "/set-menus/menu/lunch%20special");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("setMenu")).toBe("lunch special");
  expect(url.read("menu")).toBeNull();
  await url.write({ dashboard: "menus" }, true);
  expect(location.pathname).toBe("/menus");
  await url.write({ menu: "dinner" }, true);
  await url.write({ dashboard: "set-menus" }, true);
  expect(location.pathname).toBe("/set-menus");
});

it.each([
  ["/menus/patch/lunch%2Fmenu", null],
  ["/menus/patch/lunch%2Fmenu/item/variant%3Ami-soup%3Av-large", "variant:mi-soup:v-large"],
])("a live menu address survives a round trip, with and without an item: %s", (address, item) => {
  expect(menuPatchPath("lunch/menu", item ?? undefined)).toBe(address);
  history.replaceState(null, "", address);
  const host = new NavigationHost();
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("patch")).toBe("lunch/menu");
  expect(url.read("patch-item")).toBe(item);
  url.write({ dashboard: "menus" }, true);
  expect(location.pathname).toBe(address);
});

it.each([
  ["menus", "/menus/menu/a%2Fb/view/customer-menu"],
  ["set-menus", "/set-menus/menu/a%2Fb/view/customer"],
] as const)(
  "a customer style address survives a round trip on %s, with and without Rename",
  (dashboard, tab) => {
    expect(customerStylePath(dashboard, "a/b", null)).toBe(`${tab}/style/venue-default`);
    for (const rename of [false, true]) {
      const address = `${tab}/style/c%2Fd${rename ? "/edit/rename" : ""}`;
      expect(customerStylePath(dashboard, "a/b", "c/d", rename)).toBe(address);
      history.replaceState(null, "", address);
      const host = new NavigationHost();
      hosts.push(host);
      const url = new UrlStateController(host, () => {}, dashboardPath);
      document.body.append(host);
      expect(url.read("style")).toBe("c/d");
      expect(url.read("style-edit")).toBe(rename ? "rename" : null);
      url.write({ dashboard }, true);
      expect(location.pathname).toBe(address);
    }
  },
);

it("a set menu's variants address survives a round trip", () => {
  const address = setMenuVariantsPath("lunch special", "wine/item");
  expect(address).toBe("/set-menus/menu/lunch%20special/variants/wine%2Fitem");
  history.replaceState(null, "", address);
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("setMenu")).toBe("lunch special");
  expect(url.read(dishVariantsEditor)).toBe("wine/item");
  url.write({ dashboard: "set-menus" }, true);
  expect(location.pathname).toBe(address);
});

it("a My hours day, its editor and a question survive a round trip", () => {
  const none = { day: null, hoursEdit: null, question: null };
  const edit = { ...none, day: "a/b", hoursEdit: hoursTimesEditor };
  for (const [built, address, words] of [
    [ownDayAddress("a/b"), "/my-hours/day/a%2Fb", { ...none, day: "a/b" }],
    [ownDayAddress("a/b", hoursTimesEditor), "/my-hours/day/a%2Fb/edit/times", edit],
    [ownQuestionAddress("c/d"), "/my-hours/question/c%2Fd", { ...none, question: "c/d" }],
  ] as const) {
    expect(built).toBe(address);
    history.replaceState(null, "", address);
    const host = new NavigationHost();
    hosts.push(host);
    const url = new UrlStateController(host, () => {}, dashboardPath);
    document.body.append(host);
    for (const [key, value] of Object.entries(words)) expect(url.read(key)).toBe(value);
    url.write({ dashboard: "my-hours" }, true);
    expect(location.pathname).toBe(address);
  }
});

it("preserves Opening hours zone and All departments URLs", async () => {
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  history.replaceState(null, "", "/opening-hours/view/week/department/restaurant/zone/terrace");
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("zone")).toBe("terrace");
  await url.write({ dashboard: "opening-hours" }, true);
  expect(location.pathname).toBe("/opening-hours/view/week/department/restaurant/zone/terrace");
  await url.write({ department: "all", zone: null }, true);
  expect(location.pathname).toBe("/opening-hours/view/week/department/all");
  expect(url.read("department")).toBe("all");
});

it("preserves an Opening hours date view's date while the shell replaces its section", async () => {
  history.replaceState(null, "", "/opening-hours/view/date/date/2026-12-25");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  document.body.append(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  await url.write({ dashboard: "opening-hours" }, true);
  expect(location.pathname).toBe("/opening-hours/view/date/date/2026-12-25");
  expect(url.read("date")).toBe("2026-12-25");
  host.remove();
});

it("preserves an Opening hours special day's address while the shell replaces its section", async () => {
  history.replaceState(null, "", "/opening-hours/view/special-day/special-day/sd1/date/2026-12-25");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  document.body.append(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  await url.write({ dashboard: "opening-hours" }, true);
  expect(location.pathname).toBe("/opening-hours/view/special-day/special-day/sd1/date/2026-12-25");
  expect(url.read("special-day")).toBe("sd1");
  host.remove();
});

it("preserves an Opening hours month view's month while the shell replaces its section", async () => {
  history.replaceState(null, "", "/opening-hours/view/month/month/2026-12");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  document.body.append(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  await url.write({ dashboard: "opening-hours" }, true);
  expect(location.pathname).toBe("/opening-hours/view/month/month/2026-12");
  expect(url.read("month")).toBe("2026-12");
  host.remove();
});

it("keeps a Calendar module view and its week while the shell replaces its section", async () => {
  history.replaceState(null, "", "/opening-hours/view/staffing/week/2026-11-30");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  document.body.append(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  await url.write({ dashboard: "opening-hours" }, true);
  expect(location.pathname).toBe("/opening-hours/view/staffing/week/2026-11-30");
});

it("draws the Calendar's own-hours clock from the dashboard registry", async () => {
  registerIcons(DASHBOARD_ICONS);
  const icon = document.createElement("wt-icon");
  icon.name = "clock";
  document.body.append(icon);
  await icon.updateComplete;
  expect(icon.shadowRoot!.querySelector("path")).not.toBeNull();
  icon.remove();
});

it("keeps station and department out of manager Hours and retains Opening hours navigation", () => {
  expect(dashboardPath.children.hours).not.toHaveProperty("station");
  expect(dashboardPath.children.hours).not.toHaveProperty("department");
  expect(dashboardPath.children!["opening-hours"]).toEqual({
    view: "view",
    department: "department",
    zone: "zone",
    season: "season",
    date: "date",
    year: "year",
    month: "month",
    "special-day": "special-day",
  });
  expect(dashboardPath.keepUnlisted).toEqual(["opening-hours"]);
});

it("reads the floor plan editor's zone from its path", () => {
  history.replaceState(null, "", "/floor-plan/set/s1/zone/z1");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("zone")).toBe("z1");
  expect(url.read("set")).toBe("s1");
});

it("reads the device profile a device profiles address names", () => {
  history.replaceState(null, "", "/device-profiles/profile/p1");
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("dashboard")).toBe("device-profiles");
  expect(url.read("profile")).toBe("p1");
});

it("round-trips a Rename address only on Menus", async () => {
  history.replaceState(null, "", "/menus");
  const host = new NavigationHost();
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  await url.write({ rename: "late lunch" }, true);
  expect(location.pathname).toBe("/menus/rename/late%20lunch");
  expect(url.read("rename")).toBe("late lunch");
  await url.write({ dashboard: "staff" }, true);
  expect(url.read("rename")).toBeNull();
});

it("keeps the encoded printout and older page through a dashboard rewrite", () => {
  const path = "/printers/view/queue/printout/job%2F2/page/3";
  history.replaceState(null, "", path);
  const host = document.createElement("test-dashboard-navigation-host") as NavigationHost;
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("printout")).toBe("job/2");
  expect(url.read("page")).toBe("3");
  url.write({ dashboard: "printers" }, true);
  expect(location.pathname).toBe(path);
});

it("keeps the person's totals separate from the Days filter when reopening and closing a link", async () => {
  const parent = "/hours/month/2026-12/person/worker";
  const link = parent + "/totals-person/a%2Fb";
  history.replaceState(null, "", link);
  const host = new NavigationHost();
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read("totalsPerson")).toBe("a/b");
  expect(url.read("dayPerson")).toBe("worker");
  await url.write({ dashboard: "hours" }, true);
  expect(location.pathname).toBe(link);
  await url.write({ totalsPerson: null }, true);
  expect(location.pathname).toBe(parent);
});

it.each([
  ["/contracts/person/a%2Fb", "person"],
  ["/contracts/view/profiles/profile/a%2Fb", "profile"],
])("keeps the open window when the dashboard restores %s", async (address, key) => {
  history.replaceState(null, "", address);
  const host = new NavigationHost();
  hosts.push(host);
  const url = new UrlStateController(host, () => {}, dashboardPath);
  document.body.append(host);
  expect(url.read(key)).toBe("a/b");
  await url.write({ dashboard: "contracts" }, true);
  expect(location.pathname).toBe(address);
});
