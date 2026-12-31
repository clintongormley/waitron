import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import "./online-booking-tab.js";

const host = document.createElement("div");
afterEach(() => host.replaceChildren());
const doc = {
  enabled: true,
  address: "terrace",
  opens: { kind: "daily", days: 60 },
  lastBookingMinutes: 60,
  lastChangeMinutes: 120,
  lateMinutes: 15,
  message: { en: "Welcome", es: "Original" },
};
async function mount(readOnly = false) {
  setLocale("en");
  document.body.append(host);
  const writes: unknown[] = [];
  const tab = document.createElement("online-booking-tab");
  const footer = document.createElement("div");
  tab.addEventListener("footer-change", () => render(tab.renderFooter(), footer));
  Object.assign(tab, {
    departmentId: "d",
    language: "en",
    readOnly,
    publicUrl: "https://venue.example/book",
    request: async (url: string, method: string, body: unknown) => {
      if (url === "/management-api/venue-service/opening-hours")
        return {
          businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
          seasons: [{ id: "s", name: "Winter", startsOn: "01-01" }],
        };
      if (url === "/management-api/bookings/departments/d/profiles")
        return {
          profiles: [
            {
              id: "p",
              name: "Quiet",
              colour: "orange",
              arrivals: { kind: "interval", everyMinutes: 15 },
              painted: { seasons: ["Summer"] },
            },
          ],
        };
      if (url !== "/management-api/bookings/departments/d/settings") throw new Error(url);
      if (method === "PUT") {
        writes.push(body);
        return { revision: 4, doc: { ...doc, message: { ...doc.message, en: "Hello" } } };
      }
      return { revision: 3, doc };
    },
  });
  host.append(tab, footer);
  await expect.poll(() => tab.shadowRoot?.querySelectorAll("wt-disclosure").length).toBe(3);
  const root = tab.shadowRoot!;
  const field = root.querySelector("wt-textarea")!;
  return {
    root,
    field,
    writes,
    footer,
    save: () => footer.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!,
  };
}
it("saves only edited booking settings with their revision and preserves the other languages", async () => {
  const { root, field, writes, save } = await mount();
  expect(root.textContent).toContain("Quiet");
  expect(root.querySelector("booking-page-share")?.getAttribute("url")).toBe(
    "https://venue.example/book/terrace",
  );
  expect(save().disabled).toBe(true);
  const input = field.shadowRoot!.querySelector("textarea")!;
  input.value = "Hello";
  input.dispatchEvent(new Event("input"));
  await expect.poll(() => save().disabled).toBe(false);
  save().click();
  const { address, ...settings } = doc;
  await expect
    .poll(() => writes)
    .toEqual([
      { expectedRevision: 3, doc: { ...settings, message: { ...doc.message, en: "Hello" } } },
    ]);
  await expect.poll(() => save().disabled).toBe(true);
  expect(root.querySelector("booking-page-share")?.getAttribute("url")).toContain(address);
});
it("shows the profile and all cards without an editable field or Save for a reader", async () => {
  const { root, field, footer } = await mount(true);
  expect(root.textContent).toContain("Quiet");
  expect(root.querySelector(".profiles ~ wt-banner")).not.toBeNull();
  expect(
    root.querySelector(".profiles a, .profiles wt-button, wt-row-actions, wt-banner[action-label]"),
  ).toBeNull();
  expect(field.disabled).toBe(true);
  expect([...root.querySelectorAll("wt-number-stepper")].every((s) => s.disabled)).toBe(true);
  expect(footer.querySelector("wt-button")).toBeNull();
});

it("blocks an empty opening period and clears the unsaved change when the original days return", async () => {
  const { root, save } = await mount();
  const days = root.querySelector('wt-number-stepper[name="days"]')!;
  const enter = (value: string) =>
    days.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  enter("30");
  await expect.poll(() => save().disabled).toBe(false);
  enter("");
  await expect.poll(() => save().disabled).toBe(true);
  enter("20");
  await expect.poll(() => save().disabled).toBe(false);
  enter("60");
  await expect.poll(() => save().disabled).toBe(true);
});
it("shows placeholders then names the failed read", async () => {
  setLocale("en");
  const tab = document.createElement("online-booking-tab");
  let fail!: () => void;
  const read = new Promise<never>((_, reject) => {
    fail = () => reject(new Error());
  });
  tab.request = () => read;
  document.body.append(host);
  host.append(tab);
  await expect.poll(() => tab.shadowRoot?.querySelector("wt-placeholder")).toBeTruthy();
  fail();
  await expect
    .poll(() => tab.shadowRoot?.textContent)
    .toContain("Online booking could not be loaded.");
});
