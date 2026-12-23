/* ══════════════════════════════════════════════════════════════════════
   vistas/cot.js · Cotizador · Nuevo proyecto y Borradores (03/11/2026)
   ──────────────────────────────────────────────────────────────────────
   Migra _CotNuevo.html del Apps Script con la pantalla aprobada «Carga
   modular». Las cuentas son de la base: estimar_desarrollo (horas, Tier,
   precio, dificultad, costo) y las cot_* (guardar, crear, borrar, leer).
   Acá sólo se arma la cotización y se muestra lo que devuelve el motor.
     · Borrador: proyecto + desarrollos + minuta; no escribe horas ni costos.
     · Crear: pasa a Prospecto y escribe horas, costos y la tarea de integración.
     · Aprobar, enviar y no aceptar se hacen en Proyectos (un solo flujo).
   Por desarrollo: Incluye (Mantenimiento propio o compartido, Costos que paga
   GIWA), Funcionalidades (cuestionario en tres zonas: por contestar · incluye y
   por definir · Lo que suma) y Lo que suma con el análisis del abono (12/11/2026).
   En la reunión: minuta o README, tildar desde el texto (Gemini desde la base: cot_interpretar_pedir).
   Reutilizar: un proyecto anterior para otra empresa, en un solo modal.
   El alta se guarda sola en este navegador hasta que se graba.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var C = { ini: null, tipos: [], cx: {}, cat: {}, sub: 'lista', ver: null };   // ini = cot_inicio · cat = catálogo por tipo
  var CN = null, _t = {}, POP = '';
  var LS = 'cot-alta-v2';
  var ETAPAS = ['Diseño', 'Configuración', 'Pruebas', 'Producción'];
  var MIN = [['problema', 'Problema'], ['situacion', 'Situación actual'], ['objetivo', 'Objetivo'], ['acuerdos', 'Acuerdos'],
             ['pendientes', 'Pendientes'], ['proximos', 'Próximos pasos'], ['decision', 'Fecha de decisión']];
  // Costos que paga GIWA (12/11/2026): infraestructura, consumo de IA y, si se ofrece, Meta (la absorbe GIWA: es costo, 19/11/2026)
  var TER_CAT = ['Canales', 'Consumo (IA)', 'Infraestructura'];

  // ── datos ────────────────────────────────────────────────────
  async function rpc(fn, args) { var r = await db().rpc(fn, args || {}); if (r.error) throw new Error(r.error.message); return r.data; }
  async function cargar() {
    var r = await Promise.all([rpc('cot_inicio'), db().from('tipos_desarrollo').select('id,nombre').order('orden'), db().from('contactos').select('id,puesto,area_trabajo,email')]);
    C.ini = r[0]; C.tipos = (r[1].data || []).filter(function (t) { return !/mantenimiento/i.test(t.nombre || ''); });   // todos: los que no tienen cuestionario van con precio a mano
    C.cx = {}; (r[2].data || []).forEach(function (c) { C.cx[c.id] = c; });
  }
  async function catalogo(tipo) {
    if (!tipo || C.cat[tipo]) return;
    var r = await db().from('catalogo_modulos').select('id,padre,bloque_comercial,pregunta,nombre,horas_base,factor,es_por_instancia,es_replicable,efecto,nivel,sugerido,etapa,orden')
      .eq('tipo_desarrollo_id', tipo).eq('activo', true).order('orden');
    if (r.error) throw new Error(r.error.message);
    C.cat[tipo] = r.data.map(function (m) { return { id: m.id, padre: m.padre || '', bloque: m.bloque_comercial || 'Otros', pregunta: m.pregunta || '', nombre: m.nombre || '',
      horas: Number(m.horas_base) || 0, factor: 1, instancia: !!m.es_por_instancia, replicable: !!m.es_replicable, efecto: m.efecto || '', nivel: m.nivel || '',
      sugerido: !!m.sugerido, etapa: m.etapa || '' }; });
  }

  // Tipo de agente IA (11/11/2026): la base sale de cot_config (completo 32 h, sencillo y evolución configurables)
  var ESCALA = { completo: 'Completo', sencillo: 'Sencillo', evolucion: 'Evolución de uno existente' };
  // ── la cotización en memoria (mismos campos que el Apps Script) ──
  function vacio() { return { id: '', tipo: '', titulo: '', objetivo: '', mejora: false, escala: '', r: {}, cant: {}, etapa: {}, hs: {}, reu: {}, notas: {}, ext: {}, base: {}, na: {}, otros: [], precio: 0,
    moneda: 'ARS', forma_pago: '', cuotas: 1, ipc: true, usd: 0, mant: { on: false, id: '', meses: 12, hs: 6, exc: 0, ipc: true, abono: 0, manual: false, comparte: null }, est: null, ref: null }; }
  function nuevo() { C.plegado = false; return { pid: '', estado: 'Borrador', empresa: '', nombre: '', probabilidad: 50, sponsors: [], contactos: [], owners: [String((CRM_USUARIO && CRM_USUARIO.mail) || '').toLowerCase()].filter(Boolean), minuta: {}, devs: [], i: 0, borrados: [] }; }
  function dev() { return CN.devs[CN.i]; }
  function mods(v) { return (v && C.cat[v.tipo]) || []; }
  function mod(v, id) { return mods(v).filter(function (m) { return m.id === id; })[0] || null; }
  function hijas(v, id) { return mods(v).filter(function (m) { return m.padre === id; }); }
  function raices(v) { var ids = {}; mods(v).forEach(function (m) { ids[m.id] = 1; }); return mods(v).filter(function (m) { return !(m.padre && ids[m.padre]); }); }
  function esBase(m) { return m.nivel === 'base'; }
  function si(v, id) { return v.r[id] === 'Sí'; }
  function est(v, id) { var r = v.r[id]; if (r === 'Sí') return v.etapa[id] === 'futura' ? 'Futura' : 'Sí'; return r || ''; }
  function nom(m) { return (m.nombre || '').split('·').pop().trim() || m.pregunta || ''; }
  function sel(v) { var s = {}; Object.keys(v.r).forEach(function (id) { if (v.r[id] === 'Sí' && v.etapa[id] !== 'futura') s[id] = true; }); return s; }
  // Una opción sólo cuenta si su madre está en Sí: lo que llega sin madres (README, Reutilizar, alta) se completa acá
  function conMadres(v) { Object.keys(v.r).forEach(function (id) { if (v.r[id] !== 'Sí') return; var m = mod(v, id);
    while (m && m.padre) { var q = mod(v, m.padre); if (!q) break; if (!v.r[q.id]) v.r[q.id] = 'Sí'; m = q; } }); }
  function vh(v) { return (v && v.est && v.est.valor_hora) || ((C.ini || {}).valores || {}).giwa || 0; }
  function sugerido(v) { return v && v.est ? (v.est.sugerido_ars != null ? Number(v.est.sugerido_ars) : Math.round(v.est.horas * vh(v))) : 0; }
  function referencia(v) { return v && v.est ? (v.est.referencia_ars != null ? Number(v.est.referencia_ars) : Math.round(v.est.horas * vh(v))) : 0; }
  // Estado de cada funcionalidad tildada (Política de precios, 30/11/2026). «No se incluye» es contestar No.
  var ESTADOS = [['', 'Suma'], ['simple', 'Se simplifica'], ['bonif', 'Se bonifica'], ['reuso', 'Se reutiliza'], ['futura', 'Fase 2']];
  function total(v) { return v.precio > 0 ? v.precio : sugerido(v); }
  function propio(v) { return v.mant.on && (v.mant.comparte == null || v.mant.comparte === ''); }
  function tc() { return (C.ini && C.ini.valores.tc) || 0; }
  function soporte() { return (C.ini && C.ini.valores.soporte) || 0; }
  function usd(n) { return tc() && n ? '<span class="ui-num ui-p-usd">' + fmt(n / tc(), 'USD') + '</span>' : ''; }
  // Abono por tareas (Política de precios, 01/12/2026): horas tildadas × valor hora, con tope. Horas en Política económica.
  // La auditoría de conversaciones va dentro de «Análisis».
  var TAREAS = [['monitoreo', 'Monitoreo', 'abono_h_monitoreo', 1], ['reunion', 'Reunión mensual', 'abono_h_reunion', 1],
                ['analisis', 'Análisis', 'abono_h_analisis', 1], ['ajustes', 'Ajustes', 'abono_h_ajustes', 3]];
  function cfgN(k, d) { var a = (C.ini && C.ini.valores.abono) || {}, n = Number(String(a[k] == null ? '' : a[k]).replace(',', '.')); return n > 0 ? n : d; }
  function tareaH(t) { return cfgN(t[2], t[3]); }
  function topeAbono() { return cfgN('abono_tope_horas', 6); }
  function tareas(v) { var t = v.mant && v.mant.tareas; if (t && typeof t === 'object') return t;
    var o = {}; TAREAS.forEach(function (x) { o[x[0]] = tareaH(x); }); return o; }
  function mantHs(v) { var t = tareas(v); return Math.min(topeAbono(), Math.round(TAREAS.reduce(function (s, x) { return s + (Number(t[x[0]]) || 0); }, 0) * 100) / 100); }
  function mantTxt(v) { var t = tareas(v), L = TAREAS.filter(function (x) { return Number(t[x[0]]) > 0; }).map(function (x) { return x[1].toLowerCase(); });
    return L.length ? L.join(', ') : 'sin tareas'; }
  function horaAbono(v) { return vh(v) || 0; }
  function horasDe(v, id) {
    var m = mod(v, id); if (!m || !si(v, id) || v.etapa[id] === 'futura') return 0;
    return hMod(v, m) + hijas(v, id).reduce(function (s, x) { return s + horasDe(v, x.id); }, 0);
  }
  // Pendiente = Por definir, o una madre en Sí con opciones sin contestar
  function pend(v) { return mods(v).filter(function (m) { if (v.r[m.id] === 'Pendiente') return true; var hs = hijas(v, m.id); return si(v, m.id) && hs.length && !hs.some(function (x) { return est(v, x.id); }); }); }
  function items(x) { return !x ? [] : (x.items || (x.cid ? [{ cid: x.cid, cantidad: x.cantidad || 1 }] : [])); }
  function precioC(c) { return c ? (Number(c.ars) || Number(c.usd) * tc()) : 0; }
  // Costos asociados (12/11/2026): cada ítem dice de quién es (GIWA o Cliente); los externos a mano traen nombre y monto
  function contr(cid) { return C.ini.contrataciones.filter(function (k) { return k.id === cid; })[0] || null; }
  function pagaDe(x, y) { return (y.paga || (x && x.paga) || 'Cliente') === 'GIWA' ? 'GIWA' : 'Cliente'; }
  function itemMes(y) { if (!y.cid) return y.rec === 'Único' ? 0 : Number(y.monto) || 0; return precioC(contr(y.cid)) * (y.cantidad || 0); }
  function extTot(x) { return Math.round(items(x).reduce(function (s, y) { return s + itemMes(y); }, 0)); }
  function extMes(v, paga) {
    var t = 0, P = paga === 'GIWA' ? 'GIWA' : 'Cliente';
    Object.keys(v.ext).forEach(function (id) { var x = v.ext[id];
      if (id !== '_terceros' && (!si(v, id) || v.etapa[id] === 'futura')) return;
      items(x).forEach(function (y) { if (pagaDe(x, y) === P) t += itemMes(y); }); });
    return Math.round(t);
  }
  function empresa() { return (C.ini.empresas || []).filter(function (e) { return e.id === CN.empresa; })[0] || null; }
  function tipoNom(id) { var t = (C.ini.tipos || []).concat(C.tipos).filter(function (x) { return x.id === id; })[0]; return t ? t.nombre : id; }

  // El motor (estimar_desarrollo), con un respiro para no llamar en cada tilde
  function estimar(i) {
    clearTimeout(_t[i]);
    _t[i] = setTimeout(async function () {
      var v = CN.devs[i]; if (!v || !v.tipo) return;
      if (esMano(v) || !tieneFun(v)) {   // sin funcionalidades no hay qué estimar: vale el precio a mano
        v.est = v.ref = v.an = v.enl = null; v.err = ''; if (!v.mant.manual) { if (!v.mant.hsm) v.mant.hs = mantHs(v); v.mant.abono = Math.round(v.mant.hs * horaAbono(v)); }
        v.mant.exc = Math.round(horaAbono(v)); repintar(); return auto();
      }
      try {
        v.est = await rpc('estimar_desarrollo', { tipo: v.tipo, empresa_id: CN.empresa || '', opts: { sel: sel(v), cant: v.cant, mejora: !!v.mejora, escala: v.escala || '', estado: v.etapa, hs: v.hs || {}, otros: v.otros || [] } });
        if (!v.est.ok) { v.err = v.est.msg; v.est = null; } else v.err = '';
        if (v.est && !v.mant.manual) { if (!v.mant.hsm) v.mant.hs = mantHs(v); v.mant.abono = Math.round(v.mant.hs * horaAbono(v)); }
        v.mant.exc = Math.round(horaAbono(v));
        var ids = ((v.est && v.est.detalle) || []).map(function (d) { return d.id; });
        v.ref = ids.length ? await rpc('cot_referencia', { tipo: v.tipo, ids: ids, pid: CN.pid || '' }) : null;
        v.an = v.est ? await rpc('cot_analisis', { o: { tipo: v.tipo, horas: v.est.horas, precio: total(v), abono: propio(v) ? v.mant.abono || 0 : 0,
          mant_hs: propio(v) ? v.mant.hs : 0, vh: vh(v), extra_mes: extMes(v, 'GIWA') } }) : null;
        // Enlatados de la actividad del cliente, a 12 meses (01/12/2026)
        var act = (empresa() || {}).actividad || '';
        v.enl = v.est && act ? await rpc('cot_enlatados', { act: act, precio: total(v), abono: propio(v) ? v.mant.abono || 0 : 0 }) : null;
      } catch (e) { v.err = e.message; v.est = null; }
      repintar(); auto();
    }, 300);
  }

  // ── pintar ───────────────────────────────────────────────────
  function pintar(el) {
    if (_montado !== 'cot') return;
    var tabs = uiTabs([['lista', 'Borradores y prospectos', 'data-cot="sub" data-s="lista"'], ['reunion', 'En la reunión', 'data-cot="sub" data-s="reunion"'], ['nuevo', CN && CN.pid ? ['Editar', (empresa() || {}).nombre, CN.nombre].filter(Boolean).join(' · ') : 'Nuevo proyecto', 'data-cot="sub" data-s="nuevo"']],
                      C.sub === 'ver' ? 'lista' : C.sub);
    if (C.sub === 'nuevo') { el.innerHTML = '<div id="cot-c">' + htmlEditor() + '</div>'; if (ED) edEquiv(); return; }   // la pantalla de proyecto ocupa todo
    var cuerpo = C.sub === 'ver' ? htmlVer() : C.sub === 'reunion' ? htmlReunion() : htmlLista();
    el.innerHTML = uiHd('Cotizador', 'Cotizar un proyecto por funcionalidad, guardarlo como borrador y crearlo como prospecto.',
      uiBtn('Reutilizar proyecto', 'repetir', 's', 'data-cot="reutilizar"') + uiBtn('Nuevo proyecto sin cotizar', 'mas', 's', 'data-cot="rapida"')) + tabs + '<div id="cot-c">' + cuerpo + '</div>';
  }
  // Redibuja la edición sin perder nada: si el botón del mouse está apretado espera a que termine el clic (si no, el clic se pierde);
  // si se está escribiendo en la cabecera no la toca; y cada columna queda donde estaba (10/12/2026)
  // Con el formulario del desarrollo abierto, lo escrito se conserva; si se está escribiendo en él, espera a que se deje el campo
  function repintar(ya) {
    var c = document.getElementById('cot-c'); if (!c || C.sub !== 'nuevo' || !c.firstChild) return;
    if (ya) { C.repinta = false; var idf = (document.activeElement || {}).id; edLeer(); c.innerHTML = htmlEditor(); if (ED) edEquiv(); var fo = idf && c.querySelector('#' + CSS.escape(idf)); if (fo) fo.focus({ preventScroll: true }); if (abierto('m-enc')) encPie(); return; }
    if (ED && document.activeElement && document.activeElement.closest('.cot-pg-form') && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { C.espera = true; return; }
    edLeer();
    if (C.apretado) { C.repinta = true; return; }
    var y = Array.prototype.map.call(c.querySelectorAll('.cot-ed-s'), function (x) { return x.scrollTop; }), a = document.activeElement, t = document.createElement('div');
    t.innerHTML = htmlEditor();
    if (a && a.closest('.cot-cab') && /INPUT|TEXTAREA/.test(a.tagName)) ['.cot-ed-hd', '.cot-ed'].forEach(function (q) { c.querySelector(q).replaceWith(t.querySelector(q)); });
    else c.innerHTML = t.innerHTML;
    c.querySelectorAll('.cot-ed-s').forEach(function (x, i) { x.scrollTop = y[i] || 0; });
    if (ED) edEquiv();
    if (abierto('m-enc')) encPie();
  }
  document.addEventListener('pointerdown', function () { C.apretado = true; }, true);
  ['pointerup', 'pointercancel'].forEach(function (k) { document.addEventListener(k, function () { setTimeout(function () { C.apretado = false; if (C.repinta) { C.repinta = false; repintar(); } }, 0); }, true); });
  document.addEventListener('focusout', function () { if (C.espera) setTimeout(function () { C.espera = false; repintar(); }, 0); });
  C.plegado = false;   // el desarrollo elegido está cerrado (otro clic lo cierra); sigue siendo el de Lo que suma y Análisis
  function abierto(id) { var m = document.getElementById(id); return !!(m && m.classList.contains('open')); }

  // Borradores y Prospectos (los que todavía se editan acá)
  function htmlLista() {
    var L = C.ini.lista || [];
    var tabla = function (arr, vacioTxt) {
      if (!arr.length) return '<div class="ui-nota-t">' + vacioTxt + '</div>';
      return '<table class="ui-tbl"><thead><tr><th>Proyecto</th><th>Empresa</th><th>Estado</th><th class="ui-r">Creado</th><th class="ui-r">Implementación</th><th></th></tr></thead><tbody>' +
        arr.map(function (p) { var id = esc(p.id);
          return '<tr><td>' + esc(p.nombre) + ' <span class="ui-nota-t ui-num">' + id + '</span></td><td>' + esc(p.empresa || '') + '</td><td>' + uiEstado(p.estado, { detenido: p.detenido }) + '</td>' +
            '<td class="ui-num ui-r">' + (ff(p.fecha) || '') + '</td><td class="ui-r">' + fmt(p.total) + '</td>' +
            '<td><span class="ui-fila-ic">' + uiIb('ficha', 'Ver', '', 'data-cot="ver" data-id="' + id + '"') + uiAcc('editar', 'data-cot="editar" data-id="' + id + '"') +
              uiIb('borrar', p.borrador ? 'Descartar el borrador' : 'Borrar', 'bor', 'data-cot="borrar" data-id="' + id + '"') + '</span></td></tr>'; }).join('') + '</tbody></table>';
    };
    return uiDesp({ t: 'Borradores', n: L.filter(function (p) { return p.borrador; }).length, open: true }, tabla(L.filter(function (p) { return p.borrador; }), 'No hay borradores.')) +
      uiDesp({ t: 'Prospectos y en negociación', n: L.filter(function (p) { return !p.borrador; }).length, open: true },
        tabla(L.filter(function (p) { return !p.borrador; }), 'No hay prospectos sin aprobar.') +
        '<div class="ui-nota-t ui-rapido">Aprobar, enviar la propuesta o no aceptar se hacen desde Proyectos.</div>');
  }

  // ── La pantalla de proyecto (18/12/2026): nuevo y edición en una sola pantalla, sin ventanas para el desarrollo ni el MMR ──
  // Arriba, lo del proyecto; abajo, tres columnas: Desarrollos · Lo que suma · Análisis económico. Al cargar o editar un
  // desarrollo, su formulario ocupa las dos columnas de la derecha. Sólo borrador, prospecto y negociación: lo aprobado no se edita.
  function vivo(d) { return _canonSol(d.estado || '') !== 'rechazada'; }
  function fijo(d) { return !!d.estado && _canonSol(d.estado) !== 'nueva'; }
  function persona(id) { var c = (C.ini.contactos || []).filter(function (x) { return x.id === id; })[0] || { nombre: id }, x = C.cx[id] || {}; return { n: c.nombre, tel: telWa(c.tel), sub: x.puesto || x.area_trabajo || '', mail: x.email || '' }; }
  function gente(t, k, btn) {
    var fila = function (id, i) {
      var p = k === 'owners' ? { n: ((C.ini.usuarios || []).filter(function (u) { return u.mail === id; })[0] || { nombre: id }).nombre } : persona(id);
      return '<div class="ui-li"><span class="ui-f1">' + esc(p.n) + (p.sub ? '<div class="ui-li-sub">' + esc(p.sub) + '</div>' : '') + '</span>' +
        (p.tel ? '<a class="ui-ib ui-wa" href="https://wa.me/' + p.tel + '" target="_blank" rel="noopener" data-tip="WhatsApp" aria-label="WhatsApp">' + uiIco('whatsapp') + '</a>' : '') +
        (p.mail ? '<a class="ui-ib" href="mailto:' + esc(p.mail) + '" data-tip="Correo" aria-label="Correo">' + uiIco('mail') + '</a>' : '') +
        uiIb('cerrar', 'Quitar', '', 'data-cot="per-quitar" data-k="' + k + '" data-i="' + i + '"') + '</div>'; };
    return '<div><div class="cot-pg-l"><span class="fl">' + t + '</span><button type="button" class="ui-lnk ui-azul" data-cot="per-mas" data-k="' + k + '" aria-label="' + btn + '">+ Agregar</button></div>' +
      (CN[k].map(fila).join('') || '<div class="ui-nota-t">Sin cargar.</div>') + '</div>';
  }
  // Archivos ya guardados y los que se suben al guardar (minuta o propuesta del proyecto; mockup o propuesta de cada desarrollo)
  function archivos(ya, pend, k) {
    return ya.map(function (x) { var u = ((x.accesos || [])[0] || {}).url;
        return '<div class="ui-li-sub u-row6">' + uiIco('documento') + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(x.titulo) + '</a>' : esc(x.titulo)) + '</div>'; }).join('') +
      (pend || []).map(function (x, i) { return '<div class="ui-li-sub u-row6">' + uiIco('documento') + esc(x.titulo || x.name) + ' · se guarda con el proyecto' + uiIb('cerrar', 'Quitar', '', 'data-cot="arch-quitar" data-k="' + k + '" data-i="' + i + '"') + '</div>'; }).join('');
  }
  function htmlEditor() {
    if (!CN) CN = recuperar() || nuevo();
    var e = empresa(), alta = !CN.pid, borr = alta || CN.estado === 'Borrador', enAlta = ED && ED.nuevo ? dev() : null;
    var ds = CN.devs.filter(function (d) { return d.tipo && d !== enAlta; }), dv = ds.filter(vivo);
    var tot = dv.reduce(function (s, d) { return s + total(d); }, 0), ab = dv.reduce(function (s, d) { return s + (propio(d) ? d.mant.abono || 0 : 0); }, 0);
    var npend = dv.reduce(function (s, d) { return s + pendTot(d); }, 0);
    var acc = uiBtn('Cancelar', 'cerrar', '', 'data-cot="salir"') + (alta ? uiBtn('Guardar borrador', 'guardar', '', 'data-cot="guardar"') : uiBtn('Guardar cambios', 'guardar', borr ? '' : 'p', 'data-cot="guardar"')) +
      (borr ? uiBtn('Crear proyecto', 'check', 'p', 'data-cot="crear"') : '');
    var hd = uiHd(alta ? 'Nuevo proyecto' : 'Editar proyecto', alta ? 'Cotizador › Nuevo proyecto' : ['Cotizador › Borradores y prospectos', (e || {}).nombre, CN.nombre, CN.estado].filter(Boolean).join(' · '), acc) +
      (npend ? '<span class="ui-st ui-p-pendiente" data-tip="Preguntas por definir u opciones sin contestar">' + uiIco('arena') + '<span class="ui-num">' + npend + '</span> pendiente' + (npend === 1 ? '' : 's') + ' de definir</span>' : '');
    var fg = function (l, id, ctl, req) { return '<div class="fg"><label class="fl" for="' + id + '">' + l + (req ? ' <span class="req">*</span>' : '') + '</label>' + ctl + '</div>'; };
    var cab = '<div class="cot-cab"><div class="cot-col-h"><span class="ui-lat-h">Información del proyecto</span>' +
        (alta ? '<button type="button" class="ui-lnk ui-gris" data-cot="descartar">Vaciar la pantalla</button>' : '') + '</div><div class="cot-cab-g">' +
      fg('Empresa', 'cot-emp', (borr ? '<select class="fc" id="cot-emp"><option value="">Elegí la empresa</option>' +
          C.ini.empresas.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === CN.empresa ? ' selected' : '') + '>' + esc(x.nombre) + '</option>'; }).join('') + '</select>'
          : '<input class="fc" id="cot-emp" value="' + esc((e || {}).nombre || '') + '" disabled>') +
        '<div class="u-row8 u-mt4">' + (e ? uiTier(e.tier) : '') + (borr ? '<button type="button" class="ui-lnk ui-azul" data-cot="emp-nueva">+ Empresa</button>' : '') + '</div>', borr) +
      fg('Título del proyecto', 'cot-nom', '<input class="fc" id="cot-nom" value="' + esc(CN.nombre) + '"' + (borr ? '' : ' disabled') + '>', borr) +
      fg('Cierre probable', 'cot-cierre', '<input class="fc" type="date" id="cot-cierre" value="' + esc(CN.fecha_cierre || '') + '">', true) +
      fg('Probabilidad (%)', 'cot-prob', '<input class="fc ui-num u-tr" type="number" min="1" max="100" id="cot-prob" value="' + esc(CN.probabilidad) + '">') + '</div>' +
      '<div class="cot-pg-per">' + gente('Sponsors', 'sponsors', 'Agregar sponsor') + gente('Contactos del cliente', 'contactos', 'Agregar contacto del cliente') + gente('Responsables', 'owners', 'Agregar responsable') +
        '<div class="fg"><div class="cot-pg-l"><label class="fl" for="cot-min">Resumen ejecutivo</label><span class="u-row6">' + uiIb('buscar', 'Buscar una minuta guardada', '', 'data-cot="min-buscar"') +
          '<label class="ui-ib" data-tip="Adjuntar minuta o propuesta" aria-label="Adjuntar minuta o propuesta">' + uiIco('clip') + '<input type="file" class="ui-arch-inp" id="cot-doc" accept=".md,.txt,.pdf,.doc,.docx,.ppt,.pptx" hidden></label></span></div>' +
          '<textarea class="fc" id="cot-min" rows="4">' + esc(CN.minuta.texto || '') + '</textarea>' + archivos((CN.ents || []).filter(function (x) { return !x.desarrollo_id; }), CN._docs, 'doc') + '</div></div></div>';
    var lista = CN.devs.map(function (d, i) { return d.tipo && d !== enAlta ? tarjetaDev(d, i, ds.length) : ''; }).join('') || '<div class="ui-nota-t">' + (ED ? 'Al tocar Agregar aparece acá.' : 'Todavía no hay desarrollos. Tocá «Desarrollo» para cargar el primero.') + '</div>';
    var kv = function (l, n, c) { return '<div class="ui-kv"><span>' + l + '</span><span class="ui-num' + (c ? ' ' + c : '') + '">' + fmt(n) + (tc() ? '<span class="ui-usd">' + fmt(n / tc(), 'USD') + '</span>' : '') + '</span></div>'; };
    if (ds.length) lista += '<div class="u-mt10">' + kv('Total de los desarrollos', tot) + (ab ? kv('MMR por mes', ab, 'ui-p-abono') + kv('Total a <span class="cot-n">12</span> meses', tot + 12 * ab) : '') + '</div>';
    var der = ED ? formDev(dev()) : '<div class="cot-c3 cot-lat">' + lateral(dev()) + '</div><div class="cot-c1 cot-lat">' + analisisHtml(dev()) + '</div>';
    return '<div class="cot-pg"><div class="cot-ed-hd">' + hd + '</div>' + cab + '<div class="cot-ed"><div class="cot-ed-c"><div class="cot-col-h"><span class="ui-lat-h">Desarrollos y MMR</span>' +
      (ED ? '' : uiBtn('Desarrollo', 'mas', 's', 'data-cot="dev-nuevo"')) + '</div>' + lista + '</div>' + der + '</div></div>';
  }
  // Un desarrollo: tipo y título, precio, lápiz y quitar; abierto, lo que incluye: MMR, Costos y Stack
  function tarjetaDev(d, i, de) {
    var on = i === CN.i && !C.plegado && !ED, f = fijo(d), p = total(d);
    return '<div class="cot-d' + (i === CN.i && (de > 1 || ED) ? ' sel' : '') + (on ? ' open' : '') + '"><div class="cot-d-h" data-cot="dev-ir" data-i="' + i + '"><span class="ui-ch">' + uiIco('derecha') + '</span>' +
      '<div class="ui-f1"><div class="cot-d-t">' + esc(d.titulo || 'Sin título') + '</div>' +
        '<div class="ui-nota-t">' + esc(tipoNom(d.tipo)) + (f ? ' · ' + esc(uiNombreEst(d.estado)) : '') + (ESCALA[d.escala] && d.escala !== 'completo' ? ' · ' + ESCALA[d.escala].toLowerCase() : d.mejora ? ' · mejora' : '') + '</div></div>' +
      '<div class="cot-d-p"><span class="ui-num">' + (esMano(d) && d.moneda === 'USD' && d.usd ? fmt(d.usd, 'USD') : d.est || p ? fmt(p) : tieneFun(d) ? '…' : 'Sin precio') + '</span>' + (propio(d) ? '<span class="ui-num ui-p-abono">' + fmt(d.mant.abono || 0) + '/mes</span>' : '') + '</div>' +
      (f ? '' : uiIb('editar', 'Editar el desarrollo', 'edi', 'data-cot="dev-editar" data-i="' + i + '"') + uiIb('borrar', 'Quitar el desarrollo', 'bor', 'data-cot="dev-quitar" data-i="' + i + '"')) +
      '</div>' + (on ? '<div class="cot-d-b">' + incluye(d, i) + '</div>' : '') + '</div>';
  }

  // ── El formulario del desarrollo, en la misma pantalla ──
  // Trabaja sobre el desarrollo elegido (dev()): así el cuestionario y Costos son los de siempre. Cancelar vuelve a como estaba todo.
  var ED = null;
  function tieneFun(v) { return Object.keys(v.r || {}).some(function (id) { return v.r[id] === 'Sí'; }) || (v.otros || []).length > 0; }
  function esMano(v) { return v.mano != null ? v.mano : v.precio > 0 && !tieneFun(v); }
  function edAbrir(i, de) {
    var ents = CN.devs.map(function (d) { return (d._ent || []).slice(); });
    ED = { nuevo: i < 0, i: CN.i, devs: JSON.stringify(CN.devs, function (k, x) { return k === '_ent' ? undefined : x; }), ents: ents, err: '' };
    C.plegado = false;
    if (i < 0) { var nv = Object.assign(vacio(), { mano: false });
      if (de >= 0) {   // «Crear desarrollo con estas mejoras»: la Fase 2 de otro desarrollo pasa a éste
        var src = CN.devs[de], fut = Object.keys(src.r).filter(function (id) { return si(src, id) && (src.etapa[id] === 'futura' || madreFut(src, id)); }), oF = otrosDe(src).filter(function (o) { return o.f2; });
        nv.tipo = src.tipo; nv.titulo = 'Mejoras de ' + (src.titulo || tipoNom(src.tipo));
        nv.objetivo = 'Incluye: ' + mods(src).filter(function (m) { return si(src, m.id) && src.etapa[m.id] === 'futura' && !madreFut(src, m.id); }).map(nom).concat(oF.map(function (o) { return o.t; })).join(', ') + '.';
        fut.forEach(function (id) { nv.r[id] = 'Sí'; if (src.cant[id] != null) nv.cant[id] = src.cant[id]; delete src.r[id]; delete src.etapa[id]; });
        oF.forEach(function (o) { nv.otros.push(Object.assign({}, o, { f2: false })); if (src.notas[o.id]) { nv.notas[o.id] = src.notas[o.id]; delete src.notas[o.id]; } });
        src.otros = otrosDe(src).filter(function (o) { return !o.f2; }); conMadres(nv);
      }
      CN.devs.push(nv); CN.i = CN.devs.length - 1;
      if (de >= 0) { estimar(CN.i); estimar(de); }
    } else { CN.i = i; var v = CN.devs[i]; v.mano = esMano(v); if (!v.est) estimar(i); }
    repintar(true); var t = document.getElementById('cotd-tipo'); if (t) (t.disabled ? document.getElementById('cotd-tit') : t).focus({ preventScroll: innerWidth > 1139 });
  }
  function edCancelar() {
    if (!ED) return; CN.devs = JSON.parse(ED.devs); CN.devs.forEach(function (d, i) { if (ED.ents[i].length) d._ent = ED.ents[i]; });
    CN.i = ED.i; ED = null; CN.devs.forEach(function (d, i) { clearTimeout(_t[i]); if (d.tipo && !d.est) estimar(i); });
  }
  async function edListo() {
    edLeer(); var v = dev(), mano = esMano(v);
    var f = [!v.tipo && 'el tipo', !v.titulo && 'el título', mano && !(v.precio > 0) && 'el monto', !mano && !tieneFun(v) && 'cargar las funcionalidades', !v.forma_pago && 'la forma de pago', !(Number(v.semanas) > 0) && 'las semanas',
      propio(v) && !(v.mant.abono > 0) && 'la cuota del MMR', propio(v) && !(v.mant.meses > 0) && 'la duración del MMR'].filter(Boolean);
    if (f.length) { ED.err = 'Falta completar: ' + f.join(', ').replace(/(^|, )(el|la|las) /g, '$1').replace('cargar las ', '') + '.'; return set('cotd-err', esc(ED.err)); }
    if (mano && tieneFun(v)) {
      if (!(await ask('Con el precio a mano se quitan las funcionalidades cargadas en este desarrollo.', 'Precio a mano', { ok: 'Seguir' }))) return;
      v.r = {}; v.cant = {}; v.etapa = {}; v.hs = {}; v.reu = {}; v.na = {}; v.notas = {}; v.otros = [];
    }
    ED = null; repintar(true); estimar(CN.i); auto();
  }
  // Lo escrito pasa al desarrollo. Sólo se escribe lo que cambió: abrir y tocar Guardar no modifica nada
  function edLeer() {
    var v = ED && dev(), $f = function (id) { return document.getElementById('cotd-' + id); }; if (!v || !$f('tit')) return;
    var pon = function (o, k, id) { var c = $f(id); if (!c) return; var x = c.value.trim(); if (String(o[k] == null ? '' : o[k]).trim() !== x) o[k] = x; };
    pon(v, 'titulo', 'tit'); pon(v, 'objetivo', 'alc'); pon(v, 'forma_pago', 'fp'); pon(v, 'semanas', 'sem'); pon(v, 'garantia', 'gar'); pon(v, 'inicio', 'ini');
    var c = $f('cuo'); if (c) v.cuotas = Number(c.value) || 1;
    if ($f('ipc')) v.ipc = $f('ipc').checked;
    var m = $f('monto'); if (m) { var n = Number(m.value) || 0;
      if (v.moneda !== 'USD') v.precio = n; else if (n !== v.usd) { v.usd = n; v.precio = Math.round(n * tc()); } }
    var M = v.mant; if (!$f('mcuo')) return;
    M.meses = Number($f('mmes').value) || 0; M.ipc = $f('mipc').checked;
    var h = Number($f('mhs').value) || 0; if (h !== Number(M.hs)) { M.hs = h; M.hsm = true; }
    var q = Number($f('mcuo').value) || 0;
    if (!q) { M.manual = false; M.usd = null; M.abono = Math.round(M.hs * horaAbono(v)); }
    else if (M.mon === 'USD') { if (q !== M.usd) { M.usd = q; M.abono = Math.round(q * tc()); } M.manual = true; }
    else { M.abono = q; M.manual = true; M.usd = null; }
  }
  function edEquiv() {   // el equivalente en la otra moneda, mientras se escribe
    var v = dev(), eq = function (n, usd) { return n && tc() ? '= <span class="ui-num">' + (usd ? fmt(n * tc()) : fmt(n / tc(), 'USD')) + '</span>' : ''; };
    set('cotd-eq', eq(v.moneda === 'USD' ? v.usd : v.precio, v.moneda === 'USD'));
    if (document.getElementById('cotd-meq')) set('cotd-meq', v.mant.manual ? eq(v.mant.mon === 'USD' ? v.mant.usd : v.mant.abono, v.mant.mon === 'USD') : 'Sugerida: <span class="ui-num">' + fmt(Math.round(v.mant.hs * horaAbono(v))) + '</span>');
  }
  function formDev(v) {
    var M = v.mant, mano = esMano(v), con = tieneFun(v), num = function (x) { return '<span class="ui-num">' + x + '</span>'; };
    var fg = function (l, id, ctl, req) { return '<div class="fg"><label class="fl" for="cotd-' + id + '">' + l + (req ? ' <span class="req">*</span>' : '') + '</label>' + ctl + '</div>'; };
    var n = function (id, x, at) { return '<input class="fc ui-num u-tr" type="number" min="0" id="cotd-' + id + '" value="' + (x || '') + '"' + (at || '') + '>'; };
    var mon = function (k, x) { return '<div class="fg"><span class="fl">Moneda</span><span class="ui-mon" role="group" aria-label="Moneda">' + ['ARS', 'USD'].map(function (y) {
      return '<button type="button" class="ui-mon-b ui-mon-' + y.toLowerCase() + (x === y ? ' on' : '') + '" data-cot="cotd-mon" data-k="' + k + '" data-x="' + y + '">' + y + '</button>'; }).join('') + '</span></div>'; };
    var ipc = function (id, on) { return '<div class="fg"><span class="fl">Ajuste por IPC</span><label class="u-row6 ui-vio"><input type="checkbox" id="cotd-' + id + '"' + (on ? ' checked' : '') + '> Ajusta</label></div>'; };
    var op = function (k, ic, t, s) { return '<button type="button" class="cot-pg-op" data-cot="cotd-cargar" data-k="' + k + '">' + uiIco(ic) + '<span class="ui-f1">' + t + '<div class="ui-li-sub">' + s + '</div></span>' + uiIco('derecha') + '</button>'; };
    var H = v.est ? hEst(v) : {}, tiles = Object.keys(H).filter(function (id) { return H[id] > 0; });
    // Tipo de agente o mejora: cambian lo repetible, así que van junto al precio por funcionalidades
    var clase = v.tipo === 'IA' ? fg('Tipo de agente', 'esc', '<select class="fc" id="cotd-esc">' + Object.keys(ESCALA).map(function (k) { return '<option value="' + k + '"' + ((v.escala || (v.mejora ? 'evolucion' : 'completo')) === k ? ' selected' : '') + '>' + ESCALA[k] + '</option>'; }).join('') + '</select>')
      : '<label class="u-row6 u-mb10"><input type="checkbox" id="cotd-mej"' + (v.mejora ? ' checked' : '') + '> Es una mejora de algo ya hecho: lo repetible se cobra al ' + num('50 %') + '</label>';
    var fun = clase + (con ? (v.est ? '<div class="cot-pg-f">' + tiles.map(function (id) { var m = mod(v, id), o = m ? null : otroDe(v, id); return '<div class="ui-kv"><span>' + esc(m ? nom(m) : o ? o.t : id) + '</span><span class="ui-num">' + h1(H[id]) + ' h</span></div>'; }).join('') + '</div>' +
          '<div class="ui-kv"><span>Precio · ' + num(h1(v.est.horas)) + ' h' + (v.precio > 0 ? ' · escrito a mano en «Lo que suma»' : ' × ' + num(fmt(Math.round(vh(v))))) + '</span><span class="ui-num ui-e-finalizado">' + fmt(total(v)) + (tc() ? '<span class="ui-usd">' + fmt(total(v) / tc(), 'USD') + '</span>' : '') + '</span></div>'
          : '<div class="ui-nota-t">' + esc(v.err || 'Calculando…') + '</div>') + '<div class="ui-barra u-mt10">' + uiBtn('Corregir funcionalidades', 'editar', 's', 'data-cot="cotd-cargar" data-k="cue"') + '</div>'
      : op('cue', 'lista', 'Responder el cuestionario', 'Pregunta por pregunta') + op('ia', 'documento', 'Leer el resumen con IA', 'Propone las funcionalidades y las revisás') + op('cop', 'carpeta', 'Copiar de otro proyecto', 'Trae las funcionalidades ya cargadas'));
    var t0 = tareas(v), its = items(v.ext._terceros), otros = CN.devs.map(function (d, i) { return d.tipo && i !== CN.i && propio(d) && vivo(d) ? '<option value="' + i + '"' + (String(M.comparte) === String(i) ? ' selected' : '') + '>' + esc(d.titulo || tipoNom(d.tipo)) + '</option>' : ''; }).join('');
    var mmr = !M.on ? '' : (otros ? '<div class="u-mt10">' + fg('Compartido con', 'mcomp', '<select class="fc" id="cotd-mcomp"><option value="">No, es propio de este desarrollo</option>' + otros + '</select>') + '</div>' : '') +
      (!propio(v) ? '' : '<div class="cot-pg-g u-mt10">' + mon('m', M.mon || 'ARS') + fg('Cuota por mes', 'mcuo', n('mcuo', !M.manual ? '' : M.mon === 'USD' ? M.usd : M.abono, ' data-monto') + '<div class="u-s11-mt" id="cotd-meq"></div>') +
        fg('Horas por mes', 'mhs', n('mhs', M.hs, ' step="0.5"')) + fg('Duración en meses', 'mmes', n('mmes', M.meses), 1) + ipc('mipc', M.ipc !== false) + '</div>' +
        '<div class="fl">Tareas del mes</div><div class="cot-pg-t">' + TAREAS.map(function (x) { return '<label class="u-row6"><input type="checkbox" data-cotd-t="' + x[0] + '"' + (Number(t0[x[0]]) > 0 ? ' checked' : '') + '> ' + x[1] + '</label>'; }).join('') + '</div>');
    return '<div class="cot-pg-form"><div class="cot-col-h"><span class="ui-lat-h">' + (ED.nuevo ? 'Agregar desarrollo' : 'Editar desarrollo') + '</span><span class="u-row8">' + uiBtn('Cancelar', 'cerrar', 's', 'data-cot="cotd-no"') + uiBtn(ED.nuevo ? 'Agregar' : 'Listo', 'check', 's', 'data-cot="cotd-ok"') + '</span></div>' +
      '<div class="u-c-rd u-s11" id="cotd-err" role="alert">' + esc(ED.err) + '</div><div class="cot-pg-2"><div><div class="cot-pg-tt">' +
        fg('Tipo', 'tipo', '<select class="fc" id="cotd-tipo"' + (con ? ' disabled data-tip="No se cambia con funcionalidades cargadas"' : '') + '><option value="">Elegí</option>' + (C.tipos.length ? C.tipos : C.ini.tipos).map(function (t) { return '<option value="' + esc(t.id) + '"' + (v.tipo === t.id ? ' selected' : '') + '>' + esc(t.nombre) + '</option>'; }).join('') + '</select>', 1) +
        fg('Título', 'tit', '<input class="fc" id="cotd-tit" value="' + esc(v.titulo) + '">', 1) + '</div>' +
        fg('Alcance', 'alc', '<textarea class="fc" rows="3" id="cotd-alc">' + esc(v.objetivo || '') + '</textarea>' + (con && !mano ? '<button type="button" class="ui-lnk ui-azul" data-cot="cotd-completar">Completar con las funcionalidades</button>' : '')) +
        '<div class="cot-pg-caja"><div class="ui-lat-h">Precio</div><div class="cot-pg-pr">' + [['fun', 'Por funcionalidades'], ['mano', 'A mano']].map(function (x) { return '<label class="u-row6"><input type="radio" name="cotd-modo" id="cotd-modo-' + x[0] + '" value="' + x[0] + '"' + ((x[0] === 'mano') === mano ? ' checked' : '') + '> ' + x[1] + '</label>'; }).join('') + '</div>' +
          (mano ? '<div class="cot-pg-tt">' + mon('d', v.moneda) + fg('Monto', 'monto', n('monto', v.moneda === 'USD' ? v.usd : v.precio, ' data-monto') + '<div class="u-s11-mt" id="cotd-eq"></div>', 1) + '</div>' : fun) + '</div></div>' +
      '<div><div class="ui-lat-h">Pago y plazos</div><div class="cot-pg-g">' +
        fg('Forma de pago', 'fp', '<select class="fc" id="cotd-fp"><option value="">Elegí</option>' + (C.ini.modelos || []).map(function (o) { return '<option value="' + esc(o.id) + '"' + (v.forma_pago === o.id ? ' selected' : '') + '>' + esc(o.nombre) + '</option>'; }).join('') + '</select>', 1) +
        fg('Cuotas', 'cuo', n('cuo', v.cuotas)) + fg('Semanas', 'sem', n('sem', v.semanas), 1) + fg('Días de garantía', 'gar', n('gar', v.garantia)) +
        fg('Fecha de inicio', 'ini', '<input class="fc" type="date" id="cotd-ini" value="' + esc(v.inicio || '') + '">') + ipc('ipc', v.ipc) + '</div>' +
        '<div class="cot-pg-caja"><label class="u-row6 ui-vio"><input type="checkbox" id="cotd-mmr"' + (M.on ? ' checked' : '') + '> Incluye MMR</label>' + mmr + '</div>' +
        '<div class="cot-pg-caja"><div class="cot-pg-l"><span>Costos' + (its.length ? ' · ' + num(its.length) : '') + '</span><button type="button" class="ui-lnk ui-azul" data-cot="ter">' + (its.length ? 'Editar' : 'Cargar') + '</button></div>' +
        '<div class="cot-pg-l"><span>Mockup y propuesta</span><button type="button" class="ui-lnk ui-azul" data-cot="cotd-ent">Agregar</button></div>' + archivos((CN.ents || []).filter(function (x) { return v.id && x.desarrollo_id === v.id; }), v._ent, 'ent') + '</div></div></div></div>';
  }
  // Cambios que redibujan el formulario
  function edCambio(t) {
    edLeer(); var v = dev(), M = v.mant; ED.err = '';
    if (t.id === 'cotd-tipo') { v.tipo = t.value; v.escala = v.tipo === 'IA' ? 'completo' : ''; v.mejora = false; return catalogo(v.tipo).then(function () { repintar(true); }).catch(function (e) { toast(e.message, 'err'); }); }
    if (t.name === 'cotd-modo') { if (t.value === 'mano') { var p = total(v); v.mano = true; v.precio = p; if (v.moneda === 'USD') v.usd = tc() ? Math.round(p / tc() * 100) / 100 : 0; } else { v.mano = false; v.precio = 0; v.moneda = 'ARS'; }
      repintar(true); return estimar(CN.i); }
    if (t.id === 'cotd-esc') { v.escala = t.value; v.mejora = t.value === 'evolucion'; return estimar(CN.i); }
    if (t.id === 'cotd-mej') { v.mejora = t.checked; return estimar(CN.i); }
    if (t.id === 'cotd-mmr') { M.on = t.checked; if (!t.checked) M.comparte = null; else if (!M.manual && !M.hsm) { M.hs = mantHs(v); M.abono = Math.round(M.hs * horaAbono(v)); } return repintar(true); }
    if (t.id === 'cotd-mcomp') { M.comparte = t.value === '' ? null : Number(t.value); return repintar(true); }
    if (t.hasAttribute('data-cotd-t')) { var o = {}; document.querySelectorAll('[data-cotd-t]').forEach(function (c) { if (c.checked) { var x = TAREAS.filter(function (y) { return y[0] === c.getAttribute('data-cotd-t'); })[0]; o[x[0]] = tareaH(x); } });
      M.tareas = o; M.hsm = false; M.hs = mantHs(v); if (!M.manual) M.abono = Math.round(M.hs * horaAbono(v)); return repintar(true); }
    edEquiv();
  }
  // Funcionalidades: el cuestionario, la IA sobre el resumen o la copia de otro proyecto
  async function edCargar(q) {
    edLeer(); var v = dev(); if (!v.tipo) { ED.err = 'Primero elegí el tipo.'; return set('cotd-err', ED.err); }
    try {
      await catalogo(v.tipo); if (!mods(v).length) return say('Este tipo de desarrollo no tiene cuestionario. Poné el precio a mano.', 'Funcionalidades');
      var txt = (CN.minuta.texto || '').trim();
      if (q === 'ia' && txt.length < 40) return aviso('Primero escribí o pegá lo que contó el cliente en «Resumen ejecutivo».');
      var base = function () { if (!tieneFun(v)) mods(v).forEach(function (x) { if (x.sugerido && esBase(x)) v.r[x.id] = 'Sí'; }); };   // sólo la base arranca puesta
      if (q === 'cop') return edCopiar(v, base);
      if (q === 'ia') { toast('Leyendo el resumen…', 'inf'); var gj = (await geminiBase('cot_interpretar_pedir', { texto: txt, tipo: v.tipo })).json || {};
        if (!ED || dev() !== v) return; base(); (gj.modulos || []).forEach(function (m) { if (m && !m.opcional && mod(v, m.id)) v.r[m.id] = 'Sí'; }); conMadres(v); }
      base(); cambio(); encAbrir();
    } catch (e) { aviso(e.message); }
  }
  async function edCopiar(v, base) {
    var r = await db().from('proyectos').select('id,nombre,empresa_id').neq('estado_id', 'Borrador').order('creado', { ascending: false }).limit(200); if (r.error) throw new Error(r.error.message);
    var emp = {}, L = []; C.ini.empresas.forEach(function (e) { emp[e.id] = e.nombre; });
    var m = modal('m-mqc', 'Copiar funcionalidades', '<div class="fg"><label class="fl" for="mqc-p">Proyecto anterior</label><select class="fc" id="mqc-p"><option value="">Elegí un proyecto…</option>' +
      (r.data || []).map(function (p) { return '<option value="' + esc(p.id) + '">' + esc((emp[p.empresa_id] || '') + ' · ' + p.nombre) + '</option>'; }).join('') + '</select></div><div id="mqc-l"></div>', '<button class="btn bg" data-cerrar="m-mqc">Cancelar</button>');
    m.onchange = async function (ev) { if (ev.target.id !== 'mqc-p') return; var p = ev.target.value; set('mqc-l', ''); if (!p) return;
      try { L = await rpc('cot_base', { pid: p }) || []; } catch (e) { return set('mqc-l', esc(e.message)); }
      set('mqc-l', L.length ? L.map(function (d, k) { return '<button type="button" class="cot-ini" data-mqc="' + k + '"><span><span class="cot-ini-t">' + esc(d.titulo || '') + '</span><span class="ui-nota-t"><span class="ui-num">' + d.ids.length + '</span> funcionalidades' + (d.tipo !== v.tipo ? ' · otro tipo de desarrollo: se copian las que coinciden' : '') + '</span></span></button>'; }).join('') : '<div class="ui-nota-t">Ese proyecto no tiene funcionalidades cargadas.</div>'); };
    m.onclick = function (ev) { var b = ev.target.closest('[data-mqc]'); if (!b) return; var d = L[Number(b.getAttribute('data-mqc'))]; closeM('m-mqc');
      base(); d.ids.forEach(function (x) { if (mod(v, x)) v.r[x] = 'Sí'; }); v.cant = Object.assign({}, v.cant, d.cant || {}); v.base = { de: d.id }; conMadres(v); cambio(); encAbrir(); };
  }
  function edEnt() {   // mockup o propuesta del desarrollo: URL o archivo; se guarda con el proyecto
    var v = dev(), g = function (id) { return document.getElementById(id); };
    var m = modal('m-ment', 'Mockup o propuesta', '<div class="fg"><label class="fl" for="en-tipo">Tipo</label><select class="fc" id="en-tipo"><option>Mockup</option><option>Propuesta comercial</option></select></div>' +
      '<div class="fg"><label class="fl" for="en-tit">Título <span class="req">*</span></label><input class="fc" id="en-tit"></div><div class="fg"><label class="fl" for="en-url">URL</label><input class="fc" id="en-url" placeholder="https://…"></div>' +
      '<label class="ui-lnk ui-azul">' + uiIco('clip') + ' O subí el archivo<input type="file" class="ui-arch-inp" id="en-arch" accept=".pdf,.doc,.docx,.ppt,.pptx,.png,.jpg,.fig" hidden></label><div class="ui-li-sub u-mt6" id="en-arch-n"></div><div class="u-c-rd u-s11" id="en-err"></div>',
      '<button class="btn bg" data-cerrar="m-ment">Cancelar</button><button class="btn bp" data-en-ok="1">Agregar</button>');
    m.onchange = function (ev) { var f = ev.target.id === 'en-arch' && ev.target.files[0]; if (!f) return; set('en-arch-n', esc(f.name)); if (!g('en-tit').value) g('en-tit').value = f.name.replace(/\.[^.]+$/, ''); };
    m.onclick = function (ev) { if (!ev.target.closest('[data-en-ok]')) return; var t = g('en-tit').value.trim(), u = g('en-url').value.trim(), f = g('en-arch').files[0];
      if (!t) return set('en-err', 'Poné un título.'); if (!f && !/^https?:\/\/\S+$/i.test(u)) return set('en-err', 'Poné la URL (empieza con https://) o subí el archivo.');
      (v._ent = v._ent || []).push({ tipo: g('en-tipo').value, titulo: t, url: u, archivo: f || null }); closeM('m-ment'); repintar(true); };
  }
  async function quitarDev(i) {
    var v = CN.devs[i]; if (!(await ask('¿Quitar «' + (v.titulo || tipoNom(v.tipo)) + '» del proyecto?' + (v.id ? ' Se borra al tocar Guardar cambios.' : ''), 'Quitar desarrollo', { ok: 'Quitar', peligro: true }))) return;
    CN.devs.splice(i, 1); if (v.id) CN.borrados.push(v.id); if (v.mant.id) CN.borrados.push(v.mant.id);
    CN.devs.forEach(function (d) { if (d.mant.comparte != null && d.mant.comparte !== '') { var k = Number(d.mant.comparte); if (k === i) { d.mant.comparte = null; d.mant.on = false; } else if (k > i) d.mant.comparte = k - 1; } });
    CN.i = 0; repintar(true); auto();
  }
  async function elegirPersona(k) {
    if (k === 'owners') { var u = await elegirVarios('Agregar responsable', (C.ini.usuarios || []).map(function (x) { return { v: x.mail, t: x.nombre }; }), { ya: CN.owners });
      if (u && u.length) { CN.owners = CN.owners.concat(u); repintar(true); auto(); } return; }
    if (!CN.empresa) return say('Primero elegí la empresa.', 'Contactos');
    var v = await elegirVarios((k === 'sponsors' ? 'Agregar sponsor' : 'Agregar contacto del cliente') + ' · ' + (empresa() || {}).nombre,
      (C.ini.contactos || []).filter(function (c) { return c.empresa === CN.empresa; }).map(function (c) { return { v: c.id, t: c.nombre, sub: persona(c.id).sub }; }),
      { ya: CN[k], nuevo: { txt: 'Contacto', fn: function () { abrirContacto(null, { empresa: CN.empresa, onSave: async function () { await cargar(); repintar(true); elegirPersona(k); } }); } } });
    if (v && v.length) { CN[k] = CN[k].concat(v); repintar(true); auto(); }
  }
  function empresaNueva() {
    var antes = C.ini.empresas.map(function (x) { return x.id; });
    abrirFichaEmpresa('', { onSave: async function () { await cargar(); var n = C.ini.empresas.filter(function (x) { return antes.indexOf(x.id) < 0; })[0]; if (n) ponerEmpresa(n.id); repintar(true); } });
  }
  function ponerEmpresa(id) {
    CN.empresa = id; CN.contactos = []; var cs = C.ini.contactos.filter(function (c) { return c.empresa === id; }); CN.sponsors = cs.length === 1 ? [cs[0].id] : [];
    CN.devs.forEach(function (v, i) { estimar(i); }); auto();
  }
  // ¿Hay cambios sin guardar en un proyecto que ya existe?
  function sucio() {
    if (!CN || !CN.pid || !CN.orig) return false; if (ED || (CN._docs || []).length || CN.devs.some(function (d) { return (d._ent || []).length; })) return true;
    var p = payload(); return p.empresa !== CN.orig.empresa || p.nombre !== CN.orig.nombre || p.borrados.length > 0 || Object.keys(p.minuta).length > 0 || CAB.some(function (k) { return k in p; }) || p.devs.some(function (d) { return !d.igual || !d.ex_igual; });
  }
  async function salir(el) {
    if (sucio() && !(await ask('Hay cambios sin guardar. Si salís, se pierden.', '¿Salir sin guardar?', { ok: 'Salir sin guardar' }))) return;
    if (CN.pid) { ED = null; CN = null; } else { edCancelar(); auto(); if (CN.empresa || CN.nombre || CN.devs.length) toast('Lo cargado queda guardado en este navegador.', 'inf'); }
    C.sub = 'lista'; pintar(el);
  }
  addEventListener('beforeunload', function (ev) { if (sucio()) ev.preventDefault(); });

  // Stack necesario: sale de las respuestas (dónde corre, canales, modelo, integraciones); lo que falta confirmar, en ámbar
  function stack(v) {
    var R = C.ini.reglas, p = [];
    mods(v).filter(function (m) { return si(v, m.id) && v.etapa[m.id] !== 'futura' && !esBase(m) && m.padre && /canal|infraestructura|dónde|modelo|datos/i.test(m.bloque + ' ' + (mod(v, m.padre) || {}).pregunta) && !hijas(v, m.id).some(function (x) { return si(v, x.id); }); })
      .forEach(function (m) { p.push(esc(nom(m))); });
    (R.integ || []).filter(function (id) { return si(v, id); }).forEach(function (id) {
      var api = hijas(v, id).filter(function (x) { return /api/i.test(x.pregunta + ' ' + x.nombre); })[0];
      p.push(esc(v.notas[id] || nom(mod(v, id))) + (api && !est(v, api.id) ? ' <span class="ui-p-pendiente">(API por confirmar)</span>' : api && si(v, api.id) ? ' <span class="ui-nota-t">(sin API)</span>' : '')); });
    var wa = (R.wa || []).filter(function (id) { return si(v, id); })[0], meta = wa ? hijas(v, wa).filter(function (x) { return /meta/i.test(x.pregunta + ' ' + x.nombre); })[0] : null;
    if (meta && est(v, meta.id) !== 'No') p.push('<span class="ui-p-pendiente">' + (si(v, meta.id) ? 'cuenta de Meta sin verificar' : 'falta confirmar si la cuenta de Meta está verificada') + '</span>');
    return p.join(' · ');
  }
  // Las opciones de un desarrollo abierto: MMR (se tilda), Costos (toda la fila abre su modal) y Stack
  function incluye(v, i) {
    var st = stack(v), its = items(v.ext._terceros), c = CN.devs[v.mant.comparte], num = function (x) { return '<span class="ui-num">' + x + '</span>'; };
    var fila = function (t, der, sub, attrs) { return '<div class="cot-d-f" ' + (attrs || '') + '><div class="cot-d-r">' + t + der + '</div>' + (sub ? '<div class="ui-nota-t">' + sub + '</div>' : '') + '</div>'; };
    return (v.objetivo ? '<div class="cot-d-o">' + esc(v.objetivo) + '</div>' : '') +
      fila('<span class="ui-f1">' + (v.mant.on ? 'MMR' : 'Sin MMR') + '</span>', propio(v) ? '<span class="ui-num ui-p-abono">' + fmt(v.mant.abono || 0) + '/mes</span>' : '',
        propio(v) ? num(h1(v.mant.hs)) + ' h por mes · ' + num(v.mant.meses || 12) + ' meses · ' + mantTxt(v) + ' · ' + (v.mant.ipc !== false ? 'IPC cada ' + num(3) + ' meses' : 'sin ajuste por IPC') : v.mant.on ? 'Compartido con ' + esc((c && (c.titulo || tipoNom(c.tipo))) || 'otro desarrollo') : '') +
      fila('<span class="ui-f1">Costos</span>', uiIb('editar', 'Editar costos', 'edi', 'data-cot="ter"'),
        'GIWA ' + num(fmt(extMes(v, 'GIWA')) + '/mes') + ' · Cliente ' + num(fmt(extMes(v, 'Cliente')) + '/mes') +
        (its.length ? '<br>' + its.map(function (y) { var k = contr(y.cid); return esc(k ? k.producto : y.nombre || 'Costo externo') + (!y.cid && y.rec === 'Único' ? ' ' + num(fmt(Number(y.monto) || 0)) + ' único' : ''); }).join(' · ') : ''), 'data-cot="ter"') +
      fila('<span class="ui-f1">Stack</span>', '', st || 'Se arma con las respuestas del cuestionario.');
  }
  // Análisis económico (cot_analisis): referencia de mercado, alertas y qué conviene sumar o sacar. Son sugerencias: no cambian nada.
  function analisisHtml(v) {
    var tit = '<div class="ui-lat-h cot-t-az">Análisis económico</div>';
    if (!v || !v.tipo) return tit + '<div class="ui-nota-t">Cargá un desarrollo.</div>';
    if (esMano(v) || !tieneFun(v)) return tit + '<div class="ui-nota-t">Sin funcionalidades no hay comparación con el mercado. Las podés cargar después.</div>';
    var a = v.an; if (!a || !v.est) return tit + '<div class="ui-nota-t">Calculando…</div>';
    var row = function (txt, monto, cls) { return '<div class="cot-an-i"><span>' + txt + '</span>' + (monto != null ? '<div class="cot-an-m' + (cls ? ' ' + cls : '') + '">' + monto + '</div>' : '') + '</div>'; };
    var dot = function (c) { return '<span class="cot-dot ' + c + '"></span>'; };
    var M = a.mercado, h = tit + '<div class="ui-lat-h u-mt10">Referencia de mercado</div>';
    if (M) {
      h += row(esc(M.rol) + ' · semi senior · USD <span class="cot-n">' + M.usd_min + '</span>–<span class="cot-n">' + M.usd_max + '</span> la hora<span class="cot-sub">' + esc(M.fuente || '') + ' · <span class="cot-n">' + ff(M.fecha) + '</span> · para <span class="cot-n">' + h1(v.est.horas) + '</span> h</span>',
        '<span class="ui-num">' + fmt(M.ars_min) + ' – ' + fmt(M.ars_max) + '</span>');
      if (M.usd_hora) h += row('Tu precio · <span class="cot-n">' + fmt(total(v)) + '</span> = USD <span class="cot-n">' + h1(M.usd_hora) + '</span> la hora',
        M.posicion === 'debajo' ? 'por debajo del mercado' : M.posicion === 'encima' ? 'por encima del mercado' : 'dentro del mercado', M.posicion === 'dentro' ? 'ui-e-finalizado' : 'ui-p-pendiente');
    } else h += '<div class="ui-nota-t">Sin referencia de mercado para este tipo de desarrollo.</div>';
    // Las cuatro referencias de Valores de mercado con las horas de la Fase 1 (01/12/2026)
    var CMP = a.comparaciones || [];
    if (CMP.length) h += '<div class="ui-lat-h u-mt10">Contra el mercado · <span class="cot-n">' + h1(v.est.horas) + '</span> h</div>' + CMP.map(function (x) { var d = x.diferencia;
      return row(esc(x.fuente) + '<span class="cot-sub">' + esc(x.rol || '') + ' · <span class="cot-n">' + fmt(x.hora) + '</span>/h</span>',
        '<span class="ui-num">' + fmt(x.valor) + '</span>' + (d != null && d !== 0 ? '<span class="cot-sub ' + (d < 0 ? 'ui-p-pendiente' : 'ui-e-finalizado') + '">tu precio, ' + (d < 0 ? 'por debajo' : 'por encima') + ' en <span class="cot-n">' + fmt(Math.abs(d)) + '</span></span>' : '')); }).join('');
    h += enlatadosHtml(v);
    if (v.ref) h += row('Parecido a lo que ya vendiste · ' + esc(v.ref.cliente || '') + ' · ' + esc(v.ref.que || ''), '<span class="ui-num">' + fmt(v.ref.cobrado) + '</span>');
    var al = (a.alertas || []).slice(), np = pendTot(v);
    h += '<div class="ui-lat-h u-mt10">Alertas</div>';
    if (!al.length && !np) h += '<div class="ui-nota-t">Sin alertas.</div>';
    al.forEach(function (x) { h += row(dot(x.nivel === 'error' ? 'ui-p-error' : 'ui-p-pendiente') + esc(x.texto) + (x.sop ? ' (<span class="cot-n">' + fmt(x.sop) + '</span> contra <span class="cot-n">' + fmt(x.costo_h) + '</span>)' : ''),
      x.monto ? '<span class="ui-num">' + fmt(x.monto) + (x.mensual ? '/mes' : '') + '</span>' : null, x.nivel === 'error' ? 'ui-p-error' : 'ui-p-pendiente'); });
    if (np) h += row(dot('ui-p-pendiente') + (np === 1 ? 'Queda' : 'Quedan') + ' <span class="cot-n">' + np + '</span> pregunta' + (np === 1 ? '' : 's') + ' por definir', null);
    // Qué conviene sumar o sacar
    var su = (a.sugerencias || []).map(function (x) { return row('<span class="ui-e-finalizado">Sumar</span> · ' + esc(x.texto) + ' (<span class="cot-n">' + fmt(x.a) + '</span>' + (x.mensual ? ' por mes' : '') + ')', '<span class="ui-num">+' + fmt(x.monto) + (x.mensual ? '/mes' : '') + '</span>', 'ui-e-finalizado'); });
    var V = C.ini.valores || {};
    // La auditoría de conversaciones va dentro de «Análisis» del abono (Política de precios, 01/12/2026)
    mods(v).filter(function (m) { return si(v, m.id) && v.etapa[m.id] === 'futura' && !madreFut(v, m.id); }).forEach(function (m) {
      su.push(row('<span class="ui-e-finalizado">Sumar</span> · ' + esc(nom(m)) + ', hoy en Fase 2 (<span class="cot-n">' + h1(hMod(v, m)) + '</span> h)', '<span class="ui-num">+' + fmt(Math.round(hMod(v, m) * vh(v))) + '</span>', 'ui-e-finalizado')); });
    var H = hEst(v), big = mods(v).filter(function (m) { return si(v, m.id) && v.etapa[m.id] !== 'futura' && !esBase(m) && m.padre && H[m.id] > 0; }).sort(function (x, y) { return H[y.id] - H[x.id]; })[0];
    if (big) su.push(row('<span class="ui-nota-t">Para bajar el precio</span> · pasar ' + esc(nom(big)) + ' a Fase 2 (<span class="cot-n">' + h1(H[big.id]) + '</span> h)', '<span class="ui-num">−' + fmt(Math.round(H[big.id] * vh(v))) + '</span>'));
    h += '<div class="ui-lat-h u-mt10">Qué conviene sumar o sacar</div>' + (su.length ? su.join('') : '<div class="ui-nota-t">Nada para sugerir.</div>') +
      '<div class="ui-nota-t u-mt10">Son sugerencias: no cambian nada hasta que las tildes en el cuestionario o edites el precio.</div>';
    return h;
  }

  // Enlatados de la actividad del cliente a 12 meses (Política de precios, 01/12/2026): con la inflación, 36 meses no sirve
  function actividades() { return String((C.ini.valores || {}).actividades || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
  function enlatadosHtml(v) {
    var e = empresa(), act = (e || {}).actividad || '', h = '<div class="ui-lat-h u-mt10">Enlatados · 12 meses</div>';
    if (!e) return h + '<div class="ui-nota-t">Elegí la empresa.</div>';
    if (!act) return h + '<div class="ui-nota-t">Elegí la actividad del cliente: queda guardada en su ficha.</div>' +
      '<select class="fc u-mt6" data-cot-act aria-label="Actividad del cliente"><option value="">— Actividad —</option>' + actividades().map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select>';
    h = '<div class="ui-lat-h u-mt10">Enlatados · ' + esc(act) + ' · 12 meses</div>';
    var E = v.enl; if (!E) return h + '<div class="ui-nota-t">Calculando…</div>';
    var op = E.opciones || [], conP = op.filter(function (o) { return o.mes != null; });
    var lin = function (t, sub, mes, m12, cls) { return '<div class="cot-an-i"><span>' + t + (sub ? '<span class="cot-sub">' + sub + '</span>' : '') + '</span><div class="cot-an-m' + (cls ? ' ' + cls : '') + '">' + mes + ' · <span class="ui-num">' + m12 + '</span></div></div>'; };
    h += lin('GIWA', 'implementación + <span class="cot-n">12</span> abonos', '<span class="ui-num">' + fmt(E.giwa_mes) + '</span>/mes', fmt(E.giwa_12), 'ui-p-contratado');
    op.forEach(function (o) {
      h += lin(o.url ? '<a class="ui-lnk ui-azul" href="' + esc(o.url) + '" target="_blank" rel="noopener">' + esc(o.nombre) + '</a>' : esc(o.nombre),
        [o.usuarios ? '<span class="cot-n">' + o.usuarios + '</span> usuario' + (o.usuarios === 1 ? '' : 's') : '', esc(o.nota || ''), esc(o.cubre || '')].filter(Boolean).join(' · '),
        o.mes != null ? '<span class="ui-num">' + fmt(o.mes) + '</span>/mes' : 'sin precio', o.mes != null ? fmt(o.m12) : '—'); });
    if (!op.length) h += '<div class="ui-nota-t">Todavía no hay enlatados de esta actividad.</div>';
    var gana = conP.filter(function (o) { return o.gana; }), puede = conP.filter(function (o) { return !o.gana && o.abono_max != null; });
    if (conP.length && !gana.length && !puede.length) h += '<div class="ui-nota-t ui-p-pendiente u-mt6">A <span class="ui-num">12</span> meses GIWA no gana por precio: aun sin abono, la implementación supera al enlatado. El argumento es lo que el enlatado no resuelve.</div>';
    if (gana.length) h += '<div class="ui-nota-t ui-e-finalizado u-mt6">A <span class="ui-num">12</span> meses GIWA cuesta menos que ' + gana.map(function (o) { return esc(o.nombre); }).join(', ') + '.</div>';
    puede.forEach(function (o) { h += '<div class="ui-nota-t u-mt6">Contra ' + esc(o.nombre) + ' gana con un abono de hasta <span class="ui-num">' + fmt(o.abono_max) + '</span> por mes.</div>'; });
    return h + '<div class="ui-barra u-mt10">' + uiBtn('Buscar enlatados', 'buscar', 's', 'data-cot="enl-buscar"') + '<span class="ui-nota-t">Gemini propone; vos elegís cuáles quedan.</span></div>';
  }
  // Buscar enlatados con Gemini (desde la base, con la clave de Configuración): propone; lo que se tilda queda para todos
  async function enlBuscar(b) {
    var v = dev(), act = (empresa() || {}).actividad; if (!act) return;
    var ya = ((v.enl || {}).opciones || []).map(function (o) { return o.nombre; });
    b.disabled = true; var txt = b.innerHTML; b.textContent = 'Buscando…';
    var r; try { var g0 = await geminiBase('enl_buscar', { act: act, ya: ya }), nn = function (x) { return x === null || x === undefined || x === '' || isNaN(Number(x)) ? null : Number(x); };
      r = { ok: true, opciones: (((g0.json || {}).opciones) || []).filter(function (o) { return o && o.nombre; }).slice(0, 6).map(function (o) {
        return { nombre: String(o.nombre), cubre: String(o.cubre || ''), precio_mes: nn(o.precio_mes), moneda: o.moneda === 'USD' ? 'USD' : 'ARS', usuarios: nn(o.usuarios), url: String(o.url || ''), nota: String(o.nota || '') }; }) };
    } catch (e) { r = { ok: false, msg: e.message }; }
    b.disabled = false; b.innerHTML = txt;
    if (!r || !r.ok) return toast((r && r.msg) || 'No se pudo buscar', 'err');
    var O = r.opciones || []; if (!O.length) return toast('Gemini no encontró otros enlatados', 'ok');
    var m = modal('m-enl', 'Enlatados · ' + act,
      '<div class="ui-nota-t u-mb6">Revisá antes de guardar: Gemini puede equivocarse con los precios. Se guardan con la fecha de hoy.</div>' +
      O.map(function (o, i) { return '<label class="cot-tarea"><input type="checkbox" data-enl-i="' + i + '" checked><span class="ui-f1">' + esc(o.nombre) +
        '<span class="cot-sub">' + [o.cubre, o.usuarios ? o.usuarios + ' usuarios' : '', o.nota].filter(Boolean).map(esc).join(' · ') + (o.url ? ' · <a class="ui-lnk ui-azul" href="' + esc(o.url) + '" target="_blank" rel="noopener">ver precio</a>' : '') + '</span></span>' +
        '<span class="ui-num">' + (o.precio_mes != null ? fmt(o.precio_mes, o.moneda) + '/mes' : 'sin precio') + '</span></label>'; }).join(''),
      '<button class="btn bg" data-cerrar="m-enl">Cancelar</button><button class="btn bp" data-enl-ok="1">Guardar los tildados</button>');
    m.onclick = async function (ev) { var ok = ev.target.closest('[data-enl-ok]'); if (!ok) return;
      var filas = O.filter(function (o, i) { var c = m.querySelector('[data-enl-i="' + i + '"]'); return c && c.checked; })
        .map(function (o) { return { actividad: act, nombre: o.nombre, cubre: o.cubre || null, precio_mes: o.precio_mes, moneda: o.moneda, usuarios: o.usuarios, url: o.url || null, nota: o.nota || null }; });
      if (!filas.length) return closeM('m-enl');
      ok.disabled = true; var q = await db().from('enlatados').insert(filas); ok.disabled = false;
      if (q.error) return toast(q.error.message, 'err');
      closeM('m-enl'); toast('Enlatados guardados', 'ok'); estimar(CN.i); };
  }
  // Estado de pantalla del cuestionario (no se guarda): el filtro «Ver solo lo que falta definir»
  var UI = { solo: false };
  function h1(n) { return String(Math.round((Number(n) || 0) * 10) / 10).replace('.', ','); }
  // Horas de una funcionalidad con la misma cuenta del motor: lo repetible va con la reutilización (evolución)
  function hCat(v, m) { var r = m.replicable && v.est ? Number(v.est.reutilizacion) || 1 : 1;
    return Math.round(m.horas * m.factor * (m.instancia ? (v.cant[m.id] || 1) : 1) * r * 100) / 100; }
  function hMod(v, m) { var h = hCat(v, m);
    return v.etapa[m.id] === 'simple' && (v.hs || {})[m.id] > 0 ? Math.min(h, v.hs[m.id]) : h; }
  // Selector de estado de una funcionalidad tildada, y lo que pide cada estado
  function estSel(v, id) { var e = v.etapa[id] || '';
    return '<select class="fc cot-est" data-est="' + esc(id) + '" aria-label="Estado">' + ESTADOS.map(function (k) { return '<option value="' + k[0] + '"' + (k[0] === e ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>'; }
  function estExtra(v, m) { var e = v.etapa[m.id], q = esc(m.id), u = (v.reu || {})[m.id] || {};
    if (e === 'simple') { var full = Math.round(m.horas * (m.instancia ? (v.cant[m.id] || 1) : 1) * 100) / 100;
      return '<div class="cot-est-x">Versión reducida: <input class="fc ui-num cot-est-n" type="number" min="0" step="0.5" data-hs="' + q + '" value="' + esc((v.hs || {})[m.id] || '') + '"> h de <span class="ui-num">' + h1(full) + '</span></div>'; }
    if (e === 'reuso') return '<div class="cot-est-x">Viene de <select class="fc cot-est" data-reu-de="' + q + '"><option value="otro"' + (u.de !== 'cliente' ? ' selected' : '') + '>otro cliente o GIWA</option><option value="cliente"' + (u.de === 'cliente' ? ' selected' : '') + '>este cliente</option></select>' +
      ' · horas reales de adaptación <input class="fc ui-num cot-est-n" type="number" min="0" step="0.5" data-reu-h="' + q + '" value="' + esc(u.h != null ? u.h : '') + '"></div>';
    if (e === 'bonif') return '<div class="cot-est-x">El cliente la ve bonificada.</div>';
    return ''; }
  // Lo que el cliente ve de cada estado (minuta y seleccionado)
  function estTxt(v, id) { var e = v.etapa[id];
    return e === 'bonif' ? 'bonificada' : e === 'simple' ? 'versión reducida' : e === 'reuso' && ((v.reu || {})[id] || {}).de === 'cliente' ? 'reutilizada' : ''; }
  function esDe(v, x, id) { var m = x; while (m && m.padre) { if (m.padre === id) return true; m = mod(v, m.padre); } return false; }
  // Lo tildado debajo de una madre, hasta la última opción tildada (sin etapa futura)
  function tildadas(v, id, fut) {
    var o = [];
    hijas(v, id).forEach(function (x) { if (!si(v, x.id) || (v.etapa[x.id] === 'futura') !== !!fut) return;
      var d = tildadas(v, x.id, fut); if (d.length) o = o.concat(d); else o.push(x); });
    return o;
  }
  function hEst(v) { var o = {}; ((v.est && v.est.detalle) || []).forEach(function (d) { o[d.id] = (o[d.id] || 0) + Number(d.horas); }); return o; }

  // Lo que suma (12/11/2026, mock aprobado): precio final · sugerido · análisis del abono · análisis interno · etapa futura.
  // El precio final se escribe (redondeos); «Volver al sugerido» lo devuelve al cálculo.
  // Arriba, las funcionalidades tildadas con sus horas: un clic en la línea la corrige; el botón abre el cuestionario (10/12/2026)
  function lateral(v) {
    var tit = '<div class="ui-lat-h cot-t-ok">Lo que suma</div>';
    if (!v || !v.tipo) return tit + '<div class="ui-nota-t">Cargá un desarrollo.</div>';
    if (esMano(v) || !tieneFun(v)) return tit + '<div class="ui-nota-t u-mb6">' + esc(v.titulo || tipoNom(v.tipo)) + '</div>' +
      (total(v) ? '<div class="ui-kv"><span>Precio puesto a mano</span><span class="ui-num">' + fmt(total(v)) + (tc() ? '<span class="ui-usd">' + fmt(total(v) / tc(), 'USD') + '</span>' : '') + '</span></div>' : '') + '<div class="ui-nota-t u-mt10">No tiene funcionalidades cargadas.</div>';
    tit = '<div class="cot-col-h">' + tit + uiBtn('Funcionalidades', 'lista', 's', 'data-fun="enc"') + '</div>' +
      (CN.devs.filter(function (d) { return d.tipo; }).length > 1 ? '<div class="ui-nota-t">' + esc(v.titulo || tipoNom(v.tipo)) + '</div>' : '') + '<div class="cot-suma">' + seleccion(v, true) + '</div>';
    if (v.err) return tit + uiAviso(v.err, 'adv');
    var e = v.est; if (!e) return tit + '<div class="ui-nota-t">Calculando…</div>';
    var kv = function (l, x, cls) { return '<div class="ui-kv"><span>' + l + '</span><span class="ui-num' + (cls ? ' ' + cls : '') + '">' + x + '</span></div>'; };
    var V = C.ini.valores || {}, r = v.ref, h = tit;
    if (r) { var pct = r.cobrado ? Math.round((total(v) / r.cobrado - 1) * 1000) / 10 : 0;
      h += '<div class="ui-nota-t u-mb6">Parecido a lo que ya cotizaste: ' + esc(r.cliente || '') + ' · ' + esc(r.que || '') + ' · cobrado <span class="ui-num">' + fmt(r.cobrado) + '</span>. Éste va <span class="ui-num">' +
        String(Math.abs(pct)).replace('.', ',') + ' %</span> ' + (pct >= 0 ? 'por encima.' : 'por debajo.') + '</div>'; }
    // Política de precios (30/11/2026): referencia − bonificación + recargo = precio final; hora efectiva siempre a la vista
    var ref = referencia(v), fin = total(v), aj = e.horas > 0 ? fin - ref : 0, bon = aj < 0 ? -aj : 0, rec = aj > 0 ? aj : 0,
        pctB = ref > 0 ? Math.round(bon / ref * 1000) / 10 : 0, tope = e.tope_bonif != null ? Number(e.tope_bonif) : null, pasa = e.tier && tope != null && pctB > tope;
    h += '<div class="cot-sec">' + kv('Referencia · <span class="cot-n">' + h1(e.horas) + '</span> h × <span class="cot-n">' + fmt(Math.round(vh(v))) + '</span>', fmt(ref));
    if (bon) h += kv('Bonificación · <span class="cot-n">' + String(pctB).replace('.', ',') + ' %</span><span class="cot-sub">tope ' + (e.tier ? esc(e.tier) + ': <span class="cot-n">' + String(tope || 0).replace('.', ',') + ' %</span>' : 'sin Tier: elegí la empresa') + '</span>',
      '− ' + fmt(bon), pasa ? 'ui-p-pendiente' : '');
    if (pasa) h += '<div class="ui-nota-t ui-p-pendiente">Pasa el tope del Tier. Se puede guardar igual.</div>';
    if (rec) h += kv('Recargo por valor', '+ ' + fmt(rec));
    h += '</div><div class="cot-pf"><span class="ui-lbl">Precio final · lo podés escribir</span>' +
      '<input class="fc ui-num cot-pf-in" id="cot-precio" type="number" min="0" data-monto value="' + Math.round(fin) + '" aria-label="Precio final">' +
        (v.precio > 0 ? '<button type="button" class="ui-lnk ui-gris cot-pf-sug" data-cot="precio-sug">Volver al sugerido</button>' : '') + usd(fin) + '</div>' +
      '<div class="cot-sec">' + (e.horas > 0 ? kv('Hora efectiva', fmt(Math.round(fin / e.horas)) + (tc() ? ' · ' + fmt(fin / e.horas / tc(), 'USD') : '')) : '') + '</div>';
    // Sólo GIWA: ganancia por reutilizar = horas cobradas − horas reales de adaptación
    var reus = mods(v).filter(function (m) { return si(v, m.id) && v.etapa[m.id] === 'reuso'; });
    if (reus.length) { var gan = reus.reduce(function (s, m) { var u = (v.reu || {})[m.id] || {}; return s + (u.h != null ? hMod(v, m) - u.h : 0); }, 0),
        sinH = reus.filter(function (m) { return ((v.reu || {})[m.id] || {}).h == null; }).length;
      h += '<div class="cot-int"><div class="ui-lat-h u-mt10">Sólo GIWA</div>' + kv('Ganancia por reutilizar · <span class="cot-n">' + h1(gan) + '</span> h', fmt(Math.round(gan * vh(v)))) +
        (sinH ? '<div class="ui-nota-t">Faltan las horas reales de <span class="ui-num">' + sinH + '</span> funcionalidad' + (sinH === 1 ? '' : 'es') + '.</div>' : '') + '</div>'; }
    // Análisis del abono
    // Meta que paga GIWA es costo (19/11/2026): la absorbe GIWA, va sólo en el costo por mes
    var ab = propio(v) ? v.mant.abono || 0 : 0;
    h += '<div class="ui-lat-h u-mt10">Análisis del abono</div>';
    if (!propio(v)) h += '<div class="ui-nota-t">' + (v.mant.on ? 'El mantenimiento es compartido con otro desarrollo.' : 'Sin mantenimiento: no hay abono mensual.') + '</div>';
    else h += kv('Abono · <span class="cot-n">' + h1(v.mant.hs) + '</span> h por mes', fmt(ab), 'ui-p-abono') +
      (total(v) > 0 ? kv('Sobre el desarrollo · lo vendido, <span class="cot-n">22,7</span> a <span class="cot-n">25</span> %', String(Math.round(ab / total(v) * 1000) / 10).replace('.', ',') + ' % por mes') : '');
    h += kv('Relación a <span class="cot-n">12</span> meses', fmt(total(v) + 12 * ab));
    if (CN.devs.filter(function (d) { return d.tipo; }).length > 1) h += kv('Total del proyecto', fmt(CN.devs.reduce(function (s, d) { return s + (d.tipo ? total(d) : 0); }, 0)), 'ui-p-contratado');
    // Sin análisis interno (Política de precios, 26/11/2026): no hay costo ni margen hasta tener el costo real de la hora
    // Fase 2: cotizada aparte con el mismo valor hora; no suma al precio de hoy
    var fut = mods(v).filter(function (m) { return si(v, m.id) && v.etapa[m.id] === 'futura' && !madreFut(v, m.id); }), oF = otrosDe(v).filter(function (o) { return o.f2; });
    var f2 = function (acc, id, t, hs) { return '<button type="button" class="cot-li cot-li-f2" data-fun="' + acc + '" data-id="' + esc(id) + '"><span class="ui-f1">' + esc(t) + (hs ? ' · <span class="ui-num">' + h1(hs) + '</span> h' : '') +
      (v.notas[id] ? ' <span class="cot-li-c" aria-label="Tiene comentario">' + uiIco('chat') + '</span>' : '') + '</span><span class="ui-num ui-p-abono">' + (hs ? fmt(Math.round(hs * vh(v))) : 'sin horas') + '</span></button>'; };
    h += '<div class="ui-lat-h u-mt10 cot-t-vi">Fase 2</div><div class="ui-nota-t">Precio propio · no suma al precio de hoy</div>' +
      (fut.length || oF.length ? fut.map(function (m) { var hx = hMod(v, m) + tildadas(v, m.id, true).reduce(function (s, x) { return s + hMod(v, x); }, 0);
        return f2('cor', m.id, nom(m) + (m.instancia && v.cant[m.id] > 1 ? ' ×' + v.cant[m.id] : ''), hx); }).join('') +
        oF.map(function (o) { return f2('otro', o.id, o.t, Number(o.h) || 0); }).join('') +
        '<div class="ui-barra u-mt10">' + uiBtn('Crear desarrollo con estas mejoras', 'mas', 's', 'data-cot="fut-dev" data-i="' + CN.devs.indexOf(v) + '"') + '</div>' : '<div class="ui-nota-t">Nada por ahora.</div>');
    return h;
  }

  // ── Funcionalidades (04/12/2026, mocks aprobados) ──
  //    Lo tildado se ve en la columna Lo que suma (cada línea se corrige con un clic).
  //    «Funcionalidades» abre la encuesta: un bloque por solapa; se tilda y se marca de un clic
  //    (Fase II · A definir · Nota) y al final de cada bloque va «Otro pedido».
  function bloques(v) { var o = []; raices(v).forEach(function (m) { if (!esBase(m) && o.indexOf(m.bloque) < 0) o.push(m.bloque); }); return o; }
  function madresDe(v, b) { return raices(v).filter(function (m) { return m.bloque === b && !esBase(m); }); }
  // Otros pedidos: {id, t (qué pidió), b (bloque), h (horas), f2}; el comentario va en notas[id]. Sin horas = por definir.
  function otrosDe(v) { return v.otros || (v.otros = []); }
  function otroDe(v, id) { return otrosDe(v).filter(function (o) { return o.id === id; })[0] || null; }
  function pendTot(v) { return pend(v).filter(function (m) { return !v.na[m.bloque]; }).length + otrosDe(v).filter(function (o) { return !(Number(o.h) > 0) && !o.f2; }).length; }
  // Seleccionado: por bloque, lo que suma; Por definir; Fase 2. Cada línea es un botón que abre su corrección.
  // Lo que suma desde una pregunta hacia abajo: con horas propias o sin opciones (la pregunta que sólo agrupa no es una línea)
  function suman(v, m) { if (!si(v, m.id) || v.etapa[m.id] === 'futura') return []; var hs = hijas(v, m.id);
    return hs.reduce(function (o, x) { return o.concat(suman(v, x)); }, m.horas > 0 || !hs.length ? [m] : []); }
  // sinF2: en la columna Lo que suma la Fase 2 va aparte, con su precio
  function seleccion(v, sinF2) {
    var H = hEst(v), h = '', hx = function (x) { return H[x.id] != null ? H[x.id] : hMod(v, x); };
    var li = function (acc, id, txt, hs, cls) { return '<button type="button" class="cot-li' + (cls ? ' ' + cls : '') + '" data-fun="' + acc + '" data-id="' + esc(id) + '"><span class="ui-f1">' + txt +
      (v.notas[id] ? ' <span class="cot-li-c" aria-label="Tiene comentario">' + uiIco('chat') + '</span>' : '') + '</span><span class="ui-num">' + (hs === '' ? '' : h1(hs) + ' h') + '</span></button>'; };
    var como = function (x) { var e = v.etapa[x.id];
      return e === 'simple' ? ' <span class="ui-nota-t">· se simplifica · de <span class="ui-num">' + h1(hCat(v, x)) + '</span></span>' : e === 'bonif' ? ' <span class="ui-nota-t">· se bonifica</span>'
        : e === 'reuso' ? ' <span class="ui-nota-t">· se reutiliza</span>' : ''; };
    var nomX = function (x) { return esc(nom(x)) + (x.instancia && v.cant[x.id] > 1 ? ' ×' + v.cant[x.id] : ''); };
    var base = raices(v).filter(function (m) { return esBase(m) && si(v, m.id); });
    if (base.length) h += '<div class="cot-sel-t"><span class="ui-f1">Base del agente</span><span class="ui-num ui-nota-t">' + h1(base.reduce(function (s, m) { return s + hx(m); }, 0)) + ' h</span></div>' +
      li('enc', '__base', esc(base.map(nom).join(', ')), base.reduce(function (s, m) { return s + hx(m); }, 0));
    var hay = false;
    bloques(v).forEach(function (b) {
      if (v.na[b]) return;
      var L = []; madresDe(v, b).forEach(function (m) { if (!si(v, m.id) || v.etapa[m.id] === 'futura') return; L = L.concat(suman(v, m)); });
      var O = otrosDe(v).filter(function (o) { return o.b === b && Number(o.h) > 0 && !o.f2; });
      if (!L.length && !O.length) return; hay = true;
      var tot = L.reduce(function (s, x) { return s + hx(x); }, 0) + O.reduce(function (s, o) { return s + Number(o.h); }, 0);
      h += '<div class="cot-sel-t"><span class="ui-f1">' + esc(b) + '</span><span class="ui-num ui-nota-t">' + h1(tot) + ' h</span></div>' +
        L.map(function (x) { return li('cor', x.id, nomX(x) + como(x), hx(x)); }).join('') +
        O.map(function (o) { return li('otro', o.id, esc(o.t) + ' <span class="ui-nota-t">· otro pedido</span>', Number(o.h)); }).join('');
    });
    if (!hay && !base.length) h += '<div class="ui-nota-t">Lo que tildes en el cuestionario aparece acá.</div>';
    // Por definir: las opciones marcadas, las preguntas en Sí sin opción elegida y los otros pedidos sin horas
    var pe = pend(v).filter(function (m) { return !v.na[m.bloque]; }), oP = otrosDe(v).filter(function (o) { return !(Number(o.h) > 0) && !o.f2; });
    if (pe.length || oP.length) h += '<div class="ui-lat-h u-mt10 ui-p-pendiente">Por definir · <span class="cot-n">' + (pe.length + oP.length) + '</span></div>' +
      pe.map(function (m) { var q = m.padre ? mod(v, m.padre) : null, fh = si(v, m.id) ? hijas(v, m.id) : [];
        if (fh.length) return li('def', m.id, esc(nom(m) + ' · ' + (fh.length === 1 ? fh[0].pregunta || nom(fh[0]) : 'elegí las opciones')), '', 'cot-li-pe');
        return li('def', m.id, esc(q ? (q.pregunta || nom(q)) + ' · ' + (m.pregunta || nom(m)) : (m.pregunta || nom(m))), '', 'cot-li-pe'); }).join('') +
      oP.map(function (o) { return li('otro', o.id, 'Otro pedido · ' + esc(o.t), '', 'cot-li-pe'); }).join('');
    var fu = mods(v).filter(function (m) { return si(v, m.id) && v.etapa[m.id] === 'futura' && !madreFut(v, m.id); }), oF = otrosDe(v).filter(function (o) { return o.f2; });
    if (!sinF2 && (fu.length || oF.length)) h += '<div class="ui-lat-h u-mt10 cot-t-vi">Fase 2</div>' +
      fu.map(function (m) { return li('cor', m.id, nomX(m), hMod(v, m) + tildadas(v, m.id, true).reduce(function (s, x) { return s + hMod(v, x); }, 0), 'cot-li-f2'); }).join('') +
      oF.map(function (o) { return li('otro', o.id, esc(o.t) + ' <span class="ui-nota-t">· otro pedido</span>', Number(o.h) || '', 'cot-li-f2'); }).join('');
    return h;
  }

  // ── La encuesta ──
  var ENC = { b: '', f: '', nota: '', otro: '', ir: false };   // solapa abierta, línea con foco, nota abierta, otro pedido a medio escribir, volver el foco a la línea
  function encAbrir(b) {
    var v = dev(); if (!v || !v.tipo) return;
    ENC.b = b || bloques(v).filter(function (x) { return !v.na[x] && !madresDe(v, x).some(function (m) { return est(v, m.id); }); })[0] || bloques(v)[0] || '__base'; ENC.f = ''; ENC.nota = '';
    var m = modal('m-enc', 'Cuestionario', '<div id="enc-b"></div>',
      '<span class="ui-f1 cot-enc-pie" id="enc-pie"></span><button class="btn bg" data-fun="omitir" id="enc-omi">Omitir bloque</button><button class="btn bp" data-fun="sig" id="enc-sig">Siguiente</button>', 'md-xl');
    // Encabezado fijo al bajar: cliente, proyecto y desarrollo; «Exportar minuta» está sólo acá (09/12/2026)
    var dt = function (l, t) { return '<span><span class="cot-enc-l">' + l + '</span> ' + esc(t) + '</span>'; }, tt = m.querySelector('.mt2'); tt.classList.add('cot-enc-hd');
    tt.innerHTML = dt('Cliente', (empresa() || {}).nombre || 'Sin elegir') + dt('Proyecto', CN.nombre || 'Sin título') + dt('Desarrollo', v.titulo || tipoNom(v.tipo));
    tt.insertAdjacentHTML('afterend', uiBtn('Exportar minuta', 'documento', 's', 'data-fun="minuta"'));
    m.onclick = clickFun; m.onchange = changeFun; m.onkeydown = encTecla;
    m.addEventListener('focusin', function (ev) { var l = ev.target.closest && ev.target.closest('.cot-eo[data-eo]'); if (l) ENC.f = l.getAttribute('data-eo'); });
    m.oninput = function (ev) { if (ev.target.id === 'enc-bus') { limpio(); clearTimeout(_t.bus); _t.bus = setTimeout(encPintar, 200); } };
    encPintar();
  }
  function encBloques(v) { return (raices(v).some(esBase) ? ['__base'] : []).concat(bloques(v)); }
  // Pie: lo que va sumando; y la columna Respuestas, que usa las mismas horas
  function encPie() {
    var v = dev(); if (!v) return;
    set('enc-res', seleccion(v));
    var nF = mods(v).filter(function (m) { return si(v, m.id) && v.etapa[m.id] === 'futura' && !madreFut(v, m.id); }).length + otrosDe(v).filter(function (o) { return o.f2; }).length, nD = pendTot(v);
    set('enc-pie', '<span class="ui-num">' + h1(v.est ? v.est.horas : 0) + '</span> h · <span class="ui-num">' + fmt(total(v)) + '</span><span class="ui-nota-t"> · ' +
      '<span class="ui-p-pendiente"><span class="ui-num">' + nD + '</span> a definir</span> · <span class="ui-p-abono"><span class="ui-num">' + nF + '</span> Fase II</span></span>' +
      '<span class="ui-nota-t cot-enc-teclas">↑ ↓ · Espacio tilda · F D N · Enter siguiente</span>');
  }
  function encPintar() {
    var b = document.getElementById('enc-b'), v = dev(); if (!b || !v) return;
    ENC.otro = (document.getElementById('enc-otro') || {}).value || '';
    var foco = document.activeElement && b.contains(document.activeElement) ? document.activeElement : null, fid = foco && foco.id;
    var bus = ((document.getElementById('enc-bus') || {}).value || '').toLowerCase().trim(), BL = encBloques(v);
    var pe = function (x) { return mods(v).some(function (m) { return m.bloque === x && v.r[m.id] === 'Pendiente'; }) || otrosDe(v).some(function (o) { return o.b === x && !(Number(o.h) > 0) && !o.f2; }); };
    var tab = function (x, i) { var st = x === '__base' ? ' cot-enc-ok' : v.na[x] ? ' cot-enc-om' : pe(x) ? ' cot-enc-pe' : madresDe(v, x).some(function (m) { return est(v, m.id); }) ? ' cot-enc-ok' : '';
      return '<button type="button" class="ui-tab' + (x === ENC.b ? ' on' : '') + st + '" data-fun="enc-b" data-b="' + esc(x) + '"><span class="ui-num">' + (i + 1) + '</span> ' + esc(x === '__base' ? 'Base' : x) + '</button>'; };
    var h = '<div class="cot-tools"><input class="ui-campo ui-f1" id="enc-bus" placeholder="Buscar en el cuestionario…" aria-label="Buscar" value="' + esc(bus) + '">' +
      '<label class="u-row6 u-s11"><input type="checkbox" id="fun-solo"' + (UI.solo ? ' checked' : '') + '> Ver solo lo que falta definir</label></div>' +
      '<div class="ui-tabs cot-enc-tabs">' + BL.map(tab).join('') + '</div><div class="cot-enc-2"><div class="cot-enc-cu">';
    if (bus) h += bloques(v).map(function (x) { var q = encBloque(v, x, bus); return q ? '<div class="cot-sel-t"><span class="ui-f1">' + esc(x) + '</span></div>' + q : ''; }).join('') || '<div class="ui-nota-t">Nada coincide con la búsqueda.</div>';
    else if (ENC.b === '__base') { var HB = hEst(v);
      h += '<div class="cot-enc-q"><div class="cot-enc-qt">Base del agente · siempre incluida</div><div class="cot-enc-ops">' + raices(v).filter(esBase).map(function (m) {
        return '<div class="cot-eo"><label class="u-row6 ui-f1"><input type="checkbox"' + (si(v, m.id) ? ' checked' : '') + ' data-resp="' + esc(m.id) + '" data-k="base"> <span class="cot-eo-n">' + esc(nom(m)) +
          ' <span class="ui-num cot-eo-h">(' + h1(HB[m.id] != null ? HB[m.id] : m.horas * m.factor) + ' h)</span></span></label></div>'; }).join('') + '</div></div>'; }
    else if (v.na[ENC.b]) h += '<div class="cot-enc-om-t"><span class="ui-nota-t ui-f1">Bloque omitido: todo queda en No.</span>' + uiBtn('Volver a contestar', 'repetir', 's', 'data-fun="reabrir" data-b="' + esc(ENC.b) + '"') + '</div>';
    else h += encBloque(v, ENC.b, '');
    var tx = (b.querySelector('.cot-enc-tabs') || {}).scrollLeft || 0, ry = (b.querySelector('.cot-enc-r') || {}).scrollTop || 0;
    b.innerHTML = h + '</div><div class="cot-enc-r"><div class="ui-lat-h">Respuestas</div><div id="enc-res"></div></div></div>';
    // Las solapas van en una línea: conservan el desplazamiento y la elegida queda siempre a la vista
    var tb = b.querySelector('.cot-enc-tabs'), to = tb.querySelector('.on'); tb.scrollLeft = tx;
    if (to) { var rt = tb.getBoundingClientRect(), ro = to.getBoundingClientRect(); if (ro.left < rt.left || ro.right > rt.right) tb.scrollLeft += ro.left - rt.left - (rt.width - ro.width) / 2; }
    if (ENC.otro) { var ot = document.getElementById('enc-otro'); if (ot) ot.value = ENC.otro; }
    encPie(); b.querySelector('.cot-enc-r').scrollTop = ry;
    var ult = BL.indexOf(ENC.b) === BL.length - 1, sig = document.getElementById('enc-sig'), omi = document.getElementById('enc-omi');
    if (sig) sig.textContent = ult ? 'Terminar' : 'Siguiente';
    if (omi) omi.disabled = ENC.b === '__base' || !!v.na[ENC.b];
    // El foco vuelve a donde estaba: la línea, la nota o el campo
    var f = ENC.nota ? b.querySelector('[data-nota="' + ENC.nota + '"]') : fid ? document.getElementById(fid) : ENC.f ? b.querySelector('[data-eo="' + ENC.f + '"]') : null;
    if (f && (foco || ENC.nota || ENC.ir)) { ENC.ir = false; f.focus(); if (f.id === 'enc-bus') f.setSelectionRange(f.value.length, f.value.length); }
  }
  // Un bloque: sus preguntas numeradas, las opciones debajo de cada una y «Otro pedido» al final
  function encBloque(v, b, bus) {
    var n = 0, nb = encBloques(v).indexOf(b) + 1, qs = madresDe(v, b).filter(function (m) {
      if (bus) return _normEst((m.pregunta || '') + ' ' + m.nombre + ' ' + hijas(v, m.id).map(function (x) { return (x.pregunta || '') + ' ' + x.nombre; }).join(' ')).indexOf(_normEst(bus)) >= 0;
      if (!UI.solo) return true; var dl = function (x) { return v.r[x.id] === 'Pendiente' || hijas(v, x.id).some(dl); }; return dl(m);
    });
    var h = qs.map(function (m) { n++; return encPreg(v, m, nb + '.' + n); }).join('');
    if (bus) return h;
    var O = otrosDe(v).filter(function (o) { return o.b === b; });
    return h + '<div class="cot-enc-q"><div class="cot-enc-qt"><span class="ui-num">' + nb + '.' + (n + 1) + '</span> ¿Pidió algo más que no esté en la lista?</div><div class="cot-enc-otros">' +
      O.map(function (o) { var hh = Number(o.h) > 0;
        return '<div class="cot-eo' + (o.f2 ? ' cot-eo-f' : hh ? '' : ' cot-eo-d') + '"><span class="ui-f1 cot-eo-n">' + esc(o.t) + ' <span class="ui-nota-t">· ' + (hh ? '<span class="ui-num">' + h1(o.h) + '</span> h' : 'se cotiza después') + '</span></span>' +
          uiIb('cerrar', 'Quitar', '', 'data-fun="otro-quitar" data-id="' + esc(o.id) + '"') + '</div>'; }).join('') +
      '<input class="fc cot-enc-otro" id="enc-otro" placeholder="Otro pedido · Enter para agregar" maxlength="200"></div></div>';
  }
  // Una pregunta: título (naranja si algo quedó a definir) y sus opciones; lo tildado con opciones propias las abre justo debajo.
  // Una pregunta con horas propias es también una línea para tildar.
  function encPreg(v, m, num) {
    var dl = function (x) { return v.r[x.id] === 'Pendiente' || hijas(v, x.id).some(dl); };
    var ops = function (q, sub) { return '<div class="cot-enc-ops' + (sub ? ' cot-enc-sub' : '') + '">' + lineas(v, q, sub).map(function (x) {
      return encLinea(v, x) + (x !== q && si(v, x.id) && hijas(v, x.id).length ? ops(x, true) : ''); }).join('') + '</div>'; };
    return '<div class="cot-enc-q"><div class="cot-enc-qt' + (dl(m) ? ' ui-p-pendiente' : '') + '"><span class="ui-num">' + num + '</span> ' + esc(m.pregunta || nom(m)) + '</div>' + ops(m, false) + '</div>';
  }
  function lineas(v, m, sub) { var hs = hijas(v, m.id); return hs.length ? (m.horas > 0 && !sub ? [m] : []).concat(hs) : [m]; }
  // Una línea: tilde, nombre (horas) y las marcas de un clic
  function encLinea(v, x) {
    var q = esc(x.id), r = v.r[x.id], e = v.etapa[x.id], on = r === 'Sí', st = r === 'Pendiente' ? 'd' : on && e === 'futura' ? 'f' : '';
    var mk = function (k, t, tip, act) { return '<button type="button" class="cot-mk cot-mk-' + k + (act ? ' on' : '') + '" data-fun="mk" data-k="' + k + '" data-id="' + q + '" data-tip="' + tip + '" tabindex="-1">' + t + '</button>'; };
    return '<div class="cot-eo' + (st ? ' cot-eo-' + st : '') + '" tabindex="-1" data-eo="' + q + '"><label class="u-row6 ui-f1"><input type="checkbox" tabindex="-1"' + (on ? ' checked' : '') + ' data-resp="' + q + '" data-k="op">' +
      ' <span class="cot-eo-n">' + esc(x.pregunta && x.padre ? x.pregunta : nom(x)) + ' <span class="ui-num cot-eo-h">(' + h1(hMod(v, x)) + ' h)</span></span></label>' +
      mk('f', 'Fase II', 'Fase II: no suma al precio de hoy (F)', st === 'f') +
      mk('d', 'A definir', 'Por definir: no suma hasta definirse (D)', st === 'd') + mk('n', 'Nota', 'Nota rápida (N)', !!v.notas[x.id]) + '</div>' +
      (ENC.nota === x.id ? '<div class="cot-eo-nota"><input class="fc" data-nota="' + q + '" value="' + esc(v.notas[x.id] || '') + '" placeholder="Nota rápida · Enter para cerrar" maxlength="500"></div>' : '');
  }
  // Tildar una opción: su línea de madres queda en Sí; destildar la última opción deja la pregunta sin contestar
  function tildar(v, id, on) {
    if (on) { v.r[id] = 'Sí'; if (madreFut(v, id)) v.etapa[id] = 'futura';
      var m = mod(v, id); while (m && m.padre) { var q = mod(v, m.padre); if (!q) break; if (v.r[q.id] !== 'Sí') v.r[q.id] = 'Sí'; m = q; } }
    else { delete v.r[id]; delete v.etapa[id]; limpiar(v, id); soltar(v, id); }
  }
  function soltar(v, id) { var m = mod(v, id), q = m && m.padre ? mod(v, m.padre) : null; if (!q || esBase(q) || q.horas > 0 || v.r[q.id] !== 'Sí') return;
    if (!hijas(v, q.id).some(function (x) { return si(v, x.id); })) { delete v.r[q.id]; delete v.etapa[q.id]; soltar(v, q.id); } }
  // A definir: no suma, ni ella ni la pregunta que sólo estaba en Sí por ella
  function aDefinir(v, id) { delete v.etapa[id]; limpiar(v, id); v.r[id] = 'Pendiente'; soltar(v, id); }
  // Guardar un Por definir lo cierra: lo que quedó sin tildar es No
  function cerrarDef(v, qid) { var q = mod(v, qid), hs = hijas(v, qid);
    hs.forEach(function (x) { if (!si(v, x.id) && (v.r[x.id] === 'Pendiente' || !v.r[x.id])) { v.r[x.id] = 'No'; delete v.etapa[x.id]; limpiar(v, x.id); } });
    if (!hs.some(function (x) { return si(v, x.id); }) && !(q.horas > 0 && si(v, q.id))) { v.r[q.id] = 'No'; delete v.etapa[q.id]; limpiar(v, q.id); } }
  // Las marcas: Fase II · A definir · Nota. Tocar la marca prendida la apaga. «Se reutiliza» se elige al corregir la línea.
  function marcar(v, id, k) {
    if (k === 'n') { ENC.nota = ENC.nota === id ? '' : id; ENC.f = id; return encPintar(); }
    ENC.nota = '';
    if (k !== 'd' && madreFut(v, id)) return toast('Está en Fase II porque su pregunta lo está', 'inf');
    var r = v.r[id], e = v.etapa[id], ya = k === 'd' ? r === 'Pendiente' : r === 'Sí' && e === 'futura';
    if (e === 'futura') futHijas(v, id, false);
    if (k === 'd') { if (ya) tildar(v, id, false); else aDefinir(v, id); }
    else if (ya) delete v.etapa[id];
    else { tildar(v, id, true); v.etapa[id] = 'futura'; futHijas(v, id, true); if (v.hs) delete v.hs[id]; }
    if (v.reu && v.etapa[id] !== 'reuso') delete v.reu[id];
    ENC.f = id; ENC.ir = true; cambio();
  }
  // Omitir: todo el bloque queda en No. Lo que ya estaba cargado se borra, con aviso: si no, seguiría sumando sin verse.
  async function omitir(v, b) {
    if (!b || b === '__base') return;
    var ids = []; (function baja(L) { L.forEach(function (m) { ids.push(m.id); baja(hijas(v, m.id)); }); })(madresDe(v, b));
    var O = otrosDe(v).filter(function (o) { return o.b === b; }), n = ids.filter(function (id) { return v.r[id] === 'Pendiente' || (si(v, id) && (mod(v, id).horas > 0 || !hijas(v, id).length)); }).length + O.length;
    if (n && !(await ask('«' + b + '» tiene ' + n + (n === 1 ? ' respuesta cargada. Se borra' : ' respuestas cargadas. Se borran') + ' y el bloque queda en No.', 'Omitir bloque', { ok: 'Omitir' }))) return;
    ids.forEach(function (id) { delete v.r[id]; delete v.etapa[id]; });
    v.otros = otrosDe(v).filter(function (o) { return o.b !== b; }); O.forEach(function (o) { delete v.notas[o.id]; });
    v.na[b] = true; ENC.nota = ''; cambio();
  }
  function encIr(d) { var v = dev(), BL = encBloques(v), i = BL.indexOf(ENC.b) + d;
    if (i >= BL.length) return closeM('m-enc');
    ENC.b = BL[Math.max(0, i)]; ENC.f = ''; ENC.nota = ''; var bu = document.getElementById('enc-bus'); if (bu) bu.value = '';
    encPintar(); var c = document.querySelector('#enc-b .cot-eo[data-eo]'); if (c) { c.focus(); ENC.f = c.getAttribute('data-eo'); } }
  // Teclado: ↑ ↓ recorren, Espacio tilda, F D N marcan, Enter pasa al bloque siguiente
  function encTecla(ev) {
    var t = ev.target, v = dev();
    if (t.hasAttribute && t.hasAttribute('data-nota') && ev.key === 'Enter') { ev.preventDefault(); t.blur(); ENC.nota = ''; ENC.ir = true; return encPintar(); }
    if (t.id === 'enc-otro' && ev.key === 'Enter') { ev.preventDefault(); var tx = t.value.trim(); if (!tx) return;
      var nn = otrosDe(v).reduce(function (s, o) { return Math.max(s, Number(String(o.id).replace(/\D/g, '')) || 0); }, 0) + 1;
      otrosDe(v).push({ id: 'OTRO-' + nn, t: tx, b: ENC.b, h: 0, f2: false }); t.value = ''; cambio(); var o2 = document.getElementById('enc-otro'); if (o2) o2.focus(); return; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== 'checkbox') return;
    var l = t.closest && t.closest('.cot-eo[data-eo]'), L = [].slice.call(document.querySelectorAll('#enc-b .cot-eo[data-eo]')), i = L.indexOf(l);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); var n = L[Math.max(0, Math.min(L.length - 1, i + (ev.key === 'ArrowDown' ? 1 : -1)))]; if (n) { n.focus(); ENC.f = n.getAttribute('data-eo'); } return; }
    if (ev.key === 'Enter' && !t.closest('button')) { ev.preventDefault(); return encIr(1); }
    if (!l) return; var id = l.getAttribute('data-eo');
    if (ev.key === ' ') { ev.preventDefault(); ENC.f = id; ENC.nota = ''; ENC.ir = true; tildar(v, id, !si(v, id)); return cambio(); }
    var k = ev.key.toLowerCase(); if ('fdn'.indexOf(k) >= 0 && k.length === 1 && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); marcar(v, id, k); }
  }

  // ── Corregir una línea (ventana A), responder un Por definir y cotizar un Otro pedido ──
  //    Los cambios se ven en el momento; Cancelar vuelve a como estaba al abrir.
  var FC = null;
  function fcAbrir(tipo, id) {
    var v = dev(); if (!v) return;
    FC = { tipo: tipo, id: id, snap: JSON.stringify({ r: v.r, etapa: v.etapa, hs: v.hs || {}, reu: v.reu || {}, notas: v.notas, cant: v.cant, ext: v.ext, na: v.na, otros: otrosDe(v) }) };
    var x = mod(v, id), q = x;
    // Por definir: se contesta la pregunta de la opción marcada, o la propia si ya está en Sí y le faltan las suyas
    if (tipo === 'def') { if (v.r[id] === 'Pendiente' && x.padre && mod(v, x.padre)) q = mod(v, x.padre); FC.q = q.id; }
    var tit = tipo === 'otro' ? 'Otro pedido' : tipo === 'def' ? (q.pregunta || nom(q)) : nom(x);
    var izq = tipo === 'def' ? '' : '<button class="btn bg cot-pie-izq" data-fc="quitar">' + ico('borrar') + ' Quitar</button>';
    var m = modal('m-fc', tit, '<div id="fc-b"></div>', izq + '<button class="btn bg" data-fc="cancelar">Cancelar</button><button class="btn bp" data-fc="ok">Guardar</button>', 'md-sm');
    m.onclick = function (ev) { if (ev.target.closest('[data-cerrar]')) return fcAccion('cancelar');   // la cruz también descarta
      var b = ev.target.closest('[data-fc]'); if (!b || b.tagName === 'INPUT') return clickFun(ev); fcAccion(b.getAttribute('data-fc')); };
    m.alDescartar = function () { fcAccion('cancelar'); };   // salir por el menú también descarta
    m.onmousedown = function (ev) { if (ev.target === m) ev.stopPropagation(); };   // un clic afuera no la cierra: se sale con Guardar, Cancelar o la cruz
    m.onchange = function (ev) { var t = ev.target;
      if (t.getAttribute('data-fc') === 'def') { var vv = dev(); if (t.checked) aDefinir(vv, FC.id); else tildar(vv, FC.id, true); return cambio(); }
      if (t.getAttribute('data-fc') === 'f2') { var v2 = dev(); tildar(v2, FC.id, true); if (t.checked) v2.etapa[FC.id] = 'futura'; else delete v2.etapa[FC.id]; futHijas(v2, FC.id, t.checked); return cambio(); }
      if (FC.tipo !== 'otro') return changeFun(ev); };
    fcPintar();
  }
  function fcPintar() {
    var b = document.getElementById('fc-b'), v = dev(); if (!b || !FC || !v) return;
    var fg = function (l, c, id) { return '<div class="fg"><label class="fl"' + (id ? ' for="' + id + '"' : '') + '>' + l + '</label>' + c + '</div>'; };
    var com = function (id) { return fg('Comentario', '<textarea class="fc" rows="2" maxlength="500" id="fc-com" data-nota="' + esc(id) + '" placeholder="Lo que dijo el cliente, dudas, condiciones…">' + esc(v.notas[id] || '') + '</textarea>', 'fc-com'); };
    var chk = function (k, on, t, ayuda) { return '<div class="fg"><label class="u-row6"><input type="checkbox" data-fc="' + k + '"' + (on ? ' checked' : '') + '> ' + t + '</label><div class="ui-nota-t cot-sang">' + ayuda + '</div></div>'; };
    if (FC.tipo === 'otro') { var o = otroDe(v, FC.id) || {};
      b.innerHTML = fg('Qué pidió', '<input class="fc" id="fc-ot-t" maxlength="200" value="' + esc(o.t || '') + '">', 'fc-ot-t') +
        '<div class="g2">' + fg('Bloque', '<select class="fc" id="fc-ot-b">' + bloques(v).map(function (x) { return '<option' + (x === o.b ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>', 'fc-ot-b') +
        fg('Horas', '<input class="fc ui-num" type="number" min="0" step="0.5" id="fc-ot-h" value="' + (Number(o.h) > 0 ? o.h : '') + '" placeholder="Sin horas: queda por definir">', 'fc-ot-h') + '</div>' +
        fg('Comentario', '<textarea class="fc" rows="2" maxlength="500" id="fc-ot-c">' + esc(v.notas[FC.id] || '') + '</textarea>', 'fc-ot-c') +
        '<label class="u-row6"><input type="checkbox" id="fc-ot-f2"' + (o.f2 ? ' checked' : '') + '> Pasar a Fase II</label>';
      return; }
    var x = mod(v, FC.id); if (!x) return;
    if (FC.tipo === 'def') { var q = mod(v, FC.q), L = lineas(v, q, si(v, q.id));
      b.innerHTML = '<div class="ui-nota-t u-mb6">Tildá lo que confirmó el cliente: suma. Al guardar, lo que quede sin tildar es No.</div><div class="cot-fc-ops">' +
        L.map(function (y) { return '<label class="u-row6"><input type="checkbox"' + (si(v, y.id) ? ' checked' : '') + ' data-resp="' + esc(y.id) + '" data-k="op"> <span' + (v.r[y.id] === 'Pendiente' ? ' class="ui-p-pendiente"' : '') + '>' +
          esc(y === q ? 'Sí, lo quiere' : (y.pregunta || nom(y))) + ' <span class="ui-num ui-nota-t">(' + h1(hMod(v, y)) + ' h)</span></span></label>'; }).join('') + '</div>' +
        '<div class="cot-fc-sec">' + com(q.id) + '</div>';
      return; }
    var e = v.etapa[x.id] || '', fu = e === 'futura', u = (v.reu || {})[x.id] || {}, q2 = esc(x.id);
    var h = '<div class="ui-nota-t u-mb6">Catálogo <span class="ui-num">' + h1(hCat(v, x)) + ' h</span> · queda en <span class="ui-num">' + h1(si(v, x.id) && !fu ? hMod(v, x) : 0) + ' h</span></div>' + com(x.id) +
      chk('def', v.r[x.id] === 'Pendiente', 'Requiere definición', 'No suma horas hasta definirse.') +
      (madreFut(v, x.id) ? '<div class="ui-nota-t">Está en Fase II porque su pregunta lo está.</div>' : chk('f2', fu, 'Pasar a Fase II', 'Se cotiza aparte y baja el precio de hoy.'));
    if (si(v, x.id) && !fu) {
      var sel = '<select class="fc" id="fc-est" data-est="' + q2 + '">' + ESTADOS.filter(function (k) { return k[0] !== 'futura'; }).map(function (k) { return '<option value="' + k[0] + '"' + (k[0] === e ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>';
      var dato = e === 'simple' ? fg('Horas reducidas · de <span class="ui-num">' + h1(hCat(v, x)) + '</span>', '<input class="fc ui-num" type="number" min="0" step="0.5" data-hs="' + q2 + '" value="' + esc((v.hs || {})[x.id] || '') + '">')
        : e === 'reuso' ? fg('Viene de', '<select class="fc" data-reu-de="' + q2 + '"><option value="otro"' + (u.de !== 'cliente' ? ' selected' : '') + '>Otro cliente o GIWA</option><option value="cliente"' + (u.de === 'cliente' ? ' selected' : '') + '>Este cliente</option></select>') +
            '</div><div class="g2">' + fg('Horas reales de adaptación', '<input class="fc ui-num" type="number" min="0" step="0.5" data-reu-h="' + q2 + '" value="' + esc(u.h != null ? u.h : '') + '">') + '<div></div>'
        : e === 'bonif' ? fg('&nbsp;', '<div class="ui-nota-t cot-fc-nt">El cliente la ve bonificada.</div>') : '<div></div>';
      var sub = hijas(v, x.id);
      h += '<div class="cot-fc-sec">' + (sub.length ? '<div class="cot-fc-ops u-mb10">' + sub.map(function (y) { return '<label class="u-row6"><input type="checkbox"' + (si(v, y.id) ? ' checked' : '') + ' data-resp="' + esc(y.id) + '" data-k="op"> <span>' +
          esc(y.pregunta || nom(y)) + ' <span class="ui-num ui-nota-t">(' + h1(hCat(v, y)) + ' h)</span></span></label>'; }).join('') + '</div>' : '') +
        '<div class="g2">' + fg('Estado', sel, 'fc-est') + dato + '</div>' +
        (x.instancia ? '<div class="g2">' + fg('Cantidad', '<input class="fc ui-num" type="number" min="1" id="fc-cant" data-cant="' + q2 + '" value="' + (v.cant[x.id] || 1) + '">', 'fc-cant') + '<div></div></div>' : '') +
        (conServ(x) ? '<div class="fg"><label class="fl">Servicios o licencias</label>' + extServ(v, x) + '</div>' : '') + '</div>';
    }
    b.innerHTML = h;
  }
  function fcAccion(a) {
    var v = dev(); if (!FC) return closeM('m-fc');
    if (a === 'cancelar') { Object.assign(v, JSON.parse(FC.snap)); FC = null; closeM('m-fc'); return cambio(); }
    if (FC.tipo === 'otro' && a === 'ok') { var o = otroDe(v, FC.id), g = function (id) { return document.getElementById(id); };
      if (o) { o.t = g('fc-ot-t').value.trim() || o.t; o.b = g('fc-ot-b').value; o.h = Math.max(0, Number(g('fc-ot-h').value) || 0); o.f2 = g('fc-ot-f2').checked;
        var c = g('fc-ot-c').value.trim(); if (c) v.notas[o.id] = c; else delete v.notas[o.id]; } }
    if (FC.tipo === 'def' && a === 'ok') cerrarDef(v, FC.q);
    if (a === 'quitar') { if (FC.tipo === 'otro') { v.otros = otrosDe(v).filter(function (o) { return o.id !== FC.id; }); delete v.notas[FC.id]; } else tildar(v, FC.id, false); }
    FC = null; closeM('m-fc'); cambio();
  }
  function opciones(v, id, niv) {
    return hijas(v, id).map(function (m) { var on = si(v, m.id), fu = v.etapa[m.id] === 'futura', hh = hMod(v, m);
      return '<div class="cot-op" style="--niv:' + niv + '"><div class="cot-op-l"><label class="u-row6 ui-f1"><input type="checkbox"' + (on ? ' checked' : '') + ' data-resp="' + esc(m.id) + '" data-k="op"> ' +
        '<span class="ui-f1' + (fu ? ' ui-p-abono' : '') + '">' + esc(m.pregunta || m.nombre) + '</span></label>' + (hh ? '<span class="ui-num ui-nota-t">' + h1(hh) + ' h</span>' : '') +
        (on && !madreFut(v, m.id) ? estSel(v, m.id) : '') + '</div>' +
        (on && !madreFut(v, m.id) ? estExtra(v, m) : '') + (on ? extras(v, m) + (m.efecto === 'Integración' || /sistema/i.test(m.nombre) ? nota(v, m) : '') + opciones(v, m.id, niv + 1) : '') + '</div>'; }).join('');
  }
  function nota(v, m) { return '<textarea class="fc cot-nota" rows="1" maxlength="500" placeholder="Nota…" data-nota="' + esc(m.id) + '">' + esc(v.notas[m.id] || '') + '</textarea>'; }
  // Cantidad (por instancia) y servicios o licencias con quién los paga
  function extras(v, m) { return (m.instancia ? '<div class="u-row8 u-s11-mt">Cantidad <input class="fc u-wauto" type="number" min="1" value="' + (v.cant[m.id] || 1) + '" data-cant="' + esc(m.id) + '"></div>' : '') + extServ(v, m); }
  function conServ(m) { return m.efecto === 'Licencia' || m.efecto === 'Integración'; }
  function extServ(v, m) {
    var h = '';
    if (conServ(m)) {
      var x = v.ext[m.id] || { paga: 'Cliente', items: [] }, L = C.ini.contrataciones;
      items(x).forEach(function (y, i) { var c = L.filter(function (k) { return k.id === y.cid; })[0]; if (!c) return;
        h += '<div class="u-row8 u-s11-mt"><span class="ui-f1">' + esc(c.producto) + '</span><input class="fc u-wauto" type="number" min="0" value="' + y.cantidad + '" data-extq="' + esc(m.id) + '" data-i="' + i + '">' +
          uiIb('cerrar', 'Quitar', '', 'data-fun="ext-quitar" data-id="' + esc(m.id) + '" data-i="' + i + '"') + '</div>'; });
      var cats = []; L.forEach(function (c) { if (cats.indexOf(c.categoria) < 0) cats.push(c.categoria); });
      h += '<div class="u-row8"><select class="fc ui-f1" data-extadd="' + esc(m.id) + '"><option value="">+ Agregar servicio o licencia</option>' +
        cats.map(function (k) { return '<optgroup label="' + esc(k || 'Otros') + '">' + L.filter(function (c) { return c.categoria === k; }).map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.producto) + '</option>'; }).join('') + '</optgroup>'; }).join('') + '</select>' +
        (/app|web|crm|erp/i.test(v.tipo + ' ' + tipoNom(v.tipo)) || /portal|webapp|infra|hosting|base de datos/i.test(m.bloque + ' ' + m.nombre) ? uiBtn('Evaluar costos', 'buscar', 's', 'data-fun="eval" data-id="' + esc(m.id) + '"') : '') + '</div>';
      if (items(x).length) h += '<label class="u-row6 u-s11-mt"><input type="checkbox"' + (x.paga === 'GIWA' ? ' checked' : '') + ' data-extpaga="' + esc(m.id) + '"> Lo paga GIWA · <span class="ui-num">' + fmt(extTot(x)) + '/mes</span></label>';
    }
    return h;
  }
  // Responder: Sí / No / Por definir (madres) o tildar (opciones). Si la madre va a etapa futura, lo de abajo también.
  function limpiar(v, id) { hijas(v, id).forEach(function (x) { delete v.r[x.id]; delete v.etapa[x.id]; limpiar(v, x.id); }); }
  function futHijas(v, id, on) { hijas(v, id).forEach(function (x) { if (v.r[x.id] === 'Sí') { if (on) v.etapa[x.id] = 'futura'; else delete v.etapa[x.id]; } futHijas(v, x.id, on); }); }
  function madreFut(v, id) { var m = mod(v, id); while (m && m.padre) { if (v.etapa[m.padre] === 'futura') return true; m = mod(v, m.padre); } return false; }
  function responder(id, k) {
    var v = dev();
    if (!k) { delete v.r[id]; delete v.etapa[id]; limpiar(v, id); }
    else { v.r[id] = k; if (k === 'Sí' && madreFut(v, id)) v.etapa[id] = 'futura'; if (k !== 'Sí') { delete v.etapa[id]; limpiar(v, id); } }
    cambio();
  }
  function refrescar() { if (abierto('m-enc')) encPintar(); if (abierto('m-fc')) fcPintar(); }
  // La encuesta aplica al momento: al cerrarla no hay nada sin guardar que avisar
  function limpio() { var m = document.getElementById('m-enc'); if (m) delete m.dataset.sucio; }
  function cambio() { limpio(); refrescar(); repintar(); estimar(CN.i); auto(); }
  function clickFun(ev) {
    var b = ev.target.closest('[data-resp],[data-fun]'); if (!b || b.tagName === 'INPUT') return;
    var v = dev();
    if (b.hasAttribute('data-resp')) return responder(b.getAttribute('data-resp'), b.getAttribute('data-k'));
    var a = b.getAttribute('data-fun'), id = b.getAttribute('data-id');
    if (a === 'enc') return encAbrir(id === '__base' ? '__base' : '');
    if (a === 'enc-b') { ENC.b = b.getAttribute('data-b'); ENC.f = ''; ENC.nota = ''; var bu = document.getElementById('enc-bus'); if (bu) bu.value = ''; return encPintar(); }
    if (a === 'sig') return encIr(1);
    if (a === 'minuta') return minuta();
    if (a === 'mk') return marcar(v, id, b.getAttribute('data-k'));
    if (a === 'omitir') return omitir(v, ENC.b);
    if (a === 'reabrir') { delete v.na[b.getAttribute('data-b')]; return cambio(); }
    if (a === 'otro-quitar') { v.otros = otrosDe(v).filter(function (o) { return o.id !== id; }); delete v.notas[id]; return cambio(); }
    if (a === 'cor' || a === 'def' || a === 'otro') return fcAbrir(a, id);
    if (a === 'ext-quitar') { extSet(id, function (x) { x.items.splice(Number(b.getAttribute('data-i')), 1); }); return; }
    if (a === 'eval') return evaluar(id);
  }
  function changeFun(ev) {
    var t = ev.target, v = dev();
    if (t.id === 'fun-solo') { UI.solo = t.checked; limpio(); return refrescar(); }
    if (t.hasAttribute('data-resp') && t.type === 'checkbox' && t.getAttribute('data-k') === 'op') { var op = t.getAttribute('data-resp'); ENC.f = op; ENC.nota = ''; tildar(v, op, t.checked); return cambio(); }
    if (t.hasAttribute('data-resp') && t.type === 'checkbox') return responder(t.getAttribute('data-resp'), t.checked ? 'Sí' : (t.getAttribute('data-k') === 'base' ? 'No' : ''));
    if (t.hasAttribute('data-nota')) { var id = t.getAttribute('data-nota'); if (t.value.trim()) v.notas[id] = t.value.trim(); else delete v.notas[id];
      var mn = document.querySelector('#enc-b .cot-mk-n[data-id="' + id + '"]'); if (mn) mn.classList.toggle('on', !!v.notas[id]);
      limpio(); repintar(); return auto(); }
    if (t.hasAttribute('data-est')) { var ei = t.getAttribute('data-est'), ea = v.etapa[ei] || '', en = t.value;
      if (en) v.etapa[ei] = en; else delete v.etapa[ei];
      if ((ea === 'futura') !== (en === 'futura')) futHijas(v, ei, en === 'futura');
      if (en !== 'simple' && v.hs) delete v.hs[ei]; if (en !== 'reuso' && v.reu) delete v.reu[ei];
      return cambio(); }
    if (t.hasAttribute('data-hs')) { v.hs = v.hs || {}; var hv = Number(t.value) || 0; if (hv > 0) v.hs[t.getAttribute('data-hs')] = hv; else delete v.hs[t.getAttribute('data-hs')]; return cambio(); }
    if (t.hasAttribute('data-reu-de') || t.hasAttribute('data-reu-h')) { v.reu = v.reu || {}; var ri = t.getAttribute('data-reu-de') || t.getAttribute('data-reu-h'), ru = v.reu[ri] || {};
      if (t.hasAttribute('data-reu-de')) ru.de = t.value; else ru.h = t.value === '' ? null : Math.max(0, Number(t.value) || 0);
      v.reu[ri] = ru; return cambio(); }
    if (t.hasAttribute('data-cant')) { v.cant[t.getAttribute('data-cant')] = Math.max(1, Number(t.value) || 1); return cambio(); }
    if (t.hasAttribute('data-extadd') && t.value) { var cid = t.value; return extSet(t.getAttribute('data-extadd'), function (x) { x.items.push({ cid: cid, cantidad: 1 }); }); }
    if (t.hasAttribute('data-extq')) { var i = Number(t.getAttribute('data-i')), n = Number(t.value) || 0; return extSet(t.getAttribute('data-extq'), function (x) { if (x.items[i]) x.items[i].cantidad = n; }); }
    if (t.hasAttribute('data-extpaga')) { var g = t.checked; return extSet(t.getAttribute('data-extpaga'), function (x) { x.paga = g ? 'GIWA' : 'Cliente'; }); }
  }
  function extSet(id, fn) {
    var v = dev(), x = v.ext[id] || { paga: 'Cliente', items: [] }; x.items = items(x); fn(x);
    x.items = x.items.filter(function (y) { return y.cid && y.cantidad > 0; });
    if (x.items.length || id === '_terceros') v.ext[id] = x; else delete v.ext[id];
    cambio(); if (abierto('m-ter')) terPintar();
  }
  // «Evaluar costos» (calcularHerramientas): la más económica, una intermedia y la recomendada
  function evaluar(id) {
    var c = { categoria: 'Hosting', backend: true, db: true, evitar_tarjeta: false, presupuesto: 'Bajo', complejidad: 'Baja', costo_max: '' };
    var s = function (k, ops) { return '<select class="fc" data-ev="' + k + '">' + ops.map(function (o) { return '<option' + (c[k] === o ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select>'; };
    var ck = function (k, t) { return '<label class="u-row6 u-s11"><input type="checkbox" data-ev="' + k + '"' + (c[k] ? ' checked' : '') + '> ' + t + '</label>'; };
    var m = modal('m-ev', 'Evaluar costos de infraestructura',
      '<div class="g2"><div class="fg"><label class="fl">Qué se busca</label>' + s('categoria', ['Hosting', 'Base de datos', 'App no-code', 'Automatización', 'IA']) + '</div>' +
      '<div class="fg"><label class="fl">Presupuesto</label>' + s('presupuesto', ['Bajo', 'Medio', 'Alto']) + '</div>' +
      '<div class="fg"><label class="fl">Complejidad</label>' + s('complejidad', ['Baja', 'Media', 'Alta']) + '</div>' +
      '<div class="fg"><label class="fl">Costo máximo USD por mes</label><input class="fc u-tr" type="number" min="0" data-ev="costo_max"></div></div>' +
      ck('backend', 'Necesita backend') + ck('db', 'Necesita base de datos') + ck('evitar_tarjeta', 'Evitar tarjeta (el cliente no tiene)') + '<div id="ev-res" class="u-mt10"></div>',
      '<button class="btn bg" data-cerrar="m-ev">Cerrar</button><button class="btn bp" data-ev-ir="1">Evaluar</button>');
    m.onclick = async function (ev) {
      var b = ev.target.closest('[data-ev-ir],[data-ev-elegir]'); if (!b) return;
      if (b.hasAttribute('data-ev-elegir')) { var cid = b.getAttribute('data-ev-elegir'); closeM('m-ev'); return extSet(id, function (x) { x.items.push({ cid: cid, cantidad: 1 }); }); }
      m.querySelectorAll('[data-ev]').forEach(function (x) { c[x.getAttribute('data-ev')] = x.type === 'checkbox' ? x.checked : x.value; });
      try { var r = await rpc('cot_herramientas', { c: c });
        set('ev-res', !r.opciones.length ? '<div class="ui-nota-t">Ninguna herramienta de esa categoría cumple lo pedido.</div>' : r.opciones.map(function (o) {
          return '<div class="ui-linea"><span class="ui-f1"><b>' + esc(o.rol) + '</b> · ' + esc(o.producto) + '<div class="ui-nota-t">' + esc(o.ideal || '') + ' · <span class="ui-num">' + o.puntos + '</span> de <span class="ui-num">' + r.maximo + '</span> puntos</div></span>' +
            '<span class="ui-num">' + fmt(o.usd, 'USD') + '/mes</span>' + uiBtn('Elegir', 'check', 's', 'data-ev-elegir="' + esc(o.cid) + '"') + '</div>'; }).join('')); }
      catch (e) { set('ev-res', '<div class="ui-p-error">' + esc(e.message) + '</div>'); }
    };
  }

  // ── Popups de Incluye ──
  function incPop(id) {
    var v = dev(), m0 = mod(v, id); if (!m0) return;
    var m = modal('m-inc', m0.bloque, '<div id="inc-b"></div>', '<button class="btn bp" data-cerrar="m-inc">Listo</button>');
    var pinta = function () { set('inc-b', opciones(v, id, 0) || '<div class="ui-nota-t">No tiene opciones.</div>'); };
    m.onchange = function (ev) { changeFun(ev); pinta(); }; m.onclick = function (ev) { clickFun(ev); }; pinta();
  }
  // Costos asociados (mock aprobado): tildás los servicios de Contrataciones, cargás la cantidad por mes y tocás de quién es.
  // Los externos se cargan a mano (nombre, monto, mensual o único), como lo de URBA.
  function terPintar() {
    var v = dev(), x = v.ext._terceros || { items: [] }, L = C.ini.contrataciones, its = items(x);
    var de = function (cid) { return its.filter(function (y) { return y.cid === cid; })[0]; };
    var seg = function (attr, paga) { return '<span class="cot-seg">' + ['GIWA', 'Cliente'].map(function (P) {
      return '<button type="button" class="cot-s cot-s-t' + (paga === P ? ' on' : '') + '" ' + attr + ' data-p="' + P + '">' + P + '</button>'; }).join('') + '</span>'; };
    var cats = []; L.forEach(function (c) { if (cats.indexOf(c.categoria) < 0) cats.push(c.categoria); });
    var man = its.map(function (y, i) { return y.cid ? '' : '<div class="cot-ter-f"><input class="fc ui-f1" placeholder="Nombre del costo" value="' + esc(y.nombre || '') + '" data-ter-mn="' + i + '" aria-label="Nombre">' +
      '<input class="fc u-wauto u-tr ui-num cot-ter-q" type="number" min="0" data-monto value="' + (Number(y.monto) || '') + '" data-ter-mm="' + i + '" aria-label="Monto">' +
      '<select class="fc u-wauto" data-ter-mr="' + i + '" aria-label="Frecuencia"><option' + (y.rec !== 'Único' ? ' selected' : '') + '>Mensual</option><option' + (y.rec === 'Único' ? ' selected' : '') + '>Único</option></select>' +
      seg('data-ter-pi="' + i + '"', pagaDe(x, y)) + uiIb('cerrar', 'Quitar', '', 'data-ter-mq="' + i + '"') + '</div>'; }).join('');
    set('ter-b', '<div class="ui-nota-t u-mb10">Tildá los que van. Al tildar, cargás la cantidad por mes y tocás de quién es.</div>' +
      cats.map(function (k) { return '<div class="ui-lat-h u-mt10">' + esc(k || 'Otros') + '</div>' + L.filter(function (c) { return c.categoria === k; }).map(function (c) { var y = de(c.id);
        return '<div class="cot-ter-f"><label class="u-row6 ui-f1"><input type="checkbox"' + (y ? ' checked' : '') + ' data-ter-ck="' + esc(c.id) + '"> ' + esc(c.producto) +
          ' <span class="ui-nota-t">· <span class="ui-num">' + fmt(precioC(c)) + '</span> ' + esc((c.unidad || '').toLowerCase()) + '</span></label>' +
          (y ? '<input class="fc u-wauto u-tr ui-num cot-ter-q" type="number" min="0" value="' + (y.cantidad || '') + '" data-ter-q="' + esc(c.id) + '" aria-label="Cantidad por mes">' + seg('data-ter-pc="' + esc(c.id) + '"', pagaDe(x, y)) : '') + '</div>'; }).join(''); }).join('') +
      '<div class="ui-lat-h u-mt10">Otros costos externos</div>' + man + '<button type="button" class="ui-lnk ui-azul" data-ter-add="1">+ Otro costo externo (nombre y monto)</button>' +
      '<div class="cot-sel-pie"><span>Paga GIWA <span class="ui-num">' + fmt(extMes(v, 'GIWA')) + '/mes</span></span><span>Paga el cliente <span class="ui-num">' + fmt(extMes(v, 'Cliente')) + '/mes</span></span></div>');
  }
  function terPop() {
    var v = dev(), snap = v.ext._terceros ? JSON.stringify(v.ext._terceros) : null;
    if (!v.ext._terceros) v.ext._terceros = { items: [] }; v.ext._terceros.items = items(v.ext._terceros);
    var m = modal('m-ter', 'Costos asociados · ' + (v.titulo || tipoNom(v.tipo)), '<div id="ter-b"></div>',
      '<button class="btn bg" data-ter="cancelar">Cancelar</button><button class="btn bp" data-ter="ok">Listo</button>', 'md-sm');
    var X = function () { return dev().ext._terceros; }, toca = function () { terPintar(); cambio(); };
    m.onchange = function (ev) { var t = ev.target, x = X(), its = x.items;
      if (t.hasAttribute('data-ter-ck')) { var cid = t.getAttribute('data-ter-ck');
        if (t.checked) its.push({ cid: cid, cantidad: 1, paga: 'GIWA' }); else x.items = its.filter(function (y) { return y.cid !== cid; }); return toca(); }
      if (t.hasAttribute('data-ter-q')) { var y = its.filter(function (k) { return k.cid === t.getAttribute('data-ter-q'); })[0]; if (y) y.cantidad = Number(t.value) || 0; return toca(); }
      if (t.hasAttribute('data-ter-mn')) { its[Number(t.getAttribute('data-ter-mn'))].nombre = t.value.trim(); return toca(); }
      if (t.hasAttribute('data-ter-mm')) { its[Number(t.getAttribute('data-ter-mm'))].monto = Number(t.value) || 0; return toca(); }
      if (t.hasAttribute('data-ter-mr')) { its[Number(t.getAttribute('data-ter-mr'))].rec = t.value; return toca(); } };
    m.onclick = function (ev) { var b = ev.target.closest('[data-ter],[data-ter-pc],[data-ter-pi],[data-ter-add],[data-ter-mq]'); if (!b) return; var x = X(), its = x.items;
      if (b.hasAttribute('data-ter')) { if (b.getAttribute('data-ter') === 'cancelar') { if (snap) dev().ext._terceros = JSON.parse(snap); else delete dev().ext._terceros; }
        var z = dev().ext._terceros; if (z && !items(z).length) delete dev().ext._terceros; closeM('m-ter'); return cambio(); }
      if (b.hasAttribute('data-ter-pc')) { var y = its.filter(function (k) { return k.cid === b.getAttribute('data-ter-pc'); })[0]; if (y) y.paga = b.getAttribute('data-p'); return toca(); }
      if (b.hasAttribute('data-ter-pi')) { its[Number(b.getAttribute('data-ter-pi'))].paga = b.getAttribute('data-p'); return toca(); }
      if (b.hasAttribute('data-ter-add')) { its.push({ nombre: '', monto: 0, paga: 'Cliente', rec: 'Mensual' }); return terPintar(); }
      if (b.hasAttribute('data-ter-mq')) { its.splice(Number(b.getAttribute('data-ter-mq')), 1); return toca(); } };
    terPintar();
  }
  // ── Minuta: lo relevado, sin precios, con los pendientes ──
  // Lo relevado de un desarrollo: alcance, etapa futura, lo que no incluye, mantenimiento y pendientes
  // enLinea (la ficha): las funcionalidades en un renglón; sin eso (minuta, impresión), en lista
  function relDev(v, enLinea) {
    // El estado que ve el cliente: bonificada, versión reducida, reutilizada (sólo si viene de este cliente)
    var et = function (m) { var t = estTxt(v, m.id); return t ? ' (' + t + ')' : ''; };
    var li = function (arr) { if (enLinea) return '<div class="ui-li u-mb6">' + (arr.map(function (m) { return esc(nom(m)) + (m.instancia && v.cant[m.id] > 1 ? ' ×' + v.cant[m.id] : '') + et(m) + (v.notas[m.id] ? ' (' + esc(v.notas[m.id]) + ')' : ''); }).join(' · ') || '—') + '</div>';
      return arr.length ? '<ul>' + arr.map(function (m) { return '<li>' + esc(nom(m)) + (m.instancia && v.cant[m.id] > 1 ? ' ×' + v.cant[m.id] : '') + et(m) + (v.notas[m.id] ? ' — ' + esc(v.notas[m.id]) : '') + '</li>'; }).join('') + '</ul>' : '<div class="ui-nota-t">—</div>'; };
    // Otros pedidos (04/12/2026): con horas en la fase que corresponda; sin horas, en Pendientes
    var O = (v.otros || []).map(function (o) { return { id: o.id, nombre: o.t, h: Number(o.h) || 0, f2: !!o.f2 }; });
    var M = mods(v), oF = function (f) { return O.filter(f); };
    return (v.objetivo ? '<div class="u-s11">' + esc(v.objetivo) + '</div>' : '') +
      '<div class="u-s11"><b>Alcance · Fase 1</b></div>' + li(M.filter(function (m) { return si(v, m.id) && v.etapa[m.id] !== 'futura'; }).concat(oF(function (o) { return o.h > 0 && !o.f2; }))) +
      '<div class="u-s11"><b>Fase 2</b></div>' + li(M.filter(function (m) { return si(v, m.id) && v.etapa[m.id] === 'futura'; }).concat(oF(function (o) { return o.f2; }))) +
      '<div class="u-s11"><b>No incluye</b></div>' + li(M.filter(function (m) { return v.r[m.id] === 'No' && !/Requisito|Dependencia/.test(m.efecto); })) +
      (v.mant.on ? '<div class="u-s11">Incluye mantenimiento: <span class="ui-num">' + v.mant.hs + '</span> h por mes (' + mantTxt(v) + '), ajuste por IPC cada <span class="ui-num">3</span> meses.</div>' : '') +
      '<div class="u-s11 ui-p-pendiente"><b>Pendientes</b></div>' + li(pend(v).concat(oF(function (o) { return !o.h && !o.f2; })));
  }
  function relevado() {
    return CN.devs.filter(function (v) { return v.tipo; }).map(function (v) {
      return '<div class="ui-lat-h u-mt10">' + esc(v.titulo || tipoNom(v.tipo)) + '</div>' + relDev(v);
    }).join('');
  }
  function minuta() {
    var m = modal('m-minuta', 'Minuta · ' + (CN.nombre || 'Proyecto'),
      MIN.map(function (k) { return '<div class="fg"><label class="fl" for="mn-' + k[0] + '">' + k[1] + '</label><textarea class="fc" rows="2" id="mn-' + k[0] + '">' + esc(CN.minuta[k[0]] || '') + '</textarea></div>'; }).join('') +
      '<div class="ui-lat-h">Lo relevado</div>' + relevado(),
      '<button class="btn bg" data-mn="imprimir">' + ico('documento') + ' Imprimir</button><button class="btn bg" data-cerrar="m-minuta">Cerrar</button><button class="btn bp" data-mn="ok">Listo</button>');
    m.onclick = function (ev) { var b = ev.target.closest('[data-mn]'); if (!b) return;
      MIN.forEach(function (k) { CN.minuta[k[0]] = document.getElementById('mn-' + k[0]).value.trim(); }); auto();
      if (b.getAttribute('data-mn') === 'imprimir') return imprimir();
      closeM('m-minuta'); };
  }
  function imprimir() {
    var e = empresa() || {}, M = CN.minuta, h = '';
    MIN.forEach(function (k) { if (M[k[0]]) h += '<h3>' + k[1] + '</h3><p>' + esc(M[k[0]]) + '</p>'; });
    var w = window.open('', '_blank'); if (!w) return aviso('El navegador bloqueó la ventana.');
    w.document.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Minuta · ' + esc(CN.nombre) + '</title>' +
      '<style>body{font-family:Montserrat,Arial,sans-serif;max-width:760px;margin:32px auto;color:#111;line-height:1.5}.ui-num{font-family:"Courier New",monospace}h1{font-weight:500}</style></head><body>' +
      '<h1>' + esc(CN.nombre) + '</h1><p>' + esc(e.nombre || '') + ' · ' + new Date().toLocaleDateString('es-AR') + '</p>' + (M.texto ? '<p>' + esc(M.texto) + '</p>' : '') + h +
      '<h2>Lo relevado</h2>' + relevado() + '</body></html>');
    w.document.close();
  }
  function buscarMinuta() {
    var m = modal('m-bmin', 'Minutas guardadas', '<div id="bmin-b" class="ui-nota-t">Buscando…</div>', '<button class="btn bg" data-cerrar="m-bmin">Cerrar</button>');
    rpc('cot_minutas', { empresa: CN.empresa || '' }).then(function (L) {
      m._L = L;
      set('bmin-b', L.length ? L.map(function (x, i) { return '<div class="ui-linea"><span class="ui-f1"><b>' + esc(x.nombre) + '</b> <span class="ui-nota-t ui-num">' + esc(x.pid) + '</span>' +
        '<div class="ui-nota-t">' + esc(x.texto.slice(0, 280)) + (x.texto.length > 280 ? '…' : '') + '</div></span>' + uiBtn('Usar', 'check', 's', 'data-bmin="' + i + '"') + '</div>'; }).join('')
        : (CN.empresa ? 'Esta empresa no tiene minutas guardadas.' : 'No hay minutas guardadas.'));
    });
    m.onclick = function (ev) { var b = ev.target.closest('[data-bmin]'); if (!b) return; var x = m._L[Number(b.getAttribute('data-bmin'))];
      CN.minuta.texto = ((CN.minuta.texto || '').trim() ? CN.minuta.texto.trim() + '\n\n' : '') + x.texto; closeM('m-bmin'); repintar(); auto(); };
  }

  // ── Ver (lectura) ──
  // La misma ficha de Proyectos (20/11/2026): encabezado con sus acciones y secciones plegables, sin pestañas
  function htmlVer() {
    var v = C.ver; if (!v) return '<div class="ui-nota-t">Cargando…</div>';
    var M = v.minuta || {}, X = v._cn, devs = X.devs.filter(function (d) { return d.tipo; });
    var sec = function (t, open, cuerpo, n, val) { return uiDesp({ t: t, open: open, n: n, v: val }, cuerpo); };
    var dato = function (l, val) { return '<div class="fg"><span class="fl">' + l + '</span><div>' + val + '</div></div>'; };
    var num = function (t) { return '<span class="ui-num">' + t + '</span>'; };
    var fecha = function (f) { return f ? num(ff(String(f).slice(0, 10))) : '—'; };
    var lista = function (x) { return String(x || '').split(',').map(function (y) { return y.trim(); }).filter(Boolean); };
    var monto = function (d) { return Number(d.total) || Number(d.precio) || 0; };
    var suma = devs.reduce(function (a, d) { return a + monto(d); }, 0);
    var conMmr = devs.filter(function (d) { return propio(d); }), mmr = conMmr.reduce(function (a, d) { return a + (Number(d.mant.abono) || 0); }, 0);
    var persona = function (id) { var c = (C.ini.contactos || []).filter(function (y) { return y.id === id; })[0] || { nombre: id }, t = telWa(c.tel);
      return '<div class="ui-li"><span class="ui-f1">' + esc(c.nombre) + '</span>' + (t ? '<a class="ui-ib ui-wa" href="https://wa.me/' + t + '" target="_blank" rel="noopener" data-tip="WhatsApp" aria-label="WhatsApp">' + uiIco('whatsapp') + '</a>' : '') + '</div>'; };
    var usuario = function (m) { var u = (C.ini.usuarios || []).filter(function (y) { return y.mail === m; })[0]; return '<div class="ui-li"><span class="ui-f1">' + esc(u ? u.nombre : m) + '</span></div>'; };
    var nada = '<div class="ui-nota-t">—</div>', cli = lista(v.contactos);
    var col = function (t, html) { return '<div><div class="ui-li-sub">' + t + '</div>' + (html || nada) + '</div>'; };
    var min = MIN.filter(function (k) { return M[k[0]]; }).map(function (k) { return dato(k[1], esc(M[k[0]])); }).join('');
    var fp = function (id) { var f = (C.ini.modelos || []).filter(function (y) { return y.id === id; })[0]; return f ? esc(f.nombre) : '—'; };
    return '<div class="ui-ficha ui-ficha-sola"><div class="ui-ficha-hd">' + uiLogo(v.empresa_nombre || '', '') + '<div><div class="ui-pro">' + esc(v.nombre) + '</div><div class="ui-emp">' + esc(v.empresa_nombre || '') + '</div></div>' +
      '<span>' + uiEstado(v.estado, { detenido: v.detenido }) + '</span><span class="u-f1"></span>' +
        (v.editable ? uiBtn('Editar cotización', 'editar', 's', 'data-cot="editar" data-id="' + esc(v.pid) + '"') : '') +
        (v.estado === 'Borrador' ? uiBtn('Crear proyecto', 'check', 'p', 'data-cot="ver-crear"') : uiBtn('Ver proyecto', 'abrir', 'p', 'data-cot="ver-pm"')) + '</div><div class="ficha-secs">' +
      sec('Proyecto', true, '<div class="ui-g4">' + dato('Creado', fecha(v.fecha)) + dato('Fecha probable de aprobación', fecha(v.fecha_cierre)) +
        dato('Desarrollos', num(fmt(suma))) + dato('MMR por mes', mmr ? '<span class="ui-num ui-p-abono">' + fmt(mmr) + '</span>' : '—') + '</div>') +
      sec('Resumen ejecutivo', false, (M.texto || v.resumen ? '<div class="u-mb10">' + esc(v.resumen || M.texto) + '</div>' : '') + (min ? '<div class="ui-g3">' + min + '</div>' : '') || '<div class="ui-nota-t">Sin minuta cargada.</div>') +
      sec('Contactos', false, '<div class="ui-cols3">' + col('SPONSORS', X.sponsors.map(persona).join('')) + col('CONTACTOS DEL CLIENTE', cli.map(persona).join('')) + col('RESPONSABLES', X.owners.map(usuario).join('')) + '</div>',
        String(X.sponsors.length + cli.length + X.owners.length)) +
      sec('Desarrollos', true, devs.map(function (d) {
        return uiDesp({ n2: true, t: d.titulo || tipoNom(d.tipo), open: devs.length === 1, v: num(fmt(monto(d))) + ' ' + uiEstado(d.estado || 'Nuevo') },
          '<div class="ui-g3">' + dato('Tipo', esc(tipoNom(d.tipo))) + dato('Forma de pago', fp(d.forma_pago)) + dato('Horas', d.horas ? num(Math.round(d.horas) + ' h') : '—') +
            dato('Duración', Number(d.semanas) > 0 ? num(d.semanas) + ' semanas' : '—') + dato('Garantía', d.garantia ? num(d.garantia) + ' días' : '—') + dato('Inicio', fecha(d.inicio)) + '</div>' + relDev(d, true)); }).join('') || '<div class="ui-nota-t">Sin desarrollos.</div>',
        String(devs.length), num(fmt(suma))) +
      sec('Mantenimiento mensual · MMR', false, conMmr.map(function (d) {
        return '<div class="ui-li"><span class="ui-f1"><span class="ui-p-abono">' + esc('MMR de ' + (d.titulo || tipoNom(d.tipo))) + '</span><div class="ui-li-sub">' + num(String(Number(d.mant.hs) || 0).replace('.', ',')) + ' h por mes' + (d.mant.ipc ? ' · Ajuste por IPC' : '') + '</div></span>' +
          '<span class="ui-num ui-p-abono">' + fmt(Number(d.mant.abono) || 0) + '/mes</span></div>'; }).join('') || '<div class="ui-nota-t">Sin mantenimiento mensual.</div>', '', mmr ? '<span class="ui-num ui-p-abono">' + fmt(mmr) + '/mes</span>' : '') +
      '</div></div>';
  }

  // ── En la reunión: la misma pantalla para escribir la minuta o pegar un README ──
  // A la izquierda el texto; a la derecha el catálogo para tildar. «Tildar desde el texto» lo lee y marca en violeta
  // lo que agregó, para revisarlo. Pago único y abono salen del mismo motor. Guardar = borrador; o sigue en Nuevo proyecto.
  var RE = null;
  function reNuevo() { return { empresa: '', tipo: (C.ini.tipos[0] || {}).id || '', titulo: '', minuta: '', r: {}, cant: {}, notas: {}, etapa: {}, ia: {}, abono: null, est: null, wa: 0, propuesta: '', msg: '', leido: false }; }
  function htmlReunion() {
    if (!RE) RE = reNuevo();
    setTimeout(function () { reTipo(false); }, 0);
    // 16/11/2026: arriba el encabezado con moneda, pago único y abono (como Nuevo proyecto); tres columnas: texto · lo tildado · lo que suma
    return '<div id="re"><div class="cot-re-tot" id="re-tot"></div><div class="ui-filtros"><select class="ui-campo" id="re-emp" aria-label="Cliente"><option value="">Cliente…</option>' +
        C.ini.empresas.map(function (e) { return '<option value="' + esc(e.id) + '"' + (e.id === RE.empresa ? ' selected' : '') + '>' + esc(e.nombre) + '</option>'; }).join('') + '</select>' +
      '<select class="ui-campo" id="re-tipo" aria-label="Tipo de desarrollo">' + C.ini.tipos.map(function (t) { return '<option value="' + esc(t.id) + '"' + (t.id === RE.tipo ? ' selected' : '') + '>' + esc(t.nombre) + '</option>'; }).join('') + '</select>' +
      '<input class="ui-campo ui-f1" id="re-tit" placeholder="Nombre del desarrollo" aria-label="Nombre del desarrollo" value="' + esc(RE.titulo) + '"></div>' +
      '<div class="cot-re"><div><textarea class="fc cot-re-txt" id="re-min" placeholder="Lo que cuenta el cliente, o pegá acá un .md o las instrucciones…" aria-label="Minuta, .md o instrucciones">' + esc(RE.minuta) + '</textarea>' +
        '<div class="ui-barra"><label class="ui-btn ui-s">' + uiIco('documento') + 'Subir .md<input type="file" class="ui-arch-inp" id="re-md" accept=".md,.txt,text/markdown,text/plain" hidden></label>' +
        uiBtn('Tildar desde el texto', 'check', 'p', 'data-re="leer"') + '</div><div id="re-msg" class="u-s11-mt"></div></div>' +
      '<div id="re-lista"></div><div class="cot-c3 cot-lat" id="re-suma"></div></div></div>';
  }
  async function reTipo(limpio) {
    try { await catalogo(RE.tipo); } catch (e) { return toast(e.message, 'err'); }
    if (limpio || !Object.keys(RE.r).length) { RE.r = {}; RE.cant = {}; RE.notas = {}; RE.ia = {}; mods(RE).forEach(function (m) { if (m.sugerido && esBase(m)) RE.r[m.id] = 'Sí'; }); }
    rePinta(); reEstimar();
  }
  function rePinta() {
    var box = document.getElementById('re-lista'); if (!box) return;
    var base = raices(RE).filter(esBase), hB = base.reduce(function (s, m) { return s + m.horas * m.factor; }, 0), por = {}, orden = [];
    raices(RE).filter(function (m) { return !esBase(m); }).forEach(function (m) { if (!por[m.bloque]) { por[m.bloque] = []; orden.push(m.bloque); } por[m.bloque].push(m); });
    // Un solo cuestionario (12/11/2026): acá se ve lo tildado; se contesta en el mismo cuestionario de Nuevo proyecto
    var tild = function (m) { var L = []; var baja = function (x) { if (!si(RE, x.id)) return; L.push(x); hijas(RE, x.id).forEach(baja); }; baja(m); return L; };
    box.innerHTML = (base.length ? '<div class="ui-kv">Base del agente · siempre incluida<span class="ui-num">' + hB + ' h</span></div>' : '') +
      orden.map(function (b) { var L = [].concat.apply([], por[b].map(tild)); if (!L.length) return '';
        return '<div class="ui-lat-h u-mt10">' + esc(b) + '</div>' + L.map(function (m) { return '<div class="u-s11' + (RE.ia[m.id] ? ' ui-p-abono' : '') + '">' + esc(nom(m)) + '</div>'; }).join(''); }).join('') +
      '<div class="ui-barra u-mt10">' + uiBtn('Abrir el cuestionario', 'lista', 'p', 'data-re="cuest"') + '</div>';
    reSuma();
    set('re-msg', RE.msg + (RE.propuesta ? '<div class="fg u-mt10"><label class="fl" for="re-prop">Propuesta para el cliente</label><textarea class="fc" rows="4" id="re-prop">' + esc(RE.propuesta) + '</textarea></div>' : ''));
    reTotal();
  }
  function reAbono() { return RE.mrr === false ? 0 : RE.abono != null ? RE.abono : Math.round(mantHs(RE) * horaAbono(RE)); }
  // Lo que suma: cada funcionalidad tildada con sus horas y su monto, y el total (16/11/2026)
  function reSuma() {
    var b = document.getElementById('re-suma'); if (!b) return;
    var H = hEst(RE), v = vh(RE), L = mods(RE).filter(function (m) { return H[m.id] > 0; });
    b.innerHTML = '<div class="ui-lat-h cot-t-ok">Lo que suma</div>' + (!RE.est ? '<div class="ui-nota-t">Calculando…</div>' : !L.length ? '<div class="ui-nota-t">Tildá funcionalidades para ver lo que suma cada una.</div>' :
      L.map(function (m) { return '<div class="ui-kv cot-sel-i cot-bul"><span>' + esc(nom(m)) + ' · <span class="cot-n">' + h1(H[m.id]) + '</span> h</span><span class="ui-num">' + fmt(Math.round(H[m.id] * v)) + '</span></div>'; }).join('') +
      '<div class="ui-kv u-mt10"><span>Pago único · <span class="cot-n">' + h1(RE.est.horas) + '</span> h</span><span class="ui-num">' + fmt(sugerido(RE)) + '</span></div>');
  }
  function reTotal() {
    // Montos en la moneda elegida (ARS o USD al tipo de cambio del día); el abono se guarda siempre en pesos
    var e = RE.est, h = e ? Math.round(e.horas * 10) / 10 : 0, mon = RE.mon === 'USD' && tc() ? 'USD' : 'ARS';
    var cv = function (n) { return mon === 'USD' ? Math.round(n / tc() * 100) / 100 : Math.round(n); };
    set('re-tot', '<select id="re-mon" aria-label="Moneda"><option' + (mon === 'ARS' ? ' selected' : '') + '>ARS</option><option' + (mon === 'USD' ? ' selected' : '') + '>USD</option></select>' +
      '<span>Pago único <span class="ui-num">' + (e ? fmt(cv(sugerido(RE)), mon) : '…') + '</span> · <span class="ui-num">' + h + '</span> h' + (RE.empresa ? '' : ' <span class="ui-nota-t">(sin Tier: elegí el cliente)</span>') + '</span>' +
      '<label class="u-row6"><input type="checkbox" id="re-mrr"' + (RE.mrr === false ? '' : ' checked') + '> Incluye abono (MRR)</label>' +
      (RE.mrr === false ? '' : '<label class="u-row6">Por mes <input class="fc u-wauto u-tr ui-num" type="number" min="0" id="re-ab"' + (mon === 'USD' ? ' step="0.01"' : ' data-monto') + ' value="' + cv(reAbono()) + '" data-tip="Sugerido: ' + mantHs(RE) + ' h de soporte. El monto es tuyo: cambialo si querés."></label>') +
      '<span class="ui-f1"></span>' + uiBtn('Pasar a Nuevo proyecto', 'derecha', 's', 'data-re="nuevo"') + uiBtn('Guardar borrador', 'guardar', 'p', 'data-re="guardar"'));
  }
  function reEstimar() {
    clearTimeout(_t.re);
    _t.re = setTimeout(async function () {
      try { var r = await rpc('estimar_desarrollo', { tipo: RE.tipo, empresa_id: RE.empresa || '', opts: { sel: sel(RE), cant: RE.cant } }); RE.est = r.ok ? r : null; reTotal(); reSuma(); } catch (e) { toast(e.message, 'err'); }
    }, 250);
  }
  function reChange(t) {
    if (t.id === 're-emp') { RE.empresa = t.value; return reEstimar(); }
    if (t.id === 're-tipo') { RE.tipo = t.value; return reTipo(true); }
    if (t.id === 're-tit') { RE.titulo = t.value.trim(); return; }
    if (t.id === 're-min') { RE.minuta = t.value; return; }
    if (t.id === 're-mon') { RE.mon = t.value; return reTotal(); }
    if (t.id === 're-mrr') { RE.mrr = t.checked; return reTotal(); }
    if (t.id === 're-md') { var f = t.files && t.files[0]; if (!f) return;
      return f.text().then(function (x) { RE.minuta = x; var ta = document.getElementById('re-min'); if (ta) ta.value = x; t.value = ''; }); }
    if (t.id === 're-ab') { var n = Number(String(t.value).replace(',', '.')) || 0; RE.abono = t.value === '' ? null : Math.round(RE.mon === 'USD' && tc() ? n * tc() : n); return; }
    if (t.id === 're-prop') { RE.propuesta = t.value; return; }
    if (t.hasAttribute('data-re-cant')) { RE.cant[t.getAttribute('data-re-cant')] = Math.max(1, Number(t.value) || 1); return reEstimar(); }
    if (t.hasAttribute('data-re-nota')) { RE.notas[t.getAttribute('data-re-nota')] = t.value.trim(); return; }
    if (t.hasAttribute('data-re-ck')) { var id = t.getAttribute('data-re-ck'); delete RE.ia[id];
      if (t.checked) RE.r[id] = 'Sí'; else { delete RE.r[id]; limpiar(RE, id); }
      rePinta(); reEstimar(); }
  }
  // Arma la cotización con lo cargado: la misma que usan Nuevo proyecto y Guardar
  function reCotizacion() {
    var x = nuevo(), v = vacio();
    x.empresa = RE.empresa; x.nombre = RE.titulo || tipoNom(RE.tipo); x.minuta = { texto: RE.minuta, objetivo: RE.minuta, propuesta: RE.propuesta || undefined, origen: RE.leido ? 'Leído del texto' : 'En la reunión' };
    var cs = C.ini.contactos.filter(function (c) { return c.empresa === RE.empresa; }); if (cs.length === 1) x.sponsors = [cs[0].id];
    v.tipo = RE.tipo; v.titulo = x.nombre; v.r = RE.r; v.cant = RE.cant; v.notas = RE.notas; v.est = RE.est;
    v.mant = Object.assign(v.mant, { on: RE.mrr !== false, hs: mantHs(RE), abono: reAbono(), manual: RE.abono != null });
    x.devs = [v]; return x;
  }
  async function reClick(a, el) {
    if (a === 'leer') {
      if ((RE.minuta = document.getElementById('re-min').value).trim().length < 40) { RE.msg = 'Escribí o pegá un poco más de texto.'; return rePinta(); }
      set('re-msg', 'Leyendo…');
      // Gemini desde la base (cot_interpretar_pedir): sólo quedan los ids que existen en el catálogo
      var r = { data: null }; try { var gj = (await geminiBase('cot_interpretar_pedir', { texto: RE.minuta, tipo: RE.tipo })).json || {};
        r.data = { ok: true, titulo: gj.titulo || '', sistemas: gj.sistemas || [], wa_msj: Number(gj.wa_mensajes_mes) || 0, propuesta: gj.propuesta || '', modulos: (gj.modulos || []).filter(function (m) { return m && mod(RE, m.id); }) };
      } catch (e) { RE.msg = e.message; return rePinta(); }
      var si2 = r.data.modulos.filter(function (m) { return !m.opcional && mod(RE, m.id); }), op = r.data.modulos.filter(function (m) { return m.opcional && mod(RE, m.id); });
      si2.forEach(function (m) { if (!si(RE, m.id)) RE.ia[m.id] = 1; RE.r[m.id] = 'Sí'; }); conMadres(RE);
      var integ = (C.ini.reglas.integ || []).filter(function (id) { return si(RE, id); })[0];
      if (integ && r.data.sistemas[0] && !RE.notas[integ]) RE.notas[integ] = r.data.sistemas.map(function (x) { return x.nombre; }).join(', ');
      if (!RE.titulo && r.data.titulo) { RE.titulo = r.data.titulo; document.getElementById('re-tit').value = RE.titulo; }
      RE.wa = r.data.wa_msj || 0; RE.propuesta = r.data.propuesta || ''; RE.leido = true;
      RE.msg = 'Tildó <span class="ui-num">' + Object.keys(RE.ia).length + '</span> opciones. Revisalas: las violetas son las que agregó.' + (op.length ? ' Opcionales, sin tildar: ' + esc(op.map(function (m) { return nom(mod(RE, m.id)); }).join(', ')) + '.' : '');
      rePinta(); return reEstimar();
    }
    if (a === 'cuest') {   // el mismo cuestionario de Nuevo proyecto
      if (CN && !CN.pid && CN.devs.some(function (d) { return d.tipo; }) && !(await ask('Lo que tenés cargado en Nuevo proyecto se reemplaza.', 'Abrir el cuestionario', { ok: 'Reemplazar' }))) return;
      CN = reCotizacion(); RE = null; C.sub = 'nuevo'; pintar(el); auto(); estimar(0); return encAbrir();
    }
    if (!RE.est) return toast('Esperá que termine de calcular', 'inf');
    if (a === 'nuevo') {
      if (CN && !CN.pid && CN.devs.some(function (d) { return d.tipo; }) && !(await ask('Lo que tenés cargado en Nuevo proyecto se reemplaza.', 'Pasar a Nuevo proyecto', { ok: 'Reemplazar' }))) return;
      CN = reCotizacion(); RE = null; C.sub = 'nuevo'; pintar(el); auto(); return estimar(0);
    }
    if (a === 'guardar') {
      if (!RE.empresa) return aviso('Elegí el cliente.');
      var g = CN, d; CN = reCotizacion(); d = payload(); CN = g;
      if (!(await ask('Se guarda «' + d.nombre + '» como Borrador. No se ve en Proyectos hasta que lo crees.', 'Guardar borrador', { ok: 'Guardar' }))) return;
      try { var x = await rpc('cot_guardar', { d: d }); toast(x.pid + ' · Borrador', 'ok'); RE = null; await cargar(); C.sub = 'lista'; pintar(el); } catch (e) { aviso(e.message); }
    }
  }

  // ── Reutilizar: un proyecto anterior para otra empresa, con su Tier. Un solo modal. ──
  async function reutilizar(el) {
    var pr = await db().from('proyectos').select('id,nombre,empresa_id').neq('estado_id', 'Borrador').order('creado', { ascending: false }).limit(200);
    if (pr.error) return toast(pr.error.message, 'err');
    var emp = {}, Q = null; C.ini.empresas.forEach(function (e) { emp[e.id] = e.nombre; });
    var m = modal('m-reu', 'Reutilizar proyecto',
      '<div class="g2"><div class="fg"><label class="fl" for="ru-ref">Proyecto base</label><select class="fc" id="ru-ref"><option value="">Elegí…</option>' + pr.data.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc((emp[p.empresa_id] || '') + ' · ' + p.nombre) + '</option>'; }).join('') + '</select></div>' +
      '<div class="fg"><label class="fl" for="ru-emp">Empresa nueva</label><select class="fc" id="ru-emp"><option value="">Elegí…</option>' + C.ini.empresas.map(function (e) { return '<option value="' + esc(e.id) + '">' + esc(e.nombre) + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="fg"><label class="fl" for="ru-nom">Nombre del proyecto nuevo</label><input class="fc" id="ru-nom"></div><div id="ru-b" class="ui-nota-t">Elegí el proyecto y la empresa.</div>',
      '<button class="btn bg" data-cerrar="m-reu">Cancelar</button><button class="btn bg" data-ru="nuevo">Abrir en Nuevo proyecto</button><button class="btn bp" data-ru="crear">Crear prospecto</button>');
    var v = function (id) { return document.getElementById(id).value; };
    var pinta = function () {
      var tot = 0, mes = 0, h = Q.devs.map(function (d, i) {
        d.horas = d.modulos.reduce(function (s, f) { return s + (Number(f.horas) || 0); }, 0); d.precio = Math.round(d.horas * Q.vh); tot += d.precio; mes += Number(d.mant) || 0;
        return '<div class="ui-lat-h u-mt10">' + esc(tipoNom(d.tipo)) + ' · ' + esc(d.titulo || '') + '</div>' + d.modulos.map(function (f, j) {
          return '<div class="ui-linea"><span class="ui-f1">' + esc(f.nombre || '') + '</span><input class="fc u-wauto u-tr" type="number" min="0" step="0.5" value="' + f.horas + '" data-ru-h="' + i + ':' + j + '" aria-label="Horas"></div>'; }).join('') +
          '<div class="ui-linea"><span class="ui-f1 ui-p-abono">Mantenimiento · <span class="ui-num">' + d.mant_hs + '</span> h por mes</span><input class="fc u-wauto u-tr" type="number" min="0" value="' + d.mant + '" data-ru-m="' + i + '" aria-label="Abono"></div>'; }).join('');
      set('ru-b', Q.devs.length ? '<div class="ui-kv">' + esc(Q.tier) + ' · valor hora<span class="ui-num">' + fmt(Q.vh, Q.moneda) + '</span></div>' + h +
        '<div class="ui-kv">Pago único<span class="ui-num">' + fmt(tot) + '</span></div><div class="ui-kv">Por mes<span class="ui-num">' + fmt(mes) + '</span></div>' : 'Ese proyecto no tiene horas cargadas para reutilizar.');
    };
    m.onchange = async function (ev) { var t = ev.target;
      if (t.hasAttribute('data-ru-h')) { var a = t.getAttribute('data-ru-h').split(':'); Q.devs[a[0]].modulos[a[1]].horas = Number(t.value) || 0; return pinta(); }
      if (t.hasAttribute('data-ru-m')) { Q.devs[t.getAttribute('data-ru-m')].mant = Number(t.value) || 0; return pinta(); }
      if (t.id === 'ru-ref' && !v('ru-nom')) document.getElementById('ru-nom').value = t.options[t.selectedIndex].text.split(' · ').slice(1).join(' · ');
      if ((t.id === 'ru-ref' || t.id === 'ru-emp') && v('ru-ref') && v('ru-emp')) { try { Q = await rpc('cot_clonable', { pid: v('ru-ref'), empresa: v('ru-emp'), moneda: 'ARS' }); pinta(); } catch (e) { set('ru-b', esc(e.message)); } }
    };
    m.onclick = async function (ev) { var b = ev.target.closest('[data-ru]'); if (!b) return;
      if (!Q || !Q.devs.length) return aviso('Elegí el proyecto base y la empresa.');
      if (b.getAttribute('data-ru') === 'nuevo') {
        var x = nuevo(); x.empresa = v('ru-emp'); x.nombre = v('ru-nom');
        x.devs = Q.devs.map(function (d) { var n = vacio(); n.tipo = d.tipo; n.titulo = d.titulo || ''; d.modulos.forEach(function (f) { if (f.id) n.r[f.id] = 'Sí'; }); n.base = { de: d.origen }; n.mant.on = true; return n; });
        for (var i = 0; i < x.devs.length; i++) { await catalogo(x.devs[i].tipo); conMadres(x.devs[i]); }
        CN = x; closeM('m-reu'); C.sub = 'nuevo'; pintar(el); auto(); return CN.devs.forEach(function (d, k) { estimar(k); });
      }
      if (!(await ask('Se crea «' + v('ru-nom') + '» como Prospecto para ' + emp[v('ru-emp')] + ', con sus horas y costos.', 'Crear prospecto', { ok: 'Crear' }))) return;
      try { var r = await rpc('cot_alta', { d: { empresa: v('ru-emp'), nombre: v('ru-nom'), moneda: 'ARS', ref: Q.pid, devs: Q.devs }, origen: 'reutilizar' });
        closeM('m-reu'); toast(r.pid + ' · Prospecto', 'ok'); await cargar(); C.sub = 'lista'; pintar(el); } catch (e) { aviso(e.message); }
    };
  }

  // ── abrir, guardar, crear, borrar ──
  function auto() { if (!CN || CN.pid || ED) return; try { localStorage.setItem(LS, JSON.stringify(CN, function (k, x) { return /^(est|ref|an|enl|_docs|_ent|ents)$/.test(k) ? undefined : x; })); } catch (e) {} }
  function recuperar() { try { var x = JSON.parse(localStorage.getItem(LS) || 'null'); if (x && x.devs && !x.pid) { x.devs = x.devs.map(function (d) { return Object.assign(vacio(), d, { mant: Object.assign(vacio().mant, d.mant) }); }); return Object.assign(nuevo(), x); } } catch (e) {} return null; }
  function olvidar() { try { localStorage.removeItem(LS); } catch (e) {} }
  async function abrirCot(pid) {
    // Lo que cot_leer no trae: probabilidad, cuotas, IPC y monto en dólares de cada desarrollo, meses del MMR y archivos
    var X = await Promise.all([rpc('cot_leer', { pid: pid }), db().from('proyectos').select('probabilidad').eq('id', pid).maybeSingle(),
      db().from('desarrollos').select('id,q_cuotas,ajuste,total_usd').eq('proyecto_id', pid), db().from('entregables').select('titulo,tipo,accesos,desarrollo_id').eq('proyecto_id', pid)]);
    var mal = X.slice(1).filter(function (y) { return y.error; })[0]; if (mal) throw new Error(mal.error.message);
    var r = X[0], D = {}; (X[2].data || []).forEach(function (y) { D[y.id] = y; });
    var x = nuevo(); x.pid = r.pid; x.estado = r.estado; x.empresa = r.empresa; x.nombre = r.nombre; x.fecha_cierre = r.fecha_cierre || '';
    x.minuta = Object.assign({}, r.minuta, { texto: r.resumen || (r.minuta || {}).texto || '' });   // el Resumen ejecutivo es el del proyecto (24/11/2026)
    x.sponsors = String(r.sponsors || r.sponsor || '')   /* sponsors en su campo; «contactos» = Contactos del cliente (20/11/2026) */.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    x.contactos = String(r.contactos || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean); x.probabilidad = Number((X[1].data || {}).probabilidad) || 50; x.ents = X[3].data || [];
    x.owners = (x.minuta.responsables && x.minuta.responsables.length ? x.minuta.responsables : [r.owner]).filter(Boolean);
    var idx = {}; r.devs.forEach(function (d, i) { idx[d.id] = i; });
    x.devs = r.devs.map(function (d) { var v = vacio(); Object.keys(d).forEach(function (k) { if (d[k] != null && k !== 'mant') v[k] = d[k]; });
      v.precio = Number(d.precio) || 0; v.mant = Object.assign(vacio().mant, d.mant || {}, { manual: !!(d.mant && d.mant.on) });
      var q = D[d.id] || {}, qm = D[(d.mant || {}).id] || {}; v.cuotas = Number(q.q_cuotas) || 1; v.ipc = /ipc|ajuste/i.test(q.ajuste || '') && !/sin/i.test(q.ajuste || ''); v.usd = v.moneda === 'USD' ? Number(q.total_usd) || 0 : 0;
      v.mant.meses = Number(qm.q_cuotas) || 12;
      // compartido: lo cubre el mantenimiento de otro desarrollo de esta cotización
      if (d.mant && d.mant.on && d.mant.cubre && d.mant.cubre[0] !== d.id) { v.mant = Object.assign(vacio().mant, { on: true, comparte: idx[d.mant.cubre[0]] }); }
      return v; });
    for (var i = 0; i < x.devs.length; i++) { await catalogo(x.devs[i].tipo); conMadres(x.devs[i]); }
    var g = CN; CN = x; x.orig = JSON.parse(JSON.stringify(payload(true))); CN = g;   // cómo se abrió: al guardar va sólo lo que cambió
    return { r: r, cn: x };
  }
  // Un proyecto que ya existe manda sólo lo que cambió desde que se abrió (24/11/2026): lo demás no se escribe.
  function payload(todo) {
    var con = CN.devs.filter(function (v) { return v.tipo; });
    CN.minuta.responsables = CN.owners;
    var d = { pid: CN.pid, empresa: CN.empresa, nombre: CN.nombre, fecha_cierre: CN.fecha_cierre || '', probabilidad: Number(CN.probabilidad) || 50, contactos: CN.contactos.join(','), sponsor: CN.sponsors.join(','), owner: CN.owners[0] || '', resumen: CN.minuta.texto || '', minuta: CN.minuta, borrados: CN.borrados,
      devs: con.map(function (v) { var mt = Object.assign({}, v.mant), c = propio(v) ? null : CN.devs[v.mant.comparte];
        mt.comparte = c ? con.indexOf(c) : null;
        return { id: v.id, tipo: v.tipo, titulo: v.titulo, objetivo: v.objetivo, mejora: !!v.mejora, escala: v.escala || '', r: v.r, cant: v.cant, etapa: v.etapa, hs: v.hs || {}, reu: v.reu || {}, notas: v.notas, ext: v.ext, base: v.base, na: v.na, otros: v.otros || [],
                 precio: v.precio || 0, mant: mt, moneda: v.moneda || 'ARS', forma_pago: v.forma_pago || '', inicio: v.inicio || '', vh: v.vh || null, vh_sop: v.vh_sop || null, semanas: v.semanas || '', garantia: v.garantia || '',
                 ex: { cuotas: Number(v.cuotas) || 1, ipc: !!v.ipc, usd: v.moneda === 'USD' && esMano(v) ? v.usd || null : null, meses: propio(v) ? Number(v.mant.meses) || 12 : null, mmr_usd: propio(v) && v.mant.mon === 'USD' ? v.mant.usd || null : null } }; }) };
    return todo || !CN.orig ? d : soloCambios(d, CN.orig);
  }
  var CAB = ['fecha_cierre', 'sponsor', 'owner', 'resumen', 'probabilidad', 'contactos'];
  function soloCambios(d, o) {
    var j = JSON.stringify, partes = function (x, ks) { return j(ks.map(function (k) { return x[k]; })); };
    // Del mantenimiento cuenta lo que se elige; la hora de soporte y lo estimado sin abono los calcula la pantalla
    var mant = function (m) { return !m.on ? 'no' : m.comparte != null ? 'con' + m.comparte : partes(m, ['id', 'hs', 'abono', 'ipc', 'modalidad', 'tareas']); };
    var r = Object.assign({}, d, { minuta: {} });
    Object.keys(d.minuta).forEach(function (k) { if (j(d.minuta[k]) !== j(o.minuta[k])) r.minuta[k] = d.minuta[k]; });
    CAB.forEach(function (k) { if (d[k] === o[k]) delete r[k]; });
    r.devs = d.devs.map(function (v) {
      var a = v.id && d.empresa === o.empresa ? o.devs.filter(function (y) { return y.id === v.id; })[0] : null; if (!a) return v;
      var mi = mant(v.mant) === mant(a.mant), ks = Object.keys(v).filter(function (k) { return k !== 'mant' && k !== 'ex'; });
      return Object.assign({}, v, { igual: mi && partes(v, ks) === partes(a, ks), ex_igual: j(v.ex) === j(a.ex),
        func_igual: partes(v, ['tipo', 'r', 'cant', 'etapa', 'hs', 'mejora', 'escala', 'otros']) === partes(a, ['tipo', 'r', 'cant', 'etapa', 'hs', 'mejora', 'escala', 'otros']), ext_igual: j(v.ext) === j(a.ext),
        mant: Object.assign({}, v.mant, { igual: mi && v.titulo === a.titulo }) });
    });
    return r;
  }
  // Minutas, propuestas y mockups: el archivo va al Drive de la empresa y queda en los documentos del proyecto o de su desarrollo
  async function subirArchivos(r) {
    var mal = [], emp = (empresa() || {}).nombre || '', L = (CN._docs || []).map(function (f) { return { tipo: /\.(md|txt)$/i.test(f.name) ? 'Minuta' : 'Propuesta comercial', titulo: f.name, archivo: f, did: null }; });
    CN.devs.filter(function (v) { return v.tipo; }).forEach(function (v, i) { (v._ent || []).forEach(function (x) { L.push(Object.assign({ did: ((r.devs || [])[i] || {}).id || null }, x)); }); });
    for (var i = 0; i < L.length; i++) { var x = L[i];
      try { var url = x.url; if (x.archivo) { toast('Subiendo ' + x.titulo + '…', 'inf'); var up = await puente('subirDoc', { archivo: x.archivo, empresa: emp }); if (!up || !up.url) throw new Error('no se pudo subir'); url = up.url; }
        var q = await db().from('entregables').insert({ proyecto_id: r.pid, desarrollo_id: x.did, titulo: x.titulo, tipo: x.tipo, estado: 'activo', accesos: [{ tipo: x.tipo, nombre: x.titulo, url: url }] }); if (q.error) throw new Error(q.error.message);
      } catch (e) { mal.push(x.titulo + ': ' + e.message); } }
    return mal;
  }
  async function guardar(crear, el) {
    if (C.guardando) return; C.guardando = true; try { await guardar2(crear, el); } finally { C.guardando = false; }
  }
  async function guardar2(crear, el) {
    var d = payload();
    if (!d.empresa || !d.nombre) return aviso('Falta la empresa o el título del proyecto.');
    if (!(CN.probabilidad >= 1 && CN.probabilidad <= 100)) return aviso('La probabilidad va de 1 a 100.');
    var sinP = crear ? CN.devs.filter(function (v) { return v.tipo && vivo(v) && !(total(v) > 0); }).map(function (v) { return v.titulo || tipoNom(v.tipo); }) : [];
    if (sinP.length) return aviso('Falta el precio de ' + sinP.join(', ') + ': cargá sus funcionalidades o ponelo a mano con el lápiz.');
    if (crear && !CN.fecha_cierre) return aviso('Falta el cierre probable.');
    var alta = !CN.pid, msg = crear ? (alta ? 'Se crea «' + d.nombre + '» como Prospecto, con sus horas, costos y tareas. Queda en Proyectos.' : 'El borrador «' + d.nombre + '» pasa a Prospecto y escribe sus horas, costos y tareas.')
      : (alta ? 'Se guarda «' + d.nombre + '» como Borrador. No se ve en Proyectos hasta que lo crees.' : 'Se guardan los cambios de «' + d.nombre + '» (' + CN.estado + ').');
    if (!(await ask(msg, crear ? 'Crear proyecto' : 'Guardar', { ok: crear ? 'Crear' : 'Guardar' }))) return;
    try {
      var web = CN.web;
      var r = await rpc('cot_guardar_pantalla', { d: d, crear: !!crear }), av = await subirArchivos(r);
      // El pedido de la web que lo originó queda «En cotizador», vinculado a este proyecto (14/12/2026)
      if (web) { var w = await db().from('web_presupuestos').update({ estado: 'En cotizador', proyecto_id: r.pid }).eq('id', web); if (w.error) toast('El pedido ' + web + ' no quedó vinculado: ' + w.error.message, 'err'); }
      if (alta) olvidar();
      toast(r.pid + ' · ' + r.estado + (r.tareas ? ' · ' + r.tareas + ' tarea(s) de integración' : ''), 'ok');
      if (av.length) aviso('El proyecto se guardó, pero faltaron archivos:\n· ' + av.join('\n· '));
      await cargar(); if (crear) { CN = null; C.sub = 'lista'; location.hash = '#/pm/' + r.pid; return; }
      var o = await abrirCot(r.pid); CN = o.cn; CN.devs.forEach(function (v, i) { estimar(i); }); C.sub = 'nuevo'; pintar(el);
    } catch (e) { aviso(e.message); }
  }
  async function borrar(pid, el) {
    var p = (C.ini.lista || []).filter(function (x) { return x.id === pid; })[0] || { nombre: pid, borrador: false };
    if (!(await ask('Se borra «' + p.nombre + '» (' + pid + ') con sus desarrollos, horas y costos. No se puede deshacer.', p.borrador ? 'Descartar borrador' : 'Borrar proyecto', { ok: 'Borrar', peligro: true }))) return;
    try { await rpc('cot_borrar', { pid: pid }); toast(pid + ' borrado', 'ok'); if (CN && CN.pid === pid) CN = null; await cargar(); C.sub = 'lista'; pintar(el); } catch (e) { aviso(e.message); }
  }
  // El modal de la app (.mo/.md), con su título, cuerpo y pie
  function modal(id, tit, cuerpo, pie, cls) {
    var m = armarModal(id, tit, cuerpo, pie, cls || 'md-sm'); document.body.appendChild(m); openM(id); return m;   // el armador único (util.js); el último que se abre queda adelante
  }

  VISTAS.cot = async function (el, op) {
    await abrirModulo(el, { id: 'cot', texto: 'Cargando el Cotizador…', forzar: op && op.forzar, cargar: cargar,
      cargado: function () { return !!C.ini; }, firma: function () { return JSON.stringify(C.ini && C.ini.lista); }, pintar: function () { pintar(el); } });
    // #/cot/nuevo (desde Proyectos › Nueva cotización, 16/11/2026): entra directo a Nuevo proyecto
    if (subPedida() === 'nuevo' && C.sub !== 'nuevo' && C.ini) { C.sub = 'nuevo'; if (!CN) CN = recuperar() || nuevo(); pintar(el); }
    // Desde Presupuestos web (14/12/2026): Nuevo proyecto con el pedido en la minuta; al guardar, el pedido queda vinculado
    var web = null; try { web = JSON.parse(sessionStorage.getItem('cot_web') || 'null'); sessionStorage.removeItem('cot_web'); } catch (e) {}
    if (web && C.ini) {
      if (CN && CN.devs.some(function (d) { return d.tipo; }) && !(await ask(CN.pid ? 'Se cierra la edición de ' + CN.pid + ' (lo que no guardaste se pierde) y se abre el pedido de la web.' : 'Lo que tenés cargado en Nuevo proyecto se reemplaza por el pedido de la web.', 'Pasar a Cotizador', { ok: 'Seguir' }))) web = null;
      if (web) { if (CN && !CN.pid) olvidar(); CN = nuevo(); CN.nombre = web.nombre; CN.minuta.texto = CN.minuta.objetivo = CN.minuta._obj = web.texto; CN.web = web.id; C.sub = 'nuevo'; auto(); pintar(el); }
    }
    if (CN) for (var i = 0; i < CN.devs.length; i++) { if (CN.devs[i].tipo) { await catalogo(CN.devs[i].tipo).catch(function () {}); if (!CN.devs[i].est) estimar(i); } }
    el.onclick = async function (ev) {
      if (_montado !== 'cot') return;
      var bre = ev.target.closest('[data-re]'); if (bre) return reClick(bre.getAttribute('data-re'), el);
      if (ev.target.closest('.cot-ed [data-fun]')) return clickFun(ev);   // Lo que suma: el cuestionario y la corrección de cada línea
      var b = ev.target.closest('[data-cot]'); if (!b) return;
      var a = b.getAttribute('data-cot'), id = b.getAttribute('data-id');
      if (ED && /^(guardar|crear|descartar|dev-|fut-dev|precio-sug)/.test(a)) return toast('Primero terminá o cancelá el desarrollo que estás cargando.', 'err');
      if (ED && b.closest('#cot-c')) edLeer();
      if (a === 'reutilizar') return reutilizar(el);
      if (a === 'sub') { C.sub = b.getAttribute('data-s'); if (C.sub === 'nuevo' && !CN) CN = recuperar() || nuevo(); pintar(el); if (C.sub === 'nuevo') CN.devs.forEach(function (v, i) { if (v.tipo) catalogo(v.tipo).then(function () { estimar(i); }); }); return; }
      if (a === 'rapida') return typeof window.abrirNuevoProyecto === 'function' ? window.abrirNuevoProyecto() : (location.hash = '#/pm');   // el modal único de Proyectos (20/11/2026)
      if (a === 'ver') { C.sub = 'ver'; C.ver = null; pintar(el);
        try { var o = await abrirCot(id); C.ver = Object.assign(o.r, { _cn: o.cn, empresa_nombre: (C.ini.empresas.filter(function (e) { return e.id === o.r.empresa; })[0] || {}).nombre }); } catch (e) { aviso(e.message); }
        return pintar(el); }
      if (a === 'editar') {
        if (CN && !CN.pid && CN.devs.some(function (d) { return d.tipo; }) && !(await ask('Lo que tenés cargado en Nuevo proyecto queda guardado en este navegador. Se abre ' + id + ' para editar.', 'Editar', { ok: 'Abrir' }))) return;
        try { var o2 = await abrirCot(id); if (!o2.r.editable) return aviso('Ya está aprobado: se edita desde Proyectos.'); auto(); CN = o2.cn; C.sub = 'nuevo'; pintar(el); CN.devs.forEach(function (v, i) { estimar(i); }); } catch (e) { aviso(e.message); }
        return; }
      if (a === 'borrar') return borrar(id || CN.pid, el);
      if (a === 'ver-crear') { if (!(await ask('El borrador «' + C.ver.nombre + '» pasa a Prospecto y escribe sus horas, costos y tareas.', 'Crear proyecto', { ok: 'Crear' }))) return;
        try { await rpc('cot_crear', { pid: C.ver.pid }); toast(C.ver.pid + ' · Prospecto', 'ok'); await cargar(); C.sub = 'lista'; pintar(el); } catch (e) { aviso(e.message); } return; }
      if (a === 'ver-pm') { location.hash = '#/pm/' + C.ver.pid; return; }
      // editor
      if (a === 'guardar') return guardar(false, el);
      if (a === 'crear') return guardar(true, el);
      if (a === 'descartar') return ask('Se borra lo que cargaste en esta pantalla. No toca nada guardado.', 'Descartar', { ok: 'Descartar', peligro: true }).then(function (ok) { if (!ok) return; olvidar(); CN = nuevo(); pintar(el); });
      if (a === 'min-buscar') return buscarMinuta();
      if (a === 'salir') return salir(el);
      if (a === 'emp-nueva') return empresaNueva();
      if (a === 'per-mas') return elegirPersona(b.getAttribute('data-k'));
      if (a === 'per-quitar') { CN[b.getAttribute('data-k')].splice(Number(b.getAttribute('data-i')), 1); auto(); return repintar(true); }
      if (a === 'arch-quitar') { (b.getAttribute('data-k') === 'doc' ? CN._docs : dev()._ent).splice(Number(b.getAttribute('data-i')), 1); return repintar(true); }
      if (a === 'dev-nuevo') return edAbrir(-1);
      if (a === 'fut-dev') return edAbrir(-1, Number(b.getAttribute('data-i')));
      if (a === 'dev-editar') return edAbrir(Number(b.getAttribute('data-i')));
      if (a === 'dev-quitar') return quitarDev(Number(b.getAttribute('data-i')));
      if (a === 'cotd-no') { edCancelar(); return repintar(true); }
      if (a === 'cotd-ok') return edListo();
      if (a === 'cotd-cargar') return edCargar(b.getAttribute('data-k'));
      if (a === 'cotd-ent') return edEnt();
      if (a === 'cotd-mon') { var fv = dev(), mx = b.getAttribute('data-x');   // el número queda como está: cambia en qué moneda se lee
        if (b.getAttribute('data-k') === 'd') { var n0 = fv.moneda === 'USD' ? fv.usd : fv.precio; fv.moneda = mx; fv.usd = mx === 'USD' ? n0 : 0; fv.precio = mx === 'USD' ? Math.round(n0 * tc()) : n0; fv.ipc = mx === 'ARS'; }
        else { var fm = fv.mant, n1 = fm.manual ? (fm.mon === 'USD' ? fm.usd : fm.abono) : 0; fm.mon = mx; fm.usd = mx === 'USD' && n1 ? n1 : null; if (n1) fm.abono = mx === 'USD' ? Math.round(n1 * tc()) : n1; fm.ipc = mx === 'ARS'; }
        C.repinta = false; document.activeElement.blur(); document.getElementById('cot-c').innerHTML = htmlEditor(); return edEquiv(); }
      if (a === 'cotd-completar') { var cv = dev(), tl = mods(cv).filter(function (x) { return si(cv, x.id) && cv.etapa[x.id] !== 'futura' && x.horas > 0; }).map(nom); document.getElementById('cotd-alc').value = (cv.objetivo ? cv.objetivo + '\n' : '') + 'Incluye: ' + tl.join(', ') + '.'; return edLeer(); }
      if (a === 'dev-ir') { if (ev.target.closest('input,label,button:not([data-cot="dev-ir"])')) return; var k = Number(b.getAttribute('data-i')); C.plegado = k === CN.i && !C.plegado; CN.i = k; return repintar(); }
      if (a === 'ter') return terPop();
      if (a === 'precio-sug') { dev().precio = 0; return cambio(); }
      if (a === 'enl-buscar') return enlBuscar(b);
      if (a.indexOf('inc:') === 0) return incPop(a.slice(4));
    };
    el.oninput = function (ev) { if (_montado === 'cot' && ED && /^cotd-(monto|mcuo|mhs)$/.test(ev.target.id)) { edLeer(); edEquiv(); } };
    el.onchange = function (ev) {
      if (_montado !== 'cot') return;
      var t = ev.target;
      if (t.closest('#re')) return reChange(t);
      if (!CN) return;
      if (ED && t.closest('.cot-pg-form')) return edCambio(t);
      if (t.id === 'cot-emp') { ponerEmpresa(t.value); return repintar(true); }
      if (t.id === 'cot-prob') { CN.probabilidad = Number(t.value) || 0; return auto(); }
      if (t.id === 'cot-doc') { if (t.files[0]) (CN._docs = CN._docs || []).push(t.files[0]); return repintar(true); }
      if (t.id === 'cot-nom') { CN.nombre = t.value.trim(); return auto(); }
      if (t.id === 'cot-cierre') { CN.fecha_cierre = t.value; return auto(); }
      if (t.id === 'cot-precio') { var pv = dev(); pv.precio = Number(t.value) || 0; if (pv.moneda === 'USD' && tc()) pv.usd = Math.round(pv.precio / tc() * 100) / 100; return cambio(); }
      // Actividad del cliente desde el Análisis económico: queda guardada en la empresa (01/12/2026)
      if (t.hasAttribute('data-cot-act')) { var ea = empresa(), av = t.value; if (!ea || !av) return;
        db().rpc('cot_actividad', { emp: ea.id, act: av }).then(function (r) { if (r.error) return toast(r.error.message, 'err'); ea.actividad = av; estimar(CN.i); }); return; }
      if (t.id === 'cot-min') { CN.minuta.texto = t.value; if (!CN.minuta.objetivo || CN.minuta.objetivo === CN.minuta._obj) { CN.minuta.objetivo = t.value; CN.minuta._obj = t.value; } return auto(); }
      if (t.hasAttribute('data-cot-ck')) { var k = t.getAttribute('data-cot-ck'), v = dev();
        if (k === 'ter') { if (t.checked) return terPop(); delete v.ext._terceros; return cambio(); }
        if (k.indexOf('inc:') === 0) { var mid = k.slice(4); if (t.checked) { v.r[mid] = 'Sí'; incPop(mid); } else { delete v.r[mid]; limpiar(v, mid); } return cambio(); }
      }
    };
  };
  VISTAS.cot.precargar = cargar;
  // ── Puente con Nuevo proyecto (pm.js, 14/12/2026): el mismo cuestionario, la IA de la minuta, la copia y Costos, sobre un desarrollo del modal ──
  // q = { que: 'cue' | 'ia' | 'cop' | 'ter', empresa, nombre, tipo, titulo, cot (lo cargado antes o null), texto (ia), base (cop: { ids, cant, id }) }
  // Devuelve una promesa con { cot, total, horas, lista: [[nombre, horas]], costos } al cerrar, o null si el tipo no tiene cuestionario.
  // Mientras está abierto, el Cotizador trabaja sobre una copia aparte (CN se restituye al cerrar): no toca la cotización en curso ni el borrador del navegador.
  VISTAS.cot.puente = async function (q) {
    if (!C.ini) await cargar(); await catalogo(q.tipo);
    var v = q.cot ? JSON.parse(JSON.stringify(q.cot)) : vacio(); v.tipo = q.tipo; v.titulo = q.titulo || ''; if (!v.mant) v.mant = vacio().mant;
    if (!mods(v).length) return null;
    if (!q.cot) mods(v).forEach(function (x) { if (x.sugerido && esBase(x) && !v.r[x.id]) v.r[x.id] = 'Sí'; });
    if (q.base) { q.base.ids.forEach(function (x) { if (mod(v, x)) v.r[x] = 'Sí'; }); v.cant = Object.assign({}, v.cant, q.base.cant || {}); v.base = { de: q.base.id }; }
    var prev = CN, idm = q.que === 'ter' ? 'm-ter' : 'm-enc';
    CN = Object.assign(nuevo(), { pid: '__modal', empresa: q.empresa || '', nombre: q.nombre || '', devs: [v], i: 0 });
    if (q.que === 'ia') {
      var gj = (await geminiBase('cot_interpretar_pedir', { texto: q.texto, tipo: q.tipo })).json || {};
      (gj.modulos || []).forEach(function (m) { if (m && !m.opcional && mod(v, m.id)) v.r[m.id] = 'Sí'; });
    }
    conMadres(v);
    v.est = await rpc('estimar_desarrollo', { tipo: v.tipo, empresa_id: CN.empresa, opts: { sel: sel(v), cant: v.cant, mejora: !!v.mejora, escala: v.escala || '', estado: v.etapa, hs: v.hs || {}, otros: v.otros || [] } });
    if (q.que === 'ter') terPop(); else encAbrir();
    return new Promise(function (res) {
      var m = document.getElementById(idm), ob = new MutationObserver(async function () {
        if (m.classList.contains('open')) return; ob.disconnect(); clearTimeout(_t[0]);
        try { v.est = await rpc('estimar_desarrollo', { tipo: v.tipo, empresa_id: CN.empresa, opts: { sel: sel(v), cant: v.cant, mejora: !!v.mejora, escala: v.escala || '', estado: v.etapa, hs: v.hs || {}, otros: v.otros || [] } }); } catch (e) { v.est = v.est && v.est.ok ? v.est : null; }
        CN = prev; var e = v.est && v.est.ok ? v.est : null, hs = hEst(v);
        var lista = Object.keys(hs).map(function (id) { var x = mod(v, id); return [x ? nom(x) : id, Math.round(hs[id] * 10) / 10]; });
        delete v.est; delete v.ref; delete v.an; delete v.enl;
        res({ cot: v, total: e ? (e.sugerido_ars != null ? Number(e.sugerido_ars) : Math.round(e.horas * (e.valor_hora || 0))) : 0, horas: e ? Number(e.horas) || 0 : 0, lista: lista,
              costos: items(v.ext._terceros).length });
      });
      ob.observe(m, { attributes: true, attributeFilter: ['class'] });
    });
  };
  // La copia: los desarrollos de un proyecto anterior con sus funcionalidades
  VISTAS.cot.base = function (pid) { return rpc('cot_base', { pid: pid }); };
})();
