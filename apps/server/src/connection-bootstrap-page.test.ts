import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { renderTrustPage, type TrustPageInput } from "./trust-page.js";
import { connectionLocale } from "./connection-bootstrap-page.js";
import { CONNECTION_TEXT, CONNECTION_DEVICE_ES } from "./i18n/connection-bootstrap-page.js";
import type { BoxTlsInspection } from "./box-tls-repair.js";
import { DECLARATION_LINK_WORDS } from "./i18n/declaration-page.js";
import { NOT_SET_UP_WORDS } from "./i18n/trust-page.js";
import { DEVICE_HELP, DEVICE_ORDER } from "./trust-page-devices.js";

let browser: Browser | undefined;
beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
});
afterAll(async () => {
  await browser?.close();
});
const retained: BoxTlsInspection = {
  state: "repair-required",
  trust: "retained",
  caAvailable: true,
};
const base: TrustPageInput = {
  reachUrls: ["https://waitron.local:8443", "https://192.168.1.50:8443"],
  httpsUrl: "https://waitron.local:8443",
  caDownloadPath: "/ca.crt",
  caAvailable: true,
  device: "macos",
};
async function open(
  page: Page,
  status = retained,
  reply: (
    request: import("playwright").Request,
  ) => Promise<{ status: number; body: unknown }> = async () => ({
    status: 200,
    body: { ...status, state: "healthy" },
  }),
  extra = {},
) {
  const html = renderTrustPage({ ...base, connection: status, ...extra });
  await page.route("http://waitron.local:8080/**", async (route) => {
    if (route.request().method() === "POST") {
      const answer = await reply(route.request());
      await route.fulfill({ status: answer.status, json: answer.body });
    } else await route.fulfill({ contentType: "text/html", body: html });
  });
  await page.goto("http://waitron.local:8080/setup/connection");
}

it.each([390, 1280])(
  "keeps Check again on the right before and after Stop at %i px",
  async (width) => {
    const page = await browser!.newPage({ viewport: { width, height: 844 } });
    try {
      await open(page);
      const stop = page.locator("#connection-stop");
      const check = page.locator("#connection-check");
      const row = (await check.locator("..").boundingBox())!;
      const right = async () => check.evaluate((button) => button.getBoundingClientRect().right);
      expect((await stop.boundingBox())!.x).toBeCloseTo(row.x, 0);
      expect(await right()).toBeCloseTo(row.x + row.width, 0);
      await stop.click();
      expect(await stop.isHidden()).toBe(true);
      expect(await right()).toBeCloseTo(row.x + row.width, 0);
    } finally {
      await page.close();
    }
  },
);

it("names the changed Android settings in Spanish", () => {
  const { install, removal } = CONNECTION_DEVICE_ES.android;
  const html = renderTrustPage({ ...base, connection: retained, locale: "es", device: "android" });
  expect(html).toContain(
    "Seguridad y privacidad, Más seguridad y privacidad, Cifrado y credenciales",
  );
  expect(install[0]).toContain("No abras el archivo descargado.");
  expect(install[0]).toContain("instalar certificados desde el almacenamiento");
  expect(install[1]).toContain("elige instalarlo de todos modos");
  expect(removal.join(" ")).toContain("Credenciales de confianza, Usuario");
  expect(removal.join(" ")).toContain("los certificados de confianza y, después, Usuario");
  expect(removal.join(" ")).not.toContain("Credenciales de usuario");
});

it.each([
  ["en", "choose Keep or Download", "delete the old waitron-ca.crt"],
  ["es", "elige conservar o descargar", "elimina el waitron-ca.crt antiguo"],
] as const)("says on the %s page what to do about the download", (locale, choose, remove) => {
  const html = renderTrustPage({ ...base, connection: retained, locale });
  expect(html).toMatch(new RegExp(`<p class="note">[^<]*${choose}[^<]*${remove}`));
});

it.each(["en", "es"] as const)("links the declaration at the foot of the %s page", (locale) => {
  const html = renderTrustPage({ ...base, connection: retained, locale });
  expect(html).toContain(
    `<p class="note"><a href="/legal/declaration" lang="es">${DECLARATION_LINK_WORDS.title}</a></p>\n</main>`,
  );
});

