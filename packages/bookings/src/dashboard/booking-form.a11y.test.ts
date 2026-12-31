import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, host, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { BookingForm } from "./booking-form.js";

let locale: string;
beforeEach(() => {
  locale = currentLocale();
});
afterEach(() => {
  cleanup();
  setLocale(locale);
});
describe.each(["light", "dark"] as const)("booking Save accessibility (%s)", (theme) => {
  it.each([false, true])(
    "keeps unchanged and changed actions accessible (edit=%s)",
    async (edit) => {
      setLocale("en");
      const el = (await mountThemed(
        "<dashboard-booking-form></dashboard-booking-form>",
        theme,
      )) as BookingForm;
      el.open = true;
      el.defaultDate = "2026-10-09";
      if (edit)
        el.booking = {
          id: "booking",
          bookingDate: "2026-10-09",
          bookingTime: "20:30:00",
          partySize: 4,
          contactName: "Morgan",
          contactPhone: "600100200",
          notes: "Window",
          tables: [],
          tabId: null,
          status: "booked",
          payments: [],
        };
      await el.updateComplete;
      await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
      await expectNoA11yViolations(host);
      el.shadowRoot!.querySelector("[data-test=contact-name]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "Edited name" } }),
      );
      await el.updateComplete;
      await expectNoA11yViolations(host);
    },
  );
  it.each(["taken", "none"] as const)("keeps the amber box accessible (%s)", async (kind) => {
    setLocale("en");
    const el = (await mountThemed(
      "<dashboard-booking-form></dashboard-booking-form>",
      theme,
    )) as BookingForm;
    el.preview = async () => ({
      tables: [],
      until: "22:30",
      closedTables: [],
      lostUntil: null,
      alsoBooked: [{ guestName: "Nora Castro", time: "22:30", partySize: 3 }],
      evening: kind === "taken" ? "2026-10-08" : null,
      past: kind === "none",
      problem:
        kind === "none"
          ? { kind, party: 4, time: "20:30", zones: null }
          : {
              kind,
              tableName: "Table 4",
              from: "20:30",
              until: "22:30",
              guestName: "Hugo Martin",
              free: [{ id: "t-7", name: "Table 7" }],
            },
    });
    el.tables = [
      { id: "t-4", label: "Table 4", zoneId: "z", seats: 4, planTableId: null, createdAt: "" },
    ];
    el.booking = {
      id: "booking",
      bookingDate: "2027-01-09",
      bookingTime: "20:30:00",
      partySize: 4,
      contactName: "Morgan",
      contactPhone: null,
      notes: null,
      tables: kind === "taken" ? [{ id: "t-4", name: "Table 4" }] : [],
      chosenBy: kind === "taken" ? "person" : "waitron",
      tabId: null,
      status: "booked",
      payments: [],
    };
    el.open = true;
    const banner = () => el.shadowRoot!.querySelector("wt-banner");
    await expect.poll(() => banner()?.shadowRoot!.querySelector("slot[name=message]")).toBeTruthy();
    expect(banner()!.getAttribute("role")).toBe("status");
    await expectNoA11yViolations(host);
    const table = el.shadowRoot!.querySelector("wt-combobox")!;
    table.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
    await table.updateComplete;
    await expectNoA11yViolations(host);
  });
  it("keeps local field errors and a Table refusal accessible together", async () => {
    setLocale("en");
    const el = (await mountThemed(
      "<dashboard-booking-form></dashboard-booking-form>",
      theme,
    )) as BookingForm;
    el.open = true;
    el.defaultDate = "2026-10-14";
    el.tableRefusal = "table.not_found";
    await el.updateComplete;
    el.shadowRoot!.querySelector("[data-test=contact-phone]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "600100200" } }),
    );
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!.click();
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
    const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[data-test=contact-name]",
    )!;
    await name.updateComplete;
    expect(name.error).toBe(EMPTY_REQUIRED);
    const input = name.shadowRoot!.querySelector("input")!;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.required).toBe(true);
    expect(input.hasAttribute("aria-describedby")).toBe(false);
    expect(el.shadowRoot!.querySelector("wt-combobox")!.error).not.toBe("");
    const row = el.shadowRoot!.querySelector("wt-form-actions")!;
    await row.updateComplete;
    expect(await formMessageOf(row)).toBeNull();
    await expectNoA11yViolations(host);
  });
});
