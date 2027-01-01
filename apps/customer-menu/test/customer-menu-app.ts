import { expect, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import type { CustomerMenuPhotoSize, PublicGuestMenu } from "@waitron/shared";
import type { CustomerMenuSnapshot } from "../src/customer-menu-snapshot.js";
import { mountCustomerMenu } from "../src/main.js";
import "../src/main.css";

export const image = `${"a".repeat(64)}.webp`;
export const dishPhotos = {
  list: "/_customer-menu/photos/roast-pepper-square.webp",
  detail: "/_customer-menu/photos/roast-pepper-detail.webp",
};
export const menu: PublicGuestMenu = {
  name: "Lunch for guests",
  language: "en",
  languages: ["en", "es"],
  members: [
    {
      kind: "product",
      name: "Roast pepper",
      description: "",
      image,
      price: { min: "6.50", max: "6.50" },
      unit: "",
      allergens: {},
      dietary: [],
      variants: [],
      modifiers: [],
    },
  ],
};

export function openMenu(
  photos: CustomerMenuPhotoSize,
  photoUrls: Record<string, typeof dishPhotos>,
  published = menu,
  appearance?: unknown,
  logoUrl?: string,
  {
    order,
    address = "lunch",
    cloudOrigin,
    fontUrls,
    defaultLanguage = "en",
  }: {
    order?: NonNullable<CustomerMenuSnapshot["order"]>;
    address?: string;
    cloudOrigin?: string;
    fontUrls?: Record<string, string>;
    defaultLanguage?: string;
  } = {},
) {
  const data = document.createElement("script");
  data.type = "application/json";
  data.id = "customer-menu-data";
  data.textContent = JSON.stringify({
    address,
    order,
    defaultLanguage,
    photos,
    menu: published,
    photoUrls,
    logoUrl,
    fontUrls,
    appearance,
    cloudOrigin,
  });
  const main = document.createElement("main");
  main.id = "customer-menu";
  document.body.append(data, main);
  mountCustomerMenu(document);
  return main;
}

const viewport = [innerWidth, innerHeight] as const;
export async function clearCustomerMenu() {
  for (const entry of Object.keys(sessionStorage))
    if (entry.startsWith("collection-number:") || entry.startsWith("collection-changed:"))
      sessionStorage.removeItem(entry);
  localStorage.removeItem("collection-active-payment");
  sessionStorage.removeItem("collection-time");
  sessionStorage.removeItem("collection-contact");
  for (const left of document.querySelectorAll("#customer-menu")) left.remove();
  document.querySelector("#customer-menu-data")?.remove();
  document.documentElement.lang = "en";
  document.documentElement.style.removeProperty("color-scheme");
  document.title = "";
  if (innerWidth !== viewport[0] || innerHeight !== viewport[1]) await page.viewport(...viewport);
}

export const dishId = "e63762b0-da86-4f4e-920b-23de0e97ab33";
export const shareableDish = { ...menu.members[0]!, dishId, kind: "product" } as Extract<
  PublicGuestMenu["members"][number],
  { kind: "product" }
>;

export function atPath(path: string) {
  const url = location.href;
  const state = history.state;
  const scrollRestoration = history.scrollRestoration;
  onTestFinished(() => {
    history.replaceState(state, "", url);
    expect(history.scrollRestoration).toBe(scrollRestoration);
  });
  history.replaceState(null, "", path);
}

export function startBasketCheck(table: string) {
  atPath("/_order/t/" + table);
  const key = JSON.stringify(["guest-basket", location.pathname, "lunch"]);
  onTestFinished(() => {
    sessionStorage.removeItem(key);
    vi.restoreAllMocks();
  });
  const read = vi.spyOn(window, "fetch").mockImplementation(async () =>
    Response.json({
      menuVersionId: "lunch",
      ordering: { state: "open" },
      soldOut: { products: [], optionLabels: [] },
    }),
  );
  const order = { place: "garden", label: "Garden", visit: true };
  return { read, order };
}

export const emptyBill = { courses: [], setMenus: [], discount: "0.00", total: "0.00" };

export async function seatedBasket(
  {
    stayOnMenu,
    ...questions
  }: { payFirst?: boolean; askGuests: boolean; guests?: number; stayOnMenu?: boolean },
  refusal?: string,
  extras: string[] = [],
  recheck?: () => Response | Promise<Response>,
  unanswered = false,
  paid: boolean | "another-open" = false,
) {
  const code = crypto.randomUUID();
  const { read, order } = startBasketCheck(code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    sessionStorage.removeItem("guest-visit:" + code);
    sessionStorage.removeItem("guest-bill:" + code);
  });
  const bill = { billId: "first", number: 1, name: null };
  let inFlight: string | null = null;
  const sends: RequestInit[] = [];
  const checks: RequestInit[] = [];
  let release!: (response: Response) => void;
  const first = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const quote = (price: string) =>
    Response.json({
      lines: [{ key: "0", price }],
      differences: [{ key: null, what: "price" }],
      total: price,
    });
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass: "signed" });
    if (url === "/_order/api/orders") {
      inFlight = sessionStorage.getItem("guest-send:" + location.pathname);
      sends.push(init!);
      if (refusal === "wait" || (unanswered && sends.length === 1))
        return new Response(null, { status: 429, headers: { "Retry-After": "61" } });
      if (refusal === "table.seated" && sends.length > 1)
        return Response.json({ table: {}, lineIds: ["pepper"] });
      if (refusal === "table.waiting" && sends.length === 2)
        return Response.json(
          { error: { code: "order.changed", params: await quote("8.00").json() } },
          { status: 409 },
        );
      if (refusal && !refusal.startsWith("allergy")) {
        if (refusal === "bill.closed") bill.billId = "merged";
        return Response.json({ error: { code: refusal, params: {} } }, { status: 409 });
      }
      if (sends.length === 1) {
        const params = refusal === "allergy" ? newAllergy : await quote("8.00").json();
        if (refusal === "allergy-price") params.warnings = newAllergy.warnings;
        return Response.json({ error: { code: "order.changed", params } }, { status: 409 });
      }
      return Response.json({ table: {}, lineIds: ["pepper"] });
    }
    if (url === "/_order/api/check") {
      if (!checks.length && JSON.parse(String(init!.body)).dishes.length < extras.length + 1)
        return first.then((response) => response.clone());
      checks.push(init!);
      return checks.length === 1 ? first : (recheck?.() ?? quote("14.00"));
    }
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    const second = { billId: "second", number: 2, name: null, paid: false };
    const free = refusal === "table.seated" && !sends.length;
    const view = {
      table: { name: "Garden", area: "Outside" },
      ordering: { state: "open" },
      payFirst: false,
      call: "none",
      ...questions,
      bills: free
        ? []
        : [
            { ...bill, paid: !!paid },
            ...(paid === "another-open" && url !== "/_order/api/table" ? [second] : []),
          ],
      bill:
        free || url === "/_order/api/table"
          ? undefined
          : { ...emptyBill, ...(url === "/_order/api/table/second" ? second : bill) },
    };
    return Response.json(
      url === "/_order/api/call" ? { table: { ...view, call: "calling" } } : view,
    );
  });
  const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
  openMenu(
    "none",
    {},
    {
      ...menu,
      members: [
        dish,
        ...extras.map((name) => ({ ...dish, name, productId: name, menuItemId: name })),
      ],
      ordering: { edition: "lunch", maxQuantity: 4 },
    },
    undefined,
    undefined,
    {
      order: { ...order, tablePay: questions.payFirst },
    },
  );
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  for (const name of extras) await page.getByRole("button", { name: "Add " + name }).click();
  if (!stayOnMenu) await page.getByRole("button", { name: /View order/ }).click();
  if (paid !== "another-open") await expect.poll(() => checks.length).toBe(1);
  return { checks, release, quote, sends, read, inFlight: () => inFlight };
}

