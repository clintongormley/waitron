import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { contentLanguageDisplayName, guestMenuWords, formatMoney } from "@waitron/shared";
import { mountCustomerMenu } from "./main.js";
import {
  clearCustomerMenu,
  menu,
  openMenu,
  shareableDish,
  atPath,
  startBasketCheck,
  emptyBill,
  seatedBasket,
  newAllergy,
  payFirstBasket,
  checkKeyClearance,
} from "../test/customer-menu-app.js";

afterEach(clearCustomerMenu);

it("opens the only bill and follows its move and merge through reload until the visit ends", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  const pass = crypto.randomUUID();
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.removeItem("guest-visit:" + code);
    sessionStorage.removeItem("guest-bill:" + code);
  });
  const reads: string[] = [];
  let ended = false;
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/visits") return Response.json({ pass });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    reads.push(String(url));
    if (ended) return Response.json({ error: { code: "visit.ended" } }, { status: 410 });
    const selected = url !== "/_order/api/table";
    return Response.json({
      table: { name: selected ? "Window" : "Patio", area: "Garden" },
      ordering: { state: "open" },
      place: "garden",
      bills: [{ billId: "first", number: 1, name: null }],
      ...(selected && {
        bill: { ...emptyBill, billId: "merged", number: 1, name: null },
      }),
    });
  });
  const open = () =>
    openMenu(
      "none",
      {},
      {
        ...menu,
        members: [{ ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" }],
        ordering: { edition: "lunch", maxQuantity: 4 },
      },
      undefined,
      undefined,
      { order: { place: "garden", label: "Original", visit: true } },
    );
  const main = open();
  await vi.advanceTimersByTimeAsync(0);
  await expect.poll(() => reads).toEqual(["/_order/api/table", "/_order/api/table/first"]);
  expect(read).toHaveBeenCalledWith(
    "/_order/api/table/first",
    expect.objectContaining({
      cache: "no-store",
      headers: { Authorization: "Bearer " + pass, "Accept-Language": "en" },
    }),
  );
  await expect.element(page.getByText("Window")).toBeVisible();
  main.remove();
  document.querySelector("#customer-menu-data")!.remove();
  navigation.mockReturnValue("reload");
  const second = open();
  await vi.advanceTimersByTimeAsync(0);
  await expect.poll(() => reads.slice(2)).toEqual(["/_order/api/table/merged"]);
  await expect.element(page.getByText("Window")).toBeVisible();
  const add = page.getByRole("button", { name: "Add Roast pepper" });
  expect(add.query()).toBeTruthy();
  ended = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.poll(() => page.getByText("Window").query()).toBeNull();
  await vi.advanceTimersByTimeAsync(10000);
  expect(add.query()).toBeNull();
  expect(reads).toHaveLength(4);
  second.remove();
  document.querySelector("#customer-menu-data")!.remove();
  ended = false;
  open();
  await expect.poll(() => reads.slice(4)).toEqual(["/_order/api/table/merged"]);
  await expect.element(page.getByText("Window")).toBeVisible();
  expect(read.mock.calls.filter(([url]) => url === "/_order/api/visits")).toHaveLength(1);
});

it("chooses by number and name, reopens from the table and follows a moved bill alone", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.removeItem("guest-visit:" + code);
    sessionStorage.removeItem("guest-bill:" + code);
  });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const replies: (() => void)[] = [];
  let delayedRead = false;
  let movedName = "Window";
  const bills = [
    { billId: "a", number: 1, name: "Alex" },
    { billId: "b", number: 2, name: "Sam" },
  ];
  const reads: string[] = [];
  let call = "none";
  let billRequested = false;
  const posts: RequestInit[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/call") {
      posts.push(init!);
      if (posts.length <= 2)
        await new Promise<void>((resolve) => {
          replies.push(resolve);
        });
      if (posts.length === 1 || posts.length === 3) return new Response(null, { status: 503 });
      if (posts.length === 2) call = "calling";
      else billRequested = true;
      url = "/_order/api/table/a";
    }
    if (url === "/_order/api/visits") return Response.json({ pass: code });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    reads.push(String(url));
    const delayed = reads.length === 3;
    if (reads.length === 2 || delayed)
      await new Promise<void>((resolve) => {
        replies.push(resolve);
      });
    const bill = bills.find((b) => url === "/_order/api/table/" + b.billId);
    const movedAlone = bill?.billId === "a";
    const snapshot = {
      table: { name: movedAlone ? movedName : "Patio", area: "Garden" },
      ordering: { state: "open" },
      place: "garden",
      bills: movedAlone ? [bill] : bills,
      movedAlone,
      call,
      billRequested,
      bill: bill && {
        ...bill,
        ...emptyBill,
        setMenus: [{ id: "lunch", name: "Lunch", price: "12.00" }],
        total: "12.00",
        paid: "2.50",
        waiting: "3.50",
        owed: "6.00",
        payments: [],
      },
    };
    const response = Response.json(init?.method === "POST" ? { table: snapshot } : snapshot);
    if (delayed) {
      const read = response.json.bind(response);
      response.json = async () => {
        const body: unknown = await read();
        delayedRead = true;
        return body;
      };
    }
    return response;
  });
  openMenu(
    "none",
    {},
    { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "garden", label: "Original", visit: true } },
  );
  const question = page.getByText("Which bill is yours?");
  await expect.element(page.getByText("Patio")).toBeVisible();
  expect(question.query()).not.toBeNull();
  expect(question.element().tagName).toBe("H2");
  expect(page.getByRole("button", { name: /Patio/ }).query()).toBeNull();
  expect(reads).toEqual(["/_order/api/table"]);
  await expect.element(page.getByText("Bill 2")).toBeVisible();
  const firstChoice = page.getByRole("button", { name: /Sam/ }).element();
  expect(firstChoice).not.toHaveAttribute("aria-pressed");
  expect(firstChoice.querySelector('[part="chevron"]')).not.toBeNull();
  await page.getByText("Sam", { exact: true }).click();
  await expect.poll(() => reads.at(-1)).toBe("/_order/api/table/b");
  await vi.advanceTimersByTimeAsync(10000);
  expect(reads.at(2)).toBe("/_order/api/table/b");
  replies[0]!();
  await expect.element(question).not.toBeInTheDocument();
  const picker = page.getByRole("button", { name: /Patio/ });
  await expect.element(page.getByRole("button", { name: /Patio.*Sam/ })).toBeVisible();
  expect(picker.element()).toHaveAttribute("aria-expanded", "false");
  await picker.click();
  await expect.element(picker).toHaveAttribute("aria-expanded", "true");
  expect(page.getByRole("button", { name: /Bill 2.*Sam/ }).element()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(page.getByRole("button", { name: /Alex/ }).element()).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.getByText("Alex").click();
  await expect.element(page.getByText("Window")).toBeVisible();
  replies[1]!();
  await expect.poll(() => delayedRead).toBe(true);
  expect(sessionStorage.getItem("guest-bill:" + code)).toBe(code + ":a");
  await expect.element(page.getByText("Window")).toBeVisible();
  expect(page.getByRole("button", { name: /Window/ }).query()).toBeNull();
  expect(question.query()).toBeNull();
  const waiter = page.getByRole("button", { name: "Call waiter" });
  await expect.element(waiter, { timeout: 2000 }).toBeVisible();
  await waiter.click();
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(waiter, { timeout: 1000 }).toHaveAttribute("aria-busy", "true");
  const before = reads.length;
  movedName = "Terrace";
  await vi.advanceTimersByTimeAsync(10000);
  expect(reads.length).toBeGreaterThan(before);
  await expect.element(page.getByText("Terrace", { exact: true })).toBeVisible();
  await expect.element(waiter).toHaveAttribute("aria-busy", "true");
  replies[2]!();
  const failed = page.getByRole("alert").getByText("Request unsuccessful, please try again.");
  await expect.element(failed).toBeVisible();
  movedName = "Window";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByText("Window", { exact: true })).toBeVisible();
  await expect.element(failed).toBeVisible();
  await waiter.click();
  await vi.advanceTimersByTimeAsync(10000);
  const root = page.getByText("Garden", { exact: true }).element().getRootNode() as ShadowRoot;
  expect(root.querySelector("[data-pay-received]")?.textContent ?? "").toMatch(/Paid.*2\.50/s);
  expect(root.querySelector("[data-pay-reserved]")?.textContent ?? "").toMatch(/3\.50/s);
  expect(root.querySelector("[data-pay-outstanding]")?.textContent ?? "").toMatch(
    /Still to pay.*6\.00/s,
  );
  const live = root.querySelector('article > .order-announcement[role="status"]');
  expect(live).toMatchTextContent(/^$/);
  const tab = page.getByRole("tab", { name: "Our order" });
  (tab.element() as HTMLElement).focus();
  expect(tab.element().matches(":focus")).toBe(true);
  replies[3]!();
  await expect.element(page.getByText("Calling a waiter", { exact: true }).first()).toBeVisible();
  expect(live).toMatchTextContent("Calling a waiter");
  expect(tab.element().matches(":focus")).toBe(true);
  expect(posts[1]?.method).toBe("POST");
  expect(new Headers(posts[1]?.headers).get("Authorization")).toBe("Bearer " + code);
  expect(JSON.parse(String(posts[1]?.body))).toEqual({ what: "waiter", billId: "a" });
  call = "coming";
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(page.getByText("A waiter is on the way").first()).toBeVisible();
  expect(live).toMatchTextContent("A waiter is on the way");
  const ask = page.getByRole("button", { name: "Ask for the bill" });
  expect(
    (ask.element().getRootNode() as ShadowRoot).host.closest("wt-foot-button-bar"),
  ).not.toBeNull();
  await ask.click();
  await expect.element(failed).toBeVisible();
  expect(failed.element().closest("wt-foot-button-bar")).toBe(
    (ask.element().getRootNode() as ShadowRoot).host.closest("wt-foot-button-bar"),
  );
  await ask.click();
  await expect.element(page.getByText("Bill requested").first()).toBeVisible();
  expect(live).toMatchTextContent("Bill requested");
  expect(JSON.parse(String(posts[3]?.body))).toEqual({ what: "bill", billId: "a" });
  expect(page.getByRole("button", { name: "Pay" }).query()).toBeNull();
});

