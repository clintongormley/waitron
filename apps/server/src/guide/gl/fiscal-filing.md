# Envío á AEAT

En **Envío á AEAT** ves como avanza o envío dos rexistros de facturación deste servidor á
Axencia Tributaria, cales precisan unha decisión e cales levan unha advertencia. Un
administrador pode enviar unha corrección desde un caso que ofreza esa opción.

## Abre a páxina {#open}

Abre **Vendas e impostos → Envío á AEAT**. Poden vela os responsables e os administradores.

Ao abrir a páxina, o Panel le os datos do servidor. Para poñer as cifras ao día, preme **Actualiza**.
Se a lectura falla, segues vendo as cifras anteriores. Antes de comparalas, mira o día e a hora
en **Última lectura**. Por exemplo, **Hoxe 13:09**.

## Conflito de identidade {#conflict}

Se o servidor deixou de emitir facturas por un conflito de identidade, verás un recadro vermello
na parte superior con cada factura afectada e os datos que ten a AEAT. Preme o número dunha
factura que teña ligazón para abrir o seu caso de envío. En **Detalles técnicos** tes a resposta
literal da AEAT, a súa pegada e o nome da instalación. Escolle **Abre a recuperación da identidade**
e segue os pasos de [Resolve un conflito de identidade de facturación](box-status.md#invoice-conflict).
Precisarás a chave mestra.

## Progreso dos envíos {#progress}

**Progreso dos envíos** conta os rexistros do servidor por estado. Poden estar pendentes, en envío,
aceptados, aceptados con erros, rexeitados ou apartados. **O pendente máis antigo** e
**Último aceptado** axúdanche a ver se seguen saíndo rexistros. **Rexeitados** non inclúe as
facturas xa corrixidas ou enviadas de novo. Para repetir o envío dos pendentes sen esperar a que
remate a pausa do servidor, preme **Téntao de novo agora** en
[Estado do servidor](box-status.md#retry-now).

En Demostración e Preparación, as vendas de práctica nunca se envían á AEAT. O informe cóntaas como aceptadas e **Último aceptado** amosa a hora do rexistro máis recente. Unha factura cunha advertencia pode dicir **Práctica: amósase como aceptado.**

Se a páxina indica que non se pode enviar nada ata que instales o certificado da AEAT,
instálao en **Axustes do local → Negocio**.

## Casos de envío {#cases}

Cada fila corresponde a un rexistro que aínda precisa unha decisión. **Motivo** explica por que.
Preme a fila ou a frecha do extremo para ver o rexistro, o seu estado, a resposta da AEAT en
castelán e **Que ocorre agora**. Para abrir o caso noutra lapela, mantén premida a tecla Ctrl ou Cmd
ao facer clic na fila. Tamén podes usar o menú da ligazón no navegador. En **Detalles técnicos** tes
os códigos e as pegadas que che pode pedir a asesoría fiscal.

Se unha mensaxe emerxente, a campá de avisos ou as lapelas **Abertos** e **Atendidos** de
**Avisos** inclúen unha ligazón a un caso, preme **caso de envío** para abrilo aquí.
En [Estado do servidor](box-status.md#rows) verás a mesma ligazón cando o resumo ou o motivo
se refiran a un único caso aberto. Tamén podes abrilo noutra lapela con Ctrl ou Cmd e un clic,
ou co menú da ligazón no navegador. Ao premer a mensaxe emerxente, ábrese a campá.
Se a mensaxe ou o motivo abrangue varios rexistros, **Vai a Envío á AEAT** abre a lista
desde a campá, Avisos e Estado do servidor.

Se a AEAT rexeitou un rexistro pola descrición da operación, verás a súa mensaxe xunto á
descrición. Corríxea aí e preme **Envía a corrección**. Se a AEAT rexeitou unha factura
simplificada ou completa por levar unha data futura, indica o día real da venda e preme
**Envía a substitución**. Waitron emite coa data de hoxe un tícket rectificativo por
substitución ou, se era unha factura completa, unha factura rectificativa por substitución
a nome do mesmo cliente.

Só un administrador pode enviar estas correccións. Desde o propio caso podes iniciar sesión
como administrador. O servidor envía o documento por correo electrónico ou imprímeo
automaticamente. En **Avisos** verás se non se puido enviar a substitución, se fallou o correo
ou a impresión ou se está á espera dunha impresora desactivada en Waitron. Para imprimila ou enviala por correo
electrónico desde un punto de venda, ábrea en **Contas**. Se é dunha factura
completa, tamén podes enviala á impresora de oficina.

Se a AEAT rexeitou unha rectificación por levar unha data futura, o caso non pide ningún día:
**Envía a substitución** volve emitir a rectificación, con data de hoxe.

Cando a hora do servidor é correcta e a AEAT ten a factura orixinal, Waitron faino automaticamente e
indícao en **Avisos**. Se a conta foi reaberta, espera a que se peche de novo. Waitron espera a que
o fagas ti se a AEAT tamén rexeita a nova ou se, despois de emitirse a rectificación rexeitada, este
servidor se restaurou desde unha copia de seguridade ou substituíu outro servidor.

Se a factura simplificada rexeitada é o abono que se emitiu ao converter un tícket en
factura completa, **Envío á AEAT** só ofrece substituílo cando a AEAT xa ten tanto o tícket
como a factura completa. Se tamén rexeitou a factura completa, primeiro hai que corrixila.
Se Waitron non pode corrixila, a asesoría fiscal decide que emitir.

Se a AEAT rexeitou unha factura ou unha rectificación por calquera outro motivo, o caso amosa a
mensaxe da AEAT e un só botón, **Envía de novo**. Cando un administrador o preme, o servidor volve
enviar a mesma factura, co mesmo número, a mesma data e os mesmos importes. O caso péchase nese
momento. Se a AEAT volve rexeitar a factura, ábrese un caso novo. Se a mensaxe di que un NIF «no
está identificado en el censo», enviar de novo só serve cando a AEAT xa ten ese número. Se o NIF do
cliente é incorrecto, a AEAT volve rexeitar a factura. Usa **Cambia o cliente** no punto
de venda.

Se a AEAT responde cun erro técnico propio, non se abre ningún caso e non hai que facer nada: o
servidor volve enviar o rexistro por si só.

Cando a AEAT rexeita todo o que envía o servidor por calquera outro motivo, en **Avisos** normalmente
verás o código e a mensaxe da AEAT. As vendas continúan e o servidor volve tentalo polo menos cada hora. A
solución depende da causa:

- **A AEAT non recoñece o NIF (4104 ou 4107):** comproba **Nome ou razón social** en **Axustes do
  local → Negocio**. Se non é o nome que ten a AEAT, escolle **Cambia** ao seu lado e corríxeo. Se o
  é, só a AEAT pode resolvelo.
- **O certificado non permite enviar en nome deste negocio (4112):** instala outro en **Axustes do
  local → Negocio** ou rexistra na AEAT o apoderamento do seu titular.
- **A AEAT suspendeu o acceso do negocio (4141):** só a AEAT pode resolvelo.
  Escribe ao enderezo de correo que aparece na súa mensaxe.
- **Calquera outro código:** normalmente ninguén do local pode resolvelo. Teno que corrixir Waitron.
  Usa **Informa dun problema** e despois **Envía a Waitron Cloud** para avisar a Waitron.

Despois, os rexistros saen no seguinte intento, ou antes con **Téntao de novo agora** en
[Estado do servidor](box-status.md#retry-now).

Cando dúas facturas ou máis que ofrecen **Envía de novo** foron rexeitadas co mesmo código, unha liña
enriba da lista di cantas son, cun só botón, por exemplo **Envía 200 de novo**. Un administrador
prémeo, e outra vez na ventá, para envialas todas.

Se a AEAT rexeita un tícket xa anulado en Waitron, o caso segue aberto xunto a outro de
**Anulación apartada**. Envío á AEAT non ofrece unha corrección para ningún dos dous.

A táboa amosa os 200 casos máis recentes. Se hai máis, indica cantos. Expórtaos para velos todos.

## Advertencias {#warnings}

En **Advertencias** tes os avisos abertos sobre rexistros que convén revisar. Aquí non se
modifica ningún rexistro.

- **Respostas da AEAT que non coinciden co envío**. A AEAT respondeu a un grupo de rexistros cun
  número distinto de liñas. Waitron descartou a resposta enteira e deixou os rexistros pendentes de
  volver enviar. **Detalles técnicos** amosa cada rexistro enviado, o seu estado actual e as liñas
  da AEAT.
- En **Facturas cunha advertencia da comprobación de Waitron** ves os problemas que pode sinalar
  a AEAT e os totais que non cadran coas liñas de impostos. Se se coñece o estado do envío,
  aparece baixo a advertencia. **Detalles técnicos** amosa os campos e os códigos de comprobación.
  Se a advertencia se refire aos totais, revisa os prezos desa venda.

A advertencia desaparece da lista cando marcas o aviso como atendido na campá ou en **Avisos**.
A exportación inclúe todas as advertencias abertas, mesmo as que non ves na pantalla.

## Exporta os casos {#export}

Nunha exportación de práctica, os totais contan os rexistros como aceptados. Cada caso e aviso conserva o estado de envío gardado.

**Exporta estes casos para a asesoría fiscal** volve ler o servidor e descarga un único ficheiro
con todos os casos abertos, incluídos os que non caben nas 200 filas, e co resto da páxina.

## Posibles lagoas no historial {#missing-history}

En **Posibles lagoas no historial** ves en que casos a AEAT podería ter facturas que non ten
este servidor. Ningunha das dúas listas confirma que falte unha factura.

- **Facturas que ten a AEAT e que non emitiu este servidor**.
- **Cambios de identidade sen traspaso**, por exemplo tras unha restauración. En cada cambio
  ves a última factura que conserva o servidor coa identidade anterior, se conserva algunha.

Se hai algunha fila en calquera das dúas listas, preme **Exporta estes casos para a asesoría fiscal**.
O ficheiro inclúe as dúas listas.

A comprobación coa AEAT comeza no mes máis antigo do que o servidor conserva facturas.
Antes de dar por bos os meses anteriores, pídelle á asesoría fiscal que comprobe os rexistros
deses meses na AEAT.
