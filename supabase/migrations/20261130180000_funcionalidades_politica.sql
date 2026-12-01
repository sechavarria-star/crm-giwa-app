-- Funcionalidades con la Política de precios (Vicky, 30/11/2026). Sólo Sebas y Victoria.
--   Cada funcionalidad tildada tiene el mismo estado que en el Cotizador: '' Suma · simple · bonif · reuso · futura (Fase 2).
--   Lo reutilizado guarda de dónde viene (cliente | otro) y las horas reales de adaptación.
--   Valor hora único = USD (cot_config vh_usd) × TC de la venta (desarrollos.tipo_cambio); sin venta, el TC de hoy.
--   Referencia = horas de la Fase 1 × valor hora. Bonificación implícita = referencia − vendido (o recargo si vendió más).
--   Mercado (Vicky, 01/12/2026): Córdoba (CPCIPC), Buenos Aires (CPCIBA) y Upwork, las tres en Valores de mercado.
--   Las de pesos se llevan a la fecha con el IPC; la de dólares, con el TC. No toca desarrollos, propuestas ni montos.
set role crm_giwa_dev;

-- Córdoba y Buenos Aires pasan a Valores de mercado: una sola fuente, editable desde Política económica
insert into crm_giwa.mercado_referencias (id, fuente, rol, tipo, unidad, valor_min, valor_ref, valor_max, fecha, revisar_dias, nota, orden)
values ('CPCIPC-IMPL', 'CPCIPC (Córdoba) · Honorarios recomendados', 'Implementador de Sistema', 'venta', 'ARS/hora', 66616.92, 66616.92, 66616.92, '2026-08-01', 90,
        'Hora a demanda. Falta confirmar la tabla de noviembre.', (select coalesce(max(orden), 0) + 1 from crm_giwa.mercado_referencias)),
       ('CPCIBA-IA', 'CPCIBA (Buenos Aires) · Honorarios', 'Programador IA', 'venta', 'ARS/hora', 42757.18, 68121.61, 93486.04, '2026-10-01', 90,
        'Referencia = punto medio del rango.', (select coalesce(max(orden), 0) + 2 from crm_giwa.mercado_referencias))
on conflict (id) do nothing;

alter table crm_giwa.fun_marcas add column if not exists estado text not null default ''
  check (estado in ('', 'simple', 'bonif', 'reuso', 'futura'));
alter table crm_giwa.fun_marcas add column if not exists reu_de text check (reu_de in ('cliente', 'otro'));
alter table crm_giwa.fun_marcas add column if not exists horas_reales numeric(6,2);

-- Horas de lo tildado; con filtro de estado (null = todo menos la Fase 2)
drop function if exists crm_giwa.fun_horas(text);
create or replace function crm_giwa.fun_horas(p text, est text default null) returns numeric language sql stable as $$
  with recursive anc(modulo, ancestro) as (
    select id, padre from crm_giwa.catalogo_modulos where padre is not null
    union all
    select anc.modulo, c.padre from anc join crm_giwa.catalogo_modulos c on c.id = anc.ancestro where c.padre is not null)
  select coalesce(sum(coalesce(f.horas, c.horas_base, 0) * case when c.id is null or c.es_por_instancia then f.cantidad else 1 end), 0)
    from crm_giwa.fun_marcas f
    left join crm_giwa.catalogo_modulos c on c.id = f.modulo_id
   where f.desarrollo_id = p and f.tiene
     and case when est is null then f.estado <> 'futura' else f.estado = est end
     and not exists (select 1 from anc join crm_giwa.catalogo_modulos a on a.id = anc.ancestro
                      where anc.modulo = f.modulo_id and a.horas_base > 0
                        and not exists (select 1 from crm_giwa.fun_marcas g where g.desarrollo_id = p and g.modulo_id = a.id and g.tiene))
$$;

