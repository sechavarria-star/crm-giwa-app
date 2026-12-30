# crm-giwa-app · CRM GIWA {IA}, fase 3

La app nueva del CRM: una sola página en GitHub Pages que lee y escribe directo en
Supabase. Reemplaza, pantalla por pantalla, al Apps Script de `crm.giwa-ia.com`.
El plan completo está en el doc «CRM GIWA · Plan Fase 3».

Idioma: español rioplatense, informal. Respuestas cortas.

## Dónde está cada cosa

- **Datos:** Supabase **Giwa_Database** (`ofhiogczijhzkuqdjwvz`), schema **`crm_giwa`**.
  Ese proyecto tiene datos de otros clientes (`ko`, `ypf`, `byd`…): nunca tocar otro schema.
- **Cambios de la base:** un archivo nuevo en `supabase/migrations/` por cada cambio.
  Todo objeto se crea como `crm_giwa_dev` (`set role crm_giwa_dev;` al principio), así
  después lo puede cambiar Vicky con su usuario `vicky_crm`.
- **La lógica de plata vive en SQL** (vistas y funciones). El navegador no calcula
  importes: muestra lo que devuelve una vista. Un número, una vista.
- **Diseño:** fuente de verdad `GIWA_identidad_visual.md`. Colores, tipografías y tamaños en
  `css/tokens.css` (único archivo con hexadecimales); componentes C1–C16 en
  `css/componentes.css` + `js/ui.js`. `estilos.css` y `app.css` sólo leen tokens.
- **Vistas:** `js/vistas/<modulo>.js` define `VISTAS['<modulo>']`; en `js/app.js` se marca
  el módulo `listo:true`. Lo que no está listo abre el CRM actual.
- **Apps Script** (Drive, carpeta «GIWA - CRM/CODE CRM»): queda para Drive y Gmail (`Puente.js`).
- **Gemini, sólo en la base:** una clave, la de Configuración › Integraciones (`crm_giwa.secretos`), que no sale de la base.
  `_gemini_pedir` llama con pg_net al modelo de `cot_config.gemini_modelo` (`gemini-3.5-flash-lite`); la pantalla pide
  (`factura_leer_pedir`, `cot_interpretar_pedir`, `mercado_gemini_pedir`, `enl_buscar`) y espera con `geminiBase` (`js/puente.js`),
  que consulta `gemini_resultado`. La búsqueda web (enlatados, valores de mercado) necesita la facturación de la API de Gemini.
  Las funciones viejas de Supabase (`factura-leer`, `cot-interpretar`) quedaron publicadas sin uso; el Apps Script ya no usa Gemini.

## Seguridad

- La clave de `js/config.js` es la **publicable**: va en el navegador a propósito. Los
  datos los protege RLS con `crm_giwa.es_equipo()` (logueado + activo en
  `crm_giwa.usuarios`). Nunca poner acá una `service_role` ni una `sb_secret_`.
- El repo es público: sin datos de clientes ni secretos (ni maquetas con datos reales).

## Reglas de trabajo

**Cambios quirúrgicos: si no se pidió, no se cambia.** Tiene prioridad sobre cualquier mejora.
- Modificar sólo lo solicitado, con la intervención mínima. No agregar ni quitar nada por iniciativa propia.
- No cambiar componentes compartidos ni estilos globales por un pedido de una sola vista.
- No tocar funciones, tablas, cálculos ni datos ajenos al pedido. No inventar estados, campos ni reglas.
- Antes de modificar: archivos y dependencias, qué cambia y qué queda intacto, maqueta si hay pantalla nueva, y esperar el OK.
- Después: verificar el pedido y que no haya cambios colaterales. Decir qué se probó de verdad y qué no.

**Flujo**
- Varias personas y sesiones trabajan en este repo. Antes de empezar y antes de cada `git push`:
  `git pull` y leer lo nuevo (código y `supabase/migrations/`). Revisar que no queden marcas de conflicto.
- Publicar sólo lo propio: `git add` archivo por archivo, nunca `git add -A`. Si un archivo tiene
  además cambios de otro, subir sólo las líneas propias.
