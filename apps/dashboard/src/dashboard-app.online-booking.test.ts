import { page } from "vitest/browser";
import { receiptModel } from "./testing/department-receipt-editor-fixture.js";
import { afterEach, expect, it } from "vitest";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { deep, mountReceiptApp } from "./testing/department-receipt-app-fixture.js";

afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", "/");
});

async function openBooking(enabled = true) {
  const writes: boolean[] = [];
  let phone = "";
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
      if (url.endsWith("/bar/receipt"))
        return Promise.resolve(
          Response.json({ ...receiptModel, receipt: { ...receiptModel.receipt, phone } }),
        );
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
  return {
    root,
    save,
    writes,
    setPhone: () => {
      phone = "911111111";
    },
  };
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
  expect(question()!.description).toContain("Existing bookings stay");
  expect(writes).toEqual([]);
  question()!.querySelector<HTMLElement>('wt-button[variant="danger"]')!.click();
  await expect.poll(() => writes).toEqual([false]);
});

it("checks the receipt phone before enabling online booking", async () => {
  const { root, save, writes, setPhone } = await openBooking(false);
  expect(root.querySelector("wt-switch")).not.toBeNull();
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => save()?.disabled).toBe(false);
  save().click();
  await expect.poll(() => save().closest("wt-form-actions")?.error).toContain("phone number");
  expect(writes).toEqual([]);
  setPhone();
  save().click();
  await expect.poll(() => writes).toEqual([true]);
});

it("keeps the three time limits on separate lines on a phone", async () => {
  await page.viewport(390, 900);
  const { root } = await openBooking();
  const card = root.querySelectorAll("wt-disclosure")[1]!;
  card.open = true;
  await card.whenSettled();
  const fields = [...card.querySelectorAll("wt-number-stepper")].map((field) =>
    field.getBoundingClientRect(),
  );
  expect(fields[1]!.top).toBeGreaterThan(fields[0]!.bottom);
  expect(fields[2]!.top).toBeGreaterThan(fields[1]!.bottom);
});
