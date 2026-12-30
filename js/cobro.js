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
              { lineas: [{ item_id, periodo }] }   varias de una empresa en una factura (15/12/2026)
       opts = { onSave: fn() }
   Los dos guardan con crm_giwa.registrar_cobro (= addCobro / addCobroSplit):
   una fila por desarrollo con el mismo comprobante. Como en el modal anterior
   (Admin_Index · cfSplitRender, 05/11/2026), se suman las líneas que hagan falta.
   Desde el 10/12/2026: Cliente y una lista como Contactos, con «+ Agregar desarrollo»
   (elegirVarios); el lápiz corrige concepto, cuota y monto. Cada línea los propone
   (cfSugerirFila), avisa el ajuste por IPC y deja renovar el mantenimiento que corresponde.
   Con IA, cada renglón leído busca su desarrollo (proponerLineas) y se ofrece actualizar
   los datos del cliente que no coinciden (difCliente). Lo de ARCA va al final.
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
  var b64 = await _base64(archivo), j;
  // Gemini saturado (503) o sin respuesta (la base corta a los 30 s): se reintenta con el modelo de respaldo, hasta tres veces (15/12/2026)
  var sat = /respondi[oó] (50\d|timeout)|tard[oó] demasiado|no respondi[oó]/i, t0 = Date.now();
  for (var vez = 1; ; vez++) {
    try { j = (await geminiBase('factura_leer_pedir', { b64: b64, mime: mime, respaldo: vez > 1 }, 40)).json; break; }
    catch (e) {
      if (!sat.test(e.message)) throw e;
      if (vez > 2 || Date.now() - t0 > 45000) throw new Error('La lectura con IA está saturada: probá de nuevo en unos minutos o cargala a mano');
      await new Promise(function (ok) { setTimeout(ok, vez * 2000); });
    }
  }
  if (!j) throw new Error('No se pudo leer la factura: probá de nuevo o cargala a mano');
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
    total: num(r.total), cae: txt(r.cae).replace(/\D/g, ''), cae_vto: iso(r.cae_vto), vence_pago: iso(r.vence_pago), detalle: txt(r.detalle).slice(0, 300), exterior: false,
    receptor_domicilio: txt(r.receptor_domicilio),
    items: (Array.isArray(r.items) ? r.items : []).map(function (x) { return { concepto: txt(x.concepto).replace(/\s+/g, ' ').replace(/^(\S+) (?=\1 )/i, '').replace(/[\s·-]+$/, '').slice(0, 300), importe: num(x.importe) }; }).filter(function (x) { return x.importe !== null && x.importe !== 0; }) };
  // El PDF de ARCA trae original, duplicado y triplicado: si leyó las copias, queda una
  [3, 2].forEach(function (k) {
    var n = d.items.length / k, s = d.items.reduce(function (a, x) { return a + x.importe; }, 0);
    if (n >= 1 && n % 1 === 0 && d.total > 0 && Math.abs(s - k * d.total) <= 1 && d.items.every(function (x, i) { return x.importe === d.items[i % n].importe; })) d.items = d.items.slice(0, n);
  });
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
  var C = { modo: 'factura', lin: [], ei: -1, devs: {}, proys: [], mens: {}, sal: {}, pend: {}, cob: {}, ipc: {}, fijo: [], onSave: null, rs: [], archivo: null, emp: {}, tc: 0, leido: null, ia: false, manual: false };
  function $(id) { return document.getElementById(id); }
  function v(id) { return String(($(id) || {}).value || '').trim(); }

  var HTML =
    '<div class="mo" id="m-cobro"><div class="md">' +
      '<div class="mh"><span class="mt2" id="cb-tit">Nueva factura</span><button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-cobro">' + ico('cerrar') + '</button></div>' +
      '<div class="mb2">' +
        '<div class="cb-cab"><div class="fg"><label class="fl ft-lbl" for="cb-emp">Cliente <span class="req">*</span></label><select class="fc" id="cb-emp"></select></div>' +
          '<div class="cb-fc" id="cb-fc"><div class="fg"><label class="fl ft-lbl" for="cb-tipo">Tipo</label><select class="fc" id="cb-tipo">' +
            ['Factura C', 'Factura A', 'Factura B', 'Nota de crédito C', 'Recibo'].map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></div>' +
          '<div class="fg"><label class="fl ft-lbl" for="cb-nro">Número <span class="req">*</span></label><input class="fc ui-num" id="cb-nro" placeholder="0001-00000001"></div>' +
          '<div class="fg"><label class="fl ft-lbl" for="cb-fecha">Fecha</label><input class="fc" type="date" id="cb-fecha"></div></div>' +
          '<div class="fg" id="cb-dep-w"><label class="fl ft-lbl" for="cb-dep" id="cb-dep-l">Fecha del pago</label><input class="fc" type="date" id="cb-dep"></div>' +
          '<div class="fg" id="cb-forma-w" hidden><label class="fl ft-lbl" for="cb-forma">Forma de pago</label><select class="fc" id="cb-forma"><option>Transferencia</option><option>Efectivo</option></select></div></div>' +
        '<div id="cb-rs"></div>' +
        '<div id="cb-leido" hidden></div>' +
        '<div class="cb-sec" id="cb-dif" hidden></div>' +
        '<div class="cb-sec"><div class="ui-li-sub" id="cb-filas-t">QUÉ SE FACTURA</div><div id="cb-filas"></div>' +
          '<div class="cb-pie"><button type="button" class="ui-lnk ui-azul" id="cb-mas">+ Agregar desarrollo</button>' +
            '<div class="cb-pie-t"><div>Total <span class="ui-num cb-total" id="cb-total">—</span></div><div class="ui-num ui-p-usd u-s11" id="cb-usd"></div><div class="ui-p-pendiente u-s11" id="cb-dice"></div></div>' +
            '<select class="fc" id="cb-mon" aria-label="Moneda"><option>ARS</option><option>USD</option></select></div></div>' +
        '<div class="cb-arch" id="cb-adj"><input type="file" id="cb-file" class="ui-arch-inp" accept="' + FC_ACEPTA + '" hidden><span class="ui-f1" id="cb-adj-t"></span>' +
          '<button type="button" class="ui-lnk ui-azul" id="cb-adj-b"></button></div>' +
        '<div class="cb-sec cb-arca" id="cb-arca" hidden></div>' +
        '<div class="ft-info" id="cb-info"></div>' +
      '</div>' +
      '<div class="mf"><button class="btn bg" data-cerrar="m-cobro">Cancelar</button><button class="btn bg" id="cb-otra">Guardar y cargar otra</button><button class="btn bp" id="cb-ok">Guardar</button></div>' +
    '</div></div>';

  document.addEventListener('DOMContentLoaded', function () {
    var d = document.createElement('div'); d.innerHTML = HTML;
    while (d.firstChild) document.body.appendChild(d.firstChild);
    $('cb-emp').onchange = function () {   // elegido a mano: lo leído se vuelve a buscar en ese cliente
      C.lin = []; C.ei = -1; if (C.leido) { C.leido.extra = []; proponerLineas(); pintarLeido(); }
      pintarRs(); pintarFilas();
    };
    $('cb-mas').onclick = function () { elegirDes(-1); };
    $('cb-dif').addEventListener('click', function (ev) { var b = ev.target.closest('[data-dif]'); if (b) guardarCliente(b, b.getAttribute('data-dif') === 'nueva'); });
    $('cb-filas').addEventListener('change', function (ev) { if (ev.target.getAttribute('data-c') === 'monto') ev.target.value = dec(C.lin[C.ei].monto); });
    $('cb-filas').addEventListener('input', tipeoLinea);
    $('cb-filas').addEventListener('click', clicLinea);
    $('cb-mon').onchange = pintarFilas;
    $('cb-tipo').onchange = relistar;
    $('cb-rs').addEventListener('change', function () { pintarArca(); pintarDif(); });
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
      db().from('v_desarrollos_plata').select('id,proyecto_id,titulo,tipo_id,estado_id,es_facturable,es_rechazado,es_mantenimiento,total_ars,cuota,cuotas,duracion_cuotas,facturado,cuotas_facturadas,saldo'),
      db().from('v_facturar_mensuales').select('item_id,monto,periodo'),
      db().from('empresas').select('id,nombre').order('nombre'),
      db().from('razones_sociales').select('*').order('por_defecto', { ascending: false }),
      db().from('cobros').select('desarrollo_id,cuota_nro,concepto_fc,monto_ars,creado,factura_id,ajuste_nota'),
      db().from('proyectos').select('id,nombre,empresa_id').order('nombre'),
      db().from('v_ajustes_ipc').select('item_id,pct,cuota_sugerida'),
      db().from('v_tipo_cambio_hoy').select('valor').maybeSingle(),
      db().from('v_facturar_saldos').select('item_id'),
      db().from('v_cobros_plata').select('desarrollo_id').gt('monto', 0).is('deposito_fecha', null).is('transf_fecha', null).eq('anulado', false),
      db().from('usuarios').select('cuit')
    ]);
    var err = r.find(function (x) { return x.error; }); if (err) throw new Error(err.error.message);
    C.devs = {}; r[0].data.forEach(function (d) { C.devs[d.id] = d; });
    C.mens = {}; r[1].data.forEach(function (m) { if (!C.mens[m.item_id]) C.mens[m.item_id] = m; });
    C.emp = {}; r[2].data.forEach(function (e) { if (!/^giwa/i.test(e.nombre || '')) C.emp[e.nombre] = e.id; });
    C.rs = r[3].data; C.proys = r[5].data; C.tc = Number((r[7].data || {}).valor) || 0;
    C.cob = {}; r[4].data.forEach(function (c) {
      if (c.factura_id && Number(c.monto_ars) + Number(c.ajuste_nota) <= 0) return;   // de ARCA: anulada, o una nota; no ocupa cuota
      if (!c.desarrollo_id) return; var x = C.cob[c.desarrollo_id] = C.cob[c.desarrollo_id] || { max: 0, ultimo: 0, f: '' };
      x.max = Math.max(x.max, Number(c.cuota_nro) || 0);
      if (String(c.creado) > x.f && Number(c.monto_ars) > 0) { x.f = String(c.creado); x.ultimo = Number(c.monto_ars); }
    });
    C.sal = {}; r[8].data.forEach(function (s) { C.sal[s.item_id] = true; });
    C.pend = {}; r[9].data.forEach(function (c) { if (c.desarrollo_id) C.pend[c.desarrollo_id] = true; });
    C.propios = r[10].data.map(function (u) { return soloNum(u.cuit); }).concat(C.rs.filter(function (x) { return !Object.keys(C.emp).some(function (e) { return C.emp[e] === x.empresa_id; }); }).map(function (x) { return soloNum(x.cuit); })).filter(Boolean);   // los CUIT con los que factura GIWA
    C.ipc = {}; r[6].data.forEach(function (i) { C.ipc[i.item_id] = i; });
  }
  // ── Cliente › Proyecto › Desarrollo ──
  function dec(n) { return Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function plata(n) { return (v('cb-mon') === 'USD' ? 'USD ' : '$ ') + dec(n); }
  function aNum(s) { return Math.round((Number(String(s).replace(/[^\d,]/g, '').replace(',', '.')) || 0) * 100) / 100; }   // «1.234,50»
  // Una línea = un desarrollo. «leida»: el renglón de la factura del que salió; sin desarrollo todavía, item vacío
  function linea(did, leida, per) {   // per: el período del abono, si se eligió uno
    var d = C.devs[did], l = { per: per || '', proy: d ? d.proyecto_id : '', item: d ? did : '', concepto: '', cuota: 1, monto: 0, ren: false, leida: leida || null };
    if (d) sugerir(l);
    if (leida) { l.concepto = leida.concepto || l.concepto; l.monto = leida.importe; }
    return l;
  }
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
    if (d.tipo_id === 'SOP' && can === 'nueva') return Number(d.saldo) > 1;   // horas de soporte: se facturan aunque sigan en Nuevo (10/12/2026)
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
    if (!pintarEmps(v('cb-emp'))) C.lin = [];
    C.lin = C.lin.map(function (l) { return !l.item || desarrollosDe(l.proy).some(function (d) { return d.id === l.item; }) ? l : l.leida ? linea('', l.leida) : null; }).filter(Boolean);
    C.ei = -1;
    pintarRs(); pintarFilas();
  }
  // Los desarrollos facturables del proyecto («en cuanto inicio el desarrollo puedo cobrar»: Aprobado no entra)
  function desarrollosDe(proy) { return Object.keys(C.devs).map(function (k) { return C.devs[k]; }).filter(function (d) { return d.proyecto_id === proy && (C.fijo.indexOf(d.id) >= 0 || (C.modo === 'factura' ? vigente(d) : !d.es_rechazado && (d.es_facturable || renovable(d)))); }); }
  function esperado(d) { var m = C.mens[d.id]; return m ? Number(m.monto) || 0 : Number(d.cuota) > 0 ? Number(d.cuota) : Math.max(0, Number(d.saldo) || 0); }
  function sugerir(l) {
    var d = C.devs[l.item], m = C.mens[l.item], cob = C.cob[l.item] || { max: 0, ultimo: 0 }; if (!d) return;
    var cuotas = Number(d.cuotas) || 0;
    l.cuota = cob.max + 1 + C.lin.filter(function (x) { return x !== l && x.item === l.item; }).length;   // ya agregado en la lista: la cuota siguiente
    l.monto = esperado(d) || cob.ultimo;   // la cuota, si no el saldo, si no lo último
    l.concepto = (d.es_mantenimiento ? (/^MMR\b/.test(d.titulo || '') ? d.titulo : 'MMR de ' + d.titulo) + (l.per || m && m.periodo ? ' — ' + (l.per || m.periodo) : '')   /* «MMR de …» (20/11/2026) */ : 'Desarrollo — ' + d.titulo) + (cuotas > 1 ? ' · cuota ' + l.cuota + ' de ' + cuotas : '');
  }
  // La lista (10/12/2026), como Contactos en Nuevo proyecto: «+ Agregar» abre la ventana para tildar; el lápiz corrige la línea
  function pintarFilas() {
    var ed = C.modo === 'editar', n = function (x) { return '<span class="ui-num">' + x + '</span>'; };
    $('cb-mas').hidden = ed || !v('cb-emp');
    $('cb-filas').innerHTML = !v('cb-emp') && !C.lin.length ? '<div class="ui-nota-t">Elegí el cliente.</div>' : C.lin.map(function (l, i) {
      var d = C.devs[l.item], ipc = C.ipc[l.item], p = d && C.proys.find(function (x) { return x.id === d.proyecto_id; }), e = d ? esperado(d) : 0;
      var sub = !d ? '<span class="ui-p-pendiente">No encontré el desarrollo</span>' + (v('cb-emp') ? ' · <button type="button" class="ui-lnk ui-azul" data-acc="elegir" data-l="' + i + '">Elegir</button>' : '')
        : esc((p || {}).nombre || '') + ' · cuota ' + n(l.cuota) + (Number(d.cuotas) > 1 ? ' de ' + n(Number(d.cuotas)) : '') +
          (!ed && renovable(d) ? ' · <button type="button" class="ui-lnk ui-azul" data-acc="ren" data-l="' + i + '">Renovar mantenimiento</button>' : '') +
          (!ed && ipc ? '<div class="ui-p-pendiente">Corresponde ajuste por IPC: ' + n(String(ipc.pct).replace('.', ',') + ' %') + ' · cuota sugerida ' + n(plata(ipc.cuota_sugerida)) + '</div>' : '') +
          (l.leida && !esNC() && v('cb-mon') !== 'USD' && Math.abs(e - l.monto) > 1 ? '<div class="ui-p-pendiente">En el CRM figura ' + n(plata(e)) + '</div>' : '');
      return '<div class="ui-li"><span class="ui-f1">' + esc(d ? d.titulo || d.id : l.concepto || 'Línea sin concepto') + '<div class="ui-li-sub">' + sub + '</div></span><span class="ui-num u-nw" data-m="' + i + '">' + plata(l.monto) + '</span>' +
          uiIb('editar', 'Editar', '', 'data-acc="editar" data-l="' + i + '"') + (ed ? '' : uiIb('cerrar', 'Quitar', '', 'data-acc="quitar" data-l="' + i + '"')) + '</div>' +
        (l.ren && d ? '<div class="cb-ed cb-ren"><div class="fg"><label class="fl" for="cb-ren-d">Meses</label><input class="fc u-tr ui-num" type="number" min="1" id="cb-ren-d" value="' + (Number(d.cuotas) || 12) + '"></div>' +
          '<div class="fg"><label class="fl" for="cb-ren-c">Cuota</label><input class="fc u-tr ui-num" type="number" min="0" data-monto id="cb-ren-c" value="' + Math.round((ipc && ipc.cuota_sugerida) || d.cuota || 0) + '"></div>' +
          '<button type="button" class="btn bg sm" data-acc="ren-ok" data-l="' + i + '">Renovar</button></div>' : '') +
        (C.ei === i ? '<div class="cb-ed"><div class="fg"><label class="fl" for="cb-e-c">Concepto</label><input class="fc" id="cb-e-c" data-c="concepto" value="' + esc(l.concepto) + '"></div>' +
          '<div class="fg"><label class="fl" for="cb-e-q">Cuota</label><input class="fc u-tr ui-num" type="number" min="1" id="cb-e-q" data-c="cuota" value="' + esc(l.cuota) + '"></div>' +
          '<div class="fg"><label class="fl" for="cb-e-m">Monto</label><input class="fc u-tr ui-num" inputmode="decimal" id="cb-e-m" data-c="monto" value="' + dec(l.monto) + '"></div>' +
          '<button type="button" class="btn bg sm" data-acc="listo">Listo</button>' +
          '<div class="cb-ed-d ui-li-sub">' + (d ? '<span>Contratado ' + n(plata(d.total_ars)) + '</span><span>Facturado ' + n(plata(d.facturado)) + '</span><span>Saldo ' + n(plata(Math.max(0, Number(d.saldo) || 0))) + '</span>' : '') +
            '<button type="button" class="ui-lnk ui-azul" data-acc="elegir" data-l="' + i + '">' + (d ? 'Cambiar desarrollo' : 'Elegir desarrollo') + '</button></div></div>' : '');
    }).join('');
    total();
  }
  // i = -1 agrega (se tildan varios); si no, elige el desarrollo de esa línea
  async function elegirDes(i) {
    var L = []; proyectosDe(C.emp[v('cb-emp')]).forEach(function (p) { desarrollosDe(p.id).forEach(function (d) { L.push({ v: d.id, t: d.titulo || d.id, sub: p.nombre || '', m: '$ ' + dec(esperado(d)) }); }); });
    var r = await elegirVarios((i < 0 ? 'Agregar desarrollo · ' : 'Elegir desarrollo · ') + v('cb-emp'), L, i < 0 ? {} : { uno: true, ok: 'Elegir' });
    if (!r.length) return;
    if (i < 0) r.forEach(function (id) { C.lin.push(linea(id)); });
    else { var ant = C.lin[i]; C.lin.splice(i, 1); C.lin.splice(i, 0, linea(r[0], ant.leida && { concepto: ant.concepto, importe: ant.monto })); }
    $('m-cobro').dataset.sucio = '1'; pintarFilas();
  }
  function tipeoLinea(ev) {
    var l = C.lin[C.ei], c = ev.target.getAttribute('data-c'); if (!l || !c) return;
    if (c === 'concepto') l.concepto = ev.target.value;
    if (c === 'cuota') l.cuota = Number(ev.target.value) || 1;
    if (c === 'monto') { l.monto = aNum(ev.target.value); var m = $('cb-filas').querySelector('[data-m="' + C.ei + '"]'); if (m) m.textContent = plata(l.monto); }
    total();
  }
  async function clicLinea(ev) {
    var b = ev.target.closest('[data-acc]'); if (!b) return;
    var a = b.getAttribute('data-acc'), i = Number(b.getAttribute('data-l')), l = C.lin[i];
    if (a === 'listo') { C.ei = -1; return pintarFilas(); }
    if (a === 'editar') { C.ei = C.ei === i ? -1 : i; pintarFilas(); if (C.ei === i) $('cb-e-c').focus(); return; }
    if (a === 'quitar') { C.lin.splice(i, 1); C.ei = -1; $('m-cobro').dataset.sucio = '1'; return pintarFilas(); }
    if (a === 'elegir') return elegirDes(i);
    if (a === 'ren') { l.ren = !l.ren; C.lin.forEach(function (x) { if (x !== l) x.ren = false; }); return pintarFilas(); }
    if (a === 'ren-ok') {
      var dur = Number($('cb-ren-d').value) || 0, cu = Number($('cb-ren-c').value) || 0, d = C.devs[l.item];
      if (!(dur > 0) || !(cu > 0)) return toast('Poné los meses y la cuota', 'err');
      if (!(await ask('Se crea la línea nueva de «' + d.titulo + '»: ' + dur + ' meses, cuota ' + fmt(cu) + '. La actual queda finalizada, con sus cobros.', 'Renovar mantenimiento', { ok: 'Renovar' }))) return;
      b.disabled = true;
      var r = await db().rpc('renovar_mantenimiento', { did: l.item, duracion: dur, cuota_nueva: cu });
      if (r.error) { b.disabled = false; return toast(r.error.message, 'err'); }
      await cargar(); if (C.modo === 'factura') C.fijo.push(r.data.id);
      l.item = r.data.id; l.ren = false; sugerir(l); if (l.leida) { l.concepto = l.leida.concepto || l.concepto; l.monto = l.leida.importe; } pintarFilas();
      toast('Mantenimiento renovado', 'ok'); if (C.onSave) C.onSave();
    }
  }
  // Razón social y CUIT a los que se factura; si el cliente tiene varias, se elige
  function razones() { var id = C.emp[v('cb-emp')]; return C.rs.filter(function (x) { return x.empresa_id === id; }); }
  function razonSel() { var L = razones(), s = $('cb-razon'); return L[s ? Number(s.value) || 0 : 0] || null; }
  function pintarRs(rid) {
    var L = razones(), box = $('cb-rs'), k = Math.max(0, L.findIndex(function (x) { return x.id === rid; }));
    if (!v('cb-emp')) { box.innerHTML = ''; pintarArca(); pintarDif(); return; }
    box.innerHTML = !L.length ? '<div class="ui-p-pendiente u-s11">Este cliente no tiene razón social cargada.</div>' :
      L.length === 1 ? '' :   // con una sola, la razón social y el CUIT se ven en Datos para facturar en ARCA
      '<label class="fl ft-lbl cb-sep" for="cb-razon">Se factura a</label><select class="fc" id="cb-razon">' + L.map(function (x, i) { return '<option value="' + i + '"' + (i === k ? ' selected' : '') + '>' + esc(x.nombre) + ' · CUIT ' + esc(x.cuit || '—') + '</option>'; }).join('') + '</select>';
    pintarArca(); pintarDif();
  }
  // Datos para copiar en ARCA, al final (18/11/2026 · 10/12/2026: cada línea con su concepto y su importe)
  var ARCA_URL = 'https://auth.afip.gob.ar/contribuyente_/login.xhtml';
  function pintarArca() {
    var box = $('cb-arca'), rs = razonSel(); if (!box) return;
    box.hidden = C.modo === 'pago' || C.ia || !v('cb-emp') || !rs;   // con IA la factura ya está emitida
    if (box.hidden) { box.innerHTML = ''; return; }
    var cop = function (lbl, val) { return val ? '<button type="button" class="ui-ib" data-copiar="' + esc(val) + '" data-tip="Copiar ' + lbl.toLowerCase() + '" aria-label="Copiar ' + lbl.toLowerCase() + '">' + ico('lista') + '</button>' : '<span class="cb-arca-b"></span>'; };
    var fila = function (lbl, val, num) { return '<div class="ui-linea"><span class="cb-arca-l">' + lbl + '</span><span class="ui-f1' + (num ? ' ui-num' : '') + '">' + esc(val || '—') + '</span>' + cop(lbl, val) + '</div>'; };
    box.innerHTML = '<div class="cb-arca-h"><span class="fl ft-lbl">Datos para copiar en ARCA</span><a class="ui-lnk ui-azul" href="' + ARCA_URL + '" target="_blank" rel="noopener">Abrir ARCA</a></div>' +
      fila('CUIT', String(rs.cuit || '').replace(/\D/g, ''), true) + fila('Razón social', rs.nombre) + fila('Condición fiscal', rs.condicion_fiscal) + fila('Domicilio', rs.direccion) +
      partes().map(function (p, i) {
        var m = p.monto.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
        return '<div class="ui-linea"><span class="cb-arca-l">Línea <span class="ui-num">' + (i + 1) + '</span></span><span class="ui-f1 cb-arca-c">' + esc(p.concepto || '—') + '</span>' + cop('Concepto', p.concepto) + '<span class="ui-num u-nw">' + m + '</span>' + cop('Importe', m) + '</div>';
      }).join('');
  }
  // ── Datos del cliente distintos a los de la factura (10/12/2026): se corrigen acá, sin ir a Clientes ──
  function soloNum(s) { return String(s || '').replace(/\D/g, ''); }
  function nomRs(s) { var x = _normEst(s), y = x.replace(/\b(sociedad anonima|sociedad de responsabilidad limitada|s\.?\s?r\.?\s?l|s\.?\s?a\.?\s?s|s\.?\s?a)\b/g, ' '); return y.replace(/[^a-z0-9]/g, '') || x.replace(/[^a-z0-9]/g, ''); }
  function difCliente() {
    if (!C.leido || C.modo === 'pago' || !v('cb-emp')) return null;
    var d = C.leido.datos, rs = razonSel(), R = rs || {}, cuit = fcCuitOk(d.receptor_cuit) ? d.receptor_cuit : '', out = [];
    if (cuit && C.rs.some(function (x) { return x !== rs && soloNum(x.cuit) === cuit; })) return null;   // ese CUIT ya es de otra razón social
    var trozos = function (s) { return _normEst(s).split(/[^a-z0-9]+/).filter(Boolean); }, igual = !!rs && nomRs(R.nombre) === nomRs(d.receptor_razon_social);
    var ci = _normEst(d.receptor_condicion_iva), cf = /inscripto/.test(ci) ? 'Responsable Inscripto' : /monotribut/.test(ci) ? 'Monotributista' : /exento/.test(ci) ? 'Exento' : '';
    var f = function (k, lbl, crm, fac, num, si) { out.push({ k: k, lbl: lbl, crm: crm || '', fac: fac, num: num, si: !rs || si }); };
    if (d.receptor_razon_social && !igual) f('nombre', 'Razón social', R.nombre, d.receptor_razon_social, false, false);
    if (cuit && soloNum(R.cuit) !== cuit) f('cuit', 'CUIT', R.cuit, cuit.replace(/^(\d\d)(\d{8})(\d)$/, '$1-$2-$3'), true, igual || !fcCuitOk(soloNum(R.cuit)) && razones().length === 1);
    if (cf && R.condicion_fiscal !== cf) f('condicion_fiscal', 'Condición fiscal', R.condicion_fiscal, cf, false, igual && !R.condicion_fiscal);
    if (d.receptor_domicilio) { var T = trozos(d.receptor_domicilio); if (!R.direccion || !trozos(R.direccion).every(function (x) { return T.indexOf(x) >= 0; })) f('direccion', 'Domicilio', R.direccion, d.receptor_domicilio, false, igual && !R.direccion); }
    return out.length ? { rs: rs, filas: out, nueva: !!d.receptor_razon_social && !igual } : null;
  }
  function pintarDif() {
    var X = difCliente(), box = $('cb-dif'); box.hidden = !X; if (!X) { box.innerHTML = ''; return; }
    box.innerHTML = '<span class="fl ft-lbl">' + (X.rs ? 'Datos de ' + esc(X.rs.nombre) + ' distintos a la factura' : 'El cliente no tiene razón social') + '</span>' +
      '<div class="cb-dif cb-dif-h"><span></span><span></span><span>En el CRM</span><span>En la factura</span></div>' +
      X.filas.map(function (f) { var c = f.num ? ' class="ui-num"' : '';
        return '<label class="cb-dif"><input type="checkbox" data-k="' + f.k + '"' + (f.si ? ' checked' : '') + (X.rs ? '' : ' disabled') + '><span>' + f.lbl + '</span><span' + c + '>' + esc(f.crm || 'Sin cargar') + '</span><span' + c + '>' + esc(f.fac) + '</span></label>'; }).join('') +
      '<div class="cb-dif-ac">' + (X.nueva ? '<button type="button" class="btn bg sm" data-dif="nueva">Agregar como razón social nueva</button>' : '') + (X.rs ? '<button type="button" class="btn bg sm" data-dif="act">Actualizar cliente</button>' : '') + '</div>';
  }
  async function guardarCliente(b, nueva) {
    var X = difCliente(), p = {}, r, d = C.leido.datos, antes = C.rs.map(function (x) { return x.id; }), eid = C.emp[v('cb-emp')]; if (!X) return;
    X.filas.forEach(function (f) { if (nueva || $('cb-dif').querySelector('[data-k="' + f.k + '"]').checked) p[f.k] = f.fac; });
    if (!Object.keys(p).length) return toast('Tildá qué dato actualizar', 'err');
    b.disabled = true;
    if (nueva) {
      var cf = X.filas.find(function (f) { return f.k === 'condicion_fiscal'; });
      r = await db().rpc('guardar_ficha_empresa', { p: { empresa: { id: eid }, razones: [{ razon: d.receptor_razon_social, cuit: p.cuit || '', condicion: cf ? cf.fac : (X.rs || {}).condicion_fiscal || '', direccion: d.receptor_domicilio, defecto: !X.rs }] } });
    } else r = await db().from('razones_sociales').update(p).eq('id', X.rs.id).select('id');
    if (r.error || !nueva && !(r.data || []).length) { b.disabled = false; return toast('No se pudo guardar: ' + ((r.error || {}).message || 'sin cambios'), 'err'); }
    var q = await db().from('razones_sociales').select('*').order('por_defecto', { ascending: false });
    if (q.error) { b.disabled = false; return toast('Se guardó, pero no se pudo volver a leer: ' + q.error.message, 'err'); }
    C.rs = q.data;
    pintarRs(nueva ? (C.rs.find(function (x) { return x.empresa_id === eid && antes.indexOf(x.id) < 0; }) || {}).id : X.rs.id);
    toast(nueva ? 'Razón social agregada' : 'Cliente actualizado', 'ok');
  }
  function pintarArch() { $('cb-adj-t').textContent = C.archivo ? C.archivo.name : 'PDF de la factura'; $('cb-adj-b').textContent = C.archivo ? 'Cambiar' : 'Adjuntar'; }
  async function elegirPdf(f) {
    if (!f) return;
    if (!fcArchivoOk(f)) return toast('Tiene que ser un PDF o una imagen (JPG, PNG)', 'err');
    C.archivo = f; pintarArch();
    if (C.manual) return;   // Carga manual: se adjunta, no se lee
    C.leido = null; $('cb-leido').hidden = false; $('cb-leido').innerHTML = '<div class="u-s11-mt">Leyendo la factura…</div>';
    try { aplicarLeido(await leerFactura(f, false)); }
    catch (e) { $('cb-leido').innerHTML = '<div class="u-s11 ui-p-pendiente">' + esc(e.message) + ' · completá los datos a mano.</div>'; }
  }
  // Cada renglón leído busca su desarrollo entre lo que el cliente tiene para facturar, por importe y por palabras en común (10/12/2026).
  // Si hay empate o no alcanza, la línea queda con su concepto e importe y el desarrollo se elige a mano
  var PAL_NO = /^(de|del|la|las|el|los|al|en|con|por|para|una?|ia|mmr?|mantenimiento|mensual|servicios?|desarrollo|cuotas?|mes|adelanto|saldo|resolucion|enero|febrero|marzo|abril|mayo|junio|julio|agosto|sep?tiembre|octubre|noviembre|diciembre|20\d\d)$/;
  function palabras(s) {
    return _normEst(s).split(/[^a-z0-9]+/).map(function (x) { return /^\d+$/.test(x) ? String(Number(x)) : /^(sop|tkts?|tickets?)$/.test(x) ? 'soporte' : x; })
      .filter(function (x, i, A) { return x && !PAL_NO.test(x) && A.indexOf(x) === i && (x.length > 2 || /^\d+$/.test(x)); });
  }
  function proponerLineas() {
    var D = C.leido.datos, id = C.emp[v('cb-emp')], devs = [], usados = {};
    var its = D.items.length ? D.items : D.total > 0 ? [{ concepto: D.detalle, importe: D.total }] : [];
    if (id && !esNC()) proyectosDe(id).forEach(function (p) { desarrollosDe(p.id).forEach(function (d) {
      if (d.es_mantenimiento ? C.mens[d.id] : Number(d.saldo) > 1) devs.push({ d: d, w: palabras(d.titulo + ' ' + p.nombre), m: [esperado(d), Number((C.ipc[d.id] || {}).cuota_sugerida) || 0, d.es_mantenimiento ? 0 : Number(d.saldo)] }); }); });
    var R = its.map(function (it) {
      var w = palabras(it.concepto);
      return devs.map(function (x) {
        var plata = x.m.some(function (m) { return m > 0 && Math.abs(m - it.importe) <= 1; });
        var pal = w.reduce(function (a, p) { return a + (x.w.some(function (q) { return q === p || p.length > 4 && q.length > 4 && (q.indexOf(p) === 0 || p.indexOf(q) === 0); }) ? (/^\d+$/.test(p) ? 2 : 1) : 0); }, 0);
        return { id: x.d.id, pts: (plata ? 10 : 0) + pal, vale: plata || pal >= 2 || its.length === 1 && devs.length === 1 };
      });
    }), dev = its.map(function () { return ''; });
    for (;;) {   // primero lo más claro; cada desarrollo se usa una vez
      var mejor = null;
      R.forEach(function (r, i) {
        if (dev[i]) return; var L = r.filter(function (x) { return !usados[x.id]; }).sort(function (a, b) { return b.pts - a.pts; });
        if (L[0] && L[0].vale && !(L[1] && L[1].pts === L[0].pts) && (!mejor || L[0].pts > mejor.pts)) mejor = { i: i, id: L[0].id, pts: L[0].pts };
      });
      if (!mejor) break; dev[mejor.i] = mejor.id; usados[mejor.id] = true;
    }
    C.lin = []; C.ei = -1; its.forEach(function (it, i) { C.lin.push(linea(dev[i], it)); });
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
    // Si la lectura cruzó los CUIT (el receptor quedó con el de GIWA y el emisor es un cliente), se dan vuelta
    if (C.propios.indexOf(d.receptor_cuit) >= 0 && C.propios.indexOf(d.emisor_cuit) < 0 && C.rs.some(function (x) { return soloNum(x.cuit) === d.emisor_cuit || !!d.emisor_razon_social && nomRs(x.nombre) === nomRs(d.emisor_razon_social); })) {
      var cr = d.receptor_cuit; d.receptor_cuit = d.emisor_cuit; d.emisor_cuit = cr;
      cr = d.receptor_razon_social; d.receptor_razon_social = d.emisor_razon_social; d.emisor_razon_social = cr;
    }
    // El cliente: por CUIT (si lo comparten varias, la del mismo nombre); si no, por nombre, sin mirar S.A. o S.R.L.
    var nl = nomRs(d.receptor_razon_social), mismo = function (x) { return !!nl && nomRs(x.nombre) === nl; };
    var porC = d.receptor_cuit ? C.rs.filter(function (x) { return soloNum(x.cuit) === d.receptor_cuit; }) : [], porN = C.rs.filter(mismo);
    var rz = porC.filter(mismo)[0] || porC[0] || (porN.length === 1 ? porN[0] : null), nombres = Object.keys(C.emp);
    var emp = rz ? nombres.find(function (e) { return C.emp[e] === rz.empresa_id; }) : nombres.filter(function (e) { return nl && nomRs(e) === nl; })[0], antes = v('cb-emp');
    if (C.modo === 'editar') emp = '';   // al editar, el cliente y la línea quedan como están
    else if (emp && ![].some.call($('cb-emp').options, function (o) { return o.value === emp; })) {
      extra.push(emp + ' no tiene nada pendiente de facturar ni de cobrar: revisá el estado o el saldo del proyecto');
    } else if (emp) $('cb-emp').value = emp;
    else if (d.receptor_cuit || nl) extra.push('No encontré a ' + [d.receptor_razon_social, d.receptor_cuit && 'CUIT ' + d.receptor_cuit].filter(Boolean).join(' · ') + ': elegí el cliente. Si la factura es de un proveedor, va en Gastos');
    C.leido.extra = extra;
    if (C.modo !== 'editar' && (C.ia || !C.lin.length || v('cb-emp') !== antes)) proponerLineas();
    pintarRs(rz && rz.empresa_id === C.emp[v('cb-emp')] ? rz.id : (razonSel() || {}).id); pintarFilas(); pintarLeido();
  }
  // Arriba, sólo lo que hay que mirar: lo leído ya está en los campos
  function pintarLeido() {
    var L = C.leido, rev = L.revisar.concat(L.extra || []), box = $('cb-leido');
    box.innerHTML = (L.cargada ? '<div class="u-s11 ui-p-error">Este comprobante ya está cargado: no se puede guardar de nuevo.</div>' : '') + rev.map(function (x) { return '<div class="u-s11 ui-p-pendiente">' + esc(x) + '</div>'; }).join('');
    box.hidden = !box.innerHTML;
  }
  // Lo que no cierra entre lo leído y lo que se va a guardar
  function inconsistencias() {
    var L = C.leido; if (!L) return [];
    var d = L.datos, t = partes().reduce(function (a, p) { return a + p.monto; }, 0), out = L.revisar.concat(L.extra || []);
    if (d.total > 0 && Math.abs(t - d.total) > 1) out.push('Las líneas suman ' + dec(t) + ' y la factura dice ' + dec(d.total));
    if (d.moneda && d.moneda !== v('cb-mon')) out.push('La factura está en ' + d.moneda + ' y se guarda en ' + v('cb-mon'));
    return out;
  }
  function partes() {
    return C.lin.filter(function (l) { return l.monto > 0 && l.item; }).map(function (l) {
      return { proy_id: l.proy, item_id: l.item, monto: l.monto, cuota_nro: l.cuota, concepto: l.concepto.trim() };
    });
  }
  function total() {
    var t = C.lin.reduce(function (a, l) { return a + l.monto; }, 0), D = C.leido && C.leido.datos;
    $('cb-total').textContent = t ? plata(t) : '—';
    $('cb-dice').innerHTML = D && D.total > 0 && Math.abs(t - D.total) > 1 ? 'La factura dice <span class="ui-num">' + plata(D.total) + '</span>' : '';
    $('cb-usd').textContent = t && C.tc && v('cb-mon') !== 'USD' ? '= USD ' + dec(t / C.tc) : '';
    pintarArca();
  }

  async function abrir(modo, ctx, opts) {
    C.modo = modo; C.onSave = (opts || {}).onSave || null; C.ia = !!(opts || {}).ia; C.manual = !!(opts || {}).manual; ctx = ctx || {};
    try {
      await cargar();
      var emps = Object.keys(C.emp), LS = (ctx.lineas || [{ item_id: ctx.item_id }]).filter(function (x) { return C.devs[x.item_id]; }), d0 = LS.length ? C.devs[LS[0].item_id] : null, p0 = d0 && C.proys.find(function (p) { return p.id === d0.proyecto_id; });
      var e0 = ctx.empresa || (p0 && emps.find(function (e) { return C.emp[e] === p0.empresa_id; })) || '';
      C.lin = []; C.ei = -1; C.leido = null; C.fijo = modo === 'factura' ? LS.map(function (x) { return x.item_id; }) : []; C.cid = '';   // lo que se abrió desde su línea siempre está
      LS.forEach(function (x) { C.lin.push(linea(x.item_id, null, x.periodo)); });
      var pago = modo === 'pago', ed = modo === 'editar';
      $('cb-tit').textContent = pago ? 'Registrar pago' : ed ? 'Editar factura' : C.ia ? 'Carga con IA' : C.manual ? 'Carga manual' : 'Nueva factura';
      $('cb-filas-t').textContent = pago ? 'QUÉ SE COBRA' : 'QUÉ SE FACTURA';
      if (C.ia) $('cb-adj').parentNode.prepend($('cb-adj')); else $('cb-arca').before($('cb-adj'));   // con IA, el archivo arriba
      $('cb-fc').hidden = pago; $('cb-adj').hidden = pago; $('cb-forma-w').hidden = !pago; $('cb-otra').hidden = pago || ed;
      C.archivo = null; $('cb-file').value = ''; pintarArch();
      $('cb-leido').hidden = true; $('cb-leido').innerHTML = '';
      // Nueva factura sin fecha de depósito: el pago se registra después, con Registrar pago (12/11/2026)
      $('cb-dep-w').hidden = !pago; $('cb-dep-l').innerHTML = 'Fecha del pago <span class="req">*</span>';
      $('cb-nro').value = ''; $('cb-tipo').value = 'Factura C'; $('cb-mon').value = 'ARS'; pintarEmps(e0);
      $('cb-fecha').value = C.ia ? '' : isoMas(0); $('cb-dep').value = pago ? isoMas(0) : '';
      $('cb-info').textContent = pago ? 'Queda como cobro sin comprobante, con el pago ya registrado. La factura se puede cargar después.'
                                      : '';
      if (ed) editarCargar(ctx.c);
      pintarRs(); pintarFilas();
      if (ed) { var ir = razones().findIndex(function (x) { return x.nombre === ctx.c.razon_social_fc; }); if (ir >= 0) pintarRs(razones()[ir].id); }
      if (!pago && !ed && !C.ia) proxNro();   // con IA, lo que no se leyó queda vacío
      openM('m-cobro');
      return true;
    } catch (e) { toast('No se pudo abrir: ' + e.message, 'err'); }
  }
  // Número sugerido (16/11/2026): la última Factura de quien factura + 1, en su punto de venta (0005-00000050)
  async function proxNro() {
    var yo = (CRM_USUARIO && CRM_USUARIO.mail) || ''; if (!yo) return;
    var r = await db().from('v_cobros').select('nro_factura,fecha_comp').eq('factura_owner', yo).ilike('tipo_comp', 'Factura%').order('fecha_comp', { ascending: false }).limit(60);
    var ar = await db().from('arca_emisores').select('punto_venta').eq('mail', yo).maybeSingle(), pvArca = Number((ar.data || {}).punto_venta) || 0;   // el de Facturar desde ARCA lo numera ARCA
    var pv = '', max = 0;
    (r.data || []).forEach(function (c) { var m = String(c.nro_factura || '').match(/^(\d+)-(\d+)$/); if (!m || Number(m[1]) === pvArca) return; if (!pv) pv = m[1]; if (Number(m[1]) === Number(pv)) max = Math.max(max, Number(m[2])); });
    var inp = $('cb-nro'); if (!pv || !inp || inp.value) return;
    inp.value = String(Number(pv)).padStart(4, '0') + '-' + String(max + 1).padStart(8, '0');
  }
  window.abrirFactura = function (ctx, opts) { return abrir('factura', ctx, opts); };
  // Horas de soporte ya hechas: abre Nueva factura con su línea. Quedan autorizadas recién al guardar la factura (17/12/2026);
  // si se cancela, siguen pendientes. Sin paso previo ni «Deshacer». x: { id, titulo, monto }
  window.autorizarSoporte = function (x, alGuardar) { return abrirFactura({ item_id: x.id }, { onSave: alGuardar }); };
  // Carga con IA (09/12/2026): primero el archivo; leído, abre Nueva factura completa. Si no se pudo leer, sigue a mano con el adjunto
  window.abrirFacturaIA = function (opts) {
    var m = armarModal('m-cobro-ia', 'Carga con IA', '<div class="cb-adj cb-adj-g" id="ci-z"></div>', '<button class="btn bg" data-cerrar="m-cobro-ia">Cancelar</button>');
    var z = $('ci-z'), vez = C.vezIA = (C.vezIA || 0) + 1, leyendo = false;
    var vivo = function () { return vez === C.vezIA && m.classList.contains('open'); };   // se cerró mientras leía: no abre nada
    var aMano = '<div class="cb-adj-ac"><button type="button" class="btn bg sm" id="ci-m">Cargar a mano con este archivo</button></div>';   // también mientras lee (15/12/2026)
    async function manual(f) { closeM('m-cobro-ia'); if (await abrir('factura', {}, Object.assign({}, opts, { manual: true }))) elegirPdf(f); }
    function pedir(error, f) {
      leyendo = false;
      z.innerHTML = (error ? '<div class="ui-p-pendiente">' + esc(error) + '</div>' : '') + '<div>Arrastrá la factura acá</div><div class="u-s11">PDF, JPG o PNG</div>' +
        '<input type="file" id="ci-file" class="ui-arch-inp" accept="' + FC_ACEPTA + '" hidden><div class="cb-adj-ac"><button type="button" class="btn bp sm" id="ci-b">' + (error ? 'Elegir otro archivo' : 'Elegir archivo') + '</button>' +
        '</div>' + (f ? aMano : '');
      $('ci-b').onclick = function () { $('ci-file').click(); };
      $('ci-file').onchange = function () { leer(this.files[0]); };
      if (f) $('ci-m').onclick = function () { manual(f); };
    }
    async function leer(f) {
      if (!f || leyendo) return;
      if (!fcArchivoOk(f)) return toast('Tiene que ser un PDF o una imagen (JPG, PNG)', 'err');
      leyendo = true; delete m.dataset.sucio; z.innerHTML = '<div class="spin"></div><div>Leyendo ' + esc(f.name) + '…</div><div class="u-s11">Suele tardar unos segundos. Si la IA está saturada, puede llegar a un minuto.</div>' + aMano;
      $('ci-m').onclick = function () { manual(f); };
      var L;
      try { L = await leerFactura(f, false); } catch (e) { if (vivo()) pedir(e.message, f); return; }
      if (!vivo()) return;
      closeM('m-cobro-ia');
      if (!(await abrir('factura', {}, Object.assign({}, opts, { ia: true })))) return;
      C.archivo = f; pintarArch();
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
    C.cid = c.id; C.fijo = c.desarrollo_id ? [c.desarrollo_id] : [];
    C.ei = 0; C.lin = [{ proy: c.proyecto_id || '', item: c.desarrollo_id || '', concepto: c.concepto_fc || '', cuota: Number(c.cuota_nro) || 1, monto: Number(usd ? c.total_usd : c.monto_ars) || 0, ren: false, leida: null }];
    if (c.tipo_comprobante && ![].some.call($('cb-tipo').options, function (o) { return o.value === c.tipo_comprobante; })) $('cb-tipo').insertAdjacentHTML('beforeend', '<option>' + esc(c.tipo_comprobante) + '</option>');
    $('cb-tipo').value = c.tipo_comprobante || 'Factura C'; $('cb-nro').value = c.comprobante_nro || '';
    $('cb-fecha').value = String(c.comprobante_fecha || '').slice(0, 10); $('cb-mon').value = usd ? 'USD' : 'ARS';
    if (c.link_fc) { $('cb-adj-t').innerHTML = 'Ya tiene el PDF (<a class="ui-lnk ui-azul" href="' + esc(c.link_fc) + '" target="_blank" rel="noopener">ver</a>)'; $('cb-adj-b').textContent = 'Cambiar'; }
    $('cb-info').textContent = 'Sin pago registrado: se puede corregir. Un cobro ya pagado no se edita, sólo se comenta.';
  }
  async function guardarEdicion() {
    var P = partes(), rs = razonSel(), p0 = P[0];
    if (!p0) return toast('Elegí el desarrollo y poné el monto', 'err');
    if (!v('cb-nro')) return toast('Falta el número de la factura', 'err');
    var inc = inconsistencias().filter(function (x) { return !/ya est[aá] cargad/i.test(x); });
    if (inc.length && !(await ask('Revisá antes de guardar:\n\n• ' + inc.join('\n• '), 'La factura tiene diferencias', { ok: 'Guardar igual' }))) return;
    if (!(await ask('Se corrige ' + v('cb-tipo') + ' ' + v('cb-nro') + ' por ' + plata(p0.monto) + ' de ' + v('cb-emp') + '.', 'Editar factura', { ok: 'Guardar' }))) return;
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
    if (!C.lin.length) return toast('Agregá al menos un desarrollo', 'err');
    if (C.lin.some(function (l) { return !l.item; })) return toast('Elegí el desarrollo de cada línea', 'err');
    if (P.length < C.lin.length) return toast('Poné el monto de cada línea', 'err');
    if (pago && !v('cb-dep')) return toast('Falta la fecha del pago', 'err');
    if (!pago && !v('cb-nro')) return toast('Falta el número de la factura', 'err');
    if (C.ia && !v('cb-fecha')) return toast('Falta la fecha de la factura', 'err');
    var total = P.reduce(function (a, p) { return a + p.monto; }, 0), rs = razonSel();
    if (!pago && C.leido && C.leido.cargada) return toast('Este comprobante ya está cargado', 'err');
    var inc = pago ? [] : inconsistencias();
    if (inc.length && !(await ask('Revisá antes de guardar:\n\n• ' + inc.join('\n• '), 'La factura tiene diferencias', { ok: 'Guardar igual' }))) return;
    if (!(await ask((pago ? 'Se registra un pago de ' : 'Se guarda ' + v('cb-tipo') + ' ' + v('cb-nro') + ' por ') + plata(total) + ' de ' + v('cb-emp') + '.' + (C.archivo ? '\n\nEl PDF va a la carpeta de Drive de quien factura.' : ''), pago ? 'Registrar pago' : 'Guardar factura', { ok: 'Guardar' }))) return;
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
      // Horas de soporte en Nuevo ya facturadas: quedan autorizadas, para que no sigan en «Autorizar y facturar» (10/12/2026)
      if (!pago && !nc) for (var k = 0; k < P.length; k++) {
        var sd = C.devs[P[k].item_id]; if (!sd || sd.tipo_id !== 'SOP' || _canonSol(sd.estado_id) !== 'nueva') continue;
        var au = await db().rpc('autorizar_soporte', { did: sd.id });
        if (au.error && !/no están por autorizar/i.test(au.error.message)) toast('Las horas de soporte no se pudieron autorizar: ' + au.error.message, 'err');
      }
      if (rs && razones().length > 1 && ids.length) { var u = await db().from('cobros').update({ razon_social_fc: rs.nombre, cuit_destino: rs.cuit || '' }).in('id', ids); if (u.error) toast('La razón social no se pudo guardar: ' + u.error.message, 'err'); }
      toast(pago ? 'Pago registrado' : 'Factura guardada · ' + r.data.filas + ' fila(s)', 'ok');
      if (C.onSave) C.onSave();
      if (!pago && !nc) await ofrecerMail(P, total, rs, pdfId);
      if (otra) { $('cb-nro').value = ''; C.archivo = null; $('cb-file').value = ''; pintarArch(); C.leido = null; $('cb-leido').hidden = true; await cargar(); C.fijo = []; C.lin = []; relistar(); }
      else closeM('m-cobro');
    } catch (e) { toast(e.message, 'err'); }
    fin();
  }
  // Recién guardada: el mail con la factura, con su plantilla y el PDF, queda como borrador en Mails por enviar (11/12/2026);
  // ahí se revisa y sale desde administracion@ recién con «Enviar».
  // x: { emp, empresa_id, nro, fecha } si no viene de esta ventana (Facturar desde ARCA)
  async function ofrecerMail(P, total, rs, pdfId, x) {
    var usd = !x && v('cb-mon') === 'USD'; x = x || { emp: v('cb-emp'), empresa_id: C.emp[v('cb-emp')] || '', nro: v('cb-nro'), fecha: v('cb-fecha') };
    var para = rs && String(rs.mail_facturacion || '').trim();
    if (!para) return toast('No hay Mail de facturación en la razón social: el mail no se preparó', 'inf');
    var dos = function (n) { return (usd ? 'USD ' : '$ ') + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    try {
      // Los datos para el pago son los de quien emite la factura (Configuración › Usuarios · 24/11/2026): si falta alguno, no se arma
      var u = await db().from('usuarios').select('titular,cuit,banco,cbu,alias').eq('mail', (CRM_USUARIO && CRM_USUARIO.mail) || '').maybeSingle();
      if (u.error) throw new Error(u.error.message);
      var B = u.data || {}, falta = [['titular', 'Titular'], ['cuit', 'CUIT'], ['banco', 'Banco'], ['cbu', 'CBU'], ['alias', 'Alias']].filter(function (x) { return !B[x[0]]; }).map(function (x) { return x[1]; });
      if (falta.length) return toast('El mail no se preparó: cargá ' + falta.join(', ') + ' en Configuración › Usuarios', 'err');
      toast('Preparando el mail…', 'inf');
      var r = await puente('mailFacturaVer', { para: para, cliente: x.emp, numero: x.nro, fecha_emision: ff(x.fecha), concepto: P[0].concepto,
        monto: dos(total), pdf_id: pdfId, banco: B, detalle: P.map(function (l) { return { concepto: l.concepto, monto: dos(l.monto) }; }) });
      await mailPorEnviar({ tipo: 'factura', para: r.para, asunto: r.asunto, html: r.html, pdf_id: pdfId, pdf_nombre: 'Factura ' + x.nro + '.pdf',
        empresa_id: x.empresa_id, desarrollo_id: P[0].item_id || '' }, 'El mail de la factura quedó en Mails por enviar');
    } catch (e) { toast(e.message, 'err'); }
  }

  window.mailFactura = ofrecerMail;
  // Lo que hay para facturar, con la misma lista y las mismas propuestas de Nueva factura (lo usa Facturar desde ARCA)
  window.cobroFacturables = async function () {
    C.modo = 'factura'; C.lin = []; C.fijo = []; $('cb-tipo').value = 'Factura C';
    await cargar();
    var L = []; Object.keys(C.emp).forEach(function (e) { proyectosDe(C.emp[e]).forEach(function (p) { desarrollosDe(p.id).forEach(function (d) {
      var l = linea(d.id); L.push({ empresa: e, item_id: d.id, titulo: d.titulo || d.id, proyecto: p.nombre || '', concepto: l.concepto, cuota: l.cuota, monto: l.monto, ipc: Number((C.ipc[d.id] || {}).cuota_sugerida) || 0 });
    }); }); });
    return { items: L, empresas: C.emp, razones: C.rs };
  };

  // ── Mails por enviar (11/12/2026): todo mail nace como borrador y se revisa en una sola bandeja ──
  // mailPorEnviar guarda un borrador de Administración (sale desde administracion@). p = { tipo, para, asunto, html, pdf_id, pdf_nombre, empresa_id, desarrollo_id }
  window.mailPorEnviar = async function (p, aviso) {
    var r = await db().rpc('mail_borrador', { p: p }); if (r.error) throw new Error(r.error.message);
    toast(aviso || 'El mail quedó en Mails por enviar', 'ok');
    if (VISTAS.mails && VISTAS.mails.precargar) VISTAS.mails.precargar().catch(function () {});   // el número del menú
  };

  // ── Ventana de revisión de mails (17/11/2026 · desde 11/12/2026, la de Mails por enviar) ──
  // Para, asunto, texto con formato (negrita, cursiva, lista, link) y adjuntos. Descartar o Enviar.
  //   via 'admin': sale desde administracion@ por el Puente, con CC, CCO, adjuntos y el PDF de Drive
  //   via 'cola':  Soporte, lo manda el cartero (sin CC, CCO ni adjuntos)
  var MA = { adj: [] };
  function maAdjPintar() {
    var l = document.getElementById('ma-adj-l'); if (!l) return;
    l.innerHTML = (MA.pdf ? '<div class="ui-linea"><span class="ui-f1">' + ico('documento') + ' ' + esc(MA.pdf) + '</span><span class="ui-nota-t">factura</span></div>' : '') +
      MA.adj.map(function (a, k) { return '<div class="ui-linea"><span class="ui-f1">' + ico('clip') + ' ' + esc(a.nombre) + '</span><button type="button" class="ui-ib" data-ma-quitar="' + k + '" data-tip="Quitar" aria-label="Quitar ' + esc(a.nombre) + '">' + ico('cerrar') + '</button></div>'; }).join('');
  }
  // Descartar: desde la ventana o desde la fila de Mails por enviar (15/12/2026)
  window.mailDescartar = async function (o, fin) {
    if (!(await ask('«' + (o.asunto || 'Sin asunto') + '» para ' + (o.para || '—') + ' no se manda.', '¿Descartar el mail?', { ok: 'Descartar' }))) return;
    var r = await db().rpc('soporte_mail_descartar', { mid: o.id });
    if (r.error) return toast(r.error.message, 'err');
    toast('Descartado', 'ok'); fin();
  };
  window.mailAdmin = function (o) {
    MA = { adj: [], pdf: o.pdf_id ? (o.pdf_nombre || 'Factura.pdf') : '', pdf_id: o.pdf_id || '' };
    var admin = o.via === 'admin', fin = function () { closeM('m-madmin'); if (o.onFin) o.onFin(); };
    var m = document.getElementById('m-madmin');
    if (!m) {
      m = document.createElement('div'); m.className = 'mo'; m.id = 'm-madmin';
      var bt = function (c, t, i) { return '<button type="button" class="btn bg xs" data-ma-cmd="' + c + '" title="' + t + '">' + i + '</button>'; };
      m.innerHTML = '<div class="md"><div class="mh"><span class="mt2">Revisar mail</span>' +
        '<button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-madmin">' + ico('cerrar') + '</button></div><div class="mb2">' +
        '<div class="ui-nota-t" id="ma-de"></div>' +
        '<div class="fg"><label class="fl" for="ma-para">Para</label><input class="fc" id="ma-para"></div>' +
        // CC y CCO (18/11/2026): opcionales, varios separados por coma
        '<div class="g2" id="ma-cc-g"><div class="fg"><label class="fl" for="ma-cc">CC</label><input class="fc" id="ma-cc"></div>' +
          '<div class="fg"><label class="fl" for="ma-cco">CCO</label><input class="fc" id="ma-cco"></div></div>' +
        '<div class="fg"><label class="fl" for="ma-as">Asunto</label><input class="fc" id="ma-as"></div>' +
        '<div class="u-row8 u-mb6">' + bt('bold', 'Negrita', '<b>N</b>') + bt('italic', 'Cursiva', '<i>C</i>') + bt('insertUnorderedList', 'Lista', '•') + bt('createLink', 'Link', 'Link') + '</div>' +
        '<iframe class="sop-rev-mail" id="ma-fr" title="Texto del mail"></iframe>' +
        '<div class="fg u-mt10" id="ma-adj-g"><div class="u-row8"><span class="fl u-f1">Adjuntos</span><label class="btn bg xs">' + ico('clip') + ' Adjuntar<input type="file" id="ma-file" class="ui-arch-inp" multiple hidden></label></div><div id="ma-adj-l"></div></div>' +
        '</div><div class="mf"><button class="btn bg" id="ma-no">Descartar</button><button class="btn bp" id="ma-ok">Enviar</button></div></div>';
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
    document.getElementById('ma-de').textContent = admin ? 'De: GIWA {IA} - Administración · administracion@giwa-ia.com' : 'De: Soporte GIWA' + (o.de ? ' · ' + o.de : '');
    document.getElementById('ma-cc-g').hidden = !admin; document.getElementById('ma-adj-g').hidden = !admin;   // el cartero no manda CC, CCO ni adjuntos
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
      var html = f.contentDocument.body.innerHTML;
      b.disabled = true;
      try {
        if (!admin) {   // Soporte: a la cola del cartero
          var a = await db().rpc('mail_aprobar', { mid: o.id, para: para, asunto: as, html: html }); if (a.error) throw new Error(a.error.message);
          fin(); toast('Aprobado: sale en el próximo minuto', 'ok');
        } else {
          // Administración: se reserva (nadie más lo manda a la vez), sale por el Puente y queda enviado; si falla, vuelve a la bandeja
          var t = await db().rpc('mail_tomar', { mid: o.id, para: para, asunto: as, html: html }); if (t.error) throw new Error(t.error.message);
          var e;
          try { e = await puente('mailAdmin', { para: para, cc: document.getElementById('ma-cc').value.trim(), cco: document.getElementById('ma-cco').value.trim(),
            asunto: as, html: html, adjuntos: MA.adj, pdf_id: MA.pdf_id }); }
          catch (pe) { await db().rpc('mail_resultado', { mid: o.id, ok: false, error: pe.message }); throw pe; }
          var rr = await db().rpc('mail_resultado', { mid: o.id, ok: true });
          fin(); toast('Mail enviado desde administracion@ a ' + (e.enviado_a || para) + (e.aviso ? ' · ' + e.aviso : ''), 'ok');
          if (rr.error) toast('Salió, pero no quedó marcado como enviado: ' + rr.error.message, 'err');
        }
      } catch (er) { toast(er.message, 'err'); }
      b.disabled = false;
    };
    document.getElementById('ma-no').onclick = function () { mailDescartar(o, fin); };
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
    armarModal('m-aj', 'Actualizar IPC',
      '<div class="g2"><div class="fg"><label class="fl ft-lbl" for="aj-desde">Desde</label><input class="fc ui-num" type="month" id="aj-desde"></div>' +
        '<div class="fg"><label class="fl ft-lbl" for="aj-hasta">Hasta</label><input class="fc ui-num" type="month" id="aj-hasta"></div></div>' +
      '<div class="ft-info u-mb10" id="aj-info"></div><div class="u-ovx" id="aj-tabla"><div class="loading"><div class="spin"></div></div></div>',
      '<span class="ft-info u-f1" id="aj-pie"></span><button class="btn bg" data-cerrar="m-aj">Cancelar</button><button class="btn bp" id="aj-ok">Actualizar IPC</button>', 'md-xl');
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
    // Antes de guardar (30/12/2026): la cuota nueva y desde qué factura se usa, que puede ser una del mes anterior sin emitir
    var b = $('aj-ok'); b.disabled = true;
    var pf = await db().from('v_facturar_mensuales').select('item_id,periodo').in('item_id', filas.map(function (f) { return f.id; }));
    b.disabled = false;
    if (pf.error) return toast(pf.error.message, 'err');
    var plata = function (n) { return '$ ' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var det = filas.map(function (f) {
      var x = A.r.items.find(function (y) { return y.id === f.id; }), p = pf.data.find(function (y) { return y.item_id === f.id; });
      return (filas.length > 1 ? x.empresa + ' · ' + x.titulo + '\n' : '') + [f.monto > 0 ? (x.es_mant ? 'Nueva cuota: ' : 'Nuevo monto: ') + plata(f.monto) : '', f.vh > 0 ? (x.es_mant ? 'Nueva hora extra: ' : 'Nuevo valor hora: ') + plata(f.vh) : ''].filter(Boolean).join('\n') +
        '\nSe usa desde la próxima factura que emitas' + (p ? ': ' + p.periodo : '') + '.'; }).join('\n\n');
    if (!(await ask('Vas a guardar el nuevo valor. No se emite ninguna factura ahora.\n\n' + det, 'Guardar el ajuste por IPC', { ok: 'Guardar' }))) return;
    b.disabled = true;
    var r = await db().rpc('ipc_aplicar', { p: { filas: filas, hasta: hasta, alerta_id: A.o.alerta_id || '' } });
    if (r.error) { b.disabled = false; return toast(r.error.message, 'err'); }
    toast(r.data.ajustados === 1 ? 'Desarrollo ajustado' : r.data.ajustados + ' desarrollos ajustados', 'ok');
    closeM('m-aj');
    if (A.o.onSave) A.o.onSave();
  }
})();