- Publicar = `python3 tools/versionar.py` y `git push` a `main` (GitHub Pages). Sin versionar, el navegador
  sigue mostrando los archivos viejos. `versionar.py` también toca `simulador.html` y `soporte/index.html`:
  si no son parte del cambio, se descartan. Volver atrás = revertir el commit.
- Probar en el CRM con sesión iniciada; sin sesión no se puede probar la pantalla, decirlo.
- **Base:** primero probar en una transacción que se deshace; correcciones de datos, sólo con pedido
  explícito y dejando el antes y el después en `admin_auditoria`.
- **Apps Script:** `clasp push` y `clasp deploy` sólo con el OK de Vicky. Antes, comparar la copia local con
  la publicada (`clasp clone` en otra carpeta) para no pisar cambios. Desplegar sobre el mismo id que usa
  `CRM_CONFIG.puente`, así no cambia la dirección.
- Una pantalla vive en un solo lugar: mientras se pasa, no se cambia en el Apps Script.
- Hoy y Clientes están congeladas: sólo se tocan con pedido explícito.
- **Archivos .md:** al crear o modificar archivos del proyecto, actualizar los .md relevantes con el estado
  actual (sin historial, sin alternativas descartadas, sin repetir). Si hay dudas de si algo es obsoleto, preguntar.
- **Comunicación con Vicky:** respuestas cortas y claras. Ante una contradicción, frenar y preguntar por sí o no.
- **Estimar:** por la lógica que hay que programar, con los módulos del catálogo y el alcance real (propuesta,
  documentación, exportación de AppSheet). No multiplicar por pantallas ni registros; lo ya construido no se cobra
  de nuevo. Montos y estados no se tocan al analizar.

## Paleta de estilos

Fuente: `css/tokens.css`. Ninguna pantalla pone colores a mano.

- **Fondos:** app `#060716` · secciones y recuadros `#0F1535` · modales `#0D122F` · sección abierta `#0F1634` ·
  bordes y líneas `#1E2A55` · borde de campos `#1A3DB4`. Logo del cliente sobre `#FFFFFF`.
- **Acento:** azul GIWA `#0090FF` (botón principal, enlaces) · brillo `#3AB8FF` (foco, hover, pestaña activa) ·
  violeta `#A855F7` (secundario; texto `#C084FC`).
- **Texto:** `#E8EAF6` · secundario `#8892B0`.
- **Estados:** prospecto `#A855F7` · negociación `#FF9F1C` · aprobado `#3AB8FF` · en curso `#00F0FF` ·
  garantía `#14B8A6` · finalizado `#2BA07A` · no aceptado `#5A6488` · detenido `#FF9F1C`.
- **Plata:** contratado `#3AB8FF` · cobrado `#2BE28A` · pendiente `#FF9F1C` · abono `#A855F7` · USD `#90D5FF` ·
  error `#FF4D6D` · neutro `#94A3B8`.
- **Tipografía:** Montserrat para texto; Courier New para todo número. Tamaños: 11 notas · 12 filas y
  controles · 13 base · 14 título de proyecto · 17 métrica · 21 título de vista. Pesos 300, 400 y 500.
  Mayúsculas con `.08em` de espaciado.
- **Medidas:** radio 8 px (12 en tarjetas) · botón 30 px de alto (texto 10 px) · botón de ícono 28 · campo 34 · fila 35.
- **Tono:** oscuro, limpio, sin adornos; acentos sólo en acciones, enlaces y estados. Contorno azul en las líneas abiertas.
- Pantallas de 721 a 1439 px de ancho: toda la app al 89 % (`zoom: .89` en `app.css`); el JS que ubica
  elementos fijos divide por ese zoom (`ui.js`, `menciones.js`).

## Estados de proyectos y desarrollos
- Desarrollo: Nuevo · Aprobado · En Curso · En Garantía · Finalizado · Rechazado (`estados.js`, `_canonSol`).
- El estado del proyecto SALE de sus desarrollos (`calcularEstadoDesde`, misma cascada que el Apps Script):
  1 Rechazado si todos rechazados · 2 Activo si alguno En Curso o En Garantía · 3 Finalizado si todos
  finalizados o rechazados · 4 Aprobado si hay algo ganado y nada ejecutándose · 5 Negociación si se envió
  la propuesta · 6 Prospecto. «Activo» no se elige: aparece al arrancar un desarrollo.
