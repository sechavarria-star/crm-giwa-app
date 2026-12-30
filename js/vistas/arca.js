/* ══════════════════════════════════════════════════════════════════════
   arca.js · Administración › Facturar desde ARCA (30/12/2026)
   ──────────────────────────────────────────────────────────────────────
   Arma la Factura C (o la nota de crédito o débito que la corrige), la emite la función arca-facturar y queda cargada
   en Facturación. El id nace acá: si se corta la conexión, el mismo pedido se repite sin emitir dos veces.
   Emite quien figure en crm_giwa.arca_emisores; el documento está en js/arca-doc.js y lo pendiente sale de js/cobro.js.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var F = null, B = null, EMI = null, LISTA = [], YO = '', $ = function (id) { return document.getElementById(id); };
  function nuevo(t) { var h = isoMas(0); F = { id: crypto.randomUUID(), est: 'form', t: t || 'FC', emp: '', rs: '', lin: [], ed: -1, asoc: null, motivo: '', imp: 0, fecha: h, desde: h, hasta: h, vto: h, msg: '', fila: null }; }

  var dec = function (n) { return Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var $2 = function (n) { return '$ ' + dec(n); };
  var leerImp = function (s) { return Math.round((Number(String(s).replace(/[^\d,]/g, '').replace(',', '.')) || 0) * 100) / 100; };
  var nros = function (s) { return esc(s).replace(/\d[\d.,\/-]*\d|\d/g, '<span class="ui-num">$&</span>'); };
  var nom = function () { return ARCA_TIPOS[F.t][0]; };
  var razones = function () { return B.razones.filter(function (r) { return r.empresa_id === B.empresas[F.emp]; }); };
  var razon = function () { return razones().find(function (r) { return r.id === F.rs; }) || null; };
  var total = function () { return F.t === 'FC' ? F.lin.reduce(function (a, l) { return a + l.monto; }, 0) : F.imp; };
  var IVA = { 'responsable inscripto': 'Responsable Inscripto', 'exento': 'IVA Sujeto Exento', 'monotributista': 'Responsable Monotributo', 'monotributo': 'Responsable Monotributo', 'consumidor final': 'Consumidor Final' };
  function receptor() {
    if (F.t !== 'FC') return F.asoc.receptor;
    var r = razon(); return r ? { rs: r.nombre, cuit: String(r.cuit || '').replace(/\D/g, ''), iva: IVA[String(r.condicion_fiscal || '').trim().toLowerCase()] || '', dom: r.direccion || '' } : null;
  }

  function problema() {
    var c = receptor(), falta = [];
    if (F.t === 'FC') {
      if (!F.emp) return 'Elegí el cliente.';
      if (!c) return F.emp + ' no tiene razón social cargada. Se carga en Clientes.';
      if (!fcCuitOk(c.cuit)) falta.push('un CUIT válido');
      if (!c.iva) falta.push('la condición frente al IVA');
      if (falta.length) return 'Falta ' + falta.join(' y ') + ' de ' + c.rs + '. Se carga en Clientes; sin eso ARCA rechaza la factura.';
      if (!F.lin.length) return 'Agregá al menos un concepto.';
      if (F.lin.some(function (l) { return !(l.monto > 0) || !l.concepto.trim(); })) return 'Completá el concepto y el importe de cada línea.';
      if (!F.fecha || !F.desde || !F.hasta || !F.vto) return 'Completá las fechas.';
      if (F.hasta < F.desde) return 'El período termina antes de empezar.';
    } else {
      if (!F.motivo.trim()) return 'Escribí el motivo de la nota.';
      if (!(F.imp > 0)) return 'Completá el importe.';
      if (F.t === 'NC' && F.imp > Number(F.asoc.queda)) return 'El importe supera lo que queda de la factura: ' + $2(F.asoc.queda) + '.';
      if (!F.fecha || !F.vto) return 'Completá las fechas.';
      if (F.fecha < F.asoc.fecha) return 'La nota no puede ser anterior a la factura.';
    }
    if (F.vto < F.fecha) return 'El vencimiento no puede ser anterior a la fecha.';
    if (Math.abs(new Date(F.fecha) - new Date(isoMas(0))) > 10 * 864e5) return 'ARCA acepta hasta 10 días antes o después de hoy.';
    return '';
  }

  // ── El formulario ──
  function dato(t, v, num) { return '<div class="ui-linea"><span class="ar-l">' + t + '</span><span class="ui-f1' + (num ? ' ui-num' : '') + (v ? '' : ' ui-p-pendiente') + '">' + (v ? num ? esc(v) : nros(v) : 'Falta cargar') + '</span></div>'; }
  function campo(k, t, fijo) { return '<div class="fg"><label class="fl ft-lbl" for="ar-' + k + '">' + t + '</label><input class="fc ui-num" type="date" id="ar-' + k + '" data-ar-f="' + k + '" value="' + F[k] + '"' + fijo + '></div>'; }
  function formNota(fijo) {
    var a = F.asoc;
    return '<div class="ar-b ar-b0">' + dato('Factura', a.nro, true) + dato('Cliente', a.receptor.rs) + dato('Concepto', a.items.map(function (i) { return i.concepto; }).join(' / ')) + dato('Total', $2(a.total), true) +
        (Number(a.queda) !== Number(a.total) && F.est === 'form' ? dato('Queda', $2(a.queda), true) : '') + '</div>' +
      '<div class="fg"><label class="fl ft-lbl" for="ar-motivo">Motivo</label><input class="fc" id="ar-motivo" value="' + esc(F.motivo) + '"' + fijo + '></div>' +
      '<div class="ar-fechas"><div class="fg"><label class="fl ft-lbl" for="ar-imp">Importe</label><input class="fc ui-num" inputmode="decimal" id="ar-imp" value="' + (F.imp ? dec(F.imp) : '') + '"' + fijo + '></div>' +
        campo('fecha', 'Fecha de la nota', fijo) + (F.t === 'ND' ? campo('vto', 'Vencimiento del pago', fijo) : '') + '</div>';
  }
  function linea(l, i) {
    var ok = F.est === 'form';
    return '<div class="ui-linea"><span class="ui-f1">' + nros(l.concepto) + '<div class="ui-nota-t">' + esc(l.proyecto) + '</div>' +
        (ok && l.ipc ? '<div class="ui-nota-t ui-p-pendiente">Corresponde ajuste por IPC: cuota sugerida <span class="ui-num">' + $2(l.ipc) + '</span></div>' : '') + '</span><span class="ui-num u-nw">' + $2(l.monto) + '</span>' +
        (ok ? uiIb('editar', 'Editar', '', 'data-ar="editar" data-i="' + i + '"') + uiIb('cerrar', 'Quitar', '', 'data-ar="quitar" data-i="' + i + '"') : '') + '</div>' +
      (ok && F.ed === i ? '<div class="ar-ed"><div class="fg"><label class="fl" for="ar-e-c">Concepto</label><input class="fc" id="ar-e-c" data-ar-e="concepto" value="' + esc(l.concepto) + '"></div>' +
        '<div class="fg"><label class="fl" for="ar-e-q">Cuota</label><input class="fc u-tr ui-num" type="number" min="1" id="ar-e-q" data-ar-e="cuota" value="' + esc(l.cuota) + '"></div>' +
        '<div class="fg"><label class="fl" for="ar-e-m">Importe</label><input class="fc u-tr ui-num" inputmode="decimal" id="ar-e-m" data-ar-e="monto" value="' + dec(l.monto) + '"></div>' +
        '<button type="button" class="btn bg sm" data-ar="listo">Listo</button></div>' : '');
  }
  function form() {
    var fijo = F.est !== 'form' ? ' disabled' : ''; if (F.t !== 'FC') return formNota(fijo);
    var c = receptor(), R = F.emp ? razones() : [], libres = B.items.filter(function (x) { return x.empresa === F.emp && !F.lin.some(function (l) { return l.item_id === x.item_id; }); });
    var emps = B.items.map(function (x) { return x.empresa; }).concat(F.emp || []).filter(function (e, i, L) { return L.indexOf(e) === i; }).sort(function (a, b) { return a.localeCompare(b, 'es'); });
    return '<div class="fg"><label class="fl ft-lbl" for="ar-emp">Cliente</label><select class="fc" id="ar-emp"' + fijo + '><option value="">— Elegí el cliente —</option>' +
        emps.map(function (e) { return '<option' + (e === F.emp ? ' selected' : '') + '>' + esc(e) + '</option>'; }).join('') + '</select></div>' +
      (R.length > 1 ? '<div class="fg u-mt10"><label class="fl ft-lbl" for="ar-rs">Razón social</label><select class="fc" id="ar-rs"' + fijo + '>' + R.map(function (r) { return '<option value="' + esc(r.id) + '"' + (r.id === F.rs ? ' selected' : '') + '>' + esc(r.nombre) + '</option>'; }).join('') + '</select></div>' : '') +
      (F.emp ? (c ? '<div class="ar-b">' + (R.length > 1 ? '' : dato('Razón social', c.rs)) + dato('CUIT', c.cuit, true) + dato('Condición IVA', c.iva) + dato('Domicilio', c.dom) + '</div>' : '') +
        '<div class="ar-b"><span class="fl ft-lbl">Conceptos</span>' + F.lin.map(linea).join('') +
          (F.est === 'form' && libres.length ? '<div class="ar-add"><select class="fc" id="ar-dev" aria-label="Agregar desarrollo"><option value="">— Agregar desarrollo —</option>' +
            libres.map(function (x) { return '<option value="' + esc(x.item_id) + '">' + esc(x.proyecto + ' › ' + x.titulo) + '</option>'; }).join('') + '</select></div>' : '') + '</div>' : '') +
      '<div class="ar-fechas">' + campo('fecha', 'Fecha de la factura', fijo) + campo('vto', 'Vencimiento del pago', fijo) + campo('desde', 'Período desde', fijo) + campo('hasta', 'Período hasta', fijo) + '</div>';
  }

  // ── Vista previa y comprobante ──
  function actual() {
    if (F.est === 'ok') return arcaDeFila(F.fila);
    return { t: F.t, prueba: EMI.entorno !== 'prod', emi: { pv: String(EMI.punto_venta).padStart(5, '0'), nombre: EMI.nombre, cuit: EMI.cuit, dom: EMI.domicilio, iibb: EMI.iibb, ini: ff(EMI.inicio) }, pago: EMI.pago, cli: receptor(), nro: '',
      fecha: F.fecha, desde: F.t === 'FC' ? F.desde : F.asoc.desde, hasta: F.t === 'FC' ? F.hasta : F.asoc.hasta, vto: F.vto,
      items: F.t === 'FC' ? F.lin.map(function (l) { return [l.concepto, l.monto]; }) : [[F.motivo || 'Motivo de la nota', F.imp]], asoc: F.asoc && { t: F.asoc.tipo, nro: F.asoc.nro, fecha: F.asoc.fecha } };
  }
  function abrirDoc(x) {
    var v = document.createElement('div'); v.className = 'ar-ov';
    v.innerHTML = '<div class="ar-ov-c" role="dialog" aria-modal="true" aria-label="Comprobante"><div class="ar-ov-h"><select class="fc" aria-label="Versión"><option value="marca">Con marca</option><option value="imp">Para imprimir</option></select>' +
      '<div class="ar-ov-b"><button class="btn bg" data-x="imp">' + ico('documento') + ' Guardar o imprimir</button>' + uiIb('cerrar', 'Cerrar', '', 'data-x="fin"') + '</div></div><div class="ar-ov-s"><iframe title="Comprobante"></iframe></div></div>';
    var fr = v.querySelector('iframe'), sel = v.querySelector('select'), poner = function () { fr.srcdoc = arcaDoc(x, sel.value); };
    var fin = function () { v.remove(); document.removeEventListener('keydown', tecla); window.removeEventListener('hashchange', fin); }, tecla = function (e) { if (e.key === 'Escape') fin(); };
    sel.onchange = poner; document.addEventListener('keydown', tecla); window.addEventListener('hashchange', fin);
    v.onclick = function (e) { if (e.target === v || e.target.closest('[data-x=fin]')) fin(); else if (e.target.closest('[data-x=imp]')) fr.contentWindow.print(); };
    document.body.appendChild(v); poner(); sel.focus();
  }

  function acciones() {
    var msg = function (c, i, t) { return '<div class="ar-msg ' + c + '" role="status">' + uiIco(i) + '<span>' + nros(t) + '</span></div>'; }, bt = function (t, a, p) { return '<button class="btn ' + (p ? 'bp' : 'bg') + '" data-ar="' + a + '">' + t + '</button>'; }, h;
    if (F.est === 'ok') {
      var x = F.fila, prod = x.entorno === 'prod';
      h = x.aviso ? msg('ui-p-pendiente', 'alerta', nom() + ' ' + x.nro + ' emitida en ARCA, pero no se cargó en Facturación: ' + x.aviso) : msg('ui-p-cobrado', 'check', nom() + ' ' + x.nro + (prod ? ' emitida y cargada en Facturación.' : ' emitida en el ambiente de prueba.'));
      return h + '<div class="ar-bts">' + bt('Nueva factura', 'otra') + (x.aviso ? bt('Volver a cargar', 'reintentar', true) : '<button class="btn bg" data-ar="pdf">' + ico('documento') + ' Ver PDF</button>' + (prod ? '<button class="btn bp" data-ar="mail">' + ico('mail') + ' Preparar mail</button>' : '')) + '</div>';
    }
    if (F.est === 'proc') return '<div class="ar-bts"><button class="btn bp" disabled>Emitiendo en ARCA…</button></div>';
    if (F.est === 'error') return msg('ui-p-error', 'alerta', 'No se emitió: ' + F.msg) + '<div class="ar-bts">' + bt('Corregir datos', 'corregir') + bt('Reintentar', 'reintentar', true) + '</div>';
    if (F.est === 'duda') return msg('ui-p-pendiente', 'alerta', 'ARCA no respondió. Puede haberse emitido: antes de reintentar, se consulta en ARCA para no duplicarla.' + (F.msg ? ' ' + F.msg : '')) + '<div class="ar-bts">' + bt('Nueva factura', 'otra') + bt('Consultar en ARCA', 'reintentar', true) + '</div>';
    var p = problema();
    return (p ? msg('ui-p-pendiente', 'alerta', p) : '') + '<div class="ar-bts">' + (F.t !== 'FC' ? bt('Cancelar', 'otra') : '') + '<button class="btn bp" data-ar="emitir"' + (p ? ' disabled' : '') + '>' + ico('factura') + ' Emitir en ARCA</button></div>';
  }

  function tabla() {
    if (!LISTA.length) return '';
    return '<div class="ar-hist"><div class="fl ft-lbl">Emitidas desde acá</div><div class="u-ovx"><table class="ui-tbl"><thead><tr><th>Cliente</th><th>Concepto</th><th>Comprobante</th><th>Estado</th><th class="ui-r">Total</th><th class="ui-r">Fecha</th><th></th></tr></thead><tbody>' +
      LISTA.map(function (x, i) {
        var ok = x.estado === 'emitida', mia = x.emisor_mail === YO, prod = x.entorno === 'prod', sin = ok && prod && !x.registrada, q = ok && x.tipo === 'FC' ? Number(x.queda) : 0, at = 'data-i="' + i + '" data-ar=';
        var est = sin ? ['Sin cargar', 'ui-p-pendiente'] : ok ? x.tipo === 'FC' && q <= 0 ? ['Anulada', 'ar-gris'] : ['Emitida', 'ui-p-cobrado'] : x.estado === 'error' ? ['No emitida', 'ui-p-error'] : ['Sin respuesta', 'ui-p-pendiente'];
        return '<tr><td>' + esc(x.empresa) + '</td><td>' + nros(x.items.map(function (l) { return l.concepto; }).join(' / ')) + (!ok && x.error ? '<div class="ui-nota-t">' + nros(x.error) + '</div>' : '') + '</td><td class="u-nw">' + ARCA_TIPOS[x.tipo][0] + (ok ? '<div class="ui-num">' + x.nro + '</div>' : '') + '</td><td class="' + est[1] + '">' + est[0] + '</td>' +
          '<td class="ui-r u-nw">' + (x.tipo === 'NC' ? '−' : '') + $2(x.total) + '</td><td class="ui-r">' + ff(x.fecha) + '</td><td class="u-tr u-nw">' +
          (ok && !sin ? (mia && x.tipo === 'FC' && q > 0 ? (x.cobrada ? '' : '<button type="button" class="ar-nota" data-tip="Emitir nota de crédito" ' + at + '"nc">Crédito</button>') + '<button type="button" class="ar-nota" data-tip="Emitir nota de débito" ' + at + '"nd">Débito</button>' : '') +
            uiIb('documento', 'Ver PDF', '', at + '"pdf"') + (mia && prod ? uiIb('mail', 'Preparar mail', '', at + '"mail"') : '') : mia ? uiIb('recargar', ok ? 'Volver a cargar' : x.estado === 'error' ? 'Reintentar' : 'Consultar en ARCA', '', at + '"retomar"') : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }

  // ── Leer y pintar ──
  async function leerLista() {
    var r = await db().from('v_arca_facturas').select('*').eq('entorno', EMI ? EMI.entorno : 'prod').order('creado', { ascending: false }).limit(100);
    if (r.error) throw new Error(r.error.message); LISTA = r.data;
  }
  async function leer() {
    YO = String((CRM_USUARIO && CRM_USUARIO.mail) || '').toLowerCase();
    var r = await Promise.all([db().from('arca_emisores').select('*').eq('mail', YO).eq('activo', true).maybeSingle(), db().from('usuarios').select('titular,banco,cbu,alias').eq('mail', YO).maybeSingle(), cobroFacturables(), arcaLib(0)]);
    if (r[0].error) throw new Error(r[0].error.message);
    EMI = r[0].data; B = r[2]; var u = r[1].data || {}; if (EMI) EMI.pago = u.titular && u.banco && u.cbu && u.alias ? u : null;
    await leerLista();
  }
  async function entrar(el) {
    marcarSub('arca'); el.innerHTML = '<div class="loading"><div class="spin"></div> Cargando…</div>';
    try { await leer(); } catch (e) { if (subPedida() === 'arca') el.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; return; }
    if (!F || F.est === 'ok') nuevo();
    pintar();
  }
  function pintar() {
    var el = $('vista'); if (_montado !== 'admin' || subPedida() !== 'arca') return;
    var foco = document.activeElement && document.activeElement.id;
    el.innerHTML = '<div id="arca">' + uiHd('Facturar desde ARCA', EMI ? nom() + ' C en pesos, emitida por ' + ((CRM_USUARIO && CRM_USUARIO.nombre) || EMI.nombre) + '.' : 'Tu usuario todavía no está habilitado para emitir en ARCA.') +
      (EMI && EMI.entorno !== 'prod' ? '<div class="ar-msg ar-msg0 ui-p-pendiente">' + uiIco('alerta') + '<span>Ambiente de prueba: lo que emitas no tiene validez fiscal y no se carga en Facturación.</span></div>' : '') +
      (EMI ? '<div class="ar"><div>' + form() + '</div><div><div class="ar-hoja"><iframe title="Vista previa" tabindex="-1" srcdoc="' + esc(arcaDoc(actual(), 'marca')) + '"></iframe><button type="button" class="ar-amp" data-ar="ver" aria-label="Ver en grande" data-tip="Ver en grande"></button></div>' + acciones() + '</div></div>' : '') + tabla() + '</div>';
    escalar(); if (foco && $(foco)) $(foco).focus();
  }
  function escalar() { var h = document.querySelector('.ar-hoja'); if (h) h.firstChild.style.transform = 'scale(' + h.clientWidth / 794 + ')'; }
  window.addEventListener('resize', escalar);

  // ── Emitir ──
  function pedido() {
    var p = { id: F.id, tipo: F.t, fecha: F.fecha, vto: F.t === 'NC' ? F.fecha : F.vto };
    return F.t === 'FC' ? Object.assign(p, { razon_id: F.rs, desde: F.desde, hasta: F.hasta, lineas: F.lin.map(function (l) { return { item_id: l.item_id, concepto: l.concepto, cuota_nro: l.cuota, monto: l.monto }; }) })
      : Object.assign(p, { asociada: F.asoc.id, motivo: F.motivo, importe: F.imp });
  }
  async function emitir() {
    var f = F, antes = f.est; f.est = 'proc'; f.msg = ''; pintar();
    try {
      var r = await sb().functions.invoke('arca-facturar', { body: pedido() });
      if (r.error) {
        var j = r.error.context && r.error.context.json ? await r.error.context.json().catch(function () { return null; }) : null;
        // Un aviso nuestro (400 a 499) es seguro que no emitió, salvo que antes ya hubiera quedado en duda
        var firme = j && r.error.context.status < 500 && antes !== 'duda' && !/ya se está emitiendo/i.test(j.error || '');
        f.est = firme ? 'error' : 'duda'; f.msg = (j && j.error) || '';
      } else { f.est = { emitida: 'ok', error: 'error' }[r.data.estado] || 'duda'; f.msg = f.est === 'ok' ? '' : r.data.error || ''; f.fila = r.data; }
    } catch (e) { f.est = 'duda'; f.msg = ''; }
    try {
      await leerLista();
      if (f.est === 'ok') {
        var av = f.fila.aviso; f.fila = LISTA.find(function (x) { return x.id === f.id; }) || f.fila; f.fila.aviso = av;
        if (f.fila.entorno === 'prod' && !av) { adminVencer(); B = await cobroFacturables(); pintar(); await subir(f.fila); }
      }
    } catch (e) { toast(e.message, 'err'); }
    pintar();
  }
  // El PDF, a la carpeta de Drive de quien factura (como las cargadas a mano). Si falla, «Preparar mail» lo vuelve a intentar
  async function subir(x) {
    if (x.link) return x.link;
    toast('Guardando el PDF en Drive…', 'inf');
    var nombre = ARCA_TIPOS[x.tipo][0] + ' ' + x.nro + ' - ' + x.empresa.replace(/[\\/:*?"<>|]/g, ' ') + '.pdf';
    var up = await puente('subirFactura', { archivo: new File([await arcaPdf(arcaDeFila(x))], nombre, { type: 'application/pdf' }), owner: YO });
    var r = await db().rpc('arca_link', { fid: x.id, link: up.url }); if (r.error) throw new Error(r.error.message);
    return x.link = up.url;
  }
  async function mail(x, b) {
    b.disabled = true;
    try {
      var id = (/[-\w]{25,}/.exec(await subir(x)) || [''])[0], rs = B.razones.find(function (r) { return r.id === x.receptor.razon_id; }), para = String((rs || {}).mail_facturacion || '').trim();
      if (x.tipo === 'FC') await mailFactura(x.items, Number(x.total), rs, id, { emp: x.empresa, empresa_id: x.empresa_id, nro: x.nro, fecha: x.fecha });
      else {
        var P = x.tipo === 'ND' && x.pago, h = '<p>Hola,</p><p>Adjuntamos la ' + ARCA_TIPOS[x.tipo][0].toLowerCase() + ' ' + x.nro + ' por ' + $2(x.total) + ', que corresponde a la factura ' + x.asoc_nro + ' del ' + ff(x.asoc_fecha) + '.</p><p>Motivo: ' + esc(x.items[0].concepto) + '</p>' +
          (P ? '<p>Vencimiento del pago: ' + ff(x.vto) + '<br>Titular: ' + esc(P.titular) + '<br>Banco: ' + esc(P.banco) + '<br>CBU: ' + esc(P.cbu) + '<br>Alias: ' + esc(P.alias) + '</p>' : '') + '<p>Saludos,<br>GIWA {IA} - Administración</p>';
        await mailPorEnviar({ tipo: 'factura', para: para, asunto: ARCA_TIPOS[x.tipo][0] + ' ' + x.nro + ' · GIWA', html: h, pdf_id: id, pdf_nombre: ARCA_TIPOS[x.tipo][0] + ' ' + x.nro + '.pdf', empresa_id: x.empresa_id }, 'El mail de la nota quedó en Mails por enviar');
      }
    } catch (e) { toast(e.message, 'err'); }
    b.disabled = false;
  }
  // Volver sobre uno que quedó sin emitir, sin respuesta o sin cargar: el mismo id
  function retomar(x) {
    nuevo(x.tipo); Object.assign(F, { id: x.id, emp: x.empresa, rs: x.receptor.razon_id, fecha: x.fecha, desde: x.desde, hasta: x.hasta, vto: x.vto, msg: x.error || '', fila: x });
    if (x.tipo === 'FC') F.lin = x.items.map(function (l) { var b = B.items.find(function (y) { return y.item_id === l.item_id; }) || {}; return { item_id: l.item_id, concepto: l.concepto, cuota: l.cuota_nro, monto: Number(l.monto), proyecto: b.proyecto || '', ipc: 0 }; });
    else { F.motivo = x.items[0].concepto; F.imp = Number(x.total); F.asoc = LISTA.find(function (y) { return y.id === x.asociada; }); }
    F.est = x.estado === 'error' ? 'form' : 'duda'; arriba();
    if (F.est === 'duda') emitir();
  }
  function arriba() { pintar(); window.scrollTo(0, 0); }

  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t.closest || !t.closest('#arca')) return;
    var k = t.getAttribute('data-ar-f'), e = t.getAttribute('data-ar-e');
    if (t.id === 'ar-emp') { F.emp = t.value; F.ed = -1; F.lin = []; F.rs = (razones()[0] || {}).id || ''; var L = B.items.filter(function (x) { return x.empresa === F.emp; }); if (L.length === 1) F.lin = [Object.assign({}, L[0])]; }
    else if (t.id === 'ar-rs') F.rs = t.value;
    else if (t.id === 'ar-dev' && t.value) F.lin.push(Object.assign({}, B.items.find(function (x) { return x.item_id === t.value; })));
    else if (t.id === 'ar-motivo') F.motivo = t.value;
    else if (t.id === 'ar-imp') { F.imp = leerImp(t.value); if (F.t === 'NC' && F.imp !== Number(F.asoc.queda) && F.motivo.indexOf('Anulación') === 0) F.motivo = ''; }
    else if (k) { F[k] = t.value; if (k === 'fecha') { F.vto = t.value; if (F.t === 'FC') F.desde = F.hasta = t.value; } }
    else if (e && F.lin[F.ed]) F.lin[F.ed][e] = e === 'monto' ? leerImp(t.value) : e === 'cuota' ? Math.max(1, Math.round(Number(t.value)) || 1) : t.value.trim();
    else return;
    // Se repinta después: así el clic que sacó el foco del campo llega a su botón
    setTimeout(pintar, 150);
  });
  document.addEventListener('click', async function (ev) {
    var b = ev.target.closest && ev.target.closest('#arca [data-ar]'); if (!b || b.disabled) return;
    var a = b.getAttribute('data-ar'), i = b.getAttribute('data-i'), x = i === null ? F.fila : LISTA[Number(i)];
    if (a === 'quitar') { F.lin.splice(Number(i), 1); F.ed = -1; return pintar(); }
    if (a === 'editar') { F.ed = F.ed === Number(i) ? -1 : Number(i); return pintar(); }
    if (a === 'listo') { F.ed = -1; return pintar(); }
    if (a === 'emitir') {
      if (problema()) return pintar();
      var f = F; if (await ask('Se emite una ' + nom() + ' C por ' + $2(total()) + ' a ' + receptor().rs + '.\n\n' + (EMI.entorno !== 'prod' ? 'Es una prueba: no tiene validez fiscal.' : 'Tiene validez fiscal' + (F.t === 'FC' ? ': para anularla hace falta una nota de crédito.' : ' y queda asociada a la factura ' + F.asoc.nro + '.')), 'Emitir en ARCA', { ok: 'Emitir' }) && F === f && f.est === 'form') emitir();
      return;
    }
    if (a === 'reintentar') return emitir();
    if (a === 'corregir') { F.est = 'form'; return pintar(); }
    if (a === 'otra') { nuevo(); return arriba(); }
    if (a === 'ver') return abrirDoc(actual());
    if (a === 'pdf') return abrirDoc(arcaDeFila(x));
    if (a === 'mail') return mail(x, b);
    if (a === 'retomar') return retomar(x);
    if (a === 'nc' || a === 'nd') {
      nuevo(a.toUpperCase()); Object.assign(F, { asoc: x, emp: x.empresa, motivo: a === 'nc' ? 'Anulación de la factura ' + x.nro : '', imp: a === 'nc' ? Number(x.queda) : 0 });
      return arriba();
    }
  });
  window.arcaEntrar = entrar;
})();
