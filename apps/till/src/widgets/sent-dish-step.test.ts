import { afterEach, expect, it, vi } from "vitest";
import { ownScreenStep } from "./sent-dish-step.js";

afterEach(() => document.body.replaceChildren());

function step(over: { showing?: boolean; busy?: boolean }) {
  const root = document.body.appendChild(document.createElement("div"));
  const screen = root.appendChild(document.createElement("till-reopened-bill-screen"));
  screen.attachShadow({ mode: "open" }).innerHTML =
    `<div data-sent-lines="soup wine"><div data-sent-more><button slot="opener"></button></div></div>`;
  const more = screen.shadowRoot!.querySelector("[data-sent-more]")!;
  const show = vi.fn();
  Object.assign(more, { show });
  const close = vi.fn();
  const { showing = true, busy = false } = over;
  return {
    ...ownScreenStep(root, "wine", { showing: () => showing, close, busy }),
    close,
    show,
    focused: () => screen.shadowRoot!.activeElement === more.firstElementChild,
  };
}

it("Back reopens the dish's sheet, and a dismissal gives its row the focus", () => {
  const back = step({});
  back.back!();
  expect([back.close, back.show].map((each) => each.mock.calls.length)).toEqual([1, 1]);
  const gone = step({});
  gone.dismiss();
  expect(gone.close).toHaveBeenCalledOnce();
  expect(gone.focused()).toBe(true);
});

it("has no Back while the box is answering", () => {
  const { back, close, show } = step({ busy: true });
  back!();
  expect(close).not.toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();
});

it("does nothing once another step is shown", () => {
  const { back, dismiss, close, show, focused } = step({ showing: false });
  back!();
  dismiss();
  expect(close).not.toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();
  expect(focused()).toBe(false);
});
