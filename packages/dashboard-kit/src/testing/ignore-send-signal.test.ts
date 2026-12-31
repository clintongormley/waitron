import { expect, it } from "vitest";
import "./ignore-send-signal.js";

const { signal } = new AbortController();
const send = {
  method: "POST",
  credentials: "include",
  headers: { "content-type": "application/json" },
  body: "{}",
};

it("ignores a send's signal when the expectation does not name it", () => {
  expect({ ...send, signal }).toEqual(send);
});

it.each<[string, object, object]>([
  ["another method", { ...send, signal }, { ...send, method: "PUT" }],
  ["another body", { ...send, signal }, { ...send, body: "[]" }],
  ["other headers", { ...send, signal }, { ...send, headers: {} }],
  ["an extra key", { ...send, signal, keepalive: true }, send],
  ["a GET's signal", { ...send, method: "GET", signal }, { ...send, method: "GET" }],
  ["a named signal's wrong value", { ...send, signal }, { ...send, signal: "wrong" }],
])("still compares %s", (_difference, sent, expected) => {
  expect(sent).not.toEqual(expected);
});
