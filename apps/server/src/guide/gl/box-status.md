# Estado do servidor

En **Estado do servidor** ves nunha soa páxina como funcionan as vendas, os envíos á Axencia Tributaria,
as copias de seguridade, as impresoras, os lectores de tarxetas e o reloxo, e canto espazo queda no disco.
Aquí podes liberar espazo cando se enche o disco. Se un aviso pide reiniciar Waitron no servidor,
un responsable ou un administrador pode facelo aquí. Para ler o rexistro de actividade, abre **Diagnóstico**.

Abre **Vender** para comprobar as vendas, os envíos á Axencia Tributaria, as impresoras e os lectores de tarxetas. En **Servidor** tes as copias, o reloxo, o disco, a rede e os botóns para reiniciar e apagar. En **Actualizacións** podes consultar a **Versión de Waitron**, configurar as actualizacións automáticas e, mentres hai unha actualización, ver **Sistema do servidor**. O punto de cada lapela indica o problema máis urxente.

## Abre a páxina {#open}

Na pantalla do servidor, o panel mostra **Abrir no teléfono** cando gardas ou escolles un ficheiro ou imprimes desde o navegador. Conecta o teléfono á mesma rede, escanea o código, inicia sesión e repite a acción no teléfono. Para abrir unha ligazón externa, abonda con escanear o código. Se escolles **Pasa a En servizo**, a xanela chámase **Pasa a En servizo desde o móbil ou o ordenador**: escanea o código e inicia sesión, e a páxina ábrese alí. As impresoras de Waitron seguen imprimindo coma sempre.

Na pantalla do servidor só podes ver e gardar un informe de problema novo se iniciaches sesión, tes conexión e podes gardar informes. Non podes descargalo alí.

Para gardar un ficheiro sobre un problema no panel, preme a icona de conversa cun signo de exclamación
na barra superior (**Informa dun problema**).
Se non ves o botón, abre o panel por HTTPS.
Coa sesión iniciada e con conexión, abre **Detalles técnicos** para revisar o ficheiro. Preme **Informa dun problema** para gardalo no servidor para os responsables e administradores. Antes de iniciar sesión, sen conexión ou con acceso só para inspeccionar facturas, podes descargalo noutro dispositivo. O envío a Cloud é un paso á parte despois de gardalo.

Se en **Detalles técnicos** aparece **Informe adxunto para Cloud**, revísao antes de gardar. Despois de gardar, preme **Envía a Waitron Cloud** para envialo. Inclúe os códigos de erro, a versión de Waitron e datos básicos da instalación. O servidor indica se Cloud o recibiu ou se volverá tentar envialo. Se o envías cunha descrición, a descrición queda no servidor ata que a revise un administrador. Se es administrador, envías directamente a túa propia descrición.

Durante a configuración, escolle **Informa dun problema** na cabeceira. Podes gardar un informe
mesmo se o servidor non responde ou se a páxina que xa tes aberta perde a conexión.

Noutro dispositivo, describe o que pasou, revisa a vista previa da descarga e escolle **Descarga o informe**.
A descarga inclúe a descrición e a actividade recente deste navegador. Non inclúas contrasinais,
datos de pagamento nin información persoal na descrición.

Se Waitron non se inicia, ou se detén por si só, o servidor amosa unha páxina que o indica. Nesa páxina, escolle **Detalles técnicos** ao final da páxina para ler o erro e o rexistro. Noutro dispositivo tamén podes escoller **Descarga os detalles**. O ficheiro, en inglés, contén o código de erro, a versión de Waitron e as últimas liñas do rexistro de actividade do servidor, ou indica por que se omitiu.

Se o disco está cheo, consulta **Que ocupa o espazo** ao final da páxina. O que máis ocupa aparece primeiro.

Abre **Sistema → Estado do servidor**, xusto enriba de **Diagnóstico**.
Só ven esta opción as persoas que teñen **Xestiona as copias de seguridade, as actualizacións e os certificados**.

A páxina consulta o servidor cada 15 segundos aproximadamente. Podes deixala aberta.
As consultas automáticas non contan como actividade, polo que non manteñen a sesión aberta.

Nun servidor substituído só ves Reloxo, Espazo no disco e Rede, sen lapelas. Podes reiniciar un servidor substituído. Non ofrece **Libera** nin permite cambiar a rede wifi.

## Consulta o rexistro de actividade do servidor {#diagnostics}

Abre **Sistema → Diagnóstico**. Ao principio ves as advertencias e os erros na hora local do establecemento.
A data antes da hora permite distinguir as entradas de días anteriores. Busca por evento, detalle ou
identificador da solicitude. Podes omitir os acentos ou escribir parte do identificador.
Para reproducir un problema, escolle **Activa o rexistro detallado**. Xusto despois de reproducilo,
escolle **Todos os niveis (últimos 5 minutos)**.

En **Informes de problemas**, preme **Actualiza os informes** para ver os novos informes das caixas e do panel. Abre un informe para ler a descrición, despregar **Detalles técnicos** ou premer **Descarga o informe**. Cando confirmas **Elimina…**, o informe bórrase do servidor. O servidor engade un informe propio cando non pode ler por completo unha resposta da AEAT.

Se es administrador, le o que escribiu o persoal en **Descricións de problemas pendentes de revisión**.
Escolle **Envía a descrición** para compartila con Waitron Cloud ou **Descarta a descrición**
para eliminala do servidor. Con **Actualiza as descricións** podes ver se chegou algunha máis.

## Interpreta as filas {#rows}

As filas sen punto non indican ningún problema.