it.each([true, false])(
  "pay-first basket uses the quoted waiter decision %s on both buttons",
  async (needsWaiter) => {
    const { release, quote } = await seatedBasket({ askGuests: true, payFirst: true });
    release(Response.json({ ...(await quote("7.00").json()), needsWaiter }));
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    expect(page.getByRole("button", { name: /Garden Outside Bill/ }).query()).toBeNull();
    const name = needsWaiter ? "Send order" : "Pay €7.00";
    await page.getByRole("button", { name }).click();
    await expect.element(page.getByRole("dialog", { name: "Before we send it" })).toBeVisible();
    await expect.element(page.getByRole("button", { name })).toBeDisabled();
  },
);

it("uses the staff count and checks an explicit No without asking for the count", async () => {
  const { checks } = await seatedBasket({ askGuests: true, guests: 4 });
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("dialog", { name: "Before we send it" }), { timeout: 1000 })
    .toBeVisible();
  expect(page.getByText("How many are you?").query()).toBeNull();
  await expect.element(page.getByText("Any allergies?"), { timeout: 1000 }).toBeVisible();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect.poll(() => checks.length).toBe(2);
  expect(JSON.parse(String(checks[1]!.body)).table.party).toEqual({ guests: 4, allergies: [] });
});

it("checks an unknown count with the guest's broad allergy choices", async () => {
  await page.viewport(390, 844);
  const { checks, release, quote } = await seatedBasket({ askGuests: true });
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("dialog", { name: "Before we send it" }), { timeout: 1000 })
    .toBeVisible();
  await expect.element(page.getByText("How many are you?"), { timeout: 1000 }).toBeVisible();
  await expect.element(page.getByRole("group", { name: "How many are you?" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Send to the kitchen" })).toBeDisabled();
  const ten = page.getByRole("button", { name: "10+" }).element();
  const label = new Range();
  label.selectNodeContents(ten.querySelector('[part="label"]')!);
  const box = ten.getBoundingClientRect();
  const digits = label.getBoundingClientRect();
  expect(Math.abs(digits.left + digits.right - box.left - box.right)).toBeLessThan(2);
  await page.getByRole("button", { name: "10+" }).click();
  await page.getByRole("button", { name: "Increase Guests" }).click();
  await page.getByRole("button", { name: "Yes", exact: true }).click();
  await page.getByRole("button", { name: "Molluscs", exact: true }).click();
  await expect.poll(() => checks.length).toBe(2);
  expect(JSON.parse(String(checks[1]!.body)).table.party).toEqual({
    guests: 11,
    allergies: ["molluscs"],
  });
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  expect.soft(send.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => send.element().matches(":focus"), { timeout: 1000 }).toBe(true);
});

it.each(["5.00", "6.00"])(
  "keeps the checked price on View order until the box replies with %s",
  async (price) => {
    let answer!: (response: Response) => void;
    const opening = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    const { checks, release, quote, sends } = await seatedBasket(
      { askGuests: false, stayOnMenu: true },
      undefined,
      [],
      () => opening,
    );
    const button = (amount: string) =>
      page.getByRole("button", { name: "View order (1) " + amount });
    await expect.element(button("€6.50")).toBeVisible();
    release(quote("5.00"));
    await expect.element(button("€5.00")).toBeVisible();
    expect(checks).toHaveLength(1);
    await button("€5.00").click();
    await expect.poll(() => checks.length).toBe(2);
    const total = () =>
      document
        .querySelector("customer-menu-page")!
        .shadowRoot!.querySelector<HTMLElement>("strong.order-summary");
    await expect.element(total()).toBeVisible();
    expect.soft(total()?.textContent).toContain("€5.00");
    const expected = JSON.parse(String(checks[1]!.body)).expectedTotal;
    expect.soft(expected).toBe("5.00");
    answer(
      expected === price
        ? Response.json({ lines: [{ key: "0", price }], differences: [], total: price })
        : quote(price),
    );
    await expect.element(page.getByRole("button", { name: "Send to the kitchen" })).toBeEnabled();
    await expect.poll(() => total()?.textContent).toContain("€" + price);
    if (price === "5.00") expect(page.getByRole("alert").query()).toBeNull();
    else
      await expect
        .element(page.getByRole("alert"))
        .toMatchTextContent("The total has changed to €6.00.");
    expect(sends).toHaveLength(0);
  },
);

it("checks the seated guest's basket and ignores an earlier price after edits", async () => {
  const { checks, release, quote } = await seatedBasket({ askGuests: false });
  expect(page.getByText("Any allergies?").query()).toBeNull();
  expect(new Headers(checks[0]!.headers).get("Authorization")).toBe("Bearer signed");
  expect(new Headers(checks[0]!.headers).get("Accept-Language")).toBe("en");
  expect(JSON.parse(String(checks[0]!.body))).toEqual({
    table: { bill: { billId: "first" }, party: null },
    menuVersionId: "lunch",
    expectedTotal: "6.50",
    dishes: [
      {
        kind: "dish",
        key: "0",
        quantity: 1,
        menuItemId: "roast",
        variantId: null,
        options: [],
        extras: [],
      },
    ],
  });
  await page.getByRole("button", { name: "Change Roast pepper" }).click();
  await page.getByRole("button", { name: "Increase Roast pepper" }).click();
  await page.getByRole("button", { name: "Save €13.00" }).click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
  expect(JSON.parse(String(checks[1]!.body)).expectedTotal).toBe("13.00");
  const old = quote("7.00");
  release(old);
  await expect.poll(() => old.bodyUsed).toBe(true);
  await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
  await page.getByRole("button", { name: "Back to menu" }).click();
  await expect.element(page.getByRole("button", { name: "View order (2) €14.00" })).toBeVisible();
  expect(checks).toHaveLength(2);
});

it("retries only the current seated basket after editing during a busy spell", async () => {
  const busy = () => new Response(null, { status: 429, headers: { "Retry-After": "1" } });
  let again = true;
  const { checks, release, quote } = await seatedBasket({ askGuests: false }, undefined, [], () => {
    if (again) {
      again = false;
      return busy();
    }
    return quote("14.00");
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    release(busy());
    await vi.advanceTimersByTimeAsync(1);
    // A locator's click can move the fake clock while it waits.
    const dish = page.getByRole("button", { name: "Change Roast pepper" });
    await expect.element(dish).toBeVisible();
    (dish.element() as HTMLElement).click();
    const increase = page.getByRole("button", { name: "Increase Roast pepper" });
    await expect.element(increase).toBeVisible();
    (increase.element() as HTMLElement).click();
    const save = page.getByRole("button", { name: "Save €13.00" });
    await expect.element(save).toBeVisible();
    (save.element() as HTMLElement).click();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1199);
    expect(checks).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
  } finally {
    vi.useRealTimers();
  }
  for (const check of checks)
    expect(new Headers(check.headers).get("Authorization")).toBe("Bearer signed");
  await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
  expect(checks.map((check) => JSON.parse(String(check.body)).dishes[0].quantity)).toEqual([
    1, 2, 2,
  ]);
});

it.each(["page", "basket"])("drops the pending retry when the %s goes away", async (what) => {
  const { checks, release } = await seatedBasket({ askGuests: false });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    release(new Response(null, { status: 429, headers: { "Retry-After": "1" } }));
    await vi.advanceTimersByTimeAsync(1);
    const customer = document.querySelector("customer-menu-page")!;
    if (what === "page") customer.remove();
    else {
      customer.place = undefined;
      await customer.updateComplete;
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(checks).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps the signed basket when the box asks for more than a minute", async () => {
  const { checks, release, sends } = await seatedBasket({ askGuests: false });
  release(new Response(null, { status: 429, headers: { "Retry-After": "61" } }));
  await expect.element(page.getByRole("alert")).toMatchTextContent("Request unsuccessful");
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
  expect(checks).toHaveLength(1);
  expect(sends).toHaveLength(0);
});

it.each(["sold_out", "time_closed"])(
  "sets a %s dish aside and keeps the available price",
  async (what) => {
    const available = { lines: [{ key: "1", price: "7.00" }], total: "7.00" };
    const { release, checks } = await seatedBasket({ askGuests: false }, undefined, ["Bread"], () =>
      Response.json({ ...available, differences: [] }),
    );
    release(Response.json({ ...available, differences: [{ key: "0", what }] }));
    const root = document.querySelector("customer-menu-page")!.shadowRoot!;
    await expect.poll(() => checks.length).toBe(2);
    expect(JSON.parse(String(checks[1]!.body)).dishes).toMatchObject([
      { key: "1", menuItemId: "Bread" },
    ]);
    await expect
      .poll(() => root.querySelector(".order-line[data-sold-out]")?.textContent)
      .toContain("Roast pepper");
    await expect.poll(() => root.querySelector(".order-summary")?.textContent).toContain("€7.00");
  },
);

it("checks again after a failed price check without placing an order", async () => {
  const { release, sends, checks } = await seatedBasket({ askGuests: false });
  release(new Response(null, { status: 503 }));
  await expect.element(page.getByRole("alert")).toMatchTextContent("Request unsuccessful");
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await expect.element(send, { timeout: 1000 }).toBeEnabled();
  await send.click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
  expect(checks).toHaveLength(2);
  expect(sends).toHaveLength(0);
});

it("keeps the second of two warned dishes in view until removed", async () => {
  await page.viewport(390, 844);
  const quote = (count: number) =>
    Response.json({
      lines: Array.from({ length: count }, (_, i) => ({ key: String(i), price: "6.50" })),
      differences: [],
      warnings: Array.from({ length: count - 2 }, (_, i) => ({
        key: String(i),
        allergens: ["milk"],
      })),
    });
  let count = 4;
  const extras = ["Soup", "Bread", "Rice"];
  const { release } = await seatedBasket({ askGuests: false }, undefined, extras, () =>
    quote(--count),
  );
  release(quote(4));
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  const remove = page.getByRole("button", { name: "Remove Roast pepper" });
  await expect.element(remove).toBeVisible();
  expect.soft(remove.element().getBoundingClientRect().left).toBeGreaterThan(innerWidth / 2);
  await remove.click();
  const soup = page.getByRole("button", { name: "Remove Soup" });
  await expect
    .element(page.getByRole("dialog", { name: "Contains a selected allergen" }), { timeout: 800 })
    .toBeVisible();
  await expect.element(send).toBeEnabled();
  expect(soup.element().matches(":focus")).toBe(true);
  await soup.click();
  await expect.poll(() => send.element().matches(":focus")).toBe(true);
});

it.each(["allergy", "allergy-price"])(
  "opens the new warning on Send refusal (%s)",
  async (reason) => {
    const { release, quote, sends } = await seatedBasket({ askGuests: false }, reason);
    release(quote("7.00"));
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    const send = page.getByRole("button", { name: "Send to the kitchen" });
    await send.click();
    const alerts = page.getByRole("alert");
    await expect
      .element(alerts.getByText("Milk", { exact: true }), { timeout: 1200 })
      .toBeVisible();
    if (reason === "allergy-price")
      await expect.element(page.getByText("The total has changed to €8.00.")).toBeVisible();
    expect(alerts.elements()).toHaveLength(reason === "allergy-price" ? 2 : 1);
    await send.click();
    await expect.poll(() => sends.length).toBe(2);
    expect(JSON.parse(String(sends[1]!.body))).toMatchObject({
      expectedTotal: reason === "allergy-price" ? "8.00" : "7.00",
      table: { warnings: newAllergy.warnings },
    });
  },
);

it("sends only the allergy warnings shown for the checked dishes", async () => {
  const { release, sends, checks } = await seatedBasket({ askGuests: false });
  const shown = { key: "0", allergens: ["milk", "sesame"] };
  release(
    Response.json({
      lines: [{ key: "0", price: "6.50" }],
      differences: [],
      warnings: [shown, { key: "1", allergens: ["eggs"] }],
    }),
  );
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("Milk, Sesame");
  await send.click();
  await expect.poll(() => sends.length).toBe(1);
  expect(JSON.parse(String(checks[0]!.body)).table).not.toHaveProperty("warnings");
  expect(JSON.parse(String(sends[0]!.body)).table.warnings).toEqual([shown]);
});

it("shows only the checked dish's allergens and removes the warned dish", async () => {
  const { release, sends } = await seatedBasket({ askGuests: false });
  release(
    Response.json({
      lines: [{ key: "0", price: "6.50" }],
      differences: [],
      warnings: [
        { key: "1", allergens: ["eggs"] },
        { key: "0", allergens: ["milk", "sesame"] },
      ],
    }),
  );
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("dialog", { name: "Contains a selected allergen" }), { timeout: 1200 })
    .toBeVisible();
  expect(sends).toHaveLength(0);
  await expect
    .element(page.getByRole("alert"), { timeout: 1200 })
    .toMatchTextContent("Milk, Sesame");
  expect(page.getByRole("alert").element()).not.toMatchTextContent("Eggs");
  const send = page.getByRole("button", { name: "Send to the kitchen" }).element();
  const waiter = page.getByRole("button", { name: "Call waiter" });
  await expect.element(waiter, { timeout: 1000 }).toBeVisible();
  expect(waiter.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    send.getBoundingClientRect().bottom,
  );
  await waiter.click();
  await expect.element(page.getByText("Calling a waiter", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Remove Roast pepper" }).click();
  await expect.element(page.getByRole("button", { name: "Add Roast pepper" })).toBeVisible();
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
});

it.each([
  ["ordering.not_open", "Online orders are closed"],
  ["bill.limit_reached", "This order can't be added: the bill has reached its limit."],
  ["bill.payment_in_progress", "A card payment is in progress on this bill."],
  ["bill.refund_in_progress", "A refund is in progress on this bill."],
])("keeps the dish and explains %s on a table check", async (code, message) => {
  const { release } = await seatedBasket({ askGuests: false });
  release(Response.json({ error: { code, params: {} } }, { status: 409 }));
  await expect.element(page.getByRole("alert")).toMatchTextContent(message);
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
});

it("checks again on reopening so a guest can send after orders reopen", async () => {
  const { release, sends } = await seatedBasket({ askGuests: false });
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  release(Response.json({ error: { code: "ordering.not_open", params: {} } }, { status: 409 }));
  await expect.element(page.getByRole("alert")).toMatchTextContent("Online orders are closed");
  await expect.element(send).toBeDisabled();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
  await send.click();
  await expect.poll(() => sends.length).toBe(1);
  expect(JSON.parse(String(sends[0]!.body)).expectedTotal).toBe("14.00");
});

it("sends the checked table order only at the price the guest accepted", async () => {
  const { release, quote, sends, checks } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await expect.element(send, { timeout: 1000 }).toBeVisible();
  await send.click();
  await expect.element(page.getByText("The total has changed to €8.00.")).toBeVisible();
  await expect.poll(() => send.element().matches(":focus"), { timeout: 1000 }).toBe(true);
  expect(sends).toHaveLength(1);
  expect(new Headers(sends[0]!.headers).get("Authorization")).toBe("Bearer signed");
  const first = JSON.parse(String(sends[0]!.body));
  expect(first).toEqual({
    ...JSON.parse(String(checks[0]!.body)),
    expectedTotal: "7.00",
    submissionId: expect.any(String),
  });
  await send.click();
  await expect
    .element(page.getByRole("tab", { name: "Our order" }))
    .toHaveAttribute("aria-selected", "true");
  await expect
    .poll(() => page.getByRole("tab", { name: "Our order" }).element().matches(":focus"), {
      timeout: 1000,
    })
    .toBe(true);
  expect(JSON.parse(String(sends[1]!.body))).toEqual({
    ...first,
    expectedTotal: "8.00",
    submissionId: expect.not.stringMatching(first.submissionId),
  });
  await page.getByRole("tab", { name: "Menu" }).click();
  await expect.element(page.getByRole("button", { name: "Add Roast pepper" })).toBeVisible();
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
});

it("checks a merged bill without resending the guest's dishes", async () => {
  const { release, quote, sends, checks } = await seatedBasket({ askGuests: false }, "bill.closed");
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect.poll(() => checks.length, { timeout: 2000 }).toBe(2);
  expect(JSON.parse(String(checks[1]!.body)).table.bill.billId).toBe("merged");
  expect(sends).toHaveLength(1);
});

it.each([
  ["bill.closed", 409],
  ["bill.presented", 409],
  ["table.guests_needed", 409],
  ["pass.invalid", 401],
  ["visit.ended", 410],
] as const)("says the order was refused on %s", async (code, statusCode) => {
  const { read, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  const presented = code === "bill.presented";
  const error = presented
    ? { code: "bill.closed", params: { billId: "first", reason: code } }
    : { code, params: {} };
  const original = read.getMockImplementation()!;
  read.mockImplementation((url, init) =>
    url === "/_order/api/orders"
      ? Promise.resolve(Response.json({ error }, { status: statusCode }))
      : original(url, init),
  );
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  const refusal = page.getByText(
    presented ? "This bill is ready for payment, so it cannot be changed." : "Order not accepted.",
  );
  await expect.element(refusal, { timeout: 1000 }).toBeVisible();
  expect(!!refusal.element().closest("wt-foot-button-bar")).toBe(statusCode === 409);
  if (statusCode === 410 || statusCode === 401)
    expect(page.getByRole("button", { name: "Send to the kitchen" }).query()).toBeNull();
});

it("shows one refusal when the bill was paid before Send", async () => {
  const { read, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  const menuPage = document.querySelector("customer-menu-page")!;
  const original = read.getMockImplementation()!;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders")
      return Response.json(
        { error: { code: "bill.closed", params: { billId: "first" } } },
        { status: 409 },
      );
    if (String(url).startsWith("/_order/api/table"))
      return Response.json({
        ...menuPage.table,
        bills: [{ billId: "first", number: 1, name: null, paid: true }],
      });
    return original(url, init);
  });
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.poll(() => menuPage.table?.bills[0]?.paid).toBe(true);
  await menuPage.updateComplete;
  expect(send.query()).toBeNull();
  expect(page.getByRole("alert").elements()).toHaveLength(1);
  await expect.element(page.getByText("Order not accepted.")).toBeVisible();
});

it("keeps a payment refusal outside the warning the guest already saw", async () => {
  const { release } = await seatedBasket({ askGuests: false }, "bill.payment_in_progress");
  release(Response.json(newAllergy));
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("Milk");
  await send.click();
  await expect.element(page.getByText("A card payment is in progress on this bill.")).toBeVisible();
  expect(page.getByRole("dialog", { name: "Contains a selected allergen" }).query()).toBeNull();
});

it("sends on the next press after a payment refusal", async () => {
  const { release, quote, sends } = await seatedBasket(
    { askGuests: false },
    "bill.payment_in_progress",
  );
  release(quote("7.00"));
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("A card payment is in progress");
  await send.click();
  await expect.poll(() => sends.length, { timeout: 1000 }).toBe(2);
});

it.each([
  ["visit.ended", 410],
  ["bill.closed", 409],
] as const)("says an order sent again was refused on %s", async (code, statusCode) => {
  const { read, release, quote } = await seatedBasket({ askGuests: false }, "wait");
  release(quote("7.00"));
  const key = "guest-send:" + location.pathname;
  onTestFinished(() => sessionStorage.removeItem(key));
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.element(page.getByRole("alert"), { timeout: 1200 }).toBeVisible();
  const original = read.getMockImplementation()!;
  let tableReads = 0;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders")
      return Response.json({ error: { code, params: {} } }, { status: statusCode });
    if (String(url).startsWith("/_order/api/table")) {
      tableReads++;
      return new Response(null, { status: 503 });
    }
    return original(url, init);
  });
  await send.click();
  const refusal = page.getByText("Order not accepted.");
  await expect.element(refusal, { timeout: 1200 }).toBeVisible();
  expect(sessionStorage.getItem(key)).toBeNull();
  if (statusCode === 410) {
    const before = tableReads;
    const reads = read.mock.calls.length;
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => read.mock.calls.length).toBeGreaterThan(reads);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(tableReads).toBe(before);
    return;
  }
  expect(page.getByRole("heading", { name: "Your order" }).query()).toBeNull();
  read.mockImplementation(original);
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
});

async function refreshGuestBill() {
  const bill = () => document.querySelector("customer-menu-page")!.table?.bill;
  const before = bill();
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(bill).not.toBe(before);
  return bill();
}

it.each(["sent", "paid"])("keeps the basket until the paid order result is %s", async (state) => {
  const { key, read, respond, show, order } = await payFirstBasket();
  const charges: unknown[] = [];
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/payments") {
      charges.push(JSON.parse(String(init!.body)).table);
      return Response.json({ payment: { paymentId: "payment", state: "paid" } });
    }
    return respond(url, init);
  });
  await show(false);
  const pay = page.getByRole("button", { name: "Pay €7.00" });
  await pay.click();
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
  await pay.click();
  await expect.poll(() => sessionStorage.getItem("guest-pay:signed")).toContain('"paid"');
  await expect.element(page.getByText("Being paid online"), { timeout: 1000 }).toBeVisible();
  expect(page.getByText("Paid €7.00").query()).toBeNull();
  expect(charges).toEqual([
    {
      orderId: order.submissionId,
      what: { kind: "everything" },
      toBill: "7.00",
      tip: "0.00",
      receipt: { kind: "email", email: "a@example.org", language: "en" },
    },
  ]);
  expect(sessionStorage.getItem(key)).not.toBeNull();
  Object.assign(order, { state, billId: "first" });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => sessionStorage.getItem(key)).toBeNull();
  const paid = page.getByRole("status").filter({ hasText: "Paid €7.00" });
  if (state === "sent")
    await expect.element(paid.getByText("Sent to the kitchen", { exact: true })).toBeVisible();
  else await expect.element(paid).toHaveTextContent("Paid €7.00");
  await refreshGuestBill();
  read.mockImplementation(async (url, init) => {
    if (url !== "/_order/api/table/first") return respond(url, init);
    const view = await (await respond(url, init)).json();
    view.bill.paid = "7.00";
    return Response.json(view);
  });
  expect((await refreshGuestBill())?.paid).toBe("7.00");
  if (state === "sent") expect(paid.element()).toMatchTextContent("Sent to the kitchen");
  await page.getByRole("button", { name: "Back to our order" }).click();
  await expect
    .element(page.getByRole("tab", { name: "Our order" }))
    .toHaveAttribute("aria-selected", "true");
});

