/* ══════════════════════════════════════════════════════════════════════
   app.js · la cáscara: barra, menú lateral, rutas y arranque
   ──────────────────────────────────────────────────────────────────────
   Una sola página. Cambiar de módulo cambia el #hash (#/pm, #/pm/proy) y
   dibuja la vista en #vista, sin recargar nada.

   Cada módulo se registra en MODULOS, con sus subpantallas en «subs» (van
   en el menú lateral, que se abre en acordeón y se colapsa a íconos).
   Mientras no esté hecho (listo:false), su vista dice que sigue en el CRM
   actual y ofrece abrirlo ahí.
   Para pasar un módulo: escribir js/vistas/<id>.js que defina
   VISTAS['<id>'] = async function(el) { … } y marcarlo listo:true. Si
   tiene subpantallas, VISTAS['<id>'].irA(sub) cambia de una a otra sin
   releer, y la vista llama marcarSub(sub) cada vez que pinta.

   Velocidad: abrirModulo() muestra lo último que se leyó y lo actualiza
   por detrás, y después de la primera pantalla se precargan los demás
   módulos (VISTAS['<id>'].precargar). Volver a un módulo no espera a la base.
   ══════════════════════════════════════════════════════════════════════ */
var MODULOS = [
  { id: 'hoy',      nombre: 'Hoy',            ico: 'casa',     listo: true  },
  { id: 'clientes', nombre: 'Clientes',       ico: 'personas', listo: true },   // Empresas y Contactos son pestañas adentro (29/10/2026)
  { id: 'pm',       nombre: 'Proyectos',      ico: 'tablero',  listo: true },   // Proyectos | Seguimiento son pestañas adentro (02/11/2026)
  { id: 'soporte',  nombre: 'Soporte',        ico: 'chat',     listo: true,     // el equipo; el cliente entra por su portal (06/11/2026)
    subs: [['tickets', 'Tickets'], ['tablero', 'Tablero'], ['reportes', 'Reportes'], ['accesos', 'Accesos al portal']] },
  { id: 'mails',    nombre: 'Mails por enviar', ico: 'mail',   listo: true },   // una sola bandeja para todos los mails (11/12/2026)
  { id: 'cot',      nombre: 'Cotizador',      ico: 'lista',    listo: true },   // Nuevo proyecto y Borradores (03/11/2026)
  { id: 'pweb',     nombre: 'Presupuestos web', ico: 'documento', listo: true },   // pedidos del cotizador de la web (14/12/2026)
  { id: 'demos',    nombre: 'Demos',          ico: 'web',      listo: true },   // registros del portal app.giwa-ia.com (14/12/2026)
  { id: 'admin',    nombre: 'Administración', ico: 'plata',    listo: true,
    subs: [['fact', 'Facturación'], ['gastos', 'Gastos'], ['prov', 'Proveedores'], ['imp', 'Impuestos'], ['tip', 'Tipos de desarrollo']] },   // IPC y TC pasa a Herramientas (17/11/2026)
  { id: 'fin',      nombre: 'Estado financiero', ico: 'porcentaje', listo: true },
  { id: 'her',      nombre: 'Herramientas',   ico: 'lamparita', listo: true,
    subs: [['meta', 'Simulador Costos Meta'], ['nda', 'NDA'], ['pol', 'Política económica', ['v.gagey@giwa-ia.com', 's.echavarria@giwa-ia.com']], ['idx', 'IPC y TC'], ['analisis', 'Análisis'], ['mejoras', 'Solicitudes de mejoras'], ['fun', 'Funcionalidades', ['v.gagey@giwa-ia.com', 's.echavarria@giwa-ia.com']]] },   // Funcionalidades: sólo Sebas y Victoria (20/11/2026)
  { id: 'config',   nombre: 'Configuración',  ico: 'ajustes',  listo: true,
    subs: [['listas', 'Listas'], ['estados', 'Estados'], ['gastos', 'Contrataciones y tarifas'], ['usu', 'Usuarios'], ['telegram', 'Integraciones'], ['diag', 'Diagnóstico'], ['web', 'Web'], ['datos', 'Datos', 'v.gagey@giwa-ia.com', '#/datos']] },   // 14/12/2026: Estados nuevo; Valor hora y targets pasa a Política económica
  // Administración de datos (03/11/2026): el menú sólo se lo muestra a Victoria; el permiso real lo da la base (crm_giwa.es_duena)
  { id: 'datos',    nombre: 'Datos',          ico: 'lista',    listo: true, solo: 'v.gagey@giwa-ia.com', oculto: true }   // se entra desde Configuración
];
var VISTAS = {};          // id → async function(el): la llenan js/vistas/*.js
var _recargarVista = null;
var _montado = '';        // el módulo que está dibujado en #vista

