-- Pedido de Vicky, 01/12/2026
-- 1 · Valor hora sugerido para un soporte nuevo: el último valor hora de ese desarrollo (el suyo o el de su último soporte),
--     actualizado con los IPC publicados después (se toma que el IPC de un mes se publica el 15 del siguiente).
-- 2 · alta_desarrollo (mejora / soporte) guarda la descripción y, en el soporte, el valor hora (soporte_hora_ars).
--     No toca datos existentes.
set role crm_giwa_dev;
set search_path = crm_giwa, public;

create or replace function crm_giwa.soporte_valor_hora_sugerido(padre text)
returns jsonb language sql stable as $$
  with b as (
    select x.id,
           case when x.id = padre then nullif(x.soporte_hora_ars, 0)
                else coalesce(nullif(x.soporte_hora_ars, 0), nullif(x.valor_hora, 0)) end as vh,
           coalesce(x.fecha_aprobado, x.creado::date) as f
      from crm_giwa.desarrollos x
     where (x.id = padre or (x.tipo_id = 'SOP' and padre = any (x.mant_de))) and x.estado_id <> 'Rechazado'
       and coalesce(case when x.id = padre then nullif(x.soporte_hora_ars, 0)
                         else coalesce(nullif(x.soporte_hora_ars, 0), nullif(x.valor_hora, 0)) end, 0) > 0
     order by 3 desc, x.id desc limit 1),
  m as (
    select i.mes, i.ipc from crm_giwa.indices_ipc i, b
     where (i.mes + interval '1 month 14 days')::date > b.f and coalesce(i.ipc, 0) <> 0)
  select coalesce((
    select jsonb_build_object('ok', true, 'desde', b.id, 'base', b.vh, 'fecha', b.f,
             'meses', coalesce((select jsonb_agg(jsonb_build_object('mes', to_char(m.mes, 'YYYY-MM'), 'pct', m.ipc) order by m.mes) from m), '[]'::jsonb),
             'pct', round((coalesce((select exp(sum(ln(1 + m.ipc / 100))) from m), 1) - 1) * 100, 2),
             'valor', round(b.vh * coalesce((select exp(sum(ln(1 + m.ipc / 100))) from m), 1), 2))
      from b), jsonb_build_object('ok', false))
$$;
grant execute on function crm_giwa.soporte_valor_hora_sugerido(text) to authenticated, service_role;

do $$
declare o text; n text;
begin
  o := pg_get_functiondef('crm_giwa.alta_desarrollo'::regproc);
  n := replace(o, $a$insert into crm_giwa.desarrollos (id, proyecto_id, tipo_id, titulo, estado_id, moneda, total_ars, total_usd, tipo_cambio, q_cuotas,$a$,
                  $a$insert into crm_giwa.desarrollos (id, descripcion, soporte_hora_ars, proyecto_id, tipo_id, titulo, estado_id, moneda, total_ars, total_usd, tipo_cambio, q_cuotas,$a$);
  n := replace(n, $a$values (did, padre.proyecto_id,$a$,
                  $a$values (did, nullif(trim(coalesce(p ->> 'descripcion', '')), ''), case when soporte and coalesce(hs, 0) > 0 then round(ars / hs, 2) end, padre.proyecto_id,$a$);
  if length(n) - length(o) <> length($a$ descripcion, soporte_hora_ars,$a$) + length($a$ nullif(trim(coalesce(p ->> 'descripcion', '')), ''), case when soporte and coalesce(hs, 0) > 0 then round(ars / hs, 2) end,$a$)
    then raise exception 'alta_desarrollo: no encontré lo que había que cambiar'; end if;
  execute n;
end $$;

reset role;
