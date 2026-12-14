import axe from "axe-core";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { FISCAL_SETUP } from "./first-fiscal-screen.js";
import type { RecoveryHourEntry } from "./recovery-hour.js";
import type { LitElement } from "lit";
import { encodeMasterKeyCode } from "@waitron/shared";

const MASTER_KEY = encodeMasterKeyCode(new Uint8Array(16).fill(7));
const hosts: HTMLElement[] = [];
const observationKey = 'waitron.invoiceEvidence.v1:["B12345674","production","A-0CNNY"]';
afterEach(() => {
  localStorage.removeItem(observationKey);
  hosts.splice(0).forEach((host) => host.remove());
  document.body.style.background = "";
  document.documentElement.style.background = "";
});
for (const theme of ["light", "dark"] as const)
  for (const locale of ["en", "es"] as const)
    it(`${locale} ${theme} recovery hours fit and remain accessible in each state`, async () => {
      const original = [window.innerWidth, window.innerHeight];
      localStorage.setItem(
        observationKey,
        JSON.stringify({
          taxpayerId: "B12345674",
          environment: "production",
          series: "A-0CNNY",
          invoiceNumber: "A-0CNNY/9007199254740993",
          issuedDate: "2026-10-16",
          recordEvidence: "A".repeat(64),
        }),
      );
      try {
        for (const width of [390, 1280]) {
          await page.viewport(width, 2000);
          const host = document.createElement("main");
          hosts.push(host);
          document.body.append(host);
          applyTokens(host);
          host.dataset.theme = theme;
          host.lang = locale;
          host.style.cssText =
            "background:var(--wt-color-surface-raised);color:var(--wt-color-text);font-family:var(--wt-font-family);padding:var(--wt-space-4)";
          document.body.style.background = getComputedStyle(host).backgroundColor;
          document.documentElement.style.background = getComputedStyle(host).backgroundColor;
          const binding = {
            module: "fiscal-verifactu",
            action: "restore",
            eventId: "recovery",
            sourceId: "digest",
            targetNodeId: "node-1",
          };
          const instant = Date.parse("2026-10-18T12:30:00Z");
          for (const state of [
            "empty",
            "invalid",
            "confirm",
            "disagreement",
            "answered",
            "second-clock",
            "waiting",
            "later",
            "in-use",
            "in-use-no-time",
            "selected",
            "refusal",
          ] as const) {
            const differ = state === "disagreement" || state === "answered";
            const clock = {
              usable: [
                { source: "box", lowerMs: instant, upperMs: instant },
                {
                  source: "browser",
                  lowerMs: instant + (differ ? 180_000 : 0),
                  upperMs: instant + (differ ? 180_000 : 0),
                },
              ],
              unavailable: [
                { source: "internet", result: "unavailable", reason: "tls" },
                ...(state === "second-clock"
                  ? [{ source: "browser", result: "unavailable", reason: "same_machine" }]
                  : []),
              ],
              secondClock: state !== "second-clock",
              disagreement: differ,
              releaseBlocked: false,
              rangeBlocked: false,
            };
            const el = FISCAL_SETUP.createRecovery!({
              locale,
              binding,
              selection: {
                sourceId: "selected-copy",
                taxId: "B12345674",
                environment: "production",
                nodeId: "node-1",
                keyName: "Caja principal",
                country: "ES",
                fiscalTerritory: "common",
                timeZone: "Atlantic/Canary",
              },
              prepare: async (request) => {
                const action = (request.proposal as { action: string }).action;
                if (state === "refusal")
                  throw {
                    code: "setup.request_invalid",
                    params: { field: "nodeRecoverySecret" },
                    status: 400,
                  };
                if (action === "clock-challenge") return { id: "challenge" };
                if (action === "compare-clocks")
                  return {
                    id: "comparison",
                    clock:
                      state === "second-clock"
                        ? { ...clock, usable: clock.usable.slice(0, 1) }
                        : clock,
                  };
                if (state === "in-use-no-time")
                  throw { code: "sif.allocation_invalid", params: { reason: "minute_in_use" } };
                if (state === "later" || state === "in-use")
                  throw {
                    code: "sif.allocation_invalid",
                    params: {
                      reason: state === "later" ? "minute_not_later" : "minute_in_use",
                      allowedFromMs: Date.parse("2026-10-18T20:04:00Z"),
                      ...(state === "in-use" ? { remainingMs: 240000, recheckInMs: 90000 } : {}),
                    },
                  };
                return state === "waiting"
                  ? {
                      status: "waiting",
                      targetMs: Date.parse("2026-10-18T13:00:00Z"),
                      remainingMs: 1_800_000,
                    }
                  : {
                      status: "selected",
                      identity: "0CSQW",
                      binding,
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
            }) as RecoveryHourEntry;
            host.append(el);
            await el.updateComplete;
            if (state === "invalid") el.readCredentials();
            else if (state !== "empty") {
              const key = el.shadowRoot!.querySelector<LitElement>("wt-master-key-input")!;
              await key.updateComplete;
              for (const [name, value] of [
                ["master-key", MASTER_KEY.replaceAll(" ", "").toLowerCase()],
              ]) {
                const field = key.shadowRoot!.querySelector<LitElement>(`[name="${name}"]`)!;
                await field.updateComplete;
                const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
                input.value = value!;
                input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
              }
              for (const name of [
                "recovery-old-box-stopped",
                "recovery-sole-operation",
                "recovery-details-confirmed",
              ]) {
                const input = el.shadowRoot!.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
                input.checked = true;
                input.dispatchEvent(new Event("change"));
              }
              const proceed = () =>
                el.shadowRoot!.querySelector("[data-test=compare]") as HTMLElement & {
                  disabled: boolean;
                };
              await vi.waitFor(() => expect(proceed().disabled).toBe(false));
              await userEvent.click(proceed());
              if (state === "refusal")
                await vi.waitFor(() =>
                  expect(
                    (
                      el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & {
                        error: string;
                      }
                    ).error,
                  ).not.toBe(""),
                );
              else
                await vi.waitFor(() =>
                  expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull(),
                );
              if (["waiting", "later", "in-use", "in-use-no-time", "selected"].includes(state)) {
                const confirm = () =>
                  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-time]")!;
                await vi.waitFor(() => expect(confirm()).not.toBeNull());
                await userEvent.click(confirm());
              }
              if (state !== "refusal") {
                const shown: string = {
                  confirm: "[data-test=clock-confirm]",
                  disagreement: "[data-test=clock-refused]",
                  answered: "[data-test=server-correct]",
                  "second-clock": "[data-test=clock-wait]",
                  waiting: "[data-test=remaining]",
                  later: "[data-test=minute-not-later]",
                  "in-use": "[data-test=minute-taken]",
                  "in-use-no-time": "[data-test=minute-in-use]",
                  selected: "[data-test=selected-hour]",
                }[state]!;
                await vi.waitFor(() => expect(el.shadowRoot!.querySelector(shown)).not.toBeNull());
              }
              if (state === "answered") {
                await userEvent.click(
                  el.shadowRoot!.querySelector<HTMLElement>("[data-test=server-correct]")!,
                );
                await vi.waitFor(() =>
                  expect(el.shadowRoot!.querySelector("[data-test=correct-device]")).not.toBeNull(),
                );
              }
            }
            await el.updateComplete;
            expect((await axe.run(host)).violations).toEqual([]);
            expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
            if (
              import.meta.env["VITE_RECOVERY_HOUR_LOOK"] === "1" &&
              (state === "disagreement" || (width === 390 && theme === "light" && locale === "en"))
            )
              await page.screenshot({
                path: `__screenshots__/recovery-hour-look/${theme}-${locale}-${width}-${state}.png`,
                element: host,
              });
            el.remove();
          }
          host.remove();
        }
      } finally {
        await page.viewport(original[0]!, original[1]!);
      }
    });

for (const theme of ["light", "dark"] as const)
  for (const locale of ["en", "es"] as const)
    it(`${locale} ${theme} promotion clocks fit and remain accessible`, async () => {
      const original = [window.innerWidth, window.innerHeight];
      try {
        for (const width of [390, 1280]) {
          await page.viewport(width, 1600);
          for (const state of [
            "empty",
            "selected",
            "continued",
            "starting",
            "confirm",
            "second-clock",
            "disagreement",
            "answered",
            "refused",
          ] as const) {
            const differ = state === "disagreement" || state === "answered";
            const host = document.createElement("main");
            hosts.push(host);
            document.body.append(host);
            applyTokens(host);
            host.dataset.theme = theme;
            host.lang = locale;
            host.style.cssText =
              "background:var(--wt-color-surface-raised);color:var(--wt-color-text);font-family:var(--wt-font-family);padding:var(--wt-space-4)";
            const binding = {
              module: "fiscal-verifactu",
              action: "promote",
              eventId: "handover",
              sourceId: "old-box",
              targetNodeId: "new-box",
            };
            const instant = Date.parse("2026-10-18T12:30:00Z");
            const el = FISCAL_SETUP.createPromotion!({
              locale,
              scenario: "controlled",
              binding,
              timeZone: "America/New_York",
              prepare: async (proposal) => {
                if (state === "refused") throw { code: "password.invalid", params: {} };
                const action = (proposal as { action: string }).action;
                if (action === "clock-challenge") return { id: "challenge" };
                if (action === "compare-clocks")
                  return {
                    id: "compared",
                    clock: {
                      usable: [
                        { source: "box", lowerMs: instant, upperMs: instant },
                        ...(state === "second-clock"
                          ? []
                          : [
                              {
                                source: "browser",
                                lowerMs: instant + (differ ? 180_000 : 0),
                                upperMs: instant + (differ ? 180_000 : 0),
                              },
                            ]),
                      ],
                      unavailable:
                        state === "second-clock"
                          ? [{ source: "browser", result: "unavailable", reason: "same_machine" }]
                          : [],
                      secondClock: state !== "second-clock",
                      disagreement: differ,
                      releaseBlocked: false,
                      rangeBlocked: false,
                    },
                  };
                if (action === "select")
                  return {
                    status: "selected",
                    binding,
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
                throw new Error("unexpected promotion proposal");
              },
            }) as RecoveryHourEntry;
            host.append(el);
            await el.updateComplete;
            const action = (name: string) =>
              el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
                `[data-test="${name}"]`,
              )!;
            if (state !== "empty") {
              const tick = el.shadowRoot!.querySelector<HTMLInputElement>(
                '[name="recovery-details-confirmed"]',
              )!;
              tick.checked = true;
              tick.dispatchEvent(new Event("change"));
              await vi.waitFor(() => expect(action("compare").disabled).toBe(false));
              await userEvent.click(action("compare"));
              if (state === "refused") {
                await vi.waitFor(() =>
                  expect(
                    (
                      el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & {
                        error: string;
                      }
                    ).error.length,
                  ).toBeGreaterThan(0),
                );
              } else {
                if (
                  state === "selected" ||
                  state === "continued" ||
                  state === "starting" ||
                  state === "confirm"
                ) {
                  await vi.waitFor(() => expect(action("confirm-time")).not.toBeNull());
                  if (state !== "confirm") {
                    await userEvent.click(action("confirm-time"));
                    await vi.waitFor(() => expect(action("continue")).not.toBeNull());
                    expect(el.readOperation()).toBeNull();
                  }
                  if (state === "continued" || state === "starting") {
                    el.starting = state === "starting";
                    await userEvent.click(action("continue"));
                    await vi.waitFor(() => expect(el.readOperation()).not.toBeNull());
                  }
                } else if (differ) {
                  await vi.waitFor(() => expect(action("server-correct")).not.toBeNull());
                  if (state === "answered") {
                    await userEvent.click(action("server-correct"));
                    await vi.waitFor(() => expect(action("correct-device")).not.toBeNull());
                  }
                } else
                  await vi.waitFor(() =>
                    expect(el.shadowRoot!.querySelector('[data-test="clock-wait"]')).not.toBeNull(),
                  );
              }
            }
            expect((await axe.run(host)).violations).toEqual([]);
            expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
            expect(el.shadowRoot!.querySelector("wt-master-key-input")).toBeNull();
            el.remove();
            host.remove();
          }
        }
      } finally {
        await page.viewport(original[0]!, original[1]!);
      }
    });

for (const theme of ["light", "dark"] as const)
  for (const locale of ["en", "es"] as const)
    it(`${locale} ${theme} an emergency switch's clock page fits and remains accessible`, async () => {
      const original = [window.innerWidth, window.innerHeight];
      try {
        for (const width of [390, 1280]) {
          await page.viewport(width, 1600);
          for (const state of ["confirm", "disagreement", "answered"] as const) {
            const differ = state !== "confirm";
            const host = document.createElement("main");
            hosts.push(host);
            document.body.append(host);
            applyTokens(host);
            host.dataset.theme = theme;
            host.lang = locale;
            host.style.cssText =
              "background:var(--wt-color-surface-raised);color:var(--wt-color-text);font-family:var(--wt-font-family);padding:var(--wt-space-4)";
            const instant = Date.parse("2026-10-18T12:30:00Z");
            const el = FISCAL_SETUP.createPromotion!({
              locale,
              scenario: "emergency",
              binding: {
                module: "fiscal-verifactu",
                action: "promote",
                eventId: "switch",
                sourceId: "old-box",
                targetNodeId: "new-box",
              },
              timeZone: "Pacific/Chatham",
              prepare: async (proposal) => {
                const action = (proposal as { action: string }).action;
                if (action === "clock-challenge") return { id: "challenge" };
                if (action === "compare-clocks")
                  return {
                    id: "compared",
                    clock: {
                      usable: [
                        { source: "box", lowerMs: instant, upperMs: instant },
                        {
                          source: "browser",
                          lowerMs: instant + (differ ? 180_000 : 0),
                          upperMs: instant + (differ ? 180_000 : 0),
                        },
                      ],
                      unavailable: [
                        { source: "internet", result: "unavailable", reason: "offline" },
                      ],
                      secondClock: true,
                      disagreement: differ,
                      releaseBlocked: false,
                      rangeBlocked: false,
                    },
                  };
                throw new Error("unexpected promotion proposal");
              },
            }) as RecoveryHourEntry;
            host.append(el);
            const action = (name: string) =>
              el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${name}"]`);
            await vi.waitFor(() =>
              expect(action(differ ? "server-correct" : "confirm-time")).not.toBeNull(),
            );
            if (state === "answered") {
              await userEvent.click(action("server-correct")!);
              await vi.waitFor(() => expect(action("correct-device")).not.toBeNull());
            }
            expect(action("clock-heading")).not.toBeNull();
            expect((await axe.run(host)).violations).toEqual([]);
            expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
            el.remove();
            host.remove();
          }
        }
      } finally {
        await page.viewport(original[0]!, original[1]!);
      }
    });

for (const theme of ["light", "dark"] as const)
  for (const locale of ["en", "es"] as const)
    it(`${locale} ${theme} an automatic restore's countdown fits and remains accessible`, async () => {
      const original = [window.innerWidth, window.innerHeight];
      const instant = Date.parse("2026-10-18T12:30:00Z");
      try {
        for (const width of [390, 1280]) {
          await page.viewport(width, 1200);
          const host = document.createElement("main");
          hosts.push(host);
          document.body.append(host);
          applyTokens(host);
          host.dataset.theme = theme;
          host.lang = locale;
          host.style.cssText =
            "background:var(--wt-color-surface-raised);color:var(--wt-color-text);font-family:var(--wt-font-family);padding:var(--wt-space-4)";
          const el = FISCAL_SETUP.createRecovery!({
            locale,
            binding: {
              module: "fiscal-verifactu",
              action: "restore",
              eventId: "recovery",
              sourceId: "digest",
              targetNodeId: "node-1",
            },
            selection: {
              sourceId: "selected-copy",
              taxId: "B12345674",
              environment: "production",
              nodeId: "node-1",
              keyName: "Caja principal",
              country: "ES",
              fiscalTerritory: "common",
              timeZone: "Europe/Madrid",
            },
            masterKey: MASTER_KEY,
            confirmed: { oldBoxGone: true, soleRecovery: true },
            prepare: async (request) => {
              const action = (request.proposal as { action: string }).action;
              if (action === "clock-challenge") return { id: "challenge" };
              if (action === "compare-clocks")
                return {
                  id: "comparison",
                  clock: {
                    usable: ["box", "browser", "internet"].map((source) => ({
                      source,
                      lowerMs: instant,
                      upperMs: instant,
                    })),
                    unavailable: [],
                    secondClock: true,
                    disagreement: false,
                    releaseBlocked: false,
                    rangeBlocked: false,
                  },
                };
              return { status: "waiting", targetMs: instant + 92_000, remainingMs: 92_000 };
            },
          }) as RecoveryHourEntry;
          host.append(el);
          await vi.waitFor(() =>
            expect(el.shadowRoot!.querySelector("[role=timer]")?.textContent?.trim()).toBe("1:32"),
          );
          await el.updateComplete;
          expect((await axe.run(host)).violations).toEqual([]);
          expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
          el.remove();
          host.remove();
        }
      } finally {
        await page.viewport(original[0]!, original[1]!);
      }
    });
