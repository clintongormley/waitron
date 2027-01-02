import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { guestMenuWords } from "@waitron/shared";
import { four } from "../test/split-bill.js";
import { mountCustomerMenu } from "./main.js";
import {
  clearCustomerMenu,
  menu,
  openMenu,
  shareableDish,
  atPath,
  emptyBill,
  newAllergy,
  payFirstBasket,
} from "../test/customer-menu-app.js";

afterEach(clearCustomerMenu);

it("closes direct Pay while staff review again and keeps the remaining dish through reload", async () => {
  const { read, respond, show, order } = await payFirstBasket(undefined, ["Soup", "Bread"]);
  read.mockImplementation(async (url, init) => respond(url, init));
  await show(false);
  await page.getByRole("button", { name: "Pay €21.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  const soup = { key: "1", price: "8.00" };
  Object.assign(order, {
    state: "waiting",
    revision: {
      lines: [soup, { key: "2", price: "7.00" }],
      total: "15.00",
    },
  });
  document.dispatchEvent(new Event("visibilitychange"));
  const article = page.getByRole("article");
  await expect.element(article.getByText("Then you pay."), { timeout: 1500 }).toBeVisible();
  await expect.element(article.getByText("No longer available"), { timeout: 800 }).toBeVisible();
  expect(article.element().querySelector(".paid-list")).toMatchTextContent("Roast pepper");
  await expect.element(article.getByText("The total has changed to €15.00.")).toBeVisible();
  expect(article.getByText("No longer available").element()).toHaveAttribute("lang", "en");
  expect(article.getByText("The total has changed to €15.00.").element()).toHaveAttribute(
    "lang",
    "en",
  );
  expect(page.getByRole("textbox").query()).toBeNull();
  expect(page.getByRole("button", { name: /^Pay/ }).query()).toBeNull();
  await expect.element(article.getByText("€15.00", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Change order" })).toBeVisible();
  order.state = "pay";
  document.dispatchEvent(new Event("visibilitychange"));
  await page.getByRole("button", { name: "Pay €15.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  Object.assign(order, { state: "waiting", revision: { lines: [soup], total: "8.00" } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(article.getByText("Then you pay.")).toBeVisible();
  reloadBasket();
  await expect.element(article.getByText("Then you pay.")).toBeVisible();
  expect(article.element().querySelector(".paid-list")).toMatchTextContent("Roast pepper, Bread");
  await expect.element(article.getByText("The total has changed to €8.00.")).toBeVisible();
  const dishes = article.element().querySelectorAll(".waiting-dish");
  expect(dishes).toHaveLength(1);
  expect(dishes[0]).toMatchTextContent("Soup");
  expect(dishes[0]).toMatchTextContent("€8.00");
  order.state = "pay";
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(article.getByText("Order accepted.")).toBeVisible();
  expect(document.querySelector('#customer-menu > [role="status"]')).toMatchTextContent(
    "No longer available Roast pepper, Bread",
  );
  await page.getByRole("button", { name: "Pay €8.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByRole("button", { name: "Pay €8.00" })).toBeVisible();
});

it("replaces an open payment form for a new price accepted between polls", async () => {
  const { read, respond, show, order } = await payFirstBasket();
  read.mockImplementation(async (url, init) => respond(url, init));
  await show(false);
  await page.getByRole("button", { name: "Pay €7.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  Object.assign(order, { revision: { lines: [{ key: "0", price: "8.00" }], total: "8.00" } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .element(page.getByRole("button", { name: "Pay €8.00" }), { timeout: 1500 })
    .toBeVisible();
  expect(page.getByRole("textbox").query()).toBeNull();
  expect(document.querySelector('#customer-menu > [role="status"]')).toHaveTextContent(
    "Order accepted. Pay to send it to the kitchen. The total has changed to €8.00.",
  );
});

it("restores the missed milk warning on a free table after reload without sending again", async () => {
  const { key, read, respond, show, order } = await payFirstBasket("table.seated", ["Soup"]);
  let sends = 0;
  let checked;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders") sends++;
    if (url === "/_order/api/check") {
      checked = JSON.parse(String(init!.body));
      return Response.json({
        ...newAllergy,
        lines: [...newAllergy.lines, { key: "1", price: "7.00" }],
        total: "14.00",
      });
    }
    return respond(url, init);
  });
  await show(false);
  await page.getByRole("button", { name: "Pay €14.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  const pending = JSON.parse(sessionStorage.getItem(key)!);
  const body = JSON.parse(pending.body);
  body.table.party = { guests: 2, allergies: ["milk"] };
  sessionStorage.setItem(key, JSON.stringify({ ...pending, body: JSON.stringify(body) }));
  Object.assign(order, { state: "refused", reason: "allergy" });
  reloadBasket();
  const sheet = page.getByRole("dialog", { name: "Contains a selected allergen" });
  await expect.element(sheet, { timeout: 1800 }).toBeVisible();
  await expect.element(page.getByRole("alert").getByText("Milk", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Remove Roast pepper" })).toBeVisible();
  expect(page.getByRole("button", { name: "Remove Soup" }).query()).toBeNull();
  expect(checked).toMatchObject({ table: { party: body.table.party }, dishes: body.dishes });
  expect(sends).toBe(1);
});

function reloadBasket() {
  document.querySelector("#customer-menu")!.replaceChildren();
  mountCustomerMenu(document);
}

it.each(["unique", "ambiguous", "changed unit"])(
  "changes to dinner with the basket open, %s",
  async (match) => {
    const { read, respond, show } = await payFirstBasket();
    await show(false);
    await expect.element(page.getByRole("button", { name: "Pay €7.00" })).toBeEnabled();
    const root = document.querySelector("customer-menu-page")!.shadowRoot!;
    const total = () => root.querySelector(".guest-order .order-summary");
    expect(total()).not.toBeNull();
    const data = JSON.parse(document.getElementById("customer-menu-data")!.textContent!);
    data.menu.ordering.edition = "dinner";
    const dish = data.menu.members[0];
    if (match === "changed unit") dish.measure = { id: "mass" };
    else dish.menuItemId = "dinner-pepper";
    if (match === "ambiguous") data.menu.members.push({ ...dish, menuItemId: "another-pepper" });
    read.mockImplementation(async (url, init) => {
      if (url === "/_order/api/menu/dinner/en") return Response.json(data);
      if (url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "dinner",
          ordering: { state: "open" },
          soldOut: { products: [], optionLabels: [] },
        });
      if (url === "/_order/api/check")
        return Response.json({ ...(await (await respond(url, init)).json()), needsWaiter: false });
      return respond(url, init);
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.element(page.getByText("The menu has changed", { exact: true })).toBeVisible();
    if (match === "changed unit")
      return expect(root.querySelector(".basket-line .line-price")).toHaveTextContent("Sold out");
    if (match === "unique") {
      await expect
        .element(page.getByRole("button", { name: "Pay €14.00" }), { timeout: 1500 })
        .toBeVisible();
      return;
    }
    const lost = page.getByText("Roast pepper · No longer available");
    await expect.element(lost, { timeout: 1500 }).toBeVisible();
    expect(total()).toBeNull();
    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(lost).toBeVisible();
  },
);

it("keeps Pay disabled with the current amount while checking a changed order", async () => {
  const { read, respond, show } = await payFirstBasket();
  await show(false);
  await expect.element(page.getByRole("button", { name: "Pay €7.00" })).toBeEnabled();
  read.mockImplementation(async (url, init) =>
    url === "/_order/api/check" ? new Promise<Response>(() => {}) : respond(url, init),
  );
  await page.getByRole("button", { name: "Change Roast pepper" }).click();
  await page.getByRole("button", { name: "Increase Roast pepper" }).click();
  await page.getByRole("button", { name: "Save €13.00" }).click();
  await expect
    .element(page.getByRole("button", { name: "Pay €13.00" }), { timeout: 1000 })
    .toBeDisabled();
});

it("shows the booking payment and asks only for the first round balance", async () => {
  const { read, respond, show, order } = await payFirstBasket();
  Object.assign(order, { owed: "7.50" });
  read.mockImplementation(async (url, init) => respond(url, init));
  await show(false, { total: "17.50", paid: "10.00", owed: "7.50" });
  const button = page.getByRole("button", { name: "Pay €7.50" });
  await expect.element(button, { timeout: 1500 }).toBeEnabled();
  const root = document.querySelector("customer-menu-page")!.shadowRoot!;
  expect(root.querySelector("[data-pay-received]")).toHaveTextContent("Paid €10.00");
  await button.click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  await expect.element(button).toBeVisible();
});

it("keeps one balance while the first round waits for a waiter and after acceptance", async () => {
  const { read, respond, show, order } = await payFirstBasket();
  order.state = "waiting";
  read.mockImplementation(async (url, init) => {
    const response = await respond(url, init);
    if (url !== "/_order/api/table/first") return response;
    const table = await response.json();
    return Response.json({ ...table, bill: { ...table.bill, ...prepaidBill() } });
  });
  await show(true, { total: "17.50", paid: "10.00", owed: "7.50" });
  await page.getByRole("button", { name: "Send order" }).click();
  const article = page.getByRole("article");
  const checkBalance = () => {
    expect(
      [...article.element().querySelectorAll(".balance dd")].map((d) => d.textContent),
    ).toEqual(["€17.50", "€10.00", "€7.50"]);
  };
  await expect.element(article.getByText("Then you pay.")).toBeVisible();
  checkBalance();
  Object.assign(order, { state: "pay", paid: "10.00", owed: "7.50" });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(article.getByText("Order accepted.")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Pay €7.50" })).toBeVisible();
  checkBalance();

  Object.assign(order, {
    state: "waiting",
    revision: { lines: [{ key: "0", price: "15.00" }], total: "15.00" },
  });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(article.getByText("Then you pay.")).toBeVisible();
  expect(article.element().querySelector("[data-pay-outstanding]")).toHaveTextContent(
    "Still to pay €5.00",
  );

  Object.assign(order, { state: "pay", paid: "8.00", owed: "7.00" });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByRole("button", { name: "Pay €7.00" })).toBeVisible();
  expect(article.element().querySelector("[data-pay-received]")).toHaveTextContent("Paid €8.00");
});

it("shows the excess while a covered round waits for a waiter", async () => {
  const { read, respond, show, order } = await payFirstBasket();
  order.state = "waiting";
  read.mockImplementation(async (url, init) => respond(url, init));
  await show(true, { total: "8.00", paid: "10.00", owed: "0.00" });
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  const article = page.getByRole("article");
  await expect.element(article).toBeVisible();
  expect([...article.element().querySelectorAll(".balance dd")].map((d) => d.textContent)).toEqual([
    "€8.00",
    "€10.00",
    "€2.00",
  ]);
});

it("sends a covered first round without asking for payment", async () => {
  const { show } = await payFirstBasket();
  await show(false, { total: "8.00", paid: "10.00", owed: "0.00" });
  await expect
    .element(page.getByRole("button", { name: "Send to the kitchen" }), { timeout: 1500 })
    .toBeEnabled();
});

it("opens direct Pay without waiting for a second answer or announcing a waiter", async () => {
  const { read, respond, show } = await payFirstBasket();
  read.mockImplementation(async (url, init) => {
    if (String(url).startsWith("/_order/api/orders/")) throw new TypeError();
    return respond(url, init);
  });
  await show(false);
  await page.getByRole("button", { name: "Pay €7.00" }).click();
  await expect.element(page.getByRole("textbox"), { timeout: 1500 }).toBeVisible();
  expect(document.querySelector('#customer-menu > [role="status"]')?.textContent).toBe("");
});

it("shows an empty pay-first bill on Our order before sending", async () => {
  const { show } = await payFirstBasket();
  await show(false);
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(page.getByText("Nothing ordered yet"), { timeout: 1000 }).toBeVisible();
});

for (const exit of ["Back", "Decline", "Reload", "offline withdrawal"]) {
  it(exit + " from direct checkout keeps the basket", async () => {
    const { key, read, respond, show, order } = await payFirstBasket();
    let declined = exit === "Decline";
    read.mockImplementation(async (url, init) => {
      if (url === "/_order/api/payments")
        return Response.json({
          payment: { paymentId: "abc", state: "waiting", declined, payUrl: "#en/card" },
        });
      if (url === "/_order/api/payments/abc")
        return Response.json({ version: 1, state: "waiting", declined });
      if (url === "/_order/api/payments/abc/stop")
        return Response.json({ payment: { paymentId: "abc", state: "stopped" } });
      const withdraw = "/_order/api/orders/" + order.submissionId + "/withdraw";
      if (url === withdraw) expect(JSON.parse(String(init?.body))).toEqual({ approved: true });
      if (url === withdraw && exit === "offline withdrawal") throw new TypeError();
      if (url === withdraw) return Response.json({ ...order, state: "withdrawn" });
      return respond(url, init);
    });
    await show(false);
    await page.getByRole("button", { name: "Pay €7.00" }).click();
    await expect.element(page.getByRole("textbox")).toBeVisible();
    if (exit === "offline withdrawal") {
      await page.getByRole("button", { name: "Your order", exact: true }).click();
      await expect
        .element(page.getByText("Request unsuccessful, please try again."), { timeout: 1000 })
        .toBeVisible();
      return;
    }
    if (exit === "Back")
      await page.getByRole("button", { name: "Your order", exact: true }).click();
    else {
      await page.getByRole("textbox").fill("a@example.org");
      await page.getByRole("button", { name: "Pay €7.00" }).click();
      if (!declined) {
        await expect.poll(() => sessionStorage.getItem("guest-pay:signed")).toContain("abc");
        declined = true;
        reloadBasket();
      }
      await expect.element(page.getByText("The payment didn't go through")).toBeVisible();
      await expect.element(page.getByText("Order not sent.", { exact: true })).toBeVisible();
      expect(
        Number(
          getComputedStyle(page.getByText("Order not sent.", { exact: true }).element()).fontWeight,
        ),
      ).toBeGreaterThanOrEqual(600);
      await expect
        .element(page.getByRole("link", { name: "Pay", exact: true }))
        .toHaveAttribute("href", "#en/card");
      await page.getByRole("button", { name: /^(Your|Our) order$/ }).click();
    }
    await expect
      .element(page.getByRole("heading", { name: "Your order" }), { timeout: 1000 })
      .toBeVisible();
    expect(page.getByText("Order not sent.").query()).toBeNull();
    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(page.getByRole("button", { name: "Roast pepper (1)" })).toBeVisible();
    expect(sessionStorage.getItem(key)).toBeNull();
  });
}

it.each(["0.00", "2.00", "3.00", "7.00"])(
  "restores dishes sold out during payment with %s held",
  async (held) => {
    const { key, read, respond, show, order } = await payFirstBasket();
    const empty = held === "7.00";
    const sent = !empty && held !== "3.00";
    read.mockImplementation(async (url, init) =>
      url === "/_order/api/payments"
        ? Response.json({ payment: { paymentId: "payment", state: "paid", emailQueued: !empty } })
        : respond(url, init),
    );
    await show(false);
    const pay = page.getByRole("button", { name: "Pay €7.00" });
    await pay.click();
    await page.getByRole("textbox").fill("a@example.org");
    await pay.click();
    await expect.poll(() => sessionStorage.getItem("guest-pay:signed")).toContain('"paid"');
    Object.assign(order, {
      state: sent ? "sent" : "paid",
      billId: "first",
      changes: {
        kept: empty ? [] : [{ names: { en: "Soup" }, quantity: 1 }],
        unavailable: [
          {
            names: { en: "Hake", es: "Fish", fr: "Fresh hake" },
            quantity: empty ? 0.2 : 2,
            ...(empty && { hardwareUnit: "kg" }),
          },
        ],
        held,
      },
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => sessionStorage.getItem(key)).toBeNull();
    for (const reload of [false, true]) {
      if (reload) reloadBasket();
      const result = page.getByRole("status").filter({ hasText: "No longer available" });
      await expect.element(result, { timeout: 1500 }).toBeVisible();
      expect(result.element().textContent!.replace(/\s+/g, " ")).toContain(
        empty ? "Hake 200 g" : "Hake × 2",
      );
      expect(result.element().textContent).toContain(empty ? "Order not sent" : "Paid €7.00");
      expect(result.element().textContent!.includes("Soup")).toBe(sent);
      expect(result.element().textContent!.includes("Sent to the kitchen")).toBe(sent);
      expect(result.element().textContent!.includes("a@example.org")).toBe(!empty);
      if (held === "0.00") expect(result.element().textContent).not.toContain("will return");
      else
        expect(result.element().textContent).toContain("The restaurant will return €" + held + ".");
    }
    if (empty) {
      const host = document.querySelector("customer-menu-page")!;
      host.menu = { ...host.menu!, language: "es" };
      await host.updateComplete;
      expect(host.shadowRoot!.textContent!.replace(/\s+/g, " ")).toContain("Fish 200 g");
      expect(host.shadowRoot!.textContent).toContain(
        guestMenuWords("es", "en").text.unavailableOne,
      );
      host.menu = { ...host.menu!, language: "fr" };
      await host.updateComplete;
      expect(host.shadowRoot!.textContent!.replace(/\s+/g, " ")).toContain("Fresh hake 200 g");
      host.menu = { ...host.menu!, language: "en" };
      await host.updateComplete;
    }
    if (empty) {
      await page.getByRole("button", { name: "Back to menu" }).click();
      await expect
        .element(page.getByRole("link", { name: "Roast pepper", exact: true }), { timeout: 1500 })
        .toBeVisible();
    }
  },
);

for (const scenario of [
  "sold",
  "period",
  "refused",
  "gone",
  "price",
  "dinner",
  "republished",
  "new offer",
  "ambiguous offer",
  "new variant",
]) {
  it("keeps an accepted order across reload and restores the basket: " + scenario, async () => {
    const changedOffer = ["new offer", "ambiguous offer", "new variant"].includes(scenario);
    const reason = changedOffer ? "republished" : scenario;
    const { key, read, respond, show, order } = await payFirstBasket();
    order.state = "waiting";
    let offline = false;
    let dinner: unknown;
    read.mockImplementation(async (url, init) => {
      if (offline && String(url).startsWith("/_order/api/orders/")) throw new TypeError();
      if (reason === "republished" && dinner && url === "/_order/api/check")
        return Response.json({ ...(await (await respond(url, init)).json()), needsWaiter: false });
      if (dinner && url === "/_order/api/menu/dinner/en") return Response.json(dinner);
      if (dinner && url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "dinner",
          ordering: { state: "open" },
          soldOut: { products: [], optionLabels: [] },
        });
      if (url === "/_order/api/payments") {
        if (reason === "gone") {
          order.state = "withdrawn";
          return Response.json({ error: { code: "order.not_waiting" } }, { status: 409 });
        }
        if (reason === "refused")
          return Response.json({ error: { code: "payment.not_offered" } }, { status: 409 });
        order.state = "withdrawn";
        const params = {
          differences:
            reason === "republished"
              ? [{ key: null, what: "not_on_menu", now: null }]
              : [
                  {
                    key: "0",
                    what:
                      dinner || reason === "price"
                        ? "price"
                        : reason === "period"
                          ? "time_closed"
                          : "sold_out",
                  },
                ],
        };
        return Response.json({ error: { code: "order.changed", params } }, { status: 409 });
      }
      return respond(url, init);
    });
    await show(true);
    await page.getByRole("button", { name: "Send order" }).click();
    await expect.element(page.getByRole("article").getByText("Then you pay.")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Call waiter" })).toBeVisible();
    expect(page.getByText("Nothing ordered yet").query()).toBeNull();
    expect(page.getByRole("button", { name: /Garden Outside Bill/ }).query()).toBeNull();
    order.state = "pay";
    document.dispatchEvent(new Event("visibilitychange"));
    await expect
      .element(
        page.getByRole("article").getByText("Order accepted. Pay to send it to the kitchen."),
      )
      .toBeVisible();
    await page.getByRole("button", { name: "Pay €7.00" }).click();
    await expect.element(page.getByRole("textbox")).toBeVisible();
    await page.getByRole("button", { name: "Our order", exact: true }).click();
    await expect.element(page.getByRole("button", { name: "Change order" })).toBeVisible();
    const announcement = () => document.querySelector('#customer-menu > [role="status"]');
    expect(announcement()).toHaveTextContent("Order accepted. Pay to send it to the kitchen.");
    offline = true;
    reloadBasket();
    await expect
      .element(
        page.getByRole("article").getByText("Order accepted. Pay to send it to the kitchen."),
        { timeout: 1500 },
      )
      .toBeVisible();
    expect(announcement()).toHaveTextContent("Order accepted. Pay to send it to the kitchen.");
    offline = false;
    await page.getByRole("button", { name: "Pay €7.00" }).click();
    await expect.element(page.getByRole("textbox")).toBeVisible();

    if (reason === "dinner" || reason === "republished") {
      const data = JSON.parse(document.getElementById("customer-menu-data")!.textContent!);
      data.menu.ordering.edition = "dinner";
      const dish = data.menu.members[0];
      if (changedOffer) dish.menuItemId = "dinner-pepper";
      if (scenario === "ambiguous offer")
        data.menu.members.push({ ...dish, menuItemId: "another-pepper" });
      if (scenario === "new variant")
        dish.variants = [{ variantId: "large", name: "Large", price: "15.00" }];
      dinner = data;
      document.dispatchEvent(new Event("visibilitychange"));
      await expect
        .poll(() => document.querySelector("customer-menu-page")?.menu?.ordering?.edition)
        .toBe("dinner");
    }
    await page.getByRole("textbox").fill("a@example.org");
    await page.getByRole("button", { name: "Pay €7.00" }).click();
    if (reason === "refused") {
      await expect.element(page.getByText("Phone payment is unavailable.")).toBeVisible();
      return;
    }
    if (reason === "gone")
      await expect.element(page.getByRole("article").getByText("Order not sent.")).toBeVisible();
    else if (reason === "republished") {
      await expect
        .element(page.getByText("The menu has changed", { exact: true }), { timeout: 1000 })
        .toBeVisible();
      if (scenario === "ambiguous offer" || scenario === "new variant") {
        await expect.element(page.getByText("Roast pepper · No longer available")).toBeVisible();
        expect(page.getByRole("button", { name: "Change Roast pepper" }).query()).toBeNull();
        return;
      }
      await expect.element(page.getByRole("button", { name: "Pay €14.00" })).toBeVisible();
    } else if (reason === "price" || dinner)
      await expect.element(page.getByText("The total has changed to €14.00.")).toBeVisible();
    else
      await expect
        .element(page.getByText("A dish in your order is no longer available."))
        .toBeVisible();
    await expect
      .element(
        page.getByRole("button", {
          name: reason === "gone" ? "Roast pepper (1)" : "Change Roast pepper",
        }),
      )
      .toBeVisible();
    expect(document.querySelector("customer-menu-page")!.checkout?.active).toBe(false);
    expect(sessionStorage.getItem(key)).toBeNull();
  });
}
it.each([true, false])(
  "keeps the pay-first retry button after reload (waiter %s)",
  async (needsWaiter) => {
    const { show, sends } = await payFirstBasket("wait");
    await show(needsWaiter);
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    const button = page.getByRole("button", { name: needsWaiter ? "Send order" : "Pay €7.00" });
    await button.click();
    await expect.element(page.getByRole("alert")).toBeVisible();
    expect(button.query()).toBeVisible();
    reloadBasket();
    await expect.element(page.getByRole("alert")).toBeVisible();
    await button.click();
    await expect.poll(() => sends.length).toBe(2);
    expect(sends[1]!.body).toBe(sends[0]!.body);
  },
);

it("reload resumes the same payment and Back stops only this table checkout", async () => {
  const pass = crypto.randomUUID();
  atPath("/_order/t/" + pass);
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const prefix of ["guest-visit:", "guest-bill:", "guest-pay:"])
      sessionStorage.removeItem(prefix + pass);
  });
  const starts: string[] = [];
  const stops: string[] = [];
  const paymentId = crypto.randomUUID();
  const billId = crypto.randomUUID();
  let paid = false;
  let waiting = "0.00";
  let refused = false;
  let printed = false;
  let phonePayment = false;
  let tillOnly = false;
  let stale = "";
  let firstBody = "";
  const collection = sessionStorage.getItem("collection-checkout");
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass });
    if (url === "/_order/api/live/garden") return new Response(null, { status: 503 });
    if (url === "/_order/api/payments/" + paymentId)
      return Response.json({ version: 1, state: paid ? "paid" : "waiting", emailQueued: paid });
    if (url === "/_order/api/payments/" + paymentId + "/stop") {
      stops.push(new Headers(init?.headers).get("Authorization")!);
      return Response.json({ payment: { paymentId, state: "waiting" } });
    }
    if (url === "/_order/api/payments") {
      if (stale) {
        phonePayment = false;
        const code = stale;
        stale = "";
        return Response.json({ error: { code } }, { status: 409 });
      }
      if (!refused) {
        refused = true;
        firstBody = String(init?.body);
        const error = { code: "order.payment_in_flight", params: {} };
        return Response.json({ error }, { status: 409 });
      }
      starts.push(String(init?.body));
      if (starts.length === 1) throw new TypeError("lost reply");
      return Response.json({
        payment: { paymentId, state: "waiting", payUrl: "https://example.org/pay" },
      });
    }
    if (paid) return new Response(null, { status: 410 });
    const label = { billId, number: 1, name: null };
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering: { state: "open" },
      call: "none",
      phonePayment,
      bills: [label],
      bill: {
        ...label,
        ...emptyBill,
        printed,
        ...(tillOnly && { tillOnly }),
        setMenus: [{ id: "lunch", name: "Lunch", price: waiting === "0.00" ? "6.00" : "9.00" }],
        readerPending: waiting === "2.00",
        tips: refused ? null : { percents: [12.5] },
        payments: waiting === "1.00" ? [{ paymentId, state: "waiting" }] : [],
        paid: "0.00",
        waiting,
        owed: waiting === "9.00" ? "0.00" : "6.00",
        total: waiting === "0.00" ? "6.00" : "9.00",
      },
    });
  });
  const order = { place: "garden", label: "Patio", visit: true, tablePay: true };
  const lunch = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  const open = () => openMenu("none", {}, lunch, undefined, undefined, { order });
  const main = open();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(button("Ask for the bill"), { timeout: 1500 }).toBeVisible();
  expect(page.getByRole("button", { name: /^Pay/ }).query()).toBeNull();
  await expect.element(button("Call waiter")).toBeVisible();
  await expect.element(page.getByText("Lunch", { exact: true })).toBeVisible();
  tillOnly = phonePayment = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Ask for the bill"), { timeout: 1500 }).not.toBeInTheDocument();
  expect(page.getByRole("button", { name: /^Pay/ }).query()).toBeNull();
  await expect.element(page.getByText("€6.00", { exact: true }).first()).toBeVisible();
  tillOnly = phonePayment = false;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Ask for the bill"), { timeout: 1500 }).toBeVisible();
  for (const refusal of ["", "payment.not_offered", "invoice_delivery.email_unavailable"]) {
    phonePayment = true;
    await vi.advanceTimersByTimeAsync(10000);
    await button("Pay €6.00").click();
    await button("Everything €6.00").click();
    await page.getByRole("button", { name: /12.5%/ }).click();
    if (!refusal) {
      phonePayment = false;
      await vi.advanceTimersByTimeAsync(10000);
    } else {
      stale = refusal;
      await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
      await button("Pay €6.75").click();
    }
    const message =
      refusal === "invoice_delivery.email_unavailable"
        ? "We can’t email the receipt."
        : "Phone payment is unavailable.";
    await expect.element(page.getByText(message)).toBeVisible();
    await expect.element(button("Ask for the bill"), { timeout: 1500 }).toBeVisible();
    expect(sessionStorage.getItem("guest-pay:" + pass)).toBeNull();
  }
  phonePayment = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay €6.00"), { timeout: 1500 }).toBeVisible();
  const bar = main
    .querySelector("customer-menu-page")!
    .shadowRoot!.querySelector("[data-bill-bar]")!;
  expect(bar.querySelector(".order-summary > :last-child")?.textContent).toBe("€6.00");
  expect(button("Ask for the bill").query()).toBeNull();
  await expect.element(button("Call waiter")).toBeVisible();
  await expect.element(page.getByText("Lunch", { exact: true })).toBeVisible();
  await button("Pay €6.00").click();
  await button("Everything €6.00").click();
  await expect
    .poll(() => page.getByRole("heading", { name: "€6.00" }).query()?.matches(":focus"))
    .toBe(true);
  await button("Back to Pay").click();
  await expect.poll(() => button("Everything €6.00").query()?.matches(":focus")).toBe(true);
  await button("Everything €6.00").click();
  printed = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect
    .element(page.getByText("The bill has been printed."), { timeout: 1500 })
    .toBeVisible();
  expect(page.getByRole("button", { name: /^Pay\b/ }).query()).toBeNull();
  expect(button("Ask for the bill").query()).toBeNull();
  await expect
    .poll(() => page.getByRole("heading", { name: menu.name }).query()?.matches(":focus"), {
      timeout: 1000,
    })
    .toBe(true);
  await page.getByRole("tab", { name: "Menu", exact: true }).click();
  await expect.element(page.getByText("The bill has been printed.")).not.toBeVisible();
  await page.getByRole("tab", { name: "Our order" }).click();
  printed = false;
  waiting = "1.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByText("The bill has been printed.")).not.toBeInTheDocument();
  expect(button("Ask for the bill").query()).toBeNull();
  waiting = "0.00";
  await vi.advanceTimersByTimeAsync(10000);
  await button("Pay €6.00").click();
  await button("Everything €6.00").click();
  await expect.element(button("No"), { timeout: 1500 }).toHaveAttribute("aria-pressed", "true");
  await button("Other").click();
  await page.getByRole("textbox", { name: "Tip", exact: true }).fill("1.23");
  await button("Pay €7.23").click();
  await expect.element(page.getByText("Email is required."), { timeout: 1200 }).toBeVisible();
  expect(
    page.getByRole("textbox", { name: "Email, for your receipt" }).element().matches(":focus"),
  ).toBe(true);
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("bad");
  await expect.element(page.getByText("Invalid email address.")).toBeVisible();
  expect(firstBody).toBeFalsy();
  await page.getByRole("button", { name: /12.5%/ }).click();
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
  await button("Pay €6.75").click();
  await expect.element(page.getByText("Another payment is in progress.")).toBeVisible();
  expect(page.getByRole("alert").element().getAttribute("slot")).toBe("message");
  expect(JSON.parse(firstBody)).toMatchObject({ table: { toBill: "6.00", tip: "0.75" } });
  await button("Pay €6.00").click();
  await button("Everything €6.00").click();
  await expect.element(button("Back to Pay")).toBeVisible();
  waiting = "2.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay €6.00"), { timeout: 1500 }).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("status").filter({ hasText: "Another payment is in progress." }))
    .toBeVisible();
  waiting = "3.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay €6.00"), { timeout: 1500 }).toBeVisible();
  await button("Pay €6.00").click();
  await button("Everything €6.00").click();
  await expect.element(button("Pay €6.00")).toBeVisible();
  waiting = "9.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByRole("button", { name: /^Pay\b/ })).not.toBeInTheDocument();
  await expect.element(page.getByText("Another payment is in progress.")).toBeVisible();
  waiting = "0.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay €6.00")).toBeVisible();
  expect(page.getByRole("alert").query()).toBeNull();
  await button("Pay €6.00").click();
  expect(page.getByRole("tab", { name: "Our order" }).query()).toBeNull();
  await button("Everything €6.00").click();
  await expect.element(page.getByRole("heading", { name: "€6.00" })).toBeVisible();
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
  expect(button("Other").query()).toBeNull();
  await button("Pay €6.00").click();
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  phonePayment = false;
  main.remove();
  document.querySelector("#customer-menu-data")!.remove();
  navigation.mockReturnValue("reload");
  open();
  await expect
    .element(page.getByRole("link", { name: "Pay" }))
    .toHaveAttribute("href", "https://example.org/pay");
  expect(starts).toEqual([starts[0], starts[0]]);
  expect(JSON.parse(starts[0]!)).toEqual({
    submissionId: expect.any(String),
    table: {
      billId,
      toBill: "6.00",
      tip: "0.00",
      what: { kind: "everything" },
      receipt: { kind: "email", email: "a@example.org", language: "en" },
    },
  });
  await button("Our order").click();
  await expect.poll(() => stops).toEqual(["Bearer " + pass]);
  await expect.element(page.getByText("Stop requested. Checking the payment…")).toBeVisible();
  expect(sessionStorage.getItem("collection-checkout")).toBe(collection);
  paid = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByRole("heading", { name: "Paid €6.00" })).toBeVisible();
  const sent = page.getByText("Your receipt is on its way to a@example.org");
  await expect.element(sent).toBeVisible();
  document.querySelector("customer-menu-page")!.remove();
  document.querySelector("#customer-menu-data")!.remove();
  open();
  await expect.element(sent).toBeVisible();
  expect(starts).toHaveLength(2);
});

