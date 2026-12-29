import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { venueDetailsFixture } from "../testing/venue-details-fixture.js";
import { setLocale } from "../i18n/t.js";
import "./venue-details-panel.js";
import { lostRight } from "./table-codes-page.test-helpers.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

async function business(
  available = true,
  permissionContinuation?: ReturnType<typeof lostRight>["continuation"],
) {
  setLocale("en-GB");
  const model = venueDetailsFixture();
  model.bankAccount = { iban: "ES9121000418450200051332", bankName: null };
  const changeTaxId = vi.fn(async ({ taxId }: { taxId: string }, current: () => boolean) => {
    expect(current()).toBe(true);
    model.issuer.taxId = taxId;
    return { model: structuredClone(model) };
  });
  const api = {
    liveData: new LiveData(),
    getVenueDetails: async () => structuredClone(model),
    taxIdChangeState: async () => ({ available }),
    changeTaxId,
  };
  const props = { section: "business", permissionContinuation, api };
  const { el } = await mountWidget<HTMLElement & typeof props>(
    "dashboard-venue-details-panel",
    props,
  );
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-test=issuer]")).toBeTruthy();
  const button = () => root.querySelector<HTMLElement>("[data-test=change-tax-id]");
  async function open() {
    await expect.poll(button).toBeTruthy();
    button()!.click();
    const host = root.querySelector("dashboard-tax-id-dialog")!;
    await expect.poll(() => host.shadowRoot?.querySelector("wt-input")).toBeTruthy();
    expect(getComputedStyle(host).position).toBe("absolute");
    const dialog = host.shadowRoot!;
    const input = dialog.querySelector("wt-input")!;
    const save =
      dialog.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save-tax-id]")!;
    async function submit(value = "B87654323") {
      input.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
      await host.updateComplete;
      save.click();
      await host.updateComplete;
    }
    return { dialog, input, save, submit };
  }
  return { root, button, open, changeTaxId, model };
}

it("leaves the tax ID read-only outside Preparation", async () => {
  expect((await business(false)).button()).toBeNull();
});

it("lets a venue editor save without a card warning or another sign-in", async () => {
  const right = lostRight(false);
  const { open, root, changeTaxId } = await business(true, right.continuation);
  const { dialog, input, save, submit } = await open();
  expect(input.value).toBe("B12345674");
  const box = dialog.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
  expect(parseFloat(getComputedStyle(box).width)).toBeCloseTo(Math.min(448, innerWidth * 0.9), 1);
  expect(save.disabled).toBe(true);
  expect(input.disabled).toBe(false);
  expect(dialog.querySelector("p.note")).toBeNull();
  await submit();
  const [request, current] = changeTaxId.mock.calls[0]!;
  expect(request).toEqual({ taxId: "B87654323", expected: "B12345674" });
  expect(current()).toBe(false);
  await expect
    .poll(() => root.querySelector("[data-test=saved-taxId]")?.textContent)
    .toBe("B87654323");
  expect(root.querySelector("[data-test=saved-bankAccount]")?.textContent).toContain(
    "ES91 2100 0418 4502 0005 1332",
  );
});

const waiting = "sif.identity_change_waiting";
it.each([
  [waiting, "head_moved", "The tax ID changed in another session."],
  ["venue.detail_invalid", "invalid", "This tax ID is not valid."],
  ["venue.detail_invalid", "unchanged", "This is already the tax ID."],
  ["venue.detail_changed", "", "The tax ID changed in another session."],
  [waiting, "busy", "finishing another change"],
  [waiting, "live", "on a live restaurant"],
  [waiting, "spare", "another box", "/servers"],
  [waiting, "second_clock_missing", "could not check its time", "/box-status"],
] as const)("explains %s %s", async (code, reason, words, href?: string) => {
  const { open, changeTaxId, model, root } = await business();
  changeTaxId.mockRejectedValueOnce({ code, params: { field: "taxId", reason } });
  const { dialog, input, submit } = await open();
  model.issuer.taxId = "B55555551";
  await submit(
    reason === "invalid" ? "B12345678" : reason === "unchanged" ? "b12345674" : undefined,
  );
  await expect
    .poll(() => input.error || dialog.querySelector("wt-form-actions")?.error)
    .toContain(words);
  if (reason === "head_moved")
    await expect
      .poll(() => root.querySelector("[data-test=saved-taxId]")?.textContent)
      .toBe("B55555551");
  if (href) expect(dialog.querySelector(`[href="${href}"]`)).toBeTruthy();
  const current = changeTaxId.mock.calls[0]![1];
  expect(current()).toBe(true);
  root.host.dispatchEvent(new Event("venue-settings-hidden"));
  expect(current()).toBe(false);
});

it.each([
  ["spare", "/servers", "node.manage", "Sign in as an administrator"],
  ["busy", "/box-status", "system.manage", "Sign in as a manager"],
  ["second_clock_missing", "/box-status", "system.manage", "Sign in as a manager"],
])("offers sign-in for %s without page access", async (reason, href, permission, label) => {
  const right = lostRight(false);
  const snapshot = right.continuation.snapshot();
  right.continuation.snapshot = () => ({ ...snapshot, permissions: ["venue.configure"] });
  const { open, changeTaxId } = await business(true, right.continuation);
  changeTaxId.mockRejectedValueOnce({ code: waiting, params: { reason } });
  const { dialog, submit } = await open();
  await submit();
  expect(dialog.querySelector(`[href="${href}"]`)).toBeNull();
  const action = dialog.querySelector<HTMLElement>("wt-button.note")!;
  expect(action.textContent?.trim()).toBe(label);
  action.click();
  expect(right.signIn.mock.calls[0]?.[0].permission).toBe(permission);
  expect(right.signIn.mock.calls[0]?.[0].title).toBe("permission_sign_in.open_page");
});
