import { expect } from "vitest";
export function textPart(message: string) {
  const boundary = /boundary="?([^"\r\n;]+)"?/.exec(message)?.[1];
  expect(boundary).toBeDefined();
  // The rig records the SMTP data stream, where a line starting with "." carries a second one.
  const part = message
    .replace(/\r\n\.\./g, "\r\n.")
    .split(/\r\n--[^\r\n]+\r\n/)
    .find((section) => /^Content-Type: text\/plain/im.test(section.split("\r\n\r\n")[0]!));
  expect(part).toBeDefined();
  const [headers, ...body] = part!.replace(/^\r\n/, "").split("\r\n\r\n");
  const value = body.join("\r\n\r\n").replace(/\r\n$/, "");
  if (/Content-Transfer-Encoding: base64/i.test(headers!))
    return Buffer.from(value.replace(/\s/g, ""), "base64").toString("utf8").replace(/\r\n/g, "\n");
  return value
    .replace(/=\r\n/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/(?:=[\dA-F]{2})+/g, (run) =>
      Buffer.from(run.replaceAll("=", ""), "hex").toString("utf8"),
    );
}