- Detenido NO es un estado: es una marca. El PROYECTO se detiene (`proyectos.detenido`); el DESARROLLO se
  pausa (`desarrollos.detenido`, en pantalla «Pausado»), independiente (ej. un abono que no arranca).
  Con el proyecto detenido, sus desarrollos se ven «detenido por el proyecto»; al reanudarlo cada uno vuelve
  a lo que tenía. Ninguna de las dos marcas cambia el estado calculado.
- Finalizar el proyecto cierra todos sus desarrollos (`finalizar_proyecto`). Rechazar, también (`rechazar_proyecto`).
- Seguimiento filtra por: Activo · En garantía · En mantenimiento · Aprobado · Negociación · Prospecto · Detenido.
  Finalizado y Rechazado, en Proyectos.

## Política de precios
Documento: «Política de precios GIWA» (claude.ai). Los valores se cambian en Herramientas › Política económica.
- **Precio de referencia = horas de la Fase 1 × valor hora.** Valor hora único = USD `vh_usd` (40) × TC del BCRA del
  día en que se cotiza (`_cot_valor_hora`). Igual en Nuevo proyecto, En la reunión y Reutilizar.
- El Tier no multiplica: pone el tope de la bonificación (`tier.bonif_max`: 0, 10, 15, 25 y 35 %); si se pasa, avisa y deja guardar.
- Sin factor de dificultad: la dificultad está en las horas de cada funcionalidad del catálogo.
- Estado de cada funcionalidad (`minuta.etapa`): Suma · Se simplifica (`minuta.hs`) · Se bonifica · Se reutiliza
  (`minuta.reu`: origen y horas reales) · Fase 2 (precio propio, no suma) · No se incluye (= No).
- Precio final = referencia − bonificación + recargo. Hora efectiva siempre a la vista. Sin IVA. Sin costo interno ni margen.
- Abono: tareas tildadas (monitoreo, reunión, análisis, ajustes; horas `abono_h_*`) × valor hora, tope `abono_tope_horas` (6).
  Se guardan en `minuta.mant_tareas`. Se muestra el % sobre el desarrollo.
- Mercado: Upwork, Córdoba Implementador y Programador IA, Buenos Aires (`mercado_comparar`); pesos por IPC, dólares por TC.
- Enlatados (`enlatados`, por actividad de la empresa): GIWA (implementación + 12 abonos) contra cada uno, **sólo a 12 meses**
  (`cot_enlatados`). «Buscar enlatados» usa Gemini desde la base (`enl_buscar`); cualquiera del equipo guarda y corrige.
  La `nota` de cada enlatado dice qué no cubre frente a lo que vende GIWA: es el argumento.
- Las propuestas guardadas no se recalculan.

## Decisiones vigentes
Lo reemplazado y su historia están en `GIWA CODE/GIWA - CRM/HISTORIAL.md` (Drive, fuera del repo).

**General**
- Las palabras son **proyecto** y **desarrollo**; «solución» ya no se usa. En pantalla, «Rechazado» se lee «No aceptado».
- Pesos sin decimales en la app, salvo la pestaña Gastos (dos decimales); USD siempre con dos (`fmt`, `uiMonto`). Un solo tipo de cambio: BCRA.
- Tablas: un clic en el título ordena A-Z y otro Z-A (`js/orden.js`). Fechas alineadas a la derecha.
- Deshacer (`js/deshacer.js`): 5 minutos, sólo quien hizo la acción. Cubre Registrar pago, Arrancar, cambio de estado de un desarrollo, Aprobar y Autorizar soporte.
- La clave de Gemini no llega al navegador.
- Configuración › Datos, sólo Vicky: corregir y eliminar en las tablas, con motivo y registro de cambios.
- Configuración: Listas · Estados · Contrataciones y tarifas · Usuarios · Integraciones (Telegram y Gemini) · Diagnóstico · Web ·
  Solicitudes de mejoras (pedidos y feedback, con aviso por Telegram a Administración) · Datos.
  Las pestañas de Listas van por nombre de lista. Los estados viven en `proyecto_estados` y `desarrollo_estados`: en Estados se editan
  sus reglas y la prioridad (`estados_guardar`, sólo Sebas y Vicky, con registro en `admin_auditoria`); no se crean, borran ni renombran.
