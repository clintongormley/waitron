import { vi } from "vitest";

/** A host answering only what a test states; every other member is a mock answering undefined. */
export function statedHost<Host extends object>(stated: { [K in keyof Host]?: unknown }): Host {
  return new Proxy(stated as Host, {
    get: (host, key) =>
      Reflect.get(key in host ? host : Object.assign(host, { [key]: vi.fn() }), key),
  });
}
