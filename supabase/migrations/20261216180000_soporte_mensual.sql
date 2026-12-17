-- ═══════════════════════════════════════════════════════════════════════
-- crm_giwa · Soporte › Mensual · 16/12/2026 (pedido de Vicky)
-- ───────────────────────────────────────────────────────────────────────
-- 1 · Reunión mensual: se tilda por empresa y mes (soporte_reuniones). Mueve la misma tarea recurrente que ve «Hoy».
-- 2 · Reporte: ya no se publica a mano. Al cargarlo queda su mail en Mails por enviar y el cliente lo ve recién
--     cuando ese mail se aprueba. Descartar el mail lo deja en Borrador.
-- 3 · Tipo de reporte «Gestión de tickets»: el que cierra tickets y no es el del mes.
--   soporte_reunion(emp, periodo, hecha) · soporte_por_aprobar()
-- ═══════════════════════════════════════════════════════════════════════
set role crm_giwa_dev;

-- ── 1 · Reuniones ──
create table if not exists crm_giwa.soporte_reuniones (
  empresa_id text not null references crm_giwa.empresas(id),
  mes text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  fecha date not null default current_date,
  usuario text,
  creado timestamptz not null default now(),
  primary key (empresa_id, mes)
);
alter table crm_giwa.soporte_reuniones enable row level security;
drop policy if exists equipo on crm_giwa.soporte_reuniones;
create policy equipo on crm_giwa.soporte_reuniones for all to authenticated
  using ((select crm_giwa.es_equipo())) with check ((select crm_giwa.es_equipo()));
grant select, insert, update, delete on crm_giwa.soporte_reuniones to authenticated;

-- Igual que antes, pero un mes con la reunión tildada pasa al siguiente sin dejar el registro «no se hizo»
create or replace function crm_giwa.reuniones_no_hechas() returns int language plpgsql set search_path to 'crm_giwa', 'public' as $f$
declare t crm_giwa.tareas; due date; d record; n int := 0; hecha boolean;
  meses text[] := array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  for t in select * from crm_giwa.tareas x
            where x.tipo ~* 'reuni' and x.frecuencia ~* 'mensual' and coalesce(x.cliente, '') <> ''
              and crm_giwa.canon_tarea(x.estado) not in ('finalizada', 'cancelada')
              and ((x.vencimiento + interval '1 month')::date <= crm_giwa.hoy()
                   or exists (select 1 from crm_giwa.soporte_reuniones r where r.empresa_id = x.cliente and r.mes = to_char(x.vencimiento, 'YYYY-MM')))
            order by x.id for update loop
    perform set_config('crm_giwa.avisar_ticket', '0', true);
    select s.id, s.proyecto_id into d from crm_giwa.v_soporte_desarrollos s
     where s.empresa_id = t.cliente and s.es_mantenimiento and s.vigente order by s.id limit 1;
    due := t.vencimiento;
    loop
      hecha := exists (select 1 from crm_giwa.soporte_reuniones r where r.empresa_id = t.cliente and r.mes = to_char(due, 'YYYY-MM'));
      exit when not hecha and (due + interval '1 month')::date > crm_giwa.hoy();
      if not hecha then
        insert into crm_giwa.soporte_tickets (id, empresa_id, proyecto_id, desarrollo_id, tipo, titulo, descripcion, prioridad, estado,
                                              solicitante, responsable, canal, origen, id_origen, resuelto, respuesta_final)
        values (crm_giwa._soporte_nuevo_id('TKT', 4), t.cliente, d.proyecto_id, d.id, 'Reunión mensual',
                'Reunión mensual de ' || meses[extract(month from due)::int] || ': no se hizo', 'Estaba prevista para el ' || to_char(due, 'DD/MM/YYYY') || '.',
                'Baja', 'Cerrado', t.responsable, t.responsable, 'Reunión', 'reunion', t.id || ' ' || to_char(due, 'YYYY-MM'), now(), 'No se hizo.');
        n := n + 1;
      end if;
      due := (due + interval '1 month')::date;
    end loop;
    update crm_giwa.tareas set vencimiento = due, enviada = false where id = t.id;
  end loop;
  return n;
end $f$;
revoke all on function crm_giwa.reuniones_no_hechas() from public;
grant execute on function crm_giwa.reuniones_no_hechas() to authenticated;

