import { afterEach, describe, expect, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import type { WtStepSheet } from "./wt-step-sheet.js";
import "./wt-step-sheet.js";

afterEach(cleanup);

async function openThemed(attributes: string, theme: "light" | "dark") {
  const el = (await mountThemed(
    `<wt-step-sheet heading="Why?" ${attributes}><button>Entry error</button><button>Item not available</button></wt-step-sheet>`,
    theme,
  )) as WtStepSheet;
  el.open = true;
  await el.updateComplete;
  return el;
}

describe.each(["light", "dark"] as const)("wt-step-sheet a11y (%s theme)", (theme) => {
  test("open with Back", async () => {
    await openThemed('back-label="Void 1 Croquettes"', theme);
    await expectNoA11yViolations(host);
  });

  test("modal with a message", async () => {
    await openThemed('modal message="The kitchen did not answer."', theme);
    await expectNoA11yViolations(host);
  });

  test("open with a message", async () => {
    await openThemed('back-label="Void 1 Croquettes" message="The kitchen did not answer."', theme);
    await expectNoA11yViolations(host);
  });

  test("open with a refusal in the danger tone", async () => {
    await openThemed('message="The box refused." message-tone="danger"', theme);
    await expectNoA11yViolations(host);
  });

  test("open with a danger-toned message among its rows", async () => {
    const el = (await mountThemed(
      `<wt-step-sheet heading="Why?"><p data-sheet-message data-tone="danger" role="alert">The box refused.</p><button>Entry error</button></wt-step-sheet>`,
      theme,
    )) as WtStepSheet;
    el.open = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("open with a question among its rows, after a refusal", async () => {
    const el = (await mountThemed(
      `<wt-step-sheet heading="Change" back-label="Sirloin"><p data-sheet-message data-tone="danger" role="alert">The box refused.</p><p data-sheet-question>Has the kitchen started it?</p><button>Not started yet</button><button>Started</button></wt-step-sheet>`,
      theme,
    )) as WtStepSheet;
    el.open = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("busy", async () => {
    await openThemed("busy", theme);
    await expectNoA11yViolations(host);
  });

  test("closed again", async () => {
    const el = await openThemed('back-label="Void 1 Croquettes"', theme);
    el.open = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('[part="layer"]')!.matches(":popover-open")).toBe(false);
    await expectNoA11yViolations(host);
  });
});