it.each(["automatic", "manual", "reused", "changed", "payment", "allergy", "warned payment"])(
  "recovers before reading the table, retry %s",
  async (mode) => {
    const changed = mode === "changed";
    const allergy = mode === "allergy";
    const payment = mode === "payment" || mode === "warned payment";
    const { read, release, quote, checks, inFlight } = await seatedBasket(
      { askGuests: changed },
      "wait",
      [],
      allergy || mode === "warned payment" ? () => Response.json(newAllergy) : undefined,
    );
    release(quote("7.00"));
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    const send = page.getByRole("button", { name: "Send to the kitchen" });
    if (changed) {
      await send.click();
      await page.getByRole("button", { name: "3", exact: true }).click();
      await page.getByRole("button", { name: "Yes", exact: true }).click();
      await page.getByRole("button", { name: "Molluscs", exact: true }).click();
      await expect.element(page.getByText("The total has changed to €14.00.")).toBeVisible();
    }
    const key = "guest-send:" + location.pathname;
    onTestFinished(() => sessionStorage.removeItem(key));
    const tapped = Date.now();
    await send.click();
    await expect.element(page.getByRole("alert"), { timeout: 1200 }).toBeVisible();
    await expect.element(page.getByText("Garden", { exact: true })).toBeVisible();
    expect(page.getByRole("button", { name: "Change Roast pepper" }).query()).toBeNull();
    const first = read.mock.calls.find(([url]) => url === "/_order/api/orders")![1]!;
    const saved = JSON.parse(sessionStorage.getItem(key)!);
    expect(saved.body).toBe(first.body);
    if (mode === "automatic") {
      sessionStorage.setItem(key, inFlight()!);
      vi.spyOn(Date, "now").mockReturnValue(tapped + 299000);
      vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("reload");
    } else if (mode !== "manual")
      sessionStorage.setItem(key, JSON.stringify({ ...saved, retryUntil: Date.now() + 10000 }));
    document
      .querySelector("#customer-menu")!
      .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
    const error =
      changed || allergy
        ? { code: "order.changed", params: allergy ? newAllergy : await quote("9.00").json() }
        : {
            code: payment ? "bill.payment_in_progress" : "submission.id_reused",
            params: {},
          };
    read
      .mockClear()
      .mockResolvedValueOnce(
        changed || allergy || mode === "reused" || payment
          ? Response.json({ error }, { status: 409 })
          : Response.json({ table: {}, lineIds: ["pepper"] }),
      );
    localStorage.setItem("collection-active-payment", crypto.randomUUID());
    mountCustomerMenu(document);
    if (mode === "manual") {
      await expect.element(page.getByText("Roast pepper", { exact: true })).toBeVisible();
      expect(page.getByText("1", { exact: true }).query()).toBeNull();
      await expect
        .element(page.getByText("Garden", { exact: true }), { timeout: 1000 })
        .toBeVisible();
      expect(page.getByText("€7.00", { exact: true }).elements()).toHaveLength(2);
      expect(page.getByRole("button", { name: /Roast pepper/ }).query()).toBeNull();
      expect(read).not.toHaveBeenCalled();
      expect.soft(send.element().getBoundingClientRect().bottom).toBeGreaterThan(innerHeight - 50);
      await expect.poll(() => send.element().matches(":focus"), { timeout: 800 }).toBe(true);
      await send.click();
    }
    await expect.poll(() => read.mock.calls[0]?.[0], { timeout: 1000 }).toBe("/_order/api/orders");
    expect(read.mock.calls[0]![1]!.body).toBe(first.body);
    if (allergy) {
      await expect.element(page.getByRole("alert"), { timeout: 1500 }).toMatchTextContent("Milk");
      return;
    }
    if (payment) {
      await expect
        .element(page.getByText("A card payment is in progress on this bill."), { timeout: 1200 })
        .toBeVisible();
      await expect.poll(() => checks.length).toBe(2);
      await expect.element(send).toBeEnabled();
      expect(page.getByRole("alert").elements()).toHaveLength(1);
      await send.click();
      if (mode === "warned payment") {
        await expect.element(page.getByRole("alert")).toMatchTextContent("Milk");
        await send.click();
      }
      await expect
        .poll(() => read.mock.calls.filter(([url]) => url === "/_order/api/orders").length, {
          timeout: 1000,
        })
        .toBe(2);
      return;
    }
    if (changed) {
      await expect.poll(() => checks.length, { timeout: 1500 }).toBe(3);
      expect(read.mock.calls.map(([url]) => url)).not.toContain("/_order/api/visits");
      expect(JSON.parse(String(checks[2]!.body)).table.party).toEqual({
        guests: 3,
        allergies: ["molluscs"],
      });
      await expect.element(page.getByText("The total has changed to €14.00.")).toBeVisible();
      return;
    }
    await expect
      .element(page.getByRole("tab", { name: "Our order" }), { timeout: 1200 })
      .toHaveAttribute("aria-selected", "true");
    const tab = page.getByRole("tab", { name: "Our order" });
    if (mode === "manual") await expect.poll(() => tab.element().matches(":focus")).toBe(true);
    await page.getByRole("tab", { name: "Menu" }).click();
    expect(!!page.getByRole("button", { name: /View order/ }).query()).toBe(mode === "reused");
  },
);

