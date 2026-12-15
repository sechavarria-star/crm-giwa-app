/* ══════════════════════════════════════════════════════════════════════
   vistas/pol.js · Herramientas › Política económica (30/11/2026) · sólo Sebas y Victoria
   ──────────────────────────────────────────────────────────────────────
   Lo definido en la Política de precios, con sus valores editables: valor hora en USD,
   tope de bonificación por Tier, horas base, horas del catálogo y horas del abono.
   Valores de mercado vive acá como una sección (la tabla y su «Actualizar» siguen en her.js).
   Se lee con pol_leer y se guarda con pol_guardar (la base vuelve a verificar el permiso).
   Lo que cambia vale para lo que se cotiza de acá en adelante; las propuestas guardadas no cambian.
   14/12/2026: dos pestañas. Política económica suma Soporte y plazos (hora de soporte ARS y USD, horas por mes) y
   Targets tiene las metas de facturación y de proyectos; vinieron de Configuración › Valor hora y targets.
   ══════════════════════════════════════════════════════════════════════ */
var POL = (function () {
  var P = { d: null, cat: {}, tipo: 'APP', q: '', cambios: {}, abre: { vh: true, tier: true }, enl: null, tab: 'pol' };
  var BASE_APP = ['APP-001', 'APP-002', 'APP-023', 'APP-018'];   // base de Web App: maqueta, modelo de datos, relevamiento y pruebas
  var hn = function (n) { return String(Math.round((Number(n) || 0) * 100) / 100).replace('.', ','); };

  async function cargar() {
    var r = await db().rpc('pol_leer');
    if (r.error) throw new Error(r.error.message);
    P.d = r.data;
  }
  // Enlatados (01/12/2026): los competidores por actividad; los busca y corrige cualquiera del equipo
  async function cargarEnl() {
    var r = await Promise.all([db().from('enlatados').select('*').order('actividad').order('nombre'),
      db().from('cot_config').select('valor').eq('clave', 'Empresa_Actividad').maybeSingle()]);
    if (r[0].error) throw new Error(r[0].error.message);
    P.enl = r[0].data || []; P.acts = String(((r[1] || {}).data || {}).valor || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function htmlEnl() {
    var por = {}, ord = [];
    (P.enl || []).forEach(function (x) { if (!por[x.actividad]) { por[x.actividad] = []; ord.push(x.actividad); } por[x.actividad].push(x); });
    var c = function (x, k, t, ph, w) { return '<input class="fc' + (t === 'number' ? ' ui-num' : '') + '" ' + (t ? 'type="' + t + '" ' : '') + 'data-enl="' + x.id + '" data-enl-k="' + k + '" value="' + esc(x[k] == null ? '' : x[k]) + '" placeholder="' + (ph || '') + '" aria-label="' + (ph || k) + '">'; };
    var h = ord.map(function (a) {
      return '<div class="ui-lat-h u-mt10">' + esc(a) + '</div>' + por[a].map(function (x) {
        return '<div class="pol-enl">' + c(x, 'nombre', '', 'Nombre y plan') + c(x, 'precio_mes', 'number', 'Precio por mes') +
          '<select class="fc" data-enl="' + x.id + '" data-enl-k="moneda" aria-label="Moneda"><option' + (x.moneda !== 'USD' ? ' selected' : '') + '>ARS</option><option' + (x.moneda === 'USD' ? ' selected' : '') + '>USD</option></select>' +
          c(x, 'usuarios', 'number', 'Usuarios') + c(x, 'url', '', 'Página del precio') +
          uiIb('borrar', 'Borrar este enlatado', 'bor', 'data-pol-enl-borrar="' + x.id + '"') + '</div>'; }).join(''); }).join('');
    var acts = P.acts || [];
    return (h || '<div class="ui-nota-t">Todavía no hay enlatados.</div>') +
      '<div class="pol-tools u-mt10"><select class="fc u-wauto" id="pol-enl-act" aria-label="Actividad">' + (acts.length ? acts : ['Fumigación y control de plagas']).map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select>' +
      '<input class="fc" id="pol-enl-n" placeholder="Nombre del enlatado" aria-label="Nombre del enlatado">' + uiBtn('Agregar', 'mas', 's', 'data-pol="enl-alta"') + '</div>' +
      '<div class="ui-nota-t">Cada cambio se guarda al salir del campo. Los precios en ARS van sin IVA si el enlatado lo aclara.</div>';
  }

  async function cargarCat(t) {
    if (P.cat[t]) return;
    var r = await db().from('catalogo_modulos').select('id,nombre,pregunta,horas_base,grupo,bloque_comercial,orden,padre')
      .eq('tipo_desarrollo_id', t).eq('activo', true).order('orden');
    if (r.error) throw new Error(r.error.message);
    P.cat[t] = r.data || [];
  }

  // Un valor editable: lo cambiado queda en P.cambios hasta tocar «Guardar cambios»
  function val(k, orig) { return P.cambios[k] != null ? P.cambios[k] : orig; }
  function inp(k, orig, lbl, suf) {
    var v = val(k, orig);
    return '<input class="fc ui-num pol-in' + (P.cambios[k] != null ? ' pol-mod' : '') + '" type="number" min="0" step="any" data-pk="' + esc(k) + '" data-o="' + esc(orig == null ? '' : orig) + '" value="' + esc(v == null ? '' : v) + '" aria-label="' + esc(lbl) + '">' +
      (suf ? '<span class="pol-suf">' + suf + '</span>' : '');
  }
  function fila(lbl, ctl, sub) { return '<div class="pol-f"><span class="ui-f1">' + lbl + (sub ? '<span class="cot-sub">' + sub + '</span>' : '') + '</span>' + ctl + '</div>'; }
  function sec(k, t, nota, cuerpo) { return uiDesp({ t: t, open: !!P.abre[k], attrs: 'data-pol-sec="' + k + '"' }, (nota ? '<div class="ui-nota-t u-mb6">' + nota + '</div>' : '') + cuerpo); }

  function htmlVh() {
    var c = P.d.config, usd = Number(val('config:vh_usd', c.vh_usd)) || 0;
    return fila('Valor hora (USD)', inp('config:vh_usd', c.vh_usd, 'Valor hora en USD')) +
      fila('Hoy, con TC <span class="ui-num">' + hn(P.d.tc) + '</span>', '<span class="ui-num" id="pol-vh-ars">' + fmt(usd * P.d.tc) + '</span>');
  }
  function htmlTier() {
    return P.d.tier.map(function (t) { return fila(uiTier(t.id) + ' ' + esc(t.segmento || ''), inp('tier:' + t.id, t.tope, 'Tope de ' + t.id, '%')); }).join('');
  }
  function htmlBase() {
    var c = P.d.config, app = P.cat.APP || [], hb = BASE_APP.reduce(function (s, id) { var m = app.find(function (x) { return x.id === id; }); return s + (m ? Number(val('cat:' + id, m.horas_base)) || 0 : 0); }, 0);
    return '<div class="ui-lat-h">Agente IA</div>' +
      fila('Completo', '<span class="ui-num">' + hn(P.d.ia_base) + ' h</span>', 'Suma de la base del catálogo de Agente IA: se edita en Horas del catálogo.') +
      fila('Sencillo', inp('config:base_horas_sencillo', c.base_horas_sencillo, 'Horas base de un agente sencillo', 'h')) +
      fila('Evolución de un agente existente', inp('config:base_horas_evolucion', c.base_horas_evolucion, 'Horas base de una evolución', 'h')) +
      '<div class="ui-lat-h u-mt10">Web App</div>' +
      fila('Base', '<span class="ui-num">' + hn(hb) + ' h</span>', 'Maqueta, modelo de datos, relevamiento y pruebas: se editan en Horas del catálogo.');
  }
  function htmlCat() {
    var L = P.cat[P.tipo] || [], por = {}, ord = [];
    L.forEach(function (m) { var g = m.grupo || m.bloque_comercial || 'Otros'; if (!por[g]) { por[g] = []; ord.push(g); } por[g].push(m); });
    return '<div class="pol-tools"><select class="fc u-wauto" data-pol-tipo aria-label="Tipo de desarrollo">' + P.d.tipos.map(function (t) { return '<option value="' + esc(t.id) + '"' + (t.id === P.tipo ? ' selected' : '') + '>' + esc(t.nombre) + '</option>'; }).join('') + '</select>' +
      '<input class="fc" id="pol-q" placeholder="Buscar funcionalidad" value="' + esc(P.q) + '" aria-label="Buscar funcionalidad"></div>' +
      (!L.length ? '<div class="ui-nota-t">Sin funcionalidades.</div>' : ord.map(function (g) {
        var tot = por[g].reduce(function (s, m) { return s + (Number(val('cat:' + m.id, m.horas_base)) || 0); }, 0);
        return uiDesp({ t: g, n2: true, open: !!P.q || !!P.abre['g:' + g], attrs: 'data-pol-sec="g:' + esc(g) + '"', v: '<span class="ui-num">' + hn(tot) + ' h</span>' },
          por[g].map(function (m) { var n = m.nombre || m.pregunta || m.id;
            return '<div class="pol-f pol-cat" data-txt="' + esc((n + ' ' + (m.pregunta || '')).toLowerCase()) + '"' + (P.q && (n + ' ' + (m.pregunta || '')).toLowerCase().indexOf(P.q) < 0 ? ' hidden' : '') + '>' +
              '<span class="ui-f1">' + esc(n) + '</span>' + inp('cat:' + m.id, Number(m.horas_base), 'Horas de ' + n, 'h') + '</div>'; }).join(''));
      }).join(''));
  }
  // Los valores viejos de CotConfig pueden venir como «$ 62.246»: el campo los muestra como número. «36.64» ya es un número: ese punto es decimal
  function nCfg(x) { var t = String(x == null ? '' : x).replace(/[^\d,.-]/g, ''); if (!t) return ''; if (/^\d+(\.\d{1,2})?$/.test(t)) return Number(t) > 0 ? t : ''; var n = Number(t.replace(/\./g, '').replace(',', '.')); return n > 0 ? String(n) : ''; }
  function htmlSop() {
    var c = P.d.config;
    return fila('Hora de soporte (ARS)', inp('config:VHSOPORTEGIWAARS', nCfg(c.VHSOPORTEGIWAARS), 'Hora de soporte en pesos')) +
      fila('Hora de soporte (USD)', inp('config:VHSOPORTEGIWAUSD', nCfg(c.VHSOPORTEGIWAUSD), 'Hora de soporte en dólares')) +
      fila('Horas por mes', inp('config:horas_mes', nCfg(c.horas_mes) || '60', 'Horas por mes', 'h'));
  }
  function htmlTargets() {
    var c = P.d.config;
    return '<div class="ui-tarjeta">' +
      fila('Facturación por mes (ARS)', inp('config:target_fee_mensual', nCfg(c.target_fee_mensual), 'Facturación por mes'), 'Es la línea punteada del gráfico de Estado financiero.') +
      fila('Proyectos nuevos por año', inp('config:target_proyectos_anio', nCfg(c.target_proyectos_anio), 'Proyectos nuevos por año'), 'Cuántos proyectos nuevos queremos cerrar en el año.') + '</div>';
  }
  function htmlAbono() {
    var c = P.d.config;
    return fila('Tope por mes', inp('config:abono_tope_horas', c.abono_tope_horas, 'Tope de horas por mes', 'h')) +
      fila('Monitoreo', inp('config:abono_h_monitoreo', c.abono_h_monitoreo, 'Horas de monitoreo', 'h')) +
      fila('Reunión mensual', inp('config:abono_h_reunion', c.abono_h_reunion, 'Horas de reunión mensual', 'h')) +
      fila('Análisis', inp('config:abono_h_analisis', c.abono_h_analisis, 'Horas de análisis', 'h')) +
      fila('Ajustes', inp('config:abono_h_ajustes', c.abono_h_ajustes, 'Hasta tantas horas de ajustes', 'h'), 'Hasta este número de horas por mes.');
  }
  function htmlReglas() {
    var R = ['Precio de referencia = horas × valor hora. Es el mismo cálculo en Nuevo proyecto, En la reunión, Reutilizar y Carga rápida.',
      'Se cobra sólo la Fase 1. La Fase 2 se cotiza aparte, con el mismo valor hora, y queda guardada.',
      'Estado de cada funcionalidad: Suma, Se simplifica, Se bonifica, Se reutiliza, Fase 2 o No se incluye.',
      'No se regala trabajo: lo reutilizado se cobra con sus horas completas. Cobrar menos es una decisión y va a la bonificación.',
      'El cliente ve lo reutilizado sólo si viene de un proyecto suyo. GIWA ve siempre la ganancia por reutilizar.',
      'Precio final = referencia − bonificación + recargo. El recargo no tiene tope. La hora efectiva se muestra siempre.',
      'La dificultad está en las horas de cada funcionalidad: no se aplica un factor encima.',
      'Se cotiza en ARS o en USD, con el TC del BCRA del día de la cotización, guardado con ella.',
      'Sin IVA. Sin margen hasta tener el costo real de la hora.',
      'El mercado es un control, no el precio: sirve para argumentar y para avisar.'];
    return '<ul class="pol-ul">' + R.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
  }

  function nCambios() { return Object.keys(P.cambios).length; }
  function html(mercado) {
    var u = String((P.d.config.pol_actualizado || '')).split('|'), n = nCambios();
    var cab = uiHd('Política económica', 'Lo definido para cotizar y sus valores. Lo que cambies vale para lo que se cotiza de acá en adelante: las propuestas guardadas no cambian.',
        '<span class="ui-nota-t" id="pol-n">' + (n ? n + ' cambio' + (n === 1 ? '' : 's') + ' sin guardar' : '') + '</span>' + uiBtn('Guardar cambios', 'guardar', 'p', 'data-pol="guardar"')) +
      uiTabs([['pol', 'Política económica', 'data-pol="tab" data-t="pol"'], ['tg', 'Targets', 'data-pol="tab" data-t="tg"']], P.tab) +
      (u[0] ? '<div class="ui-nota-t u-mb12">Último cambio: <span class="ui-num">' + esc(ff(u[0])) + '</span>' + (u[1] ? ' · ' + esc(u[1].split('@')[0]) : '') + '</div>' : '');
    if (P.tab === 'tg') return cab + htmlTargets();
    return cab +
      sec('vh', 'Valor hora', 'Precio de referencia = horas × valor hora. Un único valor, en USD, al TC del BCRA del día en que se cotiza.', htmlVh()) +
      sec('tier', 'Tier y bonificación', 'El Tier no multiplica el precio: sólo pone el tope de la bonificación. Si se pasa, avisa y deja guardar.', htmlTier()) +
      sec('base', 'Horas base por tipo de desarrollo', 'Lo que se suma siempre, antes de las funcionalidades.', htmlBase()) +
      sec('cat', 'Horas del catálogo', 'Las horas de cada funcionalidad ya incluyen su dificultad.', htmlCat()) +
      sec('sop', 'Soporte y plazos', 'La hora de soporte es lo que se cobra cada hora de soporte. Las horas por mes dan el plazo de un desarrollo.', htmlSop()) +
      sec('abono', 'Abono mensual', 'Se calcula aparte de la implementación: horas del mes × valor hora, con tope. El Cotizador las va a usar en la etapa 3.', htmlAbono()) +
      sec('enl', 'Enlatados del rubro', 'GIWA contra el software enlatado de la actividad del cliente, a 12 meses. Se buscan desde el Cotizador con Gemini.', htmlEnl()) +
      sec('mercado', 'Valores de mercado', 'La hora efectiva se compara con este rango en USD por rol. Es la única referencia de mercado.', mercado || '') +
      sec('reglas', 'Reglas', '', htmlReglas());
  }
  function recordarAbiertas(el) { el.querySelectorAll('[data-pol-sec]').forEach(function (d) { P.abre[d.getAttribute('data-pol-sec')] = d.classList.contains('open'); }); }

  async function pintar(el, mercado) {
    if (!P.d) {
      el.innerHTML = '<div class="loading"><div class="spin"></div> Cargando la política…</div>';
      try { await cargar(); await Promise.all([cargarCat('APP'), cargarCat(P.tipo), cargarEnl()]); }
      catch (e) { el.innerHTML = '<div class="card">No pude cargar la política: ' + esc(e.message || e) + '</div>'; return; }
    }
    recordarAbiertas(el);
    el.innerHTML = html(mercado);
  }
  function marcarN() { var n = nCambios(), e = document.getElementById('pol-n'); if (e) e.textContent = n ? n + ' cambio' + (n === 1 ? '' : 's') + ' sin guardar' : ''; }
  // Eventos: los llama her.js; devuelven true si eran de esta pantalla
  function entrada(ev) {
    var t = ev.target;
    if (t.id === 'pol-q') { P.q = t.value.trim().toLowerCase();
      document.querySelectorAll('.pol-cat').forEach(function (f) { f.hidden = !!P.q && f.getAttribute('data-txt').indexOf(P.q) < 0; });
      if (P.q) document.querySelectorAll('[data-pol-sec^="g:"]').forEach(function (d) { d.classList.add('open'); });
      return true; }
    if (t.hasAttribute('data-pk')) { var k = t.getAttribute('data-pk');
      if (t.value === t.getAttribute('data-o')) delete P.cambios[k]; else P.cambios[k] = t.value;
      t.classList.toggle('pol-mod', P.cambios[k] != null); marcarN();
      if (k === 'config:vh_usd') { var e = document.getElementById('pol-vh-ars'); if (e) e.textContent = fmt((Number(t.value) || 0) * P.d.tc); }
      return true; }
    return false;
  }
  async function cambio(ev, el, repintar) {
    var t = ev.target;
    if (t.hasAttribute('data-enl')) { var id = Number(t.getAttribute('data-enl')), k = t.getAttribute('data-enl-k'), v = t.value.trim(), o = {};
      o[k] = k === 'precio_mes' || k === 'usuarios' ? (v === '' ? null : Number(v)) : (v || (k === 'moneda' ? 'ARS' : null));
      if (k === 'nombre' && !o.nombre) { toast('El nombre no puede quedar vacío', 'err'); return true; }
      o.actualizado = new Date().toISOString(); o.fecha = new Date().toISOString().slice(0, 10);
      var r = await db().from('enlatados').update(o).eq('id', id);
      if (r.error) toast(r.error.message, 'err'); else { var x = (P.enl || []).find(function (e) { return e.id === id; }); if (x) Object.assign(x, o); toast('Guardado', 'ok'); }
      return true; }
    if (t.hasAttribute('data-pol-tipo')) { P.tipo = t.value; P.q = '';
      try { await cargarCat(P.tipo); } catch (e) { return toast(e.message, 'err'), true; }
      repintar(); return true; }
    return false;
  }
  async function clic(ev, el, repintar) {
    var bt = ev.target.closest('[data-pol="tab"]');
    if (bt) { P.tab = bt.getAttribute('data-t'); repintar(); return true; }   // lo cambiado sin guardar se conserva al cambiar de pestaña
    var bb = ev.target.closest('[data-pol-enl-borrar]');
    if (bb) { var r0 = await db().from('enlatados').delete().eq('id', Number(bb.getAttribute('data-pol-enl-borrar')));
      if (r0.error) toast(r0.error.message, 'err'); else { P.enl = null; await cargarEnl(); repintar(); } return true; }
    if (ev.target.closest('[data-pol="enl-alta"]')) { var n = (document.getElementById('pol-enl-n') || {}).value || '', a = (document.getElementById('pol-enl-act') || {}).value || '';
      if (!n.trim()) { toast('Escribí el nombre del enlatado', 'err'); return true; }
      var r1 = await db().from('enlatados').insert({ actividad: a, nombre: n.trim() });
      if (r1.error) toast(r1.error.message, 'err'); else { await cargarEnl(); repintar(); } return true; }
    var b = ev.target.closest('[data-pol="guardar"]'); if (!b) return false;
    var n = nCambios(); if (!n) { toast('No hay cambios', 'ok'); return true; }
    var c = { config: {}, tier: {}, catalogo: {} };
    for (var k in P.cambios) { var v = String(P.cambios[k]).trim(), i = k.indexOf(':'), g = k.slice(0, i), id = k.slice(i + 1);
      if (v === '' || !(Number(v) >= 0)) { toast('Hay un valor vacío o inválido', 'err'); return true; }
      c[g === 'cat' ? 'catalogo' : g][id] = v; }
    b.disabled = true;
    var r = await db().rpc('pol_guardar', { c: c });
    b.disabled = false;
    if (r.error) { toast(r.error.message, 'err'); return true; }
    toast('Política guardada', 'ok');
    P.cambios = {}; P.cat = {}; P.d = null; repintar();
    return true;
  }
  return { pintar: pintar, entrada: entrada, cambio: cambio, clic: clic };
})();
