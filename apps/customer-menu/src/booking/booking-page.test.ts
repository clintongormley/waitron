import "../main.css";
import { guestMenuWords } from "@waitron/shared";
import { page, userEvent } from "vitest/browser";
import { expect, it, onTestFinished, vi } from "vitest";
import { mountCustomerMenu } from "../main.js";

const restaurant = {
  name: "Restaurant",
  address: "sol",
  today: "2027-01-09",
  nextForTwo: { date: "2027-01-09", time: "20:30" },
};
const front = {
  name: "Casa",
  language: "en",
  languages: ["en", "es"],
  defaultLanguage: "en",
  menus: [],
  bookingDepartments: [restaurant],
};
function open(snapshot: object, reply?: (url: URL) => unknown) {
  const script = document.createElement("script");
  script.id = "customer-menu-data";
  script.type = "application/json";
  script.textContent = JSON.stringify(snapshot);
  const root = document.createElement("main");
  root.id = "customer-menu";
  document.body.append(script, root);
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json((await reply?.(new URL(url, location.href))) ?? {}),
  );
  onTestFinished(() => {
    sessionStorage.removeItem("booking:sol");
    root.remove();
    script.remove();
    vi.unstubAllGlobals();
  });
  mountCustomerMenu(document);
  return root;
}
const place = {
  privacyNoticeUrl: "https://example.com/privacy",
  venue: { name: "Casa", phone: "+34910000000", timeZone: "Europe/Madrid" },
  languages: ["en", "es"],
  departments: [restaurant],
  state: "on",
  message: "Dogs welcome",
  zones: [
    { id: "room", name: "Dining room" },
    { id: "terrace", name: "Terrace" },
  ],
  largestParty: 8,
  today: "2027-01-09",
  furthest: "2027-02-28",
  next: { at: "2027-02-01T09:00:00Z", from: "2027-03-01", to: "2027-03-31" },
};
const time = {
  businessDay: "2027-01-09",
  date: "2027-01-09",
  time: "21:00",
  zoneIds: ["room", "terrace"],
  until: "23:00",
  sitting: false,
  period: "Dinner",
};
function viewport(width: number, height: number) {
  const original = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...original));
  return page.viewport(width, height);
}
function press(root: HTMLElement, name: string) {
  const button = [...root.querySelectorAll<HTMLElement>("button,wt-choice-tile,wt-button")].find(
    (b) =>
      (b.getAttribute("label") ??
        (b as HTMLElement & { label?: string }).label ??
        b.textContent.trim()) === name,
  );
  expect(button).toBeDefined();
  button!.click();
}
it("lists departments before menus with the next table for two", () => {
  const root = open({
    front: {
      ...front,
      menus: [{ address: "food", name: "Food" }],
      bookingDepartments: [
        restaurant,
        { name: "Bar", address: "bar", today: restaurant.today, nextForTwo: null },
      ],
    },
  });
  expect(root.querySelector("h2")?.textContent.trim()).toBe("Book a table");
  const rows = root.querySelectorAll("wt-menu-row");
  expect(rows[0]?.getAttribute("label")).toBe("Restaurant");
  expect(rows[0]?.getAttribute("description")).toBe("Next table for 2: today 20:30");
  expect(rows[1]?.getAttribute("label")).toBe("Bar");
  expect(rows[2]?.getAttribute("label")).toBe("Food");
});
it("opens the only department, keeps late times under their evening and shows when a selected table is due back", async () => {
  const root = open({ front }, (url) => {
    if (url.pathname === "/_book/api/place/sol") return place;
    if (url.pathname === "/_book/api/days/sol")
      return { "2027-01-09": "open", "2027-01-10": "closed" };
    if (url.pathname === "/_book/api/times/sol" && url.searchParams.get("day") === "2027-01-09")
      return [
        time,
        { ...time, date: "2027-01-10", time: "00:15", until: null, sitting: true, part: "evening" },
      ];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  expect(root.textContent).toContain("Dogs welcome");
  for (const group of [".booking-days", ".book-areas", ".book-times"])
    expect(
      root.querySelector(group + " wt-choice-tile")?.shadowRoot?.querySelector("button")?.tabIndex,
    ).toBe(0);
  expect(root.textContent).toContain("Sun 10 Jan");
  expect(root.querySelector(".sitting")?.shadowRoot?.textContent).toContain(
    "Table for the rest of the evening",
  );
  press(root, "21:00");
  expect(root.querySelector("wt-foot-button-bar wt-button:not([disabled])")).toBeTruthy();
  expect(root.textContent).toContain("The table is yours until 23:00.");
  press(root, "More…");
  expect(root.textContent).toContain("March opens for booking on Mon 1 Feb at 10:00.");
});
it("omits Call without a phone and does not offer a time when switched off", async () => {
  const root = open({ booking: "sol", front }, () => ({
    ...place,
    state: "off",
    venue: { ...place.venue, phone: null },
  }));
  await expect.poll(() => root.textContent).toContain("No online bookings right now.");
  expect(root.querySelector("[href^='tel:'],wt-choice-tile")).toBeNull();
});
it("keeps the dining room time available when three other areas are full", async () => {
  const zones = [...place.zones, { id: "bar", name: "Bar" }, { id: "garden", name: "Garden" }];
  let pending = 0;
  const root = open({ front }, async (url) => {
    if (url.pathname.includes("/place/")) return { ...place, zones };
    if (url.pathname.includes("/times/")) return [{ ...time, zoneIds: ["room"] }];
    if (!url.searchParams.has("zone")) return { [restaurant.today]: "open" };
    if (pending === 2) throw new Error("429");
    pending++;
    await Promise.resolve();
    pending--;
    return { [restaurant.today]: "full" };
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  expect(root.querySelector('.book-areas [label="Garden"]')).toBeTruthy();
  press(root, "21:00");
  expect(root.textContent).toContain("The table is yours until 23:00.");
});
it.each(["on", "paused"])("offers the other area before free days (%s)", async (state) => {
  const full = state === "paused" ? "2027-01-10" : "2027-01-09";
  const root = open({ booking: "sol", front }, (url) => {
    if (url.pathname.includes("/place/")) return { ...place, state };
    const terrace = url.searchParams.get("zone") === "terrace";
    if (url.pathname.includes("/days/"))
      return {
        "2027-01-09": "open",
        "2027-01-10": "open",
        "2027-01-11": "open",
        [full]: terrace ? "full" : "open",
      };
    return [
      {
        ...time,
        businessDay: url.searchParams.get("day"),
        date: url.searchParams.get("day"),
        zoneIds: [url.searchParams.get("day") === full ? "room" : "terrace"],
      },
    ];
  });
  await expect.poll(() => root.querySelector('.book-areas [label="Terrace"]')).toBeTruthy();
  press(root, "Terrace");
  await expect.poll(() => root.textContent).toContain("no availability");
  const rows = root.querySelectorAll("wt-menu-row");
  expect(rows[0]?.getAttribute("label")).toBe("Dining room");
  expect(rows[1]?.getAttribute("label")).toContain(
    state === "paused" ? "Mon 11 Jan" : "Sun 10 Jan",
  );
  if (state === "paused") expect(rows).toHaveLength(2);
  expect(rows[0]?.getAttribute("value")).toBe("21:00");
  for (const row of rows) {
    await expect.poll(() => row.shadowRoot?.querySelector("button")?.tabIndex).toBe(0);
  }
  expect(root.querySelector('[href="tel:+34910000000"]')).toBeTruthy();
});
it("removes the previous party's times when there are no tables and keeps the size limit on a different day", async () => {
  let checkedFebruary = false;
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    const n = url.searchParams.get("party");
    if (url.pathname.includes("/days/")) {
      if (n === "6" && url.searchParams.get("from") === "2027-02-09") checkedFebruary = true;
      const state = n === "9" ? "too_many" : n === "6" ? "full" : "open";
      return { "2027-01-09": state, "2027-01-10": state };
    }
    return [time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  const size = (n: number) => root.querySelectorAll<HTMLElement>("wt-choice-tile")[n - 1]!.click();
  size(9);
  press(root, "Sun 10");
  expect.soft(root.querySelector(".book-times")).toBeNull();
  press(root, "Today");
  size(9);
  await expect
    .poll(() => root.textContent)
    .toContain("There is no availability for 9 or more guests on Sat 9 Jan.");
  press(root, "Sun 10");
  await expect
    .poll(() => root.textContent)
    .toContain("There is no availability for 9 or more guests on Sun 10 Jan.");
  size(6);
  await expect.poll(() => root.textContent).toContain("no availability for 6");
  expect(root.querySelector('.book-times [label="21:00"]')).toBeNull();
  expect(root.querySelector("wt-menu-row")).toBeNull();
  expect(root.textContent).toContain("There is no availability for 6 guests on Sun 10 Jan.");
  expect(root.textContent).toContain("Online booking is full for 6 guests.");
  expect(checkedFebruary).toBe(true);
});
it("puts the month in place of times on a phone and beside them on desktop", async () => {
  await viewport(390, 844);
  const root = open({ front }, (url) =>
    url.pathname.includes("/place/")
      ? place
      : url.pathname.includes("/days/")
        ? { "2027-01-09": "open" }
        : [time],
  );
  await expect.poll(() => root.textContent).toContain("Dinner");
  press(root, "More…");
  expect.soft(document.activeElement?.textContent).toBe("January 2027");
  const column = root.querySelector<HTMLElement>(".month-open")!;
  expect(column.getBoundingClientRect().width).toBe(0);
  expect(root.scrollWidth).toBeLessThanOrEqual(390);
  expect
    .soft(root.querySelector(".booking-month button")!.getBoundingClientRect().width)
    .toBeGreaterThanOrEqual(44);
  root.querySelector<HTMLElement>('.booking-calendar [label="9"]')!.click();
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect.soft(document.activeElement?.matches(".booking-days [selected]")).toBe(true);
  for (const group of [".booking-days", ".book-areas"]) {
    const label = root
      .querySelector(group + " wt-choice-tile")!
      .shadowRoot!.querySelector("[part=label]")!;
    expect
      .soft(getComputedStyle(label).fontSize)
      .toBe(getComputedStyle(root.querySelector(".booking-days button")!).fontSize);
  }
  await page.viewport(1280, 900);
  await expect.poll(() => root.querySelector(".booking-calendar")).toBeTruthy();
  expect(column.getBoundingClientRect().left).toBeGreaterThanOrEqual(
    root.querySelector(".booking-calendar")!.getBoundingClientRect().right,
  );
});

import { menuAppearances } from "../../test/published-menu.js";
import { prepareMenuAppearance } from "../customer-menu-appearance.js";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { contrastRatio } from "@waitron/ui-core/theme";
it.each(["dark", "light"] as const)(
  "keeps selected choices readable on the venue's %s page",
  async (theme) => {
    const appearance = prepareMenuAppearance(WAITRON_DEFAULTS, menuAppearances[theme]);
    const root = open({ front: { ...front, appearance } }, (url) =>
      url.pathname.includes("/place/")
        ? place
        : url.pathname.includes("/days/")
          ? { "2027-01-09": "open" }
          : [time],
    );
    await expect.poll(() => root.textContent).toContain("Dinner");
    const style = getComputedStyle(
      root
        .querySelector(".booking-days [selected]")!
        .shadowRoot!.querySelector("button[aria-pressed=true]")!,
    );
    const ctx = document.createElement("canvas").getContext("2d")!;
    function hex(color: string) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return (
        "#" +
        Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3), (v) =>
          v.toString(16).padStart(2, "0"),
        ).join("")
      );
    }
    expect(contrastRatio(hex(style.color), hex(style.backgroundColor))).toBeGreaterThanOrEqual(4.5);
    press(root, "21:00");
    press(root, "Continue");
    press(root, "Yes");
    await expect
      .poll(() => root.querySelector("wt-input")?.shadowRoot?.querySelector("[data-required]"))
      .toBeTruthy();
    const star = root.querySelector("wt-input")!.shadowRoot!.querySelector("[data-required]")!;
    expect(
      contrastRatio(
        hex(getComputedStyle(star).color),
        appearance!.tokens["--wt-color-field-fill"]!,
      ),
    ).toBeGreaterThanOrEqual(4.5);
    for (const choice of ["Nuts", "Eggs"]) {
      const pill = [...root.querySelectorAll(".toggle-pill")].find(
        (el) => el.textContent.trim() === choice,
      )!;
      if (choice === "Nuts") press(root, choice);
      const paint = getComputedStyle(pill);
      expect(paint.fontWeight).toBe(
        paint
          .getPropertyValue(choice === "Nuts" ? "--wt-font-weight-bold" : "--wt-font-weight-normal")
          .trim(),
      );
      expect(contrastRatio(hex(paint.color), hex(paint.backgroundColor))).toBeGreaterThanOrEqual(
        4.5,
      );
    }
    press(root, "Change");
    await expect.poll(() => root.textContent).toContain("Continue");
    vi.stubGlobal("fetch", async () => Response.error());
    root.querySelectorAll<HTMLElement>(".party-count wt-choice-tile")[3]!.click();
    await expect.poll(() => root.querySelector(".form-message")).toBeTruthy();
    const error = getComputedStyle(root.querySelector(".form-message")!);
    expect(
      contrastRatio(hex(error.color), menuAppearances[theme].pageColor),
    ).toBeGreaterThanOrEqual(4.5);
  },
);
it("keeps Call at the bottom of a short phone page when online booking is off", async () => {
  await viewport(390, 844);
  const root = open({ front }, () => ({ ...place, state: "off" }));
  await expect.poll(() => root.textContent).toContain("No online bookings");
  expect(root.querySelector("footer")!.getBoundingClientRect().bottom).toBeCloseTo(innerHeight, 0);
  await page.viewport(1280, 900);
  const heading = root.querySelector("h1")!.getBoundingClientRect();
  expect(heading.left).toBeGreaterThan(400);
});
it("distinguishes a smaller Saturday limit from the last tile for the whole venue", async () => {
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return { ...place, largestParty: 12 };
    if (url.pathname.includes("/days/"))
      return {
        "2027-01-09": url.searchParams.get("party") === "10" ? "too_many" : "open",
        "2027-01-10": "open",
      };
    return [time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  root.querySelectorAll<HTMLElement>("wt-choice-tile")[9]!.click();
  await expect
    .poll(() => root.textContent)
    .toContain("There is no availability for 10 guests on Sat 9 Jan.");
  press(root, "Sun 10");
  await expect.poll(() => root.textContent).toContain("Dinner");
});
import { bookingApi } from "./booking-api.js";
it("reserves the booking key for availability reads while changing, never the venue or new bookings", async () => {
  const reads: string[] = [];
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    reads.push(
      url.split("?")[0] + " " + (new Headers(options.headers).get("Authorization") ?? "public"),
    );
    return Response.json(url.includes("/place/") ? place : []);
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const api = bookingApi("sol", "en", "existing");
  const venue = await api.place();
  await api.days(venue, 2);
  await api.times(place.today, 2);
  await bookingApi("sol", "en").times(place.today, 2);
  expect(reads).toEqual([
    "/_book/api/place/sol public",
    "/_book/api/days/sol Bearer existing",
    "/_book/api/days/sol Bearer existing",
    "/_book/api/times/sol Bearer existing",
    "/_book/api/times/sol public",
  ]);
});

it("offers Call when paused today even with a table tomorrow", async () => {
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return { ...place, state: "paused" };
    if (url.pathname.includes("/days/")) return { "2027-01-10": "open" };
    return [{ ...time, businessDay: "2027-01-10", date: "2027-01-10" }];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  expect(root.textContent).toContain("No online bookings today.");
  expect(root.querySelector('[href="tel:+34910000000"]')?.getAttribute("variant")).toBe(
    "secondary",
  );
  expect(root.querySelector("footer")).toBeNull();
});
it("names one guest when the terrace is full", async () => {
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (url.pathname.includes("/days/"))
      return { "2027-01-09": url.searchParams.has("zone") ? "full" : "open" };
    return [{ ...time, zoneIds: ["room"] }];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  root.querySelector<HTMLElement>("wt-choice-tile")!.click();
  await expect.poll(() => root.querySelector('.book-areas [label="Terrace"]')).toBeTruthy();
  press(root, "Terrace");
  await expect
    .poll(() => root.textContent)
    .toContain("Terrace: no availability for 1 guest on Sat 9 Jan");
});

it("keeps the choices while loading and ignores a late reply for the previous party", async () => {
  let finish!: (value: unknown) => void;
  const slow = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (url.pathname.includes("/days/")) {
      if (url.searchParams.get("party") === "3") return slow;
      return { "2027-01-09": "open" };
    }
    return [time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  press(root, "21:00");
  expect(root.querySelector("wt-foot-button-bar wt-button:not([disabled])")).toBeTruthy();
  const tiles = root.querySelectorAll<HTMLElement>(".party-count wt-choice-tile");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  tiles[2]!.click();
  vi.advanceTimersByTime(300);
  expect.soft(root.querySelectorAll("wt-placeholder").length).toBeGreaterThan(1);
  vi.advanceTimersByTime(4700);
  expect.soft(root.textContent).toContain("Still waiting for the box…");
  vi.useRealTimers();
  expect(tiles[2]!.isConnected).toBe(true);
  expect(root.querySelector('.book-areas [label="Terrace"]')).toBeTruthy();
  expect(root.querySelector('.book-times [label="21:00"]')).toBeNull();
  tiles[3]!.click();
  await expect.poll(() => root.textContent).toContain("4 guests");
  expect(root.querySelector(".book-times [selected]")?.getAttribute("label")).toBe("21:00");
  finish({ "2027-01-09": "full" });
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(root.textContent).toContain("4 guests");
});
it("keeps the selected day marked when that day fills despite other free days", async () => {
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (url.pathname.includes("/days/"))
      return {
        "2027-01-09": "open",
        "2027-01-10": url.searchParams.get("party") === "3" ? "full" : "open",
      };
    return [time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  press(root, "Sun 10");
  await expect.poll(() => root.textContent).toContain("Dinner");
  root.querySelectorAll<HTMLElement>(".party-count wt-choice-tile")[2]!.click();
  await expect.poll(() => root.textContent).toContain("3 guests on Sun 10 Jan.");
  expect(root.querySelector(".booking-days [selected][disabled]")?.getAttribute("label")).toContain(
    "Sun 10",
  );
});
it("keeps choices and shows an alert when reading new times fails", async () => {
  let offline = true;
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (url.pathname.includes("/days/")) return { "2027-01-09": "open" };
    if (offline && url.searchParams.get("party") === "3") throw Error("offline");
    return [time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  root.querySelectorAll<HTMLElement>(".party-count wt-choice-tile")[2]!.click();
  await expect.poll(() => root.querySelector("[role=alert]")).toBeTruthy();
  const alert = root.querySelector<HTMLElement>("[role=alert]")!;
  const sample = alert.appendChild(document.createElement("span"));
  sample.style.color = "var(--wt-color-danger)";
  expect(getComputedStyle(alert).color).toBe(getComputedStyle(sample).color);
  expect(root.querySelector(".party-count")).toBeTruthy();
  offline = false;
  root.querySelector<HTMLElement>("wt-button")!.click();
  await expect.poll(() => root.textContent).toContain("Dinner");
  expect(document.activeElement).toBe(root.querySelectorAll(".party-count wt-choice-tile")[2]);
});

it("shows the calendar and times without a scheduled release", async () => {
  await viewport(1280, 900);
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return { ...place, next: null };
    if (url.pathname.includes("/days/")) return { "2027-01-09": "open" };
    return [time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  expect(root.textContent).toContain("January 2027");
});
it("opens the month beside times on a wide screen and keeps it after a choice", async () => {
  await viewport(1280, 900);
  const root = open({ front: { ...front, language: "fr" } }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (url.pathname.includes("/days/")) return { "2027-01-09": "open", "2027-01-10": "open" };
    return [time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  expect(root.textContent).toContain("January 2027");
  expect(root.querySelector("article")?.lang).toBe("en");
  press(root, "›");
  await expect.poll(() => root.textContent).toContain("February 2027");
  press(root, "Terrace");
  expect(root.textContent).toContain("February 2027");
  press(root, "Today");
  expect(root.textContent).toContain("January 2027");
  press(root, "10");
  await expect.poll(() => root.textContent).toContain("Dinner");
  expect(root.querySelector(".booking-calendar [selected]")?.getAttribute("label")).toContain("10");
  expect(root.querySelectorAll('[role="group"][aria-labelledby]')).toHaveLength(4);
});

it.each([
  [320, "100%"],
  [390, "200%"],
] as const)("fits choices and keeps times whole at %i px, %s", async (width, font) => {
  const style = document.documentElement.style;
  const size = style.fontSize;
  onTestFinished(() => {
    style.fontSize = size;
  });
  await viewport(width, 844);
  style.fontSize = font;
  const root = open({ front }, (url) =>
    url.pathname.includes("/place/")
      ? place
      : url.pathname.includes("/days/")
        ? { "2027-01-09": "open" }
        : [time, { ...time, sitting: true, time: "15:30", until: null, part: "afternoon" }],
  );
  await expect.poll(() => root.textContent).toContain("Dinner");
  const label = root.querySelector(".sitting")!.shadowRoot!.querySelector("[part=label]")!;
  const range = document.createRange();
  range.selectNodeContents(label);
  expect(range.getClientRects()).toHaveLength(1);
  for (const tile of root.querySelectorAll(
    ".book-times wt-choice-tile,.booking-days wt-choice-tile,.book-areas wt-choice-tile",
  )) {
    const button = tile.shadowRoot!.querySelector("button")!;
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
  }
});
it.each([390, 1280])("reads only new dates past a full month at %i", async (width) => {
  await viewport(width, 844);
  const reads: string[] = [];
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (url.pathname.includes("/days/")) {
      const from = url.searchParams.get("from");
      reads.push(from + "/" + url.searchParams.get("to"));
      if (from === "2027-02-09") return { "2027-02-20": "open" };
      return { "2027-01-09": "full" };
    }
    const date = url.searchParams.get("day");
    return [{ ...time, businessDay: date, date }];
  });
  await expect.poll(() => root.querySelector(".booking-days,.booking-calendar")).toBeTruthy();
  await expect.poll(() => root.textContent).toContain("Dinner");
  if (width === 390) press(root, "More…");
  expect(root.textContent).toContain("February 2027");
  expect(root.querySelector(".booking-calendar [selected]")?.getAttribute("label")).toBe("20");
  press(root, "‹");
  expect(root.textContent).toContain("January 2027");
  const arrow = () =>
    root.querySelector(".booking-month strong + button")!.getBoundingClientRect().left;
  const january = arrow();
  press(root, "›");
  await expect.poll(() => root.querySelector('[label="20"]:not([disabled])')).toBeTruthy();
  expect(arrow()).toBe(january);
  press(root, "‹");
  press(root, "›");
  press(root, "20");
  await expect.poll(() => root.textContent).toContain("Dinner");
  expect(reads).toEqual(["2027-01-09/2027-02-08", "2027-02-09/2027-02-28"]);
});

it("opens the first free month and keeps 5 February when four guests come", async () => {
  await viewport(1280, 900);
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (url.pathname.includes("/days/"))
      return url.searchParams.get("from") === "2027-02-09"
        ? { "2027-02-28": "open" }
        : { "2027-02-01": "open", "2027-02-05": "open" };
    const date = url.searchParams.get("day");
    return [{ ...time, businessDay: date, date }];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  expect(root.textContent).toContain("February 2027");
  expect(root.querySelector('.booking-calendar [label="28"]:not([disabled])')).toBeTruthy();
  root.querySelector<HTMLElement>('.booking-calendar [label="5"]')!.click();
  await expect.poll(() => root.textContent).toContain("Dinner");
  press(root, "21:00");
  root.querySelectorAll<HTMLElement>(".party-count wt-choice-tile")[3]!.click();
  await expect.poll(() => root.textContent).toContain("4 guests");
  expect(root.querySelector(".booking-calendar [selected]")?.getAttribute("label")).toBe("5");
  expect(root.textContent).toContain("Fri 5 Feb");
});

it.each([390, 1280])("keeps times and retries a failed calendar turn at %i", async (width) => {
  await viewport(width, 844);
  let fail!: () => void;
  let attempts = 0;
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (!url.pathname.includes("/days/")) return [time];
    if (url.searchParams.get("from") !== "2027-02-09") return { "2027-01-09": "open" };
    if (++attempts <= 2)
      return new Promise((_, reject) => {
        fail = reject;
      });
    return { "2027-02-20": "open" };
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  if (width === 390) press(root, "More…");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    press(root, "›");
    vi.advanceTimersByTime(5000);
    const waiting = root.querySelector(".first-read-notice")!;
    expect(waiting.textContent).toContain("Still waiting for the box…");
    const bottom = root.querySelector(".booking-calendar")!.getBoundingClientRect().bottom;
    expect.soft(waiting.getBoundingClientRect().top).toBeGreaterThanOrEqual(bottom);
    expect.soft(root.textContent).toContain("Dinner");
  } finally {
    vi.useRealTimers();
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    fail();
    await expect.poll(() => root.querySelector("wt-button")).toBeTruthy();
    const retry = root.querySelector<HTMLElement>("wt-button")!;
    expect.soft(retry.getBoundingClientRect().width).toBeGreaterThan(0);
    expect.soft(root.textContent).toContain("Dinner");
    expect.soft(document.activeElement === retry).toBe(true);
    expect.soft(root.querySelector("[href^=tel]")?.checkVisibility()).toBe(true);
    retry.click();
  }
  await expect.poll(() => root.textContent).toContain("February 2027");
  expect(document.activeElement?.textContent).toBe("February 2027");
  expect(getComputedStyle(document.activeElement!).outlineStyle).toBe("none");
  expect(root.textContent).toContain("Dinner");
});

it("offers the nearest terrace dates around 20 February", async () => {
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    const day = url.searchParams.get("day");
    const zoneIds = day === "2027-02-20" ? ["room"] : time.zoneIds;
    if (day) return [{ ...time, businessDay: day, date: day, zoneIds }];
    const from = url.searchParams.get("from");
    if (!url.searchParams.has("zone"))
      return from === place.today
        ? { [place.today]: "open" }
        : { "2027-02-19": "open", "2027-02-20": "open", "2027-02-21": "open" };
    if (from === "2027-02-05") return { "2027-02-19": "open", "2027-02-21": "open" };
    return { "2027-02-20": "full" };
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  if (!root.querySelector(".booking-calendar")) press(root, "More…");
  press(root, "›");
  await expect.poll(() => root.textContent).toContain("February 2027");
  press(root, "20");
  await expect.poll(() => root.textContent).toContain("Dinner");
  press(root, "Terrace");
  await expect.poll(() => root.querySelectorAll("wt-menu-row").length).toBe(3);
  expect(root.querySelectorAll("wt-menu-row")[1]?.getAttribute("label")).toContain("Fri 19 Feb");
  expect(root.querySelectorAll("wt-menu-row")[2]?.getAttribute("label")).toContain("Sun 21 Feb");
});
it.each([390, 1280])("never restores old times on a failed party change at %i", async (width) => {
  await viewport(width, 900);
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (url.searchParams.get("from") === "2027-02-09") return {};
    if (url.searchParams.get("party") === "4") throw Error("offline");
    return url.pathname.includes("/days/") ? { [place.today]: "open" } : [time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  root.querySelectorAll<HTMLElement>(".party-count wt-choice-tile")[3]!.click();
  await expect.poll(() => root.querySelector("[role=alert]")).toBeTruthy();
  if (width === 390) press(root, "More…");
  expect.soft(root.querySelector("[role=alert]")!.getBoundingClientRect().width).toBeGreaterThan(0);
  expect
    .soft(root.querySelector<HTMLButtonElement>(".booking-month strong + button")!.disabled)
    .toBe(true);
  expect.soft(root.querySelector("[href^='tel:']")?.checkVisibility()).toBe(true);
  const retry = root.querySelector("wt-button:not([href])")!.getBoundingClientRect();
  const call = root.querySelector("[href^=tel]")!.getBoundingClientRect();
  if (width === 390) {
    expect(call.top - retry.bottom).toBeGreaterThanOrEqual(8);
    expect(call.width).toBe(root.querySelector("[role=alert]")!.getBoundingClientRect().width);
    expect(retry.width).toBe(call.width);
  } else expect(call.left - retry.right).toBeGreaterThanOrEqual(8);
  press(root, "›");
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(root.textContent).not.toContain("Dinner");
  expect(root.querySelector("[role=alert]")).toBeTruthy();
});

it("lets a guest retry when the next month never answers", async () => {
  await viewport(1280, 844);
  const root = open({ front }, (url) =>
    url.pathname.includes("/place/")
      ? place
      : url.pathname.includes("/days/")
        ? { [place.today]: "open" }
        : [time],
  );
  await expect.poll(() => root.textContent).toContain("Dinner");
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const deadline = vi
    .spyOn(AbortSignal, "timeout")
    .mockImplementation((ms) => timeout(ms === 10000 ? 1 : ms));
  onTestFinished(() => {
    deadline.mockRestore();
  });
  vi.spyOn(window, "fetch").mockImplementationOnce(
    (_, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      }),
  );
  press(root, "›");
  await expect.poll(() => root.querySelector("wt-button")).toBeTruthy();
  root.querySelector<HTMLElement>("wt-button")!.click();
  await expect.poll(() => root.textContent).toContain("February 2027");
});

it("finds February when January starts with 31 full days", async () => {
  await viewport(390, 844);
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return { ...place, today: "2027-01-01" };
    if (url.pathname.includes("/days/"))
      return url.searchParams.get("from") === "2027-02-01"
        ? { "2027-02-01": "open" }
        : { "2027-01-01": "full", "2027-01-31": "full" };
    return [{ ...time, businessDay: "2027-02-01", date: "2027-02-01" }];
  });
  await expect.poll(() => root.querySelector(".booking-days")).toBeTruthy();
  expect(root.textContent).toContain("Dinner");
});
it("does not silently substitute indoors for Terrace", async () => {
  await viewport(390, 844);
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    if (url.pathname.includes("/days/"))
      return url.searchParams.has("zone")
        ? { "2027-01-10": "closed" }
        : { "2027-01-09": "open", "2027-01-10": "open" };
    const date = "2027-01-10";
    const inside = { ...time, businessDay: date, date, zoneIds: ["room"], period: "Inside only" };
    return [url.searchParams.get("day") === date ? inside : time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  press(root, "Terrace");
  press(root, "Sun 10");
  await expect
    .poll(() => root.querySelector(".booking-days [selected]")?.getAttribute("label"))
    .toBe("Sun 10");
  await expect.poll(() => root.textContent).toContain("Terrace: no availability");
  expect(root.querySelector(".book-times")).toBeNull();
  root
    .querySelector('wt-menu-row[label="Dining room"]')!
    .shadowRoot!.querySelector("button")!
    .click();
  await expect.poll(() => root.textContent).toContain("Inside only");
  expect(document.activeElement?.getAttribute("label")).toBe("Dining room");
});

it("keeps Call visible in a full calendar and refreshes the venue day", async () => {
  await viewport(390, 844);
  let today = place.today;
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return { ...place, today, largestParty: 12 };
    if (url.pathname.includes("/days/"))
      return { [today]: url.searchParams.get("party") === "10" ? "too_many" : "open" };
    return [time];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  today = "2027-01-10";
  root.querySelectorAll<HTMLElement>(".party-count wt-choice-tile")[9]!.click();
  await expect.poll(() => root.textContent).toContain("no availability");
  press(root, "More…");
  expect.soft(root.textContent).toContain("Sun 10 Jan");
  expect.soft(root.querySelector(".booking-calendar wt-choice-tile:not([disabled])")).toBeNull();
  expect(root.querySelector("[href^='tel:']")?.checkVisibility()).toBe(true);
});
it("uses the venue language for a booking address without a translation", () => {
  const menus = [{ address: "food", name: "Food" }];
  const root = open({ front: { ...front, language: "fr", defaultLanguage: "es", menus } });
  expect(root.querySelector("wt-menu-row")?.getAttribute("href")).toBe("/fr/reservar/sol");
});

it("keeps Call when dates fail on opening", async () => {
  const root = open({ front }, (url) => {
    if (url.pathname.includes("/place/")) return place;
    throw Error("offline");
  });
  await expect.poll(() => root.querySelector("[role=alert]")).toBeTruthy();
  expect(root.querySelector("[href^=tel]")?.checkVisibility()).toBe(true);
});

it("keeps Call without declaring a later unread month full", async () => {
  const root = open({ front }, (url) =>
    url.pathname.includes("/place/") ? { ...place, furthest: "2027-03-16" } : {},
  );
  await expect.poll(() => root.textContent).toContain("no availability for 2 guests");
  expect(root.querySelector("[href^=tel]")?.checkVisibility()).toBe(true);
  expect(root.textContent).not.toContain("Online booking is full");
});

it.each(["ca", "gl", "en"])("ends each unavailable date once in %s", async (language) => {
  const root = open({ front: { ...front, language } }, (url) =>
    url.pathname.includes("/place/") ? { ...place, today: "2027-02-02" } : {},
  );
  await expect.poll(() => root.querySelector("h3[role=status]")).toBeTruthy();
  expect.soft(root.querySelector("h3[role=status]")!.textContent).toMatch(/[^.][.]$/);
  root.querySelectorAll<HTMLElement>(".party-count wt-choice-tile")[8]!.click();
  await expect.poll(() => root.querySelector(".party-limit")).toBeTruthy();
  expect(root.querySelector(".party-limit")!.textContent).toMatch(/[^.][.]$/);
  if (language === "en")
    expect(root.textContent).toContain("Online booking is full for 9 or more guests.");
});

it("waits for the running read and serves the last of three quick party changes", async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let active = 0;
  let peak = 0;
  let hold = false;
  const root = open({ front }, async (url) => {
    if (url.pathname.includes("/place/")) {
      peak = Math.max(peak, ++active);
      if (active > 2) throw Error("429");
      if (hold) await held;
      active--;
      return place;
    }
    const party = url.searchParams.get("party");
    if (url.pathname.includes("/days/")) return { [restaurant.today]: "open" };
    return [{ ...time, period: "Dinner for " + party }];
  });
  await expect.poll(() => root.textContent).toContain("Dinner for 2");
  hold = true;
  const tiles = root.querySelectorAll<HTMLElement>(".party-count wt-choice-tile");
  tiles[2]!.click();
  await expect.poll(() => active).toBe(1);
  tiles[3]!.click();
  tiles[4]!.click();
  release();
  await expect.poll(() => root.textContent).toContain("Dinner for 5");
  expect(peak).toBe(1);
});

async function details(slot = {}, overrides = {}, area = "") {
  const root = open({ booking: "sol", front }, (url) => {
    if (url.pathname.includes("/place/")) return { ...place, ...overrides };
    if (url.pathname.includes("/days/")) return { "2027-01-09": "open" };
    return [{ ...time, ...slot }];
  });
  await expect.poll(() => root.textContent).toContain("Dinner");
  if (area) press(root, area);
  press(root, "21:00");
  press(root, "Continue");
  await expect.poll(() => root.textContent).toContain("Your details");
  return root;
}

it("keeps contact details and allergy choices when changing the time", async () => {
  const root = await details();
  expect(
    root.querySelector("a[href='https://example.com/privacy']")!.getBoundingClientRect().height,
  ).toBeGreaterThanOrEqual(44);
  expect(root.textContent).not.toContain("Dogs welcome");
  expect(root.textContent).toContain("Sat 9 Jan 21:00");
  const input = fill(root);
  press(root, "Yes");
  press(root, "Book table");
  expect(root.querySelector(".allergen-grid[aria-invalid=true] button")).toBe(
    document.activeElement,
  );
  expect(root.querySelector("footer wt-button[disabled]")).toBeTruthy();
  press(root, "Nuts");
  expect(root.querySelector("footer wt-button:not([disabled])")?.textContent.trim()).toBe(
    "Book table",
  );
  press(root, "Change");
  await expect.poll(() => root.textContent).toContain("Continue");
  press(root, "Continue");
  await expect.poll(() => input("note").value).toBe("Birthday");
  expect(input("email").value).toBe("laura@example.com");
  expect(root.querySelector("[aria-pressed=true]")?.textContent).toContain("Nuts");
});

it.each([
  ["always", null, "Bookings must"],
  ["notice", 1, "Bookings with less than 1 hour’s notice must"],
  ["partySize", 1, "Bookings for more than 1 guest must"],
  ["partySize", 6, "Bookings for more than 6 guests must"],
  ["notice", 2, "Bookings with less than 2 hours’ notice must"],
])("explains %s before the guest sends a request", async (asks, asksLimit, reason) => {
  const root = await details({ asks, asksLimit }, { privacyNoticeUrl: undefined });
  expect(root.textContent).toContain(
    reason + " be confirmed by our staff. We will get back to you as soon as possible.",
  );
  expect(root.querySelector("footer wt-button")?.textContent.trim()).toBe("Send request");
  expect(root.textContent).not.toContain("Privacy notice");
});

function fill(root: HTMLElement) {
  const input = (field: string) =>
    root
      .querySelector('[name="' + field + '"]')!
      .shadowRoot!.querySelector<HTMLInputElement | HTMLTextAreaElement>("input,textarea")!;
  for (const [field, value] of Object.entries({
    name: "Laura",
    phone: "+34600000002",
    email: "laura@example.com",
    note: "Birthday",
  })) {
    input(field).value = value;
    input(field).dispatchEvent(new Event("input", { bubbles: true }));
  }
  return input;
}
const booked = {
  key: "private",
  booking: {
    status: "booked",
    businessDay: time.businessDay,
    name: "Laura",
    party: 2,
    zone: null,
    date: time.date,
    time: time.time,
    until: "23:00",
    arrivesAt: "2027-01-09T20:00:00Z",
    untilAt: "2027-01-09T22:00:00Z",
    changeUntil: "2027-01-09T18:00:00Z",
    canCancel: true,
    lateMinutes: 15,
    venue: { ...place.venue, address: "1 Main Street" },
  },
};

it("retries the same booking after losing the answer and downloads the confirmed time", async () => {
  const root = await details();
  fill(root);
  press(root, "Yes");
  press(root, "Nuts");
  const send = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(Response.json(booked, { status: 201 }));
  vi.stubGlobal("fetch", send);
  press(root, "Book table");
  await expect.poll(() => root.textContent).toContain("We could not confirm your booking.");
  press(root, "Try again");
  await expect.poll(() => root.textContent).toContain("Your table is booked");
  const [url, init] = send.mock.calls[0]!;
  expect(url).toBe("/_book/api/bookings");
  expect(init).toMatchObject({ method: "POST", credentials: "omit" });
  expect(JSON.parse(init.body)).toEqual({
    submissionId: expect.stringMatching(/^[\da-f-]{36}$/),
    kind: "booking",
    address: "sol",
    party: 2,
    date: "2027-01-09",
    time: "21:00",
    name: "Laura",
    phone: "+34600000002",
    email: "laura@example.com",
    note: "Birthday",
    allergens: ["nuts"],
    language: "en",
  });
  expect(send.mock.calls[1]![1].body).toBe(init.body);
  expect(root.textContent).toContain("laura@example.com");
  expect(root.textContent).toContain("Nuts");
  expect(root.textContent).toContain("If you’re late, we hold your table for 15 minutes.");
  expect(root.textContent).toContain("You can change this booking until 19:00 on Sat 9 Jan.");
  expect(root.querySelector("[href^='tel:']")).toBeTruthy();
  expect(root.querySelector("[href*='maps']")?.getAttribute("href")).toContain("1%20Main%20Street");
  expect(root.querySelector("wt-foot-button-bar [icon=pencil]")?.textContent).toContain(
    "Change booking",
  );
  expect(
    root.querySelector("a[href*='maps']")!.getBoundingClientRect().height,
  ).toBeGreaterThanOrEqual(44);
  const files: Blob[] = [];
  const save = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    files.push(blob as Blob);
    return "blob:test";
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  onTestFinished(() => {
    save.mockRestore();
    click.mockRestore();
  });
  press(root, "Add to calendar");
  press(root, "Add to calendar");
  expect(click.mock.contexts.map((a) => (a as HTMLAnchorElement).download)).toEqual([
    "booking.ics",
    "booking.ics",
  ]);
  const [first, second] = await Promise.all(files.map((file) => file.text()));
  expect(first).toContain("DTSTART:20270109T200000Z");
  expect(first).not.toContain(booked.key);
  expect(first!.match(/^UID:.+/m)![0]).toBe(second!.match(/^UID:.+/m)![0]);
  const screen = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...screen));
  await page.viewport(1200, 844);
  const foot = root.querySelector("wt-foot-button-bar")!;
  expect(foot.clientWidth).toBeGreaterThanOrEqual(root.querySelector(".book-row")!.clientWidth);
  expect(root.textContent).toContain("Change booking");
  expect(root.textContent).toContain("Cancel booking");
});

it("keeps details after now full and uses the box's decision when a new time needs staff", async () => {
  const root = await details({}, { privacyNoticeUrl: undefined });
  expect(root.querySelector("#party-allergies")).toBeNull();
  const input = fill(root);
  const send = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "booking.full",
            params: { times: [{ ...time, time: "20:45" }], zones: place.zones },
          },
        },
        { status: 409 },
      ),
    )
    .mockResolvedValueOnce(
      Response.json(
        { error: { code: "booking.asks_staff", params: { asks: "always", asksLimit: null } } },
        { status: 409 },
      ),
    )
    .mockResolvedValueOnce(
      Response.json(
        { ...booked, booking: { ...booked.booking, status: "requested", time: "20:45" } },
        { status: 201 },
      ),
    );
  vi.stubGlobal("fetch", send);
  press(root, "Book table");
  await expect.poll(() => root.textContent).toContain("21:00 is now full");
  expect(root.querySelector('wt-menu-row[label="Dining room"]')?.getAttribute("value")).toBe(
    "21:00",
  );
  expect(root.querySelector("h3")).toBeNull();
  const original = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...original));
  await page.viewport(390, 844);
  await document.fonts.ready;
  const label = root
    .querySelector(".book-times wt-choice-tile")!
    .shadowRoot!.querySelector('[part="label"]')!;
  const range = document.createRange();
  range.selectNodeContents(label);
  expect(range.getClientRects().length).toBe(1);
  press(root, "20:45");
  await expect.poll(() => input("name").value).toBe("Laura");
  press(root, "Book table");
  await expect.poll(() => root.textContent).toContain("Bookings must be confirmed");
  expect(root.querySelector("[role=alert]")?.textContent).toContain("Bookings must");
  press(root, "Send request");
  await expect.poll(() => root.textContent).toContain("Request sent");
  const bodies = send.mock.calls.map((call) => JSON.parse(call[1].body));
  expect(bodies[1].kind).toBe("booking");
  expect(bodies[2].submissionId).toBe(bodies[1].submissionId);
  expect(bodies[2]).toMatchObject({ kind: "request", time: "20:45" });
  expect(bodies[1]).toEqual({
    ...bodies[0],
    phone: "+34600000002",
    note: "Birthday",
    time: "20:45",
    allergens: [],
    submissionId: expect.any(String),
  });
  expect(bodies[1].submissionId).not.toBe(bodies[0].submissionId);
  expect(root.textContent).toContain(
    "We have received your request but it has not been confirmed yet.",
  );
  expect(root.textContent).toContain("Withdraw request");
  expect(root.textContent).not.toContain("hold your table");
  expect(root.querySelector("[download]")).toBeNull();
  expect(root.textContent).not.toContain("Add to calendar");
  expect(root.querySelector("wt-foot-button-bar")?.textContent).toContain("Withdraw request");
});

