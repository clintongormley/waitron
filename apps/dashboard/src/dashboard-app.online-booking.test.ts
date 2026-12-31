import { page } from "vitest/browser";
import { receiptModel } from "./testing/department-receipt-editor-fixture.js";
import { afterEach, expect, it } from "vitest";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { deep, mountReceiptApp } from "./testing/department-receipt-app-fixture.js";

afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", "/");
});

async function openBooking(enabled = true, phone = "") {
  const writes: unknown[] = [];
  const { app } = await mountReceiptApp({
    path: "/venue-operations/department/bar/view/online-booking",
    zones: [
      {
        id: "z",
        name: "Room",
        departmentId: "bar",
        departmentName: "Bar",
        serviceMode: "table_tab",
      },
    ],
    respond: (url, init) => {
      if (phone && init.method === "GET" && url.endsWith("/bar/receipt"))
        return Promise.resolve(
          Response.json({ ...receiptModel, receipt: { ...receiptModel.receipt, phone } }),
        );
      if (init.method === "PUT" && url.endsWith("/bar/receipt"))
        writes.push(JSON.parse(String(init.body)));
      if (init.method === "PUT" && url.endsWith("/bar/settings")) {
        const { doc } = JSON.parse(String(init.body));
        writes.push(doc.enabled);
        return Promise.resolve(Response.json({ revision: 2, doc }));
      }
      if (url === "/management-api/cloud/customer-menu?purpose=collection")
        return Promise.resolve(Response.json({ status: "ready", origin: "https://venue.example" }));
      if (url === "/management-api/session/me")
        return Promise.resolve(
          Response.json({
            personId: "p1",
            role: "manager",
            email: null,
            locale: "en-GB",
            venueLocale: "en-GB",
            sessionDefault: "en-GB",
            venueName: "Casa SL",
            permissions: ["venue.configure", "venue.view"],
            modules: ["venue-service", "bookings"],
            guestBooking: true,
          }),
        );
      if (url === "/management-api/bookings/departments/bar/profiles")
        return Promise.resolve(Response.json({ profiles: [] }));
      if (url === "/management-api/bookings/departments/bar/settings")
        return Promise.resolve(
          Response.json({
            revision: 1,
            doc: {
              enabled,
              address: "bar",
              opens: { kind: "daily", days: 60 },
              lastBookingMinutes: 60,
              lastChangeMinutes: 120,
              lateMinutes: 15,
              message: { es: "Welcome to Bar", en: "Other message" },
            },
          }),
        );
    },
  });
  const tab = () => deep(app.shadowRoot!, "online-booking-tab");
  await expect
    .poll(() => tab()?.shadowRoot?.querySelector("wt-textarea")?.value)
    .toBe("Welcome to Bar");
  const root = tab()!.shadowRoot!;
  const save = () =>
    deep(app.shadowRoot!, '[data-test="save"]') as HTMLElementTagNameMap["wt-button"];
  return { app, root, save, writes };
}
it("opens the department’s online booking message and link in the venue’s default language", async () => {
  const { root } = await openBooking();
  expect(root.querySelector("wt-textarea")!.disabled).toBe(false);
  await expect
    .poll(() => root?.querySelector("booking-page-share")?.shadowRoot?.querySelector("a")?.href)
    .toBe("https://venue.example/reservar/bar");
});

it("keeps existing bookings and asks before saving the switch off", async () => {
  const { root, save, writes } = await openBooking();
  expect(root.querySelector("wt-switch")).not.toBeNull();
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => save()?.disabled).toBe(false);
  save().click();
  const question = () => root.querySelector("wt-modal");
  await expect.poll(() => question()?.open).toBe(true);
  expect(question()!.description).toContain("Existing bookings are kept");
  expect(writes).toEqual([]);
  question()!.querySelector<HTMLElement>('wt-button[variant="danger"]')!.click();
  await expect.poll(() => writes).toEqual([false]);
});

it("checks the receipt phone before enabling online booking", async () => {
  const { root, save, writes } = await openBooking(false);
  expect(root.querySelector("wt-switch")).not.toBeNull();
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => save()?.disabled).toBe(false);
  save().click();
  await expect.poll(() => root.querySelector('wt-input[type="tel"]')).toBeTruthy();
  expect(writes).toEqual([]);
  const input = root.querySelector('wt-input[type="tel"]')!.shadowRoot!.querySelector("input")!;
  input.value = "1";
  input.dispatchEvent(new Event("input"));
  await (root.host as HTMLElementTagNameMap["online-booking-tab"]).updateComplete;
  const phone = root.querySelector("wt-input")!;
  expect(phone.error).toBe("");
  input.dispatchEvent(new Event("input"));
  const button = root.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-modal[open] wt-button:not([slot])",
  )!;
  await expect.poll(() => button.disabled).toBe(false);
  button.click();
  await expect.poll(() => phone.error).toContain("valid phone");
  expect(writes).toEqual([]);
  input.value = "911111111";
  input.dispatchEvent(new Event("input"));
  await expect.poll(() => button.disabled).toBe(false);
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  const { receipt, policy } = receiptModel;
  await expect
    .poll(() => writes)
    .toEqual([{ receipt: { ...receipt, phone: "911111111" }, policy }, true]);
});

it("keeps the three time limits on separate lines on a phone", async () => {
  await page.viewport(390, 900);
  const { root } = await openBooking();
  const card = root.querySelectorAll("wt-disclosure")[1]!;
  card.open = true;
  await card.whenSettled();
  const fields = [...card.querySelectorAll("wt-number-stepper")];
  const boxes = () => fields.map((f) => f.getBoundingClientRect());
  expect(boxes()[1]!.top).toBeGreaterThan(boxes()[0]!.bottom);
  expect(boxes()[2]!.top).toBeGreaterThan(boxes()[1]!.bottom);
  await page.viewport(1280, 900);
  const dates = root.querySelector("wt-disclosure")!;
  dates.open = true;
  await dates.whenSettled();
  expect(dates.querySelector("wt-number-stepper")!.getBoundingClientRect().width).toBeCloseTo(
    boxes()[0]!.width,
    0,
  );
  await expect.poll(() => new Set(boxes().map((f) => f.top)).size).toBe(2);
});
it("asks before leaving a department with unsaved booking changes", async () => {
  const { app, root, save } = await openBooking();
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => save().disabled).toBe(false);
  const department = deep(app.shadowRoot!, "department-page")!;
  const prompt = () => app.shadowRoot!.querySelector("wt-unsaved-changes")?.open;
  expect(prompt()).not.toBe(true);
  department.shadowRoot!.querySelector<HTMLElement>('a[href="/venue-operations"]')!.click();
  await expect.poll(prompt).toBe(true);
  await expect
    .poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")?.heading)
    .toBe("Discard unsaved changes?");
});
it("enables directly with an existing receipt phone", async () => {
  const { root, save, writes } = await openBooking(false, "911111111");
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => save().disabled).toBe(false);
  save().click();
  await expect.poll(() => writes).toEqual([true]);
});
