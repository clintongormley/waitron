import { TillApi } from "../src/api/client.js";

export function stalledRead(signal?: AbortSignal | null): Promise<Response> {
  return new Promise((_resolve, reject) => {
    if (signal?.aborted) reject(signal.reason);
    else signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

export function stalledBox() {
  let signal: AbortSignal | undefined;
  const api = new TillApi("", (_, init) => {
    signal = init?.signal ?? undefined;
    return stalledRead(signal);
  });
  return { api, aborted: () => signal?.aborted };
}