it.each([
  ["booking.too_late", "It’s too late to book this time."],
  ["booking.not_open", "This time is not open for booking."],
  ["booking.too_many", "There is no availability for 2 guests on Sat 9 Jan."],
  ["request.invalid", "Invalid phone number."],
  ["limit.reached", "Too many requests."],
])("explains %s without losing the guest's choices", async (code, message) => {
  const root = await details();
  const input = fill(root);
  press(root, "No");
  vi.stubGlobal("fetch", async () =>
    Response.json({ error: { code, params: { field: "phone" } } }, { status: 409 }),
  );
  press(root, "Book table");
  await expect
    .poll(() =>
      code === "request.invalid"
        ? input("phone").getRootNode().textContent
        : root.querySelector(".form-message")?.textContent,
    )
    .toContain(message);
  expect(input("phone").value).toBe("+34600000002");
  expect(root.textContent).toContain("Change");
});

it.each([
  ["Book table", "We could not confirm your booking."],
  ["Send request", "We don’t know whether your request arrived."],
] as const)("keeps %s pending after a 503", async (button, message) => {
  const root = await details(button === "Book table" ? {} : { asks: "always" }, {
    privacyNoticeUrl: undefined,
  });
  fill(root);
  const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
    Response.json({ error: { code: "venue.unavailable", params: {} } }, { status: 503 }),
  );
  vi.stubGlobal("fetch", send);
  press(root, button);
  await expect.poll(() => root.innerText).toContain("Try again");
  expect(root.innerText).toContain(message);
  press(root, "Try again");
  expect(send.mock.calls[1]![1].body).toBe(send.mock.calls[0]![1].body);
});

