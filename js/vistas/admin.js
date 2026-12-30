/* ══════════════════════════════════════════════════════════════════════
   vistas/admin.js · Administración
   ──────────────────────────────────────────────────────────────────────
   Reemplaza Admin_Index.html + _ResumenAdm.html. Dashboard, Facturación y
   Gastos (27/10: guardar_gasto · borrar_gasto), Proveedores
   e Impuestos. IPC y TC está en Herramientas (her.js).
   Dashboard: cada número sale de una vista de la base, validada contra
   getResumenAdmin. Acá no se suma plata: sólo se agrupa y se muestra (los
   totales de una lista son la suma de lo que la vista ya calculó).

   Orden de la plata: tablero → qué falta cobrar → qué ajustar → qué
   facturar → qué transferirle al socio → otros recordatorios → gastos.

   «Faltan recordatorios» = crearRecordatorios (crm_giwa.v_recordatorios_faltan
   y crear_recordatorios).

   PENDIENTE: «Facturar» (Cargar factura y mail, al final de la etapa 4) y
   la ventana de ajuste IPC y Renovar.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var A = { d: null, sub: 'dash', gastosMes: null, abiertos: {}, f: null, ff: { q: '', emp: '', dep: '', own: '' }, recAbierto: false };
  var SUBS = [['dash', 'Dashboard'], ['fact', 'Facturación'], ['arca', 'Facturar desde ARCA'], ['gastos', 'Gastos'], ['prov', 'Proveedores'], ['imp', 'Impuestos']];
  var NOTAS = {   // C2: una nota propia por pantalla
    dash: 'Lo que toca facturar, cobrar y revisar.',
    fact: 'Facturas emitidas y cobros, por empresa.',
    gastos: 'Qué gastó GIWA en el mes, de quién es cada gasto y qué falta pagar.',
    prov: 'A quién le pagamos, cuánto y cuándo vence.',
    imp: 'Lo facturado contra los topes del monotributo.'
  };

  async function cargar() {
    var q = [
      db().from('v_cobros_pendientes').select('*').order('dias', { ascending: false, nullsFirst: false }),
      db().from('v_facturar_mensuales').select('*').order('empresa'),
      db().from('v_facturar_saldos').select('*').order('saldo', { ascending: false }),
      db().from('v_cobros_sin_desarrollo').select('*'),
      db().from('v_ajustes_ipc').select('*').order('meses', { ascending: false }),
      db().from('v_reparto_socio').select('*').order('deposito'),
      db().from('v_alertas_admin').select('*').order('fecha'),
      db().from('v_gastos_plata').select('*'),
      db().from('indices_ipc').select('mes').not('ipc', 'is', null).order('mes', { ascending: false }).limit(1),
      db().rpc('umbral', { clave: 'alerta_cobro_vencido_dias', por_defecto: 30 }),
      db().from('v_recordatorios_faltan').select('*').order('o').order('ord'),
      db().from('v_proy_mapa').select('id,nombre,empresa'),
      db().from('usuarios').select('id,mail,nombre').eq('es_giwa', true).eq('activo', true).order('orden'),
      db().from('v_soporte_por_autorizar').select('*').order('orden'),
      db().from('proveedores').select('id,razon_social'),
      db().from('v_socio_saldos').select('*').order('fecha').order('id')
    ];
    var r = await Promise.all(q);
    var err = r.find(function (x) { return x.error; }); if (err) throw new Error(err.error.message);
    A.d = { cobros: r[0].data, mens: r[1].data, saldos: r[2].data, sinDes: r[3].data, aj: r[4].data,
            rep: r[5].data, alertas: r[6].data, gastos: r[7].data,
            ultimoIpc: (r[8].data[0] || {}).mes || '', diasVenc: Number(r[9].data) || 30, faltan: r[10].data,
            proys: r[11].data || [], users: r[12].data, sop: r[13].data, provs: r[14].data || [], saldoSoc: r[15].data || [] };
  }

  // ── ayudas ───────────────────────────────────────────────────
  function suma(arr, k) { return arr.reduce(function (a, x) { return a + (Number(x[k]) || 0); }, 0); }
  function n(x, s, p) { return x + ' ' + (x === 1 ? s : (p || s + 's')); }
  // Sección plegable con el conteo y el total en el título; recuerda si estaba abierta
  function sec(k, tit, cnt, extra, cuerpo) {
    return '<details class="desp adm-desp" data-sec="' + esc(k) + '"' + (A.abiertos[k] ? ' open' : '') + '><summary>' +
      '<span class="chev">' + ico('derecha') + '</span><span class="adm-tit">' + tit + '</span><span class="cnt">' + cnt + '</span>' +
      (extra ? '<span class="adm-total">' + extra + '</span>' : '') + '</summary><div class="adm-cuerpo">' + cuerpo + '</div></details>';
  }
  function diasHasta(iso) { var d = _pd(iso), h = _pd(isoMas(0)); return d ? Math.round((d - h) / 864e5) : null; }

  // ── 1 · tablero ──────────────────────────────────────────────
  function tablero(D) {
    var venc = D.cobros.filter(function (c) { return c.dias !== null && c.dias >= D.diasVenc; });
    var k = function (lbl, val, sub, cls) {
      return '<div class="kpi ' + cls + '"><div class="kpi-lbl">' + lbl + '</div><div class="kpi-val">' + val + '</div><div class="kpi-sub">' + sub + '</div></div>';
    };
    return '<div class="pulso u-mb6">' +
      k('Pendiente de cobrar', fmt(suma(D.cobros, 'monto')), n(D.cobros.length, 'factura'), 'k-pendiente') +
      k('Vencido +' + D.diasVenc + 'd', fmt(suma(venc, 'monto')), n(venc.length, 'factura'), venc.length ? 'k-alerta' : 'k-neutro') +
      k('Abonos del mes', fmt(suma(D.mens, 'monto')), n(D.mens.length, 'mantenimiento'), 'k-abono') +
      k('Vendido a facturar', fmt(suma(D.saldos, 'saldo')), n(D.saldos.length, 'desarrollo'), 'k-contratado') +
      k('Ajustes pendientes', D.aj.length, 'por IPC', D.aj.length ? 'k-pendiente' : 'k-neutro') +
    '</div>';
  }

  // ── recordatorios que faltan (crearRecordatorios): una línea sólo si hay ──
  // «Ver y crear» despliega la lista acá; la ventana de facturación de un abono
  // y la fecha de la reunión mensual se pueden cambiar antes de crear.
  function faltan(D) {
    var rows = D.faltan || []; if (!rows.length) return '';
    var n = {}; rows.forEach(function (x) { var k = x.kind + (x.aprobado ? ' (aprobado sin facturar)' : ''); n[k] = (n[k] || 0) + 1; });
    var h = '<div class="u-row8 u-mb6"><span class="m m-pendiente u-s11">' + ico('campana') + ' Faltan recordatorios: ' +
      Object.keys(n).map(function (k) { return n[k] + ' ' + esc(k); }).join(' · ') + '</span>' +
      '<button class="btn bg sm" data-adm="rec-ver">' + (A.recAbierto ? 'Ocultar' : 'Ver y crear') + '</button></div>';
    if (A.recAbierto) {
      h += '<table class="tbl u-mb6"><thead><tr><th>Tipo</th><th>Cliente</th><th>Desarrollo</th><th>Cada cuánto</th><th>Cuándo</th></tr></thead><tbody>' +
        rows.map(function (x, i) {
          var cuando = (x.kind === 'Facturación' && x.freq === 'Mensual')
            ? '<span class="ft-days">del <input class="fc" type="number" min="1" max="31" data-rec-f="' + esc(x.item) + '" value="' + x.from + '" aria-label="Desde el día"> al <input class="fc" type="number" min="1" max="31" data-rec-t="' + esc(x.item) + '" value="' + x.to + '" aria-label="Hasta el día"> de cada mes</span>'
            : (x.kind === 'Reunión mensual' ? '<input class="fc u-wauto" type="date" data-rec-d="' + esc(x.cid) + '" value="' + esc(x.due || '') + '" aria-label="Fecha de la reunión">' : esc(ff(x.due)));
          return '<tr><td>' + esc(x.kind) + (x.aprobado ? ' · aprobado' : '') + '</td><td>' + esc(x.cliente) + '</td><td>' + esc(x.titulo) + '</td><td>' + esc(x.freq) + '</td><td>' + cuando + '</td></tr>';
        }).join('') + '</tbody></table><div class="u-mb6"><button class="btn bp sm" data-adm="rec-crear">' + ico('check') + ' Crear ' + rows.length + '</button></div>';
    }
    return h;
  }

  // ── 2 · pendiente de cobrar, por empresa, con selección ──────
  function pendiente(D) {
    var tot = suma(D.cobros, 'monto');
    if (!D.cobros.length) return sec('cob', 'Pendiente de cobrar', 0, '', '<div class="empty u-p10">Todo cobrado.</div>');
    var por = {}, orden = [];
    D.cobros.forEach(function (c) { var k = c.empresa || '— sin empresa —'; if (!por[k]) { por[k] = []; orden.push(k); } por[k].push(c); });
    orden.sort();
    // Un cliente por depósito: se eligen varias facturas de la misma empresa (27/10/2026)
    // Cada cliente es un desplegable (sin tilde de empresa); las FC se tildan de a una (14/11/2026)
    document.querySelectorAll('.ui-d[data-pce]').forEach(function (d, i) { if (!i) A.pcOpen = {}; if (d.classList.contains('open')) A.pcOpen[d.getAttribute('data-pce')] = 1; });
    var ab = A.pcOpen || {};
    var h = '<div id="pc-wrap">';
    orden.forEach(function (emp, ei) {
      var arr = por[emp], filas = '';
      arr.forEach(function (c) {
        var v = c.dias !== null && c.dias >= D.diasVenc;
        filas += '<tr><td><input type="checkbox" data-pc="fc" data-e="' + ei + '" data-id="' + esc(c.id) + '" data-m="' + (Number(c.monto) || 0) + '" aria-label="Elegir"></td>' +
             '<td class="u-nw">' + (c.nro ? 'FC ' + esc(c.nro) : '<span class="u-c-wa">Sin comprobante</span>') + '</td>' +
             '<td class="u-c-mt pc-concepto">' + esc(c.concepto) + '</td>' +
             // primero el tiempo y después el monto (14/11/2026)
             '<td class="u-tr u-nw ' + (v ? 'u-c-rd' : 'u-c-mt') + '">' + (c.dias !== null ? 'hace ' + c.dias + ' d' : esc(ff(c.fecha))) + '</td>' +
             '<td class="m u-tr u-nw">' + fmt(c.monto) + '</td>' +
             // Registrar pago al lado de cada FC emitida: el mismo depósito, de esa sola factura (14/11/2026)
             '<td class="u-tr u-nw"><button class="btn bg xs" data-adm="pc-uno" data-id="' + esc(c.id) + '">' + ico('cobro') + ' Registrar pago</button></td></tr>';
      });
      h += uiDesp({ t: emp, n2: true, n: arr.length, open: ab[emp], v: '<span class="m-pendiente">' + fmt(suma(arr, 'monto')) + '</span>', attrs: 'data-pce="' + esc(emp) + '"' },
        '<table class="tbl pc-tb"><tbody>' + filas + '</tbody></table>');
    });
    var pct = D.rep.length ? Number(D.rep[0].pct) || 50 : 50;
    h += '<div class="pc-barra u-row8">' +
      '<span class="u-s11" id="pc-n">Ninguna seleccionada</span>' +
      '<span class="u-s11">Total <b class="m m-pendiente" id="pc-tot">' + fmt(0) + '</b></span>' +
      '<span class="u-s11">' + pct + '% <b class="m m-neutro" id="pc-mitad" data-pct="' + pct + '">' + fmt(0) + '</b></span>' +
      '<button class="btn bp u-mla" data-adm="pc-reg" disabled>' + ico('check') + ' Registrar pago</button></div></div>';
    return sec('cob', 'Pendiente de cobrar', D.cobros.length, '<span class="m m-pendiente u-s11 u-mla">' + fmt(tot) + '</span>', h);
  }
  function fgElegidas() { return Array.prototype.slice.call(document.querySelectorAll('[data-fg]:checked')); }
  function fgBarra() {
    var sel = fgElegidas(); document.getElementById('fg-barra').hidden = !sel.length;
    set('fg-n', sel.length ? n(sel.length, 'seleccionada') + ' de ' + sel[0].getAttribute('data-fg') : '');
  }
  function pcBarra() {
    var sel = Array.prototype.slice.call(document.querySelectorAll('#pc-wrap [data-pc=fc]:checked'));
    var tot = sel.reduce(function (a, x) { return a + (Number(x.getAttribute('data-m')) || 0); }, 0);
    var mitad = document.getElementById('pc-mitad');
    set('pc-n', sel.length ? n(sel.length, 'seleccionada') : 'Ninguna seleccionada');
    set('pc-tot', fmt(tot)); set('pc-mitad', fmt(Math.round(tot * (Number(mitad.getAttribute('data-pct')) || 50) / 100)));
    // 04/12/2026: lo del socio, neto de lo pagado a proveedores del proyecto (socio_estimado); el cálculo de arriba queda mientras responde
    var ids = sel.map(function (x) { return x.getAttribute('data-id'); }), pedido = A.pcPedido = (A.pcPedido || 0) + 1;
    if (ids.length) db().rpc('socio_estimado', { ids: ids }).then(function (r) { if (!r.error && r.data && pedido === A.pcPedido) set('pc-mitad', fmt(r.data.socio)); });
    document.querySelectorAll('#pc-wrap [data-adm=pc-reg]').forEach(function (b) { b.disabled = !sel.length; });
    document.querySelectorAll('#pc-wrap [data-pc=emp]').forEach(function (e) {
      var fs = document.querySelectorAll('#pc-wrap [data-pc=fc][data-e="' + e.getAttribute('data-e') + '"]');
      e.checked = fs.length > 0 && Array.prototype.every.call(fs, function (x) { return x.checked; });
    });
  }
  // ── Depósito: un popup sólo para el depósito del cliente; la transferencia al socio va aparte ──
  // registrar_deposito: deposito_fecha y cobrado una sola vez; transf_fecha queda vacía (queda «Para transferirle a tu socio»).
  function abrirDeposito(alGuardar, lista) {   // lista: el cobro de la línea (Facturación); sin ella, los tildados de la tabla
    var ids = lista ? lista.map(function (c) { return c.id; }) : Array.prototype.map.call(document.querySelectorAll('#pc-wrap [data-pc=fc]:checked'), function (x) { return x.getAttribute('data-id'); });
    var fcs = lista || A.d.cobros.filter(function (c) { return ids.indexOf(c.id) >= 0; }); if (!fcs.length) return;
    var pct = A.d.rep.length ? Number(A.d.rep[0].pct) || 50 : 50;
    var tot = suma(fcs, 'monto'), soc = fcs.reduce(function (a, c) { return a + Math.round((Number(c.monto) || 0) * pct / 100); }, 0);
    var m = document.getElementById('m-dep');
    if (!m) {
      m = document.createElement('div'); m.className = 'mo'; m.id = 'm-dep';
      m.innerHTML = '<div class="md md-sm"><div class="mh"><span class="mt2">Registrar pago</span>' +
        '<button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-dep">' + ico('cerrar') + '</button></div><div class="mb2" id="dep-cuerpo"></div>' +
        '<div class="mf"><button class="btn bg" data-cerrar="m-dep">Cancelar</button><button class="btn bp" id="dep-ok">' + ico('check') + ' Registrar pago</button></div></div>';
      document.body.appendChild(m);
    }
    document.getElementById('dep-cuerpo').innerHTML =
      '<div class="fg"><span class="fl">Cliente</span><div class="dep-cli">' + esc(fcs[0].empresa || '—') + '</div></div>' +
      '<div class="fg"><span class="fl">Facturas</span>' + fcs.map(function (c) {
        return '<div class="dep-fila"><span class="u-f1m">' + ((c.nro || c.nro_factura) ? 'FC <span class="m">' + esc(c.nro || c.nro_factura) + '</span>' : 'Sin comprobante') +
          (c.concepto ? ' · <span class="u-c-mt">' + esc(c.concepto) + '</span>' : '') + '</span><span class="m">' + fmt(c.monto) + '</span></div>'; }).join('') + '</div>' +
      '<div class="dep-imp"><div><span class="fl">Recibo del cliente</span><b class="m m-cobrado">' + fmt(tot) + '</b></div>' +
        '<div><span class="fl">Le toca al socio (' + pct + '%)</span><b class="m m-pendiente" id="dep-soc">' + fmt(soc) + '</b><div class="u-s10-mt" id="dep-des"></div></div></div>' +
      // 11/12/2026: sin fecha de transferencia al socio (confundía); se marca desde «Para transferirle a tu socio»
      '<div class="fg"><label class="fl" for="dep-f">Fecha del depósito del cliente <span class="req">*</span></label><input class="fc" type="date" id="dep-f" value="' + isoMas(0) + '"></div>';
    // 04/12/2026: neto de lo pagado a proveedores del proyecto
    db().rpc('socio_estimado', { ids: ids }).then(function (r) {
      if (r.error || !r.data) return;
      set('dep-soc', fmt(r.data.socio));
      if (Number(r.data.descuento) > 0) document.getElementById('dep-des').innerHTML = 'después de descontar <span class="m">' + fmt(r.data.descuento) + '</span> pagados a proveedores';
    });
    var ok = document.getElementById('dep-ok'); ok.disabled = false;
    ok.onclick = async function () {
      var f = document.getElementById('dep-f').value;
      if (!f) return toast('Falta la fecha del depósito', 'err');
      ok.disabled = true;                          // un clic = un registro
      var r; await conDeshacer('Registrar pago', 'cobros', ids, async function () { r = await db().rpc('registrar_deposito', { ids: ids, fecha_deposito: f, fecha_socio: null }); return !r.error; });
      if (r.error) { ok.disabled = false; return toast(r.error.message, 'err'); }
      closeM('m-dep'); toast(r.data.msg, 'ok'); alGuardar();
    };
    openM('m-dep');
  }

  // ── 3 · qué ajustar este mes ─────────────────────────────────
  function ajustes(D) {
    var h;
    if (!D.aj.length) h = '<div class="empty u-p10">Nada para ajustar.</div>';
    else {
      h = '<div class="u-ovx"><table class="tbl"><thead><tr><th>Cliente</th><th>Desarrollo</th><th class="u-tr">Sin ajustar</th><th class="u-tr">IPC</th>' +
          '<th class="u-tr">Cuota hoy</th><th class="u-tr">Queda en</th><th></th></tr></thead><tbody>' +
        D.aj.map(function (a) {
          var falta = a.pct != null && a.meses_ipc < a.meses;   // faltan meses de IPC cargados: el % queda corto
          return '<tr><td class="u-fw6">' + esc(a.empresa || '—') + '</td><td class="u-c-mt">' + esc(a.titulo) + '</td>' +
            '<td class="u-tr ' + (a.meses >= 6 ? 't-xr' : 't-xw') + '">' + a.meses + ' m</td>' +
            '<td class="u-tr ' + (falta ? 't-xw' : 't-xv') + '"' + (falta ? ' title="El IPC cargado cubre ' + a.meses_ipc + ' de los ' + a.meses + ' meses"' : '') + '>' +
              (a.pct != null ? '+' + String(a.pct).replace('.', ',') + ' %' : '—') + '</td>' +
            '<td class="m m-neutro u-tr">' + fmt(a.cuota_actual) + '</td>' +
            '<td class="m m-abono u-tr">' + (a.cuota_sugerida ? fmt(a.cuota_sugerida) : '—') + '</td>' +
            '<td class="u-tr"><button class="btn bg xs" data-adm="aj-ipc" data-id="' + esc(a.item_id) + '">' + ico('editar') + ' Actualizar IPC</button></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    h += '<div class="ft-info u-mt8">' + (D.ultimoIpc ? 'IPC acumulado desde el último ajuste de cada desarrollo. Último mes cargado: ' + esc(String(D.ultimoIpc).slice(0, 7)) + '.'
                                                    : 'El IPC no está cargado: cargalo en IPC y Tipo de Cambio.') + '</div>';
    return sec('aj', 'Qué ajustar este mes', D.aj.length, '', h);
  }

  // ── 4 · facturación: abonos y saldos, según su alerta ────────
  function facturacion(D) {
    var altPorItem = {};
    D.alertas.filter(function (a) { return /factur/i.test(a.alerta_tipo + ' ' + a.titulo + ' ' + a.tipo); })
      .forEach(function (a) { if (a.item_id && (!altPorItem[a.item_id] || !a.enviada)) altPorItem[a.item_id] = a; });
    var fil = [];
    D.mens.forEach(function (m) { fil.push({ titulo: m.titulo, ctx: [m.empresa, m.proyecto], det: m.periodo, monto: m.monto, item: m.item_id, cls: 'm-abono', pk: m.periodo_key }); });
    D.saldos.forEach(function (s) { fil.push({ titulo: s.titulo, ctx: [s.empresa, s.proyecto], det: 'Saldo' + (s.facturado > 0 ? ' · ya facturado ' + fmt(s.facturado) : ''), monto: s.saldo, item: s.item_id, cls: 'm-contratado' }); });
    var g = { toca: [], prox: [], sin: [] };
    // Toca facturar si la fecha del aviso ya llegó o el abono es de este mes o anterior; si no, Próximas (17/11/2026).
    // Sin fecha va en Próximas: es la cuota que espera la entrega (30/12/2026).
    // Antes «Próximas» era «el aviso ya se mandó», y una factura vencida con aviso enviado quedaba fuera de Toca facturar.
    var hoyIso = isoMas(0);
    fil.forEach(function (f) { var a = altPorItem[f.item]; f.vence = a ? a.fecha : ''; f.alerta = a ? a.id : '';
      (a ? (((a.fecha && String(a.fecha).slice(0, 10) <= hoyIso) || (f.pk && periodoLlego(f.pk))) ? g.toca : g.prox) : g.sin).push(f); });
    var porVence = function (x, y) { return String(x.vence).localeCompare(String(y.vence)); };
    g.toca.sort(porVence); g.prox.sort(porVence);
    // Las líneas de una empresa van juntas, en el orden de la primera que vence (15/12/2026)
    ['toca', 'sin', 'prox'].forEach(function (k) {
      var orden = g[k].map(function (f) { return f.ctx[0]; });
      g[k] = g[k].map(function (f, i) { return [orden.indexOf(f.ctx[0]), i, f]; }).sort(function (x, y) { return x[0] - y[0] || x[1] - y[1]; }).map(function (x) { return x[2]; });
    });
    // Cada grupo (Toca facturar · Sin alerta · Próximas) es un desplegable con el mismo encabezado: flecha, título, cantidad y total
    var tabla = function (k, tit, arr, abierto) {
      if (!arr.length) return '';
      var ab = A.abiertos[k] !== undefined ? A.abiertos[k] : abierto;
      return '<details class="fact-g" data-sec="' + k + '"' + (ab ? ' open' : '') + '><summary><span class="chev">' + ico('derecha') + '</span>' +
        '<span>' + tit + '</span><span class="cnt">' + arr.length + '</span><span class="m u-mla">' + fmt(suma(arr, 'monto')) + '</span></summary><table class="tbl fg-tb"><tbody>' + arr.map(function (f) {
        var t = '<b>' + esc(f.titulo || '—') + '</b><div class="u-s10-mt">' + esc(f.ctx.filter(Boolean).join(' · ')) + '</div>';
        return '<tr><td>' + (k === 'fg-sop' ? t : '<label class="fg-t"><input type="checkbox" data-fg="' + esc(f.ctx[0] || '') + '" data-id="' + esc(f.item) + '" data-per="' + esc(f.pk ? f.det || '' : '') + '" aria-label="Elegir"><span>' + t + '</span></label>') + '</td>' +
          '<td class="u-td-mt-r">' + esc(f.det || '') + '</td>' +
          '<td class="u-td-mt-r">' + (f.vence ? ico('calendario') + ' ' + esc(ff(f.vence)) : '') + '</td>' +
          '<td class="m ' + f.cls + ' u-tr">' + fmt(f.monto) + '</td>' +
          '<td class="u-tr u-nw"><button class="btn bp xs" data-adm="' + (k === 'fg-sop' ? 'aut-sop' : 'cb-fact') + '" data-id="' + esc(f.item) + '">' + ico('documento') + ' Facturar' + '</button>' +
            '</td></tr>';   // sin Registrar pago ni Posponer: el pago va en cada FC de Pendiente de cobrar (14/11/2026)
      }).join('') + '</tbody></table></details>';
    };
    // Horas de soporte de tickets cerrados, sin MMR que las cubra: se autorizan acá o en el proyecto (10/12/2026)
    var sop = D.sop.map(function (s) { return { titulo: s.titulo, ctx: [s.empresa, s.proyecto], det: s.horas ? Number(s.horas).toLocaleString('es-AR') + ' h' : '', monto: s.monto, item: s.item_id, cls: 'm-pendiente' }; });
    var h = fil.length || sop.length ? '' : '<div class="empty u-p10">Nada pendiente de facturar.</div>';
    h += tabla('fg-sop', 'Soporte por autorizar', sop, true) + tabla('fg-toca', 'Toca facturar', g.toca, true) + tabla('fg-sin', 'Sin alerta (se crea en la próxima sincronización)', g.sin, true) +
      tabla('fg-prox', 'Próximas', g.prox, false) +
      // Varias líneas de una empresa en una sola factura (15/12/2026)
      '<div class="pc-barra u-row8" id="fg-barra" hidden><span class="u-s11" id="fg-n"></span><button class="btn bp u-mla" data-adm="fg-fact">' + ico('documento') + ' Facturar juntas</button></div>';
    // Una factura cargada sin desarrollo no tiene de dónde descontarse: por eso
    // algo ya facturado puede seguir apareciendo arriba.
    if (D.sinDes.length) {
      h += '<div class="aviso aviso-wa u-mt8">' + ico('alerta') + ' ' + n(D.sinDes.length, 'factura') + ' sin desarrollo asignado · por esto algo ya facturado puede seguir apareciendo arriba' +
        '<table class="tbl u-mt6"><tbody>' + D.sinDes.map(function (x) {
          return '<tr><td class="u-fw6">' + esc(x.empresa || '—') + '</td><td class="u-c-mt">' + esc(x.proyecto || '—') + '</td>' +
            '<td class="u-c-mt">' + (x.nro ? 'FC ' + esc(x.nro) : esc(x.concepto || '—')) + '</td><td class="m m-pendiente u-tr">' + fmt(x.monto) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return sec('fact', 'Facturación', g.toca.length + g.sin.length + sop.length, '<span class="m m-abono u-s11 u-mla">' + fmt(suma(g.toca.concat(g.sin, sop), 'monto')) + '</span>', h);
  }

  // Transferí otro monto (30/12/2026): cuánto, a qué cobros se imputa y cuánto queda a favor, en un solo paso (transferir_a_socio)
  function abrirOtroMonto(alGuardar) {
    var p = A.d.rep.filter(function (c) { return !c.hecho; }), previo = saldoSocio();
    var m = armarModal('m-saldo', 'Transferí otro monto',
      '<div class="g2"><div class="fg"><label class="fl" for="sa-monto">Cuánto le transferiste</label><input class="fc u-tr" type="number" min="0" step="0.01" id="sa-monto"></div>' +
      '<div class="fg"><label class="fl" for="sa-fecha">Fecha <span class="req">*</span></label><input class="fc" type="date" id="sa-fecha" value="' + isoMas(0) + '"></div></div>' +
      (p.length ? '<div class="fg"><span class="fl">A qué cobros se imputa</span>' + p.map(function (c) {
        return '<label class="ui-li"><input type="checkbox" data-sa="' + esc(c.id) + '"><span class="ui-f1">' + esc(c.empresa || '—') +
          (c.concepto ? ' <span class="ui-li-sub">· ' + esc(c.concepto) + '</span>' : '') + '</span><span class="ui-num u-nw">' + fmt(c.socio) + '</span></label>'; }).join('') + '</div>' : '') +
      '<div class="fg"><label class="fl" for="sa-nota">Nota (opcional)</label><input class="fc" id="sa-nota" maxlength="200"></div><div id="sa-cuenta"></div>',
      '<button class="btn bg" data-cerrar="m-saldo">Cancelar</button><button class="btn bp" id="sa-ok">' + ico('check') + ' Guardar</button>');
    var ok = document.getElementById('sa-ok');
    var leer = function () {
      var ids = Array.prototype.map.call(m.querySelectorAll('[data-sa]:checked'), function (x) { return x.getAttribute('data-sa'); });
      var monto = Number(document.getElementById('sa-monto').value) || 0, imp = suma(p.filter(function (c) { return ids.indexOf(c.id) >= 0; }), 'socio');
      return { ids: ids, monto: monto, imp: imp, queda: Math.round((previo + monto - imp) * 100) / 100 };
    };
    var cuenta = function () {
      var x = leer(), fila = function (t, v, cls) { return '<div class="dep-fila"><span class="u-f1m">' + t + '</span><span class="m ' + (cls || '') + '">' + v + '</span></div>'; };
      document.getElementById('sa-cuenta').innerHTML = fila('Le transferiste', fmt(x.monto)) + (previo ? fila('Saldo a favor que había', fmt(previo)) : '') +
        fila('Imputado a cobros', '− ' + fmt(x.imp)) + (x.queda < 0 ? fila('Falta', fmt(-x.queda), 'u-c-rd') : fila('Queda a favor', fmt(x.queda), 'm-cobrado'));
      ok.disabled = x.queda < 0 || x.monto < 0 || (!x.monto && !x.ids.length);
    };
    m.oninput = m.onchange = cuenta; cuenta();
    ok.onclick = async function () {
      var x = leer(), f = document.getElementById('sa-fecha').value;
      if (!f) return toast('Falta la fecha', 'err');
      ok.disabled = true;                          // un clic = un registro
      var r = await db().rpc('transferir_a_socio', { p_ids: x.ids, p_monto: x.monto, p_fecha: f, p_nota: document.getElementById('sa-nota').value });
      if (r.error) { ok.disabled = false; return toast(r.error.message, 'err'); }
      closeM('m-saldo'); toast('Guardado · queda a favor ' + fmt(r.data.a_favor) + (r.data.aviso === false ? ' · no se pudo comentar el aviso' : ''), r.data.aviso === false ? 'inf' : 'ok'); alGuardar();
    };
    openM('m-saldo');
  }

  // ── 5 · para transferirle al socio ───────────────────────────
  // 30/12/2026: lo transferido sin imputar queda como saldo a favor (v_socio_saldos) y se descuenta solo al transferir
  function saldoSocio() { return suma(A.d.saldoSoc, 'resta'); }
  function socio(D) {
    var p = D.rep.filter(function (c) { return !c.hecho; }), sal = saldoSocio();
    // El saldo es de lo que se le transfiere a Diego (D1): a él no se le ofrece
    var soyDiego = D.users.some(function (u) { return u.id === 'D1' && u.mail === (CRM_USUARIO || {}).mail; });
    var deMas = soyDiego ? '' : '<button class="btn bg xs" data-adm="saldo-nuevo">' + ico('mas') + ' Transferí otro monto</button>';
    var movs = D.saldoSoc.map(function (x) {
      return '<tr><td colspan="4" class="u-c-mt">Ya transferido el <span class="m">' + esc(ff(x.fecha)) + '</span>' + (x.nota ? ' · ' + esc(x.nota) : '') +
        (Number(x.resta) < Number(x.monto) ? ' · queda una parte de <span class="m">' + fmt(x.monto) + '</span>' : '') + '</td>' +
        '<td class="m u-tr' + (p.length ? '">− ' : ' m-cobrado">') + fmt(x.resta) + '</td><td class="u-tr">' +
        (Number(x.resta) < Number(x.monto) ? '' : '<button class="btn bg xs" data-adm="saldo-anular" data-id="' + esc(x.id) + '">Anular</button>') + '</td></tr>';
    }).join('');
    if (!p.length) return sec('soc', 'Para transferirle a tu socio', 0, sal ? '<span class="u-s11 u-mla">A favor <span class="m">' + fmt(sal) + '</span></span>' : '',
      '<div class="card card-tabla u-p0 u-ovx"><div class="u-row8 u-p10 u-s11-mt">Nada para transferir.<span class="u-mla">' + deMas + '</span></div>' +
      (movs ? '<table class="tbl"><tbody>' + movs + '</tbody></table>' : '') + '</div>');
    var pct = Number(p[0].pct) || 50, tot = suma(p, 'monto'), soc = suma(p, 'socio'), des = suma(p, 'descuento');
    // 04/12/2026: el % es de lo cobrado menos lo pagado a proveedores del proyecto
    var h = '<div class="card card-tabla u-p0 u-ovx"><div class="u-row8 u-p10 u-s11-mt">Depositado sin repartir ' + fmt(tot) + ' · le corresponde el ' + pct + '%' +
      (des > 0 ? ' de lo que queda después de pagar a proveedores (' + fmt(des) + ')' : '') +
      '<span class="u-row8 u-mla">' + deMas + '<button class="btn bg xs" data-adm="socio-todo">' + ico('check') + ' Transferir todo a socio</button></span></div><table class="tbl"><tbody>' +
      p.map(function (c) {
        return '<tr><td class="u-nw u-fw6">' + (c.nro ? 'FC ' + esc(c.nro) : '—') + '</td>' +
          '<td class="u-c-mt pc-concepto">' + esc([c.empresa, c.concepto].filter(Boolean).join(' · ')) + '</td>' +
          '<td class="u-td-mt-r">depositó ' + esc(ff(c.deposito)) + '</td>' +
          '<td class="m u-tr u-nw">' + fmt(c.monto) + (Number(c.descuento) > 0 ? '<div class="u-s10-mt">− proveedores <span class="m">' + fmt(c.descuento) + '</span></div>' : '') + '</td>' +
          '<td class="m m-pendiente u-tr" title="Lo que le tenés que transferir">' + fmt(c.socio) + '</td>' +
          '<td class="u-tr"><button class="btn bg xs" data-adm="socio" data-id="' + esc(c.id) + '" data-tip="Registrar que ya se lo transferiste">' + ico('check') + ' Transferir a socio</button></td></tr>';
      }).join('') +
      '<tr><td colspan="3" class="u-fw6">Total a transferir</td><td class="m u-tr u-fw6">' + fmt(tot) + '</td><td class="m m-pendiente u-tr">' + fmt(soc) + '</td><td></td></tr>' +
      (sal ? movs + '<tr><td colspan="4" class="u-fw6">' + (sal > soc ? 'Saldo a favor' : 'Te queda por transferirle') + '</td><td class="m ' + (sal > soc ? 'm-cobrado' : 'm-pendiente') + ' u-tr u-fw6">' + fmt(Math.abs(soc - sal)) + '</td><td></td></tr>' : '') +
      '</tbody></table></div>';
    return sec('soc', 'Para transferirle a tu socio', p.length, sal > soc ? '<span class="u-s11 u-mla">A favor <span class="m m-cobrado">' + fmt(sal - soc) + '</span></span>' : '<span class="m m-pendiente u-s11 u-mla">' + fmt(soc - sal) + '</span>', h);
  }

  // ── 6 · otros recordatorios (menos facturación e IPC, que tienen sección) ──
  function otros(D) {
    var alts = D.alertas.filter(function (a) { return !a.enviada && a.tipo !== 'Facturación' && a.tipo !== 'IPC'; });
    var g = { vencidas: [], hoy: [], semana: [], futuras: [] };
    alts.forEach(function (a) {
      var d = diasHasta(a.fecha);
      (d === null ? g.futuras : d < 0 ? g.vencidas : d === 0 ? g.hoy : d <= 7 ? g.semana : g.futuras).push(a);
    });
    var accion = function (a) {
      return a.tipo === 'Renovación' ? 'Renovar el mantenimiento' : a.tipo === 'Cobro' ? 'Registrar pago' : (a.titulo || 'Recordatorio');
    };
    var grupo = function (tit, tono, arr) {
      if (!arr.length) return '';
      return '<div class="u-mb12"><div class="sec t-' + tono + '">' + tit + ' · ' + arr.length + '</div>' + arr.map(function (a) {
        var cuota = a.cuotas_total > 1 ? ' · cuota ' + Math.min(a.cuota_actual || 1, a.cuotas_total) + ' de ' + a.cuotas_total : '';
        return '<div class="card u-p10 u-mb6"><div class="u-row8">' +
          '<div class="u-f1m"><div class="u-fw6">' + esc(accion(a)) + '</div>' +
            '<div class="u-s11">' + esc(a.item_titulo || a.titulo || '') + '</div>' +
            '<div class="u-s11-mt">' + esc(a.empresa || '—') + (a.cuit ? ' · CUIT ' + esc(a.cuit) : '') + '</div>' +
            '<div class="u-s10-mt">' + esc((a.proy_nombre || '') + cuota) + '</div>' + (a.nota ? '<div class="u-s10-mt">' + esc(a.nota) + '</div>' : '') + '</div>' +
          '<div class="u-tr">' + (a.monto_fact > 0 ? '<div class="m m-abono">' + fmt(a.monto_fact) + '</div>' : '') +
            '<div class="u-s11 t-' + tono + '">' + esc(ff(a.fecha)) + '</div><div class="u-s10-mt">' + esc(a.tipo) + '</div></div>' +
          '<div class="u-row6">' +
            '<button class="btn bg xs btn-ico" data-adm="alt-hecha" data-id="' + esc(a.id) + '" data-tip="Marcar hecha" aria-label="Marcar hecha">' + ico('check') + '</button>' +
            '<button class="btn bg xs btn-ico" data-adm="alt-posp" data-id="' + esc(a.id) + '" data-tip="Postergar" aria-label="Postergar">' + ico('calendario') + '</button>' +
            '<button class="btn bg xs btn-ico" data-adm="alt-ver" data-id="' + esc(a.id) + '" data-tip="Ver, comentar" aria-label="Abrir">' + ico('abrir') + '</button>' +
          '</div></div></div>';
      }).join('') + '</div>';
    };
    var h = grupo('Vencidas', 'xr', g.vencidas) + grupo('Hoy', 'xw', g.hoy) + grupo('Esta semana', 'xb', g.semana) + grupo('Próximamente', 'xm', g.futuras);
    var nuevo = '<div class="u-row8 u-mb10"><span class="u-s11-mt u-f1">IPC, renovación de mantenimientos y carga de gastos.</span>' +
      '<button class="btn bp sm" data-adm="regla-nueva">' + ico('campana') + ' Nuevo recordatorio</button></div>';
    return sec('alt', 'Otros recordatorios', alts.length, '', nuevo + (h || '<div class="empty u-p10">Nada pendiente.</div>'));
  }

  // ── 7 · gastos del mes: los comunes de GIWA, el mismo total que la pestaña Gastos (30/12/2026) ──
  // Comunes = costo_giwa (sin impuestos) y sin proyecto.
  function esComun(g) { return g.costo_giwa && !g.proyecto_id; }
  // El monotributo no es gasto común: sigue cargado, pero no se muestra ni suma (30/12/2026).
  // Vuelve con «Su monotributo es costo de GIWA», en Configuración › Usuarios.
  function esMonoOculto(g) { return g.es_impuesto && !g.costo_giwa && !g.proyecto_id && /monotrib/i.test(g.descripcion || ''); }
  // Mes elegido (uno solo para el Dashboard y la pestaña) y los meses con gastos, más el actual
  function mesGastos(D) {
    var hoyK = isoMas(0).slice(0, 7), ms = {}; ms[hoyK] = 1;
    D.gastos.forEach(function (g) { if (g.mes_key) ms[g.mes_key] = 1; });
    var L = Object.keys(ms).sort().reverse();
    if (A.gastosMes === null) A.gastosMes = L.find(function (m) { return m <= hoyK && D.gastos.some(function (g) { return g.mes_key === m; }); }) || hoyK;
    if (L.indexOf(A.gastosMes) < 0) L.unshift(A.gastosMes);
    var mn = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    return '<select class="fc u-wauto" id="adm-gmes" aria-label="Mes">' + L.map(function (m) {
      return '<option value="' + esc(m) + '"' + (m === A.gastosMes ? ' selected' : '') + '>' + mn[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4) + '</option>'; }).join('') + '</select>';
  }
  function gastos(D) {
    var selMes = mesGastos(D);
    var op = D.gastos.filter(function (g) { return esComun(g) && g.mes_key === A.gastosMes; })
      .sort(function (a, b) { return (Number(b.monto_ars) || 0) - (Number(a.monto_ars) || 0); });
    var imp = suma(D.gastos.filter(function (g) { return !g.costo_giwa && !g.proyecto_id && !esMonoOculto(g) && g.mes_key === A.gastosMes; }), 'monto_ars');
    var tot = suma(op, 'monto_ars'), totU = suma(op, 'monto_usd');
    var h = '<div class="u-row8 u-mb6"><span class="u-s11-mt">Mes</span>' + selMes + '</div>' +
      '<div class="kpi k-pendiente u-mb12"><div class="kpi-lbl">Gastos del mes</div><div class="kpi-val">' + fmt(tot) +
        (totU > 0 ? ' <span class="m m-usd u-s11">' + fmt(totU, 'USD') + '</span>' : '') + '</div>' +
      '<div class="kpi-sub">' + n(op.length, 'gasto común', 'gastos comunes') + ' de GIWA, sin los de proyectos' + (imp > 0 ? ' ni ' + fmt(imp) + ' de impuestos' : '') + '</div></div>';
    if (!op.length) return sec('gas', 'Gastos del mes', 0, '', h + '<div class="empty">Sin gastos cargados.</div>');
    var por = {}; op.forEach(function (g) { var c = g.categoria || 'Sin categoría'; por[c] = (por[c] || 0) + (Number(g.monto_ars) || 0); });
    h += '<div class="card card-tabla u-p0 u-ovx"><table class="tbl"><thead><tr><th>Concepto</th><th>Categoría</th><th>Frecuencia</th><th>Quién lo paga</th><th class="u-tr">Por mes</th></tr></thead><tbody>' +
      op.map(function (g) {
        return '<tr><td class="u-fw6">' + esc(g.descripcion || '—') + '</td><td class="u-c-mt">' + esc(g.categoria || '—') + '</td>' +
          '<td class="u-s10-mt">' + esc(g.recurrencia || '') + (g.moneda === 'USD' ? ' · ' + fmt(g.monto_usd || 0, 'USD') : '') + '</td>' +
          '<td class="u-c-mt">' + esc(nomPag(g)) + '</td>' +
          '<td class="m u-tr">' + fmt(g.monto_ars) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="u-s10-mt u-mt6">' + Object.keys(por).sort(function (a, b) { return por[b] - por[a]; })
        .map(function (c) { return esc(c) + ' <b class="m">' + fmt(por[c]) + '</b>'; }).join(' · ') + '</div>';
    return sec('gas', 'Gastos del mes', op.length, '<span class="m m-pendiente u-s11 u-mla">' + fmt(tot) + '</span>', h);
  }

  // ══ FACTURACIÓN · la lista de cobros (getAllCobros = v_cobros) ══
  // Los recuadros son de lo que se está viendo: cambian con cada filtro.
  async function cargarFact() {
    var r = await Promise.all([
      db().from('v_cobros').select('*'),
      db().from('empresas').select('id,logo,alias'),
      db().from('usuarios').select('mail,nombre'),
      db().from('desarrollos').select('id,q_cuotas,meses_contrato')
    ]);
    var err = r.find(function (x) { return x.error; }); if (err) throw new Error(err.error.message);
    var logos = {}, alias = {}; r[1].data.forEach(function (e) { logos[e.id] = e.logo; alias[e.id] = e.alias || ''; });
    var nombres = {}; r[2].data.forEach(function (u) { nombres[String(u.mail || '').trim().toLowerCase()] = u.nombre; });
    // Cuota (09/12/2026): el número cargado en cada cobro, «n de N» (N = sus cuotas o meses). No se cuenta por fecha:
    // una factura anulada corría a las demás. Las notas de crédito no son cuota.
    var cant = {}; r[3].data.forEach(function (d) { cant[d.id] = Number(d.q_cuotas) || Number(d.meses_contrato) || 0; });
    var porD = {}, cuota = {};
    r[0].data.filter(function (c) { return c.monto > 0 && c.item_id; }).forEach(function (c) { (porD[c.item_id] = porD[c.item_id] || []).push(c); });
    Object.keys(porD).forEach(function (k) {
      var L = porD[k], N = L.reduce(function (a, c) { return Math.max(a, Number(c.cuota_nro) || 0); }, cant[k] || 0);
      L.forEach(function (c) { if (c.cuota_nro) cuota[c.id] = Number(c.cuota_nro) + ' de ' + N; });
    });
    A.f = { cobros: r[0].data, logos: logos, nombres: nombres, alias: alias, cuota: cuota };
  }
  // Comprobante corto: «FC 47» (el último número, sin ceros); Fecha cobro = depósito o transferencia, con los días que tardó
  function compCorto(c) {
    var t = String(c.tipo_comp || ''), tc = /factura/i.test(t) ? 'FC' : /nota de cr/i.test(t) ? 'NC' : t;
    var nro = String(c.nro_factura || '').trim(), u = nro.split('-').pop().replace(/^0+(?=\d)/, '');
    return (tc || '—') + (nro ? ' <span class="m">' + esc(u) + '</span>' : '');
  }
  function fCobro(c) { return c.fecha_deposito || c.fecha_transf || ''; }
  function diasPago(c) { var a = _pd(c.fecha_comp), b = _pd(fCobro(c)); return a && b ? Math.round((b - a) / 864e5) : null; }
  function sinDep(c) { return c.monto > 0 && !c.fecha_deposito && !c.fecha_transf; }
  function filtrarFact() {
    var F = A.ff, hoy = isoMas(0);
    return A.f.cobros.filter(function (c) {
      if (F.emp && c.empresa !== F.emp) return false;
      if (F.own && c.factura_owner !== F.own) return false;
      if (F.dep === 'pendiente' && !sinDep(c)) return false;
      if (F.dep === 'vencida' && !(sinDep(c) && c.fecha_comp && c.fecha_comp < hoy)) return false;
      if (F.dep === 'sinfc' && String(c.nro_factura || '').trim()) return false;
      if (F.dep === 'depositado' && !(c.fecha_deposito || c.fecha_transf)) return false;
      if (F.q && (c.empresa + ' ' + (A.f.alias[c.empresa_id] || '') + ' ' + c.proy_nombre + c.concepto + c.nro_factura).toLowerCase().indexOf(F.q) < 0) return false;   // también por alias (17/11/2026)
      return true;
    }).sort(function (a, b) { return String(b.fecha_comp || '').localeCompare(String(a.fecha_comp || '')); });
  }
  function htmlFact() {
    var F = A.ff, C = A.f.cobros;
    var emps = {}, owns = {}; C.forEach(function (c) { if (c.empresa) emps[c.empresa] = 1; if (c.factura_owner) owns[c.factura_owner] = 1; });
    var opt = function (v, t, sel) { return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(t) + '</option>'; };
    var h = '<div class="filtros u-row8 u-mb12">' +
      '<input class="fc u-f1" id="fa-q" placeholder="Buscar empresa, proyecto, comprobante…" aria-label="Buscar" value="' + esc(F.q) + '">' +
      '<select class="fc u-wauto" id="fa-emp" aria-label="Empresa">' + opt('', 'Todas las empresas', F.emp) + Object.keys(emps).sort().map(function (e) { return opt(e, e, F.emp); }).join('') + '</select>' +
      '<select class="fc u-wauto" id="fa-dep" aria-label="Depósito">' + opt('', 'Todos', F.dep) + opt('pendiente', 'Sin depósito', F.dep) + opt('vencida', 'Vencidas sin depósito', F.dep) +
        opt('sinfc', 'Cobros sin factura', F.dep) + opt('depositado', 'Depositados', F.dep) + '</select>' +
      '<select class="fc u-wauto" id="fa-own" aria-label="Quién facturó">' + opt('', 'Todos', F.own) +
        Object.keys(owns).sort().map(function (o) { return opt(o, A.f.nombres[o] || o.split('@')[0], F.own); }).join('') + '</select></div>';
    var list = filtrarFact(), pend = list.filter(sinDep), cob = list.filter(fCobro);   // cobrado = con depósito o transferencia; las notas de crédito restan (15/12/2026)
    h += '<div class="g3 u-mb12">' +
      '<div class="kpi k-cobrado"><div class="kpi-lbl">Total cobrado ARS (neto)</div><div class="kpi-val">' + fmt(suma(cob, 'monto')) + '</div><div class="kpi-sub">' + n(cob.length, 'cobro') + '</div></div>' +
      '<div class="kpi k-usd"><div class="kpi-lbl">Total cobrado USD</div><div class="kpi-val">' + fmt(suma(cob, 'total_usd'), 'USD') + '</div><div class="kpi-sub">al TC de cada comprobante</div></div>' +
      '<div class="kpi ' + (pend.length ? 'k-alerta' : 'k-neutro') + '"><div class="kpi-lbl">Sin depósito</div><div class="kpi-val">' + pend.length + '</div><div class="kpi-sub">' + (pend.length ? fmt(suma(pend, 'monto')) : 'todo depositado') + '</div></div></div>';
    if (!list.length) return h + '<div class="empty">Sin cobros para este filtro.</div>';
    // Empresa › Proyecto, plegables; los títulos de columna van una sola vez, arriba de todo
    document.querySelectorAll('.ui-d[data-fa]').forEach(function (d, i) { if (!i) A.fOpen = {}; if (d.classList.contains('open')) A.fOpen[d.getAttribute('data-fa')] = 1; });
    var abiertos = A.fOpen || {}, porE = {};
    list.forEach(function (c) { var k = c.empresa || '—'; (porE[k] = porE[k] || []).push(c); });
    h += '<div class="fa-wrap"><div class="fa-lista"><table class="tbl fa-tb"><thead><tr><th>Concepto</th><th class="u-tr">Cuota</th><th>Comprobante</th><th class="u-tr">Fecha FC</th><th class="u-tr">Fecha cobro</th><th class="u-tr">Monto ARS</th><th class="u-tr">USD</th><th>Adjunto</th><th></th></tr></thead></table>';
    Object.keys(porE).sort().forEach(function (emp) {
      var cs = porE[emp], porP = {}, cuerpo = '';
      cs.forEach(function (c) { var k = c.proy_nombre || '— sin proyecto —'; (porP[k] = porP[k] || []).push(c); });
      // Cliente › Proyecto › Desarrollo (16/11/2026): tres niveles plegables, cada uno con su color (fa-n1/2/3)
      Object.keys(porP).sort().forEach(function (pn) {
        var k2 = emp + '|' + pn, porD = {}, cuerpoP = '';
        porP[pn].forEach(function (c) { var k = c.item_nombre || '— sin desarrollo —'; (porD[k] = porD[k] || []).push(c); });
        Object.keys(porD).sort().forEach(function (dn) {
          var k3 = k2 + '|' + dn;
          cuerpoP += uiDesp({ t: dn, n2: true, n: porD[dn].length, open: abiertos[k3], v: fmt(suma(porD[dn], 'monto')), attrs: 'data-fa="' + esc(k3) + '" data-niv="3"' },
            '<table class="tbl fa-tb"><tbody>' + porD[dn].map(filaFact).join('') + '</tbody></table>');
        });
        cuerpo += uiDesp({ t: pn, n2: true, n: porP[pn].length, open: abiertos[k2], v: fmt(suma(porP[pn], 'monto')), attrs: 'data-fa="' + esc(k2) + '" data-niv="2"' }, cuerpoP);
      });
      // Cada cuánto paga (01/12/2026): el promedio de días entre la factura y el cobro (sin fechas inconsistentes)
      var ds = cs.filter(function (c) { return c.monto > 0; }).map(diasPago).filter(function (x) { return x !== null && x >= 0; });
      var prom = ds.length ? Math.round(ds.reduce(function (a, x) { return a + x; }, 0) / ds.length) : null;
      h += uiDesp({ t: emp, logo: uiLogo(emp, cs[0].empresa_id && A.f.logos[cs[0].empresa_id]), n: cs.length, open: abiertos[emp] || !!F.emp,
        v: (prom !== null ? '<span class="u-s11-mt">paga en <span class="m">' + prom + '</span> días · </span>' : '') + fmt(suma(cs, 'monto')), attrs: 'data-fa="' + esc(emp) + '" data-niv="1"' }, cuerpo);
    });
    return h + '</div></div>';
  }
  function filaFact(c) {
    var nc = c.monto < 0, editable = sinDep(c) || nc;
    // el color del monto dice si la plata entró: cobrado · pendiente · nota de crédito (neutra)
    var mc = nc ? 'm-neutro' : sinDep(c) ? 'm-pendiente' : 'm-cobrado';
    var ib = function (acc, icono, tip) { return '<button class="btn bg xs btn-ico" data-adm="' + acc + '" data-id="' + esc(c.id) + '" data-tip="' + tip + '" aria-label="' + tip + '">' + ico(icono) + '</button>'; };
    var dp = diasPago(c);
    return '<tr><td>' + esc(c.concepto || '—') + '</td><td class="m u-tr u-nw">' + esc((A.f.cuota || {})[c.id] || '—') + '</td>' +
      '<td class="u-nw">' + compCorto(c) + '</td>' +
      '<td class="m u-c-mt u-nw u-tr">' + esc(ff(c.fecha_comp)) + '</td>' +
      '<td class="m u-nw u-tr">' + (fCobro(c) ? esc(ff(fCobro(c))) + (dp !== null ? ' <span class="' + (dp < 0 ? 'm-pendiente' : 'u-s10-mt') + '">· ' + dp + ' d</span>' : '') : '—') + '</td>' +
      '<td class="m ' + mc + ' u-tr u-nw">' + fmt(c.monto) + '</td>' +
      '<td class="m m-usd u-tr u-nw">' + (c.total_usd > 0 ? fmt(c.total_usd, 'USD') : '—') + '</td>' +
      '<td>' + (c.link_fc ? '<a class="btn bg xs" href="' + esc(c.link_fc) + '" target="_blank" rel="noopener">' + ico('documento') + ' Ver</a>' : ib('fa-link', 'clip', 'Adjuntar el PDF')) + '</td>' +
      '<td class="u-nw u-tr">' +
        (sinDep(c) && !nc ? ib('fa-pago', 'cobro', 'Registrar pago') : '') +
        (sinDep(c) && !nc && c.nro_factura ? ib('fa-mail', 'mail', 'Reclamar por mail') : '') +
        (editable
          ? ib('fa-editar', 'editar', 'Editar') + ib('fa-borrar', 'borrar', 'Eliminar este cobro')
          : (c.nro_factura && /admin/i.test((CRM_USUARIO && CRM_USUARIO.rol) || '') ? ib('fa-deshacer', 'recargar', 'Deshacer cobro') : '') +
            ib('fa-com', 'chat', 'Ya cobrado: sólo se le puede comentar')) +
      '</td></tr>';
  }
  // Reclamo de una factura sin pagar (16/11/2026): con la plantilla de GIWA, queda en Mails por enviar (11/12/2026);
  // ahí se revisa y sale desde administracion@ con «Enviar».
  async function reclamarFact(c) {
    var rz = await db().from('razones_sociales').select('nombre,mail_facturacion').eq('empresa_id', c.empresa_id).order('por_defecto', { ascending: false });
    if (rz.error) return toast(rz.error.message, 'err');
    var u = rz.data.find(function (x) { return x.nombre === c.razon; }) || rz.data[0], para = u && String(u.mail_facturacion || '').trim();
    if (!para) return toast('Falta el Mail de facturación en la razón social de ' + c.empresa, 'err');
    var dias = Math.floor((Date.now() - new Date(c.fecha_comp).getTime()) / 864e5), n = function (x) { return '<span style="font-family:Courier New,monospace">' + esc(x) + '</span>'; };
    var html = '<div style="font-family:Montserrat,Arial,sans-serif;font-size:14px;color:#1a1a2e;max-width:640px;margin:0 auto">' +
      '<div style="background:#060716;padding:16px 22px;border-radius:10px 10px 0 0;color:#fff;font-size:20px;font-weight:600;letter-spacing:.02em">GIWA <span style="color:#A855F7;font-family:Courier New,monospace">{IA}</span></div>' +
      '<div style="border:1px solid #e5e7eb;border-top:0;border-radius:0 0 10px 10px;padding:20px 22px">' +
      '<h2 style="margin:0 0 14px;font-size:19px;color:#060716">Factura pendiente de pago</h2>' +
      '<p>Hola, equipo de ' + esc(c.empresa) + '. Les escribimos por la factura ' + n(c.nro_factura) + ', emitida el ' + n(ff(c.fecha_comp)) + '.</p>' +
      '<p>Concepto: ' + esc(c.concepto || '—') + '<br>Importe: ' + n('$ ' + Number(c.monto || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + '</p>' +   // en los mails, con dos decimales (16/11/2026)
      '<p>Fue emitida hace ' + n(dias) + ' días y todavía no figura acreditada. Si ya la abonaron, por favor desestimen este aviso.</p>' +
      (c.link_fc ? '<p style="margin-top:18px"><a href="' + esc(c.link_fc) + '" style="display:inline-block;background:#0090FF;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Ver la factura</a></p>' : '') +
      '<p>Muchas gracias.</p>' +
      '<p style="font-size:11.5px;color:#888;margin:22px 0 0;border-top:1px solid #eee;padding-top:10px">GIWA {IA}</p></div></div>';
    try { await window.mailPorEnviar({ tipo: 'reclamo', para: para, asunto: 'Factura ' + c.nro_factura + ' pendiente de pago · GIWA', html: html,
      empresa_id: c.empresa_id || '', desarrollo_id: c.item_id || '' }, 'El reclamo quedó en Mails por enviar'); }
    catch (e) { toast(e.message, 'err'); }
  }
  // Adjuntar: el PDF va a la carpeta de Drive de quien facturó y el link queda en el cobro
  function adjuntarFact(el, c) {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.pdf,application/pdf';
    inp.onchange = async function () {
      if (!inp.files[0]) return;
      toast('Subiendo el PDF…', 'inf');
      try {
        var up = await puente('subirFactura', { archivo: inp.files[0], owner: c.factura_owner || (CRM_USUARIO && CRM_USUARIO.mail) || '' });
        var l = await db().rpc('cobro_link', { cid: c.id, link: up.url }); if (l.error) throw new Error(l.error.message);
        toast('Factura adjuntada', 'ok'); await cargarFact(); pintar(el);
      } catch (e) { toast(e.message, 'err'); }
    };
    inp.click();
  }
  async function accionFact(el, a, id) {
    var c = A.f.cobros.find(function (x) { return x.id === id; }); if (!c) return;
    var que = [c.empresa, c.concepto, c.nro_factura ? '#' + c.nro_factura : ''].filter(Boolean).join(' · ');
    var r;
    if (a === 'fa-borrar') {
      if (!(await ask('¿Eliminar este cobro?\n\n' + (que || id) + '\n' + fmt(c.monto) + '\n\nNo se puede deshacer.', 'Eliminar cobro', { peligro: true }))) return;
      r = await db().rpc('borrar_cobro', { cid: id });
      if (r.error) return toast(r.error.message, 'err');
      toast('Cobro eliminado', 'ok');
    }
    if (a === 'fa-deshacer') {   // quita depósito y transferencia; la factura queda emitida (24/11/2026)
      if (!(await ask('¿Deshacer el cobro?\n\n' + que + '\n' + fmt(c.monto) + '\n\nSe quitan el depósito' + (c.fecha_transf ? ' y la transferencia al socio' : '') + '. La factura queda emitida y vuelve a Pendiente de cobrar.', 'Deshacer cobro', { ok: 'Deshacer' }))) return;
      r = await db().rpc('deshacer_cobro', { cid: id });
      if (r.error) return toast(r.error.message, 'err');
      toast('Cobro deshecho', 'ok'); await cargar();   // el Dashboard también cambia
    }
    if (a === 'fa-com') {
      var t = await pedir('Cobrado el ' + ff(c.fecha_deposito || c.fecha_transf) + '.\nUn cobro con la plata adentro no se edita.\n\n' + que, '', 'Comentario sobre este cobro');
      if (!t || !String(t).trim()) return;
      r = await db().rpc('comentar_cobro', { cid: id, texto: String(t).trim() });
      if (r.error) return toast(r.error.message, 'err');
      return toast('Comentario guardado', 'ok');
    }
    if (a === 'fa-link') return adjuntarFact(el, c);
    if (a === 'fa-editar') return abrirEditarCobro(id, { onSave: async function () { await cargarFact(); pintar(el); } });   // 03/12/2026: sin el CRM viejo
    if (a === 'fa-mail') return reclamarFact(c);
    if (a === 'fa-pago') return abrirDeposito(async function () { await cargarFact(); pintar(el); }, [c]);
    await cargarFact(); pintar(el);
  }

  // ── Gastos (getGastos · getProrrateo · saveGasto · deleteGasto) ──
  // Un renglón por mes pagado: «por mes» = los renglones del último mes cargado, sin impuestos.
  function nomUsr(mail) { var u = (A.d.users || []).find(function (x) { return x.mail === mail; }); return u ? u.nombre : (mail || '—').split('@')[0]; }
  function nomPag(g) { return g.pagador ? nomUsr(g.pagador) : 'Cuenta GIWA'; }   // pagador vacío = Cuenta GIWA (30/12/2026)
  // ── Proveedores (16/11/2026, antes en Configuración › Tipos de gastos): v_proveedores ──
  async function provPintar() {
    var c = document.getElementById('prov-c'); if (!c) return;
    var r = await db().from('v_proveedores').select('*').order('razon_social');
    if (r.error) { c.innerHTML = '<div class="empty u-c-rd">' + esc(r.error.message) + '</div>'; return; }
    // Contactos del proveedor (04/12/2026): a quién se le avisa el pago
    var rc = await db().from('contactos').select('id,nombre,apellido,email,telefono,proveedor_id').not('proveedor_id', 'is', null).order('nombre');
    A.provCons = rc.data || [];
    // Días para pagar, por proveedor (14/12/2026): vencen la factura que no trae fecha; vacío = 30
    var rd = await db().from('proveedores').select('id,dias_pago');
    A.provDias = {}; (rd.data || []).forEach(function (x) { A.provDias[x.id] = x.dias_pago; });
    var consDe = function (pid) {
      return A.provCons.filter(function (x) { return x.proveedor_id === pid; }).map(function (x) {
        return '<div><button type="button" class="ui-lnk ui-azul" data-adm="prov-con" data-id="' + esc(pid) + '" data-c="' + esc(x.id) + '">' +
          esc(((x.nombre || '') + ' ' + (x.apellido || '')).trim()) + '</button>' + (x.email ? '<div class="u-s10-mt">' + esc(x.email) + '</div>' : '') + '</div>'; }).join('') +
        '<button type="button" class="ui-lnk ui-azul u-s11" data-adm="prov-con" data-id="' + esc(pid) + '">+ Contacto</button>';
    };
    var nota = '<div class="ui-nota-t u-mb10">Se dan de alta solos al cargar un gasto con su factura. Para corregirlos: Configuración › Datos.</div>';
    if (!r.data.length) { c.innerHTML = nota + '<div class="empty">Todavía no hay proveedores.</div>'; return; }
    var hoy = isoMas(0);
    c.innerHTML = nota + '<div class="card card-tabla u-p0 u-ovx"><table class="tbl"><thead><tr><th>Proveedor</th><th>CUIT</th><th>Condición IVA</th><th>Contratación</th><th>Se paga con</th><th class="u-tr">Días para pagar</th><th>Contactos</th>' +
      '<th class="u-tr">Facturas</th><th class="u-tr">Total ARS</th><th class="u-tr">A pagar</th><th class="u-tr">Próximo vencimiento</th><th class="u-tr">Última</th></tr></thead><tbody>' + r.data.map(function (p) {
        var ap = Number(p.a_pagar_ars) || 0, venc = p.proximo_vence && p.proximo_vence < hoy;
        return '<tr><td>' + esc(p.razon_social) + '</td><td class="' + (p.cuit ? 'm' : 'u-s11-mt') + '">' + (p.cuit ? esc(p.cuit) : 'Exterior') + '</td><td>' + esc(p.condicion_iva || '—') + '</td><td>' + esc(p.contratacion || '—') + '</td>' +
          '<td>' + esc(p.medio_pago || '—') + '</td>' +
          '<td class="u-tr"><button type="button" class="ui-lnk ui-azul m" data-adm="prov-dias" data-id="' + esc(p.id) + '" data-tip="Días para pagar si la factura no trae vencimiento">' +
            (A.provDias[p.id] != null ? esc(String(A.provDias[p.id])) : '<span class="u-c-mt">30</span>') + '</button></td>' +
          '<td>' + consDe(p.id) + '</td><td class="m u-tr">' + (Number(p.facturas) || 0) + '</td><td class="m u-tr">' + fmt(Number(p.total_ars) || 0) + '</td>' +
          '<td class="m u-tr ' + (ap ? 'ui-p-pendiente' : '') + '">' + (ap ? fmt(ap) : '—') + '</td>' +
          '<td class="m u-tr u-nw ' + (venc ? 'ui-p-error' : '') + '">' + (p.proximo_vence ? esc(ff(p.proximo_vence)) : '—') + '</td>' +
          '<td class="m u-tr u-nw">' + (p.ultima ? esc(ff(p.ultima)) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  // Alta y edición de un contacto de proveedor (04/12/2026): nombre, apellido, mail y teléfono
  function contactoProveedor(pid, cid) {
    var c = (A.provCons || []).find(function (x) { return x.id === cid; }) || {};
    var m = document.getElementById('m-pcon');
    if (!m) {
      m = document.createElement('div'); m.className = 'mo'; m.id = 'm-pcon';
      m.innerHTML = '<div class="md md-sm"><div class="mh"><span class="mt2" id="pcon-t">Contacto del proveedor</span>' +
        '<button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-pcon">' + ico('cerrar') + '</button></div><div class="mb2">' +
        '<div class="g2"><div class="fg"><label class="fl" for="pcon-n">Nombre <span class="req">*</span></label><input class="fc" id="pcon-n"></div>' +
          '<div class="fg"><label class="fl" for="pcon-a">Apellido</label><input class="fc" id="pcon-a"></div></div>' +
        '<div class="g2"><div class="fg"><label class="fl" for="pcon-e">Mail</label><input class="fc" type="email" id="pcon-e"></div>' +
          '<div class="fg"><label class="fl" for="pcon-tel">Teléfono</label><input class="fc" id="pcon-tel"></div></div>' +
        '</div><div class="mf"><button class="btn bg" data-cerrar="m-pcon">Cancelar</button><button class="btn bp" id="pcon-ok">Guardar</button></div></div>';
      document.body.appendChild(m);
    }
    var $c = function (x) { return document.getElementById(x); };
    $c('pcon-t').textContent = c.id ? 'Editar contacto del proveedor' : 'Nuevo contacto del proveedor';
    $c('pcon-n').value = c.nombre || ''; $c('pcon-a').value = c.apellido || ''; $c('pcon-e').value = c.email || ''; $c('pcon-tel').value = c.telefono || '';
    $c('pcon-ok').onclick = async function () {
      var n = $c('pcon-n').value.trim(), e = $c('pcon-e').value.trim();
      if (!n) return toast('Nombre obligatorio', 'err');
      if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return toast('Revisá el mail', 'err');
      var d = { nombre: n, apellido: $c('pcon-a').value.trim() || null, email: e || null, telefono: $c('pcon-tel').value.trim() || null, proveedor_id: pid };
      this.disabled = true;
      var r = c.id ? await db().from('contactos').update(d).eq('id', c.id) : await db().from('contactos').insert(d);
      this.disabled = false;
      if (r.error) return toast(r.error.message, 'err');
      closeM('m-pcon'); toast('Contacto guardado', 'ok'); provPintar();
    };
    openM('m-pcon');
  }
  // Avisar el pago (04/12/2026): arma el mail de Administración con las transferencias del mismo proyecto y el mismo día
  // (o sólo ese gasto si no tiene proyecto), para los contactos de esos proveedores. Queda en Mails por enviar (11/12/2026).
  async function avisarPago(id) {
    var g0 = A.d.gastos.find(function (x) { return x.id === id; }); if (!g0 || !g0.pagado) return;
    var q = db().from('gastos_internos').select('id,descripcion,monto_ars,pagado,ref_pago,datos_fc,proveedor_id,proyecto_id,proveedores(razon_social)')
      .eq('pagado', g0.pagado).not('proveedor_id', 'is', null);
    var r = await (g0.proyecto_id ? q.eq('proyecto_id', g0.proyecto_id) : q.eq('id', id)).order('id');
    if (r.error) return toast(r.error.message, 'err');
    var G = r.data || []; if (!G.length) return;
    var pids = G.map(function (g) { return g.proveedor_id; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
    var rc = await db().from('contactos').select('email').in('proveedor_id', pids);
    var para = (rc.data || []).map(function (x) { return x.email; }).filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(', ');
    var pr = g0.proyecto_id ? (await db().from('v_proy_mapa').select('nombre,empresa,empresa_id').eq('id', g0.proyecto_id).maybeSingle()).data : null;
    var n2 = function (v) { return Number(v || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var num = function (t) { return '<span style="font-family:\'Courier New\',monospace">' + esc(t) + '</span>'; };
    var td = 'style="padding:6px 10px;border-bottom:1px solid #ddd;text-align:left"', tdr = 'style="padding:6px 10px;border-bottom:1px solid #ddd;text-align:right"';
    var tot = G.reduce(function (a, g) { return a + (Number(g.monto_ars) || 0); }, 0);
    var html = '<p>Hola,</p><p>Les confirmamos el pago' + (pr ? ' correspondiente a ' + esc(pr.empresa) + ' · ' + esc(pr.nombre) : '') + ', realizado el ' + num(ff(g0.pagado)) + ':</p>' +
      '<table style="border-collapse:collapse;font-family:Montserrat,Arial,sans-serif;font-size:13px"><tr><th ' + td + '>Titular</th><th ' + td + '>Factura</th><th ' + tdr + '>Monto</th><th ' + td + '>Referencia</th></tr>' +
      G.map(function (g) {
        var fc = g.datos_fc ? [g.datos_fc.tipo, g.datos_fc.numero].filter(Boolean).join(' ') : '';
        return '<tr><td ' + td + '>' + esc((g.proveedores && g.proveedores.razon_social) || '') + '</td><td ' + td + '>' + (fc ? num(fc) : '—') + '</td>' +
          '<td ' + tdr + '>' + num('$ ' + n2(g.monto_ars)) + '</td><td ' + td + '>' + (g.ref_pago ? num(g.ref_pago) : '—') + '</td></tr>'; }).join('') +
      (G.length > 1 ? '<tr><td ' + td + '><b>Total</b></td><td ' + td + '></td><td ' + tdr + '><b>' + num('$ ' + n2(tot)) + '</b></td><td ' + td + '></td></tr>' : '') +
      '</table><p>Adjuntamos los comprobantes de transferencia.</p><p>Saludos,<br>GIWA {IA} · Administración</p>';
    try { await window.mailPorEnviar({ tipo: 'pago', para: para, asunto: 'Pago' + (pr ? ' ' + pr.nombre : '') + ' · GIWA', html: html, empresa_id: (pr && pr.empresa_id) || '' },
      'El aviso quedó en Mails por enviar: al revisarlo, adjuntá los comprobantes' + (para ? '' : ' y completá «Para» (el proveedor no tiene contactos con mail)')); }
    catch (e) { toast(e.message, 'err'); }
  }
  // Pestaña Gastos (30/12/2026): un mes, tres cifras y dos bloques. Los comunes se reparten entre los socios;
  // los de proyectos se descuentan de lo cobrado en ese proyecto cuando tienen el pago registrado.
  function htmlGastos(D) {
    var hoy = isoMas(0), selMes = mesGastos(D);
    var num = function (t) { return '<span class="ui-num">' + esc(t) + '</span>'; };
    var pesos = function (v) { return '$ ' + Number(v || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var digitos = function (t) { return esc(t).replace(/\d+(?:[.,]\d+)*/g, '<span class="ui-num">$&</span>'); };
    var prov = {}, proy = {};
    D.provs.forEach(function (p) { prov[p.id] = p.razon_social; });
    D.proys.forEach(function (p) { proy[p.id] = [p.empresa, p.nombre].filter(Boolean).join(' · '); });
    var M = D.gastos.filter(function (g) { return g.mes_key === A.gastosMes && !esMonoOculto(g); }).sort(function (a, b) { return String(a.fecha || '').localeCompare(String(b.fecha || '')); });
    var com = M.filter(esComun), pro = M.filter(function (g) { return g.proyecto_id; }), fuera = M.filter(function (g) { return !g.costo_giwa && !g.proyecto_id; });
    var apag = M.filter(function (g) { return g.a_pagar; }), venc = apag.filter(function (g) { return g.vence < hoy; });
    var otros = D.gastos.filter(function (g) { return g.a_pagar && g.mes_key !== A.gastosMes; });
    var estado = function (g) {
      if (g.a_pagar) return g.vence < hoy ? '<span class="ui-p-error">Venció el ' + num(ff(g.vence)) + '</span>' : '<span class="ui-p-pendiente">Vence el ' + num(ff(g.vence)) + '</span>';
      // Sin proveedor no se registra el pago: en un gasto de proyecto se dice, porque entonces no se descuenta
      return g.pagado || !g.proyecto_id ? '<span class="ui-p-cobrado">Pagado</span>' : '<span class="ui-p-neutro">Sin pago registrado</span>';
    };
    var fila = function (g) {
      var p = prov[g.proveedor_id], ex = [];
      if (g.link_fc) ex.push('<a class="ui-lnk ui-azul" href="' + esc(g.link_fc) + '" target="_blank" rel="noopener">factura</a>');
      if (g.link_pago) ex.push('<a class="ui-lnk ui-azul" href="' + esc(g.link_pago) + '" target="_blank" rel="noopener">comprobante</a>');
      if (g.ref_pago) ex.push('ref. ' + num(g.ref_pago));
      if (p) ex.unshift(digitos(g.descripcion || ''));
      var ib = function (ic, t, a) { return uiIb(ic, t, '', 'data-adm="' + a + '" data-id="' + esc(g.id) + '"'); };
      return '<tr><td class="ui-num u-nw">' + esc(ff(g.fecha)) + '</td><td' + (g.proyecto_id ? '' : ' colspan="2"') + '>' + digitos(p || g.descripcion || '—') +
        (ex.length ? '<div class="ui-nota-t">' + ex.join(' · ') + '</div>' : '') + '</td>' +
        (g.proyecto_id ? '<td>' + esc(proy[g.proyecto_id] || '—') + '</td>' : '') +
        '<td>' + esc(nomPag(g)) + '</td><td>' + estado(g) + '</td>' +
        '<td class="ui-r u-nw">' + (g.moneda === 'USD' ? fmt(g.monto_usd, 'USD') + '<div class="ui-nota-t">' + pesos(g.monto_ars) + '</div>' : pesos(g.monto_ars)) + '</td>' +
        '<td class="u-tr u-nw">' + (g.a_pagar ? ib('cobro', 'Pagar proveedor', 'gas-pago') : '') +
          // Avisar el pago (04/12/2026): el mail de Administración con el detalle, para revisar y enviar
          (g.pagado && g.proveedor_id ? ib('mail', 'Avisar el pago', 'gas-aviso') : '') + ib('editar', 'Editar', 'gas-edit') + ib('repetir', 'Duplicar', 'gas-dup') + '</td></tr>';
    };
    // Las mismas columnas en todos los bloques: sin proyecto, el concepto ocupa las dos
    var bloque = function (tit, nota, L, conProy, vacio) {
      return '<section class="adm-ga-b"><div class="adm-ga-h"><span class="ui-sec-h">' + tit + '</span><span class="ui-nota-t">' + nota + '</span></div>' +
        (L.length ? '<div class="u-ovx"><table class="ui-tbl adm-ga-t"><colgroup><col class="c-f"><col><col class="c-p"><col class="c-q"><col class="c-e"><col class="c-i"><col class="c-a"></colgroup>' +
          '<thead><tr><th>Fecha</th>' + (conProy ? '<th>Concepto</th><th>Proyecto</th>' : '<th colspan="2">Concepto</th>') + '<th>Quién pagó</th><th>Estado</th><th class="ui-r">Importe</th><th></th></tr></thead><tbody>' +
          L.map(fila).join('') + '<tr class="adm-ga-tot"><td colspan="5">Total</td><td class="ui-r u-nw">' + pesos(suma(L, 'monto_ars')) + '</td><td></td></tr></tbody></table></div>'
          : '<div class="empty">' + vacio + '</div>') + '</section>';
    };
    var cifra = function (t, v, nota, cls) { return '<div><div class="fl ft-lbl">' + t + '</div><div class="adm-ga-v ui-num ' + (cls || '') + '">' + pesos(v) + '</div><div class="ui-nota-t">' + nota + '</div></div>'; };
    var pagaron = {}; com.forEach(function (g) { var k = nomPag(g); pagaron[k] = (pagaron[k] || 0) + (Number(g.monto_ars) || 0); });
    var notaCom = Object.keys(pagaron).length ? 'Pagaron: ' + Object.keys(pagaron).sort().map(function (k) { return esc(k) + ' ' + num(pesos(pagaron[k])); }).join(' · ') : '';
    var notaPag = (venc.length ? '<span class="ui-p-error">' + num(venc.length) + ' vencido' + (venc.length === 1 ? '' : 's') + '</span>' : apag.length ? 'Nada vencido' : 'Nada pendiente este mes') +
      (otros.length ? ' · <span class="ui-p-pendiente">' + num(pesos(suma(otros, 'monto_ars'))) + ' de otros meses</span>' : '');
    return '<div class="adm-ga-bar">' + selMes + '<button class="btn bp sm" data-adm="gas-nuevo">' + ico('mas') + ' Nuevo gasto</button></div>' +
      '<div class="adm-ga-c">' + cifra('Gastos comunes de GIWA', suma(com, 'monto_ars'), 'Se reparten entre los socios') +
        cifra('Gastos de proyectos', suma(pro, 'monto_ars'), 'Van contra lo cobrado en cada proyecto') +
        cifra('A pagar', suma(apag, 'monto_ars'), notaPag, venc.length ? 'ui-p-error' : apag.length ? 'ui-p-pendiente' : '') + '</div>' +
      bloque('Comunes de GIWA', notaCom, com, false, 'Sin gastos comunes este mes.') +
      bloque('De proyectos', 'No son gastos comunes: con el pago registrado, se descuentan de lo cobrado en ese proyecto antes de repartir.', pro, true, 'Sin gastos de proyectos este mes.') +
      (fuera.length ? bloque('Impuestos que no son de GIWA', 'No suman en ningún total.', fuera, false, '') : '');
  }
  async function abrirGasto(id, dup, alGuardar) {
    var g = id ? (A.d.gastos.find(function (x) { return x.id === id; }) || {}) : {};
    var m = document.getElementById('m-gasto');
    if (!m) {
      m = document.createElement('div'); m.className = 'mo'; m.id = 'm-gasto';
      m.innerHTML = '<div class="md md-sm"><div class="mh"><span class="mt2" id="ga-t">Nuevo gasto</span>' +
        '<button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-gasto">' + ico('cerrar') + '</button></div><div class="mb2">' +
        // Factura del proveedor: se adjunta, se lee y completa el gasto (14/11/2026)
        '<div class="cb-adj" id="ga-adj"><input type="file" id="ga-file" accept="' + FC_ACEPTA + '" hidden><span id="ga-adj-t">' + FC_TXT + '</span>' +
          '<button type="button" class="ui-lnk ui-azul" id="ga-adj-b">elegí el archivo</button></div>' +
        '<div class="u-mb12" id="ga-leido" hidden></div>' +
        // Pago al proveedor (14/11/2026): con transferencia queda a pagar, con vencimiento y alerta
        '<div class="g2" id="ga-pago" hidden><div class="fg"><label class="fl" for="ga-medio">Se paga con</label><select class="fc" id="ga-medio">' +
            '<option>Transferencia</option><option>Tarjeta</option><option>Débito automático</option></select></div>' +
          '<div class="fg" id="ga-vence-w"><label class="fl" for="ga-vence">Vence el pago</label><input class="fc" type="date" id="ga-vence"></div></div>' +
        '<div class="g2"><div class="fg"><label class="fl" for="ga-fecha">Fecha</label><input class="fc" type="date" id="ga-fecha"></div>' +
          '<div class="fg"><label class="fl" for="ga-cat">Categoría</label><select class="fc" id="ga-cat"></select></div></div>' +
        '<div class="fg"><label class="fl" for="ga-desc">Descripción <span class="req">*</span></label><input class="fc" id="ga-desc"></div>' +
        '<div class="g2"><div class="fg"><label class="fl" for="ga-mon">Moneda</label><select class="fc" id="ga-mon"><option>ARS</option><option>USD</option></select></div>' +
          '<div class="fg"><label class="fl" for="ga-monto">Monto</label><input class="fc u-tr" type="number" min="0" id="ga-monto" data-monto></div></div>' +
        '<div class="ft-info u-mb6">La otra moneda se calcula sola, al TC del día del gasto.</div>' +
        '<div class="g2"><div class="fg"><label class="fl" for="ga-pag">Quién pagó <span class="req">*</span></label><select class="fc" id="ga-pag"></select></div>' +
          '<div class="fg"><label class="fl" for="ga-frec">Frecuencia</label><select class="fc" id="ga-frec"><option>Mensual</option><option>Anual</option><option>Único</option></select></div></div>' +
        '<div class="fg"><label class="fl" for="ga-con">Contratación</label><select class="fc" id="ga-con"></select></div>' +
        // Proyecto (04/12/2026): el gasto es de ese proyecto; si está pagado, se descuenta antes del reparto al socio
        '<div class="fg"><label class="fl" for="ga-proy">Proyecto</label><select class="fc" id="ga-proy"></select>' +
          '<div class="ft-info">Opcional. Si es de un proyecto, una vez pagado se descuenta de lo cobrado antes de repartir con tu socio.</div></div>' +
        '</div><div class="mf"><button class="btn bg u-c-rd" id="ga-del">' + ico('borrar') + ' Eliminar</button><span class="u-f1"></span>' +
        '<button class="btn bg" data-cerrar="m-gasto">Cancelar</button><button class="btn bp" id="ga-ok">Guardar</button></div></div>';
      document.body.appendChild(m);
      var z = document.getElementById('ga-adj');
      document.getElementById('ga-adj-b').onclick = function () { document.getElementById('ga-file').click(); };
      document.getElementById('ga-file').onchange = function () { gastoAdjunto(this.files[0]); };
      document.getElementById('ga-medio').onchange = function () { document.getElementById('ga-vence-w').hidden = this.value !== 'Transferencia'; };
      z.addEventListener('dragover', function (e) { e.preventDefault(); z.classList.add('on'); });
      z.addEventListener('dragleave', function () { z.classList.remove('on'); });
      z.addEventListener('drop', function (e) { e.preventDefault(); z.classList.remove('on'); gastoAdjunto(e.dataTransfer.files[0]); });
    }
    var $g = function (x) { return document.getElementById(x); };
    A.gl = { archivo: null, leido: null }; $g('ga-file').value = ''; $g('ga-adj-t').textContent = FC_TXT; $g('ga-adj-b').textContent = 'elegí el archivo';
    $g('ga-leido').hidden = true; $g('ga-leido').innerHTML = ''; $g('ga-pago').hidden = true;
    var cfg = await db().from('cot_config').select('valor').eq('clave', 'categorias_gasto').maybeSingle();
    var cats = String((cfg.data && cfg.data.valor) || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!cats.length) cats = ['Infraestructura', 'Suscripción', 'Socios', 'Sueldos', 'Servicios', 'Impuestos', 'Otro'];
    if (g.categoria && cats.indexOf(g.categoria) < 0) cats.push(g.categoria);
    $g('ga-cat').innerHTML = cats.map(function (c) { return '<option' + (c === g.categoria ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    var con = await db().from('contrataciones').select('id,producto').order('producto');
    $g('ga-con').innerHTML = '<option value="">— Elegí la contratación —</option>' +(con.data || []).map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === g.contratacion_id ? ' selected' : '') + '>' + esc(c.producto || c.id) + '</option>'; }).join('');
    var prs = await db().from('v_proy_mapa').select('id,nombre,empresa').order('empresa').order('nombre');
    $g('ga-proy').innerHTML = '<option value="">— Ninguno —</option>' + (prs.data || []).map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === g.proyecto_id ? ' selected' : '') + '>' + esc([x.empresa, x.nombre].filter(Boolean).join(' · ')) + '</option>'; }).join('');
    // Un socio o la Cuenta GIWA (en la base, pagador vacío). Nunca se completa solo (30/12/2026)
    $g('ga-pag').innerHTML = '<option value="">— Elegí quién pagó —</option>' + (A.d.users || []).map(function (u) { return '<option value="' + esc(u.mail) + '"' + (u.mail === g.pagador ? ' selected' : '') + '>' + esc(u.nombre) + '</option>'; }).join('') +
      '<option value="giwa"' + (g.id && !g.pagador ? ' selected' : '') + '>Cuenta GIWA</option>';
    var usd = String(g.moneda || '').toUpperCase().indexOf('USD') >= 0;
    $g('ga-t').textContent = !id ? 'Nuevo gasto' : dup ? 'Duplicar gasto' : 'Editar gasto';
    $g('ga-fecha').value = g.fecha && !dup ? String(g.fecha).slice(0, 10) : isoMas(0);
    $g('ga-desc').value = g.descripcion || ''; $g('ga-mon').value = usd ? 'USD' : 'ARS';
    $g('ga-monto').value = (usd ? g.monto_usd : g.monto_ars) || '';
    $g('ga-frec').value = /anual/i.test(g.recurrencia || '') ? 'Anual' : /[uú]nic/i.test(g.recurrencia || '') ? 'Único' : 'Mensual';
    $g('ga-del').hidden = !id || dup;
    $g('ga-ok').onclick = async function () {
      if (!$g('ga-desc').value.trim()) return toast('Descripción obligatoria', 'err');
      if (!$g('ga-pag').value) return toast('Elegí quién pagó el gasto', 'err');
      if (!$g('ga-con').value) return toast('Elegí la contratación del gasto', 'err');   // obligatoria (12/11/2026)
      var L = A.gl.leido, d = L && L.datos, link = '';
      if (L && L.cargada) return toast('Este comprobante ya está cargado', 'err');
      if (L) {
        var inc = L.revisar.slice(), mt = Number($g('ga-monto').value) || 0;
        if (d.total > 0 && Math.abs(mt - d.total) > 1) inc.push('El monto (' + fmt(mt, $g('ga-mon').value) + ') no es el total de la factura (' + fmt(d.total, d.moneda || $g('ga-mon').value) + ')');
        if (d.moneda && d.moneda !== $g('ga-mon').value) inc.push('La factura está en ' + d.moneda + ' y se guarda en ' + $g('ga-mon').value);
        if (inc.length && !(await ask('Revisá antes de guardar:\n\n• ' + inc.join('\n• '), 'La factura tiene diferencias', { ok: 'Guardar igual' }))) return;
      }
      this.disabled = true; var b = this;
      try {
        // Primero el archivo: si no sube, no queda un gasto sin su factura. Va a GIWA IA / 7. Gastos;
        // mientras el Apps Script no tenga subirGasto, a la carpeta de facturas de quien carga.
        if (A.gl.archivo) {
          toast('Subiendo la factura…', 'inf');
          var f = A.gl.archivo, arch = new File([f], 'Gasto - ' + f.name, { type: f.type }), up;
          try { up = await puente('subirGasto', { archivo: arch }); }
          catch (e) { if (!/desconocida/i.test(e.message)) throw e; up = await puente('subirFactura', { archivo: arch, owner: (CRM_USUARIO && CRM_USUARIO.mail) || '' }); }
          link = up.url;
        }
        var r = await db().rpc('guardar_gasto', { p: { id: id && !dup ? id : null, fecha: $g('ga-fecha').value, categoria: $g('ga-cat').value,
          descripcion: $g('ga-desc').value.trim(), moneda: $g('ga-mon').value, monto: Number($g('ga-monto').value) || 0, pagador: $g('ga-pag').value,
          frecuencia: $g('ga-frec').value, contratacion: $g('ga-con').value, proyecto: $g('ga-proy').value || null,
          proveedor: !d ? null : /^\d{11}$/.test(d.emisor_cuit || '') ? { cuit: d.emisor_cuit, razon_social: d.emisor_razon_social, condicion_iva: d.emisor_condicion_iva }
            : d.exterior && d.emisor_razon_social ? { razon_social: d.emisor_razon_social } : null,
          medio_pago: d ? $g('ga-medio').value : null, vence: d && $g('ga-medio').value === 'Transferencia' ? $g('ga-vence').value || null : null,
          datos_fc: d || null, link_fc: link || null } });
      } catch (e) { b.disabled = false; return toast(e.message, 'err'); }
      b.disabled = false;
      if (r.error) return toast(r.error.message, 'err');
      closeM('m-gasto'); toast('Guardado', 'ok'); alGuardar();
    };
    $g('ga-del').onclick = async function () {
      if (!(await ask('¿Eliminar este gasto?', '¿Borro el gasto?', { peligro: true }))) return;
      var r = await db().rpc('borrar_gasto', { gid: id });
      if (r.error) return toast(r.error.message, 'err');
      closeM('m-gasto'); toast('Eliminado', 'ok'); alGuardar();
    };
    openM('m-gasto');
  }
  // Registrar el pago de un gasto a pagar: cierra su alerta; se deshace en 5 minutos (gasto y alerta)
  async function pagarGasto(id, alGuardar) {
    var g = A.d.gastos.find(function (x) { return x.id === id; }); if (!g) return;
    var t = await pedir('Fecha del pago de «' + g.descripcion + '» (' + fmt(g.monto_ars) + '):', ff(isoMas(0)), 'Pagar proveedor');
    if (t === null || t === undefined || t === false) return;
    var m = String(t).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return toast('Escribí la fecha como dd/mm/aaaa', 'err');
    var f = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    // 04/12/2026: el número de referencia de la transferencia (opcional), para el aviso al proveedor
    var ref = await pedir('Número de referencia de la transferencia (opcional):', '', 'Pagar proveedor');
    if (ref === null || ref === undefined || ref === false) ref = '';
    var al = await db().from('tareas').select('id').eq('origen', id).eq('alerta_tipo', 'Pago a proveedor');
    var r; await conDeshacer('Pagar proveedor', 'gastos_internos', [id], async function () { r = await db().rpc('registrar_pago_gasto', { ids: [id], fecha: f, ref: String(ref).trim() || null }); return !r.error; },
      al.data && al.data.length ? { tabla: 'tareas', ids: al.data.map(function (x) { return x.id; }) } : null);
    if (r.error) return toast(r.error.message, 'err');
    toast('Pago registrado', 'ok'); alGuardar();
  }
  // La factura del proveedor completa fecha, descripción, moneda y monto (el total: GIWA no descuenta IVA)
  // y propone la contratación que se usó la última vez con ese CUIT.
  async function gastoAdjunto(f) {
    var $g = function (x) { return document.getElementById(x); }, box = $g('ga-leido');
    if (!f) return;
    if (!fcArchivoOk(f)) return toast('Tiene que ser un PDF o una imagen (JPG, PNG)', 'err');
    A.gl.archivo = f; A.gl.leido = null; $g('ga-adj-t').textContent = f.name + ' · '; $g('ga-adj-b').textContent = 'cambiar';
    box.hidden = false; box.innerHTML = '<div class="u-s11-mt">Leyendo la factura…</div>';
    try {
      var L = await leerFactura(f, true), d = L.datos, prov = '';
      A.gl.leido = L;
      if (d.fecha) $g('ga-fecha').value = d.fecha;
      if (d.moneda) $g('ga-mon').value = d.moneda;
      if (d.total > 0) $g('ga-monto').value = d.total;
      if (!$g('ga-desc').value.trim()) $g('ga-desc').value = [d.emisor_razon_social, [d.tipo, d.numero].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
      // El proveedor: por CUIT o, del exterior, por razón social («Supabase, Inc.» es «Supabase»)
      var pv = null, nom = String(d.emisor_razon_social || '').trim().toLowerCase();
      if (d.emisor_cuit) pv = (await db().from('proveedores').select('razon_social,contratacion_id,medio_pago').eq('cuit', d.emisor_cuit).maybeSingle()).data;
      else if (d.exterior && nom) pv = ((await db().from('proveedores').select('razon_social,contratacion_id,medio_pago').is('cuit', null)).data || [])
        .filter(function (x) { return nom.indexOf(String(x.razon_social).trim().toLowerCase()) === 0; })
        .sort(function (a, b) { return b.razon_social.length - a.razon_social.length; })[0] || null;
      if (pv && pv.contratacion_id) $g('ga-con').value = pv.contratacion_id;
      if (d.emisor_cuit || (d.exterior && nom)) prov = pv ? 'Proveedor: ' + pv.razon_social : 'Proveedor nuevo' + (d.exterior ? ' del exterior' : '') + ': se da de alta al guardar';
      $g('ga-medio').value = (pv && pv.medio_pago) || 'Transferencia'; $g('ga-vence').value = d.vence_pago || '';
      $g('ga-vence-w').hidden = $g('ga-medio').value !== 'Transferencia'; $g('ga-pago').hidden = false;
      box.innerHTML = (prov ? '<div class="u-s11-mt">' + esc(prov) + '</div>' : '') + htmlLeido(L);
    } catch (e) { box.innerHTML = '<div class="u-s11 ui-p-pendiente">' + esc(e.message) + ' · completá los datos a mano.</div>'; }
  }

  // ── Impuestos (v_monotributo) ──
  async function cargarImp() {
    var q = await db().from('v_monotributo').select('*').order('limite');
    if (q.error) throw new Error(q.error.message); A.imp = q.data;
  }
  function htmlImp() {
    var L = A.imp || []; if (!L.length) return '<div class="empty">No hay categorías cargadas.</div>';
    var f12 = Number(L[0].fact12) || 0, mia = L.find(function (x) { return x.mia; }), sug = L.find(function (x) { return x.sugerida; });
    var lim = mia ? Number(mia.limite) || 0 : 0, pct = lim > 0 ? Math.round(f12 * 100 / lim) : 0, pasa = mia && f12 > lim;
    var kpi = function (cls, l, val, sub) { return '<div class="kpi ' + cls + '"><div class="kpi-lbl">' + l + '</div><div class="kpi-val">' + val + '</div>' + (sub ? '<div class="kpi-sub">' + sub + '</div>' : '') + '</div>'; };
    var h = '<div class="kpi-grid u-mb12">' + kpi('k-cobrado', 'Facturado 12 meses', fmt(f12), 'notas de crédito restadas') +
      kpi(mia ? 'k-contratado' : 'k-neutro', 'Tu categoría', mia ? esc(mia.categoria) : '—', mia ? 'límite ' + fmt(lim) : '') +
      kpi(pasa ? 'k-alerta' : 'k-cobrado', 'Estado', mia ? (pasa ? 'Te pasaste' : 'Dentro') : '—', mia ? pct + '% del límite' + (pasa && sug ? ' · corresponde ' + esc(sug.categoria) : '') : '') + '</div>';
    if (!mia) h += '<div class="aviso aviso-wa u-mb12">Elegí tu categoría de monotributo en Configuración › Usuarios para activar la comparación.</div>';
    // Simulador: lo que se escribe se suma a los 12 meses; se repinta sólo lo de abajo para no perder el foco
    h += '<div class="u-row8 u-mb12"><label class="u-s11-mt" for="imp-sim">Si facturo</label>' +
      '<input class="fc u-wauto" id="imp-sim" data-monto placeholder="0" value="' + (A.impSim ? A.impSim : '') + '"><span class="u-s11-mt">ARS más</span></div>';
    return h + '<div id="imp-zona">' + impZona() + '</div>';
  }
  function impZona() {
    var L = A.imp || [], f12 = Number(L[0].fact12) || 0, mia = L.find(function (x) { return x.mia; }), s = Number(A.impSim) || 0;
    var tot = f12 + s, lim = mia ? Number(mia.limite) || 0 : 0;
    var cae = s > 0 ? L.find(function (c) { return tot <= Number(c.limite); }) : null, h = '';
    if (s > 0) {
      var r = 'Llegarías a <span class="m">' + fmt(tot) + '</span> en 12 meses. ';
      if (mia && tot <= lim) r += '<span class="u-c-ok">Seguís en tu categoría (' + esc(mia.categoria) + ')</span>: te quedan <span class="m">' + fmt(lim - tot) + '</span>.';
      else {
        if (mia) r += '<span class="u-c-rd">Te pasás de tu categoría (' + esc(mia.categoria) + ') por <span class="m">' + fmt(tot - lim) + '</span></span>. ';
        r += cae ? 'Te correspondería la ' + esc(cae.categoria) + (Number(cae.mensual) ? ', con cuota de <span class="m">' + fmt(cae.mensual) + '</span>.' : '.')
                 : '<span class="u-c-rd">Superás la última categoría (' + esc(L[L.length - 1].categoria) + ')</span>.';
      }
      h += '<div class="card u-mb12">' + r + '</div>';
    }
    return h + '<div class="card u-p0 u-ovx"><table class="tbl"><thead><tr><th>Categoría</th><th class="u-tr">Límite de facturación</th><th class="u-tr">Cuota (servicios)</th><th></th></tr></thead><tbody>' +
      L.map(function (c) { return '<tr><td>' + esc(c.categoria) + '</td><td class="m u-tr">' + fmt(c.limite) + '</td><td class="m u-tr">' + (Number(c.mensual) ? fmt(c.mensual) : '—') + '</td>' +
        '<td class="u-s10-mt">' + (c.mia ? 'tu categoría' : '') + (c.sugerida && !c.mia ? 'la que corresponde' : '') + (f12 <= Number(c.limite) ? '' : ' · te pasaste') +
        (cae && cae.categoria === c.categoria ? ' · con lo que facturarías' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }

  // ── pintar ───────────────────────────────────────────────────
  // Las subpantallas están en el menú lateral (marcarSub lo mantiene al día)
  function pintar(el) {
    if (_montado !== 'admin' || A.sub === 'arca') return;   // se terminó de leer con otro módulo en pantalla
    marcarSub(A.sub);
    var cab = uiHd((SUBS.find(function (s) { return s[0] === A.sub; }) || ['', 'Administración'])[1], NOTAS[A.sub] || NOTAS.dash);
    // Carga manual (ventana vacía) o Carga con IA (se lee el archivo y se corrige), en el encabezado (09/12/2026)
    if (A.sub === 'fact') { el.innerHTML = uiHd('Facturación', NOTAS.fact, '<button class="btn bg sm" data-adm="cb-manual">' + ico('editar') + ' Carga manual</button> <button class="btn bp sm" data-adm="cb-ia">' + ico('subir') + ' Carga con IA</button>') + htmlFact(); return; }
    if (A.sub === 'gastos') { el.innerHTML = cab + htmlGastos(A.d); return; }
    if (A.sub === 'prov') { el.innerHTML = cab + '<div id="prov-c"><div class="loading"><div class="spin"></div></div></div>'; provPintar(); return; }
    if (A.sub === 'imp' && A.imp) { el.innerHTML = cab + htmlImp(); return; }
    var D = A.d;
    el.innerHTML = cab + tablero(D) + faltan(D) + pendiente(D) + socio(D) + ajustes(D) + facturacion(D) + otros(D) + gastos(D);
  }

  // Facturar desde ARCA tiene su propia vista (js/vistas/arca.js); al emitir, lo leído acá queda viejo
  window.adminVencer = function () { A.d = null; A.f = null; A.imp = null; };
  VISTAS.admin = async function (el, op) {
    if (subPedida() === 'arca') { A.sub = 'arca'; return arcaEntrar(el); }
    var pedido = A.pedido; A.pedido = null;
    var leer = async function () { await cargar(); if (A.sub === 'fact') await cargarFact(); if (A.sub === 'imp') await cargarImp(); };
    var refrescar = async function () { await leer(); pintar(el); };
    // Entrar a Administración (sin subpantalla) es el Dashboard: no está en el menú porque es la portada
    var s = subPedida(); if (SUBS.some(function (x) { return x[0] === s; })) A.sub = s; else A.sub = 'dash';
    await abrirModulo(el, { id: 'admin', texto: 'Cargando Administración…', forzar: op && op.forzar, cargar: leer,
      cargado: function () { return !!A.d && (A.sub !== 'fact' || !!A.f) && (A.sub !== 'imp' || !!A.imp); }, firma: function () { return JSON.stringify([A.d, A.f]); },
      pintar: function () { pintar(el); } });
    var alerta = function (id) { return A.d.alertas.find(function (a) { return a.id === id; }); };
    if (!el._admToggle) {                      // una vez: #vista es el mismo para todos los módulos
      el._admToggle = true;
      el.addEventListener('toggle', function (ev) {
        var d = ev.target; if (d.matches && d.matches('details[data-sec]')) A.abiertos[d.getAttribute('data-sec')] = d.open;
      }, true);
    }
    // la búsqueda repinta sólo la lista, para no perder el foco del campo
    el.oninput = function (ev) {
      if (ev.target.id === 'imp-sim') {
        A.impSim = Number(ev.target.value) || 0; var z = document.getElementById('imp-zona'); if (z) z.innerHTML = impZona(); return;
      }
      if (ev.target.id !== 'fa-q') return;
      A.ff.q = ev.target.value.toLowerCase().trim();
      var pos = ev.target.selectionStart; pintar(el);
      var q = document.getElementById('fa-q'); q.focus(); q.setSelectionRange(pos, pos);
    };
    el.onchange = function (ev) {
      var t = ev.target;
      if (t.id === 'adm-gmes') { A.gastosMes = t.value; return pintar(el); }
      if (t.id === 'fa-emp' || t.id === 'fa-dep' || t.id === 'fa-own') { A.ff[t.id.slice(3)] = t.value; return pintar(el); }
      if (t.matches('[data-fg]')) {   // una factura es de un solo cliente
        if (t.checked && fgElegidas().some(function (x) { return x.getAttribute('data-fg') !== t.getAttribute('data-fg'); })) { t.checked = false; toast('Elegí líneas de un solo cliente', 'err'); }
        return fgBarra();
      }
      var pc = t.getAttribute && t.getAttribute('data-pc');
      // Un solo cliente: tildar otra empresa no se suma a la selección
      var otra = t.checked && pc && Array.prototype.some.call(document.querySelectorAll('#pc-wrap [data-pc=fc]:checked'), function (x) { return x.getAttribute('data-e') !== t.getAttribute('data-e'); });
      if (otra) { t.checked = false; toast('Elegí facturas de un solo cliente', 'err'); }
      else if (pc === 'emp') document.querySelectorAll('#pc-wrap [data-pc=fc][data-e="' + t.getAttribute('data-e') + '"]').forEach(function (x) { x.checked = t.checked; });
      if (pc) pcBarra();
    };
    el.onclick = async function (ev) {
      var b = ev.target.closest('[data-adm]'); if (!b) return;
      var a = b.getAttribute('data-adm'), id = b.getAttribute('data-id');
      if (a.indexOf('fa-') === 0) return accionFact(el, a, id);
      if (a === 'cb-manual') return abrirFactura({}, { manual: true, onSave: refrescar });
      if (a === 'cb-ia') return abrirFacturaIA({ onSave: refrescar });
      if (a === 'cb-fact') return abrirFactura({ item_id: id || '' }, { onSave: refrescar });
      if (a === 'fg-fact') return abrirFactura({ lineas: fgElegidas().map(function (x) { return { item_id: x.getAttribute('data-id'), periodo: x.getAttribute('data-per') }; }) }, { onSave: refrescar });
      if (a === 'aut-sop') { var so = A.d.sop.find(function (x) { return x.item_id === id; }); return so && autorizarSoporte({ id: id, titulo: so.titulo, monto: so.monto }, refrescar); }
      if (a === 'aj-ipc') return abrirAjusteIPC({ item_ids: [id], onSave: refrescar });
      if (a === 'cb-pago') return abrirPago({ item_id: id || '' }, { onSave: refrescar });
      if (a === 'gas-pago') return pagarGasto(id, refrescar);
      if (a === 'gas-aviso') return avisarPago(id);
      if (a === 'prov-con') return contactoProveedor(id, b.getAttribute('data-c') || '');
      if (a === 'prov-dias') {
        var dd = await pedir('Días para pagar a este proveedor cuando la factura no trae vencimiento. Vacío = 30.', A.provDias[id] != null ? String(A.provDias[id]) : '', 'Días para pagar');
        if (dd === null) return;
        dd = String(dd).trim();
        if (dd !== '' && !/^\d{1,3}$/.test(dd)) return toast('Tiene que ser un número de días', 'err');
        var rpd = await db().rpc('proveedor_dias_pago', { pid: id, dias: dd === '' ? null : Number(dd) });
        if (rpd.error) return toast(rpd.error.message, 'err');
        toast('Guardado', 'ok'); return provPintar();
      }
      if (a === 'gas-nuevo' || a === 'gas-edit' || a === 'gas-dup') return abrirGasto(a === 'gas-nuevo' ? null : id, a === 'gas-dup', refrescar);
      if (a === 'regla-nueva') return nuevaRegla({}, { onSave: refrescar });
      if (a === 'rec-ver') { A.recAbierto = !A.recAbierto; return pintar(el); }
      if (a === 'rec-crear') {
        var w = {};
        document.querySelectorAll('[data-rec-f]').forEach(function (f) {
          var it = f.getAttribute('data-rec-f'), t = document.querySelector('[data-rec-t="' + it + '"]');
          w[it] = { from: Number(f.value), to: Number(t && t.value) };
        });
        document.querySelectorAll('[data-rec-d]').forEach(function (d) { if (d.value) w['meet:' + d.getAttribute('data-rec-d')] = { due: d.value }; });
        if (!(await ask('Se crean ' + A.d.faltan.length + ' recordatorio(s).', 'Crear recordatorios', { ok: 'Crear' }))) return;
        var rr = await db().rpc('crear_recordatorios', { ventanas: w, solo_item: null });
        if (rr.error) return toast(rr.error.message, 'err');
        toast(rr.data.msg, 'ok'); A.recAbierto = false; return refrescar();
      }
      if (a === 'pc-reg') return abrirDeposito(refrescar);
      if (a === 'pc-uno') return abrirDeposito(refrescar, A.d.cobros.filter(function (c) { return String(c.id) === id; }));
      if (a === 'saldo-nuevo') return abrirOtroMonto(refrescar);
      if (a === 'saldo-anular') {
        var sx = A.d.saldoSoc.find(function (x) { return String(x.id) === id; }); if (!sx) return;
        if (!(await ask('¿Anular el saldo a favor de ' + fmt(sx.monto) + ' del ' + ff(sx.fecha) + '?\n\nDeja de descontarse de lo que le tenés que transferir.', 'Anular saldo', { ok: 'Anular' }))) return;
        var rs = await db().rpc('anular_saldo_socio', { p_id: sx.id });
        if (rs.error) return toast(rs.error.message, 'err');
        toast('Saldo anulado', 'ok'); return refrescar();
      }
      if (a === 'socio' || a === 'socio-todo') {
        var p = A.d.rep.filter(function (c) { return !c.hecho; });
        var lista = a === 'socio' ? [id] : p.map(function (c) { return c.id; });
        // Con saldo a favor, lo que se transfiere es la diferencia; el descuento lo aplica la base
        var toca = suma(p.filter(function (c) { return lista.indexOf(c.id) >= 0; }), 'socio'), usa = Math.max(0, Math.min(saldoSocio(), toca));
        var det = usa ? '\n\nLe corresponden ' + fmt(toca) + ' y se descuentan ' + fmt(usa) + ' del saldo a favor.' : '';
        if (a === 'socio-todo' && !(await ask('¿Marcar las ' + lista.length + ' como transferidas por ' + fmt(toca - usa) + '?' + det, 'Transferir a socio', { ok: 'Transferir a socio' }))) return;
        var fe = await pedir((usa && usa === toca ? '¿Con qué fecha queda transferido?' : '¿Qué día le transferiste' + (usa ? ' ' + fmt(toca - usa) : '') + '?') + (a === 'socio' ? det : ''), isoMas(0), 'Transferir a socio'); if (!fe) return;
        var r2 = await db().rpc('marcar_transferido_socio', { ids: lista, fecha: fe });
        if (r2.error) return toast(r2.error.message, 'err');
        toast(n(r2.data.marcados, 'marcada') + (r2.data.aviso === false ? ' · no se pudo comentar el aviso' : ''), r2.data.aviso === false ? 'inf' : 'ok'); return refrescar();
      }
      var al = alerta(id); if (!al) return;
      if (a === 'alt-ver') return verTarea(id, { onSave: refrescar });
      if (a === 'alt-hecha') return tareaHecha({ id: id, title: al.titulo, type: 'Administración' }, { onSave: refrescar });
      if (a === 'alt-posp') {
        var fp = await pedir('¿Para qué fecha la postergás?\n\n' + (al.titulo || ''), isoMas(30), 'Postergar'); if (!fp) return;
        var nota = (await pedir('¿Por qué? (queda registrado, opcional)', '', 'Postergar')) || '';
        var r3 = await db().rpc('posponer_alerta', { tid: id, fecha: fp, nota: nota });
        if (r3.error) return toast(r3.error.message, 'err');
        toast('Pospuesta al ' + ff(fp), 'ok'); return refrescar();
      }
    };
    if (pedido) await atenderPedido(pedido, refrescar);
  };
  // Desde una alerta de Hoy (09/12/2026): va a la subpantalla y abre la ventana o la sección pedida.
  // o.abrir: factura {item_id, empresa} · gasto · pago {id del gasto} · ipc {item_id} · sec {cob, fact}
  window.abrirEnAdmin = function (sub, o) {
    A.pedido = o; if (o.abrir === 'sec') A.abiertos[o.sec] = true;
    location.hash = '#/admin' + (sub ? '/' + sub : '');
  };
  async function atenderPedido(o, refrescar) {
    if (_montado !== 'admin') return;
    if (o.abrir === 'factura') return abrirFactura({ item_id: o.item_id || '', empresa: o.empresa || '' }, { onSave: refrescar });
    if (o.abrir === 'ipc') return abrirAjusteIPC({ item_ids: [o.item_id], alerta_id: o.alerta_id, onSave: refrescar });
    if (o.abrir === 'gasto') return abrirGasto(null, false, refrescar);
    if (o.abrir === 'pago') {
      if (!A.d.gastos.some(function (g) { return g.id === o.id; })) await refrescar();   // gasto cargado después de la última lectura
      return A.d.gastos.some(function (g) { return g.id === o.id; }) ? pagarGasto(o.id, refrescar) : toast('No encontré el gasto de esa alerta', 'err');
    }
    var d = document.querySelector('#vista details[data-sec="' + o.sec + '"]'); if (d) d.scrollIntoView({ block: 'start' });
  }
  // Del menú lateral: otra subpantalla, sin releer (Facturación se lee la primera vez que se abre)
  VISTAS.admin.irA = async function (s) {
    if (!s) s = 'dash';                         // tocar «Administración» = el Dashboard
    if (!SUBS.some(function (x) { return x[0] === s; })) return;
    var el = document.getElementById('vista');
    A.sub = s;
    if (s === 'arca') return arcaEntrar(el);
    if (!A.d || !el._admToggle) return VISTAS.admin(el);   // se entró directo a Facturar desde ARCA: falta leer lo demás
    if (s === 'fact' && !A.f) { el.innerHTML = '<div class="loading"><div class="spin"></div> Cargando Facturación…</div>'; await cargarFact(); }
    if (s === 'imp' && !A.imp) { el.innerHTML = '<div class="loading"><div class="spin"></div></div>'; await cargarImp(); }
    pintar(el); window.scrollTo(0, 0);
  };
  VISTAS.admin.precargar = cargar;
})();