create or replace function crm_giwa.soporte_reunion(emp text, periodo text, hecha boolean) returns jsonb
language plpgsql set search_path to 'crm_giwa', 'public' as $f$
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  if hecha then
    insert into crm_giwa.soporte_reuniones (empresa_id, mes, fecha, usuario) values (emp, periodo, crm_giwa.hoy(), crm_giwa.mi_mail())
    on conflict (empresa_id, mes) do nothing;
    -- el registro automático «no se hizo» de ese mes deja de ser cierto
    delete from crm_giwa.soporte_tickets
     where empresa_id = emp and origen = 'reunion' and tipo = 'Reunión mensual' and respuesta_final = 'No se hizo.' and right(id_origen, 7) = periodo;
  else
    delete from crm_giwa.soporte_reuniones where empresa_id = emp and mes = periodo;
    -- la tarea vuelve a ese mes sólo si fue el tilde lo que la adelantó
    update crm_giwa.tareas t set vencimiento = (t.vencimiento - interval '1 month')::date
     where t.cliente = emp and t.tipo ~* 'reuni' and t.frecuencia ~* 'mensual' and crm_giwa.canon_tarea(t.estado) not in ('finalizada', 'cancelada')
       and to_char(t.vencimiento - interval '1 month', 'YYYY-MM') = periodo;
  end if;
  perform crm_giwa.reuniones_no_hechas();
  return jsonb_build_object('ok', true);
end $f$;
revoke all on function crm_giwa.soporte_reunion(text, text, boolean) from public;
grant execute on function crm_giwa.soporte_reunion(text, text, boolean) to authenticated;

-- ── 2 · El mail del reporte, y la publicación al aprobarlo ──
drop trigger if exists aviso_reporte on crm_giwa.soporte_reportes;
drop function if exists crm_giwa._sop_aviso_reporte();

create or replace function crm_giwa._sop_mail_reporte(r crm_giwa.soporte_reportes, para text) returns void
language plpgsql security definer set search_path = '' as $f$
declare h jsonb; hs text := ''; bloques text := ''; b record;
begin
  for b in select * from (values (1, 'Lo que hicimos', r.hicimos), (2, 'Lo que revisamos', r.revisamos), (3, 'Pendiente / no incluido', r.pendiente)) x(o, t, v)
           where coalesce(trim(v), '') <> '' order by o loop
    bloques := bloques || '<h3 style="margin:16px 0 4px;font-size:15px">' || b.t || '</h3><ul style="margin:4px 0 12px;padding-left:20px">' ||
      (select string_agg('<li>' || crm_giwa._sop_esc(regexp_replace(l, '^\s*[-•*]\s*', '')) || '</li>', '') from unnest(string_to_array(b.v, chr(10))) l where trim(l) <> '') || '</ul>';
  end loop;
  if r.incluir_horas then
    h := crm_giwa.soporte_horas_reporte(r.id, false);
    hs := coalesce((select string_agg('<p><b>' || crm_giwa._sop_esc(m ->> 'titulo') || '</b>: ' || (m ->> 'usadas') || ' h de ' || (m ->> 'cupo') || ' h incluidas' ||
            case when (m ->> 'excedente')::numeric > 0 then ' · <b>' || (m ->> 'excedente') || ' h exceden y se facturan aparte</b>' else '' end || '</p>', '')
          from jsonb_array_elements(h -> 'mantenimientos') m), '');
    if hs <> '' then hs := '<h3 style="margin:16px 0 4px;font-size:15px">Horas del mes</h3>' || hs; end if;
  end if;
  perform crm_giwa._sop_encolar('reporte', para, coalesce(r.tipo, 'Reporte') || ' · ' || coalesce(r.titulo, ''), r.titulo,
    '<p>Te compartimos el reporte <b>' || crm_giwa._sop_esc(r.titulo) || '</b>' || case when r.periodo is not null then ' (' || r.periodo || ')' else '' end || '.</p>' ||
    case when coalesce(r.resumen, '') <> '' then crm_giwa._sop_texto(r.resumen) else '' end || bloques || hs ||
    case when exists (select 1 from crm_giwa.soporte_adjuntos where reporte_id = r.id) then '<p style="color:#666">El documento está en tu portal de soporte, en la pestaña Reportes.</p>' else '' end,
    null, r.id);
