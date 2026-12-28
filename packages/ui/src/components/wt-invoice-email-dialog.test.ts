import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, formMessageOf, frames, host, mount } from "../test-helpers.js";
import {
  emailLabels as labels,
  fillEmail,
  mountInvoiceEmailForm,
} from "../../test/invoice-email-form.js";

afterEach(cleanup);

async function open() {
  await mount("<div></div>");
  const { form, dialog, field, send, actions } = await mountInvoiceEmailForm(host, {
    withDrafts: true,
  });
  const sent = vi.fn<(recipient: string) => void>();
  form.send = sent;
  const fill = async (value: string) => {
    await fillEmail(field!, value);
    await form.updateComplete;
  };
  return { form, field: field!, dialog, send, sent, fill, actions };
}

it("sizes the address field from the form width token", async () => {
  const { field, form } = await open();
  form.style.setProperty("--wt-form-max-width", "220px");
  expect(getComputedStyle(field).width).toBe("220px");
  form.style.setProperty("--wt-form-max-width", "260px");
  expect(getComputedStyle(field).width).toBe("260px");
});

it("stacks its buttons on an upright phone only when asked, and follows a turn", async () => {
  onTestFinished(() => page.viewport(414, 896));
  await page.viewport(390, 844);
  const { form, dialog, send, actions } = await open();
  const cancel = dialog.querySelector<HTMLElement>("[data-email-cancel]")!;
  const boxes = () => [cancel, send].map((button) => button.getBoundingClientRect());
  expect(actions.hasAttribute("stacked")).toBe(false);
  await expect.poll(() => boxes()[1]!.top - boxes()[0]!.top).toBe(0);
  form.stackOnPhone = true;
  await expect.poll(() => actions.hasAttribute("stacked")).toBe(true);
  await expect.poll(() => boxes()[1]!.top >= boxes()[0]!.bottom).toBe(true);
  expect(boxes()[1]!.width).toBe(boxes()[0]!.width);
  for (const [width, height] of [
    [844, 390],
    [1024, 768],
  ] as const) {
    await page.viewport(width, height);
    await expect.poll(() => actions.hasAttribute("stacked")).toBe(false);
  }
});

it("links the optional delivery note to the address field", async () => {
  const { form, field } = await open();
  const input = field.shadowRoot!.querySelector("input")!;
  expect(input.hasAttribute("aria-describedby")).toBe(false);
  form.labels = { ...labels, note: "Delivery details" };
  await form.updateComplete;
  await field.updateComplete;
  const id = input.getAttribute("aria-describedby")!;
  expect(field.shadowRoot!.getElementById(id)?.textContent).toBe("Delivery details");
});

it("keeps Send quiet until the address changes and when it is cleared again", async () => {
  const { field, send, sent, fill, actions } = await open();
  const quiet = { variant: "secondary", disabled: true };
  expect(send).toMatchObject(quiet);
  send.click();
  expect(sent).not.toHaveBeenCalled();
  expect(field.error).toBe("");
  expect(actions.error).toBe("");
  await fill("ana@example.com");
  expect(send).toMatchObject({ variant: "primary", disabled: false });
  await fill("   ");
  expect(send).toMatchObject(quiet);
});

it.each(["ana@", "ana@example", "ana.example.com"])(
  "marks %j at the field alone on the first attempt, then clears it on correction",
  async (address) => {
    const { form, field, send, sent, fill, actions } = await open();
    await fill(address);
    expect(field.error).toBe("");
    expect(actions.error).toBe("");
    send.click();
    await form.updateComplete;
    await send.updateComplete;
    expect(sent).not.toHaveBeenCalled();
    expect(field.error).toBe(labels.invalid);
    expect(actions.error).toBe("");
    expect(await formMessageOf(actions)).toBeNull();
    expect(send.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    await fill("ana@example.com");
    expect(field.error).toBe("");
    expect(actions.error).toBe("");
    expect(send.disabled).toBe(false);
  },
);

it("holds an in-flight send, allows retry after a refusal and closes on success", async () => {
  const { form, field, dialog, send, sent, fill, actions } = await open();
  await fill("\u00a0ana@example.com\u00a0");
  await userEvent.keyboard("{Enter}");
  expect(sent.mock.calls).toEqual([["ana@example.com"]]);
  form.busy = true;
  await form.updateComplete;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "other@example.com" } }));
  send.click();
  await form.updateComplete;
  expect(field.value).toBe("\u00a0ana@example.com\u00a0");
  expect(sent).toHaveBeenCalledOnce();
  form.busy = false;
  form.refusal = {
    message: "Email is unavailable.",
    clearOnEdit: true,
    link: { href: "/settings", label: "Go to Receipts" },
  };
  await form.updateComplete;
  expect(actions.error).toBe("Email is unavailable.");
  expect(actions.querySelector("wt-button[variant=link]")?.textContent?.trim()).toBe(
    "Go to Receipts",
  );
  expect(send.disabled).toBe(false);
  await fill("other@example.com");
  expect(actions.error).toBe("");
  send.click();
  expect(sent.mock.calls).toEqual([["ana@example.com"], ["other@example.com"]]);
  const leaked = vi.fn();
  host.addEventListener("wt-close", leaked);
  const closed = new Promise((resolve) =>
    dialog.addEventListener("wt-close", resolve, { once: true }),
  );
  form.open = false;
  await closed;
  expect(leaked).not.toHaveBeenCalled();
  form.open = true;
  await form.updateComplete;
  expect(dialog.querySelector("wt-input")!.value).toBe("");
});

