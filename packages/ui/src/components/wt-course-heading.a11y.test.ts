import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-course-heading.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-course-heading a11y (%s theme)", (theme) => {
  test("without a mark", async () => {
    await mountThemed("<wt-course-heading>Mains · held</wt-course-heading>", theme);
    await expectNoA11yViolations(host);
  });

  test("with the sent mark and a button at the end", async () => {
    await mountThemed(
      '<wt-course-heading mark="sent" mark-label="Sent">Drinks · fired 12 min ago<button type="button" slot="end">Serve all</button></wt-course-heading>',
      theme,
    );
    await expectNoA11yViolations(host);
  });

  test("without a mark and with a button at the end", async () => {
    await mountThemed(
      '<wt-course-heading>Mains · held<button type="button" slot="end">Send now</button></wt-course-heading>',
      theme,
    );
    await expectNoA11yViolations(host);
  });

  test("with the sent mark and no action", async () => {
    await mountThemed(
      '<wt-course-heading mark="sent" mark-label="Sent">Drinks · fired 12 min ago</wt-course-heading>',
      theme,
    );
    await expectNoA11yViolations(host);
  });

  test.each([
    ["now", "sends now"],
    ["held", "held · fire later"],
  ])("with the %s mark", async (kind, word) => {
    await mountThemed(
      `<wt-course-heading mark="${kind}" mark-label="${word}">Mains</wt-course-heading>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });

  test("while dropping, with the sends-now mark", async () => {
    await mountThemed(
      '<wt-course-heading dropping mark="now" mark-label="sends now">Mains</wt-course-heading>',
      theme,
    );
    await expectNoA11yViolations(host);
  });

  test.each([
    ["now", "sends now"],
    ["held", "held · fire later"],
  ])(
    "names the actionable %s mark with its course and activates it by keyboard",
    async (mark, label) => {
      const el = await mountThemed(
        `<wt-course-heading mark-action mark="${mark}" mark-label="${label}" mark-hint="Change when this course sends">Mains</wt-course-heading>`,
        theme,
      );
      const button = page.getByRole("button", { name: `${label} Mains` });
      await expect.element(button).toBeVisible();
      await expect.element(button).toHaveAccessibleDescription("Change when this course sends");
      const actions: Event[] = [];
      host.addEventListener("wt-mark-action", (event) => actions.push(event));
      el.shadowRoot!.querySelector("button")!.focus();
      await userEvent.keyboard("{Enter}");
      expect(actions).toHaveLength(1);
      await expectNoA11yViolations(host);
      el.markDisabled = true;
      await el.updateComplete;
      await expect.element(button).toBeDisabled();
    },
  );

  test("with the sent mark and a button moved under a title too long to sit beside them", async () => {
    const el = await mountThemed(
      '<wt-course-heading mark="sent" mark-label="Sent" style="width: 240px">Sharing plates · fired 12 min ago<button type="button" slot="end">Serve all</button></wt-course-heading>',
      theme,
    );
    const title = el.shadowRoot!.querySelector('[role="heading"]')!.getBoundingClientRect();
    const end = el.shadowRoot!.querySelector(".end")!.getBoundingClientRect();
    expect(end.top).toBeGreaterThanOrEqual(title.bottom);
    await expectNoA11yViolations(host);
  });

  test("with the sent mark and a button beside a title that wraps left of them", async () => {
    const el = await mountThemed(
      '<wt-course-heading mark="sent" mark-label="Sent" style="width: 300px">Sharing plates, drinks · fired 12 min ago<button type="button" slot="end">Serve all</button></wt-course-heading>',
      theme,
    );
    const title = el.shadowRoot!.querySelector('[role="heading"]')!.getBoundingClientRect();
    const end = el.shadowRoot!.querySelector(".end")!.getBoundingClientRect();
    const words = document.createRange();
    words.selectNodeContents(el.firstChild!);
    const tops = new Set(
      [...words.getClientRects()].filter((box) => box.width > 0).map((box) => Math.round(box.top)),
    );
    expect(tops.size).toBeGreaterThanOrEqual(2);
    expect(end.top).toBeLessThan(Math.min(...tops) + 1);
    expect(title.right).toBeLessThanOrEqual(end.left + 0.5);
    await expectNoA11yViolations(host);
  });
});