it("keeps the original booking through a lost reply, reload and rate limit", async () => {
  const root = await details();
  fill(root);
  press(root, "Yes");
  press(root, "Nuts");
  const send = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("lost reply"))
    .mockResolvedValueOnce(Response.json({ error: { code: "limit.reached" } }, { status: 429 }))
    .mockResolvedValueOnce(Response.json(booked, { status: 201 }));
  vi.stubGlobal("fetch", send);
  press(root, "Book table");
  await expect.poll(() => root.textContent).toContain("We could not confirm your booking.");
  root.remove();
  document.querySelector("#customer-menu-data")!.remove();
  const next = open({ booking: "sol", front }, (url) =>
    url.pathname.includes("/place/") ? place : [],
  );
  await expect.poll(() => next.textContent).toContain("Try again");
  expect(next.querySelector<HTMLInputElement>('[name="name"]')?.value).toBe("Laura");
  expect(next.querySelector("[aria-pressed=true]")?.textContent).toContain("Nuts");
  vi.stubGlobal("fetch", send);
  press(next, "Try again");
  await expect.poll(() => next.textContent).toContain("Too many requests");
  expect(next.querySelector("[inert] [name=name]")).toBeTruthy();
  press(next, "Try again");
  await expect.poll(() => next.textContent).toContain("Your table is booked");
  expect(send.mock.calls.map((call) => call[1].body)).toEqual(
    Array(3).fill(send.mock.calls[0]![1].body),
  );
  expect(sessionStorage.getItem("booking:sol")).toBeNull();
});

