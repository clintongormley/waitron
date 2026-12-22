import type { StringKey } from "../strings.js";
import { galicianSignInAndShell } from "./sign-in-shell-gl.js";

export const galicianDiagnostics = {
  "diagnostics.title": galicianSignInAndShell["nav.diagnostics"],
  "diagnostics.verbosity.on": "O rexistro detallado está activado",
  "diagnostics.verbosity.raise": "Activa o rexistro detallado",
  "diagnostics.verbosity.window": "Volve ao nivel anterior ás {time}",
  "diagnostics.action.pause": "Pon en pausa",
  "diagnostics.action.resume": "Retoma",
  "diagnostics.action.clear": "Borra",
  "diagnostics.empty": "Aínda non hai liñas no rexistro.",
  "diagnostics.no_matches": "Ningunha liña do rexistro coincide coa busca.",
  "diagnostics.load_error": "Non se puido cargar o rexistro.",
  "diagnostics.searched_since":
    "Ata {limit} liñas coincidentes. Rexistro consultado desde: {time}.",
  "diagnostics.request_id": "Solicitude",
  "diagnostics.filter.level": "Nivel",
  "diagnostics.filter.error": "Erros",
  "diagnostics.filter.warn": "Advertencias e erros",
  "diagnostics.filter.info": "Información, advertencias e erros",
  "diagnostics.filter.all": "Todos os niveis (últimos 5 minutos)",
  "diagnostics.filter.search": "Busca no rexistro",
  "problem_report.description": "Que pasou?",
  "problem_report.scope":
    "Garda só a actividade deste navegador nun ficheiro. Non se garda nada no servidor nin se envía a ningures.",
  "problem_report.warning":
    "A túa descrición pode identificar a alguén. Non inclúas contrasinais, datos de pagamento nin información persoal.",
  "problem_report.preview": "Vista previa do informe",
  "problem_report.description_invalid":
    "A descrición supera os 2000 caracteres ou contén caracteres non admitidos.",
  "problem_report.download": "Descarga o informe",
  "problem_report.download_failed": "Non se puido crear a descarga.",
  "problem_report.cloud_scope":
    "Revisa o informe adxunto antes de envialo a Cloud. A descarga garda a actividade deste navegador e a túa descrición nun ficheiro.",
  "problem_report.description_review":
    "Unha persoa administradora pode revisar a túa descrición neste servidor e decidir se a envía.",
  "problem_report.description_direct":
    "Ao enviar este informe tamén envías a túa descrición a Waitron Cloud.",
  "problem_report.description_waiting":
    "A túa descrición está pendente de que a envíe unha persoa administradora.",
  "problem_report.description_queued": "A túa descrición está en cola para o envío.",
  "problem_report.review_title": "Descricións de problemas pendentes de revisión",
  "problem_report.review_empty": "Non hai descricións pendentes de revisión.",
  "problem_report.review_refresh": "Actualiza as descricións",
  "problem_report.review_send": "Envía a descrición",
  "problem_report.review_discard": "Descarta a descrición",
  "problem_report.review_queued": "A descrición está en cola para enviala a Waitron Cloud.",
  "problem_report.review_discarded": "Descartouse a descrición.",
  "problem_report.descriptions_load_failed": "Non se puideron cargar as descricións de problemas.",
  "problem_report.review_failed": "Non se puido completar a solicitude. Téntao de novo.",
  "problem_report.cloud_preview": "Informe adxunto para Cloud",
  "problem_report.send": "Envía a Waitron Cloud",
  "problem_report.sent": "Enviouse a Waitron Cloud.",
  "problem_report.queued": "Gardouse neste servidor. Volverá tentar envialo.",
  "problem_report.refused": "Non se puido enviar o informe.",
  "problem_report.description_refused": "Non se puido enviar o informe coa descrición.",
} satisfies Partial<Record<StringKey, string>>;
