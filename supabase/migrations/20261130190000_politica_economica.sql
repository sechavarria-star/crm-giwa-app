-- Herramientas › Política económica (Vicky, 30/11/2026) · SÓLO Sebas y Victoria (es_revisor_fun).
--   Junta lo definido en la Política de precios y deja cambiar sus valores: valor hora en USD, tope de bonificación
--   por Tier, horas base del Agente IA, horas de abono y horas del catálogo. Lo que cambia vale para lo que se
--   cotiza de acá en adelante; las propuestas guardadas no se recalculan.
--   pol_leer()        los valores, el TC de hoy y quién hizo el último cambio
--   pol_guardar(c)    {config: {clave: valor}, tier: {id: %}, catalogo: {id: horas}}; sólo las claves de la política
set role crm_giwa_dev;

-- Abono mensual (Política de precios): tope por mes y horas por tarea. Las usa el Cotizador en la etapa 3.
insert into crm_giwa.cot_config (clave, valor, aclaracion) values
  ('abono_tope_horas', '6', 'Abono: tope de horas por mes'),
  ('abono_h_monitoreo', '1', 'Abono: horas de monitoreo por mes'),
  ('abono_h_reunion', '1', 'Abono: horas de reunión mensual'),
  ('abono_h_analisis', '1', 'Abono: horas de análisis por mes'),
  ('abono_h_ajustes', '3', 'Abono: hasta tantas horas de ajustes por mes')
on conflict (clave) do nothing;

create or replace function crm_giwa.pol_leer() returns jsonb language plpgsql stable as $$
declare cfg jsonb;
begin
  if not crm_giwa.es_revisor_fun() then raise exception 'Sin permiso: la Política económica es sólo para Sebas y Victoria.'; end if;
  select jsonb_object_agg(clave, valor) into cfg from crm_giwa.cot_config
   where clave in ('vh_usd', 'base_horas_sencillo', 'base_horas_evolucion', 'abono_tope_horas', 'abono_h_monitoreo',
                   'abono_h_reunion', 'abono_h_analisis', 'abono_h_ajustes', 'pol_actualizado');
  return jsonb_build_object(
    'config', coalesce(cfg, '{}'),
    'tc', crm_giwa._cot_tc(), 'valor_hora', crm_giwa._cot_valor_hora(),
    'ia_base', (select coalesce(sum(horas_base), 0) from crm_giwa.catalogo_modulos where tipo_desarrollo_id = 'IA' and nivel = 'base' and activo is not false),
    'tier', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'segmento', empresa, 'tope', bonif_max) order by orden), '[]') from crm_giwa.tier),
    'tipos', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'nombre', t.nombre) order by t.nombre), '[]') from crm_giwa.tipos_desarrollo t
               where exists (select 1 from crm_giwa.catalogo_modulos c where c.tipo_desarrollo_id = t.id and c.activo is not false)));
end $$;

create or replace function crm_giwa.pol_guardar(c jsonb) returns jsonb language plpgsql security definer set search_path = crm_giwa, public as $$
declare k text; v text; n int := 0;
  yo text := lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', ''));
begin
  if not crm_giwa.es_revisor_fun() then raise exception 'Sin permiso: la Política económica es sólo para Sebas y Victoria.'; end if;
  for k, v in select * from jsonb_each_text(coalesce(c -> 'config', '{}')) loop
    if k not in ('vh_usd', 'base_horas_sencillo', 'base_horas_evolucion', 'abono_tope_horas', 'abono_h_monitoreo',
                 'abono_h_reunion', 'abono_h_analisis', 'abono_h_ajustes') then raise exception 'No es un valor de la política: %', k; end if;
    if crm_giwa.num_ar(v) is null or crm_giwa.num_ar(v) < 0 then raise exception 'Valor inválido para %', k; end if;
    update crm_giwa.cot_config set valor = v where clave = k; n := n + 1;
  end loop;
  for k, v in select * from jsonb_each_text(coalesce(c -> 'tier', '{}')) loop
    if crm_giwa.num_ar(v) is null or crm_giwa.num_ar(v) < 0 or crm_giwa.num_ar(v) > 100 then raise exception 'Tope inválido para %', k; end if;
    update crm_giwa.tier set bonif_max = crm_giwa.num_ar(v) where id = k; n := n + 1;
  end loop;
  for k, v in select * from jsonb_each_text(coalesce(c -> 'catalogo', '{}')) loop
    if crm_giwa.num_ar(v) is null or crm_giwa.num_ar(v) < 0 then raise exception 'Horas inválidas para %', k; end if;
    update crm_giwa.catalogo_modulos set horas_base = crm_giwa.num_ar(v) where id = k; n := n + 1;
  end loop;
  if n > 0 then
    insert into crm_giwa.cot_config (clave, valor, aclaracion)
    values ('pol_actualizado', to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') || '|' || yo, 'Política económica: último cambio (fecha|quién)')
    on conflict (clave) do update set valor = excluded.valor;
  end if;
  return jsonb_build_object('ok', true, 'cambios', n);
end $$;

revoke all on function crm_giwa.pol_guardar(jsonb) from public;
grant execute on function crm_giwa.pol_leer(), crm_giwa.pol_guardar(jsonb) to authenticated;