it("uses the first offered language and keeps the number until a refused booking changes", async () => {
  const root = await details({}, { languages: ["fr", "es"], privacyNoticeUrl: undefined });
  const input = fill(root);
  const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
    Response.json({ error: { code: "booking.too_late" } }, { status: 409 }),
  );
  vi.stubGlobal("fetch", send);
  for (let i = 0; i < 3; i++) {
    if (i === 2) {
      input("name").value = "Laura Vega";
      input("name").dispatchEvent(new Event("input", { bubbles: true }));
    }
    press(root, "Book table");
    await expect.poll(() => root.textContent).toContain("It’s too late to book this time.");
  }
  const bodies = send.mock.calls.map((call) => JSON.parse(String(call[1].body)));
  expect(bodies[0].language).toBe("fr");
  expect(bodies[1]).toEqual(bodies[0]);
  expect(bodies[2].submissionId).not.toBe(bodies[0].submissionId);
});

it("keeps a desktop request on one line and focuses the result after sending", async () => {
  const size = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...size));
  await page.viewport(1200, 900);
  const root = await details({ asks: "notice", asksLimit: 2 });
  fill(root);
  press(root, "No");
  await document.fonts.ready;
  const button = root.querySelector<HTMLElement>("footer wt-button")!;
  const range = document.createRange();
  range.selectNodeContents(button);
  expect.soft(range.getClientRects().length).toBe(1);
  vi.stubGlobal("fetch", async () =>
    Response.json({ ...booked, booking: { ...booked.booking, status: "requested" } }),
  );
  press(root, "Send request");
  expect.soft(button.hasAttribute("loading")).toBe(true);
  await expect.poll(() => root.textContent).toContain("Request sent");
  expect(document.activeElement === root.querySelector("h2")).toBe(true);
});

