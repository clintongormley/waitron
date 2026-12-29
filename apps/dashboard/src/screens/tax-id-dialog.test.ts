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
  activeReader = false,
  connected = true,
  available = true,
  permissionContinuation?: ReturnType<typeof lostRight>["continuation"],
) {
  setLocale("en-GB");
  const model = venueDetailsFixture();
  model.bankAccount = { iban: "ES1234", bankName: null };
  const changeTaxId = vi.fn(async ({ taxId }: { taxId: string }, current: () => boolean) => {
    expect(current()).toBe(true);
    model.issuer.taxId = taxId;
    model.bankAccount = null;
    return { model: structuredClone(model) };
  });
  const api = {
    liveData: new LiveData(),
    getVenueDetails: async () => structuredClone(model),
    taxIdChangeState: async () => ({ available, activeReader, connected }),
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
    async function submit() {
      input.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "B87654321" } }));
      await host.updateComplete;
      save.click();
      await host.updateComplete;
    }
    return { dialog, input, save, submit };
  }
  return { root, button, open, changeTaxId, model };
}

it("leaves the tax ID read-only outside Preparation", async () => {
  expect((await business(false, false, false)).button()).toBeNull();
});

it("shows what saving removes and updates the ID and account together", async () => {
  const { open, root, changeTaxId } = await business();
  const { dialog, input, save, submit } = await open();
  expect(input.value).toBe("B12345678");
  const box = dialog.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
  expect(parseFloat(getComputedStyle(box).width)).toBeCloseTo(Math.min(448, innerWidth * 0.9), 1);
  expect(save.disabled).toBe(true);
  expect(dialog.textContent).toContain(
    "Saving disconnects your card provider and removes the bank account.",
  );
  await submit();
  const [request, current] = changeTaxId.mock.calls[0]!;
  expect(request).toEqual({ taxId: "B87654321", expected: "B12345678" });
  expect(current()).toBe(false);
  await expect
    .poll(() => root.querySelector("[data-test=saved-taxId]")?.textContent)
    .toBe("B87654321");
  expect(root.querySelector("[data-test=saved-bankAccount]")?.textContent?.trim()).toBe("Not set");
});

it("locks the field and links to Card readers before typing", async () => {
  const { dialog, input, save } = await (await business(true)).open();
  expect(input.disabled).toBe(true);
  expect(save.disabled).toBe(true);
  expect(dialog.textContent).toContain(
    "The tax ID cannot be changed while a card reader is set up.",
  );
  expect(dialog.textContent).not.toContain("Saving");
  const link = dialog.querySelector('[href="/payments"]')!;
  expect(link.shadowRoot!.querySelector("a")!.ariaLabel).toContain("while a card reader");
  expect(link.textContent?.trim()).toBe("Card readers");
});

const waiting = "sif.identity_change_waiting";
it.each([
  [waiting, "head_moved", "The tax ID changed in another session."],
  ["venue.detail_invalid", "invalid", "This tax ID is not valid."],
  ["venue.detail_invalid", "unchanged", "This is already the tax ID."],
  ["venue.detail_changed", "", "The tax ID changed in another session."],
  ["payment.provider_in_use", "", "while a card reader is set up", "/payments"],
  [waiting, "busy", "finishing another change"],
  [waiting, "live", "on a live restaurant"],
  [waiting, "spare", "another box", "/servers"],
  [waiting, "second_clock_missing", "could not check its time", "/box-status"],
] as const)("explains %s %s", async (code, reason, words, href?: string) => {
  const { open, changeTaxId, model, root } = await business(false, false);
  changeTaxId.mockRejectedValueOnce({ code, params: { field: "taxId", reason } });
  const { dialog, input, submit } = await open();
  model.issuer.taxId = "B55555555";
  await submit();
  await expect
    .poll(() => input.error || dialog.querySelector("wt-form-actions")?.error)
    .toContain(words);
  if (reason === "head_moved")
    await expect
      .poll(() => root.querySelector("[data-test=saved-taxId]")?.textContent)
      .toBe("B55555555");
  if (href) expect(dialog.querySelector(`[href="${href}"]`)).toBeTruthy();
  const current = changeTaxId.mock.calls[0]![1];
  expect(current()).toBe(true);
  root.host.dispatchEvent(new Event("venue-settings-hidden"));
  expect(current()).toBe(false);
});

it.each([false, true])("asks for sign-in first with reader %s", async (reader) => {
  const right = lostRight(true);
  right.let();
  const mount = () => business(reader, false, true, right.continuation);
  const { dialog, input, save } = await (await mount()).open();
  expect(input.disabled).toBe(true);
  expect(save.disabled).toBe(true);
  expect(dialog.textContent).toContain("Sign in as a manager to save this change");
  const signIn = dialog.querySelector("wt-button")!.shadowRoot!.querySelector("button")!;
  expect(signIn.ariaDescription).toContain("save this change");
  signIn.click();
  expect(right.signIn.mock.calls[0]?.[0].permission).toBe("hardware.manage");
  right.continuation.snapshot = () => ({
    accountGeneration: 2,
    authenticated: true,
    permissions: ["hardware.manage", "venue.configure"],
  });
  const { root } = await mount();
  const host = root.querySelector("dashboard-tax-id-dialog")!;
  await expect.poll(() => host.shadowRoot?.querySelector("wt-input")?.disabled).toBe(reader);
});

it("offers administrator sign-in when Servers is unavailable", async () => {
  const right = lostRight(false);
  const snapshot = right.continuation.snapshot();
  right.continuation.snapshot = () => ({ ...snapshot, permissions: ["hardware.manage"] });
  const { open, changeTaxId } = await business(false, false, true, right.continuation);
  changeTaxId.mockRejectedValueOnce({ code: waiting, params: { reason: "spare" } });
  const { dialog, submit } = await open();
  await submit();
  expect(dialog.querySelector('[href="/servers"]')).toBeNull();
  dialog.querySelector<HTMLElement>("wt-button.note")!.click();
  expect(right.signIn.mock.calls[0]?.[0].permission).toBe("node.manage");
});
