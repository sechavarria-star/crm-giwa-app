/* ══════════════════════════════════════════════════════════════════════
   puente.js · Drive y Gmail, a través del Apps Script (Puente.js) (03/11/2026)
   ──────────────────────────────────────────────────────────────────────
   Las mismas carpetas y el mismo borrador de Gmail de siempre.
     puente('subirFactura', { archivo, owner })   → { ok, url, id }
     puente('subirDoc', { archivo, empresa })     → { ok, url, id }
     puente('mailFactura', { para, cliente, numero, … }) → { ok, url } (borrador)
   ══════════════════════════════════════════════════════════════════════ */
function _base64(archivo) {
  return new Promise(function (ok, mal) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1]); }; r.onerror = function () { mal(new Error('No se pudo leer el archivo')); }; r.readAsDataURL(archivo); });
}
async function puente(accion, datos) {
  var d = Object.assign({}, datos);
  if (d.archivo) { d.base64 = await _base64(d.archivo); d.mime = d.archivo.type || 'application/octet-stream'; d.nombre = d.archivo.name; delete d.archivo; }
  var s = await sb().auth.getSession(), token = s.data && s.data.session && s.data.session.access_token;
  var r = await fetch(CRM_CONFIG.puente, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ accion: accion, token: token, datos: d }) });
  var j; try { j = await r.json(); } catch (e) { throw new Error('La conexión con Drive y Gmail no está disponible todavía'); }
  if (!j.ok) throw new Error(j.msg || 'No se pudo hacer en Google');
  return j;
}

// Gemini desde la base (02/12/2026): una sola clave, la de Configuración, que no sale de la base.
// fn pide (devuelve un número de pedido) y gemini_resultado trae la respuesta cuando llega: {ok, msg, texto, json}.
async function geminiBase(fn, params, seg) {   // seg: cuánto esperar (120 si no se dice)
  var p = await db().rpc(fn, params); if (p.error) throw new Error(p.error.message);
  for (var i = 0; i < (seg || 120) / 2; i++) {
    await new Promise(function (ok) { setTimeout(ok, 2000); });
    var r = await db().rpc('gemini_resultado', { rid: p.data }); if (r.error) throw new Error(r.error.message);
    if (r.data && r.data.listo) { if (!r.data.ok) throw new Error(r.data.msg || 'Gemini no respondió'); return r.data; }
  }
  throw new Error('Gemini no respondió: probá de nuevo.');
}
