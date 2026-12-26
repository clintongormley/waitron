import { expect, it, vi } from "vitest";
import type { FiscalDutyDeps, UnreadableReply } from "@waitron/fiscal";
import type { DeviceId, SaleId } from "@waitron/shared";
import { buildAnulacionRecord, createClient } from "@waitron/verifactu";
import { TEST_NIF, anulacionFor } from "./testing/seed.js";
import { watchedClient } from "./unreadable-reply.js";

const page = (of: string) => `<!DOCTYPE html><html ${of}><body>${SECRET}</body></html>`;
const UNKNOWN_STATE = "EstadoRegistro is not a known state";
const SECRET = "ZZSECRETOZZ";
const PLANTED = /SECRETO|B12345678|A\/52|01-12-2026|2026-12-01/i;
const ID = `<IDFactura><IDEmisorFactura>B12345678</IDEmisorFactura><NumSerieFactura>A/52</NumSerieFactura><FechaExpedicionFactura>01-12-2026</FechaExpedicionFactura></IDFactura>`;
const FILED = `<DatosPresentacion><NIFPresentador>B12345678</NIFPresentador><TimestampPresentacion>2026-12-01T10:00:00Z</TimestampPresentacion><IdPeticion>1</IdPeticion></DatosPresentacion>`;
const DATA = `<DatosRegistroFacturacion><FechaOperacion>01-12-2026</FechaOperacion><Huella>x</Huella><SistemaInformatico><NIF>B12345678</NIF><IdSistemaInformatico>W</IdSistemaInformatico><NumeroInstalacion>1</NumeroInstalacion></SistemaInformatico></DatosRegistroFacturacion>`;
const STATE = `<EstadoRegistro><TimestampUltimaModificacion>2026-12-01T10:00:00Z</TimestampUltimaModificacion><EstadoRegistro>Correcto</EstadoRegistro><CodigoErrorRegistro>1</CodigoErrorRegistro><DescripcionErrorRegistro>x</DescripcionErrorRegistro></EstadoRegistro>`;
const RECORD = `<RegistroRespuestaConsultaFactuSistemaFacturacion>${ID}${DATA}${FILED}${STATE}</RegistroRespuestaConsultaFactuSistemaFacturacion>`;
const LIST = `<e:Envelope><e:Body><r:RespuestaConsultaFactuSistemaFacturacion><ResultadoConsulta>ConDatos</ResultadoConsulta><IndicadorPaginacion>N</IndicadorPaginacion>${RECORD}</r:RespuestaConsultaFactuSistemaFacturacion></e:Body></e:Envelope>\n`;
const LINE = `<RespuestaLinea>${ID}<Operacion><TipoOperacion>Alta</TipoOperacion></Operacion><EstadoRegistro>Incorrecto</EstadoRegistro><CodigoErrorRegistro>3000</CodigoErrorRegistro><RefExterna>r</RefExterna><RegistroDuplicado><EstadoRegistroDuplicado>Correcta</EstadoRegistroDuplicado></RegistroDuplicado></RespuestaLinea>`;
const SENT = `<e:Envelope><e:Body><r:RespuestaRegFactuSistemaFacturacion>${FILED}<TiempoEsperaEnvio>60</TiempoEsperaEnvio>${LINE}</r:RespuestaRegFactuSistemaFacturacion></e:Body></e:Envelope>\n`;
const head = { ObligadoEmision: { NombreRazon: "Bar", NIF: TEST_NIF } };
const month = { Ejercicio: "2026", Periodo: "12" };
const REGISTRO = {
  RegistroAnulacion: buildAnulacionRecord({
    ...anulacionFor({ deviceId: crypto.randomUUID() as DeviceId }, "" as SaleId, 1, 0).input,
    Encadenamiento: { PrimerRegistro: "S" },
  }),
};
function ask(xml: string, report?: FiscalDutyDeps["reportUnreadableReply"], status = 200) {
  const fetch = async () => new Response(xml, { status });
  const options = { endpoint: "https://aeat.test/", fetch };
  const client = report === undefined ? createClient(options) : watchedClient(options, report);
  const reply: Promise<unknown> = /Consulta|<html list/.test(xml)
    ? client.consultar(head, month)
    : client.submit(head, [REGISTRO]);
  return reply.catch((error: Error) => `${error.name}: ${error.message}`);
}
/** What is told of one answer, after checking that the answer or the failure is as without it. */
async function told(xml: string) {
  const got: { code: string; lines: readonly string[] }[] = [];
  const watched = await ask(xml, ({ code, lines }) => void got.push({ code, lines: lines() }));
  expect(watched).toEqual(await ask(xml));
  for (const { code, lines } of got) {
    expect(JSON.stringify([code, lines])).not.toMatch(PLANTED);
    expect(code).toMatch(/^fiscal\.unreadable_reply\.(submit|list)\.[a-z0-9_]{1,90}$/);
    expect(lines.join("\n").length).toBeLessThan(1000);
  }
  return got;
}
const timed = async (work: () => Promise<unknown>) => {
  const start = performance.now();
  await work();
  return performance.now() - start;
};

