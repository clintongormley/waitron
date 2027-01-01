# Servicio de estaciones

Cuando una persona necesita atención especial, tienes que saber qué plato es suyo y qué debe
evitar. Registra a la persona y asígnale sus platos en la
[ventana de alergias](products.md#table-allergies) de la mesa. Estaciones recibe esas instrucciones
junto con su trabajo.

Para practicar un cobro con tarjeta en un servidor en modo Demostración o Preparación, usa el [lector de tarjetas de demostración](card-readers.md#demo-card-reader).

Para cobrar toda la cuenta o una parte en una mesa, abre **Cobrar** y usa la [ventana de pago](table-service.md#pay-window).

Para repartir un cobro del mostrador entre varias personas, sigue [Repartir una cuenta del mostrador](table-service.md#counter-part-payments).

Después del último pago, sigue [Elegir documentos después de cobrar](table-service.md#settlement-document) para imprimir o enviar un ticket por correo.

## Estación de preparación {#device-station}

En **Dispositivos**, edita la caja con la que tomas pedidos. En **¿Está esta caja en una
estación de preparación?**, elige una estación. Sus platos se preparan allí mismo. No se
imprime comanda y los platos no aparecen en las pantallas de cocina. Elige **No** para
enviar los platos a cocina como siempre. Configura cada caja por separado, aunque compartan perfil.

En las pantallas de cocina, incluida **Preparar ahora**, lee por porción las cantidades de los
extras que aparecen debajo de un plato. Si ves **2 × Lima** y **250 g Queso** debajo de
**2 × Croqueta**, necesitas cuatro limas y medio kilo de queso en total.

La vista previa del mostrador y las comandas impresas de cocina también muestran los extras por porción. La cantidad va detrás del
nombre, como en **Lima × 2**.

## Reintenta un envío de mostrador si se pierde la respuesta {#counter-send-retry}

Si la caja no puede confirmar un envío de mostrador, inténtalo de nuevo sin cambiar la cesta. Si el
primer envío ya llegó al servidor, el reintento devuelve su resultado original y la caja
continúa con el pedido enviado. No añade otra comanda de estación ni otro resguardo con el número
de recogida. Si el servidor no tiene espacio en disco, el reintento se rechaza y la caja dice
que no se ha guardado, aunque el primer envío ya llegara al servidor.

## Lee la copia de alergias junto al plato {#allergy-copies}

Un plato asignado lleva el nombre de la persona, los alérgenos que evita y su nota para la estación.
Por ejemplo, Alex evita Leche y pide una sartén aparte. Su plato muestra ese bloque debajo, y el
ticket o la tarjeta de la pantalla lleva una marca de alergia. Un extra enviado a otra estación
lleva las mismas instrucciones de la persona a su propia estación.

En la estación, puedes seguir leyendo el aviso debajo del plato después de marcarlo como **Listo**.

En un plato compartido, busca **Para la mesa**. Si May evita la leche y los huevos y el plato
solo lleva leche, verás el nombre de May junto a la leche. La lista incluye las coincidencias
de los extras. En el mostrador verás la misma lista sin el título de la mesa. Si no hay
coincidencias, el plato no lleva aviso.

Busca **Para Alex** y lee la lista completa de **Alergias**. **Enviado de todos modos** indica
que quien tomó la comanda confirmó ese mismo conflicto para Alex, incluidos los tipos de frutos
de cáscara o cereales. Puede haber un conflicto aunque no veas ese texto. Por ejemplo, un extra
puede haber cambiado desde que se confirmó la comanda.

Un ticket impreso indica los alérgenos que declara
cada plato en una línea **Contiene** debajo de él. Un extra que se prepara con el plato indica los
suyos tras su nombre; uno que se prepara en otra estación los indica en el ticket de esa estación.
Que no haya línea **Contiene**, igual que la falta de información nutricional, no establece que un
plato sea apto. Consúltalo con quien atiende la mesa antes de prepararlo.

El bloque de la persona conserva las instrucciones que la estación recibió primero: los cambios
posteriores de la persona o de la carta no lo sustituyen silenciosamente en la tarjeta del
plato, el pase o una reimpresión. La línea **Contiene** de un plato muestra sus alérgenos
publicados al hacerse el ticket; una reimpresión los vuelve a leer.

## Lee y confirma una corrección {#corrections}

Si se cambian las instrucciones de un plato que tu estación aún tiene que preparar o entregar,
recibes un aviso de **Alergia cambiada** con el bloque nuevo. Al quitar la asignación, el plato pasa a ser
compartido. Si no queda ningún aviso, recibes **Alergia eliminada**. Las impresoras de estación configuradas
también reciben un ticket de corrección.

Añadir o quitar un extra, o corregir los alérgenos de un plato con **Actualizar ahora** en **Editar producto**,
también puede cambiar el aviso de conflicto de un plato. Si cambia para
un trabajo que tu estación aún tiene pendiente, recibes una corrección y la copia original sigue
acompañando al plato.

Si cambia un nombre que aparece en el aviso, también recibirás una corrección. El ticket de
traslado muestra el aviso actual. Si la cuenta pasa al mostrador sin respuesta sobre alergias,
la cocina conserva el último aviso compartido sin el título de la mesa. La primera respuesta
en el mostrador también se aplica a los platos pendientes de rondas anteriores.

Lee la corrección junto al plato original antes de confirmar el aviso. Por ejemplo, cambiar la
nota de Alex a Utensilios limpios deja Sartén aparte en la tarjeta original y pone Utensilios
limpios en el aviso. Confirmar retira el aviso; no reescribe la tarjeta original. Un aviso de
alergia sin confirmar sigue disponible después de reiniciar el servidor o cambiar de día de
servicio.

Una corrección abarca solo la cantidad que queda por servir. El trabajo ya servido o cancelado por
completo no recibe un aviso de alergia nuevo. Si un plato pasa a otra estación, conserva su copia
original y lleva una corrección cuando las instrucciones actuales son distintas.

Cambiar o quitar la nota para la estación del pedido da a tu estación un solo aviso con todos los platos
afectados, y **Entendido** lo retira. Cada impresora de estación imprime un solo ticket con los
platos de las estaciones a las que sirve. Un grupo de comensales con varias cuentas afectadas recibe
un aviso por estación y un ticket por impresora, con los números de esas cuentas. Lee la lista antes
de confirmar.

Si **Entendido** se rechaza porque el servidor no tiene espacio en disco, el aviso sigue en pantalla.
Avisa al encargado y sigue las instrucciones del aviso hasta que puedas confirmarlo.

## Relaciona los nombres cambiados con los pedidos originales {#party-names}

Los tickets de corrección muestran el nombre actual del grupo de comensales junto al número de
pedido. Si se añade, cambia o quita el nombre de un grupo con trabajo pendiente en la estación, cada
impresora afectada recibe un ticket **NOMBRE CAMBIADO**. Relaciona sus números de pedido con los
tickets originales y usa el nombre que aparece después de **Ahora**. Este ticket cambia el nombre;
no pide que vuelvas a preparar la comida.

## Conserva las instrucciones anticipadas del trabajo en espera {#held-work}

En una tarjeta con todos los platos en espera, consulta **Alergia en la mesa** bajo el encabezado. Verás a cada comensal que haya indicado una alergia y sus alérgenos, aunque ningún plato los contenga. Si el camarero cambia una respuesta, la franja muestra la nueva. La franja no incluye las notas de los comensales. Mientras el plato esté en espera, solo verás la nota del comensal en su plato si la estación ha recibido un ticket anticipado de espera.

Un plato en espera puede llegar a una estación en un ticket anticipado de espera. Esa estación
conserva la copia de alergias enviada con ese ticket y recibe correcciones mientras quede trabajo
sin servir. Una estación que no ha recibido un ticket anticipado toma su primera copia cuando se
envía el plato a preparar.

Una estación con **Imprimir por adelantado los grupos en espera** activado al poner un grupo en
espera recibe su ticket anticipado de espera; otra estación con el ajuste activado puede empezar a
recibir más tarde lo que se imprime en espera del grupo: un ticket anticipado de espera cuando se le
mueve un plato en espera, o una comanda EN ESPERA CAMBIADO cuando se añade al grupo un plato en espera en
ella. Una estación que tiene lo impreso en espera del grupo sigue recibiéndolo, junto con sus
correcciones y la comanda marcada MARCHAR, aunque se desactive su ajuste. Cualquier otra estación
imprime su parte sin marca cuando se envía el grupo a preparar, también si comparte impresora:
solo las secciones que ya recibieron lo impreso en espera llevan la marca MARCHAR.

Enviar a preparar el trabajo en espera en la misma estación no duplica una corrección de alergia
existente.

## Lee el encabezado de un grupo en el papel de estación {#group-headings}

En el papel de estación, el encabezado de un grupo indica qué órdenes de plato aparecen debajo, en
la secuencia de servicio: **GRUPO 3 · ENTRANTES, PRINCIPALES**. Una reimpresión los muestra como estén
al reimprimir.

## Reimprime el original y comprueba sus avisos {#reprints}

Waitron no imprime una comanda pendiente cuando todos sus platos ya se han servido o anulado. Una reimpresión que pidas sí se imprime. Una comanda ya enviada a la impresora puede salir tarde, así que comprueba si sus platos ya se han servido o anulado. Una anulación, un traslado, una nota del pedido o un cambio que Waitron no haya podido relacionar con una comanda puede imprimirse sin la comanda original.

Una reimpresión repite el bloque de alergias original. No genera otro aviso de corrección, así que
comprueba por separado los avisos pendientes de la estación. Dividir los platos entre cuentas
conserva las copias con el trabajo de estación resultante; no sustituye las instrucciones de la
persona.

La cabecera de una reimpresión indica cuándo se reimprimió (`*** REIMPRESIÓN 15:20 ***`). La hora
de la derecha indica cuándo se envió el primer plato. Lee ambas
horas en la zona horaria de tu establecimiento.

## Mantén la comida visible hasta terminar el servicio {#service-lifetime}

Una cuenta cobrada puede tener comida pendiente de servir. El pase y su monitor conservan esa
comida hasta que la marques como servida o termines el servicio de la mesa; la comida de una
cuenta pagada que mueves al mostrador sigue hasta que se entrega el pedido (más abajo). El pase no tiene una
acción Hecho ni En camino aparte. Los platos listos conservan su estado Listo y los avisos de
demora mientras esperan a que los sirvas. Si las mesas se han
unido a otro grupo de comensales, la comida de sus cuentas cobradas sigue en el pase hasta que
termine el grupo que las reúne.

En la mesa, un plato listo sigue como **Listo** en su ventana de detalle hasta que lo marques
como servido. Los platos enviados, arriba del pedido, muestran el tiempo que lleva listo cada uno
para que veas qué falta servir. **Servir todo** en un encabezado marchado marca servidos los platos
que tiene debajo.

Usa la etiqueta de platos listos de cada estación en **Mesas** para decidir qué recoger allí.
Una ración vendida por peso o medida muestra **1**, y tres raciones enteras muestran **3**.
Para ver los platos de una estación en todas tus zonas de mesas, toca **Mesas** para abrir **Todas las zonas**.
En **Cocina**, toca la estación. Si ves dos opciones, toca **Para recoger**. Las mesas que más llevan esperando aparecen
primero. Toca **Recogido** para marcar como servidos los platos de esa fila que estén listos por
completo. Si un plato tiene partes en dos estaciones, **Recogido** marca el plato entero como
servido cuando ambas partes están listas. Toca la fila para abrir el pedido de la mesa. El botón
**Recogido** de la lista de mesas abarca todos los platos de la mesa que estén listos por completo.

Cuando sirves uno de los dos platos de una línea, el pase muestra el que queda por servir.
Deshacer restaura la cantidad servida sin reiniciar el tiempo de preparación ni el que lleva listo.
Una cantidad cancelada deja de contar como comida pendiente, aunque se conserve su importe en la
cuenta.

Un pedido de mostrador sigue visible después del cobro hasta que lo entregues o cierres. Cuando
mueves al mostrador una cuenta pagada de una mesa, pasa a ser un pedido así: cada estación con un plato por llegar en él recibe el aviso de que el pedido pasó al
mostrador, e imprime un ticket **MOVIDO** si su ajuste **Aviso al cambiar platos enviados de mesa**
está activado; los platos siguen en el pase hasta que se entrega el pedido. Cada pase atiende solo las
estaciones y zonas de servicio que tiene asignadas; un plato de otra estación en una de sus tarjetas
se muestra atenuado, salvo si el pase oculta los platos de otras estaciones (consulta
[Trabaja en el pase](kitchen-service.md#pass-screen)).

Tú decides cuándo pedir la preparación desde la caja. No hay un modo de marcha para todo el
local.

Para fijar cuándo la estación marca un plato con **Demora**, **Con retraso** u **Olvidado**, edita la
estación en **Estaciones de preparación** y abre **Pantalla de la estación**. Pon cada tiempo por
encima del anterior. Usa − o +, o escribe los minutos. **Listo sin recoger** cuenta desde que el plato está listo. Al alcanzar ese tiempo, se resalta la fila de la mesa en **Para recoger**. Consulta
[Ver qué mesas tienen comida lista](table-service.md#ready-bar).

Para configurar una estación nueva, abre **Estaciones de preparación** y elige **Añadir una
estación**. Abre **Comandas**, **Cuando está cerrada** o **Pantalla de la estación** para
cambiar esos ajustes antes de guardar.

Abre **Comandas** en el editor de la estación para elegir cómo se imprimen los platos iguales,
si se imprimen por adelantado los grupos en espera y cuándo puedes cambiar un plato enviado. Los
campos son
**Platos iguales en una comanda de estación**, **Imprimir por adelantado los grupos en espera** y
**Cambios tras el envío**: **No permitidos**, **Solo en espera** o **En espera o sin empezar**.
Usa **En espera en el pase** para elegir si sus platos esperan a que el pase los marche.
Consulta [Haz que una estación espere al pase](kitchen-service.md#station-waits).
**Cerrar por hoy** empieza con la estación elegida en **Al cerrar por hoy, enviar sus platos a**.
Un plato que no fue a ninguna estación,
sin ningún extra que fuera a una estación propia, se puede cambiar sea cual sea el ajuste de las estaciones.

Si tienes el rol de supervisor, [elige una estación en el calendario](opening-hours.md#station-hours)
para consultar su ajuste de **Cambios tras el envío**.

## Trabaja con la pantalla de estación {#kitchen-screen}

Toca **Mesas** y toca tu estación en **Cocina**.
Si ves dos opciones, toca **Pantallas de cocina**.
Su nombre aparece arriba. Toca otra estación encima del tablero para cambiar o usa el botón de
retroceso para volver a **Todas las zonas**. Si el borde de una fila se difumina, deslízala hacia un lado
para ver más estaciones o columnas. Si usas el teclado, busca la estación con las
flechas y pulsa Intro o la barra espaciadora para abrirla.

Si en una estación hay platos en espera o en preparación, **Cocina** muestra cuántos están
**en cocina**.

La pantalla de estación muestra una tarjeta por cada grupo de platos que envió una mesa, y una por
cada pedido de mostrador. Arriba verás el nombre corto de la mesa o **Mostrador**. Debajo está el
número de pedido.
Si hay varios puntos de recogida, la tarjeta y la comanda impresa indican el departamento de recogida de los pedidos en línea.
Si hay varias cuentas, busca cada número junto a su mesa o nombre. La cabecera de la tarjeta de un pedido para llevar, y su comanda
impresa, dicen **Para llevar**, para que lo empaquetes. Una tarjeta está en la columna de su plato
menos avanzado, **En cola**, **Preparando** o **Listo**, y primero va la que lleva más tiempo
esperando. Los minutos cuentan desde que se envió su primer plato a esta estación. En **Listo**,
cuentan desde la última hora registrada en que un plato quedó listo. Toca la cabecera de una columna, que muestra cuántas tarjetas tiene, para plegarla en una
franja estrecha que conserva su nombre y su número (**Listo · 3**); tócala otra vez para abrirla.

Toca **Empezar** cuando empieces a preparar un plato y **Listo** cuando termines. Si una fila
agrupa varias raciones, su botón las mueve juntas. **Empezar todos** inicia los platos que
siguen en cola. Cuando ya se estén preparando, **Todos listos** marca como listos los que faltan.

Si marcas un plato como listo por error, toca **Deshacer** a su lado para devolver esa fila a
**Preparando**. En la columna **Listo**, **Devolver a Preparando** devuelve todos los platos de la tarjeta.

Cuando pulsas el botón de una tarjeta, tienes cinco segundos para tocar **Deshacer** al pie
de esa pantalla. Solo vuelven al estado anterior los platos que acabas de mover. Si otra
persona ya ha cambiado el estado de un plato, ese plato se queda como está.

Fíjate en todo el borde y en la etiqueta de
minutos. Pasan de ámbar a rojo mientras esperan los platos. El verde indica **Listo** mientras
la tarjeta esté dentro de su límite de demora. El borde de una tarjeta olvidada late si el dispositivo
permite el movimiento.

Antes de empezar a preparar cualquier plato de la tarjeta, toca **Mover…** y elige otra estación.
También puedes mover platos en espera.
Comprueba los nombres antes de confirmar. Si el servidor rechaza el cambio
de una cuenta, la ventana muestra los platos de esa cuenta y los que queden por mover.

Una tarjeta cuyos platos están todos en espera tiene el borde discontinuo y no muestra minutos. Dice
**En espera por el camarero** hasta que el camarero [pida la
preparación](kitchen-service.md#request-cooking), y **Esperando al pase** cuando el camarero ya ha
pedido todos sus platos y el pase aún no la ha marchado. Al principio está al final de
**En cola**, bajo una cabecera **En espera** que solo aparece mientras haya algo en espera; si la
pantalla muestra la columna **En espera**, también está allí.

La primera columna, **Resumen**, muestra cada plato que espera o se está haciendo con cuántos hay,
para que veas de un vistazo cuántos de cada uno empezar. Debajo de la cantidad ves cuántos más están en
espera (**Secreto ibérico 1** con **2 en espera**). Primero van los platos que quedan por hacer, y la cabecera dice
cuántos son. Resumen es una columna como las demás: toca su cabecera para plegarla, y muévela u
ocúltala en **Columnas**.

Donde la pantalla es demasiado estrecha para las columnas activadas, muestra una columna cada vez y
las columnas pasan a ser pestañas en el mismo orden, cada una con el nombre de su columna y, debajo, su número. Por defecto, una tarjeta en espera
no ocupa una columna propia: su cabecera **En espera** va dentro de **En cola**. La primera pestaña
está elegida hasta que tocas otra. Una columna oculta no tiene pestaña, y la pestaña de una columna
plegada sigue mostrando sus tarjetas. Abrir una columna plegada puede dejar sin sitio a las demás:
la pantalla pasa entonces a pestañas y muestra la columna que abriste. Para volver a ver las
columnas una al lado de otra en esa pantalla, oculta columnas en **Columnas** hasta que quepan. Una
pestaña cuya columna tiene una tarjeta con retraso lleva una barra roja debajo; una columna plegada
con una tarjeta con retraso la lleva en su parte superior.

En una pantalla de cocina, abre **☰ → Estaciones**. Si tienes más de una estación a tu cargo,
elige **Pestañas** para trabajar en una cada vez o **Todo junto** para ver todo el trabajo en el
mismo tablero. En **Pestañas**, el número junto al nombre indica cuántos platos quedan por hacer.
Un punto rojo avisa de retrasos. Un punto rojo con un halo indica pedidos olvidados. El halo
parpadea salvo si tienes activada la opción de reducir el movimiento. Si hay pestañas fuera de la
pantalla, en cada extremo verás el aviso más urgente de ese lado. Los platos de las demás
estaciones a tu cargo o en seguimiento aparecen en **También en este pedido**. Los
problemas de impresión y cambios en los pedidos de tus estaciones se ven en todas las pestañas.
En **Todo junto**, cada tarjeta indica qué estación prepara esos platos. En el **Resumen** de ese tablero, los puntos junto a cada plato indican a qué estaciones corresponde el total.

En **Todo junto**, toca el nombre de la estación con la flecha hacia abajo encima del tablero y
elige **Cerrar por hoy** o **Abrir por hoy**. El número junto a cada estación abierta indica cuántos
platos quedan por hacer.

Pulsa el botón para cerrar o abrir la estación seleccionada. En **Pestañas**, el botón indica
el nombre de la estación, como **Cerrar Cocina por hoy**. Toca **Columnas** para ordenar las
columnas de esa estación. En la caja también ves cuántas tarjetas van con retraso.
En la ventana **Columnas** verás **Resumen**, **En cola + En
espera**, **En cola**, **En espera**, **Preparando** y **Listo**: las flechas suben o bajan una
columna en la lista, que es el orden en que la pantalla las muestra, y **Mostrar** la muestra o la
oculta. Al principio la pantalla muestra En cola + En espera (con la cabecera **En cola**),
Preparando y Listo. Una pantalla ancha también abre con **Resumen**. En una más estrecha puedes mostrarlo en **Columnas**. Si también muestras la columna **En cola**
por separado, busca **En cola + En espera** en la columna combinada. Una pantalla lo bastante
ancha puede mostrar **En cola** y **En espera** como dos columnas: activa las dos y desactiva
**En cola + En espera**. Mientras la pantalla tenga alguna tarjeta, una columna activada se
muestra aunque esté vacía. Dos columnas activadas que contienen las mismas tarjetas las muestran las dos: con
**En cola + En espera** y **En espera** activadas, una tarjeta en espera aparece en ambas. Cada
cambio se ve al momento; **Hecho** cierra la ventana. Este dispositivo guarda el orden, las columnas
que se muestran y las plegadas, para cada tablero, incluso después de reiniciarse la pantalla. Las
tarjetas de una columna oculta siguen contando en la fila. Con todas las columnas ocultas, la fila y
**Columnas** siguen ahí, para que puedas mostrar una de nuevo.

Cada tarjeta lleva la nota para la estación de su pedido y cualquier problema de impresión. En una
caja, una tarjeta ofrece además **Reimprimir**, y **Entregar** cuando su pedido está pagado y
pendiente de recoger; una pantalla de estación en la que nadie inicia sesión no muestra ninguno de los
dos.

Si falla una comanda de corrección de un plato, pulsa **Reimprimir** en la caja para ver qué
platos quedan en el pedido. El problema de impresión desaparece cuando la nueva comanda sale en
la misma impresora de esa estación. Si la tarjeta ya no aparece, abre **Impresoras** y pulsa
**Reimprimir** en la comanda que falló para reenviarla a su impresora original. Las comandas de
alergias que fallan aparecen en la alerta de impresión. Abre **Impresoras** y pulsa **Reimprimir**
en la comanda que falló para que las instrucciones actualizadas lleguen en papel.

Un plato desaparece de las pantallas de estación en cuanto el camarero lo marca como servido; si se
sirve solo en parte, se queda con lo que falta.

En una pantalla de cocina, abre **☰ → Estaciones** para elegir dónde trabajas. Elige **Controlar**
para las estaciones cuyos platos preparas, **Seguir** para ver platos relacionados en **También en
este pedido** u **Ocultar** para quitar una estación de esta pantalla. Por ejemplo, controla Cocina
y sigue Preparación fría para ver cómo va su parte del mismo pedido. Si solo sigues estaciones, ves
sus pedidos en la pantalla de pase de **Solo lectura**. La selección se guarda en el dispositivo.
Sin **Marca platos como listos**, puedes seguir estaciones, pero no controlarlas. Para ocultar
la última estación visible, elige primero **Seguir** o **Controlar** en otra estación.

En la pantalla de estación del punto de venta, **Sale con Parrilla y Pastelería** indica que esas
estaciones tienen platos para el pase en el mismo grupo. El ajuste **Mostrar también los platos
del pedido de otras estaciones** se aplica a las comandas y a la pantalla de estación del punto de
venta. [Haz que una estación espere al pase](kitchen-service.md#station-waits)

## Trabaja en el pase {#pass-screen}

Abre **Todas las zonas** y elige **Pase** o **Pantalla de pase** en **Cocina**. Desplázate hacia abajo para ver las columnas o toca **Columnas** para
elegir cuáles se muestran. Usa el botón de retroceso para volver a **Todas las zonas**.

Si hay platos listos para salir del pase, **Cocina** muestra cuántos quedan **por sacar**.

El pase muestra una tarjeta por cada grupo de platos que envía una mesa, en todas sus cuentas, y una
por cada pedido de mostrador. Al principio muestra las columnas **Por marchar**, **En curso** y
**Listo**, y una tarjeta avanza por ellas como sus platos. Una tarjeta cuyos platos están todos en
espera está al final de **Por marchar**, bajo una cabecera **En espera** que solo aparece mientras
haya algo en espera; si el pase muestra la columna **En espera**, también está allí. Una tarjeta
está en **Por marchar** mientras tiene platos que esperan a que este pase los marche, en **En
curso** mientras sus platos están en sus estaciones y en **Listo** cuando todos están listos.
**Resumen** está oculta hasta que la muestras en **Columnas**, y entonces va primero. No cuenta los
platos atenuados y cuenta los demás como el de la pantalla de estación, con los que están en espera o
esperan al pase debajo de la cantidad como **en espera**.

Arriba verás el [nombre corto](table-service.md#short-names) de la mesa, como **M4** o **M4+M5**
para mesas unidas. Debajo está el número de pedido. Si hay varias cuentas, cada número aparece
junto a su mesa o nombre. Una tarjeta pendiente de marchar tiene el borde discontinuo. Verás **En espera por el
camarero** hasta que la pida. Después verás **Pedido hace 1 min** en la cabecera. **Listo 3 min**
cuenta desde que el último plato quedó listo. Fíjate en el borde y en la etiqueta de minutos, que pasan de ámbar
a rojo mientras esperan los platos. Una tarjeta **Listo** con retraso también pasa a rojo. Un plato enviado
hace demasiado tiempo dice **Olvidado**. En la caja, la fila encima de las columnas cuenta las
tarjetas en rojo (**2 con retraso**). Cada plato muestra su estado y su estación, como **Preparando ·
Parrilla**. Un plato pendiente de marchar dice **En espera** cuando otro plato de la tarjeta ya se
ha enviado a preparar o está esperando al pase.

Un plato cuya [estación espera al pase](kitchen-service.md#station-waits) no se prepara hasta que
el pase lo marcha. Cuando el camarero
[pide la preparación](kitchen-service.md#request-cooking), su tarjeta pasa a **Por marchar** y el
plato dice **Esperando al pase · Parrilla**. Toca **Marchar** en la tarjeta para enviar a sus
estaciones los platos que esperan a este pase; la tarjeta pasa entonces a **En curso**. Si la mesa
ha cambiado desde la última lectura de la pantalla, no se envía nada. La pantalla dice **No se
pudo completar la acción. La pantalla se ha actualizado.**

Si un plato que espera a este pase dice **Parrilla está cerrada por hoy: este plato no se puede marchar**, **Marchar**
se desactiva para toda la tarjeta. Cambia el plato de estación desde la caja o abre Parrilla por hoy.
Un extra que va a su propia estación puede decir **Parrilla está cerrada: Marchar lo envía allí igualmente**.
Ese extra no impide marchar la tarjeta.

Nada de lo que cubre este pase se atenúa hasta que una estación que cubre espere al pase, o una de
sus tarjetas lleve un plato que cubre y que se envió a esperar al pase. Mientras sea así, sus platos
que esperan a este pase se ven enteros, y el pase atenúa los platos de sus estaciones que no esperan
y los enviados antes de que su estación empezara a esperar: dicen, por ejemplo, **Preparando · Ya en
Barra**. Un plato de una estación o zona de servicio que este pase no cubre solo aparece en una
tarjeta que también lleva un plato que este pase cubre, y, cuando se muestra, se atenúa; mientras espera a su
propio pase dice **Barra: esperando a su pase**. Los platos atenuados son solo información.

En **Perfiles de dispositivo**, elige una pantalla y sus estaciones y zonas. Todos los dispositivos
que usan ese perfil heredan estas opciones. Para una vista de pase o una pantalla de pase (solo
lectura), desactiva **Mostrar en el pase los platos de otras estaciones** para ocultar los platos
atenuados. Usa **Columnas** en el pase para elegir y ordenar sus columnas.

Al cambiar al pase, espera a que aparezca la pantalla del pase antes de tocar **Listo**.

En cada tarjeta en **En curso**, toca **Listo** para marcar como listos sus platos enviados en todas
las estaciones, también los que oculta este pase. El botón cubre toda la tarjeta, incluidos los
pedidos de mostrador y los platos sin orden del plato. Los platos en espera o esperando al pase se quedan
como están. Para usar **Marchar** y **Listo**,
[configura el perfil del dispositivo](kitchen-service.md#station-waits).

Después de tocar **Marchar**, tienes cinco segundos para tocar **Deshacer** en esa pantalla.
Si ya se ha empezado a preparar algún plato o se ha desactivado o eliminado una impresora
que recibió la comanda, la tarjeta se queda como está. Al deshacer **Marchar**, la tarjeta
vuelve a **Por marchar**. Cada impresora que recibió la comanda imprime **MARCHA ANULADA · EN ESPERA**
por cada plato, con el aviso de alergia actual, si lo hay. Los platos idénticos pueden compartir un ticket.
Si vuelves a marchar los platos, un aviso de alergia que haya cambiado puede imprimirse de nuevo.

Después de tocar **Listo**, tienes cinco segundos para tocar **Deshacer** en esa pantalla.
Cada plato vuelve a su estado anterior, también en las estaciones ocultas. Los que ya estaban
listos siguen listos. Si alguien ha servido o movido uno de los platos que acabas de marcar
como listos, toda la tarjeta se queda como está.
Un cambio en la mesa, como añadir otro grupo de platos, también puede impedir que deshagas **Listo** para un grupo.

En una caja, una tarjeta que no está en espera ofrece además **Reimprimir** por cada una de sus cuentas.

Una **Pantalla de pase** dedicada indica **Solo lectura** y abre con **Por marchar**, **En curso** y
**Listo**. Toca una cabecera para plegar esa columna durante la visita. Al volver a abrir el tablero,
verás todas las columnas de trabajo. En el perfil del dispositivo, elige **Pase** o **Pantalla de pase**.
En **Mesas**, en una pantalla estrecha, abre **Todas las zonas** y elige **Pase** o **Pantalla de
pase** en **Cocina**. En la caja, las dos vistas tienen **Columnas** y conservan la
distribución que guardaste.

Toca la cabecera de una columna para plegarla en una franja estrecha que conserva su nombre y su
número; tócala otra vez para abrirla. **Columnas**, al final de la fila encima de las columnas, lista
**Resumen**, **En espera + Por marchar**, **En espera**, **Por marchar**, **En curso** y **Listo**:
las flechas suben o bajan una columna en la lista, que es el orden en que el pase las muestra,
**Mostrar** la muestra o la oculta, y **Hecho** cierra la ventana. **En espera + Por marchar** es la
columna con la cabecera **Por marchar** en el tablero, con las tarjetas en espera al final. Una
pantalla lo bastante ancha puede mostrar **En espera** y **Por marchar** como dos columnas: activa
las dos y desactiva **En espera + Por marchar**. Una columna activada se muestra aunque esté vacía.
Dos columnas activadas que contienen las mismas tarjetas las muestran las dos: con **En espera + Por
marchar** y **Por marchar** activadas, una tarjeta por marchar aparece en ambas. Este dispositivo
guarda el orden, las columnas que se muestran y las plegadas, para cada tablero. Solo cuando las
columnas activadas no caben en la pantalla, el pase las muestra como secciones de una sola lista, en
el mismo orden; una sección se pliega tocando su cabecera.

## Cambiar el tamaño del texto o consultar la ayuda en una pantalla de cocina {#kitchen-help}

Para leer la pantalla desde más lejos, abre **☰ → Tamaño del texto** y elige **Grande** o
**Muy grande**. Elige **Normal** para volver al tamaño inicial. El dispositivo conserva el tamaño
cuando cambias de pantalla.

En **Estación** o **Pase**, abre **☰ → Tú**, elige tu nombre e introduce tu PIN. Puedes consultar
tu horario, cambiar tu PIN, idioma o teléfono y, si tu local usa el fichaje, fichar o consultar tus
horas. Tu idioma se aplica dentro de **Tú**. La pantalla de cocina conserva su idioma.
Pulsa **Listo** para volver. La ventana se cierra tras 30 segundos de inactividad.
**Pantalla de pase** no ofrece **Tú**.

En una pantalla de cocina, abre **☰** al final de la fila superior. Usa **Idioma** o **Tema** para
cambiar la presentación, o toca **Ayuda** para activarla. Aparecen marcas **?** en la primera
tarjeta, donde se ofrece **Columnas**, en **Cambios en los pedidos** mientras haya cambios por leer, y junto a **Estaciones a mi cargo** en el panel **Estaciones** cuando puedes elegir la vista. En el pase aparecen también en el primer **Listo**. Toca una marca para leer una nota breve sobre esa parte; algunas notas enlazan
con esta guía. El resto de la pantalla funciona como siempre mientras la ayuda está activa.

Si la pantalla de cocina muestra un aviso en lugar del tablero, **Ayuda** es el signo de
interrogación dentro de un círculo en la esquina.

La ayuda se desactiva sola dos minutos después de la última vez que se tocó la pantalla, y una
página de la guía abierta desde una nota se cierra con ella. Toca **Ayuda** otra vez para desactivarla
antes. Las pantallas **Estaciones** y **Pase** de una caja muestran las marcas del tablero. Allí, la ayuda
se desactiva cuando la caja se bloquea.

## Los platos iguales comparten fila {#identical-dishes}

Cuando llegan dos hamburguesas a la estación y siguen siendo iguales, ves una sola fila con
**2 × Hamburguesa** en la pantalla de estación y en el pase. Usa el botón de esa fila en la estación
para empezar o terminar las dos raciones. Los platos con extras, notas o fases distintas aparecen en filas
separadas.

Usa **Platos iguales en una comanda de estación** para imprimir una línea de 2 o dos líneas de 1.
El ajuste también se aplica a los tickets de anulación de **Cerrar mesa**. La lista **También en
este pedido** y las correcciones como **EN ESPERA CAMBIADO** imprimen juntos los platos iguales.
Los platos al peso siempre se imprimen uno a uno.

## Un plato enviado tras los últimos pedidos {#after-period}

Para elegir cuándo recibe cada estación sus últimos pedidos de un periodo, abre [Periodos](opening-hours.md#periods). En **Estaciones de preparación**, abre **Rutas**, elige una celda y pulsa **Otra estación a ciertas horas**. Después, usa **Resto del día y tras últimos pedidos** para elegir la estación fuera de los periodos de la lista.

En la caja, un plato sin enviar cuyo periodo acabó antes en el mismo día de servicio muestra un
signo de aviso y **Ha terminado Almuerzo**. Un plato cuya estación ya no admite pedidos muestra
**Cocina: no admite pedidos**, con el nombre de la estación.

Cuando envías el pedido de una mesa con platos marcados, **Cocina cerrada** los agrupa en una
lista que incluye las bebidas de la barra. En el mostrador se usa la misma lista.

En una mesa, responde a la pregunta sobre alergias si aparece.
Si la cocina o la barra ha dado el visto bueno, pulsa **Enviar de todos modos** y luego **Enviar**.
**Quitar estos 3** quita las tres raciones. En una mesa, el resto queda sin enviar.
En el mostrador, la caja vuelve a comprobar los platos que quedan.
**Cancelar** deja el pedido tal como estaba.

Si el servidor detecta el cierre antes de que la caja marque el plato, otra ventana indica la
estación, por ejemplo **Cocina dejó de admitir pedidos a las 14:45**. También puedes ver esta
ventana al cobrar, enviar o aparcar un pedido en el mostrador.

- **Cancelar** cierra la ventana sin cambiar nada.
- **Quitarlo**, o **Quitarlos** si son varios platos, los quita del pedido.
- **Enviar el resto** solo aparece cuando envías el Nuevo pedido de una mesa que también tiene
  platos que no preguntan. Envía esos y deja los platos de la lista en el Nuevo pedido.
- **Cocina acepta — enviar todo** sigue adelante con todos los platos. Al aparcar, el botón dice
  **Cocina acepta — guardar**.

Cuando preguntan platos de varias estaciones, cada estación tiene su propio título y su lista, y el
botón dice **Las estaciones aceptan — enviar todo**. Un plato que no prepara ninguna estación
aparece bajo su periodo, por ejemplo **Ha terminado Almuerzo**.

Un plato guardado antes de los últimos pedidos en un pedido aparcado del mostrador pregunta lo mismo
cuando haces el pedido más tarde; **Cocina acepta — enviar** lo envía y **No enviarlos** lo deja
sin enviar. Un extra añadido a un plato aparcado después de los últimos pedidos pregunta lo mismo
cuando haces el pedido, aunque la estación ya aceptara el plato.

Añadir un extra a un plato ya enviado después de que su estación deje de admitir pedidos abre la
misma ventana: **Cocina acepta — enviar** añade el extra y **No añadirlos** deja el plato como
estaba.

Si la caja dice **La estación de un plato ya no admite pedidos.** sin mostrar una lista, revisa el
pedido y quita esos platos antes de volver a enviarlo.

Un plato que también vende el periodo en curso no se marca y se envía como siempre. Un plato que
se añadió en un día de servicio anterior y nunca se aparcó ni se envió muestra **Ahora no está a la
venta** y no se puede enviar: en una mesa, **Quitar** lo quita y **Dejar** lo deja en el pedido sin
enviar, y en el mostrador solo puedes cobrar cuando lo has quitado.

Un plato enviado tras los últimos pedidos, una vez que la estación lo ha aceptado, lleva una marca.
En su comanda de estación, una línea encima dice `** TRAS LOS ÚLTIMOS PEDIDOS — ACEPTADO **`. En
la pantalla de estación, la tarjeta muestra **Tras los últimos pedidos — aceptado** encima del
plato. Un plato enviado sin preguntar a nadie, por ejemplo al cobrar una cuenta guardada del
mostrador o al pasar una cuenta a una mesa, lleva la marca sin «aceptado»:
`** TRAS LOS ÚLTIMOS PEDIDOS **` y **Tras los últimos pedidos**. En el papel, una línea separadora termina ese bloque antes del siguiente plato sin marca; un
nuevo encabezado de grupo o estación también lo termina.

Cada departamento fija si enviar un plato así necesita un encargado, o el PIN de un encargado,
con **PIN de encargado para enviar tras los últimos pedidos** en **Orden de platos y estaciones**, en su pestaña
**Datos** del panel. Desactivado, quien puede enviar lo confirma con la estación. Si está activado y
quien envía no es encargado, la caja pide el PIN de un encargado tras el botón de aceptar.

## Pide la preparación desde la caja {#request-cooking}

En un local nuevo en España, Bebidas, Pica pica, Entradas y Café se marchan al momento por
defecto. Platos principales y Postres quedan en espera para más tarde. Elige el orden de plato de
cada producto y organiza los platos nuevos de la mesa antes de enviarlos. En el mostrador, el envío marcha todos los platos juntos.

Pide los platos en espera desde el pedido de la mesa. Las colas de las estaciones y el pase muestran
los órdenes de plato y los grupos en espera sin botón Marchar. En las colas de las estaciones, los platos
en espera no tienen botón para avanzarlos. En el pase, una tarjeta con todos sus platos en espera está bajo
**En espera** al final de **Por marchar**, o en **En espera** si el pase muestra esa columna. En la
pantalla del pedido de la mesa, un plato dice **En el pase** mientras él, o uno de sus extras,
espera a que el pase lo marche.
Una vez enviados a preparar, puedes avanzar los platos hasta Listo en su estación. Un plato cuya
[estación espera al pase](kitchen-service.md#station-waits) va en cambio a la columna
**Por marchar** del pase: consulta
[Trabaja en el pase](kitchen-service.md#pass-screen).
Si el servidor no tiene espacio en disco, no se puede avanzar un plato. La estación dice
**No se ha guardado: el servidor no tiene espacio en disco. Avisa al encargado.** y el plato se
queda donde estaba.

Confirma las instrucciones de alergia en la ventana de alergias de la mesa antes de pedir la
preparación. En una estación o en el pase, lee la copia que acompaña a cada plato. Las pantallas de estación
no abren el editor de alergias de la mesa. En la estación, confirma las correcciones.

Cuando toca marchar los platos de un grupo en espera, en **Mesas** ves el nombre del orden de platos,
por ejemplo **Marchar platos principales**. Abre el pedido de la mesa y toca **Marchar** para enviar
el grupo a cocina o **Posponer 5 min** para volver más tarde. Fija el tiempo del aviso en **Orden
de platos**, en el panel. Elige **Dejar · avisar en cuanto se sirva lo anterior** para recibir el
aviso enseguida o **Dejar · sin aviso** para desactivarlo.

## Haz que una estación espere al pase {#station-waits}

Para que el pase decida cuándo se preparan los platos de una estación, edítala en **Estaciones de
preparación** y activa **En espera en el pase**. La lista de estaciones muestra entonces
**En espera en el pase** como **Sí** para ella. Cuando el camarero pide después la preparación, los
platos de la estación van a la columna **Por marchar** del pase, y esperan en la pantalla de la
estación hasta que el pase los marcha. Activarlo o desactivarlo solo decide adónde van los platos
que se piden después; un plato ya pedido se queda donde está. Una exportación de la configuración
incluye el ajuste.

Un plato que espera al pase y cambia a una estación que no espera, a mano o al cerrar su estación
por hoy, se empieza allí enseguida, y su comanda dice **Viene de Parrilla**. Si cambia a otra
estación que espera, sigue esperando.

Un plato que no espera al pase se empieza enseguida. Si su grupo tiene también platos para el pase,
esperándolo o ya marchados por él y sin servir, la comanda del plato y su tarjeta en la pantalla de estación
del punto de venta dicen **Sale con** y los nombres de las estaciones de esos platos, por ejemplo **Sale
con Parrilla y Pastelería**: sácalo con esos platos, no por separado. Un
ticket anticipado de espera nunca lo dice. Una comanda lo dice según estén las cosas al imprimirse;
una reimpresión lo vuelve a comprobar.

Solo una vista de pase cuyo dispositivo puede pulsar **Marchar** envía los platos. Para los
platos de una estación en una zona de servicio, hacen falta las dos cosas:

- En **Perfiles de dispositivo**, elige **Pase** e incluye la estación y la zona en sus listas.
  Activa **Marca los pedidos como listos y marcha los grupos de platos que esperan al pase**.
  En una caja, activa también **Marca platos como listos**. Si un perfil de dispositivo TPV tiene un
  departamento, incluye la zona también en **Dónde atiende**.
- En **Dispositivos**, habilita el dispositivo y elige ese perfil. El dispositivo hereda su pantalla,
  estaciones y zonas. Un plato cuyo pedido no tiene zona de servicio necesita una vista de pase
  con todas las zonas.

Puedes guardar una estación que espera al pase aunque ningún pase la cubra. Hasta que
alguno la cubra, **Estaciones de preparación** lo dice encima de sus pestañas, zona por zona, por
ejemplo: **Nadie marcha los platos de Parrilla en Terraza: ningún pase los cubre allí.
Configura uno en Dispositivos.** Si el local tiene más de una zona, una estación que ningún
pase cubre en ninguna de ellas recibe una sola línea: **Ningún pase
cubre Parrilla en ninguna zona. Configura uno en Dispositivos.** El aviso también nombra una
estación con platos que ya esperan al pase sin nada que los marche, aunque la estación ya no
espere. Vuelve a comprobarlo cuando cambian las estaciones, las zonas, los dispositivos o los
perfiles, y cada minuto.

## Eliminar una estación de preparación {#delete-prep-station}

Elige **Eliminar** en el menú de la estación. Abre cada cambio de estación para ver a qué productos
y zonas afecta. La lista solo muestra las estaciones habituales. Antes de confirmar, revisa qué
ajustes se quitarán. Usa los enlaces de **Antes de poder eliminarla** para cambiar la ruta o el
perfil del dispositivo. Termina los platos que sigan pendientes o en preparación y vuelve a intentarlo.

## Elige el idioma del papel de estación {#paper-language}

Para cambiar los encabezados de las comandas de estación y los comprobantes del número de
recogida, abre **Ajustes del local → Idiomas** y elige **Editar**. Cambia el **Idioma principal**
y revisa **Al guardar** para ver qué idioma usarán las comandas. Usan el idioma principal si es
inglés, español, catalán, valenciano, gallego o euskera. Con otro idioma principal, las comandas
salen en inglés. Para editar los nombres de los platos, abre **Productos y cartas → Traducciones**.

La siguiente comanda, corrección o reimpresión usa el idioma que has guardado. Una reimpresión
conserva los nombres de los platos, las notas y los datos de alergias originales, con los avisos
en el idioma de la comanda. Para repetir un trabajo fallido con su texto original, reenvíalo.

## Elige adónde van los platos sin ruta {#default-station}

En **Estaciones de preparación**, abre **Rutas** y selecciona la primera celda de la tabla,
**Todas las categorías, Todas las zonas**. Elige adónde van los platos sin ruta y pulsa **Guardar**.
Si aparece una revisión, comprueba qué platos cambian de estación y pulsa **Confirmar**. Para eliminar la estación
predeterminada, elige antes otra aquí.

Los nombres en negrita muestran las estaciones elegidas en esa celda. Las celdas más claras siguen
otra elección. Abre una celda para ver de dónde viene su elección o para elegir otra estación.
Para abrir una celda en otra pestaña, mantén pulsada la tecla Ctrl (Cmd en Mac) y haz clic en ella.

En **Estaciones**, pulsa una fila para editar sus ajustes. Sigue un nombre en **Se muestra en**
para editar ese dispositivo. Si la estación no es la predeterminada, abre **Cuando está cerrada**.
En **Al cerrar por hoy, enviar sus platos a**, elige la estación que se ofrece primero al cerrar
esta por hoy, o deja **Preguntar cada vez**.