- Hora de soporte (ARS y USD), horas por mes y targets: sólo en Herramientas › Política económica (pestañas Política económica y Targets),
  con `pol_leer`/`pol_guardar`. Sin TC ni ganancia por defecto.
- Días para pagar: por proveedor (`proveedores.dias_pago`, Administración › Proveedores); sin dato, 30.
- Clientes: la ficha de la empresa tiene Actividad (lista «Actividades» de Configuración › Listas).
- `#/clientes/nuevo-contacto-<empresa_id>` abre «Nuevo contacto» con esa empresa elegida (lo usa la app Agile).

**Tareas y Hoy**
- Una tarea puede tener varios participantes en un único registro; cualquiera de ellos la cierra para todos. Los recordatorios nacen con uno.
- Delegar a uno o varios no crea copias. Sólo el responsable finaliza o procesa.
- Menciones con `@`: las resuelve `comentar()` en la base, avisan por Telegram y aparecen en Hoy.
- Novedades en Hoy: lo cargado en Mockups y propuestas (14 días). No manda Telegram.
- Tareas rápidas: se editan en Configuración › Listas.
- El título de una tarea común abre su ventana (`verTarea`), en Hoy y en el proyecto. Archivos: «Adjuntar» y «Reemplazar»; salen de los comentarios
  «Documentos: …», el anterior queda como Reemplazado («Reemplaza: …»). Van a la carpeta de Drive del cliente.
- Cada botón de la tarea hace una sola cosa, y mientras está abierto queda marcado, los demás apagados y sin comentarios ni archivos a la vista; «Finalizar» se llama igual en tareas y alertas, y mover la fecha es siempre «Postergar» («Pasar a mañana» es su atajo en Hoy), también en Administración: Delegar la pasa; Participantes sólo suma gente; Postergar cambia la
  fecha, con «Recordar por Telegram» o «Sin fecha» (sale de Vencidas y va a Más adelante; no en alertas ni reuniones que se repiten); Reemplazar, sólo
  el archivo. La ventana, Hoy y el proyecto postergan con `camposPostergar` y `postergarTarea`.
- Hoy: el título de cada alerta abre el módulo y la ventana donde se resuelve (`irADonde`, `abrirEnAdmin`); la flecha despliega. Manda el tipo
  de alerta, no el texto. Menciones: sólo las no leídas; salen con el check, no al abrirlas. Cada uno ve las alertas que tiene asignadas.
- Hoy (30/12/2026): «Finalizar» es siempre el ícono de tilde de la fila, con confirmación; nunca una casilla (Victoria, 30/12/2026). «Revisar vencidas» (`revisarVencidas`) las muestra de a una: Hoy, Postergar o Sin fecha. Con un cliente elegido, arriba van su
  próxima tarea y su próxima factura, de cualquier responsable. La agenda no se muestra hasta que esté el puente de Google.
- Nueva tarea: alcanza con el título y Enter; nace para quien la crea y para hoy. Lo demás va en «Más datos», plegado salvo que se abra desde un proyecto.
- Hoy, botones directos (30/12/2026, `directas`): Facturar, IPC, Cargar gasto, Registrar pago, Agendar y Realizada, en la fila. Con botón directo,
  «Finalizar» queda sólo en la fila abierta. «Agendar» abre Google Calendar con los datos puestos; el CRM no se entera de si se guardó.
- Hoy, Tickets (30/12/2026): un renglón por ticket; los nuevos y los que no tienen responsable los ven los tres; los demás, su responsable (según el filtro Responsable).
- Comentarios: cada uno borra los propios escritos a mano, en Hoy y en la ventana de la tarea (`borrar_comentario`; cuáles, lo dice `borrable` en la base).
- Ajuste por IPC: antes de guardar avisa la cuota nueva y desde qué factura se usa.
- Reunión mensual de mantenimiento: una por cliente, de Diego y Sebastián (la cierra cualquiera de los tres con «Realizada», y queda hecha en Soporte › Mensual) y visible para los tres. Si llega la fecha de la siguiente sin hacerse,
  queda un ticket interno cerrado en Soporte (`reuniones_no_hechas`), que el cliente no ve en su portal.
