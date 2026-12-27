import { afterEach, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { catalogues } from "../i18n/strings.js";
import { DashboardApi } from "../api/client.js";
import "./cloud-services-screen.js";
import type { CloudServicesScreen } from "./cloud-services-screen.js";
afterEach(cleanupWidgets);

it.each(["en", "es-ES", "ca-ES-valencia"])(
  "shows the whole question before stopping Cloud access on a phone, and moves focus with it (%s)",
  async (locale) => {
    const previous = [window.innerWidth, window.innerHeight] as const;
    const previousLocale = currentLocale();
    onTestFinished(async () => {
      setLocale(previousLocale);
      await page.viewport(...previous);
    });
    setLocale(locale);
    await page.viewport(390, 900);
    const api = new DashboardApi("", async (url) =>
      String(url).endsWith("/status")
        ? Response.json({
            state: "complete",
            code: "",
            configured: true,
            isPrimary: true,
            environment: "production",
            isRemote: locale === "en",
            remoteAccessEnabled: true,
            installation: { state: "active", revision: 1, services: [] },
          })
        : Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    const root = el.shadowRoot!;
    const find = (id: string) => root.querySelector<HTMLElement>(id)!;
    await expect.poll(() => find("#stop-access")).not.toBeNull();
    const more = root.querySelector("wt-disclosure")!;
    more.open = true;
    await more.updateComplete;
    // Stands the button at the foot of the window, where the question has no room below it.
    el.style.display = "block";
    el.style.paddingBlockStart = `${window.innerHeight}px`;
    find("#stop-access").scrollIntoView({ block: "end" });
    expect(find("#stop-access").getBoundingClientRect().bottom).toBeGreaterThan(850);

    find("#stop-access").shadowRoot!.querySelector("button")!.click();
    await expect.poll(() => root.activeElement?.id).toBe("cancel-stop");
    expect(find("#stop-access").checkVisibility()).toBe(true);
    const dialog = find("wt-modal#stop-dialog[open][size=compact]");
    if (locale === "ca-ES-valencia") {
      const words = catalogues[locale]!;
      expect(dialog.getAttribute("heading")).toBe(words["cloud.stop_question"]);
      expect(dialog.getAttribute("heading")).not.toBe(catalogues["ca-ES"]!["cloud.stop_question"]);
      expect(find("#confirm-stop").textContent?.trim()).toBe(words["cloud.stop"]);
    }
    expect(dialog.getAttribute("heading")).toBe(
      locale === "en" ? "Stop Cloud access?" : t("cloud.stop_question"),
    );
    const question = dialog.shadowRoot!.querySelector(".description")!;
    expect(question.textContent?.includes(t("cloud.remote_help"))).toBe(locale === "en");
    const codes = /[^.]*QR[^.]*\./.exec(t("cloud.stop_help_live"))![0].trim();
    if (locale === "en")
      expect(codes).toBe(
        "Remote access, the online menu, printed QR codes and new Cloud backups stop working.",
      );
    const text = document.createTreeWalker(question, NodeFilter.SHOW_TEXT);
    let start = -1;
    while (start < 0 && text.nextNode()) start = text.currentNode.textContent!.indexOf(codes);
    const sentence = document.createRange();
    sentence.setStart(text.currentNode, start);
    sentence.setEnd(text.currentNode, start + codes.length);
    const lines = [...sentence.getClientRects()];
    expect(lines.length).toBeGreaterThan(0);
    const { left, top, bottom, width } = question.getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(0);
    for (const y of [top + 1, bottom - 1, ...lines.map((line) => (line.top + line.bottom) / 2)])
      expect(dialog.shadowRoot!.elementFromPoint(left + width / 2, y)).toBe(question);
    for (const id of ["#cancel-stop", "#confirm-stop"]) {
      const button = find(id).getBoundingClientRect();
      expect(button.top).toBeGreaterThanOrEqual(bottom);
      expect(button.bottom).toBeLessThanOrEqual(window.innerHeight);
    }

    find("#cancel-stop").click();
    await expect.poll(() => root.activeElement?.id).toBe("stop-access");
    expect(root.querySelector("#confirm-stop")).toBeNull();
  },
);

it("uses the same Basque action on the row and in its question", () => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale("eu-ES");
  expect(t("cloud.stop_question")).toBe(t("cloud.stop") + "?");
});
