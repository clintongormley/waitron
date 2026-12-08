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
          tableId: null,
          tableLabel: null,
          tableName: null,
          tabId: null,
          status: "booked",
          createdBy: "manager",
          createdAt: "2026-10-08T10:00:00Z",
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
    expect(name.error).toBe("Enter a name");
    const input = name.shadowRoot!.querySelector("input")!;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const description = name.shadowRoot!.getElementById(input.getAttribute("aria-describedby")!);
    expect(description?.textContent?.trim()).toBe("Enter a name");
    expect(el.shadowRoot!.querySelector("wt-combobox")!.error).not.toBe("");
    const row = el.shadowRoot!.querySelector("wt-form-actions")!;
    await row.updateComplete;
    expect(await formMessageOf(row)).toBeNull();
    await expectNoA11yViolations(host);
  });
});
