import { page, userEvent } from "vitest/browser";
import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { SetupCloudSignInScreen } from "./cloud-sign-in-screen.js";

afterEach(cleanupWidgets);

for (const theme of ["light", "dark"] as const)
  for (const locale of ["en-GB", "es-ES"] as const)
    for (const width of [390, 1280])
      it(`${locale} ${theme} ${width}: shows accessible sign-in and a retry with Skip`, async () => {
        const previous = { locale: currentLocale(), width: innerWidth, height: innerHeight };
        try {
          setLocale(locale);
          await page.viewport(width, 900);
          const { el, host } = await mountWidget<SetupCloudSignInScreen>(
            "setup-cloud-sign-in-screen",
            {
              start: async () => {
                throw new Error("Cloud did not answer");
              },
            },
            theme,
          );
          if (locale === "en-GB")
            expect(el.shadowRoot!.querySelector("p")?.textContent?.trim()).toBe(
              "Sign in or create an account to connect this box when you save the venue.",
            );
          await expectNoA11yViolations(host);
          const action = (name: string) =>
            el
              .shadowRoot!.querySelector(`[data-test=${name}]`)!
              .shadowRoot!.querySelector("button")!;
          if (import.meta.env.VITE_SETUP_CLOUD_SIGN_IN_LOOK === "1")
            await page.screenshot({
              path: `__screenshots__/setup-cloud-sign-in/${locale}-${theme}-${width}.png`,
            });
          await userEvent.click(action("sign-in"));
          await expect
            .poll(() => el.shadowRoot!.querySelector("[role=alert][data-error]"))
            .not.toBeNull();
          expect(action("sign-in").disabled).toBe(false);
          expect(action("skip").disabled).toBe(false);
          expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
          await expectNoA11yViolations(host);
        } finally {
          setLocale(previous.locale);
          await page.viewport(previous.width, previous.height);
        }
      });

it.each([
  ["en-GB", "Box box-cfac"],
  ["es-ES", "Servidor box-cfac"],
  ["ca-ES", "Servidor box-cfac"],
  ["ca-ES-valencia", "Servidor box-cfac"],
  ["gl-ES", "Servidor box-cfac"],
])("%s: names the box, and draws no line without a name", async (locale, line) => {
  const previous = currentLocale();
  try {
    setLocale(locale);
    const { el } = await mountWidget<SetupCloudSignInScreen>("setup-cloud-sign-in-screen", {
      boxName: "box-cfac",
    });
    const shown = () => el.shadowRoot!.querySelector("[data-test=box-name]");
    expect(shown()?.textContent).toBe(line);
    expect(shown()?.querySelector("strong")?.textContent).toBe("box-cfac");
    el.boxName = undefined;
    await el.updateComplete;
    expect(shown()).toBeNull();
  } finally {
    setLocale(previous);
  }
});
