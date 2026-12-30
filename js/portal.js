/* ══════════════════════════════════════════════════════════════════════
   portal.js · el portal de soporte de los clientes (soporte/index.html)
   ──────────────────────────────────────────────────────────────────────
   Reemplaza el front de soporte-gs (Index.html del Apps Script). El cliente
   entra con su mail y contraseña, o con Google (Supabase Auth), y ve SÓLO lo de su
   empresa: todo pasa por las funciones portal_* de la base, que sacan la
   empresa del mail de la sesión. Nunca le llegan notas internas, montos,
   tarifas ni la clasificación puesta a mano (eso lo garantiza la base).

   «Ver como» (06/11/2026): alguien del equipo abre ?como=EMP-007 y ve el portal
   de esa empresa, sólo para mirar (la base no le deja escribir).

   Pestañas: Mis tickets (con «Nuevo ticket»), Reportes y Ayuda (js/ayuda-soporte.js).
   ══════════════════════════════════════════════════════════════════════ */
// La ayuda se carga desde acá y no desde el HTML: soporte.giwa-ia.com usa su propia copia del HTML (repo soporte-pages)
(function (src) { var s = document.createElement('script'); s.src = src.replace('portal.js', 'ayuda-soporte.js'); document.head.appendChild(s); })(document.currentScript.src);
var P = { ini: null, tk: [], rep: [], tab: 'pedidos', filtro: 'abiertos', des: '', t: null,
          como: new URLSearchParams(location.search).get('como') || '' };
