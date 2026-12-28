import "./recovery-reset.js";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { RECOVERY_RESET, RESET_BOX } from "@waitron/shared";
it.each([
  ["es-ES", "es"],
  ["ca-ES", "ca"],
  ["ca-ES-valencia", "va"],
  ["gl-ES", "gl"],
  ["eu-ES", "eu"],
] as const)("stops on Enter and submits the %s confirmation as reset", async (locale, lang) => {
  const host = document.createElement("setup-recovery-reset");
  host.lang = locale;
  document.body.append(host);
  const post = vi.fn(async () => Response.json({ reason: "full" }, { status: 409 }));
  vi.stubGlobal("fetch", post);
  try {
    const reset = page.getByRole("button", { name: RESET_BOX[lang]["servers.self_reset"] });
    const field = page.getByRole("textbox");
    await reset.click({ timeout: 1500 });
    await expect.element(page.getByText("*", { exact: true }), { timeout: 1500 }).toBeVisible();
    await field.fill(RESET_BOX[lang]["servers.self_reset_word"]);
    await userEvent.keyboard("{Enter}");
    await expect.element(field).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    await reset.click();
    await field.fill("reset");
    await expect.element(reset).toBeDisabled();
    await field.fill(RESET_BOX[lang]["servers.self_reset_word"]);
    await reset.click();
    expect(post).toHaveBeenCalledWith(
      "/recovery-api/reset",
      expect.objectContaining({
        method: "POST",
        body: new URLSearchParams({ confirmation: "reset" }),
      }),
    );
    await expect.element(field).toHaveValue(RESET_BOX[lang]["servers.self_reset_word"]);
    await expect.element(reset).toBeEnabled();
    await expect
      .element(page.getByText(RECOVERY_RESET[lang].full), { timeout: 1500 })
      .toBeVisible();
  } finally {
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("leaves only the theme menu in the page's header once the reset is accepted", async () => {
  // As `apps/server/src/start-failure-page.ts` draws it.
  document.body.innerHTML = `<main><header class="box-page-header">
    <div class="logo"></div><div class="report"><a href="/?report">Report a problem</a></div>
    <div class="controls"><a href="/legal/declaration">ⓘ</a>
      <details class="menu theme-menu"><summary>Theme</summary></details>
      <nav class="box-languages"><details class="menu"><summary>EN</summary></details></nav>
    </div></header><setup-recovery-reset></setup-recovery-reset></main>`;
  const words = RESET_BOX.en;
  const accepted = Response.json({ ok: true }, { status: 202 });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error()).mockResolvedValueOnce(accepted));
  onTestFinished(() => (document.body.replaceChildren(), void vi.unstubAllGlobals()));
  const reset = page.getByRole("button", { name: words["servers.self_reset"] });
  await reset.click();
  await page.getByRole("textbox").fill(words["servers.self_reset_word"]);
  await reset.click();
  await expect.element(page.getByText(words["servers.self_reset_wait"])).toBeVisible();
  expect(document.querySelectorAll("header :is(a, nav)")).toHaveLength(0);
  expect(document.querySelectorAll("header .theme-menu")).toHaveLength(1);
});
