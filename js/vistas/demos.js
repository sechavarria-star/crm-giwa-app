/* ══════════════════════════════════════════════════════════════════════
   vistas/demos.js · Portal de demos de la web (14/12/2026)
   ──────────────────────────────────────────────────────────────────────
   Quién entró a las demos de app.giwa-ia.com, a cuál y cuántas veces.
   Los registros los escribe la API de la web (crm_giwa.web_solicitudes);
   los números salen de v_web_demos_resumen y v_web_demos_total.
   Cada ingreso es una fila: quien ya se registró vuelve a entrar sin el
   formulario y suma otra. Las demos abiertas (sin registro) no se cuentan.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var S = { res: null, tot: null, regs: null, demos: {}, q: '' };
  var TOPE = 500;

  async function cargar() {
    var r = await Promise.all([
      db().from('v_web_demos_resumen').select('*').order('orden'),
      db().from('v_web_demos_total').select('*').maybeSingle(),
      db().from('web_solicitudes').select('id,fecha,nombre,empresa,email,telefono,demo_id').order('fecha', { ascending: false }).limit(TOPE)
    ]);
    var err = r.find(function (x) { return x.error; }); if (err) throw new Error(err.error.message);
    S.res = r[0].data; S.tot = r[1].data || {}; S.regs = r[2].data;
    S.demos = {}; S.res.forEach(function (d) { S.demos[d.demo_id] = d.titulo; });
  }
  function num(n) { return '<span class="ui-num">' + (Number(n) || 0) + '</span>'; }
  function hora(f) { var d = new Date(f); return isNaN(d) ? '' : ff(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

  function htmlResumen() {
    return '<div class="card card-tabla u-p0 u-ovx u-mb12"><table class="ui-tbl"><thead><tr><th>Demo</th><th>Acceso</th><th class="ui-r">Ingresos</th>' +
      '<th class="ui-r">Personas</th><th class="ui-r">Últimos 30 días</th><th class="ui-r">Último ingreso</th></tr></thead><tbody>' +
      S.res.map(function (d) {
        var acc = d.estado !== 'Activa' ? 'Próximamente' : d.acceso === 'Abierta' ? 'Abierta, sin registro' : d.acceso;
        return '<tr><td>' + esc(d.titulo) + '</td><td class="u-c-mt">' + esc(acc) + '</td><td class="ui-r">' + num(d.ingresos) + '</td><td class="ui-r">' + num(d.personas) + '</td>' +
          '<td class="ui-r">' + num(d.ingresos_30d) + '</td><td class="ui-r">' + esc(d.ultimo ? ff(d.ultimo) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function htmlRegistros() {
    var q = S.q.toLowerCase();
    var L = S.regs.filter(function (x) {
      return !q || [x.nombre, x.empresa, x.email, x.telefono, S.demos[x.demo_id]].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    if (!L.length) return '<div class="empty">' + (S.regs.length ? 'Nada coincide con la búsqueda.' : 'Todavía nadie se registró en el portal.') + '</div>';
    return '<div class="card card-tabla u-p0 u-ovx"><table class="ui-tbl"><thead><tr><th>Fecha</th><th>Nombre</th><th>Empresa</th><th>Mail</th><th>Teléfono</th><th>Demo</th></tr></thead><tbody>' +
      L.map(function (x) {
        return '<tr><td class="ui-num">' + esc(hora(x.fecha)) + '</td><td>' + esc(x.nombre) + '</td><td>' + esc(x.empresa || '—') + '</td>' +
          '<td><a class="ui-azul" href="mailto:' + esc(x.email) + '">' + esc(x.email) + '</a></td><td class="ui-num">' + esc(x.telefono || '—') + '</td>' +
          '<td>' + esc(S.demos[x.demo_id] || x.demo_id || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="u-s11-mt u-mt6">' + L.length + ' ingreso' + (L.length === 1 ? '' : 's') +
      (S.regs.length >= TOPE ? ' · se muestran los últimos ' + TOPE : '') + '.</div>';
  }
  function pintar(el) {
    if (_montado !== 'demos') return;
    var t = S.tot;
    el.innerHTML = uiHd('Demos', 'Registros del portal app.giwa-ia.com: quién entró, a qué demo y cuántas veces.') +
      '<div class="ui-kpis">' +
        uiKpi('Ingresos', String(t.ingresos || 0), 'principal', '', '', 'Cada vez que alguien entró a una demo con registro') +
        uiKpi('Personas', String(t.personas || 0), 'p-neutro', '', '', 'Mails distintos') +
        uiKpi('Ingresos 30 días', String(t.ingresos_30d || 0), 'p-neutro', '', '', 'Ingresos de los últimos 30 días') +
        uiKpi('Personas 30 días', String(t.personas_30d || 0), 'p-neutro', '', '', 'Mails distintos de los últimos 30 días') +
      '</div>' + htmlResumen() +
      '<div class="ui-filtros"><input class="ui-campo ui-f1" id="dem-q" placeholder="Buscar por nombre, empresa, mail o demo…" aria-label="Buscar registros" value="' + esc(S.q) + '"></div>' +
      '<div id="dem-regs">' + htmlRegistros() + '</div>';
  }

  VISTAS.demos = async function (el, op) {
    await abrirModulo(el, { id: 'demos', texto: 'Cargando los registros…', forzar: op && op.forzar, cargar: cargar,
      cargado: function () { return !!S.regs; }, firma: function () { return JSON.stringify([S.tot, S.regs && S.regs[0]]); }, pintar: function () { pintar(el); } });
    el.oninput = function (ev) {
      if (ev.target.id !== 'dem-q') return;
      S.q = ev.target.value.trim(); set('dem-regs', htmlRegistros());
    };
  };
  VISTAS.demos.precargar = cargar;
})();