export const newAllergy = {
  lines: [{ key: "0", price: "7.00" }],
  total: "7.00",
  differences: [],
  warnings: [{ key: "0", allergens: ["milk"] }],
};

export async function payFirstBasket(refusal?: string, extras: string[] = []) {
  const options = { askGuests: false, payFirst: true };
  const { read, release, quote, sends } = await seatedBasket(options, refusal, extras);
  const original = read.getMockImplementation()!;
  const key = "guest-send:" + location.pathname;
  onTestFinished(() => {
    sessionStorage.removeItem(key);
    sessionStorage.removeItem("guest-pay:signed");
  });
  const show = async (
    needsWaiter: boolean,
    balance?: { total: string; paid: string; owed: string },
  ) =>
    release(
      Response.json({
        ...(await quote("7.00").json()),
        needsWaiter,
        lines: ["Roast pepper", ...extras].map((_, i) => ({
          key: String(i),
          price: balance?.total ?? "7.00",
        })),
        total: ((1 + extras.length) * 7).toFixed(2),
        ...balance,
      }),
    );
  const order = { submissionId: "", state: "pay" };
  const respond = (url: RequestInfo | URL, init?: RequestInit) => {
    if (url === "/_order/api/orders")
      order.submissionId = JSON.parse(String(init!.body)).submissionId;
    if (url === "/_order/api/orders" || url === "/_order/api/orders/" + order.submissionId)
      return Response.json(order);
    return original(url, init);
  };
  return { key, read, respond, show, sends, order };
}

export async function checkKeyClearance(selector: string, interrupt = false) {
  const root = document.querySelector("customer-menu-page")!.shadowRoot!;
  const fold = root.querySelector("wt-disclosure")!;
  const scroll = document.scrollingElement!;
  scroll.scrollTop = scroll.scrollHeight;
  const before = scroll.scrollTop;
  fold.shadowRoot!.querySelector("button")!.click();
  if (interrupt) {
    await expect.poll(() => scroll.scrollTop).toBeGreaterThan(before);
    scroll.scrollTop = 0;
    await fold.whenSettled();
    expect(scroll.scrollTop).toBe(0);
    return;
  }
  await fold.whenSettled();
  expect(scroll.scrollTop).toBeGreaterThan(before);
  const bar = root.querySelector(selector)!.getBoundingClientRect();
  expect(bar.height).toBeGreaterThan(0);
  expect(fold.querySelectorAll("li")[19]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    bar.top + 1,
  );
  expect(fold.getBoundingClientRect().top).toBeGreaterThanOrEqual(-1);
}
