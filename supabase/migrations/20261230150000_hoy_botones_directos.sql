-- crm_giwa · «Hoy» con botones directos · pedido de Victoria 30/12/2026
-- 1 · Borrar un comentario propio escrito a mano. La regla vive acá: la pantalla lee «borrable» y la función la vuelve a exigir.
-- 2 · Las reuniones mensuales son de los dos comerciales (Diego y Sebastián): cualquiera la cierra, y queda hecha en Soporte › Mensual.
-- Cada función existente cambia una sola frase; si no está exactamente una vez, corta y no aplica nada.
begin;
set local search_path to crm_giwa, public;

-- Columna calculada de comentarios: propio, y ni registro automático ni archivos
create or replace function crm_giwa.borrable(c crm_giwa.comentarios) returns boolean language sql stable set search_path to 'crm_giwa', 'public' as $f$
  select coalesce(crm_giwa.norm_mail(c.creador) = crm_giwa.mi_mail(), false)
     and c.texto !~ '^(Procesada \(|Hecha \(|Cerrada: |Ajuste IPC aplicado|Mantenimiento renovado: |Detenido( \(|: )|Delegada( →|\. )|Viene de T-|↪ )'
     and c.texto !~ '^\S+ (la delegó a|cambió el monto de) '
     and c.texto !~ 'dado por perdido\.$'
     and c.texto !~ '^(@\S+ )+(te transferí|cobramos) \$'
     and c.texto !~ '(^|\n)(Documentos|Reemplaza): '
$f$;
create or replace function crm_giwa.borrar_comentario(cid text) returns jsonb language plpgsql set search_path to 'crm_giwa', 'public' as $f$
declare c crm_giwa.comentarios;
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  select * into c from crm_giwa.comentarios where id = trim(cid);
  if not found then raise exception 'El comentario ya no está.'; end if;
  if not crm_giwa.borrable(c) then raise exception 'Sólo se borran los comentarios propios escritos a mano.'; end if;
  delete from crm_giwa.comentarios where id = c.id;   -- sus menciones se van con él
  return jsonb_build_object('ok', true);
end $f$;
revoke all on function crm_giwa.borrable(crm_giwa.comentarios), crm_giwa.borrar_comentario(text) from public, anon;
grant execute on function crm_giwa.borrable(crm_giwa.comentarios), crm_giwa.borrar_comentario(text) to authenticated;

do $m$
declare x record; def text; veces int;
begin
  for x in select * from (values
    ('crear_recordatorios', '(select u.mail from crm_giwa.usuarios u where u.activo and u.es_giwa and u.rol ~* ''comercial'' order by u.orden limit 1)',
                            '(select string_agg(u.mail, '', '' order by u.orden) from crm_giwa.usuarios u where u.activo and u.es_giwa and u.rol ~* ''comercial'')'),
    -- el registro «no se hizo» lleva un solo responsable
    ('reuniones_no_hechas', '''Baja'', ''Cerrado'', t.responsable, t.responsable,',
                            '''Baja'', ''Cerrado'', split_part(crm_giwa.norm_mails(t.responsable), '', '', 1), split_part(crm_giwa.norm_mails(t.responsable), '', '', 1),'),
    ('finalizar_tarea', '    perform crm_giwa._comentar_tarea(t.id, ''Hecha (''',
                        '    if crm_giwa.norm(t.frecuencia) ~ ''mensual'' and coalesce(t.cliente, '''') <> '''' then
      insert into crm_giwa.soporte_reuniones (empresa_id, mes, fecha, usuario) values (t.cliente, to_char(due, ''YYYY-MM''), crm_giwa.hoy(), crm_giwa.mi_mail())
      on conflict (empresa_id, mes) do nothing;
    end if;
    perform crm_giwa._comentar_tarea(t.id, ''Hecha (''')
  ) c(nombre, antes, despues) loop
    select pg_get_functiondef(p.oid) into strict def from pg_proc p where p.pronamespace = 'crm_giwa'::regnamespace and p.proname = x.nombre;
    veces := (length(def) - length(replace(def, x.antes, ''))) / length(x.antes);
    if veces <> 1 then raise exception '%: la frase a cambiar aparece % veces', x.nombre, veces; end if;
    execute replace(def, x.antes, x.despues);
  end loop;
end $m$;

-- Las reuniones abiertas pasan a los dos. Sin comentarios ni Telegram.
do $m$
declare a crm_giwa.tareas; d crm_giwa.tareas; dos text; n int := 0;
begin
  select string_agg(u.mail, ', ' order by u.orden) into dos from crm_giwa.usuarios u where u.activo and u.es_giwa and u.rol ~* 'comercial';
  for a in select * from crm_giwa.tareas x where x.tipo ~* 'reuni' and x.frecuencia ~* 'mensual' and crm_giwa.canon_tarea(x.estado) not in ('finalizada', 'cancelada') order by x.id loop
    update crm_giwa.tareas set responsable = dos where id = a.id returning * into d;
    insert into crm_giwa.admin_auditoria (quien, tabla, registro, accion, antes, despues, motivo)
    values ('v.gagey@giwa-ia.com', 'tareas', a.id, 'editar', to_jsonb(a), to_jsonb(d), 'Pedido de Victoria 30/12/2026: las reuniones mensuales son de Diego y Sebastián');
    n := n + 1;
  end loop;
  if n <> 4 then raise exception 'Se esperaban 4 reuniones abiertas y hay %', n; end if;
end $m$;
commit;
