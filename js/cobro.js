/* ══════════════════════════════════════════════════════════════════════
   cobro.js · Nueva factura y Registrar pago (27/10/2026)
   ──────────────────────────────────────────────────────────────────────
     abrirFactura(ctx, opts)   la factura emitida (= Cargar factura del Apps Script)
     abrirFacturaIA(opts)      Carga con IA (09/12/2026): se sube el archivo, se lee y abre Nueva factura completa
                               para corregir. Carga manual = abrirFactura con opts.manual: el adjunto no se lee
     abrirPago(ctx, opts)      el cobro sin factura: «me pagó tanto» y listo
     abrirEditarCobro(cid, opts) el mismo modal con un cobro sin pagar, una sola línea (03/12/2026):
                               guarda con crm_giwa.editar_cobro; uno ya pagado no se edita
     abrirAjusteIPC(opts)      el modal «Ajuste por IPC» del Apps Script (_AjusteIPC), al final del archivo
       ctx  = { empresa, item_id }   empresa = nombre, como en las vistas de facturar
       opts = { onSave: fn() }
   Los dos guardan con crm_giwa.registrar_cobro (= addCobro / addCobroSplit):
   una fila por desarrollo con el mismo comprobante. Como en el modal anterior
   (Admin_Index · cfSplitRender, 05/11/2026): Cliente › Proyecto › Desarrollo por
   línea, con todos los desarrollos facturables, y se suman las líneas que hagan
   falta. Cada línea propone cuota, concepto y monto (cfSugerirFila), todo editable,
   avisa el ajuste por IPC y deja renovar el mantenimiento que corresponde.
   Arriba, la razón social y el CUIT.
   El PDF va a la carpeta de quien factura y el mail queda como borrador en
   Gmail, por el Apps Script (puente.js). 03/11/2026.
   ══════════════════════════════════════════════════════════════════════ */
/* ── Leer la factura adjunta (14/11/2026) · lo usan Nueva factura y Nuevo gasto ──
   leerFactura(archivo, cuitEmisor) → { datos, revisar[], cargada }
     Gemini lee desde la base (factura_leer_pedir) y acá se valida (CUIT, totales, CAE); lo que no
     se lee vuelve vacío y queda en «revisar». cargada = el comprobante ya existe.
   htmlLeido(L, extra) → la línea compacta de revisión. */
var FC_ACEPTA = '.pdf,application/pdf,image/png,image/jpeg,image/webp';
var FC_TXT = 'Arrastrá el PDF o la imagen de la factura acá o ';
function fcArchivoOk(f) { return !!f && (/\.(pdf|png|jpe?g|webp)$/i.test(f.name) || /^(application\/pdf|image\/(png|jpeg|webp))$/.test(f.type)); }
async function leerFactura(archivo, conEmisor) {
  if (archivo.size > 10 * 1024 * 1024) throw new Error('El archivo es muy grande (máximo 10 MB)');
  var mime = archivo.type || (/\.pdf$/i.test(archivo.name) ? 'application/pdf' : /\.png$/i.test(archivo.name) ? 'image/png' : 'image/jpeg');
  // Gemini desde la base (factura_leer_pedir, 02/12/2026): lee; acá se ordena y se valida
  var j = (await geminiBase('factura_leer_pedir', { b64: await _base64(archivo), mime: mime })).json || {};
  var L = fcValidar(j), d = L.datos, cargada = false;
  if (d.tipo && d.numero) {
    var c = await db().rpc('comprobante_cargado', { tipo: d.tipo, nro: d.numero, cuit_emisor: conEmisor ? d.emisor_cuit || null : null });
    cargada = !c.error && c.data === true;
  }
  return { datos: d, revisar: L.revisar, cargada: cargada };
}
// Lo que leyó Gemini, ordenado y validado (lo que hacía la función factura-leer): lo que falta o no cierra va a «revisar»
var FC_TIPOS = ['Factura A', 'Factura B', 'Factura C', 'Nota de crédito A', 'Nota de crédito B', 'Nota de crédito C',
  'Nota de débito A', 'Nota de débito B', 'Nota de débito C', 'Factura E', 'Recibo', 'Factura del exterior'];
function fcCuitOk(c) {
  if (!/^\d{11}$/.test(c)) return false;
  var p = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2], s = p.reduce(function (a, n, i) { return a + n * Number(c[i]); }, 0), v = 11 - (s % 11);
  return (v === 11 ? 0 : v === 10 ? 9 : v) === Number(c[10]);
}
function fcValidar(r) {
  var num = function (x) { return x === null || x === undefined || x === '' || isNaN(Number(x)) ? null : Math.round(Number(x) * 100) / 100; };
  var txt = function (x) { return x === null || x === undefined ? '' : String(x).trim(); }, iso = function (x) { return /^\d{4}-\d{2}-\d{2}$/.test(txt(x)) ? txt(x) : ''; };
  var d = {
    tipo: FC_TIPOS.filter(function (t) { return t.toLowerCase() === txt(r.tipo).toLowerCase(); })[0] || '', numero: txt(r.numero), fecha: iso(r.fecha),
    emisor_cuit: txt(r.emisor_cuit).replace(/\D/g, ''), emisor_razon_social: txt(r.emisor_razon_social), emisor_condicion_iva: txt(r.emisor_condicion_iva),
    receptor_cuit: txt(r.receptor_cuit).replace(/\D/g, ''), receptor_razon_social: txt(r.receptor_razon_social), receptor_condicion_iva: txt(r.receptor_condicion_iva),
    moneda: /usd|u\$s|d[oó]lar/i.test(txt(r.moneda)) ? 'USD' : /ars|\$|peso/i.test(txt(r.moneda)) ? 'ARS' : '',
    neto_gravado: num(r.neto_gravado), no_gravado: num(r.no_gravado),
    iva: (Array.isArray(r.iva) ? r.iva : []).map(function (x) { return { alicuota: num(x.alicuota), base: num(x.base), monto: num(x.monto) }; }).filter(function (x) { return x.monto !== null; }),
    otros: (Array.isArray(r.otros) ? r.otros : []).map(function (x) { return { concepto: txt(x.concepto), monto: num(x.monto) }; }).filter(function (x) { return x.monto !== null && x.monto !== 0; }),
    total: num(r.total), cae: txt(r.cae).replace(/\D/g, ''), cae_vto: iso(r.cae_vto), vence_pago: iso(r.vence_pago), detalle: txt(r.detalle).slice(0, 300), exterior: false };
  // Del exterior: sin CUIT argentino del emisor; no se le piden CUIT, CAE ni receptor
  d.exterior = d.tipo === 'Factura del exterior' || d.tipo === 'Factura E' || (!d.emisor_cuit && !d.cae && !!d.emisor_razon_social);
  if (d.exterior && !d.tipo) d.tipo = 'Factura del exterior';
  var rev = [], nombres = { tipo: 'tipo', numero: 'número', fecha: 'fecha', emisor_cuit: 'CUIT del emisor', emisor_razon_social: 'razón social del emisor',
    receptor_cuit: 'CUIT del receptor', receptor_razon_social: 'razón social del receptor', moneda: 'moneda', total: 'total', cae: 'CAE', cae_vto: 'vencimiento del CAE' };
  var faltan = Object.keys(nombres).filter(function (k) { return !/^recibo$/i.test(d.tipo) || !/^cae/.test(k); })
    .filter(function (k) { return !d.exterior || !/^(cae|emisor_cuit|receptor_)/.test(k); }).filter(function (k) { return d[k] === '' || d[k] === null; });
  if (faltan.length) rev.push('No se pudo leer: ' + faltan.map(function (k) { return nombres[k]; }).join(', '));
  if (d.emisor_cuit && !fcCuitOk(d.emisor_cuit)) rev.push('El CUIT del emisor no es válido');
  if (d.receptor_cuit && !fcCuitOk(d.receptor_cuit)) rev.push('El CUIT del receptor no es válido');
  if (d.total !== null && d.total <= 0) rev.push('El total tiene que ser mayor a cero');
  var iva = d.iva.reduce(function (a, x) { return a + (x.monto || 0); }, 0), otros = d.otros.reduce(function (a, x) { return a + (x.monto || 0); }, 0);
  if (d.total !== null && d.neto_gravado !== null && (iva || otros || d.no_gravado)) {
    var s = d.neto_gravado + (d.no_gravado || 0) + iva + otros;
    if (Math.abs(s - d.total) > 1) rev.push('Neto + IVA + otros impuestos (' + s.toFixed(2) + ') no da el total (' + d.total.toFixed(2) + ')');
  }
  if (/ C$/.test(d.tipo) && iva > 0) rev.push('Un comprobante C no discrimina IVA');
  if (d.cae && d.cae.length !== 14) rev.push('El CAE tiene que tener 14 dígitos');
  return { datos: d, revisar: rev };
}
function htmlLeido(L, extra) {
  var d = L.datos, M = d.moneda || 'ARS', n = function (x) { return '<span class="ui-num">' + esc(x) + '</span>'; };
  var partes = [esc(d.tipo || 'Comprobante') + (d.numero ? ' ' + n(d.numero) : ''), d.fecha ? n(ff(d.fecha)) : '',
    d.neto_gravado ? 'Neto ' + n(fmt(d.neto_gravado, M)) : '',
    (d.iva || []).map(function (i) { return 'IVA ' + n(String(i.alicuota).replace('.', ',') + ' %') + ' ' + n(fmt(i.monto, M)); }).join(' · '),
    (d.otros || []).length ? 'Otros ' + n(fmt(d.otros.reduce(function (a, o) { return a + o.monto; }, 0), M)) : '',
    d.total ? 'Total ' + n(fmt(d.total, M)) : '', d.vence_pago ? 'Vence el pago ' + n(ff(d.vence_pago)) : '', d.cae ? 'CAE ' + n(d.cae) + (d.cae_vto ? ' vence ' + n(ff(d.cae_vto)) : '') : ''].filter(Boolean);
  var rev = L.revisar.concat(extra || []);
  return '<div class="u-s11">Leído: ' + partes.join(' · ') + '</div>' +
    (L.cargada ? '<div class="u-s11 ui-p-error">Este comprobante ya está cargado: no se puede guardar de nuevo.</div>' : '') +
    (rev.length ? '<div class="u-s11 ui-p-pendiente">Revisar: ' + rev.map(esc).join(' · ') + '</div>' : '');
}
window.leerFactura = leerFactura; window.htmlLeido = htmlLeido;

