/* ══════════════════════════════════════════════════════════════════════
   arca-doc.js · El comprobante de ARCA en A4: Factura, Nota de crédito y Nota de débito C (30/12/2026)
   ──────────────────────────────────────────────────────────────────────
     arcaDoc(x, 'marca' | 'imp')   → la página HTML (vista previa e impresión)
     arcaPdf(x)                    → el PDF (Blob), dibujado a partir de esa misma página
     arcaDeFila(f)                 → x, desde una fila de crm_giwa.v_arca_facturas
   Ubicación de los datos según RG 1415, Anexo II, apartado B. Diseño aprobado: no se cambia sin pedido.
   jsPDF y el generador del QR se bajan recién al hacer falta.
   ══════════════════════════════════════════════════════════════════════ */
var ARCA_TIPOS = { FC: ['Factura', '011'], ND: ['Nota de débito', '012'], NC: ['Nota de crédito', '013'] };
var ARCA_LIBS = [['https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.js', 'sha384-e9EFD6BGC90bkW9aDV5xbbBfzwN7G8YImHao2lfLVKV/hPB0E0go+H3I64h7oHtA'],
  ['https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js', 'sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3']], _arcaLib = {};
function arcaLib(i) {
  return _arcaLib[i] = _arcaLib[i] || new Promise(function (ok, mal) {
    var s = document.createElement('script'); s.src = ARCA_LIBS[i][0]; s.integrity = ARCA_LIBS[i][1]; s.crossOrigin = 'anonymous';
    s.onload = ok; s.onerror = function () { _arcaLib[i] = null; mal(new Error('No se pudo preparar el PDF: revisá la conexión y probá de nuevo')); };
    document.head.appendChild(s);
  });
}
function arcaDeFila(f) {
  return { t: f.tipo, prueba: f.entorno !== 'prod', emi: Object.assign({ pv: String(f.punto_venta).padStart(5, '0') }, f.emisor), pago: f.pago, cli: f.receptor, nro: f.estado === 'emitida' ? f.nro : '',
    pv: f.punto_venta, num: f.numero, fecha: f.fecha, desde: f.desde, hasta: f.hasta, vto: f.vto, total: Number(f.total), items: f.items.map(function (i) { return [i.concepto, Number(i.monto)]; }),
    asoc: f.asoc_nro ? { t: f.asoc_tipo, nro: f.asoc_nro, fecha: f.asoc_fecha } : null, cae: f.cae, caeVto: f.cae_vto };
}
// El QR que pide ARCA (RG 4892): hay que haber cargado arcaLib(0)
function arcaQrUrl(x) {
  return 'https://www.arca.gob.ar/fe/qr/?p=' + btoa(JSON.stringify({ ver: 1, fecha: x.fecha, cuit: Number(x.emi.cuit), ptoVta: x.pv, tipoCmp: Number(ARCA_TIPOS[x.t][1]), nroCmp: x.num, importe: x.total,
    moneda: 'PES', ctz: 1, tipoDocRec: 80, nroDocRec: Number(x.cli.cuit), tipoCodAut: 'E', codAut: Number(x.cae) }));
}
function arcaQr(x) {
  var q = qrcode(0, 'M'); q.addData(arcaQrUrl(x)); q.make();
  var n = q.getModuleCount(), r = [];
  for (var y = 0; y < n; y++) for (var c = 0; c < n; c++) {   // un rectángulo por tramo: sin líneas entre módulos
    if (!q.isDark(y, c)) continue; var d = c; while (c + 1 < n && q.isDark(y, c + 1)) c++;
    r.push([d, y, c - d + 1]);
  }
  return '<svg class="qr" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges" role="img" aria-label="Código QR" data-r="' + r.join(';') + '"><path d="' + r.map(function (t) { return 'M' + t[0] + ' ' + t[1] + 'h' + t[2] + 'v1h-' + t[2] + 'z'; }).join('') + '"/></svg>';
}
function arcaDoc(x, version) {
  var n = function (s) { return esc(s || '—').replace(/\d[\d.,\/\-]*\d|\d/g, '<i>$&</i>'); };
  var m = function (v) { return '<i>$ ' + Number(v || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</i>'; };
  var f = function (s) { return s ? s.split('-').reverse().join('/') : ''; };
  var kv = function (k, v) { return '<div class="kv"><span>' + k + '</span><b>' + n(v) + '</b></div>'; };
  var T = ARCA_TIPOS[x.t], E = x.emi, c = x.cli || {}, tot = x.items.reduce(function (a, i) { return a + i[1]; }, 0), p = x.t !== 'NC' && x.pago;
  var CSS = '@page{size:A4;margin:0}@font-face{font-family:Montserrat;font-weight:400;src:url(fonts/montserrat-400.ttf)}@font-face{font-family:Montserrat;font-weight:500;src:url(fonts/montserrat-500.ttf)}*{box-sizing:border-box}body{margin:0;width:210mm;height:296.5mm;padding:14mm;display:flex;flex-direction:column;font:400 9pt/1.5 Montserrat,sans-serif;color:#060716;font-kerning:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}i{font-style:normal;font-family:"Courier New",monospace;white-space:nowrap}b{font-weight:500}.nw{white-space:nowrap}.ej{text-align:center;font-size:7.5pt;color:#b45309;margin-bottom:4mm}.card{border:1px solid #cfd8e8;border-radius:3mm;overflow:hidden}.top{position:relative;display:grid;grid-template-columns:1fr 1fr;height:36mm;align-items:center;background:#060716;color:#fff;border-radius:2.7mm 2.7mm 0 0}.lin{height:.8mm;background:linear-gradient(90deg,#0090ff,#3ab8ff 55%,#a855f7)}.logo{padding-right:11mm}.logo img{width:56mm;display:block;margin:0 auto}.c{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:22mm;height:21mm;border:1px solid #3ab8ff;border-radius:2mm;display:flex;flex-direction:column;align-items:center;justify-content:center}.c strong{font-size:26pt;font-weight:500;line-height:1}.c small{font-size:6.5pt;white-space:nowrap;margin-top:1.2mm}.num{padding-left:17mm}.num .t{font-size:17pt;line-height:1.15}.num .t small{font-size:8pt;margin-left:2mm;color:#c3cde0}.num .n{font-size:13pt;margin-top:1.5mm}.em{display:grid;grid-template-columns:1fr 1fr;padding:5mm 0}.em>div{padding:0 6mm}.em>div+div{border-left:1px solid #dfe5f0;padding-left:17mm}.kv{display:flex;gap:3mm;padding:.5mm 0}.kv span{color:#56627e;flex:none;width:25mm}.kv b{flex:1}.em>div+div .kv span{width:31mm}.per{display:grid;grid-template-columns:repeat(3,1fr);padding:7mm 6mm}.per span,.lab{display:block;color:#56627e;font-size:8pt}.cli{display:grid;grid-template-columns:1fr 1fr;padding:4mm 0}.cli>div{padding:0 6mm}.cli>div+div{padding-left:17mm}.cli>div+div .kv span{width:31mm}.h,.r{display:grid;grid-template-columns:1fr 20mm 34mm 34mm;padding:3.4mm 6mm;align-items:center}.h>*,.r>*{text-align:right}.h>:first-child,.r>:first-child{text-align:left}.tab{margin-top:7mm}.h{background:#eaf5ff;border-radius:2mm;font-size:8pt;font-weight:500;color:#1a3db4}.r{border-bottom:1px solid #dfe5f0;padding-top:3.8mm;padding-bottom:3.8mm}.bajo{display:grid;grid-template-columns:1fr 86mm;gap:8mm;margin-top:5mm;align-items:start}.pago{padding:4mm 6mm;border:1px solid #cfd8e8;border-radius:2mm}.pago .lab{margin-bottom:1.5mm}.pago .kv{font-size:8pt}.pago .kv span{width:15mm}.tot{grid-column:2}.pago+.tot{grid-column:auto}.tot div{display:flex;justify-content:space-between;align-items:baseline;padding:1mm 6mm}.tot .z{margin-top:3mm;padding:3.4mm 6mm;border-radius:2mm;background:#060716;color:#fff;font-size:13pt;font-weight:500}.f{margin-top:auto;padding-top:5mm;border-top:1px solid #dfe5f0;display:flex;gap:6mm;align-items:center}.qr{width:35mm;height:35mm;flex:none}.f .a{flex:1}.f small{display:block;color:#56627e;font-size:7.5pt;margin-top:1mm}.cae{width:67mm}.imp .top{background:#fff;color:#060716}.imp .lin{height:0;background:none;border-bottom:1px solid #cfd8e8}.imp .c{border-color:#060716}.imp .num small{color:#56627e}.imp .h{background:#fff;color:#060716;border-radius:0;border-bottom:1px solid #060716}.imp .tot .z{background:#fff;color:#060716;border-radius:0;border-top:1px solid #060716}';
  return '<!doctype html><html lang="es"><meta charset="utf-8"><title>' + T[0] + ' ' + (x.nro || '') + '</title><style>' + CSS + '</style><body class="' + version + '">' +
    (x.prueba ? '<div class="ej">COMPROBANTE DE PRUEBA · SIN VALIDEZ FISCAL</div>' : '') +
    '<div class="card"><div class="top"><div class="logo"><img src="img/logo-factura.png" alt="GIWA {IA}"></div><div class="c"><strong>C</strong><small>Código N.º <i>' + T[1] + '</i></small></div>' +
    '<div class="num"><div class="t">' + T[0] + '<small>ORIGINAL</small></div><div class="n">N.º <i>' + (x.nro || E.pv + '-········') + '</i></div></div></div><div class="lin"></div>' +
    '<div class="em"><div>' + kv('Razón social', E.nombre) + kv('Domicilio', E.dom) + kv('Condición IVA', 'Responsable Monotributo') + '</div>' +
    '<div>' + kv('Fecha de emisión', f(x.fecha)) + kv('CUIT', E.cuit) + kv('Ingresos Brutos', E.iibb) + kv('Inicio de activ.', E.ini) + '</div></div></div>' +
    '<div class="per"><div><span>Período facturado</span>' + n(f(x.desde)) + ' al ' + n(f(x.hasta)) + '</div>' +
      (x.asoc ? '<div><span>Comprobante asociado</span>' + ARCA_TIPOS[x.asoc.t][0] + ' C ' + n(x.asoc.nro) + '<br>del ' + n(f(x.asoc.fecha)) + '</div>' : '') +
      (x.t !== 'NC' ? '<div><span>Vencimiento del pago</span>' + n(f(x.vto)) + '</div>' : '') +
      (x.t !== 'ND' ? '<div><span>Condición de venta</span>Transferencia Bancaria</div>' : '') + '</div>' +
    '<div class="card cli"><div>' + kv('Cliente', c.rs) + kv('Domicilio', c.dom) + '</div><div>' + kv('CUIT', c.cuit) + kv('Condición IVA', c.iva) + '</div></div>' +
    '<div class="tab"><div class="h"><div>Servicio</div><div>Cantidad</div><div>Precio unitario</div><div>Subtotal</div></div>' +
      x.items.map(function (i) { return '<div class="r"><div>' + n(i[0]) + '</div><i>1,00</i>' + m(i[1]) + m(i[1]) + '</div>'; }).join('') + '</div>' +
    '<div class="bajo">' + (p ? '<div class="pago"><span class="lab">Datos para el pago</span>' + kv('Titular', p.titular) + kv('Banco', p.banco) + kv('CBU', p.cbu) + kv('Alias', p.alias) + '</div>' : '') +
      '<div class="tot"><div><span>Subtotal</span>' + m(tot) + '</div><div><span>Otros tributos</span>' + m(0) + '</div><div class="z"><span>Total</span>' + m(tot) + '</div></div></div>' +
    '<div class="f">' + (x.nro ? arcaQr(x) + '<div class="a"><b>Comprobante autorizado por ARCA</b><small>Escaneá el código para verificarlo.</small><small>Página <i>1/1</i></small></div><div class="cae">' + kv('CAE N.º', x.cae) + kv('Vto. del CAE', f(x.caeVto)) + '</div>'
      : '<small>El número, el CAE y el código QR los da ARCA al emitir.</small>') + '</div></body></html>';
}
async function arcaPdf(x) {
  await Promise.all([arcaLib(0), arcaLib(1)]);
  var fr = document.createElement('iframe'); fr.setAttribute('aria-hidden', 'true'); fr.style.cssText = 'position:fixed;left:-9999px;top:0;width:794px;height:1123px;border:0';
  await new Promise(function (ok) { fr.onload = ok; fr.srcdoc = arcaDoc(x, 'marca'); document.body.appendChild(fr); });
  try {
    var D = fr.contentDocument, W = fr.contentWindow, K = 25.4 / 96; await D.fonts.ready;
    var pdf = new jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true }), b64 = async function (u) { var r = await fetch(u); if (!r.ok) throw new Error('No se pudo preparar el PDF'); return _base64(await r.blob()); };
    for (var p of ['400', '500']) { pdf.addFileToVFS('m' + p + '.ttf', await b64('fonts/montserrat-' + p + '.ttf')); pdf.addFont('m' + p + '.ttf', 'Montserrat', 'normal', p); }
    var logo = await b64('img/logo-factura.png');
    pdf.setProperties({ title: ARCA_TIPOS[x.t][0] + ' ' + x.nro, author: x.emi.nombre });
    var rgb = function (c) { var m = (c.match(/[\d.]+/g) || []).map(Number); return m.length < 3 || m[3] === 0 ? null : m.slice(0, 3); };
    var caja = function (el) {
      var s = W.getComputedStyle(el), r = el.getBoundingClientRect(), X = r.left * K, Y = r.top * K, w = r.width * K, h = r.height * K;
      if (el.tagName === 'IMG') return pdf.addImage(logo, 'PNG', X, Y, w, h);
      if (el.classList.contains('qr')) {
        var m = w / Number(el.getAttribute('viewBox').split(' ')[2]); pdf.setFillColor(0, 0, 0);
        return el.getAttribute('data-r').split(';').forEach(function (t) { t = t.split(','); pdf.rect(X + t[0] * m, Y + t[1] * m, t[2] * m, m, 'F'); });
      }
      if (/gradient/.test(s.backgroundImage)) {   // la línea de color de la marca
        var P = [[0, [0, 144, 255]], [0.55, [58, 184, 255]], [1, [168, 85, 247]]];
        for (var i = 0; i < 180; i++) {
          var t = i / 179, a = t < 0.55 ? P[0] : P[1], b = t < 0.55 ? P[1] : P[2], f = (t - a[0]) / (b[0] - a[0]);
          pdf.setFillColor.apply(pdf, a[1].map(function (v, k) { return Math.round(v + (b[1][k] - v) * f); })); pdf.rect(X + w * i / 180, Y, Math.min(w / 180 + 0.1, w - w * i / 180), h, 'F');
        }
        return;
      }
      var fondo = rgb(s.backgroundColor), ra = parseFloat(s.borderTopLeftRadius) * K || 0, rb = parseFloat(s.borderBottomLeftRadius) * K || 0;
      if (fondo && el !== D.body) { pdf.setFillColor.apply(pdf, fondo); if (ra) pdf.roundedRect(X, Y, w, h, ra, ra, 'F'); if (!ra || !rb) pdf.rect(X, Y + (ra ? h / 2 : 0), w, ra ? h / 2 : h, 'F'); }
      var L = ['Top', 'Right', 'Bottom', 'Left'].map(function (l) { return parseFloat(s['border' + l + 'Width']) * K; }); if (!L.some(Boolean)) return;
      var g = L.find(Boolean), c = rgb(s['border' + ['Top', 'Right', 'Bottom', 'Left'][L.findIndex(Boolean)] + 'Color']); if (!c) return;
      pdf.setDrawColor.apply(pdf, c); pdf.setLineWidth(g);
      if (L.every(Boolean)) return pdf.roundedRect(X + g / 2, Y + g / 2, w - g, h - g, ra, ra, 'S');
      if (L[0]) pdf.line(X, Y + g / 2, X + w, Y + g / 2); if (L[2]) pdf.line(X, Y + h - g / 2, X + w, Y + h - g / 2); if (L[3]) pdf.line(X + g / 2, Y, X + g / 2, Y + h);
    };
    var lapiz = document.createElement('canvas').getContext('2d');
    var texto = function (nodo) {   // palabra por palabra, juntando las que caen en el mismo renglón
      var s = W.getComputedStyle(nodo.parentElement), pal = /\S+/g, m, ren = [], rg = D.createRange(), mono = /Courier/.test(s.fontFamily.split(',')[0]);
      while ((m = pal.exec(nodo.data))) {
        rg.setStart(nodo, m.index); rg.setEnd(nodo, m.index + m[0].length); var r = rg.getClientRects()[0]; if (!r) continue;
        var u = ren[ren.length - 1]; if (u && Math.abs(u.y - r.top) < 2) u.t += ' ' + m[0]; else ren.push({ t: m[0], x: r.left, y: r.top });
      }
      if (!ren.length) return;
      lapiz.font = s.fontWeight + ' ' + s.fontSize + ' ' + (mono ? '"Courier New"' : 'Montserrat'); var sube = lapiz.measureText('H').fontBoundingBoxAscent;
      if (mono) pdf.setFont('courier', 'normal'); else pdf.setFont('Montserrat', 'normal', Number(s.fontWeight) >= 500 ? '500' : '400');
      pdf.setFontSize(parseFloat(s.fontSize) * 0.75); pdf.setTextColor.apply(pdf, rgb(s.color));
      ren.forEach(function (l) { pdf.text(l.t, l.x * K, (l.y + sube) * K); });
    };
    (function andar(n) { if (n.nodeType === 3) return texto(n); if (n.nodeType !== 1 || /^(STYLE|SCRIPT)$/.test(n.tagName)) return; caja(n); if (n.tagName !== 'svg') Array.prototype.forEach.call(n.childNodes, andar); })(D.body);
    return pdf.output('blob');
  } finally { fr.remove(); }
}