it("still opens the table menu when storage is blocked", async () => {
  const { order } = startBasketCheck("blocked");
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  openMenu(
    "none",
    {},
    { ...menu, members: [shareableDish], ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order },
  );
  await expect.element(page.getByRole("heading", { name: menu.name })).toBeVisible();
});

it("keeps the basket when the phone cannot save the table summary", async () => {
  const { sends, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  const write = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    if (key === "table-summary") throw new DOMException("full", "QuotaExceededError");
    write.call(this, key, value);
  });
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("alert"), { timeout: 1000 })
    .toMatchTextContent(guestMenuWords("en", "en").text.checkFailed!);
  expect(sends).toHaveLength(0);
  expect(page.getByRole("button", { name: "Change Roast pepper" }).query()).toBeTruthy();
});

it("locks edits until a reused submission opens Our order without losing the basket", async () => {
  const { read, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  let respond!: (result: Response) => void;
  const reply = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  const original = read.getMockImplementation()!;
  read.mockImplementation((url, init) =>
    url === "/_order/api/orders" ? reply : original(url, init),
  );
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  const menuPage = document.querySelector("customer-menu-page")!;
  expect(menuPage.inert).toBe(true);
  const live = Response.json({
    menuVersionId: "lunch",
    ordering: { state: "open" },
    soldOut: { products: ["pepper"], optionLabels: [] },
  });
  const billKey = "guest-bill:" + location.pathname.split("/").at(-1);
  const merged = Response.json({
    ...menuPage.table,
    bills: [{ billId: "joined", paid: false }],
    bill: { ...menuPage.table?.bill, billId: "joined" },
  });
  read.mockImplementation((url, init) =>
    url === "/_order/api/live/garden"
      ? Promise.resolve(live)
      : String(url).startsWith("/_order/api/table")
        ? Promise.resolve(merged)
        : original(url, init),
  );
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => live.bodyUsed && merged.bodyUsed).toBe(true);
  await menuPage.updateComplete;
  expect.soft(sessionStorage.getItem(billKey)).toBe("signed:first");
  expect.soft(menuPage.table?.bill?.billId).toBe("first");
  expect.soft(menuPage.inert).toBe(true);
  read.mockImplementation(original);
  respond(Response.json({ error: { code: "submission.id_reused", params: {} } }, { status: 409 }));
  await expect
    .element(page.getByRole("tab", { name: "Our order" }), { timeout: 1200 })
    .toHaveAttribute("aria-selected", "true");
  expect(menuPage.inert).toBe(false);
  await page.getByRole("tab", { name: "Menu" }).click();
  await expect.element(page.getByRole("button", { name: /View order/ })).toBeVisible();
  expect(read.mock.calls.filter(([url]) => url === "/_order/api/orders")).toHaveLength(1);
});

