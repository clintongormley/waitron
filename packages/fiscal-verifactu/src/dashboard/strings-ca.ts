import type { AeatCertificateKey } from "./strings.js";

export const ca: Record<AeatCertificateKey, string> = {
  "aeat_certificate.diagnosis.title": "Diagnostica la connexió",
  "aeat_certificate.diagnosis.source": "Certificat que vols comprovar",
  "aeat_certificate.diagnosis.installed": "Certificat instal·lat",
  "aeat_certificate.diagnosis.candidate": "Substitut triat, sense instal·lar",
  "aeat_certificate.diagnosis.confirm": "Utilitza aquest certificat",
  "aeat_certificate.diagnosis.inspect": "Torna a llegir",
  "aeat_certificate.diagnosis.check": "Comprova",
  "aeat_certificate.diagnosis.again": "Torna a comprovar",
  "aeat_certificate.diagnosis.stop": "Atura",
  "aeat_certificate.diagnosis.revision_changed":
    "El certificat instal·lat ha canviat. La comprovació no ha canviat res.",
  "aeat_certificate.diagnosis.reload_card": "Atura i torna a carregar la fitxa desada",
  "aeat_certificate.diagnosis.edit": "Canvia el fitxer triat",
  "aeat_certificate.diagnosis.sign_in": "Inicia la sessió amb permís per gestionar el sistema",
  "aeat_certificate.diagnosis.authority":
    "Inicia la sessió per comprovar el certificat. Pot canviar el compte del tauler. Hauràs de tornar a triar el fitxer i introduir-ne la contrasenya.",
  "aeat_certificate.diagnosis.missing_authority":
    "Aquest compte no té permís per comprovar certificats.",
  "aeat_certificate.diagnosis.unread": "Encara no s’ha llegit",
  "aeat_certificate.diagnosis.environment": "Entorn configurat",
  "aeat_certificate.diagnosis.destination": "Destinació configurada",
  "aeat_certificate.diagnosis.kind": "Tipus de fitxer del certificat",
  "aeat_certificate.diagnosis.saved": "Registre d’instal·lació desat",
  "aeat_certificate.diagnosis.unverified":
    "Encara no s’ha comparat el registre desat amb el fitxer del certificat.",
  "aeat_certificate.diagnosis.verified":
    "El fitxer del certificat coincideix amb el registre d’instal·lació desat.",
  "aeat_certificate.diagnosis.no_saved": "No hi ha cap registre d’instal·lació desat.",
  "aeat_certificate.diagnosis.observed": "Observació",
  "aeat_certificate.diagnosis.cause": "Causa",
  "aeat_certificate.diagnosis.choices": "Opcions disponibles",
  "aeat_certificate.diagnosis.cause_unknown": "No s’ha determinat la causa. No s’ha canviat res.",
  "aeat_certificate.diagnosis.http":
    "La comprovació ha rebut el codi HTTP {status}. No s’ha determinat la causa. No s’ha canviat res.",
  "aeat_certificate.diagnosis.query":
    "La consulta amb el fitxer del certificat triat ha acabat ({time}). No s’ha instal·lat res. Això no garanteix que el proper enviament tingui èxit.",
  "aeat_certificate.diagnosis.repair": "Aquí no es poden fer reparacions.",
  "aeat_certificate.diagnosis.intro":
    "Obrir aquest tauler no envia res a l’AEAT. «Torna a llegir» comprova el fitxer triat sense contactar amb l’AEAT. «Comprova» fa una sola consulta de lectura a l’AEAT. No envia registres ni instal·la res.",
  "aeat_certificate.diagnosis.busy": "S’està comprovant el fitxer del certificat…",
  "aeat_certificate.diagnosis.unavailable":
    "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "aeat_certificate.diagnosis.copy": "Copia les dades observades",
  "aeat_certificate.diagnosis.copied": "S’han copiat les dades.",
  "aeat_certificate.diagnosis.copy_failed": "El navegador no ha pogut copiar les dades.",
  "aeat_certificate.diagnosis.preproduction": "Preproducció",
  "aeat_certificate.diagnosis.production": "Producció",
  "aeat_certificate.diagnosis.no_candidate":
    "Tria el fitxer de substitució i introdueix-ne la contrasenya. No s’utilitza mai el certificat instal·lat en lloc seu.",
  "aeat_certificate.diagnosis.local-ready":
    "El fitxer del certificat triat ha superat les comprovacions locals. No s’ha fet cap consulta per la xarxa.",
  "aeat_certificate.diagnosis.local-finding":
    "Les comprovacions locals han detectat un problema amb el fitxer del certificat triat.",
  "aeat_certificate.diagnosis.other_taxpayer": "Aquest certificat correspon a un altre NIF.",
  "aeat_certificate.diagnosis.name-lookup-failed":
    "No s’ha pogut resoldre el nom de la destinació.",
  "aeat_certificate.diagnosis.connection-refused": "S’ha rebutjat la connexió.",
  "aeat_certificate.diagnosis.deadline-elapsed": "S’ha esgotat el temps de comprovació.",
  "aeat_certificate.diagnosis.connection-closed":
    "La connexió s’ha tancat abans d’acabar la comprovació.",
  "aeat_certificate.diagnosis.tls-protocol-failed": "Ha fallat la connexió segura.",
  "aeat_certificate.diagnosis.http-response": "S’ha rebut una resposta HTTP.",
  "aeat_certificate.diagnosis.soap-fault": "S’ha rebut un rebuig estructurat de SOAP.",
  "aeat_certificate.diagnosis.reply-unparseable": "No s’ha pogut llegir la resposta.",
  "aeat_certificate.diagnosis.reply-too-large": "La resposta ha superat el límit de mida.",
  "aeat_certificate.diagnosis.cancelled": "S’ha cancel·lat la comprovació.",
  "aeat_certificate.diagnosis.unknown": "La comprovació no ha donat cap resultat.",
  "aeat_certificate.title": "Certificat de l’AEAT",
  "aeat_certificate.load_error": "No s’ha pogut carregar el certificat de l’AEAT.",
  "aeat_certificate.help_label": "Ajuda del certificat de l’AEAT",
  "aeat_certificate.help_guide": "Guia del certificat de l’AEAT",
  "aeat_certificate.help":
    "Amb «Diagnostica la connexió» pots comprovar el fitxer del certificat o fer una consulta de només lectura a l’AEAT.",
  "aeat_certificate.issued_to": "Titular",
  "aeat_certificate.tax_id": "NIF",
  "aeat_certificate.type": "Tipus",
  "aeat_certificate.issued_by": "Emissor",
  "aeat_certificate.valid_from": "Vàlid des de",
  "aeat_certificate.valid_until": "Vàlid fins a",
  "aeat_certificate.installed": "Instal·lat",
  "aeat_certificate.last_accepted": "Últim enviament acceptat",
  "aeat_certificate.matches": "coincideix amb el negoci",
  "aeat_certificate.does_not_match": "no coincideix amb el negoci",
  "aeat_certificate.no_tax_id": "no consta al certificat",
  "aeat_certificate.days_left": "Queden {days} dies",
  "aeat_certificate.not_accepted_on": "L’AEAT no ha acceptat aquest certificat el {date}.",
  "aeat_certificate.expires_tomorrow": "Caduca demà a les {time}",
  "aeat_certificate.expires_today": "Caduca avui a les {time}",
  "aeat_certificate.expired_on": "Ha caducat el {date}",
  "aeat_certificate.during_setup": "durant la configuració",
  "aeat_certificate.not_recorded": "sense registrar",
  "aeat_certificate.none_since_installed": "Cap des de la instal·lació",
  "aeat_certificate.replace": "Substitueix el certificat",
  "aeat_certificate.install": "Instal·la el certificat",
  "aeat_certificate.none_installed":
    "No hi ha cap certificat instal·lat. Els registres fiscals queden pendents fins que se n’instal·li un.",
  "aeat_certificate.not_filing":
    "Aquest servidor no envia registres a l’AEAT i no necessita cap certificat.",
  "aeat_certificate.warning_sello":
    "Aquest certificat caduca el {date}. Demana ara el nou a la FNMT. Un segell electrònic nou pot trigar setmanes.",
  "aeat_certificate.warning_representante":
    "Aquest certificat caduca el {date}. Aconsegueix el nou de la FNMT abans d’aquesta data.",
  "aeat_certificate.urgent": "Aquest certificat caduca d’aquí a {days} dies.",
  "aeat_certificate.urgent_tomorrow": "Aquest certificat caduca demà a les {time}.",
  "aeat_certificate.urgent_today": "Aquest certificat caduca avui a les {time}.",
  "aeat_certificate.urgent_waits":
    "Després, els registres fiscals quedaran pendents fins que s’instal·li un certificat nou. Les vendes continuaran.",
  "aeat_certificate.expired":
    "Aquest certificat ha caducat el {date}. Les vendes continuen, però els registres fiscals queden pendents fins que instal·lis un certificat nou.",
  "aeat_certificate.installed_line":
    "Certificat instal·lat. L’AEAT ha respost a una comprovació amb aquest certificat a les {time}. El proper enviament el farà servir.",
  "aeat_certificate.practice.none_installed": "No hi ha cap certificat instal·lat.",
  "aeat_certificate.practice.installed_line":
    "Certificat instal·lat. L’AEAT ha acceptat aquest certificat.",
  "aeat_certificate.practice.not_accepted_on":
    "L’AEAT no va acceptar aquest certificat el {date}. No en va donar el motiu.",
  "aeat_certificate.practice.refused_for":
    "L’AEAT va rebutjar aquest certificat per al NIF {taxId} el {date}.",
  "aeat_certificate.practice.accepted": "Acceptat per l’AEAT",
  "aeat_certificate.kind.sello": "Segell electrònic",
  "aeat_certificate.kind.representante": "Representant",
  "aeat_certificate.dialog.title": "Substitueix el certificat de l’AEAT",
  "aeat_certificate.dialog.intro":
    "Waitron comprova el certificat nou amb l’AEAT abans de substituir l’actual. Les vendes continuen.",
  "aeat_certificate.dialog.file_label": "Fitxer del certificat (.pfx o .p12)",
  "aeat_certificate.dialog.file_drop": "Deixa anar aquí el fitxer del certificat",
  "aeat_certificate.dialog.file_choose": "Tria un fitxer",
  "aeat_certificate.dialog.file_replace": "Tria un altre fitxer",
  "aeat_certificate.dialog.file_preview": "Fitxer del certificat",
  "aeat_certificate.dialog.passphrase_label": "Contrasenya del certificat",
  "aeat_certificate.dialog.show_passphrase": "Mostra la contrasenya del certificat",
  "aeat_certificate.dialog.hide_passphrase": "Amaga la contrasenya del certificat",
  "aeat_certificate.dialog.passphrase_shown": "Contrasenya visible",
  "aeat_certificate.dialog.passphrase_hidden": "Contrasenya oculta",
  "aeat_certificate.dialog.cancel": "Cancel·la",
  "aeat_certificate.dialog.save": "Desa",
  "aeat_certificate.dialog.busy": "S’està comprovant amb l’AEAT…",
  "aeat_certificate.refused.too_large": "El fitxer és massa gran per ser un certificat.",
  "aeat_certificate.refused.unavailable": "El servidor no ha pogut comprovar aquest certificat.",
  "aeat_certificate.refused.unreadable": "Waitron no pot llegir aquest fitxer de certificat.",
  "aeat_certificate.refused.old_encryption": "El fitxer fa servir un xifratge antic.",
  "aeat_certificate.refused.no_private_key": "El fitxer no conté la clau privada.",
  "aeat_certificate.go_live.valid_until": "Vàlid fins al {date}",
  "aeat_certificate.go_live.expires_on": "Caduca el {date} · queden {days} dies",
  "aeat_certificate.go_live.after_expiry":
    "Després, les vendes continuen, però no s’envien a l’Agència Tributària fins que se n’instal·li un de nou.",
  "aeat_certificate.go_live.not_accepted":
    "L’Agència Tributària no el va acceptar el {date}. No en va donar el motiu.",
  "aeat_certificate.go_live.other_taxpayer": "És del NIF {nif}, no del {taxId}",
  "aeat_certificate.go_live.not_for_tax_id": "No serveix per al NIF {taxId}",
  "aeat_certificate.go_live.unusable": "Aquest certificat no es pot fer servir",
  "aeat_certificate.go_live.valid_from": "Vàlid només a partir del {date}",
  "aeat_certificate.go_live.new": "Certificat nou",
  "aeat_certificate.go_live.another": "Fes servir un altre certificat",
  "aeat_certificate.go_live.needed":
    "El servidor necessita el certificat de {name} per enviar les teves vendes a l’Agència Tributària.",
  "aeat_certificate.go_live.refused_expired": "Aquest certificat ha caducat.",
  "aeat_certificate.go_live.refused_not_yet_valid": "Aquest certificat encara no és vàlid.",
  "aeat_certificate.refused.passphrase_wrong": "La contrasenya no obre el fitxer.",
  "aeat_certificate.refused.expired": "Aquest certificat ha caducat el {date}.",
  "aeat_certificate.refused.not_yet_valid": "Aquest certificat només és vàlid a partir del {date}.",
  "aeat_certificate.refused.same": "Aquest certificat ja està instal·lat.",
  "aeat_certificate.refused.other_taxpayer":
    "Aquest certificat correspon al NIF {nif}, no al {taxpayerNif}.",
  "aeat_certificate.refused.unreachable": "Waitron no ha pogut contactar amb l’AEAT.",
  "aeat_certificate.refused.closed":
    "L’AEAT ha tancat la connexió i pot haver rebutjat aquest certificat.",
  "aeat_certificate.refused.not_accepted": "L’AEAT no ha acceptat aquest certificat.",
  "aeat_certificate.refused.aeat_refused":
    "L’AEAT ha rebutjat aquest certificat per al NIF {taxpayerNif} ({codigo}).",
  "aeat_certificate.refused.aeat_fault":
    "L’AEAT ha respost amb un error ({faultCode} {faultReason}).",
  "aeat_certificate.refused.aeat_http": "L’AEAT ha respost amb l’error HTTP {status}.",
  "aeat_certificate.refused.check_failed":
    "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "nav.fiscal_filing": "Enviament fiscal",
  "fiscal_filing.title": "Enviament fiscal",
  "fiscal_filing.load_error": "No s’ha pogut carregar l’informe d’enviament fiscal.",
  "fiscal_filing.read_at": "Última lectura: {time}",
  "fiscal_filing.refresh": "Actualitza",
  "fiscal_filing.export": "Exporta els casos per a l’assessor fiscal",
  "fiscal_filing.practice":
    "Les vendes de pràctica no s’envien mai a l’Agència Tributària. Aquest informe les mostra com a acceptades.",
  "fiscal_filing.practice_accepted": "Pràctica: es mostra com a acceptat.",
  "fiscal_filing.not_filing": "Aquest servidor no envia registres de facturació a l’AEAT.",
  "fiscal_filing.awaiting_certificate":
    "No es pot enviar res fins que s’instal·li el certificat de l’AEAT.",
  "fiscal_filing.conflict.stopped":
    "Aquest servidor ha deixat d’emetre factures per un conflicte d’identitat.",
  "fiscal_filing.conflict.open": "Obre la recuperació del conflicte",
  "fiscal_filing.conflict.reply.fiscal.huella_divergente":
    "L’AEAT ja té un registre diferent per a la factura {number} i ha rebutjat el d’aquest servidor.",
  "fiscal_filing.conflict.reply.fiscal.duplicado_anulado":
    "L’AEAT té la factura {number} com a anul·lada i ha rebutjat el registre d’aquest servidor.",
  "fiscal_filing.conflict.lookup":
    "A l’AEAT, l’estat de la factura {number} és «{state}» i les dades no coincideixen amb el registre d’aquest servidor.",
  "fiscal_filing.conflict.lookup_unknown":
    "L’AEAT té la factura {number} i les dades no coincideixen amb el registre d’aquest servidor.",
  "fiscal_filing.conflict.state.Correcto": "acceptada",
  "fiscal_filing.conflict.state.AceptadoConErrores": "acceptada amb errors",
  "fiscal_filing.conflict.state.Anulado": "anul·lada",
  "fiscal_filing.conflict.status": "Estat a l’AEAT",
  "fiscal_filing.conflict.reply_words": "Resposta de l’AEAT",
  "fiscal_filing.conflict.fingerprint": "Empremta de l’AEAT",
  "fiscal_filing.conflict.series":
    "L’AEAT té la factura {number}, però aquest servidor no l’ha emesa.",
  "fiscal_filing.conflict.cancelled": "La factura {number} consta com a anul·lada a l’AEAT.",
  "fiscal_filing.conflict.no_evidence":
    "No s’ha desat la resposta de l’AEAT per a la factura {number}.",
  "fiscal_filing.conflict.seen": "Detectat: {time}",
  "fiscal_filing.progress": "Estat dels enviaments",
  "fiscal_filing.state.pendiente": "Pendents",
  "fiscal_filing.state.enviando": "En curs",
  "fiscal_filing.state.aceptado": "Acceptats",
  "fiscal_filing.state.aceptado_con_errores": "Acceptats amb errors",
  "fiscal_filing.state.rechazado": "Rebutjats",
  "fiscal_filing.state.retenido": "Apartats",
  "fiscal_filing.oldest_waiting": "Pendent més antic",
  "fiscal_filing.last_accepted": "Últim acceptat",
  "fiscal_filing.none": "Cap",
  "fiscal_filing.cases": "Casos d’enviament",
  "fiscal_filing.warnings": "Avisos",
  "fiscal_filing.warnings.none": "No hi ha avisos oberts.",
  "fiscal_filing.warnings.bounded":
    "Es mostren els {shown} avisos més recents d’un total de {total}. Exporta’ls per veure’ls tots.",
  "fiscal_filing.warnings.reply": "Respostes de l’AEAT que no coincideixen amb l’enviament",
  "fiscal_filing.warnings.reply.line":
    "La resposta de l’AEAT als {sent} registres enviats junts tenia un nombre de línies diferent ({lines}). Waitron no n’ha aplicat cap.",
  "fiscal_filing.warnings.reply.seen": "Vist: {time}",
  "fiscal_filing.warnings.reply.now":
    "En rebre la resposta, Waitron ha tornat a deixar pendents d’enviament tots els registres. L’estat actual de cadascun figura a «Detalls tècnics».",
  "fiscal_filing.warnings.reply.csv": "Codi de l’enviament (CSV)",
  "fiscal_filing.warnings.reply.sent": "Registres enviats",
  "fiscal_filing.warnings.reply.lines": "Línies de l’AEAT",
  "fiscal_filing.warnings.reply.first":
    "Són les línies de la primera resposta de l’AEAT amb aquest avís obert. Una resposta posterior pot ser diferent.",
  "fiscal_filing.warnings.record": "Factures amb un avís de la comprovació de Waitron",
  "fiscal_filing.warnings.record.totals":
    "Els totals de la factura {number} ({date}) no quadren amb les línies d’impostos.",
  "fiscal_filing.warnings.record.flagged":
    "La factura {number} ({date}) conté un detall que l’AEAT accepta però pot assenyalar.",
  "fiscal_filing.warnings.record.totals_unknown":
    "Els totals d’una factura no quadren amb les línies d’impostos. Registrat ({time}).",
  "fiscal_filing.warnings.record.flagged_unknown":
    "Una factura conté un detall que l’AEAT accepta però pot assenyalar. Registrat ({time}).",
  "fiscal_filing.warnings.record.fields": "Camps i codis de comprovació",
  "fiscal_filing.history": "Possibles buits a l’historial",
  "fiscal_filing.history.not_issued": "Factures que té l’AEAT i que aquest servidor no ha emès",
  "fiscal_filing.history.not_issued.line":
    "L’AEAT té la factura {number} ({date}), però aquest servidor no l’ha emesa.",
  "fiscal_filing.history.not_issued.system": "Sistema de facturació segons l’AEAT",
  "fiscal_filing.history.not_issued.none": "No se n’ha trobat cap.",
  "fiscal_filing.history.identity": "Canvis d’identitat sense traspàs",
  "fiscal_filing.history.identity.line":
    "La identitat fiscal ha canviat de {earlier} a {new} sense traspàs. L’última factura que aquest servidor conserva amb la identitat {earlier} és la {number}. Pot haver-hi factures amb la identitat {earlier} que aquest servidor no tingui.",
  "fiscal_filing.history.identity.line_none_held":
    "La identitat fiscal ha canviat de {earlier} a {new} sense traspàs. Aquest servidor no conserva cap factura amb la identitat {earlier}. Pot haver-hi factures amb la identitat {earlier} que aquest servidor no tingui.",
  "fiscal_filing.history.identity.invoice": "{number} ({date})",
  "fiscal_filing.history.identity.changed": "Canvi: {time}",
  "fiscal_filing.history.identity.none": "No se n’ha trobat cap.",
  "fiscal_filing.cases.none": "Cap cas necessita una decisió.",
  "fiscal_filing.case_unavailable": "Aquest cas d’enviament ja no està disponible.",
  "fiscal_filing.cases.bounded": "Els {shown} més recents d’un total de {total}",
  "fiscal_filing.cases.range": "{from}–{to} de {total}",
  "fiscal_filing.cases.previous": "Pàgina anterior",
  "fiscal_filing.cases.next": "Pàgina següent",
  "fiscal_filing.column.opened": "Obertura",
  "fiscal_filing.column.invoice": "Factura",
  "fiscal_filing.column.reason": "Motiu",
  "fiscal_filing.column.code": "Codi de l’AEAT",
  "fiscal_filing.view": "Mostra el cas",
  "fiscal_filing.close": "Tanca",
  "fiscal_filing.put_right.heading": "Corregeix la descripció",
  "fiscal_filing.put_right.intro":
    "L’AEAT ha rebutjat la descripció de l’operació d’aquest registre. Quan enviïs el registre amb la descripció corregida, la factura conservarà el número i els imports.",
  "fiscal_filing.put_right.aeat": "Resposta de l’AEAT",
  "fiscal_filing.put_right.description": "Descripció de l’operació",
  "fiscal_filing.put_right.description_too_long": "La descripció no pot superar els 500 caràcters.",
  "fiscal_filing.put_right.description_control":
    "La descripció conté un caràcter invisible que l’AEAT no accepta. Pot provenir d’un text enganxat.",
  "fiscal_filing.put_right.send": "Envia l’esmena",
  "fiscal_filing.put_right.stop": "Atura",
  "fiscal_filing.put_right.sign_in": "Inicia la sessió com a administrador per corregir-ho",
  "fiscal_filing.put_right.resend.confirm":
    "Waitron tornarà a enviar {number} del {date} a l’AEAT, amb el mateix número, la mateixa data i els mateixos imports.",
  "fiscal_filing.put_right.resend.send": "Torna a enviar",
  "fiscal_filing.again.line": "{count} factures rebutjades amb el codi {code} de l’AEAT",
  "fiscal_filing.again.send": "Torna a enviar-ne {count}",
  "fiscal_filing.again.ask": "Vols tornar a enviar {count} factures?",
  "fiscal_filing.again.ask_one": "Vols tornar a enviar 1 factura?",
  "fiscal_filing.again.said": "L’AEAT les ha rebutjades amb el codi {code}",
  "fiscal_filing.again.said_one": "L’AEAT l’ha rebutjada amb el codi {code}",
  "fiscal_filing.again.same": "Conserven els mateixos números, dates i imports.",
  "fiscal_filing.again.same_one":
    "Conserva el mateix número, la mateixa data i els mateixos imports.",
  "fiscal_filing.again.may": "L’AEAT pot tornar a rebutjar-les si la causa continua.",
  "fiscal_filing.again.may_one": "L’AEAT pot tornar a rebutjar-la si la causa continua.",
  "fiscal_filing.again.preparing": "S’estan preparant: {done} de {total}…",
  "fiscal_filing.again.left": "{left} de les {total} factures no s’han tornat a enviar.",
  "fiscal_filing.again.left_one": "1 de les {total} factures no s’ha tornat a enviar.",
  "fiscal_filing.again.done": "{count} factures es tornaran a enviar a l’AEAT.",
  "fiscal_filing.again.done_one": "1 factura es tornarà a enviar a l’AEAT.",
  "fiscal_filing.again.gone":
    "Aquestes factures ja s’han tornat a enviar o han canviat. No s’ha enviat res més.",
  "fiscal_filing.put_right.replace.heading": "Corregeix",
  "fiscal_filing.put_right.replace.intro":
    "L’AEAT ha rebutjat aquesta factura simplificada perquè tenia una data futura. Quan indiquis el dia real de la venda, Waitron emetrà un tiquet rectificatiu que la substituirà.",
  "fiscal_filing.put_right.replace.intro_full":
    "L’AEAT ha rebutjat aquesta factura completa perquè tenia una data futura. Quan indiquis el dia real de la venda, Waitron emetrà una factura rectificativa que la substituirà a nom del mateix client.",
  "fiscal_filing.put_right.replace.intro_correction":
    "L’AEAT ha rebutjat aquesta rectificació perquè tenia una data futura.",
  "fiscal_filing.put_right.replace.confirm_correction":
    "Waitron tornarà a emetre la rectificació {number} del {date}, amb data {today}.",
  "fiscal_filing.put_right.replace.day": "Dia real de la venda",
  "fiscal_filing.put_right.replace.day_after_today": "La data no pot ser posterior a avui.",
  "fiscal_filing.put_right.replace.day_after_invoice":
    "La data no pot ser posterior a la de la factura, {date}.",
  "fiscal_filing.put_right.replace.confirm":
    "Waitron emetrà un tiquet rectificatiu amb data {today} que substituirà la factura {number} del {date}, d’un total de {total}.",
  "fiscal_filing.put_right.replace.confirm_full":
    "Waitron emetrà una factura rectificativa amb data {today} que substituirà la factura {number} del {date}, d’un total de {total}.",
  "fiscal_filing.put_right.replace.undated":
    "El servidor ara no pot posar data al tiquet rectificatiu. No es pot enviar res.",
  "fiscal_filing.put_right.replace.undated_full":
    "El servidor ara no pot posar data a la factura rectificativa. No es pot enviar res.",
  "fiscal_filing.put_right.replace.order": "La factura rebutjada no canviarà.",
  "fiscal_filing.put_right.replace.order_correction": "La rectificació rebutjada no canviarà.",
  "fiscal_filing.put_right.replace.day_differs":
    "La data del servidor ({server}) i la del local segons el rellotge d’aquest dispositiu ({device}) no coincideixen.",
  "fiscal_filing.put_right.replace.send": "Envia el tiquet rectificatiu",
  "fiscal_filing.put_right.replace.send_full": "Envia la factura rectificativa",
  "fiscal_filing.put_right.replace.issued":
    "S’ha emès el tiquet rectificatiu. Per imprimir-lo, obre’l a «Comptes» en una caixa.",
  "fiscal_filing.put_right.replace.issued_emailed":
    "S’ha emès el tiquet rectificatiu i s’està enviant per correu electrònic al client.",
  "fiscal_filing.put_right.replace.issued_emailed_full":
    "S’ha emès la factura rectificativa i s’està enviant per correu electrònic al client.",
  "fiscal_filing.put_right.replace.issued_printed":
    "S’ha emès el tiquet rectificatiu i s’ha enviat a la impressora.",
  "fiscal_filing.put_right.replace.issued_printed_full":
    "S’ha emès la factura rectificativa i s’ha enviat a la impressora.",
  "fiscal_filing.put_right.replace.issued_not_emailed":
    "S’ha emès la factura rectificativa sense imprimir-la ni enviar-la per correu electrònic. Per imprimir-la o enviar-la, obre-la a «Comptes» en una caixa.",
  "fiscal_filing.put_right.none.not-yet":
    "Waitron encara no ho pot corregir. El cas continua obert.",
  "fiscal_filing.put_right.none.full-invoice":
    "Waitron encara no ho pot corregir. Cal una factura rectificativa que Waitron encara no pot emetre.",
  "fiscal_filing.put_right.none.voided":
    "La factura s’ha anul·lat a Waitron i l’AEAT no l’ha tinguda mai. No hi ha res per enviar ni corregir. El cas continua obert.",
  "fiscal_filing.put_right.none.set-aside":
    "L’AEAT no ha tingut mai la factura que s’anul·la. No hi ha res per enviar ni corregir. El cas continua obert.",
  "fiscal_filing.put_right.none.credit":
    "Aquest abonament ha anul·lat el tiquet {receipt} en convertir-lo en la factura completa {invoice}. Waitron no té confirmació que l’Agència Tributària tingui tots dos documents.",
  "fiscal_filing.put_right.none.credit_unnamed":
    "Aquest abonament ha anul·lat un tiquet en convertir-lo en factura completa. Waitron no té confirmació que l’Agència Tributària tingui tots dos documents.",
  "fiscal_filing.put_right.none.reissued":
    "L’Agència Tributària ha rebutjat la factura completa {invoice}, emesa a partir del tiquet {receipt}. Waitron no la pot corregir.",
  "fiscal_filing.refused.signed_out": "No has iniciat la sessió.",
  "fiscal_filing.refused.admin": "Només un administrador pot corregir-ho.",
  "fiscal_filing.refused.fresh_sign_in":
    "Fa massa temps que has iniciat la sessió. No s’ha enviat res.",
  "fiscal_filing.refused.clock_unconfirmed": "El servidor espera que se’n confirmi l’hora.",
  "fiscal_filing.refused.clock_unusable": "L’hora del servidor és incorrecta. No s’ha enviat res.",
  "fiscal_filing.refused.time_zone":
    "El servidor no ha pogut comprovar la zona horària del local. No s’ha enviat res.",
  "fiscal_filing.refused.zone_missing":
    "El local no té cap zona horària definida. No s’ha enviat res.",
  "fiscal_filing.refused.zone_invalid":
    "El servidor no reconeix la zona horària desada per al local. No s’ha enviat res.",
  "fiscal_filing.refused.zone_restart":
    "Cal reiniciar el servidor perquè utilitzi la zona horària desada. No s’ha enviat res.",
  "fiscal_filing.refused.zone_unchecked":
    "El servidor encara no ha comprovat la zona horària del local. No s’ha enviat res.",
  "fiscal_filing.refused.zone_box":
    "Aquest servidor no figura a la llista de servidors del local. No s’ha enviat res.",
  "fiscal_filing.refused.set_zone": "Defineix la zona horària",
  "fiscal_filing.refused.not_main": "Aquest servidor ja no envia les factures del local a l’AEAT.",
  "fiscal_filing.refused.changed":
    "El cas ja s’ha corregit, ha canviat o se n’ha anul·lat la factura a Waitron. No s’ha enviat res més.",
  "fiscal_filing.refused.not_sent":
    "Waitron no ha pogut acceptar la sol·licitud. No s’ha enviat res. És un error de Waitron i el cas continua obert.",
  "fiscal_filing.refused.disk_full": "El disc del servidor és ple. No s’ha enviat res.",
  "fiscal_filing.refused.record_invalid":
    "El registre preparat per Waitron no ha superat la comprovació interna. No s’ha enviat res. És un error de Waitron i el cas continua obert.",
  "fiscal_filing.refused.fingerprint":
    "Ha fallat la comprovació de l’empremta dels registres de facturació del servidor. No s’ha enviat res. És un error de Waitron i el cas continua obert.",
  "fiscal_filing.refused.try_again":
    "Aquest cop el servidor no ha pogut afegir el registre nou als registres de facturació. No s’ha enviat res.",
  "fiscal_filing.refused.setup":
    "El servidor ha detectat un problema en la configuració de facturació. No s’ha enviat res. És un error de Waitron i el cas continua obert.",
  "fiscal_filing.refused.operation_date":
    "El servidor ha rebutjat la data. No pot ser posterior a avui ni a la data de la factura, ni de fa més de vint anys.",
  "fiscal_filing.refused.replacement_not_first":
    "Aquesta factura ja s’ha substituït. No s’ha enviat res i el cas continua obert.",
  "fiscal_filing.refused.bill_reopened":
    "S’ha reobert el compte d’aquesta factura. No s’ha enviat res i el cas continua obert.",
  "fiscal_filing.refused.correction_unsupported":
    "L’AEAT té o encara pot rebre un altre registre de la factura. Substituir-la podria comptar la venda dues vegades. No s’ha enviat res i aquí no s’hi pot fer res més. El cas continua obert.",
  "fiscal_filing.refused.corrects_a_correction":
    "La venda d’aquest registre ja en rectifica una altra i només es pot tornar a rectificar una substitució. No s’ha enviat res i aquí no s’hi pot fer res més. El cas continua obert.",
  "fiscal_filing.refused.no_corrective_series":
    "Waitron no ha pogut emetre el tiquet rectificatiu. No s’ha enviat res. És un error de Waitron. El cas continua obert.",
  "fiscal_filing.refused.no_full_corrective_series":
    "Waitron no ha pogut emetre la factura rectificativa. No s’ha enviat res. És un error de Waitron. El cas continua obert.",
  "fiscal_filing.refused.correction_breakdown":
    "La suma de les bases i l’IVA de cada tipus no coincideix amb el total del tiquet rectificatiu. No s’ha enviat res.",
  "fiscal_filing.refused.taxpayer_domicile":
    "Falta el domicili fiscal del negoci, obligatori a la factura completa. No s’ha enviat res. La factura es va emetre amb domicili. És un error de Waitron i el cas continua obert.",
  "fiscal_filing.cause.fiscal.registro_rechazado": "Rebutjat",
  "fiscal_filing.cause.fiscal.aceptado_con_errores": "Acceptat amb errors",
  "fiscal_filing.cause.fiscal.anulacion_retenida": "Anul·lació apartada",
  "fiscal_filing.cause.fiscal.huella_divergente": "L’AEAT té un registre diferent",
  "fiscal_filing.cause.fiscal.duplicado_anulado": "Anul·lada a l’AEAT",
  "fiscal_filing.now.fiscal.registro_rechazado": "Els registres posteriors es continuen enviant.",
  "fiscal_filing.now.fiscal.aceptado_con_errores":
    "L’AEAT ha desat el registre i el considera acceptat amb l’error indicat.",
  "fiscal_filing.now.fiscal.anulacion_retenida":
    "Aquesta anul·lació no s’envia perquè l’AEAT ha rebutjat la factura que anul·la.",
  "fiscal_filing.now.fiscal.huella_divergente": "El registre s’ha rebutjat i no es torna a enviar.",
  "fiscal_filing.now.fiscal.duplicado_anulado":
    "L’AEAT té la factura com a anul·lada. El registre s’ha rebutjat i no es torna a enviar.",
  "fiscal_filing.now.lookup":
    "S’ha detectat en consultar la factura a l’AEAT. La consulta no canvia la manera d’enviar el registre.",
  "fiscal_filing.now.stopped":
    "Mentre el conflicte continuï actiu, aquest servidor no emetrà factures.",
  "fiscal_filing.detail.invoice": "Factura",
  "fiscal_filing.detail.issuer": "NIF de l’emissor",
  "fiscal_filing.detail.kind": "Què és",
  "fiscal_filing.kind.F1": "Una factura completa que identifica el client.",
  "fiscal_filing.kind.F2":
    "Una factura simplificada, és a dir, un tiquet que no identifica cap client.",
  "fiscal_filing.kind.F3": "Una factura completa que substitueix factures simplificades anteriors.",
  "fiscal_filing.kind.R5": "Un tiquet rectificatiu que corregeix un tiquet anterior.",
  "fiscal_filing.kind.corrective":
    "Una factura rectificativa que corregeix una factura completa anterior.",
  "fiscal_filing.kind.anulacion": "L’anul·lació d’una factura anterior.",
  "fiscal_filing.kind.other": "Un registre de facturació.",
  "fiscal_filing.detail.state": "Estat actual",
  "fiscal_filing.record_state.pendiente": "Pendent d’enviament a l’AEAT.",
  "fiscal_filing.record_state.enviando": "S’està enviant a l’AEAT.",
  "fiscal_filing.record_state.aceptado": "L’AEAT l’ha acceptat.",
  "fiscal_filing.record_state.aceptado_con_errores":
    "L’AEAT l’ha acceptat i ha assenyalat un error.",
  "fiscal_filing.record_state.rechazado": "L’AEAT l’ha rebutjat.",
  "fiscal_filing.record_state.retenido": "Apartat. No s’envia.",
  "fiscal_filing.detail.recorded": "Registrat",
  "fiscal_filing.technical": "Detalls tècnics",
  "fiscal_filing.detail.record_code": "Tipus de registre (codi de l’AEAT)",
  "fiscal_filing.detail.invoice_code": "Tipus de factura (codi de l’AEAT)",
  "fiscal_filing.detail.then_code": "Codi de l’AEAT en obrir el cas",
  "fiscal_filing.detail.latest_code": "Últim codi de l’AEAT",
  "fiscal_filing.detail.total": "Total",
  "fiscal_filing.detail.total_value": "{total}, amb {tax} d’IVA inclòs",
  "fiscal_filing.detail.generated": "Generat",
  "fiscal_filing.detail.installation": "Instal·lació",
  "fiscal_filing.detail.fingerprint": "Empremta",
  "fiscal_filing.detail.previous": "Empremta anterior",
  "fiscal_filing.detail.then": "Resposta de l’AEAT en obrir el cas",
  "fiscal_filing.detail.latest": "Última resposta de l’AEAT",
  "fiscal_filing.detail.sent": "enviat: {time}",
  "fiscal_filing.detail.observations": "Què ha dit l’AEAT sobre la factura",
  "fiscal_filing.detail.observation": "Intent {attempt}, {time}: {state} {code} {description}",
  "fiscal_filing.detail.lookup": "Consulta, {time}: a l’AEAT consta com a {state}",
  "fiscal_filing.detail.theirs": "Empremta de l’AEAT: {fingerprint}",
  "fiscal_filing.detail.ours": "Empremta del servidor: {fingerprint}",
  "fiscal_filing.detail.now": "Què passa ara",
};
export const valencia: Partial<Record<AeatCertificateKey, string>> = {
  "aeat_certificate.diagnosis.confirm": "Utilitza este certificat",
  "aeat_certificate.diagnosis.stop": "Para",
  "aeat_certificate.diagnosis.reload_card": "Para i torna a carregar la fitxa guardada",
  "aeat_certificate.diagnosis.missing_authority":
    "Este compte no té permís per comprovar certificats.",
  "aeat_certificate.diagnosis.saved": "Registre d’instal·lació guardat",
  "aeat_certificate.diagnosis.unverified":
    "Encara no s’ha comparat el registre guardat amb el fitxer del certificat.",
  "aeat_certificate.diagnosis.verified":
    "El fitxer del certificat coincidix amb el registre d’instal·lació guardat.",
  "aeat_certificate.diagnosis.no_saved": "No hi ha cap registre d’instal·lació guardat.",
  "aeat_certificate.diagnosis.query":
    "La consulta amb el fitxer del certificat triat ha acabat ({time}). No s’ha instal·lat res. Això no garantix que el proper enviament tinga èxit.",
  "aeat_certificate.diagnosis.repair": "Ací no es poden fer reparacions.",
  "aeat_certificate.diagnosis.intro":
    "Obrir este tauler no envia res a l’AEAT. «Torna a llegir» comprova el fitxer triat sense contactar amb l’AEAT. «Comprova» fa una sola consulta de lectura a l’AEAT. No envia registres ni instal·la res.",
  "aeat_certificate.diagnosis.no_candidate":
    "Tria el fitxer de substitució i introduïx-ne la contrasenya. No s’utilitza mai el certificat instal·lat en lloc seu.",
  "aeat_certificate.diagnosis.other_taxpayer": "Este certificat correspon a un altre NIF.",
  "aeat_certificate.matches": "coincidix amb el negoci",
  "aeat_certificate.does_not_match": "no coincidix amb el negoci",
  "aeat_certificate.not_accepted_on": "L’AEAT no ha acceptat este certificat el {date}.",
  "aeat_certificate.expires_today": "Caduca hui a les {time}",
  "aeat_certificate.replace": "Substituïx el certificat",
  "aeat_certificate.none_installed":
    "No hi ha cap certificat instal·lat. Els registres fiscals queden pendents fins que se n’instal·le un.",
  "aeat_certificate.not_filing":
    "Este servidor no envia registres a l’AEAT i no necessita cap certificat.",
  "aeat_certificate.warning_sello":
    "Este certificat caduca el {date}. Demana ara el nou a la FNMT. Un segell electrònic nou pot trigar setmanes.",
  "aeat_certificate.warning_representante":
    "Este certificat caduca el {date}. Aconseguix el nou de la FNMT abans d’esta data.",
  "aeat_certificate.urgent": "Este certificat caduca d’ací a {days} dies.",
  "aeat_certificate.urgent_tomorrow": "Este certificat caduca demà a les {time}.",
  "aeat_certificate.urgent_today": "Este certificat caduca hui a les {time}.",
  "aeat_certificate.urgent_waits":
    "Després, els registres fiscals quedaran pendents fins que s’instal·le un certificat nou. Les vendes continuaran.",
  "aeat_certificate.expired":
    "Este certificat ha caducat el {date}. Les vendes continuen, però els registres fiscals queden pendents fins que instal·les un certificat nou.",
  "aeat_certificate.installed_line":
    "Certificat instal·lat. L’AEAT ha respost a una comprovació amb este certificat a les {time}. El proper enviament el farà servir.",
  "aeat_certificate.practice.not_accepted_on":
    "L’AEAT no va acceptar este certificat el {date}. No en va donar el motiu.",
  "aeat_certificate.practice.refused_for":
    "L’AEAT va rebutjar este certificat per al NIF {taxId} el {date}.",
  "aeat_certificate.practice.installed_line":
    "Certificat instal·lat. L’AEAT ha acceptat este certificat.",
  "aeat_certificate.dialog.title": "Substituïx el certificat de l’AEAT",
  "aeat_certificate.dialog.file_drop": "Deixa anar ací el fitxer del certificat",
  "aeat_certificate.dialog.save": "Guarda",
  "aeat_certificate.refused.unavailable": "El servidor no ha pogut comprovar este certificat.",
  "aeat_certificate.refused.unreadable": "Waitron no pot llegir este fitxer de certificat.",
  "aeat_certificate.go_live.after_expiry":
    "Després, les vendes continuen, però no s’envien a l’Agència Tributària fins que se n’instal·le un de nou.",
  "aeat_certificate.go_live.needed":
    "El servidor necessita el certificat de {name} per a enviar les teues vendes a l’Agència Tributària.",
  "aeat_certificate.go_live.not_for_tax_id": "No servix per al NIF {taxId}",
  "aeat_certificate.go_live.unusable": "Este certificat no es pot usar",
  "aeat_certificate.go_live.refused_expired": "Este certificat ha caducat.",
  "aeat_certificate.go_live.refused_not_yet_valid": "Este certificat encara no és vàlid.",
  "aeat_certificate.refused.passphrase_wrong": "La contrasenya no obri el fitxer.",
  "aeat_certificate.refused.expired": "Este certificat ha caducat el {date}.",
  "aeat_certificate.refused.not_yet_valid": "Este certificat només és vàlid a partir del {date}.",
  "aeat_certificate.refused.same": "Este certificat ja està instal·lat.",
  "aeat_certificate.refused.other_taxpayer":
    "Este certificat correspon al NIF {nif}, no al {taxpayerNif}.",
  "aeat_certificate.refused.closed":
    "L’AEAT ha tancat la connexió i pot haver rebutjat este certificat.",
  "aeat_certificate.refused.not_accepted": "L’AEAT no ha acceptat este certificat.",
  "aeat_certificate.refused.aeat_refused":
    "L’AEAT ha rebutjat este certificat per al NIF {taxpayerNif} ({codigo}).",
  "fiscal_filing.practice":
    "Les vendes de pràctica no s’envien mai a l’Agència Tributària. Este informe les mostra com a acceptades.",
  "fiscal_filing.practice_accepted": "Pràctica: es mostra com a acceptat.",
  "fiscal_filing.not_filing": "Este servidor no envia registres de facturació a l’AEAT.",
  "fiscal_filing.awaiting_certificate":
    "No es pot enviar res fins que s’instal·le el certificat de l’AEAT.",
  "fiscal_filing.conflict.stopped":
    "Este servidor ha deixat d’emetre factures per un conflicte d’identitat.",
  "fiscal_filing.conflict.open": "Obri la recuperació del conflicte",
  "fiscal_filing.conflict.reply.fiscal.huella_divergente":
    "L’AEAT ja té un registre diferent per a la factura {number} i ha rebutjat el d’este servidor.",
  "fiscal_filing.conflict.reply.fiscal.duplicado_anulado":
    "L’AEAT té la factura {number} com a anul·lada i ha rebutjat el registre d’este servidor.",
  "fiscal_filing.conflict.lookup":
    "A l’AEAT, l’estat de la factura {number} és «{state}» i les dades no coincidixen amb el registre d’este servidor.",
  "fiscal_filing.conflict.lookup_unknown":
    "L’AEAT té la factura {number} i les dades no coincidixen amb el registre d’este servidor.",
  "fiscal_filing.conflict.series":
    "L’AEAT té la factura {number}, però este servidor no l’ha emesa.",
  "fiscal_filing.conflict.no_evidence":
    "No s’ha guardat la resposta de l’AEAT per a la factura {number}.",
  "fiscal_filing.warnings.bounded":
    "Es mostren els {shown} avisos més recents d’un total de {total}. Exporta’ls per a vore’ls tots.",
  "fiscal_filing.warnings.reply": "Respostes de l’AEAT que no coincidixen amb l’enviament",
  "fiscal_filing.warnings.reply.first":
    "Són les línies de la primera resposta de l’AEAT amb este avís obert. Una resposta posterior pot ser diferent.",
  "fiscal_filing.history.not_issued": "Factures que té l’AEAT i que este servidor no ha emès",
  "fiscal_filing.history.not_issued.line":
    "L’AEAT té la factura {number} ({date}), però este servidor no l’ha emesa.",
  "fiscal_filing.history.identity.line":
    "La identitat fiscal ha canviat de {earlier} a {new} sense traspàs. L’última factura que este servidor conserva amb la identitat {earlier} és la {number}. Pot haver-hi factures amb la identitat {earlier} que este servidor no tinga.",
  "fiscal_filing.history.identity.line_none_held":
    "La identitat fiscal ha canviat de {earlier} a {new} sense traspàs. Este servidor no conserva cap factura amb la identitat {earlier}. Pot haver-hi factures amb la identitat {earlier} que este servidor no tinga.",
  "fiscal_filing.case_unavailable": "Este cas d’enviament ja no està disponible.",
  "fiscal_filing.put_right.heading": "Corregix la descripció",
  "fiscal_filing.put_right.intro":
    "L’AEAT ha rebutjat la descripció de l’operació d’este registre. Quan envies el registre amb la descripció corregida, la factura conservarà el número i els imports.",
  "fiscal_filing.put_right.stop": "Para",
  "fiscal_filing.again.gone":
    "Estes factures ja s’han tornat a enviar o han canviat. No s’ha enviat res més.",
  "fiscal_filing.put_right.replace.heading": "Corregix",
  "fiscal_filing.put_right.replace.intro":
    "L’AEAT ha rebutjat esta factura simplificada perquè tenia una data futura. Quan indiques el dia real de la venda, Waitron emetrà un tiquet rectificatiu que la substituirà.",
  "fiscal_filing.put_right.replace.intro_full":
    "L’AEAT ha rebutjat esta factura completa perquè tenia una data futura. Quan indiques el dia real de la venda, Waitron emetrà una factura rectificativa que la substituirà a nom del mateix client.",
  "fiscal_filing.put_right.replace.intro_correction":
    "L’AEAT ha rebutjat esta rectificació perquè tenia una data futura.",
  "fiscal_filing.put_right.replace.day_after_today": "La data no pot ser posterior a hui.",
  "fiscal_filing.put_right.replace.order": "La factura rebutjada no canviarà.",
  "fiscal_filing.put_right.replace.order_correction": "La rectificació rebutjada no canviarà.",
  "fiscal_filing.put_right.replace.day_differs":
    "La data del servidor ({server}) i la del local segons el rellotge d’este dispositiu ({device}) no coincidixen.",
  "fiscal_filing.put_right.replace.issued":
    "S’ha emès el tiquet rectificatiu. Per imprimir-lo, obri’l a «Comptes» en una caixa.",
  "fiscal_filing.put_right.replace.issued_not_emailed":
    "S’ha emès la factura rectificativa sense imprimir-la ni enviar-la per correu electrònic. Per imprimir-la o enviar-la, obri-la a «Comptes» en una caixa.",
  "fiscal_filing.put_right.none.credit":
    "Este abonament ha anul·lat el tiquet {receipt} en convertir-lo en la factura completa {invoice}. Waitron no té confirmació que l’Agència Tributària tinga tots dos documents.",
  "fiscal_filing.put_right.none.credit_unnamed":
    "Este abonament ha anul·lat un tiquet en convertir-lo en factura completa. Waitron no té confirmació que l’Agència Tributària tinga tots dos documents.",
  "fiscal_filing.refused.clock_unconfirmed": "El servidor espera que se’n confirme l’hora.",
  "fiscal_filing.refused.zone_invalid":
    "El servidor no reconeix la zona horària guardada per al local. No s’ha enviat res.",
  "fiscal_filing.refused.zone_restart":
    "Cal reiniciar el servidor perquè utilitze la zona horària guardada. No s’ha enviat res.",
  "fiscal_filing.refused.zone_box":
    "Este servidor no figura a la llista de servidors del local. No s’ha enviat res.",
  "fiscal_filing.refused.set_zone": "Definix la zona horària",
  "fiscal_filing.refused.not_main": "Este servidor ja no envia les factures del local a l’AEAT.",
  "fiscal_filing.refused.try_again":
    "Esta volta el servidor no ha pogut afegir el registre nou als registres de facturació. No s’ha enviat res.",
  "fiscal_filing.refused.operation_date":
    "El servidor ha rebutjat la data. No pot ser posterior a hui ni a la data de la factura, ni de fa més de vint anys.",
  "fiscal_filing.refused.replacement_not_first":
    "Esta factura ja s’ha substituït. No s’ha enviat res i el cas continua obert.",
  "fiscal_filing.refused.bill_reopened":
    "S’ha reobert el compte d’esta factura. No s’ha enviat res i el cas continua obert.",
  "fiscal_filing.refused.correction_unsupported":
    "L’AEAT té o encara pot rebre un altre registre de la factura. Substituir-la podria comptar la venda dues vegades. No s’ha enviat res i ací no s’hi pot fer res més. El cas continua obert.",
  "fiscal_filing.refused.corrects_a_correction":
    "La venda d’este registre ja en rectifica una altra i només es pot tornar a rectificar una substitució. No s’ha enviat res i ací no s’hi pot fer res més. El cas continua obert.",
  "fiscal_filing.refused.no_corrective_series":
    "Waitron no ha pogut emetre el tiquet rectificatiu. No s’ha enviat res. És un error de Waitron. El cas continua obert.",
  "fiscal_filing.refused.no_full_corrective_series":
    "Waitron no ha pogut emetre la factura rectificativa. No s’ha enviat res. És un error de Waitron. El cas continua obert.",
  "fiscal_filing.refused.correction_breakdown":
    "La suma de les bases i l’IVA de cada tipus no coincidix amb el total del tiquet rectificatiu. No s’ha enviat res.",
  "fiscal_filing.now.fiscal.aceptado_con_errores":
    "L’AEAT ha guardat el registre i el considera acceptat amb l’error indicat.",
  "fiscal_filing.now.fiscal.anulacion_retenida":
    "Esta anul·lació no s’envia perquè l’AEAT ha rebutjat la factura que anul·la.",
  "fiscal_filing.now.stopped":
    "Mentre el conflicte continue actiu, este servidor no emetrà factures.",
  "fiscal_filing.kind.F3": "Una factura completa que substituïx factures simplificades anteriors.",
  "fiscal_filing.kind.R5": "Un tiquet rectificatiu que corregix un tiquet anterior.",
  "fiscal_filing.kind.corrective":
    "Una factura rectificativa que corregix una factura completa anterior.",
};
