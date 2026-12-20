import { baseStyles } from "../index.js";
import { adoptStyles, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { RESET_BOX } from "@waitron/shared";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup } from "../test-helpers.js";
import { resetConfirmation } from "./wt-reset-confirmation.js";

afterEach(cleanup);

it.each(["light", "dark"] as const)(
  "keeps the warning, refusal and actions accessible in %s",
  async (theme) => {
    const el = await mountThemed("<section></section>", theme);
    const root = el.attachShadow({ mode: "open" });
    adoptStyles(root, [baseStyles]);
    for (const word of ["", "reset"]) {
      render(
        resetConfirmation({
          t: (key) => RESET_BOX.en[key],
          word,
          busy: false,
          error: word ? "Reset failed." : "",
          change: vi.fn(),
          stop: vi.fn(),
          reset: vi.fn(),
        }),
        root,
      );
      const button =
        root.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button:not([slot])")!;
      await button.updateComplete;
      expect(button.disabled).toBe(!word);
      await expectNoA11yViolations(el);
    }
    el.style.setProperty("--wt-color-danger", "rgb(120, 10, 20)");
    const control = root
      .querySelector("wt-button:not([slot])")!
      .shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(control).backgroundColor).toBe("rgb(120, 10, 20)");
  },
);