it.each([false, true, "waiting", "refused at acceptance"])(
  "keeps a free table order until a bill choice and a fresh Send (reload %s)",
  async (reload) => {
    await page.viewport(390, 844);
    const { checks, sends, read } = await seatedBasket(
      { askGuests: true },
      "table.seated",
      [],
      undefined,
      reload === "waiting",
    );
    const bill = { newBill: { name: null, knownSeated: false } };
    expect(JSON.parse(String(checks[0]!.body)).table.bill).toEqual(bill);
    await page.getByRole("button", { name: "Send to the kitchen" }).click();
    await page.getByRole("button", { name: "3", exact: true }).click();
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    await page.getByRole("button", { name: "Molluscs", exact: true }).click();
    const send = page.getByRole("button", { name: "Send to the kitchen" });
    await expect.element(send).toBeEnabled();
    if (reload === "refused at acceptance") {
      const original = read.getMockImplementation()!;
      let submissionId = "";
      read.mockImplementation(async (url, init) => {
        if (url === "/_order/api/orders" && !submissionId) {
          sends.push(init!);
          submissionId = JSON.parse(String(init!.body)).submissionId;
          return Response.json({ state: "waiting", submissionId });
        }
        if (url === "/_order/api/orders/" + submissionId)
          return Response.json({ state: "refused", submissionId, reason: "table.seated" });
        return original(url, init);
      });
    }
    await send.click();
    if (reload === "waiting") {
      await expect.element(page.getByRole("alert")).toBeVisible();
      const original = read.getMockImplementation()!;
      read.mockImplementation((url, init) => {
        if (url !== "/_order/api/orders") return original(url, init);
        read.mockImplementation(original);
        return Promise.resolve(
          Response.json({ error: { code: "table.seated", params: {} } }, { status: 409 }),
        );
      });
      await send.click();
    }
    const question = page.getByRole("heading", { name: "Which bill is yours?" });
    await expect.element(question).toBeVisible();
    await expect.poll(() => question.element().matches(":focus"), { timeout: 800 }).toBe(true);
    await expect
      .element(page.getByRole("heading", { name: "Your order" }), { timeout: 1000 })
      .toBeVisible();
    const refusal = page.getByRole("alert");
    await expect
      .element(refusal, { timeout: 1000 })
      .toMatchTextContent("Order not sent: this table already has a bill.");
    const party = { guests: 3, allergies: ["molluscs"] };
    const first = JSON.parse(String(sends[0]!.body));
    expect(first.table).toEqual({ bill, party });
    if (reload === true) {
      vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("reload");
      document
        .querySelector("#customer-menu")!
        .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
      mountCustomerMenu(document);
      await expect.element(question).toBeVisible();
    }
    await page.getByRole("button", { name: "Bill 1", exact: true }).click();
    await expect.element(question).not.toBeInTheDocument();
    await expect.element(refusal).not.toBeInTheDocument();
    if (reload === true) await page.getByRole("button", { name: /View order/ }).click();
    await expect.element(send).toBeEnabled();
    expect(page.getByRole("dialog").query()).toBeNull();
    await send.click();
    await expect.element(page.getByRole("dialog", { name: "Before we send it" })).toBeVisible();
    expect(sends).toHaveLength(1);
    await send.click();
    await expect
      .element(page.getByRole("tab", { name: "Our order" }))
      .toHaveAttribute("aria-selected", "true");
    expect(sends).toHaveLength(2);
    expect(JSON.parse(String(sends[1]!.body))).toMatchObject({
      table: { bill: { billId: "first" }, party },
      dishes: first.dishes,
      submissionId: expect.not.stringMatching(first.submissionId),
    });
  },
);

it("starts an unnamed bill without visible bills while a paid party waits for food", async () => {
  const questions = { askGuests: false, guests: 4 };
  const { checks, sends, release, quote } = await seatedBasket(questions, "table.seated");
  release(quote("14.00"));
  expect(page.getByRole("button", { name: "Start my own bill" }).query()).toBeNull();
  await expect.poll(() => checks.length).toBe(1);
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect.poll(() => sends.length).toBe(1);
  expect(JSON.parse(String(sends[0]!.body)).table.bill).toEqual({
    newBill: { name: null, knownSeated: false },
  });
  await expect
    .poll(() => sessionStorage.getItem("guest-first:" + location.pathname))
    .not.toBeNull();
});

it.each(["reconnects", "late waiter"])("uses the last bill choice after %s", async (reason) => {
  const { read, sends, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("14.00"));
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  const online = read.getMockImplementation()!;
  let reply!: () => void;
  const call = new Promise<void>((resolve) => {
    reply = resolve;
  });
  if (reason === "reconnects") {
    read.mockRejectedValue(new Error("offline"));
    await page.getByRole("button", { name: "Bill 1", exact: true }).click();
  } else {
    read.mockImplementation(async (url, init) => {
      if (url === "/_order/api/call") await call;
      return online(url, init);
    });
    await page.getByRole("button", { name: "Call waiter" }).click();
  }
  await page.getByRole("button", { name: "Start my own bill" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("Marta");
  await page.getByRole("button", { name: "Start bill" }).click();
  if (reason === "reconnects") {
    await page.getByRole("button", { name: "Call waiter" }).click();
    await expect.element(page.getByRole("button", { name: /Garden.*Marta/ })).toBeVisible();
    await expect
      .poll(() =>
        read.mock.calls.some(
          ([url, init]) =>
            url === "/_order/api/check" &&
            JSON.parse(String(init?.body)).table.bill.newBill?.name === "Marta",
        ),
      )
      .toBe(true);
  }
  read.mockImplementation(online);
  reply();
  if (reason === "late waiter") {
    await expect.element(page.getByText("Calling a waiter", { exact: true }).first()).toBeVisible();
    await expect.element(page.getByRole("button", { name: /Garden.*Marta/ })).toBeVisible();
  }
  await page.getByRole("button", { name: /View order/ }).click();
  if (reason === "reconnects") {
    await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
    expect(sends).toHaveLength(0);
  }
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect.poll(() => sends.length).toBe(1);
  expect(JSON.parse(String(sends[0]!.body)).table.bill).toEqual({
    newBill: { name: "Marta", knownSeated: true },
  });
});

it("keeps the second phone's basket when another order is waiting", async () => {
  const { release, quote, sends } = await seatedBasket({ askGuests: false }, "table.waiting");
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("alert"), { timeout: 1200 })
    .toHaveTextContent("Another order at this table is waiting for a waiter to accept it.");
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
  expect(page.getByRole("button", { name: "Change order" }).query()).toBeNull();
  await page.getByRole("button", { name: "Send to the kitchen" }).click({ timeout: 1200 });
  await expect.poll(() => sends.length, { timeout: 1200 }).toBe(2);
  expect(JSON.parse(String(sends[1]!.body)).expectedTotal).toBe("7.00");
  await expect.element(page.getByText("The total has changed to €8.00.")).toBeVisible();
});

it("explains a send from another phone at a table already declined by staff", async () => {
  const { release, quote } = await seatedBasket({ askGuests: false }, "table.declined");
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("alert"), { timeout: 1200 })
    .toHaveTextContent("Order declined: phone ordering is closed for this table.");
});