const returns = ["paid", "waiting", "part", "last amount", "refunded", "stopped", "my dishes"];
const long = { timeout: 60_000 };
const printing = ["print during picks", "print during email"];
const cases = [...returns, "box figure", ...printing];
it.each(cases)("returns from the card page once (%s)", long, async (state) => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const code = crypto.randomUUID();
  const pass = crypto.randomUUID();
  const paymentId = crypto.randomUUID();
  atPath("/_order/t/" + code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    for (const key of [
      "guest-visit:" + code,
      "guest-bill:" + pass,
      "guest-pay:" + pass,
      "guest-payment:" + paymentId,
    ])
      sessionStorage.removeItem(key);
  });
  let scans = 0;
  const print = printing.includes(state);
  const paper = { tillOnly: false, printed: false, payPrinted: false, readerPending: false };
  const dishes = state === "my dishes" || state === "box figure";
  let taken = state === "my dishes";
  let boxToBill = "";
  let refused = "";
  const questions: unknown[] = [];
  let answer: (signal: AbortSignal) => Promise<Response>;
  let discount = "0.00";
  let reads = 0;
  let phonePayment = true;
  let ordering = "open";
  const part = dishes || state === "part";
  const single = {
    quantity: 1,
    cancelledQuantity: 0,
    choices: [],
    setMenu: null as string | null,
  };
  const dish = { ...single, state: "served", money: "owed" };
  const soup = { ...dish, lineId: "soup", name: "Soup", price: "2.50", mine: true };
  const water = { ...soup, lineId: "water", name: "Water", price: "3.50", mine: false };
  const cake = { ...water, lineId: "cake", name: "Cake", price: "7.00" };
  let meanwhile: () => unknown = () => {};
  let release = () => {};
  let held: Promise<void> | undefined;
  const result = print || part || state === "last amount" ? "paid" : state;
  let tips = true;
  let owed = "6.00";
  const charges: unknown[] = [];
  const label = { billId: crypto.randomUUID(), number: 1, name: null };
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits")
      return Response.json({ pass: ++scans === 1 ? pass : "other" });
    if (url === "/_order/api/live/garden") return new Response(null, { status: 503 });
    if (url === "/_order/api/payments/" + paymentId)
      return Response.json({
        version: 1,
        state: result,
        declined: state === "waiting",
        ...(state === "last amount" && { emailQueued: true }),
      });
    if (url === "/_order/api/payments") {
      const body = JSON.parse(String(init?.body)) as { lines?: 1; table: { toBill: string } };
      if (body.lines) {
        questions.push(body);
        return answer(init!.signal!);
      }
      reads = 0;
      if (refused) {
        if (refused.startsWith("set_menu")) soup.setMenu = "lunch";
        const status = refused === "request.invalid" ? 400 : 409;
        return Response.json({ error: { code: refused, params: {} } }, { status });
      }
      if (taken) {
        taken = false;
        soup.money = "being_paid";
        owed = "3.50";
        const error = { code: "payment.dishes_taken", params: { lineIds: ["soup"] } };
        return Response.json({ error }, { status: 409 });
      }
      if (state === "paid" && owed === "7.00") {
        owed = "8.00";
        return Response.json({ error: { code: "payment.amount_changed" } }, { status: 409 });
      }
      const { table } = body;
      if (boxToBill && table.toBill !== boxToBill) {
        await meanwhile();
        held = new Promise((done) => (release = done));
        const error = { code: "payment.amount_changed", params: { toBill: boxToBill, owed } };
        return Response.json({ error }, { status: 409 });
      }
      charges.push(table);
      return Response.json({ payment: { paymentId, state: "waiting", payUrl: "#en/card" } });
    }
    reads++;
    await held;
    const all = owed === "13.50" ? [soup, water, cake] : [soup, water];
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering: { state: ordering },
      call: "none",
      phonePayment,
      bills: [label],
      bill: {
        ...label,
        ...emptyBill,
        discount,
        ...paper,
        courses:
          print || dishes
            ? [{ name: "Lunch", after: null, dishes: charges.length ? [water] : all }]
            : [],
        tips: tips ? { percents: [10] } : null,
        payments: charges.length ? [{ paymentId, state: result }] : [],
        paid: "0.00",
        waiting: "0.00",
        owed: charges.length && result === "paid" ? (part ? "3.50" : "0.00") : owed,
        total: "6.00",
      },
    });
  });
  const order = { place: "garden", label: "Patio", visit: true, tablePay: true };
  const open = () =>
    openMenu(
      "none",
      {},
      { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
      undefined,
      undefined,
      { order },
    );
  if (state === "paid") await page.viewport(390, 844);
  const main = open();
  await page.getByRole("tab", { name: "Our order" }).click();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Pay €6.00").click();
  const soupTick = page.getByRole("checkbox", { name: /Soup/ });
  const waterTick = page.getByRole("checkbox", { name: /Water/ });
  const gone = page.getByText("You can no longer pay for a dish you chose.");
  const guest = document.querySelector("customer-menu-page")!;
  const due = async (amount: string, price = soup.price, waterMoney = "owed") => {
    [owed, soup.price, water.money] = [amount, price, waterMoney];
    await vi.advanceTimersByTimeAsync(10000);
    await expect.poll(() => guest.table?.bill?.owed).toBe(amount);
  };
  const email = page.getByRole("textbox", { name: "Email, for your receipt" });
  const changed = page.getByText("The amount due has changed.");
  const over = page.getByText("That is more than is still to pay.");
  const what = { kind: "dishes", lines: [{ lineId: "soup", quantity: 1 }] };
  if (print) {
    const pay = button("Pay €6.00");
    if (state === "print during picks") {
      await button("Choose dishes").click();
      await soupTick.click();
      await expect.element(soupTick).toBeChecked();
      paper.printed = paper.payPrinted = true;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.element(pay, { timeout: 1500 }).toBeVisible();
      expect(soupTick.query()).toBeNull();
      paper.readerPending = true;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.poll(() => guest.table?.bill?.readerPending).toBe(true);
      expect(pay.query()).toBeNull();
      paper.readerPending = false;
      await vi.advanceTimersByTimeAsync(10000);
    } else {
      await button("Everything €6.00").click();
      await email.fill("a@example.org");
      paper.printed = paper.payPrinted = true;
      refused = "bill.closed";
      await pay.click();
      await expect.poll(() => guest.table?.bill?.printed).toBe(true);
      refused = "";
    }
    await expect.element(pay, { timeout: 1500 }).toBeVisible();
    await pay.click();
    await expect.element(button("No"), { timeout: 1200 }).toBeVisible();
    expect(button("Everything €6.00").query()).toBeNull();
    if (state === "print during picks") {
      await button("Our order").click({ timeout: 1200 });
      await pay.click();
      phonePayment = false;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.element(page.getByText("Phone payment is unavailable.")).toBeVisible();
      await expect.element(page.getByText("The bill has been printed.")).toBeVisible();
      phonePayment = true;
      await vi.advanceTimersByTimeAsync(10000);
      await pay.click();
    } else {
      paper.printed = paper.payPrinted = false;
      paper.tillOnly = true;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.element(page.getByRole("tab", { name: "Our order" })).toBeVisible();
      expect(page.getByText("The bill has been printed.").query()).toBeNull();
      expect(pay.query()).toBeNull();
      paper.tillOnly = false;
      paper.printed = paper.payPrinted = true;
      await vi.advanceTimersByTimeAsync(10000);
      await pay.click();
    }
    await expect.element(button("No")).toBeVisible();
    expect(
      page
        .getByRole("button", { name: /Everything|What I ordered|Choose dishes|Another amount/ })
        .query(),
    ).toBeNull();
    await vi.advanceTimersByTimeAsync(10000);
    await expect.element(pay).toBeEnabled();
    expect(email.query()).toBeNull();
    expect(page.getByRole("heading", { name: "Your receipt" }).query()).toBeNull();
    await pay.click();
    await expect
      .poll(() => charges)
      .toMatchObject([{ what: { kind: "everything" }, toBill: "6.00", receipt: { kind: "none" } }]);
  } else if (state === "box figure") {
    Object.assign(soup, { discounted: true });
    await due("2.50", "2.50", "paid");
    await expect.element(button("What I ordered Soup €2.50")).toBeVisible();
    await due("6.00");
    await expect.element(button("What I ordered Soup")).toBeVisible();
    await button("Choose dishes").click();
    await waterTick.dblClick();
    soup.money = "paid";
    await vi.advanceTimersByTimeAsync(10000);
    await expect.poll(() => soupTick.query()).toBeNull();
    expect(waterTick.element().matches(":focus")).toBe(true);
    soup.money = "owed";
    await due("6.50", "3.00");
    let late = () => {};
    const slow = () =>
      new Promise<Response>((done) => (late = () => done(Response.json({ toBill: "2.98" }))));
    const quoted = (toBill: unknown) => async () => Response.json({ toBill });
    answer = slow;
    questions.length = 0;
    await soupTick.click();
    await waterTick.click();
    await expect.element(button("Continue €6.50")).toBeEnabled();
    await waterTick.click();
    await expect.element(button("Continue")).toBeDisabled();
    expect(questions).toEqual([]);
    await expect.poll(() => questions).toEqual([{ billId: label.billId, lines: what.lines }]);
    await due("2.99", "3.00", "being_paid");
    await expect.element(button("Continue €2.99")).toBeEnabled();
    expect.soft(changed.query()).toBeNull();
    await due("6.50");
    await soupTick.dblClick();
    await due("2.50");
    await guest.updateComplete;
    expect.soft(changed.query()).toBeNull();
    await due("6.50");
    answer = quoted("2.99");
    await soupTick.dblClick();
    await expect.element(button("Continue €2.99")).toBeEnabled();
    late();
    await new Promise(requestAnimationFrame);
    await button("Continue €2.99").click();
    const reprice = async (off: string, discounted = true) => {
      discount = off;
      Object.assign(soup, { discounted });
      const before = guest.table;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.poll(() => guest.table).not.toBe(before);
      await guest.updateComplete;
    };
    const asked = questions.length;
    soup.state = "ready";
    await reprice("0.00");
    await expect.element(button("Pay €2.99")).toBeEnabled();
    answer = slow;
    await reprice("0.01");
    await expect.poll(() => questions.length).toBe(asked + 1);
    answer = quoted("2.99");
    await reprice("0.02");
    await expect.element(button("Pay €2.99")).toBeDisabled();
    await expect.element(button("Pay €2.99")).toBeEnabled();
    late();
    await new Promise(requestAnimationFrame);
    await expect.element(button("Pay €2.99")).toBeEnabled();
    expect(changed.query()).toBeNull();
    answer = quoted("2.98");
    await reprice("0.01");
    await expect.element(changed).toBeVisible();
    await button("Continue €2.98").click();
    expect(questions).toHaveLength(asked + 3);
    await reprice("0.00", false);
    await expect.element(changed).toBeVisible();
    await expect.element(button("Continue €3.00")).toBeEnabled();
    answer = quoted("2.99");
    await reprice("0.00");
    await button("Continue €2.99").click();
    await due("13.50", "3.00", "being_paid");
    await guest.updateComplete;
    await expect.element(button("Pay €2.99")).toBeEnabled();
    const settled = questions.length;
    water.money = "paid";
    await reprice("0.00");
    await new Promise(requestAnimationFrame);
    expect(button("Pay €2.99").element()).toBeEnabled();
    // Longer than the half second before a question goes out.
    await new Promise((done) => setTimeout(done, 700));
    expect(questions).toHaveLength(settled);
    expect(changed.query()).toBeNull();
    await reprice("1.00");
    expect(changed.query()).toBeNull();
    await expect.element(button("Pay €2.99")).toBeEnabled();
    expect(questions).toHaveLength(settled + 1);
    expect(changed.query()).toBeNull();
    discount = "0.00";
    await due("2.99", "3.00", "being_paid");
    await expect.element(button("Pay €2.99")).toBeEnabled();
    expect(changed.query()).toBeNull();
    answer = quoted("3.09");
    await due("6.50", "3.10");
    await expect.element(changed).toBeVisible();
    await due("6.50", "3.00");
    const abortIn = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => abortIn(ms / 10));
    for (const reply of [
      ...["bad", 2.99, "0.00", "6.51"].map(quoted),
      (signal: AbortSignal) => new Promise<never>((_, no) => (signal.onabort = () => no(signal))),
      async () => Response.error(),
      async () => new Response(null, { status: 429 }),
    ]) {
      answer = reply;
      await soupTick.dblClick();
      await expect.element(button("Continue")).toBeDisabled();
      await expect.element(button("Continue €3.00"), { timeout: 5000 }).toBeEnabled();
    }
    await button("Continue €3.00").click();
    await page.getByRole("button", { name: /10%/ }).click();
    await email.fill("a@example.org");
    await button("Choose dishes").click();
    const refuse = async (sent: string, withTip: string, shown: string, next: string) => {
      await button("Continue " + sent).click();
      await button("Pay " + withTip).click();
      await expect.element(changed).toBeVisible();
      await expect.element(button("Continue " + shown), { timeout: 1500 }).toBeEnabled();
      release();
      await due(owed);
      await button("Continue " + shown).click({ timeout: 1500 });
      await expect.element(page.getByRole("heading", { name: shown })).toBeVisible();
      await expect.element(button("Pay " + next)).toBeEnabled();
      await button("Choose dishes").click();
    };
    await waterTick.click();
    boxToBill = "13.50";
    meanwhile = () => (owed = "13.50");
    await refuse("€6.50", "€7.15", "€6.50", "€7.15");
    await due("6.50");
    meanwhile = () => due("13.50");
    await refuse("€6.50", "€7.15", "€6.50", "€7.15");
    await waterTick.click();
    boxToBill = "2.50";
    meanwhile = () => due("6.70", "3.20");
    await refuse("€3.00", "€3.30", "€2.50", "€2.75");
    Object.assign(soup, { discounted: false });
    await waterTick.click();
    await expect.element(button("Continue €6.70")).toBeEnabled();
    await waterTick.click();
    await due("6.50", "3.00");
    meanwhile = () => {};
    await refuse("€3.00", "€3.30", "€2.50", "€2.75");
    await button("Continue €2.50").click();
    await due("2.80");
    await expect.element(button("Pay €2.75")).toBeEnabled();
    await due("2.00");
    await expect.element(button("Continue €2.50")).toBeDisabled();
    await button("Back to Pay").click();
    await due("6.50");
    await button("Choose dishes").click();
    await soupTick.click();
    await button("Continue €3.00").click({ timeout: 1500 });
    await email.fill("a@example.org");
    await button("Choose dishes").click();
    await refuse("€3.00", "€3.00", "€2.50", "€2.50");
    await button("Continue €2.50").click();
    await button("Pay €2.50").click();
    await expect.poll(() => charges).toMatchObject([{ what, toBill: "2.50", tip: "0.00" }]);
  } else if (dishes) {
    await button("Choose dishes").click({ timeout: 1200 });
    await expect
      .element(page.getByRole("group", { name: "Choose dishes" }), { timeout: 1000 })
      .toBeVisible();
    for (const stale of [false, true]) {
      if (stale) {
        refused = "payment.not_offered";
        await soupTick.click();
        await button("Continue €2.50").click();
        await email.fill("a@example.org");
      }
      phonePayment = false;
      if (stale) await button("Pay €2.50").click();
      else await vi.advanceTimersByTimeAsync(10000);
      await expect.element(page.getByText("Phone payment is unavailable.")).toBeVisible();
      await expect.element(button("Ask for the bill"), { timeout: 1500 }).toBeVisible();
      expect(page.getByRole("button", { name: /^(Pay|Choose dishes)/ }).query()).toBeNull();
      expect(soupTick.query()).toBeNull();
      refused = "";
      phonePayment = true;
      ordering = "menu_only";
      await vi.advanceTimersByTimeAsync(10000);
      await button("Pay €6.00").click();
      await button("Choose dishes").click();
      await expect.element(soupTick).not.toBeChecked();
    }
    await due("2.00");
    await waterTick.click();
    await expect.element(button("Continue €3.50")).toBeDisabled();
    await expect.element(page.getByText("€2.00 to pay")).toBeVisible();
    await expect.element(over, { timeout: 1200 }).toBeVisible();
    await soupTick.click();
    await expect.element(button("Continue €2.00")).toBeEnabled();
    const root = guest.shadowRoot!;
    const row = root.querySelector("wt-dish-pick-row")!.shadowRoot!.querySelector("label")!;
    expect.soft(getComputedStyle(row).paddingInlineEnd).toBe("0px");
    expect.soft(getComputedStyle(row).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect.soft(root.querySelector(".order-bar .order-summary")?.textContent).toContain("€2.00");
    await button("Back to Pay").click();
    await expect.element(button("Everything €2.00")).toBeVisible();
    await due("6.00");
    await button("Choose dishes").click();
    await expect.element(button("Continue")).toBeDisabled();
    await button("Back to Pay").click();
    await page.getByRole("button", { name: /What I ordered.*Soup.*2.50/ }).click();
    await expect.element(soupTick).toBeChecked();
    await expect.element(waterTick).not.toBeChecked();
    await button("Continue €2.50").click();
    await button("Choose dishes").click({ timeout: 1000 });
    await expect.element(soupTick).toBeChecked();
    await waterTick.click();
    await expect.element(waterTick).toBeChecked();
    await waterTick.click();
    await vi.advanceTimersByTimeAsync(10000);
    expect(gone.query()).toBeNull();
    await button("Continue €2.50").click();
    await due("2.50", "2.50", "being_paid");
    await guest.updateComplete;
    expect(gone.query()).toBeNull();
    await expect.element(button("Pay €2.50"), { timeout: 1200 }).toBeVisible();
    soup.money = "being_paid";
    await due("3.50");
    await expect.element(button("Continue"), { timeout: 1200 }).toBeDisabled();
    await expect.element(soupTick).toBeDisabled();
    await expect.element(gone).toBeVisible();
    soup.money = "owed";
    await due("6.00", "3.00");
    await expect.element(soupTick).not.toBeChecked();
    await soupTick.click();
    await button("Continue €3.00").click();
    await due("6.00", "2.50");
    await expect.element(changed).toBeVisible();
    await button("Continue €2.50").click();
    expect(page.getByRole("radio", { name: "No receipt" }).query()).toBeNull();
    await email.fill("a@example.org");
    for (const [code, sentence] of [
      ["bill.payment_in_progress", "Another payment is in progress."],
      ["payment.in_progress", "Another payment is in progress."],
      ["request.invalid", "Request unsuccessful, please try again."],
      ["set_menu.moves_with_set_menu", "You can no longer pay for a dish you chose."],
    ]) {
      refused = code!;
      await button("Pay €2.50").click();
      await expect.element(page.getByText(sentence!), { timeout: 1500 }).toBeVisible();
      await expect.poll(() => reads).toBeGreaterThan(0);
      await expect.element(page.getByText(sentence!)).toBeVisible();
      if (soup.setMenu) {
        await expect.element(button("Continue")).toBeDisabled();
        soup.setMenu = null;
        await vi.advanceTimersByTimeAsync(10000);
        await soupTick.click();
      }
      await button("Continue €2.50").click();
    }
    refused = "";
    await button("Pay €2.50").click();
    await expect.element(soupTick, { timeout: 1500 }).toBeDisabled();
    await expect.element(button("Continue")).toBeDisabled();
    await expect.element(gone).toBeVisible();
    soup.money = "owed";
    await due("6.00");
    await soupTick.click();
    await button("Continue €2.50").click();
    await button("Pay €2.50").click();
    const receipt = { kind: "email", email: "a@example.org" };
    await expect.poll(() => charges).toMatchObject([{ what, toBill: "2.50", receipt }]);
  } else if (part || state === "last amount") {
    const pay = button("Pay");
    await button("Another amount").click();
    expect(page.getByRole("radio", { name: "Printed" }).query()).toBeNull();
    const amount = page.getByRole("textbox", { name: "Amount", exact: true });
    const none = page.getByRole("radio", { name: "No receipt" });
    if (part) {
      await expect.element(none, { timeout: 1000 }).toBeChecked();
      await amount.fill("2.50");
      owed = "2.00";
      await vi.advanceTimersByTimeAsync(10000);
      await expect
        .element(page.getByText("That is more than is still to pay."), { timeout: 1200 })
        .toBeVisible();
      owed = "6.00";
      await vi.advanceTimersByTimeAsync(10000);
    }
    await amount.fill("6.01");
    await pay.click();
    await expect
      .element(page.getByText("That is more than is still to pay."), { timeout: 1200 })
      .toBeVisible();
    expect(amount.element().matches(":focus")).toBe(true);
    await expect.element(pay, { timeout: 1000 }).toBeDisabled();
    await expect.element(none).toBeChecked();
    await amount.fill("6.00");
    expect(page.getByText(/Email is required|Invalid email address/).query()).toBeNull();
    await amount.fill("6.01");
    await button("Other").click();
    await expect.element(pay, { timeout: 1000 }).toBeDisabled();
    await button("No").click();
    await amount.fill("0");
    await expect.element(page.getByText("Invalid amount.")).toBeVisible();
    await amount.fill("");
    await expect.element(page.getByText("Amount is required.")).toBeVisible();
    expect(charges).toHaveLength(0);
    await amount.fill("2.50");
    await expect.element(page.getByText("Still to pay after this")).toBeVisible();
    await expect.element(none).toBeChecked();
    owed = "8.00";
    await vi.advanceTimersByTimeAsync(10000);
    await expect.element(amount).toHaveValue("2.50");
    await expect.element(page.getByText("€5.50", { exact: true })).toBeVisible();
    owed = "6.00";
    await vi.advanceTimersByTimeAsync(10000);
    await button("Other").click();
    const tip = page.getByRole("textbox", { name: "Tip", exact: true });
    await expect.poll(() => tip.element().matches(":focus")).toBe(true);
    await pay.click();
    await expect.element(page.getByText("Amount is required.")).toBeVisible();
    await button("No").click();
    await none.click();
    await expect.element(page.getByText("€3.50", { exact: true })).toBeVisible();
    if (!part) {
      await amount.fill("6.00");
      expect(page.getByText(/Email is required|Invalid email address/).query()).toBeNull();
      expect(none.query()).toBeNull();
      expect(page.getByRole("radio", { name: "By email" }).query()).toBeNull();
      await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
    }
    await button(part ? "Pay €2.50" : "Pay €6.00").click();
    expect(charges).toMatchObject([
      {
        what: { kind: "amount" },
        toBill: part ? "2.50" : "6.00",
        receipt: part
          ? { kind: "none" }
          : { kind: "email", email: "a@example.org", language: "en" },
      },
    ]);
  } else {
    await button("Everything €6.00").click();
    if (state === "paid") {
      await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
      expect(
        page
          .getByRole("textbox", { name: "Email, for your receipt" })
          .element()
          .matches(":required"),
      ).toBe(true);
      await expect.element(page.getByRole("heading", { name: "Your receipt" })).toBeVisible();
      expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(innerHeight);
      await page
        .getByRole("group", { name: "Add a tip?" })
        .getByRole("button", { name: "10%", exact: true })
        .click();
      owed = "7.00";
      await vi.advanceTimersByTimeAsync(10000);
      await expect.element(changed).toBeVisible();
      await expect.element(button("Pay €7.70")).toBeEnabled();
      await button("Pay €7.70").click();
      await expect.element(button("Pay €8.80"), { timeout: 1500 }).toBeEnabled();
      await expect.element(changed).toBeVisible();
      await expect
        .element(page.getByRole("textbox", { name: "Email, for your receipt" }))
        .toHaveValue("a@example.org");
      await button("No").click();
    } else {
      await page.getByRole("button", { name: /10%/ }).click();
      tips = false;
      await vi.advanceTimersByTimeAsync(10000);
      expect(page.getByText("The amount due has changed.").query()).toBeNull();
      await expect.element(page.getByText("Tips aren’t available.")).toBeVisible();
      await button("Everything €6.00").click();
    }
    await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
    await button(state === "paid" ? "Pay €8.00" : "Pay €6.00").click();
  }
  await expect.poll(() => location.hash).toBe("#en/card");
  main.replaceChildren();
  const data = document.querySelector("#customer-menu-data")!;
  data.textContent = JSON.stringify({ payment: { paymentId, state: result } });
  mountCustomerMenu(document);
  await expect.poll(() => location.hash).toBe("#en/payment/" + paymentId);
  main.remove();
  data.remove();
  open();
  if (result === "paid")
    await expect
      .element(
        page.getByRole("heading", {
          name: part
            ? "Paid €2.50"
            : print || state === "last amount"
              ? "Paid €6.00"
              : "Paid €8.00",
        }),
      )
      .toBeVisible();
  else if (result === "refunded" || result === "stopped") {
    await expect
      .element(page.getByText(result === "refunded" ? "Payment refunded" : "Payment cancelled"), {
        timeout: 1500,
      })
      .toBeVisible();
    await expect.element(button("Pay €6.00")).toBeVisible();
  } else {
    await expect
      .element(page.getByRole("link", { name: "Pay" }))
      .toHaveAttribute("href", "#en/card");
    await expect.element(page.getByRole("button", { name: "Our order" })).toBeEnabled();
    await expect.element(page.getByText("The payment didn't go through")).toBeVisible();
  }
  if (result === "paid") {
    await expect.element(button("Back to our order")).toBeEnabled();
    const root = document.querySelector("customer-menu-page")!.shadowRoot!;
    expect(root.querySelector(".detail .title-row .menu-title")?.textContent).toContain(menu.name);
    expect(root.querySelector(".detail .order-bar")?.textContent).toContain("Back to our order");
    if (part) await expect.element(page.getByText("Still to pay at Patio")).toBeVisible();
    else expect(page.getByText(/Still to pay at/).query()).toBeNull();
  }
  if (dishes)
    await expect
      .element(page.getByRole("status").getByText("€3.50", { exact: true }))
      .toBeVisible();
  else if (part) await expect.element(page.getByText("€3.50", { exact: true })).toBeVisible();
  if (state === "last amount")
    await expect
      .element(page.getByText("Your receipt is on its way to a@example.org", { exact: true }))
      .toBeVisible();
  else expect(page.getByText(/on its way/).query()).toBeNull();
  if (result === "paid") {
    await button("Back to our order").click();
    await expect
      .element(page.getByRole("tab", { name: "Our order" }), { timeout: 1200 })
      .toHaveAttribute("aria-selected", "true");
    if (part) await expect.element(button("Pay €3.50")).toBeVisible();
  }
  expect([scans, charges.length]).toEqual([1, 1]);
  expect(questions.length > 0).toBe(state === "box figure");
});

