/* ══════════════════════════════════════════════════════════════════════
   ayuda-soporte.js · la ayuda del portal de soporte, para el cliente (17/12/2026)
   ──────────────────────────────────────────────────────────────────────
   Un solo texto para dos lugares: la pestaña Ayuda del portal (portal.js) y
   «Copiar instructivo para el cliente» de Soporte (soporte.js). La ayuda del
   equipo vive en soporte.js: este archivo lo carga el portal, sin datos internos.
   Si cambia un botón o un paso del portal, se corrige acá.
   ayudaHtml(A) la dibuja · ayudaTexto(A) la pasa a texto para mail o WhatsApp.
   ══════════════════════════════════════════════════════════════════════ */
var AYUDA_CLIENTE = {
  guias: [
    { t: 'Tu primer ingreso', p: [
      'Abrí el mail «Activá tu portal de soporte de GIWA» y tocá «Activar portal».',
      'Creá tu contraseña. Quedás adentro.',
      'Las próximas veces entrá en soporte.giwa-ia.com con tu mail y contraseña, o con Google.'] },
    { t: 'Cargar un pedido', p: [
      'Tocá «Nuevo ticket» y elegí la aplicación.',
      'Indicá qué necesitás: Incidente, Consulta o Quiero algo nuevo.',
      'Contanos qué hiciste, qué esperabas y qué pasó. Sumá capturas o archivos, de hasta 10 MB cada uno.'] }
  ],
  faq: [
    ['Olvidé mi contraseña', 'Escribí tu mail en el ingreso y tocá «Olvidé mi contraseña». Te llega un botón que dura 24 horas.'],
    ['No me llegó el mail para entrar', 'Mirá en correo no deseado. Si no está, tocá «Olvidé mi contraseña» en el ingreso: si tu mail tiene acceso, te llega otro.'],
    ['¿Cómo sé en qué está mi pedido?', 'Nuevo: lo recibimos. En proceso: estamos trabajando. Cerrado: abrilo y ves cómo se resolvió.'],
    ['El problema volvió', 'Abrí el ticket cerrado y tocá «Volvió a pasar». Se crea uno nuevo, vinculado al anterior.'],
    ['¿Mi pedido tiene costo?', 'Si se factura aparte, el ticket te lo avisa. «Quiero algo nuevo» se cotiza antes de hacerlo.'],
    ['¿Quién ve mis pedidos?', 'El equipo de GIWA y las personas de tu empresa que tienen acceso al portal.'],
    ['Quiero sumar a alguien de mi equipo', 'Escribinos a soporte@giwa-ia.com con su nombre y su mail.']
  ]
};
// Los dígitos van en la letra de los números
function _ayNum(s) { return esc(s).replace(/(\d+)/g, '<span class="ui-num">$1</span>'); }
function ayudaHtml(A) {
  return A.guias.map(function (g) {
    return '<div class="sec u-mt10">' + esc(g.t) + '</div><ol class="sop-pasos">' + g.p.map(function (x) { return '<li>' + _ayNum(x) + '</li>'; }).join('') + '</ol>';
  }).join('') + '<div class="sec u-mt10">Preguntas frecuentes</div>' + A.faq.map(function (q) {
    return '<details class="sop-faq"><summary>' + esc(q[0]) + '</summary><div>' + _ayNum(q[1]) + '</div></details>'; }).join('');
}
function ayudaTexto(A) {
  return A.guias.map(function (g) { return g.t + '\n' + g.p.map(function (x, i) { return (i + 1) + '. ' + x; }).join('\n'); }).join('\n\n') +
    '\n\nPreguntas frecuentes\n' + A.faq.map(function (q) { return '\n' + q[0] + '\n' + q[1]; }).join('\n');
}
