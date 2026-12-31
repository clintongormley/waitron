import { navigationGuardFor } from "@waitron/ui";
import { page } from "vitest/browser";
import { receiptModel } from "./testing/department-receipt-editor-fixture.js";
import { afterEach, expect, it } from "vitest";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { deep, mountReceiptApp } from "./testing/department-receipt-app-fixture.js";

afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", "/");
});

const bookingPath = "/venue-operations/department/bar/view/online-booking";
async function openBooking(enabled = true, suffix = "", phone = "") {
  const writes: unknown[] = [];
  let deleted = false;
  const { app } = await mountReceiptApp({
    path: bookingPath + suffix,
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
      if (init.method === "DELETE" && url.endsWith("/bar/profiles/p")) {
        deleted = true;
        return Promise.resolve(new Response(null, { status: 204 }));
      }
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
      if (url === "/management-api/session/me/profile")
        return Promise.resolve(
          Response.json({
            displayName: "Ada",
            firstNames: "Ada",
            lastNames: "Smith",
            passkeys: [],
            hasPassword: true,
            locale: "en-GB",
          }),
        );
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
        return Promise.resolve(
          Response.json({
            mostGuests: 8,
            profiles: deleted
              ? []
              : [
                  {
                    id: "p",
                    departmentId: "bar",
                    name: "Quiet",
                    colour: "orange",
                    arrivals: {
                      kind: "any",
                      everyMinutes: 30,
                      keptMinutes: 120,
                      guestsPerTime: null,
                    },
                    largestParty: null,
                    zones: null,
                    accept: { kind: "never" },
                    painted: null,
                  },
                ],
          }),
        );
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
    .poll(() =>
      suffix === "/profile/p"
        ? tab()
            ?.shadowRoot?.querySelector("booking-profile-screen")
            ?.shadowRoot?.querySelector("wt-input")?.value
        : tab()?.shadowRoot?.querySelector("wt-textarea")?.value,
    )
    .toBe(suffix === "/profile/p" ? "Quiet" : "Welcome to Bar");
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
  const { root, save, writes } = await openBooking(false, "", "911111111");
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => save().disabled).toBe(false);
  save().click();
  await expect.poll(() => writes).toEqual([true]);
});

it("opens Edit from the profile list and returns to Online booking before adding a profile", async () => {
  const { root, app } = await openBooking();
  const tab = location.pathname;
  const editor = () => root.querySelector("booking-profile-screen")?.shadowRoot;
  root.querySelector<HTMLAnchorElement>(".profiles wt-row-actions a")!.click();
  await expect.poll(() => location.pathname).toBe(tab + "/profile/p");
  await expect.poll(() => editor()?.querySelector("wt-input")?.value).toBe("Quiet");
  editor()!.querySelector<HTMLElement>('wt-button[variant="link"]')!.click();
  await expect.poll(() => location.pathname).toBe(tab);
  await expect.poll(() => root.querySelector(".profiles strong")?.textContent).toBe("Quiet");
  root
    .querySelector<HTMLElementTagNameMap["wt-button"]>(".profiles wt-button")!
    .shadowRoot!.querySelector("a")!
    .click();
  await expect.poll(() => editor()?.querySelector("wt-input")?.value).toBe("");
  expect(location.pathname).toBe(tab + "/new");
  editor()!
    .querySelector("wt-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Dinner" } }));
  history.back();
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  question.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "keep" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => question.open).toBe(false);
  expect(editor()!.querySelector("wt-input")!.value).toBe("Dinner");
});

it("retains the edited profile underneath Account settings", async () => {
  const { root, app } = await openBooking(true, "/profile/p");
  const input = () =>
    root.querySelector("booking-profile-screen")?.shadowRoot?.querySelector("wt-input");
  input()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Dinner" } }));
  await expect.poll(() => input()?.value).toBe("Dinner");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=profile]")!.click();
  await expect.poll(() => location.pathname.split("/")[1]).toBe("profile");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=close-profile]")!.click();
  await expect.poll(() => location.pathname).toBe(bookingPath + "/profile/p");
  expect(input()?.value).toBe("Dinner");
});

it("focuses the profile heading and returns to the same menu and history position", async () => {
  const { root } = await openBooking();
  const before = navigationGuardFor(window)!.position;
  root.querySelector<HTMLAnchorElement>(".profiles wt-row-actions a")!.click();
  const editor = () => root.querySelector("booking-profile-screen")?.shadowRoot;
  await expect.poll(() => editor()?.querySelector("wt-input")?.value).toBe("Quiet");
  expect.soft(editor()?.activeElement?.localName).toBe("h2");
  editor()!.querySelector<HTMLElement>('wt-button[variant="link"]')!.click();
  await expect.poll(() => location.pathname).toBe(bookingPath);
  expect.soft(navigationGuardFor(window)!.position).toEqual(before);
  await expect.poll(() => root.activeElement?.localName).toBe("wt-row-actions");
});

it("omits the linked profile from the names against its colour", async () => {
  const { root } = await openBooking(true, "/profile/p");
  const editor = root.querySelector("booking-profile-screen")!.shadowRoot!;
  expect(editor.querySelector("wt-colour-chooser")!.choices.flatMap((c) => c.usedBy)).not.toContain(
    "Quiet",
  );
});

it("returns a deleted profile link to the list with a floating refusal", async () => {
  const { root } = await openBooking(true, "/profile/gone");
  expect(location.pathname).toBe(bookingPath);
  const banner = root.querySelector("wt-banner")!;
  expect(banner.message).toContain("no longer exists");
  const listTop = () => root.querySelector(".profiles ul")!.getBoundingClientRect().top;
  const before = listTop();
  expect.soft(banner.getBoundingClientRect().top).toBe(before);
  banner.shadowRoot!.querySelector("wt-icon-button")!.click();
  await expect.poll(() => root.querySelector("wt-banner")).toBeNull();
  expect(listTop()).toBe(before);
});

it("aligns the profile heading just below the Online booking link", async () => {
  const { root } = await openBooking(true, "/profile/p");
  const editor = root.querySelector("booking-profile-screen")!.shadowRoot!;
  const link = editor.querySelector("wt-button")!.getBoundingClientRect();
  const title = editor.querySelector("h2")!.getBoundingClientRect();
  expect(title.top - link.bottom).toBeLessThanOrEqual(4);
  expect(title.left).toBe(link.left);
});

it("returns to Add profile after deleting the open row", async () => {
  const { root } = await openBooking();
  root.querySelector<HTMLAnchorElement>(".profiles li > a")!.click();
  const editor = () => root.querySelector("booking-profile-screen")?.shadowRoot;
  await expect.poll(() => editor()?.querySelector("wt-input")?.value).toBe("Quiet");
  [...editor()!.querySelectorAll("wt-button")]
    .find((b) => b.textContent?.trim() === "Delete…")!
    .click();
  await expect.poll(() => editor()?.querySelector("wt-delete-dialog")?.open).toBe(true);
  editor()!.querySelector("wt-delete-dialog")!.dispatchEvent(new CustomEvent("wt-delete-confirm"));
  await expect
    .poll(() => root.querySelector(".profiles wt-button")?.matches(":focus-within"))
    .toBe(true);
  expect(root.querySelector(".profiles li")).toBeNull();
  expect(root.querySelector("wt-banner")).toBeNull();
  expect(location.pathname).toBe(bookingPath);
});
