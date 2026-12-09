-- crm_giwa · «Hoy» accionable · 09/12/2026
-- Cada cambio reemplaza una sola frase de la definición vigente; si la frase no está exactamente una vez, corta y no aplica nada.
begin;
set local search_path to crm_giwa, public;

-- IPC: primer índice que falta aplicar. Con «Ajuste por IPC» se guarda el último día del último índice usado: sigue el mes siguiente.
-- Cualquier otra fecha es la de vigencia del valor, que ya incluye los índices hasta dos meses antes (regla Tarea_IPC_Regla).
create or replace function crm_giwa.ipc_desde(ajuste date, inicio date) returns date language sql immutable as $f$
  select case when ajuste = (date_trunc('month', ajuste) + interval '1 month - 1 day')::date then ajuste + 1
              else (date_trunc('month', coalesce(ajuste, inicio)) - interval '1 month')::date end
$f$;
grant execute on function crm_giwa.ipc_desde(date, date) to authenticated;

do $m$
declare x record; def text; veces int;
begin
  for x in select * from (values
    -- Cada uno ve en «Hoy» las alertas que tiene asignadas; el resto de Administración sigue sólo para Victoria
    (1, 'v', 'v_tareas', 'WHERE NOT t3.solo_admin OR es_admin()',
        'WHERE NOT t3.solo_admin OR es_admin() OR (( SELECT mi_mail())) = ANY (lista_csv(t3.assignees))'),
    -- Un abono sin cargar sigue pendiente aunque cambie el mes: se busca desde el primer mes facturado (o el inicio)
    (2, 'v', 'v_facturar_mensuales', 'generate_series(0, 12)', 'generate_series(0, 60)'),
    (3, 'v', 'v_facturar_mensuales', '(mes_actual() + make_interval(months => s.n))::date',
        '(COALESCE(( SELECT min(c0.mes) FROM v_cobros_mes c0 WHERE c0.desarrollo_id = b_1.item_id),
                   ( SELECT date_trunc(''month'', d0.fecha_inicio::timestamp)::date FROM desarrollos d0 WHERE d0.id = b_1.item_id),
                   mes_actual()) + make_interval(months => s.n))::date'),
    (4, 'v', 'v_ajustes_ipc', 'COALESCE(x.valor_cuota_actual, 0::numeric) AS cuota_actual,',
        'COALESCE(x.valor_cuota_actual, 0::numeric) AS cuota_actual, ipc_desde(x.fecha_ajuste_cuota, x.fecha_inicio) AS idx_desde,'),
    (5, 'v', 'v_ajustes_ipc', 's.mes > a_1.desde', 's.mes >= a_1.idx_desde'),
    (6, 'f', 'ipc_calcular', 'ini  := coalesce(dg, (date_trunc(''month'', ua) + interval ''1 month'')::date);',
        'ini  := coalesce(dg, case when mant then crm_giwa.ipc_desde(r.fecha_ajuste_cuota, r.fecha_inicio) end, (date_trunc(''month'', ua) + interval ''1 month'')::date);'),
    -- Las reuniones mensuales nacen a nombre de quien lleva lo comercial
    (7, 'f', 'crear_recordatorios', '''assignees'', adm,
        ''due''', '''assignees'', coalesce((select u.mail from crm_giwa.usuarios u where u.activo and u.es_giwa and u.rol ~* ''comercial'' order by u.orden limit 1), adm),
        ''due'''),
    -- Un solo «Cargar gastos del mes» abierto: si llega el del mes nuevo, el que está abierto toma esa fecha
    (8, 'f', '_tarea_unica', 'if item is null then return new; end if;',
        'if item is null then
      if tg_op = ''INSERT'' and crm_giwa.norm(new.titulo) = ''cargar gastos del mes'' then
        select t.id into otra from crm_giwa.tareas t
         where crm_giwa.norm(t.titulo) = ''cargar gastos del mes'' and crm_giwa.canon_tarea(t.estado) not in (''finalizada'', ''cancelada'') order by t.id limit 1;
        if otra is not null then
          update crm_giwa.tareas set vencimiento = greatest(vencimiento, new.vencimiento) where id = otra;
          return null;
        end if;
      end if;
      return new;
    end if;'),
    -- El registro de una reunión que no se hizo es interno: el cliente no lo ve en su portal
    (9, 'f', 'portal_tickets', 'where v.empresa_id = emp)', 'where v.empresa_id = emp and v.origen is distinct from ''reunion'')'),
    (10, 'f', 'portal_ticket', 'where id = tid and empresa_id = emp;', 'where id = tid and empresa_id = emp and origen is distinct from ''reunion'';')
  ) c(o, clase, nombre, antes, despues) order by o loop
    if x.clase = 'v' then def := pg_get_viewdef(('crm_giwa.' || x.nombre)::regclass, true);
    else select pg_get_functiondef(p.oid) into strict def from pg_proc p where p.pronamespace = 'crm_giwa'::regnamespace and p.proname = x.nombre; end if;
    veces := (length(def) - length(replace(def, x.antes, ''))) / length(x.antes);
    if veces <> 1 then raise exception '%: la frase a cambiar aparece % veces', x.nombre, veces; end if;
    def := replace(def, x.antes, x.despues);
    if x.clase = 'v' then execute 'create or replace view crm_giwa.' || x.nombre || ' with (security_invoker = true) as ' || def;
    else execute def; end if;
  end loop;