it.each(["", "Terrace"])(
  "refreshes availability after a time fills up with area %s",
  async (area) => {
    const root = await details({}, {}, area);
    fill(root);
    press(root, "No");
    vi.stubGlobal("fetch", async (url: string) =>
      url.endsWith("/bookings")
        ? Response.json(
            { error: { code: "booking.full", params: { times: [], zones: [] } } },
            { status: 409 },
          )
        : Response.json(
            url.includes("/place/")
              ? place
              : url.includes("/days/")
                ? { "2027-01-09": "open" }
                : [{ ...time, time: "22:00" }],
          ),
    );
    press(root, "Book table");
    await expect.poll(() => root.textContent).toContain("21:00 is now full");
    expect.soft(document.activeElement === root.querySelector("h2")).toBe(true);
    expect(root.textContent).toContain(
      area
        ? "Terrace: no availability for 2 guests on Sat 9 Jan."
        : "There is no availability for 2 guests on Sat 9 Jan.",
    );
    expect(root.textContent).not.toContain("Free for");
    press(root, "Choose another day");
    await expect
      .poll(() => root.querySelector(".book-times wt-choice-tile")?.getAttribute("label"))
      .toBe("22:00");
    expect(root.textContent).not.toContain("Continue");
  },
);

it("marks missing answers only on first press and focuses the first invalid contact", async () => {
  const root = await details();
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  expect(root.querySelector("footer wt-button:not([disabled])")).toBeTruthy();
  expect(root.querySelector("[aria-invalid=true]")).toBeNull();
  press(root, "Book table");
  expect(document.activeElement).toBe(root.querySelector("[name=name]"));
  expect(root.querySelector("[aria-labelledby=party-allergies][aria-invalid=true]")).toBeTruthy();
  expect(root.querySelector("footer [role=alert]")?.textContent).toContain(
    "4 fields are not valid.",
  );
  const title = getComputedStyle(root.querySelector("#party-allergies")!).color;
  for (const tile of root.querySelectorAll("[aria-invalid=true] wt-choice-tile"))
    expect(getComputedStyle(tile.shadowRoot!.querySelector("button")!).borderTopColor).toBe(title);
  for (const field of root.querySelectorAll("wt-input")) {
    await expect
      .poll(() => field.shadowRoot!.querySelector("input")?.getAttribute("aria-invalid"))
      .toBe("true");
  }
  const input = fill(root);
  press(root, "Yes");
  expect(root.querySelectorAll("h3 [data-required]")).toHaveLength(2);
  expect(root.querySelector("footer [role=alert]")?.textContent).toContain("1 field is not valid.");
  expect(input("phone").maxLength).toBe(40);
  expect(input("note").localName).toBe("textarea");
  press(root, "No");
  for (const [field, value, message] of [
    ["phone", "123", "Invalid phone number."],
    ["email", "ana@", "Invalid email address."],
  ] as const) {
    input(field).value = value;
    input(field).dispatchEvent(new Event("input", { bubbles: true }));
    await expect.poll(() => input(field).getRootNode().textContent).toContain(message);
  }
  expect(send).not.toHaveBeenCalled();
});

