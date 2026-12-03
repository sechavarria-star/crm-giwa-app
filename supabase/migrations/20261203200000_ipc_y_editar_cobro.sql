-- Ajuste por IPC y edición de cobros en el CRM (Vicky, 03/12/2026): dejan de abrir el CRM viejo.
--   ipc_calcular(ids, desde, hasta)  propone; no escribe. Igual que calcularAjusteIPC del Apps Script:
--                                    sin Desde, cada desarrollo arranca el mes siguiente a su último ajuste.
--   ipc_aplicar(p)                   guarda lo tildado. La fecha de ajuste = último día del mes Hasta.
--                                    El comentario va al proyecto, al desarrollo y a su alerta de IPC. La alerta
--                                    trimestral pasa a la próxima sola: lo hace el disparador _ipc_ajustado.
--   editar_cobro(cid, p)             corrige un cobro sin pagar. Uno pagado no se edita (como borrar_cobro).
set role crm_giwa_dev;

create or replace function crm_giwa._plata_ar(n numeric) returns text language sql immutable as $$
  select translate(to_char(coalesce(n, 0), 'FM999,999,999,990.00'), ',.', '.,') $$;

create or replace function crm_giwa.ipc_calcular(item_ids text[], desde text default '', hasta text default '') returns jsonb
language plpgsql stable set search_path = crm_giwa, public as $$
declare
  ult date; h date; dg date; ini date; ua date; f numeric; meses jsonb; faltan jsonb;
  base numeric; vh numeric; mant boolean; r record; out jsonb := '[]';
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  select max(mes) into ult from crm_giwa.indices_ipc where coalesce(ipc, 0) <> 0;
  if ult is null then raise exception 'No hay IPC cargado: cargalo en Administración › Índice IPC.'; end if;
  h  := case when coalesce(hasta, '') ~ '^\d{4}-\d{2}$' then to_date(hasta, 'YYYY-MM') else ult end;
  dg := case when coalesce(desde, '') ~ '^\d{4}-\d{2}$' then to_date(desde, 'YYYY-MM') end;
  for r in select x.*, coalesce(m.empresa, '') as empresa from crm_giwa.desarrollos x
           left join crm_giwa.v_proy_mapa m on m.id = x.proyecto_id
           where x.id = any (item_ids) order by x.orden loop
    mant := crm_giwa.es_mantenimiento(r.modelo_pago_id, r.tipo_id);
    base := case when mant then coalesce(nullif(r.valor_cuota_actual, 0), r.cuota, 0) else coalesce(r.total_ars, 0) end;
    vh   := case when mant then coalesce(r.soporte_hora_ars, 0) else coalesce(r.valor_hora, 0) end;
    ua   := coalesce(r.fecha_ajuste_cuota, case when mant then r.fecha_inicio end, r.fecha_aprobado, r.creado::date);
    ini  := coalesce(dg, (date_trunc('month', ua) + interval '1 month')::date);
    select coalesce(crm_giwa.producto(1 + i.ipc / 100) filter (where coalesce(i.ipc, 0) <> 0), 1),
           coalesce(jsonb_agg(jsonb_build_object('mes', to_char(g.m, 'YYYY-MM'), 'pct', i.ipc) order by g.m) filter (where coalesce(i.ipc, 0) <> 0), '[]'),
           coalesce(jsonb_agg(to_char(g.m, 'YYYY-MM') order by g.m) filter (where coalesce(i.ipc, 0) = 0), '[]')
      into f, meses, faltan
      from generate_series(ini, h, interval '1 month') g(m) left join crm_giwa.indices_ipc i on i.mes = g.m::date
     where ini is not null;
    out := out || jsonb_build_object('id', r.id, 'titulo', coalesce(nullif(r.titulo, ''), r.tipo_id, r.id), 'empresa', r.empresa, 'es_mant', mant,
      'sin_fecha', ini is null, 'desde', to_char(ini, 'YYYY-MM'), 'hasta', to_char(h, 'YYYY-MM'),
      'meses', coalesce(meses, '[]'), 'faltan', coalesce(faltan, '[]'), 'pct', round((coalesce(f, 1) - 1) * 100, 2),
      'base', base, 'nuevo', round(base * coalesce(f, 1), 2), 'vh', vh, 'vh_nuevo', round(vh * coalesce(f, 1), 2));
  end loop;
  if jsonb_array_length(out) = 0 then raise exception 'No hay desarrollos para ajustar.'; end if;
  return jsonb_build_object('ok', true, 'ultimo', to_char(ult, 'YYYY-MM'), 'hasta', to_char(h, 'YYYY-MM'), 'items', out);
