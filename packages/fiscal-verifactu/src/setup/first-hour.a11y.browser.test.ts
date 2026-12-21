import axe from "axe-core";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement } from "lit";
import { applyTokens } from "@waitron/ui";
import { FISCAL_SETUP } from "./first-fiscal-screen.js";
const hosts: HTMLElement[] = [];
afterEach(() => {
  hosts.splice(0).forEach((h) => h.remove());
});
for (const theme of ["light", "dark"] as const)
  for (const locale of ["en", "es", "ca-ES", "ca-ES-valencia"] as const)
    it(`${theme} ${locale} first-setup controls fit and expose accessible names`, async () => {
      const previous = [innerWidth, innerHeight];
      try {
        for (const width of [390, 1280]) {
          await page.viewport(width, 2200);
          for (const state of ["confirm", "refused", "answered", "second-clock"] as const) {
            const comparing = state === "confirm" || state === "refused" || state === "answered";
            if ((locale === "ca-ES" || locale === "ca-ES-valencia") && !comparing) continue;
            const host = document.createElement("main");
            document.body.append(host);
            hosts.push(host);
            applyTokens(host);
            host.dataset.theme = theme;
            host.lang = locale;
            host.style.cssText =
              "background:var(--wt-color-surface-raised);color:var(--wt-color-text);font-family:var(--wt-font-family);padding:var(--wt-space-4)";
            const instant = Date.parse("2026-10-18T12:30:00Z");
            const mode = state === "answered" ? "refused" : state;
            const parent = FISCAL_SETUP.create({
              locale,
              request: {
                status: "claimed",
                environment: "production",
                venue: {
                  country: "ES",
                  taxId: "B12345674",
                  legalName: "Olivo Restauración SL",
                  seriesCode: "A",
                  fullSeriesCode: "FF",
                  correctiveSeriesCode: "R",
                  name: "Olivo Centro",
                  city: "Las Palmas",
                  fiscalTerritory: "ES-canary",
                  timeZone: "Atlantic/Canary",
                },
              },
              api: {
                beforeSelection: async () => true,
                async preparation(value) {
                  if ((value as { action: string }).action === "clock-challenge")
                    return { id: "challenge" };
                  return {
                    id: "comparison",
                    clock: {
                      usable: [
                        { source: "box", lowerMs: instant, upperMs: instant },
                        ...(mode === "second-clock"
                          ? []
                          : [
                              {
                                source: "browser",
                                lowerMs: instant + (mode === "refused" ? 180000 : 0),
                                upperMs: instant + (mode === "refused" ? 180000 : 0),
                              },
                            ]),
                      ],
                      unavailable: [
                        { source: "internet", result: "unavailable", reason: "tls" },
                        ...(mode === "second-clock"
                          ? [{ source: "browser", result: "unavailable", reason: "same_machine" }]
                          : []),
                      ],
                      secondClock: mode !== "second-clock",
                      disagreement: mode === "refused",
                      rangeBlocked: false,
                      releaseBlocked: false,
                    },
                  };
                },
                async candidates() {
                  throw new Error("unexpected selection");
                },
                async request() {
                  throw new Error("no resume in this fixture");
                },
                async importInput() {},
                async enrol() {},
                async confirm() {},
              },
            }) as LitElement;
            host.append(parent);
            await parent.updateComplete;
            const el = parent.shadowRoot!.querySelector<LitElement>("vf-first-setup-hour")!;
            await el.updateComplete;
            const clock = () => el.shadowRoot!.querySelector("wt-box-time-dialog");
            const choice = (action: string) =>
              clock()?.shadowRoot!.querySelector<HTMLElement>(`[data-box-time=${action}]`);
            if (comparing) await vi.waitFor(() => expect(clock()?.open).toBe(true));
            else
              await vi.waitFor(() =>
                expect(el.shadowRoot!.querySelector("[data-test=clock-wait]")).not.toBeNull(),
              );
            if (state === "answered") {
              await userEvent.click(choice("server")!);
              await vi.waitFor(() => expect(choice("check-again")).toBeTruthy());
            }
            expect((await axe.run(host)).violations).toEqual([]);
            expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
            if (import.meta.env["VITE_FIRST_HOUR_LOOK"] === "1")
              await page.screenshot({
                path: `__screenshots__/first-hour-look/${theme}-${locale}-${width}-${state}.png`,
                element: comparing ? undefined : host,
              });
            host.remove();
          }
        }
      } finally {
        await page.viewport(previous[0]!, previous[1]!);
      }
    }, 120_000);
