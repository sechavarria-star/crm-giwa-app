/* ══════════════════════════════════════════════════════════════════════
   vistas/mails.js · Mails por enviar (11/12/2026)
   ──────────────────────────────────────────────────────────────────────
   Una sola bandeja para todos los mails: Soporte, Facturación, reclamos y avisos de pago.
   Ninguno sale solo: «Revisar» abre la ventana de mail (mailAdmin, js/cobro.js) con
   Descartar y Enviar; «Descartar» también está en cada fila. Agrupados por empresa y, dentro, por desarrollo (mails_revisar).
   Salen en el momento, sin pasar por acá: «Creá tu contraseña», el blanqueo con PIN
   y los avisos internos al equipo.
   El número del menú es MAILS_N (lo pinta pintarBarra en js/app.js).
   ══════════════════════════════════════════════════════════════════════ */
var MAILS_N = 0;
(function () {
  var M = { d: null };
  var ORIGEN = { ticket: 'Soporte · Pedido nuevo', nota: 'Soporte · Respuesta', resuelto: 'Soporte · Cierre', cierre: 'Soporte · Cierre',
    reporte: 'Soporte · Reporte', invitacion: 'Soporte · Invitación al portal', factura: 'Facturación · Factura', reclamo: 'Facturación · Reclamo',
    pago: 'Administración · Aviso de pago' };

  async function cargar() {
    var r = await db().rpc('mails_revisar'); if (r.error) throw new Error(r.error.message);
    M.d = r.data || []; MAILS_N = M.d.length; pintarBarra();
  }
  function pintar(el) {
    var L = M.d, grupos = [];
    L.forEach(function (m) { var e = m.empresa || 'Sin empresa', g = grupos.find(function (x) { return x.e === e; }); if (!g) grupos.push(g = { e: e, L: [] }); g.L.push(m); });
    el.innerHTML = uiHd('Mails por enviar', 'Ninguno sale solo: revisalo, corregilo si hace falta y tocá «Enviar».') +
      (!L.length ? '<div class="empty">No hay mails por enviar.</div>' : grupos.map(function (g) {
        return uiDesp({ t: g.e, n: g.L.length, open: true },
          '<table class="tbl"><thead><tr><th>Desarrollo</th><th>Origen</th><th>Para</th><th>Asunto</th><th>Sale desde</th><th class="u-tr">Fecha</th><th></th></tr></thead><tbody>' +
          g.L.map(function (m) {
            return '<tr><td>' + esc(m.desarrollo || '—') + '</td><td>' + esc(ORIGEN[m.tipo] || m.tipo || 'Mail') + '</td><td>' + esc(m.para || '—') + '</td>' +
              '<td>' + esc(m.asunto) + (m.error ? '<div class="u-c-rd u-s11">No salió: ' + esc(m.error) + '</div>' : '') + '</td><td>' + esc(m.de || '—') + '</td>' +
              '<td class="u-tr"><span class="ui-num">' + esc(ff(m.creado)) + '</span></td>' +
              '<td class="u-tr u-nw">' + uiBtn('Descartar', 'cerrar', 's', 'data-mdes="' + m.id + '"') + ' ' + uiBtn('Revisar', 'mail', 's', 'data-mrev="' + m.id + '"') + '</td></tr>';
          }).join('') + '</tbody></table>');
      }).join(''));
  }
  VISTAS.mails = async function (el, op) {
    await abrirModulo(el, { id: 'mails', cargado: function () { return !!M.d; }, cargar: cargar, pintar: function () { pintar(el); },
      firma: function () { return JSON.stringify(M.d); }, forzar: op && op.forzar });
    el.onclick = function (ev) {
      var b = ev.target.closest('[data-mrev],[data-mdes]'); if (!b) return;
      var id = b.getAttribute('data-mrev') || b.getAttribute('data-mdes'), m = M.d.find(function (x) { return String(x.id) === id; }); if (!m) return;
      var fin = async function () { await cargar(); if (_montado === 'mails') pintar(el); };
      if (b.hasAttribute('data-mdes')) return window.mailDescartar(m, fin);
      window.mailAdmin(Object.assign({}, m, { onFin: fin }));
    };
  };
  VISTAS.mails.precargar = cargar;
})();