it.each(["en", "es"] as const)(
  "warns a box not set up yet in the %s page's language, before its download button",
  (locale) => {
    const other = locale === "en" ? "es" : "en";
    const html = renderTrustPage({ ...base, connection: retained, locale, notSetUp: true });
    const download = html.slice(
      html.indexOf('<div id="connection-download"'),
      html.indexOf('<div id="connection-help"'),
    );
    const warning = `<p class="warning-words">${NOT_SET_UP_WORDS[locale]}</p>`;
    expect(download).toContain(warning);
    expect(download.indexOf(warning)).toBeLessThan(download.indexOf('id="connection-certificate"'));
    expect(html).not.toContain(NOT_SET_UP_WORDS[other]);
    for (const notSetUp of [undefined, false]) {
      const plain = renderTrustPage({ ...base, connection: retained, locale, notSetUp });
      expect(plain).not.toContain(NOT_SET_UP_WORDS[locale]);
    }
  },
);

it("fits the language links inside the shared card header on a phone", async () => {
  const page = await browser!.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await open(page, retained, undefined, { locale: "es" });
    const header = page.locator("main > header.box-page-header");
    expect(await header.getByRole("img", { name: "Waitron" }).count()).toBe(1);
    expect(await header.getByRole("link", { name: "English" }).getAttribute("href")).toBe(
      "?lang=en",
    );
    expect(await header.getByRole("link", { name: "Español" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(await page.locator("main").evaluate((card) => card.getBoundingClientRect().width)).toBe(
      374,
    );
  } finally {
    await page.close();
  }
});

it("repairs by a credential-free empty request and keeps the retained certificate instructions", async () => {
  const page = await browser!.newPage();
  try {
    const calls: import("playwright").Request[] = [];
    await page
      .context()
      .addCookies([{ name: "private", value: "owner", url: "http://waitron.local:8080" }]);
    await open(page, retained, async (request) => {
      calls.push(request);
      return { status: 200, body: { ...retained, state: "healthy" } };
    });
    expect(await page.locator("#connection-repair").count()).toBe(1);
    await page.locator("#connection-repair").press("Enter");
    await expect
      .poll(() => page.locator("#connection-status").textContent())
      .toBe("Certificate ready.");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url()).toBe("http://waitron.local:8080/setup-api/connection/repair");
    expect(calls[0]!.postData()).toBeNull();
    expect(calls[0]!.headers()).not.toHaveProperty("cookie");
    expect(calls[0]!.headers()).not.toHaveProperty("authorization");
    expect(await page.locator("#connection-repair").isVisible()).toBe(false);
    expect(
      await page
        .locator("#connection-certificate")
        .evaluate((link) => getComputedStyle(link).backgroundColor),
    ).toBe("rgb(0, 115, 146)");
    expect(await page.locator("#connection-continue").isVisible()).toBe(true);
    expect(await page.locator("#connection-continue").getAttribute("href")).toBe(base.httpsUrl);
    expect(await page.locator("#trust-retained").isVisible()).toBe(true);
    expect(await page.locator("#trust-new").isVisible()).toBe(false);
    expect(await page.locator("input,form,textarea,select").count()).toBe(0);
  } finally {
    await page.close();
  }
});

it.each([403, 503])(
  "a %s refusal stays retryable and never displays server details",
  async (status) => {
    const page = await browser!.newPage();
    try {
      let attempts = 0;
      await open(page, retained, async () =>
        ++attempts === 1
          ? { status, body: { error: "private filesystem details" } }
          : { status: 200, body: { ...retained, state: "healthy" } },
      );
      expect(await page.locator("#connection-repair").count()).toBe(1);
      await page.locator("#connection-repair").click();
      await expect
        .poll(() => page.locator("#connection-error").textContent())
        .toBe(
          "The connection could not be set up. This page cannot fix every certificate problem.",
        );
      expect(await page.locator("body").textContent()).not.toContain("private filesystem details");
      expect(await page.locator("#connection-repair").isEnabled()).toBe(true);
      await page.locator("#connection-repair").click();
      await expect
        .poll(() => page.locator("#connection-status").textContent())
        .toBe("Certificate ready.");
      expect(attempts).toBe(2);
      expect(await page.locator("#connection-error").count()).toBe(0);
    } finally {
      await page.close();
    }
  },
);

it("holds the action while its request is pending then explains a new trust installation", async () => {
  const page = await browser!.newPage();
  let release: () => void = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await open(
      page,
      { state: "repair-required", trust: "new-required", caAvailable: false },
      async () => {
        await pending;
        return {
          status: 200,
          body: {
            state: "healthy",
            trust: "new-required",
            caAvailable: true,
            fingerprint: "AA:BB",
            certificateName: "Waitron box 2026-11-26 0123456789ab",
            previousCertificate: {
              name: "waitron-setup-ca",
              fingerprint: "CC:DD",
              thumbprint: "ABCD",
            },
          },
        };
      },
    );
    expect(await page.locator("#connection-repair").count()).toBe(1);
    await page.locator("#connection-repair").click();
    await expect.poll(() => page.locator("#connection-repair").isDisabled()).toBe(true);
    expect(await page.locator("#connection-status").textContent()).toBe(
      "Setting up the connection…",
    );
    expect(await page.locator("#connection-continue").isVisible()).toBe(false);
    release();
    await expect.poll(() => page.locator("#connection-continue").isVisible()).toBe(true);
    expect(await page.locator("#trust-new").isVisible()).toBe(true);
    expect(await page.locator("#trust-retained").isVisible()).toBe(false);
    expect(await page.locator("#connection-download").isVisible()).toBe(true);
    expect(
      await page
        .locator("#connection-continue")
        .evaluate((link) => getComputedStyle(link).backgroundColor),
    ).toBe("rgb(255, 255, 255)");
    expect(await page.locator("#connection-fingerprint").textContent()).toBe("AA:BB");
    expect(await page.locator("#connection-download").textContent()).toContain(
      "Waitron box 2026-11-26 0123456789ab",
    );
    const removal = page.locator('[data-device="macos"] [data-removal]');
    expect(await removal.isVisible()).toBe(true);
    expect(await removal.textContent()).toContain("waitron-setup-ca");
    expect(await removal.textContent()).toContain("CC:DD");
    expect(await removal.textContent()).toContain(
      "For a spare, wait until it has been reset and rejoined.",
    );
  } finally {
    release();
    await page.close();
  }
});

