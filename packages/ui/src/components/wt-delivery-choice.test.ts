import { render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { englishRecipientLabels as labels } from "../../test/invoice-recipient-labels.js";
import { deliveryChoice } from "./wt-delivery-choice.js";

afterEach(cleanup);

it.each(["light", "dark"] as const)("offers email without a printer list in %s", async (theme) => {
  const root = await mountThemed("<div></div>", theme);
  const choose = vi.fn();
  const draw = (medium: string, emailOptional = false) =>
    render(
      deliveryChoice({
        labels,
        medium,
        emailOptional,
        email: "ana@example.org",
        emailError: "",
        showWays: true,
        onWay: choose,
        onEmail: vi.fn(),
      }),
      root,
    );
  draw("receipt");
  expect(root.querySelector("wt-combobox")).toBeNull();
  const ways = root.querySelector("wt-segmented-control")!;
  await ways.updateComplete;
  expect(ways.value).toBe("print");
  ways.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="radio"]')[1]!.click();
  expect(choose.mock.calls[0]![0].detail.value).toBe("email");
  draw("email");
  const input = root.querySelector("wt-input")!;
  await input.updateComplete;
  expect(input.value).toBe("ana@example.org");
  expect(input.required).toBe(true);
  await expectNoA11yViolations(host);
  draw("email", true);
  await input.updateComplete;
  expect(input.required).toBe(false);
});