end $$;

create or replace function crm_giwa.ipc_aplicar(p jsonb) returns jsonb
language plpgsql set search_path = crm_giwa, public as $$
declare
  hasta text := coalesce(p ->> 'hasta', '');
  fa date; x jsonb; d crm_giwa.desarrollos; mant boolean; monto numeric; vh numeric; antes numeric; vha numeric;
  tid text; txt text; partes text[]; n int := 0;
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  if hasta !~ '^\d{4}-\d{2}$' then raise exception 'Falta el mes Hasta.'; end if;
  if jsonb_array_length(coalesce(p -> 'filas', '[]')) = 0 then raise exception 'No tildaste ningún desarrollo.'; end if;
  fa := (to_date(hasta, 'YYYY-MM') + interval '1 month - 1 day')::date;
  for x in select e from jsonb_array_elements(p -> 'filas') e loop
    d := crm_giwa._desarrollo(x ->> 'id');
    mant  := crm_giwa.es_mantenimiento(d.modelo_pago_id, d.tipo_id);
    monto := coalesce(nullif(x ->> 'monto', '')::numeric, 0);
    vh    := coalesce(nullif(x ->> 'vh', '')::numeric, 0);
    antes := case when mant then coalesce(nullif(d.valor_cuota_actual, 0), d.cuota, 0) else coalesce(d.total_ars, 0) end;
    vha   := case when mant then coalesce(d.soporte_hora_ars, 0) else coalesce(d.valor_hora, 0) end;
    update crm_giwa.desarrollos set fecha_ajuste_cuota = fa,
      valor_cuota_actual = case when mant and monto > 0 then monto else valor_cuota_actual end,
      total_ars          = case when not mant and monto > 0 then monto else total_ars end,
      soporte_hora_ars   = case when mant and vh > 0 then vh else soporte_hora_ars end,
      valor_hora         = case when not mant and vh > 0 then vh else valor_hora end
    where id = d.id;
    partes := '{}';
    if monto > 0 then partes := partes || ((case when mant then 'cuota $ ' else 'monto $ ' end) || crm_giwa._plata_ar(antes) || ' → $ ' || crm_giwa._plata_ar(monto)); end if;
    if vh > 0 then partes := partes || ((case when mant then 'hora extra $ ' else 'valor hora $ ' end) || crm_giwa._plata_ar(vha) || ' → $ ' || crm_giwa._plata_ar(vh)); end if;
    txt := 'Ajuste IPC aplicado: ' || array_to_string(partes, ' · ') ||
           case when x ->> 'pct' is not null then ' · ' || replace(x ->> 'pct', '.', ',') || ' %' else '' end ||
           case when coalesce(x ->> 'desde', '') <> '' then ' · ' || (x ->> 'desde') || ' → ' || hasta else '' end;
    -- la alerta de IPC de este desarrollo: la que vino, o la abierta
    tid := coalesce((select a.id from crm_giwa.tareas a where a.id = nullif(p ->> 'alerta_id', '') and a.desarrollo_id = d.id),
                    (select a.id from crm_giwa.tareas a where a.desarrollo_id = d.id and a.alerta_tipo = 'Ajuste IPC'
                      and a.estado <> 'Finalizada' order by a.vencimiento limit 1));
    perform crm_giwa.comentar(jsonb_build_object('proyecto_id', d.proyecto_id, 'desarrollo_id', d.id, 'tarea_id', tid, 'texto', txt));
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'ajustados', n, 'fecha_ajuste', fa);
end $$;

