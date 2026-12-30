/* ══════════════════════════════════════════════════════════════════════
   vistas/soporte.js · Soporte (el equipo)
   ──────────────────────────────────────────────────────────────────────
   Los pedidos de los clientes, que antes vivían en el portal de Apps Script
   (soporte-gs). Acá el equipo los ve todos, los responde, los clasifica y
   los resuelve. El cliente entra por su portal (funciones portal_*).

   Cada número sale de la base: v_soporte_tickets trae la clasificación, las
   horas, la tarifa y el costo ya calculados (v_soporte_clasif, v_soporte_reparto).
   Las acciones son funciones de la base: soporte_crear, soporte_nota,
   soporte_actualizar, soporte_resolver, soporte_relacionado y soporte_adjunto.
   Los archivos van al bucket privado «soporte»: <empresa>/<ticket>/<archivo>.

   Etapa 3a (06/11/2026): lista, ficha, responder, resolver y nuevo ticket.
   Dos pantallas (17/12/2026): Tickets (lo que hay para aprobar y los tickets agrupados por empresa) y
   Mensual (una línea por cliente: reunión, reporte opcional, horas y a facturar; absorbe el Tablero y los Reportes).
   La línea a facturar se crea sola al cerrar un ticket Facturable (trigger linea_al_cerrar).
   «Subir reporte» (soporte_guardar_reporte + soporte_publicar_reporte): cierra los tickets elegidos y deja su mail
   en Mails por enviar; el cliente lo ve recién cuando ese mail se aprueba.
   Invitaciones y Ayuda son botones de la cabecera.
   Etapa 3d: Invitaciones (link #/soporte/accesos): empresas habilitadas (soporte_guardar_empresa) y qué mails
   entran (soporte_acceso). Entra sólo quien se habilita a mano.
   Etapa 5: «Crear usuario» llama a la Edge Function soporte-invitar (crea el usuario de
   Supabase Auth con la service_role, que vive sólo allá) y copia el link del portal.
   Etapa 6: los mails salen por el cartero (tools/cartero): la base los deja en
   soporte_mail_cola. Responder y Resolver avisan al cliente (se puede destildar);
   un ticket cargado por GIWA, sólo si se tilda. Mails: estado del cartero y su clave.
   Los borradores se revisan en el módulo Mails por enviar (js/vistas/mails.js).
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var S = { d: null, sub: 'tickets', filtro: 'activos', emp: '', resp: '', busca: '', t: null, per: _hoyLocal().slice(0, 7), abre: {} };
  var SUBS = ['tickets', 'mensual', 'accesos'], VIEJAS = { tablero: 'mensual', reportes: 'mensual' };   // los links viejos siguen andando
  var PORTAL_URL = 'https://crm.giwa-ia.com/soporte/';
  var FILTROS = [['activos', 'Activos'], ['Cerrado', 'Cerrados'], ['todos', 'Todos']];
  var MENSUAL = 'Mantenimiento mensual', GESTION = 'Gestión de tickets';
  // Estado del ticket (automático desde 03/12/2026): Nuevo → En proceso → Cerrado; colores en UI_EST_TK (ui.js)
  // El estado del ticket con el mismo color en todas las pantallas (Hoy, ficha del proyecto, Soporte) · 02/12/2026
  window.sopEstado = function (e) { return uiEstTicket(e); };
  var COL_CLA = { 'Garantía': 'ui-e-garantia', 'Mantenimiento mensual': 'ui-p-abono', 'Facturable': 'ui-p-pendiente', 'A cotizar': 'ui-e-negociacion', 'Sin clasificar': 'ui-p-neutro' };
  function $(id) { return document.getElementById(id); }
  function v(id) { return String(($(id) || {}).value || '').trim(); }
  function N(x) { return Number(x) || 0; }
  function hs(h) { h = N(h); return h ? String(Math.round(h * 100) / 100).replace('.', ',') + ' h' : '—'; }
  function fh(iso) { if (!iso) return ''; var d = new Date(iso); return ff(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function chip(txt, mapa) { return txt ? '<span class="ui-st ' + (mapa[txt] || 'ui-p-neutro') + '">' + esc(txt) + '</span>' : ''; }
  function opts(lista, val, vacio) {
    return (vacio != null ? '<option value="">' + esc(vacio) + '</option>' : '') + lista.map(function (x) {
      var k = Array.isArray(x) ? x[0] : x, t = Array.isArray(x) ? x[1] : x;
      return '<option value="' + esc(k) + '"' + (k === val ? ' selected' : '') + '>' + esc(t) + '</option>';
    }).join('');
  }
  function lista(clave) { return String((S.d.cfg[clave] || '')).split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
  function nombre(mail) {
    mail = String(mail || '').toLowerCase(); if (!mail) return '';
    var u = S.d.usu.find(function (x) { return String(x.mail || '').toLowerCase() === mail; }); if (u) return u.nombre;
    var c = S.d.cons.find(function (x) { return String(x.email || '').toLowerCase() === mail; });
    return c ? ((c.nombre || '') + ' ' + (c.apellido || '')).trim() : mail;
  }
  async function rpc(fn, args) { var r = await db().rpc(fn, args); if (r.error) throw new Error(r.error.message); return r.data; }

  async function cargar() {
    var r = await Promise.all([
      db().from('v_soporte_tickets').select('id,creado,actualizado,empresa_id,empresa_nombre,desarrollo_id,desarrollo_titulo,proyecto_nombre,tipo,titulo,prioridad,estado,clasificacion,responsable,solicitante,vence,horas,horas_facturables,costo,comentarios,cerrado').order('actualizado', { ascending: false }),
      db().from('empresas').select('id,nombre,logo').order('nombre'),
      db().from('usuarios').select('mail,nombre,es_giwa,activo').eq('es_giwa', true),
      db().from('contactos').select('email,nombre,apellido,empresa_id,telefono'),
      db().from('cot_config').select('clave,valor').like('clave', 'Soporte_%'),
      db().from('v_soporte_cuentas_mes').select('*'),
      db().from('soporte_reportes').select('id,empresa_id,desarrollo_id,periodo,tipo,titulo,estado,publicado,enviado_a,actualizado').order('periodo', { ascending: false, nullsFirst: false }).order('creado', { ascending: false }),
      db().from('soporte_empresas').select('*'),
      db().from('soporte_accesos').select('*').order('mail'),
      db().from('v_soporte_desarrollos').select('id,titulo,mant_de,empresa_id,estado_id,cupo_horas,es_mantenimiento,vigente').eq('ganado', true),
      db().from('v_soporte_por_autorizar').select('*').order('orden'),
      db().from('soporte_reuniones').select('empresa_id,mes,fecha,usuario'),
      db().from('soporte_adjuntos').select('id,reporte_id,nombre,ruta,drive_id').not('reporte_id', 'is', null).order('id'),
      db().rpc('soporte_por_aprobar')
    ]);
    var err = r.find(function (x) { return x.error; }); if (err) throw new Error(err.error.message);
    S.d = { tk: r[0].data, emps: r[1].data, usu: r[2].data.filter(function (u) { return u.activo !== false; }), cons: r[3].data,
            cfg: r[4].data.reduce(function (o, c) { o[c.clave] = c.valor; return o; }, {}), cm: r[5].data, rep: r[6].data, se: r[7].data, acc: r[8].data, gan: r[9].data, mm: r[9].data.filter(function (x) { return x.es_mantenimiento && x.vigente; }),
            aut: r[10].data, reu: r[11].data, radj: r[12].data, apr: r[13].data || { mails: 0, reportes: [] } };
  }

  // ── la lista ─────────────────────────────────────────────────
  function filtrados() {
    var q = S.busca;
    return S.d.tk.filter(function (t) {
      if (S.filtro === 'activos' ? t.cerrado : (S.filtro !== 'todos' && t.estado !== S.filtro)) return false;
      if (S.resp && String(t.responsable || '').toLowerCase() !== S.resp) return false;
      return !q || [t.id, t.titulo, t.empresa_nombre, t.desarrollo_titulo, t.solicitante].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  // Un ticket cerrado no se cotiza: la clasificación «A cotizar» sólo se muestra mientras está abierto
  function chipCla(t) { return t.cerrado && t.clasificacion === 'A cotizar' ? '<span class="u-c-mt">—</span>' : chip(t.clasificacion, COL_CLA); }
  // Lo que espera una decisión: horas de soporte por autorizar y mails de Soporte sin aprobar. Siempre a la vista.
  function htmlAprobar() {
    var A = S.d.aut, m = N(S.d.apr.mails);
    return '<div class="sec">Para aprobar</div>' + (!A.length && !m ? '<div class="ui-nota-t u-mb12">Nada por ahora: ni horas de soporte ni mails.</div>' :
      '<div class="u-mb12">' + A.map(function (x) {
        return '<div class="ui-linea"><span class="ui-f1">' + esc(x.titulo) + ' <span class="ui-nota-t">· ' + esc([x.empresa, x.proyecto].filter(Boolean).join(' · ')) + '</span></span>' +
          '<span class="m">' + hs(x.horas) + '</span><span class="m ui-p-pendiente">' + fmt(x.monto) + '</span>' + uiBtn('Autorizar y facturar', 'factura', 's', 'data-saut="' + esc(x.item_id) + '"') + '</div>';
      }).join('') + (m ? '<div class="ui-linea"><span class="ui-f1"><span class="m">' + m + '</span> ' + (m === 1 ? 'mail de Soporte espera' : 'mails de Soporte esperan') + ' tu aprobación</span><a class="btn bg sm" href="#/mails">' + ico('mail') + ' Revisar</a></div>' : '') + '</div>');
  }
  function htmlLista() {
    var A = S.d.tk.filter(function (t) { return !t.cerrado; });
    var kpis = '<div class="ui-kpis">' +
      uiKpi('Activos', String(A.length), 'principal', '', '', 'Tickets sin resolver') +
      uiKpi('Sin responder', String(A.filter(function (t) { return t.estado === 'Nuevo'; }).length), 'p-pendiente', '', '', 'Tickets nuevos: nadie de GIWA respondió todavía') +
      uiKpi('A cotizar', String(A.filter(function (t) { return t.clasificacion === 'A cotizar'; }).length), 'p-neutro', '', '', 'Pedidos de algo nuevo, todavía abiertos: tienen su tarea de cotización') +
      '</div>';
    var fil = '<div class="ui-tabs" role="group" aria-label="Estado">' + FILTROS.map(function (f) {
      return '<button class="ui-tab' + (S.filtro === f[0] ? ' on' : '') + '" data-sfil="' + esc(f[0]) + '">' + esc(f[1]) + '</button>'; }).join('') + '</div>' +
      '<div class="u-row8 u-mb8"><select class="fc u-wauto" id="sop-resp" aria-label="Responsable">' + opts(S.d.usu.map(function (u) { return [String(u.mail).toLowerCase(), u.nombre]; }), S.resp, 'Cualquier responsable') + '</select></div>';
    var L = filtrados(), G = [], hoy = _hoyLocal();
    if (!L.length) return htmlAprobar() + kpis + fil + '<div class="empty">' + (S.filtro === 'activos' && !S.busca && !S.resp ? 'No hay tickets activos.' : 'Ningún ticket con este filtro.') + '</div>';
    L.forEach(function (t) { var g = G.find(function (x) { return x.id === t.empresa_id; }); if (!g) G.push(g = { id: t.empresa_id, n: t.empresa_nombre || t.empresa_id, L: [] }); g.L.push(t); });
    G.sort(function (a, b) { return a.n.localeCompare(b.n); });
    return htmlAprobar() + kpis + fil + G.map(function (g) {
      var em = S.d.emps.find(function (e) { return e.id === g.id; }) || {}, k = 'tk|' + S.filtro + '|' + g.id;
      var cta = ['Nuevo', 'En proceso'].map(function (e) { var n = g.L.filter(function (t) { return t.estado === e; }).length; return n ? '<span class="ui-e-' + UI_EST_TK[e][0] + ' sop-cta"><span class="ui-num">' + n + '</span> ' + (e === 'Nuevo' ? (n === 1 ? 'nuevo' : 'nuevos') : 'en proceso') + '</span>' : ''; }).join('');
      var open = S.abre[k] != null ? S.abre[k] : (S.filtro === 'activos' || !!S.busca || G.length === 1);
      return uiDesp({ logo: uiLogo(g.n, em.logo), th: esc(g.n) + cta, n: g.L.length, open: open, attrs: 'data-sgr="' + esc(k) + '"' },
        '<div class="u-ovx"><table class="tbl sop-tbl"><thead><tr><th>Ticket</th><th>Pedido y desarrollo</th><th>Estado</th><th>Clasificación</th><th>Responsable</th><th class="u-tr">Horas</th><th class="u-tr">Actualizado</th><th></th></tr></thead><tbody>' +
        g.L.map(function (t) {
          var vencido = t.vence && !t.cerrado && t.vence < hoy;
          return '<tr><td class="m u-nowrap">' + uiPrioridad(t.prioridad) + esc(t.id) + '</td>' +
            '<td><div>' + esc(t.titulo) + '</div><div class="sop-des">' + esc(t.desarrollo_titulo || 'Sin desarrollo') + (vencido ? ' · <span class="u-c-rd">venció <span class="m">' + esc(ff(t.vence)) + '</span></span>' : '') + '</div></td>' +
            '<td>' + uiEstTicket(t.estado) + '</td><td>' + chipCla(t) + '</td><td>' + esc(t.responsable ? nombre(t.responsable) : '—') + '</td><td class="m u-tr">' + hs(t.horas) + '</td><td class="m u-tr">' + esc(ff(t.actualizado)) + '</td>' +
            '<td class="u-tr">' + uiIb('abrir', 'Abrir el ticket', '', 'data-sver="' + esc(t.id) + '"') + '</td></tr>';
        }).join('') + '</tbody></table></div>');
    }).join('');
  }
  function pintar(el) {
    if (_montado !== 'soporte' || !el.querySelector('#sop-cuerpo')) return;
    marcarSub(S.sub);
    el.querySelector('#sop-q').hidden = S.sub !== 'tickets';
    el.querySelector('#sop-cuerpo').innerHTML = S.sub === 'mensual' ? htmlMensual() : S.sub === 'accesos' ? htmlAccesos() : htmlLista();
    el.querySelector('#sop-nuevo').innerHTML = S.sub === 'mensual' ? uiIco('subir') + 'Subir reporte' : uiIco('mas') + 'Nuevo ticket';
    el.querySelector('#sop-nuevo').hidden = S.sub === 'accesos';
    el.querySelector('#sop-acc').innerHTML = S.sub === 'accesos' ? uiIco('izquierda') + 'Volver a Tickets' : uiIco('candado') + 'Invitaciones';
  }


  // ── Mensual: qué se hizo con cada cliente en el mes ──
  // La reunión es una por empresa. El reporte está hecho cuando se aprueba su mail.
  function reporteDe(m) {
    var L = S.d.rep.filter(function (r) { return r.empresa_id === m.empresa_id && r.periodo === S.per && r.tipo === MENSUAL && (!r.desarrollo_id || r.desarrollo_id === m.id || (m.mant_de || []).indexOf(r.desarrollo_id) >= 0); });
    return L.find(function (r) { return r.estado === 'Publicado'; }) || L[0] || null;
  }
  function estRep(r) {
    return r.estado === 'Publicado' ? '<span class="ui-st ui-e-finalizado">' + uiIco('check') + 'Publicado</span>'
      : S.d.apr.reportes.indexOf(r.id) >= 0 ? '<a class="ui-st ui-p-pendiente" href="#/mails">' + uiIco('mail') + 'Mail por aprobar</a>' : '<span class="ui-st ui-p-neutro">Borrador</span>';
  }
  function adjRep(id) { return S.d.radj.filter(function (a) { return a.reporte_id === id; }).map(adjHtml).join(''); }
  // Resumen (30/12/2026): una línea por cliente con reunión, reporte (opcional), horas y monto a facturar; el resto, en «Ver detalle».
  // Van los clientes con MMR vigente y los que tienen horas cargadas en el mes.
  function htmlMensual() {
    var G = [], M = S.d.mm.filter(function (m) { return !S.emp || m.empresa_id === S.emp; }), H = S.d.cm.filter(function (x) { return x.mes === S.per && (!S.emp || x.empresa_id === S.emp); });
    var suma = function (L, k) { return L.reduce(function (a, x) { return a + N(x[k]); }, 0); };
    var grupo = function (e) { var g = G.find(function (x) { return x.id === e; }); if (!g) G.push(g = { id: e, n: empNom(e), L: [], H: [] }); return g; };
    M.forEach(function (m) { grupo(m.empresa_id).L.push(m); });
    H.forEach(function (x) { if (N(x.mant) + N(x.fact) + N(x.gar) + N(x.a_facturar)) grupo(x.empresa_id).H.push(x); });
    G.sort(function (a, b) { return a.n.localeCompare(b.n); });
    var reuDe = function (e) { return S.d.reu.find(function (x) { return x.empresa_id === e && x.mes === S.per; }); };
    var emps = S.d.emps.filter(function (e) { return e.id === S.emp || S.d.mm.some(function (m) { return m.empresa_id === e.id; }) || S.d.rep.some(function (r) { return r.empresa_id === e.id; }) || S.d.tk.some(function (t) { return t.empresa_id === e.id; }); });
    var h = '<div class="u-row8 u-mb8"><label class="fl u-m0" for="sop-per">Mes</label><input class="fc u-wauto" type="month" id="sop-per" value="' + esc(S.per) + '">' +
      '<select class="fc u-wauto" id="sop-emp" aria-label="Empresa">' + opts(emps.map(function (e) { return [e.id, e.nombre]; }), S.emp, 'Todas las empresas') + '</select></div>';
    // las del mantenimiento contra las contratadas; aparte, las que se facturan y las sin cargo
    var horas = function (L, cupo) {
      var us = suma(L, 'mant'), fa = suma(L, 'fact'), ga = suma(L, 'gar');
      return (us ? hs(us) : '0 h') + (cupo ? ' de ' + hs(cupo) : '') + (fa ? '<div class="ui-p-pendiente">+' + hs(fa) + ' a facturar</div>' : '') + (ga ? '<div class="u-c-mt">+' + hs(ga) + ' sin cargo</div>' : '');
    };
    var plata = function (L) { var p = suma(L, 'a_facturar'); return p ? '<span class="ui-p-pendiente">' + fmt(p) + '</span>' : '—'; };
    var conMM = G.filter(function (g) { return g.L.length; }), env = 0;
    var filas = G.map(function (g) {
      var ru = reuDe(g.id), R = [], falta = null;
      g.L.forEach(function (m) { var r = reporteDe(m); if (!r) falta = falta || m; else if (R.indexOf(r) < 0) R.push(r); });
      env += R.filter(function (r) { return r.estado === 'Publicado'; }).length;
      return '<tr><td><span' + (g.L.length ? ' data-tip="' + esc(g.L.map(function (m) { return m.titulo; }).join(' · ')) + '"' : '') + '>' + esc(g.n) + '</span></td><td>' +
        (g.L.length ? '<label class="u-row6"><input type="checkbox" data-sreu="' + esc(g.id) + '"' + (ru ? ' checked' : '') + ' aria-label="Reunión de ' + esc(g.n) + '"> ' +
          (ru ? '<span data-tip="' + esc('La tildó ' + nombre(ru.usuario)) + '">Hecha <span class="m">' + esc(ff(ru.fecha)) + '</span></span>' : '<span class="u-c-mt">Pendiente</span>') + '</label>' : '<span class="u-c-mt">—</span>') + '</td><td>' +
        R.map(function (r) { return '<div>' + estRep(r) + ' ' + uiIb('editar', 'Abrir el reporte', 'edi', 'data-srep="' + esc(r.id) + '"') + '<div class="sop-adjs">' + adjRep(r.id) + '</div></div>'; }).join('') +
        (falta ? uiBtn('Subir', 'subir', 's', 'data-ssub="' + esc(falta.id) + '"') : R.length ? '' : '<span class="u-c-mt">—</span>') + '</td>' +
        '<td class="m u-tr u-nowrap">' + horas(g.H, suma(g.L, 'cupo_horas')) + '</td><td class="m u-tr u-nowrap">' + plata(g.H) + '</td></tr>';
    }).join('');
    h += !G.length ? '<div class="empty">No hay MMR vigentes con este filtro.</div>' :
      '<div class="card card-tabla u-p0 u-ovx"><table class="tbl sop-tbl"><thead><tr><th>Cliente</th><th>Reunión</th><th>Reporte</th><th class="u-tr">Horas</th><th class="u-tr">A facturar</th></tr></thead><tbody>' + filas + '</tbody>' +
      '<tfoot><tr><td>Total</td><td><span class="m">' + conMM.filter(function (g) { return reuDe(g.id); }).length + '</span> de <span class="m">' + conMM.length + '</span></td><td><span class="m">' + env + '</span> ' + (env === 1 ? 'enviado' : 'enviados') + '</td>' +
        '<td class="m u-tr u-nowrap">' + horas(H, suma(M, 'cupo_horas')) + '</td><td class="m u-tr u-nowrap">' + plata(H) + '</td></tr></tfoot></table></div>';
    var L = S.d.rep.filter(function (r) { return !S.emp || r.empresa_id === S.emp; });
    return h + '<div class="u-mt10"></div>' + uiDesp({ ic: 'lineas', t: 'Ver detalle', open: !!S.abre.detalle, attrs: 'data-sgr="detalle"' },
      htmlHoras() + '<div class="sec u-mt10">Todos los reportes</div>' + htmlReportes(L));
  }
  // Horas por período: el detalle que antes era el Tablero
  // Las horas y el monto de cada desarrollo vienen hechos de v_soporte_cuentas_mes; acá sólo se suman las filas
  // que se ven (la empresa elegida) para los recuadros de arriba.
  function mesMas(m, n) { var p = m.split('-'), d = new Date(+p[0], +p[1] - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function nomMes(m) { var p = m.split('-'); return ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'][+p[1] - 1] + ' ' + p[0].slice(2); }
  function htmlHoras() {
    var F = S.d.cm.filter(function (x) { return !S.emp || x.empresa_id === S.emp; });
    var delMes = function (m) { return F.filter(function (x) { return x.mes === m; }); };
    var suma = function (L, k) { return L.reduce(function (a, x) { return a + N(x[k]); }, 0); };
    var M = delMes(S.per), ant = delMes(mesMas(S.per, -1));
    var hMes = suma(M, 'mant') + suma(M, 'fact') + suma(M, 'gar'), hAnt = suma(ant, 'mant') + suma(ant, 'fact') + suma(ant, 'gar');
    var mants = M.filter(function (x) { return x.es_mantenimiento; }), cupo = suma(mants, 'cupo');
    var h =
      '<div class="ui-kpis">' +
        uiKpi('Horas del mes', hs(hMes), 'principal', 'mes anterior ' + hs(hAnt), '', 'Todas las horas cargadas con fecha de trabajo en el período') +
        uiKpi('Mantenimiento usado', cupo ? Math.round(suma(mants, 'mant') * 100 / cupo) + '%' : '—', 'p-abono', cupo ? hs(suma(mants, 'mant')) + ' de ' + hs(cupo) : 'sin mantenimientos con horas', '', 'Horas del mes contra las contratadas de cada mantenimiento') +
        uiKpi('A facturar', fmt(suma(M, 'a_facturar')), 'p-pendiente', hs(suma(M, 'fact')) + ' facturables', '', 'Horas facturables del mes (exceden el mantenimiento o no tienen) × la tarifa de cada ticket') +
      '</div>' + grafHoras(F);
    if (!M.length) return h + '<div class="empty">No hay horas cargadas en ' + esc(nomMes(S.per)) + '.</div>';
    return h + '<div class="sec u-mt10">Por desarrollo · ' + esc(nomMes(S.per)) + '</div><div class="card card-tabla u-p0 u-ovx"><table class="tbl"><thead><tr><th>Empresa</th><th>Desarrollo</th>' +
      '<th class="u-tr">Contratadas</th><th class="u-tr">Usadas</th><th class="u-tr">Disponibles</th><th class="u-tr">Facturables</th><th class="u-tr">Sin cargo</th><th class="u-tr">A facturar</th><th>Facturado</th></tr></thead><tbody>' +
      M.sort(function (a, b) { return (a.empresa_nombre + a.desarrollo).localeCompare(b.empresa_nombre + b.desarrollo); }).map(function (x) {
        var k = esc(JSON.stringify({ e: x.empresa_id, d: x.cuenta_id || '', h: x.fact, n: x.desarrollo }));
        return '<tr><td>' + esc(x.empresa_nombre) + '</td><td>' + esc(x.desarrollo) + '</td>' +
          '<td class="m u-tr">' + (x.es_mantenimiento ? hs(x.cupo) : '—') + '</td><td class="m u-tr">' + hs(x.mant) + '</td><td class="m u-tr">' + (x.es_mantenimiento ? hs(x.disponibles) : '—') + '</td>' +
          '<td class="m u-tr' + (N(x.fact) ? ' ui-p-pendiente' : '') + '">' + hs(x.fact) + '</td><td class="m u-tr">' + hs(x.gar) + '</td>' +
          '<td class="m u-tr">' + (N(x.a_facturar) ? fmt(x.a_facturar) : '—') + '</td><td>' +
          (x.facturado_id ? '<span class="ui-st ui-e-finalizado" data-tip="' + esc('Marcado por ' + nombre(x.facturado_por) + ' · línea ' + x.facturado_sop) + '">' + uiIco('check') + esc(ff(x.facturado_fecha)) + '</span> ' + uiIb('cerrar', 'Desmarcar', '', 'data-sdesfac="' + k + '"')
            : '<span class="u-c-mt">—</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  // Horas de los últimos 6 meses: mantenimiento, facturables y sin cargo, apiladas
  function grafHoras(F) {
    var meses = [], i; for (i = 5; i >= 0; i--) meses.push(mesMas(S.per, -i));
    var V = meses.map(function (m) { var L = F.filter(function (x) { return x.mes === m; }), s = function (k) { return L.reduce(function (a, x) { return a + N(x[k]); }, 0); }; return { m: m, a: s('mant'), f: s('fact'), g: s('gar') }; });
    var tope = Math.max.apply(null, [1].concat(V.map(function (x) { return x.a + x.f + x.g; }))), paso = Math.max(1, Math.ceil(tope / 4));
    var W = 640, H = 200, izq = 40, abajo = 22, arriba = 8, bw = (W - izq) / V.length, max = paso * 4, piso = H - abajo;
    var y = function (v) { return piso - v * (piso - arriba) / max; }, f = function (v) { return v.toFixed(1); }, h = '';
    for (var g = 0; g <= max; g += paso) h += '<line class="fs-grid" x1="' + izq + '" x2="' + W + '" y1="' + f(y(g)) + '" y2="' + f(y(g)) + '"/><text class="fs-eje" x="' + (izq - 6) + '" y="' + f(y(g) + 3) + '">' + g + ' h</text>';
    V.forEach(function (x, i) {
      var a = izq + i * bw + bw * 0.28, w = bw * 0.44, base = 0;
      [['a', 'sop-b-mant'], ['f', 'sop-b-fact'], ['g', 'sop-b-gar']].forEach(function (p) {
        if (x[p[0]] > 0) h += '<rect class="' + p[1] + '" x="' + f(a) + '" y="' + f(y(base + x[p[0]])) + '" width="' + f(w) + '" height="' + f(Math.max(0, y(base) - y(base + x[p[0]]) - 1)) + '" rx="2"/>';
        base += x[p[0]];
      });
      h += '<text class="fs-mes" x="' + f(a + w / 2) + '" y="' + (H - 6) + '">' + esc(nomMes(x.m)) + '</text>' +
        '<rect class="fs-hit" x="' + f(izq + i * bw) + '" y="0" width="' + f(bw) + '" height="' + piso + '"><title>' + esc(nomMes(x.m)) + '\nMantenimiento ' + hs(x.a) + '\nFacturables ' + hs(x.f) + '\nSin cargo ' + hs(x.g) + '</title></rect>';
    });
    return '<div class="sec">Horas por mes</div><svg class="fin-svg sop-graf" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Horas de soporte de los últimos 6 meses">' + h + '</svg>' +
      '<div class="fin-ley"><span><i class="sop-l-mant"></i> Del mantenimiento</span><span><i class="sop-l-fact"></i> Facturables</span><span><i class="sop-l-gar"></i> Sin cargo (garantía, ajustes, sin clasificar)</span></div>';
  }
  // ── Reportes al cliente (Reportes.gs) ─────────────────────────
  function empNom(id) { var e = S.d.emps.find(function (x) { return x.id === id; }); return e ? e.nombre : id; }
  function htmlReportes(L) {
    if (!L.length) return '<div class="empty">Todavía no hay reportes.</div>';
    return '<div class="u-ovx"><table class="tbl"><thead><tr><th>Período</th><th>Empresa</th><th>Reporte</th><th>Tipo</th><th>Estado</th><th class="u-tr">Publicado</th><th></th></tr></thead><tbody>' +
      L.map(function (r) {
        return '<tr><td class="m">' + esc(r.periodo ? uiPeriodo(r.periodo) : '—') + '</td><td>' + esc(empNom(r.empresa_id)) + '</td><td>' + esc(r.titulo || '') + '<div class="sop-adjs">' + adjRep(r.id) + '</div></td><td>' + esc(r.tipo || '—') + '</td><td>' + estRep(r) + '</td>' +
          '<td class="m u-tr">' + esc(r.publicado ? ff(r.publicado) : '') + '</td><td class="u-tr">' + uiIb('editar', 'Abrir el reporte', 'edi', 'data-srep="' + esc(r.id) + '"') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  // El título se arma solo con el tipo y el mes; si lo escribieron a mano, no se toca
  function tituloRep() { var p = v('sopr-per'); return v('sopr-tipo') === MENSUAL ? 'Mantenimiento' + (p ? ' · ' + uiPeriodo(p) : '') : v('sopr-tipo') === GESTION ? 'Tickets resueltos' + (p ? ' · ' + uiPeriodo(p) : '') : ''; }
  function autoTitulo() { var i = $('sopr-titulo'), t = tituloRep(); if (i && t && (!i.value.trim() || i.value === S.r.auto)) { i.value = t; S.r.auto = t; } }
  // A quién va: los que entran al portal; si no hay ninguno, los contactos con mail
  function paraRep(emp) {
    var A = S.d.acc.filter(function (a) { return a.empresa_id === emp && a.habilitado; }).map(function (a) { return a.mail; });
    return (A.length ? A : S.d.cons.filter(function (c) { return c.empresa_id === emp && c.email; }).map(function (c) { return String(c.email).trim().toLowerCase(); })).join(', ');
  }
  async function abrirReporte(id, de) {
    var m = $('m-sopr');
    if (!m) { m = document.createElement('div'); m.className = 'mo'; m.id = 'm-sopr'; document.body.appendChild(m); m.addEventListener('click', accionReporte); m.addEventListener('change', function (ev) {
      if (ev.target.id === 'sopr-emp') { $('sopr-para').value = paraRep(ev.target.value); pintarReporteDeps(); }
      if (ev.target.id === 'sopr-tipo' || ev.target.id === 'sopr-per') autoTitulo();
    }); }
    m.innerHTML = '<div class="md md-xl"><div class="mh"><span class="mt2" id="sopr-tit">' + (id ? esc(id) : 'Subir reporte') + '</span><button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-sopr">' + ico('cerrar') + '</button></div>' +
      '<div class="mb2" id="sopr-cuerpo"><div class="loading"><div class="spin"></div></div></div><div class="mf" id="sopr-pie"></div></div>';
    openM('m-sopr');
    var r = Object.assign({ empresa_id: S.emp, periodo: S.per, tipo: MENSUAL, estado: 'Borrador' }, de || {}), adj = [], tks = [], horas = null;
    if (id) {
      var q = await Promise.all([db().from('soporte_reportes').select('*').eq('id', id).single(), db().from('soporte_adjuntos').select('*').eq('reporte_id', id).order('id'),
                                 db().from('soporte_reporte_tickets').select('ticket_id').eq('reporte_id', id), rpc('soporte_horas_reporte', { rid: id, con_montos: true })]);
      if (q[0].error) return toast(q[0].error.message, 'err');
      r = q[0].data; adj = q[1].data || []; tks = (q[2].data || []).map(function (x) { return x.ticket_id; }); horas = q[3];
    }
    S.r = { r: r, adj: adj, tks: tks, horas: horas };
    var ta = function (k, l, ph) { return '<div class="fg"><label class="fl" for="sopr-' + k + '">' + l + '</label><textarea class="fc" id="sopr-' + k + '" rows="3" placeholder="' + esc(ph || '') + '">' + esc(r[k] || '') + '</textarea></div>'; };
    var tipos = [[MENSUAL, 'Mensual'], [GESTION, 'De gestión: cierra tickets']]; if (tipos.every(function (x) { return x[0] !== r.tipo; })) tipos.push(r.tipo);
    var escrito = !!(r.resumen || r.hicimos || r.pendiente || r.revisamos);
    var izq = '<div class="g2"><div class="fg"><label class="fl" for="sopr-emp">Empresa <span class="req">*</span></label><select class="fc" id="sopr-emp"' + (id ? ' disabled' : '') + '>' + opts(S.d.emps.map(function (e) { return [e.id, e.nombre]; }), r.empresa_id, 'Elegí la empresa') + '</select></div>' +
        '<div class="fg"><label class="fl" for="sopr-des">Desarrollo</label><select class="fc" id="sopr-des"></select></div></div>' +
      '<div class="g2"><div class="fg"><label class="fl" for="sopr-tipo">Tipo</label><select class="fc" id="sopr-tipo">' + opts(tipos, r.tipo) + '</select></div>' +
        '<div class="fg"><label class="fl" for="sopr-per">Mes</label><input class="fc" type="month" id="sopr-per" value="' + esc(r.periodo || '') + '"></div></div>' +
      '<div class="fg"><label class="fl" for="sopr-arch">PDF del reporte</label>' + (adj.length ? '<div class="sop-adjs u-mb6">' + adj.map(function (a) {
        return '<span class="u-row6">' + adjHtml(a) + '<label class="u-s11-mt"><input type="checkbox" data-squitar="' + a.id + '"> quitar</label></span>'; }).join('') + '</div>' : '') +
        '<input class="fc" id="sopr-arch" type="file" multiple></div>' +
      '<div class="fg"><label class="fl" for="sopr-titulo">Título <span class="req">*</span></label><input class="fc" id="sopr-titulo" maxlength="200" value="' + esc(r.titulo || '') + '"></div>' +
      (r.estado === 'Publicado' ? '' : '<div class="fg"><label class="fl" for="sopr-para">Se lo mandamos a</label><input class="fc" id="sopr-para" value="' + esc(r.enviado_a || paraRep(r.empresa_id)) + '" placeholder="mails separados por coma"></div>') +
      '<details class="sop-faq"' + (escrito ? ' open' : '') + '><summary>Texto del reporte (opcional: va en el mail y en el portal)</summary><div>' +
      ta('resumen', 'Resumen', 'En dos líneas, cómo estuvo el mes') + ta('hicimos', 'Qué hicimos') + ta('pendiente', 'Qué no hicimos / qué queda pendiente') + ta('revisamos', 'Qué revisamos') +
      '<label class="u-row6"><input type="checkbox" id="sopr-hs"' + (r.incluir_horas ? ' checked' : '') + '> Mostrarle el consumo de horas del mes</label></div></details>';
    var der = '<div class="sec">Tickets que cierra</div>' +
      (tks.length ? '<div class="u-s11-mt u-mb6">Ya vinculados: ' + tks.map(esc).join(', ') + '</div>' : '') +
      '<div id="sopr-tks" class="sop-tks"></div>' +
      '<div class="sec u-mt10">Consumo de horas · ' + esc(r.periodo ? nomMes(r.periodo) : 'sin período') + '</div><div id="sopr-horas">' + htmlHorasRep(horas) + '</div>';
    $('sopr-cuerpo').innerHTML = '<div class="sop-ficha"><div>' + izq + '</div><div class="sop-lado">' + der + '</div></div>';
    $('sopr-pie').innerHTML = (id && r.estado !== 'Publicado' ? '<button class="btn bg" data-srac="borrar">' + ico('borrar') + ' Borrar</button>' : '') +
      (id ? '<button class="btn bg" data-srac="pdf">' + ico('documento') + ' Descargar PDF</button>' : '') +
      '<span class="u-f1"></span><button class="btn bg" data-cerrar="m-sopr">Cancelar</button>' +
      '<button class="btn bg" data-srac="guardar">' + ico('guardar') + ' Guardar' + (r.estado === 'Publicado' ? '' : ' borrador') + '</button>' +
      (r.estado === 'Publicado' ? '' : '<button class="btn bp" data-srac="publicar">' + ico('mail') + ' Guardar y dejar el mail para aprobar</button>');
    if (!id) autoTitulo();
    pintarReporteDeps();
  }
  function htmlHorasRep(h) {
    if (!h) return '<div class="u-s11-mt">Elegí el período y guardá para ver el consumo.</div>';
    return (h.mantenimientos || []).map(function (m) { return '<div class="u-s11-mt">' + esc(m.titulo) + ': <span class="m">' + hs(m.usadas) + '</span> de <span class="m">' + hs(m.cupo) + '</span>' + (N(m.excedente) ? ' · <span class="ui-p-pendiente">' + hs(m.excedente) + ' de excedente</span>' : '') + '</div>'; }).join('') +
      (h.facturable && N(h.facturable.horas) ? '<div class="u-s11-mt">Se factura aparte: <span class="m">' + hs(h.facturable.horas) + '</span> · ' + fmt(h.facturable.monto) + ' <span class="u-c-mt">(el cliente no ve el monto)</span></div>' : '') +
      ((h.detalle || []).length ? '<ul class="sop-det">' + h.detalle.map(function (d) { return '<li><span class="m">' + esc(d.id) + '</span> ' + esc(d.titulo) + ' · <span class="m">' + hs(d.horas) + '</span> · ' + esc(d.tipo) + '</li>'; }).join('') + '</ul>' : '<div class="u-s11-mt">Sin horas en el período.</div>');
  }
  async function pintarReporteDeps() {
    var emp = v('sopr-emp'), r = S.r.r;
    if (!emp) { $('sopr-des').innerHTML = '<option value="">Elegí primero la empresa</option>'; $('sopr-tks').innerHTML = ''; return; }
    var q = await db().from('v_soporte_desarrollos').select('id,titulo,tipo_nombre,es_mantenimiento').eq('empresa_id', emp).order('titulo');
    if (v('sopr-emp') !== emp) return;
    $('sopr-des').innerHTML = opts((q.data || []).map(function (d) { return [d.id, d.titulo + ' · ' + d.tipo_nombre]; }), r.desarrollo_id || ((q.data || []).find(function (d) { return d.es_mantenimiento; }) || {}).id || '', 'Todos los de la empresa');
    // 04/12/2026: también los ya cerrados (se suman al reporte sin horas ni cierre)
    var T = S.d.tk.filter(function (t) { return t.empresa_id === emp && S.r.tks.indexOf(t.id) < 0; })
      .sort(function (a, b) { return (a.cerrado === b.cerrado ? 0 : a.cerrado ? 1 : -1) || String(b.resuelto || '').localeCompare(String(a.resuelto || '')); });
    $('sopr-tks').innerHTML = T.length ? T.map(function (t) {
      if (t.cerrado) return '<div class="sop-tk"><label class="u-row6"><input type="checkbox" data-stk="' + esc(t.id) + '"> <span class="m">' + esc(t.id) + '</span> ' + esc(t.titulo) +
        ' <span class="u-s11-mt">cerrado <span class="m">' + esc(ff(t.resuelto)) + '</span></span></label></div>';
      return '<div class="sop-tk"><label class="u-row6"><input type="checkbox" data-stk="' + esc(t.id) + '"> <span class="m">' + esc(t.id) + '</span> ' + esc(t.titulo) + '</label>' +
        '<div class="u-row6 u-mt4"><input class="fc u-tr sop-tk-h" type="number" min="0" step="0.25" placeholder="Horas" data-stkh="' + esc(t.id) + '" aria-label="Horas de ' + esc(t.id) + '">' +
        '<input class="fc u-wauto" type="date" value="' + _hoyLocal() + '" data-stkf="' + esc(t.id) + '" aria-label="Fecha de ' + esc(t.id) + '">' +
        '<label class="u-s11-mt"><input type="checkbox" data-stkc="' + esc(t.id) + '" checked> cerrarlo</label></div></div>';
    }).join('') : '<div class="u-s11-mt">No hay tickets de esta empresa para sumar.</div>';
  }
  async function accionReporte(ev) {
    var b = ev.target.closest('[data-srac],[data-sadj]'); if (!b) return;
    if (b.hasAttribute('data-sadj')) { var u = await sb().storage.from('soporte').createSignedUrl(b.getAttribute('data-sadj'), 300); return u.error ? toast(u.error.message, 'err') : window.open(u.data.signedUrl, '_blank', 'noopener'); }
    var a = b.getAttribute('data-srac'), r = S.r.r, m = $('m-sopr'), g = null;
    var sel = function (attr) { return Array.prototype.slice.call(m.querySelectorAll('[' + attr + ']')); };
    try {
      if (a === 'pdf') {
        var tkR = S.r.tks.map(function (id) { var x = S.d.tk.find(function (t) { return t.id === id; }) || {}; return { id: id, titulo: x.titulo || '' }; });
        return uiReportePdf({ titulo: r.titulo, periodo: r.periodo, empresa: empNom(r.empresa_id), resumen: r.resumen, hicimos: r.hicimos, pendiente: r.pendiente,
          revisamos: r.revisamos, tickets: tkR, horas: r.incluir_horas ? S.r.horas : null });
      }
      if (a === 'borrar') {
        if (!(await ask('El borrador y sus archivos se borran.', '¿Borrar ' + r.id + '?', { ok: 'Borrar', peligro: true }))) return;
        var x = await rpc('soporte_borrar_reporte', { rid: r.id });
        if ((x.borrar_rutas || []).length) await sb().storage.from('soporte').remove(x.borrar_rutas);
        closeM('m-sopr'); toast('Reporte borrado', 'ok'); await cargar(); return pintar($('vista'));
      }
      var tickets = sel('data-stk').filter(function (c) { return c.checked; }).map(function (c) {
        var id = c.getAttribute('data-stk'), q = function (k) { return m.querySelector('[' + k + '="' + id + '"]'); };
        return q('data-stkh') ? { id: id, horas: q('data-stkh').value, fecha: q('data-stkf').value, cerrar: q('data-stkc').checked } : { id: id, horas: '', fecha: '', cerrar: false };
      });
      var fs = Array.prototype.slice.call($('sopr-arch').files || []), emp = v('sopr-emp') || r.empresa_id, para = v('sopr-para');
      var gordo = fs.find(function (f) { return f.size > 10 * 1024 * 1024; }); if (gordo) return toast(gordo.name + ': pasa los 10 MB', 'err');
      if (a === 'publicar') {
        var quedan = S.r.adj.length - sel('data-squitar').filter(function (c) { return c.checked; }).length + fs.length;
        if (!quedan && !v('sopr-resumen') && !v('sopr-hicimos') && !v('sopr-revisamos') && !v('sopr-pendiente')) return toast('Adjuntá el PDF del reporte', 'err');
        if (!para) return toast('Poné a quién se lo mandamos', 'err');
        var cierra = tickets.filter(function (t) { return t.cerrar; }).length;
        if (!(await ask((cierra ? (cierra === 1 ? 'Se cierra 1 ticket' : 'Se cierran ' + cierra + ' tickets') + '. ' : '') + 'El mail queda en Mails por enviar: el cliente ve el reporte recién cuando lo apruebes.', '¿Guardar el reporte?', { ok: 'Guardar' }))) return;
      }
      b.disabled = true;
      g = await rpc('soporte_guardar_reporte', { p: { id: r.id || '', empresa_id: v('sopr-emp') || r.empresa_id, desarrollo_id: v('sopr-des'), periodo: v('sopr-per'), tipo: v('sopr-tipo'),
        titulo: v('sopr-titulo'), resumen: v('sopr-resumen'), hicimos: v('sopr-hicimos'), pendiente: v('sopr-pendiente'), revisamos: v('sopr-revisamos'),
        incluir_horas: $('sopr-hs').checked, tickets: tickets, quitar_adjuntos: sel('data-squitar').filter(function (c) { return c.checked; }).map(function (c) { return c.getAttribute('data-squitar'); }) } });
      if ((g.borrar_rutas || []).length) await sb().storage.from('soporte').remove(g.borrar_rutas);
      for (var i = 0; i < fs.length; i++) {
        var f = fs[i], ruta = emp + '/' + g.id + '/' + Date.now() + '-' + f.name.replace(/[^\w.\-]+/g, '_');
        var up = await sb().storage.from('soporte').upload(ruta, f, { contentType: f.type || undefined });
        if (up.error) throw new Error(f.name + ' no se pudo subir (' + up.error.message + '). El reporte quedó en borrador, sin mandar');
        await rpc('soporte_adjunto_reporte', { p: { reporte_id: g.id, ruta: ruta, nombre: f.name, tipo: f.type, bytes: String(f.size) } });
      }
      if (a === 'publicar') {
        await rpc('soporte_publicar_reporte', { p: { id: g.id, para: para } });
        toast('Reporte guardado: el mail quedó en Mails por enviar', 'ok'); closeM('m-sopr');
        await cargar(); pintar($('vista')); if (VISTAS.mails && VISTAS.mails.precargar) VISTAS.mails.precargar().catch(function () {}); return;
      }
      toast('Guardado', 'ok');
      await cargar(); pintar($('vista')); return abrirReporte(g.id);
    } catch (e) {
      toast(e.message || String(e), 'err');
      if (g) { await cargar().catch(function () {}); pintar($('vista')); abrirReporte(g.id); }   // ya se guardó: se sigue sobre ese, sin duplicarlo
    }
    finally { b.disabled = false; }
  }
  // Un cuadro con un campo de texto (la clave del cartero)
  function pedirTexto(msg, tit, def, boton) {
    return new Promise(function (ok) {
      var m = $('m-soptx');
      if (!m) { m = document.createElement('div'); m.className = 'mo'; m.id = 'm-soptx'; document.body.appendChild(m); }
      m.innerHTML = '<div class="md md-sm"><div class="mh"><span class="mt2">' + esc(tit) + '</span></div><div class="mb2"><p class="u-s11-mt">' + esc(msg) + '</p>' +
        '<textarea class="fc" id="soptx-v" rows="3">' + esc(def || '') + '</textarea></div>' +
        '<div class="mf"><button class="btn bg" id="soptx-no">Cancelar</button><button class="btn bp" id="soptx-ok">' + (boton || ico('subir') + ' Publicar') + '</button></div></div>';
      $('soptx-no').onclick = function () { closeM('m-soptx'); ok(null); };
      $('soptx-ok').onclick = function () { var x = v('soptx-v'); closeM('m-soptx'); ok(x); };
      openM('m-soptx');
    });
  }

  // ── Invitaciones (30/12/2026; antes «Accesos al portal»): quién puede entrar al portal de cada cliente ──
  // Por empresa: sus contactos con mail (y los mails sueltos que ya tenían acceso). Una acción por persona: Invitar.
  // Lo que se usa poco (quitar acceso, pausar, horas, avisar a otros) va en «Más opciones».
  function htmlAccesos() {
    var hab = {}; S.d.se.forEach(function (x) { hab[x.empresa_id] = x; });
    var resto = S.d.emps.filter(function (e) { return !hab[e.id]; });
    var abierto = function (k, def) { return S.abre[k] != null ? S.abre[k] : !!def; };
    setTimeout(pintarMails, 0);
    return '<div class="sec">Invitaciones</div><div class="ui-nota-t u-mb12">Quién puede entrar al portal de cada cliente.</div><div id="sop-mails-err"></div>' +
      (S.d.se.length ? '' : '<div class="empty">Ninguna empresa en el portal todavía.</div>') +
      S.d.se.slice().sort(function (a, b) { return empNom(a.empresa_id).localeCompare(empNom(b.empresa_id)); }).map(function (x) {
      var e = x.empresa_id, eid = esc(e), em = S.d.emps.find(function (y) { return y.id === e; }) || {};
      var cons = S.d.cons.filter(function (c) { return c.empresa_id === e && c.email; }).map(function (c) { return { mail: String(c.email).trim().toLowerCase(), nombre: ((c.nombre || '') + ' ' + (c.apellido || '')).trim() }; });
      S.d.acc.filter(function (a) { return a.empresa_id === e && !cons.some(function (c) { return c.mail === a.mail; }); }).forEach(function (a) { cons.push({ mail: a.mail, nombre: '' }); });
      cons.forEach(function (c) { c.a = S.d.acc.find(function (y) { return y.mail === c.mail; }) || {}; c.otra = c.a.empresa_id && c.a.empresa_id !== e; });
      var filas = cons.map(function (c) {
        var a = c.a, entro = a.habilitado && a.ultimo_ingreso, inv = a.habilitado && a.auth_user_id;
        return '<tr><td><div>' + esc(c.nombre || c.mail) + '</div>' + (c.nombre ? '<div class="sop-des">' + esc(c.mail) + '</div>' : '') + '</td><td>' +
          (c.otra ? '<span class="u-c-mt">Entra por ' + esc(empNom(a.empresa_id)) + '</span>'
            : entro ? '<span class="ui-e-finalizado">Ya entró</span> <span class="m u-c-mt">' + esc(ff(a.ultimo_ingreso)) + '</span>'
            : inv ? 'Invitado <span class="m u-c-mt">' + esc(a.invitado ? ff(a.invitado) : '') + '</span>' : '<span class="u-c-mt">Sin invitar</span>') + '</td><td class="u-tr">' +
          (c.otra || entro ? '' : inv ? uiBtn('Reenviar', 'mail', 's', 'data-sareenv="' + esc(c.mail) + '"')
            : uiBtn('Invitar', 'mail', 'p', 'data-sainv="' + esc(c.mail) + '" data-e="' + eid + '"')) + '</td></tr>';
      }).join('');
      var conAcc = cons.filter(function (c) { return !c.otra && c.a.habilitado; });
      var mas = '<div class="sec">Quién tiene acceso</div>' + (conAcc.length ? conAcc.map(function (c) {
          return '<div class="ui-linea"><label class="u-row6 ui-f1"><input type="checkbox" checked data-saacc="' + esc(JSON.stringify({ m: c.mail, e: e })) + '"> ' + esc(c.nombre || c.mail) + '</label>' +
            (c.a.ultimo_ingreso ? uiIb('mail', 'Reenviar la invitación por mail', '', 'data-sareenv="' + esc(c.mail) + '"') : '') + '</div>'; }).join('') +
          '<div class="ui-nota-t u-mb12">Destildalo para quitarle el acceso.</div>' : '<div class="ui-nota-t u-mb12">Nadie todavía.</div>') +
        '<div class="sec">La empresa</div><label class="u-row6 u-mb8"><input type="checkbox" data-saemp="activo" data-e="' + eid + '"' + (x.activo ? ' checked' : '') + '> Activa en el portal</label>' +
        '<label class="u-row6 u-mb8"><input type="checkbox" data-saemp="mostrar_horas" data-e="' + eid + '"' + (x.mostrar_horas ? ' checked' : '') + '> Ve las horas de su mantenimiento</label>' +
        '<div class="fg"><label class="fl" for="sopa-av-' + eid + '">Avisar también a</label><div class="u-row6"><input class="fc" id="sopa-av-' + eid + '" value="' + esc(x.avisar_a || '') + '" placeholder="mails separados por coma">' +
          uiIb('guardar', 'Guardar', 'edi', 'data-saav="' + eid + '"') + '</div></div>' + uiBtn('Copiar el link del portal', 'link', 's', 'data-sacopia="1"');
      return uiDesp({ logo: uiLogo(empNom(e), em.logo), th: esc(empNom(e)) + (x.activo ? '' : '<span class="u-c-mt sop-cta">Pausada</span>'), open: abierto('acc|' + e, S.d.se.length === 1), attrs: 'data-sgr="acc|' + eid + '"' },
        '<div class="u-row8"><span class="u-f1"></span><a class="ui-btn ui-s" href="soporte/?como=' + encodeURIComponent(e) + '" target="_blank" rel="noopener">' + uiIco('ojo') + 'Ver como cliente</a></div>' +
        (filas ? '<table class="tbl sop-tbl"><tbody>' + filas + '</tbody></table>' : '<div class="ui-nota-t">La empresa no tiene contactos con mail.</div>') +
        '<div class="fg u-mt10"><label class="fl" for="sopa-nm-' + eid + '">Agregar persona</label><div class="u-row8"><input class="fc" type="email" id="sopa-nm-' + eid + '" placeholder="Su mail">' +
          '<label class="u-row6 u-s12 u-nowrap"><input type="checkbox" id="sopa-ni-' + eid + '" checked> y mandarle la invitación</label>' + uiBtn('Agregar', 'mas', 's', 'data-saotro="' + eid + '"') + '</div></div>' +
        uiDesp({ n2: true, t: 'Más opciones', open: abierto('accm|' + e), attrs: 'data-sgr="accm|' + eid + '"' }, mas));
    }).join('') +
      '<div class="fg u-mt10"><label class="fl" for="sopa-emp">Agregar empresa</label><div class="u-row8"><select class="fc u-wauto" id="sopa-emp">' + opts(resto.map(function (e) { return [e.id, e.nombre]; }), '', 'Elegí la empresa') + '</select>' +
        uiBtn('Agregar', 'mas', 's', 'data-sahab="1"') + '</div></div>' +
      uiDesp({ n2: true, th: 'Envío de mails <span id="sop-mails-st" class="sop-cta"></span>', open: abierto('accmails'), attrs: 'data-sgr="accmails"' }, '<div id="sop-mails"></div>');
  }
  // El cartero: si está activo, desde qué cuenta y cuántos mails esperan (cerrado, al pie). Los que fallaron, arriba de todo.
  async function pintarMails() {
    var c = $('sop-mails'); if (!c) return;
    var r = await db().rpc('cartero_estado');
    if (!(c = $('sop-mails'))) return;
    if (r.error) { c.innerHTML = '<div class="u-c-rd u-s11">' + esc(r.error.message) + '</div>'; return; }
    var e = r.data || {}, st = !e.configurado ? ['ui-p-neutro', 'Sin configurar'] : e.activo ? ['ui-e-finalizado', 'Funcionando'] : ['ui-p-pendiente', e.visto_en ? 'Sin conexión' : 'Sin instalar'];
    $('sop-mails-st').innerHTML = '<span class="' + st[0] + '">' + st[1] + '</span>';
    $('sop-mails-err').innerHTML = (e.errores || []).length ? '<div class="sec">No se pudieron mandar</div><div class="u-mb12">' + e.errores.map(function (x) {
        return '<div class="ui-linea"><span class="ui-f1"><span class="u-c-rd">' + esc(x.para) + '</span> · ' + esc(x.asunto) + ' <span class="u-c-mt">(' + esc(x.error || '') + ')</span></span>' + uiBtn('Reintentar', 'recargar', 's', 'data-sareint="' + x.id + '"') + '</div>'; }).join('') + '</div>' : '';
    c.innerHTML = '<div class="ui-nota-t u-mb12">' + (e.cuenta ? 'Salen desde <b>' + esc(e.cuenta) + '</b>' : 'Todavía no se conectó ninguna cuenta') + (e.visto_en ? ' · último contacto ' + esc(fh(e.visto_en)) : '') +
        (e.cuota != null ? ' · le quedan ' + e.cuota + ' mails hoy' : '') + ' · ' + N(e.pendientes) + ' en la cola · ' + N(e.enviados_hoy) + ' enviados hoy.</div>' +
      '<div class="u-row8">' + uiBtn(e.configurado ? 'Generar otra clave' : 'Generar clave', 'candado', 's', 'data-saclave="1"') +
        '<span class="u-s11-mt">El cartero es un Apps Script en la cuenta que manda (tools/cartero en el repo). Mientras no esté, los mails esperan en la cola.</span></div>';
  }
  // Invitar: crea el usuario de Auth (Edge Function soporte-invitar) y encola el mail de invitación
  async function invitar(m) {
    var r = await sb().functions.invoke('soporte-invitar', { body: { mail: m } });
    var err = r.error ? ((r.error.context && (await r.error.context.json().catch(function () { return {}; })).error) || r.error.message) : '';
    if (err) { toast(err, 'err'); return false; }
    toast((r.data.ya_existia ? 'Ya tenía usuario: quedó vinculado. ' : 'Usuario creado. ') + (r.data.mail_encolado ? 'La invitación quedó en Mails por enviar: revisala y aprobala.' : 'No se pudo encolar el mail: copiá el link del portal y mandáselo.'), r.data.mail_encolado ? 'ok' : 'err');
    return true;
  }
  async function accionAccesos(b, el) {
    try {
      if (b.hasAttribute('data-sahab')) {
        var e = v('sopa-emp'); if (!e) return toast('Elegí la empresa', 'err');
        await rpc('soporte_guardar_empresa', { p: { empresa_id: e, activo: true } }); S.abre['acc|' + e] = true; toast(empNom(e) + ' agregada al portal', 'ok');
      } else if (b.hasAttribute('data-saav')) {
        var e2 = b.getAttribute('data-saav');
        await rpc('soporte_guardar_empresa', { p: { empresa_id: e2, avisar_a: v('sopa-av-' + e2) } }); toast('Guardado', 'ok');
      } else if (b.hasAttribute('data-sainv')) {
        b.disabled = true;
        var mi = b.getAttribute('data-sainv'), ac = S.d.acc.find(function (a) { return a.mail === mi; });   // invitar también le da el acceso
        if (!(ac && ac.habilitado)) await rpc('soporte_acceso', { p: { mail: mi, empresa_id: b.getAttribute('data-e'), habilitado: true } });
        if (!(await invitar(mi))) { await cargar(); return pintar(el); }
      } else if (b.hasAttribute('data-sareenv')) {
        var mr = b.getAttribute('data-sareenv');
        if (!(await ask('Se arma de nuevo el mail con «Activar portal» (sirve 7 días) y queda en Mails por enviar para que lo apruebes.', '¿Reenviar la invitación a ' + mr + '?', { ok: 'Reenviar' }))) return;
        if (!(await invitar(mr))) return;
      } else if (b.hasAttribute('data-sacopia')) {
        try { await navigator.clipboard.writeText(PORTAL_URL); toast('Link del portal copiado: ' + PORTAL_URL, 'ok'); } catch (x) { toast(PORTAL_URL, 'inf'); }
        return;
      } else if (b.hasAttribute('data-saclave')) {
        if (!(await ask('La clave anterior deja de servir y el cartero se corta hasta que pegues la nueva en su CLAVE_CARTERO.', '¿Generar la clave del cartero?', { ok: 'Generar' }))) return;
        var cl = await rpc('cartero_nueva_clave', {});
        await pedirTexto('Copiala ahora y pegala en el Apps Script del cartero (Propiedades › CLAVE_CARTERO). No se vuelve a mostrar.', 'Clave del cartero', cl, 'Listo, la copié');
        return pintarMails();
      } else if (b.hasAttribute('data-sareint')) {
        await rpc('cartero_reintentar', { mid: Number(b.getAttribute('data-sareint')) }); toast('Vuelve a la cola', 'ok'); return pintarMails();
      } else if (b.hasAttribute('data-saotro')) {
        var e3 = b.getAttribute('data-saotro');
        var nm = v('sopa-nm-' + e3).toLowerCase();
        await rpc('soporte_acceso', { p: { mail: nm, empresa_id: e3, habilitado: true } });
        if ($('sopa-ni-' + e3).checked) await invitar(nm); else toast('Acceso agregado', 'ok');
      } else return;
      await cargar(); pintar(el);
    } catch (x) { toast(x.message || String(x), 'err'); }
  }
  async function cambioAccesos(t, el) {
    try {
      if (t.hasAttribute('data-saemp')) { var p = { empresa_id: t.getAttribute('data-e') }; p[t.getAttribute('data-saemp')] = t.checked; await rpc('soporte_guardar_empresa', { p: p }); }
      else if (t.hasAttribute('data-saacc')) {
        var k = JSON.parse(t.getAttribute('data-saacc'));
        await rpc('soporte_acceso', { p: { mail: k.m, empresa_id: k.e, habilitado: t.checked } });
      }
      else return;
      toast('Guardado', 'ok'); await cargar(); pintar(el);
    } catch (x) { toast(x.message || String(x), 'err'); t.checked = !t.checked; }
  }

  // ── la ficha del ticket ──────────────────────────────────────
  var HTML =
    '<div class="mo" id="m-sop"><div class="md md-xl">' +
      '<div class="mh"><span class="mt2" id="sop-tit">Ticket</span><button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-sop">' + ico('cerrar') + '</button></div>' +
      '<div class="mb2" id="sop-cuerpo-t"></div>' +
    '</div></div>' +
    '<div class="mo" id="m-sopn"><div class="md">' +
      '<div class="mh"><span class="mt2">Nuevo ticket</span><button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-sopn">' + ico('cerrar') + '</button></div>' +
      '<div class="mb2" id="sopn-cuerpo"></div>' +
      '<div class="mf"><button class="btn bg" data-cerrar="m-sopn">Cancelar</button><button class="btn bp" id="sopn-ok">Crear ticket</button></div>' +
    '</div></div>';
  // Abrir un ticket desde cualquier pantalla (Hoy, ficha del proyecto): va a Soporte › Tickets y abre su ficha · 02/12/2026
  window.abrirTicket = function (id) {
    document.querySelectorAll('.mo.open').forEach(function (m) { closeM(m.id); });
    S.sub = 'tickets';
    if (_montado === 'soporte') { pintar($('vista')); return verTicket(id); }
    S.abrir = id; location.hash = '#/soporte/tickets';
  };
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-abrtk]'); if (b) abrirTicket(b.getAttribute('data-abrtk'));
  });
  document.addEventListener('DOMContentLoaded', function () {
    var d = document.createElement('div'); d.innerHTML = HTML;
    while (d.firstChild) document.body.appendChild(d.firstChild);
    $('m-sop').addEventListener('click', accionFicha);
    $('m-sop').addEventListener('change', async function (ev) {
      var id = ev.target.id, c = id === 'sop-rsp' ? { responsable: ev.target.value } : id === 'sop-des' && ev.target.value ? { desarrollo_id: ev.target.value } : null;
      if (!c) return;
      try { var g = await rpc('soporte_actualizar', { tid: S.t.t.id, c: c }); toast(g.tarea_id ? 'Guardado. Se creó la tarea de cotización ' + g.tarea_id : 'Guardado', 'ok'); await trasCambio(S.t.t.id); }
      catch (e) { toast(e.message || String(e), 'err'); }
    });
    $('m-sopn').addEventListener('change', function (ev) { if (ev.target.id === 'sopn-emp') pintarNuevo(); if (ev.target.id === 'sopn-res') $('sopn-resb').classList.toggle('on', ev.target.checked); });
    $('sopn-ok').onclick = crearTicket;
  });

  async function verTicket(id) {
    $('sop-tit').textContent = id; $('sop-cuerpo-t').innerHTML = '<div class="loading"><div class="spin"></div></div>'; openM('m-sop');
    var r = await Promise.all([
      db().from('v_soporte_tickets').select('*').eq('id', id).single(),
      db().from('soporte_notas').select('*').eq('ticket_id', id).order('fecha').order('id'),
      db().from('soporte_adjuntos').select('*').eq('ticket_id', id).order('id'),
      db().from('v_soporte_reparto').select('nota_id,mant,fact,gar,sin').eq('ticket_id', id)
    ]);
    var err = r.find(function (x) { return x.error; }); if (err) { $('sop-cuerpo-t').innerHTML = '<div class="empty u-c-rd">' + esc(err.error.message) + '</div>'; return; }
    var t = r[0].data;
    var desa = t.cerrado ? [] : ((await db().from('v_soporte_desarrollos').select('id,titulo,tipo_nombre').eq('empresa_id', t.empresa_id).order('titulo')).data || []);
    S.t = { t: t, notas: r[1].data, adj: r[2].data, rep: r[3].data.reduce(function (o, x) { o[x.nota_id] = x; return o; }, {}), desa: desa };
    pintarFicha();
  }
  function adjHtml(a) {
    if (a.ruta) return '<button type="button" class="sop-adj" data-sadj="' + esc(a.ruta) + '">' + uiIco('clip') + esc(a.nombre) + '</button>';
    return '<a class="sop-adj" href="https://drive.google.com/file/d/' + encodeURIComponent(a.drive_id) + '/view" target="_blank" rel="noopener">' + uiIco('clip') + esc(a.nombre) + ' <span class="u-c-mt">(Drive)</span></a>';
  }
  function pintarFicha() {
    var X = S.t, t = X.t, cerr = t.cerrado;
    $('sop-tit').innerHTML = uiPrioridad(t.prioridad) + esc(t.id + ' · ' + t.titulo);
    var adjDe = function (nid) { var L = X.adj.filter(function (a) { return (a.nota_id || null) === nid; }); return L.length ? '<div class="sop-adjs">' + L.map(adjHtml).join('') + '</div>' : ''; };
    // Ficha simple (03/12/2026, pedido de Vicky · APB): una banda con los datos y las fechas del SLA, la conversación
    // y una sola caja para responder (al cliente o interna) con «Cerrar ticket» al lado. El estado es automático:
    // Nuevo → En proceso (primera respuesta) → Cerrado. La clasificación sale del desarrollo y no se edita.
    var em = S.d.emps.find(function (e) { return e.id === t.empresa_id; }) || {};
    var celda = function (k, v) { return '<div><div class="fl">' + k + '</div><div>' + v + '</div></div>'; };
    var dur = function (a, b) {
      var m = Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));
      return '<span class="m">' + (m < 60 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' d') + '</span>';
    };
    // 04/12/2026: riel de estado como en el portal; arriba quién y de dónde; el SLA en una línea (sin meta, sólo mide)
    var paso = cerr ? 2 : t.estado === 'Nuevo' ? 0 : 1;
    var riel = '<div class="ui-riel">' + ['Nuevo', 'En proceso', 'Cerrado'].map(function (e, i) {
      return '<div class="ui-seg ui-e-' + UI_EST_TK[e][0] + (i <= paso ? ' on' : '') + '"><div class="ui-seg-b"></div><div class="ui-seg-l">' + esc(e) + '</div></div>'; }).join('') + '</div>';
    var sol = String(t.solicitante || '').toLowerCase(), co = S.d.cons.find(function (x) { return String(x.email || '').toLowerCase() === sol; }) || {};
    var cab = '<div class="ft-meta u-mb6"><span class="u-row6">' + uiLogo(em.nombre || t.empresa_nombre, em.logo) + esc(t.empresa_nombre || t.empresa_id) + '</span>' +
      '<span>' + uiIco('lista') + (t.desarrollo_id || cerr ? esc(t.desarrollo_titulo || 'Sin desarrollo')
        : '<select class="fc u-wauto" id="sop-des" aria-label="Desarrollo">' + opts(X.desa.map(function (d) { return [d.id, d.titulo + ' · ' + d.tipo_nombre]; }), '', 'Elegí el desarrollo') + '</select>') + '</span>' +
      '<span>' + uiIco('persona') + esc(((co.nombre || '') + ' ' + (co.apellido || '')).trim() || nombre(t.solicitante)) + '</span>' +
      (t.solicitante ? '<span>' + uiIco('mail') + '<a href="mailto:' + esc(t.solicitante) + '">' + esc(t.solicitante) + '</a></span>' : '') +
      (co.telefono ? '<span>' + uiIco('whatsapp') + '<span class="m">' + esc(co.telefono) + '</span></span>' : '') + '</div>' +
      '<div class="u-s11-mt u-mb8">Creado <span class="m">' + esc(fh(t.creado)) + '</span> · Primera respuesta ' + (t.primera_resp ? dur(t.creado, t.primera_resp) : '—') +
        ' · Cierre ' + (t.resuelto ? dur(t.creado, t.resuelto) : '—') + '</div>';
    var banda = '<div class="g3 u-mb8">' +
      celda('Responsable', cerr ? esc(t.responsable ? nombre(t.responsable) : 'Sin asignar')
        : '<select class="fc" id="sop-rsp" aria-label="Responsable">' + opts(S.d.usu.map(function (u) { return [String(u.mail).toLowerCase(), u.nombre]; }), String(t.responsable || '').toLowerCase(), 'Sin asignar') + '</select>') +
      celda('Clasificación', chipCla(t) +
        (t.tarea_id && !cerr ? '<div><button type="button" class="sop-link" data-starea="' + esc(t.tarea_id) + '">Tarea de cotización ' + esc(t.tarea_id) + '</button></div>' : '')) +
      celda('Horas trabajadas', '<span class="m">' + hs(t.horas) + '</span>') + '</div>';
    var meta = '<div class="ft-meta"><span>Tipo: ' + esc(t.tipo) + '</span>' +
      (t.relacionado_con ? '<span>Relacionado con <button type="button" class="sop-link m" data-sver="' + esc(t.relacionado_con) + '">' + esc(t.relacionado_con) + '</button></span>' : '') + '</div>' +
      uiMotivo(t.clasif_motivo || '');
    var notas = X.notas.map(function (n) {
      var rp = X.rep[n.id], parte = rp && N(n.horas) ? [N(rp.mant) ? hs(rp.mant) + ' del mantenimiento' : '', N(rp.fact) ? hs(rp.fact) + ' facturables' : '', N(rp.gar) ? hs(rp.gar) + ' sin cargo' : '', N(rp.sin) ? hs(rp.sin) + ' sin clasificar' : ''].filter(Boolean).join(' · ') : '';
      return '<div class="ft-note' + (n.interna ? ' sop-interna' : '') + '"><div class="ft-note-h"><span>' + uiIco('personas') + ' ' + esc(nombre(n.autor)) + (n.interna ? ' · <b>Interna</b>' : '') +
        (N(n.horas) ? ' · <span class="m">' + hs(n.horas) + '</span>' + (parte ? ' <span class="u-c-mt">(' + esc(parte) + ')</span>' : '') : '') + '</span><span class="m">' + esc(fh(n.fecha)) + '</span></div>' +
        '<div class="ft-note-t">' + esc(n.texto || '') + '</div>' + adjDe(n.id) + '</div>';
    }).join('') || '<div class="ft-info">Sin respuestas todavía.</div>';
    var pie = cerr
      ? '<div class="sec u-mt10">Cómo se resolvió</div><div class="ft-note sop-final"><div class="ft-note-t">' + esc(t.respuesta_final || '—') + '</div></div>' +
        '<p class="u-s11-mt u-mt6">El ticket es de solo lectura. Si el problema volvió, abrí uno nuevo vinculado.</p>' + uiBtn('Abrir uno vinculado', 'mas', 's', 'data-sacc="rel"')
      : '<div class="sec u-mt10">Responder</div>' +
        '<div class="u-row8 u-mb6"><label class="u-row6"><input type="radio" name="sop-dest" value="cliente" checked> Al cliente</label>' +
          '<label class="u-row6"><input type="radio" name="sop-dest" value="interna"> Interna (el cliente no la ve)</label></div>' +
        '<textarea class="fc" id="sop-txt" rows="3"></textarea>' +
        '<div class="g3 u-mt6"><div class="fg"><label class="fl" for="sop-h">Horas trabajadas</label><input class="fc u-tr" id="sop-h" type="number" min="0" step="0.25"></div>' +
          '<div class="fg"><label class="fl" for="sop-f">Fecha de trabajo</label><input class="fc" id="sop-f" type="date" value="' + _hoyLocal() + '"></div>' +
          '<div class="fg"><label class="fl" for="sop-arch">Archivos</label><input class="fc" id="sop-arch" type="file" multiple></div></div>' +
        '<div class="u-row8">' + uiBtn('Cerrar ticket', 'check', 's', 'data-sacc="cerrar"') + '<button class="btn bp sm u-mla" data-sacc="nota">' + ico('chat') + ' Responder</button></div>';
    $('sop-cuerpo-t').innerHTML = riel + cab + banda + meta + '<div class="sec u-mt10">Pedido</div><div class="ft-note-t">' + esc(t.descripcion || '—') + '</div>' + adjDe(null) +
      '<div class="sec u-mt10">Conversación</div>' + notas + pie;
  }

  // sube los archivos elegidos al bucket y los registra en el ticket (y en la respuesta, si hay)
  async function subir(input, t, notaId) {
    var fs = Array.prototype.slice.call((input && input.files) || []);
    for (var i = 0; i < fs.length; i++) {
      var f = fs[i];
      if (f.size > 10 * 1024 * 1024) { toast(f.name + ': pasa los 10 MB', 'err'); continue; }
      var ruta = t.empresa_id + '/' + t.id + '/' + Date.now() + '-' + f.name.replace(/[^\w.\-]+/g, '_');
      var up = await sb().storage.from('soporte').upload(ruta, f, { contentType: f.type || undefined });
      if (up.error) { toast(f.name + ': ' + up.error.message, 'err'); continue; }
      await rpc('soporte_adjunto', { p: { ticket_id: t.id, nota_id: notaId || '', ruta: ruta, nombre: f.name, tipo: f.type, bytes: String(f.size) } });
    }
    return fs.length;
  }
  async function trasCambio(id) { await cargar(); pintar($('vista')); if (id) await verTicket(id); }

  async function accionFicha(ev) {
    var lk = ev.target.closest('[data-sver],[data-sadj],[data-starea]');
    if (lk) {
      if (lk.hasAttribute('data-sver')) return verTicket(lk.getAttribute('data-sver'));
      if (lk.hasAttribute('data-starea')) return verTarea(lk.getAttribute('data-starea'), {});
      var u = await sb().storage.from('soporte').createSignedUrl(lk.getAttribute('data-sadj'), 300);
      return u.error ? toast(u.error.message, 'err') : window.open(u.data.signedUrl, '_blank', 'noopener');
    }
    var b = ev.target.closest('[data-sacc]'); if (!b || b.disabled) return;
    var a = b.getAttribute('data-sacc'), t = S.t.t;
    b.disabled = true;
    try {
      var hayTxt = !!$('sop-txt') && v('sop-txt').trim() !== '', arch = $('sop-arch'), hay = arch && arch.files.length > 0;
      var interna = ($('m-sop').querySelector('input[name="sop-dest"]:checked') || {}).value === 'interna';
      // al cerrar, la respuesta no manda su propio mail: va dentro del aviso de cierre
      var responder = async function (avisar) {
        var r = await rpc('soporte_nota', { p: { ticket_id: t.id, texto: v('sop-txt'), horas: v('sop-h'), fecha: v('sop-f'), interna: interna, avisar: avisar && !interna, con_adjuntos: hay } });
        if (hay) await subir(arch, t, r.id);
      };
      if (a === 'nota') { await responder(true); toast('Respuesta guardada', 'ok'); return trasCambio(t.id); }
      if (a === 'cerrar') {
        if (!(await ask('Queda cerrado y de solo lectura, y se le avisa al cliente' + (t.clasificacion === 'Facturable' ? '. Se crea la línea a facturar en el CRM' : '') + '.' +
          (hayTxt ? ' Lo que escribiste se manda como última respuesta.' : ''), '¿Cerrar ' + t.id + '?', { ok: 'Cerrar ticket' }))) return;
        if (hayTxt) await responder(false);
        var ult = S.t.notas.filter(function (n) { return !n.interna && n.origen === 'crm'; }).pop();
        var cierre = hayTxt && !interna ? v('sop-txt') : (ult && String(ult.texto || '').trim().length >= 5 ? ult.texto : 'Ticket cerrado.');
        await rpc('soporte_resolver', { p: { ticket_id: t.id, respuesta: cierre, avisar: true } });
        toast('Ticket cerrado', 'ok'); return trasCambio(t.id);
      }
      if (a === 'rel') {
        var n = await rpc('soporte_relacionado', { p: { ticket_id: t.id } });
        toast('Se abrió ' + n.id, 'ok'); return trasCambio(n.id);
      }
    } catch (e) { toast(e.message || String(e), 'err'); }
    finally { b.disabled = false; }
  }

  // ── nuevo ticket (desde GIWA: cualquier empresa, tipos internos y solicitante) ──
  function abrirNuevo() {
    var L = function (k) { return lista(k); };
    $('sopn-cuerpo').innerHTML =
      '<div class="g2"><div class="fg"><label class="fl" for="sopn-emp">Empresa <span class="req">*</span></label><select class="fc" id="sopn-emp">' + opts(S.d.emps.map(function (e) { return [e.id, e.nombre]; }), S.emp, 'Elegí la empresa') + '</select></div>' +
        '<div class="fg"><label class="fl" for="sopn-des">Desarrollo</label><select class="fc" id="sopn-des"></select></div></div>' +
      '<div class="g2"><div class="fg"><label class="fl" for="sopn-tip">Tipo</label><select class="fc" id="sopn-tip">' + opts(L('Soporte_TipoCliente').concat(L('Soporte_TipoGiwa')), 'Incidente') + '</select></div>' +
        '<div class="fg"><label class="fl" for="sopn-pri">Prioridad</label><select class="fc" id="sopn-pri">' + opts(L('Soporte_Prioridad'), 'Media') + '</select></div></div>' +
      '<div class="fg"><label class="fl" for="sopn-sol">Quién lo pidió</label><select class="fc" id="sopn-sol"></select></div>' +
      '<div class="fg"><label class="fl" for="sopn-tit">Título <span class="req">*</span></label><input class="fc" id="sopn-tit" maxlength="200"></div>' +
      '<div class="fg"><label class="fl" for="sopn-desc">Qué pasa</label><textarea class="fc" id="sopn-desc" rows="4"></textarea></div>' +
      '<label class="u-row6"><input type="checkbox" id="sopn-res"> Ya está resuelto (cargar la respuesta y las horas)</label>' +
      '<label class="u-row6 u-mt6"><input type="checkbox" id="sopn-av"> Avisarle al cliente por mail</label>' +
      '<div class="ft-box" id="sopn-resb"><div class="fg"><label class="fl" for="sopn-rta">Cómo se resolvió</label><textarea class="fc" id="sopn-rta" rows="3"></textarea></div>' +
        '<div class="g2"><div class="fg"><label class="fl" for="sopn-h">Horas</label><input class="fc u-tr" id="sopn-h" type="number" min="0" step="0.25"></div>' +
        '<div class="fg"><label class="fl" for="sopn-f">Fecha de trabajo</label><input class="fc" id="sopn-f" type="date" value="' + _hoyLocal() + '"></div></div></div>';
    pintarNuevo(); openM('m-sopn');
  }
  async function pintarNuevo() {
    var emp = v('sopn-emp');
    var cons = S.d.cons.filter(function (c) { return c.empresa_id === emp && c.email; });
    $('sopn-sol').innerHTML = opts(cons.map(function (c) { return [String(c.email).toLowerCase(), ((c.nombre || '') + ' ' + (c.apellido || '')).trim() + ' · ' + c.email]; }), '', 'Lo cargo yo');
    $('sopn-des').innerHTML = '<option value="">' + (emp ? 'Cargando…' : 'Elegí primero la empresa') + '</option>';
    if (!emp) return;
    var r = await db().from('v_soporte_desarrollos').select('id,titulo,tipo_nombre,ganado').eq('empresa_id', emp).order('titulo');
    if (v('sopn-emp') !== emp) return;
    $('sopn-des').innerHTML = opts((r.data || []).map(function (d) { return [d.id, d.titulo + ' · ' + d.tipo_nombre + (d.ganado ? '' : ' (no vendido)')]; }), '', 'Sin desarrollo');
  }
  async function crearTicket() {
    var b = $('sopn-ok'); b.disabled = true;
    try {
      var res = $('sopn-res').checked;
      var r = await rpc('soporte_crear', { p: { empresa_id: v('sopn-emp'), desarrollo_id: v('sopn-des'), tipo: v('sopn-tip'), prioridad: v('sopn-pri'),
        solicitante: v('sopn-sol'), titulo: v('sopn-tit'), descripcion: v('sopn-desc'), resuelto: res, avisar: $('sopn-av').checked,
        respuesta: res ? v('sopn-rta') : '', horas: res ? v('sopn-h') : '', fecha: v('sopn-f') } });
      closeM('m-sopn'); toast('Se creó ' + r.id, 'ok'); await trasCambio(r.id);
    } catch (e) { toast(e.message || String(e), 'err'); }
    finally { b.disabled = false; }
  }

  // ── Ayuda del equipo (17/12/2026). La del cliente está en js/ayuda-soporte.js, que también usa el portal ──
  var AYUDA_EQUIPO = {
    guias: [
      { t: 'Dar acceso a un cliente', p: [
        'Entrá a «Invitaciones» y abrí la empresa. Si no está en la lista, sumala con «Agregar empresa».',
        'Tocá «Invitar» en la persona. Si no aparece, escribí su mail en «Agregar persona».',
        'Abrí Mails por enviar, revisá la invitación y enviala. Sin este paso no le llega.',
        'Cuando entra, dice «Ya entró» con la fecha.'] },
      { t: 'Atender un ticket', p: [
        'Abrilo y elegí un responsable.',
        'Respondé «Al cliente» o dejá una nota «Interna», que el cliente no ve. Cargá ahí las horas trabajadas.',
        'Tocá «Cerrar ticket». Lo último que escribiste queda como la solución.',
        'La respuesta y el cierre le llegan al cliente cuando aprobás el mail.'] },
      { t: 'Cerrar el mes de un cliente con MMR', p: [
        'En Mensual, tildá la reunión cuando la hicieron: es una por empresa.',
        'Si ese mes hay reporte, tocá «Subir», adjuntá el PDF y elegí los tickets que cierra.',
        'Si subiste un reporte, aprobá su mail en Mails por enviar. Ahí el cliente lo ve y el reporte queda como Publicado.'] }
    ],
    faq: [
      ['¿Dónde está lo que tengo que aprobar?', 'Arriba de Tickets, en «Para aprobar»: las horas de soporte por autorizar y los mails de Soporte sin enviar.'],
      ['El cliente dice que no le llegó la invitación', 'Fijate si sigue en Mails por enviar. Si ya salió, pedile que mire en correo no deseado o reenviásela desde Invitaciones.'],
      ['El botón «Activar portal» venció', 'Dura 7 días desde que se arma el mail. Que toque «Olvidé mi contraseña» en el portal, o reenviale la invitación.'],
      ['¿Cómo veo lo que ve el cliente?', 'En Invitaciones, abrí la empresa y tocá «Ver como cliente». Es sólo para mirar.'],
      ['¿El cliente ve los montos?', 'No. Ve si un pedido se factura aparte, pero no cuánto. Las horas del mantenimiento las ve sólo si tildás «Ve las horas de su mantenimiento», en Invitaciones › Más opciones.'],
      ['¿Qué pasa al cerrar un ticket facturable?', 'Si tiene horas, se crea sola la línea a facturar y aparece en «Para aprobar».'],
      ['Un reporte sin ser el del mes, ¿cómo lo subo?', '«Subir reporte», tipo «De gestión: cierra tickets». También podés elegir tickets ya cerrados.'],
      ['¿Puedo reabrir un ticket cerrado?', 'No. Tocá «Abrir uno vinculado»: queda la relación con el anterior.'],
      ['¿Cómo le saco el acceso a alguien?', 'En Invitaciones, abrí la empresa › Más opciones y destildá a la persona. Para toda la empresa, destildá «Activa en el portal».']
    ]
  };
  function abrirAyuda() {
    armarModal('m-sopay', 'Ayuda de Soporte', ayudaHtml(AYUDA_EQUIPO),
      '<button class="btn bg" id="sopay-cop">' + ico('link') + ' Copiar instructivo para el cliente</button><span class="u-f1"></span><button class="btn bg" data-cerrar="m-sopay">Cerrar</button>', '');
    $('sopay-cop').onclick = async function () {
      try { await navigator.clipboard.writeText('Portal de soporte de GIWA\n\n' + ayudaTexto(AYUDA_CLIENTE)); toast('Copiado: pegalo en un mail o en WhatsApp', 'ok'); }
      catch (e) { toast('No se pudo copiar: está en la pestaña Ayuda del portal', 'err'); }
    };
    openM('m-sopay');
  }

  VISTAS.soporte = async function (el, op) {
    el.innerHTML = uiHd('Soporte', 'Los pedidos de los clientes: responder, clasificar y resolver.',
        '<input class="fc" id="sop-q" placeholder="Buscar ticket, empresa o pedido…" aria-label="Buscar">' + uiBtn('Ayuda', 'info', 's', 'id="sop-ayuda"') +
        uiBtn('Invitaciones', 'candado', 's', 'id="sop-acc"') + uiBtn('Nuevo ticket', 'mas', 'p', 'id="sop-nuevo"')) +
      '<div id="sop-cuerpo"><div class="loading"><div class="spin"></div> Cargando los tickets…</div></div>';
    el.querySelector('#sop-q').value = S.busca;
    var sp = subPedida(); sp = VIEJAS[sp] || sp; if (SUBS.indexOf(sp) >= 0) S.sub = sp;
    if (S.d && !(op && op.forzar)) { pintar(el); var antes = JSON.stringify(S.d); cargar().then(function () { if (JSON.stringify(S.d) !== antes) pintar(el); }).catch(function () {}); }
    else { await cargar(); pintar(el); }
    if (S.abrir) { var abrir = S.abrir; S.abrir = null; verTicket(abrir); }
    el.onclick = function (ev) {
      var b = ev.target.closest('[data-sfil],[data-sver],[data-sdesfac],[data-srep],[data-sahab],[data-saav],[data-saotro],[data-sainv],[data-sareenv],[data-sacopia],[data-saclave],[data-sareint],[data-saut],[data-ssub],[data-sadj],#sop-nuevo,#sop-acc,#sop-ayuda'); if (!b) return;
      if (b.id === 'sop-ayuda') return abrirAyuda();
      if (b.id === 'sop-acc') return VISTAS.soporte.irA(S.sub === 'accesos' ? 'tickets' : 'accesos');
      if (b.hasAttribute('data-saut')) {
        var x = S.d.aut.find(function (y) { return y.item_id === b.getAttribute('data-saut'); });
        return x && autorizarSoporte({ id: x.item_id, titulo: x.titulo, monto: x.monto }, async function () { await cargar(); pintar(el); });
      }
      if (b.hasAttribute('data-ssub')) { var mm = S.d.mm.find(function (y) { return y.id === b.getAttribute('data-ssub'); }); return mm && abrirReporte('', { empresa_id: mm.empresa_id, desarrollo_id: mm.id }); }
      if (b.hasAttribute('data-sadj')) return sb().storage.from('soporte').createSignedUrl(b.getAttribute('data-sadj'), 300).then(function (u) { if (u.error) toast(u.error.message, 'err'); else window.open(u.data.signedUrl, '_blank', 'noopener'); });
      if (b.matches('[data-sahab],[data-saav],[data-saotro],[data-sainv],[data-sareenv],[data-sacopia],[data-saclave],[data-sareint]')) return accionAccesos(b, el);
      if (b.id === 'sop-nuevo') return S.sub === 'mensual' ? abrirReporte('') : abrirNuevo();
      if (b.hasAttribute('data-srep')) return abrirReporte(b.getAttribute('data-srep'));
      if (b.hasAttribute('data-sdesfac')) {
        var k = JSON.parse(b.getAttribute('data-sdesfac'));
        return ask('Se borra la marca de facturado de ' + k.n + ' en ' + nomMes(S.per) + ' y su línea de horas de soporte pasa a Rechazado en el CRM (sólo si sigue en Nuevo).', '¿Desmarcar?', { ok: 'Desmarcar' }).then(async function (ok) {
          if (!ok) return;
          try { await rpc('soporte_marcar_facturado', { p: { empresa_id: k.e, desarrollo_id: k.d, periodo: S.per, desmarcar: true } }); await cargar(); pintar(el); }
          catch (e) { toast(e.message, 'err'); }
        });
      }
      if (b.hasAttribute('data-sver')) return verTicket(b.getAttribute('data-sver'));
      S.filtro = b.getAttribute('data-sfil'); pintar(el);
    };
    if (!el._sopTg) el._sopTg = el.addEventListener('ui-toggle', function (ev) { var k = ev.target.getAttribute && ev.target.getAttribute('data-sgr'); if (k) S.abre[k] = ev.detail.open; }) || true;   // al repintar, cada grupo queda como estaba
    el.onchange = function (ev) {
      if (ev.target.matches('[data-sreu]')) {
        var c = ev.target; c.disabled = true;
        return rpc('soporte_reunion', { emp: c.getAttribute('data-sreu'), periodo: S.per, hecha: c.checked }).then(async function () { toast(c.checked ? 'Reunión registrada' : 'Reunión pendiente', 'ok'); await cargar(); pintar(el); })
          .catch(function (e) { toast(e.message || String(e), 'err'); c.checked = !c.checked; c.disabled = false; });
      }
      if (ev.target.matches('[data-saemp],[data-saacc]')) return cambioAccesos(ev.target, el);
      if (ev.target.id === 'sop-emp') { S.emp = ev.target.value; pintar(el); }
      if (ev.target.id === 'sop-resp') { S.resp = ev.target.value; pintar(el); }
      if (ev.target.id === 'sop-per' && /^\d{4}-\d{2}$/.test(ev.target.value)) { S.per = ev.target.value; pintar(el); }
    };
    el.querySelector('#sop-q').oninput = function () { S.busca = this.value.toLowerCase().trim(); pintar(el); };
  };
  VISTAS.soporte.irA = function (s) { s = VIEJAS[s] || s; if (SUBS.indexOf(s || 'tickets') < 0) return; S.sub = s || 'tickets'; pintar($('vista')); window.scrollTo(0, 0); };
  VISTAS.soporte.precargar = cargar;
})();
