/* ══════════════════════════════════════════════════════════════════════
   vistas/hoy.js · Hoy: lo que hay que mirar sí o sí
   ──────────────────────────────────────────────────────────────────────
   Reemplaza _HoyDash.html. Una sola cola, de todos los proyectos, ordenada
   por urgencia: vencidas y de hoy arriba, lo de la semana abajo. Las
   tareas vienen hechas de crm_giwa.v_tareas (= getTasksDashboard,
   validada contra el Apps Script); acá sólo se filtra y se ordena.

   Diferencia con la pantalla vieja (a propósito): «alerta» es una tarea de
   tipo Administración. La vieja preguntaba por un grupo 'alert' que el
   servidor nunca devolvía: el KPI Alertas daba siempre 0 y posponer una
   alerta usaba la función de tareas.

   Plata: cuántos cobros vencidos y cuánto hay para facturar, de las vistas
   del dashboard de Administración (v_cobros_pendientes, v_facturar_*).

   29/10/2026: se sumó lo que tenía Proyectos › Tareas (tablero-tareas.js, que
   se borró): buscador, filtros por tipo, cliente y responsable, «Más
   adelante» (lo que vence después de la semana o no tiene fecha) y las
   finalizadas. Hoy es la única pantalla de tareas.

   29/10/2026: vuelve la practicidad de la vista original. Un solo filtro de
   persona (Responsable, por defecto vos); las alertas en su propio bloque;
   cada fila se abre con el chevron o tocándola y muestra detalle, comentarios
   y comentario rápido. Acciones: cerrada ⏱ Pasar a mañana y ✓ Finalizar/Cerrar;
   abierta ✓ · Delegar · Postergar (con «Sin fecha» y aviso por Telegram, 10/12). Las que cambian
   algo piden confirmación.

   09/12/2026: el título de cada línea lleva a donde se resuelve (irADonde); la
   flecha y el resto de la fila despliegan. Una tarea común abre su ventana (10/12). Las reuniones mensuales las ven los
   tres. Menciones: sólo las no leídas.

   30/12/2026: botones directos en la fila (directas): la acción que resuelve cada tarea repetitiva, sin salir de Hoy cuando
   se puede. Con botón directo, «Finalizar» queda sólo en la fila abierta. Las reuniones mensuales las cierran Diego o Sebastián.

   PENDIENTE: la agenda (Google Calendar) vuelve a la pantalla cuando esté el puente de Google.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var H = { tareas: [], kpi: '', plata: null, q: '', tipo: '', cli: '', who: null, fin: false, users: [], ab: {}, coms: {}, panel: {}, cerr: {} };

  async function cargar() {
    var r = await Promise.all([
      db().from('v_tareas').select('*').eq('hidden', false),
      db().from('v_cobros_pendientes').select('dias'),
      db().from('v_facturar_mensuales').select('item_id,periodo_key'),
      db().from('v_facturar_saldos').select('item_id'),
      db().rpc('umbral', { clave: 'alerta_cobro_vencido_dias', por_defecto: 30 }),
      db().from('usuarios').select('mail,nombre').eq('es_giwa', true).eq('activo', true).order('orden'),
      db().from('v_mis_menciones').select('*').order('creado', { ascending: false }).limit(30),
      db().from('entregables').select('id,titulo,tipo,accesos,proyecto_id,creado').not('proyecto_id', 'is', null).gte('creado', isoMas(-14)).order('creado', { ascending: false }).limit(20),
      db().from('proyectos').select('id,nombre'),
      db().from('v_soporte_tickets').select('id,empresa_nombre,desarrollo_titulo,titulo,estado,responsable,creado').eq('cerrado', false)
    ]);
    var err = r.find(function (x) { return x.error; }); if (err) throw new Error(err.error.message);
    // Reunión mensual que no se hizo y ya le toca la siguiente: queda el registro en Soporte y la tarea pasa de mes
    if (r[0].data.some(function (t) { return !t.closed && esReunionMensual(t) && t.due && mesDespues(t.due) <= isoMas(0); })) {
      var rn = await db().rpc('reuniones_no_hechas');
      if (!rn.error && rn.data) { var rt = await db().from('v_tareas').select('*').eq('hidden', false); if (!rt.error) r[0] = rt; }
    }
    H.tareas = r[0].data; H.menc = r[6].data; H.tk = r[9].data;
    var nomP = {}; r[8].data.forEach(function (p) { nomP[p.id] = p.nombre; });
    H.nov = r[7].data.map(function (e) { var a = (e.accesos || [])[0] || {}; return { pid: e.proyecto_id, proy: nomP[e.proyecto_id] || e.proyecto_id, tipo: e.tipo || '', titulo: e.titulo || a.nombre || '', url: String(a.url || ''), creado: e.creado }; });
    H.users = r[5].data.map(function (u) { return { mail: String(u.mail || '').trim().toLowerCase(), name: u.nombre || u.mail }; });
    var dv = Number(r[4].data) || 30;
    // Abonos a facturar: los de este mes y los atrasados. La vista da el primer mes sin factura de cada uno
    H.plata = { venc: r[1].data.filter(function (c) { return c.dias !== null && c.dias >= dv; }).length,
                mens: r[2].data.filter(function (m) { return periodoLlego(m.periodo_key); }).length, saldos: r[3].data.length };
    H.ok = true;
  }

  function yo() { return String((CRM_USUARIO && CRM_USUARIO.mail) || '').trim().toLowerCase(); }
  function corto(iso) { var d = _pd(iso); return d ? String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') : ''; }

  function esReunionMensual(t) { return /reuni/i.test(t.type || '') && /mensual/i.test(t.frequency || ''); }
  function mesDespues(iso) {                      // como en la base: el 31 pasa al último día del mes siguiente
    var p = String(iso).slice(0, 10).split('-').map(Number), d = new Date(p[0], p[1], Math.min(p[2], new Date(p[0], p[1] + 1, 0).getDate()));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  // A dónde lleva el título de una tarea o alerta: al módulo y la ventana donde se resuelve.
  // Manda el tipo de alerta; el texto sólo decide en las que no lo tienen («factura» en el título de una tarea común no alcanza).
  function irADonde(t, alGuardar) {
    var tipo = t.alert_type || '', item = (t.item_ids || [])[0] || '', proy = (t.project_ids || [])[0] || '';
    var tk = /^cotizar/i.test(t.title) && String(t.detail || '').match(/TKT-\d+/);
    // Una tarea común abre su ventana: ahí se adjunta, se comenta y se delega (10/12/2026)
    if (t.closed || (!t.is_alert && !tk && !esReunionMensual(t))) return verTarea(t.id, alGuardar);
    if (tipo === 'Pago a proveedor' && t.origin) return abrirEnAdmin('gastos', { abrir: 'pago', id: t.origin });
    if (tipo === 'Facturación' || /^facturaci[oó]n ·/i.test(t.title)) return abrirEnAdmin('fact', { abrir: 'factura', item_id: item, empresa: item ? '' : t.client_name });
    if (t.cat === 'gasto') return abrirEnAdmin('gastos', { abrir: 'gasto' });
    if (t.is_alert && t.cat === 'ipc') return abrirEnAdmin('', item ? { abrir: 'ipc', item_id: item, alerta_id: t.id } : { abrir: 'sec', sec: 'aj' });
    if (t.is_alert && t.cat === 'cobro') return abrirEnAdmin('', { abrir: 'sec', sec: 'cob' });
    if (tk) return abrirTicket(tk[0]);
    if (esReunionMensual(t) && t.client_id) return verFichaEmpresa(t.client_id, alGuardar);
    if (proy) { location.hash = '#/pm/' + proy; return; }
    if (t.client_id) return verFichaEmpresa(t.client_id, alGuardar);
    return verTarea(t.id, alGuardar);
  }
  // Botones directos: [acción, ícono, texto (vacío = sólo ícono), nombre, clase]
  function directas(t) {
    if (t.closed) return [];
    if (esReunionMensual(t)) return [['agendar', 'calendario', '', 'Agendar']].concat(esMia(t) ? [['realizada', 'check', '', 'Realizada', ' h-ok']] : []);
    if (!t.is_alert) return [];
    if (t.alert_type === 'Pago a proveedor') return [['ir', 'cobro', 'Registrar pago', 'Registrar pago']];
    if (t.cat === 'ipc') return [['ipc', 'editar', 'IPC', 'Ajustar por IPC']];
    if (t.cat === 'factur') return [['facturar', 'factura', '', 'Facturar']];
    if (t.cat === 'gasto') return [['ir', 'cobro', 'Cargar gasto', 'Cargar gasto']];
    return [];
  }
  // Google Calendar con los datos puestos: en su fecha o, si ya pasó, el próximo día hábil, a las 10. Los invitados se eligen allá
  function agendar(t) {
    var d = _pd(t.due && t.due > isoMas(0) ? t.due : isoMas(1)); while (d.getDay() % 6 === 0) d.setDate(d.getDate() + 1);
    var dia = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    window.open('https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(t.title) + '&dates=' + dia + 'T100000/' + dia + 'T110000' +
      '&ctz=America/Argentina/Buenos_Aires&details=' + encodeURIComponent(t.detail || ''), '_blank', 'noopener');
  }
  function esMia(t) { return String(t.assignees || '').toLowerCase().split(',').map(function (x) { return x.trim(); }).indexOf(yo()) >= 0; }
  function nombreDe(m) { var u = H.users.find(function (x) { return x.mail === String(m || '').trim().toLowerCase(); }); return u ? u.name : String(m || '').split('@')[0]; }
  function fila(t, hoy) {
    var sub = [t.client_name, t.project_name, t.item_name].filter(Boolean).join(' · ');
    var due = t.closed ? 'cerrada' : !t.due ? 'sin fecha' : t.overdue ? 'vencida ' + corto(t.due) : t.due === hoy ? 'hoy' : corto(t.due);
    var barra = t.overdue ? 'rd' : t.is_alert ? 'wa' : t.due === hoy ? 'bl' : '';
    var id = esc(t.id), ab = !!H.ab[t.id], fin = 'Finalizar';   // un solo nombre en tareas y alertas (14/12/2026)
    var acc = function (a, icon, tip, cls) { return '<button class="btn bg xs btn-ico' + (cls || '') + '" data-hoy="' + a + '" data-id="' + id + '" data-tip="' + tip + '" aria-label="' + tip + '">' + ico(icon) + '</button>'; };
    var dir = directas(t).map(function (d) { return '<button class="btn bg xs' + (d[2] ? ' u-nw' : ' btn-ico') + (d[4] || '') + '" data-hoy="' + d[0] + '" data-id="' + id + '" data-tip="' + d[3] + '" aria-label="' + d[3] + '">' + ico(d[1]) + (d[2] ? ' ' + d[2] : '') + '</button>'; }).join('');
    // Tarea común: se finaliza con la casilla de la fila, sólo las propias (30/12/2026). Las alertas, con su botón; la reunión mensual, con Realizada
    var hecho = t.is_alert && esMia(t) && (ab || !dir) ? acc('hecho', 'check', fin, ' h-ok') : '';
    var casilla = t.is_alert || t.closed ? '' : '<span class="hoy-tilde">' + (esMia(t) && !esReunionMensual(t) ? '<input type="checkbox" data-hoyfin="' + id + '" title="' + fin + '" aria-label="' + fin + ' «' + esc(t.title) + '»">' : '') + '</span>';
    var acciones = t.closed ? '' : ab
      ? hecho + (esMia(t) ? acc('p-del', 'personas', 'Delegar') : '') + acc('p-pos', 'arena', 'Postergar')
      : acc('manana', 'manana', 'Pasar a mañana') + hecho;
    var h = '<div class="hoy-item' + (ab ? ' ab' : '') + '"><div class="hoy-row" data-hoy="tog" data-id="' + id + '"><span class="hoy-bar ' + barra + '"></span>' + casilla +
      '<span class="chev">' + ico('derecha') + '</span>' +
      '<div class="hoy-main"><div class="hoy-t" data-hoy="ir" data-id="' + id + '" title="' + esc(t.title) + '">' + esc(t.title) + '</div>' +
        (sub ? '<div class="hoy-t2">' + esc(sub) + '</div>' : '') + '</div>' +
      '<span class="hoy-due m' + (t.overdue ? ' late' : t.due === hoy ? ' today' : '') + '">' + esc(due) + '</span>' +
      '<span class="hoy-acc">' + dir + acciones + '</span></div>';
    if (ab) h += cuerpo(t);
    return h + '</div>';
  }
  // Lo de adentro: panel de la acción elegida, detalle, comentarios y comentario rápido
  function cuerpo(t) {
    var id = esc(t.id), P = H.panel[t.id], cs = H.coms[t.id], h = '<div class="hoy-body">';
    if (P === 'del') h += '<div class="hoy-panel"><span class="fl ft-lbl">Delegar a</span><div class="ft-pills">' +
        H.users.filter(function (u) { return !esMia(t) || u.mail !== yo(); }).map(function (u) {
          return '<button type="button" class="ft-pill" data-hoy="del-a" data-id="' + id + '" data-m="' + esc(u.mail) + '">' + ico('personas') + ' ' + esc(u.name) + '</button>'; }).join('') + '</div></div>';
    if (P === 'pos') h += '<div class="hoy-panel u-row8"><span class="fl ft-lbl u-m0">Postergar al</span>' + camposPostergar(t, isoMas(7)) +
        '<button class="btn bp sm" data-hoy="pos-ok" data-id="' + id + '">Postergar</button></div>';
    h += '<div class="hoy-meta">' + (t.detail ? '<div class="hoy-det">' + esc(t.detail) + '</div>' : '') +
      '<div class="u-s11-mt">' + (String(t.assignees || '').indexOf(',') > 0 ? 'Participantes' : 'Responsable') + ': ' + esc(String(t.assignees || '').split(',').filter(Boolean).map(nombreDe).join(', ') || '—') +
      (t.type ? ' · ' + esc(t.type) : '') + (t.priority ? ' · Prioridad ' + esc(t.priority) : '') + '</div></div>';
    h += '<div class="hoy-coms">' + (cs === undefined ? '<div class="u-s11-mt">Cargando comentarios…</div>' : !cs.length ? '<div class="u-s11-mt">Sin comentarios.</div>' :
      cs.slice(0, H.todos === t.id ? 50 : 3).map(function (c) {
        return '<div class="hoy-com"><span class="u-fw6">' + esc(nombreDe(c.creador)) + '</span> <span class="u-s10-mt m">' + esc(corto(c.fecha)) + '</span> ' + resaltarMenciones(esc(c.texto)) +
          (c.borrable ? ' <button class="btn bg xs btn-ico" data-hoy="com-bor" data-id="' + id + '" data-c="' + esc(c.id) + '" data-tip="Borrar comentario" aria-label="Borrar comentario">' + ico('borrar') + '</button>' : '') + '</div>'; }).join('') +
      (cs.length > 3 && H.todos !== t.id ? '<button class="hoy-go" data-hoy="todos" data-id="' + id + '">ver todos (' + cs.length + ')</button>' : '')) + '</div>';
    if (!t.closed) h += '<input class="fc hoy-nota" data-nota="' + id + '" placeholder="Comentario rápido y Enter… (@ para mencionar)" aria-label="Comentario rápido">';
    return h + '</div>';
  }
  async function comentarios(el, id) {
    var r = await db().from('comentarios').select('id,texto,fecha,creador,creado,borrable').eq('tarea_id', id).order('fecha', { ascending: false }).order('creado', { ascending: false });
    H.coms[id] = r.error ? [] : r.data; pintar(el);
  }

  // Novedades de los proyectos: lo último que se cargó en Mockups y propuestas (14 días). Sin Telegram.
  function novedades() {
    var L = H.nov || []; if (!L.length) return '<div class="hoy-vacio">Sin novedades.</div>';
    return L.map(function (n) {
      var web = /^https?:\/\//i.test(n.url);
      return '<div class="hoy-men nueva"><span class="hoy-men-h"><span>' + esc(n.proy) + ' · ' + esc(n.tipo) + '</span><span class="m u-nw">' + esc(ff(n.creado)) + '</span></span>' +
        '<span class="hoy-men-t">' + (web ? '<a class="ui-lnk ui-azul" href="' + esc(n.url) + '" target="_blank" rel="noopener">' + esc(n.titulo) + '</a>' :
          '<a class="ui-lnk ui-azul" href="#/pm/' + esc(n.pid) + '">' + esc(n.titulo || 'Ver el proyecto') + '</a>') + '</span></div>'; }).join('');
  }

  // Dónde me mencionaron y todavía no leí: quién, en qué tarea, qué dijo y cuándo. Un clic abre la conversación; el check la da por leída.
  function menciones() {
    var L = (H.menc || []).filter(function (m) { return !m.leida; }); if (!L.length) return '<div class="hoy-vacio">Sin menciones nuevas.</div>';
    return L.map(function (m) {
      var d = new Date(m.creado), hora = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      return '<div class="hoy-men-f"><button class="hoy-men nueva" data-hoy="men" data-t="' + esc(m.tarea_id) + '"><span class="hoy-men-h"><span>' + esc(nombreDe(m.creador)) + ' · ' + esc(m.titulo || m.tarea_id) + '</span>' +
        '<span class="m u-nw">' + esc(ff(d)) + ' ' + hora + '</span></span><span class="hoy-men-t">' + resaltarMenciones(esc(m.texto)) + '</span></button>' +
        '<button class="btn bg xs btn-ico" data-hoy="leida" data-t="' + esc(m.tarea_id) + '" data-tip="Leída" aria-label="Marcar como leída">' + ico('check') + '</button></div>'; }).join('');
  }

  // Tickets abiertos (02/12/2026): por empresa y desarrollo, los Nuevos primero. Se gestionan en Soporte.
  function tickets() {
    var L = (H.tk || []).slice().sort(function (a, b) {
      return String(a.empresa_nombre || '').localeCompare(String(b.empresa_nombre || ''), 'es') ||
        String(a.desarrollo_titulo || '').localeCompare(String(b.desarrollo_titulo || ''), 'es') ||
        ((a.estado === 'Nuevo' ? 0 : 1) - (b.estado === 'Nuevo' ? 0 : 1)) || String(a.creado).localeCompare(String(b.creado));
    });
    if (!L.length) return '<div class="hoy-vacio">Ningún ticket abierto.</div>';
    var h = '', emp = null, des = null;
    L.forEach(function (t) {
      if (t.empresa_nombre !== emp) {
        emp = t.empresa_nombre; des = null;
        var n = L.filter(function (x) { return x.empresa_nombre === emp; }).length;
        h += '<div class="hoy-row"><span class="u-s12">' + esc(emp || 'Sin empresa') + '</span><span class="m u-s11-mt">' + n + '</span></div>';
      }
      if (t.desarrollo_titulo !== des) { des = t.desarrollo_titulo; h += '<div class="hoy-row u-s11-mt">' + esc(String(des || 'Sin desarrollo').toUpperCase()) + '</div>'; }
      h += '<div class="hoy-row"><span class="m u-s11-mt u-nw">' + esc(t.id) + '</span>' +
        '<div class="hoy-main"><div class="hoy-t" title="' + esc(t.titulo) + '" data-abrtk="' + esc(t.id) + '">' + esc(t.titulo) + '</div>' +
        '<div class="hoy-t2">' + esc(t.responsable ? nombreDe(t.responsable) : 'Sin responsable') + '</div></div>' +
        sopEstado(t.estado) + '<span class="hoy-due m">' + esc(corto(t.creado)) + '</span>' +
        '<span class="hoy-acc">' + uiIb('abrir', 'Abrir en Soporte', '', 'data-abrtk="' + esc(t.id) + '"') + '</span></div>';
    });
    return h;
  }

  // Con un cliente elegido (30/12/2026): su próxima tarea y su próxima factura, de cualquier responsable. Sale de las tareas ya leídas
  function delCliente(hoy) {
    if (!H.cli) return '';
    var L = H.tareas.filter(function (t) { return t.client_id === H.cli && !t.closed && t.due; }).sort(function (a, b) { return String(a.due).localeCompare(String(b.due)); });
    var linea = function (rot, t) {
      return '<div class="hoy-row"><span class="u-s11-mt hoy-prox">' + rot + '</span><div class="hoy-main">' + (t ? '<div class="hoy-t" data-hoy="ir" data-id="' + esc(t.id) + '" title="' + esc(t.title) + '">' + esc(t.title) + '</div>' +
        '<div class="hoy-t2">' + esc(String(t.assignees || '').split(',').filter(Boolean).map(nombreDe).join(', ')) + '</div>' : '<span class="u-s11-mt">Sin fecha cargada</span>') + '</div>' +
        (t ? '<span class="hoy-due m' + (t.overdue ? ' late' : t.due === hoy ? ' today' : '') + '">' + (t.overdue ? 'vencida ' : '') + corto(t.due) + '</span>' : '') + '</div>'; };
    return '<div class="hoy-sec">' + linea('Próxima tarea', L.find(function (t) { return !t.is_alert; })) +
      linea('Próxima factura', L.find(function (t) { return t.is_alert && (t.alert_type === 'Facturación' || /^facturaci[oó]n ·/i.test(t.title)); })) + '</div>';
  }

  function pintar(el) {
    if (_montado !== 'hoy') return;               // se terminó de leer con otro módulo en pantalla
    var hoy = isoMas(0), sem = isoMas(7), me = yo();
    if (H.who === null) H.who = me;               // entra mostrando lo propio
    var q = H.q.toLowerCase();
    var pasan = H.tareas.filter(function (t) {
      if (H.tipo && String(t.type || '').toLowerCase().indexOf(H.tipo) < 0) return false;
      if (H.cli && t.client_id !== H.cli) return false;
      if (H.who && !esReunionMensual(t) && String(t.assignees || '').toLowerCase().indexOf(H.who) < 0) return false;
      return !q || [t.title, t.detail, t.client_name, t.project_name, t.item_name, t.id].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    var alertasAb = pasan.filter(function (t) { return !t.closed && t.is_alert; }).sort(function (a, b) { return String(a.due || '9999').localeCompare(String(b.due || '9999')); });
    var abiertas = pasan.filter(function (t) { return !t.closed && !t.is_alert; });
    var ord = function (a, b) { return (a.overdue === b.overdue ? 0 : a.overdue ? -1 : 1) || String(a.due || '9999').localeCompare(String(b.due || '9999')); };
    var ahora = abiertas.filter(function (t) { return t.due && t.due <= hoy; }).sort(ord);
    var semana = abiertas.filter(function (t) { return t.due > hoy && t.due <= sem; }).sort(ord);
    var despues = abiertas.filter(function (t) { return !t.due || t.due > sem; }).sort(ord);
    var cerradas = H.fin ? pasan.filter(function (t) { return t.closed; }).sort(function (a, b) { return String(b.due || '').localeCompare(String(a.due || '')); }) : [];
    var venc = ahora.filter(function (t) { return t.overdue; });
    var deHoy = ahora.filter(function (t) { return !t.overdue; });
    var alertas = alertasAb.filter(function (t) { return t.due && t.due <= sem; });
    if (H.kpi === 'venc') ahora = venc;
    if (H.kpi === 'hoy') ahora = deHoy;

    var P = H.plata || { venc: 0, mens: 0, saldos: 0 };   // Plata va sólo en su sección, sin recuadro arriba (14/12/2026)
    var nombre = (CRM_USUARIO && CRM_USUARIO.nombre) || '';
    var fecha = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
    var k = function (key, cls, lbl, val, sub) {
      return '<button class="kpi ' + cls + (H.kpi === key ? ' on' : '') + '" data-hoy="kpi" data-k="' + key + '">' +
        '<div class="kpi-lbl">' + lbl + '</div><div class="kpi-val">' + val + '</div><div class="kpi-sub">' + sub + '</div></button>';
    };
    var h = '<div class="hoy-head"><div><div class="hoy-h1">Buen día' + (nombre ? ', ' + esc(nombre.split(' ')[0]) : '') + '</div>' +
      '<div class="hoy-sub">' + esc(fecha.charAt(0).toUpperCase() + fecha.slice(1)) + ' · ' + ahora.length + ' para resolver</div></div>' +
      '<div class="u-row8">' + (venc.length ? '<button class="btn bg sm" data-hoy="revisar">Revisar vencidas</button>' : '') + '<button class="btn bp sm" data-hoy="nueva">' + ico('tarea') + ' Nueva tarea</button></div></div>';
    h += '<div class="kpi-grid hoy-kpis">' +
      k('venc', venc.length ? 'k-alerta' : 'k-neutro', 'Vencidas', venc.length, 'tareas atrasadas') +
      k('hoy', 'k-contratado', 'Para hoy', deHoy.length, 'vencen hoy') +
      k('alertas', alertas.length ? 'k-pendiente' : 'k-neutro', 'Alertas', alertas.length, 'de esta semana') +
      '</div>';
    var opt = function (v, t, sel) { return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(t) + '</option>'; };
    var clis = {}; H.tareas.forEach(function (t) { if (t.client_id) clis[t.client_id] = t.client_name || t.client_id; });
    h += '<div class="filtros hoy-fil"><div class="sw u-f1"><input class="fc" id="hoy-q" placeholder="Buscar tarea, cliente o proyecto…" value="' + esc(H.q) + '" aria-label="Buscar"></div>' +
      '<select class="fc" data-hoyf="tipo" aria-label="Tipo">' + [['', 'Todos los tipos'], ['tarea', 'Tarea'], ['reuni', 'Reunión'], ['administr', 'Administración']].map(function (o) { return opt(o[0], o[1], H.tipo); }).join('') + '</select>' +
      '<select class="fc" data-hoyf="cli" aria-label="Cliente">' + opt('', 'Todos los clientes', H.cli) + Object.keys(clis).sort(function (a, b) { return clis[a].localeCompare(clis[b], 'es'); }).map(function (k) { return opt(k, clis[k], H.cli); }).join('') + '</select>' +
      '<select class="fc" data-hoyf="who" aria-label="Responsable">' + opt('', 'Todos los responsables', H.who) + H.users.map(function (u) { return opt(u.mail, u.name, H.who); }).join('') + '</select>' +
      '<label class="u-row6 u-s12"><input type="checkbox" data-hoyf="fin"' + (H.fin ? ' checked' : '') + '> Finalizadas</label></div>';
    // Cada bloque se pliega con su chevron, como «Más adelante». Lo que se pliega queda así (H.cerr) · 29/10/2026
    var sec = function (k, icon, tit, n, cuerpo, extra, cls, cerradoDef) {
      var cerrado = H.cerr[k] !== undefined ? H.cerr[k] : !!cerradoDef;
      return '<details class="hoy-sec' + (cls ? ' ' + cls : '') + '" data-hsec="' + k + '"' + (cerrado ? '' : ' open') + '><summary class="hoy-sec-h">' +
        '<span class="chev">' + ico('derecha') + '</span>' + ico(icon) + ' ' + tit + (n !== null ? ' <span class="u-s11-mt">' + n + '</span>' : '') + (extra || '') + '</summary>' + cuerpo + '</details>';
    };
    var sinLeer = (H.menc || []).filter(function (m) { return !m.leida; }).length;
    var lista = function (L, vacio) { return L.length ? L.map(function (t) { return fila(t, hoy); }).join('') : '<div class="hoy-vacio">' + vacio + '</div>'; };
    H.venc = venc;
    h += delCliente(hoy) + '<div class="hoy"><div>' +
      (alertasAb.length ? sec('alertas', 'campana', 'Alertas', alertasAb.length, lista(alertasAb, ''), '', 'hoy-alertas') : '') +
      (H.kpi === 'alertas' ? '' :
        sec('ahora', 'alerta', 'Ahora', ahora.length, lista(ahora, 'Nada vencido ni para hoy.'), H.kpi ? '<button class="hoy-go" data-hoy="kpi" data-k="">ver todo</button>' : '') +
        sec('semana', 'lista', 'Esta semana', semana.length, lista(semana, 'Semana libre.')) +
        sec('despues', 'derecha', 'Más adelante', despues.length, lista(despues, 'Nada más adelante.'), '', '', !(H.q || H.cli || H.who || H.tipo)) +
        (H.fin ? sec('fin', 'check', 'Finalizadas', cerradas.length, lista(cerradas, 'Ninguna.')) : '')) +
      sec('tickets', 'chat', 'Tickets', (H.tk || []).length, tickets(), '<a class="hoy-go" href="#/soporte/tickets">Soporte</a>', '', !(H.tk || []).length) +
      '</div><div>' +
      sec('novedades', 'documento', 'Novedades', (H.nov || []).length, novedades(), '', '', !(H.nov || []).length) +
      sec('menciones', 'chat', 'Menciones', sinLeer, menciones(), '', '', !sinLeer) +
      sec('plata', 'plata', 'Plata', null,
        '<div class="hoy-plata" data-hoy="plata" data-s="cob"><span>Cobros vencidos</span><b class="m' + (P.venc ? ' u-c-rd' : '') + '">' + P.venc + '</b></div>' +
        '<div class="hoy-plata" data-hoy="plata" data-s="fact"><span>Abonos a facturar</span><b class="m">' + P.mens + '</b></div>' +
        '<div class="hoy-plata" data-hoy="plata" data-s="fact"><span>Desarrollos a facturar</span><b class="m">' + P.saldos + '</b></div>', '<a class="hoy-go" href="#/admin">Administración</a>') +
      '</div></div>';
    el.innerHTML = h;
  }

  function buscar(id) { return H.tareas.find(function (t) { return t.id === id; }); }

  // Mover la fecha (Pasar a mañana o Postergar), con confirmación. Tarea → posponer_tarea; alerta → posponer_alerta.
  async function mover(el, t, p, tit) {
    if (!(await ask('«' + t.title + '» ' + (p.f ? 'pasa al ' + ff(p.f) : 'queda sin fecha') + '.', tit, { ok: tit }))) return;
    try { await postergarTarea(t, p); } catch (e) { return toast('Error: ' + e.message, 'err'); }
    toast(p.f ? 'Pasa al ' + ff(p.f) : 'Queda sin fecha', 'ok'); delete H.panel[t.id]; await cargar(); pintar(el);
  }

  VISTAS.hoy = async function (el, op) {
    var refrescar = async function () { await cargar(); pintar(el); };
    var alGuardar = { onSave: refrescar };
    await abrirModulo(el, { id: 'hoy', texto: 'Armando el día…', forzar: op && op.forzar, cargar: cargar,
      cargado: function () { return H.ok; }, firma: function () { return JSON.stringify([H.tareas, H.plata, H.menc, H.nov, H.tk]); }, pintar: function () { pintar(el); } });
    if (!el._hoySec) {                            // recordar qué bloque quedó plegado
      el._hoySec = true;
      el.addEventListener('toggle', function (ev) { var d = ev.target; if (_montado === 'hoy' && d.matches && d.matches('details[data-hsec]')) H.cerr[d.getAttribute('data-hsec')] = !d.open; }, true);
    }
    el.onkeydown = async function (ev) {
      var id = ev.target.getAttribute && ev.target.getAttribute('data-nota');
      if (!id || ev.key !== 'Enter' || !ev.target.value.trim()) return;
      ev.preventDefault();
      var txt = ev.target.value.trim(); ev.target.disabled = true;
      var r = await db().rpc('comentar', { p: { tarea_id: id, texto: txt, estado: 'Normal' } });
      ev.target.disabled = false;
      if (r.error) return toast(r.error.message, 'err');
      toast('Comentario guardado', 'ok'); await comentarios(el, id);
      var n = el.querySelector('[data-nota="' + id + '"]'); if (n) n.focus();
    };
    el.oninput = function (ev) {
      if (ev.target.id !== 'hoy-q') return;
      var pos = ev.target.selectionStart; H.q = ev.target.value; pintar(el);
      var n = document.getElementById('hoy-q'); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    };
    el.onchange = async function (ev) {
      var fid = ev.target.getAttribute && ev.target.getAttribute('data-hoyfin');
      if (fid) { ev.target.disabled = true; if (!(await tareaTildar(buscar(fid), alGuardar))) pintar(el); return; }   // si falla, vuelve sin tildar
      var f = ev.target.getAttribute && ev.target.getAttribute('data-hoyf'); if (!f) return;
      H[f] = f === 'fin' ? ev.target.checked : ev.target.value; pintar(el);
    };
    el.onclick = async function (ev) {
      if (ev.target.closest('input,select,label')) return;
      var b = ev.target.closest('[data-hoy]'); if (!b) return;
      var a = b.getAttribute('data-hoy'), t = buscar(b.getAttribute('data-id'));
      if (a === 'kpi') {
        var k = b.getAttribute('data-k');
        if (k === 'plata') { location.hash = '#/admin'; return; }
        H.kpi = H.kpi === k ? '' : k; return pintar(el);
      }
      if (a === 'plata') return abrirEnAdmin('', { abrir: 'sec', sec: b.getAttribute('data-s') });
      if (a === 'nueva') return nuevaTarea({}, alGuardar);
      if (a === 'revisar') return revisarVencidas(H.venc.slice(), alGuardar);
      if (a === 'men') {
        return verTarea(b.getAttribute('data-t'), { ir: 'comentar', onSave: alGuardar.onSave });
      }
      if (a === 'leida') {                        // el check saca las menciones de esa tarea; abrirla, no (10/12/2026)
        var tid = b.getAttribute('data-t'); b.disabled = true;
        var rl = await db().rpc('menciones_leer', { tid: tid });
        if (rl.error) { b.disabled = false; return toast(rl.error.message, 'err'); }
        (H.menc || []).forEach(function (m) { if (m.tarea_id === tid) m.leida = true; });
        return pintar(el);
      }
      if (!t) return;
      if (a === 'ir') return irADonde(t, alGuardar);
      if (a === 'agendar') return agendar(t);
      var item = (t.item_ids || [])[0] || '';
      if (a === 'ipc') return item ? abrirAjusteIPC({ item_ids: [item], alerta_id: t.id, onSave: refrescar }) : irADonde(t, alGuardar);
      if (a === 'facturar') return abrirFactura({ item_id: item, empresa: item ? '' : t.client_name }, alGuardar);
      if (a === 'realizada') {                    // finalizar_tarea la pasa de mes y la deja hecha en Soporte › Mensual
        if (!(await ask('«' + t.title + '» queda como realizada en Soporte › Mensual. La próxima es el ' + ff(mesDespues(t.due)) + '.', 'Reunión realizada', { ok: 'Realizada' }))) return;
        var rr = await db().rpc('finalizar_tarea', { tid: t.id, nota: '' });
        if (rr.error) return toast(rr.error.message, 'err');
        toast('Reunión realizada · la próxima es el ' + ff(rr.data.next), 'ok'); return refrescar();
      }
      if (a === 'com-bor') {
        if (await borrarComentario(b.getAttribute('data-c'))) { await cargar(); return comentarios(el, t.id); }
        return;
      }
      if (a === 'tog') { H.ab[t.id] = !H.ab[t.id]; if (H.ab[t.id] && H.coms[t.id] === undefined) comentarios(el, t.id); return pintar(el); }
      if (a === 'hecho') return tareaHecha(t, alGuardar);
      if (a === 'manana') return mover(el, t, { f: isoMas(1) }, 'Pasar a mañana');
      if (a === 'p-del' || a === 'p-pos') { var k = a.slice(2); H.panel[t.id] = H.panel[t.id] === k ? '' : k; return pintar(el); }
      if (a === 'todos') { H.todos = t.id; return pintar(el); }
      if (a === 'pos-ok') { var p = leerPostergar(t); return p && mover(el, t, p, 'Postergar'); }
      if (a === 'del-a') {
        var m = b.getAttribute('data-m');
        if (!(await ask('«' + t.title + '» pasa a ' + nombreDe(m) + '. Le llega el aviso por Telegram.', 'Delegar', { ok: 'Delegar' }))) return;
        var rd = await db().rpc('delegar_tarea', { tid: t.id, a: m, nota: '' });
        if (rd.error) return toast(rd.error.message, 'err');
        toast('Delegada a ' + nombreDe(m), 'ok'); delete H.panel[t.id]; return refrescar();
      }
    };
  };
  VISTAS.hoy.precargar = cargar;
})();
