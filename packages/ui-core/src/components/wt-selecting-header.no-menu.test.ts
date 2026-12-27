import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, mount } from "../test-helpers.js";
import type { WtSelectingHeader } from "./wt-selecting-header.js";
import "./wt-selecting-header.js";

afterEach(cleanup);

it("never folds on a page with no wt-row-actions, so an action that does not fit is not lost", async () => {
  expect(customElements.get("wt-row-actions")).toBeUndefined();
  const el = (await mount('<wt-selecting-header layout="dashboard">')) as WtSelectingHeader;
  el.parentElement!.style.inlineSize = "250px";
  const actions = [
    { id: "move", label: "Move to…" },
    { id: "available", label: "Mark available" },
    { id: "delete", label: "Delete", destructive: true },
  ];
  Object.assign(el, { label: "2 selected", cancelLabel: "Cancel", actions, open: true });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
  for (const { label } of actions)
    await expect.element(page.getByRole("button", { name: label })).toBeVisible();
});