create or replace function crm_giwa.editar_cobro(cid text, p jsonb) returns jsonb
language plpgsql set search_path = crm_giwa, public as $$
declare
  c crm_giwa.cobros; m numeric;
  item text := nullif(trim(p ->> 'item_id'), '');
  pid text; tipo text; nro text; fecha date; mon text; monto numeric; tc numeric; ars numeric; usd numeric;
begin
  if not crm_giwa.es_equipo() then raise exception 'Sin acceso.'; end if;
  select * into c from crm_giwa.cobros where id = trim(cid);
  if not found then raise exception 'Cobro no encontrado'; end if;
  select v.monto into m from crm_giwa.v_cobros_plata v where v.id = c.id;
  if (c.deposito_fecha is not null or c.transf_fecha is not null) and coalesce(m, 0) >= 0 then
    raise exception 'Este cobro ya está cobrado: no se edita, dejale un comentario.'; end if;
  pid   := coalesce((select proyecto_id from crm_giwa.desarrollos where id = item), nullif(p ->> 'proy_id', ''), c.proyecto_id);
  tipo  := coalesce(nullif(trim(p ->> 'tipo_comp'), ''), c.tipo_comprobante);
  nro   := trim(coalesce(p ->> 'nro_fact', c.comprobante_nro, ''));
  fecha := coalesce(nullif(p ->> 'fecha', '')::date, c.comprobante_fecha);
  mon   := case when upper(coalesce(p ->> 'moneda', c.moneda_factura, 'ARS')) like '%USD%' then 'USD' else 'ARS' end;
  monto := coalesce(nullif(p ->> 'monto', '')::numeric, 0);
  if item is null then raise exception 'Elegí el desarrollo.'; end if;
  if monto <= 0 then raise exception 'Falta el monto.'; end if;
  if nro <> '' and exists (select 1 from crm_giwa.cobros o where o.id <> c.id and lower(o.tipo_comprobante) = lower(tipo)
                             and crm_giwa.nro_comp_norm(o.comprobante_nro) = crm_giwa.nro_comp_norm(nro)) then
    raise exception '% % ya está cargada', tipo, nro; end if;
  tc := coalesce(nullif(crm_giwa.tc_de_fecha(fecha), 0), nullif(crm_giwa.num_ar((select valor from crm_giwa.cot_config where clave = 'tc_default')), 0), 1200);
  if mon = 'USD' then ars := round(monto * tc); usd := monto; else ars := monto; usd := case when tc > 0 then round(monto / tc) else 0 end; end if;
  update crm_giwa.cobros set proyecto_id = pid, desarrollo_id = item,
    concepto_fc = coalesce(p ->> 'concepto', concepto_fc), cuota_nro = coalesce(nullif(p ->> 'cuota_nro', '')::int, cuota_nro),
    tipo_comprobante = tipo, comprobante_nro = nro, comprobante_fecha = fecha, moneda_factura = mon, monto_ars = ars, total_usd = usd,
    forma_pago = case when tipo ~* 'nota de cr' then 'Nota de crédito' when forma_pago = 'Nota de crédito' then 'Factura emitida' else forma_pago end,
    razon_social_fc = coalesce(nullif(p ->> 'razon', ''), razon_social_fc), cuit_destino = coalesce(nullif(p ->> 'cuit', ''), cuit_destino),
    datos_fc = case when jsonb_typeof(p -> 'datos_fc') = 'object' then p -> 'datos_fc' else datos_fc end
  where id = c.id;
  perform crm_giwa.sincronizar_alertas_facturacion();
  return jsonb_build_object('ok', true, 'id', c.id);
end $$;

revoke all on function crm_giwa.ipc_calcular(text[], text, text), crm_giwa.ipc_aplicar(jsonb), crm_giwa.editar_cobro(text, jsonb) from public, anon;
grant execute on function crm_giwa.ipc_calcular(text[], text, text), crm_giwa.ipc_aplicar(jsonb), crm_giwa.editar_cobro(text, jsonb), crm_giwa._plata_ar(numeric) to authenticated;