it("does not call a nonhealthy reply a completed connection", async () => {
  const page = await browser!.newPage();
  try {
    await open(page, retained, async () => ({
      status: 200,
      body: { state: "refused", trust: "retained", caAvailable: false },
    }));
    expect(await page.locator("#connection-repair").count()).toBe(1);
    await page.locator("#connection-repair").click();
    await expect
      .poll(() => page.locator("#connection-error").textContent())
      .toBe("The connection could not be set up. This page cannot fix every certificate problem.");
    expect(await page.locator("#connection-continue").isVisible()).toBe(false);
    expect(await page.locator("#connection-repair").isEnabled()).toBe(true);
  } finally {
    await page.close();
  }
});

it.each([
  [undefined, "en"],
  ["fr-FR", "en"],
  ["en;q=0.4,es-ES;q=0.9", "es"],
  ["es;q=0,en-GB;q=0.8", "en"],
  ["es-ES", "es"],
])("uses installed-language preferences for %s", (header, want) => {
  expect(connectionLocale(header)).toBe(want);
});

it("keeps a public certificate download across repair and explicitly reconnects before offering HTTPS", async () => {
  const page = await browser!.newPage();
  const publicPem =
    "-----BEGIN CERTIFICATE-----\nSYNTHETIC-PUBLIC-CERTIFICATE\n-----END CERTIFICATE-----\n";
  const calls: import("playwright").Request[] = [];
  try {
    await open(page, retained, async (request) => {
      calls.push(request);
      return {
        status: 200,
        body: request.url().endsWith("/continue")
          ? { restarting: true }
          : {
              ...retained,
              state: "healthy",
              caCertificate: publicPem,
              continuationRequired: true,
            },
      };
    });
    await page.locator("#connection-repair").click();
    await expect.poll(() => page.locator("#connection-reconnect").count()).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url()).toBe("http://waitron.local:8080/setup-api/connection/repair");
    expect(await page.locator("#connection-continue").isVisible()).toBe(false);
    expect(await page.locator("#connection-status").textContent()).toBe(
      "Certificate ready. Follow the instructions, then reconnect.",
    );
    expect(await page.locator("#connection-certificate").getAttribute("href")).toMatch(/^blob:/);
    const downloadBox = await page.locator("#connection-certificate").boundingBox();
    const reconnectBox = await page.locator("#connection-reconnect").boundingBox();
    expect(downloadBox!.y).toBeLessThan(reconnectBox!.y);
    const saved = page.waitForEvent("download");
    await page.locator("#connection-certificate").click();
    const download = await saved;
    expect(await readFile((await download.path())!, "utf8")).toBe(publicPem);
    await page.locator("#connection-reconnect").click();
    await expect.poll(() => page.locator("#connection-continue").isVisible()).toBe(true);
    expect(calls).toHaveLength(2);
    expect(
      await page
        .locator("#connection-continue")
        .evaluate((link) => getComputedStyle(link).backgroundColor),
    ).toBe("rgb(0, 115, 146)");
    expect(calls[1]!.url()).toBe("http://waitron.local:8080/setup-api/connection/continue");
    expect(calls[1]!.postData()).toBeNull();
    expect(calls[1]!.headers()).not.toHaveProperty("cookie");
    expect(await page.locator("#connection-continue").getAttribute("target")).toBe("_blank");
    expect(await page.locator("#connection-continue").getAttribute("rel")).toBe(
      "noopener noreferrer",
    );
  } finally {
    await page.close();
  }
});

