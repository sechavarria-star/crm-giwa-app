/* ══════════════════════════════════════════════════════════════════════
   tareas.js · tareas y comentarios con la forma de HOY (02/11/2026)
   ──────────────────────────────────────────────────────────────────────
   La misma fila que Hoy (barra de color, título, cliente · proyecto, fecha
   y acciones; al abrir: Delegar, Postergar, detalle,
   comentarios y comentario rápido), para usarla desde Proyectos y
   Seguimiento. Hoy sigue con su propio código: esto es una copia de su
   forma, no lo reemplaza.
   Las tareas vienen de v_tareas (los mismos campos que usa Hoy).

   TareasUI.html(lista, st)          → filas; st = TareasUI.estado()
   TareasUI.manejar(ev, ctx)         → true si el clic/Enter era suyo
     ctx = { st, buscar(id), repintar(), refrescar(), users: [{ mail, name }] }
   ══════════════════════════════════════════════════════════════════════ */
var TareasUI = (function () {
  function yo() { return String((CRM_USUARIO && CRM_USUARIO.mail) || '').trim().toLowerCase(); }
  function corto(iso) { var d = _pd(iso); return d ? String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') : ''; }
  function esMia(t) { return String(t.assignees || '').toLowerCase().split(',').map(function (x) { return x.trim(); }).indexOf(yo()) >= 0; }
  function nombreDe(users, m) { var u = (users || []).find(function (x) { return x.mail === String(m || '').trim().toLowerCase(); }); return u ? u.name : String(m || '').split('@')[0]; }

  function fila(t, st, users) {
    var hoy = isoMas(0), sub = [t.client_name, t.project_name, t.item_name].filter(Boolean).join(' · ');
    var due = t.closed ? 'cerrada' : !t.due ? 'sin fecha' : t.overdue ? 'vencida ' + corto(t.due) : t.due === hoy ? 'hoy' : corto(t.due);
    var barra = t.overdue ? 'rd' : t.is_alert ? 'wa' : t.due === hoy ? 'bl' : '';
    var id = esc(t.id), ab = !!st.ab[t.id], fin = 'Finalizar';   // un solo nombre en tareas y alertas (14/12/2026)
    var acc = function (a, icon, tip, cls) { return '<button class="btn bg xs btn-ico' + (cls || '') + '" data-tar="' + a + '" data-id="' + id + '" data-tip="' + tip + '" aria-label="' + tip + '">' + ico(icon) + '</button>'; };
    var acciones = t.closed ? '' : ab
      ? (esMia(t) ? acc('hecho', 'check', fin, ' h-ok') + acc('p-del', 'personas', 'Delegar') : '') + acc('p-pos', 'arena', 'Postergar')
      : acc('manana', 'manana', 'Pasar a mañana') + (esMia(t) ? acc('hecho', 'check', fin, ' h-ok') : '');
    var h = '<div class="hoy-item' + (ab ? ' ab' : '') + '"><div class="hoy-row" data-tar="tog" data-id="' + id + '"><span class="hoy-bar ' + barra + '"></span>' +
      '<span class="chev">' + ico('derecha') + '</span>' +
      '<div class="hoy-main"><div class="hoy-t"' + (t.is_alert ? '' : ' data-tar="ver" data-id="' + id + '"') + ' title="' + esc(t.title) + '">' + esc(t.title) + '</div>' +
        (sub ? '<div class="hoy-t2">' + esc(sub) + '</div>' : '') + '</div>' +
      '<span class="hoy-due m' + (t.overdue ? ' late' : t.due === hoy ? ' today' : '') + '">' + esc(due) + '</span>' +
      '<span class="hoy-acc">' + acciones + '</span></div>';
    if (ab) h += cuerpo(t, st, users);
    return h + '</div>';
  }
  function cuerpo(t, st, users) {
    var id = esc(t.id), P = st.panel[t.id], cs = st.coms[t.id], h = '<div class="hoy-body">';
    if (P === 'del') h += '<div class="hoy-panel"><span class="fl ft-lbl">Delegar a</span><div class="ft-pills">' +
        (users || []).filter(function (u) { return !esMia(t) || u.mail !== yo(); }).map(function (u) {
          return '<button type="button" class="ft-pill" data-tar="del-a" data-id="' + id + '" data-m="' + esc(u.mail) + '">' + ico('personas') + ' ' + esc(u.name) + '</button>'; }).join('') + '</div><div class="u-tr u-mt6"><button class="btn bp sm" data-tar="del-ok" data-id="' + id + '">Delegar</button></div></div>';
    if (P === 'pos') h += '<div class="hoy-panel u-row8"><span class="fl ft-lbl u-m0">Postergar al</span>' + camposPostergar(t, isoMas(7)) +
        '<button class="btn bp sm" data-tar="pos-ok" data-id="' + id + '">Postergar</button></div>';
    // Responsable, tipo y prioridad como datos con su etiqueta, no una línea corrida (02/11/2026)
    var dato = function (l, v) { return v ? '<div><span class="ui-lbl">' + l + '</span>' + esc(v) + '</div>' : ''; };
    h += '<div class="hoy-meta">' + (t.detail ? '<div class="hoy-det">' + esc(t.detail) + '</div>' : '') +
      '<div class="ui-datos">' + dato(String(t.assignees || '').indexOf(',') > 0 ? 'Participantes' : 'Responsable', String(t.assignees || '').split(',').filter(Boolean).map(function (m) { return nombreDe(users, m); }).join(', ') || '—') +
      dato('Tipo', t.type) + dato('Prioridad', t.priority) + '</div></div>';
    h += '<div class="hoy-coms">' + (cs === undefined ? '<div class="u-s11-mt">Cargando comentarios…</div>' : !cs.length ? '<div class="u-s11-mt">Sin comentarios.</div>' :
      cs.slice(0, st.todos === t.id ? 50 : 3).map(function (c) {
        return '<div class="hoy-com"><span class="u-fw6">' + esc(nombreDe(users, c.creador)) + '</span> <span class="u-s10-mt m">' + esc(corto(c.fecha)) + '</span> ' + resaltarMenciones(esc(c.texto)) + '</div>'; }).join('') +
      (cs.length > 3 && st.todos !== t.id ? '<button class="hoy-go" data-tar="todos" data-id="' + id + '">ver todos (' + cs.length + ')</button>' : '')) + '</div>';
    if (!t.closed) h += '<input class="fc hoy-nota" data-tnota="' + id + '" placeholder="Comentario rápido y Enter… (@ para mencionar)" aria-label="Comentario rápido">';
    return h + '</div>';
  }
  async function comentarios(ctx, id) {
    var r = await db().from('comentarios').select('id,texto,fecha,creador,creado').eq('tarea_id', id).order('fecha', { ascending: false }).order('creado', { ascending: false });
    ctx.st.coms[id] = r.error ? [] : r.data; ctx.repintar();
  }
  async function mover(ctx, t, p, tit) {
    if (!(await ask('«' + t.title + '» ' + (p.f ? 'pasa al ' + ff(p.f) : 'queda sin fecha') + '.', tit, { ok: tit }))) return;
    try { await postergarTarea(t, p); } catch (e) { return toast('Error: ' + e.message, 'err'); }
    toast(p.f ? 'Pasa al ' + ff(p.f) : 'Queda sin fecha', 'ok'); delete ctx.st.panel[t.id]; ctx.refrescar();
  }

  return {
    estado: function () { return { ab: {}, panel: {}, coms: {}, todos: null }; },
    html: function (lista, st, users) { return (lista || []).map(function (t) { return fila(t, st, users); }).join(''); },
    manejar: function (ev, ctx) {
      if (ev.type === 'keydown') {
        var nid = ev.target.getAttribute && ev.target.getAttribute('data-tnota');
        if (!nid || ev.key !== 'Enter' || !ev.target.value.trim()) return false;
        ev.preventDefault();
        var txt = ev.target.value.trim(), inp = ev.target; inp.disabled = true;
        db().rpc('comentar', { p: { tarea_id: nid, texto: txt, estado: 'Normal' } }).then(function (r) {
          inp.disabled = false;
          if (r.error) return toast(r.error.message, 'err');
          toast('Comentario guardado', 'ok'); comentarios(ctx, nid);
        });
        return true;
      }
      if (ev.target.closest('input,select,label')) return false;
      var b = ev.target.closest('[data-tar]'); if (!b) return false;
      var a = b.getAttribute('data-tar'), t = ctx.buscar(b.getAttribute('data-id')), st = ctx.st, alGuardar = { onSave: ctx.refrescar };
      if (!t) return true;
      if (a === 'tog') { st.ab[t.id] = !st.ab[t.id]; if (st.ab[t.id] && st.coms[t.id] === undefined) comentarios(ctx, t.id); ctx.repintar(); return true; }
      if (a === 'ver') { verTarea(t.id, alGuardar); return true; }   // el título abre la ventana de la tarea, como en Hoy
      if (a === 'hecho') { tareaHecha(t, alGuardar); return true; }
      if (a === 'manana') { mover(ctx, t, { f: isoMas(1) }, 'Pasar a mañana'); return true; }
      if (a === 'p-del' || a === 'p-pos') { var k = a.slice(2); st.panel[t.id] = st.panel[t.id] === k ? '' : k; ctx.repintar(); return true; }
      if (a === 'todos') { st.todos = t.id; ctx.repintar(); return true; }
      if (a === 'pos-ok') { var p = leerPostergar(t); if (p) mover(ctx, t, p, 'Postergar'); return true; }
      if (a === 'del-a') { b.classList.toggle('on'); return true; }   // uno o más socios
      if (a === 'del-ok') {
        var ms = Array.prototype.map.call(document.querySelectorAll('[data-tar="del-a"].on[data-id="' + t.id + '"]'), function (x) { return x.getAttribute('data-m'); });
        if (!ms.length) { toast('Elegí a quién se la delegás.', 'err'); return true; }
        ask('«' + t.title + '» pasa a ' + ms.map(function (m) { return nombreDe(ctx.users, m); }).join(', ') + '. Queda una sola tarea compartida.', 'Delegar', { ok: 'Delegar' }).then(async function (ok) {
          if (!ok) return;
          try { await window.delegarTarea(t, ms, ''); toast('Delegada', 'ok'); delete st.panel[t.id]; ctx.refrescar(); } catch (e) { toast(e.message, 'err'); }
        });
        return true;
      }
      return true;
    }
  };
})();