- Soporte son dos pantallas: **Tickets** («Para aprobar» arriba; tickets por empresa) y **Mensual** (resumen, una línea por cliente:
  reunión tildada en `soporte_reuniones`, reporte opcional, horas y a facturar; lo demás, en «Ver detalle»). «Subir reporte» cierra los tickets elegidos y deja su mail en Mails por enviar; el cliente
  ve el reporte recién al aprobar ese mail (trigger `reporte_aprobado`). Ayuda: la del cliente en `js/ayuda-soporte.js`, la del equipo en `soporte.js`.
  **Invitaciones** (antes «Accesos al portal», link `#/soporte/accesos`): por empresa, cada persona con su estado y un botón, Invitar; lo de poco uso, en «Más opciones».
  Manual del cliente: `soporte/manual-portal-soporte-giwa.pdf` (se baja desde Ayuda; fuente en Drive, `GIWA - Soporte/Manual cliente`). Si cambia el portal, se rehace.
- «Cargar gastos del mes»: uno solo abierto; el del mes nuevo le corre la fecha.
- Gastos: por mes, en dos bloques. Comunes de GIWA (sin proyecto; se reparten entre los socios) y De proyectos (se descuentan de lo cobrado
  en ese proyecto recién con el pago registrado). «Gastos del mes» del Dashboard es el total de los comunes. No hay prorrateo.
  El monotributo no es gasto común: queda cargado pero no se muestra ni suma (`usuarios.monotributo_giwa` en falso para todos).
- «Quién pagó» es un socio o la Cuenta GIWA (`gastos_internos.pagador` vacío) y se elige siempre: `guardar_gasto` no lo completa.
  En la ficha del proyecto, un gasto sin proveedor ni vencimiento figura «Pagado por …»; uno de proveedor, «Pagado el …» o «A pagar».

**Proyectos**
- Ficha del proyecto única, sin pestañas, con secciones plegables. Única excepción: el desarrollo abierto tiene 4 pestañas,
  INFORMACIÓN · MÓDULOS · MMR · SOPORTE (MMR con su monto por mes; Soporte con la cantidad). MMR y soporte van en su pestaña,
  no con sangría; las mejoras siguen con sangría. Si cubren varios desarrollos, se ven en el primero y los demás lo nombran.
- La fila del desarrollo, aun plegada, muestra «MMR $ X/mes · estado». El bloque MMR del tablero aparece siempre que haya un MMR
  vigente (no rechazado ni finalizado), con su estado debajo de «Por mes»; aprobado sin arrancar: Por facturar = cuota × meses.
- Edición limitada. Proyecto: Sponsor, Probabilidad y Fecha probable de cierre. Desarrollo: sólo el monto. Lo demás, en Datos.
- Pausar se hace con el botón general del proyecto, que pregunta qué se pausa; en el desarrollo sólo queda Reanudar.
- Aprobar: cada desarrollo queda Aprobado, No aceptado o Nuevo (sin cambios). No existe «En espera». Un mantenimiento se carga con cuota mensual y meses.
- `desarrollos.monto_cotizado` guarda lo cotizado antes de aprobar.
- Renovar un mantenimiento: con 2 cuotas o menos por cobrar. Crea uno nuevo con sus alertas y finaliza el anterior con sus cobros.
- Alertas de facturación: se crean al arrancar el desarrollo, nunca al aprobar. Aparecen recién en su ventana de aviso.
  Facturada la primera cuota, la siguiente espera sin fecha (en Próximas) y vence el día que el desarrollo pasa a En Garantía o Finalizado.
- Fecha probable de cierre de negociación: obligatoria al crear, en Nuevo proyecto y en el Cotizador. El Forecast la usa; sin ella, propuesta + 60 días.
- El Cotizador guarda sólo lo que se cambió en él (`soloCambios`): no pisa lo cargado en Proyectos. Al tocar Guardar, probar «abrir y guardar» con reversión.
- Cotizador › edición: cliente y proyecto en una cabecera a todo el ancho, siempre a la vista; debajo, tres columnas: Desarrollos · Lo que suma ·
  Análisis económico. El desarrollo y su MMR se cargan en la misma pantalla (`formDev`, 18/12/2026), sin ventana; Costos abre la suya (`terPop`).
  Guarda con `cot_guardar_pantalla` (cot_guardar + probabilidad, contactos, cuotas, IPC y meses del MMR). Sólo borrador, prospecto y negociación.