/** The answer with one element's whole text, or its last whole block, changed. */
const element = (name: string) => new RegExp(`<${name}>(?:(?!<${name}>).)*?</${name}>`);
const filled = (xml: string, name: string, text: string) =>
  xml.replace(element(name), `<${name}>${text}</${name}>`);
const twice = (xml: string, name: string) => xml.replace(element(name), "$&$&");
const renamed = (xml: string, name: string) => xml.replaceAll(`${name}>`, "Renamed>");
const without = (xml: string, name: string) => xml.replace(element(name), "");

/** Element | the text put in it | the reason told. */
const cases = (table: string) =>
  table
    .trim()
    .split("\n")
    .map((row) => row.trim().split(" | ") as [string, string, string]);
const LONG = SECRET.repeat(60);
const IN_BOTH = `
  IDFactura | x | IDFactura must contain one invoice identity
  IDEmisorFactura | ${SECRET} | IDFactura.IDEmisorFactura must contain exactly 9 characters
  NumSerieFactura | ${LONG} | IDFactura.NumSerieFactura must contain 1 to 60 characters
  FechaExpedicionFactura | 2026-12-01 | IDFactura.FechaExpedicionFactura must be DD-MM-YYYY
  NIFPresentador | ${SECRET} | DatosPresentacion.NIFPresentador must contain exactly 9 characters
  TimestampPresentacion |  | DatosPresentacion.TimestampPresentacion is required`;
const IN_LIST = cases(`${IN_BOTH}
  ResultadoConsulta | ${SECRET} | Unexpected consulta result
  IndicadorPaginacion | ${SECRET} | Unexpected pagination indicator
  IndicadorPaginacion | S | ClavePaginacion is required when IndicadorPaginacion is S
  EstadoRegistro | ${SECRET}: 50.00, received "x" | Unexpected consulta record state
  CodigoErrorRegistro | ${SECRET} | CodigoErrorRegistro must be an integer
  CodigoErrorRegistro | ${"9".repeat(20)} | CodigoErrorRegistro must be a safe integer
  CodigoErrorRegistro | <${SECRET}/><b/> | CodigoErrorRegistro must contain text
  DescripcionErrorRegistro | ${LONG} | DescripcionErrorRegistro must contain at most 500 characters
  DescripcionErrorRegistro | <a/><b/> | DescripcionErrorRegistro must contain text
  TimestampUltimaModificacion | ${SECRET} | TimestampUltimaModificacion must be an XML Schema dateTime
  TimestampUltimaModificacion |  | Consulta record is missing TimestampUltimaModificacion
  DatosRegistroFacturacion | ${SECRET} | DatosRegistroFacturacion must contain a record
  DatosPresentacion | ${SECRET} | DatosPresentacion must contain its three fields
  TimestampPresentacion | ${SECRET} | DatosPresentacion.TimestampPresentacion must be an XML Schema dateTime
  IdPeticion | ${LONG} | DatosPresentacion.IdPeticion must contain at most 20 characters
  FechaOperacion | ${SECRET} | FechaOperacion must be DD-MM-YYYY`);
