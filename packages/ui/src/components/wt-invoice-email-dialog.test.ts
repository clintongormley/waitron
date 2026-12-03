import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, formMessageOf, host, mount } from "../test-helpers.js";
import "./wt-invoice-email-dialog.js";

const labels = {
  heading: "Send by email",
  address: "Customer email",
  invalid: "Enter a valid address.",
  fixFields: "Correct the marked fields.",
  send: "Send",
  cancel: "Cancel",
};

afterEach(cleanup);

async function open() {
  await mount("<div></div>");
  const form = document.createElement("wt-invoice-email-dialog");
  const sent = vi.fn<(recipient: string) => void>();
  form.labels = labels;
  form.send = sent;
  form.open = true;
  host.append(form);
  await form.updateComplete;
  const dialog = form.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  const field = dialog.querySelector("wt-input")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  const send = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-email-send]")!;
  const actions = dialog.querySelector("wt-form-actions")!;
  const fill = async (value: string) => {
    await userEvent.fill(page.elementLocator(input), value);
    await form.updateComplete;
  };
  return { form, field, dialog, send, sent, fill, actions };
}

it("sizes the address field from the form width token", async () => {
  const { field, form } = await open();
  form.style.setProperty("--wt-form-max-width", "220px");
  expect(getComputedStyle(field).width).toBe("220px");
  form.style.setProperty("--wt-form-max-width", "260px");
  expect(getComputedStyle(field).width).toBe("260px");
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
  "marks %j at the field and the footer on the first attempt, then clears both on correction",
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
    expect((await formMessageOf(actions))?.textContent?.trim()).toBe(labels.fixFields);
    expect(send.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    await fill("ana@example.com");
    expect(field.error).toBe("");
    expect(actions.error).toBe("");
    expect(send.disabled).toBe(false);
  },
);

it("allows retry after a refusal and sends with Enter", async () => {
  const { form, send, sent, fill, actions } = await open();
  await fill("ana@example.com");
  await userEvent.keyboard("{Enter}");
  expect(sent.mock.calls).toEqual([["ana@example.com"]]);
  form.refusal = { message: "Email is unavailable." };
  await form.updateComplete;
  expect(actions.error).toBe("Email is unavailable.");
  expect(send.disabled).toBe(false);
  send.click();
  expect(sent.mock.calls).toEqual([["ana@example.com"], ["ana@example.com"]]);
});