function _ruta() {
  var p = location.hash.replace(/^#\/?/, '').split('/');
  return { mod: p[0] || 'hoy', sub: p[1] || '' };
}
function _moduloActual() {
  var id = _ruta().mod;
  return MODULOS.find(function(m){ return m.id === id; }) || MODULOS[0];
}
// La subpantalla que pide el #hash (las vistas la leen al entrar)
function subPedida() { return _ruta().sub; }
// La vista avisa en qué subpantalla quedó: el #hash y el menú la siguen, sin recargar
function marcarSub(sub) {
  var r = _ruta();
  if ((sub || '') !== r.sub) history.replaceState(null, '', '#/' + r.mod + (sub ? '/' + sub : ''));
  pintarBarra();
}

// ── la barra y el menú lateral ──────────────────────────────────
function pintarBarra() {
  var act = _moduloActual(), sub = _ruta().sub;
  var yo = String((CRM_USUARIO && CRM_USUARIO.mail) || '').toLowerCase();
  document.getElementById('nav-mods').innerHTML = MODULOS.filter(function(m) { return !m.oculto && (!m.solo || m.solo === yo); }).map(function(m) {
    var on = m.id === act.id, subs = (m.subs || []).filter(function(s) { return !s[2] || [].concat(s[2]).indexOf(yo) >= 0; });   // s[2]: un mail o una lista (20/11/2026)
    var h = '<div class="lat-grupo"><a class="lat-mod ui-mi' + (on ? ' on' : '') + '" href="#/' + m.id + '"' + (on ? ' aria-current="page"' : '') + '>' +
      ico(m.ico, 'ui-ico') + '<span class="lat-txt">' + m.nombre + '</span>' +
      (m.id === 'mails' && typeof MAILS_N === 'number' && MAILS_N > 0 ? '<span class="lat-txt ui-num">' + MAILS_N + '</span>' : '') +   // los borradores (js/vistas/mails.js)
      (subs.length ? '<span class="lat-chev">' + ico(on ? 'arriba' : 'abajo') + '</span>' : '') + '</a>';
    // abierto el del módulo actual; colapsado, todos salen flotando al pasar el mouse
    h += '<div class="lat-subs ui-sub' + (on ? ' abierto' : '') + '"><div class="lat-tit">' + m.nombre + '</div>' +
      subs.map(function(s, i) {
        var son = on && (sub ? s[0] === sub : i === 0);
        return '<a class="lat-sub ui-mi' + (son ? ' on' : '') + '" href="' + (s[3] || '#/' + m.id + '/' + s[0]) + '"' + (son ? ' aria-current="page"' : '') + '>' + s[1] + '</a>';
      }).join('') + '</div></div>';
    return h;
  }).join('');
  set('top-fecha', new Date().toLocaleDateString('es-AR', { weekday:'short', day:'numeric', month:'short' }));
  set('user-lbl-top', CRM_USUARIO ? CRM_USUARIO.nombre : '');
}
// Pantallas de menos de 1024 (10/12/2026): el menú va colapsado y se abre por encima del contenido (lat-flota), sin guardar
// la preferencia. En el teléfono (≤ 720) está oculto y lo abre el botón de la barra (☰).
var _LAT_ANGOSTO = window.matchMedia('(max-width: 1023px)');
function _latCerrado(v) {
  if (v !== undefined) { try { localStorage.setItem('lat_cerrado', v ? '1' : ''); } catch (e) {} }
  var c = false; try { c = localStorage.getItem('lat_cerrado') === '1'; } catch (e) {}
  if (!_LAT_ANGOSTO.matches) document.body.classList.remove('lat-flota');
  else c = !document.body.classList.contains('lat-flota');
  document.body.classList.toggle('lat-cerrado', c);
  var b = document.getElementById('lat-tog');
  if (b) { b.setAttribute('aria-label', c ? 'Expandir el menú' : 'Colapsar el menú'); b.setAttribute('data-tip', c ? 'Expandir el menú' : 'Colapsar el menú'); }
  return c;
}
function alternarMenu() {
  if (_LAT_ANGOSTO.matches) { document.body.classList.toggle('lat-flota'); return _latCerrado(); }
  _latCerrado(!document.body.classList.contains('lat-cerrado'));
}
function _latFlotaCerrar() { if (document.body.classList.contains('lat-flota')) { document.body.classList.remove('lat-flota'); _latCerrado(); } }
_LAT_ANGOSTO.addEventListener('change', function () { _latCerrado(); });
// Abierto encima del contenido: se cierra al elegir una pantalla o al tocar afuera
document.addEventListener('click', function (ev) {
  if (!document.body.classList.contains('lat-flota') || ev.target.closest('#lat-tog, #nav-menu')) return;
  if (ev.target.closest('a.lat-mod, a.lat-sub') || !ev.target.closest('.lat')) _latFlotaCerrar();
});

// ── las vistas ──────────────────────────────────────────────────
async function mostrarVista() {
  var m = _moduloActual(), r = _ruta();
  // mismo módulo, otra subpantalla: la cambia la vista, sin volver a leer
  if (m.id === _montado && m.listo && VISTAS[m.id] && VISTAS[m.id].irA) { pintarBarra(); VISTAS[m.id].irA(r.sub); return; }   // sin sub: cada vista decide (Administración vuelve al Dashboard)
  _montado = m.id;
  pintarBarra();
  document.title = 'GIWA · ' + m.nombre;
  var el = document.getElementById('vista');
  _recargarVista = null;
  if (m.listo && VISTAS[m.id]) {
    _recargarVista = function(){ return VISTAS[m.id](el, { forzar: true }); };
    try { await VISTAS[m.id](el); }
    catch (e) { el.innerHTML = '<div class="card">No pude cargar ' + esc(m.nombre) + ': ' + esc(e.message || e) + '</div>'; }
  } else {
    el.innerHTML = vistaPendiente(m);
  }
}
function vistaPendiente(m) {
  // nuevo:true = no existe en el CRM actual: no hay adónde mandarlo
  if (m.nuevo) return '<div class="card"><div class="sec">' + esc(m.nombre.toUpperCase()) + '</div>' +
    '<p>Módulo nuevo, todavía en preparación.</p></div>';
  return '<div class="card">' +
    '<div class="sec">' + esc(m.nombre.toUpperCase()) + '</div>' +
    '<p>Esta pantalla todavía funciona en el CRM actual. Pasa a esta app en la fase 3.</p>' +
    '<a class="btn bp sm" href="' + CRM_CONFIG.crmViejo + '" target="_blank" rel="noopener">' +
      ico('abrir') + ' Abrir el CRM actual</a>' +
  '</div>';
}
function recargar() { if (_recargarVista) _recargarVista(); }

// Abre un módulo. Con datos ya leídos los pinta en el acto y los relee por
// detrás: si cambió algo (firma distinta) y el módulo sigue en pantalla,
// repinta. Sin datos (o con «forzar», el botón de actualizar), espera.
//   o = { id, cargado(), cargar(), pintar(), firma(), texto, forzar }
async function abrirModulo(el, o) {
  if (o.cargado() && !o.forzar) {
    o.pintar();
    var antes = o.firma();
    o.cargar().then(function () { if (_montado === o.id && o.firma() !== antes) o.pintar(); })
      .catch(function (e) { toast('No pude actualizar: ' + (e.message || e), 'err'); });
    return;
  }
  el.innerHTML = '<div class="loading"><div class="spin"></div> ' + (o.texto || 'Cargando…') + '</div>';
  await o.cargar();
  if (_montado === o.id) o.pintar();
}
// Después de la primera pantalla, los otros módulos leen sus datos sin pintar
function _precargar() {
  MODULOS.forEach(function (m) {
    var v = VISTAS[m.id];
    if (m.listo && v && v.precargar && m.id !== _montado) v.precargar().catch(function () {});
  });
}

// ── el arranque ─────────────────────────────────────────────────
function pantallaAcceso(titulo, texto, conBoton) {
  document.getElementById('app').hidden = true;
  var a = document.getElementById('acceso');
  a.hidden = false;
  set('acceso-tit', titulo);
  set('acceso-msg', texto);
  document.getElementById('acceso-btn').hidden = !conBoton;
  document.getElementById('acceso-gis').hidden = true;
  if (conBoton) botonGoogle(document.getElementById('acceso-gis'), { hd: CRM_CONFIG.dominio, respaldo: document.getElementById('acceso-btn') });
  document.getElementById('acceso-salir').hidden = conBoton;
}

async function arrancar() {
  var r;
  try { r = await sesionDelEquipo(); }
  catch (e) { r = { ok: false, motivo: 'error', detalle: e.message || String(e) }; }
  if (!r.ok) {
    if (r.motivo === 'sin-sesion' && CRM_ERROR_LOGIN)
      return pantallaAcceso('No pudiste entrar', CRM_ERROR_LOGIN, true);
    if (r.motivo === 'sin-sesion')
      return pantallaAcceso('CRM interno', 'Exclusivo para el equipo de GIWA. Entrá con tu cuenta @' + CRM_CONFIG.dominio + '.', true);
    if (r.motivo === 'fuera-del-equipo') {
      // Un cliente del portal de soporte que cayó acá (p. ej. el link del mail volvió a la raíz): va a su portal (06/11/2026)
      var pe = {}; try { pe = await db().rpc('mi_empresa_portal'); } catch (e) {}
      if (pe && pe.data) return location.replace('soporte/' + location.hash);
      return pantallaAcceso('Acceso restringido', 'La cuenta ' + r.detalle + ' no está habilitada en el CRM.', false);
    }
    return pantallaAcceso('No pude conectarme', r.detalle || 'Probá de nuevo en un rato.', false);
  }
  document.getElementById('acceso').hidden = true;
  document.getElementById('app').hidden = false;
  _latCerrado();
  // Un enlace al #hash en el que ya estamos no dispara hashchange (ej.: Seguimiento
  // desde la ficha de un proyecto): esa subpantalla se pide directo a la vista
  document.getElementById('nav-mods').addEventListener('click', async function (ev) {
    // Un popup abierto se cierra al navegar; con cambios sin guardar, primero pregunta (09/12/2026)
    var l = ev.target.closest('a[href]');
    if (l && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey) {   // con esas teclas se abre otra pestaña: acá no se cierra nada
      if (modalesConCambios()) { ev.preventDefault(); if (await salirDeModales()) l.click(); return; }
      cerrarModales();
    }
    var a = ev.target.closest('a.lat-sub'), v = VISTAS[_montado];
    if (!a || a.getAttribute('href') !== location.hash || !v || !v.irA) return;
    ev.preventDefault(); v.irA(_ruta().sub);
  });
  // Atrás, Adelante y los accesos internos: la misma regla que el menú (10/12/2026). El navegador ya cambió la dirección:
  // con cambios sin guardar se repone la de antes, se pregunta y recién ahí se navega
  window.addEventListener('hashchange', async function (ev) {
    if (modalesConCambios()) {
      history.pushState(null, '', ev.oldURL);
      if (await salirDeModales()) history.back();
      return;
    }
    cerrarModales();
    mostrarVista();
  });
  await mostrarVista();
  setTimeout(_precargar, 600);
}
document.addEventListener('DOMContentLoaded', arrancar);
