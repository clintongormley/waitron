import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { BucketConfig } from "./s3-client.js";

export async function serveCredentials(credentials: NonNullable<BucketConfig["credentials"]>) {
  const token = randomBytes(32).toString("hex");
  const server = createServer((request, response) => {
    if (
      request.headers.authorization !== token ||
      request.method !== "GET" ||
      request.url !== "/"
    ) {
      response.writeHead(403).end();
      return;
    }
    void credentials()
      .then(({ accessKeyId, secretAccessKey, sessionToken, expiration }) => {
        response
          .writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" })
          .end(
            JSON.stringify({
              AccessKeyId: accessKeyId,
              SecretAccessKey: secretAccessKey,
              Token: sessionToken,
              Expiration: expiration,
            }),
          );
      })
      .catch(() => response.writeHead(503).end());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    env: {
      AWS_CONTAINER_CREDENTIALS_FULL_URI: `http://127.0.0.1:${port}/`,
      AWS_CONTAINER_AUTHORIZATION_TOKEN: token,
      AWS_SHARED_CREDENTIALS_FILE: "/dev/null",
      AWS_CONFIG_FILE: "/dev/null",
      AWS_EC2_METADATA_DISABLED: "true",
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
