-- Política de precios · Etapa 3 (Vicky, 01/12/2026): abono por tareas, mercado y enlatados a 12 meses.
--   Actividad del cliente: lista «Actividades» (Configuración › Listas, cot_config Empresa_Actividad) y empresas.actividad,
--   que se elige en la ficha de la empresa. KO Fumigaciones = Fumigación y control de plagas.
--   enlatados: competidores enlatados (SaaS) por actividad. Los busca, guarda y corrige cualquiera del equipo.
--   cot_enlatados(): GIWA (implementación + 12 abonos) contra cada enlatado, a 12 meses (36 no sirve con la inflación).
--   mercado_comparar(): las cuatro referencias de Valores de mercado × las horas; lo usan el Cotizador y Funcionalidades.
--   Abono: tareas tildadas × valor hora (cot_config abono_*); se guarda en la minuta (mant_tareas).
set role crm_giwa_dev;

-- Actividad
insert into crm_giwa.cot_config (clave, valor, aclaracion) values ('Empresa_Actividad', 'Fumigación y control de plagas', 'Actividades de los clientes: para comparar con enlatados del mismo rubro')
on conflict (clave) do nothing;
alter table crm_giwa.empresas add column if not exists actividad text;
update crm_giwa.empresas set actividad = 'Fumigación y control de plagas' where id = 'EMP-025' and actividad is null;

-- Enlatados
create table if not exists crm_giwa.enlatados (
  id          bigint generated always as identity primary key,
  actividad   text not null,
  nombre      text not null,
  cubre       text,
  precio_mes  numeric(14,2),                 -- vacío = sin precio publicado
  moneda      text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  usuarios    integer,
  url         text,
  fecha       date not null default current_date,
  nota        text,
  quien       text default lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', '')),
  actualizado timestamptz not null default now()
);
alter table crm_giwa.enlatados enable row level security;
drop policy if exists equipo on crm_giwa.enlatados;
create policy equipo on crm_giwa.enlatados for all to authenticated using ((select crm_giwa.es_equipo())) with check ((select crm_giwa.es_equipo()));
grant select, insert, update, delete on crm_giwa.enlatados to authenticated;
grant all on crm_giwa.enlatados to service_role;

insert into crm_giwa.enlatados (actividad, nombre, cubre, precio_mes, moneda, usuarios, url, fecha, nota)
select * from (values
  ('Fumigación y control de plagas', 'Emplag Inicial', 'Clientes, visitas, certificados, stock, rutas, app de técnicos, factura con AFIP', 118000::numeric, 'ARS', 5, 'https://emplag.com/industria/desinfeccion', date '2026-11-26', 'Promo $ 59.000 por mes'),
  ('Fumigación y control de plagas', 'Emplag Pro', 'Lo mismo, con 3 sucursales', 147500, 'ARS', 10, 'https://emplag.com/industria/desinfeccion', date '2026-11-26', null),
  ('Fumigación y control de plagas', 'PlagasApp', 'Clientes, agenda, certificados digitales, presupuestos y remitos', null, 'ARS', null, 'https://plagasapp.com.ar/', date '2026-11-26', 'Sin precio publicado'),
  ('Fumigación y control de plagas', 'Xubio Empresa Básico', 'Facturación y contabilidad, sin el operativo de fumigación', 98700, 'ARS', 3, 'https://app.spomsolutions.com/comparar/alternativas-a-xubio', date '2026-11-26', 'Con débito, + IVA'),
  ('Fumigación y control de plagas', 'Zoho CRM Standard', 'CRM genérico, sin certificados ni visitas', 14, 'USD', 1, 'https://saascrmreview.com/zoho-crm-pricing/', date '2026-11-26', 'Por usuario, pago anual')
) v where not exists (select 1 from crm_giwa.enlatados);

-- GIWA contra cada enlatado a 12 meses
create or replace function crm_giwa.cot_enlatados(act text, precio numeric, abono numeric) returns jsonb language sql stable as $$
  with tc as (select crm_giwa._cot_tc() v), e as (
    select x.*, case when x.precio_mes is null then null when x.moneda = 'USD' then round(x.precio_mes * tc.v) else x.precio_mes end as mes
      from crm_giwa.enlatados x, tc where x.actividad = act)
  select jsonb_build_object('actividad', act, 'giwa_mes', round(coalesce(abono, 0)), 'giwa_12', round(coalesce(precio, 0) + 12 * coalesce(abono, 0)),
    'opciones', coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'cubre', e.cubre, 'usuarios', e.usuarios, 'url', e.url, 'fecha', e.fecha, 'nota', e.nota,
        'moneda', e.moneda, 'precio_mes', e.precio_mes, 'mes', e.mes, 'm12', e.mes * 12,
        'gana', case when e.mes is not null then coalesce(precio, 0) + 12 * coalesce(abono, 0) <= e.mes * 12 end,
        'abono_max', case when e.mes is not null and e.mes - coalesce(precio, 0) / 12 > 0 then round(e.mes - coalesce(precio, 0) / 12) end)
      order by e.mes nulls last, e.nombre) filter (where e.id is not null), '[]'))
    from e
$$;
grant execute on function crm_giwa.cot_enlatados(text, numeric, numeric) to authenticated;