const IN_SENT = cases(`${IN_BOTH}
  DatosPresentacion | ${SECRET} | DatosPresentacion must contain its two fields
  CodigoErrorRegistro | ${SECRET} | RespuestaLinea.CodigoErrorRegistro must be an integer
  CodigoErrorRegistro | ${"9".repeat(20)} | RespuestaLinea.CodigoErrorRegistro must be a safe integer
  CodigoErrorRegistro | <${SECRET}/><b/> | Other
  TiempoEsperaEnvio | ${SECRET} | TiempoEsperaEnvio is not a usable wait
  EstadoRegistroDuplicado | ${SECRET} | EstadoRegistroDuplicado is not a known state
  RefExterna |  | RefExterna is required`);
const bare = new Set<unknown>(["Other", "HTML page", "Cut off"]);
const GIVEN_TWICE = `
  DatosPresentacion.NIFPresentador DatosPresentacion.TimestampPresentacion IDFactura
  DatosPresentacion.IdPeticion EstadoRegistro.TimestampUltimaModificacion DatosPresentacion
  EstadoRegistro.CodigoErrorRegistro EstadoRegistro.DescripcionErrorRegistro
  DatosRegistroFacturacion`;

it.each([
  ...IN_LIST.map(([name, text, reason]) => [filled(LIST, name, text), reason]),
  ...IN_SENT.map(([name, text, reason]) => [filled(SENT, name, text), reason]),
  ...GIVEN_TWICE.trim()
    .split(/\s+/)
    .map((name) => [twice(LIST, name.split(".").at(-1)!), `${name} must appear once`]),
  [LIST.replace(RECORD, ""), "DatosRegistroFacturacion is required"],
  [renamed(LIST, "Huella"), "Huella is required"],
  [filled(LIST, "Huella", ""), "Huella is required"],
  [twice(LIST, "Huella"), "Huella is required"],
  [renamed(LIST, "SistemaInformatico"), "SistemaInformatico is required"],
  [renamed(LIST, "NumeroInstalacion"), "SistemaInformatico is required"],
  [renamed(SENT, "RespuestaLinea"), "RespuestaLinea is required"],
  [renamed(SENT, "RefExterna"), "RefExterna is required"],
  [SENT.replace(">3000<", ">1<").replace(">Incorrecto<", `>${SECRET}<`), UNKNOWN_STATE],
  [page("list"), "HTML page"],
  [page("submit"), "HTML page"],
  [LIST.slice(0, LIST.indexOf("<Fecha")), "Cut off"],
  [SENT.slice(0, SENT.indexOf("<Fecha")), "Cut off"],
])("%#: tells once, without AEAT's own text: $1", async (xml, reason) => {
  const got = (await told(xml!)).map(({ lines }) => [lines[1], lines.length]);
  expect(got).toEqual([[`Reason: ${reason}`, bare.has(reason) ? 2 : 3]]);
});

it.each([
  ["refused whole", filled(LIST, "ResultadoConsulta", SECRET), "Unexpected consulta result"],
  [
    "refused in part",
    filled(LIST, "IDFactura", "x"),
    "IDFactura must contain one invoice identity",
  ],
  ["with no fingerprint", without(LIST, "Huella"), "Huella is required"],
])("a comment in a whole answer does not hide the reason: %s", async (_, xml, reason) => {
  const inside = xml.replace("</e:Body>", "</e:Body><!-- <html> -->");
  for (const answer of [
    `${xml}<!-- end -->`,
    inside,
    xml.replace("</e:Envelope>", "</e:Envelope >"),
  ])
    expect((await told(answer)).map(({ lines }) => lines[1])).toEqual([`Reason: ${reason}`]);
});

