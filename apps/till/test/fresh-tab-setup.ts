import { beforeEach } from "vitest";
import * as pageSignIn from "../src/state/page-sign-in.js";

// Each test starts as a new tab would: with no sign-in noted by an earlier test's page.
beforeEach(() => pageSignIn.clear());

beforeEach(({ task }) => {
  const file = task.file.name;
  if (!/action-bar\.test|drill-edge\.counter\.test/.test(file)) return;
  const start = performance.now();
  function sample(target: Window) {
    let last = start;
    let frames = 0;
    function tick() {
      last = performance.now();
      frames++;
      id = target.requestAnimationFrame(tick);
    }
    let id = target.requestAnimationFrame(tick);
    return {
      read: () => [
        frames,
        Math.round(performance.now() - last),
        target.innerWidth,
        target.document.visibilityState,
      ],
      stop: () => target.cancelAnimationFrame(id),
    };
  }
  const outer = sample(window.parent);
  const inner = sample(window);
  function report() {
    console.warn(
      "A2217",
      file,
      task.name,
      Math.round(performance.now() - start),
      "parent",
      outer.read(),
      "test",
      inner.read(),
    );
  }
  const timer = window.setInterval(report, 2000);
  return () => {
    window.clearInterval(timer);
    report();
    outer.stop();
    inner.stop();
  };
});
