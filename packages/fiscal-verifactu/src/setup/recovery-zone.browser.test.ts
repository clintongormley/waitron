import axe from "axe-core";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import type { RecoveryHourEntry } from "./recovery-hour.js";
import { FISCAL_SETUP } from "./first-fiscal-screen.js";
import {
  MASTER_KEY,
  binding,
  clock,
  fakeBox,
  instant,
  selection,
} from "../testing/recovery-hour-fixtures.js";

function recovery(savedZone: string) {
  return {
    selection: { ...selection, timeZone: savedZone },
    binding: { ...binding },
    masterKey: MASTER_KEY,
    confirmed: { oldBoxGone: true, soleRecovery: true },
  };
}

const hosts: HTMLElement[] = [];
afterEach(() => hosts.splice(0).forEach((host) => host.remove()));

for (const [zoneIndex, savedZone] of ["Not/A_Zone", " Europe/Madrid", "Europe/Madrid "].entries())
  for (const locale of ["en", "es"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`${locale} ${theme} ${width} saved-zone ${zoneIndex} recovery shows UTC comparison and the current waiting countdown`, async () => {
          const original = [window.innerWidth, window.innerHeight];
          try {
            await page.viewport(width, 1700);
            const host = document.createElement("main");
            hosts.push(host);
            document.body.append(host);
            applyTokens(host);
            host.dataset.theme = theme;
            host.lang = locale;
            host.style.cssText =
              "background:var(--wt-color-surface-raised);color:var(--wt-color-text);font-family:var(--wt-font-family);padding:var(--wt-space-4)";
            const context = recovery(savedZone);
            const el = FISCAL_SETUP.createRecovery!({
              ...context,
              locale,
              prepare: fakeBox(
                [
                  {
                    status: "waiting",
                    targetMs: instant + 1_800_000,
                    remainingMs: 1_800_000,
                    requiresClockConfirmation: false,
                  },
                ],
                { ...clock, usable: clock.usable.filter((r) => r.source !== "internet") },
              ),
            }) as RecoveryHourEntry;
            host.append(el);
            const dialog = () => el.shadowRoot!.querySelector("wt-box-time-dialog")?.shadowRoot;
            const confirm = () =>
              dialog()?.querySelector<HTMLElement>("[data-box-time=yes]") ?? null;
            await vi.waitFor(() => expect(confirm()).not.toBeNull());
            expect(dialog()?.textContent).toContain("12:30:00");
            await userEvent.click(confirm()!);
            await vi.waitFor(() => expect(confirm()).toBeNull());
            expect(el.shadowRoot!.querySelector("[data-test=venue-review]")).toBeNull();
            expect(dialog()).toBeUndefined();
            expect(el.shadowRoot!.textContent).not.toContain("12:30");
            expect(el.shadowRoot!.textContent).not.toContain(savedZone);
            await vi.waitFor(() =>
              expect(
                el.shadowRoot!.querySelector('[data-test="remaining"]')?.textContent?.trim(),
              ).toBe("30:00"),
            );
            expect(context.selection.timeZone).toBe(savedZone);
            expect((await axe.run(host)).violations).toEqual([]);
            expect(host.scrollWidth).toBeLessThanOrEqual(width);
            if (import.meta.env["VITE_RECOVERY_HOUR_LOOK"] === "1")
              await page.screenshot({
                path: `__screenshots__/a696-recovery-zone/${zoneIndex}-${locale}-${theme}-${width}.png`,
                element: host,
              });
            expect(el.readCredentials()).toBeNull();
          } finally {
            await page.viewport(original[0]!, original[1]!);
          }
        });

for (const savedZone of ["Not/A_Zone", " Europe/Madrid", "Europe/Madrid "])
  it(`saved zone ${JSON.stringify(savedZone)}: the automatic clock check shows the times in UTC`, async () => {
    const host = document.createElement("main");
    hosts.push(host);
    document.body.append(host);
    applyTokens(host);
    const el = FISCAL_SETUP.createRecovery!({
      locale: "en",
      ...recovery(savedZone),
      prepare: fakeBox([], {
        ...clock,
        usable: [
          { source: "box", lowerMs: instant, upperMs: instant },
          { source: "browser", lowerMs: instant + 300_000, upperMs: instant + 300_000 },
        ],
        disagreement: true,
      }),
    }) as RecoveryHourEntry;
    host.append(el);
    const dialog = () => el.shadowRoot!.querySelector("wt-box-time-dialog")?.shadowRoot;
    await vi.waitFor(() => expect(dialog()?.querySelectorAll("dd")).toHaveLength(2));
    expect(
      [...dialog()!.querySelectorAll("dd")].map((dd) =>
        dd.textContent?.trim().replace(/\s+/g, " "),
      ),
    ).toEqual(["18 Oct 2026 12:30:00", "18 Oct 2026 12:35:00"]);
  });