it("keeps a refusal with Repair and then Reconnect after it moves below certificate help", async () => {
  const page = await browser!.newPage();
  let attempts = 0;
  try {
    await open(page, retained, async () =>
      ++attempts === 2
        ? { status: 200, body: { ...retained, state: "healthy", continuationRequired: true } }
        : { status: 503, body: {} },
    );
    for (const action of ["repair", "reconnect"]) {
      const button = page.locator(`#connection-${action}`);
      expect(await page.locator('[role="alert"]').count()).toBe(0);
      await button.click();
      await expect
        .poll(() => page.getByRole("alert").allTextContents())
        .toEqual([CONNECTION_TEXT.en.failed]);
      expect.soft(await page.locator(`.form-message + #connection-${action}`).count()).toBe(1);
      expect.soft(await page.locator('[role="alert"] [data-danger-icon]').isVisible()).toBe(true);
      const above = page.locator(action === "repair" ? "#connection-status" : "#connection-help");
      const content = (await above.boundingBox())!;
      const line = (await page.getByRole("alert").boundingBox())!;
      expect(line.y - content.y - content.height).toBe(16);
      expect((await button.boundingBox())!.y - line.y - line.height).toBe(12);
      if (action === "repair") {
        await button.click();
        await page.locator("#connection-reconnect").waitFor();
      }
    }
    await page.locator("#connection-stop").click();
    expect(await page.locator('[role="alert"]').count()).toBe(0);
  } finally {
    await page.close();
  }
});

it("a reloaded healthy bootstrap retains its public certificate before reconnect", async () => {
  const page = await browser!.newPage();
  try {
    await open(page, { ...retained, state: "healthy" }, undefined, {
      connection: { ...retained, state: "healthy", continuationRequired: true },
      caCertificate: "public-certificate-on-reload",
    });
    expect(await page.locator("#connection-repair").count()).toBe(0);
    expect(await page.locator("#connection-reconnect").count()).toBe(1);
    expect(await page.locator("#connection-certificate").getAttribute("href")).toMatch(/^blob:/);
    expect(await page.locator("#connection-continue").isVisible()).toBe(false);
  } finally {
    await page.close();
  }
});

