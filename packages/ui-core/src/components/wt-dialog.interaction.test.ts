import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, formMessageOf, host, mount } from "../test-helpers.js";
import "./wt-dialog.js";

afterEach(cleanup);

async function openDialog(markup: string) {
  const el = (await mount(markup)) as HTMLElementTagNameMap["wt-dialog"];
  el.open = true;
  await el.updateComplete;
  return { el, root: el.shadowRoot!, dialog: el.shadowRoot!.querySelector("dialog")! };
}

const outside = { clientX: 1, clientY: 1, bubbles: true, composed: true };

test.each(["secondary button", "second touch", "cancelled press", "press spent on a click inside"])(
  "keeps an opted-in dialog open after a backdrop click following a %s",
  async (gesture) => {
    const { el, dialog } = await openDialog(
      '<wt-dialog dismiss-on-backdrop heading="Edit order"><button>Keep editing</button></wt-dialog>',
    );
    expect(dialog.getBoundingClientRect().left).toBeGreaterThan(outside.clientX);
    expect(dialog.getBoundingClientRect().top).toBeGreaterThan(outside.clientY);
    const close = vi.fn(async () => true);
    el.beforeClose = close;
    await el.updateComplete;
    const pointerType =
      gesture === "second touch" || gesture === "cancelled press" ? "touch" : "mouse";
    const press = (button: number, isPrimary: boolean) =>
      dialog.dispatchEvent(
        new PointerEvent("pointerdown", { ...outside, button, isPrimary, pointerType }),
      );
    const click = () => dialog.dispatchEvent(new MouseEvent("click", outside));

    press(gesture === "secondary button" ? 2 : 0, gesture !== "second touch");
    if (gesture === "cancelled press") {
      dialog.dispatchEvent(
        new PointerEvent("pointercancel", { ...outside, isPrimary: true, pointerType }),
      );
    }
    if (gesture === "press spent on a click inside") el.querySelector("button")!.click();
    click();
    await el.updateComplete;
    expect(close).not.toHaveBeenCalled();
    expect(dialog.matches(":modal")).toBe(true);

    const closed = vi.fn();
    el.addEventListener("wt-close", closed, { once: true });
    press(0, true);
    click();
    expect(close).toHaveBeenCalledExactlyOnceWith("backdrop");
    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  },
);

test("back goes to the owning screen without giving it a second click action", async () => {
  const { el, root, dialog } = await openDialog(`
    <wt-dialog heading="Approve refund" back-label="Back" description="Confirm the refund">
      <button>Continue</button>
    </wt-dialog>
  `);
  const textStart = (selector: string) => {
    const text = document.createRange();
    text.selectNodeContents(root.querySelector(selector)!);
    return text.getBoundingClientRect().left;
  };
  const descriptionStart = () => textStart('[part="description"]');
  expect(descriptionStart()).toBeCloseTo(textStart("h2"), 0);
  const back = vi.fn();
  const click = vi.fn();
  host.addEventListener("wt-dialog-back", back);
  host.addEventListener("click", click);
  await page.getByRole("button", { name: "Back" }).click();
  expect(back).toHaveBeenCalledOnce();
  expect(click).not.toHaveBeenCalled();
  expect(dialog.matches(":modal")).toBe(true);

  el.backLabel = "";
  await el.updateComplete;
  expect(descriptionStart()).toBeCloseTo(textStart("h2"), 0);
});

test("moves a refusal back beside its action when the action row leaves the footer", async () => {
  const { el, root } = await openDialog(`
    <wt-dialog heading="Edit order">
      <p>Order details</p>
      <wt-form-actions slot="footer" error="Could not save."><button>Save</button></wt-form-actions>
      <button slot="footer">Cancel</button>
    </wt-dialog>
  `);
  const row = el.querySelector("wt-form-actions")!;
  const footer = root.querySelector(".footer")!;
  expect(footer.querySelector('[role="alert"]')!.textContent).toBe("Could not save.");
  expect(row.shadowRoot!.querySelector('[role="alert"]')).toBeNull();

  row.removeAttribute("slot");
  await vi.waitFor(() => {
    expect(footer.querySelector('[role="alert"]')).toBeNull();
    expect(row.shadowRoot!.querySelector('[role="alert"]')?.textContent).toBe("Could not save.");
  });
  await expect.element(page.getByRole("button", { name: "Cancel" })).toBeVisible();
});

