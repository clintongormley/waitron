import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TillApi } from "../api/client.js";
import "./till-account-visit-screen.js";
import "./till-schedule-screen.js";
import type { TillAccountVisit } from "./till-account-visit-screen.js";

afterEach(cleanupWidgets);

it("a failed cover request brings the top of its form below My schedule's bar on a phone", async () => {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 560);
  const api = {
    listMyShifts: async () => [
      {
        id: "s1",
        startsAt: "2054-05-04T09:00:00Z",
        startsOffsetMinutes: 0,
        endsAt: "2054-05-04T17:00:00Z",
        endsOffsetMinutes: 0,
        description: "bar",
        rosterVersionId: "rota-week",
        plannedMinutes: 480,
      },
    ],
    listMySwaps: async () => [],
    listMyAbsences: async () => [],
  };
  const { el, host } = await mountWidget<TillAccountVisit>("till-account-visit", {
    api: api as unknown as TillApi,
    person: { personId: "me", displayName: "Me", locale: null },
    clockingAvailable: false,
    ...{ view: "schedule" },
  });
  // The lock screen gives the visit the whole window.
  Object.assign(host.style, { position: "fixed", inset: "0" });
  el.style.height = "100%";
  const screen = el.shadowRoot!.querySelector("till-schedule-screen")!;
  const root = screen.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("[data-shift=s1]")).not.toBeNull());
  await chooseOption(root.querySelector("wt-combobox[name=cover-shift]")!, "s1");
  await screen.updateComplete;

  const body = el
    .shadowRoot!.querySelector("wt-full-screen-panel")!
    .shadowRoot!.querySelector(".body")!;
  const form = root.querySelector(".cover .form")!;
  const top = () => form.getBoundingClientRect().top;
  body.scrollTop += top() + 40;
  expect(top()).toBeLessThan(0);

  root.querySelector<HTMLElement>(".cover-submit")!.click();
  await vi.waitFor(() => expect(root.activeElement?.getAttribute("name")).toBe("cover-colleague"));
  await vi.waitFor(() => {
    const bar = root.querySelector("wt-top-bar")!.getBoundingClientRect();
    expect(bar.top).toBe(0);
    expect(top()).toBeGreaterThanOrEqual(bar.bottom);
  });
});