it("tells both parts when each record lacks another one, as no record can be compared", async () => {
  const xml = LIST.replace(
    RECORD,
    without(RECORD, "Huella") + without(RECORD, "SistemaInformatico"),
  );
  expect((await told(xml)).map(({ lines }) => lines[1])).toEqual([
    "Reason: Huella is required",
    "Reason: SistemaInformatico is required",
  ]);
});

it("draws the two rarest forms, each cut at 30 signs", async () => {
  const dates = [`Año 2026: ñ٣,.+/-${"z".repeat(25)}`, "2026-12-01", "2026-12-02"];
  const records = dates.map((text) => filled(RECORD, "FechaExpedicionFactura", text)).join("");
  const [only] = await told(LIST.replace(RECORD, RECORD.repeat(3) + records));
  expect(only!.code).toMatch(/\.list\.idfactura_fechaexpedicionfactura_must_be_dd_mm_yyyy$/);
  expect(only!.lines).toEqual([
    "Request: reading AEAT's list",
    "Reason: IDFactura.FechaExpedicionFactura must be DD-MM-YYYY",
    'Found in FechaExpedicionFactura: "aaa 9999: a9?.+/-aaaaaaaaaaaaa" and 12 more, "9999-99-99"',
  ]);
});

it.each([
  ["a good list", LIST],
  ["a good sending", SENT],
  ["a list with no data", LIST.replace(RECORD, "").replace("ConDatos", "SinDatos")],
  ["a list where one record has both", LIST.replace(RECORD, RECORD + without(RECORD, "Huella"))],
  ["a refusal by AEAT", "<Envelope><Body><Fault><a>x</a></Fault></Body></Envelope>"],
])("tells nothing of %s", async (_, xml) => {
  expect(await told(xml)).toEqual([]);
});

it("tells nothing of a failed connection, or of a question this box cannot write", async () => {
  const report = vi.fn();
  await ask(SECRET, report, 503);
  const fetch = async () => new Response(LIST);
  const client = watchedClient({ endpoint: "https://aeat.test/", fetch }, report);
  await client.consultar(head, month);
  await expect(client.consultar(head, { Ejercicio: "x", Periodo: "99" })).rejects.toThrow();
  expect(report).not.toHaveBeenCalled();
});

it("tells 10,000 records unread for one reason once, and soon", async () => {
  const bad = filled(RECORD, "FechaExpedicionFactura", "2026-12-01");
  const xml = LIST.replace(RECORD, bad.repeat(10_000));
  const plain = await timed(() => ask(xml));
  let calls = 0;
  // `lines` is read once however often this is called, or a regression would run for an hour.
  const watched = await timed(() => ask(xml, ({ lines }) => void (calls++ || lines())));
  expect(calls).toBe(1);
  expect(watched - plain).toBeLessThan(5_000);
}, 60_000);

it("draws 400 KB of unclosed tags soon", async () => {
  const comment = `<!-- ${"<EstadoRegistro ".repeat(25_000)} -->`;
  const xml = filled(LIST, "EstadoRegistro", SECRET).replace(ID, ID + comment);
  let draw!: UnreadableReply["lines"];
  await ask(xml, ({ lines }) => void (draw = lines));
  expect(await timed(async () => draw())).toBeLessThan(2_000);
});

it.each(["<", "</", "</e:", "</Envelope "])(
  "tells 4 MB of unclosed %j cut off soon",
  async (tag) => {
    const xml = LIST.slice(0, LIST.indexOf("<Fecha")) + tag.repeat(4_000_000 / tag.length);
    const plain = await timed(() => ask(xml));
    const reasons: string[] = [];
    const watched = await timed(() => ask(xml, ({ code }) => void reasons.push(code)));
    expect(reasons).toEqual(["fiscal.unreadable_reply.list.cut_off"]);
    expect(watched - plain).toBeLessThan(2_000);
  },
);