- **Verde** indica que todo vai ben.
- **Ámbar** indica que algo precisa atención ou está sen configurar.
- **Vermello** indica que algo non se pode gardar ou cobrar. O disco está cheo, a data do servidor
  impide rexistrar vendas ou os cobramentos agardan a que se confirme a hora. En todos estes casos
  tamén se pon en vermello a fila **Vendas**.

Cada fila amosa os avisos que lle corresponden. En **Copias de seguridade**, **Servidor de reserva**,
**Impresoras** e **Lectores de tarxetas** tes un botón **Vai a…** para abrir a páxina correspondente
se tes acceso e a fila está en ámbar, en vermello ou marcada como **Non necesario**, por exemplo **Vai a Copias de seguridade**. Se un aviso ten páxina propia, tamén
aparece un botón para abrila. Enriba das lapelas, a carón de **Ve todos os avisos**, ves cantos
avisos non corresponden a ningunha fila.

En **Axencia Tributaria**, escolle **caso de envío** cando apareza nunha incidencia ou no resumo
dun único caso aberto. O caso ábrese sobre [Envío á AEAT](fiscal-filing.md#cases).
Para abrilo noutra lapela, preme Ctrl ou Cmd ao facer clic ou usa o menú da ligazón do navegador.
Se o motivo ou o resumo abrangue varios rexistros, **Vai a Envío á AEAT** abre a lista.

Cando todo vai ben, ves o seguinte.

- **Vendas** indica **Rexístranse con normalidade** e a hora da **Última venda**.
- **Axencia Tributaria** indica **Envíanse con normalidade** e a última vez que a Axencia Tributaria
  aceptou rexistros. A hora é a do inicio desa quenda de envíos segundo o reloxo do servidor.
  Se o servidor non envía rexistros á Axencia Tributaria, indícao aquí.
  Antes da primeira venda real, podes ver **Aínda non hai nada que enviar**.
  En Demostración e Preparación verás **As vendas de práctica non se envían**.
- **Copias de seguridade** amosa a hora da copia máis recente entre as programadas e a copia en directo.
  Se unha copia leva atraso, verás o aviso aínda que outra estea ao día.
  Abre [Copias de seguridade](backups.md) para ver os detalles.
- **Servidor de reserva** amosa a copia no servidor de reserva cando hai un vinculado.
  Nese caso, **Copias de seguridade** só amosa as copias programadas.
  Ves o atraso medido en segundos e cando aplicou a última actualización.
  Se ves **Recibindo os últimos cambios** ou **Reconstruíndo a copia**, deixa os dous servidores acendidos.
  Se ves **O servidor non pode saber cando se fixo a copia**, abre **Servidores** para comprobar a parella.
  Antes do traspaso ponse ao día a copia da reserva.
  A campá avisa se hai máis dun minuto de cambios pendentes ou se pasan dous minutos sen contactar coa reserva.
- **Impresoras** indica **Non se detectou ningún problema** e os nomes das impresoras configuradas.
  Aquí e na campá verás o nome da estación se un prato enviado nas últimas 24 horas non ten tícket impreso e a estación non ten impresora nin pantalla de estación en uso.
- **Lectores de tarxetas** indica **Non se detectou ningún problema** e os nomes dos lectores
  configurados. Se o provedor indica que un lector está sen conexión, verás, por exemplo,
  **«Bar» está sen conexión.** Mentres a campá ou esta páxina están abertas, o servidor consulta
  o provedor como máximo unha vez cada cinco minutos. O aviso pode tardar uns minutos.
  Se desactivas os pagamentos con tarxeta, non aparece esta fila.
  Se só usas datáfonos independentes, verás os seus nomes sen punto.
- **Reloxo** indica se o servidor está sincronizado coa hora de internet. Se a hora da reserva non coincide, ou se non coincide a dun dispositivo cando o servidor non se
  sincroniza por internet, compara os dous reloxos antes de decidir cal corrixir.
- **Espazo no disco** indica o espazo libre e o total, e canto ocupan os teus datos, as copias
  gardadas no servidor, os rexistros de actividade e todo o demais. **Todo o demais** inclúe uns 8 MB
  que o servidor reserva para poder arrancar e eliminar o que xa non precisa co disco cheo.
  Se usa ese espazo ao arrancar, os puntos de venda seguen parados ata que quedan uns 24 MB libres e
  o servidor volve reservar os 8 MB.
  Se ves **Disco sen bloquear**, quen roube o disco poderá ler todo o que hai nel.

Se non usas impresoras ou lectores de tarxetas, escolle **Marca como non necesario** na fila baleira para quitar o punto ámbar. Escolle **Marca como necesario** para recuperalo.

En **Versión de Waitron** ves cando rematou o intento e se o servidor instalou a versión
ofrecida ou volveu á anterior.
Se recibes un correo sobre unha actualización que se desfixo,
abre **Sistema → Estado do servidor → Actualizacións** e consulta esta fila.

Se unha actualización agarda por unha copia, comproba a versión e a hora da última copia
confirmada fóra deste servidor. Se só ves a versión, descoñécese a hora da copia.
Escolle **Vai a Copias de seguridade** para revisar o almacenamento.
Unha copia nova por si soa non quita o aviso. Refírese ao último intento de actualización.

Se a actualización non pode agardar, escolle **Actualiza sen unha copia nova**. Comproba a
versión e o horario antes de premer **Permite a actualización**. Se o servidor se avaría
durante a instalación, podes perder as vendas posteriores á última copia fóra do servidor.
O permiso só vale para esa versión.
O servidor tenta antes facer unha copia. Se desactivas a instalación automática ou borras
o horario, tamén se retira o permiso.
Para retiralo antes de que comece a instalación,
escolle **Agarda por unha copia**.

Se falla un envío, **Axencia Tributaria** indica cantos rexistros agardan e se o servidor
volve tentalo automaticamente ou hai algún retido. **Pendentes de enviar desde** indica
cando se creou o máis antigo.

Se non se cargan os avisos, segues a ver todas as filas e algunha pode parecer correcta aínda que
haxa un problema. Escolle **Téntao de novo** para cargar os avisos. Se faltan comprobacións,
a páxina advirte de que pode haber problemas que non aparezan nela.

## Configura o horario nocturno das actualizacións {#automatic-upgrades}

En **Sistema → Estado do servidor → Actualizacións**, **Actualizacións automáticas** indica se están activadas e en que horario. Escolle **Cambia**. Introduce a hora de inicio
e a de remate na hora do local, cun mínimo de 60 minutos entre elas. Podes rematar despois da medianoite.

**Permite a instalación automática** está activado de xeito predeterminado. Mentres o estea, o servidor
instala as versións novas por si só durante ese horario, pero só se ninguén vendeu nin pagou nos
últimos dez minutos e non hai ningunha conta aberta. Se hai copias de seguridade configuradas
fóra do servidor, primeiro comproba que haxa unha actualizada. Se non o pode confirmar, normalmente mantén a
súa versión e volve tentalo a noite seguinte. Se Waitron non
arranca e o servidor amosa a páxina de recuperación, segue agardando a ese horario,
pero normalmente non agarda a que se pechen as contas nin a que haxa unha copia de seguridade actualizada.

Se hai un servidor de reserva, este instala primeiro a versión nova. O principal segue vendendo e
instálaa pola noite, cando o de reserva xa a ten. Se un dos dous servidores amosa a
páxina de recuperación, a versión reparada non se instala soa. Se o servidor de reserva falla nos poucos
minutos en que o principal cambia de versión, pode que pola mañá o principal aínda agarde por el e non
venda. Aos dez minutos, o servidor principal envía un correo aos responsables e administradores, se o restaurante ten o seu propio servidor de correo.
Se é un restaurante real conectado a Waitron Cloud, Cloud tamén envía un correo á persoa propietaria da
conta de Cloud cando pasaron polo menos dúas horas desde o último contacto co servidor.
O servidor principal volve vender por si só cando o de reserva responde que non tomou o relevo. Se o de reserva está apagado, a
páxina do principal permite que un administrador escolla
[**Toma o relevo como servidor principal**](servers.md#carry-on).

A campá avisa os responsables e administradores cando unha actualización non se completou
e o servidor volveu á versión anterior, cando o servidor de reserva non se puido actualizar, cando unha actualización automática instalou unha versión
nova que ao principio non arrancou ben, cando non se instalou unha versión nova porque non se puido
confirmar que haxa unha copia de seguridade actualizada fóra do servidor, ou cando unha versión nova leva máis de 14 días en espera.

Para manter o horario e poñer en pausa a instalación, desactiva **Permite a instalación automática**
e escolle **Garda**. Para omitir a instalación das actualizacións ofrecidas, borra as dúas horas e garda.
Escolle **Cancela** para deixar os axustes como estaban.

## Actualiza o sistema do servidor {#box-system}

O sistema no que funciona Waitron necesita correccións de seguridade de cando en vez. Abre **Sistema → Estado do servidor → Actualizacións**. A fila **Sistema do servidor** só aparece mentres hai unha actualización, ou o resultado dunha, que amosar.

Escolle **Prepara a actualización**. O servidor descarga as correccións e instálaas nunha segunda copia do seu sistema, mentres os puntos de venda seguen vendendo. Cando a fila indique **A actualización está lista**, escolle **Actualiza e reinicia**. A páxina pide confirmación: escolle **Actualiza e reinicia** para continuar ou **Detén** para deixalo como está.

Ningún punto de venda pode vender ata que o servidor volva arrancar. Despois, o servidor comproba a actualización, durante dez minutos como máximo. Mentres tanto, os puntos de venda poden vender, e **Reinicia o servidor** e **Apaga este servidor** aparecen en gris ata que remata. Se a actualización non funciona, o servidor volve ao sistema que tiña antes, así que pode reiniciarse dúas veces. Se o servidor se bloquea, apágao e volve acendelo: arrancará co sistema que tiña antes. A fila indica se a actualización funcionou.

Se a fila indica que o disco se abriu coa chave mestra, apaga o servidor e volve acendelo. Cando arranque sen pedir a chave mestra, escolle outra vez **Prepara a actualización**.

Os responsables e os administradores poden preparar e instalar a actualización, e a campá avísaos cando hai unha.

Se hai un servidor de reserva, este actualiza o seu propio sistema por si só entre as 03:00 e as 05:00, hora local, aínda que as actualizacións automáticas estean desactivadas. Só o fai mentres os dous servidores están acendidos. Só se reinicia o de reserva. As impresoras conectadas a el agardan ata que volve arrancar. Se o seu novo sistema non arranca ben, o de reserva volve ao que tiña antes e só o tenta de novo cando se instalou nel unha versión nova de Waitron. A campá avisa cando ao sistema do servidor de reserva lle faltan correccións de seguridade.

## Comproba a rede {#network}

Se o servidor pode informar da súa rede, en **Rede** ves a conexión por cable e o seu enderezo,
o nome da wifi actual e o da gardada. Escolle **Conecta a unha wifi**, selecciona a túa rede,
introduce o contrasinal e preme **Conecta**. As redes con seguridade non compatible aparecen
na lista pero non se poden seleccionar.

Ao cambiar de wifi podes perder a conexión coa páxina. Se non tes conexión por cable, ten á man
un cable de rede ou a pantalla local do servidor para volver conectar. Introduce os contrasinais
só no enderezo HTTPS do panel do propio servidor.

Para eliminar a rede gardada, escolle **Esquece a wifi gardada** e comproba o nome na confirmación.
**Detén** consérvaa. **Esquece a wifi gardada** pídelle ao servidor que a elimine.
Para volver usala, busca de novo e introduce outra vez o contrasinal.

Se se acepta a solicitude, significa que chegou ao servidor. **Último cambio** indica que pasou
coa conexión en uso. A copia para o arranque aparece á parte. Se está pendente ou fallou,
pode que non teñas wifi no próximo arranque. A ficha actualízase arredor dunha vez por minuto,
polo que o resultado pode tardar un par de minutos en aparecer. Se non se coñece o resultado,
consulta **Último cambio** antes de tentalo de novo. Se non se cargou a rede, escolle **Téntao de novo**.
Se falta a ficha, volve abrir **Estado do servidor** para consultar outra vez o servidor.

## Volve enviar os rexistros pendentes {#retry-now}

Tras un envío fallido, o servidor fai unha pausa. Se quedan rexistros pendentes e o servidor ten o certificado, preme **Téntao de novo agora** na fila **Axencia Tributaria** para saltar a pausa.

Ao premelo ves cantos rexistros se volverán enviar. Pode que non saian decontado.
A Axencia Tributaria pide un tempo de espera entre envíos e o servidor volve tentalo cando
se permite o seguinte envío. Un lote completo de 1.000 rexistros pode saír de inmediato.
Se o servidor segue sen contactar coa Axencia Tributaria, os rexistros volven quedar á espera.

Sen o certificado, a fila explica por que o servidor non pode enviar os rexistros. Instala o certificado en **Axustes do local → Negocio**. O servidor volve tentalo nun prazo de cinco minutos.

## Resolve un conflito de identidade de facturación {#invoice-conflict}

Se o servidor deixa de emitir facturas porque a súa identidade entra en conflito cunha resposta
de envío ou cunha consulta á AEAT, mantén sen conexión calquera servidor antigo ou copiado.
Unha identidade nova non impide que outra máquina venda.

Abre `/recovery/fiscal-conflict` neste servidor por HTTPS. Precisas a chave mestra actual do local.
Iniciar sesión no panel non substitúe a chave. Escríbea en **Chave mestra**, escolle **Escolle o PDF
do paquete de recuperación** e selecciona o paquete que a contén ou le o código QR da chave con
**Escanea o paquete de recuperación**. Escolle **Comproba o conflito** para ver a factura e a identidade
afectadas. Confirma que o servidor antigo ou copiado está sen conexión e que ninguén máis está a
recuperalo. Escolle **Compara os reloxos**. Se o servidor non pode comprobar a hora por internet,
verás a súa hora e a deste dispositivo. Comproba que ambas sexan correctas e escolle **Confirma a hora**.

Se un minuto non está dispoñible, agarda a que remate a conta atrás. A páxina comproba de novo cada
cinco segundos. Ao rematar, volve comparar os reloxos. Se o servidor non pode comprobar a hora por
internet, volve pedirche que a confirmes. Escolle **Confirma a hora**. Revisa a identidade seleccionada
e preme ti **Cambia a identidade**. A conta atrás nunca fai o cambio por ti. Consérvanse os pedidos,
os pagamentos e o historial. Os resultados dos envíos e os casos existentes non cambian.
Unha factura que apareza nunha consulta pode faltar no historial deste servidor.

Se se perde a resposta, a páxina consulta o resultado do mesmo intento. Non deas por feito o cambio
se non se confirmou. Usa **Comproba o conflito** para comprobalo coa chave actual. Escolle
**Comeza outro intento** só cando apareza a opción. Introduce a chave de novo e repite a comparación.
**Detén** borra a chave introducida e as confirmacións e detén as comprobacións da páxina.
Non pode desfacer un cambio xa gardado no servidor. Se detés o envío en curso, volve abrir a páxina
e comproba o resultado.

## Libera espazo no servidor {#free-space}

Na fila **Espazo no disco**, o botón **Libera** indica canto espazo podes liberar antes de premelo,
por exemplo **Libera 120 MB**. Se apenas queda nada que liberar, o botón desaparece. Se o disco está cheo ou case cheo e as copias ocupan espazo, podes abrir **Copias de seguridade** desde esta fila.

**Libera** só elimina ficheiros que o servidor xa non precisa.

- Informes de fallos de hai máis dunha semana.
- Ficheiros do rexistro de actividade anteriores aos dous máis recentes.
- Restos dunha copia de seguridade interrompida.

Non toca as vendas, os axustes nin as copias de seguridade. Ao rematar, ves canto espazo se liberou.

Mentres se fai unha copia, **Libera** deixa intacto o cartafol de traballo da copia, incluídos os restos
dunha copia interrompida. A páxina indica que eses ficheiros non se contan.

En **Espazo no disco** ves que ocupa o espazo. En **Copias de seguridade**, abre a páxina **Copia programada** para escoller cantas
copias conservar. Para parar, sae sen cambiar os axustes. Conserva a base de datos, a chave de cifrado
das copias e as copias gardadas.

Antes de cada copia, se queda pouco espazo, o servidor pode eliminar as copias máis antigas dese disco
para facer sitio. Nunca elimina a máis recente dun cartafol, as anteriores á última restauración ou
configuración desde cero nin as do almacenamento fóra do servidor. Se aínda falta espazo, non se fai a copia
e a campá indica canto espazo precisa. Coas copias activadas, cando quedan menos duns 2 GB libres
o servidor tamén elimina as máis antigas dese disco, cos mesmos límites, ata deixar uns 2,5 GB libres.
Se arranca co disco cheo, pode eliminalas do mesmo xeito para poder arrancar. Unha vez en marcha,
avísate pola campá e por [correo electrónico](box-status.md#emails), coma nos outros casos.

A data de cada copia procede do reloxo do servidor no momento de facela. Por iso, durante un tempo
despois de que o servidor [axuste o seu reloxo](box-status.md#clock-own-device), ao eliminar copias
antigas conserva, ademais das habituais, as máis recentes de antes do cambio, tantas como das outras.
Ao facer sitio elimina en último lugar as anteriores ao cambio. Esta medida dura tantos días como
se conservan as copias e só se aplica aos cambios que fixo o propio servidor, non aos do servizo de hora.

Desde esta páxina non podes eliminar outros ficheiros nin mover os datos a un disco maior.

Se a campá indica que non se gardou a última copia por falta de espazo no disco, abre **Estado do servidor → Servidor** e consulta
**Espazo no disco**. Preme **Libera** se está dispoñible ou sae sen premelo para deixar todo como está.
Liberar espazo non inicia unha copia. Se non abonda, **Libera** non pode eliminar outros ficheiros.
Conserva a base de datos, a chave de cifrado e as copias gardadas.

## Cando non queda espazo no servidor {#out-of-space}

Co disco cheo, os dispositivos do punto de venda en servizo amosan **Disco cheo. Waitron non pode funcionar.**
En Estado do servidor, **Vender → Vendas** e **Servidor → Espazo no disco** póñense en vermello.

Se ves a xanela vermella no panel, escolle **Abre Estado do servidor**. Se ves **Inicia sesión como responsable**,
preme aí para abrir o inicio de sesión de responsable. Durante a parada tamén podes abrir
**Comproba os pagamentos con tarxeta**. Abre primeiro Estado do servidor e escolle a opción no menú.

Preme **Libera** para liberar espazo. En canto hai espazo abondo, os puntos de venda volven gardar datos
por si soas. Ninguén ten que reiniciar nada.

Ao premer **Libera**, a páxina e a campá de avisos do mesmo panel consultan decontado o servidor.
A campá aberta noutro ordenador actualízase nun minuto aproximadamente.

Se **Libera** non libera espazo abondo, segue as indicacións da lapela **Servidor** para liberar máis.

Se **Configura a conexión segura** avisa da falta de espazo, libera espazo primeiro. Escolle
**Comproba de novo** nesa páxina para actualizar a lectura e segue as instrucións de conexión.
Ao reinstalar, o servidor empeza de cero e perdes o contido a menos que restaures unha copia.

## Reinicia o servidor {#restart}

Abre a lapela **Servidor**. **Reinicia o servidor** reinicia Waitron sen apagar o servidor. Todos os puntos de venda deixan de vender
ata que Waitron arranca de novo. Por iso a páxina pide confirmación. Escolle **Reinicia** para
continuar ou **Detén** para deixalo como está. Úsao cando o pida un aviso. A páxina actualízase
soa cando volve responder o servidor.

Os responsables e os administradores poden reiniciar o servidor.

Se chega un pedido ou un pagamento mentres se pecha Waitron durante unha actualización
nocturna, dálle tempo para volver abrir coa versión anterior.

## Axusta o reloxo desde o teu dispositivo {#clock-own-device}

Co permiso **Xestiona servidores**, que ten o administrador de xeito predeterminado, podes axustar
o reloxo desde o teu dispositivo ou aprobar a hora nun punto de venda. O persoal tamén pode confirmala
nun punto de venda mentres o arranque agarda pola hora.

Se o reloxo marca unha data anterior ao 28 de outubro de 2024, os puntos de venda indican que non se poden
rexistrar vendas porque a hora do servidor é incorrecta. A campá tamén avisa e amosa a data que
marca o reloxo. Nese caso non se pode confirmar a hora. Hai que corrixila. Se funciona o
[servizo de hora](box-status.md#clock-service), corrixiraa en canto contacte cun servidor de hora
por internet. Ata entón, ou se o servizo non funciona, escolle **Compara coa hora deste dispositivo**
na fila **Reloxo** ou axusta a hora desde un punto de venda durante o [arranque](box-status.md#clock-at-start).
Se non tes o permiso **Xestiona servidores**, escolle **Inicia sesión como administrador**.
Primeiro péchase a túa sesión. A comprobación abre unha xanela coa hora do servidor e a do teu dispositivo.

- Se a diferenza supera o minuto e o servidor pode axustar o reloxo, a xanela pregunta **O reloxo do servidor
  marca … O teu dispositivo marca … Queres usar a hora do teu dispositivo?** Preme **Usa esta hora**.
  O servidor adopta a hora do dispositivo e retómanse os cobramentos. A xanela indica **O reloxo do servidor
  xa está en hora.** O servidor só pode axustar así o reloxo cando non se sincroniza por internet.
- Noutro caso indica **O servidor non puido comprobar que a diferenza entre o seu reloxo e o deste
  dispositivo sexa como máximo dun minuto.** Só podes escoller **Pecha**. Polo tempo que tarda a resposta,
  podes ver esta mensaxe mesmo cunha diferenza algo inferior ao minuto. Se os cobramentos
  [agardan pola hora do servidor](box-status.md#clock-waiting) e o compoñente que le a hora por internet
  non responde, a mensaxe indica que non se pode corrixir a hora ata que responda.

Axustar o reloxo pode pechar a túa sesión no panel. Se o reloxo adianta ou atrasa máis de media hora,
péchanse todas as sesións do panel que estaban en uso xusto antes. A xanela engade **Volve iniciar sesión
para continuar.** Se adianta menos, o tempo que pode quedar aberta unha sesión inactiva redúcese
na mesma medida. Se atrasa menos, as sesións seguen abertas. Os dispositivos do punto de venda manteñen a sesión.

Se o servidor rexeita o axuste, a xanela explica o motivo enriba dos botóns. Por exemplo, se non responde
o compoñente que axusta o reloxo, indica **Este servidor non pode poñer en hora o seu reloxo porque
o servizo que o axusta non responde. Se ten conexión a internet, é posible que o servizo de hora aínda
corrixa o reloxo por si só.** Se o reloxo cambiou durante a comprobación ou o servidor aínda non rematara
de gardar o cambio anterior, pecha a xanela e volve comprobar a hora.

O servidor confía na hora do teu dispositivo. Comproba antes que o móbil ou o ordenador teñan a hora
correcta. Por iso nunca funciona desde a pantalla do propio servidor. Verás **Esta pantalla é do propio
servidor e amosa a hora do seu reloxo.**

Cada vez que o servidor axusta o reloxo, sexa quen sexa ou o que sexa que o axuste, a campá indica a hora
anterior, a nova e canto cambiou. Por exemplo, co dispositivo de Ana o reloxo adiantou 2 días e 3 horas,
do 21/10/2026 ás 18:40 ao 23/10/2026 ás 21:40. O servidor tamén [envía un correo](box-status.md#emails)
ás persoas que teñen **Xestiona as copias de seguridade, as actualizacións e os certificados**. Se tenta axustar o reloxo pero non pode confirmar o cambio,
o aviso amosa a hora antes e despois do intento. Se non pode gardar o cambio decontado, por exemplo
co disco cheo, e reinicia antes de gardalo, non hai aviso nin correo dese cambio.

## Xusto despois do arranque {#clock-at-start}

Se ao arrancar hai dúbidas sobre a hora e o servidor non pode confirmala por si só, calquera persoa
do persoal pode axustala ou confirmala nun punto de venda sen ter que agardar por un administrador.
Un reinicio tamén conta como arranque, xa sexa tras un corte de luz, unha actualización, ao premer
**Reinicia o servidor** ou ao reinicialo á man.

Aquí chamamos arranque ao período que vai desde que arranca o servidor ata que o reloxo deixa de impedir
os cobramentos. En arredor de medio minuto, cando o servidor comproba que non pode confirmar a hora
por si só, aparece **Comproba a hora** ao final da liña vermella do reloxo en todos os dispositivos
do punto de venda con sesión aberta, fóra das páxinas de fichaxe e asistencia. Se o reloxo marca unha
data anterior ao 28 de outubro de 2024 ou o servidor non envía rexistros á Axencia Tributaria, o botón
aparece na seguinte comprobación, nuns 15 segundos. Calquera persoa do persoal con sesión aberta pode
premelo. A [guía de avisos do Punto de venda](till-notices.md#notices) explica que ves na xanela e que fai cada botón.

O punto de venda envía a súa hora. Se a diferenza supera o minuto, **Este dispositivo** pon o reloxo do servidor
á hora do punto de venda. **O servidor** mantén a hora do servidor independentemente da do punto de venda mentres agarda
pola confirmación e os cobramentos non estean parados tamén por unha data anterior ao 28 de outubro de 2024.
Nos demais casos, **O servidor** pide corrixir a hora do punto de venda. Se a diferenza non supera o minuto,
**Si** mantén a hora do servidor. Cando o servidor axusta o reloxo, a campá e o correo identifican a persoa
e o punto de venda. Se usas a hora do punto de venda, as lecturas doutros dispositivos non impiden o axuste.

O arranque remata en canto o servidor comproba que o reloxo xa non impide cobrar. A partir de aí,
unha vez confirmada a hora por internet, o persoal xa non pode axustala desde un punto de venda ata que
o reloxo cambie de golpe ou a Axencia Tributaria rexeite unha venda con data futura e o servidor
volva agardar pola hora.

## Cando os cobramentos agardan pola hora do servidor {#clock-waiting}

Ao arrancar, **Reloxo** indica **Non se pode cobrar ata que se confirme a hora do servidor**.
Ves a data e a hora do servidor e cantos dispositivos coinciden. A campá tamén te avisa.
Os pedidos seguen chegando á estación.

Se o reloxo adianta ou atrasa máis dun minuto sen estar sincronizado por internet, tamén ves
**O reloxo do servidor saltou**. Podes confirmar a hora do mesmo xeito.

Se a Axencia Tributaria rexeita unha venda con data futura cando o reloxo non está sincronizado,
ves **A Axencia Tributaria rexeitou unha venda pola súa hora**. Non abonda con que a hora dos
dispositivos coincida. Confirma ou corrixe a hora aquí ou usa **Comproba a hora** nun punto de venda.

Cando un novo produtor do programa precisa unha nova instalación fiscal, ves a data e a hora
do servidor sen o número de dispositivos. Tampouco abonda con que coincidan neste caso.

O servidor confirma a hora por si só en canto o [servizo de hora](box-status.md#clock-service)
contacta cun servidor de hora por internet. Salvo se agarda por unha venda rexeitada ou unha nova
instalación fiscal, tamén a confirma cando dous dispositivos do punto de venda conectados coinciden
co seu reloxo, mesmo na pantalla de inicio de sesión.

Co permiso **Xestiona servidores** podes confirmala antes nesta páxina.

- Se a data e a hora da fila **Reloxo** son correctas, preme **A data e a hora son correctas**.
- Tamén podes premer **Compara coa hora deste dispositivo**. Se a diferenza non supera o minuto,
  confírmase a hora do servidor. Se é maior e o servidor pode axustar o reloxo, a xanela ofrece
  **Usa esta hora** para adoptar a hora do dispositivo e confirmala.

Se o compoñente que le a hora por internet non responde, **Reloxo** indícao. O servidor agarda así
en cada arranque. Podes confirmar a hora, pero non corrixila ata que responda ese compoñente.

## O servizo de hora do servidor {#clock-service}

Cando o servidor pode consultar o servizo de hora, ves **Sincronizado coa hora de internet** ou **Sen sincronizar coa hora de internet**. Se o servizo non responde, a fila indica **O servidor non pode saber se o seu reloxo está sincronizado**.

Cando o servizo non mantén o reloxo en hora, as persoas que teñen **Xestiona as copias de seguridade, as actualizacións e os certificados** reciben
un aviso só pola campá, sen correo. O aviso explica o motivo.

- O servizo de hora está desactivado e nada mantén o reloxo en hora.
- O servizo está activado pero non funciona e nada mantén o reloxo en hora.
- O servizo non contactou cun servidor de hora e o reloxo pode desviarse. Comproba que o servidor teña acceso a internet.
- O servidor non pode consultar nin controlar o servizo de hora porque o compoñente encargado non responde.
  Se ten acceso a internet, o servizo aínda pode manter o reloxo en hora por si só. Este aviso só aparece
  no servidor dun local en produción. Non aparece nun portátil nin nun servidor de probas.

Mentres non responda o compoñente que axusta o reloxo, o servidor só pode confirmar unha hora xa correcta.

## Como axudan os dispositivos a comprobar a hora {#clock-witnesses}

O servidor non pode saber por si só se o reloxo vai mal. Por iso compara a hora coa doutros reloxos.
Os dispositivos do punto de venda envían a súa hora cada 15 segundos aproximadamente mentres hai unha
sesión aberta ou amosan a pantalla de inicio de sesión. Non conta un dispositivo que se execute no
propio servidor. Os que comparten un enderezo de rede contan como un só. As pantallas de estación non envían a hora.

Mentres o servizo de hora mantén o reloxo en hora por internet, o servidor confía no seu propio reloxo.
Se nun dispositivo con sesión aberta a diferenza supera o minuto, aparece un aviso de que a hora dese
dispositivo é incorrecta. A campá non avisa dos reloxos dos dispositivos.

En caso contrario, se dous ou máis dispositivos coinciden en que o reloxo do servidor se desvía máis dun
minuto, a campá avisa a quen ten **Xestiona as copias de seguridade, as actualizacións e os certificados**. Por exemplo, dous dispositivos coinciden en que
son as 21:40 do 23/10/2026 pero o servidor marca as 21:10 dese día. O aviso pide comprobar a data e a hora
en Estado do servidor. O persoal dos puntos de venda non ve este aviso.

Os dispositivos nunca axustan por si sós o reloxo do servidor.

## Correos sobre o servidor {#emails}

O servidor envía un correo a quen ten **Xestiona as copias de seguridade, as actualizacións e os certificados** e ten enderezo de correo nos seguintes casos.

- Pode que falten facturas na Axencia Tributaria. Precisas un servidor de correo propio para
  recibir este aviso. Se o servidor se reinicia, podes recibir o aviso outra vez ou perder un que
  estaba pendente de envío.
- Quedan uns 2 GB libres ou menos despois de eliminar as copias antigas que pode eliminar.
- O disco está cheo e non se pode gardar nada.
- O reloxo marca unha data anterior ao 28 de outubro de 2024 e non se pode rexistrar ningunha venda.
- Ao arrancar, o servidor principal leva dez minutos agardando unha resposta do servidor de reserva e
  non fai vendas ([por que agarda](servers.md#waiting)). Precisas un servidor de correo propio para recibir
  este aviso. Volve tentalo cada minuto ata que o correo sae ou remata a espera. Se se reinicia mentres
  agarda, podes recibilo outra vez.
- O servidor axustou o reloxo ou tentouno e non puido confirmar o cambio.
- Eliminou copias antigas para facer sitio.
- Non se fixo unha copia por falta de espazo.
- Unha copia programada nun sitio leva atraso e a última correcta nese sitio ten máis de dous días.
  Tras un día co servidor acendido, podes recibir o correo aínda que non se rexistrase ningún
  fallo. Se nunca se gardou alí unha copia, os dous días contan desde o primeiro fallo. Recibirás
  outro correo cando se garde alí unha copia. Para a copia en directo ou a do servidor de reserva,
  recibirás un aviso se o problema persiste e outro cando a copia se poña ao día.

Cando alguén [descarga unha copia de seguridade](backups.md#download), o servidor tamén envía un correo
a todos os administradores que teñan enderezo de correo.

Cada persoa recibe un correo por problema, no seu idioma ou no do local se non escolleu ningún.
Se non se pode enviar porque non hai internet ou o servidor de correo o rexeita, por exemplo por un
contrasinal incorrecto, o servidor volve tentalo ao cabo dun minuto e despois a intervalos cada vez
maiores durante un día como máximo. Se se recupera a conexión ou se corrixen os axustes nese prazo,
chega o correo. Se a conexión se corta despois de entregarlle o correo ao servidor de correo,
Waitron non pode saber se saíu e non volve envialo.

Se o problema se resolve antes, por exemplo ao corrixir o reloxo, o servidor deixa de tentalo e non
envía nada. Para as copias eliminadas segue tentándoo mentres o aviso estea aberto na campá, ata un día.
Co disco cheo non se pode gardar o propio correo de disco cheo. O servidor envíao decontado e volve
tentalo cada minuto mentres siga cheo. Os demais correos, agás o da espera polo
servidor de reserva, agardan ata que haxa espazo. Se só se libera
parte do espazo e segue quedando pouco, quen non recibiu o correo de disco cheo recibe o de pouco
espazo. Se reinicias mentres persiste o problema co disco ou co reloxo, ou mentres segue sen
haber espazo para unha copia, podes recibir o mesmo correo outra vez.

Un servidor conectado a Cloud e sen servidor de correo propio pode enviar avisos de
pouco espazo, copias de seguridade, actualizacións desfeitas e correccións do reloxo. Para recibir
avisos de facturas que poden faltar na Axencia Tributaria, de disco cheo, dun reloxo que impide vender
ou dun servidor principal que agarda polo de reserva,
engade o teu servidor de correo en **Sistema → Correo electrónico**.

Cada axuste do reloxo xera o seu propio correo, mesmo se hai outro axuste antes dun minuto, o que marca
o primeiro aviso como atendido. Unha vez atendido, se o servidor de correo rexeita definitivamente
o enderezo dun responsable, o servidor deixa de tentar enviarlle ese correo. Se reinicia no minuto
anterior a poñer o correo na cola, pérdese o correo. O aviso segue en **Avisos**, en **Atendidos**.

Cunha data anterior ao 28 de outubro de 2024, o servidor normalmente non pode enviar o correo
porque cunha data tan antiga non pode comprobar o certificado do servidor de correo.

## Se non coincide o importe dunha tarxeta {#card-amount-mismatch}

Antes de cobrar máis, le os dous importes do aviso, o que solicitou Waitron e o que comunicou
o provedor de tarxetas. Comproba o cargo no panel do provedor.

## Pasa a En servizo desde Preparación {#go-live}

Un servidor de preparación pasa a En servizo desde a páxina **Pasa a En servizo**, non desde Estado do servidor. Segue [Pasa a vendas reais](going-live.md). Se o servidor non ten conexión a internet ou lle falta espazo, o botón desa páxina abre Estado do servidor, onde podes [comprobar a rede](box-status.md#network) ou [liberar espazo](box-status.md#free-space).

## Apaga este servidor {#shutdown}

Nun servidor principal independente que non envía copias a Waitron Cloud, podes apagar o servidor se tes as copias
activadas e polo menos un destino gardado. Se tes unha chave de copia numerada e non gardaches axustes
de copia, podes descargar a copia. Abre **Estado do servidor → Servidor** e escolle **Apaga este servidor**.
Introduce o contrasinal de administrador cando se che pida. Se precisas un contrasinal, establece
un primeiro en **Configuración da conta**. Pídelles ás persoas da lista que fichen a saída antes de continuar.
Para imprimir outra copia do paquete de recuperación, que contén a chave mestra que precisarás para
restaurar, escolle **Imprime o paquete de recuperación** e introduce a chave mestra.
Precisas o permiso **Xestiona as copias de seguridade, as actualizacións e os certificados**.

Se o principal ten un servidor de reserva unido, escolle **Traspasa ao servidor de reserva** para
abrir **Servidores** e traspasarlle o servizo. Escolle **Comproba e apaga** para deter as vendas
ata que un administrador volva abrir o principal despois de acendelo. Deixa os dous servidores acendidos
mentres Waitron comproba a copia final e envía a última actualización á reserva. Se a comprobación queda
en pausa, le o motivo e escolle **Comproba de novo**. Mentres o principal está apagado, o servidor
de reserva pode avisar de que non consegue contactar con el.

Waitron pon o traballo en pausa, garda unha copia completa en cada destino gardado e comproba cada copia.
Se non tes destinos gardados, escolle **Descarga a copia comprobada**. Se a descarga se detén, volve premer
**Descarga a copia comprobada**. Comproba o nome e o tamaño do ficheiro en Descargas. Garda o ficheiro
e a chave mestra xuntos nun lugar ao que teñas acceso desde o seguinte servidor. Escolle **Gardei a copia**
para confirmar. Tras a comprobación, Waitron pídelle ao servidor que se apague. A páxina pode perder
a conexión. Se ves **Xa podes apagar o servidor** ou o servidor segue acendido despois da solicitude,
apágao á man.

Se falla a comprobación, le o motivo e escolle **Volve facer a copia** para facer outra ou **Cancela e
retoma o traballo** para deixar aberto o servidor. Usa **Apaga igualmente** só se tes que apagar antes
de ter unha copia comprobada. Agarda a que remate o apagado. Se restauras máis adiante, quizais
precises unha copia anterior.

Se Estado do servidor indica un destino, comproba ese cartafol ou o almacenamento fóra do servidor. Se fallan
varios envíos, ves o primeiro destino que fallou na lista de **Copias de seguridade**.
Abre **Copias de seguridade** para ver o resultado de cada envío.

Se o servidor mantén unha copia en directo na localización das copias de seguridade, déixao acendido
ata que Waitron confirme que a última actualización chegou a esa localización. Se a comprobación queda
en pausa, revisa a conexión coa localización das copias de seguridade e escolle **Comproba de novo**
para continuar coa mesma copia. Se precisas reiniciar a copia en directo ou cambiar os axustes,
escolle **Cancela e retoma o traballo**, abre **Copias de seguridade** e corrixe a copia antes de volver apagar.

Se se esgota o tempo para gardar a copia completa no almacenamento fóra do servidor, escolle **Segue agardando**
para continuar coa mesma copia. Se caduca esa opción, repite a comprobación para facer outra copia.
Deixa o servidor acendido mentres Waitron a comproba.

Cando o servidor volva arrancar, inicia sesión por HTTPS e escolle continuar coas vendas neste servidor
para volver abrilo. Se outro servidor asumiu o servizo, escolle mantelo parado.
