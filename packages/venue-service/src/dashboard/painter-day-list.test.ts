import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import "./painter.js";

afterEach(cleanup);

test("only editable hours open, even when a zone closure follows department hours", async () => {
  const list = (await mount(
    "<painter-day-list></painter-day-list>",
  )) as HTMLElementTagNameMap["painter-day-list"];
  list.style.width = "300px";
  const change = vi.fn();
  list.rows = [
    { name: "Lunch", times: "11:00–15:00", colour: "green", muted: true },
    { name: "Closed", times: "15:00–16:00", striped: true, open: change },
  ];
  await list.updateComplete;
  const root = list.shadowRoot;
  expect(root?.querySelectorAll("button")).toHaveLength(1);
  expect(root!.querySelectorAll("wt-icon")).toHaveLength(1);
  expect(root!.textContent).toContain("Lunch");
  const button = root!.querySelector("button")!;
  expect(button.textContent).toContain("15:00–16:00");
  expect(button.getBoundingClientRect().height).toBe(48);
  button.focus();
  await userEvent.keyboard("{Enter}");
  expect(change).toHaveBeenCalledOnce();
  list.rows = [{ name: "Closed", muted: true }];
  await list.updateComplete;
  expect(root!.textContent!.trim()).toBe("Closed");
  expect(root!.querySelector("button, wt-icon")).toBeNull();
});
