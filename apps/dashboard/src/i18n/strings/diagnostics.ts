import type { StringKey } from "../strings.js";
import { catalanSignInAndShell } from "./sign-in-shell.js";

export const catalanDiagnostics = {
  "diagnostics.title": catalanSignInAndShell["nav.diagnostics"],
  "diagnostics.verbosity.on": "El registre detallat està activat",
  "diagnostics.verbosity.raise": "Activa el registre detallat",
  "diagnostics.verbosity.window": "Es torna al nivell anterior a les {time}",
  "diagnostics.action.pause": "Posa en pausa",
  "diagnostics.action.resume": "Reprèn",
  "diagnostics.action.clear": "Esborra",
  "diagnostics.empty": "Encara no hi ha cap línia al registre.",
  "diagnostics.no_matches": "Cap línia del registre no coincideix amb la cerca.",
  "diagnostics.load_error": "No s’ha pogut carregar el registre.",
  "diagnostics.searched_since":
    "Fins a {limit} coincidències. S’ha consultat el registre des de les {time}.",
  "diagnostics.request_id": "Sol·licitud",
  "diagnostics.filter.level": "Nivell",
  "diagnostics.filter.error": "Errors",
  "diagnostics.filter.warn": "Avisos i errors",
  "diagnostics.filter.info": "Informació, avisos i errors",
  "diagnostics.filter.all": "Tots els nivells (últims 5 minuts)",
  "diagnostics.filter.search": "Cerca al registre",
  "problem_report.description": "Què ha passat?",
  "problem_report.scope":
    "Desa només l’activitat d’aquest navegador en un fitxer que et quedes tu. No es desa res al servidor ni s’envia enlloc.",
  "problem_report.warning":
    "La descripció pot identificar algú. No hi incloguis contrasenyes, dades de pagament ni informació personal.",
  "problem_report.preview": "Previsualització de l’informe",
  "problem_report.description_invalid":
    "La descripció supera els 2.000 caràcters o conté caràcters no admesos.",
  "problem_report.download": "Descarrega l’informe",
  "problem_report.download_failed": "No s’ha pogut preparar la descàrrega.",
  "problem_report.cloud_scope":
    "Revisa l’annex abans d’enviar-lo a Waitron Cloud. La descàrrega desa l’activitat d’aquest navegador i la teva descripció en un fitxer.",
  "problem_report.description_review":
    "Després de desar, pots enviar aquest resum a Waitron Cloud. Un administrador revisa la teva descripció abans d’enviar-la.",
  "problem_report.local_scope": "«Informa d’un problema» desa aquest informe al servidor.",
  "problem_report.readers": "Els responsables i administradors el poden llegir.",
  "problem_report.saved_title": "Informe desat",
  "problem_report.description_direct":
    "Després de desar, pots enviar aquest resum i la teva descripció a Waitron Cloud.",
  "problem_report.description_waiting":
    "La teva descripció està pendent que un administrador l’enviï.",
  "problem_report.description_queued": "La teva descripció és a la cua d’enviament.",
  "problem_report.list": "Informes de problemes",
  "problem_report.refresh": "Actualitza els informes",
  "problem_report.empty": "Encara no hi ha informes de problemes.",
  "problem_report.file_failed": "No s’ha pogut carregar aquest informe.",
  "problem_report.failed": "No s’han pogut carregar els informes de problemes.",
  "problem_report.single": "Informe de problema",
  "problem_report.missing": "Aquest informe ja no està disponible.",
  "problem_report.device": "Dispositiu",
  "problem_report.saved": "Desat",
  "problem_report.details": "Detalls tècnics",
  "problem_report.delete": "Vols eliminar aquest informe?",
  "problem_report.no_description": "Sense descripció",
  "problem_report.heading": "Descripció",
  "problem_report.review_title": "Descripcions de problemes pendents de revisió",
  "problem_report.review_empty": "No hi ha cap descripció pendent de revisió.",
  "problem_report.review_refresh": "Actualitza les descripcions",
  "problem_report.review_send": "Envia la descripció",
  "problem_report.review_discard": "Descarta la descripció",
  "problem_report.review_queued": "La descripció és a la cua per enviar-la a Waitron Cloud.",
  "problem_report.review_discarded": "S’ha descartat la descripció.",
  "problem_report.descriptions_load_failed":
    "No s’han pogut carregar les descripcions de problemes.",
  "problem_report.review_failed": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "problem_report.cloud_preview": "Annex per a Waitron Cloud",
  "problem_report.send": "Envia a Waitron Cloud",
  "problem_report.sent": "S’ha enviat a Waitron Cloud.",
  "problem_report.queued": "L’informe s’ha desat en aquest servidor. Es tornarà a intentar enviar.",
  "problem_report.refused": "No s’ha pogut enviar l’informe.",
  "problem_report.description_refused": "No s’ha pogut enviar l’informe amb la descripció.",
} satisfies Partial<Record<StringKey, string>>;

export const valencianDiagnostics = {
  "problem_report.file_failed": "No s’ha pogut carregar este informe.",
  "problem_report.local_scope": "«Informa d’un problema» guarda este informe en el servidor.",
  "problem_report.readers": "Els responsables i administradors el poden llegir.",
  "problem_report.saved_title": "Informe guardat",
  "problem_report.description_direct":
    "Després de guardar, pots enviar este resum i la teua descripció a Waitron Cloud.",
  "diagnostics.action.resume": "Reprén",
  "diagnostics.no_matches": "Cap línia del registre no coincidix amb la busca.",
  "diagnostics.filter.search": "Busca en el registre",
  "problem_report.scope":
    "Guarda només l’activitat d’este navegador en un fitxer que et quedes tu. No es guarda res en el servidor ni s’envia enlloc.",
  "problem_report.warning":
    "La descripció pot identificar algú. No hi inclogues contrasenyes, dades de pagament ni informació personal.",
  "problem_report.cloud_scope":
    "Revisa l’annex abans d’enviar-lo a Waitron Cloud. La descàrrega guarda l’activitat d’este navegador i la teua descripció en un fitxer.",
  "problem_report.description_review":
    "Després de guardar, pots enviar este resum a Waitron Cloud. Un administrador revisa la teua descripció abans d’enviar-la.",
  "problem_report.description_waiting":
    "La teua descripció està pendent que un administrador l’envie.",
  "problem_report.description_queued": "La teua descripció està en la cua d’enviament.",
  "problem_report.review_queued": "La descripció està en la cua per a enviar-la a Waitron Cloud.",
  "problem_report.queued": "L’informe s’ha guardat en este servidor. Es tornarà a intentar enviar.",
} satisfies Partial<Record<keyof typeof catalanDiagnostics, string>>;