it("keeps the reason for a request beside a refusal", async () => {
  const first = await details({ asks: "always" }, { privacyNoticeUrl: undefined });
  fill(first);
  vi.stubGlobal("fetch", async () => Response.error());
  press(first, "Send request");
  const offline = "We don’t know whether your request arrived.";
  await expect.poll(() => first.innerText).toContain("Try again");
  expect(first.innerText).toContain(offline);
  first.remove();
  document.querySelector("#customer-menu-data")!.remove();
  const root = open({ booking: "sol", front }, () => ({ ...place, privacyNoticeUrl: undefined }));
  await expect.poll(() => root.innerText).toContain("Try again");
  expect(root.innerText).toContain(offline);
  vi.stubGlobal("fetch", async () =>
    Response.json({ error: { code: "booking.too_late" } }, { status: 409 }),
  );
  press(root, "Try again");
  await expect
    .poll(() => root.querySelector("footer .form-message[role=alert]")?.textContent)
    .toContain("It’s too late to book this time.");
  expect(root.querySelector("footer span[role=alert]")?.textContent).toContain(
    "Bookings must be confirmed",
  );
});

it("restores unsent details and an unfinished allergy answer after changing language", async () => {
  const root = await details();
  fill(root);
  press(root, "Yes");
  root.remove();
  document.querySelector("#customer-menu-data")!.remove();
  const next = open({ booking: "sol", front: { ...front, language: "es" } }, (url) =>
    url.pathname.includes("/place/") ? place : [],
  );
  await expect
    .poll(() => next.querySelector<HTMLInputElement>('[name="name"]')?.value)
    .toBe("Laura");
  expect(next.querySelector<HTMLTextAreaElement>('[name="note"]')?.value).toBe("Birthday");
  expect(next.querySelector(".allergen-grid")).toBeTruthy();
  expect(next.querySelector(".book-summary")?.textContent).toContain("21:00");
  expect(next.querySelector("article")?.lang).toBe("es");
});

