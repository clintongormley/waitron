# Servizo nas estacións

Se un comensal precisa coidados especiais, tes que saber cal é o seu prato e que debes evitar.
Anota o comensal e asígnalle os pratos na [xanela de alerxias](products.md#table-allergies)
da mesa. A estación recibe as indicacións coa comanda.

Para practicar un pagamento con tarxeta nun servidor en modo Demostración ou Preparación, usa o
[lector de tarxetas de demostración](card-readers.md#demo-card-reader).

Para cobrar toda a conta dunha mesa ou parte dela, abre **Cobra** e usa a
[xanela de pagamento](table-service.md#pay-window).

Para repartir o pagamento no Mostrador entre varios comensais, consulta
[Repartir unha conta do Mostrador](table-service.md#counter-part-payments).

Tras o último pagamento, segue os pasos de [Escoller os documentos despois de cobrar](table-service.md#settlement-document)
para imprimir o tícket ou envialo por correo electrónico.

## Estación de preparación {#device-station}

En **Dispositivos**, edita o punto de venda onde tomas os pedidos. En **Está este punto de venda
nunha estación de preparación?**, escolle unha estación. Os seus pratos prepáranse alí mesmo.
Non se imprime unha comanda nin aparecen nas pantallas de cociña. Escolle **Non** para envialos
á cociña como de costume. Configura cada punto de venda por separado, aínda que compartan perfil.

Nas pantallas de cociña, tamén en **Prepara agora**, os extras debaixo dun prato son por ración.
Se baixo **2 × Croqueta** ves **2 × Lima** e **250 g Queixo**, precisas catro limas e medio
quilo de queixo en total.

A vista previa do Mostrador e as comandas impresas da cociña tamén amosan os extras por ración. A cantidade vai despois do nome,
como en **Lima × 2**.

## Repetir un envío do mostrador se se perdeu a resposta {#counter-send-retry}

Se o punto de venda non pode confirmar o envío, volve tentalo sen cambiar a cesta. Se o primeiro
envío xa chegou ao servidor, recuperarás o resultado orixinal e o punto de venda seguirá adiante
co pedido feito. Non se imprime outra comanda nin outro tícket co número de recollida. Mentres
o servidor non teña espazo no disco, rexeita o novo intento e o punto de venda indica que non se
gardou o pedido, aínda que o primeiro envío xa chegase ao servidor.

## Ler as indicacións de alerxia co prato {#allergy-copies}

Cada prato asignado leva o nome do comensal, os alérxenos que evita e a súa nota para a estación.
Por exemplo, Álex evita o leite e pide unha tixola á parte. Esa información aparece debaixo do
prato de Álex e a comanda ou a ficha da pantalla leva unha marca de alerxia. Se un extra vai
a outra estación, leva as mesmas indicacións do comensal.

En Estación, o aviso segue debaixo do prato mesmo despois de marcalo como **Listo**.

Nun prato para compartir, le **Para a mesa**. Se Maia evita o leite e os ovos e o prato só leva
leite, verás o nome de Maia co leite. A lista tamén recolle as coincidencias dos extras. No
mostrador verás a mesma lista sen a cabeceira da mesa. Se non hai coincidencias, non aparece aviso.

Busca **Para Álex** e le a lista completa en **Alerxias**. **Enviado igualmente** significa que o
camareiro confirmou esa mesma coincidencia para Álex, incluídos os tipos concretos de froitos
de casca ou cereais. Aínda sen esa marca pode haber unha coincidencia. Por exemplo, un extra
puido cambiar desde que o camareiro confirmou o pedido.

Na comanda impresa, debaixo de cada prato, a liña **Contén** indica os alérxenos declarados.
Se un extra se prepara co prato, os seus alérxenos van tras o nome do extra. Se se prepara noutra
estación, figuran na comanda desa estación. Que falte a liña **Contén**, igual que se falta
información nutricional, non garante que o prato sexa axeitado. Compróbao co camareiro antes de preparalo.

O bloque do comensal conserva as primeiras indicacións que recibiu a estación. Os cambios posteriores
no comensal ou na carta non as substitúen na ficha do prato, no pase nin ao volver imprimir.
A liña **Contén** amosa os alérxenos publicados cando se fixo a comanda. Ao volver imprimila, lense de novo.

## Ler e confirmar unha corrección {#corrections}

Se o camareiro cambia as indicacións dun prato que a túa estación aínda ten que preparar ou
entregar, recibes o aviso **Cambiouse a alerxia** co novo bloque. Se quitas a asignación, o prato
pasa a ser para compartir. Se xa non queda ningún aviso, recibes **Retirouse a alerxia**.
As impresoras configuradas para a estación tamén imprimen unha corrección.

Engadir ou quitar un extra ou corrixir os alérxenos dun prato con **Actualiza agora** en **Edita o produto**
tamén pode cambiar o aviso de coincidencia. Se cambia mentres a estación aínda ten traballo
pendente, recibes unha corrección e o prato conserva as indicacións orixinais.

Se cambia un nome que aparece no aviso, tamén recibes unha corrección. O tícket **TRASLADADO** amosa
o aviso actual. Se unha conta pasa ao mostrador sen resposta sobre as alerxias, a cociña conserva
o último aviso compartido sen a cabeceira da mesa. A primeira resposta no mostrador tamén se aplica
aos pratos pendentes de roldas anteriores.

Antes de confirmar, le a corrección xunto co prato orixinal. Por exemplo, se a nota de Álex cambia
a Utensilios limpos, na ficha orixinal segue poñendo Tixola á parte e no aviso aparece Utensilios
limpos. Ao confirmar, desaparece o aviso e a ficha queda como estaba. Se non confirmas un aviso
de alerxia, poderás consultalo aínda que se reinicie o servidor ou comece outra xornada.

A corrección só afecta á cantidade que falta por servir. Os pratos xa servidos por completo ou
cancelados non reciben novos avisos de alerxia. Se un prato cambia de estación, leva as indicacións
orixinais e, se as actuais son distintas, tamén a corrección.

Se se cambia ou quita a nota do pedido para a estación, recibes un único aviso con todos os pratos
afectados. **Entendido** retírao. Cada impresora imprime un tícket cos pratos das estacións ás que
dá servizo. Se nun grupo hai varias contas afectadas, chega un aviso por estación e un tícket por
impresora cos números desas contas. Le a lista antes de confirmar.

Se o servidor non ten espazo no disco e rexeita **Entendido**, o aviso queda na pantalla.
Avisa unha persoa responsable e segue as indicacións ata que poidas confirmalo.

## Identificar os pedidos orixinais cando cambia un nome {#party-names}

Nas correccións impresas verás o nome actual do grupo a carón do número de pedido. Se o persoal
lle pon nome a un grupo, o cambia ou o borra mentres quedan pratos pendentes nas estacións,
cada impresora afectada recibe un tícket **NOME MODIFICADO**. Busca os números de pedido nas
comandas orixinais e usa o nome que figura tras **Agora**. Só cambia o nome. Non prepares a comida de novo.

## Conservar as indicacións anticipadas de EN ESPERA coa comanda {#held-work}

Nunha ficha con todos os pratos en espera, le **Alerxia na mesa** baixo a cabeceira. Verás cada
comensal que declarou unha alerxia e os alérxenos que evita, aínda que ningún prato os leve.
Se o camareiro cambia unha resposta, a franxa amosa a nova. A franxa non inclúe as notas dos
comensais. Mentres un prato está en espera, só verás nel a nota do comensal se a estación recibiu
unha comanda anticipada de EN ESPERA.

Un prato en espera pode chegar á estación nunha comanda anticipada de EN ESPERA. A estación
conserva as indicacións de alerxia desa comanda e recibe correccións mentres quede algo por
servir. Se non recibiu a comanda anticipada, recibe as primeiras indicacións ao enviar o prato a preparar.

Se ao deixar un grupo en espera a estación ten activada **Imprime por adiantado os grupos en espera**,
recibe a comanda EN ESPERA. Outra estación con esa opción pode empezar a recibir os impresos do
grupo máis tarde. Recibe EN ESPERA se se move alí un prato en espera ou ESPERA MODIFICADA se se
engade alí un prato en espera ao grupo. Unha vez que recibe estes impresos, segue recibíndoos
xunto coas correccións e a comanda marcada PREPARAR AGORA, aínda que se desactive a opción. As demais
estacións imprimen a súa parte sen marca ao enviar o grupo a preparar. Mesmo nunha impresora
compartida só levan PREPARAR AGORA as seccións que xa recibiran impresos de EN ESPERA.

Enviar a preparar na mesma estación un prato en espera non duplica unha corrección de alerxia.

## Ler a cabeceira dun grupo na comanda impresa {#group-headings}

A cabeceira indica por orde as quendas dos pratos impresos debaixo dela, por exemplo
**GRUPO 3 · ENTRANTES, PRINCIPAIS**. Ao volver imprimir, amosa as quendas dese momento.

## Volver imprimir o orixinal e revisar os avisos {#reprints}

Waitron non imprime unha comanda pendente cando todos os seus pratos xa se serviron ou anularon. Unha reimpresión que pidas si se imprime. Unha comanda xa enviada á impresora pode saír tarde, así que comproba se os seus pratos xa se serviron ou anularon. Unha anulación, un traslado, unha nota do pedido ou un cambio que Waitron non puidese relacionar cunha comanda pode imprimirse sen a comanda orixinal.

Ao volver imprimir repítese o bloque orixinal de alerxias sen emitir outro aviso de corrección.
Consulta por separado os avisos pendentes da estación. Ao repartir pratos entre contas, as
indicacións do comensal consérvanse co traballo que lle queda á estación en cada conta.

Na cabeceira verás a hora da reimpresión (`*** REIMPRESIÓN 15:20 ***`). A hora da dereita
indica cando se enviou o primeiro prato. As dúas horas corresponden ao fuso horario do local.

## Manter os pratos á vista ata rematar o servizo {#service-lifetime}

Nunha conta cobrada pode quedar comida por servir. O pase e o seu monitor amósana ata que a
marques como servida ou remates o servizo da mesa. Se moves unha conta cobrada ao
mostrador, a súa comida queda á vista ata a entrega do pedido, como se explica máis abaixo. O pase non ten
outra acción para rematar ou retirar a ficha. Mentres agardan, os pratos listos conservan a marca
de Listo e os avisos de atraso. Se unhas mesas se uniron a outro grupo, os pratos das súas contas
cobradas seguen no pase ata que remate o grupo que queda.

Na mesa, a ficha do prato segue indicando **Listo** ata que o marques como servido. Nos pratos
enviados da parte superior do pedido verás canto tempo leva listo cada un e que falta por servir.
**Sirve todo** na cabeceira dun grupo enviado marca como servidos os pratos debaixo dela.

En **Mesas**, mira o indicador de pratos listos de cada estación para escoller que recoller.
Unha ración ao peso ou por medida conta como **1** e tres racións enteiras como **3**.
Para ver os pratos dunha estación en todas as zonas, toca **Mesas** para abrir **Todas as zonas**.
En **Cociña**, toca a estación. Se aparecen dúas opcións, toca **Pratos por recoller**. As esperas máis
longas aparecen primeiro. Toca **Recollido** para marcar como servidos os pratos desa fila que
estean listos por completo. Se un prato ten partes en dúas estacións, poderás recollelo cando
estean listas as dúas e **Recollido** marcará o prato enteiro como servido. Toca a fila para abrir
o pedido da mesa. Na lista de Sala, **Recollido** abrangue todos os pratos da mesa listos por completo.

Se serves un dos dous pratos dunha liña, o pase amosa o que queda. Ao desfacer, recupérase a
cantidade servida sen reiniciar a preparación nin o tempo que leva lista. A cantidade cancelada
deixa de contar como pendente de servir aínda que se manteña o cargo na conta.

Un pedido do mostrador segue á vista tras cobralo ata que o recollas ou o peches. Se moves
ao mostrador unha conta cobrada dunha mesa, pasa a ser un pedido deste tipo. Cada estación con pratos pendentes recibe o aviso do traslado ao mostrador e imprime un
tícket **TRASLADADO** se ten activada **Imprime un aviso cando os pratos enviados cambien de mesa**.
A comida segue no pase ata entregar o pedido. Cada pase só xestiona as estacións e zonas de
servizo asignadas. Os pratos doutras estacións aparecen atenuados nas súas fichas, salvo que
o pase os oculte. Consulta [Traballar no pase](kitchen-service.md#pass-screen).

Ti escolles cando pedir a preparación desde o punto de venda. Non hai un modo de envío para todo o local.

Para establecer cando se marca un prato como **Demora**, **Con atraso** ou **Esquecido**,
edita a estación en **Estacións de preparación** e abre **Pantalla da estación**. Usa − ou + ou
escribe os minutos. Cada tempo debe superar o anterior. **Aviso de prato listo aos**
conta desde que o prato está listo. Pasado ese tempo, resáltase a fila **Pratos por recoller** da mesa.
Consulta [Ver que mesas teñen comida lista](table-service.md#ready-bar).

Para configurar unha estación nova, abre **Estacións de preparación** e escolle **Engade unha estación**.
Abre **Tíckets de cociña**, **Cando está pechada** ou **Pantalla da estación** para cambiar eses axustes antes de gardar.

Abre **Tíckets de cociña** no editor da estación para decidir como imprimir pratos idénticos, se imprimir
os grupos en espera por adiantado e cando se pode cambiar un prato enviado. Os campos son
**Pratos iguais no tícket dunha estación**, **Imprime por adiantado os grupos en espera** e
**Cambios despois do envío**. Neste último escolle **Non permitidos**, **Só en espera** ou
**En espera ou sen comezar**. Con **En espera no pase** decides se os pratos agardan a que os envíe
o pase. Consulta [Facer que unha estación agarde polo pase](kitchen-service.md#station-waits).
**Pecha por hoxe** propón a estación elixida en **Cando peche por hoxe, envía os pratos a**.
Se nin o prato nin ningún dos seus extras se enviaron a unha estación, podes cambialo con
independencia do que permitan as estacións.

Se tes o rol de Supervisor, [escolle unha estación no Calendario](opening-hours.md#station-hours)
para consultar a súa regra de **Cambios despois do envío**.

## Traballar na pantalla da estación {#kitchen-screen}

Toca **Mesas** e a túa estación en **Cociña**. Se aparecen dúas opcións, toca **Pantallas da cociña**.
Arriba verás o nome da estación. Para cambiar, toca outra estación sobre o taboleiro. Co botón
de retroceso volves a **Todas as zonas**. Se a fila esvaece nun extremo, desliza o dedo de lado
para ver máis estacións ou columnas. Co teclado, busca a estación coas frechas e preme Intro ou
a barra de espazo para abrila.

Se hai pratos na cola ou en preparación, **Cociña** indica cantos están **en preparación**.

Verás unha ficha por cada grupo de pratos enviado por unha mesa e outra por cada pedido do
mostrador. Arriba figura o nome curto da mesa ou **Mostrador** e debaixo o número de pedido.
Se hai varios puntos de recollida, a ficha e a comanda impresa indican o departamento de recollida dos pedidos en liña.
Se hai varias contas, busca cada número a carón da mesa ou da etiqueta. Se a cabeceira e a
comanda impresa indican **Para levar**, empaqueta o pedido. A ficha aparece na columna do
prato menos avanzado, **Na cola**, **En preparación** ou **Listo**. A primeira é a que máis
tempo leva agardando. Os minutos contan desde que se enviou o primeiro prato a esta estación.
En **Listo**, contan desde a última hora rexistrada como listo. Toca a cabeceira dunha columna,
onde ves cantas fichas ten, para pregala nunha franxa co nome e a cifra (**Listo · 3**).
Volve tocala para abrila.

Toca **Comezar** ao empezar un prato e **Listo** ao rematalo. Se hai varias racións nunha fila,
o botón móveas xuntas. **Comezar todos** inicia os pratos que seguen na cola. Unha vez en
preparación, **Todos listos** marca como listos os que faltan.

Se dás un prato por rematado por erro, toca **Desfai** ao seu carón para devolver a fila a
**En preparación**. Na columna **Listo**, **Volve a En preparación** devolve todos os pratos da ficha.

Tras premer un botón da ficha tes cinco segundos para tocar **Desfai** ao pé da pantalla.
Só volven atrás os pratos que acabas de mover. Se outra persoa xa moveu algún deles na cociña,
ese prato queda no novo paso.

Fíxate en todo o bordo e na etiqueta dos minutos. Coa espera pasan a ámbar e logo a vermello.
O verde indica Listo mentres a ficha non supere o límite de atraso. Se o dispositivo permite
o movemento, o bordo das fichas esquecidas latexa.

Antes de que alguén comece un prato da ficha, toca **Move…** e escolle outra estación.
Tamén podes mover pratos en espera. Revisa os nomes antes de confirmar. Se o servidor rexeita
unha conta, a xanela enumera os seus pratos e os que aínda faltan por mover.

Unha ficha con todos os pratos en espera ten o bordo descontinuo e non amosa minutos. Indica
**En espera polo camareiro** ata que o camareiro [pide a preparación](kitchen-service.md#request-cooking)
e **Á espera do pase** cando xa pediu todos os pratos e o pase aínda non os enviou. Ao principio
aparece ao pé de **Na cola**, baixo a cabeceira **En espera**, que só aparece se hai algo en
espera. Se ves a columna **En espera**, a ficha tamén aparece nela.

A primeira columna, **Resumo**, indica cantos pratos de cada tipo hai na cola ou en preparación
para que saibas dunha ollada cantos comezar. Debaixo da cantidade verás cantos máis están en
espera (**Lacón 1** con **2 en espera**). Primeiro van os que quedan por preparar e a cabeceira
indica cantos son. Como nas demais columnas, toca a cabeceira para pregala e usa **Columnas**
para movela ou agochala.

Se non caben as columnas activadas, verás unha de cada vez. As columnas pasan a ser lapelas na
mesma orde, co nome enriba da cifra. De entrada, as fichas en espera non teñen columna propia.
A cabeceira **En espera** aparece dentro de **Na cola**. A primeira lapela queda seleccionada ata
que toques outra. As columnas agochadas non teñen lapela. As lapelas das columnas pregadas
amosan as súas fichas. Se ao abrir unha columna pregada non queda sitio para as demais, aparecen
as lapelas coa columna que abriches seleccionada. Para volver velas en paralelo, agocha columnas
en **Columnas** ata que caiban. Se unha ficha leva atraso, verás unha barra vermella debaixo da
lapela ou na parte superior da columna pregada.

Nunha pantalla de cociña, abre **☰ → Estacións**. Se controlas varias estacións, escolle **Lapelas**
para traballar nunha de cada vez ou **Todo xunto** para ver todo o traballo á vez. En **Lapelas**,
a cifra a carón do nome indica cantos pratos quedan por preparar. Un punto vermello avisa dun
atraso. Se ten un halo, hai traballo esquecido. O halo escintila salvo que reduzas o movemento.
Se hai lapelas fóra da pantalla, en cada extremo verás o aviso máis urxente dese lado. Os pratos
relacionados doutras estacións que controlas ou segues aparecen en **Tamén neste pedido**.
Os problemas de impresión e os cambios nos pedidos das estacións que controlas seguen á vista
en todas as lapelas. En **Todo xunto**, cada ficha indica que estación prepara os pratos.
Os puntos a carón dun prato en **Resumo** indican que estacións se reparten o total.

En **Todo xunto**, toca o nome da estación coa frecha cara a baixo sobre o taboleiro e escolle
**Pecha por hoxe** ou **Abre por hoxe**. A cifra a carón dunha estación aberta conta os pratos por preparar.

Usa o botón de pechar ou abrir da estación seleccionada. En **Lapelas**, o botón indica a
estación, por exemplo **Pecha Cociña por hoxe**. Toca **Columnas** para organizar as súas columnas.
No punto de venda tamén ves cantas fichas levan atraso.

A xanela **Columnas** ofrece **Resumo**, **Na cola + En espera**, **Na cola**, **En espera**,
**En preparación** e **Listo**. Usa as frechas para cambiar a orde e **Mostra** para amosar ou
agochar unha columna. Ao principio ves Na cola + En espera (coa cabeceira **Na cola**),
En preparación e Listo. Nunha pantalla ampla tamén ves **Resumo**. Nunha máis estreita podes
amosalo en **Columnas**. Se tamén activas **Na cola** por separado, busca **Na cola + En espera**
na columna conxunta. Se hai sitio, podes activar **Na cola** e **En espera** por separado e
desactivar **Na cola + En espera**. Mentres haxa algunha ficha, verás todas as columnas activadas,
mesmo as baleiras. Se dúas columnas inclúen as mesmas fichas, veralas nas dúas. Por exemplo,
con **Na cola + En espera** e **En espera** activadas, unha ficha en espera aparece en ambas.
Os cambios vense ao momento. **Feito** pecha a xanela. Este dispositivo lembra para cada taboleiro
a orde, as columnas visibles e as pregadas, mesmo ao reiniciar a pantalla. As fichas das columnas
agochadas seguen contando na fila. Se agochas todas, quedan a fila e **Columnas** para volver amosalas.

Cada ficha leva a nota do pedido para a estación e calquera problema de impresión. No punto de venda
tamén ofrece **Volve imprimir** e, se o pedido está cobrado e agarda pola recollida, **Entrega**.
Nunha pantalla de estación onde ninguén inicia sesión non aparece ningunha das dúas opcións.

Se falla a impresión dunha corrección dun prato, usa **Volve imprimir** no punto de venda para
ver que pratos seguen no pedido. O aviso desaparece cando a nova comanda se imprime nesa estación
na mesma impresora. Se a ficha xa non está, abre **Impresoras** e escolle **Volve imprimir** no
tícket que fallou para reenvialo á impresora orixinal. Se falla un tícket de alerxias, veralo na
alerta da impresora. Abre **Impresoras** e escolle **Volve imprimir** nese tícket para obter as
indicacións actualizadas en papel.

Cando o camareiro marca un prato como servido, desaparece das pantallas das estacións.
Se só serviu unha parte, segue á vista a cantidade pendente.

Nunha pantalla de cociña, abre **☰ → Estacións** para escoller o traballo desta pantalla.
Escolle **Controlar** nas estacións onde preparas pratos, **Seguir** para ver os pratos relacionados
en **Tamén neste pedido** ou **Ocultar** para agochar unha estación aquí. Por exemplo, controla
Cociña e segue Preparación de friames para ver como vai a súa parte do mesmo pedido. Se só segues
estacións, verás os pedidos na pantalla de Pase de **Só lectura**. As opcións gárdanse neste
dispositivo. Sen **Marca pratos como listos** podes seguir estacións pero non controlalas. Para
**Ocultar** a última estación visible, escolle antes **Seguir** ou **Controlar** noutra.

Na pantalla de Estación do punto de venda, **Sae con Grella e Pastelaría** indica que esas estacións
teñen pratos para o pase no mesmo grupo. A opción **Inclúe tamén os pratos doutras estacións do mesmo pedido**
do editor da estación aplícase ás comandas e á pantalla de Estación do punto de venda.
[Facer que unha estación agarde polo pase](kitchen-service.md#station-waits)

## Traballar no pase {#pass-screen}

Abre **Todas as zonas** e escolle **Pase** ou **Pantalla do pase** en **Cociña**. Desprázate cara
a baixo para ver as columnas ou toca **Columnas** para escoller cales ver. Co botón de retroceso
volves a **Todas as zonas**.

Cando hai pratos listos para saír do pase, **Cociña** indica cantos están **listos**.

O pase amosa unha ficha por cada grupo de pratos que envía unha mesa, con todas as súas contas,
e outra por cada pedido do mostrador. Ao principio ves **Por enviar**, **En preparación** e
**Listo**. A ficha avanza cos pratos. Se todos están en espera, queda ao pé de **Por enviar**,
baixo a cabeceira **En espera**, que só aparece cando hai algo en espera. Se o pase amosa a
columna **En espera**, tamén aparece nela. A ficha está en **Por enviar** mentres haxa pratos
que agarden polo envío deste pase, en **En preparación** cando os pratos están nas estacións e
en **Listo** cando todos están listos. **Resumo** queda agochado ata que o actives en **Columnas**.
Daquela aparece primeiro. Omite os pratos atenuados e conta o resto como a pantalla da estación.
Os pratos en espera ou á espera do pase figuran baixo a cifra como **en espera**.

Busca arriba o [nome curto](table-service.md#short-names) da mesa, por exemplo **M4** ou **M4+M5**
para mesas unidas. Debaixo verás o número de pedido. Se hai varias contas, cada número aparece
a carón da súa mesa ou etiqueta. Unha ficha pendente de envío ten o bordo descontinuo. Verás
**En espera polo camareiro** ata que o camareiro pida a preparación e logo **Pedido hai 1 min**
na cabeceira. **Listo 3 min** conta desde que quedou listo o último prato.

Fíxate na cor ámbar ou vermella do bordo e da etiqueta dos minutos mentres agardan os pratos.
Unha ficha de Listo con atraso tamén se pon vermella. Se pasou demasiado tempo desde o envío dun
prato, verás **Esquecido**. No punto de venda, a fila sobre as columnas conta as fichas vermellas
(**2 con atraso**). Cada prato indica o estado e a estación, por exemplo **En preparación · Grella**.
Se outro prato da ficha xa se enviou a preparar ou agarda polo pase, o que segue en espera indica **En espera**.

Se a [estación agarda polo pase](kitchen-service.md#station-waits), o prato non se prepara ata
que o pase o envíe. Cando o camareiro [pide a preparación](kitchen-service.md#request-cooking),
a ficha pasa a **Por enviar** e o prato indica **Á espera do pase · Grella**. Toca **Envía agora**
na ficha para enviar ás estacións os pratos que agardan por este pase. A ficha pasa a **En preparación**.
Se a mesa cambiou desde a última lectura, non se envía nada. Verás **Non se puido completar a acción.
Actualizouse a pantalla.**

Se un prato que agarda por este pase indica **Grella está pechada por hoxe. Este prato non se pode
enviar**, **Envía agora** queda desactivado para toda a ficha. Move o prato a outra estación desde
o punto de venda ou abre Grella por hoxe.
Un extra que vai á súa propia estación pode indicar **Grella está pechada. «Envía agora» envíao
igualmente a esa estación**. Ese extra non bloquea **Envía agora**.

O pase amosa sen atenuar todos os pratos que lle corresponden ata que unha das súas estacións
agarda polo pase ou algunha ficha inclúe un prato do pase que se enviou a agardar por el.
Mentres se dea calquera desas condicións, verás con toda claridade os pratos que agardan por
este pase. Aparecen atenuados os pratos das súas estacións que non agardan e os enviados antes
de que a estación empezase a agardar. Por exemplo, verás **En preparación · Xa está en Barra**.
Un prato dunha estación ou zona de servizo allea ao pase só aparece se comparte ficha cun prato
deste pase e sempre aparece atenuado. Se agarda polo seu propio pase, indica **Barra: á espera do
seu pase**. Os pratos atenuados son só informativos.

En **Perfís de dispositivo**, escolle unha pantalla coas súas estacións e zonas. Todos os
dispositivos que usan o perfil herdan estas opcións. Para agochar os pratos atenuados no pase
ou na pantalla do pase (só lectura), desactiva **Amosa no pase os pratos doutras estacións**.
Usa **Columnas** no pase para escoller e ordenar as columnas.

Ao cambiar ao pase, agarda a que apareza o taboleiro do Pase antes de tocar **Listo**.

En cada ficha **En preparación**, toca **Listo** para marcar como listos os pratos enviados
a todas as estacións, mesmo os que este pase agocha. Aplícase a toda a ficha, incluídos os
pedidos do mostrador e os pratos sen quenda. Os pratos en espera ou á espera do pase quedan
como estaban. Para usar **Envía agora** e **Listo**,
[configura o perfil do dispositivo](kitchen-service.md#station-waits).

Tras tocar **Envía agora**, tes cinco segundos para tocar **Desfai** nesa pantalla. Se alguén
xa comezou un prato ou se se desactivou ou eliminou unha impresora que recibiu a comanda,
a ficha queda como está. Ao desfacer **Envía agora**, a ficha volve a **Por enviar**. Cada
impresora que recibiu a comanda imprime **ORDE DE PREPARACIÓN ANULADA · EN ESPERA** por cada
prato, co aviso de alerxia actual se o hai. Os pratos iguais poden compartir tícket.
Se volves enviar os pratos, pode volver imprimirse un aviso de alerxia que cambiase.

Tras tocar **Listo**, tes cinco segundos para tocar **Desfai** nesa pantalla. Cada prato volve
ao paso anterior, mesmo nas estacións agochadas. Os que xa estaban listos seguen listos. Se
desde entón alguén serviu ou moveu un dos pratos que marcaches como listos, a ficha enteira
queda como está. Un cambio na mesa, como engadir unha quenda, tamén pode impedir que desfagas
a marca de Listo dunha quenda.

No punto de venda, unha ficha que non está en espera tamén ofrece **Volve imprimir** para cada conta.

Unha **Pantalla do pase** dedicada indica **Só lectura** e abre con **Por enviar**, **En preparación**
e **Listo**. Toca unha cabeceira para pregar a columna durante esta visita. Ao volver abrir o
taboleiro, o traballo segue á vista. No perfil do dispositivo, escolle **Pase** ou **Pantalla do pase**.
Nunha pantalla estreita de Mesas, abre **Todas as zonas** e escolle **Pase** ou **Pantalla do pase**
en **Cociña**. No punto de venda, ambas as vistas ofrecen **Columnas** e conservan a disposición gardada.

Toca a cabeceira dunha columna para pregala nunha franxa estreita co nome e a cifra. Tócaa de
novo para abrila. **Columnas**, ao final da fila sobre as columnas, ofrece **Resumo**,
**En espera + Por enviar**, **En espera**, **Por enviar**, **En preparación** e **Listo**.
Coas frechas sobes ou baixas unha columna na lista, que segue a orde do pase. **Mostra** amosa
ou agocha a columna e **Feito** pecha a xanela. **En espera + Por enviar** aparece no taboleiro
como **Por enviar**, coas fichas en espera ao pé. Se hai sitio, activa **En espera** e **Por enviar**
por separado e desactiva **En espera + Por enviar**. Verás as columnas activadas mesmo baleiras.
Se dúas columnas conteñen as mesmas fichas, veralas nas dúas. Por exemplo, se activas **En espera +
Por enviar** e **Por enviar**, unha ficha por enviar aparece en ambas. Este dispositivo lembra
a orde, as columnas visibles e as pregadas de cada taboleiro. Só se non caben na pantalla, o pase
amosa as columnas activadas como seccións dunha única lista, na mesma orde. Toca a cabeceira
dunha sección para pregala.

## Cambiar o tamaño do texto ou obter axuda nunha pantalla de cociña {#kitchen-help}

Para ler o taboleiro desde máis lonxe, abre **☰ → Tamaño do texto** e escolle **Grande** ou
**Moi grande**. Escolle **Normal** para volver ao tamaño inicial. O dispositivo conserva o axuste
ao cambiar de taboleiro.

En **Estación** ou **Pase**, abre **☰ → Ti**, escolle o teu nome e introduce o PIN. Podes consultar
o horario, cambiar o PIN, o idioma ou o número de teléfono e, se no local se ficha, fichar ou
consultar as túas horas. O teu idioma aplícase dentro de **Ti**. O taboleiro conserva o seu.
Toca **Feito** para volver ao taboleiro. A xanela péchase tras 30 segundos sen actividade.
A **Pantalla do pase** non ten menú **Ti**.

Nunha pantalla dedicada á cociña, abre **☰** ao final da fila superior. Usa **Idioma** ou **Tema**
para cambiar o aspecto ou toca **Axuda** para activala. Verás marcas **?** na primeira ficha e
onde se ofrece **Columnas**, en **Cambios nos pedidos** mentres haxa cambios por ler e a carón
de **Estacións ao meu cargo** no panel **Estacións** cando poidas escoller a disposición. No pase
tamén aparecen no primeiro **Listo**. Toca unha marca para ler unha nota breve sobre esa parte.
Algunhas notas enlazan con esta guía. O resto da pantalla funciona como de costume coa axuda activada.

Se a pantalla de cociña amosa un aviso no canto do taboleiro, **Axuda** é a interrogación nun
círculo na esquina.

A axuda desactívase dous minutos despois do último toque na pantalla. Se abriches unha páxina
da guía desde unha nota, péchase tamén. Toca **Axuda** de novo para desactivala antes. Nas
pantallas de **Estación de preparación** e **Pase** do punto de venda verás as marcas no taboleiro.
Alí a axuda desactívase ao bloquearse o punto de venda.

## Os pratos iguais comparten fila {#identical-dishes}

Cando chegan dúas hamburguesas á estación e seguen sendo iguais, verás unha fila **2 × Hamburguesa**
na pantalla da estación e no pase. Usa o botón desa fila na estación para comezar ou rematar
as dúas racións. Os pratos con extras, notas ou estados distintos aparecen en filas separadas.

En **Pratos iguais no tícket dunha estación**, escolle se imprimir unha liña de 2 ou dúas de 1.
Tamén se aplica aos avisos de cancelación de **Pecha a mesa**. Na lista **Tamén neste pedido**
e en correccións como **ESPERA MODIFICADA**, os pratos iguais imprímense xuntos. Os pratos ao
peso sempre se imprimen dun en un.

## Pratos enviados despois dos últimos pedidos {#after-period}

Para fixar ata que hora acepta pedidos cada estación nun período, abre [Períodos](opening-hours.md#periods).
En **Estacións de preparación**, abre **Rutas**, escolle unha cela e selecciona **+ Outra estación a certas horas**.
En **No resto do horario e despois dos últimos pedidos**, escolle a estación para as horas fóra dos períodos da lista.

No punto de venda, se o período dun prato sen enviar rematou antes na mesma xornada, verás un
sinal de aviso e **Rematou Xantar**. Se a estación xa non admite pedidos, verás **Cociña: xa non admite pedidos**
co nome da estación.

Ao enviar un pedido de mesa con pratos marcados, **Cociña pechada** reúneos nunha lista,
incluídas as bebidas da barra. A comprobación do pedido no mostrador usa a mesma lista.

Na mesa, responde á pregunta sobre alerxias se aparece. Se a cociña ou a barra deron o visto e
prace, escolle **Envía igualmente** e logo **Envía**. **Retira estes 3** quita do pedido as tres
racións. O resto queda sen enviar. No mostrador o punto de venda volve comprobar os pratos que
quedan. **Cancela** deixa o pedido como estaba.

Se o servidor detecta o peche antes de que o punto de venda marque o prato, outra xanela indica
a estación, por exemplo **Cociña deixou de admitir pedidos ás 14:45**. Tamén podes ver esta xanela
no mostrador ao cobrar, enviar ou aparcar un pedido.

- **Cancela** pecha a xanela sen cambiar nada.
- **Retírao**, ou **Retíraos** se hai varios pratos, quítaos do pedido.
- **Envía o resto** só aparece ao enviar o Novo pedido dunha mesa que tamén inclúe pratos que
  non precisan confirmación. Envía eses pratos e deixa os da lista en Novo pedido.
- **Cociña acepta — envía todo** continúa con todos os pratos. Ao aparcar indica **Cociña acepta — gardar**.

Se hai que confirmar pratos de varias estacións, cada estación ten a súa cabeceira e lista e
o botón indica **As estacións aceptan — envía todo**. Os pratos que non prepara ningunha estación
figuran baixo o seu período, por exemplo **Rematou Xantar**.

Se gardaches un prato nun pedido aparcado do mostrador antes da hora límite, ao facer o pedido
máis tarde verás a mesma pregunta. **Cociña acepta — enviar** envíao e **Non os envíes** déixao
sen enviar. Se engades un extra a un prato aparcado despois da hora límite, ao facer o pedido
tamén se pide confirmación, mesmo se a estación xa aceptara o prato.

Se engades un extra a un prato enviado cando a estación xa non admite pedidos, ábrese a mesma
xanela. **Cociña acepta — enviar** engade o extra e **Non os engadas** deixa o prato como estaba.

Se o punto de venda indica **A estación dun dos pratos xa non admite pedidos.** sen enumeralos,
revisa o pedido e retira eses pratos antes de volver envialo.

Se o prato tamén se vende no período actual, envíase sen marca como de costume. Se se engadiu
nunha xornada anterior e nunca se aparcou nin se enviou, indica **Agora non está á venda** e non
se pode enviar. Na mesa, **Retira** quítao e **Mantén** déixao no pedido sen enviar. No mostrador,
só podes cobrar unha vez retirado.

Os pratos enviados fóra de hora co visto e prace da estación levan unha marca. Na comanda da
estación aparece enriba do prato `** DESPOIS DOS ÚLTIMOS PEDIDOS — ACEPTADO **`. Na pantalla
da estación, a ficha amosa **Tras os últimos pedidos — aceptado** sobre o prato. Se o prato se
envía sen preguntar, por exemplo ao cobrar unha conta gardada do mostrador ou pasar unha conta
a unha mesa, a marca omite «aceptado». Verás `** DESPOIS DOS ÚLTIMOS PEDIDOS **` e
**Tras os últimos pedidos**. Na comanda, unha liña separa estes pratos do seguinte sen marca.
Unha nova cabeceira de grupo ou estación tamén remata a serie.

Cada departamento decide se fai falta unha persoa responsable ou o seu PIN para enviar estes
pratos. No panel de control, abre a lapela **Detalles** do departamento e busca **PIN de responsable
para enviar despois dos últimos pedidos** en **Orde dos pratos e estacións**. Se está desactivado,
calquera persoa que poida enviar confirma coa estación. Se está activado e quen envía non é
responsable, o punto de venda pide o PIN dunha persoa responsable tras premer o botón de aceptación.

## Pedir a preparación desde o punto de venda {#request-cooking}

Nun local novo en España, de entrada envíanse a preparar ao momento Bebidas, Para compartir,
Entrantes e Café. Principais e Sobremesas quedan en espera. Escolle a quenda de cada produto
e organiza os pratos novos da mesa antes de envialos. No mostrador envíanse todos xuntos a preparar.

Pide os pratos en espera na pantalla do pedido da mesa. Nas colas das estacións e no pase verás
as quendas e os grupos en espera sen botón de envío. Na cola da estación, os pratos en espera
non teñen botón para avanzar. No pase, unha ficha con todos os pratos en espera aparece baixo
**En espera** ao pé de **Por enviar** ou en **En espera** se o pase amosa esa columna. No pedido
da mesa, un prato indica **No pase** mentres el ou algún dos seus extras agarda polo envío do pase.
Unha vez solicitado, o prato pode avanzar na estación ata quedar Listo. Se a
[estación agarda polo pase](kitchen-service.md#station-waits), pasa á columna **Por enviar**
do pase. Consulta [Traballar no pase](kitchen-service.md#pass-screen).
Mentres o servidor non teña espazo no disco, non poderás avanzar o prato. A estación indica
**Non se gardou porque o servidor non ten espazo no disco. Avisa unha persoa responsable.**
e o prato queda onde estaba.

Confirma as indicacións de alerxia na xanela de alerxias da mesa antes de pedir a preparación.
Na estación ou no pase, le as indicacións que xa leva cada prato. As pantallas de estación non
abren o editor de alerxias da mesa. Na estación, confirma as correccións.

Cando chega a hora dunha quenda en espera, **Mesas** amosa o nome, por exemplo **Envía agora:
Principais**. Abre o pedido da mesa e toca **Envía agora** para enviar o grupo á cociña ou
**Adía 5 min** para volver a el máis tarde. Axusta a demora do aviso en **Orde dos pratos** no panel de
control. Escolle **En espera · avisa en canto se sirva a quenda anterior** para recibir un
recordatorio inmediato ou **En espera · sen aviso** para desactivalo.

## Facer que unha estación agarde polo pase {#station-waits}

Para que o pase decida cando se preparan os pratos dunha estación, edítaa en **Estacións de
preparación** e activa **En espera no pase**. Na lista de estacións verás **Si** en **En espera
no pase** para esa estación. Cando o camareiro pida a preparación, os pratos irán á columna
**Por enviar** do pase e agardarán na pantalla da estación ata que o pase os envíe. Activar ou
desactivar esta opción só afecta aos pratos que se pidan despois. Os xa pedidos quedan onde están.
Ao exportar a configuración inclúese este axuste.

Se un prato á espera do pase se move a unha estación que non agarda, á man ou porque a súa
estación pecha por hoxe, empeza a prepararse alí ao momento e a comanda indica **Vén de Grella**.
Se pasa a outra estación que agarda, segue agardando.

Un prato que non agarda polo pase empeza ao momento. Se no grupo tamén hai pratos para o pase
que agardan por el ou que xa enviou e aínda están sen servir, a comanda e a ficha da pantalla
de Estación do punto de venda indican **Sae con** e os nomes das estacións deses pratos, por
exemplo **Sae con Grella e Pastelaría**. Sácao con eses pratos, non só. Unha comanda anticipada
de EN ESPERA nunca leva esta indicación. A comanda reflicte a situación ao imprimila. Se volves
imprimila, compróbase de novo.

Só pode dar paso aos pratos unha vista do pase cuxo dispositivo permita premer **Envía agora**.
Para os pratos dunha estación nunha zona de servizo fan falta estas dúas cousas:

- En **Perfís de dispositivo**, escolle **Pase** e inclúe a estación e a zona nas listas.
  Activa **Marca os pedidos como listos e envía as quendas de pratos que agardan polo pase**. Nun punto de
  venda activa tamén **Marca pratos como listos**. Se o perfil do punto de venda indica un
  departamento, inclúe a zona tamén en **Onde atende**.
- En **Dispositivos**, activa o dispositivo e escolle ese perfil. O dispositivo herda a pantalla,
  as estacións e as zonas do perfil. Un prato dun pedido sen zona de servizo precisa unha vista
  do pase que abranga todas as zonas.

Podes gardar unha estación que agarda aínda que non a cubra ningún pase. Mentres sexa así,
**Estacións de preparación** avísate sobre as lapelas, zona por zona. Por exemplo, **Ningún pase
cobre Grella en Terraza, polo que ninguén pode mandar preparar os seus pratos. Os pases configúranse
en Dispositivos.** Se hai varias zonas e ningún pase cobre a estación en ningunha delas, verás
unha soa liña, **Ningún pase cobre Grella en ningunha zona. Os pases configúranse en Dispositivos.**
O aviso tamén indica se unha estación ten pratos á espera do pase que ninguén pode enviar, mesmo
se a estación xa non agarda. Compróbase cada minuto e cando cambian as estacións, as zonas, os
dispositivos ou os perfís.

## Eliminar unha estación de preparación {#delete-prep-station}

Escolle **Elimina…** no menú da fila da estación. Abre cada cambio de estación para ver a que
produtos e zonas afecta. A lista só mostra as estacións habituais. Antes de confirmar, comproba
que axustes se borrarán. Segue as ligazóns de **Antes de eliminala** para cambiar
a ruta ou o perfil do dispositivo. Remata os pratos que sigan na cola ou en preparación e volve tentalo.

## Escoller o idioma dos impresos da estación {#paper-language}

Para cambiar as cabeceiras das comandas e dos tíckets co número de recollida, abre **Axustes
do local → Idiomas** e escolle **Edita**. Cambia o **Idioma principal** e le **Ao gardar** para
ver en que idioma se imprimirán antes de gardar. Os impresos das estacións están dispoñibles
en inglés, castelán, catalán, valenciano, galego e éuscaro. Con calquera outro idioma principal
imprímense en inglés. Usa **Produtos e cartas → Traducións** para editar os nomes dos pratos.

A seguinte comanda, corrección ou reimpresión usa o idioma gardado. Ao volver imprimir,
consérvanse os nomes dos pratos, as notas e os datos de alerxias orixinais, coas etiquetas de
aviso no idioma da comanda. Para repetir un traballo que fallou co texto orixinal, reenvíao.

## Escoller o destino dos pratos sen ruta {#default-station}

En **Estacións de preparación**, abre **Rutas** e selecciona a cela superior esquerda, **Todas as
categorías, Todas as zonas**. Escolle onde deben ir os pratos sen ruta e selecciona **Garda**.
Se se abre unha revisión, comproba que pratos cambian de estación e escolle **Confirma**.
Para eliminar a estación predeterminada, escolle antes outra aquí.

Os nomes en letra grosa indican as estacións escollidas nesa cela. As celas máis claras seguen outro
axuste. Abre unha cela para ver de onde vén a elección ou para escoller outra estación alí.
Para abrir unha cela noutra lapela, mantén premida Ctrl (Cmd nun Mac) e preme nela.

En **Estacións**, selecciona unha fila para editar os axustes. Segue un nome en **Amósase en**
para editar ese dispositivo. Nunha estación distinta da predeterminada, abre **Cando está pechada**.
En **Cando peche por hoxe, envía os pratos a**, escolle a estación que se ofrecerá primeiro
ou deixa **Pregunta cada vez**.
