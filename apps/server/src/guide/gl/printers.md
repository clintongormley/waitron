# Impresoras

Se unha impresora deixa de funcionar, abre **Impresoras** e escolle **Amosa só estas**
para ver as que precisan atención. Nun móbil, cada fila indica o estado e os tipos de
documentos que imprime. Na táboa ampla, **Imprime** indica os perfís de punto de venda
e as estacións de preparación que usan a impresora. Se é unha
[impresora do local](printers.md#venue-printers), tamén indica **Tíckets do panel**
ou **Facturas do panel**.
**Tíckets de departamento** indica os departamentos dos que imprime os tíckets. **Conexión a través de** indica o nome do axente de impresión
cando o hai.

## Engade unha impresora {#add-printer}

En **Impresoras**, escolle **Engade unha impresora** xunto ao título da páxina.
Waitron busca impresoras de rede, USB e Bluetooth. Escolle **Engade** xunto a unha
impresora e ponlle un nome. En **Que vai imprimir?**, escolle os perfís de dispositivo
que a usan para tíckets e xustificantes de pagamento ou as estacións de preparación
que a usan para tíckets de cociña. Para unha impresora de oficina, escolle os perfís
que a usan para facturas completas. Tamén podes deixar todas as opcións sen marcar.
Escolle **Engade a impresora**. Se engadiches unha impresora de tíckets nova,
ábrese a calibración.

Se engades unha impresora A4 a través do servidor principal e queres pasala a outro axente,
pecha **Engade unha impresora** e volve abrilo. Escolle **Usa este axente** xunto ao axente
que se pode conectar a ela.

Primeiro pon a impresora Bluetooth en modo de emparellamento. Escolle **Emparella e engade**
ao seu carón, introduce o PIN e volve escoller **Emparella e engade**. Cando se abra a xanela
de configuración, escolle que imprime e engade a impresora.

Se non aparece unha impresora de rede, preme no título **Engade unha polo seu enderezo de rede**,
escribe o enderezo IP e escolle **Conecta**. Cando Waitron a atope, escolle **Engade**
se aparece esa opción ou **Pecha** para saír da busca.

Para eliminar unha impresora de tíckets ou de estación, escolle **Elimina** no menú da fila
ou nos detalles. A confirmación amosa de onde se retirará a impresora e que traballos
pendentes se deterán. Para volver usala, escolle **Engade unha impresora** e logo
**Engade** ao seu carón. Se Waitron a recoñece, conserva o nome e a calibración.
Non tes que volver poñerlle nome nin calibrala. Escolle que imprime antes de engadila de novo.

**Elimina** tamén pide a cada servidor que indique que ten emparellada a impresora Bluetooth
que a desemparelle. Para recuperala, pona en modo de emparellamento e escolle **Emparella e engade**.
Se Waitron avisa de que algún servidor pode seguir emparellado, comproba que estea aceso
e agarda a que remate calquera solicitude Bluetooth. Logo engade a impresora e volve escoller **Elimina**.

Para imprimir tíckets de estación, escolle a impresora en cada estación en **Estacións de preparación**.
Unha impresora escollida en todas as estacións imprime o envío enteiro para o pase.
Para engadila a todas á vez, escolle **Asigna a todas as estacións** no menú da fila.
En **Engade unha estación** xa aparecen marcadas as impresoras que usan todas as estacións.
Deixa marcada a do pase e desmarca as que a nova estación non deba usar.

## Calibra unha impresora de tíckets {#calibrate}

A calibración ten tres pasos. Ábrese ao engadir unha impresora de tíckets nova.
Para repetila, escolle **Calibra a impresora** nos detalles da impresora.

- Introduce **Largura do papel** e **Resolución de impresión** se as coñeces.
  Para medilas, abre **Tes dúbidas? Mide o papel cunha impresión de proba** e escolle
  **Imprime a proba de largura**. Escolle o último número que vexas enteiro na regra
  e mide o cadrado negro do código QR sen o bordo branco. Waitron cobre a largura
  do papel e a resolución de impresión.
- Escolle **Imprime un tícket de proba**. Comproba que o texto caiba e se lea ben.
  Se non, escolle **Non, volve atrás e mide o papel** para repetir a medición.
- Responde a **É portátil?**. Se o é, escolle que documentos imprime cando alguén a recolle.
  Se é fixa, indica se ten conectado un caixón. Se o ten, escolle **Proba a abrir o caixón**
  e indica que pasou. Se quedou pechado, comproba a toma do cable e a pechadura.
  Podes escoller **Garda** igualmente.

Se falla unha proba de calibración, verás o motivo por riba dos botóns ao pé da xanela.

## Detalles da impresora {#printer-details}

Para abrir os detalles, escolle a fila da impresora en **Impresoras** ou o seu nome na táboa
ampla de **Cola de impresión**. Para abrilos noutra lapela, mantén premida Ctrl (Cmd nun Mac)
e preme nunha desas ligazóns. Para abrir o editor noutra lapela, mantén premida a mesma tecla
e preme en **Edita…** no menú da fila ou en **Edita** na xanela de detalles.
Nunha impresora de tíckets tamén podes facelo con **Calibra a impresora** na xanela de detalles.

O estado da parte superior indica cando se enviou o último traballo e calquera fallo comunicado.
Se hai traballos pendentes, escolle o número de traballos para abrir a **Cola de impresión**
desta impresora. En **Imprime**, busca o tipo de documento que precisas. Abre a ligazón
dun perfil, departamento ou estación para comprobar a asignación. En **Conexión**, consulta
**Conectada por** para ver o enderezo ou identificador gardado da impresora de tíckets.

Se non podes conectar cunha impresora de rede, comproba que estea acesa e teña conectado
o cable de rede. Para unha impresora USB ou Bluetooth, comproba a conexión co seu axente.
Se a liña baixo o estado di **O axente de impresión non responde**, abre **Axentes de impresión**
para ver onde funciona. Comproba que ese dispositivo estea aceso e conectado á rede.

Nunha impresora de tíckets, escolle **Edita** para cambiar o nome, a largura do papel,
a resolución de impresión, o caixón ou o uso portátil. Nunha impresora de rede tamén podes
cambiar o enderezo e escribir o número de porto. Activa **É portátil?** para escoller
que imprime cando alguén a recolle.

Cando marcas unha impresora como portátil, asígnase ao único dispositivo activo que a herda para tíckets ou xustificantes de pagamento. Se a herdan varios dispositivos, escóllea no que queiras usar.

Escolle **Calibra a impresora** para medir o papel
ou probar o caixón. No menú da fila dunha impresora de tíckets, **Imprime unha páxina de proba**
imprime un tícket de mostra coa cabeceira do local pero cun nome de empresa e un número fiscal
inventados. Está no idioma dos tíckets do local e indica que é unha proba e non unha factura.
Nunha impresora A4, usa **Edita** para cambiarlle o nome ou **Imprime unha páxina de proba**
para comprobala. Se falla a solicitude, verás o motivo por riba dos botóns nos detalles da impresora.

Para eliminala, escolle **Elimina** no menú da fila. Comproba de onde se retirará a impresora
e se se deterá algún traballo de impresión pendente. Para volver usala, escolle
**Engade unha impresora**, logo **Engade** ao seu carón e outra vez **Engade**.
Conserva o nome e os axustes gardados. Volve asignarlle os dispositivos e os perfís de dispositivo.

En **Dispositivos**, preme na fila do dispositivo para editalo. Escolle **Herdar** para usar
o equipamento do perfil ou escolle un elemento polo nome para asignalo a este dispositivo.
Nun móbil, a fila do dispositivo indica que impresoras usa. Na táboa ampla, unha cela
de equipamento baleira para unha función admitida indica que o dispositivo segue o perfil.

Waitron avisa cando queda pouca batería nun dispositivo. Se a porcentaxe en **Dispositivos**
aparece en gris ou falta, comproba a carga no propio dispositivo.

Na táboa ampla de **Dispositivos**, consulta **Impresora de facturas** para ver a elección
do dispositivo. **· A4** ou **· Carta** tras o nome indica o tamaño da páxina dunha impresora de oficina.

Se unha impresora Bluetooth segue en Waitron pero perdeu o emparellamento, pona en modo
de emparellamento. Abre **Engade unha impresora** e escolle **Emparella** ao seu carón.

Se **Elimina** avisa de que o caixón ten saldo ou un reconto pendente, segue as instrucións
de **Pecha primeiro o caixón**. No punto de venda indicado, escolle **Pecha o caixón**
e deixa o efectivo a cero. Se non aparece ningún punto de venda, asigna primeiro o caixón
en **Dispositivos**. Se a impresora ten desactivado o axuste do caixón, abre **Edita**.
Se **É portátil?** está activado, desactívao. Activa **Ten conectado un caixón?**.
**Elimina de todos os xeitos** conserva o saldo e o reconto pendente se máis adiante engades
unha impresora no mesmo enderezo e Waitron recupera o seu rexistro.

Se **Impresora portátil** está activado, escolle **Etiqueta QR…** no menú da fila e pega
a etiqueta na impresora. O persoal escanéaa para recoller a impresora. En Chrome nun móbil
Android, **Adhesivo NFC…** permite gravar un adhesivo ao que poden achegar o móbil en vez de escanear a etiqueta.

Se non se carga a lista de impresoras, escolle **Téntao de novo**. Aínda podes imprimir
a etiqueta desde este ordenador.

## Despois de importar unha configuración {#after-import}

As impresoras USB, Bluetooth e de rede conservan a súa configuración. Algunhas precisan algo máis:

- **Impresoras USB:** se é outro servidor, conéctaas a el.
- **Impresoras Bluetooth:** se é outro servidor, pon en modo de emparellamento cada impresora que estaba emparellada co anterior, porque o emparellamento queda alí. Abre **Engade unha impresora**, escolle **Emparella** ao seu carón, introduce o PIN e volve escoller **Emparella**.
- **Axentes de impresión doutros dispositivos:** se os tes, [volve emparellalos](printers.md#print-agents).
- **Impresoras de oficina (A4):** volve engadilas con **Engade unha impresora**.
- **Impresoras do local e dos departamentos:** se nalgunha escolleras a impresora de demostración, [escolle outra](printers.md#venue-printers).

## Impresoras do local {#venue-printers}

Na parte superior da lapela **Impresoras**, **Impresoras do local** determina onde imprime
o panel a rectificación do pagamento dunha reserva, ou do pagamento dun comensal con tícket ou
factura de seu. Os tíckets van á **Impresora de tíckets** e as facturas completas á **Impresora de
facturas**. **Rexistra un pagamento…** propón as mesmas impresoras, e o persoal pode escoller outra
alí ([Rexistra o pagamento dunha reserva](modules.md#booking-payment-record)). A de facturas pode
ser de tíckets ou A4. Escolle unha impresora en cada campo ou **Ningunha** para non imprimir nada aí
e preme **Garda**. Precisas **Xestiona dispositivos e impresoras**. Se eliminas unha impresora do
local, bórrase esa elección.

Un departamento pode ter a súa propia impresora de tíckets. En **Departamentos**, abre o departamento,
escolle a lapela **Tíckets** e enche **Impresora de tíckets**. Se non ten unha propia, usa a do local.
Waitron imprime aí os tíckets do departamento cando emite unha conta ao rematar o día de actividade, ou
cando escolles **Pecha sen cobrar** ou **Dar por pagado** nun dispositivo que non pode imprimir tíckets. **Adía o pagamento** non usa
esta impresora.

Nos pedidos en liña para recoller, a impresora de tíckets do departamento do mostrador imprime
un resgardo para a bolsa cando o pedido pasa á cociña.
Se hai varios puntos de recollida, comproba tamén o departamento no resgardo.
Se nin o departamento nin o local teñen asignada unha impresora de tíckets,
Waitron usa a das caixas do mostrador se entre todas teñen unha soa.
Antes de entregalo, comproba o número do pedido,
o nome, a hora de recollida e os pratos.

## Cola de impresión {#print-queue}

Abre **Cola de impresión** para ver por que agarda un traballo. Filtra por impresora para ver
xuntos os seus traballos. Para engadir ou retirar un ordenador que imprime, consulta
[Axentes de impresión](printers.md#print-agents). Se ningún axente detecta unha impresora USB
ou Bluetooth, comproba a conexión da impresora e o seu axente. Pode aparecer unha mensaxe
de conexión xunto ao último erro de impresión comunicado. Se falla un envío, o traballo
amosa o motivo e os intentos fallidos. A vista previa amosa o mesmo motivo.
Antes de volver imprimir, comproba o estado. **Feito** indica que o traballo se enviou sen que se detectase ningún erro, aínda que fallase un intento anterior.
Un tícket de cociña pode seguir en cola tras varios intentos fallidos. Waitron segue intentándoo se non se pode conectar á impresora.

Se a impresión por Bluetooth tarda varios segundos en comezar, apaga a impresora e volve acendela.

Busca o traballo polo nome en **Documento impreso**. Se un pedido cambiou de mesa, busca
o tícket de cociña na mesa actual. Escolle **Amosa o documento impreso** para comprobar
o documento, a impresora, a hora e o estado. A vista previa amosa a mesa impresa no tícket de cociña.

Abre **Amosa o documento impreso** noutra lapela para ver a vista previa sobre a cola.
Atrás pecha unha vista previa aberta desde a cola. Se un traballo rematado xa non aparece
na páxina da ligazón, consulta as páxinas anteriores.

Usa as frechas da parte inferior ou as teclas esquerda e dereita para percorrer os documentos
desa páxina da cola. Nunha pantalla pequena, desprázate cara aos lados se o documento é ancho.
Escolle **Volve imprimir** na vista previa ou na cola cando apareza a opción.
Se a solicitude falla coa vista previa aberta, verás o motivo por riba dos botóns.
Se non se pode cargar o documento, escolle **Téntao de novo**.

Se un traballo quedou bloqueado ou fallou, escolle **Imprime noutra impresora** na súa fila
para ver que impresoras o admiten. Se hai varios bloqueados nunha impresora, **Imprime os N en…**
por riba da cola ofrece impresoras que admiten todo o grupo. A mensaxe indica cantos traballos
precisan a súa propia impresora. Tras o envío, a cola indica cantos se moveron e cantos se omitiron.

Se a cola indica que se imprimiu unha factura A4, **Volve imprimir** envía unha copia marcada
a calquera impresora de tíckets ou A4. Se fallou a impresión ou a cola indica
**Pode que se imprimise**, comproba a impresora e usa **Pedidos** para volver enviar a factura.

Mentres o axente de impresión envía unha factura completa a unha impresora de tíckets, non podes
volver imprimila, repetir o envío nin enviala por correo electrónico. Se se acaba o papel, pon un
rolo novo e deixa que remate o traballo.

Se un traballo A4 figura **En espera** por falta de papel, engade papel e deixa que remate.
Na táboa ampla da lapela **Impresoras**, consulta **Último envío** para saber cando se enviou
o último traballo a cada impresora. Abre **Personaliza as columnas** para engadir
**Traballos pendentes**. Nun móbil, abre os detalles da impresora para ver cantos traballos agardan.

Non se poden repetir as ordes de apertura do caixón. Se o punto de venda indica
**O caixón non abriu**, comproba a alimentación e a conexión da impresora.
Logo usa **Abre o caixón** se aínda precisas abrilo. Se non recibiches ningún resultado,
comproba se abriu antes de volver abrilo.

Se o panel rexistrou a devolución neste caixón, o reconto xa a inclúe aínda que o caixón non abrise. Non rexistres a mesma retirada dúas veces.

Se fixeches outro movemento de efectivo á man, [rexístrao no punto de venda](table-service.md#drawer-cash-entry).

Escolle **Volve imprimir** para enviar un tícket a outra impresora de tíckets.
Se xa se imprimiu o orixinal, obterás unha copia marcada. Para obter unha copia A4
dunha factura enviada a unha impresora de tíckets, usa **Pedidos**.

Podes escoller papel máis estreito para xustificantes de pagamento e de devolución,
informes de vendas por categoría, tíckets e avisos de cociña e tíckets de recollida.
A cola conserva os datos orixinais e axústaos ao novo rolo.
Se a cola indica que se imprimiu un tícket
de cociña, a copia leva a marca de reimpresión e a hora á que o reimprimiches.
Os traballos antigos poden
ofrecer menos impresoras. Os demais documentos só se reimprimen na súa propia impresora.

Podes volver imprimir un xustificante de devolución durante sete días.

Ao mover un documento, a cola cancela a súa impresión na primeira impresora. Escolle **Traballos máis antigos**
para buscar un traballo anterior aos últimos 100.

Se a cola indica que caducaron os datos gardados dun documento, abre **Pedidos** para
imprimir un tícket ou unha factura desde a venda. Os xustificantes, informes, documentos
de cociña e tíckets de recollida só se poden volver imprimir desde a cola mentres o traballo
conserve os datos.

## Axentes de impresión {#print-agents}

En **Impresoras**, abre **Axentes de impresión** para ver onde funciona cada axente
e a que impresoras se conecta. **Execútase en** indica se funciona neste servidor,
no de reserva ou noutro dispositivo. Comproba **Bluetooth** antes de emparellar
unha impresora con ese axente.

Para cambiar o nome dun axente, escolle a súa fila ou **Edita** no menú.
Para abrir o editor noutra lapela, mantén premida Ctrl (Cmd nun Mac) e preme na fila ou en **Edita**.

Tanto o servidor principal como o de reserva teñen un axente integrado.
Se conectas unha impresora USB ou Bluetooth a outro dispositivo, escolle **Engade un axente**
e segue os pasos de configuración. No panel, busca a solicitude polo nome e a hora en
**Axentes de impresión que solicitan o emparellamento**. Escolle **Emparella** na tarxeta
e toca o número que amosa a páxina de configuración do axente. Se non se cargan os números,
escolle **Téntao de novo**. Se pechaches a xanela antes de emparellar, volve abrila
e agarda por un número novo. Tras o emparellamento, volve buscar e engadir as impresoras A4 do axente.

Para eliminar un axente, escolle **Elimina** no seu menú. As impresoras ás que só se accede
a través dese axente seguen na lista e non poden imprimir ata que volvas engadilo.

Para usar un axente gardado no que aínda confías, escolle **Engade un axente** e logo
**Engade** xunto ao seu nome. Cando volva, poden imprimirse os traballos que aínda teña na cola.

Se rexeitas unha solicitude, o axente pode volver aparecer baixo as demais solicitudes como
**Rexeitado anteriormente**. Para emparellalo, escolle **Emparella** e toca o número que amosa.

## Lectores de tarxetas {#card-readers}

Os lectores de tarxetas teñen a súa propia páxina nesta guía, [Lectores de tarxetas](card-readers.md).