it("keeps Our order, Pay and Call waiter through Off and reload", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const prefix of ["guest-visit:", "guest-bill:", "guest-pay:"])
      sessionStorage.removeItem(prefix + code);
  });
  const label = { billId: "ours", number: 1, name: null };
  const dish = { ...shareableDish, counted: true, menuItemId: "roast", productId: "pepper" };
  const line = {
    ...dish,
    lineId: "line",
    canChange: true,
    moveTo: [],
    variantId: null,
    options: [],
    extras: [],
    choices: [],
    quantity: 1,
    cancelledQuantity: 0,
    state: "not_started",
    price: "6.00",
    setMenu: null,
  };
  let state = "menu_only";
  let phonePayment = false;
  let loaded = false;
  const calls: unknown[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass: code });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    loaded = true;
    const other = { billId: "second", number: 2, name: null };
    const switching = url === "/_order/api/table/second";
    const selected = switching || url === "/_order/api/table/ours" || url === "/_order/api/call";
    const table = {
      table: { name: "Patio", area: "Garden" },
      ordering: { state },
      phonePayment,
      call: selected ? "none" : "not_offered",
      bills: selected && state === "menu_only" ? [label, other] : state === "open" ? [label] : [],
      bill: selected
        ? {
            ...(switching ? other : label),
            ...emptyBill,
            paid: switching ? "3.00" : "0.00",
            owed: switching ? "3.00" : "6.00",
            waiting: "0.00",
            total: "6.00",
            payments: [],
            tips: null,
            courses: [{ courseId: null, name: "", after: null, dishes: [line] }],
          }
        : undefined,
    };
    if (url === "/_order/api/call") {
      calls.push(JSON.parse(String(init?.body)));
      return Response.json({ table });
    }
    return Response.json(table);
  });
  const open = (tablePay = true) =>
    openMenu(
      "none",
      {},
      { ...menu, members: [dish], ordering: { edition: "lunch", maxQuantity: 4 } },
      undefined,
      undefined,
      { order: { place: "garden", label: "Patio", visit: true, tablePay } },
    );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const tab = page.getByRole("tab", { name: "Our order" });
  const first = open();
  await expect.poll(() => loaded).toBe(true);
  await expect.element(page.getByText("Roast pepper")).toBeVisible();
  expect(tab.query()).toBeNull();
  expect(button("Call waiter").query()).toBeNull();
  state = "open";
  await vi.advanceTimersByTimeAsync(10000);
  await tab.click();
  await expect.element(button("Change Roast pepper"), { timeout: 1500 }).toBeVisible();
  state = "menu_only";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Change Roast pepper"), { timeout: 1200 }).not.toBeInTheDocument();
  await expect.element(button("Call waiter"), { timeout: 1200 }).toBeVisible();
  await expect.element(button("Ask for the bill")).toBeVisible();
  expect(page.getByRole("button", { name: /^Pay/ }).query()).toBeNull();
  await button("Call waiter").click();
  await expect.poll(() => calls).toEqual([{ what: "waiter", billId: "ours" }]);
  first.remove();
  document.querySelector("#customer-menu-data")!.remove();
  navigation.mockReturnValue("reload");
  phonePayment = true;
  const second = open();
  await tab.click();
  await expect.element(button("Pay €6.00")).toBeVisible();
  await page.getByRole("button", { name: /Garden.*Bill 1/ }).click();
  await button("Bill 2").click();
  await button("Pay €3.00").click();
  await expect.element(button("Everything €3.00")).toBeVisible();
  second.remove();
  document.querySelector("#customer-menu-data")!.remove();
  open(false);
  await tab.click();
  await expect.element(button("Ask for the bill")).toBeVisible();
  await page.getByRole("tab", { name: "Menu", exact: true }).click();
  expect(page.getByRole("button", { name: /^Add |^Send/ }).query()).toBeNull();
});

