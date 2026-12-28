import { unzipSync } from "fflate";
import { crashCode } from "../src/start-reports.js";

function openTheTill2(message: string): never {
  throw new Error(message);
}

class CardReader {
  async connectHTTPReader() {
    await Promise.resolve();
    return [1].map(() => JSON.parse("{"));
  }
}

function readFloorPlan() {
  return unzipSync(new Uint8Array(1));
}

function callGuest(name: string) {
  const guests = { [name]: () => JSON.parse("{") };
  guests[name]!();
}

const guest = process.argv[2]!;
const codes = [];
for (const crash of [
  () => openTheTill2(guest),
  () => new CardReader().connectHTTPReader(),
  () => readFloorPlan(),
  () => callGuest(guest),
  () => openTheTill2(`${guest}\n    at callGuest (${import.meta.url}:999999:1)\n`),
  () => Promise.reject(guest),
])
  codes.push(await (async () => crash())().catch((error: unknown) => crashCode(error)));
console.log(JSON.stringify(codes));