it.each(["en", "es"] as const)(
  "a refused layout explains the repair limit before and after another refusal (%s)",
  async (locale) => {
    const page = await browser!.newPage();
    try {
      const guidance =
        locale === "en"
          ? "The connection could not be set up. This page cannot fix every certificate problem."
          : CONNECTION_TEXT.es.failed;
      await open(
        page,
        { state: "refused", trust: "retained", caAvailable: false },
        async () => ({ status: 503, body: { error: "private filesystem details" } }),
        { locale },
      );
      expect(await page.locator("#connection-status").textContent()).toBe(guidance);
      expect(await page.locator("#connection-continue").isVisible()).toBe(false);
      await page.locator("#connection-repair").click();
      await expect.poll(() => page.locator("#connection-error").textContent()).toBe(guidance);
      expect(await page.locator("#connection-repair").isEnabled()).toBe(true);
      expect(await page.locator("#connection-repair").isVisible()).toBe(true);
      expect(await page.locator("#connection-continue").isVisible()).toBe(false);
      expect(await page.locator("body").textContent()).not.toContain("private filesystem details");
      expect(await page.locator("input,form,textarea,select").count()).toBe(0);
    } finally {
      await page.close();
    }
  },
);

it.each(["en", "es"] as const)(
  "a refused repair can be stopped and checked again without another repair (%s)",
  async (locale) => {
    const page = await browser!.newPage();
    try {
      let writes = 0;
      await open(
        page,
        { state: "refused", trust: "retained", caAvailable: false },
        async () => {
          writes++;
          return { status: 503, body: { error: "private filesystem details" } };
        },
        { locale },
      );
      await page.goto(`http://waitron.local:8080/setup/connection?lang=${locale}`);
      await page.locator("#connection-repair").click();
      await expect
        .poll(() => page.locator("#connection-error").textContent())
        .toBe(CONNECTION_TEXT[locale].failed);
      expect(await page.locator("#connection-choice-help").isVisible()).toBe(true);
      expect(await page.locator("#connection-check").count()).toBe(1);
      expect(await page.locator("#connection-stop").count()).toBe(1);
      await page.locator("#connection-stop").press("Enter");
      expect(await page.locator("#connection-work").isVisible()).toBe(false);
      expect(await page.locator("#connection-error").count()).toBe(0);
      expect(await page.locator("#connection-status").textContent()).toBe(
        locale === "en"
          ? "Stopped. You can close this tab, or check the connection again."
          : CONNECTION_TEXT.es.stopped,
      );
      expect(
        await page
          .locator("#connection-status")
          .evaluate((node) => node === document.activeElement),
      ).toBe(true);
      const outline = await page.locator("#connection-status").evaluate((node) => {
        const style = getComputedStyle(node);
        return [style.outlineWidth, style.outlineStyle];
      });
      expect(outline).toEqual(["2px", "solid"]);
      expect(writes).toBe(1);
      const rechecks: import("playwright").Request[] = [];
      await page.unroute("http://waitron.local:8080/**");
      await page.route("http://waitron.local:8080/**", async (route) => {
        rechecks.push(route.request());
        await route.fulfill({
          contentType: "text/html",
          body: renderTrustPage({
            ...base,
            locale,
            connection: { ...retained, state: "healthy" },
          }),
        });
      });
      await Promise.all([page.waitForEvent("load"), page.locator("#connection-check").click()]);
      expect(new URL(page.url()).searchParams.get("lang")).toBe(locale);
      expect(await page.locator("#connection-work").isVisible()).toBe(true);
      expect(await page.locator("#connection-status").textContent()).toBe(
        locale === "en" ? "Certificate ready." : CONNECTION_TEXT.es.ready,
      );
      expect(
        rechecks.filter((request) => new URL(request.url()).pathname === "/setup/connection"),
      ).toHaveLength(1);
      expect(rechecks.map((request) => request.method())).not.toContain("POST");
      expect(writes).toBe(1);
      expect(await page.locator("input,form,textarea,select").count()).toBe(0);
    } finally {
      await page.close();
    }
  },
);

