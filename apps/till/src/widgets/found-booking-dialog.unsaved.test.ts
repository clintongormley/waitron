import { LeaveController } from "@waitron/ui";
import { LitElement, html } from "lit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { foundBooking, json } from "../../test/find-bill-fixtures.js";
import { TillApi } from "../api/client.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./found-booking-dialog.js";

class BookingLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  closes = 0;
  readonly fetcher = vi.fn<typeof fetch>(async (url, init) =>
    init?.method === "PATCH"
      ? json({ error: { code: "booking.invalid_transition" } }, 409)
      : json(
          String(url).includes("/api/tables/state")
            ? []
            : { booking: foundBooking(), authorizers: [] },
        ),
  );
  readonly api = new TillApi("", this.fetcher);
  override render() {
    return html`<till-found-booking-dialog
        bookingId="booking-1"
        .api=${this.api}
        @found-booking-close=${() => this.closes++}
      ></till-found-booking-dialog
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("booking-leave-test-app", BookingLeaveApp);

usePressClock();
const locale = currentLocale();
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

/** Change booking, with its guests changed from 4 to 6. */
async function changed() {
  const { el: app } = await mountWidget<BookingLeaveApp>("booking-leave-test-app", {});
  const root = app.shadowRoot!.querySelector("till-found-booking-dialog")!.shadowRoot!;
  const press = async (name: string) => {
    const button = await vi.waitFor(() => {
      const found = root.querySelector(`[data-booking-${name}]`);
      expect(found).not.toBeNull();
      return found!;
    });
    pastEarlyPress();
    button.shadowRoot!.querySelector("button")!.click();
  };
  const guests = () => root.querySelector("wt-count-row");
  await press("change");
  await vi.waitFor(() => expect(guests()).not.toBeNull());
  guests()!.dispatchEvent(new CustomEvent("wt-count-change", { detail: { value: 6 } }));
  await app.shadowRoot!.querySelector("till-found-booking-dialog")!.updateComplete;
  return { app, press, guests };
}

it("drops the changes to a booking the box says is closed, and then closes without asking", async () => {
  const { app, press, guests } = await changed();
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await press("save");
  await expect.poll(guests).toBeNull();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.closes).toBe(1);
});

it.each(["Back", "Escape"])(
  "asks before %s drops a booking's unsaved changes, and staying keeps them",
  async (way) => {
    const { app, press, guests } = await changed();
    const leave = () => (way === "Back" ? press("back") : userEvent.keyboard("{Escape}"));
    const answer = async (choice: "keep" | "discard") => {
      const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await expect.poll(() => question.open).toBe(true);
      question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
      await expect.poll(() => question.open).toBe(false);
    };
    await leave();
    await answer("keep");
    expect(guests()!.value).toBe(6);
    expect(app.closes).toBe(0);
    await leave();
    await answer("discard");
    if (way === "Back") await expect.poll(guests).toBeNull();
    else await expect.poll(() => app.closes).toBe(1);
    expect(app.fetcher.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
  },
);
