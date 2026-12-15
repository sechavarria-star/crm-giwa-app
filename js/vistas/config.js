/* ══════════════════════════════════════════════════════════════════════
   vistas/config.js · Configuración
   ──────────────────────────────────────────────────────────────────────
   Lo que se configura del CRM (14/12/2026):
     Listas                    CotConfig (guardar_config)
     Estados                   proyecto_estados y desarrollo_estados: reglas y prioridad (estados_guardar)
     Contrataciones y tarifas  contrataciones (guardar_contratacion / borrar_contratacion)
     Usuarios                  usuarios (guardar_usuario: sólo Administración)
     Integraciones             Telegram (token, quién recibe, pruebas) y la clave de Gemini (sólo Victoria)
     Diagnóstico               v_diag_alertas y todos los recordatorios
     Web                       el portal de demos y el cotizador de la web
     Solicitudes de mejoras    pedidos y feedback sobre el CRM (solicitudes_crm)
   Los valores de soporte, horas por mes y targets están en Herramientas › Política económica.

   Cada lista se guarda en la clave que realmente se usa: la primera de
   «claves» que tiene valores en CotConfig (si ninguna, la primera).
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var LISTAS = [
    ['Condición Fiscal', ['RazonSocial_CondicionFiscal', 'RZ_CondicionFiscal', 'condicion_fiscal']],
    ['Rubros', ['Empresa_Rubro', 'rubros']],
    ['Actividades', ['Empresa_Actividad']],   // 01/12/2026: actividad del cliente, para comparar con enlatados
    ['Áreas de contacto', ['Contacto_AreaTrabajo', 'areas_contacto']],
    ['Puestos', ['Contacto_Puesto', 'Contacto_puesto', 'puestos']],
    ['Estados de Tarea', ['Tarea_Estado', 'tareas_estados', 'estados_tarea']],
    ['Provincias', ['Empresa_Provincia', 'provincias']],
    ['Localidades', ['Empresa_Localidad', 'localidades']],
    ['Frecuencia de Tarea', ['Tarea_Frecuencia', 'tareas_frecuencia', 'Frecuencia_Tarea']],
    ['Modelos de Proyecto (cuotas)', ['ModeloProyecto']],
    ['Formas de pago', ['Cobro_FormaPago', 'formas_pago']],
    ['Condiciones de pago', ['condiciones_pago']],
    ['Tipos de Tarea', ['Tarea_Tipo', 'tareas_tipo', 'tipos_tarea']],
    ['Tareas rápidas', ['Tarea_Rapida']],
    ['Tipos de Alerta', ['Tarea_AlertaTipo', 'Tareas_alertas_tipos', 'alertas_tipos', 'tipos_alerta']],
    ['Etapas (Diseño, Configuración, Pruebas, Producción)', ['Modulos_crono']],
    ['Categorías de Gasto', ['Gasto_Categoria', 'categorias_gasto']]
  ];
  var CATS = ['Talento', 'Infraestructura', 'Consumo (IA)', 'Canales', 'Externo', 'AFIP'];
  var UNIS = ['Hora', 'Mensual', 'Total', '1M tokens', 'Mensaje'];
  // 14/12/2026: Valor hora y targets pasa a Herramientas › Política económica; sale «Más» (llevaba al CRM viejo)
  var SUBS = [['listas', 'Listas'], ['estados', 'Estados'], ['gastos', 'Contrataciones y tarifas'], ['usu', 'Usuarios'], ['telegram', 'Integraciones'], ['diag', 'Diagnóstico'], ['web', 'Web'], ['mejoras', 'Solicitudes de mejoras']];
  var C = { usu: [], admin: false, sub: 'listas', cfg: {}, desc: {}, clave: {}, vh: null, cont: [], tc: 0, q: '', tab: 'clientes' };

  async function cargar() {
    var r = await Promise.all([
      db().from('cot_config').select('clave,valor,aclaracion'),
      db().rpc('params_cotizacion'),
      db().from('contrataciones').select('*').order('categoria').order('producto'),
      db().from('v_tipo_cambio_hoy').select('valor').maybeSingle(),
      db().from('usuarios').select('*').order('orden'),
      db().rpc('es_admin'),
      db().from('impuestos').select('categoria').order('orden')
    ]);
    var err = r.find(function (x) { return x.error; }); if (err) throw new Error(err.error.message);
    C.cfg = {}; C.desc = {};
    r[0].data.forEach(function (x) { C.cfg[x.clave] = x.valor || ''; C.desc[x.clave] = x.aclaracion || ''; });
    LISTAS.forEach(function (li) {
      var k = li[1].find(function (c) { return String(C.cfg[c] || '').trim(); }) || li[1].find(function (c) { return c in C.cfg; }) || li[1][0];
      C.clave[li[0]] = k;
      _cfgLists[k] = String(C.cfg[k] || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    });
    C.vh = r[1].data;
    C.cont = r[2].data;
    C.usu = r[4].data; C.admin = !!r[5].data;
    C.monoCats = (r[6].data || []).map(function (x) { return x.categoria; }).filter(Boolean);
    C.tc = Number(r[3].data && r[3].data.valor) || Number(C.vh.tc) || _tcDefault();
  }

  // ── Listas ───────────────────────────────────────────────────
  // En pestañas por tema, una tarjeta por lista (como Valor hora y márgenes).
  // Lo que se agrega en una pestaña queda en _cfgLists: «Guardar» guarda todas.
  // Por nombre, no por posición (14/12/2026): con posiciones, al sumar Actividades las pestañas quedaron corridas
  var TABS = [['clientes', 'Clientes', ['Condición Fiscal', 'Rubros', 'Actividades', 'Áreas de contacto', 'Puestos', 'Provincias', 'Localidades']],
              ['proyectos', 'Proyectos', ['Modelos de Proyecto (cuotas)', 'Etapas (Diseño, Configuración, Pruebas, Producción)']],
              ['tareas', 'Tareas', ['Estados de Tarea', 'Tipos de Tarea', 'Tareas rápidas', 'Tipos de Alerta', 'Frecuencia de Tarea']],
              ['cobros', 'Cobros y gastos', ['Formas de pago', 'Condiciones de pago', 'Categorías de Gasto']]];
  function htmlListas() {
    var tab = TABS.find(function (t) { return t[0] === C.tab; }) || TABS[0];
    var h = '<div class="ui-tabs" role="group" aria-label="Listas">' + TABS.map(function (t) {
      return '<button class="ui-tab' + (t === tab ? ' on' : '') + '" data-cfg="tab" data-t="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div><div class="gauto">';
    tab[2].forEach(function (nom) {
      var i = LISTAS.findIndex(function (x) { return x[0] === nom; }), li = LISTAS[i], k = C.clave[li[0]], d = C.desc[k];
      h += '<div class="ui-tarjeta"><div class="ui-lat-h">' + esc(li[0]) + '</div>' + (d ? '<div class="ui-nota-t">' + esc(d) + '</div>' : '') +
        '<div id="tags-' + esc(k) + '" class="tag-list"></div><div class="tag-add u-mt6"><input class="fc u-f1" data-cfgadd="' + i + '" placeholder="Nuevo valor..." aria-label="Nuevo valor de ' + esc(li[0]) + '">' +
        '<button class="ui-btn ui-p" data-cfg="add" data-i="' + i + '">+</button></div></div>';
    });
    return h + '</div><div class="u-row8 u-mt10"><button class="ui-btn ui-p" data-cfg="listas">' + ico('guardar') + ' Guardar</button>' +
      '<span class="ui-nota-t">Los cambios afectan los selectores en todo el sistema.</span></div>';
  }
  function agregar(i) {
    var inp = document.querySelector('[data-cfgadd="' + i + '"]'), v = inp && inp.value.trim(); if (!v) return;
    var k = C.clave[LISTAS[i][0]];
    if (_cfgLists[k].indexOf(v) < 0) _cfgLists[k].push(v);
    inp.value = ''; renderTags(k); inp.focus();
  }

  // ── Contrataciones y tarifas ──────────────────────────────────────────
  // Dos pestañas (14/11/2026): Contrataciones (lo de siempre) y Proveedores (v_proveedores; se corrigen en Datos)
  // Proveedores pasó a Administración › Proveedores (16/11/2026)
  function htmlGastos() { return htmlContrataciones(); }
  function htmlContrataciones() {
    var q = norm(C.q), by = {}, ord = [];
    C.cont.filter(function (r) { return !q || norm([r.categoria, r.producto, r.nivel].join(' ')).indexOf(q) >= 0; }).forEach(function (r) {
      var c = r.categoria || 'General'; if (!by[c]) { by[c] = []; ord.push(c); } by[c].push(r);
    });
    var h = '<div class="u-row8 u-mb10"><div class="sw u-f1"><input class="fc" id="cf-q" placeholder="Buscar contratación..." value="' + esc(C.q) + '" aria-label="Buscar contratación"></div>' +
      '<button class="ui-btn ui-p" data-cfg="cont" data-id="">' + ico('mas') + ' Nueva contratación</button></div>' +
      '<div class="ui-nota-t u-mb10">Recursos y servicios contratados por categoría. Editá el monto en ARS o USD: el que no cargues se calcula solo al TC actual. Las tarifas de WhatsApp y SMS se actualizan solas una vez por día.</div>';
    if (!ord.length) return h + '<div class="empty">' + (C.cont.length ? 'Nada coincide con la búsqueda.' : 'Sin contrataciones. Agregá la primera.') + '</div>';
    return h + '<div class="gauto">' + ord.sort().map(function (c) {
      return '<div class="ui-tarjeta u-p0"><div class="u-row8 u-p1214"><span class="sec u-f1">' + esc(c) + '</span><span class="u-s10-mt">' + by[c].length + ' ítem' + (by[c].length === 1 ? '' : 's') + '</span></div>' +
        by[c].map(function (r) {
          var usd = Number(r.costo_usd) || 0, msj = r.unidad === 'Mensaje' && usd > 0, ars = msj ? usd * C.tc : Number(r.costo_ars) || 0;   // por mensaje: USD al TC de hoy, con decimales
          var dec = function (n, a, b) { return n.toLocaleString('es-AR', { minimumFractionDigits: a, maximumFractionDigits: b }); };
          return '<div class="rowb u-row8 u-p1214"><div class="u-f1m"><div class="u-fw6">' + esc(r.producto) + (r.nivel ? ' <span class="u-s10-mt">· ' + esc(r.nivel) + '</span>' : '') + (r.tipo === 'Interno' ? ' <span class="u-s10-mt">· Interno</span>' : '') + '</div>' +
            '<div class="u-s10-mt">' + esc(r.unidad || 'Hora') + ' · ' + (msj ? '<span class="ui-num">$ ' + dec(ars, 2, 2) + '</span> · <span class="ui-num">USD ' + dec(usd, 3, 4) + '</span>' : (ars ? fmt(Math.round(ars)) : '—') + (usd ? ' · ' + fmt(usd, 'USD') : '')) + '</div></div>' +
            '<button class="ui-ib ui-azul" data-cfg="cont" data-id="' + esc(r.id) + '" data-tip="Editar" aria-label="Editar">' + ico('editar') + '</button>' +
            '<button class="ui-ib ui-bor" data-cfg="cont-del" data-id="' + esc(r.id) + '" data-tip="Eliminar" aria-label="Eliminar">' + ico('borrar') + '</button></div>';
        }).join('') + '</div>';
    }).join('') + '</div>';
  }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function opts(l, v) { return l.concat(v && l.indexOf(v) < 0 ? [v] : []).map(function (x) { return '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join(''); }
  function abrirCont(id, alGuardar) {
    var r = C.cont.find(function (x) { return x.id === id; }) || {};
    var m = document.getElementById('m-cont');
    if (!m) { m = document.createElement('div'); m.className = 'mo'; m.id = 'm-cont'; document.body.appendChild(m); }
    m.innerHTML = '<div class="md md-sm"><div class="mh"><span class="mt2">' + (id ? 'Editar contratación' : 'Nueva contratación') + '</span>' +
      '<button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-cont">' + ico('cerrar') + '</button></div><div class="mb2">' +
      '<div class="g2"><div class="fg"><label class="fl">Categoría</label><select class="fc" id="ct-cat">' + opts(CATS, r.categoria || 'Talento') + '</select></div>' +
      '<div class="fg"><label class="fl">Unidad</label><select class="fc" id="ct-uni">' + opts(UNIS, r.unidad || 'Hora') + '</select></div></div>' +
      '<div class="fg"><label class="fl">Nombre <span class="req">*</span></label><input class="fc" id="ct-nom" value="' + esc(r.producto || '') + '"></div>' +
      // Tipo (12/11/2026): Proveedor se ofrece en el Cotizador; Interno es sólo para los gastos de GIWA
      '<div class="fg"><label class="fl" for="ct-tipo">Tipo</label><select class="fc" id="ct-tipo">' + opts(['Proveedor', 'Interno'], r.tipo || 'Proveedor') + '</select></div>' +
      '<div class="fg"><label class="fl">Nivel</label><input class="fc" id="ct-niv" placeholder="Senior, Mid, Junior..." value="' + esc(r.nivel || '') + '"></div>' +
      '<div class="g2"><div class="fg"><label class="fl">Costo USD</label><input class="fc u-tr ui-num" type="number" min="0" step="any" id="ct-usd" value="' + (Number(r.costo_usd) || 0) + '"></div>' +
      '<div class="fg"><label class="fl">Costo ARS <small class="u-c-mt">(auto)</small></label><input class="fc" type="number" id="ct-ars" data-monto value="' + (Number(r.costo_ars) || 0) + '"></div></div>' +
      '</div><div class="mf"><button class="btn bg" data-cerrar="m-cont">Cancelar</button><button class="btn bp" id="ct-ok">Guardar</button></div></div>';
    var v = function (i) { return document.getElementById(i).value; };
    // Por mensaje (09/12/2026) se carga sólo en USD, con decimales; los pesos salen del TC del día
    var uUsd = function () { return Math.max(0, Number(v('ct-usd')) || 0); }, porMsj = function () { return v('ct-uni') === 'Mensaje'; }, traba = function () { document.getElementById('ct-ars').disabled = porMsj(); };
    document.getElementById('ct-uni').onchange = traba; traba();
    document.getElementById('ct-usd').oninput = function () { var u = uUsd(); if (u > 0 && C.tc > 0) document.getElementById('ct-ars').value = Math.round(u * C.tc); };
    document.getElementById('ct-ars').oninput = function () { var a = _nFront(v('ct-ars')); if (a > 0 && C.tc > 0) document.getElementById('ct-usd').value = Math.round(a / C.tc * 100) / 100; };
    document.getElementById('ct-ok').onclick = async function () {
      if (!v('ct-nom').trim()) return toast('Nombre obligatorio', 'err');
      if (porMsj() && !uUsd()) return toast('Cargá el costo en USD por mensaje', 'err');
      var res = await db().rpc('guardar_contratacion', { p: { id: id || null, categoria: v('ct-cat'), unidad: v('ct-uni'), producto: v('ct-nom'),
        nivel: v('ct-niv'), tipo: v('ct-tipo'), costo_usd: uUsd(), costo_ars: porMsj() ? Math.round(uUsd() * C.tc * 100) / 100 : _nFront(v('ct-ars')) || 0 } });
      if (res.error) return toast(res.error.message, 'err');
      closeM('m-cont'); toast('Guardado', 'ok'); alGuardar();
    };
    openM('m-cont');
  }

  // ── Usuarios (guardar_usuario: sólo Administración) ─────────
  var ROLES = ['Administracion', 'Comercial', 'Desarrollo'];
  function htmlUsu() {
    var si = function (b) { return b ? ico('check') : '<span class="u-c-mt">—</span>'; };
    return '<div class="u-row8 u-mb10"><div class="ui-nota-t u-f1">Quién usa el CRM. El chat de Telegram es el que recibe los avisos y el resumen diario.' +
        (C.admin ? '' : ' Sólo Administración puede cambiarlos.') + '</div>' +
        (C.admin ? '<button class="ui-btn ui-p" data-cfg="usu" data-id="">' + ico('mas') + ' Nuevo usuario</button>' : '') + '</div>' +
      // 14/12/2026: cinco columnas; lo fiscal y bancario se ve y se corrige en la ventana de cada usuario
      '<div class="ui-tarjeta u-p0 u-ovx"><table class="ui-tbl"><thead><tr><th>Nombre</th><th>Mail</th><th>Rol</th><th>Telegram</th><th class="u-tc">Activo</th><th></th></tr></thead><tbody>' + C.usu.map(function (u) {
        return '<tr' + (u.activo ? '' : ' class="u-op6"') + '><td>' + esc(u.nombre || '') + '</td><td class="u-c-mt">' + esc(u.mail || '') + '</td><td>' + esc(u.rol || '—') + '</td>' +
          '<td class="m">' + (u.telegram ? esc(u.telegram) : '<span class="u-c-wa">sin chat</span>') + '</td><td class="u-tc">' + si(u.activo) + '</td>' +
          '<td class="u-tr">' + (C.admin ? '<button class="ui-ib ui-azul" data-cfg="usu" data-id="' + esc(u.id) + '" data-tip="Editar" aria-label="Editar">' + ico('editar') + '</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function abrirUsu(id, alGuardar) {
    var u = C.usu.find(function (x) { return x.id === id; }) || { es_giwa: true, activo: true };
    var m = document.getElementById('m-usu');
    if (!m) { m = document.createElement('div'); m.className = 'mo'; m.id = 'm-usu'; document.body.appendChild(m); }
    var chk = function (k, l) { return '<label class="u-row6 u-s12"><input type="checkbox" id="us-' + k + '"' + (u[k] ? ' checked' : '') + '> ' + l + '</label>'; };
    m.innerHTML = '<div class="md md-sm"><div class="mh"><span class="mt2">' + (id ? 'Editar usuario' : 'Nuevo usuario') + '</span>' +
      '<button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-usu">' + ico('cerrar') + '</button></div><div class="mb2">' +
      '<div class="g2"><div class="fg"><label class="fl" for="us-nom">Nombre <span class="req">*</span></label><input class="fc" id="us-nom" value="' + esc(u.nombre || '') + '"></div>' +
      '<div class="fg"><label class="fl" for="us-rol">Rol</label><select class="fc" id="us-rol">' + opts(ROLES, u.rol || 'Comercial') + '</select></div></div>' +
      '<div class="fg"><label class="fl" for="us-mail">Mail <span class="req">*</span></label><input class="fc" id="us-mail" type="email" value="' + esc(u.mail || '') + '"></div>' +
      '<div class="g2"><div class="fg"><label class="fl" for="us-tg">Chat de Telegram</label><input class="fc" id="us-tg" placeholder="123456789" value="' + esc(u.telegram || '') + '"></div>' +
      '<div class="fg"><label class="fl" for="us-cal">Calendario</label><input class="fc" id="us-cal" placeholder="mail del calendario" value="' + esc(u.calendario || '') + '"></div></div>' +
      '<div class="g2"><div class="fg"><label class="fl" for="us-tit">Titular de la cuenta</label><input class="fc" id="us-tit" value="' + esc(u.titular || '') + '"></div>' +
      '<div class="fg"><label class="fl" for="us-cuit">CUIT</label><input class="fc m" id="us-cuit" value="' + esc(u.cuit || '') + '"></div></div>' +
      '<div class="g2"><div class="fg"><label class="fl" for="us-ban">Banco</label><input class="fc" id="us-ban" value="' + esc(u.banco || '') + '"></div>' +
      '<div class="fg"><label class="fl" for="us-ali">Alias</label><input class="fc" id="us-ali" value="' + esc(u.alias || '') + '"></div></div>' +
      '<div class="fg"><label class="fl" for="us-cbu">CBU</label><input class="fc m" id="us-cbu" value="' + esc(u.cbu || '') + '"></div>' +
      '<div class="g2"><div class="fg"><label class="fl" for="us-dni">DNI (para el NDA)</label><input class="fc" id="us-dni" placeholder="DNI 12.345.678" value="' + esc(u.dni || '') + '"></div>' +
      '<div class="fg"><label class="fl" for="us-cargo">Cargo (para el NDA)</label><input class="fc" id="us-cargo" value="' + esc(u.cargo || '') + '"></div></div>' +
      '<div class="g2"><div class="fg"><label class="fl" for="us-mcat">Categoría de monotributo</label><select class="fc" id="us-mcat"><option value="">—</option>' +
        (C.monoCats || []).map(function (k) { return '<option value="' + esc(k) + '"' + (k === u.monotributo_cat ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select></div>' +
      '<div class="fg"><span class="fl">&nbsp;</span>' + chk('monotributo_giwa', 'Su monotributo es costo de GIWA') + '</div></div>' +
      '<div class="u-row8 u-mt6">' + chk('factura', 'Factura') + chk('es_giwa', 'Es del equipo GIWA') + chk('activo', 'Activo') + '</div>' +
      '</div><div class="mf"><button class="btn bg" data-cerrar="m-usu">Cancelar</button><button class="btn bp" id="us-ok">Guardar</button></div></div>';
    var v = function (i) { return document.getElementById(i).value.trim(); }, c = function (i) { return document.getElementById(i).checked; };
    document.getElementById('us-ok').onclick = async function () {
      var r = await db().rpc('guardar_usuario', { p: { id: id || null, nombre: v('us-nom'), mail: v('us-mail'), rol: v('us-rol'), telegram: v('us-tg'),
        calendario: v('us-cal'), titular: v('us-tit'), cuit: v('us-cuit'), banco: v('us-ban'), cbu: v('us-cbu'), alias: v('us-ali'), dni: v('us-dni'), cargo: v('us-cargo'), factura: c('us-factura'), es_giwa: c('us-es_giwa'), activo: c('us-activo'),
        monotributo_cat: v('us-mcat'), monotributo_giwa: c('us-monotributo_giwa') } });
      if (r.error) return toast(r.error.message, 'err');
      closeM('m-usu'); toast('Usuario guardado', 'ok'); alGuardar();
    };
    openM('m-usu');
  }

  // ── Diagnóstico: alertas mal armadas y pruebas de Telegram ───
  function htmlDiag() { return '<div id="dg-c"><div class="loading"><div class="spin"></div></div></div><div id="dg-rec"></div>'; }

  // ── Todos los recordatorios (v_diag_recordatorios), tipo planilla · 29/10/2026 ──
  // Administración y reuniones mensuales, abiertos y cerrados. Se ordena tocando el
  // encabezado; las repetidas (misma clave, más de una abierta) van en rojo.
  var REC = { L: [], q: '', ord: 'vencimiento', asc: true, cerr: false, sel: {} };
  var REC_COL = [['id', 'ID'], ['categoria', 'Categoría'], ['cliente', 'Cliente'], ['item', 'Desarrollo'], ['titulo', 'Título'], ['responsable', 'Responsable'],
                 ['estado', 'Estado'], ['vencimiento', 'Vence'], ['frecuencia', 'Frecuencia'], ['telegram', 'Telegram'], ['creado', 'Creado'], ['repetida_con', 'Repetida con']];
  async function recCargar() {
    var r = await db().from('v_diag_recordatorios').select('*');
    if (r.error) return set('dg-rec', '<div class="empty u-c-rd">' + esc(r.error.message) + '</div>');
    REC.L = r.data; recPintar();
  }
  function recPintar() {
    var c = document.getElementById('dg-rec'); if (!c) return;
    var q = REC.q.toLowerCase(), k = REC.ord;
    var L = REC.L.filter(function (x) { return (REC.cerr || x.abierta) && (!q || REC_COL.some(function (col) { return String(x[col[0]] || '').toLowerCase().indexOf(q) >= 0; })); })
      .sort(function (a, b) { var r = String(a[k] || '').localeCompare(String(b[k] || ''), 'es', { numeric: true }); return REC.asc ? r : -r; });
    var rep = REC.L.filter(function (x) { return x.repetida_con; }).length;
    var puede = function (x) { return x.es_tarea && x.abierta && !x.telegram && x.vencimiento; };   // a quién se le puede sumar Telegram
    var nSel = Object.keys(REC.sel).filter(function (id) { return REC.sel[id]; }).length;
    var mono = { id: 1, item: 1, vencimiento: 1, creado: 1, repetida_con: 1 };
    var nom = function (m) { return String(m || '').split(',').map(function (x) { return x.trim().split('@')[0]; }).join(', '); };
    c.innerHTML = '<div class="ui-tarjeta u-mt12"><div class="u-row8"><div class="ui-lat-h u-f1">Todas las tareas y recordatorios <span class="u-s11-mt m">' + L.length + '</span></div>' +
        '<button class="ui-btn ' + (nSel ? 'ui-p' : 'ui-s') + '" data-cfg="rec-tg"' + (nSel ? '' : ' disabled') + '>' + ico('chat') + ' Activar aviso por Telegram' + (nSel ? ' (' + nSel + ')' : '') + '</button>' +
        '<label class="u-row6 u-s12"><input type="checkbox" id="rec-cerr"' + (REC.cerr ? ' checked' : '') + '> Ver cerrados</label>' +
        '<button class="ui-btn ' + (rep ? 'ui-p' : 'ui-s') + '" data-cfg="rec-sim"' + (rep ? '' : ' disabled') + '>' + ico('check') + ' Cerrar repetidas' + (rep ? ' (' + rep + ')' : '') + '</button></div>' +
      '<div class="ui-nota-t">Tildá las tareas sin Telegram para que su aviso también llegue por Telegram (misma fecha). Los de Administración ya van en el resumen diario. Repetida = misma categoría y desarrollo (o mismo cliente en reuniones) con más de una abierta: queda la que vence primero.</div>' +
      '<div class="sw u-mt10"><input class="fc" id="rec-q" placeholder="Buscar en la tabla…" value="' + esc(REC.q) + '" aria-label="Buscar"></div>' +
      '<div class="u-ovx u-mt10"><table class="tbl rec-tbl"><thead><tr><th><input type="checkbox" id="rec-all" aria-label="Elegir todas"></th>' + REC_COL.map(function (col) {
        return '<th class="rec-th" data-cfg="rec-ord" data-k="' + col[0] + '">' + col[1] + (REC.ord === col[0] ? ' ' + ico(REC.asc ? 'arriba' : 'abajo') : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (L.length ? L.map(function (x) {
        return '<tr class="' + (x.repetida_con ? 'rec-rep' : x.abierta ? '' : 'u-op6') + '"><td>' +
          (puede(x) ? '<input type="checkbox" data-recsel="' + esc(x.id) + '"' + (REC.sel[x.id] ? ' checked' : '') + ' aria-label="Elegir ' + esc(x.id) + '">' : '') + '</td>' + REC_COL.map(function (col) {
          var v = x[col[0]];
          if (col[0] === 'telegram') v = x.telegram ? 'Sí' : 'No';
          if (col[0] === 'creado') v = String(v || '').slice(0, 10);
          if (col[0] === 'vencimiento') v = v ? ff(v) : '';
          if (col[0] === 'responsable') v = nom(v);
          return '<td class="' + (mono[col[0]] ? 'm' : '') + '">' + esc(v == null ? '' : v) + '</td>'; }).join('') + '</tr>';
      }).join('') : '<tr><td colspan="' + (REC_COL.length + 1) + '" class="u-c-mt">Nada para mostrar.</td></tr>') + '</tbody></table></div></div>';
  }
  async function recTelegram() {
    var ids = Object.keys(REC.sel).filter(function (id) { return REC.sel[id]; }); if (!ids.length) return;
    if (!(await ask('A ' + ids.length + ' tarea(s) se les suma el aviso por Telegram. La fecha no cambia.', 'Activar Telegram', { ok: 'Activar' }))) return;
    var r = await db().rpc('activar_telegram', { ids: ids });
    if (r.error) return toast(r.error.message, 'err');
    toast(r.data.activadas + ' con Telegram' + (r.data.saltadas ? ' · ' + r.data.saltadas + ' salteada(s)' : ''), 'ok');
    REC.sel = {}; recCargar();
  }
  async function recCerrar() {
    var s = await db().rpc('cerrar_repetidas', { aplicar: false });
    if (s.error) return toast(s.error.message, 'err');
    if (!s.data.n) return toast('No hay repetidas abiertas.', 'inf');
    var txt = s.data.cerrar.map(function (x) { return x.id + ' (' + x.titulo + ') → queda ' + x.queda; }).join('\n');
    if (!(await ask('Se cierran ' + s.data.n + ' recordatorio(s) como Finalizada, con el comentario «Cerrada: repetida con …». No se borra nada.\n\n' + txt,
      '¿Cerrar las repetidas?', { ok: 'Cerrar' }))) return;
    var r = await db().rpc('cerrar_repetidas', { aplicar: true });
    if (r.error) return toast(r.error.message, 'err');
    toast(r.data.n + ' cerrada(s)', 'ok'); diagPintar(); recCargar();
  }
  async function diagPintar() {
    var c = document.getElementById('dg-c'); if (!c) return;
    var r = await db().from('v_diag_alertas').select('*');
    if (r.error) { c.innerHTML = '<div class="empty u-c-rd">' + esc(r.error.message) + '</div>'; return; }
    var L = r.data;
    c.innerHTML = '<div class="ui-tarjeta u-mb12"><div class="u-row8"><div class="ui-lat-h u-f1">Alertas</div>' +
        '<button class="ui-btn ui-s" data-cfg="dg-ref">' + ico('recargar') + ' Revisar de nuevo</button>' +
        '<button class="ui-btn ui-p" data-cfg="dg-sinc">' + ico('repetir') + ' Crear recordatorios</button></div>' +
        '<div class="ui-nota-t">Busca alertas duplicadas, abiertas de algo que ya no se factura, sin responsable, y desarrollos con algo para facturar que no tienen alerta. ' +
        '«Crear recordatorios» crea los que faltan (nunca duplica) y cierra los que ya no tienen nada para facturar.</div>' +
        (L.length ? '<div class="u-ovx u-mt10"><table class="ui-tbl"><thead><tr><th>Problema</th><th>Alerta</th><th>Desarrollo</th><th>Detalle</th><th></th></tr></thead><tbody>' + L.map(function (x) {
          return '<tr><td class="' + (x.problema === 'Falta la alerta' ? 'u-c-wa' : 'u-c-rd') + '">' + esc(x.problema) + '</td><td>' + (x.id ? '<span class="m">' + esc(x.id) + '</span> · ' : '') + esc(x.titulo || '') + '</td>' +
            '<td class="m">' + esc(x.item || '—') + '</td><td class="u-s11-mt">' + esc(x.detalle || '') + '</td>' +
            '<td class="u-tr">' + (x.id ? '<button class="ui-ib ui-azul" data-cfg="dg-ver" data-id="' + esc(x.id) + '" data-tip="Abrir la alerta" aria-label="Abrir la alerta">' + ico('abrir') + '</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="u-c-ok u-mt10">' + ico('check') + ' No hay alertas con problemas.</div>') + '</div>';
  }

  // ── Web (14/12/2026): sección Web de cot_config; la lee la API de la web (portal de demos y cotizador) ──
  var WEB = [['Web_MailAviso', 'Mail de aviso', 'email'], ['Web_DiasLimite', 'Días de acceso a las demos', 'number'], ['Web_IngresosLimite', 'Ingresos a las demos', 'number']];
  function htmlWeb() {
    return '<div class="ui-tarjeta">' + WEB.map(function (w) {
      return '<div class="fg"><label class="fl" for="cw-' + w[0] + '">' + w[1] + '</label><input class="fc' + (w[2] === 'number' ? ' ui-num' : '') + '" type="' + w[2] + '" id="cw-' + w[0] + '" value="' + esc(C.cfg[w[0]] || '') + '">' +
        (C.desc[w[0]] ? '<div class="ft-info">' + esc(C.desc[w[0]]) + '</div>' : '') + '</div>';
    }).join('') + '<div class="u-row8 u-mt10"><button class="ui-btn ui-p" data-cfg="web">' + ico('guardar') + ' Guardar</button></div></div>';
  }

  // ── Telegram (telegram_estado · guardar_token_telegram · probar_telegram) ──
  // El token se guarda en la base y no vuelve nunca al navegador. El resumen
  // diario de las 8 lo manda la base (pg_cron), no el navegador.
  function htmlTelegram() {
    return '<div class="ui-tarjeta" id="tg-c"><div class="loading"><div class="spin"></div></div></div>' +
      (esDuena() ? '<div class="ui-tarjeta u-mt10" id="gm-c"></div>' : '');
  }
  // ── Clave de Gemini (14/11/2026): sólo Victoria; como el token, no vuelve nunca al navegador.
  //    La usa la función factura-leer (lectura de facturas adjuntas). ──
  function esDuena() { return String((CRM_USUARIO && CRM_USUARIO.mail) || '').toLowerCase() === 'v.gagey@giwa-ia.com'; }
  async function gmPintar() {
    var c = document.getElementById('gm-c'); if (!c) return;
    var r = await db().rpc('gemini_estado');
    if (r.error) { c.innerHTML = '<div class="empty u-c-rd">' + esc(r.error.message) + '</div>'; return; }
    c.innerHTML = '<div class="fg"><span class="fl">Gemini</span><div>' + (r.data.configurado
        ? '<span class="u-c-ok">' + ico('check') + ' Clave cargada</span> <span class="u-s11-mt">· <span class="m">' + esc(ff(new Date(r.data.actualizado))) + '</span></span>'
        : '<span class="u-c-wa">Falta la clave: sin ella no se leen las facturas adjuntas</span>') + '</div></div>' +
      '<div class="fg"><label class="fl" for="gm-k">' + (r.data.configurado ? 'Cambiar la clave' : 'Clave de Gemini') + '</label>' +
        '<div class="u-row6"><input class="fc u-f1" id="gm-k" type="password" autocomplete="off" placeholder="AIza…">' +
        '<button class="ui-btn ui-p" data-cfg="gm-clave">Guardar</button></div>' +
        '<div class="ft-info">Sólo vos. Se guarda en la base y no se vuelve a mostrar.</div></div>';
  }
  async function tgPintar() {
    var c = document.getElementById('tg-c'); if (!c) return;
    var r = await db().rpc('telegram_estado');
    if (r.error) { c.innerHTML = '<div class="empty u-c-rd">' + esc(r.error.message) + '</div>'; return; }
    var e = r.data, bot = e.bot ? '<span class="u-c-ok">' + ico('check') + ' Conectado a ' + esc(e.bot) + '</span>'
      : e.bot_error ? '<span class="u-c-rd">El token no funciona: ' + esc(e.bot_error) + '</span>'
      : e.configurado ? '<span class="u-c-wa">Token guardado, verificando…</span>' : '<span class="u-c-wa">Falta el token del bot</span>';
    c.innerHTML =
      '<div class="fg"><span class="fl">Bot</span><div>' + bot + '</div></div>' +
      '<div class="fg"><label class="fl" for="tg-tk">' + (e.configurado ? 'Cambiar el token' : 'Token del bot') + '</label>' +
        '<div class="u-row6"><input class="fc u-f1" id="tg-tk" type="password" autocomplete="off" placeholder="123456789:AA…">' +
        '<button class="ui-btn ui-p" data-cfg="tg-token">Guardar</button></div>' +
        '<div class="ft-info">Sólo Administración. Se guarda en la base y no se vuelve a mostrar.</div></div>' +
      '<div class="fg"><span class="fl">Quién recibe</span>' + (e.usuarios || []).map(function (u) {
        return '<div class="u-row6 u-mt4"><span class="u-f1">' + esc(u.name) + '</span>' +
          (u.conChat ? '<span class="u-c-ok u-s11">Con chat</span>' : '<span class="u-c-wa u-s11">Sin chat: cargá su Usuario_Telegram</span>') + '</div>';
      }).join('') + '</div>' +
      '<div class="fg"><span class="fl">Resumen diario (8:00)</span><div>' +
        (e.ultimo_resumen ? 'Último envío: <span class="m">' + esc(ff(new Date(e.ultimo_resumen))) + '</span>' : 'Todavía no se envió ninguno.') + '</div></div>' +
      ((e.errores || []).length ? '<div class="fg"><span class="fl">Errores recientes</span>' + e.errores.map(function (x) {
        return '<div class="u-s11 u-c-rd u-mt4">' + esc(x.tipo) + (x.destino ? ' · ' + esc(x.destino) : '') + ': ' + esc(x.msg) + '</div>'; }).join('') + '</div>' : '') +
      '<div class="u-row6 u-mt10"><button class="ui-btn ui-s" data-cfg="tg-probar">' + ico('chat') + ' Mandarme una prueba</button>' +
        '<button class="ui-btn ui-s" data-cfg="tg-resumen">' + ico('campana') + ' Mandarme el resumen diario ahora</button>' +
        '<button class="ui-btn ui-s" data-cfg="tg-ref">' + ico('recargar') + ' Actualizar</button></div>';
  }

  // ── Estados (14/12/2026): proyecto_estados y desarrollo_estados, las tablas que usa la base ──
  // Se editan las reglas y la prioridad; los estados no se crean, borran ni renombran: la cascada
  // del estado del proyecto los reconoce por su nombre. Guarda estados_guardar (sólo Sebas y Victoria),
  // que deja el antes y el después en admin_auditoria.
  var EST = { p: null, d: null, cam: {} };
  // Sólo las reglas que la base usa. Sin efecto hoy, y por eso fuera: probabilidad y editable (proyecto);
  // detenido, recotizar y renovar (desarrollo).
  var EST_P = [['prioridad', 'Prioridad', 'Orden en que se evalúa la cascada: gana el primero que se cumple.'],
    ['ganado', 'Ganado', 'Cuenta como venta en los totales.'], ['facturable', 'Facturable', 'Entra en los totales a facturar.']];
  var EST_D = [['ganado', 'Ganado', 'Cuenta como venta en los totales.'], ['facturable', 'Facturable', 'Entra en los totales a facturar y en sus alertas.'],
    ['ejecutandose', 'En ejecución', 'Hace que el proyecto quede Activo.'], ['rechazar', 'Se puede rechazar', 'Admite pasar a No aceptado.'],
    ['ajuste_ipc', 'Ajuste por IPC', 'Crea la alerta de ajuste por IPC de los mantenimientos.']];
  function puedeEstados() { return ['v.gagey@giwa-ia.com', 's.echavarria@giwa-ia.com'].indexOf(String((CRM_USUARIO && CRM_USUARIO.mail) || '').toLowerCase()) >= 0; }
  function htmlEstados() { return '<div id="est-c"><div class="loading"><div class="spin"></div></div></div>'; }
  async function estCargar() {
    var r = await Promise.all([db().from('proyecto_estados').select('*').order('prioridad'), db().from('desarrollo_estados').select('*').order('orden')]);
    var e = r.find(function (x) { return x.error; }); if (e) throw new Error(e.error.message);
    EST.p = r[0].data || []; EST.d = r[1].data || []; EST.cam = {};
  }
  function estVal(t, x, k) { var c = EST.cam[t + '|' + x.id]; return c && k in c ? c[k] : x[k]; }
  function estTabla(t, L, cols) {
    var ok = puedeEstados();
    return '<div class="u-ovx"><table class="ui-tbl"><thead><tr><th>Estado</th>' + cols.map(function (c) {
        return '<th class="u-tc"' + (c[2] ? ' data-tip="' + esc(c[2]) + '"' : '') + '>' + esc(c[1]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      L.map(function (x) {
        return '<tr><td>' + esc(x.id) + (x.regla ? '<div class="u-s11-mt">' + esc(x.regla) + '</div>' : '') + '</td>' + cols.map(function (c) {
          var v = estVal(t, x, c[0]), a = ' data-est="' + t + '" data-id="' + esc(x.id) + '" data-k="' + c[0] + '"' + (ok ? '' : ' disabled') + ' aria-label="' + esc(c[1] + ' · ' + x.id) + '"';
          return '<td class="u-tc">' + (c[0] === 'prioridad'
            ? '<input class="fc ui-num u-tc" style="width:64px" type="number" min="1" value="' + esc(v == null ? '' : v) + '"' + a + '>'
            : '<input type="checkbox"' + (v ? ' checked' : '') + a + '>') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  async function estPintar() {
    var c = document.getElementById('est-c'); if (!c) return;
    if (!EST.p) { try { await estCargar(); } catch (e) { c.innerHTML = '<div class="empty u-c-rd">' + esc(e.message || e) + '</div>'; return; } }
    var n = Object.keys(EST.cam).length, ok = puedeEstados();
    c.innerHTML = '<div class="u-row8 u-mb10"><div class="ui-nota-t u-f1">' + (ok
        ? 'Los estados no se crean ni se renombran: el cálculo del estado del proyecto los reconoce por su nombre. Un cambio recalcula los totales y las alertas de todos los proyectos; pide un motivo y queda registrado.'
        : 'Sólo Sebas y Victoria pueden cambiar las reglas.') + '</div>' +
        (ok ? '<span class="ui-nota-t" id="est-n">' + (n ? n + ' estado' + (n === 1 ? '' : 's') + ' con cambios' : '') + '</span>' + uiBtn('Guardar cambios', 'guardar', 'p', 'data-cfg="est-guardar"') : '') + '</div>' +
      uiDesp({ t: 'Proyecto', n: EST.p.length, open: true }, estTabla('p', EST.p, EST_P)) +
      uiDesp({ t: 'Desarrollo', n: EST.d.length, open: true }, estTabla('d', EST.d, EST_D));
  }
  function estCambio(t) {
    var tb = t.getAttribute('data-est'), id = t.getAttribute('data-id'), k = t.getAttribute('data-k'), key = tb + '|' + id;
    var x = (tb === 'p' ? EST.p : EST.d).find(function (r) { return r.id === id; }), v = k === 'prioridad' ? Number(t.value) : t.checked;
    if (k === 'prioridad' && !(v >= 1)) { toast('La prioridad es un número desde 1', 'err'); t.value = estVal(tb, x, k); return; }
    EST.cam[key] = EST.cam[key] || {};
    if (v === x[k] || (k !== 'prioridad' && !!x[k] === v)) delete EST.cam[key][k]; else EST.cam[key][k] = v;
    if (!Object.keys(EST.cam[key]).length) delete EST.cam[key];
    var n = Object.keys(EST.cam).length, e = document.getElementById('est-n'); if (e) e.textContent = n ? n + ' estado' + (n === 1 ? '' : 's') + ' con cambios' : '';
  }
  async function estGuardar() {
    var keys = Object.keys(EST.cam); if (!keys.length) return toast('No hay cambios para guardar', 'inf');
    var motivo = await pedir('¿Por qué cambian estas reglas? Queda registrado.', '', 'Guardar estados'); if (motivo === null) return;
    if (!String(motivo).trim()) return toast('Escribí el motivo', 'err');
    var cambios = keys.map(function (k) { var p = k.split('|'); return { tabla: p[0] === 'p' ? 'proyecto_estados' : 'desarrollo_estados', id: p.slice(1).join('|'), campos: EST.cam[k] }; });
    var r = await db().rpc('estados_guardar', { cambios: cambios, motivo: String(motivo).trim() });
    if (r.error) return toast(r.error.message, 'err');
    toast('Estados guardados', 'ok'); EST.p = null; return estPintar();
  }

  // ── Solicitudes de mejoras al CRM (solicitudes_crm; avisa por Telegram a Administración) · antes en Herramientas (15/12/2026) ──
  var MJ = { filas: null };
  async function pintarMejoras(el) {
    if (!MJ.filas) {
      el.innerHTML = '<div class="loading"><div class="spin"></div> Cargando…</div>';
      var r = await db().from('solicitudes_crm').select('*').order('creado', { ascending: false });
      if (r.error) { el.innerHTML = '<div class="card">No pude cargar los datos: ' + esc(r.error.message) + '</div>'; return; }
      MJ.filas = r.data;
      if (_montado !== 'config' || C.sub !== 'mejoras') return;
    }
    var yo = String((CRM_USUARIO && CRM_USUARIO.mail) || '').toLowerCase(), duena = yo === 'v.gagey@giwa-ia.com';
    el.innerHTML = uiHd('Solicitudes de mejoras', 'Pedidos y feedback sobre el CRM.', '') +
      '<div class="fg"><label class="fl" for="mj-txt">¿Qué necesitás que cambie o mejore?</label><textarea class="fc" id="mj-txt" rows="3"></textarea></div>' +
      '<div class="ui-barra ui-der">' + uiBtn('Enviar', 'check', 'p', 'data-mj="enviar"') + '</div>' +
      (!MJ.filas.length ? '<div class="empty">Todavía no hay pedidos.</div>' :
      '<div class="u-ovx"><table class="ui-tbl"><thead><tr><th>Pedido</th><th>Quién</th><th class="ui-r">Fecha</th><th>Estado</th><th></th></tr></thead><tbody>' + MJ.filas.map(function (x) {
        var hecha = x.estado === 'Hecha';
        return '<tr' + (hecha ? ' class="u-op6"' : '') + '><td class="fin-mj">' + esc(x.texto) + '</td><td>' + esc(String(x.quien || '').split('@')[0]) + '</td><td class="ui-num ui-r">' + esc(ff(x.creado)) + '</td><td>' + esc(x.estado) + '</td>' +
          '<td class="ui-r">' + (duena ? '<button class="ui-lnk ui-azul" data-mj="estado" data-id="' + x.id + '" data-e="' + (hecha ? 'Nueva' : 'Hecha') + '">' + (hecha ? 'Reabrir' : 'Marcar hecha') + '</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>');
  }
  async function accionMejoras(el, b) {
    var r;
    if (b.getAttribute('data-mj') === 'enviar') {
      var t = document.getElementById('mj-txt').value.trim(); if (!t) return toast('Escribí el pedido', 'err');
      r = await db().rpc('enviar_solicitud', { txt: t });
      if (r.error) return toast(r.error.message, 'err');
      toast('Pedido enviado', 'ok');
    } else {
      r = await db().from('solicitudes_crm').update({ estado: b.getAttribute('data-e') }).eq('id', b.getAttribute('data-id'));
      if (r.error) return toast(r.error.message, 'err');
    }
    MJ.filas = null; pintarMejoras(el);
  }

  // ── pintar ───────────────────────────────────────────────────
  // Las subpantallas están en el menú lateral (marcarSub lo mantiene al día)
  function pintar(el) {
    if (_montado !== 'config') return;            // se terminó de leer con otro módulo en pantalla
    marcarSub(C.sub);
    if (C.sub === 'mejoras') return pintarMejoras(el);
    var cab = uiHd(SUBS.find(function (s) { return s[0] === C.sub; })[1], {
      listas: 'Las opciones de cada lista desplegable.',
      estados: 'Los estados de proyectos y desarrollos y lo que permite cada uno.',
      gastos: 'Lo que GIWA contrata y sus tarifas: las usan el Cotizador y el Simulador Costos Meta.',
      usu: 'Quién entra al CRM y con qué permisos.',
      telegram: 'Telegram para los avisos y Gemini para leer facturas.',
      diag: 'Revisión de datos y procesos automáticos.',
      web: 'El portal de demos y el cotizador de giwa-ia.com.'
    }[C.sub]);
    el.innerHTML = cab + ({ listas: htmlListas, estados: htmlEstados, gastos: htmlGastos, usu: htmlUsu, telegram: htmlTelegram, diag: htmlDiag, web: htmlWeb }[C.sub])();
    if (C.sub === 'telegram') { tgPintar(); gmPintar(); }
    if (C.sub === 'diag') { diagPintar(); recCargar(); }
    if (C.sub === 'estados') estPintar();
    if (C.sub === 'listas') LISTAS.forEach(function (li) { renderTags(C.clave[li[0]]); });
  }

  VISTAS.config = async function (el, op) {
    var refrescar = async function () { await cargar(); pintar(el); };
    var s = subPedida(); if (SUBS.some(function (x) { return x[0] === s; })) C.sub = s;
    if (op && op.forzar) MJ.filas = null;
    await abrirModulo(el, { id: 'config', texto: 'Cargando Configuración…', forzar: op && op.forzar, cargar: cargar,
      cargado: function () { return !!C.vh; }, firma: function () { return JSON.stringify([C.cfg, C.vh, C.cont, C.usu]); }, pintar: function () { pintar(el); } });
    var guardar = async function (fn, args, msg) {
      var r = await db().rpc(fn, args);
      if (r.error) { toast(r.error.message, 'err'); return null; }
      toast(msg || (r.data && r.data.msg) || 'Guardado', 'ok'); await refrescar(); return r.data;
    };
    el.oninput = function (ev) {
      var t = ev.target;
      if (t.id === 'rec-q') { var p0 = t.selectionStart; REC.q = t.value; recPintar(); var nq = document.getElementById('rec-q'); nq.focus(); nq.setSelectionRange(p0, p0); return; }
      if (t.id === 'cf-q') { C.q = t.value; var pos = t.selectionStart; pintar(el); var q = document.getElementById('cf-q'); q.focus(); q.setSelectionRange(pos, pos); }
    };
    el.onchange = function (ev) {
      if (ev.target.hasAttribute && ev.target.hasAttribute('data-est')) return estCambio(ev.target);
      if (ev.target.id === 'rec-cerr') { REC.cerr = ev.target.checked; return recPintar(); }
      if (ev.target.id === 'rec-all') { document.querySelectorAll('[data-recsel]').forEach(function (x) { REC.sel[x.getAttribute('data-recsel')] = ev.target.checked; }); return recPintar(); }
      if (ev.target.hasAttribute && ev.target.hasAttribute('data-recsel')) { REC.sel[ev.target.getAttribute('data-recsel')] = ev.target.checked; return recPintar(); }
    };
    el.onkeydown = function (ev) {
      if (ev.key !== 'Enter') return;
      var t = ev.target, i = t.getAttribute && t.getAttribute('data-cfgadd');
      if (i !== null && i !== undefined) { ev.preventDefault(); agregar(Number(i)); }
    };
    el.onclick = async function (ev) {
      var mj = ev.target.closest('[data-mj]'); if (mj) return accionMejoras(el, mj);
      var b = ev.target.closest('[data-cfg]'); if (!b) return;
      var a = b.getAttribute('data-cfg'), id = b.getAttribute('data-id'), t = b.getAttribute('data-t');
      if (a === 'add') return agregar(Number(b.getAttribute('data-i')));
      if (a === 'tab') { C.tab = t; return pintar(el); }
      if (a === 'listas') {
        var cambios = {};
        // sólo lo que cambió: no crear en CotConfig claves vacías que no existían
        LISTAS.forEach(function (li) { var k = C.clave[li[0]], v = (_cfgLists[k] || []).join(','); if (v !== String(C.cfg[k] || '')) cambios[k] = v; });
        if (!Object.keys(cambios).length) return toast('No hay cambios para guardar', 'inf');
        return guardar('guardar_config', { cambios: cambios }, 'Configuración guardada');
      }
      if (a === 'web') {
        var cw = {};
        WEB.forEach(function (w) { var v = document.getElementById('cw-' + w[0]).value.trim(); if (v !== String(C.cfg[w[0]] || '')) cw[w[0]] = v; });
        if ('Web_MailAviso' in cw && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(cw.Web_MailAviso)) return toast('Revisá el mail de aviso', 'err');
        if (!Object.keys(cw).length) return toast('No hay cambios para guardar', 'inf');
        return guardar('guardar_config', { cambios: cw }, 'Configuración guardada');
      }
      if (a === 'est-guardar') return estGuardar();
      if (a === 'tg-ref') return tgPintar();
      if (a === 'tg-token') {
        var tk = document.getElementById('tg-tk').value.trim(); if (!tk) return toast('Pegá el token del bot', 'err');
        var rt = await db().rpc('guardar_token_telegram', { token: tk });
        if (rt.error) return toast(rt.error.message, 'err');
        toast(rt.data.msg, 'ok'); document.getElementById('tg-tk').value = '';
        return setTimeout(tgPintar, 3000);       // getMe va por pg_net: la respuesta tarda un momento
      }
      if (a === 'gm-clave') {
        var gk = document.getElementById('gm-k').value.trim(); if (!gk) return toast('Pegá la clave de Gemini', 'err');
        var rg = await db().rpc('guardar_clave_gemini', { clave: gk });
        if (rg.error) return toast(rg.error.message, 'err');
        toast('Clave guardada', 'ok'); return gmPintar();
      }
      if (a === 'tg-probar') {
        var rp = await db().rpc('probar_telegram');
        if (rp.error) return toast(rp.error.message, 'err');
        toast(rp.data.msg, 'ok'); return setTimeout(tgPintar, 4000);
      }
      if (a === 'tg-resumen') {
        var rr = await db().rpc('telegram_resumen_mio');
        if (rr.error) return toast(rr.error.message, 'err');
        return toast(rr.data.msg, rr.data.ok ? 'ok' : 'err');
      }
      if (a === 'usu') return abrirUsu(id, refrescar);
      if (a === 'dg-ref') { recCargar(); return diagPintar(); }
      if (a === 'rec-ord') { var kk = b.getAttribute('data-k'); REC.asc = REC.ord === kk ? !REC.asc : true; REC.ord = kk; return recPintar(); }
      if (a === 'rec-sim') return recCerrar();
      if (a === 'rec-tg') return recTelegram();
      if (a === 'dg-ver') return verTarea(id, { onSave: diagPintar });
      if (a === 'dg-sinc') {
        // crear sólo desde «Crear recordatorios» (no duplica: la base no deja dos abiertas); después cerrar lo que sobra
        if (!(await ask('Se crean los recordatorios que faltan en todos los desarrollos y se cierran las alertas de facturación que ya no corresponden.', 'Sincronizar alertas', { ok: 'Sincronizar' }))) return;
        var rc = await db().rpc('crear_recordatorios', { ventanas: {}, solo_item: null });
        if (rc.error) return toast(rc.error.message, 'err');
        var rs = await db().rpc('sincronizar_alertas_facturacion');
        if (rs.error) return toast(rs.error.message, 'err');
        toast('Listo: ' + rc.data.creadas + ' creada(s), ' + rs.data.cerradas + ' cerrada(s)', 'ok'); return diagPintar();
      }
      if (a === 'cont') return abrirCont(id, refrescar);
      if (a === 'cont-del') {
        if (!(await ask('¿Eliminar esta contratación?', '¿Borro la contratación?', { peligro: true }))) return;
        return guardar('borrar_contratacion', { cid: id }, 'Eliminado');
      }
    };
  };
  // Del menú lateral: otra subpantalla, sin releer
  VISTAS.config.irA = function (s) {
    if (!SUBS.some(function (x) { return x[0] === s; })) return;
    C.sub = s; pintar(document.getElementById('vista')); window.scrollTo(0, 0);
  };
  VISTAS.config.precargar = cargar;
})();