function sharedBill(visit: () => Response | Promise<Response>, details = {}) {
  const link = crypto.randomUUID().replaceAll("-", "").padEnd(88, "k") + "." + "s".repeat(43);
  atPath("/_order/o/" + link);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });
  const bills = [
    { billId: "first", number: 1, name: "Alex" },
    { billId: "second", number: 2, name: "Sam" },
  ];
  const calls: string[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    calls.push(String(url));
    if (url === "/_order/api/visits") return visit();
    if (/\/(live|menu)\//.test(String(url))) return new Response(null, { status: 503 });
    const bill = bills.find((b) => url === "/_order/api/table/" + b.billId);
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering: { state: "open" },
      call: "none",
      bills,
      ...(bill && { bill: { ...bill, ...emptyBill, ...details } }),
    });
  });
  const order = { place: "garden", label: "Patio", visit: true };
  const lunch = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  const open = () => openMenu("none", {}, lunch, undefined, undefined, { order });
  return { link, calls, open };
}
const sharedCard = () => page.getByRole("button", { name: /Patio.*Sam/ });
const linkEnded = () => page.getByText("This link is no longer valid.");

it("opens the shared bill without asking which, at a table with two open bills", async () => {
  const { calls, open } = sharedBill(() =>
    Response.json({ pass: "shared", table: { bill: { billId: "second" } } }),
  );
  open();
  await expect.element(sharedCard()).toBeVisible();
  expect(page.getByText("Which bill is yours?").query()).toBeNull();
  expect(calls.filter((url) => url.startsWith("/_order/api/table"))).toEqual([
    "/_order/api/table/second",
  ]);
});

