# Impresoras

Si falla una impresora, abre **Impresoras** y elige **Mostrar solo estas** para ver las que
necesitan atención. En el móvil, puedes ver en cada fila el estado y qué tipo de documentos
imprime esa impresora. En la tabla ancha, **Imprime** muestra los perfiles de dispositivo y las
estaciones de preparación que la usan, y **Tickets del panel** o **Facturas del panel** cuando es una
[impresora del local](printers.md#venue-printers).
**Tickets de departamento** nombra los departamentos cuyos tickets imprime. **Conexión a través de** indica el agente de impresión
cuando corresponde.

## Añadir una impresora {#add-printer}

En **Impresoras**, elige **Añadir impresora** junto al título. Waitron busca
impresoras de red, USB y Bluetooth. Elige **Añadir** junto a una impresora y ponle un nombre.
En **¿Qué imprimirá?**, elige los perfiles de dispositivo que la usan para tickets y justificantes
de pago o las estaciones de preparación que la usan para comandas. Para una impresora de oficina,
elige los perfiles que la usan para facturas completas. También puedes dejar las opciones sin marcar.
Elige **Añadir impresora**. Si es una impresora de recibos nueva, se abre la calibración.

Si añades una impresora A4 a través del servidor principal y quieres cambiarla de agente, cierra y
vuelve a abrir **Añadir impresora**. Elige **Usar este agente** junto al agente que puede acceder a ella.

Una impresora Bluetooth debe estar antes en modo de emparejamiento. Elige **Emparejar y añadir**
junto a ella, introduce su PIN y vuelve a elegir **Emparejar y añadir**. Cuando se abra la ventana de
configuración, elige qué imprimirá y añade la impresora.

Si no aparece una impresora de red, selecciona el encabezado **Añadir una por su dirección de red**, escribe su dirección
IP y elige **Conectar**. Cuando Waitron la encuentre, elige **Añadir** si aparece esa opción o
**Cerrar** para salir de la búsqueda.

Para quitar una impresora de recibos o de estación, elige **Eliminar** en su menú o en sus detalles.
La confirmación indica dónde se quitará la impresora y qué trabajos de impresión pendientes se
interrumpirán. Para volver a usarla, elige **Añadir impresora** y después **Añadir** junto a ella. Si se reconoce, conserva su
nombre y calibración, así que no necesitas repetirlos. Elige qué imprimirá antes de volver a añadirla.

**Eliminar** también pide a cada caja que indica que la impresora Bluetooth está emparejada que la
desvincule. Para recuperarla, ponla en modo de emparejamiento y elige **Emparejar y añadir**. Si
Waitron avisa de que la impresora puede seguir vinculada a una caja, comprueba que esa caja esté
encendida y espera a que termine cualquier solicitud Bluetooth. Después, añade la impresora y
vuelve a elegir **Eliminar**.

Para imprimir comandas de estación, elige la impresora en cada estación en **Estaciones de
preparación**. Una impresora elegida en todas las estaciones imprime todo lo que se envía, para el
pase. Para añadir una impresora a todas a la vez, elige **Poner en todas las estaciones** en su
menú. **Añadir una estación** empieza con marcadas las impresoras que ya usan todas las
estaciones: deja la del pase y desmarca las que la nueva estación no deba usar.

## Calibrar una impresora de recibos {#calibrate}

La calibración tiene tres pasos. Se abre al añadir una impresora de recibos nueva, y **Calibrar
impresora** en los detalles de la impresora la repite.

- Indica el **Ancho del papel** y la **Resolución de impresión** si los conoces. Para medir,
  abre **¿Tienes dudas? Mide el papel con una prueba de impresión** y elige **Imprimir prueba de
  ancho**. Elige el último número que se ve completo en la regla y mide el cuadrado negro del
  código QR sin su borde blanco. Waitron rellena el ancho del papel y la resolución de impresión.
- Elige **Imprimir recibo de muestra**. Comprueba que el texto cabe y se lee bien. Si no,
  elige **No, vuelve atrás y mide el papel** para abrir la medición.
- Responde a **¿Es portátil?**. Si lo es, elige qué imprime cuando alguien la recoge. Para una
  impresora fija, indica si tiene un cajón portamonedas conectado. Si lo tiene, elige **Probar
  apertura del cajón** e indica el resultado. Si sigue cerrado, comprueba el conector del
  cable y la cerradura. Puedes elegir **Guardar** igualmente.

Si falla una prueba de calibración, el motivo aparece encima de los botones al pie de la ventana.

## Detalles de la impresora {#printer-details}

Elige la fila de una impresora en **Impresoras** o su nombre en la tabla ancha de la **Cola de
impresión** para abrir sus detalles. Haz Ctrl-clic en cualquiera de los dos enlaces (Cmd-clic en
Mac) para abrir los detalles en otra pestaña.
Para abrir el editor en otra pestaña, haz Ctrl-clic (Cmd-clic en Mac) en **Editar…** en el menú de la fila o en **Editar** en los detalles.
Si es una impresora de recibos, también puedes hacer Ctrl-clic en **Calibrar impresora** en los detalles.

El estado indica cuándo se envió el último trabajo y el fallo comunicado. Si hay trabajos
en espera, elige el número de trabajos para abrir la **Cola de impresión** de esa impresora.
En **Imprime**, busca el tipo de documento. Abre el enlace de un perfil, departamento o
estación para consultar su asignación. En **Conexión**, consulta **Conectada por** para ver la
dirección o el identificador guardado de la impresora de recibos.

Si no hay conexión con una impresora de red, comprueba que esté encendida y que el cable de red
esté conectado. Si es USB o Bluetooth, comprueba la conexión con su agente de impresión.
Si la línea bajo el estado dice **El agente de impresión no responde**, abre **Agentes** para ver
dónde se ejecuta. Comprueba que ese dispositivo esté encendido y conectado a la red.

En una impresora de recibos, elige **Editar** para cambiar el nombre,
el ancho del papel, la resolución de impresión, el cajón o la portabilidad. Si es de red,
también puedes cambiar la dirección y escribir el número de puerto. Activa **¿Es portátil?** para elegir qué imprime cuando alguien la recoge. Elige **Calibrar impresora** para medir el papel o probar el cajón.
En el menú de la fila de una impresora de recibos, **Imprimir página de prueba** imprime un recibo
de muestra con la cabecera del local pero con un nombre de empresa y un NIF inventados, en el
idioma del ticket del local, marcado como prueba y no como factura.
En una impresora A4, usa **Editar** para cambiarle el nombre o **Imprimir página de prueba** para
comprobarla. Si falla la solicitud, el motivo aparece encima de los botones de los detalles.
Para quitarla, elige **Eliminar** en su menú. Comprueba dónde se quitará la
impresora y si se interrumpirá algún trabajo pendiente de impresión de facturas A4. Para volver a
usarla, elige **Añadir impresora**, después **Añadir** junto a ella y otra vez **Añadir**.
Conserva su nombre y ajustes guardados. Vuelve a asignar sus dispositivos y perfiles de dispositivo.

En **Dispositivos**, haz clic en la fila del dispositivo para editarlo. Elige **Heredar** para
seguir la configuración del perfil o elige un elemento para fijarlo en este dispositivo. En el
móvil, cada fila indica las impresoras que usa el dispositivo. En la tabla ancha, una celda vacía
para un tipo de equipamiento compatible indica que el dispositivo sigue el perfil.

Waitron te avisa cuando la batería de un dispositivo está baja. Si el porcentaje de batería en
**Dispositivos** está en gris o no aparece, comprueba la carga en el propio dispositivo.

En la tabla ancha de **Dispositivos**, consulta **Impresora de facturas** para ver la elección fijada en cada
dispositivo. **· A4** o **· Carta** tras el nombre indica el tamaño de página de una impresora de
oficina.

Si una impresora Bluetooth sigue en Waitron pero ha perdido el emparejamiento, ponla en modo de
emparejamiento. Abre **Añadir impresora** y elige **Emparejar** junto a ella, o usa **Emparejar de
nuevo** si aparece en sus detalles.

Si **Eliminar** avisa de que el cajón tiene saldo o un recuento pendiente, sigue las instrucciones
de **Cerrar primero**. Elige **Cerrar el cajón** en la caja indicada y deja el cajón vacío. Si no
aparece una caja, asigna el cajón en **Dispositivos**. Si el ajuste del cajón está desactivado, abre **Editar**.
Si **¿Es portátil?** está activado, desactívalo. Activa **¿Tiene un cajón portamonedas conectado?**. **Eliminar de todos modos**
conserva el saldo y el recuento pendiente
si añades una impresora en la misma dirección y Waitron recupera su registro.

Si **Impresora portátil** está activada, elige **Etiqueta QR…** en el menú de su fila y pega la
etiqueta en ella. El personal escanea la etiqueta para recoger la impresora. En Chrome en un teléfono
Android, **Pegatina NFC…** escribe una pegatina a la que basta acercar el teléfono.

Si no se carga la lista de impresoras, pulsa **Reintentar**. Puedes imprimir la etiqueta desde este ordenador.

## Después de importar una configuración {#after-import}

Las impresoras USB, Bluetooth y de red siguen activadas o desactivadas, como estaban. Algunas necesitan algo más:

- **Impresoras USB:** si es otro servidor, conéctalas a él.
- **Impresoras Bluetooth:** si es otro servidor, pon en modo de emparejamiento cada impresora que estaba emparejada con el anterior, porque el emparejamiento se queda allí. Abre **Añadir impresora**, elige **Emparejar** junto a ella, introduce su PIN y vuelve a elegir **Emparejar**.
- **Agentes de impresión de otros dispositivos:** si los tienes, [vuelve a emparejarlos](printers.md#print-agents).
- **Impresoras de oficina (A4):** vuelve a añadirlas con **Añadir impresora**.
- **Impresoras del local y de los departamentos:** si en alguna habías elegido la impresora de demostración, [elige otra](printers.md#venue-printers).

## Impresoras del local {#venue-printers}

Arriba en la pestaña **Impresoras**, **Impresoras del local** fija dónde imprime el panel la
corrección del pago de una reserva, o del pago de un comensal con su propio ticket o factura: un
ticket en la **Impresora de tickets** y una factura completa en la **Impresora de facturas**.
**Registrar un pago…** propone esas mismas impresoras, y el personal puede elegir otra allí
([Registrar el pago de una reserva](modules.md#booking-payment-record)). La impresora de facturas
puede ser una impresora de tickets o una A4. Elige una impresora en cada una, o **Ninguna** para no
imprimir nada ahí, y elige **Guardar**. Necesitas **Gestionar dispositivos e impresoras**. Al
eliminar una impresora del local se quita esa elección.

Un departamento puede tener su propia impresora de tickets. En **Departamentos**, abre el departamento,
elige la pestaña **Recibos** y rellena **Impresora de tickets**. Si no tiene una propia, usa la del local.
Waitron imprime ahí los tickets del departamento cuando emite una cuenta al terminar el día de trabajo, o
cuando eliges **Cerrar sin cobrar** o **Dar por pagado** en un dispositivo que no puede imprimir tickets. **Aplazar el pago** no usa
esta impresora.

En los pedidos en línea para recoger, la impresora de tickets del departamento del mostrador imprime
un resguardo para la bolsa cuando el pedido pasa a cocina.
Si hay varios puntos de recogida, comprueba también el departamento en el resguardo.
Si ni el departamento ni el local tienen asignada una impresora de tickets,
Waitron usa la de las cajas del mostrador si entre todas tienen una sola.
Antes de entregarlo, comprueba el número de pedido,
el nombre, la hora de recogida y los platos.

## Cola de impresión {#print-queue}

Abre **Cola de impresión** para ver por qué espera un trabajo. Filtra por impresora para ver juntos sus trabajos. Para añadir o eliminar un ordenador que imprime, consulta [Agentes de impresión](printers.md#print-agents). Si ningún agente ve una impresora
USB o Bluetooth, comprueba la conexión de la impresora y su agente de impresión. El mensaje de
conexión puede aparecer junto al último error de impresión comunicado. Si falla el envío, el trabajo muestra el motivo y los intentos fallidos que se hayan registrado. La vista previa muestra
el mismo motivo.
Antes de volver a imprimir, comprueba el estado. **Hecho** significa que el trabajo se envió sin que se detectara ningún error, aunque fallara un intento anterior.
Una comanda de cocina puede seguir en cola tras varios intentos fallidos. Waitron sigue intentándolo si no puede conectarse a la impresora.

Si la impresora tarda varios segundos en empezar a imprimir por Bluetooth, apágala y vuelve a encenderla.

Busca el trabajo por su nombre en **Documento impreso**. Si un pedido ha cambiado de mesa,
busca su comanda de cocina por la mesa actual. Elige **Ver impresión** para comprobar el
documento, la impresora, la hora y el estado. La vista previa muestra la mesa impresa en la comanda.

Abre **Ver impresión** en otra pestaña para ver la vista previa sobre la cola. Atrás cierra
la vista previa que abriste desde la cola.
Busca en páginas anteriores el trabajo terminado si ya no está en la página del enlace.

Usa las flechas de abajo o las teclas de flecha izquierda y derecha para recorrer las impresiones
de esa página de la cola. En una pantalla pequeña, desplázate de lado para ver una página ancha.
Elige **Reimprimir** desde la vista previa o la cola cuando esté disponible. Si falla la solicitud
con la vista previa abierta, busca el motivo encima de sus botones. Si la vista previa no puede
cargar la impresión, elige **Reintentar**.

Si un trabajo está atascado o ha fallado, elige **Imprimir en otra impresora** en su fila
para ver qué impresoras lo admiten. Si hay varios trabajos atascados en una impresora, el
botón **Imprimir N en…** encima de la cola muestra las impresoras que admiten todo el
grupo. El aviso indica cuántos trabajos solo se pueden imprimir en su impresora original.
Después del envío, la cola indica cuántos trabajos se trasladaron y cuántos se omitieron.

Si la cola indica que se imprimió una factura en A4, **Reimprimir** envía un duplicado a
cualquier impresora de tickets o A4 activa. Si la impresión falló o la cola indica **Puede haberse
impreso**, revisa la impresora y usa **Pedidos** para volver a enviar la factura.

Mientras el agente de impresión envía una factura completa a una impresora de tickets, no puedes
volver a imprimirla, reintentar el envío ni enviarla por correo electrónico. Si se acaba el papel,
pon un rollo nuevo y deja que termine el trabajo.

Si un trabajo en A4 está **En espera** porque falta papel, añade papel y deja que termine.
En la tabla de la pestaña **Impresoras** en una pantalla ancha, consulta **Último envío** para
ver cuándo se envió el último trabajo. Abre **Personalizar columnas** y añade **Trabajos pendientes**.
En un móvil, abre los detalles de la impresora para ver cuántos trabajos hay en espera.

Las órdenes del cajón no se pueden reenviar. Si la caja muestra **El cajón no se abrió**, comprueba
la alimentación y la conexión de la impresora y pulsa **Abrir cajón** si aún necesitas abrirlo. Si no se recibió
el resultado, comprueba si el cajón se abrió antes de volver a abrirlo.

Si el panel registró la devolución en este cajón, el recuento ya la incluye aunque el cajón no se haya abierto. No registres la misma retirada dos veces.

Si hiciste otro movimiento de efectivo a mano, [regístralo en la caja](table-service.md#drawer-cash-entry).

Pulsa **Reimprimir** para enviar un ticket a otra impresora de tickets activa. Si ya se imprimió
el original, obtendrás un duplicado. Para imprimir en A4 una copia de una factura enviada a una
impresora de tickets, usa **Pedidos**.

Puedes elegir un rollo más estrecho para los justificantes de pago y de devolución, los
informes de ventas por categoría, las comandas y los avisos de cocina y los tickets de recogida.
La cola conserva los datos originales y ajusta la impresión al nuevo ancho.
Si la cola indica que se imprimió una comanda,
la copia lleva la marca de reimpresión y la hora a la que la reimprimiste.
Para los trabajos
antiguos puede haber menos impresoras disponibles. Las demás impresiones solo se reimprimen
en su impresora original.

Puedes reimprimir un justificante de devolución durante siete días.

Puedes trasladar una impresión en espera en una impresora deshabilitada, o en una impresora USB o
Bluetooth que ningún agente ve.
Al trasladarla, la cola cancela la impresión en la primera impresora. Elige **Trabajos de
impresión anteriores** para encontrar un trabajo anterior a los últimos 100.

Si la cola indica que los datos guardados de una impresión han caducado, abre **Pedidos**
para imprimir el ticket o la factura desde la venta. Solo puedes reimprimir justificantes, informes, comandas,
avisos de cocina y tickets de recogida desde la cola mientras el trabajo conserve sus datos.

## Agentes de impresión {#print-agents}

En **Impresoras**, abre **Agentes** para ver dónde se ejecuta cada agente y a qué impresoras llega. En **Se ejecuta en** verás si está en este servidor, en el servidor de reserva o en otro dispositivo. Comprueba el estado de **Bluetooth** antes de vincular una impresora con ese agente.

Para cambiar el nombre de un agente, selecciona su fila o elige **Editar** en su menú. Para abrir el editor en otra pestaña, haz Ctrl-clic en la fila o en **Editar** (Cmd-clic en Mac).

El servidor principal y el de reserva ya tienen un agente. Si conectas una impresora USB o Bluetooth a otro dispositivo, elige **Añadir un agente** y sigue los pasos de configuración. En el panel de control, busca la solicitud por nombre y hora en **Agentes de impresión que solicitan emparejarse**. Pulsa **Emparejar** en su tarjeta y luego pulsa el número que muestra la página de configuración del agente. Si los números no se cargan, elige **Reintentar**. Si cerraste el diálogo antes de emparejarlo, vuelve a abrirlo y espera a que aparezca otro número. Tras emparejarlo, busca y añade de nuevo sus impresoras A4.

Para quitar un agente, elige **Eliminar** en su menú. Las impresoras accesibles solo a través de ese agente siguen en la lista y no pueden imprimir hasta que lo añadas de nuevo.

Para usar un agente guardado en el que sigas confiando, elige **Añadir un agente** y **Añadir** junto a su nombre. Los trabajos que sigan pendientes pueden imprimirse cuando vuelva.

Si rechazas una solicitud, el agente puede volver a aparecer debajo de las demás solicitudes como **Rechazado anteriormente**. Para emparejarlo, pulsa **Emparejar** y luego pulsa el número que muestra.

## Lectores de tarjetas {#card-readers}

Los lectores de tarjetas tienen su propia página en esta guía:
[Lectores de tarjetas](card-readers.md).