(function () {
  var C = { modo: 'factura', lin: [], ed: { proy: '', item: '', concepto: '', cuota: 1, monto: 0, ren: false }, devs: {}, proys: [], mens: {}, sal: {}, pend: {}, cob: {}, ipc: {}, onSave: null, rs: [], archivo: null, emp: {}, tc: 0, leido: null, ia: false, manual: false };
  function $(id) { return document.getElementById(id); }
  function v(id) { return String(($(id) || {}).value || '').trim(); }

  var HTML =
    '<div class="mo" id="m-cobro"><div class="md">' +
      '<div class="mh"><span class="mt2" id="cb-tit">Nueva factura</span><button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-cobro">' + ico('cerrar') + '</button></div>' +
      '<div class="mb2">' +
        '<div class="fg"><label class="fl ft-lbl" for="cb-emp">Cliente <span class="req">*</span></label><select class="fc" id="cb-emp"></select></div>' +
        '<div class="g3" id="cb-fc"><div class="fg"><label class="fl ft-lbl" for="cb-tipo">Tipo</label><select class="fc" id="cb-tipo">' +
            ['Factura C', 'Factura A', 'Factura B', 'Nota de crédito C', 'Recibo'].map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></div>' +
          '<div class="fg"><label class="fl ft-lbl" for="cb-nro">Número <span class="req">*</span></label><input class="fc" id="cb-nro" placeholder="0001-00000001"></div>' +
          '<div class="fg"><label class="fl ft-lbl" for="cb-fecha">Fecha de la factura</label><input class="fc" type="date" id="cb-fecha"></div></div>' +
        '<div class="fg" id="cb-rs"></div>' +
        '<div class="fg cb-arca" id="cb-arca" hidden></div>' +
        '<div class="cb-lin cb-lin-h"><span>Proyecto <span class="req">*</span></span><span>Desarrollo <span class="req">*</span></span><span class="u-tr">Cuota</span><span class="u-tr">Monto</span><span></span></div>' +
        '<div id="cb-filas"></div>' +
        '<div class="g3"><div class="fg"><label class="fl ft-lbl" for="cb-mon">Moneda</label><select class="fc" id="cb-mon"><option>ARS</option><option>USD</option></select></div>' +
          '<div class="fg" id="cb-dep-w"><label class="fl ft-lbl" for="cb-dep" id="cb-dep-l">Fecha del pago</label><input class="fc" type="date" id="cb-dep"></div>' +
          '<div class="fg"><span class="fl ft-lbl">Total</span><div class="m cb-total" id="cb-total">—</div><div class="ui-num ui-p-usd u-s11" id="cb-usd"></div></div></div>' +
        '<div class="fg" id="cb-forma-w" hidden><label class="fl ft-lbl" for="cb-forma">Forma de pago</label><select class="fc" id="cb-forma"><option>Transferencia</option><option>Efectivo</option></select></div>' +
        '<div class="cb-adj" id="cb-adj"><input type="file" id="cb-file" class="ui-arch-inp" accept="' + FC_ACEPTA + '" hidden><span id="cb-adj-t">' + FC_TXT + '</span>' +
          '<button type="button" class="ui-lnk ui-azul" id="cb-adj-b">elegí el archivo</button></div>' +
        '<div class="u-mb12" id="cb-leido" hidden></div>' +
        '<div class="ft-info" id="cb-info"></div>' +
      '</div>' +
      '<div class="mf"><button class="btn bg" data-cerrar="m-cobro">Cancelar</button><button class="btn bg" id="cb-otra">Guardar y cargar otra</button><button class="btn bp" id="cb-ok">Guardar</button></div>' +
    '</div></div>';

  document.addEventListener('DOMContentLoaded', function () {
    var d = document.createElement('div'); d.innerHTML = HTML;
    while (d.firstChild) document.body.appendChild(d.firstChild);
    $('cb-emp').onchange = function () { C.lin = []; C.ed = nueva(); pintarRs(); pintarFilas(); };
    $('cb-filas').addEventListener('change', cambioLinea);
    $('cb-filas').addEventListener('input', tipeoLinea);
    $('cb-filas').addEventListener('click', clicLinea);
    $('cb-mon').onchange = total;
    $('cb-tipo').onchange = relistar;
    $('cb-rs').addEventListener('change', pintarArca);
    $('cb-arca').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-copiar]'); if (!b) return;
      navigator.clipboard.writeText(b.getAttribute('data-copiar')).then(function () { toast('Copiado'); }, function () { toast('No se pudo copiar', 'err'); });
    });
    $('cb-ok').onclick = function () { guardar(false); };
    $('cb-otra').onclick = function () { guardar(true); };
    var z = $('cb-adj');
    $('cb-adj-b').onclick = function () { $('cb-file').click(); };
    $('cb-file').onchange = function () { elegirPdf(this.files[0]); };
    z.addEventListener('dragover', function (e) { e.preventDefault(); z.classList.add('on'); });
    z.addEventListener('dragleave', function () { z.classList.remove('on'); });
    z.addEventListener('drop', function (e) { e.preventDefault(); z.classList.remove('on'); elegirPdf(e.dataTransfer.files[0]); });
  });

  async function cargar() {
    var r = await Promise.all([
      db().from('v_desarrollos_plata').select('id,proyecto_id,titulo,estado_id,es_facturable,es_rechazado,es_mantenimiento,total_ars,cuota,cuotas,duracion_cuotas,facturado,cuotas_facturadas,saldo'),
      db().from('v_facturar_mensuales').select('item_id,monto,periodo'),
      db().from('empresas').select('id,nombre').order('nombre'),
      db().from('razones_sociales').select('*').order('por_defecto', { ascending: false }),
      db().from('cobros').select('desarrollo_id,cuota_nro,concepto_fc,monto_ars,creado'),
      db().from('proyectos').select('id,nombre,empresa_id').order('nombre'),
      db().from('v_ajustes_ipc').select('item_id,pct,cuota_sugerida'),
      db().from('v_tipo_cambio_hoy').select('valor').maybeSingle(),
      db().from('v_facturar_saldos').select('item_id'),
      db().from('v_cobros_plata').select('desarrollo_id').gt('monto', 0).is('deposito_fecha', null).is('transf_fecha', null).eq('anulado', false)
    ]);
    var err = r.find(function (x) { return x.error; }); if (err) throw new Error(err.error.message);
    C.devs = {}; r[0].data.forEach(function (d) { C.devs[d.id] = d; });
    C.mens = {}; r[1].data.forEach(function (m) { if (!C.mens[m.item_id]) C.mens[m.item_id] = m; });
    C.emp = {}; r[2].data.forEach(function (e) { if (!/^giwa/i.test(e.nombre || '')) C.emp[e.nombre] = e.id; });
    C.rs = r[3].data; C.proys = r[5].data; C.tc = Number((r[7].data || {}).valor) || 0;
    C.cob = {}; r[4].data.forEach(function (c) {
      if (!c.desarrollo_id) return; var x = C.cob[c.desarrollo_id] = C.cob[c.desarrollo_id] || { max: 0, ultimo: 0, f: '' };
      x.max = Math.max(x.max, Number(c.cuota_nro) || 0);
      if (String(c.creado) > x.f && Number(c.monto_ars) > 0) { x.f = String(c.creado); x.ultimo = Number(c.monto_ars); }
    });
    C.sal = {}; r[8].data.forEach(function (s) { C.sal[s.item_id] = true; });
    C.pend = {}; r[9].data.forEach(function (c) { if (c.desarrollo_id) C.pend[c.desarrollo_id] = true; });
    C.ipc = {}; r[6].data.forEach(function (i) { C.ipc[i.item_id] = i; });
  }
  // ── Cliente › Proyecto › Desarrollo ──
  function nueva() { return { proy: '', item: '', concepto: '', cuota: 1, monto: 0, ren: false }; }
  // Renovar: abono en curso o finalizado al que le quedan 2 cuotas o menos (_puedeRenovar)
  function renovable(d) {
    var dur = Number(d.cuotas) || 0, can = _canonSol(d.estado_id);
    return !!d.es_mantenimiento && dur > 0 && dur - (Number(d.cuotas_facturadas) || 0) <= 2 && (can === 'curso' || can === 'finalizada');
  }
  // Nueva factura (09/12/2026): sólo lo que tiene algo pendiente: saldo a facturar, abono vigente o factura sin cobrar.
  // Así quedan afuera prospectos, rechazados y lo 100 % cobrado. La nota de crédito también ve lo ya facturado.
  function esNC() { return /nota de cr/i.test(v('cb-tipo')); }
  function vigente(d) {
    var can = _canonSol(d.estado_id);
    if (d.es_rechazado || can === 'rechazada') return false;
    if (esNC()) return Number(d.facturado) > 0;
    return !!d.es_facturable && (!!C.pend[d.id] || (d.es_mantenimiento ? can === 'curso' || can !== 'finalizada' && !!C.mens[d.id] : !!C.sal[d.id]));
  }
  function proyectosDe(emp) { return C.proys.filter(function (p) { return p.empresa_id === emp && (C.modo !== 'factura' || desarrollosDe(p.id).length > 0); }); }
  // Los clientes del desplegable; si el elegido ya no tiene nada para mostrar, se vacía
  function pintarEmps(sel) {
    var L = Object.keys(C.emp).filter(function (e) { return C.modo !== 'factura' || proyectosDe(C.emp[e]).length > 0; }).sort(function (a, b) { return a.localeCompare(b, 'es'); });
    $('cb-emp').innerHTML = '<option value="">— Elegí el cliente —</option>' + L.map(function (e) { return '<option' + (e === sel ? ' selected' : '') + '>' + esc(e) + '</option>'; }).join('');
    return L.indexOf(sel) >= 0;
  }
  // Cambió el tipo o se guardó: se rehacen las listas y se conserva lo elegido que siga disponible
  function relistar() {
    if (C.modo !== 'factura') return;
    var ok = function (l) { return !l.item || desarrollosDe(l.proy).some(function (d) { return d.id === l.item; }); };
    if (!pintarEmps(v('cb-emp'))) { C.lin = []; C.ed = nueva(); }
    C.lin = C.lin.filter(ok);
    if (!ok(C.ed) || C.ed.proy && !desarrollosDe(C.ed.proy).length) C.ed = nueva();
    pintarRs(); pintarFilas();
  }
  // Los desarrollos facturables del proyecto («en cuanto inicio el desarrollo puedo cobrar»: Aprobado no entra)
  function desarrollosDe(proy) { return Object.keys(C.devs).map(function (k) { return C.devs[k]; }).filter(function (d) { return d.proyecto_id === proy && (d.id === C.fijo || (C.modo === 'factura' ? vigente(d) : !d.es_rechazado && (d.es_facturable || renovable(d)))); }); }
  function sugerir(l) {
    var d = C.devs[l.item], m = C.mens[l.item], cob = C.cob[l.item] || { max: 0, ultimo: 0 }; if (!d) return;
    var cuota = Number(d.cuota) || 0, saldo = Math.max(0, Number(d.saldo) || 0), cuotas = Number(d.cuotas) || 0;
    l.cuota = cob.max + 1 + C.lin.filter(function (x) { return x.item === l.item; }).length;   // ya agregado en la lista: la cuota siguiente
    l.monto = m ? Number(m.monto) || 0 : cuota > 0 ? cuota : saldo > 0 ? saldo : cob.ultimo;   // la cuota, si no el saldo, si no lo último
    l.concepto = (d.es_mantenimiento ? (/^MMR\b/.test(d.titulo || '') ? d.titulo : 'MMR de ' + d.titulo) + (m && m.periodo ? ' — ' + m.periodo : '')   /* «MMR de …» (20/11/2026) */ : 'Desarrollo — ' + d.titulo) + (cuotas > 1 ? ' · cuota ' + l.cuota + ' de ' + cuotas : '');
    if (C.leido && C.leido.datos.total > 0 && !C.lin.length) l.monto = C.leido.datos.total;   // el primer concepto: el total leído
  }
  function opcion(val, txt, sel) { return '<option value="' + esc(val) + '"' + (val === sel ? ' selected' : '') + '>' + esc(txt) + '</option>'; }
  function pintarFilas() {
    var id = C.emp[v('cb-emp')], ps = proyectosDe(id);
    if (!id) { $('cb-filas').innerHTML = '<div class="ui-nota-t u-mb6">Elegí el cliente.</div>'; total(); return; }
    // Fila de carga (C.ed): se elige, se ve el monto y se agrega a la lista de abajo (19/11/2026)
    var l = C.ed, sols = l.proy ? desarrollosDe(l.proy) : [], d = C.devs[l.item], ipc = C.ipc[l.item];
    var datos = !d ? '' : '<span>Contratado <span class="ui-num">' + fmt(Number(d.total_ars) || 0) + '</span></span><span>Facturado <span class="ui-num">' + fmt(Number(d.facturado) || 0) + '</span></span>' +
      '<span>Saldo <span class="ui-num">' + fmt(Math.max(0, Number(d.saldo) || 0)) + '</span></span>' + (C.modo !== 'editar' && renovable(d) ? '<button type="button" class="ui-lnk ui-azul" data-acc="ren">Renovar mantenimiento</button>' : '');
    var tot = C.lin.reduce(function (a, x) { return a + x.monto; }, 0);
    $('cb-filas').innerHTML = '<div class="cb-ed"><div class="cb-lin">' +
        '<select class="fc" data-c="proy" aria-label="Proyecto"><option value="">— Proyecto —</option>' + ps.map(function (p) { return opcion(p.id, p.nombre || p.id, l.proy); }).join('') + '</select>' +
        '<select class="fc" data-c="item" aria-label="Desarrollo"' + (l.proy ? '' : ' disabled') + '><option value="">' + (l.proy && !sols.length ? '— Ninguno arrancó todavía —' : '— Desarrollo —') + '</option>' + sols.map(function (x) { return opcion(x.id, x.titulo || x.id, l.item); }).join('') + '</select>' +
        '<input class="fc u-tr ui-num" type="number" min="1" data-c="cuota" value="' + esc(l.cuota) + '" aria-label="Número de cuota">' +
        '<input class="fc u-tr ui-num" type="number" min="0" data-monto data-c="monto" value="' + (l.monto || '') + '" aria-label="Monto">' +
        (C.modo === 'editar' ? '<span></span>' : '<button type="button" class="btn bg sm" data-acc="agregar">Agregar</button>') +
      '</div>' +
      (d ? '<input class="fc u-mb6" data-c="concepto" value="' + esc(l.concepto) + '" aria-label="Concepto" placeholder="Concepto">' : '') +
      (datos ? '<div class="cb-sub">' + datos + '</div>' : '') +
      (ipc && C.modo !== 'editar' ? '<div class="cb-sub ui-p-pendiente">Corresponde ajuste por IPC: <span class="ui-num">' + String(ipc.pct).replace('.', ',') + ' %</span> · cuota sugerida <span class="ui-num">' + fmt(ipc.cuota_sugerida) + '</span></div>' : '') +
      (l.ren && d ? '<div class="cb-sub cb-ren"><label class="fl" for="cb-ren-d">Meses</label><input class="fc u-tr ui-num" type="number" min="1" id="cb-ren-d" value="' + (Number(d.cuotas) || 12) + '">' +
        '<label class="fl" for="cb-ren-c">Cuota</label><input class="fc u-tr ui-num" type="number" min="0" data-monto id="cb-ren-c" value="' + Math.round((ipc && ipc.cuota_sugerida) || d.cuota || 0) + '">' +
        '<button type="button" class="ui-btn ui-p" data-acc="ren-ok">Renovar</button></div>' : '') +
      '</div>' +
      // Lista de lo agregado: el concepto entero, la cuota, el monto y el total que se va sumando
      (C.lin.length ? '<div class="cb-lista">' + C.lin.map(function (x, i) {
        return '<div class="ui-linea"><span class="cb-lista-c">' + esc(x.concepto || (C.devs[x.item] || {}).titulo || '—') + '</span>' +
          '<span class="ui-num u-nw">cuota ' + esc(x.cuota) + '</span><span class="ui-num u-nw cb-lista-m">' + fmt(x.monto, v('cb-mon')) + '</span>' +
          '<button type="button" class="ui-ib" data-acc="quitar" data-l="' + i + '" data-tip="Quitar" aria-label="Quitar">' + ico('cerrar') + '</button></div>';
      }).join('') + '<div class="ui-linea cb-lista-t"><span class="cb-lista-c">Total</span><span class="ui-num u-nw cb-lista-m">' + fmt(tot, v('cb-mon')) + '</span><span class="cb-arca-b"></span></div></div>' : '');
    total();
  }
  function cambioLinea(ev) {
    if (!ev.target.closest('.cb-ed')) return;
    var l = C.ed, c = ev.target.getAttribute('data-c');
    if (c === 'proy') { l.proy = ev.target.value; l.item = ''; l.concepto = ''; l.monto = 0; l.cuota = 1; l.ren = false; var s = desarrollosDe(l.proy); if (s.length === 1) { l.item = s[0].id; sugerir(l); } return pintarFilas(); }
    if (c === 'item') { l.item = ev.target.value; l.concepto = ''; l.monto = 0; l.cuota = 1; l.ren = false; sugerir(l); return pintarFilas(); }
  }
  function tipeoLinea(ev) {
    if (!ev.target.closest('.cb-ed')) return;
    var l = C.ed, c = ev.target.getAttribute('data-c');
    if (c === 'concepto') l.concepto = ev.target.value;
    if (c === 'cuota') l.cuota = Number(ev.target.value) || 1;
    if (c === 'monto') { l.monto = Number(ev.target.value) || 0; if (C.ia) total(); }
  }
  async function clicLinea(ev) {
    var b = ev.target.closest('[data-acc]'); if (!b) return;
    var a = b.getAttribute('data-acc'), l = C.ed;
    if (a === 'quitar') { C.lin.splice(+b.getAttribute('data-l'), 1); return pintarFilas(); }
    if (a === 'agregar') {
      if (!l.item || !(l.monto > 0)) return toast('Elegí el proyecto, el desarrollo y poné el monto', 'err');
      C.lin.push({ proy: l.proy, item: l.item, concepto: l.concepto.trim(), cuota: l.cuota, monto: l.monto }); C.ed = nueva(); return pintarFilas();
    }
    if (a === 'ren') { l.ren = !l.ren; return pintarFilas(); }
    if (a === 'ren-ok') {
      var dur = Number($('cb-ren-d').value) || 0, cu = Number($('cb-ren-c').value) || 0, d = C.devs[l.item];
      if (!(dur > 0) || !(cu > 0)) return toast('Poné los meses y la cuota', 'err');
      if (!(await ask('Se crea la línea nueva de «' + d.titulo + '»: ' + dur + ' meses, cuota ' + fmt(cu) + '. La actual queda finalizada, con sus cobros.', 'Renovar mantenimiento', { ok: 'Renovar' }))) return;
      b.disabled = true;
      var r = await db().rpc('renovar_mantenimiento', { did: l.item, duracion: dur, cuota_nueva: cu });
      if (r.error) { b.disabled = false; return toast(r.error.message, 'err'); }
      await cargar(); if (C.modo === 'factura') C.fijo = r.data.id; l.item = r.data.id; l.ren = false; sugerir(l); pintarFilas();
      toast('Renovado: nueva línea ' + r.data.id, 'ok'); if (C.onSave) C.onSave();
    }
  }
  // Razón social y CUIT a los que se factura; si el cliente tiene varias, se elige
  function razones() { var id = C.emp[v('cb-emp')]; return C.rs.filter(function (x) { return x.empresa_id === id; }); }
  function razonSel() { var L = razones(), s = $('cb-razon'); return L[s ? Number(s.value) || 0 : 0] || null; }
  function pintarRs() {
    var L = razones(), box = $('cb-rs');
    if (!v('cb-emp')) { box.innerHTML = ''; return; }
    box.innerHTML = !L.length ? '<div class="ui-p-pendiente u-s11">Este cliente no tiene razón social cargada.</div>' :
      L.length === 1 ? '' :   // con una sola, la razón social y el CUIT se ven en Datos para facturar en ARCA
      '<label class="fl ft-lbl" for="cb-razon">Se factura a</label><select class="fc" id="cb-razon">' + L.map(function (x, i) { return '<option value="' + i + '">' + esc(x.nombre) + ' · CUIT ' + esc(x.cuit || '—') + '</option>'; }).join('') + '</select>';
    pintarArca();
  }
  // Datos para facturar en ARCA (18/11/2026): lo que se copia en Comprobantes en línea, con un botón por dato
  var ARCA_URL = 'https://auth.afip.gob.ar/contribuyente_/login.xhtml';
  function pintarArca() {
    var box = $('cb-arca'), rs = razonSel(); if (!box) return;
    box.hidden = C.modo === 'pago' || C.ia || !v('cb-emp') || !rs;   // con IA la factura ya está emitida
    if (box.hidden) { box.innerHTML = ''; return; }
    var P = partes(), t = P.reduce(function (a, p) { return a + p.monto; }, 0);
    var fila = function (lbl, val, num) {
      return '<div class="ui-linea"><span class="cb-arca-l">' + lbl + '</span><span class="ui-f1' + (num ? ' ui-num' : '') + '">' + esc(val || '—') + '</span>' +
        (val ? '<button type="button" class="ui-ib" data-copiar="' + esc(val) + '" data-tip="Copiar" aria-label="Copiar ' + lbl + '">' + ico('lista') + '</button>' : '<span class="cb-arca-b"></span>') + '</div>';
    };
    box.innerHTML = '<div class="cb-arca-h"><span class="fl ft-lbl">Datos para facturar en ARCA</span><a class="ui-lnk ui-azul" href="' + ARCA_URL + '" target="_blank" rel="noopener">Abrir ARCA</a></div>' +
      fila('Razón social', rs.nombre) + fila('CUIT', String(rs.cuit || '').replace(/\D/g, ''), true) + fila('Condición fiscal', rs.condicion_fiscal) + fila('Domicilio', rs.direccion) +
      fila('Concepto', P.map(function (p) { return p.concepto; }).filter(Boolean).join(' / ')) +
      fila('Importe', t ? t.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }) : '', true);
  }
  async function elegirPdf(f) {
    if (!f) return;
    if (!fcArchivoOk(f)) return toast('Tiene que ser un PDF o una imagen (JPG, PNG)', 'err');
    C.archivo = f; $('cb-adj-t').textContent = f.name + ' · '; $('cb-adj-b').textContent = 'cambiar';
    if (C.manual) return;   // Carga manual: se adjunta, no se lee
    C.leido = null; $('cb-leido').hidden = false; $('cb-leido').innerHTML = '<div class="u-s11-mt">Leyendo la factura…</div>';
    try { aplicarLeido(await leerFactura(f, false)); }
    catch (e) { $('cb-leido').innerHTML = '<div class="u-s11 ui-p-pendiente">' + esc(e.message) + ' · completá los datos a mano.</div>'; }
  }
  // Con IA, el desarrollo se propone si es el único con algo a facturar o el único con ese importe; si no, se elige a mano
  function proponerLinea(total) {
    var id = C.emp[v('cb-emp')], L = [];
    C.proys.filter(function (p) { return p.empresa_id === id; }).forEach(function (p) { L = L.concat(desarrollosDe(p.id)); });
    L = L.filter(function (d) { return d.es_mantenimiento ? !!C.mens[d.id] : Number(d.saldo) > 1; });
    if (L.length > 1) L = L.filter(function (d) {
      var m = d.es_mantenimiento ? C.mens[d.id].monto : Number(d.cuota) || d.saldo; return total > 0 && Math.abs(Number(m) - total) <= 1;
    });
    if (L.length !== 1) return;
    C.ed.proy = L[0].proyecto_id; C.ed.item = L[0].id; sugerir(C.ed);
  }
  // Lo leído completa el modal; el cliente sale del CUIT del receptor (razones_sociales)
  function aplicarLeido(L) {
    var d = L.datos, extra = [];
    C.leido = L;
    if (d.tipo) {
      if (![].some.call($('cb-tipo').options, function (o) { return o.value === d.tipo; })) $('cb-tipo').insertAdjacentHTML('beforeend', '<option>' + esc(d.tipo) + '</option>');
      $('cb-tipo').value = d.tipo; relistar();
    }
    if (d.numero) $('cb-nro').value = d.numero;
    if (d.fecha) $('cb-fecha').value = d.fecha;
    if (d.moneda) $('cb-mon').value = d.moneda;
    var rz = d.receptor_cuit ? C.rs.filter(function (x) { return String(x.cuit || '').replace(/\D/g, '') === d.receptor_cuit; })[0] : null;
    if (!rz && C.ia && d.receptor_razon_social) {   // el CUIT no coincide: la razón social exacta, si hay una sola
      var nom = function (s) { return _normEst(s).replace(/[^a-z0-9]/g, ''); }, R = C.rs.filter(function (x) { return nom(x.nombre) === nom(d.receptor_razon_social); });
      if (R.length === 1) { rz = R[0]; if (d.receptor_cuit) extra.push('El CUIT de la factura (' + d.receptor_cuit + ') no es el cargado en ' + rz.nombre + ' (' + (rz.cuit || 'vacío') + ')'); }
    }
    var emp = rz && Object.keys(C.emp).find(function (e) { return C.emp[e] === rz.empresa_id; });
    if (emp && ![].some.call($('cb-emp').options, function (o) { return o.value === emp; })) {
      extra.push(emp + ' no tiene nada pendiente de facturar ni de cobrar: revisá el estado o el saldo del proyecto');
    } else if (emp) {
      $('cb-emp').value = emp; C.lin = []; C.ed = nueva(); pintarRs();
      var i = razones().indexOf(rz); if ($('cb-razon') && i >= 0) $('cb-razon').value = String(i);
      if (C.ia && !/nota de cr/i.test(d.tipo)) proponerLinea(d.total);
    } else if (d.receptor_cuit) extra.push('El receptor (CUIT ' + d.receptor_cuit + ') no es un cliente cargado: si es de un proveedor, va en Gastos');
    C.leido.extra = extra;
    pintarFilas();
    $('cb-leido').innerHTML = (C.ia && (d.receptor_razon_social || d.receptor_cuit) ? '<div class="u-s11">A nombre de ' + esc(d.receptor_razon_social || '—') + (d.receptor_cuit ? ' · CUIT <span class="ui-num">' + esc(d.receptor_cuit) + '</span>' : '') + '</div>' : '') + htmlLeido(L, extra);
  }
  // Lo que no cierra entre lo leído y lo que se va a guardar
  function inconsistencias() {
    var L = C.leido; if (!L) return [];
    var d = L.datos, t = partes().reduce(function (a, p) { return a + p.monto; }, 0), out = L.revisar.concat(L.extra || []);
    if (d.total > 0 && Math.abs(t - d.total) > 1) out.push('Las líneas suman ' + fmt(t, v('cb-mon')) + ' y la factura dice ' + fmt(d.total, d.moneda || v('cb-mon')));
    if (d.moneda && d.moneda !== v('cb-mon')) out.push('La factura está en ' + d.moneda + ' y se guarda en ' + v('cb-mon'));
    return out;
  }
  // Con IA, la línea propuesta vale sin «Agregar» mientras la lista esté vacía
  function partes() {
    return (C.modo === 'editar' || C.ia && !C.lin.length ? [C.ed] : C.lin).filter(function (l) { return l.monto > 0 && l.item; }).map(function (l) {
      return { proy_id: l.proy, item_id: l.item, monto: l.monto, cuota_nro: l.cuota, concepto: l.concepto.trim() };
    });
  }
  function total() {
    var t = partes().reduce(function (a, p) { return a + p.monto; }, 0);
    $('cb-total').textContent = t ? fmt(t, v('cb-mon')) : '—';
    $('cb-usd').textContent = t && C.tc && v('cb-mon') !== 'USD' ? '= ' + fmt(t / C.tc, 'USD') : '';
    pintarArca();
  }

  async function abrir(modo, ctx, opts) {
    C.modo = modo; C.onSave = (opts || {}).onSave || null; C.ia = !!(opts || {}).ia; C.manual = !!(opts || {}).manual; ctx = ctx || {};
    try {
      await cargar();
      var emps = Object.keys(C.emp), d0 = C.devs[ctx.item_id], p0 = d0 && C.proys.find(function (p) { return p.id === d0.proyecto_id; });
      var e0 = ctx.empresa || (p0 && emps.find(function (e) { return C.emp[e] === p0.empresa_id; })) || '';
      C.lin = []; C.ed = nueva(); C.fijo = d0 && modo === 'factura' ? d0.id : ''; C.cid = '';   // lo que se abrió desde su línea siempre está
      if (d0) { C.ed.proy = d0.proyecto_id; C.ed.item = d0.id; sugerir(C.ed); }
      var pago = modo === 'pago', ed = modo === 'editar';
      $('cb-tit').textContent = pago ? 'Registrar pago' : ed ? 'Editar factura' : C.ia ? 'Nueva factura · revisá y corregí' : 'Nueva factura';
      $('cb-fc').hidden = pago; $('cb-adj').hidden = pago; $('cb-forma-w').hidden = !pago; $('cb-otra').hidden = pago || ed;
      C.archivo = null; $('cb-file').value = ''; $('cb-adj-t').textContent = FC_TXT; $('cb-adj-b').textContent = 'elegí el archivo';
      C.leido = null; $('cb-leido').hidden = true; $('cb-leido').innerHTML = '';
      // Nueva factura sin fecha de depósito: el pago se registra después, con Registrar pago (12/11/2026)
      $('cb-dep-w').hidden = !pago; $('cb-dep-l').innerHTML = 'Fecha del pago <span class="req">*</span>';
      $('cb-nro').value = ''; $('cb-tipo').value = 'Factura C'; $('cb-mon').value = 'ARS'; pintarEmps(e0);
      $('cb-fecha').value = C.ia ? '' : isoMas(0); $('cb-dep').value = pago ? isoMas(0) : '';
      $('cb-info').textContent = pago ? 'Queda como cobro sin comprobante, con el pago ya registrado. La factura se puede cargar después.'
                                      : '';
      if (ed) editarCargar(ctx.c);
      pintarRs(); pintarFilas();
      if (ed) { var ir = razones().findIndex(function (x) { return x.nombre === ctx.c.razon_social_fc; }); if ($('cb-razon') && ir >= 0) { $('cb-razon').value = String(ir); pintarArca(); } }
      if (!pago && !ed && !C.ia) proxNro();   // con IA, lo que no se leyó queda vacío
      openM('m-cobro');
      return true;
    } catch (e) { toast('No se pudo abrir: ' + e.message, 'err'); }
  }
  // Número sugerido (16/11/2026): la última Factura de quien factura + 1, en su punto de venta (0005-00000050)
  async function proxNro() {
    var yo = (CRM_USUARIO && CRM_USUARIO.mail) || ''; if (!yo) return;
    var r = await db().from('v_cobros').select('nro_factura,fecha_comp').eq('factura_owner', yo).ilike('tipo_comp', 'Factura%').order('fecha_comp', { ascending: false }).limit(60);
    var pv = '', max = 0;
    (r.data || []).forEach(function (c) { var m = String(c.nro_factura || '').match(/^(\d+)-(\d+)$/); if (!m) return; if (!pv) pv = m[1]; if (Number(m[1]) === Number(pv)) max = Math.max(max, Number(m[2])); });
    var inp = $('cb-nro'); if (!pv || !inp || inp.value) return;
    inp.value = String(Number(pv)).padStart(4, '0') + '-' + String(max + 1).padStart(8, '0');
  }
  window.abrirFactura = function (ctx, opts) { return abrir('factura', ctx, opts); };
  // Horas de soporte ya hechas (10/12/2026): se autorizan y se abre Nueva factura con su línea. x: { id, titulo, monto }
  window.autorizarSoporte = async function (x, alGuardar) {
    var m = '$ ' + Number(x.monto || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (!(await ask('«' + x.titulo + '» por ' + m + ' queda autorizado y se abre Nueva factura. El proyecto no se reabre.', 'Autorizar y facturar', { ok: 'Autorizar' }))) return;
    var r; await conDeshacer('Autorizar soporte', 'desarrollos', [x.id], async function () { r = await db().rpc('autorizar_soporte', { did: x.id }); return !r.error; });
    if (r.error) return toast(r.error.message, 'err');
    toast('Soporte autorizado', 'ok'); await alGuardar();
    return abrirFactura({ item_id: x.id }, { onSave: alGuardar });
  };
  // Carga con IA (09/12/2026): primero el archivo; leído, abre Nueva factura completa. Si no se pudo leer, sigue a mano con el adjunto
  window.abrirFacturaIA = function (opts) {
    var m = armarModal('m-cobro-ia', 'Carga con IA', '<div class="cb-adj cb-adj-g" id="ci-z"></div>', '<button class="btn bg" data-cerrar="m-cobro-ia">Cancelar</button>');
    var z = $('ci-z'), vez = C.vezIA = (C.vezIA || 0) + 1, leyendo = false;
    var vivo = function () { return vez === C.vezIA && m.classList.contains('open'); };   // se cerró mientras leía: no abre nada
    function pedir(error, f) {
      leyendo = false;
      z.innerHTML = (error ? '<div class="ui-p-pendiente">' + esc(error) + '</div>' : '') + '<div>Arrastrá la factura acá</div><div class="u-s11">PDF, JPG o PNG</div>' +
        '<input type="file" id="ci-file" class="ui-arch-inp" accept="' + FC_ACEPTA + '" hidden><div class="cb-adj-ac"><button type="button" class="btn bp sm" id="ci-b">' + (error ? 'Elegir otro archivo' : 'Elegir archivo') + '</button>' +
        (f ? '<button type="button" class="btn bg sm" id="ci-m">Cargar a mano con este archivo</button>' : '') + '</div>';
      $('ci-b').onclick = function () { $('ci-file').click(); };
      $('ci-file').onchange = function () { leer(this.files[0]); };
      if (f) $('ci-m').onclick = async function () { closeM('m-cobro-ia'); if (await abrir('factura', {}, Object.assign({}, opts, { manual: true }))) elegirPdf(f); };
    }
    async function leer(f) {
      if (!f || leyendo) return;
      if (!fcArchivoOk(f)) return toast('Tiene que ser un PDF o una imagen (JPG, PNG)', 'err');
      leyendo = true; delete m.dataset.sucio; z.innerHTML = '<div class="spin"></div><div>Leyendo ' + esc(f.name) + '…</div>';
      var L;
      try { L = await leerFactura(f, false); } catch (e) { if (vivo()) pedir(e.message, f); return; }
      if (!vivo()) return;
      closeM('m-cobro-ia');
      if (!(await abrir('factura', {}, Object.assign({}, opts, { ia: true })))) return;
      C.archivo = f; $('cb-adj-t').textContent = f.name + ' · '; $('cb-adj-b').textContent = 'cambiar'; $('cb-leido').hidden = false;
      aplicarLeido(L);
    }
    z.ondragover = function (e) { e.preventDefault(); z.classList.add('on'); };
    z.ondragleave = function () { z.classList.remove('on'); };
    z.ondrop = function (e) { e.preventDefault(); z.classList.remove('on'); leer(e.dataTransfer.files[0]); };
    pedir(); openM('m-cobro-ia');
  };
  // Editar un cobro sin pagar (03/12/2026): el mismo modal, con sus datos y una sola línea
  window.abrirEditarCobro = async function (cid, opts) {
    var r = await db().from('cobros').select('*').eq('id', cid).maybeSingle();
    if (r.error || !r.data) return toast('No encontré el cobro: ' + ((r.error || {}).message || cid), 'err');
    var c = r.data, emp = '';
    if (c.deposito_fecha || c.transf_fecha) { if (!/nota de cr/i.test(c.tipo_comprobante || '')) return toast('Este cobro ya está cobrado: no se edita, dejale un comentario', 'err'); }
    var p = await db().from('proyectos').select('empresa_id').eq('id', c.proyecto_id).maybeSingle(), e = p.data && (await db().from('empresas').select('nombre').eq('id', p.data.empresa_id).maybeSingle()).data;
    if (e) emp = e.nombre;
    return abrir('editar', { empresa: emp, item_id: c.desarrollo_id, c: c }, opts);
  };
  function editarCargar(c) {
    var usd = /USD/i.test(c.moneda_factura || '');
    C.cid = c.id; C.fijo = c.desarrollo_id || '';
    C.ed = { proy: c.proyecto_id || '', item: c.desarrollo_id || '', concepto: c.concepto_fc || '', cuota: Number(c.cuota_nro) || 1, monto: Number(usd ? c.total_usd : c.monto_ars) || 0, ren: false };
    if (c.tipo_comprobante && ![].some.call($('cb-tipo').options, function (o) { return o.value === c.tipo_comprobante; })) $('cb-tipo').insertAdjacentHTML('beforeend', '<option>' + esc(c.tipo_comprobante) + '</option>');
    $('cb-tipo').value = c.tipo_comprobante || 'Factura C'; $('cb-nro').value = c.comprobante_nro || '';
    $('cb-fecha').value = String(c.comprobante_fecha || '').slice(0, 10); $('cb-mon').value = usd ? 'USD' : 'ARS';
    if (c.link_fc) { $('cb-adj-t').innerHTML = 'Ya tiene el PDF (<a class="ui-lnk ui-azul" href="' + esc(c.link_fc) + '" target="_blank" rel="noopener">ver</a>). Para cambiarlo, arrastrá otro acá o '; }
    $('cb-info').textContent = 'Sin pago registrado: se puede corregir. Un cobro ya pagado no se edita, sólo se comenta.';
  }
  async function guardarEdicion() {
    var P = partes(), rs = razonSel(), p0 = P[0];
    if (!p0) return toast('Elegí el desarrollo y poné el monto', 'err');
    if (!v('cb-nro')) return toast('Falta el número de la factura', 'err');
    var inc = inconsistencias().filter(function (x) { return !/ya est[aá] cargad/i.test(x); });
    if (inc.length && !(await ask('Revisá antes de guardar:\n\n• ' + inc.join('\n• '), 'La factura tiene diferencias', { ok: 'Guardar igual' }))) return;
    if (!(await ask('Se corrige ' + v('cb-tipo') + ' ' + v('cb-nro') + ' por ' + fmt(p0.monto, v('cb-mon')) + ' de ' + v('cb-emp') + '.', 'Editar factura', { ok: 'Guardar' }))) return;
    var b = $('cb-ok'); b.disabled = true;
    try {
      var link = '';
      if (C.archivo) { toast('Subiendo el PDF…', 'inf'); link = (await puente('subirFactura', { archivo: C.archivo, owner: (CRM_USUARIO && CRM_USUARIO.mail) || '' })).url; }
      var r = await db().rpc('editar_cobro', { cid: C.cid, p: { proy_id: p0.proy_id, item_id: p0.item_id, concepto: p0.concepto, cuota_nro: p0.cuota_nro, monto: p0.monto,
        tipo_comp: v('cb-tipo'), nro_fact: v('cb-nro'), fecha: v('cb-fecha'), moneda: v('cb-mon'),
        razon: rs && razones().length > 1 ? rs.nombre : '', cuit: rs && razones().length > 1 ? rs.cuit || '' : '', datos_fc: C.leido ? C.leido.datos : null } });
      if (r.error) throw new Error(r.error.message);
      if (link) { var l = await db().rpc('cobro_link', { cid: C.cid, link: link }); if (l.error) throw new Error(l.error.message); }
      toast('Factura corregida', 'ok'); closeM('m-cobro');
      if (C.onSave) C.onSave();
    } catch (e) { toast(e.message, 'err'); }
    b.disabled = false;
  }
  window.abrirPago = function (ctx, opts) { return abrir('pago', ctx, opts); };

  async function guardar(otra) {
    if (C.modo === 'editar') return guardarEdicion();
    var pago = C.modo === 'pago', P = partes(), nc = !pago && /nota de cr/i.test(v('cb-tipo'));
    if (!v('cb-emp')) return toast('Elegí el cliente', 'err');
    if (C.ed.item && !(C.ia && !C.lin.length)) return toast('Agregá la línea o vaciala', 'err');
    if (!P.length) return toast('Agregá al menos un concepto', 'err');
    if (pago && !v('cb-dep')) return toast('Falta la fecha del pago', 'err');
    if (!pago && !v('cb-nro')) return toast('Falta el número de la factura', 'err');
    if (C.ia && !v('cb-fecha')) return toast('Falta la fecha de la factura', 'err');
    var total = P.reduce(function (a, p) { return a + p.monto; }, 0), rs = razonSel();
    if (!pago && C.leido && C.leido.cargada) return toast('Este comprobante ya está cargado', 'err');
    var inc = pago ? [] : inconsistencias();
    if (inc.length && !(await ask('Revisá antes de guardar:\n\n• ' + inc.join('\n• '), 'La factura tiene diferencias', { ok: 'Guardar igual' }))) return;
    if (!(await ask((pago ? 'Se registra un pago de ' : 'Se guarda ' + v('cb-tipo') + ' ' + v('cb-nro') + ' por ') + fmt(total, v('cb-mon')) + ' de ' + v('cb-emp') + '.' + (C.archivo ? '\n\nEl PDF va a la carpeta de Drive de quien factura.' : ''), pago ? 'Registrar pago' : 'Guardar factura', { ok: 'Guardar' }))) return;
    var b = $('cb-ok'), b2 = $('cb-otra'), fin = function () { b.disabled = false; b2.disabled = false; }; b.disabled = true; b2.disabled = true;   // un clic = un registro
    try {
      // Primero el PDF: si no sube, no queda una factura sin su adjunto
      var link = '', pdfId = '';
      if (C.archivo) { toast('Subiendo el PDF…', 'inf'); var up = await puente('subirFactura', { archivo: C.archivo, owner: (CRM_USUARIO && CRM_USUARIO.mail) || '' }); link = up.url; pdfId = up.id; }
      var r = await db().rpc('registrar_cobro', { p: pago
        ? { tipo_comp: 'Sin comprobante', fecha: v('cb-dep'), fecha_deposito: v('cb-dep'), moneda: v('cb-mon'), forma_pago: v('cb-forma'), partes: P }
        : { tipo_comp: v('cb-tipo'), nro_fact: v('cb-nro'), fecha: v('cb-fecha'), fecha_deposito: null, moneda: v('cb-mon'), forma_pago: nc ? 'Nota de crédito' : 'Factura emitida', partes: P, datos_fc: C.leido ? C.leido.datos : null } });
      if (r.error) throw new Error(r.error.message);
      var ids = r.data.ids || [];
      if (pago) deshacerCreados('Registrar pago', 'cobros', ids);
      for (var i = 0; link && i < ids.length; i++) { var l = await db().rpc('cobro_link', { cid: ids[i], link: link }); if (l.error) throw new Error(l.error.message); }
      if (rs && razones().length > 1 && ids.length) { var u = await db().from('cobros').update({ razon_social_fc: rs.nombre, cuit_destino: rs.cuit || '' }).in('id', ids); if (u.error) toast('La razón social no se pudo guardar: ' + u.error.message, 'err'); }
      toast(pago ? 'Pago registrado' : 'Factura guardada · ' + r.data.filas + ' fila(s)', 'ok');
      if (C.onSave) C.onSave();
      if (!pago && !nc) await ofrecerMail(P, total, rs, pdfId);
      if (otra) { $('cb-nro').value = ''; C.archivo = null; $('cb-file').value = ''; $('cb-adj-t').textContent = FC_TXT; $('cb-adj-b').textContent = 'elegí el archivo'; C.leido = null; $('cb-leido').hidden = true; await cargar(); C.fijo = ''; C.lin = []; C.ed = nueva(); relistar(); pintarFilas(); }
      else closeM('m-cobro');
    } catch (e) { toast(e.message, 'err'); }
    fin();
  }
  // Recién guardada (17/11/2026): el mail con la factura se abre en la ventana de Administración, con su plantilla
  // y el PDF adjunto; se corrige ahí y sale desde administracion@ recién con «Enviar». Ya no se abre Gmail.
  async function ofrecerMail(P, total, rs, pdfId) {
    var para = rs && String(rs.mail_facturacion || '').trim();
    if (!para) return toast('No hay Mail de facturación en la razón social: el mail no se preparó', 'inf');
    var dos = function (n) { return (v('cb-mon') === 'USD' ? 'USD ' : '$ ') + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    try {
      // Los datos para el pago son los de quien emite la factura (Configuración › Usuarios · 24/11/2026): si falta alguno, no se arma
      var u = await db().from('usuarios').select('titular,cuit,banco,cbu,alias').eq('mail', (CRM_USUARIO && CRM_USUARIO.mail) || '').maybeSingle();
      if (u.error) throw new Error(u.error.message);
      var B = u.data || {}, falta = [['titular', 'Titular'], ['cuit', 'CUIT'], ['banco', 'Banco'], ['cbu', 'CBU'], ['alias', 'Alias']].filter(function (x) { return !B[x[0]]; }).map(function (x) { return x[1]; });
      if (falta.length) return toast('El mail no se preparó: cargá ' + falta.join(', ') + ' en Configuración › Usuarios', 'err');
      toast('Preparando el mail…', 'inf');
      var r = await puente('mailFacturaVer', { para: para, cliente: v('cb-emp'), numero: v('cb-nro'), fecha_emision: ff(v('cb-fecha')), concepto: P[0].concepto,
        monto: dos(total), pdf_id: pdfId, banco: B, detalle: P.map(function (x) { return { concepto: x.concepto, monto: dos(x.monto) }; }) });
      mailAdmin({ para: r.para, asunto: r.asunto, html: r.html, pdf_id: pdfId, pdf_nombre: 'Factura ' + v('cb-nro') + '.pdf' });
    } catch (e) { toast(e.message, 'err'); }
  }

  // ── Ventana de mail de Administración (17/11/2026) ──
  // Para, asunto, texto con formato (negrita, cursiva, lista, link) y adjuntos. Sale siempre desde
  // administracion@giwa-ia.com por el Puente; nada se manda sin «Enviar».
  var MA = { adj: [] };
  function maAdjPintar() {
    var l = document.getElementById('ma-adj-l'); if (!l) return;
    l.innerHTML = (MA.pdf ? '<div class="ui-linea"><span class="ui-f1">' + ico('documento') + ' ' + esc(MA.pdf) + '</span><span class="ui-nota-t">factura</span></div>' : '') +
      MA.adj.map(function (a, k) { return '<div class="ui-linea"><span class="ui-f1">' + ico('clip') + ' ' + esc(a.nombre) + '</span><button type="button" class="ui-ib" data-ma-quitar="' + k + '" data-tip="Quitar" aria-label="Quitar ' + esc(a.nombre) + '">' + ico('cerrar') + '</button></div>'; }).join('');
  }
  window.mailAdmin = function (o) {
    MA = { adj: [], pdf: o.pdf_id ? (o.pdf_nombre || 'Factura.pdf') : '', pdf_id: o.pdf_id || '' };
    var m = document.getElementById('m-madmin');
    if (!m) {
      m = document.createElement('div'); m.className = 'mo'; m.id = 'm-madmin';
      var bt = function (c, t, i) { return '<button type="button" class="btn bg xs" data-ma-cmd="' + c + '" title="' + t + '">' + i + '</button>'; };
      m.innerHTML = '<div class="md"><div class="mh"><span class="mt2">Nuevo mail · Administración</span>' +
        '<button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-madmin">' + ico('cerrar') + '</button></div><div class="mb2">' +
        '<div class="ui-nota-t">De: GIWA {IA} - Administración · administracion@giwa-ia.com</div>' +
        '<div class="fg"><label class="fl" for="ma-para">Para</label><input class="fc" id="ma-para"></div>' +
        // CC y CCO (18/11/2026): opcionales, varios separados por coma
        '<div class="g2"><div class="fg"><label class="fl" for="ma-cc">CC</label><input class="fc" id="ma-cc"></div>' +
          '<div class="fg"><label class="fl" for="ma-cco">CCO</label><input class="fc" id="ma-cco"></div></div>' +
        '<div class="fg"><label class="fl" for="ma-as">Asunto</label><input class="fc" id="ma-as"></div>' +
        '<div class="u-row8 u-mb6">' + bt('bold', 'Negrita', '<b>N</b>') + bt('italic', 'Cursiva', '<i>C</i>') + bt('insertUnorderedList', 'Lista', '•') + bt('createLink', 'Link', 'Link') + '</div>' +
        '<iframe class="sop-rev-mail" id="ma-fr" title="Texto del mail"></iframe>' +
        '<div class="fg u-mt10"><div class="u-row8"><span class="fl u-f1">Adjuntos</span><label class="btn bg xs">' + ico('clip') + ' Adjuntar<input type="file" id="ma-file" class="ui-arch-inp" multiple hidden></label></div><div id="ma-adj-l"></div></div>' +
        '</div><div class="mf"><button class="btn bg" data-cerrar="m-madmin">Cancelar</button><button class="btn bp" id="ma-ok">Enviar</button></div></div>';
      document.body.appendChild(m);
      m.addEventListener('click', function (ev) {
        var c = ev.target.closest('[data-ma-cmd]'), q = ev.target.closest('[data-ma-quitar]'), d = document.getElementById('ma-fr').contentDocument;
        if (c) { var cmd = c.getAttribute('data-ma-cmd'), arg = null; if (cmd === 'createLink') { arg = prompt('Dirección del link (https://…)'); if (!arg) return; } d.execCommand(cmd, false, arg); return; }
        if (q) { MA.adj.splice(Number(q.getAttribute('data-ma-quitar')), 1); maAdjPintar(); }
      });
      document.getElementById('ma-file').addEventListener('change', function () {
        Array.prototype.forEach.call(this.files, function (f) {
          var rd = new FileReader(); rd.onload = function () { MA.adj.push({ nombre: f.name, mime: f.type || 'application/octet-stream', base64: String(rd.result).split(',')[1] }); maAdjPintar(); }; rd.readAsDataURL(f);
        }); this.value = '';
      });
    }
    document.getElementById('ma-para').value = o.para || '';
    document.getElementById('ma-cc').value = o.cc || ''; document.getElementById('ma-cco').value = o.cco || '';
    document.getElementById('ma-as').value = o.asunto || '';
    var f = document.getElementById('ma-fr');
    f.onload = function () { try { f.contentDocument.designMode = 'on'; f.style.height = Math.max(320, f.contentDocument.body.scrollHeight + 40) + 'px'; } catch (e) {} };
    f.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:16px;background:#fff;font-family:Montserrat,Arial,sans-serif}</style></head><body>' + (o.html || '<p></p>') + '</body></html>';
    maAdjPintar();
    document.getElementById('ma-ok').onclick = async function () {
      var b = this, para = document.getElementById('ma-para').value.trim(), as = document.getElementById('ma-as').value.trim();
      if (!para || !as) return toast('Falta el destinatario o el asunto', 'err');
      b.disabled = true;
      try {
        var e = await puente('mailAdmin', { para: para, cc: document.getElementById('ma-cc').value.trim(), cco: document.getElementById('ma-cco').value.trim(),
          asunto: as, html: f.contentDocument.body.innerHTML, adjuntos: MA.adj, pdf_id: MA.pdf_id });
        closeM('m-madmin'); toast('Mail enviado desde administracion@ a ' + (e.enviado_a || para) + (e.aviso ? ' · ' + e.aviso : ''), 'ok');
      } catch (er) { toast(er.message, 'err'); }
      b.disabled = false;
    };
    openM('m-madmin');
  };
})();

