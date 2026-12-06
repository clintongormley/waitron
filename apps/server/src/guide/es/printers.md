# Impresoras

Si falla una impresora, abre **Impresoras** y elige **Mostrar solo estas** para ver las que
necesitan atención. Consulta **Estado** para ver qué ha pasado. **Imprime** muestra los perfiles de
dispositivo y las estaciones de preparación que usan la impresora. **Conexión a través de** indica
el agente de impresión cuando corresponde.

## Añadir una impresora {#add-printer}

En **Impresoras**, elige **Añadir impresora** junto al título. Waitron busca
impresoras de red, USB y Bluetooth. Elige **Añadir** junto a una impresora, cambia el nombre si
quieres y vuelve a elegir **Añadir**. Si se te pide, marca los perfiles de dispositivo que deben
usarla y elige **Guardar perfiles**, o elige **Dejar sin asignar**. Si es una impresora de recibos nueva,
después se abre la calibración.

Si añades una impresora A4 a través del servidor principal y quieres cambiarla de agente, cierra y
vuelve a abrir **Añadir impresora**. Elige **Usar este agente** junto al agente que puede acceder a ella.

Una impresora Bluetooth debe estar antes en modo de emparejamiento. Elige **Emparejar y añadir**
junto a ella, introduce su PIN y vuelve a elegir **Emparejar y añadir**. Si es una impresora nueva, se
abre el diálogo del nombre: elige **Añadir**.

Si tu servidor con Debian no detecta un adaptador Bluetooth USB TP-Link UB500, ejecuta
`sudo apt update` y `sudo apt install firmware-realtek` en el servidor. El paquete está en
el componente `non-free-firmware` de Debian. Desconecta el adaptador, vuelve a conectarlo y
elige **Añadir impresora** de nuevo.

Si no aparece una impresora de red, selecciona el encabezado **Comprobar una dirección conocida**, escribe su dirección
IP y elige **Conectar**. Cuando Waitron la encuentre, elige **Añadir** si aparece esa opción o
**Cerrar** para salir de la búsqueda.

Para quitar una impresora de recibos o de estación, elige **Eliminar** en su menú o en sus detalles.
La confirmación indica dónde se quitará la impresora y qué trabajos de impresión pendientes se
interrumpirán. Para volver a usarla, elige **Añadir impresora** y después **Añadir** junto a ella. Si se reconoce, conserva su
nombre y calibración, así que no necesitas repetirlos. Vuelve a asignar sus dispositivos y
estaciones de preparación.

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

- Elige **Imprimir prueba de ancho**. En el papel, elige el último número de la regla que se ve
  entero y mide el cuadrado negro del código QR sin su borde blanco. Waitron muestra el ancho del
  papel y la resolución de impresión que resultan. Si dice que no coinciden, vuelve a medir.
- Elige **Imprimir recibo de muestra** y comprueba que todas las letras salen con sus acentos y
  que el recibo ocupa el ancho del papel.
- Indica si hay un cajón portamonedas conectado y pruébalo. Activa **Impresora portátil** para una
  impresora que lleva una persona, como una de cinturón. Elige **Guardar**.

## Detalles de la impresora {#printer-details}

Elige la fila de una impresora en la pestaña **Impresoras**, o su nombre en la **Cola de impresión**,
para abrir sus detalles. Para abrir otra impresora en una pestaña aparte, haz Ctrl-clic en su fila
(Cmd-clic en Mac). En una impresora de recibos, elige **Editar** para cambiar el nombre,
el ancho del papel, la resolución de impresión, el cajón o la portabilidad. Si es de red,
también puedes cambiar la dirección y escribir el número de puerto. Activa **Impresora portátil** para elegir
qué imprime **Al recogerla**. Elige **Calibrar impresora** para medir el papel o probar el cajón.
En el menú de la fila de una impresora de recibos, **Imprimir página de prueba** imprime un recibo
de muestra con la cabecera del local pero con un nombre de empresa y un NIF inventados, en el
idioma del ticket del local, marcado como prueba y no como factura.
En una impresora A4, usa **Editar** para cambiarle el nombre o **Imprimir página de prueba** para
comprobarla. Para quitarla, elige **Eliminar** en su menú. Comprueba dónde se quitará la
impresora y si se interrumpirá algún trabajo pendiente de impresión de facturas A4. Para volver a
usarla, elige **Añadir impresora**, después **Añadir** junto a ella y otra vez **Añadir**.
Conserva su nombre y ajustes guardados. Vuelve a asignar sus dispositivos y perfiles de dispositivo.

