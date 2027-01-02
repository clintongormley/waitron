import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import type { WtBanner } from "./wt-banner.js";
import "./wt-banner.js";

afterEach(cleanup);

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const shown = async (el: HTMLElement) => {
  await nextFrame();
  await nextFrame();
  await (el as WtBanner).updateComplete;
};

describe.each(["light", "dark"] as const)("wt-banner a11y (%s theme)", (theme) => {
  test("message only", async () => {
    await shown(await mountThemed('<wt-banner message="Waitron was updated."></wt-banner>', theme));
    await expectNoA11yViolations(host);
  });

  test("message and action", async () => {
    await shown(
      await mountThemed(
        '<wt-banner message="Waitron se ha actualizado." action-label="Recargar"></wt-banner>',
        theme,
      ),
    );
    await expectNoA11yViolations(host);
  });

  test("action focused", async () => {
    const el = (await mountThemed(
      '<wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>',
      theme,
    )) as WtBanner;
    await shown(el);
    el.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!.focus();
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)("wt-banner a11y, warning strip (%s theme)", (theme) => {
  test("action loading", async () => {
    await shown(
      await mountThemed(
        '<wt-banner tone="warning" message="Paused." action-label="Resume" action-variant="secondary" action-loading></wt-banner>',
        theme,
      ),
    );
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)("wt-banner a11y, error tone (%s theme)", (theme) => {
  test("message only", async () => {
    await shown(
      await mountThemed('<wt-banner tone="error" message="Disk full."></wt-banner>', theme),
    );
    await expectNoA11yViolations(host);
  });

  test("message and action", async () => {
    await shown(
      await mountThemed(
        '<wt-banner tone="error" message="Disk full." action-label="Open Box status"></wt-banner>',
        theme,
      ),
    );
    await expectNoA11yViolations(host);
  });

  test("action focused", async () => {
    const el = (await mountThemed(
      '<wt-banner tone="error" message="Disk full." action-label="Open Box status"></wt-banner>',
      theme,
    )) as WtBanner;
    await shown(el);
    el.shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!.focus();
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)("wt-banner a11y, panel (%s theme)", (theme) => {
  test("icon, title and action", async () => {
    await shown(
      await mountThemed(
        '<wt-banner variant="panel" tone="error" danger-icon="no-wifi" message="Can\'t reach the box." action-label="Try again" action-variant="secondary"></wt-banner>',
        theme,
      ),
    );
    await expectNoA11yViolations(host);
  });

  test.each(["error", "info", "neutral", "warning"])(
    "floating %s with a focused Close button",
    async (tone) => {
      const el = (await mountThemed(
        `<wt-banner variant="floating-dismissible" tone="${tone}" close-label="Close" message="The device could not be updated."></wt-banner>`,
        theme,
      )) as WtBanner;
      host.style.position = "relative";
      await shown(el);
      el.shadowRoot!.querySelector("wt-icon-button")!.shadowRoot!.querySelector("button")!.focus();
      await expectNoA11yViolations(host);
    },
  );

  test("floating refusal holding a button", async () => {
    const el = (await mountThemed(
      '<wt-banner variant="floating-dismissible" tone="error" holds="parts" close-label="Close"><span slot="message"><span style="display: block">The bill has received €5.00 too much.</span><wt-button style="display: block" variant="secondary">Refund €5.00</wt-button></span></wt-banner>',
      theme,
    )) as WtBanner;
    host.style.position = "relative";
    await shown(el);
    await expectNoA11yViolations(host);
  });
});