it.each(["en", "es"] as const)(
  "a separately supplied certificate offers address checking and a local stop (%s)",
  async (locale) => {
    const page = await browser!.newPage();
    try {
      let writes = 0;
      await open(
        page,
        retained,
        async () => {
          writes++;
          return { status: 403, body: { error: "private" } };
        },
        { locale, connection: { ...retained, repairAllowed: false } },
      );
      expect(await page.locator("#connection-status").textContent()).toBe(
        locale === "en"
          ? "This box uses a separately installed certificate that this page cannot replace."
          : CONNECTION_TEXT.es.operator,
      );
      if (locale === "es") {
        expect(await page.locator("#connection-status").textContent()).toBe(
          "Este servidor usa un certificado instalado por separado que esta página no puede sustituir.",
        );
      }
      expect(await page.locator("#connection-repair").count()).toBe(0);
      expect(await page.locator("#connection-continue").isVisible()).toBe(true);
      expect(await page.locator("#connection-continue").getAttribute("href")).toBe(base.httpsUrl);
      expect(
        await page
          .locator("#connection-continue")
          .evaluate((link) => getComputedStyle(link).backgroundColor),
      ).toBe("rgb(0, 115, 146)");
      expect(await page.locator("#connection-stop").count()).toBe(1);
      await page.locator("#connection-stop").click();
      expect(await page.locator("#connection-continue").isVisible()).toBe(false);
      expect(await page.locator("#connection-check").isEnabled()).toBe(true);
      expect(writes).toBe(0);
      expect(await page.locator("input,form,textarea,select").count()).toBe(0);
    } finally {
      await page.close();
    }
  },
);

it.each([
  ["en", "repair-required", false],
  ["es", "repair-required", false],
  ["en", "healthy", true],
] as const)(
  "a spare box's repair is explained as a restart, not offered (%s, %s)",
  async (locale, state, continuationRequired) => {
    const page = await browser!.newPage();
    try {
      let writes = 0;
      const status = { ...retained, state, continuationRequired, serverOnly: true };
      await open(
        page,
        status,
        async () => {
          writes++;
          return { status: 403, body: { error: "connection.refused" } };
        },
        { locale, connection: status },
      );
      expect(await page.locator("#connection-status").textContent()).toBe(
        locale === "en"
          ? "This page cannot repair a spare box’s secure connection. Switch the spare box off and on: as it starts, it renews a certificate that no longer matches its name or address."
          : CONNECTION_TEXT.es.serverOnly,
      );
      expect(await page.locator("#connection-repair, #connection-reconnect").count()).toBe(0);
      expect(await page.locator("#connection-certificate").isVisible()).toBe(true);
      expect(await page.locator("#connection-check").isVisible()).toBe(true);
      expect(await page.locator("#connection-stop").isVisible()).toBe(true);
      expect(writes).toBe(0);
    } finally {
      await page.close();
    }
  },
);

it.each(["repair", "reconnect"] as const)(
  "waits for a pending %s before allowing check or stop",
  async (action) => {
    const page = await browser!.newPage();
    let release: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await open(
        page,
        retained,
        async () => {
          await pending;
          return { status: 503, body: { error: "private" } };
        },
        action === "reconnect"
          ? { connection: { ...retained, state: "healthy", continuationRequired: true } }
          : {},
      );
      expect(await page.locator("#connection-check").count()).toBe(1);
      expect(await page.locator("#connection-stop").count()).toBe(1);
      const actionButton = page.locator(`#connection-${action}`);
      await actionButton.click();
      await expect.poll(() => actionButton.isDisabled()).toBe(true);
      expect(await page.locator("#connection-check").isDisabled()).toBe(true);
      expect(await page.locator("#connection-stop").isDisabled()).toBe(true);
      release();
      await expect
        .poll(() => page.locator("#connection-error").textContent())
        .toBe(CONNECTION_TEXT.en.failed);
      expect(await page.locator("#connection-check").isEnabled()).toBe(true);
      expect(await page.locator("#connection-stop").isEnabled()).toBe(true);
    } finally {
      release();
      await page.close();
    }
  },
);

