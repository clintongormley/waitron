# Facturas

Cando a Axencia Tributaria che pida ver as facturas do local, amósaas en **Facturas**, dentro de
**Vendas e impostos**.

## Amosa as facturas coa túa conta {#show-invoices}

Inicia sesión coa túa conta e abre **Facturas**. Precisas un rol de acceso que inclúa
**Consulta facturas para a Axencia Tributaria**. No local funciona sen internet.

A lista ábrese con **Emisión: Este mes**. Abre o filtro para escoller **Mes pasado** ou
**Desde / Ata** e indicar as dúas datas de emisión. Usa **Busca** para atopar unha factura
polo número, polo nome do cliente ou polo seu NIF.

Abre **Filtros** para limitar a lista por **Importe**, **Tipo de IVE**, **Tipo de factura**
ou **Operación**. O importe pode coincidir co total, coa base ou coa cota do IVE. Usa
**Operación** para filtrar pola data da venda. En **Desde / Ata** podes indicar só unha das
dúas datas de operación. Escolle **Calquera data** para quitar ese filtro. **Borra todos os filtros**
quita os filtros do panel e conserva as datas de emisión e a busca.

En **Emitida** ves cando se emitiu a factura no fuso horario do local, por exemplo,
**Hoxe 21:30**. Unha factura anulada segue na lista coa data de anulación, por exemplo, **Onte**.

Escolle a fila da factura ou a frecha › para ver as páxinas. Mantén premida a tecla Ctrl
(Cmd nun Mac) e fai clic para abrir a vista previa nunha lapela nova. Podes copiar o enderezo
para volver abrir a mesma factura máis tarde. Escolle **Descarga o PDF** para gardar unha copia
ou **Imprime…** se a xanela ofrece esa opción. Se a factura se emitiu a partir dun tícket,
verás o número do tícket. Se ao final da lista aparece **Amosa máis facturas**, escolle esa
opción para ver o resto.

Para entregar un mes enteiro, escolle **Descarga** enriba da lista. O botón indica o mes da
primeira data do intervalo de **Emisión**. O servidor prepara un ficheiro cunha copia de cada
factura emitida ese mes e unha folla de cálculo con todas elas. O ficheiro descargarase
automaticamente cando estea listo. Mentres tanto podes usar outras páxinas do panel, pero déixao
aberto. Se a descarga non comeza, un aviso ofrécecha. O ficheiro queda entón no servidor durante
unha hora.

Se o servidor non pode preparar o ficheiro, verás o motivo baixo a ligazón á guía en Facturas.
Se desprazas a páxina ata ocultar o motivo ou abres outra páxina, veralo nun aviso flotante.

## Dálle unha conta propia a quen faga a inspección {#inspector-sign-in}

Se configuraches o [correo electrónico](email.md#set-up) do servidor, podes darlle unha conta
propia a quen faga a inspección. O primeiro contrasinal chégalle por correo electrónico.

- En **Roles de acceso**, crea un rol só co permiso **Consulta facturas para a Axencia Tributaria**.
  Con ese único rol, a persoa só ve **Facturas** e a súa **Configuración da conta**.
- En **Usuarios**, engade a persoa co seu enderezo de correo e ese rol. Waitron envíalle unha
  invitación por correo. Consulta [Acceso á conta](staff.md#account-access).
- Pode iniciar sesión no local ou, se están activados [Acceso remoto e Panel fóra do restaurante](servers.md#remote-access), desde fóra.
- Pode escoller **Descarga** enriba da lista para preparar unha copia de cada factura do mes
  e unha folla de cálculo con todas elas. O ficheiro descargarase
  automaticamente cando estea listo.
- Cando remate a visita, desactiva a conta en **Usuarios**.

## Declaración do IVE e correccións {#vat-return}

En **Vendas e impostos**, **Declaración do IVE (modelo 303)** prepara o ficheiro que presentas
na AEAT para un mes ou un trimestre. Escolle **Exercicio**, **Período** e **Tipo de declaración**
e despois **Descarga o ficheiro**. Desde aquí non se envía nada á AEAT.

Nas vendas, o ficheiro só conta o IVE que corresponde ao período e que se rexistrou como moi
tarde o último día dese período. Se rexistras unha corrección, unha anulación ou un tícket
atrasado despois de rematar o período, as cifras de vendas dese período non cambian.
O cambio aparece nas correccións do período en que o rexistraches.

Antes de presentar a declaración, escolle tamén **Descarga as correccións (XLSX)** para o mesmo
período e entrégalle os dous ficheiros á túa asesoría. As dúas primeiras follas recollen o que
se rexistrou no período e corresponde a períodos anteriores.

- O **Resumo** indica a base impoñible e o IVE de cada período anterior, o tipo de IVE e se
  se trata dunha redución ou dun aumento.
- En **Correccións** hai unha liña por factura, tipo de corrección e tipo de IVE. Verás a data
  da corrección, o tipo (**Rectificativa**, **Anulación**, **Cambio de data (saída)**,
  **Cambio de data (entrada)** ou **Emitida despois do período da venda**), o número da factura,
  a factura que corrixe e o período ao que corresponde.

En **Invitacións** ves que pratos e contas enteiras ofreceches de balde ou rebaixaches ata
cero nas contas abertas no período. Cada fila corresponde a un prato ou a unha conta enteira
e amosa o **Número de factura**, o **Prezo de carta (EUR)** e o **Custo estimado (EUR)**.
Só conta o que queda na conta. Se retiras un prato, non aparece. O custo estimado é o prezo de
carta sen IVE menos a marxe estimada do departamento. Se o departamento non ten marxe, queda en branco.

A folla **Tipos de IVE erróneos** recolle as vendas para levar que se cobraron cun tipo que
despois se [marcou como erróneo](products.md#vat). Verás canto IVE se pagou de menos ou de máis
en cada venda.

Para indicar a marxe, abre o departamento en **Departamentos** e cobre **Marxe estimada**
na lapela **Detalles**. É o que queda do prezo sen IVE tras descontar os ingredientes e a
preparación, incluído o tempo do persoal. Serve para valorar o que ofreces de balde. A folla de cálculo
usa as marxes gardadas no momento da descarga. Se cambias unha marxe, tamén cambian as estimacións
de períodos anteriores.
