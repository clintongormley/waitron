import { painterOrigin } from "@waitron/venue-service/dashboard/opening-hours-paths";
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
async function mount(readOnly = false, initial: object = doc, stale = false) {
  setLocale("en");
  document.body.append(host);
  const writes: unknown[] = [];
  const tab = document.createElement("online-booking-tab");
  const footer = document.createElement("div");
  tab.addEventListener("footer-change", () => render(tab.renderFooter(), footer));
  Object.assign(tab, {
    staleMessage: "These settings changed elsewhere.",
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
              painted: { seasons: [], specialDays: ["Christmas"], dates: [] },
            },
          ],
        };
      if (url !== "/management-api/bookings/departments/d/settings") throw new Error(url);
      if (method === "PUT") {
        writes.push(body);
        if (stale && writes.length === 1)
          throw Object.assign(new Error(), { code: "settings.out_of_date" });
        return { revision: 4, doc: { ...doc, message: { ...doc.message, en: "Hello" } } };
      }
      return writes.length
        ? { revision: 4, doc: { ...initial, lateMinutes: 25 } }
        : { revision: 3, doc: initial };
    },
  });
  host.append(tab, footer);
  await expect.poll(() => tab.shadowRoot?.querySelectorAll("wt-disclosure").length).toBe(3);
  const root = tab.shadowRoot!;
  const field = root.querySelector("wt-textarea")!;
  return {
    root,
    tab,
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
it.each(["45", "120"])(
  "retries at the current revision, keeping %s minutes and the other change",
  async (minutes) => {
    const { tab, root, save, writes, field } = await mount(
      false,
      { ...doc, lastChangeMinutes: 90 },
      true,
    );
    const input = root
      .querySelector('[name="lastChangeMinutes"]')!
      .shadowRoot!.querySelector("input")!;
    for (const value of ["", "Welcome", "Updated"]) {
      field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
      await tab.updateComplete;
      expect.soft(save().disabled).toBe(value === "Welcome");
    }
    for (const value of ["", minutes[0]!, minutes]) {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await tab.updateComplete;
    }
    save().click();
    await expect.poll(() => save().closest("wt-form-actions")?.error).toBeTruthy();
    expect.soft(save().closest("wt-form-actions")?.error).toBe("These settings changed elsewhere.");
    expect(input.value).toBe(minutes);
    expect(writes[0]).toMatchObject({
      expectedRevision: 3,
      doc: { lastChangeMinutes: Number(minutes) },
    });
    save().click();
    await expect
      .poll(() => writes[1])
      .toMatchObject({
        expectedRevision: 4,
        doc: {
          lastChangeMinutes: Number(minutes),
          lateMinutes: 25,
          message: { en: "Updated", es: "Original" },
        },
      });
  },
);
it("keeps a disabled department’s link hidden, restores saved weeks and forgets a cleared first message", async () => {
  const { tab, root, save, field } = await mount(false, {
    ...doc,
    enabled: false,
    address: undefined,
    message: {},
    opens: { kind: "weekly", weeks: 6, weekday: 3, at: "18:00" },
  });
  expect.soft(root.querySelector("booking-page-share")).toBeNull();
  const input = field.shadowRoot!.querySelector("textarea")!;
  for (const value of ["x", ""]) {
    input.value = value;
    input.dispatchEvent(new Event("input"));
    await tab.updateComplete;
  }
  expect.soft(save().disabled).toBe(true);
  for (const value of ["monthly", "weekly"]) {
    root
      .querySelector("[name=kind]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await tab.updateComplete;
  }
  expect(root.querySelector("wt-disclosure")!.summary).toContain("6 weeks, on Wed at 18:00");
  expect(save().disabled).toBe(true);
});
it("waits for the person to leave a number before explaining its range", async () => {
  const { root, tab } = await mount();
  const field =
    root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>('[name="lateMinutes"]')!;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "1" } }));
  await tab.updateComplete;
  expect(field.error).toBe("");
  field.dispatchEvent(new FocusEvent("focusout"));
  await tab.updateComplete;
  expect(field.error).toContain("5 to 120");
});

it("links to this department’s current week and each unpainted season", async () => {
  const { root } = await mount();
  const link = [...root.querySelectorAll(".profiles wt-button")].find(
    (el) => el.textContent?.trim() === "Paint booking hours",
  );
  expect.soft(link?.getAttribute("icon")).toBe("calendar");
  const week = new URL(link!.getAttribute("href")!, location.href);
  expect.soft(week.pathname).toBe("/opening-hours/view/online/department/d");
  const warning = root.querySelector("wt-banner");
  expect.soft(warning?.actionVariant).toBe("secondary");
  expect.soft(warning?.actionLabel).toBe("Paint Winter");
  const season = new URL(warning!.actionHref!, location.href);
  expect(season.pathname).toBe("/opening-hours/view/online/season/s/department/d");
  for (const url of [week, season])
    expect
      .soft(painterOrigin(url)?.pathname)
      .toBe("/venue-operations/department/d/view/online-booking");
});