it.each(["en", "es"] as const)(
  "certificate installation help offers a venue-device alternative to restricted import (%s)",
  async (locale) => {
    const page = await browser!.newPage();
    try {
      await open(page, { ...retained, state: "healthy" }, undefined, { locale, device: "linux" });
      const help = await page.locator("#connection-help").textContent();
      expect(help).not.toMatch(/ask (them|your administrator)/);
      expect(help).toContain(
        locale === "en"
          ? "If this device blocks certificate installation, use a venue device that allows it."
          : CONNECTION_TEXT.es.managed,
      );
      for (const device of ["linux", "chromeos"] as const) {
        const summary =
          locale === "en"
            ? device === "linux"
              ? "Linux — Chrome, Chromium and Edge"
              : "ChromeOS — Chrome"
            : CONNECTION_DEVICE_ES[device].summary;
        const detail = page
          .locator("details")
          .filter({ has: page.getByText(summary, { exact: true }) });
        expect(await detail.textContent()).toContain(
          locale === "en"
            ? "If importing or removing is blocked, use a venue device that permits it."
            : CONNECTION_TEXT.es.managed,
        );
      }
      expect(await page.locator("#connection-certificate").getAttribute("download")).toBe(
        "waitron-ca.crt",
      );
    } finally {
      await page.close();
    }
  },
);

const TOUCH: BrowserContextOptions = { hasTouch: true, isMobile: true };
const DESKTOP: BrowserContextOptions = { hasTouch: false, isMobile: false };

async function expectHelpOpenedFor(
  options: BrowserContextOptions,
  guessed: TrustPageInput["device"],
  opened: TrustPageInput["device"],
  extra: {
    locale?: "en" | "es";
    maxTouchPoints?: number;
    coarse?: boolean;
  } = {},
): Promise<void> {
  const { locale = "en", maxTouchPoints, coarse } = extra;
  const context = await browser!.newContext(options);
  try {
    if (maxTouchPoints !== undefined)
      await context.addInitScript(
        (points) => Object.defineProperty(navigator, "maxTouchPoints", { get: () => points }),
        maxTouchPoints,
      );
    const page = await context.newPage();
    await open(page, retained, undefined, { locale, device: guessed });
    if (maxTouchPoints !== undefined)
      expect(await page.evaluate("navigator.maxTouchPoints")).toBe(maxTouchPoints);
    if (coarse !== undefined)
      expect(await page.evaluate("matchMedia('(pointer: coarse)').matches")).toBe(coarse);
    const help = locale === "es" ? CONNECTION_DEVICE_ES : DEVICE_HELP;
    const order =
      opened === "unknown"
        ? DEVICE_ORDER
        : [opened, ...DEVICE_ORDER.filter((device) => device !== opened)];
    expect(
      await page
        .locator("#connection-help .device-guides > details")
        .evaluateAll((nodes) =>
          nodes.map((node) => [
            node.querySelector("summary")!.textContent,
            node.hasAttribute("open"),
          ]),
        ),
    ).toEqual(order.map((device) => [help[device].summary, device === opened]));
  } finally {
    await context.close();
  }
}

it.each(["en", "es"] as const)(
  "opens Android's steps first on a touch device guessed as Linux (%s)",
  (locale) => expectHelpOpenedFor(TOUCH, "linux", "android", { locale, coarse: true }),
);

it.each(["en", "es"] as const)("opens a Linux PC's own steps first (%s)", (locale) =>
  expectHelpOpenedFor(DESKTOP, "linux", "linux", { locale, coarse: false }),
);

it("leaves the Linux steps first when the page's script cannot run", () =>
  expectHelpOpenedFor({ ...TOUCH, javaScriptEnabled: false }, "linux", "linux"));

it("leaves a Linux laptop with a touchscreen and a mouse its own steps first", () =>
  expectHelpOpenedFor(DESKTOP, "linux", "linux", { maxTouchPoints: 10, coarse: false }));

it("leaves a coarse pointer with no touchscreen the Linux steps first", () =>
  expectHelpOpenedFor(TOUCH, "linux", "linux", { maxTouchPoints: 0, coarse: true }));

