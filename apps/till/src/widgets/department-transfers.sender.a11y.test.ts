import { slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget, expectNoA11yViolations } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { TillApi } from "../api/client.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { TillDepartmentTransfers } from "./department-transfers.js";
afterEach(cleanupWidgets);
for (const locale of ["en-GB", "es-ES", "gl-ES"])
  for (const theme of ["light", "dark"] as const)
    for (const width of [390, 1280]) {
      it(`sender controls render accessibly in ${locale} ${theme} at ${width}`, async () => {
        const previous = currentLocale();
        await page.viewport(width, 900);
        try {
          setLocale(locale);
          const request: DepartmentTransfer = {
            id: "sent-one",
            tabId: "tab-one",
            sourceDepartmentId: "deli",
            destinationDepartmentId: "restaurant",
            senderId: "ana",
            resolvedBy: null,
            destinationZoneId: null,
            status: "pending",
            reason: null,
            createdAt: new Date(Date.now() - 240_000).toISOString(),
            resolvedAt: null,
            revision: 0,
            summary: {
              orderNumber: 11,
              tabLabel: "Marta",
              sourceDepartmentName: "Bar",
              destinationDepartmentName: "Restaurant",
            },
          };
          const json = (value: unknown, status = 200) =>
            new Response(JSON.stringify(value), {
              status,
              headers: { "content-type": "application/json" },
            });
          const { el, host } = await mountWidget<TillDepartmentTransfers>(
            "till-department-transfers",
            {
              api: new TillApi("", async (_, init) =>
                init?.method === "POST"
                  ? json(
                      {
                        error: {
                          code: "management.request_invalid",
                          params: { field: "destinationDepartmentId" },
                        },
                      },
                      409,
                    )
                  : json({
                      destinations: [
                        {
                          id: "restaurant",
                          name: locale === "en-GB" ? "Restaurant" : "Restaurante",
                        },
                      ],
                    }),
              ),
              open: true,
              currentTabId: "tab-one",
              currentTabLabel: locale === "en-GB" ? "Tab 12 — Lunch" : "Cuenta 12 — Almuerzo",
              snapshot: {
                incoming: [],
                sent: [],
                notifications: [],
                receivingAllowed: false,
                error: undefined,
              },
            },
            theme,
          );
          const row = () => el.shadowRoot!.querySelector("wt-menu-row");
          await vi.waitFor(() =>
            expect(row()?.label).toBe(
              t("department_transfer.ask").replace(
                "{department}",
                locale === "en-GB" ? "Restaurant" : "Restaurante",
              ),
            ),
          );
          await expectNoA11yViolations(host);
          await new Promise((resolve) => setTimeout(resolve, 410));
          row()!.shadowRoot!.querySelector("button")!.click();
          await vi.waitFor(() =>
            expect(el.shadowRoot!.querySelector("[role=alert]")).toBeVisible(),
          );
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/w101-transfer-sender/${locale}-${theme}-${width}-request.png`,
          });
          const warning = el.shadowRoot!.querySelector("[role=alert] svg")!;
          expect(warning.getBoundingClientRect().left).toBeCloseTo(
            row()!.shadowRoot!.querySelector("[part=label]")!.getBoundingClientRect().left,
            0,
          );
          expect(warning.getBoundingClientRect().width).toBeLessThan(
            row()!.getBoundingClientRect().height,
          );
          expect(row()!.getBoundingClientRect().right).toBeLessThanOrEqual(width);
          el.currentTabId = undefined;
          el.snapshot = { ...el.snapshot, sent: [request] };
          await el.updateComplete;
          await el.shadowRoot!.querySelector("wt-step-sheet")!.updateComplete;
          await slidIn(slideOf(el).sheet);
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/w101-transfer-sender/${locale}-${theme}-${width}-list.png`,
          });
          const pending = el.shadowRoot!.querySelector("wt-answer-row")!;
          expect(pending.label).toContain("Marta");
          expect(pending.description).toContain("Restaurant");
          pending.shadowRoot!.querySelector("button")!.click();
          await el.updateComplete;
          await el.shadowRoot!.querySelector("wt-step-sheet")!.updateComplete;
          await slidIn(slideOf(el).sheet);
          expect(el.shadowRoot!.querySelector("wt-menu-row")?.label).toBe(
            t("department_transfer.withdraw"),
          );
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/w101-transfer-sender/${locale}-${theme}-${width}-pending.png`,
          });
        } finally {
          setLocale(previous);
          await page.viewport(1280, 768);
        }
      });
    }
