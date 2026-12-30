// Still to do's Email row when the default department has no contact email, or nothing prints.
import { afterEach, expect, it, vi } from "vitest";
import type { DashboardApp } from "./dashboard-app.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { es } from "./i18n/strings.js";
import { setLocale } from "./i18n/t.js";
import { mountReceiptApp, receiptTabEditor } from "./testing/department-receipt-app-fixture.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
  vi.restoreAllMocks();
});

const department = { id: "bar", name: "Bar & Grill" };
const receipts = "/venue-operations/department/bar/view/receipt";

async function openOverview(rows: unknown[], locale = "en-GB") {
  const current = { rows };
  const sent: unknown[] = [];
  const reads = vi.fn();
  const mounted = await mountReceiptApp({
    path: "/overview",
    respond: (path, init) => {
      const json = (body: unknown) =>
        Promise.resolve(
          new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
        );
      if (path === "/management-api/session/me")
        return json({
          personId: "p1",
          role: "admin",
          email: null,
          locale,
          venueLocale: "en-GB",
          sessionDefault: "en-GB",
          venueName: "Casa SL",
          permissions: ["person.manage", "system.manage", "venue.configure", "venue.view"],
          modules: ["venue-service"],
          onboardingIntent: "live",
        });
      if (path !== "/management-api/still-to-do") return undefined;
      if (init.method === "PUT") {
        sent.push(JSON.parse(init.body as string));
        return json({ ok: true });
      }
      reads();
      return json(current.rows);
    },
  });
  await expect.poll(() => tasks(mounted.app)?.querySelector("wt-card")).toBeTruthy();
  return { app: mounted.app, current, sent, reads };
}
const tasks = (app: DashboardApp) =>
  app.shadowRoot!.querySelector("dashboard-still-to-do")?.shadowRoot;

it.each([
  [
    "en-GB",
    "email_unprinted",
    "Email",
    "The box cannot send receipts by email and no till has a receipt printer.",
    "Set up email",
  ],
  [
    "es-ES",
    "email_unprinted",
    es["nav.email"],
    es["todo.email_unprinted"].replace("{department}", department.name),
    es["todo.email_action"],
  ],
  [
    "en-GB",
    "contact",
    "Email",
    "Receipts from Bar & Grill cannot be sent by email because it has no contact email.",
    "Add a contact email",
  ],
  [
    "es-ES",
    "contact",
    es["nav.email"],
    es["todo.contact"].replace("{department}", department.name),
    es["todo.contact_action"],
  ],
  [
    "en-GB",
    "contact_unprinted",
    "Email",
    "Receipts from Bar & Grill cannot be sent by email because it has no contact email, and no till has a receipt printer.",
    "Add a contact email",
  ],
  [
    "es-ES",
    "contact_unprinted",
    es["nav.email"],
    es["todo.contact_unprinted"].replace("{department}", department.name),
    es["todo.contact_action"],
  ],
])("in %s words %s, with Dismiss only while a till prints", async (locale, row, ...words) => {
  const { app } = await openOverview(
    [row.startsWith("contact") ? { row, department } : row],
    locale,
  );
  const root = tasks(app)!;
  const action = root.querySelector("wt-button[variant=secondary]")!;
  await expect
    .poll(() =>
      [root.querySelector("strong"), root.querySelector("p"), action].map((part) =>
        part?.textContent?.trim(),
      ),
    )
    .toEqual(words);
  expect(root.querySelectorAll("[data-test=dismiss]")).toHaveLength(row === "contact" ? 1 : 0);
});

it("opens Email while the mail server is missing and nothing prints", async () => {
  const { app } = await openOverview(["email_unprinted"]);
  tasks(app)!.querySelector<HTMLElement>("wt-button[variant=secondary]")!.click();
  await expect.poll(() => location.pathname).toBe("/email");
});

it("links to the department's Receipts tab and reads the list again on the way back", async () => {
  const { app, current, reads } = await openOverview([{ row: "contact", department }]);
  const link = tasks(app)!
    .querySelector("[data-test=contact]")!
    .shadowRoot!.querySelector<HTMLAnchorElement>("a")!;
  expect(link.getAttribute("href")).toBe(receipts);
  link.click();
  await expect.poll(() => location.pathname).toBe(receipts);
  await expect.poll(() => receiptTabEditor(app)).toBeTruthy();
  current.rows = [];
  history.back();
  await expect.poll(() => location.pathname).toBe("/overview");
  await expect.poll(() => reads.mock.calls.length).toBe(2);
  await expect.poll(() => tasks(app)?.querySelector("wt-card")).toBeNull();
});

it("dismisses the contact row as Email and brings it back with Undo", async () => {
  const { app, sent } = await openOverview([{ row: "contact", department }]);
  const root = tasks(app)!;
  root.querySelector<HTMLElement>("[data-test=dismiss]")!.click();
  await expect
    .poll(() => root.querySelector("wt-toast")?.message)
    .toBe("Reminder dismissed: Email");
  expect(root.querySelector("wt-card")).toBeNull();
  root.querySelector<HTMLElement>("button[slot=action]")!.click();
  await expect.poll(() => root.activeElement?.getAttribute("data-test")).toBe("contact");
  expect(root.querySelector("p")!.textContent).toContain("Bar & Grill");
  expect(sent).toEqual([
    { row: "email", dismissed: true },
    { row: "email", dismissed: false },
  ]);
});

it.each([
  ["contact", { row: "contact", department }],
  ["email_unprinted", "email_unprinted"],
])("focuses the Email row's button when Undo brings it back as %s", async (kind, returned) => {
  const { app, current } = await openOverview(["email"]);
  const root = tasks(app)!;
  root.querySelector<HTMLElement>("[data-test=dismiss]")!.click();
  await expect.poll(() => root.querySelector("button[slot=action]")).toBeTruthy();
  current.rows = [returned];
  root.querySelector<HTMLElement>("button[slot=action]")!.click();
  await expect.poll(() => root.querySelector(`[data-task=${kind}]`)).toBeTruthy();
  await expect.poll(() => root.activeElement?.getAttribute("data-test")).toBe(kind);
});
