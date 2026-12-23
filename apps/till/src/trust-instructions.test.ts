import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "lit";
import { applyTokens } from "@waitron/ui";
import { en, es } from "./i18n/strings.js";
import { basqueRecovery, galicianRecovery } from "./i18n/strings/recovery.js";
import { trustInstructions } from "./trust-instructions.js";

const originalBodyStyle = document.body.style.cssText;
const originalTheme = document.documentElement.getAttribute("data-theme");
const host = document.createElement("div");
document.body.append(host);
afterEach(() => {
  render(null, host);
  document.body.style.cssText = originalBodyStyle;
  if (originalTheme === null) document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", originalTheme);
});

describe("certificate trust instructions", () => {
  it.each([
    { languages: ["es-MX", "en"], locale: "es-ES", strings: es },
    { languages: ["ES-mx", "en"], locale: "es-ES", strings: es },
    { languages: ["en-US", "es"], locale: "en-GB", strings: en },
    { languages: ["fr-FR", "es"], locale: "es-ES", strings: es },
    { languages: ["fr-FR"], locale: "en-GB", strings: en },
    { languages: [], locale: "en-GB", strings: en },
  ])("renders the installed browser language for $languages", ({ languages, locale, strings }) => {
    render(trustInstructions({ hostname: "box.test", languages }), host);
    expect(host.querySelector("h1")?.textContent).toBe(strings["trust.title"]);
    expect(host.textContent).toContain(strings["trust.explanation"]);
    expect(host.querySelector("a")?.textContent).toBe(strings["trust.open_setup"]);
    expect(host.querySelector("main")?.lang).toBe(locale);
    expect(host.querySelector("a")?.href).toBe("http://box.test/setup/trust?app=app");
  });

  it("uses the Valencian wording when the offered list matches a Valencian alias", () => {
    render(
      trustInstructions({
        languages: ["fr-FR", "ca-valencia", "es"],
        supported: ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"],
      }),
      host,
    );
    expect(host.querySelector("main")?.lang).toBe("ca-ES-valencia");
    expect(host.querySelector("h1")?.textContent).toBe("Connecta este dispositiu de manera segura");
  });

  it("uses Basque certificate instructions only when offered", () => {
    const languages = ["eu", "es"];
    render(trustInstructions({ languages }), host);
    expect(host.querySelector("main")?.lang).toBe("es-ES");
    render(trustInstructions({ languages, supported: ["eu-ES", "es-ES"] }), host);
    expect(host.querySelector("main")?.lang).toBe("eu-ES");
    expect(host.querySelector("h1")?.textContent).toBe(basqueRecovery["trust.title"]);
    expect(host.querySelector("p")?.textContent).toBe(basqueRecovery["trust.explanation"]);
    expect(host.querySelector("a")?.textContent).toBe(basqueRecovery["trust.open_setup"]);
  });

  it("renders the Galician certificate instructions when Galician is offered", () => {
    render(
      trustInstructions({
        languages: ["gl", "es"],
        supported: ["en-GB", "es-ES", "gl-ES"],
      }),
      host,
    );
    expect(host.querySelector("main")?.lang).toBe("gl-ES");
    expect(host.querySelector("h1")?.textContent).toBe(galicianRecovery["trust.title"]);
    expect(host.querySelector("p")?.textContent).toBe(galicianRecovery["trust.explanation"]);
    expect(host.querySelector("a")?.textContent).toBe(galicianRecovery["trust.open_setup"]);
  });

  it("says what to do in plain words", () => {
    render(trustInstructions({ hostname: "box.test", languages: ["en"] }), host);
    expect(host.querySelector("h1")?.textContent).toBe("Connect this device securely");
    expect(host.querySelector("p")?.textContent).toBe(
      "Install the box's certificate, then open the till again.",
    );
    expect(host.querySelector("a")?.textContent).toBe("Show me how");
  });

  it("uses browser preferences and the current hostname by default", () => {
    const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["es-MX", "en-US"]);
    try {
      render(trustInstructions(), host);
      expect(host.querySelector("a")?.href).toBe(`http://${location.hostname}/setup/trust?app=app`);
      expect(host.querySelector("h1")?.textContent).toBeTruthy();
      expect(host.querySelector("h1")?.textContent).toBe(es["trust.title"]);
      expect(host.querySelector("main")?.lang).toBe("es-ES");
    } finally {
      languages.mockRestore();
    }
  });

  it.each(["light", "dark"] as const)(
    "keeps both translations readable at phone and desktop widths in %s",
    async (theme) => {
      applyTokens(document.documentElement);
      document.documentElement.setAttribute("data-theme", theme);
      document.body.style.cssText =
        "box-sizing:border-box;height:100dvh;margin:0;background:var(--wt-color-bg);color:var(--wt-color-text);font-family:var(--wt-font-family);font-size:var(--wt-font-size-md)";
      for (const width of [390, 1280]) {
        await page.viewport(width, 800);
        expect(innerWidth).toBe(width);
        document.body.style.padding = width === 390 ? "var(--wt-space-2)" : "var(--wt-space-5)";
        for (const language of ["en", "es"]) {
          render(trustInstructions({ hostname: "box.test", languages: [language] }), host);
          const main = host.querySelector("main")!;
          const link = host.querySelector("a")!;
          expect(main.getBoundingClientRect().width).toBeGreaterThan(250);
          expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
          expect(getComputedStyle(main).color).not.toBe(getComputedStyle(main).backgroundColor);
          expect(link.getBoundingClientRect().height).toBeGreaterThan(0);
          await page.screenshot({
            path: `./__screenshots__/a830-trust/${language}-${theme}-${width}.png`,
          });
        }
      }
      await page.viewport(1280, 800);
    },
  );
});
