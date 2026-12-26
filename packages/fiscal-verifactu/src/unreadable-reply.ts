import {
  VerifactuTransportError,
  createClient,
  resolveEstadoEfectivo,
  type ClientOptions,
  type RespuestaConsulta,
  type RespuestaSuministro,
  type VerifactuClient,
} from "@waitron/verifactu";
import type { FiscalDutyDeps, UnreadableReply } from "@waitron/fiscal";
import { lookupSystem } from "./reconcile-series.js";

const words = (list: string) => new Set(list.split(/\s+/));
const ELEMENTS = words(`RespuestaRegFactuSistemaFacturacion
  RespuestaConsultaFactuSistemaFacturacion ResultadoConsulta IndicadorPaginacion ClavePaginacion
  IDFactura IDEmisorFactura NumSerieFactura FechaExpedicionFactura DatosRegistroFacturacion
  DatosPresentacion NIFPresentador TimestampPresentacion IdPeticion EstadoRegistro
  TimestampUltimaModificacion CodigoErrorRegistro DescripcionErrorRegistro RespuestaLinea
  RegistroDuplicado EstadoRegistroDuplicado TiempoEsperaEnvio FechaOperacion Huella
  SistemaInformatico RefExterna`);
/** The other words of the sentences `@waitron/verifactu` refuses a reply with. */
const WORDS = words(`Response does not contain a body Unexpected consulta result pagination
  indicator record state is required when S may at most 10000 records Consulta response missing must
  be an integer safe XML Schema dateTime text 500 20 characters its two three fields exactly 9 1 to
  60 DD-MM-YYYY one invoice identity appear once`);
const ELEMENT_OF: Record<string, string> = {
  "Unexpected consulta result": "ResultadoConsulta",
  "Unexpected pagination indicator": "IndicadorPaginacion",
  "Unexpected consulta record state": "EstadoRegistro",
};

/** The library's own sentence, up to where it quotes AEAT; "Other" when any word is not in the
 * lists above, so nothing AEAT wrote can pass. */
function reasonOf(message: string): string {
  const head = message.split(/, received |: /, 1)[0]!;
  const known = head.split(/[ .]/).every((word) => ELEMENTS.has(word) || WORDS.has(word));
  return known ? head : "Other";
}

/** Every letter becomes `a`, every digit `9`, and any sign but these few `?`. */
function picture(text: string): string {
  const signs = [...text];
  const drawn = signs
    .slice(0, 30)
    .map((c) => (/\p{L}/u.test(c) ? "a" : /\p{Nd}/u.test(c) ? "9" : /[-/:.+ ]/.test(c) ? c : "?"))
    .join("");
  return `"${drawn}"${signs.length > 30 ? ` and ${signs.length - 30} more` : ""}`;
}

/** The two rarest forms one element's text takes in the reply. */
function formsOf(body: string, element: string): string {
  const forms = new Map<string, number>();
  // `[^<>]*`, not `[^>]*`: a reply full of unclosed tags would take seconds to search.
  const tag = new RegExp(`<(?:[\\w.-]+:)?${element}(?:\\s[^<>]*)?(?:/>|>([^<]*)</)`, "g");
  for (const [, text = ""] of body.matchAll(tag)) {
    const form = picture(text);
    forms.set(form, (forms.get(form) ?? 0) + 1);
  }
  const rarest = [...forms.keys()].sort((a, b) => forms.get(a)! - forms.get(b)!);
  return rarest.slice(0, 2).join(", ") || "no text";
}

