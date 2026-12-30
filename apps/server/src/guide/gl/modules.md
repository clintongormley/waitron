# Módulos

## Configura un provedor de pagamentos con tarxeta {#set-up}

Abre **Módulos** en Sistema para configurar un provedor de pagamentos con tarxeta.

Escolle a fila do provedor ou a frecha ›. Se a fila ten menú, tamén podes escoller **Configura**.
Introduce as credenciais e escolle **Garda**. Con **Cancela** descartas os cambios.
Para non perder o sitio na lista, abre a ligazón do provedor noutra lapela. Tamén podes copiar
a ligazón da fila ou da acción **Configura**. Consulta o estado de cada lector en
[Lectores de tarxetas](card-readers.md#offline-unknown). Para os pagamentos sen rematar,
abre **Comproba os pagamentos con tarxeta** en **Vendas e impostos**.

Os filtros **Activado**, **Desactivado** e **Todos** amosan o estado do módulo con independencia
da súa configuración. **Engade un módulo** amosa os módulos desactivados na mesma lista.
Escolle **Todas as categorías** para ver todos os módulos opcionais.

## Ofrece propinas {#payment-settings}

Se configuraches o local desde cero con Pagamentos activado, as propinas están activadas,
tamén en Demostración. Para cambialo, abre **Axustes do local → Local** e busca **Pagamentos**.
Cambia **Ofrece propinas no punto de venda** e escolle **Garda**. Coas propinas activadas,
introduce ata tres porcentaxes en **Propinas suxeridas**. As iniciais son 5 %, 10 % e 15 %.
Para ofrecer menos, deixa campos baleiros, pero indica polo menos unha porcentaxe.
O cliente tamén pode escoller **Outro importe**. Se desactivas as propinas, as porcentaxes
quedan gardadas para a próxima vez.

Tras a primeira fichaxe, escolle **Quen recibe as propinas** aínda que non as ofrezas na caixa.
Se tes varios departamentos, ábreos un por un. Escolle **Cada camareiro, as súas** ou **Repártense**.
Para repartilas, escolle **Por horas** ou **A partes iguais**. En ambos os casos, selecciona
**Quen participa**. Mentres non cambies a lista nin a repartición, podes corrixir só a data de inicio.
Cando cambias a lista ou a repartición, **Aplícase desde** amosa o día de negocio actual. Podes escoller un día
anterior. Só os cambios se aplican desde ese día. Preme **Garda**.

## Desconecta un provedor de pagamentos con tarxeta {#disconnect-provider}

Para borrar as credenciais gardadas, escolle **Desconecta** no menú da fila do provedor
en Módulos e confirma en **Queres desconectar este provedor?**. Primeiro elimina os seus
lectores en [Lectores de tarxetas](card-readers.md#remove). Non podes desconectar un provedor
con lectores activados.

## Activa ou desactiva un provedor de pagamentos con tarxeta {#provider-state}

Como administrador, escolle **Desactiva** no menú da fila do provedor e confirma.
Primeiro elimina os seus lectores en [Lectores de tarxetas](card-readers.md#remove).
Se non podes desactivalo, a mensaxe indica que lectores seguen activos e inclúe unha ligazón
á páxina. Ao desactivalo, consérvanse as credenciais para pagamentos e devolucións anteriores.

Para volver engadir lectores, escolle **Desactivado** ou **Todos**, preme **Activa** e confirma.
**Configurado** indica se as credenciais están gardadas, independentemente de **Activado**.

## Activa ou desactiva Reservas {#bookings-state}

Como administrador, escolle **Desactiva** ou **Activa** no menú da fila de Reservas e confirma.
**Á espera do reinicio** indica que o cambio quedou gardado. Abre **Estado do servidor → Servidor**
en Sistema e escolle **Reinicia o servidor** cando poidas interromper o servizo.
Os puntos de venda volven conectarse. Comproba e repite os envíos ás estacións que interrompese
o reinicio. As reservas gardadas consérvanse neste servidor aínda que desactives Reservas.

Se o servidor principal falla varias veces ao iniciar, a súa páxina pode ofrecer
**Inicia sen reservas**. Abre a páxina no enderezo seguro, escolle esa opción, introduce o contrasinal
dunha conta de administración activa e escolle **Desactiva Reservas e volve iniciar**, ou **Detén** para
deixalo como está.
Un administrador sen contrasinal non pode usar esta opción de recuperación.

## Rexistra o pagamento dunha reserva {#booking-payment-record}

Se unha empresa paga a reserva antes do día reservado, rexistra o pagamento
na reserva. Waitron emite decontado o tícket ou a factura completa da empresa e imprímeo ou
envíao por correo, segundo escollas. O día da reserva, o persoal engade
o pagamento á conta da mesa para non cobralo outra vez
([Usa o pagamento dunha reserva nunha conta](table-service.md#booking-payment)).
Precisas **Xestiona reservas**, que as persoas responsables teñen por defecto.

En **Reservas**, busca a reserva e escolle **Rexistra un pagamento…** (no menú da fila nun móbil).
Podes rexistralo mentres a reserva figure como **Reservada**. Introduce o **Importe** e,
en **Data de cobramento**, o día en que recibiches os cartos, que non pode ser posterior a hoxe.

En **Método de pagamento**, escolle **Efectivo** e o caixón no que gardaches o efectivo. Waitron ábreo se recibiches o pagamento hoxe. Para unha transferencia ou se gardaches o efectivo noutro sitio, escolle **Fóra de Waitron**. O reconto de caixa non cambia. Podes engadir a referencia da transferencia en **Nota**. Os cartos cobrados cun datáfono independente rexístranse como **Fóra de Waitron**.

Escolle **Imprime o tícket** e unha **Impresora de tíckets**, ou **Envía por correo** e introduce
o enderezo. A lista ábrese coa impresora do propio local se hai unha escollida
([Impresoras do local](printers.md#venue-printers)). Para unha factura completa, escolle
**Usa unha factura completa**, indica o nome, o número fiscal, o enderezo e o país da empresa
e escolle **Imprime a factura** ou **Envía a factura**. Despois escolle **Rexistra o pagamento**.

Se o tícket non se pode imprimir nin enviar por correo, podes rexistrar o pagamento igualmente
e o panel amosa un aviso para o tícket
([Imprimir desde Pedidos no panel de control](table-service.md#dashboard-documents)).
**Usa unha factura completa** só aparece cando a factura se pode imprimir ou enviar por correo.

O tícket ou a factura leva a data do rexistro e unha liña coa data da reserva e o número
de comensais. Aplícase o tipo de IVE do consumo no local do día en que chegaron os cartos.
Se chegaron un día anterior, o rexistro enviado á Axencia Tributaria indica ese día como data
da operación. Se cambias a reserva de día, a liña conserva a data que tiña ao rexistrar
o pagamento. Rexéitase un tícket que supere o límite da factura simplificada.
Mentres o servidor agarda a confirmación da hora, non se rexistra nada.

Na reserva ves o número de factura, o importe, o método de pagamento e a data de cada **Pagamento a conta**. Cando deixa de
estar pendente, tamén ves se o restaurante quedou cos cartos, se os devolveu desde un caixón ou fóra de Waitron ou se se
engadiron a unha conta, coa parte devolta desde alí, por exemplo **8,00 € devoltos en efectivo** ou
**8,00 € devoltos fóra de Waitron**. Se tes acceso
a **Facturas**, abre o número para ver o documento sobre a lista da data de emisión. Podes abrilo
noutra lapela para non perder o sitio en **Reservas**.

Escolle **Correo electrónico** para enviar o tícket ou a factura ao enderezo que introduzas.
Nun móbil, escolle o documento polo número no menú da fila da reserva.
Se falta o correo de contacto e podes cambiar os axustes do local, escolle **Vai a Tíckets** para engadilo.

Se a comprobación diaria detecta unha devolución á tarxeta, a reserva amósaa por separado. Só podes quedar co saldo ou devolvelo. Se xa se devolveu todo, podes cancelar a reserva ou indicar que o cliente non se presentou sen escoller que facer co pagamento.

Nunha reserva **Completada**, **Cancelada** ou **Non se presentou**, escolle **Emitir tícket corrixido…** ou **Emitir factura corrixida…** para un pagamento devolto integramente á tarxeta. Así corrixes o documento sen devolver máis cartos. No móbil, abre o menú da fila da reserva. Precisas **Xestiona reservas** e **Emite tíckets e facturas rectificativas**.

Se aínda quedan cartos por conservar ou devolver na reserva, tanto **Non se presentou**
como **Cancela** abren unha xanela co importe que pagou o cliente. Escolle **Quedar con**
o importe para conservar os cartos ou **Devolver…** para escoller de onde saen os cartos.
Nos dous casos, Waitron rectifica o tícket ou a factura do pagamento para deixar
o importe a cero. **Atrás** pecha a xanela e deixa a reserva como estaba. Nun móbil,
**Cancela** é **Cancela a reserva**, no menú da fila da reserva.

Nese caso, **Non se presentou** e **Cancela** requiren **Emite tíckets e facturas rectificativas**
ademais de **Xestiona reservas**. Se che faltan permisos, a xanela indícao e conserva as opcións.
Volve escoller unha para iniciar sesión como alguén que os teña. Waitron aplicará esa opción.

Se unha devolución á tarxeta indica **Aínda sen resposta**, escolle **Comproba de novo** nese pagamento. Se as devolucións en curso cobren todo o saldo, **Cancela** ou **Non se presentou** libera a mesa sen repetir a devolución. Se a devolución é parcial, agarda a resposta antes de decidir que facer co saldo.

Cada pagamento pendente ten a opción **Devolver…**, sexa cal sexa o estado da reserva.
Nun móbil, está no menú da fila da reserva, por exemplo **Devolver o pagamento a conta de 40,00 €…**.
Ábrese unha xanela que indica canto tes que devolverlle ao cliente. Devolves todo o que queda. Waitron rectifica o tícket ou a factura do pagamento para deixar o importe a cero. Para usar **Devolver…**
precisas **Xestiona reservas** e **Emite tíckets e facturas rectificativas**.

Para ambas as devolucións tamén precisas **Fai devolucións en efectivo**. Comproba o método antes de confirmar.
Escolle **Efectivo** e o caixón do que sacas os cartos. Se xa os devolviches por outro medio,
escolle **Fóra de Waitron**. Podes engadir unha referencia en **Nota**.

Para devolver á tarxeta orixinal un pagamento cobrado no lector de Waitron, escolle a tarxeta. Se hai varios pagamentos pendentes, usa **Devolver…** en cada un. O tícket ou a factura rectifícase cando o provedor da tarxeta confirma a devolución. **Comproba de novo** tamén precisa **Fai devolucións en efectivo**; nun móbil, está no menú da fila da reserva.

A rectificación envíase ao mesmo enderezo que o orixinal. Se non se enviou por correo,
imprímese na impresora de tíckets do local para un tícket ou na de facturas para unha factura
completa ([Impresoras do local](printers.md#venue-printers)). Se non se pode enviar nin imprimir
así, queda sen enviar e o panel amosa un aviso. En **Contas** no punto de venda podes imprimila
ou enviala por correo
([Contas](table-service.md#find-a-bill)).

En **Descarga para a asesoría (XLSX)**, en **Vendas e cobramentos**, mira a fila da rectificación
en vez da do orixinal. Os títulos das columnas dependen do idioma do local.

- O que conservaches, sen o IVE, figura en **Retido como indemnización (EUR)** en galego,
  **Retenido como indemnización (EUR)** en castelán
  ou **Kept as compensation (EUR)** en inglés.
- O IVE dese importe figura en **IVE que o cliente podería reclamar (EUR)**,
  **IVA que el cliente podría reclamar (EUR)** ou
  **VAT the customer could ask back (EUR)**.
- O que devolviches figura en **Devolto ao cliente (EUR)**, **Devuelto al cliente (EUR)**
  ou **Refunded to the customer (EUR)**.

Cando unha conta usa o pagamento dunha reserva **Reservada** ou **Sentada** e a reserva
non ten ningún outro pagamento pendente, pasa automaticamente a **Completada**.

## Activa ou desactiva Pagamentos ou a normativa laboral española {#module-state}

Como administrador, escolle **Desactiva** ou **Activa** no menú da fila do módulo e confirma.
**Á espera do reinicio** indica que a elección quedou gardada. Abre **Estado do servidor → Servidor**
en Sistema e escolle **Reinicia o servidor** cando poidas interromper o servizo.
Comproba e repite os envíos ás estacións que interrompese o reinicio.

Antes de desactivar Pagamentos, elimina os lectores de cada provedor de tarxetas e desactiva
todos os provedores. Tras o reinicio podes seguir cobrando en efectivo e anotando os pagamentos
con tarxeta feitos noutro datáfono. Seguen dispoñibles os pagamentos anteriores, as devolucións
e as comprobacións de pagamentos. Para volver engadir lectores, activa Pagamentos,
reinicia o servidor e activa o provedor.

Coa normativa laboral española desactivada podes seguir planificando quendas e rexistrando
a xornada. As comprobacións da normativa española e a exportación do rexistro horario para España
non estarán dispoñibles ata que actives o módulo e reinicies o servidor. A descarga de datos
persoais conserva as fichaxes en `clock-entries.json`. Mentres o módulo estea desactivado,
omite os ficheiros `time-record.pdf` e `time-record.xlsx` en formato español.

## Comproba as devolucións de pedidos abandonados {#abandoned-refunds}

Se un cliente marcha despois dun cobramento con SumUp, abre **Comproba os pagamentos con tarxeta**
en **Vendas e impostos** e revisa **Devolucións de pedidos abandonados**.
Waitron tenta devolver o importe íntegro unha soa vez se SumUp identifica o pagamento como teu,
o importe coincide e non consta ningunha devolución. Se cobraches no lector fóra de Waitron,
o pagamento queda para que o comprobes.

**Devolución confirmada** indica que en SumUp consta a devolución íntegra. Se non hai confirmación,
comproba en SumUp a data do cobramento, a referencia e o importe antes de facer alí a devolución
para non devolver os cartos dúas veces. Revisa esta lista aínda que siga aberto un aviso
de pagamento anterior en Alertas.

## Resolve un pagamento con tarxeta retido {#resolve-held-payment}

En **Vendas e impostos**, abre **Comproba os pagamentos con tarxeta** e busca o pagamento en
**Pagamentos retidos: liquidados por outro importe**. Usa o número do pedido e o nome da conta
para localizalo. Para unha entrega pagada que xa se entregou ou cuxa mesa se eliminou,
busca o lugar rexistrado. Comproba no panel do provedor canto se lle cobrou ao cliente
e canto conservas.

- **Devolveuse.** Devolve o importe retido no panel do provedor e confirma alí a devolución.
- **Anotouse nunha conta.** Volve marcar os pratos nunha conta nova nun punto de venda
  cuxo perfil permita cobrar noutro datáfono. Para rexistrar o cobramento existente,
  escolle **Tarxeta** ou **Outro datáfono**. Escolle **Pagado fóra de Waitron** se aparece.
  Aplica o importe que o provedor confirme que conservas, ata o total debido.
  Deixa pendente o saldo sen pagar ou cóbrao á parte. Se sobra algo, compróbao co provedor
  antes de rexistrar o resultado. Non volvas cobrar na tarxeta.

No pagamento retido, escolle **Rexistra o resultado** e indica o que fixeches.
Engade unha nota se che resulta útil, introduce o PIN de responsable e escolle **Rexistra**.
