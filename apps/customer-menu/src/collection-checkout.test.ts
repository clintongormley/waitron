import { collectionKeys } from "./collection-page.js";
import { checkoutFor, payCollection, rememberPaidCollection } from "./collection-checkout.js";
import { afterEach, expect, it, vi } from "vitest";
import { sendCollection } from "./collection-send.js";

const key = "private-collection-order";
const basket = {
  collection: { at: null, name: "Sam", email: "sam@example.org", language: "en" },
  expectedTotal: "6.50",
  dishes: [{ menuItemId: "soup", quantity: 1 }],
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem("collection-active-payment");
  sessionStorage.clear();
});

it("keeps the accepted total and contact for payment after an unanswered order is recovered", async () => {
  vi.spyOn(window, "fetch")
    .mockRejectedValueOnce(new TypeError("lost reply"))
    .mockResolvedValueOnce(Response.json({ workingOrderId: "one", orderKey: key }));
  await expect(sendCollection(basket)).rejects.toThrow("lost reply");
  await sendCollection();
  expect(JSON.parse(sessionStorage.getItem("collection-checkout") ?? "null")).toMatchObject({
    orderKey: key,
    expectedTotal: "6.50",
    name: "Sam",
    email: "sam@example.org",
  });
});

it("replays the same payment after a lost reply and links the return to this order", async () => {
  const payment = {
    paymentId: crypto.randomUUID(),
    state: "waiting",
    payUrl: "https://pay.example.org/",
  };
  const post = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(Response.json({ workingOrderId: "one", orderKey: key }))
    .mockRejectedValueOnce(new TypeError("lost payment reply"))
    .mockResolvedValueOnce(Response.json({ payment }));
  await sendCollection(basket);
  await expect(payCollection(key)).rejects.toThrow("lost payment reply");
  const checkout = sessionStorage.getItem("collection-checkout")!;
  sessionStorage.clear();
  await expect(sendCollection(basket)).rejects.toThrow("Payment pending");
  sessionStorage.setItem(
    "collection-checkout",
    JSON.stringify({ orderKey: "other", expectedTotal: "8.00" }),
  );
  await expect(payCollection("other")).rejects.toThrow("Payment pending");
  expect(post).toHaveBeenCalledTimes(2);
  sessionStorage.setItem("collection-checkout", checkout);
  expect(await payCollection(key)).toEqual(payment);
  const [order, first, retry] = post.mock.calls;
  expect(first).toEqual([
    "/_order/api/payments",
    {
      method: "POST",
      signal: expect.any(AbortSignal),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: expect.any(String),
    },
  ]);
  const request = JSON.parse(first![1]!.body as string) as { submissionId: string };
  expect(request).toEqual({
    submissionId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    collection: { expectedTotal: "6.50" },
  });
  expect(request.submissionId).not.toBe(JSON.parse(order![1]!.body as string).submissionId);
  expect(retry).toEqual(first);
  expect(sessionStorage.getItem("collection-payment:" + payment.paymentId)).toBe(key);
});

it("blocks another tab's order until the box confirms cancellation even after a decline", async () => {
  const paymentId = crypto.randomUUID();
  let state = "waiting";
  const orders: string[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/payments/" + paymentId)
      return Response.json({ version: 1, state, declined: true });
    if (url === "/_order/api/payments")
      return Response.json({ payment: { paymentId, state, payUrl: "#pay" } });
    orders.push(String(url));
    return Response.json({ workingOrderId: "one", orderKey: key });
  });
  await sendCollection(basket);
  await payCollection(key);
  await expect(payCollection(key, true)).resolves.toMatchObject({ other: { paymentId } });
  sessionStorage.clear();
  await expect(sendCollection(basket)).rejects.toThrow();
  expect(orders).toEqual(["/_order/api/orders"]);
  state = "stopped";
  await expect(sendCollection(basket)).resolves.toMatchObject({ orderKey: key });
  expect(orders).toHaveLength(2);
});

it("releases a forgotten payment only for an explicit unknown payment reply", async () => {
  localStorage.setItem("collection-active-payment", "old");
  const post = vi
    .spyOn(window, "fetch")
    .mockResolvedValueOnce(Response.json({}, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ error: { code: "payment.unknown" } }, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ orderKey: key }));
  await expect(sendCollection(basket)).rejects.toThrow();
  expect(post).toHaveBeenCalledTimes(1);
  await expect(sendCollection(basket)).resolves.toMatchObject({ orderKey: key });
  expect(localStorage.getItem("collection-active-payment")).toBeNull();
});

it("reserves no time when the browser refuses payment storage", async () => {
  const write = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, name, value) {
    if (this === localStorage) throw new Error("blocked");
    write.call(this, name, value);
  });
  const post = vi.spyOn(window, "fetch").mockResolvedValue(Response.json({ orderKey: key }));
  await expect(sendCollection(basket)).rejects.toThrow("blocked");
  expect(post).not.toHaveBeenCalled();
});