it("returns from details to fresh times on browser Back without losing the guest", async () => {
  const root = await details();
  fill(root);
  press(root, "No");
  expect(history.state?.bookingDetails).toBe(true);
  history.back();
  await expect.poll(() => root.textContent).toContain("Continue");
  press(root, "Continue");
  expect(root.querySelector<HTMLInputElement>("[name=name]")?.value).toBe("Laura");
  await expect
    .poll(() =>
      root
        .querySelector("[data-allergy-none]")
        ?.shadowRoot?.querySelector("button")
        ?.getAttribute("aria-pressed"),
    )
    .toBe("true");
});

it("names the evening as well as the actual arrival date after midnight", async () => {
  const root = await details({}, { privacyNoticeUrl: undefined });
  fill(root);
  const late = {
    ...booked.booking,
    date: "2027-01-10",
    time: "00:15",
    until: "02:15",
    arrivesAt: "2027-01-09T23:15:00Z",
    untilAt: "2027-01-10T01:15:00Z",
  };
  vi.stubGlobal("fetch", async () => Response.json({ ...booked, booking: late }));
  press(root, "Book table");
  await expect.poll(() => root.textContent).toContain("Your table is booked");
  expect(root.textContent.replaceAll("\u2060", "").replaceAll("\u00a0", " ")).toContain(
    "Saturday night, 00:15–02:15 (Sun 10 Jan)",
  );
});