const rechecks: Record<string, [string, string]> = {
  replaced: ["visit.ended", "Order not sent."],
  "replaced without bill": ["visit.ended", "This visit has ended."],
  refused: ["bill.closed", "This bill is closed."],
  guests: ["table.guests_needed", "Order not sent: the number of guests is missing."],
  sold: ["order.changed", "A dish in your order is no longer available."],
  "sold with another": ["order.changed", "A dish in your order is no longer available."],
  changed: ["order.changed", "The total has changed to €14.00."],
  "live change": ["order.changed", "The total has changed to €14.00."],
  unknown: ["request.invalid", "Order not accepted."],
};
const decisions = [
  "language refusal",
  "search",
  "language",
  "payment",
  "payment on another bill",
  "withdrawn",
  "sent",
  "sent on waking served",
  "sent on waking paid",
  "sent then served",
  "sent then paid",
  "declined",
  "first decline",
  "reopened",
  "area closed",
];
it.each([...decisions, ...Object.keys(rechecks), "401", "410"])(
  "waits for staff without resending (%s)",
  async (outcome) => {
    const { release, quote, sends, read } = await seatedBasket(
      { askGuests: false },
      undefined,
      outcome === "sold with another" ? ["Soup"] : [],
    );
    release(
      outcome === "sold with another"
        ? Response.json({
            lines: [
              { key: "0", price: "4.00" },
              { key: "1", price: "3.00" },
            ],
            differences: [{ key: null, what: "price" }],
            total: "7.00",
          })
        : quote("7.00"),
    );
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    const key = "guest-send:" + location.pathname;
    onTestFinished(() => sessionStorage.removeItem(key));
    const original = read.getMockImplementation()!;
    let submissionId = "";
    let reloaded = false;
    const waking = outcome.startsWith("sent on waking");
    let changed = false;
    let answer = false;
    const replies: (() => void)[] = [];
    let supper: unknown;
    read.mockImplementation(async (url, init) => {
      if (url === "/_order/api/orders") {
        sends.push(init!);
        if (outcome === "declined" && sends.length === 1)
          return new Response(null, { status: 429, headers: { "Retry-After": "61" } });
        submissionId = JSON.parse(String(init!.body)).submissionId;
        return Response.json({ state: "waiting", submissionId });
      }
      if (url === "/_order/api/menu/lunch/es") {
        if (outcome === "language refusal") await new Promise<void>((done) => replies.push(done));
        const data = JSON.parse(document.getElementById("customer-menu-data")!.textContent!);
        data.menu.language = "es";
        return Response.json(data);
      }
      if (supper && url === "/_order/api/menu/dinner/en") return Response.json(supper);
      if (supper && url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "dinner",
          ordering: { state: "open" },
          soldOut: { products: [], optionLabels: [] },
        });
      if (reloaded && outcome === "sold with another" && url === "/_order/api/check")
        return Response.json({
          lines: [{ key: "1", price: "3.00" }],
          differences: [],
          total: "3.00",
        });
      if (reloaded && outcome.startsWith("sold") && url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "lunch",
          ordering: { state: "open" },
          soldOut: { products: ["pepper"], optionLabels: [] },
        });
      if (reloaded && outcome === "area closed" && url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "lunch",
          ordering: { state: "closed" },
          soldOut: { products: [], optionLabels: [] },
        });
      if (reloaded && outcome.includes("decline") && String(url).startsWith("/_order/api/table")) {
        const view = await (await original(url, init)).json();
        return Response.json({
          ...view,
          ordering: { state: "declined" },
          ...(outcome === "first decline" ? { bill: undefined, bills: [] } : {}),
        });
      }
      if (submissionId && String(url).startsWith("/_order/api/table")) {
        const view = await (await original(url, init)).json();
        if (outcome.startsWith("sent ") && view.bill && reloaded) {
          const paid = changed && outcome === "sent then paid";
          const portion = { quantity: 1, cancelledQuantity: 0, choices: [], setMenu: null };
          const pepper = { ...portion, lineId: "pepper", name: "Roast pepper", price: "7.00" };
          const settled = outcome === "sent on waking paid";
          if (settled)
            view.bills = [{ billId: view.bill.billId, number: 1, name: null, paid: true }];
          const state =
            (changed && !paid) || outcome === "sent on waking served" ? "served" : "preparing";
          const dish = { ...pepper, mine: true, money: settled ? "paid" : "owed", state };
          Object.assign(view.bill, {
            total: "7.00",
            paid: settled ? "7.00" : paid ? "3.00" : "0.00",
            owed: settled ? "0.00" : paid ? "4.00" : "7.00",
            courses: [{ name: "", after: null, dishes: [dish] }],
          });
        }
        if (outcome === "payment on another bill" && view.bill)
          view.bills.push({ billId: "second", number: 2, name: null, paid: false });
        if (outcome.startsWith("payment") && view.bill) {
          view.phonePayment = true;
          Object.assign(view.bill, {
            total: answer ? "13.00" : "6.00",
            owed: answer ? "13.00" : "6.00",
            paid: "0.00",
            waiting: "0.00",
            payments: [],
          });
        }
        if (reloaded && outcome === "area closed")
          return Response.json({ ...view, ordering: { state: "area_closed" } });
        if (reloaded && outcome.startsWith("replaced"))
          return Response.json({
            ...view,
            ordering: { state: "closed", bookedFor: null },
            ...(outcome === "replaced" ? {} : { bill: undefined, bills: [] }),
          });
        if (outcome === "withdrawn" && view.bill)
          view.bill = {
            ...view.bill,
            setMenus: [{ id: "l", name: "Lunch", price: "12.00" }],
            owed: "12.00",
            total: "12.00",
          };
        if (outcome === "first decline")
          return Response.json({ ...view, bill: undefined, bills: [] });
        return Response.json(view);
      }
      const check = "/_order/api/orders/" + submissionId;
      if (url === check) {
        if (answer) {
          if (outcome === "search") return Response.json({ state: "declined", submissionId });
          if (outcome === "language refusal")
            return Response.json({ state: "refused", reason: "bill.closed", submissionId });
          if (outcome === "language") await new Promise<void>((done) => replies.push(done));
          if (outcome === "payment on another bill")
            return Response.json({ state: "sent", submissionId, billId: "first" });
          return Response.json({ state: "sent", submissionId });
        }
        if (reloaded && outcome === "area closed")
          return Response.json({ state: "refused", submissionId, reason: "table.not_open" });
        if (reloaded && outcome === "reopened")
          return Response.json({ state: "declined", submissionId });
        if (reloaded && Number(outcome)) return new Response(null, { status: Number(outcome) });
        return Response.json({
          state:
            reloaded && outcome !== "withdrawn"
              ? outcome === "first decline"
                ? "declined"
                : rechecks[outcome]
                  ? "refused"
                  : outcome.startsWith("sent ")
                    ? "sent"
                    : outcome
              : "waiting",
          submissionId,
          reason: rechecks[outcome]?.[0],
        });
      }
      if (url === check + "/withdraw") {
        if (!replies.length) {
          await new Promise<void>((done) => replies.push(done));
          return new Response(null, { status: 503 });
        }
        return Response.json({ state: "withdrawn", submissionId });
      }
      return original(url, init);
    });
    const send = page.getByRole("button", { name: "Send to the kitchen" });
    const announcement = () => document.querySelector('#customer-menu > [role="status"]');
    const beforeSend = announcement();
    const menuPage = () => page.elementLocator(document.querySelector("customer-menu-page")!);
    await send.click();
    if (outcome === "declined") {
      await expect.element(page.getByRole("alert")).toBeVisible();
      await send.click();
    }
    const waiting = () => menuPage().getByText("Waiting for a waiter to accept your order");
    await expect.poll(() => waiting().query(), { timeout: 1200 }).toBeVisible();
    expect(beforeSend).toHaveTextContent("Waiting for a waiter to accept your order");
    expect(announcement()).toBe(beforeSend);
    const orderTab = page.getByRole("tab", { name: "Our order" });
    await expect.poll(() => orderTab.query()?.matches(":focus"), { timeout: 1000 }).toBe(true);
    if (outcome === "withdrawn" || outcome === "first decline") {
      await expect.element(page.getByRole("button", { name: "Call waiter" })).toBeVisible();
      expect(document.querySelector(".menu-languages")).toBeVisible();
      await page.viewport(1120, 844);
      const root = document.querySelector("customer-menu-page")!.shadowRoot!;
      const quantity = root.querySelector(".order-line > :first-child")!;
      const card = root.querySelector("header .place, header .bill-list")!.getBoundingClientRect();
      if (outcome === "first decline") {
        expect(
          quantity.parentElement!.getBoundingClientRect().bottom -
            quantity.getBoundingClientRect().bottom,
        ).toBeCloseTo(13, 0);
      }
      expect(card.left).toBeCloseTo(quantity.getBoundingClientRect().left, 0);
      expect(card.right).toBeCloseTo(waiting().element().getBoundingClientRect().right, 0);
      expect(waiting().element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
        quantity.getBoundingClientRect().top,
      );
      expect(getComputedStyle(waiting().element()).fontSize).toBe(
        getComputedStyle(quantity).fontSize,
      );
      if (outcome === "withdrawn") {
        await expect.element(menuPage().getByText("Lunch", { exact: true })).toBeVisible();
        const chooser = root.querySelector<HTMLElement>("header wt-choice-tile[aria-expanded]");
        expect(chooser).toBeVisible();
        const heading = menuPage().getByRole("heading", { name: "Bill 1" });
        expect(
          heading.element().getBoundingClientRect().top -
            root.querySelector("strong.order-summary")!.getBoundingClientRect().bottom,
        ).toBeGreaterThanOrEqual(23);
        chooser!.click();
        await expect.element(menuPage().getByText("Which bill is yours?")).toBeVisible();
        chooser!.click();
        expect(root.querySelectorAll(".table-foot wt-foot-button-bar")).toHaveLength(1);
        await expect.element(page.getByRole("button", { name: "Ask for the bill" })).toBeVisible();
        const host = document.querySelector("customer-menu-page")!;
        host.menu = { ...host.menu!, language: "es" };
        const order = host.waitingOrder!;
        host.waitingOrder = { ...order, rows: [{ ...order.rows[0]!, count: 2 }] };
        await host.updateComplete;
        expect(root.querySelector(".waiting-dish > :first-child")).toHaveTextContent(
          "Roast pepper × 2",
        );
        host.waitingOrder = order;
        for (const selector of [".order-line", ".order-summary"]) {
          expect(root.querySelector(selector)!.textContent).toContain(formatMoney("7.00", "es"));
        }
        host.menu = { ...host.menu!, language: "en" };
        await host.updateComplete;
      }
      await page.getByRole("tab", { name: "Menu" }).click();
      await expect.element(page.getByRole("link", { name: "Roast pepper" })).toBeVisible();
      expect(
        page.getByRole("button", { name: /Add Roast pepper|View order|Change order/ }).query(),
      ).toBeNull();
      await orderTab.click();
    }
    expect(send.query()).toBeNull();
    if (outcome === "search") {
      await page.getByRole("tab", { name: "Menu", exact: true }).click();
      const search = page.getByRole("searchbox");
      await search.fill("pep");
      answer = true;
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.element(menuPage().getByRole("alert")).toBeVisible();
      expect(search.element().matches(":focus")).toBe(true);
      return;
    }
    if (outcome.startsWith("language")) {
      document.querySelector("details.menu-languages")!.setAttribute("open", "");
      answer = true;
      await page.getByRole("link", { name: contentLanguageDisplayName("es", "es") }).click();
      if (outcome === "language refusal") {
        await expect.element(page.getByText("This bill is closed.")).toBeVisible();
        await expect.poll(() => replies.length).toBe(1);
        replies[0]!();
        await expect
          .element(page.getByText(guestMenuWords("es", "en").text["pay.bill.closed"]!), {
            timeout: 1200,
          })
          .toBeVisible();
        return;
      }
      await expect.poll(() => document.documentElement.lang).toBe("es");
      await expect.poll(() => replies.length).toBeGreaterThanOrEqual(2);
      for (const reply of replies) {
        reply();
        await new Promise((done) => setTimeout(done, 0));
      }
      await expect
        .poll(() => announcement()?.textContent)
        .toBe(guestMenuWords("es", "en").text["dish.sent"]);
      expect(document.documentElement.lang).toBe("es");
      expect(sends).toHaveLength(1);
      return;
    }
    if (outcome.startsWith("payment")) {
      const data = document.getElementById("customer-menu-data")!;
      const snapshot = JSON.parse(data.textContent!);
      snapshot.order.tablePay = true;
      data.textContent = JSON.stringify(snapshot);
      mountCustomerMenu(document);
      const menuTab = page.getByRole("tab", { name: "Menu", exact: true });
      await menuTab.click();
      const search = page.getByRole("searchbox", { name: "Search dishes" });
      await search.fill("pepper");
      const filters = page.getByRole("button", { name: "Allergies and diets" });
      await filters.click();
      await page.getByRole("combobox", { name: "Exclude allergens" }).click();
      await page.getByRole("option", { name: "Fish", exact: true }).click();
      await userEvent.keyboard("{Escape}");
      await userEvent.keyboard("{Escape}");
      await orderTab.click();
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      if (outcome === "payment on another bill") {
        await page.getByRole("button", { name: /Garden.*Bill 1/ }).click();
        await button("Bill 2").click();
        await expect.element(page.getByRole("button", { name: /Garden.*Bill 2/ })).toBeVisible();
      }
      await button("Pay €6.00").click();
      await button("Another amount").click();
      const amount = page.getByRole("textbox", { name: "Amount", exact: true });
      await amount.fill("5.00");
      answer = true;
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => announcement()?.textContent).toBe("Sent");
      if (outcome === "payment on another bill") {
        const { billKey } = await import("./guest-first-order.js");
        expect(sessionStorage.getItem(billKey())).toBe("signed:second");
      }
      await expect
        .poll(() => document.querySelector("customer-menu-page")?.table?.bill?.total)
        .toBe("13.00");
      await expect.element(amount, { timeout: 1000 }).toHaveValue("5.00");
      await button("Back to Pay").click();
      await button("Our order").click();
      await expect.element(orderTab).toHaveAttribute("aria-selected", "true");
      await menuTab.click();
      await expect.element(search).toHaveValue("pepper");
      await filters.click();
      await expect
        .element(page.getByRole("combobox", { name: "Exclude allergens Fish" }))
        .toBeVisible();
      expect(sends).toHaveLength(1);
      return;
    }
    if (outcome === "changed" || outcome === "live change") {
      const data = document.getElementById("customer-menu-data")!;
      const dinner = JSON.parse(data.textContent!);
      dinner.menu.ordering.edition = "dinner";
      supper = dinner;
      if (outcome === "changed") data.textContent = JSON.stringify(dinner);
      else {
        document.dispatchEvent(new Event("visibilitychange"));
        await expect
          .poll(() => document.querySelector("customer-menu-page")?.menu?.ordering?.edition)
          .toBe("dinner");
      }
    }
    reloaded = true;
    if (outcome === "live change" || waking) document.dispatchEvent(new Event("visibilitychange"));
    else {
      document
        .querySelector("#customer-menu")!
        .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
      mountCustomerMenu(document);
    }
    const expectTitleFocus = async () => {
      const root = document.querySelector("customer-menu-page")!.shadowRoot!;
      await expect
        .poll(() => root.activeElement, { timeout: 1000 })
        .toBe(root.querySelector("header .menu-title")!);
    };
    if (Number(outcome)) {
      await expect
        .element(page.getByText("This visit has ended."), { timeout: 1200 })
        .toBeVisible();
      expect(page.getByRole("button", { name: "Change order" }).query()).toBeNull();
      expect(page.getByRole("button", { name: "Add Roast pepper" }).query()).toBeNull();
      const dish = page.getByRole("link", { name: "Roast pepper" });
      await expect.element(dish, { timeout: 1200 }).toBeVisible();
      await dish.click();
      await expect.element(page.getByRole("heading", { name: "Roast pepper" })).toBeVisible();
    } else if (outcome === "area closed") {
      await expect.element(menuPage().getByText("This area is closed")).toBeVisible();
      await expect.element(menuPage().getByText("Order not sent.")).toBeVisible();
      await expect
        .element(menuPage().getByRole("alert"), { timeout: 1000 })
        .toHaveTextContent("Order not sent.");
    } else if (outcome === "reopened") {
      const view = page.getByRole("button", { name: /View order/ });
      const message = menuPage().getByText(
        "Order declined: phone ordering is closed for this table.",
      );
      await expect.element(message).toBeVisible();
      await expect.element(orderTab).toHaveAttribute("aria-selected", "true");
      await page.getByRole("tab", { name: "Menu", exact: true }).click();
      expect(message.query()).toBeNull();
      await expect.element(view).toBeVisible();
      await view.click();
      await expect.element(send).toBeEnabled();
      expect(message.query()).toBeNull();
    } else if (outcome === "first decline") {
      await page.viewport(1120, 844);
      await expect
        .element(page.getByRole("alert"))
        .toHaveTextContent("Order declined: phone ordering is closed for this table.");
      const card = document
        .querySelector("customer-menu-page")!
        .shadowRoot!.querySelector<HTMLElement>(".place")!;
      expect(page.getByRole("alert").element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
        card.getBoundingClientRect().bottom,
      );
      await expectTitleFocus();
      const outline = getComputedStyle(card).borderTopColor;
      card.style.borderColor = "var(--wt-color-border)";
      expect(outline).toBe(getComputedStyle(card).borderTopColor);
    } else if (outcome === "sold") {
      await expect
        .poll(
          () =>
            document
              .querySelector("customer-menu-page")
              ?.shadowRoot?.querySelector(".detail [data-sold-out]")?.textContent,
        )
        .toContain("Sold out");
      expect(send.query()).toBeNull();
      expect(menuPage().getByRole("alert").element()).toHaveTextContent(rechecks.sold![1]);
    } else if (outcome.startsWith("replaced")) {
      await expect
        .element(menuPage().getByText(rechecks[outcome]![1]), { timeout: 1500 })
        .toBeVisible();
      expect(send.query()).toBeNull();
    } else if (rechecks[outcome]) {
      await expect.element(send, { timeout: 1200 }).toBeEnabled();
      if (supper) {
        const host = document.querySelector("customer-menu-page")!;
        expect(host.menu?.ordering?.edition).toBe("dinner");
        const row = host.shadowRoot!.querySelector(".detail .basket-line");
        expect(row).toBeVisible();
        expect(row?.textContent).toContain("Roast pepper");
      }
      await expect.poll(() => send.element().matches(":focus"), { timeout: 1000 }).toBe(true);
      const bar = document
        .querySelector("customer-menu-page")!
        .shadowRoot!.querySelector(".detail .order-bar")!;
      expect(bar.textContent).toContain(rechecks[outcome]![1]);
      expect(page.getByText("The order has changed.").query()).toBeNull();
      await page.getByRole("button", { name: "Back to menu" }).click();
      await expect.element(page.getByRole("button", { name: /View order/ })).toBeVisible();
    } else if (outcome === "declined") {
      const message = page.getByText("Order declined: phone ordering is closed for this table.");
      await expect.element(message, { timeout: 1200 }).toBeVisible();
      await page.getByRole("tab", { name: "Our order" }).click();
      await expect.element(message).toBeVisible();
      await page.getByRole("tab", { name: "Menu" }).click();
      const view = page.getByRole("button", { name: /View order/ });
      expect(view.query()).toBeNull();
      expect(page.getByRole("button", { name: "Add Roast pepper" }).query()).toBeNull();
      const declined = read.getMockImplementation()!;
      read.mockImplementation(original);
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.element(view).toBeVisible();
      expect(message.query()).toBeNull();
      await view.click();
      await expect.element(send).toBeEnabled();
      read.mockImplementation(declined);
      document.dispatchEvent(new Event("visibilitychange"));
      await expect
        .element(
          page
            .elementLocator(
              document.querySelector("customer-menu-page")!.shadowRoot!.querySelector(".detail")!,
            )
            .getByText("Online orders are closed"),
        )
        .toBeVisible();
      expect(message.query()).toBeNull();
      expect(send.query()).toBeNull();
    } else if (outcome === "withdrawn") {
      await expect.poll(() => waiting().query()).toBeVisible();
      const root = document.querySelector("customer-menu-page")!.shadowRoot!;
      const count = root.querySelector(".order-line > :first-child")!;
      expect(count.textContent?.trim()).toBe("Roast pepper");
      expect(getComputedStyle(count).borderTopWidth).toBe("0px");
      expect.soft(getComputedStyle(count).fontWeight).toBe("400");
      expect(
        menuPage().getByText("This order", { exact: true }).element().parentElement,
      ).toHaveTextContent("This order€7.00");
      const beforeWithdrawal = announcement();
      const change = page.getByRole("button", { name: "Change order" });
      await change.click();
      await expect.poll(() => replies.length).toBe(1);
      const checks = () =>
        read.mock.calls.filter(([url]) => url === "/_order/api/orders/" + submissionId).length;
      const before = checks();
      document.dispatchEvent(new Event("visibilitychange"));
      expect(checks()).toBe(before);
      replies[0]!();
      await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
      await change.click();
      const takenBack = () => menuPage().getByText("Order not sent.");
      await expect.poll(() => takenBack().query()).toBeVisible();
      expect(beforeWithdrawal).toHaveTextContent("Order not sent.");
      expect(announcement()).toBe(beforeWithdrawal);
      await expectTitleFocus();
      const view = page.getByRole("button", { name: /View order/ });
      await expect.element(view).toBeVisible();
      expect(sends).toHaveLength(1);
      read.mockImplementation(original);
      await view.click();
      await expect.element(send).toBeEnabled();
      await page.getByRole("button", { name: "Back to menu" }).click();
      expect(takenBack().query()).toBeNull();
      expect(beforeWithdrawal).toBeEmptyDOMElement();
      await view.click();
      await send.click();
      await expect
        .element(page.getByRole("tab", { name: "Our order" }))
        .toHaveAttribute("aria-selected", "true");
      expect(takenBack().query()).toBeNull();
    } else if (waking) {
      await expect.element(orderTab).toHaveAttribute("aria-selected", "true");
      if (outcome === "sent on waking served")
        await expect.element(menuPage().getByText("Served")).toBeVisible();
      else
        await expect
          .poll(() => document.querySelector("customer-menu-page")!.table?.bill?.owed)
          .toBe("0.00");
      expect(menuPage().getByText("Sent", { exact: true }).query()).toBeNull();
      expect(announcement()).toBeEmptyDOMElement();
    } else {
      await expect.poll(() => menuPage().getByText("Sent", { exact: true }).query()).toBeVisible();
      expect(announcement()).toHaveTextContent("Sent");
      await expect
        .element(page.getByRole("tab", { name: "Our order" }))
        .toHaveAttribute("aria-selected", "true");
      if (outcome.startsWith("sent then")) {
        const bill = () => document.querySelector("customer-menu-page")!.table?.bill;
        await expect.poll(() => bill()?.total).toBe("7.00");
        await refreshGuestBill();
        expect(menuPage().getByText("Sent", { exact: true }).query()).toBeVisible();
        changed = true;
        document.dispatchEvent(new Event("visibilitychange"));
        if (outcome === "sent then served")
          await expect.element(menuPage().getByText("Served")).toBeVisible();
        else await expect.poll(() => bill()?.owed).toBe("4.00");
        expect(menuPage().getByText("Sent", { exact: true }).query()).toBeNull();
        expect(announcement()).toBeEmptyDOMElement();
      }
      await page.getByRole("tab", { name: "Menu" }).click();
      expect(menuPage().getByText("Sent", { exact: true }).query()).toBeNull();
      expect(announcement()).toBeEmptyDOMElement();
    }
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(sends).toHaveLength(outcome === "declined" || outcome === "withdrawn" ? 2 : 1);
  },
);