it("Cancel discards a refused draft and allows an empty reopen", async () => {
  const { form, field, dialog, sent, fill } = await open();
  await fill("ana@example.com");
  dialog.querySelector<HTMLElement>("[data-email-cancel]")!.focus();
  expect(field.matches(":focus-within")).toBe(false);
  form.refusal = { recipient: true };
  await expect.poll(() => field.error).toBe(labels.invalid);
  await expect.poll(() => field.matches(":focus-within")).toBe(true);
  await fill("other@example.com");
  expect(field.error).toBe("");
  const cancelled = vi.fn();
  host.addEventListener("wt-invoice-email-cancel", cancelled);
  dialog.querySelector<HTMLElement>("[data-email-cancel]")!.click();
  await expect.poll(() => cancelled.mock.calls.length).toBe(1);
  expect(form.open).toBe(false);
  expect(sent).not.toHaveBeenCalled();
  form.refusal = undefined;
  form.open = true;
  await form.updateComplete;
  expect(dialog.querySelector("wt-input")!.value).toBe("");
});

it("opens with the cursor in the address field, keeping its changes inside", async () => {
  const { field, fill } = await open();
  const outside = vi.fn();
  host.addEventListener("wt-change", outside);
  await expect.poll(() => field.matches(":focus-within")).toBe(true);
  await fill("ana@example.com");
  expect(outside).not.toHaveBeenCalled();
});

it("closing it from outside, as after a sent email, reports no cancel", async () => {
  const { form, dialog, fill } = await open();
  const cancelled = vi.fn();
  host.addEventListener("wt-invoice-email-cancel", cancelled);
  await fill("ana@example.com");
  const closed = new Promise((resolve) =>
    dialog.addEventListener("wt-close", resolve, { once: true }),
  );
  form.open = false;
  await closed;
  expect(cancelled).not.toHaveBeenCalled();
});

it("a delivery refusal leaves focus on Send and stays through edits until Send is pressed", async () => {
  const { form, field, send, sent, fill, actions } = await open();
  await fill("ana@example.com");
  send.focus();
  form.refusal = { message: "Email is unavailable." };
  await form.updateComplete;
  await frames(1);
  expect(send.matches(":focus-within")).toBe(true);
  expect(field.matches(":focus-within")).toBe(false);
  await fill("other@example.com");
  expect(actions.error).toBe("Email is unavailable.");
  send.click();
  await form.updateComplete;
  expect(sent.mock.calls).toEqual([["other@example.com"]]);
  expect(actions.error).toBe("");
});

it("reopens without an error mark after a sent email dismissed it", async () => {
  const { form, dialog, send, sent, fill } = await open();
  await fill("ana@example.com");
  send.click();
  expect(sent).toHaveBeenCalledOnce();
  form.dismiss();
  await form.updateComplete;
  form.open = true;
  await form.updateComplete;
  expect(dialog.querySelector("wt-input")!.error).toBe("");
});

it("Escape with a typed address asks first and stays open when the draft is kept", async () => {
  await mount("<div></div>");
  const asked = vi.fn(async () => "keep" as const);
  const { form, field, coordinator } = await mountInvoiceEmailForm(host, {
    withDrafts: true,
    ask: asked,
  });
  await fillEmail(field!, "ana@example.com");
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(asked).toHaveBeenCalledOnce());
  await asked.mock.results[0]!.value;
  await frames(1);
  expect(form.open).toBe(true);
  expect(field!.value).toBe("ana@example.com");
  expect(coordinator!.isDirty()).toBe(true);
  form.remove();
  expect(coordinator!.isDirty()).toBe(false);
});

it("opens with an address given, sends it unchanged, and Cancel does not ask about it", async () => {
  await mount("<div></div>");
  const ask = vi.fn(async () => "keep" as const);
  const { form, field, send } = await mountInvoiceEmailForm(host, {
    withDrafts: true,
    recipient: "ana@example.com",
    ask,
  });
  const sent = vi.fn();
  const cancelled = vi.fn();
  form.send = sent;
  form.addEventListener("wt-invoice-email-cancel", cancelled);
  expect(field!.value).toBe("ana@example.com");
  expect(send).toMatchObject({ variant: "primary", disabled: false });
  send.click();
  expect(sent).toHaveBeenCalledExactlyOnceWith("ana@example.com");
  form.shadowRoot!.querySelector<HTMLElement>("[data-email-cancel]")!.click();
  await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
  expect(ask).not.toHaveBeenCalled();
});

it.each(["", "\u00a0  "])(
  "marks a blank address %j without a sentence and explains a malformed replacement",
  async (blank) => {
    await mount("<div></div>");
    const { field, send, actions } = await mountInvoiceEmailForm(host, {
      withDrafts: true,
      recipient: "ana@example.com",
    });
    await fillEmail(field!, blank);
    expect(send.disabled).toBe(false);
    send.click();
    const input = field!.shadowRoot!.querySelector("input")!;
    await expect.poll(() => input.getAttribute("aria-invalid")).toBe("true");
    expect(field!.shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(actions.error).toBe("");
    expect(send.disabled).toBe(true);
    await fillEmail(field!, "ana@");
    expect(field!.error).toBe(labels.invalid);
    await fillEmail(field!, "ana@example.org");
    expect(send.disabled).toBe(false);
  },
);