it("fits allergy names at double text size", async () => {
  const size = document.documentElement.style;
  const before = size.fontSize;
  onTestFinished(() => {
    size.fontSize = before;
  });
  const root = await details();
  size.fontSize = "200%";
  press(root, "Yes");
  await document.fonts.ready;
  for (const pill of root.querySelectorAll(".toggle-pill"))
    expect(pill.scrollWidth).toBeLessThanOrEqual(pill.clientWidth);
});

it("retries without hidden allergy answers under the original submission id", async () => {
  const root = await details();
  fill(root);
  press(root, "Yes");
  press(root, "Nuts");
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.error())
    .mockResolvedValueOnce(Response.json(booked, { status: 201 }));
  vi.stubGlobal("fetch", send);
  press(root, "Book table");
  await expect.poll(() => root.textContent).toContain("Try again");
  root.remove();
  document.querySelector("#customer-menu-data")!.remove();
  const next = open({ booking: "sol", front }, () => ({ ...place, privacyNoticeUrl: undefined }));
  await expect.poll(() => next.textContent).toContain("Try again");
  expect(next.textContent).not.toContain("Privacy notice");
  vi.stubGlobal("fetch", send);
  press(next, "Try again");
  await expect.poll(() => next.textContent).toContain("Your table is booked");
  expect(JSON.parse(send.mock.calls[1]![1].body)).toEqual({
    ...JSON.parse(send.mock.calls[0]![1].body),
    allergens: [],
  });
});

it.each(["off", "paused", "not_offered"])(
  "shows available contact and change actions after %s",
  async (state) => {
    await viewport(390, 844);
    const noPhone = state === "not_offered";
    const root = await details({}, noPhone ? { venue: { ...place.venue, phone: null } } : {});
    fill(root);
    press(root, "No");
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: { code: "booking." + state } }, { status: 409 }),
    );
    press(root, "Book table");
    await expect
      .poll(() => root.textContent)
      .toContain(
        state !== "paused" ? "No online bookings right now." : "No online bookings today.",
      );
    const heading = root.querySelector("h2")!.getBoundingClientRect();
    const message = root.querySelector(".book-message")!.getBoundingClientRect();
    expect(message.top - heading.bottom).toBeCloseTo(12, 0);
    if (noPhone) {
      expect(root.querySelector("footer")).toBeNull();
      return;
    }
    expect(root.querySelector("[href^='tel:']")).toBeTruthy();
    expect(root.textContent).not.toContain("Book table");
    expect.soft(document.activeElement?.textContent?.trim()).toBe("Book a table");
    expect.soft(root.querySelector("p[role=alert]")?.textContent).toContain("No online bookings");
    expect(root.querySelector("footer wt-button")?.hasAttribute("href")).toBe(true);
    expect(root.textContent?.includes("Change")).toBe(state === "paused");
    root.remove();
    document.querySelector("#customer-menu-data")!.remove();
    const next = open({ booking: "sol", front }, (url) =>
      url.pathname.includes("/place/") ? { ...place, state } : { "2027-01-09": "open" },
    );
    await expect.poll(() => next.textContent).toContain("No online bookings");
    expect(next.textContent).not.toContain("Your details");
  },
);

it.each([false, true])(
  "keeps the result in memory when switching language, request %s",
  async (request) => {
    const root = await details(
      { asks: request ? "always" : null },
      { privacyNoticeUrl: undefined },
    );
    const input = fill(root);
    const send = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          { ...booked, booking: { ...booked.booking, status: request ? "requested" : "booked" } },
          { status: 201 },
        ),
      );
    vi.stubGlobal("fetch", send);
    input("note").focus();
    await userEvent.keyboard("{Enter}");
    expect(input("note").value).toContain("\n");
    if (request) press(root, "Send request");
    else {
      input("email").focus();
      await userEvent.keyboard("{Enter}");
    }
    await expect
      .poll(() => root.textContent)
      .toContain(request ? "Request sent" : "Your table is booked");
    const link = root.querySelector<HTMLAnchorElement>("a[hreflang=es]")!;
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.href = "#";
    expect(link.dispatchEvent(click)).toBe(false);
    const words = guestMenuWords("es", "en").text;
    expect(root.textContent).toContain(request ? words.requestSent! : words.tableBooked!);
    expect(root.textContent).toContain("Laura");
    expect(send).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("booking:sol")).toBeNull();
  },
);
