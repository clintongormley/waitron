/** Runs `run` at most once an animation frame, however often `schedule` is called before it. */
export function oncePerFrame(run: () => void): { schedule: () => void; cancel: () => void } {
  let frame: number | undefined;
  return {
    schedule: () => {
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        run();
      });
    },
    cancel: () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    },
  };
}