it("says the link is no longer valid until the next press", async () => {
  let answer: (reply: Response) => void = () => {};
  const { open } = sharedBill(() => new Promise((resolve) => (answer = resolve)));
  const main = open();
  const redraw = async (hash: string) => {
    const shown = main.querySelector("customer-menu-page");
    location.hash = hash;
    await expect.poll(() => main.querySelector("customer-menu-page")).not.toBe(shown);
  };
  await redraw("es");
  answer(Response.json({ error: { code: "pass.invalid", params: {} } }, { status: 401 }));
  await expect.element(linkEnded()).toBeVisible();
  await expect.element(page.getByText("Roast pepper")).toBeVisible();
  await page.getByRole("heading", { name: menu.name }).click();
  await expect.poll(() => linkEnded().query()).toBeNull();
  await redraw("es/again");
  await expect.element(page.getByText("Roast pepper")).toBeVisible();
  expect(linkEnded().query()).toBeNull();
});

it.each(["no answer", 429, 503])("does not call the link dead on %s", async (answer) => {
  const { open } = sharedBill(() => {
    if (typeof answer === "string") throw new TypeError("Offline");
    return new Response(null, { status: answer });
  });
  open();
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  expect(linkEnded().query()).toBeNull();
});

it("returns from the payment page to a shared bill", async () => {
  const { link, calls, open } = sharedBill(() => new Response(null, { status: 401 }));
  const paymentId = crypto.randomUUID();
  const back = "#en/payment/" + paymentId;
  const saved = {
    ["guest-visit:" + link]: "shared",
    ["guest-bill:" + link]: "shared:second",
    "guest-pay:shared": JSON.stringify({ payment: { paymentId } }),
    ["guest-payment:" + paymentId]: location.pathname + back,
  };
  for (const [key, value] of Object.entries(saved)) sessionStorage.setItem(key, value);
  const main = Object.assign(document.createElement("main"), { id: "customer-menu" });
  const data = document.createElement("script");
  data.type = "application/json";
  data.id = "customer-menu-data";
  data.textContent = JSON.stringify({ payment: { paymentId, state: "paid" } });
  document.body.append(data, main);
  mountCustomerMenu(document);
  await expect.poll(() => location.hash).toBe(back);
  main.remove();
  data.remove();
  open();
  await expect.element(sharedCard()).toBeVisible();
  expect(calls).not.toContain("/_order/api/visits");
});

