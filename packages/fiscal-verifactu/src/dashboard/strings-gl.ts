import type { AeatCertificateKey } from "./strings.js";

export const gl: Record<AeatCertificateKey, string> = {
  "aeat_certificate.diagnosis.title": "Diagnostica a conexión",
  "aeat_certificate.diagnosis.source": "Certificado que se vai comprobar",
  "aeat_certificate.diagnosis.installed": "Certificado instalado",
  "aeat_certificate.diagnosis.candidate": "Substituto seleccionado, sen instalar",
  "aeat_certificate.diagnosis.confirm": "Usa este certificado",
  "aeat_certificate.diagnosis.inspect": "Volve ler",
  "aeat_certificate.diagnosis.check": "Executa a comprobación",
  "aeat_certificate.diagnosis.again": "Comproba de novo",
  "aeat_certificate.diagnosis.stop": "Detén",
  "aeat_certificate.diagnosis.revision_changed":
    "O certificado instalado cambiou. Esta comprobación non modificou nada.",
  "aeat_certificate.diagnosis.reload_card": "Detén e volve cargar a ficha gardada",
  "aeat_certificate.diagnosis.edit": "Edita o ficheiro seleccionado",
  "aeat_certificate.diagnosis.sign_in": "Inicia sesión con permiso para xestionar o sistema",
  "aeat_certificate.diagnosis.authority":
    "Inicia sesión para comprobar este certificado. Pode cambiar a conta do panel. Terás que volver escoller o ficheiro e introducir o seu contrasinal.",
  "aeat_certificate.diagnosis.missing_authority":
    "Esta conta non ten permiso para comprobar certificados.",
  "aeat_certificate.diagnosis.unread": "Sen ler",
  "aeat_certificate.diagnosis.environment": "Contorno configurado",
  "aeat_certificate.diagnosis.destination": "Destino configurado",
  "aeat_certificate.diagnosis.kind": "Tipo de ficheiro do certificado",
  "aeat_certificate.diagnosis.saved": "Rexistro da instalación gardado",
  "aeat_certificate.diagnosis.unverified":
    "Aínda non se contrastou este rexistro co ficheiro do certificado.",
  "aeat_certificate.diagnosis.verified":
    "O ficheiro do certificado coincide co rexistro da instalación.",
  "aeat_certificate.diagnosis.no_saved": "Non hai ningún rexistro da instalación gardado.",
  "aeat_certificate.diagnosis.observed": "Resultado observado",
  "aeat_certificate.diagnosis.cause": "Causa",
  "aeat_certificate.diagnosis.choices": "Opcións dispoñibles",
  "aeat_certificate.diagnosis.cause_unknown": "Non se determinou a causa. Non se modificou nada.",
  "aeat_certificate.diagnosis.http":
    "A comprobación recibiu o código HTTP {status}. Non se determinou a causa. Non se modificou nada.",
  "aeat_certificate.diagnosis.query":
    "A consulta co ficheiro do certificado escollido rematou ({time}). Non se instalou nada. Este resultado non garante que se acepte un envío futuro.",
  "aeat_certificate.diagnosis.repair": "Este panel non permite facer reparacións.",
  "aeat_certificate.diagnosis.intro":
    "Ao abrir este panel non se envía nada á AEAT. «Volve ler» comproba o ficheiro escollido sen contactar coa AEAT. «Executa a comprobación» fai unha única consulta de só lectura á AEAT. Non envía rexistros nin instala nada.",
  "aeat_certificate.diagnosis.busy": "Comprobando o ficheiro do certificado…",
  "aeat_certificate.diagnosis.unavailable": "Non se puido completar a solicitude. Téntao de novo.",
  "aeat_certificate.diagnosis.copy": "Copia os datos da comprobación",
  "aeat_certificate.diagnosis.copied": "Copiáronse os datos da comprobación.",
  "aeat_certificate.diagnosis.copy_failed":
    "O navegador non puido copiar os datos da comprobación.",
  "aeat_certificate.diagnosis.preproduction": "Preprodución",
  "aeat_certificate.diagnosis.production": "Produción",
  "aeat_certificate.diagnosis.no_candidate":
    "Escolle o ficheiro de substitución e introduce o seu contrasinal. Nunca se usa o certificado instalado no seu lugar.",
  "aeat_certificate.diagnosis.local-ready":
    "O ficheiro do certificado escollido superou as comprobacións locais. Non se enviou ningunha consulta pola rede.",
  "aeat_certificate.diagnosis.local-finding":
    "As comprobacións locais detectaron un problema co ficheiro do certificado escollido.",
  "aeat_certificate.diagnosis.other_taxpayer": "Este certificado corresponde a outro NIF.",
  "aeat_certificate.diagnosis.name-lookup-failed": "Non se puido resolver o nome do destino.",
  "aeat_certificate.diagnosis.connection-refused": "Rexeitouse a conexión.",
  "aeat_certificate.diagnosis.deadline-elapsed": "Esgotouse o tempo da comprobación.",
  "aeat_certificate.diagnosis.connection-closed":
    "A conexión pechouse antes de rematar a comprobación.",
  "aeat_certificate.diagnosis.tls-protocol-failed": "Fallou a conexión segura.",
  "aeat_certificate.diagnosis.http-response": "Recibiuse unha resposta HTTP.",
  "aeat_certificate.diagnosis.soap-fault": "Recibiuse un rexeitamento estruturado de SOAP.",
  "aeat_certificate.diagnosis.reply-unparseable": "Non se puido ler a resposta.",
  "aeat_certificate.diagnosis.reply-too-large": "A resposta superou o tamaño máximo.",
  "aeat_certificate.diagnosis.cancelled": "Cancelouse a comprobación.",
  "aeat_certificate.diagnosis.unknown": "A comprobación non deu un resultado concluínte.",
  "aeat_certificate.title": "Certificado da AEAT",
  "aeat_certificate.load_error": "Non se puido cargar o certificado da AEAT.",
  "aeat_certificate.help_label": "Axuda sobre o certificado da AEAT",
  "aeat_certificate.help_guide": "Guía do certificado da AEAT",
  "aeat_certificate.help":
    "«Diagnostica a conexión» permite comprobar o ficheiro do certificado ou facer unha consulta de só lectura á AEAT.",
  "aeat_certificate.issued_to": "Emitido a nome de",
  "aeat_certificate.tax_id": "NIF",
  "aeat_certificate.type": "Tipo",
  "aeat_certificate.issued_by": "Emisor",
  "aeat_certificate.valid_from": "Válido desde",
  "aeat_certificate.valid_until": "Válido ata",
  "aeat_certificate.installed": "Instalación",
  "aeat_certificate.last_accepted": "Último envío aceptado",
  "aeat_certificate.matches": "coincide co da empresa",
  "aeat_certificate.does_not_match": "non coincide co da empresa",
  "aeat_certificate.no_tax_id": "non figura no certificado",
  "aeat_certificate.days_left": "quedan {days} días",
  "aeat_certificate.not_accepted_on": "A AEAT non aceptou este certificado o {date}.",
  "aeat_certificate.expires_tomorrow": "Caduca mañá ás {time}",
  "aeat_certificate.expires_today": "Caduca hoxe ás {time}",
  "aeat_certificate.expired_on": "Caducou o {date}",
  "aeat_certificate.during_setup": "durante a configuración inicial",
  "aeat_certificate.not_recorded": "sen rexistrar",
  "aeat_certificate.none_since_installed": "Ningún desde a instalación",
  "aeat_certificate.replace": "Substitúe o certificado",
  "aeat_certificate.install": "Instala o certificado",
  "aeat_certificate.none_installed":
    "Non hai ningún certificado instalado. Os rexistros fiscais quedan á espera de que se instale un.",
  "aeat_certificate.not_filing":
    "Este servidor non envía rexistros á AEAT e non precisa certificado.",
  "aeat_certificate.warning_sello":
    "Este certificado caduca o {date}. Solicita xa o novo á FNMT. Un selo novo pode tardar semanas.",
  "aeat_certificate.warning_representante":
    "Este certificado caduca o {date}. Consigue o novo da FNMT antes desa data.",
  "aeat_certificate.urgent": "Este certificado caduca dentro de {days} días.",
  "aeat_certificate.urgent_tomorrow": "Este certificado caduca mañá ás {time}.",
  "aeat_certificate.urgent_today": "Este certificado caduca hoxe ás {time}.",
  "aeat_certificate.urgent_waits":
    "Despois, os rexistros fiscais quedarán á espera de que se instale un novo. As vendas non se verán afectadas.",
  "aeat_certificate.expired":
    "Este certificado caducou o {date}. As vendas continúan, pero os rexistros fiscais quedan á espera de que instales un novo.",
  "aeat_certificate.installed_line":
    "Certificado instalado. A AEAT respondeu ás {time} a unha comprobación con este certificado. Usarase no próximo envío.",
  "aeat_certificate.practice.none_installed": "Non hai ningún certificado instalado.",
  "aeat_certificate.practice.installed_line":
    "Certificado instalado. A AEAT aceptou este certificado.",
  "aeat_certificate.practice.not_accepted_on":
    "A AEAT non aceptou este certificado o {date}. Non deu o motivo.",
  "aeat_certificate.practice.refused_for":
    "A AEAT rexeitou este certificado para o NIF {taxId} o {date}.",
  "aeat_certificate.practice.accepted": "Aceptado pola AEAT",
  "aeat_certificate.kind.sello": "Selo electrónico",
  "aeat_certificate.kind.representante": "Representante",
  "aeat_certificate.dialog.title": "Substitúe o certificado da AEAT",
  "aeat_certificate.dialog.intro":
    "Waitron comproba o novo certificado coa AEAT antes de substituír o actual. As vendas non se ven afectadas.",
  "aeat_certificate.dialog.file_label": "Ficheiro do certificado (.pfx ou .p12)",
  "aeat_certificate.dialog.file_drop": "Solta aquí o ficheiro do certificado",
  "aeat_certificate.dialog.file_choose": "Escolle un ficheiro",
  "aeat_certificate.dialog.file_replace": "Escolle outro ficheiro",
  "aeat_certificate.dialog.file_preview": "Ficheiro do certificado",
  "aeat_certificate.dialog.passphrase_label": "Contrasinal do certificado",
  "aeat_certificate.dialog.show_passphrase": "Amosa o contrasinal do certificado",
  "aeat_certificate.dialog.hide_passphrase": "Oculta o contrasinal do certificado",
  "aeat_certificate.dialog.passphrase_shown": "Contrasinal visible",
  "aeat_certificate.dialog.passphrase_hidden": "Contrasinal oculto",
  "aeat_certificate.dialog.cancel": "Cancela",
  "aeat_certificate.dialog.save": "Garda",
  "aeat_certificate.dialog.busy": "Comprobando coa AEAT…",
  "aeat_certificate.refused.too_large": "Este ficheiro é demasiado grande para ser un certificado.",
  "aeat_certificate.refused.unavailable": "O servidor non puido comprobar este certificado.",
  "aeat_certificate.refused.unreadable": "Waitron non pode ler este ficheiro de certificado.",
  "aeat_certificate.refused.old_encryption": "Este ficheiro usa un cifrado antigo.",
  "aeat_certificate.refused.no_private_key": "Este ficheiro non ten chave privada.",
  "aeat_certificate.go_live.valid_until": "Válido ata o {date}",
  "aeat_certificate.go_live.expires_on": "Caduca o {date} · quedan {days} días",
  "aeat_certificate.go_live.after_expiry":
    "Despois, as vendas continúan, pero non se envían á Axencia Tributaria ata que se instale un novo.",
  "aeat_certificate.go_live.not_accepted":
    "A Axencia Tributaria non o aceptou o {date}. Non deu o motivo.",
  "aeat_certificate.go_live.other_taxpayer": "É do NIF {nif}, non do {taxId}",
  "aeat_certificate.go_live.not_for_tax_id": "Non serve para o NIF {taxId}",
  "aeat_certificate.go_live.unusable": "Este certificado non se pode usar",
  "aeat_certificate.go_live.valid_from": "Válido só a partir do {date}",
  "aeat_certificate.go_live.new": "Certificado novo",
  "aeat_certificate.go_live.another": "Usa outro certificado",
  "aeat_certificate.go_live.needed":
    "O servidor necesita o certificado de {name} para enviar as túas vendas á Axencia Tributaria.",
  "aeat_certificate.go_live.refused_expired": "Este certificado caducou.",
  "aeat_certificate.go_live.refused_not_yet_valid": "Este certificado aínda non é válido.",
  "aeat_certificate.refused.passphrase_wrong": "Este contrasinal non abre o ficheiro.",
  "aeat_certificate.refused.expired": "Este certificado caducou o {date}.",
  "aeat_certificate.refused.not_yet_valid": "Este certificado só é válido a partir do {date}.",
  "aeat_certificate.refused.same": "Este certificado xa está instalado.",
  "aeat_certificate.refused.other_taxpayer":
    "Este certificado corresponde ao NIF {nif} e non ao {taxpayerNif}.",
  "aeat_certificate.refused.unreachable": "Waitron non puido contactar coa AEAT.",
  "aeat_certificate.refused.closed":
    "A AEAT pechou a conexión. É posible que rexeitase este certificado.",
  "aeat_certificate.refused.not_accepted": "A AEAT non aceptou este certificado.",
  "aeat_certificate.refused.aeat_refused":
    "A AEAT rexeitou este certificado para o NIF {taxpayerNif} ({codigo}).",
  "aeat_certificate.refused.aeat_fault": "A AEAT respondeu cun erro {faultCode} {faultReason}.",
  "aeat_certificate.refused.aeat_http": "A AEAT respondeu co erro HTTP {status}.",
  "aeat_certificate.refused.check_failed": "Non se puido completar a solicitude. Téntao de novo.",
  "nav.fiscal_filing": "Envío á AEAT",
  "fiscal_filing.title": "Envío á AEAT",
  "fiscal_filing.load_error": "Non se puido cargar o informe de envío á AEAT.",
  "fiscal_filing.read_at": "Última lectura · {time}",
  "fiscal_filing.refresh": "Actualiza",
  "fiscal_filing.export": "Exporta estes casos para a asesoría fiscal",
  "fiscal_filing.practice":
    "As vendas de práctica nunca se envían á AEAT. Este informe amósaas como aceptadas.",
  "fiscal_filing.practice_accepted": "Práctica: amósase como aceptado.",
  "fiscal_filing.not_filing": "Este servidor non envía rexistros de facturación á AEAT.",
  "fiscal_filing.awaiting_certificate":
    "Non se pode enviar nada ata que se instale o certificado da AEAT.",
  "fiscal_filing.conflict.stopped":
    "Este servidor deixou de emitir facturas por un conflito de identidade.",
  "fiscal_filing.conflict.open": "Abre a recuperación da identidade",
  "fiscal_filing.conflict.reply.fiscal.huella_divergente":
    "A AEAT xa ten outro rexistro para a factura {number} e rexeitou o deste servidor.",
  "fiscal_filing.conflict.reply.fiscal.duplicado_anulado":
    "A factura {number} figura como anulada na AEAT, que rexeitou o rexistro deste servidor.",
  "fiscal_filing.conflict.lookup":
    "A factura {number} figura como {state} na AEAT e os seus datos non coinciden co rexistro deste servidor.",
  "fiscal_filing.conflict.lookup_unknown":
    "A AEAT ten a factura {number} e os seus datos non coinciden co rexistro deste servidor.",
  "fiscal_filing.conflict.state.Correcto": "aceptada",
  "fiscal_filing.conflict.state.AceptadoConErrores": "aceptada con erros",
  "fiscal_filing.conflict.state.Anulado": "anulada",
  "fiscal_filing.conflict.status": "Estado na AEAT",
  "fiscal_filing.conflict.reply_words": "Resposta da AEAT",
  "fiscal_filing.conflict.fingerprint": "Pegada da AEAT",
  "fiscal_filing.conflict.series": "A AEAT ten a factura {number}, que non emitiu este servidor.",
  "fiscal_filing.conflict.cancelled": "A factura {number} figura como anulada na AEAT.",
  "fiscal_filing.conflict.no_evidence":
    "Non se conservou a resposta da AEAT para a factura {number}.",
  "fiscal_filing.conflict.seen": "Detectado · {time}",
  "fiscal_filing.progress": "Progreso dos envíos",
  "fiscal_filing.state.pendiente": "Pendentes",
  "fiscal_filing.state.enviando": "En envío",
  "fiscal_filing.state.aceptado": "Aceptados",
  "fiscal_filing.state.aceptado_con_errores": "Aceptados con erros",
  "fiscal_filing.state.rechazado": "Rexeitados",
  "fiscal_filing.state.retenido": "Apartados",
  "fiscal_filing.oldest_waiting": "O pendente máis antigo",
  "fiscal_filing.last_accepted": "Último aceptado",
  "fiscal_filing.none": "Ningún",
  "fiscal_filing.cases": "Casos de envío",
  "fiscal_filing.warnings": "Advertencias",
  "fiscal_filing.warnings.none": "Non hai advertencias abertas.",
  "fiscal_filing.warnings.bounded":
    "Amósanse as {shown} máis recentes dun total de {total}. Expórtaas para velas todas.",
  "fiscal_filing.warnings.reply": "Respostas da AEAT que non coinciden co envío",
  "fiscal_filing.warnings.reply.line":
    "A resposta da AEAT aos {sent} rexistros enviados xuntos tiña un número distinto de liñas ({lines}). Waitron non aplicou ningunha.",
  "fiscal_filing.warnings.reply.seen": "Detectado · {time}",
  "fiscal_filing.warnings.reply.now":
    "Ao recibir esta resposta, Waitron deixou os rexistros pendentes de enviar de novo. O estado actual de cada rexistro figura en «Detalles técnicos».",
  "fiscal_filing.warnings.reply.csv": "Código seguro de verificación (CSV)",
  "fiscal_filing.warnings.reply.sent": "Rexistros enviados",
  "fiscal_filing.warnings.reply.lines": "Liñas da AEAT",
  "fiscal_filing.warnings.reply.first":
    "Estas son as liñas da primeira resposta da AEAT con esta advertencia aberta. Unha resposta posterior pode ser distinta.",
  "fiscal_filing.warnings.record": "Facturas cunha advertencia da comprobación de Waitron",
  "fiscal_filing.warnings.record.totals":
    "Os totais da factura {number} ({date}) non coinciden coas súas liñas de impostos.",
  "fiscal_filing.warnings.record.flagged":
    "A factura {number} ({date}) contén datos que a AEAT admite, pero pode sinalar.",
  "fiscal_filing.warnings.record.totals_unknown":
    "Os totais dunha factura non coinciden coas súas liñas de impostos. Rexistro da comprobación ({time}).",
  "fiscal_filing.warnings.record.flagged_unknown":
    "Unha factura contén datos que a AEAT admite, pero pode sinalar. Rexistro da comprobación ({time}).",
  "fiscal_filing.warnings.record.fields": "Campos e códigos de comprobación",
  "fiscal_filing.history": "Posibles lagoas no historial",
  "fiscal_filing.history.not_issued": "Facturas que ten a AEAT e que non emitiu este servidor",
  "fiscal_filing.history.not_issued.line":
    "A AEAT ten a factura {number} ({date}), que non emitiu este servidor.",
  "fiscal_filing.history.not_issued.system": "Sistema de facturación segundo a AEAT",
  "fiscal_filing.history.not_issued.none": "Non se atopou ningunha.",
  "fiscal_filing.history.identity": "Cambios de identidade sen traspaso",
  "fiscal_filing.history.identity.line":
    "A identidade fiscal cambiou de {earlier} a {new} sen traspaso. A última factura que conserva este servidor coa identidade {earlier} é a {number}. Pode haber facturas coa identidade {earlier} que non estean neste servidor.",
  "fiscal_filing.history.identity.line_none_held":
    "A identidade fiscal cambiou de {earlier} a {new} sen traspaso. Este servidor non conserva ningunha factura coa identidade {earlier}. Pode haber facturas coa identidade {earlier} que non estean neste servidor.",
  "fiscal_filing.history.identity.invoice": "{number} ({date})",
  "fiscal_filing.history.identity.changed": "Cambio · {time}",
  "fiscal_filing.history.identity.none": "Non se atopou ningún.",
  "fiscal_filing.cases.none": "Ningún caso precisa unha decisión.",
  "fiscal_filing.case_unavailable": "Este caso de envío xa non está dispoñible.",
  "fiscal_filing.cases.bounded": "Os {shown} máis recentes dun total de {total}",
  "fiscal_filing.cases.range": "{from}–{to} de {total}",
  "fiscal_filing.cases.previous": "Páxina anterior",
  "fiscal_filing.cases.next": "Páxina seguinte",
  "fiscal_filing.column.opened": "Apertura",
  "fiscal_filing.column.invoice": "Factura",
  "fiscal_filing.column.reason": "Motivo",
  "fiscal_filing.column.code": "Código da AEAT",
  "fiscal_filing.view": "Abre o caso",
  "fiscal_filing.close": "Pecha",
  "fiscal_filing.put_right.heading": "Corrixe a descrición",
  "fiscal_filing.put_right.intro":
    "A AEAT rexeitou a descrición da operación deste rexistro. Redáctaa de novo e envía un rexistro de corrección. A factura conserva o número e os importes.",
  "fiscal_filing.put_right.aeat": "Resposta da AEAT",
  "fiscal_filing.put_right.description": "Descrición da operación",
  "fiscal_filing.put_right.description_too_long": "A descrición admite ata 500 caracteres.",
  "fiscal_filing.put_right.description_control":
    "A descrición contén un carácter invisible que a AEAT non admite. Pode proceder dun texto pegado.",
  "fiscal_filing.put_right.send": "Envía a corrección",
  "fiscal_filing.put_right.stop": "Detén",
  "fiscal_filing.put_right.sign_in": "Inicia sesión como administrador para corrixilo",
  "fiscal_filing.put_right.resend.confirm":
    "Waitron volverá enviar {number} do {date} á AEAT, co mesmo número, a mesma data e os mesmos importes.",
  "fiscal_filing.put_right.resend.send": "Envía de novo",
  "fiscal_filing.again.line": "{count} facturas rexeitadas co código {code} da AEAT",
  "fiscal_filing.again.send": "Envía {count} de novo",
  "fiscal_filing.again.ask": "Queres enviar {count} facturas de novo?",
  "fiscal_filing.again.ask_one": "Queres enviar 1 factura de novo?",
  "fiscal_filing.again.said": "A AEAT rexeitounas co código {code}",
  "fiscal_filing.again.said_one": "A AEAT rexeitouna co código {code}",
  "fiscal_filing.again.same": "Conservan os mesmos números, datas e importes.",
  "fiscal_filing.again.same_one": "Conserva o mesmo número, data e importes.",
  "fiscal_filing.again.may": "A AEAT pode volver rexeitalas se a causa continúa.",
  "fiscal_filing.again.may_one": "A AEAT pode volver rexeitala se a causa continúa.",
  "fiscal_filing.again.preparing": "Preparando {done} de {total}…",
  "fiscal_filing.again.left": "{left} das {total} facturas non se enviaron de novo.",
  "fiscal_filing.again.left_one": "1 das {total} facturas non se enviou de novo.",
  "fiscal_filing.again.done": "{count} facturas enviaranse de novo á AEAT.",
  "fiscal_filing.again.done_one": "1 factura enviarase de novo á AEAT.",
  "fiscal_filing.again.gone":
    "Estas facturas xa se enviaron de novo ou cambiaron. Non se enviou nada máis.",
  "fiscal_filing.put_right.replace.heading": "Corrixe",
  "fiscal_filing.put_right.replace.intro":
    "A AEAT rexeitou esta factura simplificada porque tiña unha data futura. Indica o día real da venda e Waitron emitirá un tícket rectificativo por substitución.",
  "fiscal_filing.put_right.replace.intro_full":
    "A AEAT rexeitou esta factura completa porque tiña unha data futura. Indica o día real da venda e Waitron emitirá unha factura rectificativa por substitución a nome do mesmo cliente.",
  "fiscal_filing.put_right.replace.intro_correction":
    "A AEAT rexeitou esta rectificación porque tiña unha data futura.",
  "fiscal_filing.put_right.replace.confirm_correction":
    "Waitron volverá emitir a rectificación {number} do {date}, con data do {today}.",
  "fiscal_filing.put_right.replace.day": "Día real da venda",
  "fiscal_filing.put_right.replace.day_after_today": "O día non pode ser posterior a hoxe.",
  "fiscal_filing.put_right.replace.day_after_invoice":
    "O día non pode ser posterior á data da factura, {date}.",
  "fiscal_filing.put_right.replace.confirm":
    "Waitron emitirá con data do {today} un tícket rectificativo por substitución da factura {number} do {date}, por un total de {total}.",
  "fiscal_filing.put_right.replace.confirm_full":
    "Waitron emitirá con data do {today} unha factura rectificativa por substitución da factura {number} do {date}, por un total de {total}.",
  "fiscal_filing.put_right.replace.undated":
    "O servidor non pode asignar agora unha data á substitución. Non se pode enviar nada.",
  "fiscal_filing.put_right.replace.undated_full":
    "O servidor non pode asignar agora unha data á substitución. Non se pode enviar nada.",
  "fiscal_filing.put_right.replace.order": "A factura rexeitada non cambia.",
  "fiscal_filing.put_right.replace.order_correction": "A rectificación rexeitada non cambia.",
  "fiscal_filing.put_right.replace.day_differs":
    "A data do servidor, {server}, non coincide coa data do local segundo o reloxo deste dispositivo, {device}.",
  "fiscal_filing.put_right.replace.send": "Envía a substitución",
  "fiscal_filing.put_right.replace.send_full": "Envía a substitución",
  "fiscal_filing.put_right.replace.issued":
    "Emitiuse a substitución. Para imprimir o orixinal, ábrea en «Contas» nun punto de venda. As impresións posteriores son copias.",
  "fiscal_filing.put_right.replace.issued_emailed":
    "Emitiuse a substitución. Estase a enviar ao cliente por correo electrónico.",
  "fiscal_filing.put_right.replace.issued_emailed_full":
    "Emitiuse a substitución. Estase a enviar ao cliente por correo electrónico.",
  "fiscal_filing.put_right.replace.issued_printed":
    "Emitiuse a substitución e enviouse á impresora.",
  "fiscal_filing.put_right.replace.issued_printed_full":
    "Emitiuse a factura rectificativa e enviouse á impresora.",
  "fiscal_filing.put_right.replace.issued_not_emailed":
    "Emitiuse a substitución, pero non se enviou por correo electrónico. Podes imprimila ou enviala desde «Contas» nun punto de venda.",
  "fiscal_filing.put_right.none.not-yet":
    "Waitron aínda non pode corrixir este caso. O caso segue aberto.",
  "fiscal_filing.put_right.none.full-invoice":
    "Waitron aínda non pode corrixir este caso. Unha factura completa precisa unha factura rectificativa que Waitron aínda non pode emitir.",
  "fiscal_filing.put_right.none.voided":
    "A factura anulouse en Waitron e nunca constou na AEAT. Non hai nada que enviar nin corrixir. O caso segue aberto.",
  "fiscal_filing.put_right.none.set-aside":
    "A factura que se anula nunca constou na AEAT. Non hai nada que enviar nin corrixir. O caso segue aberto.",
  "fiscal_filing.put_right.none.credit":
    "Este abono anulou o tícket {receipt} ao convertelo na factura completa {invoice}. Waitron non ten confirmación de que a AEAT teña os dous documentos.",
  "fiscal_filing.put_right.none.credit_unnamed":
    "Este abono anulou un tícket ao convertelo nunha factura completa. Waitron non ten confirmación de que a AEAT teña os dous documentos.",
  "fiscal_filing.put_right.none.reissued":
    "A AEAT rexeitou a factura completa {invoice} creada a partir do tícket {receipt}. Waitron non pode corrixila.",
  "fiscal_filing.refused.signed_out": "Non iniciaches sesión.",
  "fiscal_filing.refused.admin": "Só un administrador pode facer esta corrección.",
  "fiscal_filing.refused.fresh_sign_in":
    "O teu inicio de sesión xa non é recente abondo. Non se enviou nada.",
  "fiscal_filing.refused.clock_unconfirmed": "O servidor está á espera de que se confirme a hora.",
  "fiscal_filing.refused.clock_unusable": "A hora do servidor é incorrecta. Non se enviou nada.",
  "fiscal_filing.refused.time_zone":
    "O servidor non puido comprobar o fuso horario do local. Non se enviou nada.",
  "fiscal_filing.refused.zone_missing":
    "O local non ten un fuso horario definido. Non se enviou nada.",
  "fiscal_filing.refused.zone_invalid":
    "O servidor non recoñece o fuso horario gardado para o local. Non se enviou nada.",
  "fiscal_filing.refused.zone_restart":
    "O servidor necesita reiniciarse para usar o fuso horario gardado. Non se enviou nada.",
  "fiscal_filing.refused.zone_unchecked":
    "O servidor aínda non comprobou o fuso horario do local. Non se enviou nada.",
  "fiscal_filing.refused.zone_box":
    "Este servidor non figura na lista de servidores do local. Non se enviou nada.",
  "fiscal_filing.refused.set_zone": "Definir fuso horario",
  "fiscal_filing.refused.not_main": "Este servidor xa non envía as facturas do local á AEAT.",
  "fiscal_filing.refused.changed":
    "O caso xa se corrixiu, cambiou ou se anulou a factura en Waitron. Non se enviou nada máis.",
  "fiscal_filing.refused.not_sent":
    "Waitron non puido aceptar a solicitude. Non se enviou nada. É un fallo de Waitron e o caso segue aberto.",
  "fiscal_filing.refused.disk_full": "O disco do servidor está cheo. Non se enviou nada.",
  "fiscal_filing.refused.record_invalid":
    "O rexistro creado por Waitron non superou a súa propia comprobación. Non se enviou nada. É un fallo de Waitron e o caso segue aberto.",
  "fiscal_filing.refused.fingerprint":
    "Fallou a comprobación das pegadas dos rexistros de facturación do servidor. Non se enviou nada. É un fallo de Waitron e o caso segue aberto.",
  "fiscal_filing.refused.try_again":
    "O servidor non puido engadir o novo rexistro aos seus rexistros de facturación desta vez. Non se enviou nada.",
  "fiscal_filing.refused.setup":
    "O servidor detectou un problema na súa configuración de facturación. Non se enviou nada. É un fallo de Waitron e o caso segue aberto.",
  "fiscal_filing.refused.operation_date":
    "O servidor rexeitou o día indicado. Non pode ser posterior a hoxe nin á data da factura, nin anterior a hai vinte anos.",
  "fiscal_filing.refused.replacement_not_first":
    "Esta factura xa se substituíu. Non se enviou nada. O caso segue aberto.",
  "fiscal_filing.refused.bill_reopened":
    "A conta desta factura volve estar aberta. Non se enviou nada. O caso segue aberto.",
  "fiscal_filing.refused.correction_unsupported":
    "A AEAT ten ou aínda pode recibir outro rexistro desta factura. Unha substitución podería contabilizar a venda dúas veces. Non se enviou nada. Non hai accións dispoñibles aquí e o caso segue aberto.",
  "fiscal_filing.refused.corrects_a_correction":
    "A venda deste rexistro xa corrixe outra e só se pode volver corrixir unha substitución. Non se enviou nada. Non hai accións dispoñibles aquí e o caso segue aberto.",
  "fiscal_filing.refused.no_corrective_series":
    "Waitron non puido emitir o tícket rectificativo. Non se enviou nada. É un fallo de Waitron. O caso segue aberto.",
  "fiscal_filing.refused.no_full_corrective_series":
    "Waitron non puido emitir a factura rectificativa. Non se enviou nada. É un fallo de Waitron. O caso segue aberto.",
  "fiscal_filing.refused.correction_breakdown":
    "A suma das bases e do IVE de cada tipo non coincide co total do tícket rectificativo. Non se enviou nada.",
  "fiscal_filing.refused.taxpayer_domicile":
    "Falta o domicilio fiscal da empresa, obrigatorio nunha factura completa. Non se enviou nada. A factura emitiuse cun domicilio, polo que é un fallo de Waitron. O caso segue aberto.",
  "fiscal_filing.cause.fiscal.registro_rechazado": "Rexeitado",
  "fiscal_filing.cause.fiscal.aceptado_con_errores": "Aceptado con erros",
  "fiscal_filing.cause.fiscal.anulacion_retenida": "Anulación apartada",
  "fiscal_filing.cause.fiscal.huella_divergente": "A AEAT ten un rexistro distinto",
  "fiscal_filing.cause.fiscal.duplicado_anulado": "Anulada na AEAT",
  "fiscal_filing.now.fiscal.registro_rechazado": "Os rexistros posteriores seguen a enviarse.",
  "fiscal_filing.now.fiscal.aceptado_con_errores":
    "A AEAT gardou este rexistro e considérao aceptado co erro indicado arriba.",
  "fiscal_filing.now.fiscal.anulacion_retenida":
    "Non se envía esta anulación porque a AEAT rexeitou a factura que anula.",
  "fiscal_filing.now.fiscal.huella_divergente":
    "Este rexistro foi rexeitado e non se volve enviar.",
  "fiscal_filing.now.fiscal.duplicado_anulado":
    "A factura figura como anulada na AEAT. Este rexistro foi rexeitado e non se volve enviar.",
  "fiscal_filing.now.lookup":
    "Detectouse ao consultar a factura na AEAT. A consulta non cambia a forma de enviar este rexistro.",
  "fiscal_filing.now.stopped":
    "Mentres o conflito siga activo, este servidor non emitirá facturas.",
  "fiscal_filing.detail.invoice": "Factura",
  "fiscal_filing.detail.issuer": "NIF do emisor",
  "fiscal_filing.detail.kind": "Que é",
  "fiscal_filing.kind.F1": "Unha factura completa cos datos do cliente.",
  "fiscal_filing.kind.F2": "Unha factura simplificada, é dicir, un tícket sen datos do cliente.",
  "fiscal_filing.kind.F3": "Unha factura completa que substitúe facturas simplificadas anteriores.",
  "fiscal_filing.kind.R5": "Un tícket rectificativo que corrixe un tícket anterior.",
  "fiscal_filing.kind.corrective":
    "Unha factura rectificativa que corrixe unha factura completa anterior.",
  "fiscal_filing.kind.anulacion": "Unha anulación dunha factura anterior.",
  "fiscal_filing.kind.other": "Un rexistro de facturación.",
  "fiscal_filing.detail.state": "Estado actual",
  "fiscal_filing.record_state.pendiente": "Pendente de enviar á AEAT.",
  "fiscal_filing.record_state.enviando": "Estase a enviar á AEAT.",
  "fiscal_filing.record_state.aceptado": "A AEAT aceptouno.",
  "fiscal_filing.record_state.aceptado_con_errores": "A AEAT aceptouno e sinalou un erro.",
  "fiscal_filing.record_state.rechazado": "A AEAT rexeitouno.",
  "fiscal_filing.record_state.retenido": "Apartado. Non se envía.",
  "fiscal_filing.detail.recorded": "Rexistrado",
  "fiscal_filing.technical": "Detalles técnicos",
  "fiscal_filing.detail.record_code": "Tipo de rexistro (código da AEAT)",
  "fiscal_filing.detail.invoice_code": "Tipo de factura (código da AEAT)",
  "fiscal_filing.detail.then_code": "Código da AEAT ao abrir o caso",
  "fiscal_filing.detail.latest_code": "Último código da AEAT",
  "fiscal_filing.detail.total": "Total",
  "fiscal_filing.detail.total_value": "{total}, con {tax} de IVE incluído",
  "fiscal_filing.detail.generated": "Xeración",
  "fiscal_filing.detail.installation": "Instalación",
  "fiscal_filing.detail.fingerprint": "Pegada",
  "fiscal_filing.detail.previous": "Pegada anterior",
  "fiscal_filing.detail.then": "Resposta da AEAT ao abrir o caso",
  "fiscal_filing.detail.latest": "Última resposta da AEAT",
  "fiscal_filing.detail.sent": "enviado · {time}",
  "fiscal_filing.detail.observations": "Que respondeu a AEAT sobre esta factura",
  "fiscal_filing.detail.observation": "Intento {attempt}, {time} — {state} {code} {description}",
  "fiscal_filing.detail.lookup": "Consulta, {time} — na AEAT figura como {state}",
  "fiscal_filing.detail.theirs": "Pegada da AEAT — {fingerprint}",
  "fiscal_filing.detail.ours": "Pegada deste servidor — {fingerprint}",
  "fiscal_filing.detail.now": "Que ocorre agora",
};
