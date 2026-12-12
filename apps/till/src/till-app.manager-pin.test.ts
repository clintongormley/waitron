import { leaveCoordinatorFor } from "@waitron/ui";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  emit,
  lock,
  mountApp,
  openMore,
  resetDraftServer,
  shell,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import "./till-app.js";

const locale = currentLocale();
const url = location.href;
beforeEach(resetDraftServer);
afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", url);
  setLocale(locale);
});

async function openRoster() {
  const logout = vi.fn(async () => {});
  const putManagerPin = vi.fn(async () => {});
  const { el } = await mountApp({
    getTill: async () => ({ ...till, locale: "en-GB" }),
    logout,
    putManagerPin,
    listManagerPinStaff: async () => [
      { personId: "staff-1", displayName: "Lucy Lane", firstNames: "Lucy", hasPin: false },
    ],
  });
  await toCounter(el, false, ["person.manage", "person.admin"]);
  emit(shell(el)!, "screen-select", { screen: "floor" });
  await expect.poll(() => shell(el)?.activeScreen).toBe("floor");
  await openMore(el);
  await page.getByRole("button", { name: t("manager_pin.open") }).click();
  const colleague = page.getByRole("button", { name: /Lucy Lane/ });
  await expect.element(colleague).toBeVisible();
  return { el, logout, putManagerPin, colleague };
}

it("keeps a draft until the manager discards it and signs out when the handover is cancelled", async () => {
  const { el, logout, putManagerPin, colleague } = await openRoster();
  const owner = shell(el)!;
  let draft = "Original";
  const scope = leaveCoordinatorFor(owner)!.register({
    id: owner,
    current: () => draft,
    snapshot: (value) => value,
    equal: (a, b) => a === b,
    restore: (value) => {
      draft = value;
    },
  });
  draft = "Edited";
  scope.changed();
  await colleague.click();
  const decision = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => decision.open).toBe(true);
  await expect.element(page.getByText(/Lucy,.*PIN/)).not.toBeInTheDocument();
  await userEvent.click(decision.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
  expect(draft).toBe("Edited");
  await openMore(el);
  await page.getByRole("button", { name: t("manager_pin.open") }).click();
  await colleague.click();
  await expect.poll(() => decision.open).toBe(true);
  await userEvent.click(decision.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!);
  await page.getByRole("button", { name: t("manager_pin.cancel"), exact: true }).click();
  await expect.poll(() => lock(el)).not.toBeNull();
  expect(logout).toHaveBeenCalledOnce();
  expect(putManagerPin).not.toHaveBeenCalled();
  expect(draft).toBe("Original");
});

it("confirms a first PIN on the sign-in screen and ends the manager's session", async () => {
  const { el, logout, putManagerPin, colleague } = await openRoster();
  await colleague.click();
  await userEvent.keyboard("2468");
  await page.getByRole("button", { name: t("visit.next"), exact: true }).click();
  await userEvent.keyboard("2468");
  await page.getByRole("button", { name: t("visit.save"), exact: true }).click();
  await expect.poll(() => lock(el)).not.toBeNull();
  await expect
    .poll(() => lock(el)?.shadowRoot?.querySelector(".pin-changed")?.textContent?.trim())
    .toBe("PIN saved");
  expect(logout).toHaveBeenCalledOnce();
  expect(putManagerPin).toHaveBeenCalledExactlyOnceWith("staff-1", "2468");
});
