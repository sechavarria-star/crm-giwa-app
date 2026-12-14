-- ═══════════════════════════════════════════════════════════════════════
-- crm_giwa · Configuración ordenada · 14/12/2026
-- ───────────────────────────────────────────────────────────────────────
-- 1. Política económica: suma la hora de soporte (ARS y USD), las horas por mes y los
--    targets (facturación por mes y proyectos por año), que estaban en Configuración.
--    Mismas claves de cot_config: ningún cálculo cambia.
-- 2. estados_guardar: las reglas y la prioridad de proyecto_estados y desarrollo_estados,
--    sólo Sebas y Victoria, con el antes y el después en admin_auditoria. No crea, borra
--    ni renombra estados: la cascada los reconoce por su nombre.
-- 3. Días para pagar por proveedor: proveedores.dias_pago. Una factura sin vencimiento vence
--    a fecha + días del proveedor; sin dato, el valor general (30).
-- ═══════════════════════════════════════════════════════════════════════
set role crm_giwa_dev;

-- ── 1. Política económica ──
create or replace function crm_giwa.pol_leer() returns jsonb language plpgsql stable as $$
declare cfg jsonb;
begin
  if not crm_giwa.es_revisor_fun() then raise exception 'Sin permiso: la Política económica es sólo para Sebas y Victoria.'; end if;
  select jsonb_object_agg(clave, valor) into cfg from crm_giwa.cot_config
   where clave in ('vh_usd', 'base_horas_sencillo', 'base_horas_evolucion', 'abono_tope_horas', 'abono_h_monitoreo',
                   'abono_h_reunion', 'abono_h_analisis', 'abono_h_ajustes', 'pol_actualizado',
                   'valor_hora_soporte_ars', 'valor_hora_soporte_usd', 'horas_mes', 'target_fee_mensual', 'target_proyectos_anio');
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
                 'abono_h_reunion', 'abono_h_analisis', 'abono_h_ajustes',
                 'valor_hora_soporte_ars', 'valor_hora_soporte_usd', 'horas_mes', 'target_fee_mensual', 'target_proyectos_anio')
      then raise exception 'No es un valor de la política: %', k; end if;
    if crm_giwa.num_ar(v) is null or crm_giwa.num_ar(v) < 0 then raise exception 'Valor inválido para %', k; end if;
    -- las claves que venían de Configuración pueden no existir todavía: se crean
    insert into crm_giwa.cot_config (clave, valor) values (k, v) on conflict (clave) do update set valor = excluded.valor;
    n := n + 1;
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

-- ── 2. Estados: reglas y prioridad ──
-- cambios = [{ tabla: 'proyecto_estados' | 'desarrollo_estados', id, campos: { regla: valor } }]
create or replace function crm_giwa.estados_guardar(cambios jsonb, motivo text) returns jsonb
language plpgsql security definer set search_path = crm_giwa, public as $$
declare x jsonb; t text; rid text; k text; v text; antes jsonb; despues jsonb; n int := 0;
  permitidos text[];
begin
  if not crm_giwa.es_revisor_fun() then raise exception 'Sin permiso: los estados los cambian Sebas y Victoria.'; end if;
  if coalesce(btrim(motivo), '') = '' then raise exception 'Falta el motivo del cambio.'; end if;
  for x in select * from jsonb_array_elements(coalesce(cambios, '[]')) loop
    t := x ->> 'tabla'; rid := x ->> 'id';
    permitidos := case t
      when 'proyecto_estados'   then array['prioridad', 'ganado', 'facturable', 'probabilidad', 'editable']
      when 'desarrollo_estados' then array['ganado', 'facturable', 'ejecutandose', 'detenido', 'rechazar', 'recotizar', 'renovar', 'ajuste_ipc']
      else null end;
    if permitidos is null then raise exception 'Tabla desconocida: %', t; end if;
    execute format('select to_jsonb(e) from crm_giwa.%I e where e.id = $1', t) into antes using rid;
    if antes is null then raise exception 'No encontré el estado %', rid; end if;
    for k, v in select * from jsonb_each_text(coalesce(x -> 'campos', '{}')) loop
      if not (k = any (permitidos)) then raise exception 'No se edita % en %', k, t; end if;
      if k = 'prioridad' then
        if v !~ '^\d{1,3}$' or v::int < 1 then raise exception 'La prioridad es un número desde 1'; end if;
        execute format('update crm_giwa.%I set prioridad = $1::int where id = $2', t) using v, rid;
      else
        if v not in ('true', 'false') then raise exception 'Valor inválido para %', k; end if;
        execute format('update crm_giwa.%I set %I = $1::boolean where id = $2', t, k) using v, rid;
      end if;
    end loop;
    execute format('select to_jsonb(e) from crm_giwa.%I e where e.id = $1', t) into despues using rid;
    if despues is distinct from antes then
      insert into crm_giwa.admin_auditoria(quien, tabla, registro, accion, antes, despues, motivo)
      values (coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'email', ''), t, rid, 'editar', antes, despues, btrim(motivo));
      n := n + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'cambios', n);
end $$;
revoke all on function crm_giwa.estados_guardar(jsonb, text) from public;
grant execute on function crm_giwa.estados_guardar(jsonb, text) to authenticated;

-- ── 3. Días para pagar por proveedor ──
alter table crm_giwa.proveedores add column if not exists dias_pago int check (dias_pago is null or dias_pago between 0 and 365);
comment on column crm_giwa.proveedores.dias_pago is 'Días para pagar si la factura no trae vencimiento; null = valor general (dias_pago_proveedor, 30)';

create or replace function crm_giwa.proveedor_dias_pago(pid text, dias int) returns jsonb
language plpgsql security definer set search_path = crm_giwa, public as $$
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin permiso'; end if;
  if dias is not null and (dias < 0 or dias > 365) then raise exception 'Los días van de 0 a 365'; end if;
  update crm_giwa.proveedores set dias_pago = dias, actualizado = now() where id = pid;
  if not found then raise exception 'No encontré el proveedor'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function crm_giwa.proveedor_dias_pago(text, int) from public;
grant execute on function crm_giwa.proveedor_dias_pago(text, int) to authenticated;

-- guardar_gasto: el vencimiento usa los días del proveedor (cambio de una sola expresión sobre la versión publicada)
do $$
declare o text := pg_get_functiondef('crm_giwa.guardar_gasto(jsonb)'::regprocedure); n text;
begin
  n := replace(o, $a$v_fecha + crm_giwa.umbral('dias_pago_proveedor', 30)::int$a$,
                  $a$v_fecha + coalesce((select dias_pago from crm_giwa.proveedores where id = prv), crm_giwa.umbral('dias_pago_proveedor', 30)::int)$a$);
  if n = o then raise exception 'No encontré el cálculo del vencimiento en guardar_gasto'; end if;
  execute n;
end $$;

reset role;
