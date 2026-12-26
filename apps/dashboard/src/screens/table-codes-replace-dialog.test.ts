import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TableCodesProvider } from "@waitron/dashboard-kit";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { lostRight, NOT_PERMITTED, openPaper, words } from "./table-codes-page.test-helpers.js";

type Replace = TableCodesProvider["replace"];

afterEach(cleanupWidgets);

async function openReplace(options: Parameters<typeof openPaper>[0] = {}) {
  await page.viewport(1280, 800);
  const opened = await openPaper(options);
  await userEvent.click(opened.pageButton("Replace all codes…"));
  const dialog = opened.paper("dashboard-table-codes-replace-dialog");
  await expect.poll(() => dialog.modal()?.heading).toBe("Replace all codes?");
  return { ...opened, ...dialog, print: opened.paper("dashboard-table-codes-print-dialog") };
}

it("says what stops working, and Cancel sends nothing", async () => {
  const replace = vi.fn<Replace>();
  const { root, modal, button, press, pageButton, print } = await openReplace({ replace });
  expect([...modal()!.querySelectorAll("p")].map(words)).toEqual([
    "Every code already printed will stop working.",
    "This can't be undone.",
  ]);
  expect(button("Replace all codes")!.variant).toBe("danger");
  await press("Cancel");
  await expect.poll(modal).toBeFalsy();
  await expect.poll(() => root.activeElement).toBe(pageButton("Replace all codes…"));
  expect(print.modal()).toBeFalsy();
  expect(replace).not.toHaveBeenCalled();
});

it("replaces once however often it is pressed, then opens Print codes on All zones", async () => {
  let finish!: () => void;
  const replace = vi.fn<Replace>(() => new Promise((resolve) => (finish = resolve)));
  const { el, root, modal, button, print, pageButton } = await openReplace({
    replace,
    lastSavedZoneId: "bar",
  });
  button("Replace all codes")!.click();
  button("Replace all codes")!.click();
  await expect.poll(() => button("Replace all codes")!.loading).toBe(true);
  expect(replace).toHaveBeenCalledOnce();
  expect(print.modal()).toBeFalsy();
  // The page is drawn again while the box answers, as on any fresh read.
  el.requestUpdate();
  await el.updateComplete;
  finish();
  await expect.poll(modal).toBeFalsy();
  await expect.poll(() => print.modal()?.querySelector("wt-combobox")?.value).toBe("all");
  await expect.poll(print.buttons).toEqual(["Cancel", "Print 5 codes"]);
  await print.press("Cancel");
  await expect.poll(print.modal).toBeFalsy();
  await expect.poll(() => root.activeElement).toBe(pageButton("Replace all codes…"));
});

it("stays open with a red line when it fails, and can be pressed again", async () => {
  const replace = vi
    .fn<Replace>(async () => {})
    .mockRejectedValueOnce({ code: "connection.failed" });
  const { modal, press, refusal, print } = await openReplace({ replace });
  await press("Replace all codes");
  await expect.poll(refusal).toBe("This browser could not connect to Waitron.");
  expect(modal()).toBeTruthy();
  expect(print.modal()).toBeFalsy();
  await press("Replace all codes");
  await expect.poll(print.modal).toBeTruthy();
  expect(replace).toHaveBeenCalledTimes(2);
});

it("offers the sign-in when the right to replace is lost, and replaces only when pressed again", async () => {
  const right = lostRight(false);
  const { continuation, signIn } = right;
  const replace = vi.fn<Replace>(async () => {}).mockRejectedValueOnce(NOT_PERMITTED);
  const { press, refusal, button, print } = await openReplace({
    replace,
    permissionContinuation: continuation,
  });
  await press("Replace all codes");
  await expect.poll(refusal).toBe("You don't have permission to do that.");
  expect(button("Sign in for this action")!.variant).toBe("primary");
  right.let();
  await press("Sign in for this action");
  await expect.poll(() => button("Replace all codes")?.disabled).toBe(false);
  expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "venue.configure" }));
  expect(refusal()).toBeUndefined();
  expect(replace).toHaveBeenCalledOnce();
  expect(continuation.takeHandOver("table-codes.replace")).toBeUndefined();
  await press("Replace all codes");
  await expect.poll(print.modal).toBeTruthy();
  expect(replace).toHaveBeenCalledTimes(2);
});