function reportOf(request: "submit" | "list", reason: string, body: string): UnreadableReply {
  const named = reason.split(/[ .]/).filter((word) => ELEMENTS.has(word));
  const element = ELEMENT_OF[reason] ?? named.at(-1);
  return {
    code: `fiscal.unreadable_reply.${request}.${reason.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    lines: () => [
      `Request: ${request === "submit" ? "sending invoice records" : "reading AEAT's list"}`,
      `Reason: ${reason}`,
      ...(element === undefined ? [] : [`Found in ${element}: ${formsOf(body, element)}`]),
    ],
  };
}

/** Says it holds data and gives no record: a list we cannot read, not an empty one. */
export const givesNoRecord = (reply: RespuestaConsulta): boolean =>
  reply.ResultadoConsulta === "ConDatos" &&
  reply.registros.length + reply.registrosNoLeidos.length === 0;

type Data = RespuestaConsulta["registros"][number]["DatosRegistroFacturacion"];
/** What the monthly comparison needs of a record. */
const COMPARED: Record<string, (data: Data) => boolean> = {
  Huella: ({ Huella }) => typeof Huella === "string" && Huella.length > 0,
  SistemaInformatico: ({ SistemaInformatico }) =>
    Object.values(lookupSystem(SistemaInformatico) ?? [null]).every((value) => value !== null),
};
export const comparable = (record: { DatosRegistroFacturacion: Data }): boolean =>
  Object.values(COMPARED).every((usable) => usable(record.DatosRegistroFacturacion));

/** AEAT's schema makes both optional, so a list is at fault only when no record can be compared. */
const fieldsNotComparable = (records: RespuestaConsulta["registros"]): string[] =>
  records.some(comparable)
    ? []
    : Object.keys(COMPARED).filter(
        (field) => !records.every((record) => COMPARED[field]!(record.DatosRegistroFacturacion)),
      );

const reasonsThat = (found: [holds: boolean, reason: string][]): string[] =>
  found.filter(([holds]) => holds).map(([, reason]) => reason);

/** What the library passes on although this version cannot use it. */
function unusableInList(reply: RespuestaConsulta): string[] {
  const dates = reply.registros.map((record) => record.DatosRegistroFacturacion.FechaOperacion);
  const oddDate = (date: unknown) => typeof date === "string" && !/^\d\d-\d\d-\d{4}$/.test(date);
  return [
    ...reply.registrosNoLeidos.map(({ motivo }) => reasonOf(motivo)),
    ...fieldsNotComparable(reply.registros).map((field) => `${field} is required`),
    ...reasonsThat([
      [givesNoRecord(reply), "DatosRegistroFacturacion is required"],
      [dates.some(oddDate), "FechaOperacion must be DD-MM-YYYY"],
    ]),
  ];
}

function unusableInSubmission(reply: RespuestaSuministro): string[] {
  const lines = reply.RespuestaLinea;
  const states = lines.map(resolveEstadoEfectivo);
  return reasonsThat([
    [reply.TiempoEsperaEnvio === undefined, "TiempoEsperaEnvio is not a usable wait"],
    [lines.length === 0, "RespuestaLinea is required"],
    [lines.some((line) => !line.RefExterna), "RefExterna is required"],
    [states.includes("status_unknown"), "EstadoRegistro is not a known state"],
    [states.includes("duplicate_unknown"), "EstadoRegistroDuplicado is not a known state"],
  ]);
}

/** Runs `work`; no failure of it, now or later, reaches the caller or the process. */
const quietly = (work: () => unknown) => void (async () => work())().catch(() => {});

type Report = NonNullable<FiscalDutyDeps["reportUnreadableReply"]>;
/** `createClient`, telling `report` once of each reason a reply cannot be read. The reply or the
 * failure is handed on as it came, and a promise `report` returns is not awaited. */
export function watchedClient(options: ClientOptions, report: Report): VerifactuClient {
  async function read<T>(
    request: "submit" | "list",
    ask: (client: VerifactuClient) => Promise<T>,
    unusable: (reply: T) => string[],
  ): Promise<T> {
    // Stays unset when our own question could not be written or no reply arrived.
    let body: string | undefined;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const response = await options.fetch(input, init);
      const text = response.text.bind(response);
      response.text = async () => (body = await text());
      return response;
    };
    const tell = (reasons: string[], text = body) => {
      if (text === undefined || reasons.length === 0) return;
      // A page or a cut-off reply is told apart, so an outage cannot hide a changed form.
      if (!/<\/(?:[^\s<>:]+:)?Envelope\s*>/.test(text))
        reasons = [/<html[\s>]/i.test(text) ? "HTML page" : "Cut off"];
      for (const reason of new Set(reasons)) quietly(() => report(reportOf(request, reason, text)));
    };
    try {
      const reply = await ask(createClient({ ...options, fetch }));
      quietly(() => tell(unusable(reply)));
      return reply;
    } catch (error) {
      if (!(error instanceof VerifactuTransportError))
        quietly(() => tell([reasonOf((error as Error).message)]));
      throw error;
    }
  }
  return {
    submit: (header, records) =>
      read("submit", (client) => client.submit(header, records), unusableInSubmission),
    consultar: (header, filter) =>
      read("list", (client) => client.consultar(header, filter), unusableInList),
  };
}
