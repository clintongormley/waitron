import { billMoneyWords } from "../i18n/bill-money-strings.js";
import { adoptStyles, html, render } from "lit";
import { ref } from "lit/directives/ref.js";
import { afterEach, expect, it, vi } from "vitest";
import * as ui from "../index.js";
import { cleanup, mount } from "../test-helpers.js";

afterEach(cleanup);

async function draw(options: Partial<Parameters<typeof ui.terminalStep>[0]> = {}) {
  const root = await mount("<section></section>");
  const step = ui.terminalStep({
    locale: "en-GB",
    total: "€5.00",
    backLabel: "Back",
    confirmed: false,
    attempted: false,
    sending: false,
    confirm: vi.fn(),
    record: vi.fn(),
    back: vi.fn(),
    ...options,
  });
  render(html`${step.body}${step.footer.main}${step.footer.others}`, root);
  const toggle = root.querySelector("wt-switch")!;
  const record = root.querySelector<ui.WtButton>("[data-record]")!;
  const back = root.querySelector<ui.WtButton>("[data-terminal-back]")!;
  await Promise.all([toggle, record, back].map((el) => el.updateComplete));
  return { root, toggle, record, back };
}

it("requires confirmation of the displayed amount without a till PIN prompt", async () => {
  const root = document.body.appendChild(document.createElement("div"));
  try {
    const confirm = vi.fn();
    const step = ui.terminalStep({
      locale: "ca-ES-valencia",
      total: "5,00 €",
      backLabel: "Back",
      confirmed: false,
      attempted: true,
      sending: false,
      confirm,
      record: vi.fn(),
      back: vi.fn(),
    });
    render(html`${step.body}${step.footer.main}`, root);
    const toggle = root.querySelector("wt-switch")!;
    await toggle.updateComplete;
    expect(toggle.label).toContain("5,00 €");
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(toggle.shadowRoot!.activeElement).toBe(toggle.shadowRoot!.querySelector("input"));
    expect(root.textContent).not.toContain("PIN");
    expect(root.querySelector("wt-button")!.disabled).toBe(true);
    toggle.dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
    expect(confirm).toHaveBeenCalledWith(true);
  } finally {
    root.remove();
  }
});

it("says what to do on the other terminal, with the amount in each sentence that needs it", async () => {
  const { root, toggle, record } = await draw({ total: "$&5.00" });
  const words = billMoneyWords("en-GB");
  expect(root.querySelector(".heading")!.textContent).toBe(words["give_back.terminal_heading"]);
  const [before, after] = words["give_back.terminal_explain"].split("{amount}");
  expect(root.querySelector(".total")!.textContent).toBe("$&5.00");
  expect(root.querySelector(".total + p")!.textContent).toBe(`${before}$&5.00${after}`);
  expect(toggle.label).toContain("$&5.00");
  expect(toggle.label).not.toContain("{amount}");
  expect(record.textContent).toBe(words["give_back.terminal_record"]);
});

it.each([
  ["before a first press", false, { attempted: false, confirmed: false }],
  ["after a press without the tick", true, { attempted: true, confirmed: false }],
  ["once ticked", false, { attempted: true, confirmed: true }],
])("%s, asks for the tick and holds Record back: %s", async (_when, held, state) => {
  const { root, toggle, record } = await draw(state);
  expect(root.querySelector("[role=alert]")).toBeNull();
  expect([toggle.invalid, record.disabled]).toEqual([held, held]);
});

it("locks the tick and both buttons while the refund is being recorded", async () => {
  const { toggle, record, back } = await draw({ confirmed: true, sending: true });
  expect([toggle.disabled, record.disabled, record.loading, back.disabled]).toEqual([
    true,
    true,
    true,
    true,
  ]);
});

it.each([
  ["ticked", false],
  ["unticked", true],
])("passes on that it was %s, and keeps the switch's own event", async (_what, confirmed) => {
  const confirm = vi.fn();
  const outside = vi.fn();
  const { root, toggle } = await draw({ confirm, confirmed });
  root.addEventListener("wt-change", outside);
  toggle.shadowRoot!.querySelector<HTMLElement>("[role=switch], input")!.click();
  expect(confirm).toHaveBeenCalledExactlyOnceWith(!confirmed);
  expect(outside).not.toHaveBeenCalled();
});

it("sends each button's press to its own action", async () => {
  const record = vi.fn();
  const back = vi.fn();
  const drawn = await draw({ record, back, backLabel: "Change method" });
  expect(drawn.back.textContent).toBe("Change method");
  drawn.back.click();
  expect([record.mock.calls.length, back.mock.calls.length]).toEqual([0, 1]);
  drawn.record.click();
  expect([record.mock.calls.length, back.mock.calls.length]).toEqual([1, 1]);
});

it("shows the PIN hint, guards Record and places Back as the screen asks", async () => {
  let guarded: Element | undefined;
  const { root, record, back } = await draw({
    pinHint: "You will need your PIN",
    pressGuard: ref((el) => {
      guarded ??= el;
    }),
    cancelSlot: "cancel",
  });
  expect(root.querySelector(".muted")!.textContent).toBe("You will need your PIN");
  expect(guarded).toBe(record);
  expect(back.slot).toBe("cancel");
  expect((await draw()).back.slot).toBe("");
});

it("makes the amount to refund stand out from the sentence that explains it", async () => {
  const root = (await mount("<section></section>")).attachShadow({ mode: "open" });
  adoptStyles(root, [ui.refundStepStyles]);
  const { root: drawn } = await draw();
  root.append(...drawn.children);
  const [total, sentence] = [".total", ".total + p"].map((at) =>
    getComputedStyle(root.querySelector(at)!),
  );
  expect(parseFloat(total!.fontSize)).toBeGreaterThan(parseFloat(sentence!.fontSize));
  expect(Number(total!.fontWeight)).toBeGreaterThan(Number(sentence!.fontWeight));
});

it("shows a refusal below the refund notes, in the buttons' own row", async () => {
  const root = await mount("<wt-dialog open></wt-dialog>");
  render(
    ui.refundFooter(
      html`<wt-form-actions .error=${"Refused"}><p slot="above">Left</p></wt-form-actions>`,
    ),
    root,
  );
  const row = root.querySelector("wt-form-actions")!;
  const line = () => row.shadowRoot!.querySelector(".form-message");
  await expect.poll(line).not.toBeNull();
  const note = root.querySelector("p")!.getBoundingClientRect();
  expect(note.bottom).toBeLessThanOrEqual(line()!.getBoundingClientRect().top);
  expect(root.shadowRoot!.querySelector(".form-message")).toBeNull();
});