end $f$;
revoke all on function crm_giwa._sop_mail_reporte(crm_giwa.soporte_reportes, text) from public, anon, authenticated;

-- Mismo nombre y parámetros de siempre: ahora deja el mail para aprobar en vez de publicar
create or replace function crm_giwa.soporte_publicar_reporte(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare dest text := nullif(crm_giwa.norm_mails(p ->> 'para'), ''); r crm_giwa.soporte_reportes;
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  if dest is null then raise exception 'Poné a quién se lo mandamos.'; end if;
  update crm_giwa.soporte_reportes set enviado_a = dest, actualizado = now() where id = p ->> 'id' returning * into r;
  if r.id is null then raise exception 'No encuentro ese reporte.'; end if;
  update crm_giwa.soporte_mail_cola set estado = 'descartado' where reporte_id = r.id and estado = 'borrador';   -- el mail anterior, si había
  perform crm_giwa._sop_mail_reporte(r, dest);
  return jsonb_build_object('ok', true);
end $f$;

create or replace function crm_giwa.soporte_borrar_reporte(rid text) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare r crm_giwa.soporte_reportes; rutas jsonb;
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  select * into r from crm_giwa.soporte_reportes where id = rid;
  if r.id is null then raise exception 'No encuentro ese reporte.'; end if;
  if r.estado = 'Publicado' then raise exception 'Un reporte publicado no se borra: ya lo vio el cliente.'; end if;
  select coalesce(jsonb_agg(ruta) filter (where ruta is not null), '[]') into rutas from crm_giwa.soporte_adjuntos where reporte_id = rid;
  update crm_giwa.soporte_mail_cola set estado = 'descartado' where reporte_id = rid and estado = 'borrador';
  delete from crm_giwa.soporte_reportes where id = rid;
  return jsonb_build_object('ok', true, 'borrar_rutas', rutas);
end $f$;

-- Ahora corren con permisos del dueño: sólo el equipo con sesión
revoke all on function crm_giwa.soporte_publicar_reporte(jsonb) from public, anon;
revoke all on function crm_giwa.soporte_borrar_reporte(text) from public, anon;
grant execute on function crm_giwa.soporte_publicar_reporte(jsonb) to authenticated;
grant execute on function crm_giwa.soporte_borrar_reporte(text) to authenticated;

-- Aprobar el mail (borrador → pendiente) publica el reporte
create or replace function crm_giwa._sop_reporte_aprobado() returns trigger
language plpgsql security definer set search_path = '' as $f$
begin
  update crm_giwa.soporte_reportes set estado = 'Publicado', publicado = coalesce(publicado, now()), enviado_a = new.para, actualizado = now()
   where id = new.reporte_id;
  return null;
end $f$;
revoke all on function crm_giwa._sop_reporte_aprobado() from public, anon, authenticated;
drop trigger if exists reporte_aprobado on crm_giwa.soporte_mail_cola;
create trigger reporte_aprobado after update of estado on crm_giwa.soporte_mail_cola for each row
  when (old.estado = 'borrador' and new.estado = 'pendiente' and new.tipo = 'reporte' and new.reporte_id is not null)
  execute function crm_giwa._sop_reporte_aprobado();

-- Lo que Soporte tiene en Mails por enviar: cuántos, y de qué reportes
create or replace function crm_giwa.soporte_por_aprobar() returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
begin
  if not crm_giwa.es_equipo() then raise exception 'No tenés permiso.'; end if;
  return (select jsonb_build_object('mails', count(*), 'reportes', coalesce(jsonb_agg(distinct m.reporte_id) filter (where m.reporte_id is not null), '[]'))
            from crm_giwa.soporte_mail_cola m where m.estado = 'borrador' and m.via = 'cola');
end $f$;
revoke all on function crm_giwa.soporte_por_aprobar() from public;
grant execute on function crm_giwa.soporte_por_aprobar() to authenticated;

-- ── 3 · Tipo nuevo ──
update crm_giwa.cot_config set valor = replace(valor, 'Mantenimiento mensual,', 'Mantenimiento mensual,Gestión de tickets,')
 where clave = 'Soporte_TipoReporte' and valor not like '%Gestión de tickets%';

reset role;