test("scrolls to a new refusal after the field has finished rechecking its edit", async () => {
  const { el, root } = await openDialog(`
    <wt-dialog heading="Edit order">
      <div style="height: 1200px">Order lines</div>
      <wt-form-actions><button>Check</button></wt-form-actions>
      <div style="height: 600px"></div>
      <input aria-label="Order note" />
      <div style="height: 1200px">More lines</div>
    </wt-dialog>
  `);
  const row = el.querySelector("wt-form-actions")!;
  const field = el.querySelector("input")!;
  const body = root.querySelector<HTMLElement>('[part="body"]')!;
  field.scrollIntoView({ block: "center" });
  field.focus();
  field.addEventListener("input", () => (row.error = "Check the note."));
  await userEvent.keyboard("k");
  expect((await formMessageOf(row))?.textContent).toBe("Check the note.");
  expect(field.getBoundingClientRect().top).toBeGreaterThan(body.getBoundingClientRect().top);
  expect(row.getBoundingClientRect().bottom).toBeLessThan(body.getBoundingClientRect().top);
  await new Promise((resolve) => setTimeout(resolve, 0));

  row.error = "Could not save the note.";
  const refused = (await formMessageOf(row))!;
  expect(refused.textContent).toBe("Could not save the note.");
  await vi.waitFor(() => {
    const view = body.getBoundingClientRect();
    const message = refused.getBoundingClientRect();
    expect(message.top).toBeGreaterThanOrEqual(view.top);
    expect(message.bottom).toBeLessThanOrEqual(view.bottom);
  });
});

test.each(["with a heading", "without a heading"])(
  "keeps a long refusal between the body and its button after scrolling and resizing, %s",
  async (title) => {
    const before = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...before));
    await page.viewport(390, 600);
    const label = title === "with a heading" ? 'heading="Pay"' : 'aria-label="Pay"';
    const { el, root, dialog } = await openDialog(`
      <wt-dialog ${label}>
        <p style="height: 1400px">Payment details</p>
        <wt-form-actions slot="footer"><button>Retry</button></wt-form-actions>
      </wt-dialog>
    `);
    const body = root.querySelector<HTMLElement>('[part="body"]')!;
    const row = el.querySelector("wt-form-actions")!;
    const footer = root.querySelector<HTMLElement>(".footer")!;
    const { borderTopWidth, paddingTop } = getComputedStyle(footer);
    body.scrollTop = 300;
    expect(body.scrollTop).toBe(300);
    row.error = "The card was declined and nothing was taken. ".repeat(90).trimEnd();
    const check = () => {
      const message = root.querySelector<HTMLElement>(".footer > .form-message")!;
      expect(message).toBeTruthy();
      const view = dialog.getBoundingClientRect();
      const box = message.getBoundingClientRect();
      const bodyBottom = body.getBoundingClientRect().bottom;
      expect(bodyBottom).toBeGreaterThan(view.top);
      expect(box.top - bodyBottom, "gap beneath the body").toBeCloseTo(
        parseFloat(borderTopWidth) + parseFloat(paddingTop),
        0,
      );
      const button = row.querySelector("button")!.getBoundingClientRect();
      expect(button.top - box.bottom, "gap above the button").toBeCloseTo(12, 0);
      expect(button.bottom).toBeLessThanOrEqual(Math.min(view.bottom, innerHeight));
      expect(body.scrollTop).toBe(300);
      expect(message.scrollHeight).toBeGreaterThan(message.clientHeight);
      expect(message.tabIndex).toBe(0);
    };
    await vi.waitFor(check);
    await page.viewport(390, 420);
    await vi.waitFor(check);
  },
);