- Nuevo proyecto (modal único, aprobado 10/12/2026): Desarrollos y MMR en una sección; cada desarrollo lleva Funcionalidades (cuestionario,
  IA desde la minuta o copia de otro proyecto) o precio a mano, su MMR (un segundo desarrollo se suma al MMR existente), Costos y Mockup y propuesta.
  Cuestionario, IA y Costos son los del Cotizador (`VISTAS.cot.puente`); al crear, se guardan con `cot_guardar` (los demás desarrollos van «igual»).
- Cotizador › Funcionalidades (la ve todo el equipo): se carga con un cuestionario por bloques y se corrige desde la vista de
  2 columnas, con un clic en la línea. Nunca campos de edición abiertos sin un clic previo. «A definir» no suma hasta definirse;
  Fase II se cotiza aparte. En el cuestionario las marcas son Fase II, A definir y Nota; «Se reutiliza» se elige al corregir la línea. «Otro pedido» (fuera del catálogo) suma sus horas al desarrollo; sin horas queda por definir.
  Omitir un bloque borra lo cargado en él, con aviso. El cuestionario tiene 2 columnas (preguntas con sus opciones debajo · Respuestas) y cliente,
  proyecto y desarrollo siempre a la vista. «Exportar minuta» está sólo en el cuestionario.
- Mockups y propuestas: tabla `entregables`, en Documentos y Drive. Las facturas están en Administración.
- Análisis: sólo desarrollos aprobados, sin IDs y con fecha de venta.

**Administración**
- Leer una factura: si Gemini está saturado o no contesta en 30 s, se reintenta con `gemini_modelo_respaldo` (cot_config). Mientras lee se puede pasar a carga manual.
- Proyecto aprobado, activo o cerrado: sin «Editar proyecto» (17/12/2026). Sólo acciones puntuales: + Contacto, + Agregar información (`proyecto_sumar_info`, suma al resumen con fecha y nombre), Actualizar IPC (también la cuota del MMR vigente), + Desarrollo (soporte o Fase II), documentos, comentarios y estados en el cronograma. Lo que quedó mal se pide por Configuración › Mejoras.
- Facturación tiene dos cargas: «Carga manual» abre Nueva factura para completar (el adjunto no se lee) y «Carga con IA» pide el archivo,
  lo lee y la abre completa para corregir (`abrirFacturaIA`). Cada renglón busca su desarrollo por importe y nombre; si hay duda queda sin elegir.
  Si los datos del cliente no coinciden con la factura, se tildan y se actualizan ahí mismo: nunca se cambian solos.
- Nueva factura: Cliente y una lista de desarrollos con «+ Agregar desarrollo»; el lápiz corrige concepto, cuota y monto. Los datos para ARCA
  van al final, línea por línea, y no se muestran con IA. Aprobado sin arrancar no aparece: se factura al iniciar.
  Sólo lista clientes y proyectos con saldo a facturar, abono vigente o factura sin cobrar; la nota de crédito, también lo ya facturado.
- Un abono sin cargar sigue pendiente aunque cambie el mes. La cuota que se muestra es la cargada en el cobro.
- Horas de soporte sin MMR que las cubra: al cerrar el ticket nace la línea en Nuevo, debajo de su desarrollo. «Facturar»
  sólo desde Administración › Facturación abre Nueva factura con la línea; al guardar la factura queda en Finalizado
  (`autorizar_soporte`), sin reabrir el proyecto. Si se cancela, sigue pendiente. En el proyecto la línea dice «Por autorizar en Administración».
