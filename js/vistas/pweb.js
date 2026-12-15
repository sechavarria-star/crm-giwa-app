/* ══════════════════════════════════════════════════════════════════════
   vistas/pweb.js · Presupuestos web (14/12/2026)
   ──────────────────────────────────────────────────────────────────────
   Los pedidos del cotizador de giwa-ia.com (crm_giwa.web_presupuestos, los
   escribe la API de la web). Cada uno queda como solicitud:
   · Pasar a Cotizador: abre Nuevo proyecto con el pedido en la minuta. Al
     guardar el borrador, el pedido pasa a «En cotizador» con su proyecto
     (lo hace cot.js con sessionStorage 'cot_web').
   · Descartar: queda «Descartado», sin borrarse.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var S = { L: null, est: 'Pendiente' };
  var ESTADOS = ['Pendiente', 'En cotizador', 'Descartado'];

  async function cargar() {
    var r = await db().from('web_presupuestos').select('*').order('fecha', { ascending: false }).limit(1000);
    if (r.error) throw new Error(r.error.message);
    S.L = r.data;
  }
  function hora(f) { var d = new Date(f); return isNaN(d) ? '' : ff(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function cuantos(e) { return S.L.filter(function (x) { return x.estado === e; }).length; }

  function pintar(el) {
    if (_montado !== 'pweb') return;
    var L = S.L.filter(function (x) { return x.estado === S.est; });
    var h = uiHd('Presupuestos web', 'Pedidos del cotizador de giwa-ia.com. Cada uno se pasa al Cotizador o se descarta.') +
      uiTabs(ESTADOS.map(function (e) { return [e, e + ' (' + cuantos(e) + ')']; }), S.est, 'role="group" aria-label="Estado"');
    h += L.length ? '<div class="card card-tabla u-p0 u-ovx u-mt10"><table class="ui-tbl"><thead><tr><th>Fecha</th><th>Nombre</th><th>Empresa</th><th>Necesita</th><th>Para cuándo</th>' +
      (S.est === 'En cotizador' ? '<th>Proyecto</th>' : '') + '</tr></thead><tbody>' + L.map(function (x) {
        return '<tr class="ui-fila" data-pw="' + esc(x.id) + '"><td class="ui-num">' + esc(hora(x.fecha)) + '</td><td>' + esc(x.nombre) + '</td><td>' + esc(x.empresa || '—') + '</td>' +
          '<td>' + esc(x.servicios) + '</td><td>' + esc(x.plazo || '—') + '</td>' + (S.est === 'En cotizador' ? '<td class="ui-num">' + esc(x.proyecto_id || '—') + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>'
      : '<div class="empty u-mt10">No hay pedidos ' + (S.est === 'Pendiente' ? 'pendientes' : S.est === 'Descartado' ? 'descartados' : 'en el Cotizador') + '.</div>';
    el.innerHTML = h;
  }

  function abrir(el, id) {
    var x = S.L.find(function (y) { return y.id === id; }); if (!x) return;
    var dato = function (l, v, cls) { return '<div class="fg"><span class="fl">' + l + '</span><div class="fin-mj ' + (cls || '') + '">' + (v || '—') + '</div></div>'; };
    var cuerpo = '<div class="g2">' +
        dato('Nombre', esc(x.nombre)) + dato('Empresa', esc(x.empresa)) +
        dato('Mail', '<a class="ui-azul" href="mailto:' + esc(x.email) + '">' + esc(x.email) + '</a>') + dato('Teléfono', esc(x.telefono), 'ui-num') +
        dato('Fecha', esc(hora(x.fecha)), 'ui-num') + dato('Estado', esc(x.estado) + (x.proyecto_id ? ' · <span class="ui-num">' + esc(x.proyecto_id) + '</span>' : '')) +
      '</div>' + dato('Necesita', esc(x.servicios)) + dato('Funcionalidades', esc(x.detalle)) + dato('Para cuándo', esc(x.plazo)) + dato('La idea', esc(x.idea));
    var pie = '<button class="btn bg" data-cerrar="m-pweb">Cerrar</button>' + (x.estado === 'Pendiente'
      ? '<span class="u-mla"></span><button class="btn bg" data-pwa="descartar">' + ico('borrar') + ' Descartar</button><button class="btn bp" data-pwa="cot">' + ico('lista') + ' Pasar a Cotizador</button>' : '');
    var m = armarModal('m-pweb', 'Pedido ' + x.id, cuerpo, pie, '');
    m.onclick = async function (ev) {
      var b = ev.target.closest('[data-pwa]'); if (!b) return;
      if (b.getAttribute('data-pwa') === 'descartar') {
        if (!(await ask('El pedido de ' + x.nombre + ' queda como Descartado. No se borra.', 'Descartar pedido', { ok: 'Descartar' }))) return;
        var r = await db().from('web_presupuestos').update({ estado: 'Descartado' }).eq('id', x.id);
        if (r.error) return toast(r.error.message, 'err');
        x.estado = 'Descartado'; closeM('m-pweb'); toast('Pedido descartado', 'ok'); return pintar(el);
      }
      // Al Cotizador: Nuevo proyecto con el pedido en la minuta; cot.js lo vincula al guardar el borrador
      try { sessionStorage.setItem('cot_web', JSON.stringify({ id: x.id, nombre: x.empresa || x.nombre, texto: textoMinuta(x) })); } catch (e) { return toast('No pude pasarlo: ' + e.message, 'err'); }
      closeM('m-pweb'); location.hash = '#/cot/nuevo';
    };
    openM('m-pweb');
  }
  function textoMinuta(x) {
    return ['Pedido de la web ' + x.id + ' (' + ff(x.fecha) + ')',
      x.nombre + (x.empresa ? ' · ' + x.empresa : '') + ' · ' + x.email + (x.telefono ? ' · ' + x.telefono : ''),
      'Necesita: ' + x.servicios, x.detalle ? 'Funcionalidades:\n' + x.detalle : '', x.plazo ? 'Para cuándo: ' + x.plazo : '', x.idea || ''
    ].filter(Boolean).join('\n\n');
  }

  VISTAS.pweb = async function (el, op) {
    await abrirModulo(el, { id: 'pweb', texto: 'Cargando los pedidos…', forzar: op && op.forzar, cargar: cargar,
      cargado: function () { return !!S.L; }, firma: function () { return JSON.stringify(S.L); }, pintar: function () { pintar(el); } });
    el.onclick = function (ev) {
      if (_montado !== 'pweb') return;
      var t = ev.target.closest('[data-tab]'); if (t) { S.est = t.getAttribute('data-tab'); return pintar(el); }
      var f = ev.target.closest('[data-pw]'); if (f) return abrir(el, f.getAttribute('data-pw'));
    };
  };
  VISTAS.pweb.precargar = cargar;
})();