end $m$;

-- Reunión mensual que no se hizo: al llegar la fecha de la siguiente queda un registro cerrado en Soporte (sin horas ni mails)
-- y la tarea pasa al mes nuevo. La llama «Hoy» al abrirse; repetirla no duplica nada.
create or replace function crm_giwa.reuniones_no_hechas() returns int language plpgsql set search_path to 'crm_giwa', 'public' as $f$
declare t crm_giwa.tareas; due date; d record; n int := 0;
  meses text[] := array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  for t in select * from crm_giwa.tareas x
            where x.tipo ~* 'reuni' and x.frecuencia ~* 'mensual' and coalesce(x.cliente, '') <> ''
              and crm_giwa.canon_tarea(x.estado) not in ('finalizada', 'cancelada')
              and (x.vencimiento + interval '1 month')::date <= crm_giwa.hoy()
            order by x.id for update loop
    perform set_config('crm_giwa.avisar_ticket', '0', true);
    select s.id, s.proyecto_id into d from crm_giwa.v_soporte_desarrollos s
     where s.empresa_id = t.cliente and s.es_mantenimiento and s.vigente order by s.id limit 1;
    due := t.vencimiento;
    while (due + interval '1 month')::date <= crm_giwa.hoy() loop
      insert into crm_giwa.soporte_tickets (id, empresa_id, proyecto_id, desarrollo_id, tipo, titulo, descripcion, prioridad, estado,
                                            solicitante, responsable, canal, origen, id_origen, resuelto, respuesta_final)
      values (crm_giwa._soporte_nuevo_id('TKT', 4), t.cliente, d.proyecto_id, d.id, 'Reunión mensual',
              'Reunión mensual de ' || meses[extract(month from due)::int] || ': no se hizo', 'Estaba prevista para el ' || to_char(due, 'DD/MM/YYYY') || '.',
              'Baja', 'Cerrado', t.responsable, t.responsable, 'Reunión', 'reunion', t.id || ' ' || to_char(due, 'YYYY-MM'), now(), 'No se hizo.');
      due := (due + interval '1 month')::date; n := n + 1;
    end loop;
    update crm_giwa.tareas set vencimiento = due, enviada = false where id = t.id;
  end loop;
  return n;
end $f$;
revoke all on function crm_giwa.reuniones_no_hechas() from public;
grant execute on function crm_giwa.reuniones_no_hechas() to authenticated;

commit;