it("releases the paid reference without depending on storage to show receipt", () => {
  sessionStorage.setItem(
    "collection-checkout",
    JSON.stringify({ orderKey: key, paymentId: "paid" }),
  );
  localStorage.setItem("collection-active-payment", "paid");
  rememberPaidCollection(key);
  expect(localStorage.getItem("collection-active-payment")).toBeNull();
  const read = Storage.prototype.getItem;
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, name) {
    if (this === localStorage) throw new Error("blocked");
    return read.call(this, name);
  });
  expect(() => rememberPaidCollection(key)).not.toThrow();
});

it("keeps two counters' payments independent while blocking duplicates at each counter", async () => {
  const deli = collectionKeys("deli");
  const restaurant = collectionKeys("restaurant");
  const orders = ["first", "second"];
  const payments = ["one", "two"];
  vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/orders") return Response.json({ orderKey: orders.shift() });
    if (url === "/_order/api/payments")
      return Response.json({ payment: { paymentId: payments.shift(), state: "waiting" } });
    return Response.json({ version: 1, state: "waiting" });
  });
  try {
    await sendCollection(basket, undefined, deli);
    await payCollection("first");
    await expect(sendCollection(basket, undefined, deli)).rejects.toThrow("Payment pending");
    await sendCollection({ ...basket, expectedTotal: "8.00" }, undefined, restaurant);
    await payCollection("second");
    expect(checkoutFor("first")).toMatchObject({ paymentId: "one", expectedTotal: "6.50" });
    expect(checkoutFor("second")).toMatchObject({ paymentId: "two", expectedTotal: "8.00" });
    rememberPaidCollection("first");
    expect(localStorage.getItem("collection-active-payment:deli")).toBeNull();
    expect(localStorage.getItem("collection-active-payment:restaurant")).toBe("two");
  } finally {
    for (const id of ["deli", "restaurant"])
      localStorage.removeItem("collection-active-payment:" + id);
  }
});

it("keeps a pending order on reload when the public link stops working", async () => {
  const { openCollectionPage } = await import("./collection-page.js");
  const original = location.href;
  try {
    history.replaceState({ customerMenuBasket: true }, "", "/en/order/deli");
    vi.spyOn(window, "fetch").mockRejectedValueOnce(new TypeError("lost reply"));
    await expect(sendCollection(basket, undefined, collectionKeys("deli"))).rejects.toThrow(
      "lost reply",
    );
    expect(location.pathname + location.hash).toBe("/_order/collect#en");
    expect(history.state).toMatchObject({ customerMenuBasket: true });
    expect(openCollectionPage("restaurant")).toBe("deli");
    expect(sessionStorage.getItem("collection-pending:deli")).toBeTruthy();
  } finally {
    history.replaceState(null, "", original);
  }
});

it("reopens each payment at its own counter and keeps earlier orders there", async () => {
  const { redirectAfterPayment, rememberOrder, orderLinks } =
    await import("./collection-navigation.js");
  const { openCollectionPage } = await import("./collection-page.js");
  const navigation = (window as Window & { navigation: EventTarget }).navigation;
  const prevent = (event: Event) => event.preventDefault();
  const original = location.href;
  history.replaceState(null, "", "/_order/collect");
  navigation.addEventListener("navigate", prevent);
  try {
    for (const id of ["deli", "restaurant"]) {
      vi.spyOn(window, "fetch").mockResolvedValueOnce(Response.json({ orderKey: id + "-order" }));
      await sendCollection(basket, undefined, collectionKeys(id));
      sessionStorage.setItem("collection-payment:" + id, id + "-order");
      rememberOrder(id + "-order", id === "deli" ? 11 : 22);
    }
    for (const id of ["deli", "restaurant"]) {
      expect(redirectAfterPayment(id)).toBe(true);
      expect(openCollectionPage()).toBe(id);
      expect(openCollectionPage("remaining")).toBe(id);
      expect(sessionStorage.getItem("collection-order-key:" + id)).toBe(id + "-order");
      expect(sessionStorage.getItem("collection-return:" + id)).toBe(id);
      const page = document.createElement("section");
      orderLinks(page, "Order", null, null, () => {}, collectionKeys(id));
      expect(page.textContent).toBe(id === "deli" ? "Order 11" : "Order 22");
    }
  } finally {
    navigation.removeEventListener("navigate", prevent);
    history.replaceState(null, "", original);
  }
});

it("keeps an unread email order on reload before the department is known", async () => {
  const { openCollectionPage } = await import("./collection-page.js");
  const original = location.href;
  try {
    history.replaceState(null, "", "/_order/o/private");
    openCollectionPage();
    expect(openCollectionPage("restaurant")).toBeUndefined();
    expect(sessionStorage.getItem(collectionKeys().order)).toBe("private");
  } finally {
    history.replaceState(null, "", original);
  }
});