function $(id) { return document.getElementById(id); }
function pv(id) { return String(($(id) || {}).value || '').trim(); }
function pN(x) { return Number(x) || 0; }
function phs(h) { h = pN(h); return h ? String(Math.round(h * 100) / 100).replace('.', ',') + ' h' : '—'; }
function pfh(iso) { if (!iso) return ''; var d = new Date(iso); return ff(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function pOpts(lista, val, vacio) {
  return (vacio != null ? '<option value="">' + esc(vacio) + '</option>' : '') + lista.map(function (x) {
    var k = Array.isArray(x) ? x[0] : x, t = Array.isArray(x) ? x[1] : x;
    return '<option value="' + esc(k) + '"' + (k === val ? ' selected' : '') + '>' + esc(t) + '</option>';
  }).join('');
}
async function prpc(fn, args) { var r = await db().rpc(fn, args || {}); if (r.error) throw new Error(r.error.message); return r.data; }
var P_EST_TXT = { 'Nuevo': 'Nuevo', 'En proceso': 'En proceso', 'Cerrado': 'Cerrado' };
function pEst(e) { return uiEstTicket(e, P_EST_TXT[e]); }   // colores e íconos: UI_EST_TK de ui.js, los mismos del CRM

// ── entrar ─────────────────────────────────────────────────────
// Mail y contraseña (17/11 → 06/11/2026, pedido de Sebastián). La contraseña la crea el cliente
// con «Activar portal» (invitación) u «Olvidé mi contraseña»: los dos mails los manda el cartero.
async function portalEntrar(ev) {
  ev.preventDefault();
  $('acceso-entrar').disabled = true;
  var r = await sb().auth.signInWithPassword({ email: pv('acceso-mail').toLowerCase(), password: $('acceso-pass').value });
  $('acceso-entrar').disabled = false;
  if (r.error) return toast(/invalid/i.test(r.error.message) ? 'Mail o contraseña incorrectos. Si es tu primera vez, tocá «Olvidé mi contraseña».' : r.error.message, 'err');
  arrancarPortal();
}
// Google vuelve a la raíz del CRM (ya permitida en el Auth compartido); el CRM manda al cliente a /soporte
function portalGoogle() {
  return sb().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/', queryParams: { prompt: 'select_account' } } });
}
async function portalLink() {
  var m = pv('acceso-mail').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(m)) { $('acceso-mail').focus(); return toast('Escribí tu mail y volvé a tocar «Olvidé mi contraseña»', 'err'); }
  $('acceso-link').disabled = true;
  var r = await sb().functions.invoke('soporte-ingreso', { body: { mail: m } });
  $('acceso-link').disabled = false;
  if (r.error) return toast('No pudimos mandar el mail. Probá de nuevo en un rato.', 'err');
  pantalla('Revisá tu mail', 'Si ' + m + ' tiene acceso al portal, en un minuto te llega un mail de Soporte GIWA con el botón para crear tu contraseña.', 'nada');
}
async function portalClave(ev) {
  ev.preventDefault();
  if ($('clave-1').value !== $('clave-2').value) return toast('Las dos contraseñas no coinciden', 'err');
  $('clave-ok').disabled = true;
  var r = await sb().auth.updateUser({ password: $('clave-1').value });
  $('clave-ok').disabled = false;
  if (r.error) return toast(/weak|short|least/i.test(r.error.message) ? 'La contraseña es muy corta o muy simple.' : r.error.message, 'err');
  toast('Listo: desde ahora entrás con tu mail y esta contraseña', 'ok');
  arrancarPortal();
}
// form: 'login' (mail y contraseña) · 'clave' (crear contraseña) · 'nada'
function pantalla(tit, msg, form) {
  $('app').hidden = true; $('acceso').hidden = false;
  set('acceso-tit', tit); set('acceso-msg', msg);
  form = form === true ? 'login' : form || 'nada';
  $('acceso-form').hidden = form !== 'login'; $('clave-form').hidden = form !== 'clave'; $('acceso-salir').hidden = form !== 'nada';
  if (form === 'login') botonGoogle($('acceso-gis'), { respaldo: $('acceso-google'), alEntrar: arrancarPortal });
}

async function arrancarPortal() {
  // «Activar portal» / «Olvidé mi contraseña»: ?activar=<código> → sesión (soporte-activar + verifyOtp) → crear contraseña
  var q = new URLSearchParams(location.search), cod = q.get('activar');
  if (cod) {
    q.delete('activar'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
    try { await sb().auth.signOut({ scope: 'local' }); } catch (e) {}
    var a = await sb().functions.invoke('soporte-activar', { body: { codigo: cod } });
    var err = a.error ? ((a.error.context && (await a.error.context.json().catch(function () { return {}; })).error) || 'No pudimos activar el portal.') : '';
    if (err) return pantalla('No pudimos activar el portal', err, 'login');
    var v = await sb().auth.verifyOtp({ token_hash: a.data.token_hash, type: 'magiclink' });
    if (v.error) return pantalla('No pudimos activar el portal', 'Probá de nuevo desde el botón del mail.', 'login');
    return pantalla('Creá tu contraseña', 'Con ' + a.data.mail + ' y esta contraseña vas a entrar las próximas veces.', 'clave');
  }
  var s = (await sb().auth.getSession()).data.session;
  if (!s) return pantalla(CRM_ERROR_LOGIN ? 'No pudiste entrar' : 'Soporte', CRM_ERROR_LOGIN || 'Cargá y seguí tus pedidos de soporte.', 'login');
  try { await cargar(); }
  catch (e) {
    var eq = await db().rpc('es_equipo');
    if (eq.data === true && !P.como) return pantalla('Sos del equipo de GIWA', 'Los pedidos se atienden desde el CRM › Soporte. Para ver el portal de un cliente, usá «Ver como cliente» en Invitaciones.', false);
    return pantalla('Sin acceso', (e.message || String(e)) + ' (' + s.user.email + ')', false);
  }
  $('acceso').hidden = true; $('app').hidden = false;
  if (!P.como) db().rpc('portal_ingreso').then(function () {});   // anota el último ingreso
  var emp = P.ini.empresa || {};
  $('por-emp').innerHTML = (emp.logo ? uiLogo(emp.nombre, emp.logo) : '') + '<span>' + esc(emp.nombre || '') + '</span>';
  set('por-yo', P.ini.yo.nombre || P.ini.yo.mail);
  var abrir = new URLSearchParams(location.search).get('t');   // el botón «Ver en el portal» de los mails
  if (abrir && P.tk.some(function (t) { return t.id === abrir; })) setTimeout(function () { verPedido(abrir); }, 0);
  if (P.como) { $('por-como').hidden = false; $('por-como').innerHTML = uiIco('info') + ' Estás viendo el portal como lo ve <b>' + esc(emp.nombre || P.como) + '</b>. Es sólo para mirar.'; }
  pintar();
}
async function cargar() {
  var c = P.como ? { como: P.como } : {};
  var r = await Promise.all([prpc('portal_inicio', c), prpc('portal_tickets', c), prpc('portal_reportes', c), prpc('portal_horas_mes', c)]);
  P.ini = r[0]; P.tk = r[1] || []; P.rep = r[2] || []; P.hm = r[3];   // horas del mes: sólo con mostrar_horas
}

var MANUAL_URL = 'https://crm.giwa-ia.com/soporte/manual-portal-soporte-giwa.pdf';
// ── pintar ─────────────────────────────────────────────────────
function pintar() {
  var tabs = '<div class="filtros u-mb12" role="group" aria-label="Secciones">' + [['pedidos', 'Mis tickets'], ['reportes', 'Reportes'], ['ayuda', 'Ayuda']].map(function (t) {
    return '<button class="ptab' + (P.tab === t[0] ? ' on' : '') + '" data-ptab="' + t[0] + '">' + t[1] + (t[0] === 'reportes' && P.rep.length ? ' <span class="m u-c-mt">' + P.rep.length + '</span>' : '') + '</button>'; }).join('') + '</div>';
  $('vista').innerHTML = uiHd(P.tab === 'reportes' ? 'Reportes' : P.tab === 'ayuda' ? 'Ayuda' : 'Mis tickets',
      P.tab === 'reportes' ? 'Lo que hicimos en tu mantenimiento, mes a mes.' : P.tab === 'ayuda' ? 'Cómo usar el portal, paso a paso.' : 'Sus tickets de soporte y el estado de cada uno.',
      P.tab === 'ayuda' ? '<a class="ui-btn ui-s" href="' + MANUAL_URL + '" target="_blank" rel="noopener">' + uiIco('documento') + 'Descargar manual</a>' : P.tab === 'pedidos' && !P.como ? uiBtn('Nuevo ticket', 'mas', 'p', 'data-pnuevo="1"') : '') +
    tabs + (P.tab === 'reportes' ? htmlReportes() : P.tab === 'ayuda' ? ayudaHtml(AYUDA_CLIENTE) : htmlPedidos());
}
// Mis tickets (pantalla 1 aprobada el 06/11/2026): filtros por estado y desarrollo, clasificación y tiempo de respuesta
var P_FIL = [['abiertos', 'Activos'], ['Nuevo', 'Nuevo'], ['En proceso', 'En proceso'], ['Cerrado', 'Cerrado'], ['todos', 'Todos']];
function pResp(t) {   // tiempo hasta la primera respuesta de GIWA
  if (!t.primera_resp) return '<span class="u-c-mt">Sin respuesta</span>';
  var m = Math.max(0, Math.round((new Date(t.primera_resp) - new Date(t.creado)) / 60000));
  return '<span class="m">' + (m < 60 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' d') + '</span>';
}
function htmlPedidos() {
  var ab = P.tk.filter(function (t) { return !t.cerrado; }), mes = _hoyLocal().slice(0, 7);
  var kpis = '<div class="ui-kpis">' +
    uiKpi('Activos', String(ab.length), 'principal') +
    uiKpi('Cerrados este mes', String(P.tk.filter(function (t) { return t.cerrado && String(t.resuelto || '').slice(0, 7) === mes; }).length), 'p-cobrado') +
    (P.hm ? uiKpi('Horas del mes', (pN(P.hm.usadas) ? phs(P.hm.usadas) : '0 h') + ' de ' + phs(P.hm.cupo), 'p-abono', '', '', 'Horas usadas de su mantenimiento en el mes, contra las contratadas') : '') + '</div>';
  var des = [];
  P.tk.forEach(function (t) { if (t.desarrollo_id && !des.some(function (d) { return d[0] === t.desarrollo_id; })) des.push([t.desarrollo_id, t.desarrollo || t.desarrollo_id]); });
  var fil = '<div class="filtros u-mb8" role="group" aria-label="Estado">' + P_FIL.map(function (f) {
      return '<button class="ptab' + (P.filtro === f[0] ? ' on' : '') + '" data-pfil="' + esc(f[0]) + '">' + esc(f[1]) + '</button>'; }).join('') + '</div>' +
    (des.length > 1 ? '<div class="u-row8 u-mb8"><select class="fc u-wauto" id="p-des" aria-label="Desarrollo">' + pOpts(des, P.des, 'Todos los desarrollos') + '</select></div>' : '');
  var L = P.tk.filter(function (t) {
    return (P.filtro === 'todos' || (P.filtro === 'abiertos' ? !t.cerrado : t.estado === P.filtro)) && (!P.des || t.desarrollo_id === P.des);
  });
  if (!L.length) return kpis + fil + '<div class="empty">No hay tickets con este filtro.</div>';
  return kpis + fil + '<div class="card card-tabla u-p0 u-ovx"><table class="tbl"><thead><tr><th>Ticket</th><th>Desarrollo</th><th>Estado</th><th>Clasificación</th>' +
    '<th class="u-tr">Tiempo de respuesta</th><th class="u-tr">Comentarios</th><th></th></tr></thead><tbody>' + L.map(function (t) {
      return '<tr><td>' + esc(t.titulo) + '<div class="m u-s11-mt">' + esc(t.id) + '</div></td><td>' + esc(t.desarrollo || '—') + '</td><td>' + pEst(t.estado) + '</td>' +
        '<td>' + esc(t.cerrado && t.clasificacion === 'A cotizar' ? '—' : t.clasificacion || '—') + '</td><td class="u-tr">' + pResp(t) + '</td><td class="m u-tr">' + pN(t.comentarios) + '</td>' +
        '<td class="u-tr">' + uiIb('abrir', 'Abrir el ticket', '', 'data-pver="' + esc(t.id) + '"') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}
function htmlReportes() {
  if (!P.rep.length) return '<div class="empty">Todavía no hay reportes publicados.</div>';
  return '<div class="por-lista">' + P.rep.map(function (r) {
    return '<button type="button" class="por-tk" data-prep="' + esc(r.id) + '"><div class="por-tk-h"><span class="m u-c-mt">' + esc(uiPeriodo(r.periodo)) + '</span></div>' +
      '<div>' + esc(r.titulo || '') + '</div><div class="u-s11-mt">' + esc([r.desarrollo, r.publicado ? 'publicado ' + ff(r.publicado) : ''].filter(Boolean).join(' · ')) + '</div></button>';
  }).join('') + '</div>';
}
function adjP(a) {
  if (a.ruta) return '<button type="button" class="sop-adj" data-padj="' + esc(a.ruta) + '">' + uiIco('clip') + esc(a.nombre) + '</button>';
  return '<span class="sop-adj u-c-mt">' + uiIco('clip') + esc(a.nombre) + ' (pedínoslo si lo necesitás)</span>';
}

// ── un pedido ──────────────────────────────────────────────────
function modal(id, cls) {
  var m = $(id); if (m) return m;
  m = document.createElement('div'); m.className = 'mo'; m.id = id;
  m.innerHTML = '<div class="md ' + (cls || '') + '"><div class="mh"><span class="mt2" id="' + id + '-tit"></span><button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="' + id + '">' + ico('cerrar') + '</button></div>' +
    '<div class="mb2" id="' + id + '-c"></div><div class="mf" id="' + id + '-pie"></div></div>';
  document.body.appendChild(m); return m;
}
async function verPedido(id) {
  modal('m-pt', 'md-xl'); set('m-pt-tit', id); $('m-pt-c').innerHTML = '<div class="loading"><div class="spin"></div></div>'; $('m-pt-pie').innerHTML = ''; openM('m-pt');
  try { P.t = await prpc('portal_ticket', P.como ? { tid: id, como: P.como } : { tid: id }); } catch (e) { $('m-pt-c').innerHTML = '<div class="empty u-c-rd">' + esc(e.message) + '</div>'; return; }
  var t = P.t.ticket, cerr = t.cerrado, puede = !P.como;
  set('m-pt-tit', t.id + ' · ' + t.titulo);
  var notas = (P.t.notas || []).map(function (n) {
    return '<div class="ft-note"><div class="ft-note-h"><span>' + uiIco('personas') + ' ' + esc(n.autor_nombre || n.autor) + (n.horas ? ' · <span class="m">' + phs(n.horas) + '</span>' : '') + '</span><span class="m">' + esc(pfh(n.fecha)) + '</span></div>' +
      '<div class="ft-note-t">' + esc(n.texto || '') + '</div>' + ((n.adjuntos || []).length ? '<div class="sop-adjs">' + n.adjuntos.map(adjP).join('') + '</div>' : '') + '</div>';
  }).join('') || '<div class="ft-info">Todavía no hay respuestas.</div>';
  var cons = t.consumo ? '<div class="u-s11-mt u-mt6">' + esc(t.consumo.titulo) + ': este mes usaste <span class="m">' + phs(t.consumo.usadas) + '</span> de <span class="m">' + phs(t.consumo.cupo) + '</span> (quedan <span class="m">' + phs(t.consumo.quedan) + '</span>).</div>' : '';
  // Seguimiento (pantalla 3 aprobada): riel de tres pasos con el color de cada estado; se encienden hasta el actual
  var paso = t.estado === 'Cerrado' ? 2 : t.estado === 'Nuevo' ? 0 : 1, medio = 'En proceso';
  var riel = '<div class="ui-riel">' + ['Nuevo', medio, 'Cerrado'].map(function (e, i) {
    return '<div class="ui-seg ui-e-' + UI_EST_TK[e][0] + (i <= paso ? ' on' : '') + '"><div class="ui-seg-b"></div><div class="ui-seg-l">' + esc(P_EST_TXT[e]) + '</div></div>'; }).join('') + '</div>';
  $('m-pt-c').innerHTML = riel +
    '<div class="ft-meta"><span>Sistema: ' + esc(t.desarrollo || '—') + '</span><span>Tipo: ' + esc(t.tipo || '—') + '</span><span>Creado: <span class="m">' + esc(pfh(t.creado)) + '</span></span>' +
      (t.relacionado_con ? '<span>Relacionado con <span class="m">' + esc(t.relacionado_con) + '</span></span>' : '') + '</div>' +
    (t.clasif_motivo ? uiMotivo('Clasificación: ' + t.clasif_motivo) : '') + (t.se_factura ? uiAviso((t.motivo_factura || 'Este pedido se factura aparte.') + ' Te llega en la factura.', 'adv') : '') + cons +
    '<div class="sec u-mt10">Tu pedido</div><div class="ft-note-t">' + esc(t.descripcion || '—') + '</div>' +
    ((P.t.adjuntos || []).length ? '<div class="sop-adjs">' + P.t.adjuntos.map(adjP).join('') + '</div>' : '') +
    (cerr ? '<div class="sec u-mt10">Cómo se resolvió</div><div class="ft-note sop-final"><div class="ft-note-t">' + esc(t.respuesta_final || '—') + '</div></div>' : '') +
    '<div class="sec u-mt10">Conversación</div>' + notas +
    (puede && !cerr ? '<div class="sec u-mt10">Responder</div><textarea class="fc" id="pt-txt" rows="3" placeholder="Escribinos acá"></textarea>' +
      '<div class="u-row8 u-mt6"><input class="fc u-f1" id="pt-arch" type="file" multiple aria-label="Archivos"><button class="btn bp sm" data-pacc="responder">' + ico('chat') + ' Enviar</button></div>' : '');
  $('m-pt-pie').innerHTML = puede && !cerr ? uiBtn('Ya está resuelto, cerrar', 'check', 's', 'data-pacc="cerrar"') : puede && cerr ? '<span class="u-s11-mt u-f1">¿Volvió a pasar? Abrí un pedido nuevo vinculado a este.</span>' + uiBtn('Volvió a pasar', 'mas', 's', 'data-pacc="volvio"') : '';
}
// archivos: <empresa>/<ticket>/<archivo>; la base valida la carpeta (soporte_puede_subir_archivo) y los registra
async function subirP(input, tid, notaId) {
  var fs = Array.prototype.slice.call((input && input.files) || []), emp = P.ini.empresa.id;
  for (var i = 0; i < fs.length; i++) {
    var f = fs[i];
    if (f.size > 10 * 1024 * 1024) { toast(f.name + ': pasa los 10 MB', 'err'); continue; }
    var ruta = emp + '/' + tid + '/' + Date.now() + '-' + f.name.replace(/[^\w.\-]+/g, '_');
    var up = await sb().storage.from('soporte').upload(ruta, f, { contentType: f.type || undefined });
    if (up.error) { toast(f.name + ': ' + up.error.message, 'err'); continue; }
    await prpc('portal_adjunto', { p: { ticket_id: tid, nota_id: notaId || '', ruta: ruta, nombre: f.name, tipo: f.type, bytes: String(f.size) } });
  }
}
async function abrirArchivo(ruta) {
  var u = await sb().storage.from('soporte').createSignedUrl(ruta, 300);
  if (u.error) return toast(u.error.message, 'err');
  window.open(u.data.signedUrl, '_blank', 'noopener');
}

// ── nuevo pedido ───────────────────────────────────────────────
function nuevoPedido(rel) {
  var I = P.ini, todos = I.desarrollos || [];
  // Pantalla 2 aprobada (06/11/2026): el cliente entra por proyecto y elige el sistema; las líneas de
  // mantenimiento y de horas de soporte (las que tienen mant_de) no se ofrecen. Cada sistema dice si
  // tiene un mantenimiento mensual vigente que lo cubra (mant_de del CRM, igual que soporte_abono_de).
  var des = todos.filter(function (d) { return (!d.es_mantenimiento && !(d.mant_de || []).length) || (rel && d.id === rel.desarrollo_id); });
  if (!des.length) des = todos;
  var conMant = function (d) { return todos.some(function (m) { return m.es_mantenimiento && m.vigente && (m.mant_de || []).indexOf(d.id) >= 0; }); };
  var sel = rel ? rel.desarrollo_id : (des.length === 1 ? des[0].id : ''), proys = [];
  des.forEach(function (d) { if (proys.indexOf(d.proyecto || '') < 0) proys.push(d.proyecto || ''); });
  var opDes = '<option value="">Elegí la aplicación</option>' + proys.map(function (p) {
    return '<optgroup label="' + esc(p || 'Sin proyecto') + '">' + des.filter(function (d) { return (d.proyecto || '') === p; }).map(function (d) {
      return '<option value="' + esc(d.id) + '"' + (d.id === sel ? ' selected' : '') + '>' + esc(d.titulo + ' · ' + (conMant(d) ? 'Mantenimiento mensual' : 'Sin mantenimiento')) + '</option>'; }).join('') + '</optgroup>';
  }).join('');
  modal('m-pn'); set('m-pn-tit', rel ? 'Volvió a pasar · ' + rel.id : 'Nuevo ticket');
  var tipos = (I.listas.tipo || []), ayuda = { 'Incidente': 'Algo dejó de andar o da un error', 'Consulta': 'Una duda sobre cómo usar algo', 'Quiero algo nuevo': 'Una mejora o algo que hoy no hace: lo cotizamos' };
  // Compacto (06/11/2026): entra en una pantalla sin scroll, con el mismo tamaño de letra
  $('m-pn-c').innerHTML = '<div class="por-compacto">' +
    '<div class="g2"><div class="fg"><label class="fl" for="pn-des">Sobre qué <span class="req">*</span></label><select class="fc" id="pn-des">' +
      opDes + '</select></div>' +
      '<div class="fg"><label class="fl" for="pn-pri">Urgencia</label><select class="fc" id="pn-pri">' + pOpts(I.listas.prioridad || [], 'Media') + '</select></div></div>' +
    '<div class="fg"><span class="fl">Qué necesitás</span><div class="por-tipos">' + tipos.map(function (t, i) {
      return '<label class="por-tipo"><input type="radio" name="pn-tipo" value="' + esc(t) + '"' + ((rel ? rel.tipo === t : i === 0) ? ' checked' : '') + '><span><b>' + esc(t) + '</b><br><span class="u-s11-mt">' + esc(ayuda[t] || '') + '</span></span></label>'; }).join('') + '</div></div>' +
    '<div class="fg"><label class="fl" for="pn-tit">Título <span class="req">*</span></label><input class="fc" id="pn-tit" maxlength="200" value="' + esc(rel ? 'Vuelve: ' + rel.titulo : '') + '"></div>' +
    '<div class="fg"><label class="fl" for="pn-desc">Contanos qué pasa</label><textarea class="fc" id="pn-desc" rows="3" placeholder="Qué hiciste, qué esperabas y qué pasó. Si hay un ejemplo (un número, un nombre), mejor.">' + (rel ? esc('Relacionado con ' + rel.id + '.\n') : '') + '</textarea></div>' +
    '<div class="fg"><label class="fl" for="pn-arch">Capturas o archivos <span class="u-s11-mt">· hasta 10 MB cada uno</span></label><input class="fc" id="pn-arch" type="file" multiple></div></div>';
  $('m-pn-pie').innerHTML = '<button class="btn bg" data-cerrar="m-pn">Cancelar</button><button class="btn bp" id="pn-ok">Enviar pedido</button>';
  $('pn-ok').onclick = async function () {
    var b = this; b.disabled = true;
    try {
      var tipo = (document.querySelector('input[name=pn-tipo]:checked') || {}).value || '';
      var r = await prpc('portal_crear', { p: { desarrollo_id: pv('pn-des'), tipo: tipo, prioridad: pv('pn-pri'), titulo: pv('pn-tit'), descripcion: pv('pn-desc'), relacionado_con: rel ? rel.id : '' } });
      await subirP($('pn-arch'), r.id, '');
      closeM('m-pn'); closeM('m-pt'); toast('Recibimos tu pedido ' + r.id, 'ok');
      await cargar(); P.tab = 'pedidos'; P.filtro = 'abiertos'; pintar(); verPedido(r.id);
    } catch (e) { toast(e.message || String(e), 'err'); }
    finally { b.disabled = false; }
  };
  openM('m-pn');
}

// ── un reporte ─────────────────────────────────────────────────
function verReporte(id) {
  var r = P.rep.find(function (x) { return x.id === id; }); if (!r) return;
  modal('m-pr', 'md-xl'); set('m-pr-tit', r.titulo || r.id); $('m-pr-pie').innerHTML = '';
  var bloque = function (t, x) { return x ? '<div class="sec u-mt10">' + t + '</div><div class="ft-note-t">' + esc(x) + '</div>' : ''; };
  var h = r.horas, horas = '';
  if (h) {
    horas = '<div class="sec u-mt10">Horas del mes</div>' + (h.mantenimientos || []).map(function (m) {
      return '<div class="u-s11-mt">' + esc(m.titulo) + ': <span class="m">' + phs(m.usadas) + '</span> de <span class="m">' + phs(m.cupo) + '</span>' + (pN(m.excedente) ? ' · <span class="ui-p-pendiente">' + phs(m.excedente) + ' exceden y se facturan aparte</span>' : '') + '</div>'; }).join('') +
      ((h.detalle || []).length ? '<ul class="sop-det">' + h.detalle.map(function (d) { return '<li><span class="m">' + esc(d.id) + '</span> ' + esc(d.titulo) + ' · <span class="m">' + phs(d.horas) + '</span> · ' + esc(d.tipo) + '</li>'; }).join('') + '</ul>' : '');
  }
  $('m-pr-pie').innerHTML = '<button class="btn bp" id="pr-pdf">' + uiIco('documento') + ' Descargar PDF</button>';
  $('m-pr-c').innerHTML = '<div class="ft-meta"><span class="m">' + esc(uiPeriodo(r.periodo)) + '</span>' + (r.desarrollo ? '<span>' + esc(r.desarrollo) + '</span>' : '') + '</div>' +
    bloque('Resumen', r.resumen) + bloque('Qué hicimos', r.hicimos) + bloque('Qué queda pendiente', r.pendiente) + bloque('Qué revisamos', r.revisamos) + horas +
    ((r.tickets || []).length ? '<div class="sec u-mt10">Pedidos incluidos</div><ul class="sop-det">' + r.tickets.map(function (t) { return '<li><span class="m">' + esc(t.id) + '</span> ' + esc(t.titulo) + '</li>'; }).join('') + '</ul>' : '') +
    ((r.adjuntos || []).length ? '<div class="sec u-mt10">Documentación</div><div class="sop-adjs">' + r.adjuntos.map(adjP).join('') + '</div>' : '');
  $('pr-pdf').onclick = function () {
    uiReportePdf({ titulo: r.titulo, periodo: r.periodo, empresa: (P.ini.empresa || {}).nombre, sistema: r.desarrollo, resumen: r.resumen, hicimos: r.hicimos,
      pendiente: r.pendiente, revisamos: r.revisamos, tickets: r.tickets || [], horas: r.horas });
  };
  openM('m-pr');
}

// ── clics ──────────────────────────────────────────────────────
document.addEventListener('click', async function (ev) {
  var b = ev.target.closest('[data-ptab],[data-pfil],[data-pver],[data-prep],[data-pnuevo],[data-padj],[data-pacc]'); if (!b || b.disabled) return;
  if (b.hasAttribute('data-ptab')) { P.tab = b.getAttribute('data-ptab'); return pintar(); }
  if (b.hasAttribute('data-pfil')) { P.filtro = b.getAttribute('data-pfil'); return pintar(); }
  if (b.hasAttribute('data-pver')) return verPedido(b.getAttribute('data-pver'));
  if (b.hasAttribute('data-prep')) return verReporte(b.getAttribute('data-prep'));
  if (b.hasAttribute('data-pnuevo')) return nuevoPedido(null);
  if (b.hasAttribute('data-padj')) return abrirArchivo(b.getAttribute('data-padj'));
  var a = b.getAttribute('data-pacc'), t = P.t && P.t.ticket;
  if (a === 'volvio') return nuevoPedido(t);
  if (a === 'cerrar') {
    if (!(await ask('El ticket queda cerrado y le avisamos al equipo.', '¿Ya está resuelto?', { ok: 'Cerrar' }))) return;
    try { await prpc('portal_cerrar', { p: { ticket_id: t.id } }); toast('Ticket cerrado', 'ok'); await cargar(); pintar(); verPedido(t.id); }
    catch (e) { toast(e.message || String(e), 'err'); }
    return;
  }
  if (a === 'responder') {
    b.disabled = true;
    try {
      var arch = $('pt-arch'), hay = arch && arch.files.length > 0;
      var r = await prpc('portal_responder', { p: { ticket_id: t.id, texto: pv('pt-txt'), con_adjuntos: hay } });
      if (hay) await subirP(arch, t.id, r.id);
      toast('Mensaje enviado', 'ok'); await cargar(); pintar(); verPedido(t.id);
    } catch (e) { toast(e.message || String(e), 'err'); }
    finally { b.disabled = false; }
  }
});
document.addEventListener('change', function (ev) { if (ev.target.id === 'p-des') { P.des = ev.target.value; pintar(); } });
document.addEventListener('DOMContentLoaded', arrancarPortal);