-- Las cuatro referencias de mercado, a una fecha, × las horas (pesos por IPC, dólares por TC)
create or replace function crm_giwa.mercado_comparar(h numeric, f date, tc numeric, vend numeric) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('fuente', r.fuente, 'rol', r.rol, 'hora', x.hora, 'valor', round(x.hora * h),
                                               'diferencia', case when vend is not null then round(vend - x.hora * h) end) order by r.orden), '[]')
    from crm_giwa.mercado_referencias r
    cross join lateral (select round(case when r.unidad = 'USD/hora' then r.valor_ref * tc
                                          else crm_giwa.fun_por_ipc(r.valor_ref, r.fecha, f) end, 2) as hora) x
   where r.id in ('CPCIPC-IMPL', 'CPCIPC-IA', 'CPCIBA-IA', 'TAR-11')
$$;
grant execute on function crm_giwa.mercado_comparar(numeric, date, numeric, numeric) to authenticated;

do $$
declare f text; n text;
begin
  -- cot_analisis: las cuatro referencias con las horas de la Fase 1
  f := (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'crm_giwa' and p.proname = 'cot_analisis');
  n := replace(f, $a$return jsonb_build_object('mercado', mer,$a$,
    $a$return jsonb_build_object('comparaciones', case when hs > 0 then crm_giwa.mercado_comparar(hs, current_date, crm_giwa._cot_tc(), nullif(precio, 0)) else '[]'::jsonb end, 'mercado', mer,$a$);
  if n = f then raise exception 'cot_analisis: comparaciones'; end if;
  execute n;

  -- cot_inicio: actividad de cada empresa, la lista de actividades y las horas del abono
  f := (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'crm_giwa' and p.proname = 'cot_inicio');
  n := replace(f, $a$'empresas', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'tier', e.tier_id,$a$,
    $a$'empresas', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'tier', e.tier_id, 'actividad', e.actividad,$a$);
  if n = f then raise exception 'cot_inicio: actividad'; end if; f := n;
  n := replace(f, $a$'soporte', crm_giwa._cot_vh_soporte(),$a$,
    $a$'soporte', crm_giwa._cot_vh_soporte(), 'actividades', (select valor from crm_giwa.cot_config where clave = 'Empresa_Actividad'),
                 'abono', (select jsonb_object_agg(clave, valor) from crm_giwa.cot_config where clave like 'abono\_%'),$a$);
  if n = f then raise exception 'cot_inicio: abono'; end if;
  execute n;

  -- cot_guardar y cot_leer: las tareas del abono, en la minuta
  f := (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'crm_giwa' and p.proname = 'cot_guardar');
  n := replace(f, $a$'mant_modalidad', v -> 'mant' -> 'modalidad',$a$, $a$'mant_modalidad', v -> 'mant' -> 'modalidad', 'mant_tareas', v -> 'mant' -> 'tareas',$a$);
  if n = f then raise exception 'cot_guardar: tareas'; end if;
  execute n;
  f := pg_get_functiondef('crm_giwa.cot_leer(text)'::regprocedure);
  n := replace(f, $a$'modalidad', coalesce(m ->> 'mant_modalidad', 'Abono fijo'),$a$, $a$'modalidad', coalesce(m ->> 'mant_modalidad', 'Abono fijo'), 'tareas', m -> 'mant_tareas',$a$);
  if n = f then raise exception 'cot_leer: tareas'; end if;
  execute n;

  -- guardar_ficha_empresa: la actividad
  f := pg_get_functiondef('crm_giwa.guardar_ficha_empresa(jsonb)'::regprocedure);
  n := replace(f, 'logo, web, rubro, direccion_fiscal,', 'logo, web, rubro, actividad, direccion_fiscal,');
  if n = f then raise exception 'guardar_ficha_empresa: insert'; end if; f := n;
  n := replace(f, $a$nullif(e ->> 'rubro', ''), nullif(trim(e ->> 'direccion'), ''),$a$, $a$nullif(e ->> 'rubro', ''), nullif(e ->> 'actividad', ''), nullif(trim(e ->> 'direccion'), ''),$a$);
  if n = f then raise exception 'guardar_ficha_empresa: valores'; end if; f := n;
  n := replace(f, $a$      rubro            = case when e ? 'rubro'     then nullif(e ->> 'rubro', '')           else rubro end,$a$,
    $a$      rubro            = case when e ? 'rubro'     then nullif(e ->> 'rubro', '')           else rubro end,
      actividad        = case when e ? 'actividad' then nullif(e ->> 'actividad', '')       else actividad end,$a$);
  if n = f then raise exception 'guardar_ficha_empresa: update'; end if;
  execute n;

  -- Configuración › Listas: la lista de actividades se edita junto a las demás
  f := pg_get_functiondef('crm_giwa.config_editables()'::regprocedure);
  n := replace(f, $a$'Empresa_Rubro','rubros',$a$, $a$'Empresa_Rubro','rubros', 'Empresa_Actividad',$a$);
  if n = f then raise exception 'config_editables: actividades'; end if;
  execute n;
end $$;

-- La actividad de una empresa, desde el Cotizador (con los permisos de quien la cambia)
create or replace function crm_giwa.cot_actividad(emp text, act text) returns void language sql as $$
  update crm_giwa.empresas set actividad = nullif(trim(act), '') where id = emp
$$;
grant execute on function crm_giwa.cot_actividad(text, text) to authenticated;
