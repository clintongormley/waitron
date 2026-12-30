import { createServer, type Socket, type AddressInfo } from "node:net";
import { once } from "node:events";
import { createServer as createTlsServer, TLSSocket, createSecureContext } from "node:tls";
import { mintSelfSignedServerCert } from "../self-signed-cert.js";

type Reply =
  | "accepted"
  | "no-login"
  | "mail-closing"
  | "recipient-refused"
  | "data-refused"
  | "dropped-before-data"
  | "silent-before-data"
  | "lost-ack"
  | "silent"
  | "no-greeting"
  | "login-refused"
  | "login-required";

export const smtpTestTls = mintSelfSignedServerCert({
  hostnames: ["localhost"],
  ipAddresses: ["127.0.0.1"],
  now: new Date(),
});

export const smtpWrongHostTls = mintSelfSignedServerCert({
  hostnames: ["localhost"],
  ipAddresses: [],
  now: new Date(),
});

export async function smtpRig(
  reply: Reply,
  secure = false,
  options: {
    starttls?: true | 454 | 502;
    wrongHostname?: boolean;
    pipelining?: boolean;
    echoRecipient?: boolean;
    recipientReply?: string;
    senderReply?: string;
    dropFirst?: number;
  } = {},
) {
  const material = options.wrongHostname ? smtpWrongHostTls : smtpTestTls;
  const sockets = new Set<Socket>();
  const messages: string[] = [];
  let connections = 0;
  const authentications: string[] = [];
  const commands: string[] = [];
  const recipients: string[] = [];
  let received!: () => void;
  let closed!: () => void;
  const connectionClosed = new Promise<void>((resolve) => {
    closed = resolve;
  });
  const dataReceived = new Promise<void>((resolve) => {
    received = resolve;
  });
  const handle = (socket: Socket, upgraded = false) => {
    socket.on("error", () => {});
    socket.setEncoding("utf8");
    if (!upgraded && reply !== "no-greeting") socket.write("220 invoice-test ESMTP\r\n");
    let buffer = "";
    let data: string[] | undefined;
    let recipient = "";
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data === undefined) commands.push(line.split(" ")[0]!);
        if (data !== undefined) {
          if (line !== ".") {
            data.push(line);
            continue;
          }
          messages.push(data.join("\r\n"));
          data = undefined;
          received();
          if (reply === "lost-ack") socket.destroy();
          else if (reply === "data-refused")
            socket.write(
              options.echoRecipient
                ? `550 secret-smtp-password <${recipient}>: message refused\r\n`
                : "550 secret-smtp-password rejected\r\n",
            );
          else if (reply === "accepted" || reply === "no-login") socket.write("250 accepted\r\n");
        } else if (line.startsWith("EHLO") || line.startsWith("HELO")) {
          socket.write(
            `250-invoice-test\r\n${options.pipelining ? "250-PIPELINING\r\n" : ""}${options.starttls === true && !upgraded ? "250-STARTTLS\r\n" : ""}${reply === "no-login" ? "250 OK" : "250 AUTH PLAIN"}\r\n`,
          );
        } else if (line.startsWith("AUTH PLAIN ")) {
          authentications.push(
            Buffer.from(line.slice("AUTH PLAIN ".length), "base64").toString("utf8"),
          );
          socket.write(
            reply === "login-refused"
              ? "535 secret-smtp-password refused\r\n"
              : "235 authenticated\r\n",
          );
        } else if (line.startsWith("MAIL") && reply === "mail-closing") {
          socket.end("421 relay shutting down\r\n");
          return;
        } else if (line.startsWith("MAIL") && reply === "silent-before-data") {
          return;
        } else if (line.startsWith("MAIL") && reply === "login-required") {
          socket.write("530 secret-smtp-password authentication required\r\n");
        } else if (line.startsWith("MAIL") && options.senderReply !== undefined) {
          socket.write(`${options.senderReply}\r\n`);
        } else if (line.startsWith("RCPT")) {
          recipient = /<([^>]*)>/.exec(line)?.[1] ?? "";
          recipients.push(recipient);
          if (reply === "dropped-before-data") {
            socket.destroy();
            return;
          }
          if (options.recipientReply !== undefined) {
            socket.write(`${options.recipientReply}\r\n`);
            continue;
          }
          socket.write(
            reply === "recipient-refused"
              ? options.echoRecipient
                ? `550 secret-smtp-password <${recipient}>: unknown recipient\r\n`
                : "550 secret-smtp-password unknown recipient\r\n"
              : "250 recipient ok\r\n",
          );
        } else if (line === "DATA") {
          data = [];
          socket.write("354 send message\r\n");
        } else if (line === "STARTTLS") {
          if (options.starttls === true) {
            socket.write("220 begin TLS\r\n");
            socket.removeAllListeners("data");
            const encrypted = new TLSSocket(socket, {
              isServer: true,
              secureContext: createSecureContext({
                key: material.serverKeyPem,
                cert: material.serverCertPem,
              }),
            });
            handle(encrypted, true);
            return;
          }
          socket.write(`${options.starttls ?? 454} TLS unavailable\r\n`);
        } else if (line === "QUIT") {
          socket.end("221 bye\r\n");
        } else socket.write("250 ok\r\n");
      }
    });
  };
  const server = secure
    ? createTlsServer({ key: material.serverKeyPem, cert: material.serverCertPem }, handle)
    : createServer(handle);
  server.on("connection", (socket) => {
    connections++;
    if (connections <= (options.dropFirst ?? 0)) socket.destroy();
    sockets.add(socket);
    socket.on("close", () => {
      sockets.delete(socket);
      closed();
    });
    socket.on("error", () => {});
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    config: {
      url: `${secure ? "smtps" : "smtp"}://127.0.0.1:${(server.address() as AddressInfo).port}`,
      from: "venue@example.test",
    },
    get connections() {
      return connections;
    },
    messages,
    authentications,
    commands,
    recipients,
    dataReceived,
    connectionClosed,
    sockets,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