Después de importar una configuración, busca sus impresoras A4 con **Añadir impresora** y vuelve a añadirlas.

En **Dispositivos**, haz clic en la fila del dispositivo para editarlo. Elige **Heredar** para
seguir la configuración del perfil o elige un elemento para fijarlo en este dispositivo. En las
columnas de equipamiento que usa el dispositivo, una celda vacía indica que sigue el perfil.

Waitron te avisa cuando la batería de un dispositivo está baja; si su lectura de batería en **Dispositivos** está en gris o indica **Sin datos**, comprueba su carga en el propio dispositivo.

En **Dispositivos**, consulta **Impresora de facturas** para ver la elección fijada en cada
dispositivo. **· A4** tras el nombre identifica una impresora A4.

Si una impresora Bluetooth sigue en Waitron pero ha perdido el emparejamiento, ponla en modo de
emparejamiento. Abre **Añadir impresora** y elige **Emparejar** junto a ella, o usa **Emparejar de
nuevo** si aparece en sus detalles.

Si **Eliminar** avisa de que el cajón tiene saldo o un recuento pendiente, sigue las instrucciones
de **Cerrar primero**. Elige **Cerrar cajón** en la caja indicada y deja el cajón vacío. Si no
aparece una caja, asigna el cajón en **Dispositivos**. Si **Cajón portamonedas conectado**
está desactivado, actívalo en **Editar**. **Eliminar de todos modos** conserva el saldo y el recuento pendiente
si añades una impresora en la misma dirección y Waitron recupera su registro.

Si **Impresora portátil** está activada, elige **Etiqueta QR…** en el menú de su fila y pega la
etiqueta en ella. El personal escanea la etiqueta para recoger la impresora. En Chrome en un teléfono
Android, **Pegatina NFC…** escribe una pegatina a la que basta acercar el teléfono.

## Cola de impresión {#print-queue}