/* ── Ajuste por IPC (03/12/2026) · el modal del Apps Script (_AjusteIPC), en el CRM ──
   abrirAjusteIPC({ item_ids: […], alerta_id, onSave })
   Desde y Hasta en meses; sin Desde, cada desarrollo arranca en el primer índice que le falta aplicar.
   crm_giwa.ipc_calcular propone; ipc_aplicar guarda sólo lo tildado, con fecha de ajuste = fin del mes Hasta.
   La cuota y la hora extra se editan y el % de la fila pasa a decir lo que de verdad se aplica.
   La alerta trimestral de IPC pasa sola a la próxima (disparador _ipc_ajustado): no se cierra. */
(function () {
  var A = { o: {}, r: null, sel: {}, ed: {} };
  function $(id) { return document.getElementById(id); }
  function mes(k) { var m = String(k || '').match(/^(\d{4})-(\d{2})/); return m ? m[2] + '/' + m[1] : '—'; }
  function pct(n) { return (n > 0 ? '+' : '') + (Math.round(n * 100) / 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %'; }
  function num(x) { return '<span class="ui-num">' + esc(x) + '</span>'; }
  function dos(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function fila(x) {
    var e = A.ed[x.id] || {}, monto = e.monto != null ? e.monto : Number(x.nuevo), vh = e.vh != null ? e.vh : Number(x.vh_nuevo);
    return { monto: monto, vh: vh, pct: x.base > 0 ? (monto / x.base - 1) * 100 : x.vh > 0 ? (vh / x.vh - 1) * 100 : 0 };
  }
  window.abrirAjusteIPC = function (o) {
    A = { o: o || {}, r: null, sel: {}, ed: {} };
    armarModal('m-aj', 'Ajuste por IPC',
      '<div class="g2"><div class="fg"><label class="fl ft-lbl" for="aj-desde">Desde</label><input class="fc ui-num" type="month" id="aj-desde"></div>' +
        '<div class="fg"><label class="fl ft-lbl" for="aj-hasta">Hasta</label><input class="fc ui-num" type="month" id="aj-hasta"></div></div>' +
      '<div class="ft-info u-mb10" id="aj-info"></div><div class="u-ovx" id="aj-tabla"><div class="loading"><div class="spin"></div></div></div>',
      '<span class="ft-info u-f1" id="aj-pie"></span><button class="btn bg" data-cerrar="m-aj">Cancelar</button><button class="btn bp" id="aj-ok">Aplicar</button>', 'md-xl');
    $('aj-desde').onchange = $('aj-hasta').onchange = function () { calcular(false); };
    $('aj-tabla').onchange = cambio;
    $('aj-ok').onclick = aplicar;
    openM('m-aj');
    calcular(true);
  };
  async function calcular(primera) {
    var r = await db().rpc('ipc_calcular', { item_ids: A.o.item_ids || [], desde: $('aj-desde').value || '', hasta: $('aj-hasta').value || '' });
    if (r.error) { $('aj-tabla').innerHTML = '<div class="empty">' + esc(r.error.message) + '</div>'; $('aj-ok').disabled = true; return; }
    A.r = r.data; A.ed = {};
    if (!$('aj-hasta').value) $('aj-hasta').value = A.r.hasta;
    if (primera) {   // si todos arrancan el mismo mes se muestra; si no, Desde queda vacío
      var ds = A.r.items.map(function (x) { return x.desde; }).filter(Boolean);
      if (ds.length && ds.every(function (d) { return d === ds[0]; })) $('aj-desde').value = ds[0];
      A.r.items.forEach(function (x) { A.sel[x.id] = x.pct > 0 && !x.sin_fecha; });
    }
    $('aj-info').innerHTML = 'Último índice cargado: ' + num(mes(A.r.ultimo)) + '. ' +
      ($('aj-desde').value ? 'Todos desde ' + num(mes($('aj-desde').value)) + '.' : 'Sin Desde, cada desarrollo arranca en el primer índice que le falta aplicar.');
    pintar();
  }
  function pintar() {
    var L = A.r.items, mant = L.every(function (x) { return x.es_mant; });
    var h = '<table class="tbl"><thead><tr><th><input type="checkbox" data-aj-todos aria-label="Todos"></th><th>Desarrollo</th><th>Período</th><th class="u-tr">IPC</th>' +
      '<th class="u-tr">' + (mant ? 'Cuota hoy' : 'Monto hoy') + '</th><th class="u-tr">' + (mant ? 'Cuota nueva' : 'Monto nuevo') + '</th>' +
      '<th class="u-tr">' + (mant ? 'Hora extra hoy' : 'Valor hora hoy') + '</th><th class="u-tr">' + (mant ? 'Hora extra nueva' : 'Valor hora nuevo') + '</th></tr></thead><tbody>';
    L.forEach(function (x) {
      var f = fila(x), id = esc(x.id), n = (x.meses || []).length;
      h += '<tr><td><input type="checkbox" data-aj-sel="' + id + '"' + (A.sel[x.id] ? ' checked' : '') + ' aria-label="Ajustar ' + esc(x.titulo) + '"></td>' +
        '<td>' + esc(x.titulo) + '<div class="u-s11-mt">' + esc(x.empresa) + (x.es_mant ? ' · mantenimiento /mes' : '') + '</div></td>' +
        '<td class="u-nw" title="' + esc((x.meses || []).map(function (m) { return mes(m.mes) + ' ' + String(m.pct).replace('.', ',') + ' %'; }).join(' · ')) + '">' +
          (x.sin_fecha ? '<span class="t-xw">Sin fecha: elegí Desde</span>'
            : num(mes(x.desde) + ' → ' + mes(x.hasta)) + '<div class="u-s11-mt">' + num(n) + (n === 1 ? ' mes' : ' meses') + '</div>') +
          ((x.faltan || []).length ? '<div class="u-s11 t-xw">Sin IPC: ' + num(x.faltan.map(mes).join(', ')) + '</div>' : '') + '</td>' +
        '<td class="u-tr ui-num" id="aj-p-' + id + '">' + pct(f.pct) + '</td>' +
        '<td class="u-tr ui-num">' + (x.base ? fmt(x.base) : '—') + '</td>' +
        '<td class="u-tr">' + (x.base ? '<input class="fc fc-sm m-input" type="number" min="0" step="0.01" data-aj-m="' + id + '" value="' + dos(f.monto).toFixed(2) + '" aria-label="Nuevo">' : '—') + '</td>' +
        '<td class="u-tr ui-num">' + (x.vh ? fmt(x.vh) : '—') + '</td>' +
        '<td class="u-tr">' + (x.vh ? '<input class="fc fc-sm m-input" type="number" min="0" step="0.01" data-aj-v="' + id + '" value="' + dos(f.vh).toFixed(2) + '" aria-label="Nueva hora">' : '—') + '</td></tr>';
    });
    $('aj-tabla').innerHTML = h + '</tbody></table>';
    pie();
  }
  function pie() {
    var n = A.r.items.filter(function (x) { return A.sel[x.id]; }).length, t = document.querySelector('[data-aj-todos]');
    $('aj-ok').textContent = n ? 'Aplicar ' + n : 'Aplicar'; $('aj-ok').disabled = !n;
    $('aj-pie').textContent = 'Se guardan sólo los tildados. La alerta de IPC pasa sola al próximo trimestre.';
    if (t) t.checked = n === A.r.items.length;
  }
  // Tildes y montos editados: editar una fila la tilda y recalcula su %
  function cambio(ev) {
    var el = ev.target;
    if (el.hasAttribute('data-aj-todos')) { A.r.items.forEach(function (x) { A.sel[x.id] = el.checked; }); return pintar(); }
    if (el.hasAttribute('data-aj-sel')) { A.sel[el.getAttribute('data-aj-sel')] = el.checked; return pie(); }
    var id = el.getAttribute('data-aj-m') || el.getAttribute('data-aj-v'); if (!id) return;
    var x = A.r.items.find(function (y) { return y.id === id; }); if (!x) return;
    A.ed[id] = A.ed[id] || {}; A.ed[id][el.hasAttribute('data-aj-m') ? 'monto' : 'vh'] = dos(el.value);
    $('aj-p-' + id).textContent = pct(fila(x).pct);
    if (!A.sel[id]) { A.sel[id] = true; var c = document.querySelector('[data-aj-sel="' + id + '"]'); if (c) c.checked = true; pie(); }
  }
  async function aplicar() {
    var hasta = $('aj-hasta').value || A.r.hasta;
    var filas = A.r.items.filter(function (x) { return A.sel[x.id]; }).map(function (x) {
      var f = fila(x); return { id: x.id, monto: dos(f.monto), vh: dos(f.vh), pct: Math.round(f.pct * 100) / 100, desde: $('aj-desde').value || x.desde || '' };
    });
    if (!filas.length) return toast('Tildá al menos un desarrollo', 'err');
    if (!(await ask('Se ' + (filas.length === 1 ? 'ajusta 1 desarrollo' : 'ajustan ' + filas.length + ' desarrollos') + ' hasta ' + mes(hasta) + '.', 'Ajuste por IPC', { ok: 'Aplicar' }))) return;
    var b = $('aj-ok'); b.disabled = true;
    var r = await db().rpc('ipc_aplicar', { p: { filas: filas, hasta: hasta, alerta_id: A.o.alerta_id || '' } });
    if (r.error) { b.disabled = false; return toast(r.error.message, 'err'); }
    toast(r.data.ajustados === 1 ? 'Desarrollo ajustado' : r.data.ajustados + ' desarrollos ajustados', 'ok');
    closeM('m-aj');
    if (A.o.onSave) A.o.onSave();
  }
})();