- Registrar pago es por línea. Recibo cuenta 0 y Nota de crédito resta (`signo_comprobante`).
- El PDF va a la carpeta de Drive de quien factura. El mail de la factura queda como borrador en Mails por enviar.
- **Facturar desde ARCA** (`js/vistas/arca.js`, 30/12/2026): Factura C, Nota de crédito C y Nota de débito C con CAE. La pantalla crea el id y llama a la
  función `arca-facturar`; repetir el mismo id nunca emite dos veces y, si ARCA no contestó, primero se consulta. Lo fiscal va en `facturas`
  y la plata sigue en `cobros` (`factura_id`). Un cobro con CAE no se edita ni se borra: se corrige con una nota.
  - Nota por el total: la factura queda Anulada y la cuota vuelve a quedar por facturar. Parcial: sólo baja lo que falta cobrar.
    Nota de débito: queda por cobrar y no cuenta como cuota. Lo resuelve `cobros.ajuste_nota`, que suman las vistas de «qué falta facturar».
  - Factura ya cobrada: la nota de crédito se hace en ARCA y se carga con Carga manual.
  - Quién emite, su punto de venta y si es prueba (`homo`) o real (`prod`): `arca_emisores`. Los datos del emisor no van al repo.
  - La clave y el certificado son secretos de Supabase (`ARCA_CERT_PROD_<cuit>`, `ARCA_KEY_PROD_<cuit>`; `_HOMO_` para prueba). Nunca en el repo ni en el navegador.
  - El comprobante es `js/arca-doc.js`: una sola página para la vista previa, la impresión y el PDF. Ubicación de los datos según RG 1415, Anexo II, ap. B.
- **Mails por enviar** (módulo del menú, `js/vistas/mails.js`): todo mail nace como borrador, agrupado por empresa y desarrollo, y sale
  recién con «Enviar» en la ventana de revisión (`mailAdmin`, `js/cobro.js`). Factura, reclamo y aviso de pago (`via` 'admin') salen
  desde administracion@ por el Puente, con CC, CCO, adjuntos y el PDF; los de Soporte (`via` 'cola') los manda el cartero.
  Salen en el momento: «Creá tu contraseña», el blanqueo con PIN y los avisos internos al equipo.
- Facturación: en Toca facturar, Sin alerta y Próximas se tildan líneas de una misma empresa y «Facturar juntas» abre Nueva factura con
  todas (un solo comprobante, una fila por desarrollo). Soporte por autorizar sigue de a una.
- Un nombre por acción: Facturar · Actualizar IPC · Registrar pago · Transferir a socio · Pagar proveedor. El botón, la ventana y su confirmación dicen lo mismo.
- «Transferí otro monto» (30/12/2026), en Para transferirle a tu socio: cuánto se transfirió, a qué cobros se imputa y cuánto queda a favor, en un paso
  (`transferir_a_socio`). El saldo a favor (`socio_saldos`) se descuenta solo de lo próximo, también con «Transferir a socio». Sólo hacia Diego, sin pagos
  parciales de un cobro. Se anula mientras no se haya usado. No toca importes ni facturas.
- Facturación: «Total cobrado» suma sólo lo depositado o transferido; lo demás va en «Sin depósito».
- Editar un cobro sin pagar: el mismo modal de Nueva factura, con una sola línea (`editar_cobro`). Uno pagado sólo se comenta.
- Popups: el menú lateral y los botones Atrás y Adelante los cierran y navegan (`cerrarModales`); con cambios sin guardar, preguntan antes.
  Todo popup nuevo se arma con `armarModal` y `openM`; si aplica en vivo, define `alDescartar` para deshacer.
- Pantallas angostas: lo que no entra baja de línea o tiene su propio scroll (bloque «Pantallas angostas», al final de `css/app.css`).
  Debajo de 1024 px el menú va colapsado y se abre por encima; hasta 720 px se esconde y lo abre ☰ (`alternarMenu`).
  Popups: hasta el 90 % del alto, con scroll adentro y el título y los botones siempre a la vista.
- Ajuste por IPC: un único modal (`abrirAjusteIPC`, como el del Apps Script) desde Administración y la alerta de IPC.
  Desde/Hasta en meses, cuota y hora extra editables, se aplica lo tildado. La alerta trimestral pasa sola a la próxima.
  Para facturar un mes se usan los índices de 4 a 2 meses antes (enero: septiembre, octubre y noviembre); el arranque sale de `ipc_desde`.

**Estado financiero**
- Análisis por Cliente: unifica las dos vistas, despliega proyectos y excluye a Giwa-IA. Sin Margen, Bonificación ni Con 12 meses.
- ¿Dónde podríamos estar?: sin detenidos; los No aceptados, al final.

