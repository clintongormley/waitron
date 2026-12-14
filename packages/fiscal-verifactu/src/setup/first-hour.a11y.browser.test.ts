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
          for (const state of [
            "review",
            "confirm",
            "refused",
            "answered",
            "second-clock",
            "waiting",
            "later",
            "in-use",
            "in-use-no-time",
            "series",
            "pdf",
          ] as const) {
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
                  if (mode === "in-use-no-time")
                    throw { code: "sif.allocation_invalid", params: { reason: "minute_in_use" } };
                  if (mode === "later" || mode === "in-use")
                    throw {
                      code: "sif.allocation_invalid",
                      params: {
                        reason: mode === "later" ? "minute_not_later" : "minute_in_use",
                        allowedFromMs: instant + 240000,
                        ...(mode === "in-use" ? { remainingMs: 240000, recheckInMs: 90000 } : {}),
                      },
                    };
                  return mode === "waiting"
                    ? { status: "waiting", targetMs: instant + 1800000, remainingMs: 1800000 }
                    : {
                        kind: "waitron-hour-setup",
                        status: "selected",
                        identity: "0CSQW",
                        input: {
                          allocation: {
                            installationIdentity: "0CSQW",
                            series: [
                              { code: "A-0CSQW", purpose: "standard" },
                              { code: "FF-0CSQW", purpose: "full" },
                              { code: "R-0CSQW", purpose: "corrective" },
                              { code: "RF-0CSQW", purpose: "full_corrective" },
                            ],
                          },
                        },
                      };
                },
                async request() {
                  throw new Error("no resume in this fixture");
                },
                async importInput() {},
                async enrol() {},
                async confirm() {},
                async stageNodeKey() {
                  return {
                    stage: { stageId: "stage", nodeId: "node", name: "Caja principal" },
                    masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
                    masterKeyName: "2026-11-23 · QZJV",
                  };
                },
                async registerRecoveryDocument() {},
                async confirmRecoveryDocument() {},
              },
            }) as LitElement;
            host.append(parent);
            await parent.updateComplete;
            const el = parent.shadowRoot!.querySelector<LitElement>("vf-first-setup-hour")!;
            await el.updateComplete;
            const click = async (name: string) => {
              await userEvent.click(
                el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${name}]`)!,
              );
              await el.updateComplete;
            };
            const checked = async () => {
              await userEvent.click(
                el.shadowRoot!.querySelector<HTMLInputElement>(
                  'input[name="setup-details-confirmed"]',
                )!,
              );
            };
            const clock = () => el.shadowRoot!.querySelector("wt-box-time-dialog");
            const choice = (action: string) =>
              clock()?.shadowRoot!.querySelector<HTMLElement>(`[data-box-time=${action}]`);
            const marker = {
              "second-clock": "clock-wait",
              waiting: "remaining",
              later: "minute-not-later",
              "in-use": "minute-taken",
              "in-use-no-time": "minute-in-use",
              series: "prepare-pdf",
              pdf: "prepare-pdf",
            } as const;
            await vi.waitFor(() =>
              expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull(),
            );
            if (state !== "review") {
              await checked();
              if (state === "refused" || state === "answered" || state === "second-clock") {
                await vi.waitFor(() =>
                  expect(
                    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
                      "[data-test=compare]",
                    )?.disabled,
                  ).toBe(false),
                );
                await click("compare");
              }
              if (comparing) await vi.waitFor(() => expect(clock()?.open).toBe(true));
              else {
                if (state !== "second-clock") {
                  await vi.waitFor(() => expect(choice("yes")).toBeTruthy());
                  await userEvent.click(choice("yes")!);
                }
                await vi.waitFor(() =>
                  expect(
                    el.shadowRoot!.querySelector(`[data-test=${marker[state]}]`),
                  ).not.toBeNull(),
                );
              }
            }
            if (state === "answered") {
              await userEvent.click(choice("server")!);
              await vi.waitFor(() => expect(choice("check-again")).toBeTruthy());
            }
            if (state === "pdf") {
              await click("prepare-pdf");
              await vi.waitFor(
                () =>
                  expect(
                    el
                      .shadowRoot!.querySelector("wt-master-key-box")
                      ?.shadowRoot!.querySelector("[data-test=download]") ?? null,
                  ).not.toBeNull(),
                { timeout: 5_000 },
              );
            }
            expect((await axe.run(host)).violations).toEqual([]);
            expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
            if (import.meta.env["VITE_FIRST_HOUR_LOOK"] === "1" && state !== "review")
              await page.screenshot({
                path: `__screenshots__/first-hour-look/${theme}-${locale}-${width}-${state}.png`,
                ...(comparing ? {} : { element: host }),
              });
            host.remove();
          }
        }
      } finally {
        await page.viewport(previous[0]!, previous[1]!);
      }
    }, 120_000);