it("shows the ordinary bill after staff take over, then Paid on reload without claiming Sent", async () => {
  const { key, read, respond, show, order } = await payFirstBasket();
  let paid = false;
  read.mockImplementation(async (url, init) => {
    const reply = await respond(url, init);
    if (order.state === "bill" && url === "/_order/api/orders/" + order.submissionId)
      return Response.json({ ...order, billId: "first" });
    if (url !== "/_order/api/table/first" || order.state !== "bill") return reply;
    const table = await reply.json();
    const dish = {
      ...shareableDish,
      lineId: "line",
      quantity: 1,
      cancelledQuantity: 0,
      extras: [],
      choices: [],
      options: [],
      price: "7.00",
      setMenu: null,
      state: "not_started",
    };
    return Response.json({
      ...table,
      phonePayment: true,
      bill: {
        ...table.bill,
        total: "7.00",
        paid: paid ? "7.00" : "0.00",
        owed: paid ? "0.00" : "7.00",
        waiting: "0.00",
        payments: [],
        tips: null,
        courses: [{ courseId: null, name: "", after: null, dishes: [dish] }],
      },
    });
  });
  await show(true);
  await page.getByRole("button", { name: "Send order" }).click();
  const change = page.getByRole("button", { name: "Change order" });
  await expect.element(change).toBeVisible();
  order.state = "bill";
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => sessionStorage.getItem(key), { timeout: 1500 }).toBeNull();
  await expect.element(page.getByText("Not started")).toBeVisible();
  expect(change.query()).toBeNull();
  expect(page.getByText("Sent", { exact: true }).query()).toBeNull();
  await page.getByRole("button", { name: "Pay €7.00" }).click();
  await expect.element(page.getByRole("button", { name: "Everything €7.00" })).toBeVisible();
  paid = true;
  reloadBasket();
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(page.getByText("Paid", { exact: true })).toBeVisible();
  expect(page.getByText("Sent", { exact: true }).query()).toBeNull();
  expect(page.getByRole("button", { name: /^Pay/ }).query()).toBeNull();
});

