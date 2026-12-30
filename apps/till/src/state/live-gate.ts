import type { TillLiveConnection } from "../api/live-connection.js";

export function liveRefresh(
  connection: TillLiveConnection | undefined,
  options: {
    types: readonly string[];
    run(): void;
    immediate?: boolean;
    refreshIfUp?: boolean;
    refreshOnEveryReady?: boolean;
  },
): { stop(): void } {
  const owner = crypto.randomUUID();
  const readyEvent = options.refreshOnEveryReady ? "ready" : "up";
  let stopped = false;
  let scheduled = false;
  const refresh = () => {
    if (scheduled || stopped) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!stopped) options.run();
    });
  };
  const change = (event: Event) => {
    const { types } = (event as CustomEvent<{ types: string[] }>).detail;
    if (types.some((type) => options.types.includes(type))) refresh();
  };
  connection?.addInterests(owner, options.types);
  connection?.addEventListener(readyEvent, refresh);
  connection?.addEventListener("down", refresh);
  connection?.addEventListener("change", change);
  if (options.immediate || (connection?.up && options.refreshIfUp !== false)) refresh();
  return {
    stop() {
      stopped = true;
      connection?.removeEventListener(readyEvent, refresh);
      connection?.removeEventListener("down", refresh);
      connection?.removeEventListener("change", change);
      connection?.removeInterests(owner);
    },
  };
}

export function liveGate(
  connection: TillLiveConnection | undefined,
  options: {
    types: readonly string[];
    intervalMs: number;
    run(): void;
    quietWhileConnected: boolean;
    refreshIfUp?: boolean;
  },
): { stop(): void } {
  const refresh = liveRefresh(connection, options);
  const timer = setInterval(() => {
    if (!(options.quietWhileConnected && connection?.up)) options.run();
  }, options.intervalMs);
  return {
    stop() {
      clearInterval(timer);
      refresh.stop();
    },
  };
}

export function queuedLiveRefresh(
  connection: TillLiveConnection | undefined,
  options: {
    types: readonly string[];
    run(): Promise<unknown>;
    beforeRun?(): Promise<void> | undefined;
    immediate?: boolean;
    refreshOnEveryReady?: boolean;
  },
): { stop(): void; requestIfIdle(): void } {
  let stopped = false;
  let running = false;
  let queued = false;
  const request = () => {
    if (stopped) return;
    queued = true;
    if (running) return;
    running = true;
    void (async () => {
      try {
        while (queued && !stopped) {
          await options.beforeRun?.();
          if (stopped) break;
          queued = false;
          await options.run();
        }
      } finally {
        running = false;
      }
    })();
  };
  const refresh = liveRefresh(connection, {
    types: options.types,
    immediate: options.immediate,
    refreshOnEveryReady: options.refreshOnEveryReady,
    run: request,
  });
  return {
    requestIfIdle() {
      if (!running) request();
    },
    stop() {
      stopped = true;
      refresh.stop();
    },
  };
}
