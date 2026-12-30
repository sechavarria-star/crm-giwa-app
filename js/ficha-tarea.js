/* ══════════════════════════════════════════════════════════════════════
   ficha-tarea.js · LA ficha de tarea (reemplaza _FichaTarea.html)
   ──────────────────────────────────────────────────────────────────────
   Tareas, recordatorios administrativos, reuniones y sus comentarios. La
   usan Hoy y, más adelante, PM y Administración.

     verTarea(id, opts)       la tarea + sus comentarios, con sus acciones
     nuevaTarea(ctx, opts)    alta; ctx = { clientId, projectId }
     tareaHecha(t, opts)      el tilde de las listas: finalizar o procesar
     nuevaRegla(ctx, opts)    «Nuevo recordatorio» (regla de alerta, sólo
                              Administración); ctx = { clientId, projectId, itemId }
       opts  { onSave: fn() }   se llama después de cualquier cambio

   Lee de crm_giwa.v_tareas y escribe con las funciones de la base
   (finalizar_tarea, procesar_alerta, delegar_tarea, ...): las reglas
   (quién puede, qué pasa con una recurrente) viven allá, no acá.

   Una tarea puede tener varios participantes en un solo registro (04/11/2026;
   los recordatorios nacen con uno). Antes, un solo responsable: «Para quién» era un
   desplegable, no una lista para tildar.

   PENDIENTE: reuniones (Calendar, puente de Google).
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  var T = { base: null, baseT: 0, t: null, onSave: null };
  function $(id) { return document.getElementById(id); }
  function v(id) { return String(($(id) || {}).value || '').trim(); }

  var HTML =
    '<div class="mo" id="m-ftv"><div class="md">' +
      '<div class="mh"><span class="mt2" id="ftv-tit">Tarea</span><button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-ftv">' + ico('cerrar') + '</button></div>' +
      '<div class="mb2">' +
        '<div class="ft-ctx" id="ftv-ctx"></div><div class="ft-meta" id="ftv-meta"></div>' +
        '<div class="ft-note-t u-mb12" id="ftv-desc"></div>' +
        '<div class="u-row6" id="ftv-acc"></div>' +
        '<div class="ft-box" id="ftv-fin"><div class="fg"><label class="fl" for="ftv-fnota">Nota de cierre</label><textarea class="fc" id="ftv-fnota" rows="2" placeholder="Opcional"></textarea></div>' +
          '<div class="ft-pie"><button class="btn bg sm" data-fta="volver">Cancelar</button> <button class="btn bok sm" data-fta="finok">' + ico('check') + ' Finalizar</button></div></div>' +
        '<div class="ft-box" id="ftv-del"><div class="fg"><span class="fl ft-lbl">Delegar a</span><div class="ft-pills" id="ftv-to" role="group" aria-label="Delegar a"></div></div>' +
          '<textarea class="fc" id="ftv-dnota" rows="2" placeholder="Por qué se delega (opcional)"></textarea>' +
          '<div class="ft-pie"><button class="btn bg sm" data-fta="volver">Cancelar</button> <button class="btn bp sm" data-fta="delegar">' + ico('flecha') + ' Delegar</button></div></div>' +
        '<div class="ft-box" id="ftv-par"><div class="fg"><span class="fl ft-lbl">Sumar a</span><div class="ft-pills" id="ftv-par-sel" role="group" aria-label="Sumar a"></div></div>' +
          '<div class="ft-pie"><button class="btn bg sm" data-fta="volver">Cancelar</button> <button class="btn bp sm" data-fta="participantes">Sumar</button></div></div>' +
        '<div class="ft-box" id="ftv-pos"><div class="fg"><span class="fl ft-lbl">Postergar al</span><div id="ftv-pos-c"></div></div>' +
          '<div class="fg"><label class="fl" for="ftv-pnota">Motivo</label><input class="fc" id="ftv-pnota" placeholder="Opcional"></div>' +
          '<div class="ft-pie"><button class="btn bg sm" data-fta="volver">Cancelar</button> <button class="btn bp sm" data-fta="posponer">Postergar</button></div></div>' +
        '<div class="ft-box" id="ftv-arc"><div class="u-s12" id="ftv-arc-t"></div>' +
          '<div class="ft-pie"><button class="btn bg sm" data-fta="volver">Cancelar</button> <button class="btn bp sm" data-fta="reemplazar" id="ftv-rep-ok">Reemplazar</button></div></div>' +
        // Archivos (10/12/2026): salen de los comentarios «Documentos: …»; uno equivocado se reemplaza sin cerrar la tarea
        '<div class="ft-sep"><div class="u-row8"><div class="sec u-f1">Archivos</div><label class="btn bg xs">' + ico('clip') + ' Adjuntar<input type="file" id="ftv-doc" class="ui-arch-inp" multiple hidden></label></div>' +
          '<input type="file" id="ftv-rep" class="ui-arch-inp" hidden aria-label="Archivo nuevo"><div id="ftv-archs"></div></div>' +
        '<div class="ft-sep"><div class="sec">Comentarios</div>' +
          '<div class="ft-pills u-mb6" id="ftv-qk" role="group" aria-label="Comentarios rápidos" hidden></div>' +
          '<textarea class="fc" id="ftv-txt" rows="2" placeholder="Escribí un comentario… (@ para mencionar)" aria-label="Comentario"></textarea>' +
          '<div class="u-row8 u-mt6 u-mb12"><label class="u-row6" id="ftv-seg-l" hidden><input type="checkbox" id="ftv-seg"> <span id="ftv-seg-t"></span></label>' +
            '<button class="btn bp sm u-mla" data-fta="comentar">' + ico('chat') + ' Comentar</button></div>' +
          '<div id="ftv-coms"></div></div>' +
      '</div>' +
    '</div></div>' +
    '<div class="mo" id="m-ftn"><div class="md md-sm">' +
      '<div class="mh"><span class="mt2">Nueva tarea</span><button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-ftn">' + ico('cerrar') + '</button></div>' +
      '<div class="mb2">' +
        // Igual que _FichaTarea (26/10): Qué · Proyecto (o «Sólo cliente») · Para quién · Vence · Prioridad · detalle opcional
        // Formato de la ficha original (27/10): rótulos en mayúsculas, prioridad con banderitas, personas y tareas rápidas en botones
        '<div class="fg"><label class="fl ft-lbl" for="ftn-tit">Qué hay que hacer <span class="req">*</span></label><div class="ft-pills u-mb6" id="ftn-rap"></div><input class="fc" id="ftn-tit"></div>' +
        '<div class="g2"><div class="fg"><span class="fl ft-lbl">Para quién</span><div class="ft-pills" id="ftn-who" role="radiogroup" aria-label="Para quién"></div></div>' +
          '<div class="fg"><label class="fl ft-lbl" for="ftn-vence">Vence</label><input class="fc" type="date" id="ftn-vence"></div></div>' +
        // Carga rápida (30/12/2026): alcanza con el título y Enter; lo demás, plegado
        '<details class="ft-mas" id="ftn-mas"><summary class="fl ft-lbl"><span class="chev">' + ico('derecha') + '</span>Más datos</summary>' +
        '<div class="g2"><div class="fg"><label class="fl ft-lbl" for="ftn-cli">Cliente</label><select class="fc" id="ftn-cli"></select></div>' +
          '<div class="fg"><label class="fl ft-lbl" for="ftn-proy">Proyecto</label><select class="fc" id="ftn-proy"></select></div></div>' +
        '<div class="fg"><span class="fl ft-lbl">Prioridad</span><div class="ft-pills" id="ftn-prio" role="radiogroup" aria-label="Prioridad"></div></div>' +
        '<div class="fg"><label class="fl ft-lbl" for="ftn-det">Detalle</label><textarea class="fc" id="ftn-det" rows="3" placeholder="Opcional"></textarea></div>' +
        '<div class="fg"><label class="fl ft-lbl" for="ftn-doc">Documentos</label><input class="fc" type="file" id="ftn-doc" multiple><div class="ft-info">Van a la carpeta de Drive de la empresa.</div></div></details>' +
      '</div>' +
      '<div class="mf"><button class="btn bg" data-cerrar="m-ftn">Cancelar</button><button class="btn bp" id="ftn-ok">Guardar</button></div>' +
    '</div></div>' +
    '<div class="mo" id="m-fta"><div class="md md-sm">' +
      '<div class="mh"><span class="mt2">Nuevo recordatorio</span><button class="btn bg sm btn-ico" data-tip="Cerrar" aria-label="Cerrar" data-cerrar="m-fta">' + ico('cerrar') + '</button></div>' +
      '<div class="mb2">' +
        '<div class="fg"><label class="fl" for="fta-tipo">Tipo de recordatorio <span class="req">*</span></label><select class="fc" id="fta-tipo"></select></div>' +
        '<div class="g2"><div class="fg"><label class="fl" for="fta-cli">Cliente <span class="req">*</span></label><select class="fc" id="fta-cli"></select></div>' +
          '<div class="fg"><label class="fl" for="fta-alc">Proyectos / Desarrollos</label><select class="fc" id="fta-alc"></select></div></div>' +
        '<div class="g3"><div class="fg"><label class="fl" for="fta-ini">Fecha desde <span class="req">*</span></label><input class="fc" type="date" id="fta-ini"></div>' +
          '<div class="fg"><label class="fl" for="fta-meses">Durante (meses)</label><input class="fc u-tr" type="number" min="1" id="fta-meses" value="12"></div>' +
          '<div class="fg"><label class="fl" for="fta-frec">Cada cuánto</label><select class="fc" id="fta-frec"></select></div></div>' +
        '<div class="g2"><div class="fg" id="fta-win"><label class="fl">Se factura</label><div class="ft-days">del <input class="fc" type="number" min="1" max="31" id="fta-d1" value="1" aria-label="Desde el día">' +
          ' al <input class="fc" type="number" min="1" max="31" id="fta-d2" value="10" aria-label="Hasta el día"> de cada mes</div></div>' +
          '<div class="fg"><label class="fl" for="fta-who">Para quién</label><select class="fc" id="fta-who"></select></div></div>' +
        '<div class="ft-sum" id="fta-sum"></div><div class="ft-info" id="fta-ipc"></div>' +
        '<div class="fg"><label class="fl" for="fta-det">Detalle</label><textarea class="fc" id="fta-det" rows="2"></textarea></div>' +
      '</div>' +
      '<div class="mf"><button class="btn bg" data-cerrar="m-fta">Cancelar</button><button class="btn bp" id="fta-ok">Guardar</button></div>' +
    '</div></div>';

  document.addEventListener('DOMContentLoaded', function () {
    var d = document.createElement('div'); d.innerHTML = HTML;
    while (d.firstChild) document.body.appendChild(d.firstChild);
    document.body.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-fta]'); if (!b) return;
      var a = b.getAttribute('data-fta');
      if (a === 'finok') finalizar();
      if (a === 'procesar') sinPendiente(function () { hecho(T.t, true); });
      if (a === 'caja') sinPendiente(function () { abrirCaja(b.getAttribute('data-caja')); });
      if (a === 'delegar') delegar();
      if (a === 'participantes') participantes();
      if (a === 'volver') { cerrarCajas(); if (!v('ftv-txt')) delete $('m-ftv').dataset.sucio; }
      if (a === 'posponer') posponer();
      if (a === 'comentar') comentar();
      if (a === 'com-bor') borrarComentario(b.getAttribute('data-c')).then(function (ok) { if (ok) { comentarios(T.t.id); avisar(T.onSave); } });
      if (a === 'rep') { T.rep = T.arch[+b.getAttribute('data-i')]; $('ftv-rep').value = ''; $('ftv-rep').click(); }
      if (a === 'reemplazar') reemplazar();
      if (a === 'aj-ipc') { closeM('m-ftv'); abrirAjusteIPC({ item_ids: [b.getAttribute('data-id')], alerta_id: T.t.id, onSave: T.onSave }); }
      if (a === 'cb-fact' || a === 'cb-pago') { closeM('m-ftv'); (a === 'cb-fact' ? abrirFactura : abrirPago)({ item_id: b.getAttribute('data-id') }, { onSave: T.onSave }); }
    });
    // «Sin fecha» apaga la fecha y el aviso, en la ventana y en las listas
    document.body.addEventListener('change', function (ev) { var id = ev.target.getAttribute && ev.target.getAttribute('data-psf'); if (id) sinFecha(id, ev.target.checked); });
    $('ftn-ok').onclick = guardarNueva;
    $('ftn-tit').onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); guardarNueva(); } };
    $('fta-ok').onclick = guardarRegla;
    $('fta-tipo').onchange = function () { reglaTipo(); };
    $('fta-cli').onchange = function () { reglaCliente(); };
    $('fta-alc').onchange = function () { reglaInicio(); };
    ['fta-ini', 'fta-meses', 'fta-frec', 'fta-d1', 'fta-d2'].forEach(function (id) { $(id).addEventListener('change', function () { if (id === 'fta-ini') T.iniTocado = true; reglaResumen(); }); });
    // Comentario rápido: un clic carga el texto para editarlo (botones, no desplegable)
    $('ftv-doc').onchange = adjuntar;
    $('ftv-rep').onchange = elegirReemplazo;
    $('ftv-qk').onclick = function (e) { var b = e.target.closest('[data-qk]'); if (b) { $('ftv-txt').value = b.getAttribute('data-qk'); $('ftv-txt').focus(); } };
    // Botones de una sola elección (prioridad, para quién, delegar a) y tareas rápidas
    // Uno o más: delegar, participantes y «Para quién»
    ['ftv-to', 'ftv-par-sel', 'ftn-who'].forEach(function (id) { $(id).addEventListener('click', function (e) { var b = e.target.closest('.ft-pill'); if (b) b.classList.toggle('on'); }); });
    ['ftn-prio'].forEach(function (id) {
      $(id).addEventListener('click', function (e) { var b = e.target.closest('.ft-pill'); if (!b) return;
        this.querySelectorAll('.ft-pill').forEach(function (x) { x.classList.toggle('on', x === b); }); });
    });
    $('ftn-cli').onchange = function () { llenarProyectos(''); };
    $('ftn-rap').onclick = function (e) { var b = e.target.closest('[data-rap]'); if (b) { $('ftn-tit').value = b.getAttribute('data-rap'); $('ftn-tit').focus(); } };
  });

  // ── lo que no cambia en la sesión: equipo, listas, clientes, proyectos ──
  function lista(s, sep) { return String(s || '').split(sep || ',').map(function (x) { return x.trim(); }).filter(Boolean); }
  async function base() {
    if (T.base && Date.now() - T.baseT < 60000) return T.base;
    var r = await Promise.all([
      db().from('usuarios').select('mail,nombre,rol').eq('es_giwa', true).eq('activo', true).order('orden'),
      db().from('cot_config').select('clave,valor').in('clave', ['Tarea_Prioridad', 'Tarea_Rapida', 'Comentario_Estado', 'Comentario_Rapido', 'Tarea_AlertaTipo', 'Tarea_Frecuencia']),
      db().from('empresas').select('id,nombre').order('nombre'),
      db().from('proyectos').select('id,nombre,empresa_id').order('nombre')
    ]);
    var err = r.find(function (x) { return x.error; }); if (err) throw new Error(err.error.message);
    var cfg = {}; r[1].data.forEach(function (c) { cfg[c.clave] = c.valor || ''; });
    T.base = {
      users: r[0].data.map(function (u) { return { mail: String(u.mail || '').trim().toLowerCase(), name: u.nombre || u.mail }; }),
      prio: lista(cfg.Tarea_Prioridad).length ? lista(cfg.Tarea_Prioridad) : ['Alta', 'Media', 'Baja'],
      rapidas: lista(cfg.Tarea_Rapida),
      seguimiento: lista(cfg.Comentario_Estado).filter(function (s) { return /seguim/i.test(s); })[0] || '',
      // Los comentarios rápidos llevan comas adentro («Lo llamé, no contestó»): se separan con ; o, si no hay,
      // con la coma pegada a la palabra siguiente («…no contestó,Me dijo…»)
      notas: lista(cfg.Comentario_Rapido, /;/.test(cfg.Comentario_Rapido || '') ? ';' : /,(?=\S)/),
      tiposAlerta: lista(cfg.Tarea_AlertaTipo), frecuencias: lista(cfg.Tarea_Frecuencia),
      clientes: r[2].data, proyectos: r[3].data
    };
    T.baseT = Date.now();
    return T.base;
  }
  function nombre(mail) {
    var m = String(mail || '').trim().toLowerCase(), u = ((T.base && T.base.users) || []).find(function (x) { return x.mail === m; });
    return u ? u.name : m.split('@')[0];
  }
  function elegido(id) { var b = $(id) && $(id).querySelector('.ft-pill.on'); return b ? b.getAttribute('data-v') : ''; }
  function elegidos(id) { return Array.prototype.map.call($(id).querySelectorAll('.ft-pill.on'), function (b) { return b.getAttribute('data-v'); }); }
  function yo() { return String((CRM_USUARIO && CRM_USUARIO.mail) || '').trim().toLowerCase(); }
  function esAlerta(t) { return /administr/i.test(t.type || ''); }
  function esReunion(t) { return /reuni/i.test(t.type || ''); }
  function resp(t) { return lista(t.assignees); }
  function avisar(onSave) { if (onSave) onSave(); }

  // ── ver ──────────────────────────────────────────────────────
  window.verTarea = async function (id, opts) {
    opts = opts || {}; T.onSave = opts.onSave || null;
    cerrarCajas();
    $('ftv-tit').textContent = 'Tarea'; $('ftv-ctx').textContent = ''; $('ftv-meta').innerHTML = '';
    $('ftv-acc').innerHTML = ''; $('ftv-desc').innerHTML = '<div class="loading"><div class="spin"></div></div>'; $('ftv-coms').innerHTML = '';
    $('ftv-txt').value = ''; $('ftv-archs').innerHTML = ''; T.arch = []; T.rep = null;
    openM('m-ftv');
    try {
      var r = await Promise.all([base(), db().from('v_tareas').select('*').eq('id', id).maybeSingle()]);
      if (r[1].error) throw new Error(r[1].error.message);
      var t = r[1].data; if (!t) { $('ftv-desc').innerHTML = '<div class="empty">No encontré la tarea.</div>'; return; }
      T.t = t; pintar(t); comentarios(t.id);
      if (opts.ir === 'delegar' && $('ftv-acc').querySelector('[data-caja=ftv-del]')) abrirCaja('ftv-del');
      if (opts.ir === 'comentar') setTimeout(function () { $('ftv-txt').focus(); }, 50);
    } catch (e) { $('ftv-desc').innerHTML = '<div class="empty">No se pudo abrir: ' + esc(e.message) + '</div>'; }
  };

  function pintar(t) {
    var B = T.base, al = esAlerta(t), re = esReunion(t);
    $('ftv-tit').textContent = t.title;
    var pid = (t.project_ids || [])[0] || '';
    $('ftv-ctx').innerHTML = [esc(t.client_name || ''), pid && t.project_name ? '<a class="ft-proy" href="#/pm/' + esc(pid) + '">' + esc(t.project_name) + '</a>' : esc(t.project_name || ''), esc(t.item_name || '')].filter(Boolean).join(' · ');
    $('ftv-desc').textContent = t.detail || '';
    var tono = t.closed ? 'xg' : t.canon === 'curso' ? 'xt' : 'xb';
    var rs = resp(t);
    $('ftv-meta').innerHTML =
      '<span class="est"><span class="est-dot e-' + tono + '"></span><span class="t-' + tono + '">' + esc(t.state) + '</span></span>' +
      (t.priority ? '<span>' + ico('bandera') + esc(t.priority) + '</span>' : '') +
      (t.channels ? '<span>' + ico('campana') + 'Te recuerda el ' + esc(ff(t.due)) + (/telegram/i.test(t.channels) ? ' · también por Telegram' : '') + '</span>'
                  : '<span>' + ico('calendario') + (t.due ? 'Vence ' + esc(ff(t.due)) : 'Sin fecha') + '</span>') +
      (t.frequency && !/^[uú]nica$/i.test(t.frequency) ? '<span>' + ico('repetir') + esc(t.frequency) + '</span>' : '') +
      '<span>' + ico('personas') + (rs.length > 1 ? 'Participantes: ' : '') + esc(rs.map(nombre).join(', ') || 'Sin responsable') + '</span>';
    var a = '';
    // Un solo botón principal (bp) por ficha; el resto, secundarios (bg) · 29/10/2026
    if (!t.closed && al) {
      // Facturación: su propio modal, Facturar o Registrar pago (cobro sin factura) · 27/10/2026
      var item0 = String(t.item_ids || t.desarrollo_id || '').split(',')[0].trim(), fact = /factur/i.test(t.title + ' ' + t.alert_type);
      if (fact)
        a += '<button class="btn bp sm" data-fta="cb-fact" data-id="' + esc(item0) + '">' + ico('documento') + ' Facturar</button>' +
             '<button class="btn bg sm" data-fta="cb-pago" data-id="' + esc(item0) + '">' + ico('cobro') + ' Registrar pago</button>';
      // cerrarla es del responsable; sin responsable asignado, de quien la vea
      if (rs.indexOf(yo()) >= 0 || !rs.length) a += '<button class="btn ' + (fact ? 'bg' : 'bp') + ' sm" data-fta="procesar">' + ico('check') + ' Finalizar</button>';
      a +=
           // la alerta se delega en el lugar: delegar_tarea le cambia el responsable (29/10/2026)
           (rs.indexOf(yo()) >= 0 ? '<button class="btn bg sm" data-fta="caja" data-caja="ftv-del">' + ico('flecha') + ' Delegar</button>' : '') +
           '<button class="btn bg sm" data-fta="caja" data-caja="ftv-pos">' + ico('reloj') + ' Postergar</button>';
      if (!fact && /ipc/i.test(t.title + ' ' + t.alert_type) && item0)   // 03/12/2026: el ajuste ya no abre el CRM viejo
        a += '<button class="btn bg sm" data-fta="aj-ipc" data-id="' + esc(item0) + '">' + ico('editar') + ' Actualizar IPC</button>';
    } else if (!t.closed && rs.indexOf(yo()) >= 0) {
      a += '<button class="btn bp sm" data-fta="caja" data-caja="ftv-fin">' + ico('check') + ' Finalizar</button>' +
           '<button class="btn bg sm" data-fta="caja" data-caja="ftv-del">' + ico('flecha') + ' Delegar</button>' +
           '<button class="btn bg sm" data-fta="caja" data-caja="ftv-pos">' + ico('reloj') + ' Postergar</button>';
    } else if (!t.closed) {
      a += '<span class="ft-info u-m0">Solo ' + esc(rs.map(nombre).join(', ') || 'el responsable') + ' puede finalizarla o delegarla. Vos podés comentar.</span>';
    }
    var otros = B.users.filter(function (u) { return rs.indexOf(u.mail) < 0; });
    if (!t.closed && !al && otros.length && (rs.indexOf(yo()) >= 0 || String(t.creator || '').toLowerCase() === yo()))
      a += '<button class="btn bg sm" data-fta="caja" data-caja="ftv-par">' + ico('personas') + ' Participantes</button>';
    $('ftv-acc').innerHTML = a;
    $('ftv-par-sel').innerHTML = otros.map(function (u) { return '<button type="button" class="ft-pill" data-v="' + esc(u.mail) + '">' + ico('personas') + ' ' + esc(u.name) + '</button>'; }).join('');
    // delegar a uno o más socios, nunca al mismo
    var gente = B.users.filter(function (u) { return rs.length !== 1 || u.mail !== rs[0]; });
    $('ftv-to').innerHTML = gente.map(function (u) { return '<button type="button" class="ft-pill" data-v="' + esc(u.mail) + '">' + ico('personas') + ' ' + esc(u.name) + '</button>'; }).join('');
    $('ftv-qk').hidden = !B.notas.length;
    $('ftv-qk').innerHTML = B.notas.map(function (x) { return '<button type="button" class="ft-pill" data-qk="' + esc(x) + '">' + esc(x) + '</button>'; }).join('');
    $('ftv-seg-l').hidden = !B.seguimiento; $('ftv-seg-t').textContent = B.seguimiento; $('ftv-seg').checked = false;
  }

  // Una acción por vez: mientras está abierta se ve sólo ella (10/12/2026)
  var CAJAS = ['ftv-fin', 'ftv-del', 'ftv-par', 'ftv-pos', 'ftv-arc'];
  // la barra queda a la vista: el botón tocado marcado y los demás apagados hasta guardar o cancelar (11/12/2026)
  function barra(id) {
    $('ftv-acc').querySelectorAll('.btn').forEach(function (b) {
      var es = !!id && b.getAttribute('data-caja') === id;
      b.classList.toggle('ft-act', es); b.disabled = !!id && !es;
      if (b.hasAttribute('data-caja')) b.setAttribute('aria-pressed', es ? 'true' : 'false');
    });
  }
  function cerrarCajas() { CAJAS.forEach(function (x) { $(x).classList.remove('on'); }); $('m-ftv').classList.remove('una'); barra(null); }
  function mostrarCaja(id) { cerrarCajas(); $(id).classList.add('on'); $('m-ftv').classList.add('una'); barra(id); }
  function abrirCaja(id) {
    $(id).querySelectorAll('.ft-pill.on').forEach(function (b) { b.classList.remove('on'); });
    $(id).querySelectorAll('textarea,#ftv-pnota').forEach(function (x) { x.value = ''; });
    if (id === 'ftv-pos') $('ftv-pos-c').innerHTML = camposPostergar(T.t, isoMas(1), 'v-');
    mostrarCaja(id);
  }
  // Las acciones cierran la ventana: un comentario a medio escribir no se pierde sin avisar
  async function sinPendiente(seguir) {
    if (v('ftv-txt')) {
      if (!(await ask('Tenés un comentario sin enviar. Si seguís, se descarta.', 'Comentario sin enviar', { ok: 'Descartar y seguir' }))) return $('ftv-txt').focus();
      $('ftv-txt').value = '';
    }
    seguir();
  }

  // ── postergar: los mismos campos y la misma regla en la ventana, en Hoy y en el proyecto ──
  function conAviso(t) { return !esAlerta(t) && !esReunion(t) && resp(t).indexOf(yo()) >= 0; }
  function admiteSinFecha(t) { return !esAlerta(t) && !(esReunion(t) && t.frequency && !/^[uú]nica$/i.test(t.frequency)); }
  window.camposPostergar = function (t, f, pre) {       // pre: la ventana usa 'v-' (el panel de la lista puede estar abierto debajo)
    var id = (pre || '') + esc(t.id);
    return '<span class="u-row8 ft-post"><input class="fc hoy-fecha" type="date" id="pf-' + id + '" min="' + isoMas(0) + '" value="' + f + '" aria-label="Nueva fecha">' +
      (admiteSinFecha(t) ? '<label class="u-row6 u-s12"><input type="checkbox" id="psf-' + id + '" data-psf="' + id + '"> Sin fecha</label>' : '') +
      (conAviso(t) ? '<label class="u-row6 u-s12"><input type="checkbox" id="ptg-' + id + '"' + (/telegram/i.test(t.channels || '') ? ' checked' : '') + '> Recordar por Telegram desde ese día</label>' : '') + '</span>';
  };
  function sinFecha(id, si) { $('pf-' + id).disabled = si; var g = $('ptg-' + id); if (g) { g.disabled = si; if (si) g.checked = false; } }
  // Lo elegido: { f: fecha o null (sin fecha), tg: casilla de Telegram }; null si falta la fecha
  window.leerPostergar = function (t, pre) {
    var id = (pre || '') + t.id, s = $('psf-' + id), g = $('ptg-' + id), f = v('pf-' + id);
    if (s && s.checked) return { f: null };
    if (!f) { toast('Elegí la nueva fecha.', 'err'); return null; }
    return { f: f, tg: g ? g.checked : undefined };
  };
  // Alerta → posponer_alerta. Tarea → posponer_tarea; con aviso (o para apagarlo) → recordatorio_tarea. El motivo va como comentario.
  window.postergarTarea = async function (t, p, nota) {
    if (esAlerta(t)) return rpc('posponer_alerta', { tid: t.id, fecha: p.f, nota: nota || '' });
    if (p.f && p.tg !== undefined && (p.tg || /telegram/i.test(t.channels || ''))) await rpc('recordatorio_tarea', { tid: t.id, fecha: p.f, telegram: p.tg });
    else await rpc('posponer_tarea', { tid: t.id, fecha: p.f });
    if (nota) await rpc('comentar', { p: { tarea_id: t.id, texto: '↪ ' + (p.f ? 'Pospuesta al ' + ff(p.f) : 'Queda sin fecha') + ': ' + nota, estado: 'Normal' } });
  };

  async function comentarios(id) {
    var r = await db().from('comentarios').select('id,texto,fecha,estado,creador,creado,borrable').eq('tarea_id', id).order('creado', { ascending: false });
    if (r.error) { $('ftv-coms').innerHTML = '<div class="ft-err">' + esc(r.error.message) + '</div>'; return; }
    if (!T.t || T.t.id !== id) return;
    archivos(r.data);
    var links = function (h) { return h.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>'); };
    $('ftv-coms').innerHTML = r.data.length ? r.data.map(function (c) {
      var seg = /seguim/i.test(c.estado || '');
      var cuando = c.creado ? new Date(c.creado) : null;
      var f = cuando ? ff(cuando) + ' ' + String(cuando.getHours()).padStart(2, '0') + ':' + String(cuando.getMinutes()).padStart(2, '0') : ff(c.fecha);
      return '<div class="ft-note' + (seg ? ' follow' : '') + '"><div class="ft-note-h"><span>' + ico('personas') + ' ' + esc(nombre(c.creador)) +
        (seg ? ' · ' + ico('bandera') + ' ' + esc(c.estado) : '') + '</span><span><span class="m">' + esc(f) + '</span>' +
          (c.borrable ? ' <button class="btn bg xs btn-ico" data-fta="com-bor" data-c="' + esc(c.id) + '" data-tip="Borrar comentario" aria-label="Borrar comentario">' + ico('borrar') + '</button>' : '') + '</span></div>' +
        '<div class="ft-note-t">' + resaltarMenciones(links(esc(c.texto))) + '</div></div>';
    }).join('') : '<div class="ft-info">Sin comentarios todavía.</div>';
  }

  // Borrar un comentario propio (30/12/2026), en Hoy y en la ventana. Cuál se puede lo dice la base (columna «borrable»)
  window.borrarComentario = async function (cid) {
    if (!(await ask('El comentario se borra y no se puede recuperar.', 'Borrar comentario', { ok: 'Borrar' }))) return false;
    var r = await db().rpc('borrar_comentario', { cid: cid });
    if (r.error) { toast(r.error.message, 'err'); return false; }
    toast('Comentario borrado', 'ok'); return true;
  };

  // ── llamadas a la base: error → aviso; bien → aviso, cierra y avisa ──
  async function rpc(fn, args) {
    var r = await db().rpc(fn, args);
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }
  async function hacer(fn, args, okMsg, cerrar) {
    try {
      var res = await rpc(fn, args);
      toast(typeof okMsg === 'function' ? okMsg(res) : okMsg, 'ok');
      if (cerrar) closeM(cerrar);
      avisar(T.onSave);
      return res;
    } catch (e) { toast(e.message, 'err'); return null; }
  }

  // ── archivos: cada «Documentos: nombre link · nombre link» de los comentarios; «Reemplaza: nombre link» tacha el anterior ──
  function leerDocs(txt, rot) {
    var L = []; String(txt || '').split('\n').forEach(function (l) {
      if (l.indexOf(rot) !== 0) return;
      var re = /(.+?) (https?:\/\/\S+)(?: · |$)/g, m, s = l.slice(rot.length); while ((m = re.exec(s))) L.push({ nombre: m[1], url: m[2] }); });
    return L;
  }
  function archivos(coms) {
    var viejos = {}; T.arch = [];
    coms.forEach(function (c) {
      leerDocs(c.texto, 'Reemplaza: ').forEach(function (d) { viejos[d.url] = true; });
      leerDocs(c.texto, 'Documentos: ').forEach(function (d) { T.arch.push({ nombre: d.nombre, url: d.url, quien: c.creador, f: c.creado || c.fecha }); });
    });
    $('ftv-archs').innerHTML = T.arch.length ? T.arch.map(function (a, i) {
      var v0 = viejos[a.url];
      return '<div class="ft-arch' + (v0 ? ' viejo' : '') + '"><a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(a.nombre) + '</a>' +
        '<span class="u-s11-mt u-nw">' + esc(nombre(a.quien)) + ' · <span class="m">' + esc(ff(new Date(a.f))) + '</span></span>' +
        (v0 ? '<span class="u-s11-mt">Reemplazado</span>' : '<button class="btn bg xs" data-fta="rep" data-i="' + i + '">Reemplazar</button>') + '</div>';
    }).join('') : '<div class="ft-info">Sin archivos.</div>';
  }
  // A la carpeta de Drive del cliente de la tarea; el link queda en un comentario
  async function subir(t, docs) {
    var em = T.base.clientes.find(function (c) { return c.id === t.client_id; }), sub = [];
    for (var i = 0; i < docs.length; i++) { toast('Subiendo ' + docs[i].name + '…', 'inf'); sub.push(await puente('subirDoc', { archivo: docs[i], empresa: em ? em.nombre : (t.client_name || '') })); }
    return 'Documentos: ' + sub.map(function (d) { return d.nombre + ' ' + d.url; }).join(' · ');
  }
  function subido(t) { if (T.t.id !== t.id) return; if (!v('ftv-txt')) delete $('m-ftv').dataset.sucio; comentarios(t.id); }
  async function adjuntar() {
    var inp = $('ftv-doc'), t = T.t, docs = Array.prototype.slice.call(inp.files); if (!docs.length || !t) return;
    inp.disabled = true;
    try { await rpc('comentar', { p: { tarea_id: t.id, texto: await subir(t, docs), estado: 'Normal' } }); toast('Archivo adjuntado', 'ok'); subido(t); avisar(T.onSave); }
    catch (e) { toast(e.message, 'err'); }
    inp.value = ''; inp.disabled = false;
  }
  function elegirReemplazo() {
    var f = $('ftv-rep').files[0]; if (!f || !T.rep) return;
    $('ftv-arc-t').innerHTML = '<b>' + esc(f.name) + '</b> reemplaza a ' + esc(T.rep.nombre);
    mostrarCaja('ftv-arc');
  }
  async function reemplazar() {
    var t = T.t, viejo = T.rep, f = $('ftv-rep').files[0], b = $('ftv-rep-ok'); if (!f || !viejo) return;
    b.disabled = true;
    try {
      await rpc('comentar', { p: { tarea_id: t.id, texto: await subir(t, [f]) + '\nReemplaza: ' + viejo.nombre + ' ' + viejo.url, estado: 'Normal' } });
      toast('Archivo reemplazado', 'ok');
      if (T.t.id === t.id) { cerrarCajas(); $('ftv-rep').value = ''; T.rep = null; }
      subido(t); avisar(T.onSave);
    } catch (e) { toast(e.message, 'err'); }
    b.disabled = false;
  }

  async function comentar() {
    var txt = v('ftv-txt'); if (!txt) return toast('Escribí el comentario', 'err');
    var st = $('ftv-seg').checked && T.base.seguimiento ? T.base.seguimiento : 'Normal';
    var res = await hacer('comentar', { p: { tarea_id: T.t.id, texto: txt, estado: st } }, 'Comentario guardado');
    if (res) { $('ftv-txt').value = ''; $('ftv-seg').checked = false; comentarios(T.t.id); }
  }
  // Delegar a uno o a varios: siempre el mismo registro (delegar_tarea)
  window.delegarTarea = function (t, mails, nota) { return rpc('delegar_tarea', { tid: t.id, a: mails.join(', '), nota: nota || '' }); };
  async function delegar() {
    var m = elegidos('ftv-to');
    if (!m.length) return toast('Elegí a quién se la delegás.', 'err');
    try { await window.delegarTarea(T.t, m, v('ftv-dnota')); toast('Delegada', 'ok'); closeM('m-ftv'); avisar(T.onSave); }
    catch (e) { toast(e.message, 'err'); }
  }
  function participantes() {
    var m = elegidos('ftv-par-sel'); if (!m.length) return toast('Elegí a quién sumás.', 'err');
    hacer('asignar_tarea', { tid: T.t.id, mails: resp(T.t).concat(m).join(', ') }, 'Participantes guardados', 'm-ftv');
  }
  async function posponer() {
    var p = leerPostergar(T.t, 'v-'); if (!p) return;
    try { await postergarTarea(T.t, p, v('ftv-pnota')); toast(p.f ? 'Pasa al ' + ff(p.f) : 'Queda sin fecha', 'ok'); closeM('m-ftv'); avisar(T.onSave); }
    catch (e) { toast(e.message, 'err'); }
  }
  // Finalizar desde la ficha: con la nota de cierre opcional (desde las listas sigue el tilde con confirmación)
  function finalizar() {
    hacer('finalizar_tarea', { tid: T.t.id, nota: v('ftv-fnota') }, function (r) { return r.next ? 'Hecha · la próxima es el ' + ff(r.next) : 'Finalizada'; }, 'm-ftv');
  }

  // ── el tilde: finalizar una tarea o procesar un recordatorio ──
  // Se confirma; el recordatorio pide un comentario opcional («facturé la FC 123»).
  async function hecho(t, desdeFicha) {
    if (!t) return;
    var al = esAlerta(t);
    var ok = await ask('¿Finalizar «' + t.title + '»?', al ? 'Finalizar recordatorio' : 'Finalizar tarea', { ok: 'Finalizar' });
    if (!ok) return;
    var nota = '';
    if (al) { nota = await pedir('Comentario (opcional)', '', 'Finalizar recordatorio'); if (nota === null) return; }
    await hacer(al ? 'procesar_alerta' : 'finalizar_tarea', { tid: t.id, nota: String(nota || '').trim() }, function (r) {
      return al ? (r.closed ? 'Recordatorio terminado' : 'Cerrado · vuelve el ' + ff(r.next))
                : (r.next ? 'Hecha · la próxima es el ' + ff(r.next) : 'Finalizada');
    }, desdeFicha ? 'm-ftv' : null);
  }
  window.tareaHecha = function (t, opts) { T.onSave = (opts || {}).onSave || null; return hecho(t, false); };
  // La casilla de la fila en Hoy (30/12/2026): finaliza una tarea común sin preguntar y ofrece «Deshacer»
  window.tareaTildar = function (t, opts) {
    T.onSave = (opts || {}).onSave || null;
    return conDeshacer('Finalizar tarea', 'tareas', [t.id], async function () {
      return !!(await hacer('finalizar_tarea', { tid: t.id, nota: '' }, function (r) { return r.next ? 'Hecha · la próxima es el ' + ff(r.next) : 'Finalizada'; }));
    });
  };
  // Revisar vencidas (30/12/2026): de a una, Hoy, Postergar o Sin fecha; al elegir pasa a la siguiente
  window.revisarVencidas = function (L, opts) {
    var i = 0, onSave = (opts || {}).onSave;
    function ver(pos) {
      var t = L[i], sub = [t.client_name, t.project_name, t.item_name].filter(Boolean).join(' · ');
      var b = function (a, txt, cls) { return '<button class="btn ' + cls + '" data-rv="' + a + '">' + txt + '</button>'; };
      var m = armarModal('m-rev', 'Revisar vencidas',
        '<div class="ft-info">Tarea <span class="m">' + (i + 1) + '</span> de <span class="m">' + L.length + '</span></div>' +
        '<div class="u-mt10">' + esc(t.title) + '</div>' + (sub ? '<div class="ft-info">' + esc(sub) + '</div>' : '') +
        '<div class="ft-info">Venció el <span class="m">' + ff(t.due) + '</span></div>' + (t.detail ? '<div class="hoy-det u-mt10">' + esc(t.detail) + '</div>' : '') +
        (pos ? '<div class="hoy-panel u-row8 u-mt10"><span class="fl ft-lbl u-m0">Postergar al</span>' + camposPostergar(t, isoMas(1), 'r-') + '</div>' : ''),
        pos ? b('volver', 'Volver', 'bg') + b('pos-ok', 'Postergar', 'bp')
            : (admiteSinFecha(t) ? b('sin', 'Sin fecha', 'bg') : '') + b('pos', 'Postergar', 'bg') + b('hoy', 'Hoy', 'bp'));
      var s = $('psf-r-' + t.id); if (s) s.closest('label').remove();   // «Sin fecha» ya tiene su botón
      m.onclick = async function (ev) {
        var x = ev.target.closest('[data-rv]'); if (!x) return;
        var a = x.getAttribute('data-rv'); if (a === 'pos' || a === 'volver') return ver(a === 'pos');
        var p = a === 'hoy' ? { f: isoMas(0) } : a === 'sin' ? { f: null } : leerPostergar(t, 'r-'); if (!p) return;
        m.querySelectorAll('[data-rv]').forEach(function (y) { y.disabled = true; });
        try { await postergarTarea(t, p); } catch (e) { toast('Error: ' + e.message, 'err'); return ver(pos); }
        toast(p.f ? 'Pasa al ' + ff(p.f) : 'Queda sin fecha', 'ok'); delete m.dataset.sucio; avisar(onSave);
        if (++i < L.length) ver(); else { closeM('m-rev'); toast('No quedan vencidas por revisar', 'ok'); }
      };
    }
    if (L.length) { ver(); openM('m-rev'); }
  };

  // ── nuevo recordatorio (regla de alerta) ─────────────────────
  // Sólo se ofrece lo que tiene algo por facturar; Renovación, además, abonos
  // en curso que vencen en 2 meses o menos (v_alertas_elegibles). La base valida igual.
  function reglaOk(i) { return i.pending && (!/renov/i.test(v('fta-tipo')) || i.renewable); }
  function reglaProyectos(cid) {
    var ps = {};
    T.eleg.filter(function (i) { return i.cliente_id === cid && reglaOk(i); }).forEach(function (i) { (ps[i.proy_id] = ps[i.proy_id] || []).push(i); });
    return ps;
  }
  function reglaTipo() {
    var t = v('fta-tipo'), want = /ipc/i.test(t) ? /trimes/i : (/factur/i.test(t) ? /mensual/i : null);
    if (want) { var o = Array.prototype.find.call($('fta-frec').options, function (x) { return want.test(x.value); }); if (o) $('fta-frec').value = o.value; }
    $('fta-win').hidden = !/factur/i.test(t);
    var keep = v('fta-cli') || T.rctx.clientId || '';
    var cids = {}; T.eleg.forEach(function (i) { if (reglaOk(i) && i.cliente_id) cids[i.cliente_id] = 1; });
    var cs = T.base.clientes.filter(function (c) { return cids[c.id]; });
    $('fta-cli').innerHTML = '<option value="">— Elegí el cliente —</option>' + cs.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === keep ? ' selected' : '') + '>' + esc(c.nombre) + '</option>'; }).join('');
    reglaCliente();
  }
  function reglaCliente() {
    var prev = v('fta-alc'), ps = reglaProyectos(v('fta-cli'));
    var ctx = T.rctx.itemId ? 'd:' + T.rctx.itemId : (T.rctx.projectId ? 'p:' + T.rctx.projectId : '');
    $('fta-alc').innerHTML = '<option value="">Todos los proyectos</option>' + Object.keys(ps).map(function (pid) {
      var pn = (T.base.proyectos.find(function (p) { return p.id === pid; }) || {}).nombre || pid;
      return '<optgroup label="' + esc(pn) + '"><option value="p:' + esc(pid) + '">Todo el proyecto</option>' +
        ps[pid].map(function (i) { return '<option value="d:' + esc(i.item_id) + '">' + esc(i.nombre) + '</option>'; }).join('') + '</optgroup>';
    }).join('');
    var opts = Array.prototype.map.call($('fta-alc').options, function (o) { return o.value; });
    $('fta-alc').value = opts.indexOf(prev) >= 0 ? prev : (opts.indexOf(ctx) >= 0 ? ctx : '');
    reglaInicio();
  }
  function reglaAlcance() {
    var a = v('fta-alc'), id = a.slice(2), cid = v('fta-cli');
    if (a.indexOf('d:') === 0) { var it = T.eleg.find(function (i) { return i.item_id === id; }); return { pids: it ? [it.proy_id] : [], iids: [id], items: it ? [it] : [] }; }
    if (a.indexOf('p:') === 0) return { pids: [id], iids: [], items: T.eleg.filter(function (i) { return i.proy_id === id; }) };
    return { pids: [], iids: [], items: T.eleg.filter(function (i) { return i.cliente_id === cid; }) };
  }
  // Fecha desde = el inicio del desarrollo (o el primero del alcance); se puede pisar a mano
  function reglaInicio() {
    var sc = reglaAlcance();
    var ini = sc.items.map(function (i) { return i.inicio; }).filter(Boolean).sort()[0] || '';
    var meses = sc.iids.length ? sc.items.map(function (i) { return Number(i.cuotas) || 0; }).filter(Boolean) : [];
    if (!T.iniTocado) { $('fta-ini').value = ini; if (meses.length) $('fta-meses').value = Math.max.apply(null, meses); }
    reglaResumen();
  }
  // El primer aviso lo calcula la base (ventana_alerta), igual que al guardar
  async function reglaResumen() {
    var ini = v('fta-ini'), sum = $('fta-sum'), fac = /factur/i.test(v('fta-tipo'));
    if (!ini) { sum.innerHTML = ''; $('fta-ipc').innerHTML = ''; return; }
    var r = await db().rpc('ventana_alerta', { inicio: ini, frecuencia: v('fta-frec'), dia_desde: fac ? Number(v('fta-d1')) : null, dia_hasta: fac ? Number(v('fta-d2')) : null });
    if (r.error) { sum.textContent = r.error.message; return; }
    var w = Array.isArray(r.data) ? r.data[0] : r.data, m = Number(v('fta-meses')) || 0;
    var desde = _pd(w.due); desde.setDate(desde.getDate() - (w.aviso || 0));
    var fin = m ? mCorrerDias(_pd(ini), 0) : null; if (fin) fin.setMonth(fin.getMonth() + m);
    sum.innerHTML = '<span>' + ico('calendario') + ' Primer aviso <b>' + ff(w.due) + '</b></span><span>Se ve desde <b>' + ff(desde) + '</b></span>' +
      '<span>Fecha fin <b>' + (fin ? ff(fin) : 'fin del contrato') + '</b></span>';
    if (!/ipc/i.test(v('fta-tipo'))) { $('fta-ipc').innerHTML = ''; return; }
    var ip = await db().rpc('ipc_ventana', { fecha: w.due });
    var d = ip.data || {};
    $('fta-ipc').innerHTML = d.ok ? ico('porcentaje') + ' IPC aplicable al primer aviso: ' + d.months.map(function (x) { return esc(x.month) + ' ' + String(x.pct).replace('.', ',') + '%'; }).join(' · ') +
      ' → <b>' + String(d.pct).replace('.', ',') + '%</b>' : esc(d.msg || (ip.error && ip.error.message) || 'No se pudo calcular el IPC');
  }
  window.nuevaRegla = async function (ctx, opts) {
    T.rctx = ctx || {}; T.onSave = (opts || {}).onSave || null; T.iniTocado = false;
    try {
      var r = await Promise.all([base(), db().from('v_alertas_elegibles').select('*').order('orden'), db().rpc('mail_admin')]);
      if (r[1].error) throw new Error(r[1].error.message);
      T.eleg = r[1].data;
      var B = r[0], adm = r[2].data || '';
      $('fta-tipo').innerHTML = '<option value="">— Elegí el tipo —</option>' + B.tiposAlerta.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('');
      $('fta-frec').innerHTML = (B.frecuencias.length ? B.frecuencias : ['Mensual', 'Trimestral', 'Anual']).map(function (f) { return '<option' + (/mensual/i.test(f) ? ' selected' : '') + '>' + esc(f) + '</option>'; }).join('');
      $('fta-who').innerHTML = B.users.map(function (u) { return '<option value="' + esc(u.mail) + '"' + (u.mail === adm ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('');
      $('fta-det').value = ''; $('fta-meses').value = 12; $('fta-d1').value = 1; $('fta-d2').value = 10;
      reglaTipo();
      openM('m-fta');
    } catch (e) { toast('No se pudo abrir: ' + e.message, 'err'); }
  };
  async function guardarRegla() {
    var sc = reglaAlcance(), fac = /factur/i.test(v('fta-tipo')), b = $('fta-ok'); b.disabled = true;
    await hacer('nueva_regla_alerta', { p: { type: v('fta-tipo'), clientId: v('fta-cli'), projectIds: sc.pids.join(', '), itemIds: sc.iids.join(', '),
      start: v('fta-ini'), months: v('fta-meses'), frequency: v('fta-frec'), dayFrom: fac ? v('fta-d1') : '', dayTo: fac ? v('fta-d2') : '',
      assignees: v('fta-who'), detail: v('fta-det') } }, function (r) { return 'Recordatorio creado · ' + r.id + ' · primer aviso ' + ff(r.due); }, 'm-fta');
    b.disabled = false;
  }

  // ── nueva ────────────────────────────────────────────────────
  // Proyecto: agrupado por cliente; «Sólo cliente · X» (cli:ID) es la tarea a nivel cliente
  // Cliente y Proyecto en cascada; ninguno es obligatorio
  function opcion(val, txt, sel) { return '<option value="' + esc(val) + '"' + (val === sel ? ' selected' : '') + '>' + esc(txt) + '</option>'; }
  function llenarClientes(sel) {
    $('ftn-cli').innerHTML = '<option value="">— Sin cliente —</option>' + T.base.clientes.map(function (c) { return opcion(c.id, c.nombre, sel); }).join('');
  }
  function llenarProyectos(sel) {
    var cli = v('ftn-cli');
    $('ftn-proy').innerHTML = '<option value="">— Sin proyecto —</option>' + T.base.proyectos.filter(function (p) { return cli && p.empresa_id === cli; }).map(function (p) { return opcion(p.id, p.nombre || p.id, sel); }).join('');
  }
  window.nuevaTarea = async function (ctx, opts) {
    ctx = ctx || {}; T.onSave = (opts || {}).onSave || null;
    try {
      var B = await base();
      var p0 = B.proyectos.find(function (p) { return p.id === ctx.projectId; });
      llenarClientes(ctx.clientId || (p0 ? p0.empresa_id : '')); llenarProyectos(ctx.projectId || '');
      var tono = function (p) { return /alta/i.test(p) ? 't-rd' : /media/i.test(p) ? 't-yl' : 't-mt'; };
      $('ftn-prio').innerHTML = B.prio.map(function (p) { return '<button type="button" class="ft-pill ' + tono(p) + (p === 'Media' ? ' on' : '') + '" data-v="' + esc(p) + '">' + ico('bandera') + ' ' + esc(p) + '</button>'; }).join('');
      $('ftn-who').innerHTML = B.users.map(function (u) { return '<button type="button" class="ft-pill' + (u.mail === yo() ? ' on' : '') + '" data-v="' + esc(u.mail) + '">' + ico('personas') + ' ' + esc(u.name) + '</button>'; }).join('');
      $('ftn-vence').value = isoMas(0);
      $('ftn-mas').open = !!(ctx.clientId || ctx.projectId);   // desde un proyecto se ve a cuál queda asociada
      $('ftn-rap').hidden = !B.rapidas.length;
      $('ftn-rap').innerHTML = B.rapidas.map(function (x) { return '<button type="button" class="ft-pill" data-rap="' + esc(x) + '">' + esc(x) + '</button>'; }).join('');
      $('ftn-tit').value = ''; $('ftn-det').value = ''; $('ftn-doc').value = '';
      openM('m-ftn');
      setTimeout(function () { $('ftn-tit').focus(); }, 50);
    } catch (e) { toast('No se pudo abrir: ' + e.message, 'err'); }
  };
  async function guardarNueva() {
    if ($('ftn-ok').disabled) return;              // Enter dos veces: una sola tarea
    if (!v('ftn-tit')) return toast('Falta «Qué hay que hacer».', 'err');
    var pv = v('ftn-proy'), pr = elegido('ftn-prio');
    var b = $('ftn-ok'), docs = Array.prototype.slice.call($('ftn-doc').files), emp = v('ftn-cli'), subidos = [];
    if (docs.length && !emp) $('ftn-mas').open = true;
    if (docs.length && !emp) return toast('Elegí el cliente: los documentos van a la carpeta de su empresa.', 'err');
    b.disabled = true;
    try {   // Primero los archivos: si no suben, no queda la tarea sin ellos
      var em = T.base.clientes.find(function (c) { return c.id === emp; });
      for (var i = 0; i < docs.length; i++) { toast('Subiendo ' + docs[i].name + '…', 'inf'); subidos.push(await puente('subirDoc', { archivo: docs[i], empresa: em ? em.nombre : '' })); }
    } catch (e) { b.disabled = false; return toast(e.message, 'err'); }
    var creada = await hacer('nueva_tarea', { p: { title: v('ftn-tit'), detail: v('ftn-det'),
      clientId: emp, projectId: pv,
      priority: pr, assignees: elegidos('ftn-who').join(', '), due: v('ftn-vence') } }, function (r) { return 'Tarea creada · ' + r.id; }, 'm-ftn');
    if (creada && subidos.length) { try { await rpc('comentar', { p: { tarea_id: creada.id, texto: 'Documentos: ' + subidos.map(function (d) { return d.nombre + ' ' + d.url; }).join(' · '), estado: 'Normal' } }); } catch (e) { toast('Los archivos subieron pero no se anotaron: ' + e.message, 'err'); } }
    b.disabled = false;
  }
})();