**Herramientas**
- Política económica y Funcionalidades: sólo Sebas y Vicky (`es_revisor_fun`). Valores de mercado es una sección de Política
  económica; «Actualizar» propone con Gemini y no guarda hasta revisar (sólo Vicky).
- Funcionalidades: lo que tiene cada proyecto, con los estados de la Política; referencia a USD 40 × TC de la venta (o de hoy si no se vendió).
  El análisis (`minuta.analisis`) sale de `fun_horas`: referencia = horas × hora + costos de terceros únicos (`analisis.terceros`);
  «calza» = ±10 % contra lo vendido. Agente IA: base de 32 h desde cero, 18 h adaptación y 7 h evolución.
- Catálogo de funcionalidades: sin repetidas. Las reemplazadas quedan inactivas con `reemplazado_por` y lo tildado pasa a la que queda.
  Lo general es igual en Web App, Automatización, BI y Bot: capacitación (usuario final, operadores, administradores, grabación),
  «Manual y documentación» (3 h) y dashboards bajo «Dashboard · Incluye dashboard»; BI entra por una sola pregunta. Las pruebas van
  en la base del desarrollo. Infraestructura IT y Discovery tienen lo suyo y Consultoría no lo repite; Mantenimiento es el abono mensual
  y Soporte, las horas sueltas. Lo que no está en el catálogo se agrega a mano en Funcionalidades.
  Una funcionalidad nueva toma las horas de la misma en otro tipo, si existe. La base (`nivel = 'base'`, sugerida) arranca en Sí:
  en BI es conexión, visualizaciones, validación y publicación. Red neuronal (`RN`) es un tipo más, con base de 48 h y lo común.
- Simulador Costos Meta (`js/mensajeria.js`): calculadora y comparativa de canales, sólo en Herramientas. Pendientes: conectarlo al
  Cotizador y pasar el enlace público `simulador.html`, que sigue con `js/simulador.js`.
- Tarifas por mensaje (`contrataciones`, Canales): se actualizan solas una vez por día con el ciclo del BCRA (`tarifas_fuentes`):
  WhatsApp desde la calculadora pública de Meta, SMS desde la lista de Twilio; pesos al TC del día. RCS, a mano y a confirmar.
  Si la fuente falla o el valor salta más del doble o menos de la mitad, queda el anterior y el motivo en `tarifas_fuentes.estado`.
- Simulador Costos Meta · NDA · Política económica · IPC y TC · Funcionalidades. Evaluar costos de infraestructura: sólo en el Cotizador.

**Pendientes**
- Rechazar tarea (pospuesta).
- Valores cotizados de D-0058 y D-0059: los pasa Vicky.

## Metodología GIWA
Obligatoria en proyectos nuevos y en mejoras de apps existentes.

1. SIMPLE Y ÁGIL
- Menos es más: la solución más directa que resuelva la necesidad.
- Una necesidad por vez, en módulos chicos. No anticipes funcionalidades ni rehagas lo que ya funciona.
- La app se tiene que entender sin explicación: pocas acciones, claras y evidentes. La complejidad técnica no llega al usuario.
- Antes de tocar código, decime en lenguaje simple: qué vas a hacer, qué archivos tocás, qué queda igual y qué resultado esperás. Esperá mi OK.
- Después construí solo lo acordado, probá que funcione y que no se rompió nada, y mostrame el resultado.

2. NINGÚN CAMBIO UNILATERAL
- Hacé solo lo que pedí, con la amplitud que pedí.
- Usá lo que ya existe. Ejemplo: si pido "cerrar tarea" y ya hay un ícono, usá ese. Si no hay, preguntame antes de crear uno.
- Lo que aprobé queda fijo. Si apruebo algo con un cambio, hacé solo ese cambio; el resto queda idéntico.
- Si para cumplir hay que tocar algo más, frená y avisame antes.
- Si ves una mejora, mencionala aparte. No la hagas.
- Antes de entregar, compará la versión anterior con la nueva y revertí todo cambio tuyo que yo no haya pedido.

3. RESPUESTAS CORTAS
- Respondé simple y corto, sin tecnicismos ni repetir contexto.
- Orden: qué pasa, qué proponés, qué necesitás de mí.
- Una sola pregunta por vez, con tu recomendación.
- Al cerrar, en pocas líneas: archivos tocados, qué cambió, qué probaste y qué no.