it("withholds Send when an apparently free table refuses a first bill", async () => {
  const { release, sends } = await seatedBasket({ askGuests: true }, "table.seated");
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await expect.element(send).toBeVisible();
  release(
    Response.json(
      { error: { code: "request.invalid", params: { field: "table.bill" } } },
      { status: 400 },
    ),
  );
  await expect.element(send).not.toBeInTheDocument();
  expect(sends).toHaveLength(0);
});

it("opens the bill chosen while a waiter was being called", async () => {
  const { read } = await seatedBasket(
    { askGuests: false },
    undefined,
    [],
    undefined,
    false,
    "another-open",
  );
  await page.getByRole("button", { name: "Bill 2" }).click();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden.*Bill 2/ }).click();
  const { table } = document.querySelector("customer-menu-page")!;
  let answer!: () => void;
  const called = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const online = read.getMockImplementation()!;
  read.mockImplementation(async (url, init) => {
    if (url !== "/_order/api/call") return online(url, init);
    await called;
    return Response.json({ table: { ...table, call: "calling" } });
  });
  await page.getByRole("button", { name: "Call waiter" }).click();
  await page.getByRole("button", { name: "Bill 1", exact: true }).click();
  await expect.element(page.getByRole("button", { name: /Garden.*Bill 2/ })).toBeVisible();
  answer();
  await expect
    .element(page.getByRole("button", { name: /Garden.*Bill 1/ }), { timeout: 3000 })
    .toBeVisible();
});