Abre **Cola de impresión** para ver por qué espera un trabajo. En un teléfono, desliza la tabla hacia un lado para ver las fechas y las acciones. Para añadir o eliminar un ordenador que imprime, consulta [Agentes de impresión](printers.md#print-agents). Si ningún agente ve una impresora
USB o Bluetooth, comprueba la conexión de la impresora y su agente de impresión. El mensaje de
conexión puede aparecer junto al último error de impresión comunicado. Si falla el envío, el estado
indica el motivo y, debajo, la impresora y el número de intentos fallidos. La vista previa muestra
el mismo motivo.

Si la impresora tarda varios segundos en empezar a imprimir por Bluetooth, apágala y vuelve a encenderla.

Busca el trabajo por su nombre en **Documento impreso**. Si un pedido ha cambiado de mesa,
busca su comanda de cocina por la mesa actual. Elige **Ver impresión** para comprobar el
documento, la impresora, la hora y el estado. La vista previa muestra la mesa impresa en la comanda.
Usa las flechas de abajo o las teclas de flecha izquierda y derecha para recorrer las impresiones
de esa página de la cola. En una pantalla pequeña, desplázate de lado para ver una página ancha.
Elige **Reimprimir** desde la vista previa o la cola cuando esté disponible.

Si un trabajo está atascado o ha fallado, elige **Imprimir en otra impresora** en su fila
para ver qué impresoras lo admiten. Si hay varios trabajos atascados en una impresora, el
botón **Imprimir los N en…** encima de la cola muestra las impresoras que admiten todo el
grupo. El aviso indica cuántos trabajos solo se pueden imprimir en su impresora original.
Después del envío, la cola indica cuántos trabajos se trasladaron y cuántos se omitieron.

Si la cola indica que se imprimió una factura en A4, **Reimprimir** envía un duplicado a
cualquier impresora de tickets o A4 activa. Si la impresión falló o la cola indica **Puede haberse
impreso**, revisa la impresora y usa **Pedidos** para volver a enviar la factura.

Si un trabajo en A4 está **En espera** porque falta papel, añade papel y deja que termine.
Consulta **Última impresión** en la pestaña **Impresoras** para ver cuándo terminó el último trabajo.
Abre **Personalizar columnas** y añade **Trabajos pendientes** para ver cuántos quedan por imprimir.

Las órdenes del cajón no se pueden reenviar. Si la caja muestra **El cajón no se abrió**, comprueba
la alimentación y la conexión de la impresora y pulsa **Abrir cajón** si aún necesitas abrirlo. Si no se recibió
el resultado, comprueba si el cajón se abrió antes de volver a abrirlo.

Si moviste efectivo a mano, [regístralo en la caja](table-service.md#drawer-cash-entry).

Si un trabajo se envió a una impresora de tickets, **Reimprimir** ofrece impresoras de tickets.
Si el original ya se imprimió, obtendrás un duplicado. Para imprimir en A4 una copia de una
factura enviada a una impresora de tickets, usa **Pedidos**.
También puedes reimprimir una comanda de estación o un justificante de devolución en una
impresora al menos igual de ancha. Una impresión que espera en una impresora deshabilitada, o en una impresora USB o Bluetooth que
ningún agente ve, se puede mover igual, y allí se cancela. Las demás impresiones solo se reimprimen en su propia impresora. Reimprime un justificante
de pago desde aquí mientras sus datos sigan disponibles. Puedes reimprimir un justificante de
devolución durante siete días. Elige **Trabajos de impresión anteriores**
para encontrar un trabajo anterior a los últimos 100.

Si la cola indica que los datos guardados de una impresión han caducado, abre **Pedidos**
para imprimir el ticket o la factura desde la venta. Ya no puedes reimprimir desde ese trabajo
comandas de estación, recibos de devolución, comprobantes de pago ni informes si sus datos se han eliminado.

## Agentes de impresión {#print-agents}

En **Impresoras**, abre **Agentes** y elige **Eliminar** en el menú del agente. Las impresoras accesibles solo a través de este agente no pueden imprimir hasta que lo añadas de nuevo; siguen en la lista.

Para usar un agente en el que sigas confiando, elige **Añadir un agente** y **Añadir** junto a su nombre guardado, incluido el agente marcado como **En este servidor**. Los trabajos que sigan pendientes pueden imprimirse cuando vuelva.

Un agente marcado **En otro servidor** pertenece a otro servidor del local, como el de reserva. Imprime a través del servidor principal, así que consérvalo mientras ese servidor siga en uso.

Para añadir otro agente, sigue los pasos de **Añadir un agente** y comprueba su número. Si cierras el diálogo antes de darlo de alta, ábrelo de nuevo y espera a que el agente solicite un número nuevo. Tras vincularlo, busca y añade de nuevo sus impresoras A4.

Si rechazas una solicitud, el agente puede volver a aparecer debajo de las demás solicitudes como **Rechazado anteriormente**. Si quieres darlo de alta, elige **Dar de alta** y comprueba su número actual.

## Lectores de tarjetas {#card-readers}

Para añadir un lector, abre **Lectores de tarjetas** en **Hardware** y elige **Añadir un lector de tarjetas** junto al título.
Elige el proveedor si se te pide y añade un lector de su lista o empareja uno nuevo.
Si no hay ningún proveedor conectado, sigue el enlace **Conectar un proveedor de tarjetas** para configurar uno primero.
Un lector nuevo o eliminado pregunta después qué perfiles cobran con tarjeta en él: márcalos y
elige **Listo**; desmárcalos todos para dejarlo sin ninguno. Puedes marcar los perfiles que tengan
activado **Cobra con tarjeta en un lector conectado**.

Haz clic en la fila de un lector para editarlo: cámbiale el nombre o activa **Imprime su propio
justificante**. **Usado por** muestra los dispositivos en los que se eligió en el propio dispositivo
y los perfiles de dispositivo que lo incluyen; elige **Cambiar en Perfiles de dispositivo** para
cambiar qué perfiles lo usan. También puedes abrir un lector o un dispositivo en otra pestaña desde el menú del enlace del navegador.

Para ver qué le pasa a un lector, elige **Detalles** en su menú.

Antes de cobrar, abre **Dispositivos** en **Hardware** y haz clic en la fila de tu dispositivo para asignarle un lector de tarjetas. Si no aparece el porcentaje de batería de un lector, comprueba su carga en el propio lector.

Para que el personal recoja un lector al escanearlo, elige **Etiqueta QR…** en su menú y pega la
etiqueta en él. En Chrome en un teléfono Android, **Pegatina NFC…** escribe una pegatina a la que
basta acercar el teléfono.

Abre **Lectores de tarjetas** en **Hardware**, busca el lector y elige **Eliminar…** en su menú. Si el proveedor lo permite, también se quita el lector de tu cuenta del proveedor; si el proveedor no lo confirma, el lector sigue en la lista, desactivado. La confirmación indica las asignaciones que se eliminan. Si hay un cobro en curso, deja que termine primero.

Cuando vuelvas a añadir un lector eliminado o desactivado, si se reconoce el registro, verás «Eliminado o desactivado»: elige **Añadir**.

En **Otros datáfonos**, en la misma página, añade cada datáfono que no se conecta a Waitron, con su nombre y adónde van sus pagos, y elige **Guardar**.
