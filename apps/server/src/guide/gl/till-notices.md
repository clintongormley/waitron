# Avisos do punto de venda

Cando o servidor necesita atención, o dispositivo do punto de venda amosa un aviso por riba da
pantalla de servizo. A pantalla do PIN tamén avisa se queda pouco espazo no disco, se os
cobramentos agardan pola hora do servidor ou se o restaurante xa vende noutro servidor. Tras iniciar sesión, podes ler os avisos nas páxinas
de fichaxe e asistencia. Volve ao punto de venda para usar **Abre o caixón** ou **Comproba a hora**.

Se Waitron non pode verificar este dispositivo para unha acción, recarga a páxina ou volve abrir
Waitron neste dispositivo e téntao de novo.

No plano da sala e na lista do **Mostrador**, toca **×** para quitar unha mensaxe vermella.

## Se o punto de venda non conecta co servidor {#cannot-open}

Se **Non se puido conectar ao servidor**, **Ningún servidor acepta vendas** ou **O servidor está
a iniciarse** tapa o inicio de sesión, deixa a páxina aberta. O punto de venda volve comprobalo ao
rematar a conta atrás. Para comprobalo agora, toca a frecha circular. En canto un servidor acepte
vendas, volverás ver o inicio de sesión.

Se ves **Non se puido conectar ao servidor**, comproba que o dispositivo estea na rede wifi do local
e que o servidor estea acendido. Se é así, pode que teñas que
[volver instalar o certificado](table-service.md#certificate-trust).

Deixa aberto o punto de venda mentres o volve comprobar ou preme **Téntao de novo**. En
**Comproba as túas horas**, se fallou a lectura, preme **Téntao de novo**.

## Como ler a liña de avisos {#notice-line}

Na liña aparece o aviso máis grave. Primeiro ves a mensaxe principal e, tras « · », unha indicación.
Se a liña é vermella, hai algo que non se pode gardar. Se é ámbar, algo require atención pero
podes seguir gardando o traballo. Se é azul, só te informa.

Se hai máis avisos, ao final da liña aparece unha cifra como **+1**. Tócaa para ver os demais
avisos, do máis grave ao máis leve. A lista ábrese debaixo da liña e despraza o contido cara a
baixo para que sigas vendo o pedido. Mentres está aberta, no lugar da cifra aparece **Agocha**.
Toca aí para pechala.

Os avisos non teñen botón para pechalos. Se o servidor deixa de responder, na pantalla dunha estación
de preparación mira a liña de conexión. A lista de avisos para o persoal aparece nos dispositivos
do punto de venda.

## Que significa cada aviso {#notices}

**O caixón non abriu** indica que a solicitude caducou antes de poder enviala. Comproba a alimentación
e a conexión da impresora e, se aínda precisas abrilo, usa **Abre o caixón**. Se cho pide, escolle
quen poida autorizar a apertura e introduce o seu PIN.

**Disco cheo. Waitron non pode funcionar.** tapa a pantalla do punto de venda, mesmo a do PIN.
Segue a indicación **Avisa unha persoa responsable** para que libere espazo en
[Estado do servidor](box-status.md#free-space). Se hai un cobramento en curso, comproba primeiro
o resultado. Segue as indicacións do aviso sobre o cobramento e mantén a sesión aberta mentres se
libera espazo. Nas páxinas de fichaxe e asistencia verás **Non se pode gardar nada porque non queda
espazo no servidor**.

**Non se poden rexistrar vendas porque a hora do servidor é incorrecta** aparece en vermello.
O reloxo vai demasiado atrasado para rexistrar unha venda para a Axencia Tributaria. Ata que se
corrixa, o servidor tamén rexeita cobramentos e devolucións. Co permiso **Xestiona servidores**
podes poñelo en hora desde o móbil ou o ordenador en [Estado do servidor](box-status.md#clock-own-device).
Xusto despois do arranque pode aparecer **Comproba a hora**, como se explica máis abaixo.

**Os cobramentos están en pausa. O servidor agarda a que os dispositivos se conecten e confirmen
que teñen a mesma hora (0 de 2 polo de agora) · Comproba a hora** aparece en vermello. Se ao
arrancar o servidor non obtén a hora por internet, os cobramentos quedan en pausa. Retómanse
automaticamente cando dous dispositivos do punto de venda acendidos e conectados coinciden coa
hora do servidor, mesmo na pantalla de inicio de sesión. Se non, usa **Comproba a hora**. Conserva
a hora do servidor se é correcta ou usa a deste dispositivo se é a que está ben. Nas páxinas de
inicio de sesión, fichaxe e asistencia verás a mesma mensaxe sen **Comproba a hora**. Avanza ata
o punto de venda para usar esa opción.

**Os cobramentos están en pausa. A hora do servidor cambiou de golpe e non se pode comprobar por
internet. O servidor agarda a que os dispositivos confirmen a hora (0 de 2 polo de agora) ·
Comproba a hora** aparece en vermello. O reloxo do servidor saltou máis dun minuto mentres non
estaba sincronizado por internet. Os cobramentos quedan en pausa e retómanse do mesmo xeito.

**A Axencia Tributaria rexeitou unha venda porque a data do servidor estaba adiantada. Os
cobramentos están en pausa ata que se comprobe a hora. · Comproba a hora** aparece en vermello.
Aquí non abonda con que coincidan as horas dos dispositivos e do servidor. Usa **Comproba a hora**.

**Os cobramentos están en pausa ata que o servidor inicie unha nova numeración de facturas, cando
se confirme a súa hora · Comproba a hora** aparece en vermello. Tampouco abonda con que coincidan
as horas. Usa **Comproba a hora** e cobra cando desapareza a liña. Se segue aí, unha persoa
responsable ou administradora pode reiniciar o servidor en [Estado do servidor](box-status.md#restart).

Mentres os cobramentos agardan pola hora do servidor, ao premer un botón para cobrar ábrese
**Os cobramentos están en pausa**. O pedido segue aberto. Usa **Comproba a hora** se aparece ou
preme **Pecha** e cobra cando desapareza a liña vermella.

**Comproba a hora** ao final dunha liña vermella do reloxo indica que hai dúbidas sobre a hora e
que o servidor non puido confirmala por si só. Toca **Comproba a hora** para abrir a xanela. Se
ves outro aviso primeiro, abre a lista e toca aí a opción. Pode usala calquera persoa que iniciase
sesión no punto de venda e pasase as páxinas de fichaxe e asistencia.

A xanela amosa a hora do servidor e a deste punto de venda. Non tes que escribir a hora. Envíase
a do propio punto de venda.

- Se difiren en máis dun minuto, pregunta cal é a correcta. Preme **Este dispositivo** se a hora
  do punto de venda está ben. O servidor adoptará esa hora. Preme **O servidor** se a súa hora é
  a correcta. Se a liña vermella do reloxo indica que os cobramentos están en pausa e non aparece
  **Non se poden rexistrar vendas**, o servidor conserva a hora. Nos demais casos, a xanela
  pídeche que corrixas a hora do punto de venda, igual que se premes **Ningunha das dúas horas é correcta**.
  Preme **Ningunha das dúas horas é correcta** se ningunha está ben.
- Se coinciden, pregunta se a hora é correcta. Preme **Si** se está ben ou **Non** se está mal.

Se che pide que corrixas a hora do punto de venda, faino nos axustes do propio dispositivo e volve
abrir **Comproba a hora**. Cada vez que se abre a xanela, le de novo a hora do punto de venda.

Cando se axusta o reloxo do servidor desde un punto de venda, avísase a quen ten **Xestiona as copias de seguridade, as actualizacións e os certificados**.
Se o servidor rexeita o cambio, verás o motivo por riba dos botóns e, cando poida servir de algo,
a opción **Volve comprobar a hora**. Se remata o [arranque](box-status.md#clock-at-start) coa xanela
aberta e xa se confirmou a hora por internet, o persoal xa non pode axustar o reloxo desde o
punto de venda. Na xanela aparece **Inicia sesión como administrador**. Escolle alguén co permiso
**Xestiona servidores** e pídelle que introduza o PIN para axustar o reloxo desde ese punto de venda.

**A hora deste dispositivo é incorrecta** aparece en ámbar. O servidor sincroniza a hora por
internet e a deste punto de venda difire dela en máis dun minuto.

**Queda pouco espazo no servidor** aparece en ámbar. Aínda se garda o traballo. Libera espazo
en [Estado do servidor](box-status.md#free-space) antes de que se esgote.

**Este restaurante xa vende noutro servidor** aparece en ámbar. O restaurante comezou a vender nun
servidor novo, e este punto de venda segue vinculado ao servidor de preparación co que practicaches.
Segue cobrando, pero só son vendas de práctica. Para cobrar vendas reais,
[apaga o servidor de preparación](going-live.md#switch-off) e
[vincula este punto de venda co novo](devices.md#add-a-device).

**12 vendas pendentes de enviar á Axencia Tributaria · Téntase de novo automaticamente** aparece
en azul. Fallou o envío e o servidor segue a tentalo. As vendas están rexistradas no servidor e
podes seguir vendendo. Para consultar os rexistros apartados, abre [Envío á AEAT](fiscal-filing.md)
no panel de control e revisa **Apartados**.

**Bar non ten impresora nin pantalla de estación en uso** aparece en ámbar se algún prato enviado a Bar nas últimas 24 horas non ten tícket impreso. O aviso desaparece cando Bar ten unha impresora activa ou unha pantalla de estación. Nun punto de venda, a pantalla de estación só conta se o punto de venda se conectou ao servidor nas últimas 24 horas. Se engades unha impresora, debes volver imprimir manualmente os tíckets dos pratos xa enviados.

**A impresora «Cociña» non imprime · desde as 21:16** aparece en ámbar. Un tícket enviado ás 21:16
leva polo menos dous minutos sen imprimirse ou o servidor deixou de tentar envialo. Se é unha
impresora dunha estación, o aviso aparece en todos os dispositivos do punto de venda. Para as demais,
só aparece nos que imprimen nela tíckets de venda, xustificantes de pagamento ou facturas completas.
Comproba o papel, a alimentación e o cable. O aviso desaparece cando a impresora imprime algo que
se lle enviou despois dese tícket. Se o servidor deixou de tentar envialo, eses dispositivos amosan
**A impresora «Cociña» non puido imprimir un tícket** en ámbar ata que se imprima de novo desde
a mesa, se é dunha estación, ou desde a venda, se é un tícket de venda, ou se imprima tras reenvialo
desde **Impresoras**. Se non se imprimiu o tícket de venda orixinal, durante un día tras a venda
o servidor volve tentalo cada dez minutos aproximadamente. Para imprimilo agora, abre a venda en
**Contas** e preme **Imprime de novo** ou, se alí non aparece ningunha impresora de tíckets,
**Volve tentar imprimir o orixinal**.

Se Waitron non se pode conectar a unha impresora de cociña, segue intentándoo. Se a conta segue
aberta ao peche do día, o tícket pendente queda na cola.
Cando se recupera a conexión, os tíckets pendentes imprímense sós, do máis antigo ao máis recente.

No pedido dunha mesa ou na súa carta, **Tícket de cociña sen imprimir** substitúe o aviso
desa impresora. [Volve imprimir o tícket de cociña](table-service.md#kitchen-ticket-reprint) desde aí.

**O servidor necesita atención** indica que este punto de venda non ten texto para o aviso.
Pode proceder dunha versión máis recente de Waitron no servidor.

Se unha acción indica **Non se gardou porque o servidor non ten espazo no disco. Avisa unha persoa
responsable.**, avisa unha persoa responsable e agarda a que se libere espazo antes de volver tentalo.
Se se rexeita a impresión dun tícket ou dun xustificante de pagamento ou a apertura do caixón,
o cobramento segue feito. Non volvas cobrar. Se a mensaxe di que se cobrou a tarxeta, non a volvas cobrar.

## Se se detén a facturación por un conflito de identidade {#invoice-conflict}

Escolle **Abre a recuperación** a carón do rexeitamento para abrir a páxina de recuperación deste
servidor noutra lapela. Mantén á man a xanela de pagamento. Se indica que se cobrou a tarxeta,
non a volvas cobrar. Usa a chave mestra actual e segue os pasos de
[Recuperar unha identidade de facturación](box-status.md#invoice-conflict). Podes pechar a xanela
de pagamento sen iniciar a recuperación. Ao rematar o cambio consérvanse os resultados de
presentación e os casos existentes.

## Se o punto de venda agarda polo servidor principal {#not-main-server}

Se ves **Este servidor xa non é o principal**, agarda a que o punto de venda pase ao servidor
principal e téntao de novo. Se xa cobraches unha tarxeta no datáfono, fai primeiro a devolución nel.

Se ves **O servidor está a comprobar se segue a ser o principal antes de aceptar vendas** ou
**Agora mesmo ningún servidor acepta vendas**, deixa aberto o punto de venda.

## Gardar un informe sobre un problema {#problem-report}

Na pantalla onde escolles o teu nome, abre **Máis** (☰) e escolle **Comunica un problema**.
Tras iniciar sesión, abre **Máis**, logo **Este dispositivo** e **Comunica un problema**.
Na páxina de fichaxe ou asistencia, usa o botón da parte superior. Abre o punto de venda por
HTTPS para ver a opción.

Coa sesión iniciada e con conexión, describe o que pasou e abre **Detalles técnicos** para
revisar o informe. Escolle **Comunica un problema** para gardalo no servidor, onde poden
lelo os responsables e administradores. Envialo a Waitron Cloud é opcional.

Antes de gardar, abre **Detalles técnicos** para revisar o anexo para Cloud se está dispoñible. Inclúe códigos
de erro, a versión de Waitron e datos básicos da instalación.
Para enviar o resumo despois de gardar, preme **Envía a Waitron Cloud**. O servidor avísate cando Cloud o
recibe ou cando gardou o informe para volver tentalo máis tarde. Se engades unha descrición,
queda no servidor para que a revise unha persoa administradora. Se tes o rol de Administrador,
podes enviar directamente a túa propia descrición.

Para gardar un ficheiro, describe o que pasou, revisa a vista previa da descarga e escolle
**Descarga o informe**. O ficheiro inclúe a descrición e a actividade recente deste navegador.
Non inclúas contrasinais, datos de pagamento nin información persoal na descrición.