it.each(["firefox-linux", "macos", "unknown"] as const)(
  "leaves a touch device guessed as %s the order that guess gives",
  (device) => expectHelpOpenedFor(TOUCH, device, device, { coarse: true }),
);

it.each(["en", "es"] as const)(
  "without JavaScript, connection choices explain how to enable them (%s)",
  async (locale) => {
    const page = await browser!.newPage({ javaScriptEnabled: false });
    try {
      await open(page, retained, undefined, { locale });
      expect(await page.locator("button:visible").count()).toBe(0);
      expect(await page.locator("noscript").textContent()).toBe(
        locale === "en"
          ? "Enable JavaScript in your browser, then reload this page to use these choices."
          : CONNECTION_TEXT.es.javascript,
      );
    } finally {
      await page.close();
    }
  },
);

async function themeInks(page: Page) {
  return page.evaluate(() => ({
    teal: getComputedStyle(document.querySelector(".wt-logo-teal")!).fill,
    ink: getComputedStyle(document.querySelector(".wt-logo-ink")!).fill,
    action: getComputedStyle(document.querySelector(".box-button:not(.secondary, [hidden])")!)
      .backgroundColor,
  }));
}

it.each([false, true])(
  "saved theme paints the page and logo against the device, connection=%s",
  async (connection) => {
    for (const [saved, device, inks] of [
      [
        "light",
        "dark",
        { teal: "rgb(0, 115, 146)", ink: "rgb(35, 31, 32)", action: "rgb(0, 115, 146)" },
      ],
      [
        "dark",
        "light",
        { teal: "rgb(0, 115, 146)", ink: "rgb(236, 238, 242)", action: "rgb(113, 207, 235)" },
      ],
    ] as const) {
      const context = await browser!.newContext({ colorScheme: device });
      try {
        await context.addInitScript(
          (choice) => localStorage.setItem("waitron-theme", choice),
          saved,
        );
        const page = await context.newPage();
        await open(page, retained, undefined, connection ? {} : { connection: undefined });
        expect(await themeInks(page)).toEqual(inks);
      } finally {
        await context.close();
      }
    }
  },
);

it.each(["missing", "invalid", "blocked"])(
  "%s storage leaves the device in charge",
  async (storage) => {
    const context = await browser!.newContext({ colorScheme: "dark" });
    try {
      await context.addInitScript((mode) => {
        if (mode === "invalid") localStorage.setItem("waitron-theme", "sepia");
        if (mode === "blocked")
          Object.defineProperty(window, "localStorage", {
            get() {
              throw new DOMException("Blocked", "SecurityError");
            },
          });
      }, storage);
      const page = await context.newPage();
      await open(page);
      expect(await themeInks(page)).toEqual({
        teal: "rgb(0, 115, 146)",
        ink: "rgb(236, 238, 242)",
        action: "rgb(113, 207, 235)",
      });
      await page.emulateMedia({ colorScheme: "light" });
      expect(await themeInks(page)).toEqual({
        teal: "rgb(0, 115, 146)",
        ink: "rgb(35, 31, 32)",
        action: "rgb(0, 115, 146)",
      });
    } finally {
      await context.close();
    }
  },
);

it("without JavaScript certificate help keeps readable device inks and instructions", async () => {
  const context = await browser!.newContext({
    colorScheme: "dark",
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  try {
    const page = await context.newPage();
    await open(page, retained, undefined, { connection: undefined });
    expect(await page.getByRole("link", { name: "Download the certificate" }).isVisible()).toBe(
      true,
    );
    const instructions = page.getByText("Your browser may ask you to confirm the download", {
      exact: false,
    });
    expect(await instructions.evaluate((node) => getComputedStyle(node).fontSize)).toBe("14px");
    expect(await page.locator(".wt-logo-ink").evaluate((word) => getComputedStyle(word).fill)).toBe(
      "rgb(236, 238, 242)",
    );
  } finally {
    await context.close();
  }
});

it("keeps Basque out of public connection language detection", () => {
  expect(connectionLocale("eu-ES, es;q=0.9")).toBe("es");
  expect(connectionLocale("eu-ES")).toBe("en");
});