it("keeps the bill through a failed read and asks again once the box no longer has it", async () => {
  const { read, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  await page.getByRole("button", { name: "Back to menu" }).click();
  const chosen = page.getByRole("button", { name: /Garden.*Bill 1/ });
  await expect.element(chosen).toBeVisible();
  const menuPage = document.querySelector("customer-menu-page")!;
  const view = { ...menuPage.table!, bill: undefined };
  const original = read.getMockImplementation()!;
  let gone = false;
  const bodies: Response[] = [];
  read.mockImplementation(async (url, init) => {
    if (!String(url).startsWith("/_order/api/table")) return original(url, init);
    const reply = !gone
      ? new Response(null, { status: 503 })
      : url === "/_order/api/table"
        ? Response.json({
            ...view,
            bills: [
              { billId: "second", number: 2, name: null, paid: false },
              { billId: "third", number: 3, name: null, paid: false },
            ],
          })
        : Response.json({ error: { code: "bill.not_found" } }, { status: 409 });
    bodies.push(reply);
    return reply;
  });
  const billKey = "guest-bill:" + location.pathname.split("/").at(-1);
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => bodies.length).toBe(1);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await expect.element(chosen).toBeVisible();
  expect(sessionStorage.getItem(billKey)).toBe("signed:first");
  gone = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByRole("heading", { name: "Which bill is yours?" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Bill 3" })).toBeVisible();
  expect(sessionStorage.getItem(billKey)).toBeNull();
});

it("reports a price check answered by something other than the box", async () => {
  const { release } = await seatedBasket({ askGuests: false });
  release(new Response("<h1>Busy</h1>", { status: 409 }));
  await expect
    .element(page.getByRole("alert"))
    .toMatchTextContent("Request unsuccessful, please try again.");
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
});

it("keeps the bill sheet above the phone keyboard", async () => {
  await page.viewport(390, 844);
  await seatedBasket({ askGuests: false });
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  await page.getByRole("button", { name: "Start my own bill" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("Marta");
  const viewport = window.visualViewport!;
  const height = vi.spyOn(viewport, "height", "get").mockReturnValue(480);
  onTestFinished(() => {
    height.mockRestore();
    viewport.dispatchEvent(new Event("resize"));
  });
  viewport.dispatchEvent(new Event("resize"));
  const button = page.getByRole("button", { name: "Start bill" });
  await expect.poll(() => button.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(480);
  await userEvent.keyboard("{Escape}");
  const root = document.querySelector("customer-menu-page")!.shadowRoot!.querySelector("article")!;
  await expect.poll(() => root.style.getPropertyValue("--wt-keyboard-inset")).toBe("");
});

it("validates the bill sheet and restores focus on Escape", async () => {
  await seatedBasket({ askGuests: false });
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  const open = page.getByRole("button", { name: "Start my own bill" });
  await open.click();
  const start = page.getByRole("button", { name: "Start bill" });
  expect(start.element()).toBeEnabled();
  await start.click();
  await expect.element(page.getByText("Name is required.")).toBeVisible();
  expect(page.getByRole("textbox", { name: "Your name" }).element().matches(":focus")).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => open.element().matches(":focus")).toBe(true);
});

it("starts a separate bill from the table heading and keeps it across reload with one other bill", async () => {
  const { checks, sends, read } = await seatedBasket({ askGuests: false });
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  await page.getByRole("button", { name: "Start my own bill" }).click();
  await expect.element(page.getByText("Dishes already ordered stay where they are.")).toBeVisible();
  await page.getByRole("textbox", { name: "Your name" }).fill("Marta");
  await page.getByRole("button", { name: "Start bill" }).click();
  expect(sends).toHaveLength(0);
  expect(page.getByText("Which bill is yours?").query()).toBeNull();
  const card = page.getByRole("button", { name: /Garden.*Marta/ });
  await expect.poll(() => card.element().matches(":focus")).toBe(true);
  await card.click();
  await expect
    .element(page.getByRole("button", { name: "Marta", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("reload");
  document
    .querySelector("#customer-menu")!
    .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
  read.mockClear();
  mountCustomerMenu(document);
  await expect.element(page.getByText("Marta", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /View order/ }).click();
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await expect.element(send).toBeEnabled();
  expect(read.mock.calls.some(([url]) => url === "/_order/api/table/first")).toBe(false);
  const bill = { newBill: { knownSeated: true, name: "Marta" } };
  expect(JSON.parse(String(checks.at(-1)!.body)).table.bill).toEqual(bill);
  await send.click();
  await expect.poll(() => sends.length).toBe(1);
  expect(JSON.parse(String(sends[0]!.body)).table.bill).toEqual(bill);
  await page.getByRole("button", { name: "Back to menu" }).click();
  await card.click();
  await page.getByText("Bill 1", { exact: true }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  await expect
    .poll(() => JSON.parse(String(checks.at(-1)!.body)).table.bill)
    .toEqual({ billId: "first" });
});

it("opens the bill picker in Your order when my bill is paid and another is open", async () => {
  await page.viewport(390, 844);
  await seatedBasket({ askGuests: false }, undefined, [], undefined, false, "another-open");
  await expect
    .element(page.getByRole("heading", { name: "Which bill is yours?" }), { timeout: 1000 })
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Bill 2" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Start my own bill" })).toBeVisible();
  const paid = page.getByRole("button", { name: "Bill 1", exact: true });
  expect(paid.query()).toBeNull();
  await page.getByRole("button", { name: "Bill 2" }).click();
  await expect.element(page.getByRole("button", { name: "Send to the kitchen" })).toBeVisible();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  await expect.element(paid).toBeVisible();
});

it("checks an unnamed new order after all bills are paid", async () => {
  const { checks } = await seatedBasket(
    { askGuests: false },
    undefined,
    [],
    undefined,
    false,
    true,
  );
  expect(JSON.parse(String(checks[0]!.body)).table.bill).toEqual({
    newBill: { name: null, knownSeated: true },
  });
});

it("keeps the accepted bill across a late table read on reload until the bill disappears", async () => {
  const { billKey } = await import("./guest-first-order.js");
  const { read, sends } = await seatedBasket({ askGuests: false });
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  await page.getByRole("button", { name: "Start my own bill" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("Sam");
  await page.getByRole("button", { name: "Start bill" }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  const original = read.getMockImplementation()!;
  const second = { billId: "second", number: 2, name: "Sam", paid: false };
  const bills = [{ billId: "first", number: 1, name: null, paid: false }, second];
  let submissionId = "";
  let reload = false;
  let gone = false;
  let consumed = false;
  let older: (() => void) | undefined;
  let selected: (() => void) | undefined;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders") {
      sends.push(init!);
      submissionId = JSON.parse(String(init!.body)).submissionId;
      return Response.json({ state: "waiting", submissionId });
    }
    if (url === "/_order/api/orders/" + submissionId)
      return Response.json(
        reload
          ? { state: "sent", submissionId, billId: "second" }
          : { state: "waiting", submissionId },
      );
    if (reload && (url === "/_order/api/table" || url === "/_order/api/table/second")) {
      const view = await (await original(url, init)).json();
      if (url === "/_order/api/table/second") {
        if (gone) return new Response(null, { status: 400 });
        await new Promise<void>((done) => {
          selected = done;
        });
        return Response.json({ ...view, bills, bill: { ...view.bill, ...second } });
      }
      if (!gone)
        await new Promise<void>((done) => {
          older = done;
        });
      const response = Response.json({
        ...view,
        bills: gone ? [bills[0], { ...second, billId: "third", name: "Jo" }] : bills,
      });
      if (!gone) {
        const json = response.json.bind(response);
        response.json = async () => {
          const body = await json();
          consumed = true;
          return body;
        };
      }
      return response;
    }
    return original(url, init);
  });
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("article").getByText("Waiting for a waiter to accept your order"))
    .toBeVisible();
  expect(JSON.parse(String(sends[0]!.body)).table.bill.newBill.name).toBe("Sam");
  reload = true;
  document
    .querySelector("#customer-menu")!
    .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
  mountCustomerMenu(document);
  await expect.poll(() => !!older && !!selected, { timeout: 1500 }).toBe(true);
  older!();
  await expect.poll(() => consumed).toBe(true);
  expect(sessionStorage.getItem(billKey())).toBe("signed:second");
  selected!();
  await page.getByRole("button", { name: /Garden.*Sam/ }).click();
  await expect
    .element(page.getByRole("button", { name: /Bill 2.*Sam/ }))
    .toHaveAttribute("aria-pressed", "true");
  expect(sends).toHaveLength(1);
  gone = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByText("Jo", { exact: true }), { timeout: 1500 }).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Which bill is yours?" })).toBeVisible();
  expect(sessionStorage.getItem(billKey())).toBeNull();
});

it("keeps the bill opened by Send selected for the next order", async () => {
  const { sendTableOrder } = await import("./guest-table-send.js");
  const { billKey, chooseOwn, ownName } = await import("./guest-first-order.js");
  atPath("/_order/t/new-bill");
  onTestFinished(() => {
    sessionStorage.removeItem(billKey());
    vi.restoreAllMocks();
  });
  chooseOwn("current", "Alex");
  vi.spyOn(window, "fetch").mockResolvedValue(
    Response.json({ table: { bill: { billId: "second" } }, lineIds: ["line"] }),
  );
  await sendTableOrder({
    pass: "current",
    language: "en",
    basket: { table: { bill: { newBill: { knownSeated: true, name: "Alex" } } } },
  });
  expect(ownName("current")).toBeUndefined();
  expect(sessionStorage.getItem(billKey())).toBe("current:second");
});

it.each([false, true])(
  "keeps the key clear of View order unless the guest scrolls (%s)",
  async (interrupt) => {
    await page.viewport(390, 844);
    await seatedBasket(
      { askGuests: false },
      undefined,
      Array.from({ length: 9 }, (_, i) => "Side " + i),
    );
    await page.getByRole("button", { name: "Back to menu" }).click();
    await checkKeyClearance(".table-foot .order-bar", interrupt);
  },
);