create or replace function crm_giwa.fun_resumen(p text) returns jsonb language plpgsql stable as $$
declare
  d record; h numeric; hb numeric; hf numeric; gan numeric; sinh int; f date; tc numeric; vh numeric; ref numeric; vend numeric;
  tope numeric; tid text; an jsonb; cmp jsonb;
begin
  if not crm_giwa.es_revisor_fun() then raise exception 'Sin permiso: Funcionalidades es sólo para Sebas y Victoria.'; end if;
  select * into d from crm_giwa.desarrollos where id = p;
  h  := crm_giwa.fun_horas(p);
  hb := crm_giwa.fun_horas(p, 'bonif');
  hf := crm_giwa.fun_horas(p, 'futura');
  select coalesce(sum(coalesce(m.horas, c.horas_base, 0) * case when c.id is null or c.es_por_instancia then m.cantidad else 1 end - m.horas_reales), 0),
         count(*) filter (where m.horas_reales is null)
    into gan, sinh
    from crm_giwa.fun_marcas m left join crm_giwa.catalogo_modulos c on c.id = m.modulo_id
   where m.desarrollo_id = p and m.tiene and m.estado = 'reuso';
  f  := coalesce(d.fecha_aprobado, current_date);
  tc := case when d.fecha_aprobado is not null then nullif(d.tipo_cambio, 0) end;
  tc := coalesce(tc, crm_giwa._cot_tc());
  vh := round(coalesce(nullif(crm_giwa.num_ar((select valor from crm_giwa.cot_config where clave = 'vh_usd')), 0), 40) * tc, 2);
  ref := round(h * vh);
  vend := nullif(d.total_ars, 0);
  tid := coalesce(nullif(d.tier_id, ''), (select e.tier_id from crm_giwa.proyectos pr join crm_giwa.empresas e on e.id = pr.empresa_id where pr.id = d.proyecto_id));
  select t.bonif_max into tope from crm_giwa.tier t where crm_giwa.norm(t.id) = crm_giwa.norm(coalesce(tid, ''));
  -- Las tres comparaciones: hora de cada referencia a la fecha (IPC para pesos, TC para dólares) × las horas
  select jsonb_agg(jsonb_build_object('fuente', r.fuente, 'rol', r.rol, 'hora', x.hora, 'valor', round(x.hora * h),
                                      'diferencia', case when vend is not null then round(vend - x.hora * h) end) order by r.orden)
    into cmp
    from crm_giwa.mercado_referencias r
    cross join lateral (select round(case when r.unidad = 'USD/hora' then r.valor_ref * tc
                                          else crm_giwa.fun_por_ipc(r.valor_ref, r.fecha, f) end, 2) as hora) x
   where r.id in ('CPCIPC-IMPL', 'CPCIBA-IA', 'TAR-11');
  an := case when vend is not null and h > 0 then crm_giwa.cot_analisis(jsonb_build_object('tipo', d.tipo_id, 'horas', h, 'precio', vend)) -> 'mercado' end;
  return jsonb_build_object(
    'horas', h, 'horas_bonif', hb, 'horas_fase2', hf, 'fecha', f, 'tc', tc, 'vh', vh, 'aprobado', d.fecha_aprobado is not null,
    'referencia', ref, 'bonif_items', round(hb * vh), 'fase2', round(hf * vh),
    'vendido', vend,
    'ajuste', case when vend is not null then vend - ref end,
    'pct', case when vend is not null and ref > 0 then round((ref - vend) / ref * 100, 1) end,
    'tier', tid, 'tope', tope,
    'hora_efectiva', case when h > 0 and vend is not null then round(vend / h, 2) end,
    'mercado', an, 'comparaciones', coalesce(cmp, '[]'),
    'ganancia_reuso_h', round(gan, 2), 'reuso_sin_horas', sinh);
end $$;
grant execute on function crm_giwa.fun_horas(text, text), crm_giwa.fun_resumen(text) to authenticated;