it("drops a read of the table sent before the box answered with the split", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });
  const label = { billId: "b1", number: 1, name: null };
  const table = (split: object | null) => ({
    table: { name: "Patio", area: "Garden" },
    ordering: { state: "open" },
    call: "none",
    guests: 2,
    phonePayment: true,
    bills: [label],
    bill: { ...label, ...emptyBill, split, total: "60.00", owed: "60.00", tips: null },
  });
  let hold = false;
  const early: (() => void)[] = [];
  const presses: string[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass: "split" });
    if (url === "/_order/api/split") {
      presses.push(new Headers(init!.headers).get("Authorization")!);
      return Response.json({ table: table(four) });
    }
    if (!String(url).startsWith("/_order/api/table")) return new Response(null, { status: 503 });
    if (hold) await new Promise<void>((done) => early.push(done));
    return Response.json(table(null));
  });
  const order = { place: "garden", label: "Patio", visit: true, tablePay: true };
  const lunch = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  openMenu("none", {}, lunch, undefined, undefined, { order });
  await page.getByRole("tab", { name: "Our order" }).click();
  await page.getByRole("button", { name: "Pay €60.00" }).click();
  await page.getByRole("button", { name: "Split equally" }).click();
  hold = true;
  await page.getByRole("button", { name: "Continue" }).click();
  await expect.element(page.getByText("4 left to pay · €60.00")).toBeVisible();
  expect(early.length).toBeGreaterThan(0);
  for (const done of early) done();
  await new Promise((done) => setTimeout(done, 100));
  await expect.element(page.getByText("4 left to pay · €60.00")).toBeVisible();
  expect(presses).toEqual(["Bearer split"]);
});

