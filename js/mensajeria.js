/* ══════════════════════════════════════════════════════════════════════
   mensajeria.js · Simulador Costos Meta (09/12/2026)
   ──────────────────────────────────────────────────────────────────────
   Cuánto cuesta por mes la mensajería de un cliente y qué canal conviene.
   Se usa en Herramientas (vistas/her.js). No lee ni guarda: el TC y las
   tarifas (Contrataciones › Canales) se los pasa quien lo abre. Está listo
   para abrirse desde el Cotizador (aplicar, resultado, cids): pendiente.
   El enlace público simulador.html sigue con simulador.js.
   ══════════════════════════════════════════════════════════════════════ */
var MSJ = (function () {
  var GRATIS = 1000, REGISTRO = 2, CAMBIOS = 0.15;   // REGISTRO: mensajes que se ahorra el recurrente · CAMBIOS: parte de los contactos
  var TAR = [['srv', 'Servicio', /whatsapp.*servicio/i], ['util', 'Utilidad', /whatsapp.*utilidad/i], ['sms', 'SMS', /\bsms\b/i], ['rcs', 'RCS', /\brcs\b/i]];
  var DIAS = [[22, 'lunes a viernes'], [26, 'lunes a sábado'], [30, 'todos los días']];
  var CX = [[4, 'Simple'], [7, 'Estándar'], [10, 'Complejo']];
  var CK = [['r24', 'Recordatorio 24 h antes'], ['r2', '2.º recordatorio 2 h antes'], ['rep', 'Cambios fuera de las 24 h (15 % de los contactos)'], ['enc', 'Encuesta posterior']];

  // Rubros: cambian las palabras, el volumen inicial y el chat de ejemplo; la cuenta es la misma.
  // Chat: p = cliente (no se cobra) · s = servicio · u = plantilla de utilidad. Nuevo: 7 s + 1 u. Recurrente: 5 s + 2 u.
  var RUB = {
    salud: { n: 'Salud y odontología', dia: 50, dias: 22, porDia: 'Turnos por día', pl: 'pacientes',
      N: [['Solicitud', 'p:Hola, necesito turno para clínica y odontología', 's:¡Hola! Te ayudo con los dos. ¿Mañana o tarde?', 'p:Mañana', 's:Clínica: martes 9:00 o jueves 10:30. Odontología: miércoles 8:30 o viernes 11:00.', 'p:Martes 9:00 y viernes 11:00'],
          ['Registro', 's:Para registrarte necesito nombre, apellido y DNI.', 'p:Ana Pérez, 30.123.456', 's:¿Obra social y número de afiliado?', 'p:OSDE 210, 61234567'],
          ['Confirmación y cambios', 's:Listo, Ana: clínica martes 9:00 y odontología viernes 11:00.', 'p:El viernes no puedo, ¿otro día?', 's:Cambiado: odontología miércoles 8:30.'],
          ['Recordatorio 24 h antes', 'u:Mañana a las 9:00 tenés turno en Clínica. Respondé 1 para confirmar o 2 para cancelar.', 'p:1', 's:¡Gracias! Te esperamos.']],
      R: [['Reactivación', 'u:Hola Ana, te toca el control anual de clínica. ¿Querés turno?', 'p:Sí, ¿qué días hay?', 's:Martes 9:00, jueves 10:30 o viernes 8:00.', 'p:Jueves 10:30'],
          ['Validación de datos', 's:Tus datos: Ana Pérez, OSDE 210. ¿Siguen iguales?', 'p:Sí'],
          ['Confirmación y cambios', 's:Confirmado: clínica jueves 10:30.', 'p:¿Puede ser 11:30?', 's:Cambiado: jueves 11:30.'],
          ['Recordatorio 24 h antes', 'u:Mañana a las 11:30 tenés turno en Clínica. Respondé 1 para confirmar o 2 para cancelar.', 'p:1', 's:¡Gracias! Te esperamos.']] },
    talleres: { n: 'Talleres', dia: 25, dias: 26, porDia: 'Consultas por día', pl: 'clientes',
      N: [['Consulta', 'p:Hola, necesito service para mi auto', 's:¡Hola! ¿Qué modelo es y cuántos kilómetros tiene?', 'p:Gol Trend 2017, 80.000', 's:Le corresponde el service de 80.000. Hay lugar el martes 8:30 o el jueves 9:00.', 'p:Martes 8:30'],
          ['Registro', 's:Para registrarte necesito nombre y apellido.', 'p:Luis Gómez', 's:¿Y la patente?', 'p:AB 123 CD'],
          ['Confirmación y cambios', 's:Listo, Luis: service el martes 8:30.', 'p:¿Puede ser el jueves?', 's:Cambiado: jueves 9:00.'],
          ['Recordatorio 24 h antes', 'u:Mañana a las 9:00 te esperamos con el Gol Trend. Respondé 1 para confirmar o 2 para cancelar.', 'p:1', 's:¡Gracias! Te esperamos.']],
      R: [['Reactivación', 'u:Hola Luis, ya pasó un año del último service. ¿Querés turno?', 'p:Sí, ¿cuándo hay?', 's:Martes 8:30 o jueves 9:00.', 'p:Martes'],
          ['Validación de datos', 's:¿Es para el Gol Trend AB 123 CD?', 'p:Sí'],
          ['Confirmación y cambios', 's:Confirmado: martes 8:30.', 'p:¿Puede ser más tarde?', 's:Cambiado: martes 10:00.'],
          ['Recordatorio 24 h antes', 'u:Mañana a las 10:00 te esperamos con el Gol Trend. Respondé 1 para confirmar o 2 para cancelar.', 'p:1', 's:¡Gracias! Te esperamos.']] },
    hoteles: { n: 'Hoteles', dia: 40, dias: 30, porDia: 'Consultas por día', pl: 'huéspedes',
      N: [['Consulta', 'p:Hola, ¿tienen lugar para el fin de semana largo?', 's:¡Hola! ¿Qué fechas y cuántas personas?', 'p:Del 21 al 24, 2 adultos', 's:Hay habitación doble o superior, con desayuno. ¿Cuál preferís?', 'p:La superior'],
          ['Registro', 's:Para reservar necesito nombre, apellido y DNI.', 'p:Ana Ruiz, 28.456.789', 's:¿A qué mail enviamos el comprobante?', 'p:ana@ejemplo.com'],
          ['Confirmación y cambios', 's:Listo, Ana: habitación superior del 21 al 24.', 'p:¿Puedo llegar el 20?', 's:Cambiado: del 20 al 24.'],
          ['Recordatorio 24 h antes', 'u:Mañana te esperamos desde las 14:00. Respondé 1 para confirmar o 2 para cambiar la reserva.', 'p:1', 's:¡Gracias! Buen viaje.']],
      R: [['Reactivación', 'u:Hola Ana, ya abrimos las reservas de verano. ¿Querés ver fechas?', 'p:Sí, para enero', 's:Hay lugar del 8 al 12 o del 15 al 19.', 'p:Del 8 al 12'],
          ['Validación de datos', 's:¿Reservamos con los mismos datos de la última estadía?', 'p:Sí'],
          ['Confirmación y cambios', 's:Confirmado: habitación superior del 8 al 12.', 'p:¿Puede ser hasta el 13?', 's:Cambiado: del 8 al 13.'],
          ['Recordatorio 24 h antes', 'u:Mañana te esperamos desde las 14:00. Respondé 1 para confirmar o 2 para cambiar la reserva.', 'p:1', 's:¡Gracias! Buen viaje.']] },
    manufactura: { n: 'Manufactura', dia: 8, dias: 22, porDia: 'Órdenes por día', pl: 'contactos',
      N: [['Solicitud', 'p:Hola, faltan piezas para la orden 96890', 's:Hola. ¿El faltante es de cuero, avíos o interiores?', 'p:Cuero', 's:¿Qué pieza y cuántas unidades?', 'p:Tapa trasera, 1'],
          ['Registro', 's:Para registrar el taller necesito el nombre.', 'p:Taller Sur', 's:¿Quién es el contacto?', 'p:Marta López'],
          ['Confirmación y cambios', 's:Reclamo registrado: tapa trasera, 1 unidad.', 'p:Son 2 unidades', 's:Corregido: 2 unidades.'],
          ['Recordatorio 24 h antes', 'u:Mañana a las 10:00 podés retirar las piezas de la orden 96890. Respondé 1 para confirmar.', 'p:1', 's:¡Gracias! Te esperamos en la dársena.']],
      R: [['Aviso', 'u:Hola Marta, la orden 97220 está lista para programar. ¿Coordinamos el retiro?', 'p:Sí, ¿qué días?', 's:Martes o jueves a la mañana.', 'p:Martes'],
          ['Validación de datos', 's:¿Retira Taller Sur?', 'p:Sí'],
          ['Confirmación y cambios', 's:Confirmado: martes 9:00.', 'p:¿Puede ser a las 11:00?', 's:Cambiado: martes 11:00.'],
          ['Recordatorio 24 h antes', 'u:Mañana a las 11:00 retirás la orden 97220. Respondé 1 para confirmar.', 'p:1', 's:¡Gracias! Te esperamos en la dársena.']] },
    helpdesk: { n: 'Helpdesk IT', dia: 15, dias: 22, porDia: 'Tickets por día', pl: 'usuarios',
      N: [['Solicitud', 'p:No puedo entrar a la VPN', 's:Hola. ¿Ya reiniciaste el cliente de VPN?', 'p:Sí, sigue igual', 's:¿Qué mensaje de error aparece?', 'p:Token inválido'],
          ['Registro', 's:Para abrir el ticket necesito nombre y apellido.', 'p:Pablo Díaz', 's:¿En qué sector trabajás?', 'p:Compras'],
          ['Confirmación y cambios', 's:Ticket creado. Redes te llama hoy a las 15:00.', 'p:¿Puede ser mañana?', 's:Cambiado: mañana a las 10:00.'],
          ['Recordatorio', 'u:Mañana a las 10:00 te llama Redes por tu ticket. Respondé 1 para confirmar.', 'p:1', 's:¡Gracias! Queda confirmado.']],
      R: [['Aviso', 'u:Hola Pablo, tu equipo necesita una actualización. ¿Coordinamos?', 'p:Sí, ¿cuándo?', 's:Martes 10:00 o jueves 15:00.', 'p:Martes'],
          ['Validación de datos', 's:¿Seguís en Compras con la misma notebook?', 'p:Sí'],
          ['Confirmación y cambios', 's:Confirmado: martes 10:00.', 'p:¿Puede ser 11:00?', 's:Cambiado: martes 11:00.'],
          ['Recordatorio 24 h antes', 'u:Mañana a las 11:00 actualizamos tu equipo. Respondé 1 para confirmar.', 'p:1', 's:¡Gracias! Queda confirmado.']] }
  };
  var TAG = { p: 'Cliente · no se cobra', s: 'Servicio · 1.000 gratis por mes', u: 'Plantilla de utilidad · se paga' };
  var CUANDO = [
    ['WhatsApp', 'Por mensaje; servicio gratis hasta 1.000', 'Canal principal: todos lo tienen y resuelve pedido, registro, cambios y recordatorio en el mismo chat.'],
    ['Instagram DM / Messenger', 'Sin costo por mensaje', 'Puerta de entrada desde redes sociales, delegando el recordatorio a WhatsApp.'],
    ['Webchat', 'Sin costo por mensaje', 'Puerta de entrada desde la web, con WhatsApp o SMS para recordar.'],
    ['Telegram (con n8n)', 'Sin costo por mensaje', 'Cuando el volumen es alto y ya iniciaron chat con el bot, o para avisos internos del equipo.'],
    ['SMS', 'Por mensaje', 'Respaldo de recordatorios para quien no responde por WhatsApp.'],
    ['Google RCS', 'Por mensaje', 'Para seguir de cerca; hoy depende del teléfono y del operador.']
  ];

  var R = null, O = {}, S = null, B = {}, T = {};   // raíz · opciones · estado · datos del CRM · datos en uso (si se editan)

  function $(id) { return R && R.querySelector('#' + id); }
  function put(id, h) { var e = $(id); if (e) e.innerHTML = h; }
  function nf(n, d, x) { return Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: d || 0, maximumFractionDigits: x || d || 0 }); }
  function m(t) { return '<span class="m">' + t + '</span>'; }
  function ent(n) { return m(nf(n)); }
  function ars(n) { return m('$ ' + nf(n, 2)); }
  function usd(n) { return '<span class="m ui-p-usd">USD ' + nf(n, 2) + '</span>'; }
  function tar(n) { return m('USD ' + nf(n, 3, 4)); }
  function dig(t) { return esc(t).replace(/(^|[^\wáéíóúñ&#])(\d(?:[\d.,:]*\d)?)/g, '$1<span class="m">$2</span>'); }
  function may(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function num(v) { return Math.max(0, Number(v) || 0); }

  function inicial(rub) { var r = RUB[rub]; return { rub: rub, dia: r.dia, dias: r.dias, mes: r.dia * r.dias, rec: 40, cx: 7, r24: true, r2: false, rep: true, enc: false, mg: 0, canal: 'wa' }; }
  // Las tarifas salen de Contrataciones: acá sólo se reconoce cuál es cuál
  function tarifas(L) {
    var t = {};
    TAR.forEach(function (x) { var c = (L || []).filter(function (k) { return x[2].test(k.producto || ''); })[0];
      t[x[0]] = { cid: c ? c.id : '', v: c ? num(c.usd != null ? c.usd : c.costo_usd) : 0, conf: !!c && /confirmar/i.test(c.producto) }; });
    return t;
  }

  function calc() {
    var n = Math.round(num(S.mes)), nR = Math.round(n * S.rec / 100), nN = n - nR, sN = nN * S.cx, sR = nR * (S.cx - REGISTRO), srv = sN + sR,
        bon = Math.min(GRATIS, srv), exc = srv - bon, rec = (S.r24 ? n : 0) + (S.r2 ? n : 0), ext = (S.rep ? Math.round(n * CAMBIOS) : 0) + (S.enc ? n : 0),
        util = rec + nR + ext, k = 1 + num(S.mg) / 100;
    // Cada canal: qué tarifas usa y cuántos mensajes de cada una
    var can = {
      wa: { n: 'WhatsApp Business API', s: 'Todo en un chat', L: [['srv', exc], ['util', util]], ad: 5, re: 5 },
      hib: { n: 'Híbrida', s: 'Instagram o webchat + recordatorio por WhatsApp', L: [['util', util]], ad: 4, re: 5 },
      tg: { n: 'Telegram Bot + n8n', s: 'Sólo si iniciaron el chat con el bot', L: [], ad: 2, re: 3 },
      sms: { n: 'SMS', s: 'Sólo un recordatorio por contacto', L: [['sms', n]], ad: 5, re: 4 },
      rcs: { n: 'Google RCS', s: 'Según teléfono y operadora', L: [['rcs', srv + util]], ad: 2, re: 3 }
    };
    Object.keys(can).forEach(function (id) { var c = can[id];
      c.ok = T.tc > 0 && c.L.every(function (x) { return T[x[0]].v > 0; });
      c.base = c.L.reduce(function (s, x) { return s + x[1] * T[x[0]].v; }, 0); c.usd = c.base * k; c.ars = c.usd * T.tc; });
    return { n: n, nR: nR, sN: sN, sR: sR, srv: srv, bon: bon, exc: exc, rec: rec, ext: ext, util: util, fact: exc + util, bot: srv + util, can: can };
  }

  // ── dibujo ───────────────────────────────────────────────────
  function opts(L, v) { return L.map(function (x) { return '<option value="' + x[0] + '"' + (String(x[0]) === String(v) ? ' selected' : '') + '>' + x[1] + '</option>'; }).join(''); }
  function campo(id, l, c) { return '<div><label class="ui-lbl" for="ms-' + id + '">' + l + '</label>' + c + '</div>'; }
  function inp(id, v, ex) { return '<input class="ui-campo sim-num ui-num u-tr" type="number" min="0" step="any" id="ms-' + id + '" data-ms="' + id + '" value="' + v + '"' + (ex || '') + '>'; }
  function sel(id, L, v) { return '<select class="ui-campo" id="ms-' + id + '" data-ms="' + id + '">' + opts(L, v) + '</select>'; }
  function kpi(t, id, color) { return '<div class="ui-kpi ui-k-' + color + '"><div class="ui-kpi-k">' + t + '</div><div class="ui-kpi-v" id="ms-' + id + '"></div><div class="ui-kpi-s" id="ms-' + id + 's"></div></div>'; }

  function htmlCalc() {
    var r = RUB[S.rub];
    return '<div class="ui-kpis">' + kpi('Mensajes del bot', 'k1', 'p-neutro') + kpi('Bonificados', 'k2', 'p-cobrado') + kpi('Facturables', 'k3', 'p-pendiente') + kpi('Costo por mes en WhatsApp', 'k4', 'p-contratado') + '</div>' +
      '<div class="sim-dos"><div><div class="ui-lat-h">Volumen del cliente</div><div class="sim-campos">' +
        campo('rub', 'Rubro', sel('rub', Object.keys(RUB).map(function (k) { return [k, RUB[k].n]; }), S.rub)) +
        campo('dia', r.porDia, inp('dia', S.dia)) +
        campo('dias', 'Días por mes', sel('dias', DIAS.map(function (d) { return [d[0], d[0] + ' · ' + d[1]]; }), S.dias)) +
        campo('mes', may(r.pl) + ' por mes', inp('mes', S.mes)) + '</div>' +
        '<div class="ui-nota-t ui-p-pendiente u-mt6" id="ms-rango" hidden>' + dig('Fuera del rango previsto (50 a 10.000): revisá el dato.') + '</div>' +
        '<div class="u-mt10"><label class="ui-lbl" for="ms-rec">Recurrentes: <span id="ms-recv"></span></label><input type="range" class="sim-rango" min="0" max="100" step="5" id="ms-rec" data-ms="rec" value="' + S.rec + '">' +
        '<div class="ui-nota-t">El nuevo escribe primero y se registra. Al recurrente se le escribe con una plantilla y no repite el registro.</div></div>' +
        '<div class="ui-lat-h msj-sep">Flujo automatizado</div><div class="sim-campos">' +
        campo('cx', 'Mensajes por conversación', sel('cx', CX.map(function (c) { return [c[0], c[1] + ' · unos ' + c[0]]; }), S.cx)) +
        campo('mg', 'Margen sobre el costo (%)', inp('mg', S.mg)) + '</div><div class="ui-nota-t u-mt6" id="ms-cxn"></div>' +
        '<div class="u-mt10">' + CK.map(function (c) { return '<label class="u-row6 msj-ck"><input type="checkbox" data-ms="' + c[0] + '"' + (S[c[0]] ? ' checked' : '') + '><span>' + dig(c[1]) + '</span></label>'; }).join('') + '</div></div>' +
      '<div><div class="ui-lat-h">Cómo se suma</div><div id="ms-suma"></div>' +
        '<div class="msj-sep">' + uiDesp({ t: 'Ejemplo de chat: nuevo y recurrente', ic: 'chat', open: !!S.verChat, attrs: 'id="ms-dchat"' },
          '<div id="ms-chat"></div>') + '</div></div></div>';
  }
  function htmlChat() {
    var v = S.chat || 'N';
    return uiTabs([['N', 'Nuevo', 'data-ms-chat="N"'], ['R', 'Recurrente', 'data-ms-chat="R"']], v) +
      '<div class="ui-nota-t u-mb10">Ejemplo fijo de conversación estándar, con un recordatorio.</div>' +
      RUB[S.rub][v].map(function (e) { var L = e.slice(1), c = function (k) { return L.filter(function (x) { return x.charAt(0) === k; }).length; };
        return '<div class="ui-lat-h msj-sep">' + dig(e[0]) + '</div><div class="msj-chat">' + L.map(function (x) { var k = x.charAt(0);
          return '<div class="sim-msg sim-' + (k === 'p' ? 'u' : 'a') + '">' + dig(x.slice(2)) + '<div class="sim-hora' + (k === 'u' ? ' ui-p-pendiente' : k === 's' ? ' ui-p-cobrado' : '') + '">' + dig(TAG[k]) + '</div></div>'; }).join('') +
          '</div><div class="ui-nota-t u-mt6">Gasta ' + ent(c('s')) + ' de servicio y ' + ent(c('u')) + ' de utilidad</div>'; }).join('');
  }
  function htmlComp() {
    var pl = RUB[S.rub].pl, ficha = function (t, L) { return '<div class="sim-caja"><div class="sim-caja-t">' + t + '</div>' + L.map(function (p) { return '<p>' + p + '</p>'; }).join('') + '</div>'; };
    return '<div class="ui-lat-h">El mismo volumen en cada canal: <span id="ms-cn"></span> ' + pl + ' por mes</div>' +
      '<div class="u-ovx"><table class="ui-tbl msj-t"><thead><tr><th>Canal</th><th class="u-tr">USD por mes</th><th class="u-tr">ARS por mes</th><th>Qué se paga</th><th>Adopción</th><th>Recordatorios</th></tr></thead><tbody id="ms-can"></tbody></table></div>' +
      '<div class="u-mt10" id="ms-aho"></div><div class="ui-nota-t u-mt6">' + dig('Adopción y recordatorios: puntajes estimados de 1 a 5, no medidos. No incluye servidor, n8n, IA ni desarrollo.') + '</div>' +
      '<div class="ui-lat-h msj-sep">Para explicarle al cliente</div><div class="sim-tres">' +
        ficha('Telegram con n8n', ['<b>Recuerda gratis</b> si escribieron primero al bot: n8n guarda ese chat (chat_id) y puede escribirles después. No hace falta Telegram Premium.',
          '<b>No funciona</b> si sólo tenemos el celular: un bot no puede iniciar un chat con un número de teléfono.']) +
        ficha('Google RCS', ['Es el sucesor del SMS: llega a la app de Mensajes del celular, con logo verificado y botones, sin instalar nada.', 'En Argentina depende del teléfono y de la operadora. Necesita un canal de respaldo.']) +
        ficha('Microsoft Teams y Zoom', ['Sólo para coordinar equipos internos (' + dig('unos USD 4') + ' por usuario, a confirmar).', 'No aplican para atender a ' + (pl === 'pacientes' ? 'pacientes' : 'personas externas') + '.']) + '</div>' +
      '<div class="ui-lat-h msj-sep">Cuándo conviene cada canal en Argentina</div>' +
      '<div class="u-ovx"><table class="ui-tbl msj-t"><thead><tr><th>Canal</th><th>Costo</th><th>Cuándo conviene</th></tr></thead><tbody>' +
      CUANDO.map(function (f) { return '<tr>' + f.map(function (x) { return '<td>' + dig(x) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' +
      '<div class="ui-nota-t u-mt10">La híbrida supone que toda la charla ocurre en Instagram o webchat, y que dejaron su celular y aceptaron recibir mensajes.</div>';
  }
  function htmlDatos() {
    return '<div class="u-row8 msj-datos"><span>Dólar BCRA <span id="ms-vtc"></span></span><span>Servicio <span id="ms-vsrv"></span></span><span>Utilidad <span id="ms-vutil"></span></span>' +
      (O.tarFecha ? '<span' + (Date.now() - new Date(O.tarFecha) > 3 * 864e5 ? ' class="ui-p-pendiente"' : '') + '>Tarifas oficiales de Meta al ' + m(ff(new Date(O.tarFecha).toLocaleDateString('en-CA'))) + '</span>' : '') +
      (O.aplicar ? '' : '<button type="button" class="ui-lnk ui-azul u-mla" data-ms-ed="1">' + (S.edita ? 'Volver a los valores del CRM' : 'Editar') + '</button>') + '</div>' +
      (S.edita ? '<div class="msj-edit">' + campo('e-tc', 'Dólar (ARS)', inp('e-tc', T.tc || '')) + TAR.map(function (x) { return campo('e-' + x[0], x[1] + ' (USD)', inp('e-' + x[0], T[x[0]].v || '')); }).join('') + '</div>' +
        '<div class="ui-nota-t u-mb10">Sólo para simular: no se guarda. Las de WhatsApp y SMS se actualizan solas; RCS se cambia en Configuración › Contrataciones y tarifas.</div>' : '');
  }

  function pintar() {
    var tabs = uiTabs([['calc', 'Calculadora de consumo', 'data-ms-tab="calc"'], ['comp', 'Comparativa de canales (Argentina)', 'data-ms-tab="comp"']], S.tab);
    R.innerHTML = '<div class="sim msj">' + (O.aplicar ? '' : uiHd('Simulador Costos Meta', 'Cuánto cuesta por mes la mensajería de un cliente y qué canal conviene.', uiBtn('Imprimir', 'documento', 's', 'data-ms-imp="1"'))) + tabs + htmlDatos() + '<div id="ms-falta"></div>' +
      (S.tab === 'comp' ? htmlComp() : htmlCalc()) + '</div>';
    calcular(); if (S.tab !== 'comp') put('ms-chat', htmlChat());
  }
  function calcular() {
    var r = calc(), w = r.can.wa, igual = T.srv.v === T.util.v, falta = [];
    put('ms-vtc', T.tc ? ars(T.tc) + (T.tc === B.tc && O.tcFecha ? ' al ' + m(ff(O.tcFecha)) : '') : 'sin dato'); put('ms-vsrv', T.srv.v ? tar(T.srv.v) : 'sin dato'); put('ms-vutil', T.util.v ? tar(T.util.v) : 'sin dato');
    if (!T.tc) falta.push('el dólar del día'); TAR.forEach(function (x) { if (!T[x[0]].v) falta.push('la tarifa de ' + x[1]); });
    put('ms-falta', falta.length ? uiAviso('Falta ' + falta.join(', ') + '.', 'adv') : '');
    put('ms-k1', nf(r.bot)); put('ms-k2', nf(r.bon)); put('ms-k2s', 'de ' + m('1.000') + ' de servicio gratis'); put('ms-k3', nf(r.fact));
    put('ms-k4', w.ok ? '$ ' + nf(w.ars, 2) : 'Sin dato'); put('ms-k4s', w.ok ? usd(w.usd) + (num(S.mg) ? ' · con margen' : '') : '');
    put('ms-recv', m(S.rec + ' %')); put('ms-cxn', dig('Nuevo: ' + S.cx + ' de servicio. Recurrente: ' + (S.cx - REGISTRO) + ', porque no repite el registro.'));
    var rg = $('ms-rango'); if (rg) rg.hidden = r.n >= 50 && r.n <= 10000;
    var li = function (l, v, c) { return '<div class="ui-kv' + (c || '') + '"><span>' + l + '</span><span class="ui-num">' + v + '</span></div>'; };
    put('ms-suma', li('Servicio del mes<div class="ui-nota-t">' + ent(r.sN) + ' de nuevos + ' + ent(r.sR) + ' de recurrentes</div>', nf(r.srv)) +
      li('Menos los gratis del mes', '− ' + nf(r.bon)) + li('Servicio que se cobra', nf(r.exc)) +
      li('Más plantillas de utilidad<div class="ui-nota-t">recordatorios ' + ent(r.rec) + ' + reactivación ' + ent(r.nR) + ' + extras ' + ent(r.ext) + '</div>', '+ ' + nf(r.util)) +
      li('Mensajes que se cobran', nf(r.fact)) +
      (w.ok ? li(igual ? ent(r.fact) + ' × ' + tar(T.util.v) : ent(r.exc) + ' × ' + tar(T.srv.v) + ' + ' + ent(r.util) + ' × ' + tar(T.util.v), usd(w.base)) +
        (num(S.mg) ? li('Margen ' + m(nf(S.mg, 0, 2) + ' %'), '+ ' + usd(w.usd - w.base)) : '') + li('Costo por mes', ars(w.ars), ' sim-tot') : ''));

    var pt = function (v) { return m(v + ' / 5'); };
    put('ms-cn', ent(r.n));
    put('ms-can', Object.keys(r.can).map(function (id) { var c = r.can[id], nom = esc(c.n) + '<div class="ui-nota-t">' + c.s + '</div>';
      return '<tr><td>' + (O.aplicar ? '<label class="u-row8 msj-canal"><input type="radio" name="ms-canal" data-ms="canal" value="' + id + '"' + (S.canal === id ? ' checked' : '') + '><span>' + nom + '</span></label>' : nom) + '</td>' +
        '<td class="u-tr">' + (c.ok ? usd(c.usd) : 'Sin dato') + '</td><td class="u-tr">' + (c.ok ? ars(c.ars) : 'Sin dato') + '</td><td>' +
        (!c.L.length ? 'Sin costo por mensaje' : (id === 'wa' && igual ? [['util', r.fact]] : c.L).map(function (x) { return ent(x[1]) + ' × ' + tar(T[x[0]].v) + (T[x[0]].conf ? ' <span class="ui-p-pendiente">a confirmar</span>' : ''); }).join(' + ')) +
        '</td><td>' + pt(c.ad) + '</td><td>' + pt(c.re) + '</td></tr>'; }).join(''));
    var d = w.usd - r.can.hib.usd;
    put('ms-aho', !w.ok ? '' : r.exc > 0 ? 'La híbrida ahorra ' + usd(d) + ' por mes (' + ars(d * T.tc) + ') frente a hacer todo por WhatsApp.' : dig('Con este volumen la híbrida no ahorra: la charla entra en los 1.000 mensajes gratis de WhatsApp.'));
    if (O.alCalcular) { var c = r.can[S.canal]; O.alCalcular({ canal: c.n, ok: c.ok && r.n > 0, html: c.ok ? ars(c.ars) + ' · ' + usd(c.usd) : 'Sin dato' }); }
  }

  // ── eventos (cuelgan de la raíz del simulador) ───────────────
  function entrada(ev) {
    var t = ev.target, k = t.getAttribute && t.getAttribute('data-ms'); if (!k) return;
    if (k.indexOf('e-') === 0) { var q = k.slice(2); if (q === 'tc') T.tc = num(t.value); else T[q] = Object.assign({}, T[q], { v: num(t.value) }); return calcular(); }
    if (k === 'rub') { if (ev.type !== 'change') return; S = Object.assign({}, S, { rub: t.value, dia: RUB[t.value].dia, dias: RUB[t.value].dias }); S.mes = S.dia * S.dias; return pintar(); }
    if (t.type === 'checkbox') S[k] = t.checked; else if (k === 'canal') S.canal = t.value; else S[k] = num(t.value);
    if (k === 'dia' || k === 'dias') { S.mes = Math.round(S.dia * S.dias); $('ms-mes').value = S.mes; }
    if (k === 'mes') { S.dia = Math.round(S.mes / S.dias * 10) / 10; $('ms-dia').value = S.dia; }
    calcular();
    if (k === 'canal') { var f = R.querySelector('[name="ms-canal"]:checked'); if (f) f.focus(); }
  }
  function clic(ev) {
    var b = ev.target.closest('[data-ms-tab],[data-ms-chat],[data-ms-ed],[data-ms-imp]'); if (!b) return;
    if (b.hasAttribute('data-ms-imp')) return window.print();
    var d = $('ms-dchat'); if (d) S.verChat = d.classList.contains('open');
    if (b.hasAttribute('data-ms-chat')) { S.chat = b.getAttribute('data-ms-chat'); return put('ms-chat', htmlChat()); }
    if (b.hasAttribute('data-ms-ed')) { S.edita = !S.edita; if (!S.edita) T = Object.assign({}, B); return pintar(); }
    S.tab = b.getAttribute('data-ms-tab'); pintar();
  }

  return {
    // o: { tc, tcFecha, tarFecha (última lectura de la tarifa oficial), contrataciones, estado, aplicar (dentro del Cotizador), alCalcular }
    montar: function (el, o) {
      O = o || {}; B = Object.assign({ tc: num(O.tc) }, tarifas(O.contrataciones)); T = Object.assign({}, B);
      S = Object.assign(inicial(O.estado && RUB[O.estado.rub] ? O.estado.rub : 'salud'), O.estado || {}, { tab: 'calc' });
      R = document.createElement('div'); el.innerHTML = ''; el.appendChild(R);
      R.oninput = R.onchange = entrada; R.onclick = clic; pintar();
    },
    // Lo que se carga en Costos: una línea por tarifa usada, más los datos para volver a abrirlo igual
    resultado: function () {
      var c = calc().can[S.canal], e = {};
      Object.keys(inicial(S.rub)).forEach(function (k) { e[k] = S[k]; });
      return { items: c.L.filter(function (x) { return x[1] > 0; }).map(function (x) { return { cid: T[x[0]].cid, cantidad: x[1] }; }), estado: e };
    },
    // Las contrataciones que maneja el simulador (para reemplazarlas, no duplicarlas)
    cids: function (L) { var t = tarifas(L); return TAR.map(function (x) { return t[x[0]].cid; }).filter(Boolean); }
  };
})();