function prepaidBill() {
  const at = new Date().toISOString();
  return {
    paid: "10.00",
    owed: "-10.00",
    overpaid: "0.00",
    history: {
      timeZone: "Europe/Madrid",
      tips: "0.00",
      payments: [
        {
          state: "received",
          method: "booking_advance",
          applied: "10.00",
          tip: "0.00",
          createdAt: at,
          receivedAt: at,
          refunds: [],
        },
      ],
    },
  };
}

it("shows the booking payment without promising a refund before the first dish", async () => {
  const { open } = sharedBill(
    () => Response.json({ pass: "shared", table: { bill: { billId: "second" } } }),
    prepaidBill(),
  );
  open();
  const tab = page.getByRole("tab", { name: "Our order" });
  await tab.click();
  const root = page.getByText("Paid", { exact: true }).element().getRootNode() as ShadowRoot;
  expect([...root.querySelectorAll(".balance dd")].map((d) => d.textContent)).toEqual([
    "€0.00",
    "€10.00",
  ]);
});

it("shows a removed dish and the card refund in progress on the selected bill", async () => {
  const at = new Date().toISOString();
  const { open } = sharedBill(
    () => Response.json({ pass: "shared", table: { bill: { billId: "second" } } }),
    {
      total: "34.50",
      paid: "34.50",
      waiting: "0.00",
      owed: "0.00",
      setMenus: [{ id: "lunch", name: "Lunch", price: "15.50" }],
      cancelledDishes: [
        {
          courseId: "main",
          courseName: "Mains",
          name: "Sea bass",
          quantity: 1,
          choices: ["Grilled"],
          price: "0.00",
        },
      ],
      history: {
        timeZone: "Europe/Madrid",
        total: "15.50",
        tips: "2.00",
        payments: [
          {
            state: "received",
            method: "card",
            applied: "34.50",
            tip: "2.00",
            cardLast4: "0421",
            createdAt: at,
            receivedAt: at,
            refunds: [
              {
                state: "pending",
                appliedAmount: "19.00",
                tipAmount: "0.00",
                createdAt: at,
                completedAt: null,
              },
            ],
          },
        ],
      },
    },
  );
  open();
  await page.getByRole("tab", { name: "Our order" }).click();
  const root = page.getByText("Lunch", { exact: true }).element().getRootNode() as ShadowRoot;
  expect(
    root.querySelector(".order-line")?.parentElement?.previousElementSibling?.textContent?.trim(),
  ).toBe("Mains");
  expect(root.querySelector(".order-line")?.textContent).toMatch(
    /Sea bass.*Grilled.*€0.00.*Cancelled\s*$/s,
  );
  expect(root.querySelector(".order-line wt-button")).toBeNull();
  expect([...root.querySelectorAll(".balance dd")].map((d) => d.textContent)).toEqual([
    "€15.50",
    "€2.00",
    "€36.50",
    "−\u2060€19.00",
  ]);
  expect(root.querySelector("[data-pay-refunding] dt")?.textContent).toBe(
    "Card refund in progress",
  );
  expect(root.querySelector("[data-pay-overpaid]")).toBeNull();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-menu-row"]>("wt-menu-row[data-history]")?.label,
  ).toContain("0421");
  expect(root.querySelector('[data-history] wt-icon[name="clock"]')).not.toBeNull();
});

it("names a refund of only the tip on the guest's phone", async () => {
  const at = new Date().toISOString();
  const bill = prepaidBill();
  const refund = { state: "completed", createdAt: at, completedAt: at };
  const { open } = sharedBill(
    () => Response.json({ pass: "shared", table: { bill: { billId: "second" } } }),
    {
      ...bill,
      paid: "20.00",
      owed: "0.00",
      history: {
        ...bill.history,
        total: "20.00",
        tips: "3.00",
        payments: [
          {
            ...bill.history.payments[0],
            method: "card",
            applied: "20.00",
            tip: "30.00",
            refunds: [{ ...refund, appliedAmount: "0.00", tipAmount: "27.00" }],
          },
        ],
      },
    },
  );
  open();
  await page.getByRole("tab", { name: "Our order" }).click();
  const root = page.getByText("Paid", { exact: true }).element().getRootNode() as ShadowRoot;
  const rows = root.querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>("[data-history]");
  expect([...rows].map((row) => [row.label, row.value])).toEqual([
    ["Card", "€50.00"],
    ["Tip refunded to the card", "−€27.00"],
  ]);
});

it("keeps a cancelled starter ahead of the remaining main on Our order", async () => {
  const portion = { quantity: 1, choices: [], setMenu: null };
  const soup = { ...portion, name: "Soup", price: "0.00" };
  const hake = { ...portion, name: "Hake", price: "9.00", state: "sent", money: "paid" };
  const mains = { courseId: "m", name: "Mains", displayOrder: 5, after: null };
  const { open } = sharedBill(
    () => Response.json({ pass: "shared", table: { bill: { billId: "second" } } }),
    {
      total: "9.00",
      courses: [{ ...mains, dishes: [hake] }],
      cancelledDishes: [{ ...soup, courseId: "s", courseName: "Starters", displayOrder: 3 }],
    },
  );
  open();
  await page.getByRole("tab", { name: "Our order" }).click();
  const root = page.getByText("Starters").element().getRootNode();
  expect(root.textContent).toMatch(/Starters.*Soup.*Cancelled.*Mains.*Hake/s);
});

it("leaves a refused payment form when staff already accepted a new amount", async () => {
  const { key, read, respond, show, order } = await payFirstBasket();
  let decline!: (response: Response) => void;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/payments")
      return new Promise<Response>((resolve) => {
        decline = resolve;
      });
    return respond(url, init);
  });
  await show(false);
  const pay = page.getByRole("button", { name: "Pay €7.00" });
  await pay.click();
  await page.getByRole("textbox").fill("a@example.org");
  await pay.click();
  await expect.poll(() => decline).toBeDefined();
  Object.assign(order, { revision: { total: "8.00", lines: [{ key: "0", price: "8.00" }] } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => JSON.parse(sessionStorage.getItem(key)!).summary.total).toBe("8.00");
  decline(Response.json({ error: { code: "payment.amount_changed" } }, { status: 409 }));
  await expect
    .element(page.getByRole("button", { name: "Pay €8.00" }), { timeout: 1500 })
    .toBeVisible();
  expect(page.getByRole("textbox").query()).toBeNull();
});

it("closes direct Pay on waiting even without a new total", async () => {
  const { read, respond, show, order } = await payFirstBasket();
  read.mockImplementation(async (url, init) => respond(url, init));
  await show(false);
  await page.getByRole("button", { name: "Pay €7.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  order.state = "waiting";
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .element(page.getByRole("article").getByText("Then you pay."), { timeout: 1500 })
    .toBeVisible();
  expect(page.getByRole("textbox").query()).toBeNull();
});

it("drops the sold-out refund promise when new food uses the booking and phone payments", async () => {
  const { read, respond, show, order } = await payFirstBasket();
  Object.assign(order, { owed: "20.00" });
  let total = "0.00";
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/payments")
      return Response.json({ payment: { paymentId: "payment", state: "paid" } });
    const response = await respond(url, init);
    if (url !== "/_order/api/table/first") return response;
    const table = await response.json();
    const overpaid = total === "0.00" ? "20.00" : "6.00";
    return Response.json({
      ...table,
      bill: { ...table.bill, total, paid: "30.00", overpaid, owed: "-" + overpaid },
    });
  });
  await show(false, { total: "30.00", paid: "10.00", owed: "20.00" });
  const pay = page.getByRole("button", { name: "Pay €20.00" });
  await pay.click();
  await page.getByRole("textbox").fill("a@example.org");
  await pay.click();
  await expect.poll(() => sessionStorage.getItem("guest-pay:signed")).toContain('"paid"');
  Object.assign(order, {
    state: "paid",
    billId: "first",
    changes: {
      kept: [],
      unavailable: [{ names: { en: "Roast pepper" }, quantity: 1 }],
      held: "20.00",
    },
  });
  document.dispatchEvent(new Event("visibilitychange"));
  const promise = page.getByText("The restaurant will return €20.00.");
  await expect.element(promise).toBeVisible();
  total = "24.00";
  document.dispatchEvent(new Event("visibilitychange"));
  const host = document.querySelector("customer-menu-page")!;
  await expect.poll(() => host.table?.bill?.total).toBe("24.00");
  await host.updateComplete;
  expect(promise.query()).toBeNull();
});
